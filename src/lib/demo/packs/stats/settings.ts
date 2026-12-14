import { pickSetOf } from '@/components/stats/pickSet'
import { linesOfSaved } from '@/components/stats/snapshot/forSave'
import { groupDefs, groupKey } from '@/components/stats/treatmentView'
import { addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import type { SavedDoctorLine } from '@/types/db'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { StatsSunapGroups } from '@/types/stats'
import type { DemoDb, DemoWorld, Row, TableRule } from '../../types'
import { sumByDoctor, sumVisits, visitsIn } from '../../world'

// 체험 의원이 통계 탭에서 정해 둔 것: 처방 묶음 · 고른 처방 · 만든 줄 · 목표 · 광고비. 화면에서 고치면 응답기가 그대로 남긴다.
// 통계 숫자(saved.ts · days.ts)는 이 묶음으로 센다

const uuid = (n: number) => `5a7d0000-0000-4000-8000-${String(n).padStart(12, '0')}`

const PHYSIO = ['MM010', 'MM015', 'MM020', 'MM080', 'MM070', 'MM051', 'MM052', 'MM101']
const XRAY = ['G4502', 'G4102', 'G3302', 'G7202', 'G6202', 'G6402', 'G7402', 'G7502']

const GROUPS: readonly (StatsRxGroup & { id: string })[] = [
  { name: '신경차단술', codes: ['LA358', 'LA354', 'LA247', 'LA274'] },
  { name: '주사치료', codes: ['KK090', 'KK061', 'KK062', 'MM410'] },
  { name: '도수치료', codes: ['도수'] },
  { name: '체외충격파', codes: ['ESWT'] },
  { name: '물리치료', codes: PHYSIO },
  { name: '엑스레이', codes: XRAY },
].map((group, i) => ({ id: uuid(i + 1), ...group, out: [], cond: [], sortOrder: i }))

/** 수납일지 설정(sunap_settings)의 Block · 물리치료 묶음이 가리킬 id. 그 표는 수납 묶음이 만든다 */
export const BLOCK_GROUP_ID = GROUPS[0]!.id
export const PT_GROUP_ID = GROUPS[4]!.id

export const DEFS = groupDefs(GROUPS)
export const SUNAP: StatsSunapGroups = { block: DEFS[0]!, pt: DEFS[4]! }
export const INJ_GROUP = { key: DEFS[1]!.id, name: GROUPS[1]!.name }
export const INJ_GROUPS = DEFS.map(({ id }, i) => ({ key: id, name: GROUPS[i]!.name }))

const PICKS = [
  { code: '도수', name: '도수치료' },
  { code: 'ESWT', name: '체외충격파치료' },
  { code: 'LA358', name: '척수신경후지내측지차단술' },
  { code: 'MM410', name: '관절수압팽창술' },
]
export const PICK_SET = pickSetOf(PICKS)

const SAVED_LINES: readonly SavedDoctorLine[] = [
  { id: uuid(101), kind: 'fresh', name: '수압팽창술 새 환자', codes: ['MM410'] },
  { id: uuid(102), kind: 'dose', name: '히알루론산 주사 개수', codes: ['A49'] },
]
export const LINES = linesOfSaved(SAVED_LINES)

// ── 표 ──────────────────────────────────────────────────────────

const roundTo = (n: number, unit: number) => Math.round(n / unit) * unit

/** 이번 달 · 지난달 목표는 그 앞 달 실적보다 조금 높게 */
function goalRows(w: DemoWorld): Row[] {
  const now = monthOf(w.today)
  return [addMonths(now, -1), now].map((month) => {
    const { from, to } = monthRange(addMonths(month, -1))
    const sum = sumVisits(visitsIn(w, from, to))
    return { month, visits: roundTo(sum.visits * 1.04, 50), new_patients: roundTo(sum.new * 1.05, 10), revenue: roundTo(sum.total * 1.04, 1_000_000) }
  })
}

function doctorGoalRows(w: DemoWorld): Row[] {
  const month = monthOf(w.today)
  const { from, to } = monthRange(addMonths(month, -1))
  return sumByDoctor(w, visitsIn(w, from, to)).map(({ doctor, sum }) => ({
    month,
    doctor: doctor.name,
    visits: roundTo(sum.visits * 1.04, 10),
    new_patients: roundTo(sum.new * 1.05, 5),
    revenue: roundTo(sum.total * 1.04, 1_000_000),
  }))
}

/** 광고비: 열세 달, 봄 · 가을에 조금 더 */
const adRows = (w: DemoWorld): Row[] =>
  Array.from({ length: 13 }, (_, i) => {
    const month = addMonths(monthOf(w.today), i - 12)
    const busy = [3, 4, 9, 10].includes(Number(month.slice(5))) ? 900_000 : 0
    return { month, amount: 2_200_000 + busy + (Number(month.slice(5)) % 4) * 150_000 }
  })

export const settingTables = (w: DemoWorld) => ({
  get stats_rx_groups(): Row[] {
    return GROUPS.map(({ id, name, codes, sortOrder }) => ({ id, name, codes, out_codes: [], cond: [], sort_order: sortOrder }))
  },
  get stats_rx_picks(): Row[] {
    return PICKS.map((pick, i) => ({ ...pick, pick_order: i + 1 }))
  },
  get stats_doctor_lines(): Row[] {
    return SAVED_LINES.map((line, i) => ({ ...line, line_order: i + 1 }))
  },
  get stats_stay_codes(): Row[] {
    return []
  },
  get stats_report_templates(): Row[] {
    return []
  },
  get stats_goals(): Row[] {
    return goalRows(w)
  },
  get stats_doctor_goals(): Row[] {
    return doctorGoalRows(w)
  },
  get stats_group_goals(): Row[] {
    return [
      { grp: groupKey(['도수']), weekly: 90 },
      { grp: DEFS[0]!.id, weekly: 60 },
    ]
  },
  get stats_ad_costs(): Row[] {
    return adRows(w)
  },
})

const nextIn = (db: DemoDb, table: string, column: string) => Math.max(0, ...db.rows(table).map((row) => Number(row[column]))) + 1
const sameCode = (a: unknown, b: unknown) => String(a).toUpperCase() === String(b).toUpperCase()

/** DB의 열쇠 · 차례 칸 · 한 번만 고르기 흉내. fail은 DB 오류 번호로 멈추는 함수 */
export const settingRules = (fail: (code: string, text: string) => never): Record<string, TableRule> => ({
  stats_rx_groups: { defaults: () => ({ out_codes: [], cond: [] }) },
  stats_rx_picks: {
    key: ['hospital_id', 'code'],
    before(row, old, db) {
      if (old !== null) return row
      if (db.rows('stats_rx_picks').some(({ code }) => sameCode(code, row.code))) fail('23505', 'stats_rx_picks_code_once')
      return { ...row, pick_order: nextIn(db, 'stats_rx_picks', 'pick_order') }
    },
  },
  stats_doctor_lines: {
    before: (row, old, db) => (old === null ? { ...row, line_order: nextIn(db, 'stats_doctor_lines', 'line_order') } : row),
  },
  stats_stay_codes: {
    key: ['hospital_id', 'code'],
    before(row, old, db) {
      if (old === null && db.rows('stats_stay_codes').filter(({ kind }) => kind === row.kind).length >= 30) fail('54000', 'too many stay codes')
      return row
    },
  },
  stats_report_templates: { key: ['hospital_id', 'tpl'] },
  stats_goals: { key: ['hospital_id', 'month'] },
  stats_doctor_goals: { key: ['hospital_id', 'month', 'doctor'] },
  stats_group_goals: { key: ['hospital_id', 'grp'] },
  stats_ad_costs: { key: ['hospital_id', 'month'] },
})

/** 처방 묶음 통째 저장(save_stats_rx_groups): 준 목록이 곧 전부다. 걸리면 아무것도 바꾸지 않는다 */
export function saveGroups(groups: unknown, db: DemoDb, fail: (code: string, text: string) => never): Row[] {
  const table = 'stats_rx_groups'
  if (!Array.isArray(groups) || groups.length > 50) fail('P0001', 'bad groups')
  const given = groups as Row[]
  const codes = given.map((group) => (Array.isArray(group.codes) ? (group.codes as string[]) : fail('P0001', 'bad groups')))
  if (new Set(given.map(({ name }) => name)).size !== given.length) fail('23505', 'stats_rx_groups_hospital_id_name_key')
  const all = codes.flatMap((list) => [...new Set(list.map((code) => code.toUpperCase()))])
  if (new Set(all).size !== all.length) fail('23505', 'stats_rx_groups code')
  const known = new Set(db.rows(table).map(({ id }) => id))
  if (given.some(({ id }) => id && !known.has(id))) fail('P0001', 'not my group')

  const keep = new Set<unknown>()
  for (const { id, name, codes: list, out_codes = [], cond = [], sort_order } of given) {
    const patch = { name, codes: list, out_codes, cond, sort_order }
    const [row] = id ? db.update(table, (saved) => saved.id === id, patch) : db.insert(table, [patch])
    keep.add(row!.id)
  }
  db.remove(table, ({ id }) => !keep.has(id))
  return db.rows(table).sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
}
