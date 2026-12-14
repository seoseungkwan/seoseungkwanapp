'use client'

import { useState } from 'react'
import { itemChoices } from '@/lib/cashbook/items'
import { CASH_MEMO_MAX, type Cashbook, type CashFixed, type CashLine, type CashSay } from '@/types/cashbook'
import { WonInput } from '../parts/WonInput'
import { NO_AMOUNT } from './AddLine'
import { EditDialog } from './EditDialog'
import { cleanText, DAY_WRONG, DayBox, Field, focusField, isBookDay, laterText, PickBox, TextBox } from './fields'
import { SAVED, useSend } from './useSend'

// 직접 적은 줄 고치기(specs/cashbook AC-13509.2 · '시안에 더한 것': 날짜 칸). 나간 돈 · 들어온 돈 구분은 바꾸지 않는다

type LineDialogProps = { line: CashLine; today: string; fixed: readonly CashFixed[]; book: Cashbook; say: CashSay; onClose(): void; onSaved(day: string): void }

export function LineDialog({ line, today, fixed, book, say, onClose, onSaved }: LineDialogProps) {
  const [day, setDay] = useState(line.day)
  const [item, setItem] = useState(line.item)
  const [memo, setMemo] = useState(line.memo)
  const [amount, setAmount] = useState<number | null>(line.amount)
  const { busy, send } = useSend(say)
  const names = itemChoices(line.kind, fixed)
  const choices = names.includes(line.item) ? names : [line.item, ...names]

  async function save(form: HTMLFormElement) {
    if (!isBookDay(day)) {
      say(DAY_WRONG, 'bad')
      focusField(form, 'day')
      return
    }
    if (!amount) {
      say(NO_AMOUNT, 'bad')
      focusField(form, 'amount')
      return
    }
    const next = { day, kind: line.kind, item, memo: cleanText(memo), amount }
    if (!(await send(() => book.saveLine(next, line.id), `${SAVED}${laterText(day, today)}`))) return
    onClose()
    onSaved(day)
  }

  return (
    <EditDialog title="장부 줄 고치기" busy={busy} onClose={onClose} onSave={(form) => void save(form)}>
      <Field name="날짜">
        <DayBox name="day" value={day} onChange={setDay} />
      </Field>
      <Field name="항목">
        <PickBox value={item} options={choices.map((name) => ({ value: name, name }))} onChange={setItem} />
      </Field>
      <Field name="내용">
        <TextBox value={memo} max={CASH_MEMO_MAX} onChange={setMemo} />
      </Field>
      <Field name="금액(원)">
        <WonInput name="amount" value={amount} onChange={setAmount} />
      </Field>
    </EditDialog>
  )
}
