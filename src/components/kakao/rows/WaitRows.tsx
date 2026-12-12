import { Fragment, useId, useRef, useState, type FormEvent } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { phoneView, STAGE_LABEL, stateView, whoView, type KakaoPhones } from '@/lib/kakao/view'
import { visitLabel } from '@/lib/kakao/when'
import type { ErrorCode } from '@/types/errors'
import type { KakaoMsg } from '@/types/kakao'
import { MOBILE_HELP, mobileOf } from './mobile'

// 보낼 카톡 묶음 표(spec kakao-alimtalk AC-11302.3 · AC-11302.5 · AC-11302.6, 시안 ?s=wait qTable) [환자 줄 울타리].
// 줄(이름 · 차트번호 · 가린 번호)은 props로만 받고 누름은 콜백으로만 넘긴다. 이름 단추가 키보드 길이고, 줄 어디를 눌러도 고른다.
// [번호 넣기]에 적은 번호는 입력 칸에만 있다(상태에 두지 않음) → onKeep 하나로만 나간다

const HEADS = ['받는 분', '휴대폰', '예약', '문구', '상태', ''] as const
const LOCKED = '보내는 PC에서 넣을 수 있어요'
const SUB = 'block text-caption text-muted'
const WIDE_CELL = 'border-b border-line px-5 pt-2 pb-3'
const ROW_BUTTON = ds.textButton.replace('text-body', 'text-small')

type Props = {
  /** 묶음 제목(표 이름) */
  label: string
  rows: readonly KakaoMsg[]
  /** 비트 PC가 아니면 null */
  phones: KakaoPhones | null
  today: string
  /** 오른쪽 미리 보기에 보이는 줄 */
  selected: string | null
  /** 이 PC가 보내는 PC인가 — 아니면 [번호 넣기]가 잠긴다 */
  canKeep: boolean
  /** 저장 답을 기다리는 줄 */
  busy: ReadonlySet<string>
  /** 마지막으로 저장이 안 된 줄과 오류 번호 */
  failed: { id: string; code: ErrorCode } | null
  onPick(id: string): void
  /** 보내지 않기(참) · 되돌리기(거짓) */
  onSkip(id: string, on: boolean): void
  /** 신환 번호 넣기. 넣었으면 참(칸이 닫힌다) */
  onKeep(msg: KakaoMsg, phone: string): Promise<boolean>
}

export function WaitRows({ label, rows, phones, today, selected, canKeep, busy, failed, onPick, onSkip, onKeep }: Props) {
  const [openId, setOpenId] = useState<string | null>(null)
  return (
    <div className={ds.table.wrap}>
      <table aria-label={label} className={ds.table.table}>
        <thead>
          <tr>
            {HEADS.map((head) => (
              <th key={head} scope="col" className={ds.table.th}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((msg) => {
            const who = whoView(msg, phones)
            const phone = phoneView(msg, phones)
            const state = stateView(msg, phone.need)
            const picked = msg.id === selected
            const open = openId === msg.id && phone.need && canKeep && msg.state === 'wait'
            return (
              <Fragment key={msg.id}>
                <tr
                  className={`${ds.table.row} cursor-pointer ${picked ? 'bg-accent-soft' : ''}`}
                  onClick={(event) => {
                    if (!(event.target as Element).closest('button')) onPick(msg.id)
                  }}
                >
                  <td className={ds.table.td}>
                    <button type="button" aria-pressed={picked} className={`cursor-pointer rounded-control font-semibold text-ink hover:underline ${ds.focusRing}`} onClick={() => onPick(msg.id)}>
                      {who.name}
                    </button>
                    {who.sub && <span className={SUB}>{who.sub}</span>}
                  </td>
                  <td className={ds.table.tdSub}>{phone.missing ? <span className="text-negative">{phone.text}</span> : phone.text}</td>
                  <td className={ds.table.td}>
                    {visitLabel(msg.day, msg.start, today)}
                    {msg.kinds && <span className={SUB}>{msg.kinds}</span>}
                  </td>
                  <td className={ds.table.tdSub}>{STAGE_LABEL[msg.stage]}</td>
                  <td className={ds.table.td}>
                    <span className={ds.chip[state.tone]}>{state.label}</span>
                  </td>
                  <td className={ds.table.tdNum}>
                    <RowAction msg={msg} need={phone.need} canKeep={canKeep} busy={busy.has(msg.id)} open={open} onSkip={onSkip} onOpen={() => setOpenId(open ? null : msg.id)} />
                  </td>
                </tr>
                {(open || failed?.id === msg.id) && (
                  <tr>
                    <td colSpan={HEADS.length} className={WIDE_CELL}>
                      <div className="grid justify-items-start gap-2">
                        {open && <KeepForm onSave={(digits) => onKeep(msg, digits)} onClose={() => setOpenId(null)} />}
                        {failed?.id === msg.id && <ErrorCard code={failed.code} />}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

type ActionProps = { msg: KakaoMsg; need: boolean; canKeep: boolean; busy: boolean; open: boolean; onSkip: Props['onSkip']; onOpen(): void }

/** 줄 끝 단추: 되돌리기 | 번호 넣기 | 보내지 않기. 보내는 중인 줄은 아무것도 없다(서버도 받지 않는다) */
function RowAction({ msg, need, canKeep, busy, open, onSkip, onOpen }: ActionProps) {
  if (msg.state === 'going') return null
  if (msg.state === 'wait' && need) {
    // 예약 번호가 없으면 번호를 둘 자리가 없다(도우미는 예약마다 둔다)
    const locked = !canKeep || msg.apptId === null
    return (
      <span className="inline-flex flex-col items-end gap-1">
        <button type="button" className={ds.button.secondarySmall} aria-disabled={locked || undefined} aria-expanded={locked ? undefined : open} onClick={locked ? undefined : onOpen}>
          번호 넣기
        </button>
        {locked && <span className="w-24 text-caption whitespace-normal text-muted">{LOCKED}</span>}
      </span>
    )
  }
  const on = msg.state !== 'skip'
  return (
    <button type="button" className={`${ROW_BUTTON} aria-busy:cursor-progress aria-busy:opacity-60`} aria-busy={busy || undefined} onClick={busy ? undefined : () => onSkip(msg.id, on)}>
      {on ? '보내지 않기' : '되돌리기'}
    </button>
  )
}

/** [번호 넣기]를 누르면 열리는 작은 칸. 적은 번호는 이 칸 밖에 두지 않는다 */
function KeepForm({ onSave, onClose }: { onSave(digits: string): Promise<boolean>; onClose(): void }) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [bad, setBad] = useState(false)
  const [busy, setBusy] = useState(false)
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const digits = mobileOf(input.current?.value ?? '')
    setBad(digits === null)
    if (digits === null) return
    setBusy(true)
    const saved = await onSave(digits)
    setBusy(false)
    if (saved) onClose()
  }
  return (
    <form className={ds.field} onSubmit={(event) => void save(event)} noValidate>
      <label className={ds.label} htmlFor={id}>
        휴대폰 <span className={ds.labelHint}>신환이라 비트에 번호가 없어요</span>
      </label>
      <div className="flex items-center gap-2">
        <span className="w-60">
          <input ref={input} id={id} type="text" inputMode="tel" autoComplete="off" autoFocus maxLength={20} placeholder="010-0000-0000" className={ds.input} aria-invalid={bad || undefined} aria-describedby={`${id}-help`} />
        </span>
        <button type="submit" className={ds.button.primarySmall} aria-busy={busy || undefined}>
          저장
        </button>
        <button type="button" className={ds.button.secondarySmall} onClick={onClose}>
          취소
        </button>
      </div>
      {bad && <p className={ds.fieldError}>{MOBILE_HELP}</p>}
      <p id={`${id}-help`} className={ds.help}>
        이 PC에만 두고, 차트번호가 생기면 비트 번호로 바꿔요.
      </p>
    </form>
  )
}
