'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { PurchaseColumn, PurchasePick } from '@/types/audit'
import { monthsOf, monthText } from './months'
import type { UploadAsk } from './useAudit'

// 산 약 엑셀의 칸을 저절로 못 찾았을 때 사람이 고른다(specs/audit-ready AC-15305.2)

const COLUMNS: readonly { column: PurchaseColumn; label: string; hint: string }[] = [
  { column: 'code', label: '약 코드 칸', hint: '코드나 이름 가운데 하나' },
  { column: 'name', label: '약 이름 칸', hint: '코드나 이름 가운데 하나' },
  { column: 'qty', label: '수량 칸', hint: '꼭 골라 주세요' },
  { column: 'date', label: '날짜 칸', hint: '없으면 달을 골라요' },
]

export function PurchasePickForm({ ask, today, busy, onRead, onSkip }: { ask: UploadAsk; today: string; busy: boolean; onRead(pick: PurchasePick): void; onSkip(): void }) {
  const { sheet, header, heads, found, unread } = ask.result
  /** 칸은 찾았는데 읽은 줄이 없다(머리글만 있는 파일은 못 읽은 줄도 0이다) */
  const noLines = unread > 0 || ((found.code !== undefined || found.name !== undefined) && found.qty !== undefined && found.date !== undefined)
  const [cols, setCols] = useState(found)
  const [month, setMonth] = useState('')
  const dated = cols.date !== undefined
  const ready = (cols.code !== undefined || cols.name !== undefined) && cols.qty !== undefined && (dated || month !== '')
  return (
    <section aria-label="칸 고르기" className="flex flex-col gap-4 border-t border-line px-5 py-4">
      <div>
        <h3 className="text-body font-semibold text-ink">어느 칸인지 골라 주세요</h3>
        <p className="mt-1 text-small text-muted">
          {ask.name}은 {noLines ? "날짜나 수량을 읽을 수 있는 줄이 없어요. 칸이 맞는지 봐 주세요. 날짜를 못 읽는 파일이면 날짜 칸을 '고르지 않음'으로 두고 달을 골라 주세요." : '칸 이름이 달라 저절로 찾지 못했어요.'} 수량은 산 개수가 적힌 칸이에요(금액이 아니에요).
        </p>
      </div>
      <div className="grid grid-cols-4 not-print:max-md:grid-cols-2 gap-5">
        {COLUMNS.map(({ column, label, hint }) => (
          <label key={column} className={ds.field}>
            <span className={ds.label}>
              {label}
              <span className={ds.labelHint}>{hint}</span>
            </span>
            <select aria-label={label} className={ds.input} value={cols[column] ?? ''} onChange={(event) => setCols({ ...cols, [column]: event.target.value === '' ? undefined : Number(event.target.value) })}>
              <option value="">고르지 않음</option>
              {heads.map((name, index) => (
                <option key={index} value={index}>
                  {name.trim() || `${index + 1}번째 칸`}
                </option>
              ))}
            </select>
          </label>
        ))}
        {!dated && (
          <label className={ds.field}>
            <span className={ds.label}>이 파일의 달</span>
            <select aria-label="이 파일의 달" className={ds.input} value={month} onChange={(event) => setMonth(event.target.value)}>
              <option value="">고르지 않음</option>
              {monthsOf({ back: 36 }, today).map((value) => (
                <option key={value} value={value}>
                  {monthText(value)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="flex gap-2">
        <button type="button" className={ds.button.secondary} disabled={busy || !ready} onClick={() => onRead({ sheet, header, cols, ...(dated ? {} : { month }) })}>
          이 칸으로 읽기
        </button>
        <button type="button" className={ds.button.ghost} disabled={busy} onClick={onSkip}>
          이 파일 빼기
        </button>
      </div>
    </section>
  )
}
