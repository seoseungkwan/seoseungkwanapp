import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { ChartLegend, type LegendItem } from '@/components/charts/ChartLegend'
import { formatCount } from '@/components/charts/format'
import { StackedBarChart, type BarBucket, type BarSeries } from '@/components/charts/StackedBarChart'
import { Icon } from '@/components/common/Icon'
import { rxCatalog, rxPickCopyText, rxPickTotal } from '@/components/stats/rxPickView'
import { DetailToggle, type DetailTable } from '@/components/stats/sections/DetailToggle'
import { CHART_NO_SIDE_SCROLL, Note, thinTotals, todayOf, TREND_SERIES } from '@/components/stats/sections/parts'
import { RxPickAgain } from '@/components/stats/sections/RxPickAgain'
import { RxPickOnce } from '@/components/stats/sections/RxPickOnce'
import { comparisonAt, longLabel, tickLabel } from '@/components/stats/sections/trendLabels'
import { useAgainDays } from '@/components/stats/useAgainDays'
import { isSavableLine, useRxCatalog } from '@/components/stats/useRxCatalog'
import { useRxPicks } from '@/components/stats/useRxPicks'
import { codeKey, rxDetail, rxPickRows, type RxDetailPoint, type RxLine, type StatsInput } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import type { AgainWindow } from '@/types/payload'
import type { RxPick } from '@/types/rxPicks'
import type { BoardGrain, TableModel } from '@/types/statsBoard'
import { useDaysContext, type DaysView } from '../days/context'
import { c43Pick, c43Total, type C43Data, type C43Row, type C48Data } from '../models/rx'
import type { CustomMap, CustomProps } from './index'

// 진료·처방 탭 특수 부품(spec stats-board TASK-15, 시안 index.html?s=rx).
// - c43 처방 골라 보기: 지금 통계 탭 처방 고르기 저장(useRxPicks → lib/storage/rxPicks)을 그대로 쓴다. 칩 · [+ 처방 고르기] 찾기 · 고른 처방 표.
//   보기만(관리자 보는 중 · 미리 보기)이면 고르기 · 빼기 단추가 없고, 보고(종이)면 저장을 읽지 않고 모델의 fallback 표(많은 차례 10줄)를 그린다.
//   표는 둘 이상 고르면 맨 아래 합계 줄(c43Total)이 있고 아래 글은 비율 뜻이다(stats-restore AC-17702.2).
//   날 줄 문맥(통계 탭 · stats 모드, board/days/context)이 있으면 옛 처방 골라 보기 칸(RxPickerSection) 나머지가 돌아온다(AC-17702.3~.7):
//   줄 끝 ▸ → 그 줄 아래 그래프(그래프 칸 = 문맥의 grain, 한 번에 한 줄) · 같은 처방 재방문(RxPickAgain + useAgainDays) · 신환이 그 처방을 받은 횟수(RxPickOnce) ·
//   찾기 목록(useRxCatalog, 열 때 읽음) · [표 복사](rxPickCopyText). 문맥이 없으면(의원 비교 · 컨설팅 · MediAi · 보고 미리 보기) 표 · 합계 줄 · 아래 글만이다(AC-17702.8)
// - c48 상병·부위: 부위 줄(이름 · 막대 · 환자 · 매출) + 기타 줄 [펼치기]로 기타 주상병 코드(고정폭) · N명과 '그 밖 N개 코드' 한 줄
// 받는 HTML은 이 부품 없이 fallback 표만 그린다

const EMPTY = '–'
const SEARCH_LIMIT = 20
const MEANING = '신환율 = 신환 ÷ 건수 · 재진율 = 재진 ÷ 건수'
const READING = '고른 처방을 읽는 중이에요'
const CATALOG_FAILED = '전체 처방 목록을 읽지 못해 지금 보는 기간의 처방만 보여요.'
const COPIED = '복사했어요. 엑셀이나 메모에 붙여 넣을 수 있어요.'
const COPY_FAILED = '복사하지 못했어요. 표를 길게 눌러 직접 복사해 주세요.'

// 숫자 칸 머리 글은 아래 숫자(tdNum)와 같은 오른쪽에 붙는다(rx-table-align AC-17501.1 — revenue.tsx와 같은 방법)
const TH_NUM = ds.table.th.replace('text-left', 'text-right')
// 줄 끝 ▸/▾ 단추(그래프가 있을 때만, viz/Table.tsx의 ▸ 단추와 같은 모양)
const CHEV = `inline-grid size-5 cursor-pointer place-items-center rounded-control text-st-muted hover:bg-st-canvas hover:text-st-ink ${ds.focusRing}`

function FallbackTable({ table }: { table: TableModel }) {
  return (
    <div className={ds.table.wrap}>
      <table className={ds.table.table}>
        <thead>
          <tr>
            {table.head.map((name, i) => (
              <th key={name} scope="col" className={table.lefts.includes(i) ? ds.table.th : TH_NUM}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => (
            <tr key={table.rowKeys?.[i] ?? i}>
              {row.map((cell, j) => (
                <td key={j} className={table.lefts.includes(j) ? ds.table.td : ds.table.tdNum}>
                  {cell ?? EMPTY}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const isC43 = (x: unknown): x is C43Data => typeof x === 'object' && x !== null && Array.isArray((x as C43Data).head) && Array.isArray((x as C43Data).rows)
const isC48 = (x: unknown): x is C48Data => typeof x === 'object' && x !== null && Array.isArray((x as C48Data).rows) && Array.isArray((x as C48Data).other)

// ── 43 처방 골라 보기 ─────────────────────────────────────

const LEFTS = [0, 1]
const cellClass = (i: number) => (LEFTS.includes(i) ? ds.table.td : ds.table.tdNum)

type PickGraphs = { open: string | null; onToggle: (key: string) => void; render: (row: C43Row) => ReactNode }

/** 고른 처방 표: 줄 · 합계 줄. graph를 주면(날 줄 문맥) 줄 끝 ▸/▾와 열린 줄 바로 아래 칸 전체 폭 그래프 */
function PickTable({ head, rows, total, graph }: { head: readonly string[]; rows: readonly C43Row[]; total: (string | null)[] | null; graph: PickGraphs | null }) {
  const width = head.length + (graph === null ? 0 : 1)
  return (
    <div className={ds.table.wrap}>
      <table className={ds.table.table}>
        <thead>
          <tr>
            {head.map((name, i) => (
              <th key={name} scope="col" className={LEFTS.includes(i) ? ds.table.th : TH_NUM}>
                {name}
              </th>
            ))}
            {graph !== null && (
              <th scope="col" className={TH_NUM}>
                <span className="sr-only">그래프</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = codeKey(row.code)
            const opened = graph !== null && graph.open === key
            const name = row.name.trim() || row.code
            return (
              <Fragment key={key}>
                <tr onClick={graph === null ? undefined : () => graph.onToggle(key)} className={graph === null ? undefined : `cursor-pointer hover:bg-canvas ${opened ? 'bg-canvas' : ''}`}>
                  {row.cells.map((cell, j) => (
                    <td key={j} className={cellClass(j)}>
                      {cell ?? EMPTY}
                    </td>
                  ))}
                  {graph !== null && (
                    <td className={ds.table.tdNum}>
                      <button
                        type="button"
                        aria-expanded={opened}
                        aria-label={`${name} 그래프`}
                        onClick={(event) => {
                          event.stopPropagation()
                          graph.onToggle(key)
                        }}
                        className={CHEV}
                      >
                        {opened ? '▾' : '▸'}
                      </button>
                    </td>
                  )}
                </tr>
                {opened && (
                  <tr>
                    <td colSpan={width} className="border-b border-st-line bg-canvas px-2.5 pt-3.5 pb-4 text-left whitespace-normal">
                      {graph.render(row)}
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
          {total !== null && (
            <tr className="font-semibold">
              {total.map((cell, j) => (
                <td key={j} className={cellClass(j)}>
                  {cell ?? EMPTY}
                </td>
              ))}
              {graph !== null && <td className={ds.table.tdNum} />}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

type PickMode = 'total' | 'split'

const MODES: { mode: PickMode; name: string }[] = [
  { mode: 'total', name: '건수만' },
  { mode: 'split', name: '신환·재진 나눠 보기' },
]
const TOTAL_SERIES: BarSeries[] = [{ name: '건수', tone: 'accent' }]
const GAP_NAME = '구분 없음'
const SPLIT_LEGEND: LegendItem[] = [
  { label: '신환', mark: 'accent' },
  { label: '재진', mark: 'chart-3' },
]
const GAP_NOTE = ' 주황 빗금은 신환·재진 구분이 없는 건이에요.'
const GRAIN_WORD: Record<BoardGrain, '일' | '주' | '달'> = { day: '일', week: '주', month: '달' }
// 회색 막대 글(시안 ② 그래프 아래 글): 회색 막대 = 보는 기간의 비교 기간(range.previous) 같은 차례 칸
const GRAY_NOTE: Record<BoardGrain, (name: string) => string> = {
  day: (name) => `회색 막대는 ${name} 같은 차례 날이에요. 막대가 없는 날은 쉰 날이에요.`,
  week: (name) => `회색 막대는 ${name} 같은 차례 주예요.`,
  month: (name) => `회색 막대는 ${name} 같은 차례 달이에요.`,
}
// 모양 단추는 옛 RxPickDetail과 같다(시안 .seg)
const MODE_GROUP = 'inline-flex shrink-0 overflow-clip rounded-control border border-line-strong bg-surface'
const MODE_BUTTON = 'h-7.5 cursor-pointer border-l border-line-strong px-3 text-small first:border-l-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const MODE_ON = 'bg-accent-soft font-semibold text-accent-strong'
const MODE_OFF = 'font-medium text-ink-2 transition hover:bg-canvas'

const gapOf = (point: RxDetailPoint) => point.count - point.newCount - point.returningCount

/**
 * 고른 처방 한 줄 그래프(AC-17702.3): 옛 RxPickDetail 그대로(막대 · 회색 비교 막대 · [건수만]/[신환·재진 나눠 보기] · 범례 · [자세히] 숫자 표)이고,
 * 칸은 input.range.bucket(= 문맥의 그래프 칸), 아래 글만 시안 글이다. 비교 이름은 회색 막대가 센 기간(range.previous.name)
 */
function PickGraph({ line, input, mode, onMode }: { line: RxLine; input: StatsInput; mode: PickMode; onMode: (mode: PickMode) => void }) {
  const { bucket } = input.range
  const { current, previous } = rxDetail(input, line.code)
  const grain = GRAIN_WORD[bucket]
  const compareName = input.range.previous.name
  const title = `${line.name} ${grain}별 건수`
  const split = mode === 'split'
  const anyGap = current.some((point) => gapOf(point) > 0)
  const anyPartial = current.some((point) => point.partial)
  const showGap = split && anyGap

  const series: BarSeries[] = !split ? TOTAL_SERIES : showGap ? [...TREND_SERIES, { name: GAP_NAME, tone: 'hatch-warning' }] : TREND_SERIES
  const buckets: BarBucket[] = current.map((point, i) => ({
    key: point.start,
    label: tickLabel(point, i, current.length, bucket),
    rangeLabel: longLabel(point, bucket),
    state: point.partial ? 'partial' : 'complete',
    values: split ? [point.newCount, point.returningCount, gapOf(point)] : [point.count],
    comparison: comparisonAt(previous, i),
  }))
  const legend: LegendItem[] = [
    ...(split ? SPLIT_LEGEND : [{ label: '건수', mark: 'accent' } satisfies LegendItem]),
    ...(showGap ? [{ label: GAP_NAME, mark: 'hatch-warning' } satisfies LegendItem] : []),
    { label: '비교 기간', mark: 'prev' },
    ...(anyPartial ? [{ label: '일부 기간', mark: 'hatch' } satisfies LegendItem] : []),
  ]
  const table: DetailTable = {
    caption: title,
    columns: [grain === '일' ? '날짜' : grain, '건수', '신환', '재진', ...(anyGap ? [GAP_NAME] : []), compareName],
    rows: current.map((point, i) => {
      const comparison = comparisonAt(previous, i)
      return [
        point.partial ? `${longLabel(point, bucket)} · 일부` : longLabel(point, bucket),
        <span key="count" className="font-semibold">
          {`${formatCount(point.count)}건`}
        </span>,
        formatCount(point.newCount),
        formatCount(point.returningCount),
        ...(anyGap ? [formatCount(gapOf(point))] : []),
        comparison === null ? EMPTY : `${formatCount(comparison)}건`,
      ]
    }),
  }

  return (
    <DetailToggle table={table}>
      {({ button, panel }) => (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="text-body font-semibold text-ink wrap-anywhere">{`${line.name} · ${grain}별 건수`}</p>
            <div role="group" aria-label="그래프 모양" className={MODE_GROUP}>
              {MODES.map((item) => (
                <button key={item.mode} type="button" aria-pressed={item.mode === mode} onClick={() => onMode(item.mode)} className={`${MODE_BUTTON} ${item.mode === mode ? MODE_ON : MODE_OFF}`}>
                  {item.name}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-2">
            <ChartLegend items={legend} />
          </div>
          <div className={`mt-2 ${thinTotals(buckets.length)} ${CHART_NO_SIDE_SCROLL}`}>
            <StackedBarChart title={title} unit="건" series={series} buckets={buckets} compact hideZeroTotals />
          </div>
          <Note>{`${GRAY_NOTE[bucket](compareName)}${showGap ? GAP_NOTE : ''}`}</Note>
          <div className="mt-2">{button}</div>
          {panel}
        </>
      )}
    </DetailToggle>
  )
}

/** [표 복사](AC-17702.7): 고른 처방 표 글(병원 이름 · 기간 · 줄 · 합계, 탭으로 나눔)을 복사하고 단추 옆에 알림 */
function CopyPicks({ days, picks }: { days: DaysView; picks: readonly RxPick[] }) {
  const [result, setResult] = useState<'ok' | 'fail' | null>(null)
  async function copy() {
    const { input, hospitalName } = days
    const rows = rxPickRows(input, picks)
    try {
      await navigator.clipboard.writeText(rxPickCopyText({ hospitalName, periodName: input.range.name, range: input.range, rows, total: rxPickTotal(rows) }))
      setResult('ok')
    } catch {
      setResult('fail')
    }
  }
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span role="status" className="text-small text-ink-2">
        {result === 'ok' ? COPIED : result === 'fail' ? COPY_FAILED : ''}
      </span>
      <button type="button" onClick={() => void copy()} className={ds.button.secondarySmall}>
        <Icon name="copy" size={14} className="text-ink-2" />
        표 복사
      </button>
    </span>
  )
}

/** 표 아래 두 칸(AC-17702.4 · AC-17702.5): 같은 처방 재방문(고른 날 수는 이 칸의 React 상태, 처음 7일) · 신환이 그 처방을 받은 횟수. 줄 이름은 날 줄의 최근 이름 */
function PickDays({ days, picks }: { days: DaysView; picks: readonly RxPick[] }) {
  const lines = useMemo<RxLine[]>(() => rxPickRows(days.input, picks).map(({ code, name }) => ({ code, name })), [days.input, picks])
  const [win, setWin] = useState<AgainWindow>(7)
  const again = useAgainDays(days.input, win, days.revision, lines.length > 0)
  if (lines.length === 0) return null
  return (
    <>
      <RxPickAgain picks={lines} input={again.input} win={win} onWin={setWin} daysState={again.state} onRetryDays={again.retry} />
      <RxPickOnce picks={lines} input={days.input} />
    </>
  )
}

type Option = { code: string; name: string; count: number }

function RxPickCard({ data, readOnly, days }: { data: C43Data; readOnly: boolean; days: DaysView | null }) {
  const { picks, state, saveFailed, toggle, remove, reread, retrySave } = useRxPicks()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  // 열린 그래프 줄(대문자 코드, 한 번에 한 줄)과 줄마다 그래프 모양. 이 화면의 React 상태뿐이다
  const [graph, setGraph] = useState<string | null>(null)
  const [modes, setModes] = useState<ReadonlyMap<string, PickMode>>(new Map())
  // 찾기 목록(AC-17702.6): 날 줄 문맥이 있을 때만, 찾기 칸을 열면 저장된 날 줄의 처방 전체를 한 번 읽는다(같은 열쇠면 다시 읽지 않음)
  const catalog = useRxCatalog(days === null ? '' : todayOf(days.input.range), days?.revision ?? 0)
  const byCode = useMemo(() => new Map(data.rows.map((row) => [codeKey(row.code), row])), [data.rows])
  const dayLines = useMemo(() => (days === null ? [] : rxCatalog([...catalog.days, ...days.input.days], [], isSavableLine)), [days, catalog.days])
  // 그래프 칸은 문맥의 그래프 칸(graphGrain(period))이다 — 다른 셈은 보는 기간 날 줄 그대로
  const graphInput = useMemo<StatsInput | null>(() => (days === null ? null : { ...days.input, range: { ...days.input.range, bucket: days.grain } }), [days])

  if (state === 'reading') return <p className="text-small text-muted">{READING}</p>
  if (state === 'read-failed') {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-small text-ink-2">고른 처방을 읽지 못했어요.</p>
        <button type="button" onClick={reread} className={ds.button.secondarySmall}>
          다시 읽기
        </button>
      </div>
    )
  }

  const picked = new Set(picks.map((pick) => codeKey(pick.code)))
  // 이 기간 숫자가 없는 처방은 0건 줄이고 신환율 · 재진율 · 비교 칸은 비어 있다(rx-pick-yoy AC-17601.4 · stats-restore AC-17702.1).
  // 비교 기간에만 있던 처방은 합계 줄이 그 건수도 센다(AC-17702.2 — 표 복사 합계와 같은 셈)
  const rows = picks.map((pick) => c43Pick(data, pick))
  const total = c43Total(data.head, rows)
  const sum = rows.reduce((n, row) => n + row.count, 0)
  const needle = query.trim().toLowerCase()
  const matches = (line: { code: string; name: string }) => line.code.toLowerCase().includes(needle) || line.name.toLowerCase().includes(needle)
  const fromTable: Option[] = data.rows.filter((row) => !picked.has(codeKey(row.code)) && matches(row))
  const fromCatalog: Option[] = dayLines.filter((line) => !byCode.has(codeKey(line.code)) && !picked.has(codeKey(line.code)) && matches(line)).map((line) => ({ ...line, count: 0 }))
  const options = needle === '' ? [] : [...fromTable, ...fromCatalog].slice(0, SEARCH_LIMIT)
  const searching = days !== null && open

  // 칩 [×]로 뺀 처방은 열린 그래프 · 모양을 잊는다
  const forget = (code: string) => {
    const key = codeKey(code)
    if (graph === key) setGraph(null)
    setModes((now) => {
      const next = new Map(now)
      next.delete(key)
      return next
    })
  }
  const graphs: PickGraphs | null =
    graphInput === null
      ? null
      : {
          open: graph,
          onToggle: (key) => setGraph((now) => (now === key ? null : key)),
          render: (row) => {
            const key = codeKey(row.code)
            return (
              <PickGraph
                line={{ code: row.code, name: row.name.trim() || row.code }}
                input={graphInput}
                mode={modes.get(key) ?? 'total'}
                onMode={(mode) => setModes((now) => new Map(now).set(key, mode))}
              />
            )
          },
        }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-small text-ink-2">{picks.length > 0 ? `고른 처방 ${picks.length}개 · ${sum.toLocaleString('en-US')}건` : '처방을 고르면 건수 · 신환 · 재진을 견줘요'}</p>
      <div className="flex flex-wrap items-center gap-2">
        {picks.map((pick) => (
          <span key={codeKey(pick.code)} className="inline-flex items-center gap-1 rounded-control border border-line bg-canvas px-2 py-0.5 text-small text-ink">
            <span className="font-mono">{pick.code}</span>
            <span>{pick.name}</span>
            {!readOnly && (
              <button
                type="button"
                aria-label={`${pick.code} 빼기`}
                onClick={() => {
                  forget(pick.code)
                  remove(pick.code)
                }}
                className="cursor-pointer px-1 text-muted hover:text-ink"
              >
                ×
              </button>
            )}
          </span>
        ))}
        {!readOnly && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              if (!open && days !== null) catalog.open()
              setOpen((was) => !was)
            }}
            className={ds.button.secondarySmall}
          >
            + 처방 고르기
          </button>
        )}
      </div>
      {!readOnly && open && (
        <div className="flex flex-col gap-2">
          <input
            type="search"
            aria-label="처방 찾기"
            placeholder="코드나 이름으로 찾기"
            value={query}
            onChange={(event) => {
              // 새 숫자를 저장해 목록이 처음으로 돌아갔으면 다시 읽는다
              if (days !== null) catalog.open()
              setQuery(event.target.value)
            }}
            className={ds.input}
          />
          {searching && catalog.state === 'reading' && (
            <p role="status" className="text-small text-muted">
              {READING}
            </p>
          )}
          {searching && catalog.state === 'failed' && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-small text-ink-2">{CATALOG_FAILED}</p>
              <button type="button" onClick={catalog.retry} className={ds.button.secondarySmall}>
                다시 읽기
              </button>
            </div>
          )}
          {options.length > 0 && (
            <ul className="flex list-none flex-col gap-1">
              {options.map((row) => (
                <li key={codeKey(row.code)}>
                  <button
                    type="button"
                    aria-label={`${row.code} ${row.name} ${row.count.toLocaleString('en-US')}건`}
                    onClick={() => toggle({ code: row.code, name: row.name })}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-control px-2 py-1 text-left text-small text-ink hover:bg-canvas"
                  >
                    <span className="font-mono">{row.code}</span>
                    <span>{row.name}</span>
                    <span className="ml-auto text-muted tabular-nums">{row.count.toLocaleString('en-US')}건</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {saveFailed && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-small text-ink-2">고른 처방을 저장하지 못했어요. 고른 처방은 이 화면에 그대로 있어요.</p>
          <button type="button" onClick={retrySave} className={ds.button.secondarySmall}>
            다시 저장
          </button>
        </div>
      )}
      {picks.length > 0 && (
        <>
          <PickTable head={data.head} rows={rows} total={total} graph={graphs} />
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="text-small text-muted">{MEANING}</p>
            {days !== null && <CopyPicks days={days} picks={picks} />}
          </div>
        </>
      )}
      {days !== null && picks.length > 0 && <PickDays days={days} picks={picks} />}
    </div>
  )
}

function C43Part({ data, fallback, mode, readOnly }: CustomProps) {
  // 의사랑은 날 줄에 처방이 없어(groupedOnly) 날마다 그래프 · 표 복사 · 재방문이 모두 0으로 그려진다 — 문맥을 주지 않는다.
  // 날 줄 문맥은 통계 탭 카드(stats 모드)에서만 쓴다 — 보고 미리 보기는 문맥 안에 그려져도 표 · 합계 줄 · 아래 글만(AC-17702.8)
  const days = useDaysContext()
  if (mode === 'report' || !isC43(data)) return <FallbackTable table={fallback} />
  return <RxPickCard data={data} readOnly={readOnly} days={mode === 'stats' && !data.groupedOnly ? days : null} />
}

// ── 48 상병·부위 ──────────────────────────────────────────

function C48Part({ data, fallback, mode }: CustomProps) {
  const [open, setOpen] = useState(false)
  if (!isC48(data)) return <FallbackTable table={fallback} />
  const max = Math.max(1, ...data.rows.map((row) => row.value))
  const canOpen = mode !== 'report' && data.other.length > 0
  return (
    <ol className="flex list-none flex-col gap-2">
      {data.rows.map((row) => (
        <li key={row.key} className="flex flex-col gap-1">
          <div className="grid grid-cols-[4rem_1fr_auto] items-center gap-3 text-small">
            <span className="text-ink">{row.label}</span>
            <span aria-hidden="true" className="block h-2 rounded-control bg-canvas">
              <i className="block h-2 rounded-control bg-accent" style={{ width: `${(row.value / max) * 100}%` }} />
            </span>
            <span className="whitespace-nowrap text-ink-2 tabular-nums">{row.text}</span>
          </div>
          {row.key === 'part:other' && canOpen && (
            <div className="pl-16">
              <button type="button" aria-expanded={open} onClick={() => setOpen((was) => !was)} className={ds.textButton}>
                {open ? '접기' : '펼치기'}
              </button>
              {open && (
                <ul className="mt-1 flex list-none flex-col gap-0.5 text-small text-ink-2">
                  {data.other.map((item) => (
                    <li key={item.label} className="flex gap-2">
                      <span className={item.mono ? 'font-mono' : ''}>{item.label}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{item.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </li>
      ))}
    </ol>
  )
}

export const CUSTOM: CustomMap = {
  c43: (props) => <C43Part {...props} />,
  c48: (props) => <C48Part {...props} />,
}
