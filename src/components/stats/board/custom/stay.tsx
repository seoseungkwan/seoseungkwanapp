'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { useReadOnly } from '@/components/shell/viewing'
import { codeKey } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import { josa } from '@/lib/calendar/josa'
import { errorInfo } from '@/lib/errors'
import type { StayCodeKind } from '@/types/db'
import type { ErrorCode } from '@/types/errors'
import { Delta } from '../Delta'
import { useStayCodesContext } from '../stay/context'
import { isStayCardData, type StayCardData, type StayCatalogRow, type StayChartView } from '../stay/types'
import type { StayCodesView } from '../stay/useStayCodes'
import { BarsChart } from '../viz/Charts'
import { Table } from '../viz/Table'
import type { CustomProps } from './index'

// 102 환자가 머문 시간 부품(spec new-stay REQ-10905, 시안 docs/mockups/new-stay/index.html newCard): 코드 띠 → 한 줄 → 종류 네 칸 →
// 아래 그림은 [전체][신환][90일초진][재진] → 1시간 넘게 줄 → 요일별 · 시간대별 그림. 글 · 숫자는 모델(models/ops c102)이 다 만들었다.
// 고른 코드는 통계 화면 문맥(StayCodesContext)에서 읽고 쓴다. 쓰기 = 통계 탭 · 읽기만 아님 · 문맥 있음 — 아니면 칩과 빈 글만(AC-10905.6).
// 고른 종류는 이 부품 상태라 남기지 않는다(AC-10905.9). PC 화면만(좁으면 그림 둘이 위아래)

const TYPES = ['전체', '신환', '90일초진', '재진'] as const
const HITS_MAX = 6
const MIN_BAR = 5
const KIND_WORD: Readonly<Record<StayCodeKind, string>> = { view: '볼', skip: '뺄' }
const READ_FAILED: ErrorCode = 'E-STATS-STAY-READ-FAILED'
const SAVE_LINE = '고른 코드는 병원 설정으로 저장돼요. 비트 PC에서 다음에 불러올 때부터 모든 PC에 똑같이 보여요.'
const HINT = '물리치료 받는 재진은 먼저 수납해서 짧게 나와요. 물리치료 코드를 빼고 보면 더 정확해요.'
const NONE = '고른 코드에 맞는 내원이 없어요'
const NO_BARS = `칸마다 내원이 ${MIN_BAR}건이 안 돼서 막대를 그리지 않았어요`
const SOME_BLANK = `내원이 ${MIN_BAR}건이 안 되는 칸은 막대 없이 비워 뒀어요`

const ROW = 'grid min-h-7 grid-cols-[92px_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 text-small'
const ROW_LABEL = 'font-semibold whitespace-nowrap text-st-ink'
const CHIP_TONE: Readonly<Record<StayCodeKind, string>> = {
  view: 'border-accent/30 bg-accent-soft text-accent-strong',
  skip: 'border-negative/30 bg-negative-soft text-negative',
}
const PICK_BUTTON = `h-6.5 cursor-pointer rounded-control border border-line-strong bg-surface px-2 text-caption font-medium whitespace-nowrap hover:bg-canvas disabled:cursor-default disabled:border-line disabled:text-muted disabled:hover:bg-surface ${ds.focusRing}`
const PICK_TONE: Readonly<Record<StayCodeKind, string>> = { view: 'text-accent-strong', skip: 'text-negative' }
const TEXT_BUTTON = `inline-flex cursor-pointer items-center rounded-control text-small font-medium whitespace-nowrap text-accent underline-offset-3 transition hover:underline ${ds.focusRing}`
const SEG_GROUP = 'inline-flex flex-none overflow-clip rounded-control border border-line-strong bg-surface'
const SEG_BUTTON = 'h-7.5 cursor-pointer border-l border-line-strong px-3 text-small whitespace-nowrap first:border-l-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

function Icon({ size, children }: { size: number; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none">
      {children}
    </svg>
  )
}
const ICON = {
  x: (
    <Icon size={12}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </Icon>
  ),
  find: (
    <Icon size={14}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" />
    </Icon>
  ),
  tip: (
    <Icon size={14}>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 7.2v4" />
      <circle cx="8" cy="4.9" r=".5" fill="currentColor" />
    </Icon>
  ),
}

export function StayCard({ data, fallback, ctx, mode, readOnly, onToast }: CustomProps) {
  const codes = useStayCodesContext()
  const viewing = useReadOnly()
  const [type, setType] = useState(0)
  const catalog = isStayCardData(data) ? data.catalog : null
  const names = useMemo(() => new Map((catalog ?? []).map((row) => [codeKey(row.code), row.name])), [catalog])
  if (!isStayCardData(data)) return <Table table={fallback} sortable={false} expandable={false} clickRows={false} ctx={ctx} />
  const write = mode === 'stats' && !readOnly && !viewing && codes !== null
  const ready = codes?.state === 'ready'

  return (
    <div className="min-w-0">
      {codes !== null ? <CodeStrip codes={codes} catalog={data.catalog} names={names} write={write} onToast={onToast} /> : null}
      {data.none ? (
        <p className="mt-3 text-small text-st-ink-2">{NONE}</p>
      ) : (
        <>
          {write && ready && codes.skip.length === 0 ? (
            <p className="mt-2 flex items-start gap-1.5 rounded-st-sm bg-warning-soft px-3 py-2 text-small text-st-warn-ink">
              <span className="mt-0.5">{ICON.tip}</span>
              <span>{HINT}</span>
            </p>
          ) : null}
          <Numbers data={data} type={type} onType={setType} />
        </>
      )}
    </div>
  )
}

function CodeStrip({
  codes,
  catalog,
  names,
  write,
  onToast,
}: {
  codes: StayCodesView
  catalog: readonly StayCatalogRow[]
  names: ReadonlyMap<string, string>
  write: boolean
  onToast?: (text: string) => void
}) {
  const [query, setQuery] = useState('')
  const ready = codes.state === 'ready'
  const nameOf = (code: string) => names.get(codeKey(code)) ?? ''
  const labelOf = (code: string) => (nameOf(code) === '' ? code : `${code} ${nameOf(code)}`)

  const put = async (kind: StayCodeKind, code: string) => {
    const done = await codes.add(kind, code)
    if (!done) return
    setQuery('')
    const label = labelOf(code)
    onToast?.(`${label}${josa(label, '을/를')} ${KIND_WORD[kind]} 코드에 넣었어요 · 병원 설정에 저장했어요`)
  }

  const chips = (kind: StayCodeKind, list: readonly string[], empty: string) => {
    if (!ready) return null
    if (list.length === 0) return <span className="text-st-muted">{empty}</span>
    return list.map((code) => {
      const name = nameOf(code)
      return (
        <span key={code} data-chip={kind} className={cx('inline-flex h-6.5 items-center gap-1.5 rounded-full border pl-2 text-caption whitespace-nowrap', write ? 'pr-0.5' : 'pr-2', CHIP_TONE[kind])}>
          <code className="font-mono font-semibold">{code}</code>
          {name}
          {write ? (
            <button
              type="button"
              title="빼기"
              aria-label={`${labelOf(code)} ${KIND_WORD[kind]} 코드에서 지우기`}
              onClick={() => void codes.remove(code)}
              className={`inline-grid size-5 cursor-pointer place-items-center rounded-full hover:bg-st-h0 ${ds.focusRing}`}
            >
              {ICON.x}
            </button>
          ) : null}
        </span>
      )
    })
  }

  const q = query.trim().toLowerCase()
  const hits = q === '' ? [] : catalog.filter((row) => [row.code, row.name, row.group].some((text) => text.toLowerCase().includes(q))).slice(0, HITS_MAX)
  const has = (kind: StayCodeKind, code: string) => (kind === 'view' ? codes.view : codes.skip).some((one) => codeKey(one) === codeKey(code))

  return (
    <div role="group" aria-label="처방 코드 고르기" className="grid gap-2 rounded-st-sm bg-st-canvas px-3 py-3">
      <div className={ROW}>
        <span className={ROW_LABEL}>볼 처방 코드</span>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">{chips('view', codes.view, '고르지 않았어요 · 모든 내원을 봐요')}</div>
      </div>
      <div className={ROW}>
        <span className={ROW_LABEL}>뺄 처방 코드</span>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">{chips('skip', codes.skip, '고르지 않았어요')}</div>
      </div>
      {write && ready ? (
        <div className={ROW}>
          <span className={ROW_LABEL}>코드 찾기</span>
          <label className="relative block w-full max-w-85 min-w-50">
            <span className="absolute top-2 left-2.25 text-st-muted">{ICON.find}</span>
            <input
              type="search"
              aria-label="코드 찾기"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="코드나 이름으로 찾기 (예: 물리치료, PT101)"
              autoComplete="off"
              className={`h-7.5 w-full rounded-control border border-line-strong bg-surface pr-3 pl-8 text-small text-st-ink placeholder:text-muted ${ds.focusRing}`}
            />
          </label>
          {q === '' ? null : hits.length === 0 ? (
            <p className="col-start-2 rounded-control border border-line bg-surface px-3 py-2 text-small text-st-muted">맞는 코드가 없어요</p>
          ) : (
            <ul className="col-start-2 overflow-clip rounded-control border border-line bg-surface">
              {hits.map((row) => (
                <li key={row.code} className="grid min-h-9 grid-cols-[64px_minmax(0,1fr)_auto_auto] items-center gap-2 border-t border-st-line py-1 pr-1.5 pl-3 text-small text-st-ink-2 first:border-t-0">
                  <code className="font-mono text-caption font-semibold text-st-ink">{row.code}</code>
                  <span className="min-w-0">
                    {row.name}
                    {row.group !== '' ? <em className="ml-1.5 text-caption text-st-muted not-italic">{row.group}</em> : null}
                  </span>
                  {(['view', 'skip'] as const).map((kind) => {
                    const inside = has(kind, row.code)
                    return (
                      <button key={kind} type="button" disabled={inside} onClick={() => void put(kind, row.code)} className={cx(PICK_BUTTON, !inside && PICK_TONE[kind])}>
                        {inside ? `${KIND_WORD[kind]} 코드에 있어요` : `${KIND_WORD[kind]} 코드에 넣기`}
                      </button>
                    )
                  })}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      {write && ready ? <p className="text-caption text-st-muted">{SAVE_LINE}</p> : null}
      {codes.error !== null ? <ErrorLine code={codes.error} onRetry={codes.retry} /> : null}
    </div>
  )
}

// 실패 한 줄: '무엇이 · 어떻게 고치나 · 오류 번호'. 읽기 실패면 옆에 [다시 읽기](원장님 줄 만들기와 같은 꼴)
function ErrorLine({ code, onRetry }: { code: ErrorCode; onRetry(): void }) {
  const { what, fix } = errorInfo(code)
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p role="alert" className="text-small text-negative">{`${what} · ${fix} · 오류 번호 ${code}`}</p>
      {code === READ_FAILED ? (
        <button type="button" className={TEXT_BUTTON} onClick={onRetry}>
          다시 읽기
        </button>
      ) : null}
    </div>
  )
}

function Numbers({ data, type, onType }: { data: StayCardData; type: number; onType: (type: number) => void }) {
  const kind = data.kinds[type] ?? data.kinds[0]
  if (kind === undefined) return null
  const name = TYPES[type] ?? TYPES[0]
  const charts = [kind.days, kind.hours]
  const someBlank = charts.some((chart) => chart.values.some((value) => value === null) && !chart.values.every((value) => value === null))
  return (
    <>
      <p className="mt-3 text-small text-st-ink-2">{data.sub}</p>
      <div role="group" aria-label="환자 종류별 가운데값" className="mt-1.5 grid grid-cols-4 not-print:max-md:grid-cols-2 gap-3">
        {data.cells.map((cell, i) => {
          const on = i === type
          return (
            <button
              key={cell.name}
              type="button"
              aria-pressed={on}
              onClick={() => onType(i)}
              className={cx(
                'min-w-0 cursor-pointer rounded-st-sm px-3 py-2 text-left',
                on ? 'bg-accent-soft ring-1 ring-accent/30 ring-inset' : 'bg-st-canvas hover:ring-1 hover:ring-line-strong hover:ring-inset',
                ds.focusRing,
              )}
            >
              <span data-cell="name" className={cx('block text-caption', on ? 'font-semibold text-accent-strong' : 'text-st-ink-2')}>
                {cell.name}
              </span>
              <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                <b data-cell="value" className="text-st-22 font-semibold whitespace-nowrap text-st-ink">
                  {cell.med === null ? (
                    '–'
                  ) : (
                    <>
                      {cell.med}
                      <small className="ml-0.5 text-small font-semibold text-st-ink-2">분</small>
                    </>
                  )}
                </b>
                <Delta delta={cell.delta} className="text-small font-semibold" />
              </span>
              <span data-cell="foot" className="block truncate text-caption text-st-muted">
                {cell.foot}
              </span>
            </button>
          )
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-small text-st-ink-2">아래 그림은</span>
        <div role="group" aria-label="환자 종류" className={SEG_GROUP}>
          {TYPES.map((one, i) => (
            <button key={one} type="button" aria-pressed={i === type} onClick={() => onType(i)} className={cx(SEG_BUTTON, i === type ? ds.segment.on : ds.segment.off)}>
              {one}
            </button>
          ))}
        </div>
      </div>
      <div data-part="over" title={kind.over.tip} className="mt-3">
        <div className="flex items-baseline gap-2 text-small">
          <span className="text-st-ink-2">{kind.over.label}</span>
          <b className="ml-auto font-semibold whitespace-nowrap text-st-ink">
            {kind.over.pct}
            <small className="ml-1 text-small font-normal text-st-muted">{kind.over.count}</small>
          </b>
        </div>
        <div aria-hidden="true" className="relative mt-1 h-2.5 overflow-clip bg-st-h0">
          <span className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${Math.min(100, Math.max(0, kind.over.width))}%` }} />
        </div>
      </div>
      <div data-part="charts" className="mt-4 grid gap-4 min-[1200px]:grid-cols-2 min-[1200px]:gap-6">
        <Chart title="요일별 가운데값" side={name} chart={kind.days} />
        <Chart title="시간대별 가운데값" side={`${name} · 접수한 시각`} chart={kind.hours} />
      </div>
      {someBlank ? <p className="mt-2 text-small text-st-muted">{SOME_BLANK}</p> : null}
    </>
  )
}

function Chart({ title, side, chart }: { title: string; side: string; chart: StayChartView }) {
  const blank = chart.values.every((value) => value === null)
  return (
    <div className="min-w-0">
      <h4 className="mb-2 text-small font-semibold text-st-ink">
        {title}
        <span className="ml-1 font-normal text-st-muted">{side}</span>
      </h4>
      {blank ? (
        <p className="grid min-h-18 place-items-center rounded-st-sm border border-dashed border-st-line-2 p-3 text-center text-small text-st-muted">{NO_BARS}</p>
      ) : (
        <BarsChart viz={{ kind: 'bars', labels: chart.labels, values: chart.values, unit: '분', partialLast: false }} size="M" />
      )}
    </div>
  )
}
