import { useLayoutEffect, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import { SLOTS, checkTemplate, fillTemplate, templateWhen } from '@/lib/kakao/template'
import { KAKAO_TEMPLATES_MAX, saveKakaoTemplate } from '@/lib/storage/kakao'
import type { KakaoSettings, KakaoTemplate } from '@/types/kakao'
import { TalkBubble } from '../TalkBubble'
import { KindWords } from './settings/KindWords'
import { sampleValues } from './settings/model'
import { HINT, INPUT, KEY, SaveNote, Why } from './settings/ui'

// 안 탭 '문구'(spec kakao-alimtalk REQ-11305 · REQ-11306, 시안 ?s=tmpl, 원장만). 제목 · 안 탭은 KakaoScreen이 그린다.
// 고치던 글은 문구마다 따로 들고 있다(다른 문구를 보고 와도, 1분마다 다시 읽어도 안 없어짐). 저장하면 저장된 값으로 바뀐다.
// 미리 보기는 적는 대로 시안 예시 값으로 채운다. 아래 '진료 종류마다 보낼 문구'는 settings/KindWords
export type TemplatePaneProps = {
  /** sort 차례 */
  templates: KakaoTemplate[]
  /** 보낼 때 글(전날 20:00 · 당일 08:00)과 kindMap */
  settings: KakaoSettings
  /** '이렇게 보여요' 예시의 {병원명} · {병원전화} */
  clinic: { name: string; tel: string | null }
  now: Date
  onTemplate(next: KakaoTemplate): void
  onSettings(next: KakaoSettings): void
}

type Draft = { name: string; body: string; solapiId: string }
const EMPTY: Draft = { name: '', body: '', solapiId: '' }
/** 아직 저장하지 않은 새 문구의 자리(문구 id는 소문자 · 숫자뿐이라 겹치지 않는다) */
const NEW = '+'
const FIRST = 'pre'
const SORT_MAX = 999

const ITEM = 'grid w-full cursor-pointer gap-0.5 px-4 py-2 text-left transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const BODY = `${ds.input} block h-62! resize-y py-2`

export function TemplatePane({ templates, settings, clinic, now, onTemplate, onSettings }: TemplatePaneProps) {
  const [picked, setPicked] = useState(FIRST)
  /** 고치는 중인 글(null = 저장해서 비움) */
  const [drafts, setDrafts] = useState<Readonly<Record<string, Draft | null>>>({})
  const [note, setNote] = useState<{ why: string } | 'busy' | 'done' | 'failed' | null>(null)
  const busy = useRef(false)
  const area = useRef<HTMLTextAreaElement>(null)
  /** 글 칸에 들어가 본 적이 있나(없으면 칸은 글 맨 뒤에 넣는다) · 칸을 넣은 뒤 커서를 둘 자리 */
  const visited = useRef(false)
  const caret = useRef<number | null>(null)

  const saved = picked === NEW ? null : (templates.find(({ id }) => id === picked) ?? templates[0] ?? null)
  const key = saved?.id ?? NEW
  const draft = drafts[key] ?? (saved === null ? EMPTY : { name: saved.name, body: saved.body, solapiId: saved.solapiId ?? '' })
  const full = templates.length >= KAKAO_TEMPLATES_MAX

  const open = (id: string) => {
    if (busy.current || id === key) return
    visited.current = false
    setPicked(id)
    setNote(null)
  }
  const change = (patch: Partial<Draft>) => {
    if (busy.current) return
    setDrafts((before) => ({ ...before, [key]: { ...draft, ...patch } }))
    setNote(null)
  }
  const putSlot = (slot: string) => {
    const box = area.current
    if (box === null || busy.current) return
    const end = draft.body.length
    const [from, to] = visited.current ? [box.selectionStart, box.selectionEnd] : [end, end]
    const text = `{${slot}}`
    caret.current = from + text.length
    change({ body: draft.body.slice(0, from) + text + draft.body.slice(to) })
  }
  useLayoutEffect(() => {
    const at = caret.current
    if (at === null) return
    caret.current = null
    area.current?.focus()
    area.current?.setSelectionRange(at, at)
  }, [draft.body])

  const save = async () => {
    if (busy.current) return
    const why = checkTemplate(draft)
    if (why !== null) return setNote({ why })
    busy.current = true
    setNote('busy')
    try {
      const sort = saved?.sort ?? Math.min(SORT_MAX, Math.max(-1, ...templates.map((one) => one.sort)) + 1)
      const next = await saveKakaoTemplate({ id: saved?.id ?? null, name: draft.name, body: draft.body, solapiId: draft.solapiId.trim() || null, sort })
      onTemplate(next)
      setDrafts((before) => ({ ...before, [key]: null }))
      setPicked(next.id)
      setNote('done')
    } catch {
      setNote('failed')
    } finally {
      busy.current = false
    }
  }

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-[300px_minmax(0,1fr)_300px] items-start gap-6">
        <div className="grid gap-3">
          <div role="group" aria-label="문구 목록" className="divide-y divide-line overflow-clip rounded-float border border-line">
            {templates.map(({ id, name }) => {
              const when = templateWhen(id, settings)
              return (
                <button key={id} type="button" aria-pressed={id === key} className={`${ITEM} ${id === key ? 'bg-accent-soft' : 'hover:bg-canvas'}`} onClick={() => open(id)}>
                  <span className="flex items-center justify-between gap-2 text-body font-semibold text-ink">
                    {name}
                    <span className={ds.chip.neutral}>심사 전</span>
                  </span>
                  {when !== '' && <span className={HINT}>{when}</span>}
                </button>
              )
            })}
          </div>
          <button type="button" aria-disabled={full || undefined} className={ds.button.secondary} onClick={() => !full && open(NEW)}>
            <Icon name="plus" />
            문구 더하기
          </button>
        </div>
        <div className="grid gap-4">
          <label className="grid gap-1.5">
            <span className={KEY}>이름</span>
            <input type="text" autoComplete="off" className={INPUT} value={draft.name} onChange={(event) => change({ name: event.target.value })} />
          </label>
          <label className="grid gap-1.5">
            <span className={KEY}>문구</span>
            <textarea
              key={key}
              ref={area}
              className={BODY}
              value={draft.body}
              onFocus={() => {
                visited.current = true
              }}
              onChange={(event) => change({ body: event.target.value })}
            />
          </label>
          <div role="group" aria-labelledby="kakao-slots" className="grid gap-1.5">
            <span id="kakao-slots" className={KEY}>
              넣을 수 있는 칸 <small className={`${HINT} font-normal`}>누르면 글에 들어가요</small>
            </span>
            <span className="flex flex-wrap gap-1.5">
              {SLOTS.map((slot) => (
                <button key={slot} type="button" className={`${ds.chip.accent} ${ds.focusRing} cursor-pointer`} onClick={() => putSlot(slot)}>
                  {`{${slot}}`}
                </button>
              ))}
            </span>
          </div>
          <label className="grid gap-1.5">
            <span className={KEY}>
              솔라피 문구 번호 <small className={`${HINT} font-normal`}>카카오 심사를 통과한 뒤 붙여 넣어요</small>
            </span>
            <input
              type="text"
              autoComplete="off"
              maxLength={60}
              placeholder="지금은 비워 두세요"
              className={INPUT}
              value={draft.solapiId}
              onChange={(event) => change({ solapiId: event.target.value })}
            />
          </label>
          {note !== null && typeof note === 'object' && <Why>{note.why}</Why>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" aria-busy={note === 'busy' || undefined} className={ds.button.primary} onClick={() => void save()}>
              저장
            </button>
            {note === 'done' && <SaveNote state="done" />}
            <span className={HINT}>이벤트 · 할인 같은 광고 글은 카카오가 받아 주지 않아요</span>
          </div>
          {note === 'failed' && <ErrorCard code="E-KAKAO-SAVE" />}
        </div>
        <TalkBubble title="이렇게 보여요" clinic={clinic.name} parts={fillTemplate(draft.body, sampleValues(key, clinic, todayInKorea(now)))} />
      </div>
      <KindWords templates={templates} settings={settings} onSettings={onSettings} />
    </div>
  )
}
