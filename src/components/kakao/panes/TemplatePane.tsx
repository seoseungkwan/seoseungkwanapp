import { useRef, useState } from 'react'
import { AskDelete } from '@/components/cashbook/parts/AskDelete'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import { talkValues, templateMark, type TemplateMark } from '@/lib/kakao/talk'
import { checkTemplate, templateWhen } from '@/lib/kakao/template'
import { deleteKakaoTemplate, KAKAO_TEMPLATES_MAX, saveKakaoSettings, saveKakaoTemplate } from '@/lib/storage/kakao'
import type { KakaoKindMap, KakaoSettings, KakaoTemplate, SolapiTemplate } from '@/types/kakao'
import { BodyEditor } from '../BodyEditor'
import { bubbleOf, TalkBubble } from '../TalkBubble'
import type { Solapi } from '../useSolapi'
import { KindWords } from './settings/KindWords'
import { sampleValues } from './settings/model'
import { HINT, INPUT, KEY, SaveNote, Why } from './settings/ui'
import { checkLink, linkDraft, linkTo, savedLink, type Link } from './template/link'
import { LinkedBody } from './template/LinkedBody'
import { SolapiPick } from './template/SolapiPick'

// 안 탭 '문구'(spec kakao-alimtalk REQ-11305 · REQ-11306 · REQ-11324, 시안 ?s=tmpl|kat|katno, 원장만). 제목 · 안 탭은 KakaoScreen이 그린다.
// 고친 칸은 문구마다 따로 들고 있고 안 고친 칸은 저장된 값을 따라간다(다른 문구를 보고 와도, 1분마다 다시 읽어도 안 없어짐). 저장하면 저장된 값으로 바뀐다.
// 통과한 솔라피 문구를 고르면 글은 읽기만이고 빈칸마다 우리 칸을 맞춘다(template/*). 잇지 않으면 전처럼 글을 적는다.
// 미리 보기는 적는 대로 시안 예시 값으로 채운다. 아래 '진료 종류마다 보낼 문구'는 settings/KindWords.
// [문구 지우기]는 더한 문구에만 있고 한 번 묻는다(REQ-11328). 쓰는 중인지는 DB가 마지막으로 본다
export type TemplatePaneProps = {
  /** sort 차례 */
  templates: KakaoTemplate[]
  /** 보낼 때 글(전날 20:00 · 당일 08:00)과 kindMap */
  settings: KakaoSettings
  /** '이렇게 보여요' 예시의 {병원명} · {병원전화} */
  clinic: { name: string; tel: string | null }
  now: Date
  /** 고른 채널의 솔라피 문구(보내는 PC에서만 읽음) */
  solapi: Solapi
  onTemplate(next: KakaoTemplate): void
  /** 그 문구를 지웠다 */
  onDrop(id: string): void
  onSettings(next: KakaoSettings): void
}

/** link = 고른 솔라피 문구(null = 잇지 않음). 있으면 글은 body가 아니라 그 글이다 */
type Draft = { name: string; body: string; link: Link | null }
const EMPTY: Draft = { name: '', body: '', link: null }
/** 아직 저장하지 않은 새 문구의 자리(문구 id는 소문자 · 숫자뿐이라 겹치지 않는다) */
const NEW = '+'
const FIRST = 'pre'
const SORT_MAX = 999
const USED_BY_KIND = '진료 종류에서 쓰고 있어요. 아래 표에서 다른 문구로 바꾼 뒤 지워 주세요'
const USED_BY_MSG = '보낼 카톡에서 쓰고 있어요. 그 카톡이 끝난 뒤 지워 주세요'

/** 그 문구를 고른 진료 종류들 */
const usersOf = (map: KakaoKindMap, id: string) => Object.keys(map).filter((kind) => map[kind]!.pre === id || map[kind]!.day === id)
/** 그 문구를 고른 칸만 처음 문구로 바꾼 값 */
const without = (map: KakaoKindMap, id: string): KakaoKindMap =>
  Object.fromEntries(Object.entries(map).map(([kind, { pre, day }]) => [kind, { pre: pre === id ? 'pre' : pre, day: day === id ? 'day' : day }]))

const MARK: Record<TemplateMark, { text: string; chip: string }> = {
  ok: { text: '카톡 가능', chip: ds.chip.positive },
  noblank: { text: '빈칸 없음', chip: ds.chip.negative },
  wait: { text: '심사 중', chip: ds.chip.warning },
  none: { text: '심사 전', chip: ds.chip.neutral },
}

const ITEM = 'grid w-full cursor-pointer gap-0.5 px-4 py-2 text-left transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'

export function TemplatePane({ templates, settings, clinic, now, solapi, onTemplate, onDrop, onSettings }: TemplatePaneProps) {
  const [picked, setPicked] = useState(FIRST)
  /** 문구마다 고친 칸만(저장하면 비운다) */
  const [drafts, setDrafts] = useState<Readonly<Record<string, Partial<Draft>>>>({})
  const [note, setNote] = useState<{ why: string } | 'busy' | 'done' | 'failed' | null>(null)
  const busy = useRef(false)
  /** 지울지 묻는 문구 */
  const [asking, setAsking] = useState<KakaoTemplate | null>(null)
  /** 아래 표에 있는 진료 종류(null = 아직 못 읽음) */
  const [kinds, setKinds] = useState<string[] | null>(null)

  const saved = picked === NEW ? null : (templates.find(({ id }) => id === picked) ?? templates[0] ?? null)
  const key = saved?.id ?? NEW
  const draft: Draft = { ...(saved === null ? EMPTY : { name: saved.name, body: saved.body, link: savedLink(saved, solapi.templates) }), ...drafts[key] }
  const { link } = draft
  /** 저장할 글 · 이음이자 미리 보기 */
  const written = link === null ? { body: draft.body, solapiId: null, talk: null } : linkDraft(link)
  const values = sampleValues(key, clinic, todayInKorea(now))
  const full = templates.length >= KAKAO_TEMPLATES_MAX

  const open = (id: string) => {
    if (busy.current || id === key) return
    setPicked(id)
    setNote(null)
  }
  const change = (patch: Partial<Draft>) => {
    if (busy.current) return
    setDrafts((before) => ({ ...before, [key]: { ...before[key], ...patch } }))
    setNote(null)
  }

  const pick = (next: SolapiTemplate | null) => {
    // 저장된 문구를 다시 고르면 저장된 짝도 돌아온다
    change({ link: next && linkTo(next, next.id === saved?.solapiId ? saved.talk?.vars : undefined) })
  }

  const save = async () => {
    if (busy.current) return
    const why = (link && checkLink(link)) ?? checkTemplate({ name: draft.name, body: written.body })
    if (why !== null) return setNote({ why })
    busy.current = true
    setNote('busy')
    try {
      const sort = saved?.sort ?? Math.min(SORT_MAX, Math.max(-1, ...templates.map((one) => one.sort)) + 1)
      const next = await saveKakaoTemplate({ id: saved?.id ?? null, name: draft.name, ...written, sort })
      onTemplate(next)
      setDrafts((before) => ({ ...before, [key]: {} }))
      setPicked(next.id)
      setNote('done')
    } catch {
      setNote('failed')
    } finally {
      busy.current = false
    }
  }

  const askDrop = (one: KakaoTemplate) => {
    if (busy.current) return
    const used = usersOf(settings.kindMap, one.id).some((kind) => kinds === null || kinds.includes(kind))
    setNote(used ? { why: USED_BY_KIND } : null)
    if (!used) setAsking(one)
  }
  /** 실패는 물음 창이 보인다(던진 오류). 예약 설정에서 없앤 종류의 칸은 아래 표에서 못 바꾸므로 여기서 처음 문구로 돌린다 */
  const drop = async ({ id }: KakaoTemplate) => {
    if (usersOf(settings.kindMap, id).length > 0) onSettings(await saveKakaoSettings({ kindMap: without(settings.kindMap, id) }))
    if (await deleteKakaoTemplate(id)) {
      setPicked(FIRST)
      onDrop(id)
    } else setNote({ why: USED_BY_MSG })
    return 'ok' as const
  }

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-[300px_minmax(0,1fr)_300px] not-print:max-lg:grid-cols-1 items-start gap-6">
        <div className="grid gap-3">
          <div role="group" aria-label="문구 목록" className="divide-y divide-line overflow-clip rounded-float border border-line">
            {templates.map((one) => {
              const { id, name } = one
              const when = templateWhen(id, settings)
              const mark = MARK[templateMark(one, solapi.templates)]
              return (
                <button key={id} type="button" aria-pressed={id === key} className={`${ITEM} ${id === key ? 'bg-accent-soft' : 'hover:bg-canvas'}`} onClick={() => open(id)}>
                  <span className="flex items-center justify-between gap-2 text-body font-semibold text-ink">
                    {name}
                    <span className={mark.chip}>{mark.text}</span>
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
          <SolapiPick solapi={solapi} settings={settings} picked={link?.id ?? null} onPick={pick} />
          {link === null ? (
            <BodyEditor
              key={key}
              title="문구"
              slotTitle={
                <>
                  넣을 수 있는 칸 <small className={`${HINT} font-normal`}>누르면 글에 들어가요</small>
                </>
              }
              body={draft.body}
              height="h-62!"
              locked={note === 'busy'}
              onBody={(body) => change({ body })}
            />
          ) : (
            <LinkedBody
              link={link}
              values={talkValues(values)}
              locked={!solapi.templates.some(({ id }) => id === link.id)}
              onSlot={(blank, slot) => change({ link: { ...link, vars: { ...link.vars, [blank]: slot } } })}
            />
          )}
          {note !== null && typeof note === 'object' && <Why>{note.why}</Why>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" aria-busy={note === 'busy' || undefined} className={ds.button.primary} onClick={() => void save()}>
              저장
            </button>
            {note === 'done' && <SaveNote state="done" />}
            <span className={`${HINT} min-w-48 flex-1`}>{link === null ? '이벤트 · 할인 같은 광고 글은 카카오가 받아 주지 않아요' : '글을 바꾸려면 솔라피에서 새 글로 심사를 받고 여기서 골라 주세요'}</span>
            {saved !== null && !saved.builtin && (
              <button type="button" className={ds.button.danger} onClick={() => askDrop(saved)}>
                문구 지우기
              </button>
            )}
          </div>
          {note === 'failed' && <ErrorCard code="E-KAKAO-SAVE" />}
        </div>
        <TalkBubble title="이렇게 보여요" clinic={clinic.name} {...bubbleOf(written, values)} />
      </div>
      <KindWords templates={templates} settings={settings} onSettings={onSettings} onKinds={setKinds} />
      {asking !== null && (
        <AskDelete
          title={`${asking.name} 문구를 지울까요?`}
          text="웹앱에서만 지워져요. 솔라피에 올린 문구와 보낸 기록은 그대로예요."
          onClose={() => setAsking(null)}
          onDelete={() => drop(asking)}
        />
      )}
    </div>
  )
}
