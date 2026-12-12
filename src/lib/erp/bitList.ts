import type { ClosingDay, OverlapChoice } from '@/types/closing'
import type { BitErpSettings, ErpCell, ErpLine, ErpList, ErpRow, ErpWhy, PlannedCell } from '@/types/erp'
import { bitCells, overlapAsks } from './bitCells'
import { bitWarnings } from './bitWarnings'
import type { Where } from './fillJob'
import { shortSection, WHY_ORDER } from './text'

// 비트 목록: 칸 계획 131칸을 ERP 화면 차례의 줄로(specs/erp-tab design.md 5절). 의사랑 목록(uisList)과 같은 모양이고 직접 입력 줄은 없다.
// 화면 · 엑셀 · 채울 쪽지가 이 표를 함께 쓴다. 순수 함수, 합계 숫자만 다룬다

const FIELDS = '낱칸'
/** group = 칸 자리의 구역(업무일지 1 box · 업무일지 2 card, 낱칸은 FIELDS). 구역 안 칸은 칸 계획 차례 그대로 온다 */
const SECTIONS: readonly { journal?: string; text: string; sub?: string; group: string }[] = [
  { journal: '업무일지 1', text: '진료 · 치료현황', group: '1|진료 · 치료현황' },
  { text: '외래 수입', group: '1|외래 수입' },
  { text: '입원수입', group: '1|입원수입' },
  { text: '환자현황', group: '1|환자현황' },
  { journal: '업무일지 2', text: '예약', group: '2|예약' },
  { text: '치료별 신환/90일초진/재진 건수', group: '2|치료별 신환/90일초진/재진 건수' },
  { text: '연령별 신환/90일초진/재진', group: '2|연령별 신환/90일초진/재진' },
  { text: '운영 지표', group: FIELDS },
  { text: '치료별 매출', sub: '금액(원)', group: '2|치료별 매출' },
]

function groupOf(w: Where): string {
  if (w.j === 1) return `1|${w.box}`
  return 'field' in w ? FIELDS : `2|${w.card}`
}

/** 줄 이름과 열. 열이 하나뿐인 표(치료별 매출 · 실예약환자수)는 열을 적지 않는다 */
function labelOf(w: Where): { name: string; col: string | null } {
  if (w.j === 1) return { name: w.row, col: null }
  if ('field' in w) return { name: w.field, col: null }
  return { name: w.row, col: w.card === '치료별 매출' || w.row === '실예약환자수' ? null : w.col }
}

const cellOf = ({ value, why }: PlannedCell): ErpCell => (value !== null ? { value } : { why: why ?? 'unknown' })

/** 모든 날이 같은 까닭으로 비었으면 그 까닭. 값이 하나라도 있거나 날이 없으면 null */
function rowWhyOf(cells: readonly ErpCell[]): ErpWhy | null {
  const whys = new Set(cells.map((cell) => ('why' in cell ? cell.why : null)))
  return whys.size === 1 ? [...whys][0] : null
}

const INTO: Record<OverlapChoice, string> = { both: '둘 다에', carm: '씨암에만', sono: 'SONO에만' }

/** 씨암 · SONO를 같이 받은 진료를 어디에 넣었나 한 줄. '씨암에만' · 'SONO에만'은 정말 뺀 날(금액이 겹친 날)의 진료만 센다 */
function overlapNotes(days: readonly ClosingDay[], choice: OverlapChoice): string[] {
  const visitsOf = (some: readonly ClosingDay[]) => some.reduce((sum, day) => sum + (day.overlap?.visits ?? 0), 0)
  const line = (n: number, rest: string) => [`씨암 · SONO를 같이 받은 진료 ${n.toLocaleString('ko-KR')}건은 ${rest} 넣었어요.`]
  const all = visitsOf(days)
  if (all === 0) return []
  if (choice === 'both') return line(all, `코드 설정대로 ${INTO.both}`)
  const moved = visitsOf(days.filter((day) => overlapAsks(day.overlap)))
  return moved > 0 ? line(moved, `코드 설정대로 ${INTO[choice]}`) : line(all, '금액이 겹치지 않아 둘 다에')
}

/** 날마다 온 답(날짜 차례) + 설정 → 목록 131줄 */
export function buildBitList(days: readonly ClosingDay[], s: BitErpSettings): ErpList {
  const plans = days.map((day) => bitCells(day, s))
  // 칸 수 · 차례는 늘 같아 자리 번호로 짝짓는다(기타 이름이 다른 줄 이름과 같아도 섞이지 않는다). 날이 없어도 줄은 있어야 해 빈 하루로 뼈대를 만든다
  const frame = bitCells(EMPTY_DAY, s)
  const texts = days.map(bitWarnings)

  const lines = SECTIONS.flatMap(({ journal, text, sub, group }): ErpLine[] => [
    ...(journal === undefined ? [] : [{ kind: 'journal' as const, text: journal }]),
    { kind: 'section', text, ...(sub === undefined ? {} : { sub }) },
    ...frame.flatMap(({ where }, i): ErpRow[] => {
      if (groupOf(where) !== group) return []
      const cells = plans.map((plan) => cellOf(plan[i]))
      return [{ kind: 'row', key: `cell|${i}`, where, section: shortSection(text), ...labelOf(where), cells, rowWhy: rowWhyOf(cells) }]
    }),
  ])

  const seen = new Set(plans.flatMap((plan) => plan.map(({ why }) => why)))
  return {
    source: 'bit',
    days: days.map((day, i) => ({ date: day.date, zero: day.patients.total === 0, warn: texts[i].length > 0, files: null })),
    lines,
    rowCount: frame.length,
    directCount: 0,
    whys: WHY_ORDER.filter((why) => seen.has(why)),
    warnings: days.flatMap((day, i) => texts[i].map((text) => ({ date: day.date, text }))),
    notes: overlapNotes(days, s.overlap),
  }
}

const EMPTY_DAY: ClosingDay = {
  date: '',
  patients: { new: 0, first90: 0, return: 0, ptVisit: null, noExamFee: 0, total: 0 },
  groups: [],
  ages: [],
  money: {
    total: null, insurer: null, receivableIn: null, unpaidNew: null, noncovered: null, discount: null,
    disabledFund: null, received: null, card: null, cash: null, transfer: null, refund: null,
  },
  inpatientVisits: 0,
  reservations: { kinds: [], patients: 0 },
  injection: null,
  overlap: null,
  warnings: { moneyUnconfirmed: false, splitUnconfirmed: false, unpaidVisits: 0, unknownAge: 0, noHistory: false },
}
