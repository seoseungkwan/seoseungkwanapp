'use client'

import { useEffect, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { Dialog } from '@/components/consulting/parts/Dialog'
import { ds } from '@/components/ui/classes'
import { monthDay } from '@/lib/erp/uisRuns'
import type { DateRange } from '@/types/dates'

// 서버에 올린 엑셀(spec uis-helper AC-18111.4, 승인 시안 uploadDialog). 합계만 든 새 엑셀이라 이 병원 사용자와 관리자가 받을 수 있다

/** span = 그 엑셀에 든 날의 처음 ~ 끝(모르면 null) */
export type UisBookLine = { month: string; span: DateRange | null }

const IN = ['날짜별 환자 수 · 신환 · 재진', '날짜별 매출 · 진료비', '처방별 건수 · 금액', '원장님별 합계', '나이대 · 성별 · 동네별 인원']
const OUT = ['환자 이름', '차트번호', '주민번호 · 생일', '전화번호 · 주소', '환자 한 명씩 적힌 줄']
const monthName = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`

export function BooksDialog({ load, onGet, onClose }: { load(): Promise<UisBookLine[]>; onGet(month: string): Promise<void>; onClose(): void }) {
  /** null = 읽는 중, 'failed' = 못 읽음 */
  const [books, setBooks] = useState<UisBookLine[] | 'failed' | null>(null)
  const [getting, setGetting] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const read = useRef(load)

  useEffect(() => {
    let gone = false
    read.current().then(
      (list) => {
        if (!gone) setBooks(list)
      },
      () => {
        if (!gone) setBooks('failed')
      },
    )
    return () => {
      gone = true
    }
  }, [])

  const get = async (month: string) => {
    setGetting(month)
    setFailed(false)
    await onGet(month).catch(() => setFailed(true))
    setGetting(null)
  }
  const list = (tone: string, name: string, items: readonly string[]) => (
    <div className="rounded-tile border border-line px-4 py-3">
      <span className={tone}>{name}</span>
      <ul className="mt-2 grid list-none gap-1 text-body text-ink-2">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  )

  return (
    <Dialog
      title="서버에 올린 엑셀"
      onClose={onClose}
      footer={
        <button type="button" className={ds.button.primary} onClick={onClose}>
          확인
        </button>
      }
    >
      <p className="text-body text-ink-2">의사랑 원본은 올리지 않아요. 이 PC에서 새 엑셀을 만들어 그것만 올려요.</p>
      <div className="grid grid-cols-2 gap-3">
        {list(ds.chip.positive, '담는 것', IN)}
        {list(ds.chip.negative, '빼는 것', OUT)}
      </div>
      {books === 'failed' || failed ? <ErrorCard code="E-UIS-BOOK" /> : null}
      {books === null && <p className="text-body text-ink-2">올린 엑셀을 찾는 중이에요.</p>}
      {Array.isArray(books) &&
        (books.length === 0 ? (
          <p className="text-body text-ink-2">아직 올린 엑셀이 없어요.</p>
        ) : (
          <ul className="grid list-none">
            {books.map(({ month, span }) => (
              <li key={month} className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-b-0">
                <div>
                  <b className="block text-body font-semibold text-ink">{monthName(month)}</b>
                  {span !== null && <span className="text-small text-ink-2 tabular-nums">{`${monthDay(span.from)} ~ ${monthDay(span.to)}`}</span>}
                </div>
                <button type="button" aria-label={`${monthName(month)} 받기`} className={ds.button.compact} disabled={getting !== null} onClick={() => void get(month)}>
                  <Icon name="download" size={14} className="shrink-0" />
                  {getting === month ? '받는 중' : '받기'}
                </button>
              </li>
            ))}
          </ul>
        ))}
      <p className={ds.help}>볼 수 있는 사람: 이 병원 사용자 · 관리자</p>
    </Dialog>
  )
}
