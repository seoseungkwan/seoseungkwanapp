import { useState } from 'react'
import { formatCount } from '@/components/charts/format'
import { averageText, countText, permille, rateText } from '@/components/stats/sections/DoctorBars'
import { DoctorLineEditor } from '@/components/stats/sections/DoctorLineEditor'
import { useDoctorLines, type DoctorLineKind, type DoctorLineStore } from '@/components/stats/sections/useDoctorLines'
import type { RxLine } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import { addDoctorLine, readDoctorLines, removeDoctorLine } from '@/lib/storage/doctorLines'
import type { GoalCell, GoalsData, RateCell, RatesData, TableModel, Viz } from '@/types/statsBoard'
import type { BlockData, BlockRow, FuBase, FuData, FuSide, SplitCounts, SplitData } from '../models/people'
import { HBarsBlock } from '../viz/Blocks'
import { SplitText } from '../viz/Table'
import type { CustomMap, CustomProps } from './index'

// 원장님 탭 특수 부품(spec stats-board design.md §1 custom, REQ-10015). 53b 신환 재방문 · 53d 총투여량 카드는 원장님 줄(만든 처방 줄)로
// 숫자를 내므로, 통계 화면(쓰기 됨)이면 지금 줄 만들기 상자(DoctorLineEditor + useDoctorLines, 저장은 lib/storage/doctorLines)를 표 위에 둔다.
// 관리자 보는 중 · 보고 미리 보기(readOnly) · 받는 HTML(report)이면 표(fallback)만 그리고 저장소를 부르지 않는다.
// 만든 줄은 다음에 불러올 때 숫자에 들어간다(Worker 묻기는 통계 화면 몫)
// 원장님이 많을 때(REQ-10049, design.md §32): 줄 표는 받은 표의 split으로 두 줄 칸(AC-10049.2) · tips로 칸 풍선(AC-10049.3),
// 새 부품 둘 — c55 신환·재진 치료율 막대 표(AC-10049.7) · c60 목표 표(AC-10049.8). 둘은 mode와 상관없이 같은 모양이고 저장소를 부르지 않는다.
// 받은 자료가 그 모양이 아니면 fallback 표를 그린다(받는 HTML은 Viz가 부품 대신 fallback 표를 그림)
// 옛 통계 화면 되살리기(spec stats-restore REQ-17706 · REQ-17708, design.md §6 · §8): c51 원장님 한 분 병원 Block 다섯 줄(옛 SunapSection BlockRows),
// c53a 원장님별 진료(옛 DoctorRxSection F/U · 함께 받은 치료 — 글 · 셈 그대로), c53c 나눠 보기(기간 합계 · 요일별 · 월별). 비율은 옛 셈(⌊a×1000÷b⌋, 소수 첫째 버림),
// 평균은 옛 averageText. 53a는 통계 탭에서만 부품이고 보고 미리 보기는 지금 표, 53c 보고 미리 보기는 지금 묶음 탭 그림만

/** 카드 모델이 넘기는 data: 코드 찾기 목록(처방 코드 · 이름) */
export type PeopleLinesData = { catalog: RxLine[] }

const STORE: DoctorLineStore = {
  read: () => readDoctorLines(),
  add: (line) => addDoctorLine(line),
  remove: (id) => removeDoctorLine(id),
}
const DASH = '–'

function catalogOf(data: unknown): RxLine[] {
  if (typeof data !== 'object' || data === null || !('catalog' in data) || !Array.isArray(data.catalog)) return []
  return data.catalog.filter(
    (line): line is RxLine => typeof line === 'object' && line !== null && typeof line.code === 'string' && typeof line.name === 'string',
  )
}

const cellText = (cell: string | number | null) => (cell === null ? DASH : typeof cell === 'number' ? (Number.isFinite(cell) ? cell.toLocaleString('en-US') : DASH) : cell)

const tipOf = (tip: string | null | undefined) => (typeof tip === 'string' && tip !== '' ? tip : undefined)

// 원장님 줄 표(AC-10049.2): table.split이면 칸 글을 첫 ` · `에서 두 줄로(이름 칸 윗줄 보통 · 숫자 칸 윗줄 굵게), 칸 풍선은 table.tips
function LineTable({ table }: { table: TableModel }) {
  const left = new Set(table.lefts)
  const split = table.split === true
  return (
    <div className="overflow-x-auto">
      <table className={ds.table.table}>
        <thead>
          <tr>
            {table.head.map((name, i) => (
              <th key={i} scope="col" className={left.has(i) ? ds.table.th : `${ds.table.th} text-right`}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, r) => (
            <tr key={table.rowKeys?.[r] ?? r}>
              {row.map((cell, i) => (
                <td key={i} title={tipOf(table.tips?.[r]?.[i])} className={left.has(i) ? ds.table.td : ds.table.tdNum}>
                  {split ? <SplitText text={cellText(cell)} strong={!left.has(i)} /> : cellText(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Editor({ kind, catalog }: { kind: DoctorLineKind; catalog: readonly RxLine[] }) {
  const lines = useDoctorLines(STORE)
  const error = lines.error !== null && (lines.error.kind === null || lines.error.kind === kind) ? lines.error.code : null
  return (
    <DoctorLineEditor
      kind={kind}
      lines={kind === 'fresh' ? lines.fresh : lines.dose}
      catalog={catalog}
      ready={lines.state === 'ready'}
      error={error}
      onAdd={lines.add}
      onRemove={lines.remove}
      onReread={lines.reread}
    />
  )
}

function LinesPart({ kind, data, fallback, mode, readOnly }: CustomProps & { kind: DoctorLineKind }) {
  const write = mode === 'stats' && !readOnly
  return (
    <div className="grid min-w-0 gap-3">
      {write && <Editor kind={kind} catalog={catalogOf(data)} />}
      <LineTable table={fallback} />
    </div>
  )
}

// ── 모양 검사(받은 data가 모델이 만든 모양인지) ─────────

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isTip = (v: unknown): v is string | null => v === null || typeof v === 'string'
const isRateCell = (v: unknown): v is RateCell =>
  isObj(v) && typeof v.text === 'string' && (v.value === null || (typeof v.value === 'number' && Number.isFinite(v.value))) && isTip(v.tip)
const isGoalCell = (v: unknown): v is GoalCell => isObj(v) && typeof v.text === 'string' && isTip(v.tip) && typeof v.good === 'boolean'

/** c55 자료 모양 검사 — 아니면 null(fallback 표) */
function ratesOf(data: unknown): RatesData | null {
  if (!isObj(data) || !Array.isArray(data.rows)) return null
  const ok = data.rows.every((row: unknown) => isObj(row) && typeof row.name === 'string' && typeof row.total === 'boolean' && isRateCell(row.fresh) && isRateCell(row.again))
  return ok ? (data as RatesData) : null
}

/** c60 자료 모양 검사 — 아니면 null(fallback 표) */
function goalsOf(data: unknown): GoalsData | null {
  if (!isObj(data) || !Array.isArray(data.rows)) return null
  const ok = data.rows.every(
    (row: unknown) => isObj(row) && typeof row.name === 'string' && isGoalCell(row.visits) && isGoalCell(row.newPatients) && isGoalCell(row.revenue),
  )
  return ok ? (data as GoalsData) : null
}

function Head({ names }: { names: readonly string[] }) {
  return (
    <thead>
      <tr>
        {names.map((name, i) => (
          <th key={i} scope="col" className={i === 0 ? ds.table.th : `${ds.table.th} text-right`}>
            {name}
          </th>
        ))}
      </tr>
    </thead>
  )
}

// ── c55 원장님별 신환·재진 치료율(AC-10049.7, 시안 .rb): 칸 = 짧은 막대 + 굵은 글, 병원 전체 줄은 이름 굵게 · 막대 진한 회색 ──

function RateTd({ cell, total }: { cell: RateCell; total: boolean }) {
  const text = <span className="min-w-11.5 text-right font-semibold">{cell.text}</span>
  return (
    <td title={tipOf(cell.tip)} className={ds.table.tdNum}>
      {cell.value === null ? (
        text
      ) : (
        <div className="flex items-center gap-2">
          <span className="relative h-2 min-w-7 flex-1 overflow-clip bg-st-h0">
            <span className={`absolute inset-y-0 left-0 ${total ? 'bg-st-ink-2' : 'bg-accent'}`} style={{ width: `${Math.min(100, Math.max(0, cell.value))}%` }} />
          </span>
          {text}
        </div>
      )}
    </td>
  )
}

function RatesPart({ data, fallback }: CustomProps) {
  const rates = ratesOf(data)
  if (rates === null) return <LineTable table={fallback} />
  return (
    <div className="overflow-x-auto">
      <table className={ds.table.table}>
        <Head names={['원장님', '신환', '재진']} />
        <tbody>
          {rates.rows.map((row, r) => (
            <tr key={`${r}:${row.name}`}>
              <td className={row.total ? `${ds.table.td} font-semibold` : ds.table.td}>{row.name}</td>
              <RateTd cell={row.fresh} total={row.total} />
              <RateTd cell={row.again} total={row.total} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── c60 원장님별 목표(AC-10049.8): 칸 = 채운 비율 글(오른쪽 맞춤), 목표를 채웠으면 초록 굵게 ──

function GoalTd({ cell }: { cell: GoalCell }) {
  return (
    <td title={tipOf(cell.tip)} className={ds.table.tdNum}>
      {cell.good ? <span className="font-semibold text-positive">{cell.text}</span> : cell.text}
    </td>
  )
}

function GoalsPart({ data, fallback }: CustomProps) {
  const goals = goalsOf(data)
  if (goals === null) return <LineTable table={fallback} />
  return (
    <div className="overflow-x-auto">
      <table className={ds.table.table}>
        <Head names={['원장님', '내원', '신환', '매출']} />
        <tbody>
          {goals.rows.map((row, r) => (
            <tr key={`${r}:${row.name}`}>
              <td className={ds.table.td}>{row.name}</td>
              <GoalTd cell={row.visits} />
              <GoalTd cell={row.newPatients} />
              <GoalTd cell={row.revenue} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── 옛 원장님별 진료 · 수납일지 조각(stats-restore): 고르기 · 탭 모양 ──

const NUMS_OK = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => typeof n === 'number' && Number.isFinite(n))
const isStr = (v: unknown): v is string => typeof v === 'string'
// 나눔 단추(시안 .seg) — PC 모양만(휴대폰 44px 높이는 쓰지 않음)
const SEG_ITEM = `${ds.seg.item.replace(' max-md:h-11', '')} whitespace-nowrap`
// 탭 · 칩: 카드 안 탭과 같은 모양(viz/Viz.tsx Tabs)
const TAB_ROW = 'flex flex-wrap gap-2'
const TAB_BUTTON =
  'h-7.5 cursor-pointer whitespace-nowrap rounded-control border px-3 text-small focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const TAB_ON = `${ds.segment.on} border-accent`
const TAB_OFF = `${ds.segment.off} border-line-strong bg-surface`
const CONTROL = 'flex flex-wrap items-center gap-x-3 gap-y-2 text-small text-st-muted'
const CONTROL_LABEL = 'font-semibold text-st-ink-2'
const SELECT =
  'h-8.75 cursor-pointer rounded-input border border-line-strong bg-field px-2.5 text-small font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const NOTE = 'text-small text-st-muted'
const AVERAGE = 'text-small text-st-ink-2'

function Seg<T extends string | number>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (next: T) => void }) {
  return (
    <div role="group" aria-label={label} className={ds.seg.track}>
      {options.map(([key, text]) => (
        <button key={String(key)} type="button" aria-pressed={key === value} onClick={() => onChange(key)} className={`${SEG_ITEM} ${key === value ? ds.seg.on : ds.seg.off}`}>
          {text}
        </button>
      ))}
    </div>
  )
}

function TabButtons({ label, names, at, onPick }: { label?: string; names: readonly string[]; at: number; onPick: (i: number) => void }) {
  return (
    <div role={label === undefined ? undefined : 'group'} aria-label={label} className={TAB_ROW}>
      {names.map((name, i) => (
        <button key={`${i}:${name}`} type="button" aria-pressed={i === at} onClick={() => onPick(i)} className={`${TAB_BUTTON} ${i === at ? TAB_ON : TAB_OFF}`}>
          {name}
        </button>
      ))}
    </div>
  )
}

// ── c51 원장님 한 분 병원 Block 다섯 줄(AC-17706.3, 옛 SunapSection BlockRows): 이름 | 가운데 a/b | 값, 아래 둘은 가는 선 아래 ──

const isBlockRow = (v: unknown): v is BlockRow => isObj(v) && isStr(v.label) && (v.note === null || isStr(v.note)) && isStr(v.middle) && isStr(v.value)
function blockOf(data: unknown): BlockData | null {
  if (!isObj(data) || !Array.isArray(data.top) || !Array.isArray(data.below)) return null
  return data.top.every(isBlockRow) && data.below.every(isBlockRow) ? (data as BlockData) : null
}
const BLOCK_LIST = 'grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 gap-y-1 text-small leading-5'

function BlockList({ rows, below }: { rows: readonly BlockRow[]; below: boolean }) {
  return (
    <dl className={below ? `mt-1.5 border-t border-st-line pt-1.5 ${BLOCK_LIST}` : BLOCK_LIST}>
      {rows.map((row, i) => (
        <div key={`${i}:${row.label}`} className="contents">
          <dt className="min-w-0 text-st-ink-2">
            {row.label}
            {row.note === null ? null : (
              <>
                {' '}
                <span className="text-st-muted">{row.note}</span>
              </>
            )}
          </dt>
          <dd className="text-right whitespace-nowrap text-st-muted tabular-nums">{row.middle}</dd>
          <dd className="text-right font-semibold whitespace-nowrap text-st-ink tabular-nums">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function BlockPart({ data, fallback }: CustomProps) {
  const block = blockOf(data)
  if (block === null) return <LineTable table={fallback} />
  return (
    <div className="min-w-0">
      <BlockList rows={block.top} below={false} />
      <BlockList rows={block.below} below />
    </div>
  )
}

// ── c53a 원장님별 진료(AC-17708.1~3, 옛 DoctorRxSection BaseParts · FuPart · MixPart) ──

type Fu = 'visit' | 'base'
type Win = 7 | 14 | 30
type FuTab = 'fu' | 'mix'
const FU_OPTIONS: readonly (readonly [Fu, string])[] = [
  ['visit', '방문 기준'],
  ['base', '묶음 기준'],
]
const WIN_OPTIONS: readonly (readonly [Win, string])[] = [
  [7, '7일 안'],
  [14, '14일 안'],
  [30, '30일 안'],
]
const FU_MISSING = '30일이 다 지난 날이 없어 아직 셀 수 없어요. 더 앞 기간을 고르면 보여요.'
const FU_AVERAGE = '평균 F/U 주기는 30일 안에 다시 온 경우만이에요.'

const isFuSide = (v: unknown): v is FuSide =>
  isObj(v) && NUMS_OK(v.counted) && NUMS_OK(v.d7) && NUMS_OK(v.d14) && NUMS_OK(v.d30) && NUMS_OK(v.days) && NUMS_OK(v.patients) && NUMS_OK(v.times)
const isFuBase = (v: unknown): v is FuBase =>
  isObj(v) &&
  isStr(v.key) &&
  isStr(v.name) &&
  isFuSide(v.visit) &&
  isFuSide(v.base) &&
  NUMS_OK(v.got) &&
  NUMS_OK(v.only) &&
  Array.isArray(v.with) &&
  v.with.every((one: unknown) => isObj(one) && isStr(one.key) && isStr(one.name) && NUMS_OK(one.days))
function fuOf(data: unknown): FuData | null {
  if (!isObj(data) || !Array.isArray(data.doctors) || !data.doctors.every(isStr) || !Array.isArray(data.bases) || data.bases.length === 0) return null
  return data.bases.every(isFuBase) ? (data as FuData) : null
}

const num = (per: readonly number[], c: number) => per[c] ?? 0
/** 원장님마다 비율 막대(0~100%, 옛 rateBars): 분모가 0이면 그 칸 `–` */
function ratioBars(doctors: readonly string[], a: readonly number[], b: readonly number[], count: (a: number, b: number) => string): Extract<Viz, { kind: 'hbars' }> {
  return {
    kind: 'hbars',
    rows: doctors.map((label, c) => {
      const p = permille({ a: num(a, c), b: num(b, c) })
      return p === null ? { label, value: 0, text: '–', max: 100 } : { label, value: p / 10, text: `${rateText(p)} · ${count(num(a, c), num(b, c))}`, max: 100 }
    }),
  }
}

function Average({ label, doctors, text }: { label: string; doctors: readonly string[]; text: (c: number) => string }) {
  return (
    <p className={AVERAGE}>
      <b className="font-semibold text-st-ink">{label}</b> {doctors.map((doctor, c) => `${doctor} ${text(c)}`).join(' · ')}
    </p>
  )
}

function FuView({ doctors, base, fu, win }: { doctors: readonly string[]; base: FuBase; fu: Fu; win: Win }) {
  const side = fu === 'visit' ? base.visit : base.base
  const counted = side.counted.some((n) => n > 0)
  const within = win === 7 ? side.d7 : win === 14 ? side.d14 : side.d30
  return (
    <div className="grid gap-2">
      {counted ? (
        <>
          <HBarsBlock viz={ratioBars(doctors, within, side.counted, (a, b) => `${formatCount(a)}/${formatCount(b)}건`)} />
          <Average label="평균 F/U 주기:" doctors={doctors} text={(c) => averageText(num(side.days, c), num(side.d30, c), '일')} />
        </>
      ) : (
        <p className="text-body text-ink-2">{FU_MISSING}</p>
      )}
      <Average label="평균 횟수:" doctors={doctors} text={(c) => averageText(num(side.times, c), num(side.patients, c), '회')} />
    </div>
  )
}

function MixView({ doctors, base }: { doctors: readonly string[]; base: FuBase }) {
  if (base.got.every((n) => n <= 0)) return <p className="text-body text-ink-2">{`이 기간에 ${base.name} 받은 날이 없어요.`}</p>
  const lines = [...base.with.map((one) => ({ key: one.key, label: `+ ${one.name}`, days: one.days })), { key: '\u0000only', label: `${base.name}만`, days: base.only }]
  return (
    <div className="grid gap-4">
      {lines.map((line) => (
        <div key={line.key} className="grid gap-2">
          <p className="text-small font-semibold text-st-ink-2">{line.label}</p>
          <HBarsBlock viz={ratioBars(doctors, line.days, base.got, (a) => countText(a))} />
        </div>
      ))}
    </div>
  )
}

function FuPart({ data, fallback, mode }: CustomProps) {
  const fu = fuOf(data)
  const [chosen, setChosen] = useState<string | null>(null)
  const [count, setCount] = useState<Fu>('visit')
  const [win, setWin] = useState<Win>(30)
  const [tab, setTab] = useState<FuTab>('fu')
  if (fu === null || mode !== 'stats') return <LineTable table={fallback} />
  // 처음 기준 = 이름에 '주사'가 든 첫 묶음, 없으면 첫 묶음(옛 BaseParts)
  const base = fu.bases.find((one) => one.key === chosen) ?? fu.bases.find((one) => one.name.includes('주사')) ?? fu.bases[0]!
  const others = base.with.map((one) => one.name).join('·')
  const note =
    tab === 'mix'
      ? `${base.name} 받은 날, 같은 날 함께 받은 묶음의 비율이에요. 한 날에 둘 이상 받으면 칸마다 세서, 더하면 100%가 넘을 수 있어요. '${base.name}만'은 그날 ${others} 없이 받은 날이에요.`
      : count === 'visit'
        ? `방문 기준은 무슨 진료로든 다시 온 날을 셉니다. ${FU_AVERAGE}`
        : `${base.name} 기준은 ${base.name} 다시 받은 날만 셉니다. ${FU_AVERAGE}`
  return (
    <div className="grid min-w-0 gap-3">
      <h4 className="text-small font-semibold text-st-ink-2">원장님별 진료</h4>
      <div className={CONTROL}>
        <label className="inline-flex items-center gap-2">
          <span className={CONTROL_LABEL}>기준 묶음</span>
          <select aria-label="기준 묶음" value={base.key} onChange={(event) => setChosen(event.target.value)} className={SELECT}>
            {fu.bases.map((one) => (
              <option key={one.key} value={one.key}>
                {one.name}
              </option>
            ))}
          </select>
        </label>
        <span className={CONTROL_LABEL}>세는 것</span>
        <Seg<Fu> label="세는 것" options={FU_OPTIONS} value={count} onChange={setCount} />
      </div>
      <div className={CONTROL}>
        <span className={CONTROL_LABEL}>날수</span>
        <Seg<Win> label="날수" options={WIN_OPTIONS} value={win} onChange={setWin} />
      </div>
      <TabButtons label="보는 것" names={[`${base.name} 환자 F/U`, '함께 받은 치료']} at={tab === 'fu' ? 0 : 1} onPick={(i) => setTab(i === 0 ? 'fu' : 'mix')} />
      {tab === 'fu' ? <FuView doctors={fu.doctors} base={base} fu={count} win={win} /> : <MixView doctors={fu.doctors} base={base} />}
      <p className={NOTE}>{note}</p>
    </div>
  )
}

// ── c53c 원장님별 처방 비교 나눠 보기(AC-17708.4, 옛 DoctorRxSection 나눠 보기 · bucketsOf): 기간 합계 = 지금 묶음 탭 그림 ──

type By = 'sum' | 'week' | 'month'
const BY_OPTIONS: readonly (readonly [By, string])[] = [
  ['sum', '기간 합계'],
  ['week', '요일별'],
  ['month', '월별'],
]
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']
const WEEK_NOTE = '요일별은 그 날짜의 요일로 나눠 셉니다.'
const MONTH_NOTE = '월별은 그 날짜가 든 달로 나눠 셉니다. 기간 첫 달·끝 달은 기간 안 날만이에요.'

const isCounts = (v: unknown): v is SplitCounts =>
  isObj(v) &&
  NUMS_OK(v.sum) &&
  Array.isArray(v.week) &&
  v.week.every(NUMS_OK) &&
  Array.isArray(v.month) &&
  v.month.every((one: unknown) => isObj(one) && isStr(one.key) && NUMS_OK(one.value))
type HBarsViz = Extract<Viz, { kind: 'hbars' }>
type TabsViz = Extract<Viz, { kind: 'tabs' }> & { tabs: { name: string; viz: HBarsViz }[] }
const isHBars = (v: unknown): v is HBarsViz =>
  isObj(v) && v.kind === 'hbars' && Array.isArray(v.rows) && v.rows.every((row: unknown) => isObj(row) && isStr(row.label) && typeof row.value === 'number' && isStr(row.text))
const isTabs = (v: unknown): v is TabsViz => isObj(v) && v.kind === 'tabs' && Array.isArray(v.tabs) && v.tabs.every((tab: unknown) => isObj(tab) && isStr(tab.name) && isHBars(tab.viz))
function splitOf(data: unknown): SplitData | null {
  if (!isObj(data) || !Array.isArray(data.doctors) || !data.doctors.every(isStr) || !isCounts(data.visits) || !isTabs(data.tabs)) return null
  if (!Array.isArray(data.lines) || !data.lines.every((line: unknown) => isObj(line) && isStr(line.key) && isStr(line.name) && isCounts(line))) return null
  return data as SplitData
}

/** 지금 묶음 탭 그림(카드 안 탭 · 원장님 가로 막대, 비교할 쪽 짝이 있으면 그대로) */
function SplitTabs({ tabs }: { tabs: TabsViz }) {
  const [pick, setPick] = useState(0)
  if (tabs.tabs.length === 0) return null
  const at = Math.min(pick, tabs.tabs.length - 1)
  return (
    <div className="grid gap-3">
      <TabButtons names={tabs.tabs.map((tab) => tab.name)} at={at} onPick={setPick} />
      <HBarsBlock key={at} viz={tabs.tabs[at]!.viz} />
    </div>
  )
}

type Bucket = { label: string; pick: (counts: SplitCounts) => readonly number[] | undefined }
/** 요일별: 월~일 가운데 보이는 원장님 진료가 있는 요일. 월별: 기간 안 달(여러 해면 `YYYY년 M월`) */
function bucketsOf(visits: SplitCounts, by: 'week' | 'month'): Bucket[] {
  if (by === 'week') {
    return WEEKDAYS.flatMap((label, j) => ((visits.week[j] ?? []).some((n) => n > 0) ? [{ label, pick: (counts: SplitCounts) => counts.week[j] }] : []))
  }
  const keys = visits.month.map((month) => month.key)
  const years = new Set(keys.map((key) => key.slice(0, 4)))
  return keys.map((key) => ({
    label: years.size > 1 ? `${Number(key.slice(0, 4))}년 ${Number(key.slice(5, 7))}월` : `${Number(key.slice(5, 7))}월`,
    pick: (counts: SplitCounts) => counts.month.find((month) => month.key === key)?.value,
  }))
}

function SplitGrid({ split, by }: { split: SplitData; by: 'week' | 'month' }) {
  const [pick, setPick] = useState(0)
  if (split.lines.length === 0) return null
  const at = Math.min(pick, split.lines.length - 1)
  const line = split.lines[at]!
  const buckets = bucketsOf(split.visits, by)
  const cells = buckets.map((bucket) => split.doctors.map((_, c) => permille({ a: num(bucket.pick(line) ?? [], c), b: num(bucket.pick(split.visits) ?? [], c) })))
  const top = Math.max(1, ...cells.flat().map((p) => p ?? 0))
  const total = split.doctors.map((doctor, c) => `${doctor} ${rateText(permille({ a: num(line.sum, c), b: num(split.visits.sum, c) }))}`).join(' · ')
  return (
    <div className="grid gap-3">
      <TabButtons label="묶음" names={split.lines.map((one) => one.name)} at={at} onPick={setPick} />
      <div className="overflow-x-auto">
        <table className={ds.table.table}>
          <Head names={[by === 'week' ? '요일' : '달', ...split.doctors]} />
          <tbody>
            {buckets.map((bucket, r) => (
              <tr key={bucket.label}>
                <td className={ds.table.td}>{bucket.label}</td>
                {cells[r]!.map((p, c) => (
                  <td key={c} className={ds.table.tdNum}>
                    <div className="flex items-center justify-end gap-2">
                      {p === null ? null : (
                        <span className="relative h-2 min-w-7 flex-1 overflow-clip bg-st-h0">
                          <span className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${(p / top) * 100}%` }} />
                        </span>
                      )}
                      <span className="min-w-11.5 text-right font-semibold">{rateText(p)}</span>
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={NOTE}>{`${by === 'week' ? WEEK_NOTE : MONTH_NOTE} 기간 합계는 ${total}예요.`}</p>
    </div>
  )
}

function SplitPart({ data, fallback, mode }: CustomProps) {
  const split = splitOf(data)
  const [by, setBy] = useState<By>('sum')
  if (split === null) return <LineTable table={fallback} />
  // 보고 미리 보기: 지금 묶음 탭 그림만(AC-17708.5)
  if (mode !== 'stats') return <SplitTabs tabs={split.tabs as TabsViz} />
  return (
    <div className="grid min-w-0 gap-3">
      <div className={CONTROL}>
        <span className={CONTROL_LABEL}>나눠 보기</span>
        <Seg<By> label="나눠 보기" options={BY_OPTIONS} value={by} onChange={setBy} />
        <span>진료 100건 중 몇 건</span>
      </div>
      {by === 'sum' ? <SplitTabs tabs={split.tabs as TabsViz} /> : <SplitGrid key={by} split={split} by={by} />}
    </div>
  )
}

export const CUSTOM: CustomMap = {
  'c51:block': (props) => <BlockPart {...props} />,
  'c53a:fu': (props) => <FuPart {...props} />,
  'c53b:lines': (props) => <LinesPart {...props} kind="fresh" />,
  'c53c:split': (props) => <SplitPart {...props} />,
  'c53d:lines': (props) => <LinesPart {...props} kind="dose" />,
  'c55:rates': (props) => <RatesPart {...props} />,
  'c60:goals': (props) => <GoalsPart {...props} />,
}
