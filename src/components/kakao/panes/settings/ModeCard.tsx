import { useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { stateView, type KakaoStateView } from '@/lib/kakao/view'
import { claim, report, type KakaoClaim } from '@/lib/storage/kakao'
import type { ErrorCode } from '@/types/errors'
import type { KakaoMode, KakaoSettings } from '@/types/kakao'
import type { KakaoHelper } from '../../useKakaoHelper'
import { cardCode, isSender, sendAsk, type Clinic } from './model'
import { Card, HINT, KEY, LINE, SaveNote, Why } from './ui'
import { useSettingsSave } from './useSettingsSave'

// 설정 '보내기 방식'(spec kakao-alimtalk AC-11307.1 · AC-11307.2 · AC-11308.3 · AC-11308.4, 시안 ?s=set 첫 칸).
// '환자에게 보내기'는 mode가 없는 잠긴 칸이라 누름 처리가 아예 없다 — 저장할 값이 만들어지지 않는다(DB도 'rec' · 'me'만 받는다).
// 시험 번호는 이 PC 도우미가 준 가린 글을 보이기만 한다(적는 칸 아님, design.md 9절 1).
// 시험 문자: 시험 줄 차지 → 도우미 send → 결과 적기. 도우미 답을 못 받으면 적지 않는다(10분 뒤 DB가 '확인 못 함'으로) — 다시 보내지 않는다

const CHOICES: readonly { mode: KakaoMode | null; name: string; note: string }[] = [
  { mode: 'rec', name: '기록만 남기기', note: '아무에게도 보내지 않아요. 누구에게 언제 나갈지 기록만 남겨요.' },
  { mode: 'me', name: '내 번호로만 보내기', note: '환자 대신 아래 시험 번호로 문자가 와요. 하루 10건까지.' },
  { mode: null, name: '환자에게 보내기', note: '병원 사업자등록증으로 카톡 채널을 바꾸고 문구 심사를 통과하면 열려요.' },
]
const CHOICE = `grid content-start gap-1 rounded-float border px-4 py-3 text-left text-small text-ink-2 ${ds.focusRing}`
const CHOICE_ON = `${CHOICE} cursor-pointer border-accent bg-accent-soft ring-1 ring-accent ring-inset`
const CHOICE_OFF = `${CHOICE} cursor-pointer border-line-strong bg-surface transition hover:bg-canvas`
const CHOICE_LOCKED = `${CHOICE} cursor-not-allowed border-line-strong bg-surface opacity-65`

type Sent = { code: ErrorCode } | { view: KakaoStateView }

export function ModeCard(props: {
  settings: KakaoSettings
  clinic: Clinic
  helper: KakaoHelper
  onSettings(next: KakaoSettings): void
  refresh(): Promise<void>
}) {
  const { settings, clinic, helper } = props
  const { state, save, clear } = useSettingsSave(props.onSettings)
  const [needKey, setNeedKey] = useState(false)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<Sent | null>(null)
  const busy = useRef(false)
  const canTest = settings.mode === 'me' && isSender(settings, helper)

  const choose = (mode: KakaoMode) => {
    const keyFirst = mode === 'me' && settings.pcTag === null
    setNeedKey(keyFirst)
    clear()
    if (!keyFirst && mode !== settings.mode) void save({ mode })
  }

  /** 시험 문자 한 통. 던지지 않는다 */
  const send = async (pc: string): Promise<Sent> => {
    let taken: KakaoClaim | null
    try {
      taken = await claim(pc, true)
    } catch {
      return { code: 'E-KAKAO-SAVE' }
    }
    if (taken === null) return { code: 'E-KAKAO-LIMIT' }
    const answer = await helper.ask(sendAsk(taken, clinic))
    if (!answer.ok) return { code: cardCode(answer.code) }
    const { sent: out, arrived, type, code } = answer.reply
    // 적지 못해도(인터넷 끊김) 문자는 이미 나갔다. 그 줄은 10분 뒤 '확인 못 함'이 된다
    await report(taken.msg.id, pc, { sent: out, arrived, type, code }).catch(() => false)
    return out ? { view: stateView({ state: arrived ? 'arrived' : 'sent', why: null, type, code: null }) } : { code: cardCode(code) }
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
      {needKey && settings.pcTag === null && <Why>먼저 아래 솔라피 연결에서 열쇠를 넣어 주세요</Why>}
      {state === 'failed' && <SaveNote state={state} />}
      <div className={LINE}>
        <span className={KEY}>시험 번호</span>
        <span role="note" aria-label="시험 번호" className="inline-flex h-9 w-45 items-center rounded-control border border-line bg-canvas px-3 text-body text-ink-2">
          {helper.link?.test ?? '—'}
        </span>
        <button type="button" aria-disabled={!canTest || undefined} aria-busy={sending || undefined} className={ds.button.secondary} onClick={() => void test()}>
          {sending ? '보내는 중…' : '시험 문자 보내기'}
        </button>
        <span className={HINT}>사업자등록 없이, 솔라피에서 본인 확인한 번호로 보내요.</span>
      </div>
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
