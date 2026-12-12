import { useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { stateView, type KakaoStateView } from '@/lib/kakao/view'
import { koreaParts } from '@/lib/kakao/when'
import { claim, claimTalk, report, type KakaoClaim } from '@/lib/storage/kakao'
import type { ErrorCode } from '@/types/errors'
import type { KakaoMode, KakaoSettings, KakaoSmsType, KakaoTemplate } from '@/types/kakao'
import type { KakaoHelper } from '../../useKakaoHelper'
import { cardCode, isSender, sendAsk, type Clinic } from './model'
import { Card, HINT, KEY, LINE, NO_WORD_NOTE, SaveNote, SELECT, TALK_HELPER_NOTE, Why } from './ui'
import { useSettingsSave } from './useSettingsSave'

// 설정 '보내기 방식'(spec kakao-alimtalk AC-11307.1 · AC-11307.2 · AC-11308.3 · AC-11308.4 · AC-11326.1 · AC-11326.4, 시안 ?s=ka0|ka 둘째 칸).
// '환자에게 보내기'는 mode가 없는 잠긴 칸이라 누름 처리가 아예 없다 — 저장할 값이 만들어지지 않는다(DB도 'rec' · 'me'만 받는다).
// 시험 번호는 이 PC 도우미가 준 가린 글을 보이기만 한다(적는 칸 아님, design.md 9절 1).
// 시험 한 통: 시험 줄 차지 → 도우미 send · talk → 결과 적기. 도우미 답을 못 받으면 적지 않는다(10분 뒤 DB가 '확인 못 함'으로) — 다시 보내지 않는다.
// 이은 문구가 있으면 고른 문구로 시험 카톡, 없으면 전처럼 시험 문자다. 둘은 차지하는 함수만 다르고 나머지 길은 하나다.
// 시험 줄은 열쇠를 넣은 뒤에 생긴다(시안 ?s=ka0에는 없음). 카톡만 보내는 열쇠인데 이은 문구가 없으면 보낼 것이 없어 단추 대신 까닭을 보인다

const CHOICES: readonly { mode: KakaoMode | null; name: string; note: string }[] = [
  { mode: 'rec', name: '기록만 남기기', note: '아무에게도 보내지 않아요. 누구에게 언제 나갈지 기록만 남겨요.' },
  { mode: 'me', name: '내 번호로만 보내기', note: '환자 대신 아래 시험 번호로 카톡이 와요. 하루 10건까지.' },
  { mode: null, name: '환자에게 보내기', note: '내 번호로 카톡을 받아 보고, 리비짓을 끄는 날을 정한 뒤에 열어요.' },
]
const CHOICE = `grid content-start gap-1 rounded-float border px-4 py-3 text-left text-small text-ink-2 ${ds.focusRing}`
const CHOICE_ON = `${CHOICE} cursor-pointer border-accent bg-accent-soft ring-1 ring-accent ring-inset`
const CHOICE_OFF = `${CHOICE} cursor-pointer border-line-strong bg-surface transition hover:bg-canvas`
const CHOICE_LOCKED = `${CHOICE} cursor-not-allowed border-line-strong bg-surface opacity-65`

type Sent = { code: ErrorCode } | { view: KakaoStateView }

/** 간 시험 한 통의 칩과 글. 카톡은 '14:20 · 13원 · 내 휴대폰에서 확인해 보세요'(AC-11326.1) — 값은 보낸 기록 글('시험 카톡 · 13원')에서 가져와 한 곳에만 둔다 */
function sentView(what: 'send' | 'talk', arrived: boolean, type: KakaoSmsType | null): KakaoStateView {
  const view = stateView({ state: arrived ? 'arrived' : 'sent', why: null, type, code: null })
  if (what === 'send') return view
  return { ...view, note: [koreaParts(new Date())?.time, ...view.note.split(' · ').slice(1), '내 휴대폰에서 확인해 보세요'].join(' · ') }
}

export function ModeCard(props: {
  settings: KakaoSettings
  clinic: Clinic
  helper: KakaoHelper
  templates: readonly KakaoTemplate[]
  onSettings(next: KakaoSettings): void
  refresh(): Promise<void>
}) {
  const { settings, clinic, helper } = props
  const { state, save, clear } = useSettingsSave(props.onSettings)
  const [needKey, setNeedKey] = useState(false)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<Sent | null>(null)
  const busy = useRef(false)
  const [picked, setPicked] = useState<string | null>(null)
  const words = props.templates.filter(({ talk }) => talk !== null)
  /** 시험할 이은 문구. 없으면 시험 문자 */
  const word = words.find(({ id }) => id === picked) ?? words[0] ?? null
  const sender = isSender(settings, helper)
  const low = word !== null && sender && !helper.talk
  const canTest = settings.mode === 'me' && sender && !low
  const cardOnly = sender && helper.link?.sender === null

  const choose = (mode: KakaoMode) => {
    const keyFirst = mode === 'me' && settings.pcTag === null
    setNeedKey(keyFirst)
    clear()
    if (!keyFirst && mode !== settings.mode) void save({ mode })
  }

  /** 시험 한 통. 던지지 않는다 */
  const send = async (pc: string): Promise<Sent> => {
    let taken: KakaoClaim | null
    try {
      taken = await (word === null ? claim(pc, true) : claimTalk(pc, word.id))
    } catch {
      return { code: 'E-KAKAO-SAVE' }
    }
    if (taken === null) return { code: 'E-KAKAO-LIMIT' }
    const what = sendAsk(taken, clinic)
    const answer = await helper.ask(what)
    if (!answer.ok) return { code: cardCode(answer.code) }
    const { sent: out, arrived, type, code } = answer.reply
    // 적지 못해도(인터넷 끊김) 이미 나갔다. 그 줄은 10분 뒤 '확인 못 함'이 된다
    await report(taken.msg.id, pc, { sent: out, arrived, type, code }).catch(() => false)
    return out ? { view: sentView(what.do, arrived, type) } : { code: cardCode(code) }
  }
  const test = async () => {
    if (!canTest || settings.pcTag === null || busy.current) return
    busy.current = true
    setSending(true)
    setSent(null)
    setSent(await send(settings.pcTag))
    setSending(false)
    busy.current = false
    await props.refresh()
  }

  return (
    <Card title="보내기 방식">
      <div role="group" aria-label="보내기 방식" aria-busy={state === 'busy' || undefined} className="grid grid-cols-3 gap-3">
        {CHOICES.map(({ mode, name, note }) =>
          mode === null ? (
            <button key={name} type="button" aria-pressed={false} aria-disabled className={CHOICE_LOCKED}>
              <b className="text-body font-semibold text-ink">
                {name} <span className={ds.chip.neutral}>잠김</span>
              </b>
              <span>{note}</span>
            </button>
          ) : (
            <button key={name} type="button" aria-pressed={settings.mode === mode} className={settings.mode === mode ? CHOICE_ON : CHOICE_OFF} onClick={() => choose(mode)}>
              <b className="text-body font-semibold text-ink">{name}</b>
              <span>{note}</span>
            </button>
          ),
        )}
      </div>
      {/* 명세 글은 '아래'지만 솔라피 연결이 이 칸 위로 갔다(AC-11323.1) */}
      {needKey && settings.pcTag === null && <Why>먼저 위 솔라피 연결에서 열쇠를 넣어 주세요</Why>}
      {state === 'failed' && <SaveNote state={state} />}
      {settings.pcTag !== null && (
        <div className={LINE}>
          <span className={KEY}>시험 번호</span>
          <span role="note" aria-label="시험 번호" className="inline-flex h-9 w-40 items-center rounded-control border border-line bg-canvas px-3 text-body text-ink-2">
            {helper.link?.test ?? '—'}
          </span>
          {word !== null && (
            <label className={`${KEY} ml-2 inline-flex items-center gap-3`}>
              문구
              <span className="w-50 font-normal">
                <select
                  aria-label="시험할 문구"
                  className={SELECT}
                  value={word.id}
                  onChange={(event) => {
                    setPicked(event.target.value)
                    setSent(null)
                  }}
                >
                  {words.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </span>
            </label>
          )}
          {word === null && cardOnly ? (
            <span className={HINT}>{NO_WORD_NOTE}</span>
          ) : (
            <button
              type="button"
              aria-disabled={!canTest || undefined}
              aria-busy={sending || undefined}
              className={word === null ? ds.button.secondary : ds.button.primary}
              onClick={() => void test()}
            >
              {sending ? '보내는 중…' : word === null ? '시험 문자 보내기' : '시험 카톡 보내기'}
            </button>
          )}
          {low && <span className={HINT}>{TALK_HELPER_NOTE}</span>}
          {word === null && !cardOnly && <span className={HINT}>사업자등록 없이, 솔라피에서 본인 확인한 번호로 보내요.</span>}
        </div>
      )}
      {sent !== null &&
        ('code' in sent ? (
          <ErrorCard code={sent.code} />
        ) : (
          <p role="status" className="flex items-center gap-2 text-small text-ink-2">
            <span className={ds.chip[sent.view.tone]}>{sent.view.label}</span>
            <span>{sent.view.note}</span>
          </p>
        ))}
    </Card>
  )
}
