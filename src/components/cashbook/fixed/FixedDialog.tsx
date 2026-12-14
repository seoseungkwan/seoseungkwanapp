'use client'

import { useId, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { editFixed, newFixed, payDayText, type ActiveFixed } from '@/lib/cashbook/fixed'
import { monthName } from '@/lib/cashbook/format'
import { CASH_MEMO_MAX, CASH_NAME_MAX, type Cashbook, type CashSay } from '@/types/cashbook'
import { EditDialog } from '../book/EditDialog'
import { cleanText, Field, focusField, PickBox, TextBox } from '../book/fields'
import { SAVED, useSend } from '../book/useSend'
import { WonInput } from '../parts/WonInput'

// 달마다 나가는 돈 더하기 · 고치기 창(specs/cashbook AC-13510.2, 시안 form()). 단계(언제부터 · 금액) 셈은 lib/cashbook/fixed.ts다

const LAST_DAY = 31 // 말일
const PAY_DAYS = [5, 10, 15, 20, 25, LAST_DAY]
const STEP_HELP = '처음부터 고치려면 그대로 두고, 이번 달부터 바뀐 거면 이번 달로 골라요.'

/** 열두 달 앞 ~ 다음 달, 그리고 처음에 골라 둘 달. 차례대로 */
function monthChoices(thisMonth: string, start: string): string[] {
  const near = Array.from({ length: 14 }, (_, i) => addMonths(thisMonth, i - 12))
  return near.includes(start) ? near : [...near, start].sort()
}

type FixedDialogProps = {
  /** 고칠 항목(지금 단계). null이면 새 항목 */
  row: ActiveFixed | null
  month: string
  today: string
  book: Cashbook
  say: CashSay
  onClose(): void
}

export function FixedDialog({ row, month, today, book, say, onClose }: FixedDialogProps) {
  const helpId = useId()
  const start = row?.step.from ?? month
  const [name, setName] = useState(row?.fixed.name ?? '')
  const [amount, setAmount] = useState<number | null>(row?.step.amount ?? null)
  const [payDay, setPayDay] = useState(row?.fixed.payDay ?? LAST_DAY)
  const [from, setFrom] = useState(start)
  const [memo, setMemo] = useState(row?.fixed.memo ?? '')
  const { busy, send } = useSend(say)
  const payDays = [...new Set([...PAY_DAYS, row?.fixed.payDay ?? LAST_DAY])].sort((a, b) => a - b)

  async function save(form: HTMLFormElement) {
    const typed = cleanText(name)
    if (!typed || !amount) {
      say('이름과 금액을 적어 주세요', 'bad')
      focusField(form, typed ? 'amount' : 'name')
      return
    }
    const input = { name: typed, payDay, memo: cleanText(memo), from, amount }
    const next = row === null ? newFixed(input) : editFixed(row.fixed, row.step.from, input)
    // 금액이 같으면 뒤 달을 골라도 단계가 합쳐져 시작 달이 그대로다 → 바뀐 것처럼 말하지 않는다
    const sameStart = row !== null && from !== start && JSON.stringify(next.steps) === JSON.stringify(row.fixed.steps)
    const { name: item, payDay: day, memo: note, until, steps } = next
    const run = () => book.saveFixed({ name: item, payDay: day, memo: note, until, steps }, row?.fixed.id)
    if (await send(run, sameStart ? `${SAVED}. 금액이 같아서 시작 달은 그대로예요` : SAVED)) onClose()
  }

  return (
    <EditDialog title={row === null ? '달마다 나가는 돈 더하기' : `${row.fixed.name} 고치기`} busy={busy} onClose={onClose} onSave={(form) => void save(form)}>
      <Field name="항목">
        <TextBox name="name" value={name} max={CASH_NAME_MAX} onChange={setName} />
      </Field>
      <Field name="한 달 금액(원)">
        <WonInput name="amount" value={amount} onChange={setAmount} />
      </Field>
      <Field name="나가는 날">
        <PickBox value={String(payDay)} options={payDays.map((day) => ({ value: String(day), name: payDayText(day) }))} onChange={(day) => setPayDay(Number(day))} />
      </Field>
      <div className="grid gap-1">
        <Field name="언제부터">
          <PickBox value={from} options={monthChoices(monthOf(today), start).map((value) => ({ value, name: monthName(value) }))} onChange={setFrom} aria-describedby={row === null ? undefined : helpId} />
        </Field>
        {row === null ? null : (
          <p id={helpId} className={ds.help}>
            {STEP_HELP}
          </p>
        )}
      </div>
      <Field name="메모">
        <TextBox value={memo} max={CASH_MEMO_MAX} onChange={setMemo} />
      </Field>
    </EditDialog>
  )
}
