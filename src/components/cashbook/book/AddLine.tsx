'use client'

import { useState, type FormEvent } from 'react'
import { ds } from '@/components/ui/classes'
import { monthOf, monthRange } from '@/lib/analytics/dates'
import { itemChoices, REST_ITEM } from '@/lib/cashbook/items'
import { CASH_MEMO_MAX, type Cashbook, type CashData, type CashKind, type CashLineInput, type CashSay } from '@/types/cashbook'
import { Segment } from '../parts/Segment'
import { WonInput } from '../parts/WonInput'
import { cleanText, DAY_WRONG, DayBox, Field, focusField, isBookDay, laterText, PickBox, TextBox } from './fields'
import { useSend } from './useSend'

// 장부에 직접 넣는 줄(specs/cashbook AC-13509.1, 시안 .add). 넣고 나면 내용 · 금액만 비운다 — 날짜 · 항목은 이어 적기 쉽게 둔다

export const NO_AMOUNT = '금액을 적어 주세요'
const KINDS = [
  { value: 'out', name: '나간 돈' },
  { value: 'in', name: '들어온 돈' },
] as const

const firstDay = (month: string, today: string) => (month < monthOf(today) ? monthRange(month).to : today)

type AddLineProps = { data: CashData; month: string; today: string; book: Cashbook; say: CashSay; /** before = 넣기 전에 있던 줄들의 id */ onAdded(line: CashLineInput, before: ReadonlySet<string>): void }

export function AddLine({ data, month, today, book, say, onAdded }: AddLineProps) {
  const [kind, setKind] = useState<CashKind>('out')
  const [day, setDay] = useState(() => firstDay(month, today))
  const [picked, setPicked] = useState('')
  const [memo, setMemo] = useState('')
  const [amount, setAmount] = useState<number | null>(null)
  const { busy, send } = useSend(say)

  const [shown, setShown] = useState(month)
  if (shown !== month) {
    setShown(month)
    if (monthOf(day) !== month) setDay(firstDay(month, today)) // 방금 그 달 날짜로 넣어 온 것이면 이어 적게 둔다
  }
  const choices = itemChoices(kind, data.fixed)
  // 안 고르면 '그 밖의 지출'(첫 항목인 직원 급여로 들어가면 남은 돈이 틀린다), 들어온 돈은 첫 항목
  const item = choices.includes(picked) ? picked : kind === 'out' ? REST_ITEM : choices[0]

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isBookDay(day)) {
      say(DAY_WRONG, 'bad')
      focusField(event.currentTarget, 'day')
      return
    }
    if (!amount) {
      say(NO_AMOUNT, 'bad')
      focusField(event.currentTarget, 'amount')
      return
    }
    const line = { day, kind, item, memo: cleanText(memo), amount }
    const before = new Set(data.lines.map((l) => l.id))
    if (!(await send(() => book.saveLine(line), `장부에 넣었어요${laterText(day, today)}`))) return
    // 보내는 동안 새로 적은 것은 지우지 않는다
    setMemo((now) => (now === memo ? '' : now))
    setAmount((now) => (now === amount ? null : now))
    onAdded(line, before)
  }

  return (
    <form aria-label="장부에 넣기" noValidate onSubmit={(event) => void add(event)} className="flex flex-wrap items-end gap-3 rounded-control bg-canvas p-4">
      <div className="grid gap-1">
        <span aria-hidden="true" className="text-small font-semibold text-ink">
          구분
        </span>
        {/* 옆 칸 높이(36px)에 맞춘다 */}
        <div className="flex [&_button]:h-8.5">
          <Segment label="구분" options={KINDS} value={kind} onChange={(next) => setKind(next)} />
        </div>
      </div>
      <Field name="날짜" className="w-37">
        <DayBox name="day" value={day} onChange={setDay} />
      </Field>
      <Field name="항목" className="w-44">
        <PickBox value={item} options={choices.map((name) => ({ value: name, name }))} onChange={setPicked} />
      </Field>
      <Field name="내용" className="min-w-40 flex-1">
        <TextBox value={memo} max={CASH_MEMO_MAX} placeholder="예: 에어컨 수리" onChange={setMemo} />
      </Field>
      <Field name="금액(원)" className="w-40">
        <WonInput name="amount" value={amount} placeholder="0" onChange={setAmount} />
      </Field>
      <button type="submit" aria-busy={busy || undefined} className={ds.button.primary}>
        넣기
      </button>
    </form>
  )
}
