import type { ReactNode } from 'react'
import { Kpis } from '@/components/cashbook/parts/Kpis'
import { addMonths } from '@/lib/analytics/dates'
import { dayName, monthShort, pointText, ratioOf, ratioText, shortWon } from '@/lib/cashbook/format'
import { chartMonths, diff, monthSum, type MonthDiff } from '@/lib/cashbook/month'
import type { CareCodes, CashData, CashView, MonthSum } from '@/types/cashbook'
import { Compared, spentOf, UNKNOWN } from './bits'
import { GapBand } from './GapBand'
import { CostTable, IncomeTable } from './MoneyTables'
import { MoneyBars, RatioLine } from './MonthCharts'
import { TopCare } from './TopCare'

// 한눈에(specs/cashbook AC-13508.2 · AC-13508.3 · AC-13508.5, design.md §6 · §7, 시안 docs/mockups/cashbook ?s=home · dec).
// 셈은 lib/cashbook이 하고 여기서는 글과 자리만 정한다. 폰 · 태블릿에서는 두 칸을 위아래로 놓는다(phone-text)

type HomeViewProps = { data: CashData; month: string; today: string; codes: CareCodes; onMonth(month: string): void; onView(view: CashView): void }

// 옆으로 밀리는 칸은 초점 고리가 가장자리에서 잘린다 → 4px 안쪽에 그린다.
// relative: 칸 안 화면 읽기용 글(sr-only)이 이 칸을 기준으로 놓여 폰에서 문서를 넓히지 않는다(mobile-ui AC-18705.4)
const SCROLL = 'relative -m-1 min-w-0 overflow-x-auto p-1'

export function HomeView({ data, month, today, codes, onMonth, onView }: HomeViewProps) {
  const prev = addMonths(month, -1)
  const sum = monthSum(data, month, today)
  const gap = diff(sum, monthSum(data, prev, today))
  const months = chartMonths(month, today).map((m) => monthSum(data, m, today))
  return (
    <>
      <GapBand sum={sum} today={today} />
      <Kpis label={`${monthShort(month)} 숫자`} items={kpisOf(sum, gap, prev)} />
      <div className={SCROLL}>
        <div className="grid min-w-220 not-print:max-lg:min-w-0 grid-cols-[minmax(0,7fr)_minmax(0,5fr)] not-print:max-lg:grid-cols-1 gap-x-12 not-print:max-lg:gap-y-8">
          <CostTable sum={sum} gap={gap} prev={prev} />
          <div className="min-w-0">
            <MoneyBars months={months} selected={month} onMonth={onMonth} />
            <IncomeTable sum={sum} />
          </div>
        </div>
      </div>
      <div className={SCROLL}>
        <div className="grid min-w-220 not-print:max-lg:min-w-0 grid-cols-2 not-print:max-lg:grid-cols-1 gap-x-12 not-print:max-lg:gap-y-8 border-t border-line pt-6">
          <RatioLine months={months} selected={month} />
          <TopCare data={data} month={month} codes={codes} onCare={() => onView('care')} />
        </div>
      </div>
    </>
  )
}

type Kpi = { name: string; value: ReactNode; unit?: string; note: ReactNode }

/** 이번 달은 견주지 않고 어디까지 들어온 숫자인지 말한다. 모르는 값은 '–'와 무엇을 적으면 보이는지 */
function kpisOf(sum: MonthSum, gap: MonthDiff, prev: string): Kpi[] {
  const { current, income, sales, left, ratio, staffKnown } = sum
  const out = spentOf(sum)
  const part = sum.salesHole !== null
  const until = sum.salesUntil === null ? '' : `${dayName(sum.salesUntil)}까지`
  const won = (n: number) => `${shortWon(n)}원`
  const kpi = (name: string, value: string | null, unit: string, note: ReactNode): Kpi => (value === null ? { name, value: UNKNOWN, note } : { name, value, unit, note })
  const money = (n: number | null) => (n === null ? null : shortWon(n))
  const compared = (n: number | null, text: (gap: number) => string, upIsBad: boolean) => <Compared gap={n} text={text} upIsBad={upIsBad} prev={prev} />

  const incomeNote = income === null ? '매출이 들어오면 보여요' : part ? '빠진 날이 있어요' : current ? until : compared(gap.income, won, false)
  const outNote =
    out === null ? '아직 적은 돈이 없어요' : !staffKnown ? '직원 급여 빼고' : current ? '직원 급여까지 넣었어요' : compared(gap.out, won, true)
  const share = left === null || income === null ? null : ratioOf(left, income)
  const leftNote =
    left !== null ? (
      <>
        {share === null ? null : `들어온 돈의 ${ratioText(share)} · `}
        {compared(gap.left, won, false)}
      </>
    ) : !staffKnown ? (
      '급여를 적으면 보여요'
    ) : current ? (
      '달이 끝나면 보여요'
    ) : part ? (
      '매출이 다 들어오면 보여요'
    ) : (
      '매출이 들어오면 보여요'
    )
  const ratioNote =
    ratio !== null ? (current ? until : compared(gap.ratio, pointText, true)) : part ? '매출이 다 들어오면 보여요' : sales !== null && sum.material === null ? '재료비가 들어오면 보여요' : '매출이 들어오면 보여요'
  return [
    kpi('들어온 돈', money(income), '원', incomeNote),
    kpi('나간 돈', money(out), '원', outNote),
    kpi('남은 돈', money(left), '원', leftNote),
    kpi('재료비 비율', ratio === null ? null : ratioText(ratio).replace('%', ''), '%', ratioNote),
  ]
}
