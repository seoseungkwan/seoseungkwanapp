'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { caresOf, editCare, keyOf, type Care } from '@/lib/cashbook/care'
import { won } from '@/lib/cashbook/format'
import { REVENUE_REST_CODE } from '@/types/revenue'
import { CASH_NAME_MAX, CASH_PRICE_MAX, type Cashbook, type CashCode, type CashData, type CashSay } from '@/types/cashbook'
import { EditDialog } from '../book/EditDialog'
import { cleanText, Field, focusField, TextBox } from '../book/fields'
import { SAVED, useSend } from '../book/useSend'
import { Segment } from '../parts/Segment'
import { WonInput } from '../parts/WonInput'
import { FIELD, TD, TD_NUM, TEXT_BUTTON, TH, TH_NUM } from './bits'

// 치료 추가 · 고치기 창(specs/cashbook AC-13513.7, design.md §10, 시안 careForm()). 여기서 바꾼 치료는 수입지출에만 있다.
// 저장할 줄(함께 고칠 다른 치료까지)은 lib/cashbook/care의 editCare가 정한다

const FOUND_MAX = 5
const PAY_MODES = [
  { value: 'rx', name: '처방 금액대로' },
  { value: 'own', name: '직접 적기' },
] as const

/** 그달 처방을 코드 하나에 한 줄로(대소문자만 다른 것은 합친다), 건수 많은 차례. 나머지 줄(_REST)은 처방이 아니다 */
function monthCodes(codes: readonly CashCode[]): Map<string, CashCode> {
  const all = new Map<string, CashCode>()
  for (const row of codes) {
    if (row.code === REVENUE_REST_CODE) continue
    const same = all.get(keyOf(row.code))
    const amount = same === undefined ? row.amount : same.amount === null || row.amount === null ? null : same.amount + row.amount
    all.set(keyOf(row.code), { code: same?.code ?? row.code, name: same?.name ?? row.name, count: (same?.count ?? 0) + row.count, amount })
  }
  return new Map([...all].sort(([, a], [, b]) => b.count - a.count))
}

/** 1건 금액. 건수가 없거나 금액을 모르면 null */
const oneOf = ({ count, amount }: Pick<CashCode, 'count' | 'amount'>) => (count <= 0 || amount === null ? null : Math.floor(amount / count))

type CareDialogProps = {
  /** 고칠 치료. null이면 새 치료 */
  care: Care | null
  data: CashData
  codes: readonly CashCode[]
  /** '11월' */
  monthName: string
  /** 1건 받는 돈을 바로 적게 연다 */
  ownPay?: boolean
  save: Cashbook['saveCares']
  say: CashSay
  onClose(): void
}

export function CareDialog({ care, data, codes, monthName, ownPay = false, save, say, onClose }: CareDialogProps) {
  const [id] = useState(() => care?.id ?? crypto.randomUUID()) // 저장에 실패해 다시 눌러도 같은 치료다
  const [name, setName] = useState(care?.name ?? '')
  const [picked, setPicked] = useState<string[]>(care?.codes ?? [])
  const [query, setQuery] = useState('')
  const [own, setOwn] = useState(ownPay || (care?.pay ?? null) !== null)
  const [pay, setPay] = useState<number | null>(care?.pay ?? null)
  const { busy, send } = useSend(say)
  const searchBox = useRef<HTMLInputElement>(null)
  const payBox = useRef<HTMLDivElement>(null)
  const goPay = useRef(ownPay)
  const pickLabel = useId()

  // [직접 적기]를 누르면 금액 칸에 초점. autoFocus를 쓰면 창이 초점 돌려줄 단추를 놓친다
  useEffect(() => {
    if (goPay.current) payBox.current?.querySelector('input')?.focus()
    goPay.current = false
  }, [own])

  const month = monthCodes(codes)
  const others = caresOf(data).list.filter((c) => c.id !== id)
  const ownerOf = new Map(others.flatMap((c) => c.codes.map((code) => [keyOf(code), c.name])))
  const lines = picked.map((code): CashCode => ({ count: 0, amount: null, ...month.get(keyOf(code)), code }))
  const come = lines.filter((line) => line.count > 0)
  const missing = come.some((line) => line.amount === null)
  const total = come.reduce((sum, line) => ({ count: sum.count + line.count, amount: sum.amount + (line.amount ?? 0) }), { count: 0, amount: 0 })
  let payText = `1건 ${won(oneOf(total) ?? 0)}원`
  if (picked.length === 0) payText = '처방을 고르면 보여요'
  else if (missing) payText = '금액을 모르는 처방이 섞여 있어요'
  else if (total.count === 0) payText = `${monthName}에는 이 처방이 없어요`

  const change = (next: string[]) => {
    setPicked(next)
    searchBox.current?.focus() // 누른 단추가 줄과 함께 사라진다
  }

  async function submit(form: HTMLFormElement) {
    const typed = cleanText(name)
    const stop = (text: string, field: string) => {
      say(text, 'bad')
      focusField(form, field)
    }
    if (typed === '') return stop('치료 이름을 적어 주세요', 'name')
    if (others.some((c) => c.name === typed)) return stop('같은 이름의 치료가 이미 있어요', 'name')
    if (picked.length === 0) return stop('처방을 하나 이상 넣어 주세요', 'find')
    if (own && !pay) return stop('1건 받는 돈을 적어 주세요', 'pay')
    const saved = editCare(data, { id, name: typed, codes: picked, pay: own ? pay : null })
    if (await send(() => save(saved), care === null ? '치료를 추가했어요' : SAVED)) onClose()
  }

  return (
    <EditDialog title={care === null ? '치료 추가' : `${care.name} 고치기`} width="lg" busy={busy} onClose={onClose} onSave={(form) => void submit(form)}>
      <Field name="치료 이름">
        <TextBox name="name" value={name} max={CASH_NAME_MAX} placeholder="예: 냉각치료" onChange={setName} />
      </Field>
      <div role="group" aria-labelledby={pickLabel} className="grid gap-2">
        <div>
          <p id={pickLabel} className="text-small font-semibold text-ink">
            어떤 처방을 셀까요
          </p>
          <p className={ds.help}>이 처방이 나온 수가 건수예요. 처방 하나는 치료 한 곳에만 들어가요.</p>
        </div>
        {lines.length > 0 ? <Picked lines={lines} monthName={monthName} onRemove={(code) => change(picked.filter((one) => one !== code))} /> : null}
        <input
          ref={searchBox}
          name="find"
          type="search"
          aria-label="처방 찾기"
          placeholder="처방 이름이나 코드로 찾기"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault() // 찾는 중에 창이 저장되지 않게
          }}
          className={`h-9 w-full px-3 ${FIELD}`}
        />
        <Found
          query={query}
          month={month}
          picked={picked}
          ownerOf={ownerOf}
          monthName={monthName}
          onAdd={(code) => {
            setQuery('')
            change([...picked, code])
          }}
        />
      </div>
      <div className="grid gap-2">
        <p className="text-small font-semibold text-ink">1건 받는 돈</p>
        <div ref={payBox} className="flex min-h-9 flex-wrap items-center gap-3 text-body text-ink">
          <Segment
            label="1건 받는 돈"
            options={PAY_MODES}
            value={own ? 'own' : 'rx'}
            onChange={(mode) => {
              goPay.current = mode === 'own'
              setOwn(mode === 'own')
            }}
          />
          {own ? (
            <span className="inline-flex items-center gap-2">
              <WonInput name="pay" aria-label="1건 받는 돈" max={CASH_PRICE_MAX} value={pay} onChange={setPay} className="h-9 w-32" />원
            </span>
          ) : (
            <span className="tabular-nums">{payText}</span>
          )}
        </div>
        {total.count > 0 && total.amount === 0 && !missing ? <p className={ds.help}>이 처방은 비트에 0원으로 들어 있어요. 환자에게 받는 돈을 직접 적으면 비율이 나와요.</p> : null}
      </div>
    </EditDialog>
  )
}

/** '체외충격파 치료 SW01'. 이름을 모르면 코드만 */
const RxName = ({ rx: { name, code } }: { rx: CashCode }) =>
  name === undefined ? (
    code
  ) : (
    <>
      {name} <span className="text-muted">{code}</span>
    </>
  )

function Picked({ lines, monthName, onRemove }: { lines: readonly CashCode[]; monthName: string; onRemove(code: string): void }) {
  return (
    <div className={`relative ${ds.table.wrap}`}>
      <table className={ds.table.table}>
        <caption className="sr-only">세는 처방</caption>
        <thead>
          <tr>
            <th scope="col" className={TH}>처방</th>
            <th scope="col" className={TH_NUM}>{monthName} 건수</th>
            <th scope="col" className={TH_NUM}>1건 금액(원)</th>
            <th scope="col" className={TH_NUM}>
              <span className="sr-only">빼기</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const one = oneOf(line)
            return (
              <tr key={line.code}>
                <td className={`wrap-anywhere ${TD}`}>
                  <RxName rx={line} />
                </td>
                <td className={TD_NUM}>{won(line.count)}</td>
                <td className={TD_NUM}>{one === null ? '–' : won(one)}</td>
                <td className={TD_NUM}>
                  <button type="button" aria-label={`${line.name ?? line.code} 빼기`} onClick={() => onRemove(line.code)} className={TEXT_BUTTON}>
                    빼기
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

type FoundProps = { query: string; month: Map<string, CashCode>; picked: readonly string[]; ownerOf: Map<string, string>; monthName: string; onAdd(code: string): void }

/** 그달에 나온 처방 가운데 아직 안 넣은 것을 이름 · 코드로 찾는다 */
function Found({ query, month, picked, ownerOf, monthName, onAdd }: FoundProps) {
  const word = keyOf(query.trim())
  if (word === '') return null
  const mine = new Set(picked.map(keyOf))
  const found = [...month].filter(([key, { name = '' }]) => !mine.has(key) && (key.includes(word) || keyOf(name).includes(word)))
  if (found.length === 0) return <p className="text-small text-muted">찾는 처방이 없어요. {monthName}에 나온 처방에서 찾아요</p>
  return (
    <>
      <ul className="rounded-control border border-line">
        {found.slice(0, FOUND_MAX).map(([key, rx]) => {
          const owner = ownerOf.get(key)
          const one = oneOf(rx)
          const label = owner === undefined ? '넣기' : '옮겨 넣기'
          return (
            <li key={key} className="flex items-center justify-between gap-3 border-b border-line px-3 py-2 text-body text-ink last:border-b-0">
              <span className="min-w-0 wrap-anywhere">
                <RxName rx={rx} />
                <span className="text-muted">{` · ${monthName} ${won(rx.count)}건 · ${one === null ? '금액 모름' : `${won(one)}원`}${owner === undefined ? '' : ` · 지금은 ${owner}에 있어요`}`}</span>
              </span>
              <button type="button" aria-label={`${rx.name ?? rx.code} ${label}`} onClick={() => onAdd(rx.code)} className={`shrink-0 ${ds.button.secondarySmall}`}>
                {label}
              </button>
            </li>
          )
        })}
      </ul>
      {found.length > FOUND_MAX ? <p className="text-small text-muted">더 있어요. 이름을 조금 더 적어 주세요</p> : null}
    </>
  )
}
