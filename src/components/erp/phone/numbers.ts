import type { Where } from '@/lib/erp/fillJob'
import { shortSection, WHY_TEXT } from '@/lib/erp/text'
import { readErpJob } from '@/lib/phoneMemo/messages'
import type { ErpWhy } from '@/types/erp'
import type { PcSay } from '@/types/phoneMemo'

// 병원 PC가 보낸 쪽지 글 → 폰에 그릴 숫자(specs/phone-erp AC-19402.1 ~ .4). 뒤에 서명할 바로 그 글에서만 읽는다: 본 것 = 서명한 것.
// 그래서 모르는 구역이 있어도 빼지 않고 제 이름으로 보인다. 순수 함수, 집계 숫자뿐이다

export type NumRow = { name: string; text: string; blank: boolean }
/** count = '6칸 · 빈칸 4'(빈칸이 없으면 '6칸') */
export type NumGroup = { name: string; count: string; rows: NumRow[] }
/** 업무일지 2만 안에 작은 묶음(subs)이 있다 */
export type NumSection = NumGroup & { subs: NumGroup[] }
export type NumTile = { name: string; value: string | null; unit: string }
/** filled = 값이 있는 칸 수. 진료 0건(zero)인 날은 채우지 않으므로 늘 0 */
export type DayNums = { date: string; zero: boolean; tiles: NumTile[]; sections: NumSection[]; filled: number; warns: string[] }
/** id = 쪽지 이름표(진행 · 결과가 이 쪽지 것인지 가린다), job = 서명할 쪽지 글 */
export type ErpNumbers = { id: string; job: string; hospital: string; days: DayNums[]; notes: string[]; receivedAt?: number }

const JOURNAL_2 = '업무일지 2'
const FIELDS = '운영 지표'
/** 업무일지 1은 많이 보는 차례, 업무일지 2는 ERP 화면 차례(시안). 여기 없는 구역은 뒤에 붙는다 */
const BOXES = ['환자현황', '진료 · 치료현황', '외래 수입', '입원수입']
const CARDS = ['예약', '치료별 건수', '연령별', FIELDS, '치료별 매출']
const TILES: readonly { name: string; box: string; row: string; unit: string }[] = [
  { name: '환자 합계', box: '환자현황', row: '합계', unit: '명' },
  { name: '신환', box: '환자현황', row: '신환', unit: '명' },
  { name: '외래 총매출', box: '외래 수입', row: '외래 총매출', unit: '' },
  { name: '진료수납액', box: '외래 수입', row: '진료수납액', unit: '' },
]

/** 값은 쉼표 없는 정수 글자다(fillJob.ts, 열다섯 자리까지) */
const comma = (value: string) => Number(value).toLocaleString('ko-KR')

function placeOf(where: Where): { group: string; name: string } {
  if (where.j === 1) return { group: where.box, name: where.row }
  if ('field' in where) return { group: FIELDS, name: where.field }
  // 열이 하나뿐인 줄(치료별 매출 · 실예약환자수)은 열을 적지 않는다(ERP 마감 표와 같음)
  const plain = where.card === '치료별 매출' || where.row === '실예약환자수'
  return { group: shortSection(where.card), name: plain ? where.row : `${where.row} · ${where.col}` }
}

function countOf(rows: readonly NumRow[]): string {
  const blank = rows.filter((row) => row.blank).length
  return blank > 0 ? `${rows.length - blank}칸 · 빈칸 ${blank}` : `${rows.length}칸`
}

/** 정해 둔 차례 먼저, 모르는 이름은 온 차례대로 뒤에 */
function groupsOf(rows: ReadonlyMap<string, NumRow[]>, order: readonly string[]): NumGroup[] {
  const names = [...order.filter((name) => rows.has(name)), ...[...rows.keys()].filter((name) => !order.includes(name))]
  return names.map((name) => ({ name, count: countOf(rows.get(name)!), rows: rows.get(name)! }))
}

function dayOf(date: string, zero: boolean, cells: readonly Where[], values: readonly (string | null)[], whys: readonly (ErpWhy | null)[], warns: string[]): DayNums {
  const boxes = new Map<string, NumRow[]>()
  const cards = new Map<string, NumRow[]>()
  cells.forEach((where, i) => {
    const { group, name } = placeOf(where)
    const value = values[i]
    const why = whys[i]
    const row: NumRow = value !== null ? { name, text: comma(value), blank: false } : { name, text: why ? WHY_TEXT[why].cell : '비워 둠', blank: true }
    const into = where.j === 1 ? boxes : cards
    into.set(group, [...(into.get(group) ?? []), row])
  })
  const sections: NumSection[] = groupsOf(boxes, BOXES).map((group) => ({ ...group, subs: [] }))
  if (cards.size > 0) sections.push({ name: JOURNAL_2, count: countOf([...cards.values()].flat()), rows: [], subs: groupsOf(cards, CARDS) })
  const tiles = TILES.map(({ name, box, row, unit }) => {
    const i = cells.findIndex((where) => where.j === 1 && where.box === box && where.row === row)
    const value = i < 0 ? null : values[i]
    return { name, value: value === null ? null : comma(value), unit }
  })
  return { date, zero, tiles, sections, filled: zero ? 0 : values.filter((value) => value !== null).length, warns }
}

/** Worker가 모양을 이미 봤지만(readPcSay), 그릴 것은 여기서 쪽지 글을 다시 읽어 만든다. 쪽지가 아니면 null */
export function numbersOf(say: Extract<PcSay, { k: 'erpNums' }>): ErpNumbers | null {
  const job = readErpJob(say.job)
  if (job === null) return null
  return {
    id: job.id,
    job: say.job,
    hospital: job.hospital,
    days: job.days.map(({ date, zero, values }, i) =>
      dayOf(date, zero, job.cells, values, say.whys[i] ?? [], say.warns.filter((warn) => warn.date === date).map((warn) => warn.text)),
    ),
    notes: say.notes,
    ...(say.uis && { receivedAt: say.uis.at }),
  }
}

/** 실제로 채울 날 */
export const fillDays = (nums: ErpNumbers): DayNums[] => nums.days.filter((day) => !day.zero)
export const filledCells = (nums: ErpNumbers): number => nums.days.reduce((sum, day) => sum + day.filled, 0)
