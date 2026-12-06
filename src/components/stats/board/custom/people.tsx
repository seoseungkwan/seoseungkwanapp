import { DoctorLineEditor } from '@/components/stats/sections/DoctorLineEditor'
import { useDoctorLines, type DoctorLineKind, type DoctorLineStore } from '@/components/stats/sections/useDoctorLines'
import type { RxLine } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import { addDoctorLine, readDoctorLines, removeDoctorLine } from '@/lib/storage/doctorLines'
import type { GoalCell, GoalsData, RateCell, RatesData, TableModel } from '@/types/statsBoard'
import { SplitText } from '../viz/Table'
import type { CustomMap, CustomProps } from './index'

// 원장님 탭 특수 부품(spec stats-board design.md §1 custom, REQ-10015). 53b 신환 재방문 · 53d 총투여량 카드는 원장님 줄(만든 처방 줄)로
// 숫자를 내므로, 통계 화면(쓰기 됨)이면 지금 줄 만들기 상자(DoctorLineEditor + useDoctorLines, 저장은 lib/storage/doctorLines)를 표 위에 둔다.
// 관리자 보는 중 · 보고 미리 보기(readOnly) · 받는 HTML(report)이면 표(fallback)만 그리고 저장소를 부르지 않는다.
// 만든 줄은 다음에 불러올 때 숫자에 들어간다(Worker 묻기는 통계 화면 몫)
// 원장님이 많을 때(REQ-10049, design.md §32): 줄 표는 받은 표의 split으로 두 줄 칸(AC-10049.2) · tips로 칸 풍선(AC-10049.3),
// 새 부품 둘 — c55 신환·재진 치료율 막대 표(AC-10049.7) · c60 목표 표(AC-10049.8). 둘은 mode와 상관없이 같은 모양이고 저장소를 부르지 않는다.
// 받은 자료가 그 모양이 아니면 fallback 표를 그린다(받는 HTML은 Viz가 부품 대신 fallback 표를 그림)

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

export const CUSTOM: CustomMap = {
  'c53b:lines': (props) => <LinesPart {...props} kind="fresh" />,
  'c53d:lines': (props) => <LinesPart {...props} kind="dose" />,
  'c55:rates': (props) => <RatesPart {...props} />,
  'c60:goals': (props) => <GoalsPart {...props} />,
}
