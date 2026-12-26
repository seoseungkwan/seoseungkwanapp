'use client'

import { useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { Dialog } from '@/components/consulting/parts/Dialog'
import { ds } from '@/components/ui/classes'
import { careRows, cleanQty, noPay, useCost as costOf } from '@/lib/cashbook/care'
import { ratioText, won } from '@/lib/cashbook/format'
import { CASH_OWN_NAME_MAX, CASH_PRICE_MAX, CASH_USES_MAX, type CareRow, type Cashbook, type CashCode, type CashData, type CashItem, type CashSay, type CashUse } from '@/types/cashbook'
import { WonInput } from '../parts/WonInput'
import { FIELD, NO_PAY, TD, TD_NUM, TEXT_BUTTON, TH, TH_NUM, tellSaved } from './bits'

// 재료 적는 창(specs/cashbook AC-13511.2 · AC-13511.3, 시안 recipe()). 고치는 동안은 이 창 안에서만 바뀌고 [저장]해야 남는다.
// 위 숫자는 표와 같은 셈(careRows)에 저장 전 재료를 넣어 얻는다 → 저장한 뒤 표의 숫자와 늘 같다

type Draft = { id: number; use: CashUse }
type RecipeDialogProps = { row: CareRow; data: CashData; codes: readonly CashCode[]; save: Cashbook['saveRecipe']; say: CashSay; onClose(): void }

const cleanName = (text: string) => text.replace(/[\p{Cc}\s]+/gu, ' ').trim()

export function RecipeDialog({ row, data, codes, save, say, onClose }: RecipeDialogProps) {
  const [drafts, setDrafts] = useState<Draft[]>(() => (row.uses ?? []).map((use, id) => ({ id, use })))
  const nextId = useRef(drafts.length)
  const [ownName, setOwnName] = useState('')
  const [ownPrice, setOwnPrice] = useState<number | null>(null)
  const ownNameBox = useRef<HTMLInputElement>(null)
  const ownForm = useRef<HTMLFormElement>(null)
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)

  const uses = drafts.map((draft) => draft.use)
  const full = uses.length >= CASH_USES_MAX
  const picked = new Set(uses.flatMap((use) => (use.src === 'inv' ? [use.itemId] : [])))
  const choices = data.items.filter((item) => !item.hidden && !picked.has(item.id))
  const now = careRows(codes, { ...data, recipes: [{ groupId: row.groupId, uses }] }, { withEmpty: true }).find((r) => r.groupId === row.groupId) ?? row
  const onePay = now.pay ?? (now.amountMissing || now.count <= 0 ? null : Math.floor(now.amount / now.count))
  const itemMissingPrice = uses.some((use) => use.src === 'inv' && data.items.find((item) => item.id === use.itemId)?.price === null)

  const add = (use: CashUse) => setDrafts((list) => [...list, { id: nextId.current++, use }])
  const change = (id: number, use: CashUse) => setDrafts((list) => list.map((draft) => (draft.id === id ? { id, use } : draft)))

  // 누른 단추가 줄과 함께 사라지므로 옆 줄 단추(없으면 이름 칸)로 초점을 옮긴 뒤 지운다
  const remove = (id: number, event: MouseEvent<HTMLButtonElement>) => {
    const line = event.currentTarget.closest('tr')
    const beside = (line?.nextElementSibling ?? line?.previousElementSibling)?.querySelector('button')
    ;(beside ?? ownNameBox.current)?.focus()
    setDrafts((list) => list.filter((draft) => draft.id !== id))
  }

  const addOwn = (event: FormEvent) => {
    event.preventDefault()
    if (full) return
    const name = cleanName(ownName)
    if (name === '' || ownPrice === null) {
      say('재료 이름과 단가를 적어 주세요', 'bad')
      ;(name === '' ? ownNameBox.current : ownForm.current?.querySelector<HTMLInputElement>('[data-price]'))?.focus()
      return
    }
    add({ src: 'own', name, price: ownPrice, qty: 1 })
    setOwnName('')
    setOwnPrice(null)
    ownNameBox.current?.focus()
  }

  async function submit() {
    if (sending.current) return
    if (cleanName(ownName) !== '' || ownPrice !== null) {
      say('직접 적던 재료가 남아 있어요. [넣기]를 누르거나 지워 주세요', 'bad')
      ownNameBox.current?.focus()
      return
    }
    sending.current = true
    setBusy(true)
    const result = await save({ groupId: row.groupId, uses })
    sending.current = false
    setBusy(false)
    tellSaved(say, result)
    if (result === 'ok') onClose()
  }

  return (
    <Dialog
      title={`${row.name} 1건에 들어가는 재료`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" disabled={busy} onClick={onClose} className={ds.button.secondary}>
            취소
          </button>
          <button type="button" aria-busy={busy || undefined} onClick={() => void submit()} className={ds.button.primary}>
            저장
          </button>
        </>
      }
    >
      <fieldset disabled={busy} className="grid min-w-0 gap-4">
        <p className="text-small text-muted">재고에서 고른 재료의 단가는 재고 탭을 따라 저절로 바뀌어요. 직접 적은 재료는 여기서 고쳐요.</p>
        <dl className="-mx-6 grid grid-cols-4 not-print:max-md:grid-cols-2 gap-4 border-y border-line bg-canvas px-6 py-4">
          <Figure name="1건 받는 돈" value={onePay === null ? '–' : `${won(onePay)}원`} />
          <Figure name="1건 재료값" value={now.one === null ? '–' : `${won(now.one)}원`} />
          <Figure name="재료비 비율" value={ratioText(now.ratio)} />
          <Figure name="목표" value={`${data.goal}% 아래`} />
        </dl>
        {now.amountMissing ? <p className="text-small text-ink-2">금액을 모르는 처방이 섞여 있어요</p> : null}
        {noPay(now) ? <p className="text-small text-ink-2">{NO_PAY}</p> : null}
        <div className={`relative ${ds.table.wrap}`}>
          <table className={ds.table.table}>
            <caption className="sr-only">{row.name}에 들어가는 재료</caption>
            <thead>
              <tr>
                <th scope="col" className={TH}>재료</th>
                <th scope="col" className={TH_NUM}>단가(원)</th>
                <th scope="col" className={TH_NUM}>쓰는 수</th>
                <th scope="col" className={TH_NUM}>값(원)</th>
                <th scope="col" className={TH_NUM}>
                  <span className="sr-only">지우기</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {drafts.map(({ id, use }) => (
                <UseLine key={id} use={use} items={data.items} onChange={(next) => change(id, next)} onRemove={(event) => remove(id, event)} />
              ))}
              {drafts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="h-11 text-muted">
                    아래에서 재료를 골라 넣어요.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {itemMissingPrice ? <p className="text-small text-warning">단가 없는 재료는 빼고 셈했어요. 재고 탭에서 단가를 적으면 저절로 들어가요.</p> : null}
        <div className="grid justify-items-start gap-3">
          <select
            aria-label="재고에서 고르기"
            value=""
            disabled={full}
            onChange={(event) => {
              if (event.target.value) add({ src: 'inv', itemId: event.target.value, qty: 1 })
            }}
            className={`h-9 max-w-full cursor-pointer px-2 ${FIELD}`}
          >
            <option value="">재고에서 고르기</option>
            {choices.map((item) => (
              <option key={item.id} value={item.id}>
                {`${item.name} · ${item.price === null ? '단가 없음' : `${won(item.price)}원`}`}
              </option>
            ))}
          </select>
          <form ref={ownForm} onSubmit={addOwn} className="flex flex-wrap items-center gap-2">
            <span className="text-small text-muted">재고에 없으면 직접 적기</span>
            <input
              ref={ownNameBox}
              aria-label="재료 이름"
              placeholder="재료 이름"
              autoComplete="off"
              maxLength={CASH_OWN_NAME_MAX}
              value={ownName}
              onChange={(event) => setOwnName(event.target.value)}
              className={`h-9 w-48 px-3 ${FIELD}`}
            />
            <WonInput data-price aria-label="단가" placeholder="단가(원)" max={CASH_PRICE_MAX} value={ownPrice} onChange={setOwnPrice} className="h-9 w-28" />
            <button type="submit" disabled={full} className={ds.button.secondary}>
              넣기
            </button>
          </form>
          {full ? <p className="text-small text-ink-2">재료는 {CASH_USES_MAX}개까지 적을 수 있어요.</p> : null}
          {uses.length === 0 ? <p className="text-small text-ink-2">재료 없이 저장하면 재료가 안 드는 치료로 적혀요.</p> : null}
        </div>
      </fieldset>
    </Dialog>
  )
}

const Figure = ({ name, value }: { name: string; value: string }) => (
  <div>
    <dt className="text-caption text-muted">{name}</dt>
    <dd className="mt-0.5 text-title font-semibold whitespace-nowrap tabular-nums text-ink">{value}</dd>
  </div>
)

/**
 * 재료 한 줄. 재고 재료는 쓰는 수만, 직접 적은 재료는 이름 · 단가도 고친다.
 * 적는 동안의 글은 여기 두고 쓸 수 있는 값만 바로 올린다. 칸을 나가면 글을 지워 마지막으로 쓸 수 있던 값이 보인다
 */
function UseLine({ use, items, onChange, onRemove }: { use: CashUse; items: readonly CashItem[]; onChange(use: CashUse): void; onRemove(event: MouseEvent<HTMLButtonElement>): void }) {
  const [nameText, setNameText] = useState<string | null>(null)
  const [priceEmpty, setPriceEmpty] = useState(false)
  const [qtyText, setQtyText] = useState<string | null>(null)
  const item = use.src === 'inv' ? items.find((one) => one.id === use.itemId) : undefined
  const label = use.src === 'own' ? use.name : (item?.name ?? '없어진 재료')
  const cost = costOf(use, items)

  let price = '–'
  if (item) price = item.price === null ? '단가 없음' : won(item.price)

  return (
    <tr className="last:*:border-b-0">
      <td className={`min-w-28 wrap-anywhere ${TD}`}>
        {use.src === 'own' ? (
          <input
            aria-label={`${label} 이름`}
            autoComplete="off"
            maxLength={CASH_OWN_NAME_MAX}
            value={nameText ?? use.name}
            onChange={(event) => {
              setNameText(event.target.value)
              const name = cleanName(event.target.value)
              if (name !== '') onChange({ ...use, name })
            }}
            onBlur={() => setNameText(null)}
            className={`h-8 w-40 px-2 ${FIELD}`}
          />
        ) : (
          label
        )}
      </td>
      <td className={TD_NUM}>
        {use.src === 'own' ? (
          <WonInput
            aria-label={`${label} 단가`}
            max={CASH_PRICE_MAX}
            value={priceEmpty ? null : use.price}
            onChange={(value) => {
              setPriceEmpty(value === null)
              if (value !== null) onChange({ ...use, price: value })
            }}
            onBlur={() => setPriceEmpty(false)}
            className="h-8 w-24"
          />
        ) : (
          price
        )}
      </td>
      <td className={TD_NUM}>
        <input
          aria-label={`${label} 쓰는 수`}
          inputMode="decimal"
          autoComplete="off"
          value={qtyText ?? String(use.qty)}
          onChange={(event) => {
            setQtyText(event.target.value)
            const qty = cleanQty(event.target.value)
            if (qty !== null) onChange({ ...use, qty })
          }}
          onBlur={() => setQtyText(null)}
          className={`h-8 w-16 px-2 text-right tabular-nums ${FIELD}`}
        />
        <span className="ml-1 inline-block min-w-6 text-left">{use.src === 'own' ? '개' : item?.unit}</span>
      </td>
      <td className={TD_NUM}>{cost === null ? '–' : won(cost)}</td>
      <td className={TD_NUM}>
        <button type="button" aria-label={`${label} 지우기`} onClick={onRemove} className={TEXT_BUTTON}>
          지우기
        </button>
      </td>
    </tr>
  )
}
