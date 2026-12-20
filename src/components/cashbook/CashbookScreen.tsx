'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ds } from '@/components/ui/classes'
import { PageHeadline } from '@/components/ui/PageHeadline'
import { Toast } from '@/components/ui/Toast'
import { addMonths, monthOf, todayInKorea } from '@/lib/analytics/dates'
import { bookRows } from '@/lib/cashbook/book'
import { careRows } from '@/lib/cashbook/care'
import { monthName } from '@/lib/cashbook/format'
import { monthSum } from '@/lib/cashbook/month'
import type { CashSay, CashView } from '@/types/cashbook'
import { BookView } from './book/BookView'
import { CareView } from './care/CareView'
import { FixedView } from './fixed/FixedView'
import { HomeView } from './home/HomeView'
import { StartView } from './home/StartView'
import { useCareCodes, useCashbook } from './useCashbook'

// 수입지출 화면(specs/cashbook REQ-13508, design.md §6, 시안 docs/mockups/cashbook). 고른 달 · 안쪽 메뉴 · 쪽지 하나를 쥐고 네 화면에 자료를 내려 준다.
// 처음은 다 찬 달인 지난달이고 이번 달 다음으로는 못 간다. 오늘은 화면을 켤 때 한 번 정한다

// 안쪽 메뉴 알약(시안 B .subtabs): 고른 것은 알약 글자색 · 올림 바탕을 빼고 켜짐 색만
const MENU = `${ds.tabs.pill.item} shrink-0 whitespace-nowrap`
const MENU_ON = `${MENU.replace(' text-ink-2', '').replace(' hover:bg-field', '')} ${ds.tabs.pill.on}`

const VIEWS: readonly { value: CashView; name: string }[] = [
  { value: 'home', name: '한눈에' },
  { value: 'book', name: '장부' },
  { value: 'fixed', name: '달마다 나가는 돈' },
  { value: 'care', name: '치료별 재료비' },
]

export function CashbookScreen() {
  const [today] = useState(todayInKorea)
  const thisMonth = monthOf(today)
  const [month, setMonth] = useState(() => addMonths(thisMonth, -1))
  const [view, setView] = useState<CashView>('home')
  const book = useCashbook(month, today)
  const codes = useCareCodes(month)
  const { note, say } = useNote()
  const [making, setMaking] = useState(false)
  const busy = useRef(false)

  const { data } = book
  const goMonth = (next: string) => setMonth(next > thisMonth ? thisMonth : next)
  const goView = (next: CashView) => {
    setView(next)
    window.scrollTo(0, 0) // 아래쪽 단추([모두 보기])로 가도 새 화면은 위부터 보인다
  }

  // 엑셀 묶음(xlsx)은 크다 → 누를 때만 받는다
  const onExcel = async () => {
    if (data === null || busy.current) return
    busy.current = true
    setMaking(true)
    try {
      const { downloadCashbook } = await import('@/lib/cashbook/excel')
      downloadCashbook({ month, sum: monthSum(data, month, today), rows: bookRows(data, month), care: codes.state === 'ready' ? careRows(codes.codes, data) : null })
      say(`수입지출_${month}.xlsx`)
    } catch {
      say('엑셀을 만들지 못했어요. 다시 눌러 주세요', 'bad')
    }
    busy.current = false
    setMaking(false)
  }

  const body = () => {
    if (book.state === 'failed')
      return (
        <div className="flex flex-col items-start gap-3">
          <ErrorCard code="E-CASH-READ" />
          <button type="button" onClick={book.reload} className={ds.button.secondary}>
            다시 불러오기
          </button>
        </div>
      )
    if (data === null)
      return (
        <p aria-busy="true" className="flex items-center gap-2 py-2 text-body text-muted">
          <ReadSpin />
          수입지출을 불러오는 중이에요
        </p>
      )
    if (view === 'home') {
      const nothing = data.fixed.length === 0 && data.lines.length === 0
      return nothing ? (
        <StartView data={data} today={today} onView={goView} />
      ) : (
        <HomeView data={data} month={month} today={today} codes={codes} onMonth={goMonth} onView={goView} />
      )
    }
    const shared = { data, month, today, book, say }
    if (view === 'book') return <BookView {...shared} onMonth={goMonth} />
    if (view === 'fixed') return <FixedView {...shared} />
    return <CareView {...shared} codes={codes} />
  }

  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <div>
          {/* 시안 B 머리말(ui-mockb AC-17208.1): 큰 머리말 · 오른쪽 세로 칸에 달 고르기와 [엑셀로 받기] */}
          <PageHeadline
            size="hero"
            className="mb-0"
            aside={
              <>
                <div role="group" aria-label="달 고르기" className="inline-flex items-center gap-1">
                  <button type="button" aria-label="앞 달" onClick={() => goMonth(addMonths(month, -1))} className={`${ds.button.secondary} w-9 px-0!`}>
                    <span aria-hidden="true">◀</span>
                  </button>
                  <b aria-live="polite" className="min-w-28 text-center text-subtitle font-semibold tabular-nums text-ink">
                    {monthName(month)}
                  </b>
                  <button type="button" aria-label="다음 달" disabled={month >= thisMonth} onClick={() => goMonth(addMonths(month, 1))} className={`${ds.button.secondary} w-9 px-0!`}>
                    <span aria-hidden="true">▶</span>
                  </button>
                </div>
                <button type="button" disabled={data === null || codes.state === 'loading'} aria-busy={making} onClick={onExcel} className={ds.button.secondary}>
                  엑셀로 받기
                </button>
              </>
            }
          >
            수입지출
          </PageHeadline>
          <p className="mt-0.5 text-body text-ink-2">의원에 들어온 돈과 나간 돈, 남은 돈을 달마다 봐요.</p>
        </div>
        {/* 안쪽 메뉴 = 시안 B 작은 탭(ds.tabs.pill). 고르기 단추 묶음(aria-pressed) 그대로 */}
        <div role="group" aria-label="수입지출 안쪽 메뉴" className={ds.tabs.pill.row}>
          {VIEWS.map((option) => (
            <button key={option.value} type="button" aria-pressed={option.value === view} onClick={() => goView(option.value)} className={option.value === view ? MENU_ON : MENU}>
              {option.name}
            </button>
          ))}
        </div>
        {body()}
      </div>
      {/* 쪽지 = 공용 알림 띠(ui-mockb AC-17208.2). 실패는 정보(i) 그림 */}
      {note === null ? null : <Toast key={note.n} text={note.text} tone={note.tone === 'good' ? 'ok' : 'info'} />}
    </>
  )
}

const NOTE_MS = 1800

/** 화면 아래 가운데 쪽지 하나. 새 글은 앞 글을 바꾸고 시간을 새로 센다 */
function useNote() {
  const [note, setNote] = useState<{ text: string; tone: 'good' | 'bad'; n: number } | null>(null)
  const say = useCallback<CashSay>((text, tone = 'good') => setNote((prev) => ({ text, tone, n: (prev?.n ?? 0) + 1 })), [])
  useEffect(() => {
    if (note === null) return
    const timer = setTimeout(() => setNote(null), NOTE_MS)
    return () => clearTimeout(timer)
  }, [note])
  return { note, say }
}
