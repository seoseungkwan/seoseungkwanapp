'use client'

import { desktopTab } from '@/components/preview/desktopTab'
import { FormattedMetricCard, longMetric } from '@/components/preview/FormattedMetricCard'
import { Children, createContext, useContext, useId, useState, type ReactNode } from 'react'
import { longDate } from '@/components/stats/sections/parts'
import { ds } from '@/components/ui/classes'
import { fairChange, fmtMetric, METRICS, metricOf, oneText, unfair, wonShort, type Change } from '@/lib/consulting/metrics'
import { STATUS_NAMES } from '@/lib/consulting/signals'
import type { Basis, ClinicInput, HealthStatus, MetricId, Signal, SignalLevel } from '@/types/consulting'
import type { DateRange } from '@/types/dates'

// 컨설팅 화면 아홉이 함께 쓰는 카드 · 숫자 · 꼬리표(spec consulting REQ-13209 AC-13209.3, design.md §16).
// 회색 바탕 위 흰 카드 하나가 한 덩어리다(카드 안에 또 카드를 두지 않고 얇은 선으로 나눈다). 값이 없으면 0이 아니라 '–'와 까닭

/** 흰 카드 한 장. 카드 사이는 부르는 쪽 gap-4 */
export function Panel({ title, desc, action, children, id }: { title: string; desc?: ReactNode; action?: ReactNode; children?: ReactNode; id?: string }) {
  const headingId = useId()
  return (
    <section id={id} aria-labelledby={headingId} className="min-w-0 rounded-st bg-surface px-6 py-5 not-print:max-md:px-4 shadow-st-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id={headingId} className="text-st-18 leading-7 font-semibold text-st-ink">
          {title}
        </h2>
        {desc ? <p className="text-small text-st-muted">{desc}</p> : null}
        {action ? <div className="ml-auto flex flex-wrap items-center gap-2">{action}</div> : null}
      </div>
      {children ? <div className="mt-4 min-w-0">{children}</div> : null}
    </section>
  )
}

/** 카드 안 작은 제목 */
export const SubTitle = ({ children }: { children: ReactNode }) => <h3 className="text-st-15 leading-6 font-semibold text-st-ink">{children}</h3>

/** 누르면 아래에 쉬운 설명이 펼쳐지는 [?]. 글은 HelpText로 놓을 자리를 정한다 */
export function HelpButton({ name, open, onToggle, controls }: { name: string; open: boolean; onToggle: () => void; controls: string }) {
  return (
    <button
      type="button"
      aria-label={`${name} 설명`}
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className={`inline-grid size-5 shrink-0 cursor-pointer place-items-center rounded-control text-caption font-semibold text-st-muted hover:bg-st-canvas hover:text-st-ink aria-expanded:bg-accent-soft aria-expanded:text-accent-strong ${ds.focusRing}`}
    >
      ?
    </button>
  )
}

const BASIS: Record<Basis, { name: string; chip: string; title: string }> = {
  actual: { name: '실제', chip: ds.chip.neutral, title: '저장된 숫자를 그대로 더한 값이에요' },
  adjusted: { name: '보정', chip: ds.chip.accent, title: '조건을 같게 맞춰 다시 셈한 값이에요' },
  estimate: { name: '추정', chip: ds.chip.warning, title: '규칙으로 어림한 값이에요. 실제와 다를 수 있어요' },
}
export const BasisTag = ({ basis }: { basis: Basis }) => (
  <span title={BASIS[basis].title} className={BASIS[basis].chip}>
    {BASIS[basis].name}
  </span>
)

const STATUS_CHIP: Record<HealthStatus, string> = { danger: ds.chip.negative, watch: ds.chip.warning, ok: ds.chip.positive, none: ds.chip.neutral }
export const StatusBadge = ({ status }: { status: HealthStatus }) => (
  <span className={STATUS_CHIP[status]}>
    <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
    {STATUS_NAMES[status]}
  </span>
)
export const LevelBadge = ({ level }: { level: SignalLevel }) => <StatusBadge status={level} />

const toneOf = (good: boolean | null) => (good === null ? 'text-st-ink-2' : good ? 'text-positive' : 'text-negative')
/** ▲ 3.2% · ▼ 1.4%p. 좋고 나쁨은 색과 화면 읽기 글 */
export function ChangeText({ change, className = '' }: { change: Change | null; className?: string }) {
  if (change === null) return null
  const size = `${oneText(Math.abs(change.value))}${change.kind === 'point' ? '%p' : '%'}`
  const flat = size.startsWith('0%')
  return (
    <span className={`whitespace-nowrap tabular-nums ${flat ? 'text-st-ink-2' : toneOf(change.good)} ${className}`}>
      {flat ? '거의 같아요' : `${change.value > 0 ? '▲' : '▼'} ${size}`}
      {flat || change.good === null ? null : <span className="sr-only">{change.good ? ' 좋아짐' : ' 나빠짐'}</span>}
    </span>
  )
}

export type KpiProps = {
  label: string
  /** 글로 만든 값. null이면 '–'와 why */
  value: string | null
  why?: string
  basis?: Basis
  help?: string
  change?: Change | null
  /** 값 아래 작은 글(견준 값 · 며칠 기준) */
  sub?: ReactNode
}
const MetricIndex = createContext<number | null>(null)

/** 화면의 숫자 카드와 인쇄용 숫자 칸은 값과 설명만 공유한다. */
export function Kpi({ label, value, why, basis, help, change, sub }: KpiProps) {
  const [open, setOpen] = useState(false)
  const helpId = useId()
  const index = useContext(MetricIndex)
  if (index !== null) {
    return (
      <FormattedMetricCard
        featured={index === 0}
        fit
        className={longMetric(value ?? '') ? 'not-print:max-md:col-span-2' : ''}
        label={
          <span className="flex min-w-0 items-center gap-1.75 not-print:max-lg:flex-wrap not-print:max-lg:gap-y-1">
            <span>{label}</span>
            {help ? <HelpButton name={label} open={open} onToggle={() => setOpen((now) => !now)} controls={helpId} /> : null}
            {basis && value !== null ? <BasisTag basis={basis} /> : null}
          </span>
        }
        value={value ?? '–'}
        sub={
          <>
            {value === null && why ? <span data-testid="why">{why}</span> : sub}
            {value !== null && change ? (
              <>
                <wbr />
                <ChangeText change={change} className="ml-1" />
              </>
            ) : null}
            {help ? <span id={helpId} hidden={!open}>{help}</span> : null}
          </>
        }
      />
    )
  }
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <span className="text-small font-medium text-st-ink-2">{label}</span>
        {help ? <HelpButton name={label} open={open} onToggle={() => setOpen((now) => !now)} controls={helpId} /> : null}
        {basis && value !== null ? <BasisTag basis={basis} /> : null}
      </div>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-st-22 leading-8 font-semibold text-st-ink tabular-nums">{value ?? '–'}</span>
        <ChangeText change={value === null ? null : (change ?? null)} className="text-small font-semibold" />
      </p>
      {value === null && why ? (
        <p data-testid="why" className="text-caption text-st-muted">
          {why}
        </p>
      ) : sub ? (
        <p className="text-caption text-st-muted">{sub}</p>
      ) : null}
      {help ? (
        <p id={helpId} hidden={!open} className="mt-1 text-caption text-st-ink-2">
          {help}
        </p>
      ) : null}
    </div>
  )
}

// 폰(768 미만)은 두 칸, 다섯 · 여섯 칸은 태블릿(1024 미만)에서 세 칸으로 접는다(phone-text AC-21701.2 · .3). 종이도 768보다 좁아 not-print를 꼭 붙인다
const COLS = {
  2: 'grid-cols-2 not-print:max-md:grid-cols-2',
  3: 'grid-cols-3 not-print:max-md:grid-cols-2',
  4: 'grid-cols-4 not-print:max-md:grid-cols-2',
  5: 'grid-cols-5 not-print:max-lg:grid-cols-3 not-print:max-md:grid-cols-2',
  6: 'grid-cols-6 not-print:max-lg:grid-cols-3 not-print:max-md:grid-cols-2',
} as const
export function MetricRow({ cols = 4, children }: { cols?: keyof typeof COLS; children: ReactNode }) {
  return (
    <div className={`grid ${COLS[cols]} not-print:max-md:grid-flow-row-dense gap-3`}>
      {Children.map(children, (child, index) => <MetricIndex.Provider value={index}>{child}</MetricIndex.Provider>)}
    </div>
  )
}

/** 인쇄용 숫자 칸을 나란히 */
export const KpiRow = ({ cols = 4, children }: { cols?: keyof typeof COLS; children: ReactNode }) => <div className={`grid ${COLS[cols]} gap-x-6 gap-y-5`}>{children}</div>

/** 지표 하나를 세어 그린다. prev를 주면 견준 값과 바뀐 정도 */
export function MetricKpi({ id, input, range, prev, label }: { id: MetricId; input: ClinicInput; range: DateRange; prev?: DateRange | null; label?: string }) {
  const metric = METRICS[id]
  const now = metricOf(id, input, range)
  const before = prev ? metricOf(id, input, prev) : null
  const had = before !== null && before.value !== null
  const gap = before === null ? null : unfair(id, now, before)
  return (
    <Kpi
      label={label ?? metric.name}
      help={metric.plain}
      value={now.value === null ? null : fmtMetric(id, now.value)}
      why={now.value === null ? now.why : undefined}
      basis={now.value === null ? undefined : now.basis}
      change={before === null ? null : fairChange(id, now, before)}
      sub={[had ? `견준 값 ${fmtMetric(id, before.value)}` : null, gap ?? (now.value !== null && now.missing > 0 ? `숫자가 빠진 날 ${now.missing}일` : null)].filter(Boolean).join(' · ') || undefined}
    />
  )
}

/** 근거 숫자 줄(이름 – 값) */
export function Evidence({ rows }: { rows: readonly { label: string; value: string }[] }) {
  return (
    <dl className="grid gap-y-1">
      {rows.map((row) => (
        <div key={row.label} className="flex flex-wrap items-baseline justify-between gap-x-4 text-small">
          <dt className="text-st-muted">{row.label}</dt>
          <dd className="font-medium text-st-ink tabular-nums">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** 이상 신호 하나: 무엇이 · 언제부터 · 근거 · 기준 · 여쭤볼 것 · 제안. actions는 오른쪽 단추 자리 */
export function SignalItem({ signal, clinic, actions, open: startOpen = false }: { signal: Signal; clinic?: string; actions?: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const id = useId()
  return (
    <article className={`${ds.listLine.row.replace('items-center', 'items-stretch')} min-w-0 flex-col`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <LevelBadge level={signal.level} />
        <h3 className="text-body font-semibold text-st-ink">
          {clinic ? `${clinic} · ` : ''}
          {signal.title}
        </h3>
        {signal.since ? <span className="text-small text-st-muted">{longDate(signal.since)}부터</span> : null}
        <span className="ml-auto flex items-center gap-2">
          {signal.won !== null && signal.won > 0 ? <span className="text-small font-semibold whitespace-nowrap text-st-ink tabular-nums">한 달 {wonShort(signal.won)}쯤</span> : null}
          {actions}
          <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((now) => !now)} className={ds.button.ghostSmall}>
            {open ? '접기' : '근거 보기'}
          </button>
        </span>
      </div>
      <p className="mt-1 text-body text-st-ink-2">{signal.detail}</p>
      {/* hidden과 grid를 한 칸에 두면 grid가 이겨 늘 펼쳐진다 → 감추는 칸은 바깥에 따로 */}
      <div id={id} hidden={!open}>
        <div className="mt-3 grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8 gap-y-3 border-t border-st-line pt-3">
          <div className="min-w-0">
            <Evidence rows={signal.evidence} />
            <p className="mt-2 text-caption text-st-muted">기준: {signal.rule}</p>
            {signal.won !== null && signal.won > 0 ? <p className="text-caption text-st-muted">금액은 지금 흐름이 한 달 이어질 때의 추정이에요.</p> : null}
          </div>
          <dl className="min-w-0 text-small text-st-ink-2">
            <dt className="font-semibold text-st-ink">여쭤볼 것</dt>
            <dd>{signal.ask}</dd>
            <dt className="mt-2 font-semibold text-st-ink">먼저 해 볼 것</dt>
            <dd>{signal.tip}</dd>
          </dl>
        </div>
      </div>
    </article>
  )
}

/** 비었을 때: 무엇이 없고 어떻게 하면 되는지 */
export function Empty({ title, text, action }: { title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 py-2">
      <p className="text-body font-semibold text-st-ink">{title}</p>
      {text ? <p className="text-small text-st-ink-2">{text}</p> : null}
      {action}
    </div>
  )
}

/** 하나 고르는 단추 묶음 */
export function Segment<T extends string>({ label, options, value, onPick, tabs = false }: { tabs?: boolean; label: string; options: readonly { id: T; name: string }[]; value: T | null; onPick: (id: T) => void }) {
  return (
    <div role="group" aria-label={label} className={tabs ? ds.tabs.pill.row : 'inline-flex shrink-0 not-print:max-md:shrink not-print:max-md:flex-wrap overflow-clip rounded-control border border-line-strong bg-surface'}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.id === value}
          onClick={() => onPick(o.id)}
          className={tabs
            ? desktopTab(o.id === value)
            : `${ds.segment.button} whitespace-nowrap ${o.id === value ? ds.segment.on : ds.segment.off}`}
        >
          {o.name}
        </button>
      ))}
    </div>
  )
}
