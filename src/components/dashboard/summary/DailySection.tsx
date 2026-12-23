'use client'

import { useId, type ReactNode } from 'react'
import { DeltaText } from '@/components/charts/DeltaText'
import { ds } from '@/components/ui/classes'
import { METRIC_COMPACT, MetricCard } from '@/components/ui/MetricCard'
import type { Delta } from '@/types/analysis'
import type { DayPayload } from '@/types/payload'
import { RISE, riseAt } from './rise'
import { isConnected, type SummarySource } from './source'
import { longDate, ptCount, recentSpark, todayView, type TodayView } from './view'

// 일별 현황 구역(dashboard-ux AC-2707.2·AC-2707.4, 앞 tab-frame REQ-311 '오늘 하루 분석'): DashboardAnalysis에서 나눴다.
// 머리(h2 + 연결 전 칩) → 기준일 묶음 "일별 현황 기준일"(AC-2703.1, 날짜 고르기는 부르는 쪽이 준다) → 숫자 칸 여섯(first90 AC-4404.1, 물리치료 desk-feedback AC-6302.3) → [안내 줄] → 보고 문장 자리(sentence).
// 숫자가 없으면(연결 전·읽는 중·읽지 못함) 칩 + 빈 칸 여섯 + 안내 줄이다(숫자를 지어내지 않는다)
// 시안 B(ui-mockb AC-17204.1·AC-17204.2, design.md §5 3·4, 시안 docs/mockups/ui-glow/b ?p=1 .daily): 제목 줄 왼쪽 h2(+칩) · 오른쪽 기준일 묶음(날짜 고르기),
// 그 아래 떨어진 숫자 카드 여섯(격자 1.17fr repeat(4,1fr) 1.25fr · 사이 13px). 첫 칸은 대표(featured), 마지막 칸(지난주 같은 요일보다)은 늘면 좋음 · 줄면 나쁨 테두리.
// 값이 있는 칸은 공용 MetricCard(0에서 한 번 세기), 값이 없는 칸은 같은 카드 모양에 "–" + 지금 글이다. 작은 선은 신환 · 90일초진 · 재진 · 물리치료 칸에만,
// 손에 든 진료일 최근 7개의 같은 숫자로 그린다(recentSpark — 모르면 없음). 카드는 160 + i·83ms에 떠오른다(AC-17204.5)

export const SECTION = 'mt-12 border-t border-line-strong pt-5 max-md:mt-8 max-md:pt-4' // 메모 §3 '덩어리 사이'
export const SECTION_HEAD = 'mb-4 flex flex-wrap items-center gap-3'
export const SECTION_TITLE = 'text-title font-semibold text-ink'
// 보조 글(안내 줄, ui-90 AC-414.6): small(13px) muted + 시안 최대 40em(520px)에 가장 가까운 4px 단위 폭 단계
export const NOTE = 'text-small text-muted max-w-130'
export const NO_DATA = '자료 없음'
/**
 * 숫자 줄 아래 안내 줄의 보고 문장 글. when = '연결하면'·'읽기가 끝나면'.
 * 받는 사람은 병원 호칭이다(clinic-profile AC-6606.3). 호칭은 BitDashboard가 병원 정보에서 읽어(세 가지 가운데 하나) emptyNote로 넘긴다(기본 '원장님').
 * 이 폴더는 정해 둔 곳만 불러와서(DashboardAnalysis.test AC-311.8) 호칭 타입 대신 글자로 받는다
 */
export const sentenceNote = (when: string, honorific: string = '원장님') => `${when} 이 숫자로 ${honorific} 보고 문장을 만들어 숫자 칸 아래에 보여 드려요.`

const LAST_WEEK_LABEL = '지난주 같은 요일보다'
// 90일초진 칸 (first90 AC-4404.1, 첫 시안 docs/mockups/first90/index.html). 칸 아래 글은 지금처럼 없고, 그날 90일초진을 모를 때만 두 글이다(design.md 8)
const F90_LABEL = '90일초진'
const F90_UNKNOWN = '새 도우미(0.7.0)면 나와요'
const RETURNING_NOTE = '90일초진 포함'
// 물리치료 칸 (desk-feedback AC-6302.3, 시안 docs/mockups/desk-feedback/index.html ②). 기준 = 수납일지 [설정] 물리치료 묶음(수납일지 '물리치료' 칸과 같음).
// 칸 아래 글은 없다(시안의 '재진 중'은 넣지 않음, requirements.md '시안과 다르게 정한 것'). 묶음을 안 골랐으면 값 대신 안내 글이다
const PT_LABEL = '물리치료'
const PT_UNSET = '수납일지 설정에서 묶음을 고르면 나와요'
// 의사랑 의원(uisarang-upload AC-8811.4, requirements.md '셀 수 없음 안내' 작은 숫자 칸): 90일초진·물리치료는 의사랑 엑셀로 셀 수 없어 "–" + 이 글(까닭 없음).
// 이 폴더는 정해 둔 곳만 불러와서(DashboardAnalysis.test AC-311.8) 글을 여기 상수로 둔다
const UIS_CANNOT = '의사랑 엑셀로는 셀 수 없어요'
const UIS_CELL: Pick<CountCell, 'value' | 'emptyText'> = { value: null, emptyText: UIS_CANNOT }
// 숫자 카드 줄(시안 .metrics): 숫자가 있든 없든 여섯 칸(first90 AC-4404.1, desk-feedback AC-6302.3·AC-6302.4).
// 768px 미만은 2열 3줄(mobile-ui AC-18701.1, DOM 차례 그대로) · 사이 10px. 768px 이상은 그대로 한 줄 여섯 칸이다
export const METRIC_ROW = 'grid grid-cols-[1.17fr_repeat(4,1fr)_1.25fr] gap-3.25 max-md:grid-cols-2 max-md:gap-2.5'
// 끝에 매출 카드가 있는 일곱 칸(dash-money AC-18704.1): 금액 글이 긴 마지막 칸이 가장 넓다. 980px보다 좁은 태블릿은 세 자리 숫자가 칸을 넘지 않게 글자만 폭을 따라 줄고, 768px 미만은 같은 2열이다
export const METRIC_ROW_SALES = 'grid grid-cols-[1.1fr_repeat(4,1fr)_1.3fr_1.45fr] gap-3.25 md:max-lg:[--fs-metric:clamp(26px,3.47vw,34px)] md:max-lg:[--fs-title:clamp(15px,2.04vw,20px)] max-md:grid-cols-2 max-md:gap-2.5'
// 오늘 하루 덩어리(시안 .daily, 카드가 아니다): 머리 줄과 알림 아래
export const DAILY = 'mt-6 max-md:mt-5'
// 제목 줄(시안 .between.panel-title): 왼쪽 제목 · 오른쪽 기준일 묶음, 아래 17px
export const DAILY_HEAD = 'mb-4.25 flex min-h-7.5 flex-wrap items-center justify-between gap-x-4 gap-y-2'

// 지난주 칸 앞의 숫자 칸 하나: 값("명") + [칸 아래 글]. emptyText 없음 = 기본 '자료 없음'
export type CountCell = { label: string; value: number | null; emptyText?: string; note?: string }


/** 큰 칸 등장 차례(ui-glow AC-17112.5): 머리말(data-rise="0") 다음 큰 칸들이 "1"~"5". 시안 B 대시보드는 ms 늦춤(rise.ts)으로 바꿨다 */
export type RiseStep = '1' | '2' | '3' | '4' | '5'

export type DailySectionProps = {
  today: string
  source: SummarySource
  /** 고른 날(bit-dashboard AC-605.3). 없으면 오늘이다 */
  day?: string
  emptyChip?: string
  emptyText?: string
  /** 숫자 줄 아래 안내 줄. null이면 없다 */
  emptyNote?: string | null
  /** 날짜 고르기(숫자가 있을 때만). 주면 "일별 현황 기준일" 묶음 안에 그린다 */
  dateLine?: ReactNode
  /** 숫자 줄 끝(일곱째 칸)의 매출 카드(dash-money AC-18704.1). 이 폴더는 통계 코드를 부르지 않아 부르는 쪽이 만들어 준다. 없으면 여섯 칸 */
  sales?: ReactNode
  /** 숫자 칸 아래 보고 문장(ReportBlock) */
  sentence?: ReactNode
  /** 물리치료 묶음 열쇠(desk-feedback AC-6302.3). undefined = 모름(설정·묶음을 못 읽음 → '자료 없음'), null = 수납일지 설정에서 안 고름(안내 글) */
  ptKey?: string | null
  /** 의사랑 의원(uisarang-upload AC-8811.4): 90일초진·물리치료 칸은 셀 수 없음이다(숫자가 있을 때). 기본 거짓 = 지금 그대로 */
  uis?: boolean
  /** 덩어리 등장: ms(ui-mockb AC-17204.5, 시안 .daily 35ms) 또는 옛 차례 글자(ui-glow AC-17112.5). 주지 않으면 덩어리에는 data-rise가 없다 — 숫자 카드는 늘 160 + i·83ms */
  rise?: number | RiseStep
}

export function DailySection({
  today,
  source,
  day = today,
  emptyChip = '비트 PC 연결 전',
  emptyText = '연결하면 보여요',
  emptyNote = sentenceNote('연결하면'),
  dateLine,
  sales,
  sentence,
  ptKey,
  uis = false,
  rise,
}: DailySectionProps) {
  const todayId = useId()
  const dateId = useId()
  const days = isConnected(source) ? source.days : null
  const past = day !== today
  return (
    <section aria-labelledby={todayId} className={DAILY} {...(typeof rise === 'string' ? { 'data-rise': rise } : riseAt(rise))}>
      <div className={DAILY_HEAD}>
        <div className="flex flex-wrap items-center gap-3">
          <h2 id={todayId} className={ds.panelTitle}>
            {past ? `${longDate(day)} 하루 분석` : '오늘 하루 분석'}
          </h2>
          {days === null && <span className={ds.chip.neutral}>{emptyChip}</span>}
        </div>
        {/* 기준일 묶음(AC-2703.1): 이름이 그룹의 이름이고, 적용 범위 글을 옆에 둔다. 기간별 흐름의 "추이 조회 기간"과 따로다. 시안처럼 제목 줄 오른쪽.
            768px 미만은 제목 아래 온 폭 · 왼쪽 정렬(mobile-ui AC-18702.2) */}
        {dateLine != null && (
          <div role="group" aria-labelledby={dateId} className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 max-md:w-full max-md:justify-start">
            <span id={dateId} className="text-small font-medium text-muted">
              일별 현황 기준일
            </span>
            {dateLine}
            <span className="text-small text-muted">{`숫자 ${sales ? 7 : 6}개와 보고 문장에 적용`}</span>
          </div>
        )}
      </div>
      <TodayNumbers
        view={days === null ? null : todayView(day, days)}
        emptyText={emptyText}
        past={past}
        pt={days === null ? null : ptCell(day, days, ptKey)}
        uis={uis && days !== null}
        sparks={days === null ? null : sparksOf(day, days, ptKey, uis)}
        sales={sales}
      />
      {days === null && emptyNote !== null && <p className={`mt-3 ${NOTE}`}>{emptyNote}</p>}
      {sentence}
    </section>
  )
}

// 작은 선(AC-17204.2, 시안 '최근 7회 진료일 추이'): 칸 이름 → 최근 진료일 7개의 같은 숫자. 첫 칸 · 마지막 칸에는 없다.
// 의사랑은 90일초진 · 물리치료를 셀 수 없어 없고, 물리치료는 묶음을 골랐을 때만이다
type Sparks = Partial<Record<string, number[] | null>>
function sparksOf(day: string, days: readonly DayPayload[], ptKey: string | null | undefined, uis: boolean): Sparks {
  return {
    신환: recentSpark(days, day, (row) => row.totals.newPatients),
    [F90_LABEL]: uis ? null : recentSpark(days, day, (row) => row.totals.first90),
    재진: recentSpark(days, day, (row) => row.totals.returning),
    [PT_LABEL]: uis || typeof ptKey !== 'string' ? null : recentSpark(days, day, (row) => row.groups.find((group) => group.id === ptKey)?.patients ?? 0),
  }
}

// 물리치료 칸 값(AC-6302.3): 열쇠를 모르면(undefined) 기본 '자료 없음', 안 골랐으면(null) 안내 글, 아니면 그날 줄 숫자(ptCount).
// 그날 줄이 없으면 ptCount가 null이라 '자료 없음'이다(countCells가 다른 칸과 같이 정한다)
type PtCell = Pick<CountCell, 'value' | 'emptyText'>
function ptCell(day: string, days: readonly DayPayload[], ptKey: string | null | undefined): PtCell {
  if (ptKey === undefined) return { value: null }
  if (ptKey === null) return { value: null, emptyText: PT_UNSET }
  return { value: ptCount(day, days, ptKey) }
}

// 숫자 칸(지난주 칸 앞). 숫자 없음(view null) = 같은 다섯(환자 수 · 신환 · 90일초진 · 재진 · 물리치료), 칸마다 emptyText(AC-4404.1·AC-6302.3).
// 숫자 있음 = 환자 수 · 신환 · 90일초진 · 재진 · 물리치료(AC-4404.1·AC-6302.3): 그날 first90이 있으면 그 값과 returning, 없으면 90일초진 "–" + 안내 글, 재진은 지금 값 + "90일초진 포함".
// 그날 줄이 없으면(counts null) 다섯 모두 기본 '자료 없음'이다(물리치료 묶음을 안 골랐어도).
// 의사랑(uis, uisarang-upload AC-8811.4)이면 90일초진·물리치료 두 칸은 그날 줄과 상관없이 셀 수 없음이고, 재진 칸은 지금처럼(first90이 없어 "90일초진 포함")이다
function countCells(first: string, view: TodayView | null, emptyText: string, pt: PtCell | null, uis: boolean): CountCell[] {
  const cells = baseCells(first, view, emptyText, pt)
  return uis ? cells.map((cell) => (cell.label === F90_LABEL || cell.label === PT_LABEL ? { label: cell.label, ...UIS_CELL } : cell)) : cells
}

/** 숫자가 있는 날의 칸 다섯(환자 수 · 신환 · 90일초진 · 재진 · 물리치료). 폰 대시보드 묶음(phone/PhoneBoard, specs/phone-app AC-19306.3)이 PC 카드와 같은 셈을 쓴다 */
export function dayCells(today: string, day: string, days: readonly DayPayload[], ptKey: string | null | undefined, uis: boolean): CountCell[] {
  return countCells(day === today ? '오늘 환자 수' : '환자 수', todayView(day, days), NO_DATA, ptCell(day, days, ptKey), uis)
}

function baseCells(first: string, view: TodayView | null, emptyText: string, pt: PtCell | null): CountCell[] {
  if (view === null) return [first, '신환', F90_LABEL, '재진', PT_LABEL].map((label) => ({ label, value: null, emptyText }))
  const { counts } = view
  if (counts === null) return [first, '신환', F90_LABEL, '재진', PT_LABEL].map((label) => ({ label, value: null }))
  const head = [
    { label: first, value: counts.patients },
    { label: '신환', value: counts.newPatients },
  ]
  const ptLast: CountCell = { label: PT_LABEL, ...(pt ?? { value: null }) }
  if (counts.first90 === undefined) {
    return [...head, { label: F90_LABEL, value: null, emptyText: F90_UNKNOWN }, { label: '재진', value: counts.returning, note: RETURNING_NOTE }, ptLast]
  }
  return [...head, { label: F90_LABEL, value: counts.first90 }, { label: '재진', value: counts.returning }, ptLast]
}

// 숫자 줄: 숫자 칸 + 지난주 같은 요일보다 [+ 매출 카드]. view null = 숫자 없음(칸마다 emptyText). pt = 물리치료 칸 값(숫자가 없으면 null).
// past = 지난 날짜(AC-605.3·AC-605.4): 첫 칸 이름이 "환자 수"이고, 그 날은 끝나기를 기다릴 날이 아니라 비교할 수 없으면 "자료 없음"이다
function TodayNumbers({
  view,
  emptyText,
  past,
  pt,
  uis,
  sparks,
  sales,
}: {
  view: TodayView | null
  emptyText: string
  past: boolean
  pt: PtCell | null
  uis: boolean
  sparks: Sparks | null
  sales: ReactNode
}) {
  const cells = countCells(past ? '환자 수' : '오늘 환자 수', view, emptyText, pt, uis)
  const last = cells.length

  return (
    <div className={sales ? METRIC_ROW_SALES : METRIC_ROW}>
      {cells.map(({ label, value, emptyText: empty, note }, i) =>
        value === null ? (
          <EmptyMetric key={label} label={label} text={empty ?? NO_DATA} index={i} />
        ) : (
          <MetricCard
            key={label}
            label={label}
            value={value}
            unit="명"
            sub={note}
            spark={sparks?.[label] ?? undefined}
            featured={i === 0}
            delay={RISE.metric(i)}
            compact
          />
        ),
      )}
      {view?.compare.kind === 'delta' ? (
        <DeltaMetric delta={view.compare.delta} weekday={view.compare.weekday} index={last} tight={Boolean(sales)} />
      ) : (
        <EmptyMetric
          label={LAST_WEEK_LABEL}
          text={view === null ? emptyText : view.compare.kind === 'no-last-week' ? '지난주 자료가 없어요' : past ? NO_DATA : '오늘 진료가 끝나면 비교해요'}
          index={last}
        />
      )}
      {sales}
    </div>
  )
}

// 값이 없는 숫자 카드: MetricCard와 같은 카드 모양(첫 칸 대표 · 마우스 빛 · 등장, 폰 좁은 카드 METRIC_COMPACT도 같음)에 이름 → "–"(muted) → 그 칸 글. 숫자를 지어내지 않는다
// featured · className은 매출 카드 · 처방 묶음 줄(live/MoneySection, dash-money)이 쓴다
export function EmptyMetric({ label, text, index, featured = index === 0, className = '' }: { label: string; text: string; index: number; featured?: boolean; className?: string }) {
  return (
    <div
      data-track=""
      data-featured={featured ? '' : undefined}
      {...riseAt(RISE.metric(index))}
      className={`${ds.metric.card} ${METRIC_COMPACT.card} ${featured ? ds.metric.featured : ds.metric.plain} ${className}`}
    >
      <p className={`${ds.metric.label} ${METRIC_COMPACT.label}`}>{label}</p>
      <p className={`${ds.metric.number} ${METRIC_COMPACT.number} text-muted`}>–</p>
      <p className={ds.metric.sub}>{text}</p>
    </div>
  )
}

// 지난주 칸(마지막 칸)의 값이 증감일 때. MetricCard의 값은 숫자 하나라 증감을 값으로 쓸 수 없어 같은 카드 모양으로 따로 둔다:
// 이름 → 값 줄(DeltaText — 화살표 꾸밈 12px + 화면 읽기 글자 + 증감 글자, KpiStat 증감 줄과 같은 부품·색 규칙, dashboard-ux AC-2706.4) → "지난주 {요일}요일".
// 테두리(시안 .metric.positive · .negative): 늘었으면 좋음, 줄었으면 나쁨, 같거나 견줄 수 없으면 보통
// 매출 카드까지 일곱 칸이면(tight) 칸이 좁아 늘고 준 글을 768px 이상에서 한 단계 작게 하고, 화살표가 혼자 한 줄을 차지하지 않게 한다. 폰은 그대로다(dash-money 기본값)
const DELTA_VALUE = 'mt-2 mb-1.5 flex flex-wrap items-center gap-x-1 text-heading font-semibold tabular-nums'

function deltaEdge(delta: Delta): string {
  if (delta.kind !== 'change' || delta.diff === 0) return ds.metric.plain
  return delta.diff > 0 ? ds.edge.positive : ds.edge.negative
}

function DeltaMetric({ delta, weekday, index, tight }: { delta: Delta; weekday: string; index: number; tight: boolean }) {
  const small = tight && delta.kind === 'change' && delta.diff !== 0
  return (
    <div data-track="" {...riseAt(RISE.metric(index))} className={`${ds.metric.card} ${METRIC_COMPACT.card} ${deltaEdge(delta)}`}>
      <p className={`${ds.metric.label} ${METRIC_COMPACT.label}`}>{LAST_WEEK_LABEL}</p>
      <DeltaText delta={delta} unit="명" className={small ? `${DELTA_VALUE} md:flex-nowrap md:text-title` : DELTA_VALUE} arrow={12} />
      <p className={ds.metric.sub}>{`지난주 ${weekday}요일`}</p>
    </div>
  )
}
