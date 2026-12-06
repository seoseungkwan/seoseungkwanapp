import { DoctorLineEditor } from '@/components/stats/sections/DoctorLineEditor'
import { useDoctorLines, type DoctorLineKind, type DoctorLineStore } from '@/components/stats/sections/useDoctorLines'
import type { RxLine } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import { addDoctorLine, readDoctorLines, removeDoctorLine } from '@/lib/storage/doctorLines'
import type { TableModel } from '@/types/statsBoard'
import type { CustomMap, CustomProps } from './index'

// 원장님 탭 특수 부품(spec stats-board design.md §1 custom, REQ-10015). 53b 신환 재방문 · 53d 총투여량 카드는 원장님 줄(만든 처방 줄)로
// 숫자를 내므로, 통계 화면(쓰기 됨)이면 지금 줄 만들기 상자(DoctorLineEditor + useDoctorLines, 저장은 lib/storage/doctorLines)를 표 위에 둔다.
// 관리자 보는 중 · 보고 미리 보기(readOnly) · 받는 HTML(report)이면 표(fallback)만 그리고 저장소를 부르지 않는다.
// 만든 줄은 다음에 불러올 때 숫자에 들어간다(Worker 묻기는 통계 화면 몫)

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

// 총 투여량 칸(AC-10047.2): 첫 ` · ` 앞(양)은 굵은 윗줄, 뒤(`{n}건 · 한 번 평균 {r}`)는 작은 흐린 아랫줄. ` · `가 없으면 지금처럼 한 줄
function SplitCell({ text }: { text: string }) {
  const cut = text.indexOf(' · ')
  if (cut < 0) return <>{text}</>
  return (
    <>
      <span className="block font-semibold">{text.slice(0, cut)}</span>
      <span className="block text-caption text-muted">{text.slice(cut + 3)}</span>
    </>
  )
}

function LineTable({ table, split = false }: { table: TableModel; split?: boolean }) {
  const left = new Set(table.lefts)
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
                <td key={i} className={left.has(i) ? ds.table.td : ds.table.tdNum}>
                  {split && !left.has(i) && typeof cell === 'string' ? <SplitCell text={cell} /> : cellText(cell)}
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
      <LineTable table={fallback} split={kind === 'dose'} />
    </div>
  )
}

export const CUSTOM: CustomMap = {
  'c53b:lines': (props) => <LinesPart {...props} kind="fresh" />,
  'c53d:lines': (props) => <LinesPart {...props} kind="dose" />,
}
