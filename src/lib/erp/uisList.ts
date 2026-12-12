import type { ErpCell, ErpLine, ErpList, ErpRow, ErpWhy, PlannedCell, UisDay, UisErpSettings } from '@/types/erp'
import type { Where } from './fillJob'
import { uisCells, uisPeople, uisWarnings } from './uisCells'
import { UIS_QTY_NOTE, uisRsvNote } from './uisText'

// 의사랑 목록: 칸 계획 131칸 + 직접 입력 18줄을 ERP 화면 차례로(specs/erp-tab design.md 5절, 본 의사랑판 시트 차례 extension-erp uisSheet.ts).
// 화면 · 엑셀 · 채울 쪽지가 이 표를 함께 쓴다. 순수 함수, 합계 숫자만 다룬다

/** 직접 입력 줄. after = 그 이름 줄 바로 뒤(없으면 구역 끝) */
type Direct = { name: string; col?: string; after?: string }
/** group = 칸 자리의 구역(업무일지 1 box · 업무일지 2 card, 낱칸은 FIELDS). 그 구역의 칸은 칸 계획 차례 그대로 온다 */
type Section = { journal?: string; text: string; sub?: string; short?: string; group?: string; directs?: Direct[] }

const FIELDS = '낱칸'
const direct = (...names: string[]): Direct[] => names.map((name) => ({ name }))

const SECTIONS: readonly Section[] = [
  { journal: '업무일지 1', text: '진료 · 치료현황', short: '치료현황', group: '1|진료 · 치료현황' },
  { text: '외래 수입', group: '1|외래 수입', directs: [{ name: 'MOU 감액', after: '감액' }] },
  { text: '입원수입', group: '1|입원수입' },
  { text: '지출', directs: direct('현금', '카드', 'FREE') },
  { text: '환자현황', group: '1|환자현황' },
  { text: '신환경로', directs: direct('지인소개', '간판', '인터넷', '홍보물', '기타') },
  { journal: '업무일지 2', text: '예약', group: '2|예약' },
  { text: '치료별 신환/90일초진/재진 건수', short: '치료별 건수', group: '2|치료별 신환/90일초진/재진 건수' },
  {
    text: '상담-전환률',
    directs: ['도수치료', '체외충격파', '기타'].flatMap((name) => ['상담건수', '예약건수', '실행건수'].map((col) => ({ name, col }))),
  },
  { text: '연령별 신환/90일초진/재진', short: '연령별', group: '2|연령별 신환/90일초진/재진' },
  { text: '운영 지표', group: FIELDS },
  { text: '치료별 매출', sub: '금액(원)', group: '2|치료별 매출' },
]

const WHY_ORDER: readonly ErpWhy[] = ['unpicked', 'unknown', 'missing', 'none', 'direct']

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

const cellOf = ({ value, why }: PlannedCell): ErpCell => (value !== null ? { value } : { why: why ?? 'missing' })

/** 모든 날이 같은 까닭으로 비었으면 그 까닭. 값이 하나라도 있거나 날이 없으면 null */
function rowWhyOf(cells: readonly ErpCell[]): ErpWhy | null {
  const whys = new Set(cells.map((cell) => ('why' in cell ? cell.why : null)))
  return whys.size === 1 ? [...whys][0] : null
}

/** 예약환자통계의 예약 · 내원 수: 위쪽 표, 없거나 못 읽었으면 아래쪽 표 줄 수. 둘 다 모르면 null */
function rsvOf({ date, reads: { rsv, rsvPatients } }: UisDay): { date: string; total: number; visited: number } | null {
  if (rsv !== undefined && rsv.total !== null && rsv.visited !== null) return { date, total: rsv.total, visited: rsv.visited }
  if (rsvPatients === undefined || rsvPatients.columns.includes('차트번호') || rsvPatients.columns.includes('방문여부')) return null
  return { date, total: rsvPatients.rows, visited: rsvPatients.visited }
}

/** 날마다 묶은 것(uisDays — 날짜 차례) + 설정 → 목록 149줄 */
export function buildUisList(days: readonly UisDay[], s: UisErpSettings): ErpList {
  const plans = days.map((day) => uisCells(day, s))
  // 칸 수 · 차례는 설정과 상관없이 늘 131칸이라 자리 번호로 짝짓는다(기타 이름이 다른 줄 이름과 같아도 섞이지 않는다)
  const frame = uisCells({ date: '', reads: {} }, s)
  const texts = days.map((day) => uisWarnings(day, s))

  const rowOf = (key: string, where: Where | null, section: string, name: string, col: string | null, cells: ErpCell[]): ErpRow => ({
    kind: 'row', key, where, section, name, col, cells, rowWhy: rowWhyOf(cells),
  })
  const lines = SECTIONS.flatMap(({ journal, text, sub, short = text, group, directs = [] }): ErpLine[] => {
    const directRow = ({ name, col }: Direct) =>
      rowOf(`direct|${text}|${name}|${col ?? ''}`, null, short, name, col ?? null, days.map(() => ({ why: 'direct' })))
    const rows = frame.flatMap(({ where }, i) => {
      if (groupOf(where) !== group) return []
      const { name, col } = labelOf(where)
      const row = rowOf(`cell|${i}`, where, short, name, col, plans.map((plan) => cellOf(plan[i])))
      return [row, ...directs.filter((d) => d.after === name).map(directRow)]
    })
    return [
      ...(journal === undefined ? [] : [{ kind: 'journal' as const, text: journal }]),
      { kind: 'section', text, ...(sub === undefined ? {} : { sub }) },
      ...rows,
      ...directs.filter((d) => d.after === undefined).map(directRow),
    ]
  })

  const rows = lines.filter((line): line is ErpRow => line.kind === 'row')
  const seen = new Set(rows.flatMap((row) => row.cells.map((cell) => ('why' in cell ? cell.why : null))))
  return {
    source: 'uisarang',
    days: days.map((day, i) => ({ date: day.date, zero: uisPeople(day) === 0, warn: texts[i].length > 0, files: Object.keys(day.reads).length })),
    lines,
    rowCount: frame.length,
    directCount: rows.length - frame.length,
    whys: WHY_ORDER.filter((why) => seen.has(why)),
    warnings: days.flatMap((day, i) => texts[i].map((text) => ({ date: day.date, text }))),
    notes: [UIS_QTY_NOTE, uisRsvNote(days.flatMap((day) => rsvOf(day) ?? []))],
  }
}
