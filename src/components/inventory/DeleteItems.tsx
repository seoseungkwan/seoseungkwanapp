'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { formatCount } from '@/components/charts/format'
import { keepTabInside, useEscape, useReturnFocus } from '@/components/library/dialogBits'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import type { InvDeleteMode, InvItem, InvRecordCounts, InvRecordsRead } from '@/types/inventory'

// 재고 물품 지우기 확인 창 (spec inv-item-delete AC-18403.3~.8, 승인 시안 docs/mockups/inv-item-delete).
// 물품마다 딸린 기록을 보이고, 기록이 있으면 '지난 기록은 남기기'(안 씀으로)와 '기록까지 모두 지우기'에서 고른다. 보내기는 부르는 쪽(ItemsTool)이 하고,
// 그사이 다른 PC가 기록을 바꿨으면('changed') 부르는 쪽이 새 기록을 넣어 준다: 바뀐 기록을 보고 다시 누르게 한다

const joined = (parts: (string | false)[], by: string) => parts.filter(Boolean).join(by)

/** 물품 줄 오른쪽: 있는 기록만 */
const recordText = (r: InvRecordCounts | undefined) =>
  (r &&
    joined(
      [
        r.counts > 0 && `센 기록 ${formatCount(r.counts)}번`,
        r.receipts > 0 && `들어온 기록 ${formatCount(r.receipts)}건 ${formatWon(r.amount)}`,
        r.cares > 0 && `치료 재료 ${formatCount(r.cares)}곳`,
      ],
      ' · ',
    )) ||
  '기록 없음'

/** '기록까지 모두 지우기' 글: 무엇이 지워지고 무엇이 바뀌는지 */
function allText(total: InvRecordCounts): string {
  const gone = joined(
    [total.counts > 0 && `센 기록 ${formatCount(total.counts)}번`, total.receipts > 0 && `들어온 기록 ${formatCount(total.receipts)}건(${formatWon(total.amount)})`],
    ', ',
  )
  return joined(
    [
      gone !== '' && `${gone}도 지워져요.`,
      total.cares > 0 && `[수입지출] 치료 재료 ${formatCount(total.cares)}곳에서는 '없어진 재료'로 보여요.`,
      total.receipts > 0 ? '[달별] 구입비와 [수입지출] 재료비가 그만큼 줄고, 되돌릴 수 없어요.' : '되돌릴 수 없어요.',
    ],
    ' ',
  )
}

type Props = {
  items: readonly InvItem[]
  records: InvRecordsRead
  onClose(): void
  /** 지우기를 보낸다. 성공하면 부르는 쪽이 이 창을 닫고, 'changed'면 records를 새것으로 바꾼다 */
  onDelete(mode: InvDeleteMode): Promise<'ok' | 'changed' | 'failed'>
}

export function DeleteItems({ items, records, onClose, onDelete }: Props) {
  const titleId = useId()
  const radioName = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [alert, setAlert] = useState<string | null>(null)
  useReturnFocus()
  useEscape(onClose, busy)
  useEffect(() => cancelRef.current?.focus(), [])

  const byId = new Map(records.items.map((record) => [record.itemId, record]))
  const recorded = items.filter((item) => byId.has(item.id))
  // 기록이 있는 물품이 모두 이미 '안 씀'이면 남기기는 아무 일도 하지 않으므로 고르기 없이 모두 지우기만 묻는다
  const canChoose = recorded.some((item) => !item.hidden)
  // 기록이 없으면 'keep'으로 보낸다: 창을 연 사이에 다른 PC가 기록을 넣었으면 지우지 않고 '안 씀'으로 남긴다
  // 고르기가 없었다가 기록이 바뀌어 생기면 '남기기'부터다(사람이 고른 것만 기억한다)
  const [chosen, setChosen] = useState<InvDeleteMode>('keep')
  const mode = canChoose ? chosen : recorded.length > 0 ? 'all' : 'keep'

  async function send() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setAlert(null)
    const result = await onDelete(mode)
    sending.current = false
    setBusy(false)
    if (result === 'changed') setAlert('그사이 기록이 바뀌었어요. 바뀐 기록을 보고 다시 눌러 주세요')
    if (result === 'failed') setAlert('지우지 못했어요. 다시 눌러 주세요')
  }

  const choice = (value: InvDeleteMode, title: string, text: string) => (
    <label className={`flex cursor-pointer items-start gap-3 rounded-control border px-4 py-3 ${mode === value ? 'border-accent bg-accent-soft' : 'border-line'}`}>
      <input type="radio" name={radioName} className="mt-1 accent-accent" checked={mode === value} disabled={busy} onChange={() => setChosen(value)} />
      <span className="flex flex-col gap-0.5">
        <span className="text-small font-semibold text-ink">{title}</span>
        <span className="text-small break-keep text-ink-2">{text}</span>
      </span>
    </label>
  )

  return (
    <>
      <div data-scrim aria-hidden="true" className={`fixed inset-0 z-40 ${ds.tone.scrim}`} />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={keepTabInside}
        className={`fixed top-1/2 left-1/2 z-50 max-h-[calc(100vh-32px)] w-130 max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto ${ds.layer}`}
      >
        <div className="flex flex-col gap-4 px-5 py-4">
          <h2 id={titleId} className="text-subtitle font-semibold wrap-anywhere text-ink">
            {items.length === 1 ? `'${items[0]!.name}' 물품을 지울까요?` : `물품 ${formatCount(items.length)}개를 지울까요?`}
          </h2>
          <ul className="max-h-48 overflow-y-auto border-y border-line">
            {items.map((item) => (
              <li key={item.id} className="flex items-baseline justify-between gap-4 border-b border-line py-2 text-small last:border-b-0">
                <span className="font-medium wrap-anywhere text-ink">{item.name}</span>
                <span className="text-right text-muted tabular-nums">{recordText(byId.get(item.id))}</span>
              </li>
            ))}
          </ul>
          {recorded.length === 0 ? (
            <p className="text-small text-ink-2">지우면 되돌릴 수 없어요.</p>
          ) : !canChoose ? (
            <p className="text-small break-keep text-ink-2">{allText(records.total)}</p>
          ) : (
            <div role="radiogroup" aria-label="지난 기록" className="flex flex-col gap-2">
              {choice(
                'keep',
                '지난 기록은 남기기',
                `${items.length > recorded.length ? `기록이 있는 ${formatCount(recorded.length)}개는` : '이 물품은'} 목록에서만 빠져요. 지난 구입비와 쓴 양은 그대로이고, 나중에 [다시 쓰기]로 되돌릴 수 있어요.`,
              )}
              {choice('all', '기록까지 모두 지우기', allText(records.total))}
            </div>
          )}
          {alert && (
            <p role="alert" className="text-small font-medium text-negative">
              {alert}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-4">
          <button ref={cancelRef} type="button" disabled={busy} onClick={onClose} className={ds.button.secondary}>
            취소
          </button>
          <button type="button" aria-busy={busy || undefined} onClick={() => void send()} className={ds.button.danger}>
            지우기
          </button>
        </div>
      </div>
    </>
  )
}
