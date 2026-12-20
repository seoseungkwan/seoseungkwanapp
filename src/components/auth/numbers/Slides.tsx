import { createContext, Fragment, useContext, useId, type CSSProperties, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import {
  BUSY_DAYS,
  BUSY_HOURS,
  EXAMPLE_LABEL,
  INJECTION_PREV_SHARE,
  NEW_PATIENTS,
  PATIENT_TOP,
  PERIOD,
  REVENUE,
  REVENUE_SPLIT,
  REVENUE_TOP,
  REVISIT,
  REVISIT_BY_RX,
  RX,
  RX_TOTAL,
  SIX_MONTHS,
  SLIDE_NAMES,
  TOTAL_PATIENTS,
  VISIT_GRID,
  VISIT_MONTHS,
  VISIT_RANGE,
  VISITS,
  busiest,
  busyAt,
  busyLabel,
  deltaChip,
  fmt,
  pointChip,
  returning,
  rxShare,
  signedRate,
  visitHeadline,
  type Chip,
} from './data'

// 숫자로 보는 우리 의원 — 여섯 장 (login-numbers REQ-9803·AC-9805.2, design.md '파일'·'색·글자'). 짜임·글자·값은 승인 시안
// docs/mockups/login-numbers/index.html 그대로다. 받는 것도 훅도 없고 서버에서 그대로 그린다: 1장이 ln-on ln-go(끝 모습), 나머지 장은 inert.
// 지금 장·움직임 이름·숫자 글은 NumbersShow가 바꾼다. 큰 숫자 칸은 data-to(끝 값)를 갖고 글은 끝 값으로 그린다.
// 그래프 부품은 ln-* 이름과 값(--h 높이·--w 폭·--p 도넛 조각·--a 진하기·--d 지연)만 가진다 — 움직임은 globals.css가 한다.
// 색은 토큰 클래스만(svg는 currentColor). 그림(svg)은 모두 aria-hidden.
// 시안과 다른 점(앱 규칙): 그래프 글 11px → caption 12px, 단위 15px → lead 16px, 굵기 700 → 600(앱 글꼴은 400·500·600),
// 흐린 글자(faint) → muted(글자 대비), 그림자 고리 → outline, 선 그래프 아래 그라데이션 → 옅은 면, 휴진 빗금 → svg 선
// login-report(REQ-13103): 1장은 큰 문장이 먼저이고, 장마다 작은 머리 글 오른쪽에 '예시 데이터' 칩이 있다. 방향 글(늘었어요·줄었어요)도 자료에서 정한다

const N = SLIDE_NAMES.length
const COMPARE = `${PERIOD} · 10월과 비교`
const two = (n: number) => n.toFixed(2)
// 움직임 값(--h·--w·--p·--a·--d)만 담은 style
const vars = (values: Record<string, string>) => values as CSSProperties

const grew = (now: number, prev: number) => (now >= prev ? '늘었어요' : '줄었어요')

// 미리보기에서는 탭 줄에 한 번, 단독 슬라이드쇼에서는 장마다 '예시 데이터'를 붙인다.
const Preview = createContext(false)

function Eyebrow({ children }: { children: string }) {
  const preview = useContext(Preview)
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-caption text-muted">{children}</p>
      {!preview && <span className={ds.chip.accent}>{EXAMPLE_LABEL}</span>}
    </div>
  )
}

// ── 장 머리: 작은 머리 글 · 제목 · 큰 숫자 줄 · 아래 글
function Head({ eyebrow, title, children, note }: { eyebrow: string; title: string; children: ReactNode; note?: string }) {
  return (
    <div>
      <Eyebrow>{eyebrow}</Eyebrow>
      <p className="mt-0.5 text-body font-semibold text-ink-2">{title}</p>
      {children}
      {note !== undefined && <p className="mt-0.5 text-small text-muted">{note}</p>}
    </div>
  )
}

function DeltaChip({ chip }: { chip: Chip }) {
  return <span className={`${chip.up ? ds.chip.positive : ds.chip.negative} ml-1 self-center`}>{chip.text}</span>
}

// 큰 숫자 + 단위 + 칩
function Big({ to, unit, chip }: { to: number; unit: string; chip: ReactNode }) {
  return (
    <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
      <span data-to={to} className="text-display-m font-semibold">
        {fmt(to)}
      </span>
      <span className="text-lead font-semibold text-ink-2">{unit}</span>
      {chip}
    </div>
  )
}

// ── 1장: 12달 선 그래프. 가로 1~99, 세로 96(아래)~8(위) 안에 그린다(viewBox 100)
const X = (i: number) => 1 + (i / (VISITS.length - 1)) * 98
const Y = (v: number) => 96 - ((v - VISIT_RANGE.lo) / (VISIT_RANGE.hi - VISIT_RANGE.lo)) * 88
const LAST = VISITS.length - 1
const POINTS = VISITS.map((v, i) => `${two(X(i))},${two(Y(v))}`)
const LINE = `M${POINTS.join(' L')}`
const AREA = `${LINE} L${two(X(LAST))},100 L${two(X(0))},100 Z`

// 시안의 curve처럼 각 달 양옆의 제어점을 월 간격의 38%만큼 수평으로 뻗는다.
const DX = (X(1) - X(0)) * 0.38
const CURVE = VISITS.map((value, i) => i === 0 ? `M${POINTS[0]}` :
  `C${two(X(i - 1) + DX)},${two(Y(VISITS[i - 1]!))} ${two(X(i) - DX)},${two(Y(value))} ${POINTS[i]}`).join(' ')

function PreviewLine() {
  const id = useId()
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="absolute inset-0 size-full overflow-visible"
      style={{ '--draw-at': '520ms' } as CSSProperties}
    >
      <defs>
        <linearGradient id={`${id}-area`} x2="0" y2="1">
          <stop stopColor="var(--accent)" stopOpacity=".29" />
          <stop offset=".72" stopColor="var(--chart-5)" stopOpacity=".11" />
          <stop offset="1" stopColor="var(--chart-3)" stopOpacity=".02" />
        </linearGradient>
        <linearGradient id={`${id}-line`}>
          <stop stopColor="var(--accent-strong)" />
          <stop offset=".42" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--chart-5)" />
        </linearGradient>
      </defs>
      <path data-fill d={`${CURVE} L${two(X(LAST))},100 L${two(X(0))},100 Z`} fill={`url(#${id}-area)`} />
      <path data-draw data-line-grad d={CURVE} pathLength="1" fill="none" stroke={`url(#${id}-line)`} strokeWidth="3.3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <path data-trace d={CURVE} pathLength="1" fill="none" stroke="currentColor" strokeWidth="4.4" strokeLinecap="round" vectorEffect="non-scaling-stroke" className="text-ink opacity-0" />
    </svg>
  )
}

function VisitsLine() {
  const preview = useContext(Preview)
  const at = { left: `${two(X(LAST))}%`, top: `${two(Y(VISITS[LAST]))}%` }
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[40px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto]">
      <div className="relative col-start-2">
        {VISIT_GRID.map((g) => (
          <div key={g} className="absolute inset-x-0 border-t border-dashed border-line" style={{ top: `${two(Y(g))}%` }}>
            <span className="absolute right-full -top-2 mr-2 whitespace-nowrap text-caption text-muted">{fmt(g)}</span>
          </div>
        ))}
        {preview ? <PreviewLine /> : (
          <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="ln-line absolute inset-0 size-full overflow-visible text-accent">
            <path d={AREA} fill="currentColor" fillOpacity="0.1" />
            <path d={LINE} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        <span className="absolute" style={at}>
          <span
            data-pulse={preview ? '' : undefined}
            className={`${preview ? '' : 'ln-dot'} absolute top-0 left-0 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-float border-2 border-surface bg-accent outline-1 outline-accent`}
          />
        </span>
        <span className="absolute" style={at}>
          <span className={`ln-tip absolute right-0 bottom-3 whitespace-nowrap rounded-control px-2 py-1 text-caption font-semibold ${ds.tone.toast}`}>
            {VISIT_MONTHS[LAST]} {fmt(VISITS[LAST])}명
          </span>
        </span>
      </div>
      <div className="col-start-2 mt-2 flex justify-between">
        {VISIT_MONTHS.map((m, i) => (
          <span key={m} className={`text-caption ${i === LAST ? 'font-semibold text-accent' : 'text-muted'}`}>
            {m}
          </span>
        ))}
      </div>
    </div>
  )
}

// ── 2·3장: 6달 막대(위에 값 글, 아래 달). 막대 높이는 --h, 차례대로 0.09s씩 늦게
const NOW = SIX_MONTHS.length - 1
const barDelay = (i: number) => `${i * 90}ms`

function Columns({ values, bar }: { values: readonly number[]; bar: (value: number, i: number) => ReactNode }) {
  return (
    <>
      <div className="flex min-h-0 flex-1 items-end gap-3 border-b border-line-strong px-1">
        {values.map((value, i) => (
          <div key={SIX_MONTHS[i]} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span className={`ln-val whitespace-nowrap text-caption ${i === NOW ? 'font-semibold text-ink' : 'text-muted'}`} style={vars({ '--d': barDelay(i) })}>
              {fmt(value)}
            </span>
            {bar(value, i)}
          </div>
        ))}
      </div>
      <div className="flex gap-3 px-1 pt-1.5">
        {SIX_MONTHS.map((m, i) => (
          <span key={m} className={`min-w-0 flex-1 text-center text-caption ${i === NOW ? 'font-semibold text-accent' : 'text-muted'}`}>
            {m}
          </span>
        ))}
      </div>
    </>
  )
}

const BAR = 'ln-bar flex w-full max-w-10 flex-col overflow-clip'

function PatientBar(total: number, i: number) {
  return (
    <div className={BAR} style={vars({ '--h': `${two((total / PATIENT_TOP) * 88)}%`, '--d': barDelay(i) })}>
      <span className="shrink-0 bg-accent" style={{ height: `${two((NEW_PATIENTS[i]! / total) * 100)}%` }} />
      <span className="flex-1 bg-chart-3" />
    </div>
  )
}

function RevenueBar(value: number, i: number) {
  return <div className={`${BAR} ${i === NOW ? 'bg-accent' : 'bg-chart-2'}`} style={vars({ '--h': `${two((value / REVENUE_TOP) * 88)}%`, '--d': barDelay(i) })} />
}

function Swatch({ color }: { color: string }) {
  return <span aria-hidden="true" className={`size-2 ${color}`} />
}

// ── 3장: 급여·비급여 비율 띠
const REVENUE_NOW = REVENUE[NOW]
const share = (part: number) => `${((part / REVENUE_NOW) * 100).toFixed(1)}%`

// ── 4장: 도넛(r 48, 둘레 100). 조각 사이 0.6, 위(12시)부터 시계 방향
const RX_STROKE = ['text-cat-1', 'text-cat-2', 'text-cat-3', 'text-cat-4', 'text-cat-5']
const RX_FILL = ['bg-cat-1', 'bg-cat-2', 'bg-cat-3', 'bg-cat-4', 'bg-cat-5']
const RX_SHARES = RX.map((r) => rxShare(r.count))
const RX_STARTS = RX_SHARES.map((_, i) => RX_SHARES.slice(0, i).reduce((sum, p) => sum + p, 0))

function RxDonut() {
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[180px_minmax(0,1fr)] items-center gap-6">
      <div className="relative size-45">
        <svg aria-hidden="true" viewBox="0 0 120 120" className="size-full -rotate-90">
          <circle cx="60" cy="60" r="48" fill="none" stroke="currentColor" strokeWidth="18" className="text-canvas" />
          {RX.map((r, i) => (
            <circle
              key={r.name}
              cx="60"
              cy="60"
              r="48"
              fill="none"
              stroke="currentColor"
              strokeWidth="18"
              pathLength="100"
              strokeDashoffset={-RX_STARTS[i]!}
              className={`ln-seg ${RX_STROKE[i]}`}
              style={vars({ '--p': `${RX_SHARES[i]! - 0.6}`, '--d': `${150 + i * 220}ms` })}
            />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span data-to={RX_TOTAL} className="text-title font-semibold">
            {fmt(RX_TOTAL)}
          </span>
          <span className="text-caption text-muted">처방 건수</span>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        {RX.map((r, i) => (
          <div
            key={r.name}
            className="ln-fade grid grid-cols-[10px_minmax(0,1fr)_auto_auto] items-center gap-2 border-b border-line py-1.5 text-small"
            style={vars({ '--d': `${300 + i * 120}ms` })}
          >
            <span aria-hidden="true" className={`size-2.5 ${RX_FILL[i]}`} />
            <span>{r.name}</span>
            <span className="text-right font-semibold">{RX_SHARES[i]}%</span>
            <span className="min-w-13 text-right text-caption text-muted">{fmt(r.count)}건</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── 5장: 요일 × 시간 칸. 진하기 --a = 0.12 + 값/최대 × 0.88, 물결 지연 --d = 열 0.06s + 줄 0.04s
const BUSIEST = busiest()
// 휴진 빗금: 45° 선(굵기 3, 간격 4)을 패턴 없이 path 하나로
const HATCH = Array.from({ length: 16 }, (_, k) => {
  const x = -60 + k * 9.9
  return `M${x.toFixed(1)} 60L${(x + 60).toFixed(1)} 0`
}).join('')

function BusyGrid() {
  return (
    <>
      <div className="grid min-h-0 flex-1 auto-rows-[minmax(0,1fr)] grid-cols-[28px_repeat(9,minmax(0,1fr))] gap-1">
        <span />
        {BUSY_HOURS.map((hour) => (
          <span key={hour} className="self-end text-center text-caption text-muted">
            {hour}시
          </span>
        ))}
        {BUSY_DAYS.map((day, d) => (
          <Fragment key={day}>
            <span className="self-center text-caption text-muted">{day}</span>
            {BUSY_HOURS.map((hour, h) => {
              const value = busyAt(d, h)
              const delay = `${h * 60 + d * 40}ms`
              if (value === null) {
                return (
                  <span key={hour} title="휴진" className="ln-cell relative overflow-clip rounded-control border border-line" style={vars({ '--a': '1', '--d': delay })}>
                    <svg aria-hidden="true" className="absolute inset-0 size-full text-line">
                      <path d={HATCH} fill="none" stroke="currentColor" strokeWidth="3" />
                    </svg>
                  </span>
                )
              }
              const top = d === BUSIEST.day && hour === BUSIEST.hour
              return (
                <span
                  key={hour}
                  className={`ln-cell rounded-control bg-accent${top ? ' outline-2 outline-offset-2 outline-ink' : ''}`}
                  style={vars({ '--a': two(0.12 + (value / BUSIEST.value) * 0.88), '--d': delay })}
                />
              )
            })}
          </Fragment>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-end gap-1.5 text-caption text-muted">
        <span>적음</span>
        <span aria-hidden="true" className="h-2.5 w-3.5 bg-accent opacity-15" />
        <span aria-hidden="true" className="h-2.5 w-3.5 bg-accent opacity-45" />
        <span aria-hidden="true" className="h-2.5 w-3.5 bg-accent opacity-75" />
        <span aria-hidden="true" className="h-2.5 w-3.5 bg-accent" />
        <span>많음</span>
      </div>
    </>
  )
}

// ── 6장: 처방 묶음별 가로 막대와 의원 평균 점선. 막대 칸은 이름 72px · 사이 12px 다음부터 값 44px · 사이 12px 앞까지
const AVERAGE_AT = `calc(84px + (100% - 140px) * ${REVISIT.now / 100})`

function RevisitBars() {
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-center">
      <div className="relative flex flex-col gap-3 pt-2">
        {REVISIT_BY_RX.map((r, i) => (
          <div key={r.name} className="grid grid-cols-[72px_minmax(0,1fr)_44px] items-center gap-3 text-small">
            <span className="text-ink-2">{r.name}</span>
            <span className="relative h-5.5 rounded-control bg-canvas">
              <span
                className={`ln-fill absolute inset-y-0 left-0 rounded-control ${i === 0 ? 'bg-accent' : 'bg-chart-3'}`}
                style={vars({ '--w': `${r.rate}%`, '--d': `${150 + i * 120}ms` })}
              />
            </span>
            <span className="text-right font-semibold">{r.rate}%</span>
          </div>
        ))}
        <span className="absolute top-0.5 -bottom-1.5" style={{ left: AVERAGE_AT }}>
          <span className="ln-fade absolute inset-y-0 left-0 border-l-[1.5px] border-dashed border-ink-2" style={vars({ '--d': '1300ms' })}>
            <span className="absolute -top-4.5 left-0 -translate-x-1/2 whitespace-nowrap text-caption font-semibold text-ink-2">의원 평균 {REVISIT.now}%</span>
          </span>
        </span>
      </div>
    </div>
  )
}

function Chart({ children }: { children: ReactNode }) {
  return <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
}

const VISIT_PREV = VISITS[LAST - 1]
const REVENUE_PREV = REVENUE[NOW - 1]
const INJECTION_NOW = RX_SHARES[1]!

// 1장: 내원 환자 — 큰 문장이 먼저, 수와 전월 대비는 그 아래 한 줄(login-report AC-13103.1)
function VisitsSlide() {
  return (
    <>
      <div>
        <Eyebrow>{COMPARE}</Eyebrow>
        <p className="mt-1 text-display-m font-semibold text-ink">{visitHeadline(VISITS[LAST], VISIT_PREV)}</p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-small text-muted">
          <span>내원 환자</span>
          <span className="text-title font-semibold text-ink">
            <span data-to={VISITS[LAST]}>{fmt(VISITS[LAST])}</span>명
          </span>
          <span aria-hidden="true">·</span>
          <span>전월 대비</span>
          <span className={`text-title font-semibold ${VISITS[LAST] >= VISIT_PREV ? 'text-positive' : 'text-negative'}`}>{signedRate(VISITS[LAST], VISIT_PREV)}</span>
        </div>
      </div>
      <Chart>
        <VisitsLine />
      </Chart>
    </>
  )
}

// 2장: 신환과 재진(숫자 둘)
const PATIENT_NUMBERS = [
  { name: '신환', now: NEW_PATIENTS[NOW], prev: NEW_PATIENTS[NOW - 1] },
  { name: '재진', now: returning(NOW), prev: returning(NOW - 1) },
]

function PatientsSlide() {
  return (
    <>
      <Head eyebrow={COMPARE} title="신환과 재진">
        <div className="mt-1 flex gap-6">
          {PATIENT_NUMBERS.map((row) => (
            <div key={row.name}>
              <span className="block text-caption text-muted">{row.name}</span>
              <span className="flex items-baseline gap-1">
                <span data-to={row.now} className="text-metric font-semibold">
                  {fmt(row.now)}
                </span>
                <span className="text-body font-semibold text-ink-2">명</span>
                <DeltaChip chip={deltaChip(row.now, row.prev)} />
              </span>
            </div>
          ))}
        </div>
      </Head>
      <Chart>
        <div className="mb-2 flex gap-3 text-caption text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Swatch color="bg-accent" />
            신환
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Swatch color="bg-chart-3" />
            재진
          </span>
        </div>
        <Columns values={TOTAL_PATIENTS} bar={PatientBar} />
      </Chart>
    </>
  )
}

// 3장: 매출
function RevenueSlide() {
  return (
    <>
      <Head eyebrow={COMPARE} title="매출" note={`10월 ${fmt(REVENUE_PREV)}만 원보다 ${fmt(Math.abs(REVENUE_NOW - REVENUE_PREV))}만 원 ${grew(REVENUE_NOW, REVENUE_PREV)}`}>
        <Big to={REVENUE_NOW} unit="만 원" chip={<DeltaChip chip={deltaChip(REVENUE_NOW, REVENUE_PREV)} />} />
      </Head>
      <Chart>
        <Columns values={REVENUE} bar={RevenueBar} />
        <div className="mt-3 flex flex-col gap-1.5">
          <div className="flex h-2.5 overflow-clip rounded-float bg-line">
            <span className="ln-fill block bg-accent" style={vars({ '--w': share(REVENUE_SPLIT.covered), '--d': '1100ms' })} />
            <span className="ln-fill block bg-chart-3" style={vars({ '--w': share(REVENUE_SPLIT.uncovered), '--d': '1100ms' })} />
          </div>
          <div className="flex justify-between text-caption text-muted">
            <span>
              급여<span className="ml-1 font-semibold text-ink">{fmt(REVENUE_SPLIT.covered)}만 원</span>
            </span>
            <span>
              비급여<span className="ml-1 font-semibold text-ink">{fmt(REVENUE_SPLIT.uncovered)}만 원</span>
            </span>
          </div>
        </div>
      </Chart>
    </>
  )
}

// 4장: 처방 비중
function RxSlide() {
  return (
    <>
      <Head eyebrow={`${PERIOD} · 처방 ${fmt(RX_TOTAL)}건`} title="처방 비중" note={`${RX[0].name}가 가장 많고, ${RX[1].name}는 10월보다 ${Math.abs(INJECTION_NOW - INJECTION_PREV_SHARE)}%p ${grew(INJECTION_NOW, INJECTION_PREV_SHARE)}`}>
        <Big to={RX_SHARES[0]!} unit="%" chip={<span className={`${ds.chip.accent} ml-1 self-center`}>{RX[0].name}</span>} />
      </Head>
      <Chart>
        <RxDonut />
      </Chart>
    </>
  )
}

// 5장: 붐비는 시간
function BusySlide() {
  return (
    <>
      <Head eyebrow={`${PERIOD} · 요일·시간별 평균`} title="붐비는 시간" note={`한 시간에 평균 ${fmt(BUSIEST.value)}명이 와요`}>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
          <span className="text-display-m font-semibold">{busyLabel(BUSIEST)}</span>
        </div>
      </Head>
      <Chart>
        <BusyGrid />
      </Chart>
    </>
  )
}

// 6장: 재방문
function RevisitSlide() {
  return (
    <>
      <Head eyebrow={COMPARE} title="한 달 안에 다시 온 환자" note={`${REVISIT_BY_RX[0].name} 환자가 가장 많이 다시 와요`}>
        <Big to={REVISIT.now} unit="%" chip={<DeltaChip chip={pointChip(REVISIT.now, REVISIT.prev)} />} />
      </Head>
      <Chart>
        <RevisitBars />
      </Chart>
    </>
  )
}

const BODIES = [VisitsSlide, PatientsSlide, RevenueSlide, RxSlide, BusySlide, RevisitSlide]

export function Slides({ preview = false }: { preview?: boolean }) {
  return (
    <Preview value={preview}>
      {BODIES.map((Body, i) => (
        <section
          key={SLIDE_NAMES[i]}
          aria-roledescription="장"
          aria-label={`${i + 1} / ${N} ${SLIDE_NAMES[i]}`}
          inert={i !== 0}
          className={`${preview ? 'inert:hidden' : 'ln-slide'} absolute inset-0 flex flex-col gap-3 px-4 py-3${i === 0 ? ' ln-on ln-go' : ''}`}
        >
          <Body />
        </section>
      ))}
    </Preview>
  )
}
