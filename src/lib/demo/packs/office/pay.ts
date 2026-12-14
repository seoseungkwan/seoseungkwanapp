import { addMonths, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import { lineTotal } from '@/lib/staff/pay'
import { DEFAULT_PAY_ITEMS, STAFF_FILES_BUCKET, type IncentiveEntry, type IncentiveMethod } from '@/types/staff'
import { DEMO_HOSPITAL } from '../../mode'
import { DemoError } from '../../store'
import type { DemoPack, DemoWorld, Row } from '../../types'
import { worldMonths } from '../../world/sums'
import { at, filesOf, idOf, monthsBack, once, paper, type Paper } from './common'
import { pdf, sheet } from './documents'
import { overtimeRows, people } from './staff'

// 직원 급여(자료가 있는 달 모두와 이달 — 수입지출 탭도 이 표를 읽는다. 원장님 셋은 넣지 않는다) · 인센티브 규칙 · 서류 파일. 도수 · 충격파 건수는 세계에서 센다(예약표 · 통계와 같은 수)

/** 세계 직원 id → 한 달 기본급 */
const BASE: Record<string, number> = {
  s4: 3_050_000,
  s5: 2_560_000,
  s6: 2_420_000,
  s7: 1_180_000,
  s8: 2_900_000,
  s9: 2_750_000,
  s10: 2_650_000,
  s11: 2_700_000,
  s12: 3_150_000,
  s13: 2_850_000,
  s14: 3_200_000,
  s15: 2_500_000,
  s16: 2_350_000,
}
/** 그만둔 사람 */
const GONE_BASE: Record<string, number> = { 물리치료사: 2_680_000 }
const PLAIN_BASE = 2_400_000
const MEAL = 200_000

type Rule = { who: string; name: string; method: IncentiveMethod; unit: number | null; percent: number | null }
const RULES: readonly Rule[] = [
  { who: 's8', name: '도수치료', method: 'per_case', unit: 5_000, percent: null },
  { who: 's8', name: '보조기 판매', method: 'percent', unit: null, percent: 5 },
  { who: 's9', name: '도수치료', method: 'per_case', unit: 5_000, percent: null },
  { who: 's10', name: '도수치료', method: 'per_case', unit: 5_000, percent: null },
  { who: 's11', name: '체외충격파', method: 'per_case', unit: 4_000, percent: null },
  { who: 's4', name: '수간호사 수당', method: 'fixed', unit: 100_000, percent: null },
  { who: 's14', name: '실장 수당', method: 'fixed', unit: 150_000, percent: null },
]
const ruleId = (rule: Rule) => idOf(`rule:${rule.who}:${rule.name}`)

/** 달 → 시행자 이름 → 온 건수 */
const cameOf = once((w: DemoWorld) => {
  const months = new Map<string, Map<string, number>>()
  for (const month of worldMonths(w)) {
    const { from, to } = monthRange(month)
    const counts = new Map<string, number>()
    for (const day of eachDay({ from, to: to < w.today ? to : w.today })) {
      for (const appt of w.apptsOn(day)) if (appt.state === 'came') counts.set(appt.who, (counts.get(appt.who) ?? 0) + 1)
    }
    months.set(month, counts)
  }
  return months
})
/** 그달 온 건수. 예약은 지난 1년 것만 있어, 그보다 앞 달은 예약이 다 있는 열한 달을 돌려 쓴다 */
function casesOf(w: DemoWorld, month: string, name: string): number {
  const full = monthsBack(w, 11).slice(0, -1)
  const at = worldMonths(w).indexOf(month)
  return cameOf(w).get(month < full[0]! ? full[at % full.length]! : month)?.get(name) ?? 0
}

const payLines = once((w: DemoWorld): Row[] =>
  worldMonths(w).flatMap((month, n) =>
    people(w)
      .filter((person) => monthOf(person.hired) <= month && (person.left === null || month <= monthOf(person.left)))
      .map((person) => {
        const key = person.world?.id ?? ''
        const base = BASE[key] ?? GONE_BASE[String(person.member.job)] ?? PLAIN_BASE
        const minutes = overtimeRows(w).reduce((sum, row) => (row.staff_id === person.id && String(row.day).startsWith(month) ? sum + Number(row.minutes) : sum), 0)
        const holiday = month.endsWith('-02') || month.endsWith('-09')
        const incentives = RULES.filter((rule) => rule.who === key).map(
          (rule): IncentiveEntry => ({
            ruleId: ruleId(rule),
            name: rule.name,
            method: rule.method,
            unitAmount: rule.unit,
            percent: rule.percent,
            count: rule.method === 'per_case' ? casesOf(w, month, person.name) : null,
            sales: rule.method === 'percent' ? 380_000 + ((n * 137) % 9) * 45_000 : null,
          }),
        )
        const amounts: Record<string, number> = { base, meal: key === 's7' ? 0 : MEAL }
        // 시급(한 달 209시간) × 1.5배, 원 미만 버림
        if (minutes > 0) amounts.overtime = Math.floor((base * minutes * 3) / (209 * 60 * 2))
        if (holiday) amounts.bonus = key === 's7' ? 100_000 : 200_000
        const leaving = person.left !== null && monthOf(person.left) === month
        return {
          id: idOf(`pay:${month}:${person.id}`),
          month,
          staff_id: person.id,
          amounts,
          incentives,
          adjust: leaving ? 320_000 : 0,
          adjust_reason: leaving ? 'other' : null,
          adjust_memo: leaving ? '남은 연차 정산' : null,
          updated_at: at(`${month}-01`),
        }
      }),
  ),
)

const payMonths = (w: DemoWorld): Row[] =>
  worldMonths(w).map((month) => {
    const gross = payLines(w)
      .filter((line) => line.month === month)
      .reduce((sum, line) => sum + lineTotal(line as Parameters<typeof lineTotal>[0], DEFAULT_PAY_ITEMS, month).total, 0)
    const closed = month < monthOf(w.today)
    return {
      id: idOf(`paymonth:${month}`),
      month,
      employer_cost: closed ? Math.floor((gross * 105) / 1000 / 10) * 10 : null, // 4대 보험 병원 몫 어림
      cost_saved_on: closed ? `${addMonths(month, 1)}-05` : null,
      copied_on: `${month}-01`,
    }
  })

// ── 파일 ────────────────────────────────────────────────────────
const PDF = 'application/pdf'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const NOTE = '이 파일은 체험판에 넣어 둔 지어낸 문서입니다.'

/** 급여대장 엑셀의 줄 */
function ledger(w: DemoWorld, month: string): (string | number)[][] {
  const rows = payLines(w)
    .filter((line) => line.month === month)
    .map((line) => {
      const { total, incentive } = lineTotal(line as Parameters<typeof lineTotal>[0], DEFAULT_PAY_ITEMS, month)
      const amounts = line.amounts as Record<string, number>
      return [people(w).find((person) => person.id === line.staff_id)!.name, amounts.base, amounts.overtime ?? 0, amounts.meal, amounts.bonus ?? 0, incentive, total]
    })
  return [['이름', '기본급', '연장수당', '식대', '상여', '인센티브', '합계'], ...rows]
}

type StaffPaper = Paper & { kind: 'doc' | 'tax'; folder: string; day: string }

const papers = once((w: DemoWorld): StaffPaper[] => {
  const put = (kind: StaffPaper['kind'], folder: string, name: string, day: string, type: string, make: () => Uint8Array): StaffPaper => {
    const path = `${DEMO_HOSPITAL.id}/${kind}/${folder}/${idOf(`stafffile:${folder}:${name}`)}${name.slice(name.lastIndexOf('.'))}`
    return { ...paper(path, name, type, make), kind, folder, day }
  }
  const docs = ['s4', 's8', 's11', 's12'].flatMap((id) => {
    const person = people(w).find((one) => one.world?.id === id)!
    const start = String(person.member.registered_on)
    return [
      put('doc', person.id, '근로계약서.pdf', start, PDF, () => pdf('근로계약서 (체험판 예시)', [`이름: ${person.name}`, `입사일: ${person.hired}`, '근무: 평일 하루 8시간, 토요일 격주', NOTE])),
      put('doc', person.id, '면허증 사본.pdf', start, PDF, () => pdf('면허증 사본 (체험판 예시)', [`이름: ${person.name}`, '면허 번호: 적지 않았습니다', NOTE])),
    ]
  })
  const taxes = monthsBack(w, 3)
    .slice(0, -1)
    .map((month) => put('tax', month, `급여대장 ${month}.xlsx`, `${addMonths(month, 1)}-05`, XLSX, () => sheet('급여대장', ledger(w, month))))
  return [...docs, ...taxes]
})

const fileRows = (w: DemoWorld): Row[] =>
  papers(w).map(({ kind, folder, name, path, type, day, body }) => ({
    id: idOf(`stafffile:${folder}:${name}`),
    kind,
    staff_id: kind === 'doc' ? folder : null,
    month: kind === 'tax' ? folder : null,
    name,
    path,
    size: body().length,
    mime: type,
    created_at: at(day, '10:20'),
  }))

const FILES_MAX = 20

export const payPack: DemoPack = {
  tables: (w) => ({
    staff_incentive_rules: RULES.map((rule, i) => ({ id: ruleId(rule), staff_id: idOf(`staff:${rule.who}`), name: rule.name, method: rule.method, unit_amount: rule.unit, percent: rule.percent, sort: RULES.slice(0, i).filter((one) => one.who === rule.who).length })),
    get staff_pay_lines() {
      return payLines(w)
    },
    get staff_pay_months() {
      return payMonths(w)
    },
    get staff_files() {
      return fileRows(w)
    },
  }),
  rules: {
    staff_pay_lines: { unique: [['month', 'staff_id']], touch: ['updated_at'] },
    staff_pay_months: { key: ['month'], defaults: () => ({ employer_cost: null, cost_saved_on: null, copied_on: null }) },
    staff_files: {
      unique: [['path']],
      before: (row, _old, db) => {
        const same = db.rows('staff_files').filter((one) => one.kind === row.kind && one.staff_id === row.staff_id && one.month === row.month)
        if (same.length >= FILES_MAX) throw new DemoError('23514', 'staff files limit 20')
        return row
      },
    },
  },
  files: (w) => filesOf(STAFF_FILES_BUCKET, papers(w)),
}
