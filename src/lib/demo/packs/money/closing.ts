import { addDays, isYmd } from '@/lib/analytics/dates'
import type { AgeBand, ClosingCodes, ClosingDay, ClosingDayArgs, ExcludeRule, GroupKey, Three } from '@/types/closing'
import type { BitAnswer, DemoAppt, DemoOrder, DemoVisit, DemoWorld, Row } from '../../types'
import { DEMO_CODES, sumByCode, sumVisits, visitsIn } from '../../world'

// ERP 마감 명령 셋(closing.day · closing.codes · closing.findCodes). 세는 법은 도우미 Precheck.Core/Closing/ClosingDay.cs와 같다:
// 진찰구분은 신환 → 90일초진 → 그 밖, 묶음은 '쓸 처방'에 고른 코드가 있는 진료, 코드는 대문자로 견준다.
// 이 의원은 하루에 한 사람이 한 번 온다(세계가 그렇다) → 사람 = 접수

type Given = ClosingDayArgs['groups'][number]
type Group = { key: GroupKey; codes: ReadonlySet<string>; counts: ((code: string) => boolean) | null; exclude: readonly ExcludeRule[] }

const up = (code: string) => code.toUpperCase()

function groupOf({ key, codes, amountPrefixes = [], amountCodes = [], exclude = [] }: Given): Group {
  const extra = new Set(amountCodes.map(up))
  const starts = amountPrefixes.map(up)
  return {
    key,
    codes: new Set(codes.map(up)),
    // 앞글자 바로 뒤가 숫자인 코드(LA → LA358)와 더 셀 코드
    counts: starts.length + extra.size === 0 ? null : (code) => extra.has(code) || starts.some((start) => code.startsWith(start) && /^\d/.test(code.slice(start.length))),
    exclude: key === 'injection' || key === 'ptVisit' ? [] : exclude,
  }
}

/** 그 묶음에서 쓸 처방: 같이 있을 처방이 있으면(all이면 모두) 그 코드를 없는 것으로 본다 */
function usable(visit: DemoVisit, group: Group): DemoOrder[] {
  const all = new Set(visit.orders.map((item) => up(item.code)))
  const out = new Set(
    group.exclude.filter((rule) => (rule.all ? rule.with.every((code) => all.has(up(code))) : rule.with.some((code) => all.has(up(code))))).map((rule) => up(rule.code)),
  )
  return visit.orders.filter((item) => !out.has(up(item.code)))
}
const has = (visit: DemoVisit, group: Group) => usable(visit, group).some((item) => group.codes.has(up(item.code)))
const amountOf = (items: readonly DemoOrder[]) => items.reduce((sum, item) => sum + item.amount, 0)
const ruleLines = (visit: DemoVisit, group: Group) => usable(visit, group).filter((item) => group.counts!(up(item.code)))

const three = (visits: readonly DemoVisit[]): Three => {
  const { new: fresh, first90, return: again } = sumVisits(visits)
  return { new: fresh, first90, return: again }
}

function overlapOf(visits: readonly DemoVisit[], groups: readonly Group[]): ClosingDay['overlap'] {
  const carm = groups.find((group) => group.key === 'carm')
  const sono = groups.find((group) => group.key === 'sono')
  if (!carm?.counts || !sono?.counts) return null
  const both = visits.filter((visit) => has(visit, carm) && has(visit, sono))
  const sum = (linesOf: (visit: DemoVisit) => DemoOrder[]) => amountOf(both.flatMap(linesOf))
  return {
    visits: both.length,
    carm: sum((visit) => ruleLines(visit, carm)),
    sono: sum((visit) => ruleLines(visit, sono)),
    shared: sum((visit) => ruleLines(visit, carm).filter((item) => ruleLines(visit, sono).includes(item))),
  }
}

/** 그 처방을 처음 받은 날(사람마다). 한 달을 세도 자료를 한 번만 훑게 들고 있는다 */
const firsts = new WeakMap<DemoWorld, Map<string, Map<string, string>>>()
function firstDates(w: DemoWorld, group: Group): Map<string, string> {
  const known = firsts.get(w) ?? new Map<string, Map<string, string>>()
  firsts.set(w, known)
  const name = [...group.codes].sort().join('|')
  const before = known.get(name)
  if (before) return before
  const made = new Map<string, string>()
  for (const visit of visitsIn(w, w.from, w.today)) if (!made.has(visit.chart) && has(visit, group)) made.set(visit.chart, visit.date)
  known.set(name, made)
  return made
}

function injectionOf(w: DemoWorld, date: string, visits: readonly DemoVisit[], groups: readonly Group[]): ClosingDay['injection'] {
  const group = groups.find((item) => item.key === 'injection')
  if (!group) return null
  const got = visits.filter((visit) => has(visit, group))
  const fresh = got.filter((visit) => visit.kind === 'new')
  const first = firstDates(w, group)
  return {
    firstTime: got.filter((visit) => first.get(visit.chart) === date).length,
    newPatients: fresh.length,
    newLines: fresh.flatMap((visit) => visit.orders.filter((item) => group.codes.has(up(item.code)))).length,
  }
}

/** 비트 예약 메모 번호와 이름 */
const MEMO_KINDS: readonly (readonly [kind: string, of: DemoAppt['kind'], name: string])[] = [
  ['1', '주사', '주사치료'],
  ['2', '진료', '진료(경과)'],
  ['3', '도수', '도수치료'],
  ['4', '체외충격파', '체외충격파'],
]

function reservationsOf(w: DemoWorld, date: string): ClosingDay['reservations'] {
  const all = w.apptsOn(date)
  const kinds = MEMO_KINDS.flatMap(([kind, of]) => {
    const list = all.filter((appt) => appt.kind === of)
    const count = (state: DemoAppt['state']) => list.filter((appt) => appt.state === state).length
    return list.length === 0 ? [] : [{ kind, total: list.length, visited: count('came'), changed: 0, canceled: count('cancelled') }]
  })
  return { kinds, patients: new Set(all.map((appt) => appt.chart)).size }
}

const BANDS: readonly AgeBand[] = ['0', '10', '20', '30', '40', '50', '60', '70', '80', '90']
/** 그날 만 나이 */
const ageOn = (birth: string, date: string) => Number(date.slice(0, 4)) - Number(birth.slice(0, 4)) - (date.slice(5) < birth.slice(5) ? 1 : 0)

function closingOf(w: DemoWorld, { date, groups: given }: ClosingDayArgs): ClosingDay {
  const visits = w.visitsOn(date)
  const sum = sumVisits(visits)
  const groups = given.map(groupOf)
  const again = visits.filter((visit) => visit.kind === 'return')
  const ptGroup = groups.find((group) => group.key === 'ptVisit')
  const rest = ptGroup ? again.filter((visit) => !has(visit, ptGroup)) : again
  const noExamFee = rest.filter((visit) => !visit.orders.some((item) => item.kind === 'fee')).length
  const bandOf = (visit: DemoVisit) => BANDS[Math.min(9, Math.floor(ageOn(w.patient(visit.chart)!.birth, date) / 10))]
  return {
    date,
    patients: { new: sum.new, first90: sum.first90, return: rest.length - noExamFee, ptVisit: ptGroup ? again.length - rest.length : null, noExamFee, total: visits.length },
    groups: groups.map((group) => {
      const list = visits.filter((visit) => has(visit, group))
      const lines = list.flatMap((visit) => (group.counts ? ruleLines(visit, group) : usable(visit, group).filter((item) => group.codes.has(up(item.code)))))
      return { key: group.key, patients: list.length, total: amountOf(lines), unpaidVisits: 0, ...three(list) }
    }),
    ages: BANDS.map((band) => ({ band, ...three(visits.filter((visit) => bandOf(visit) === band)) })),
    money: {
      total: sum.total,
      insurer: sum.claim,
      receivableIn: 0,
      unpaidNew: sum.unpaid,
      noncovered: sum.noncovered,
      discount: 0,
      disabledFund: 0,
      received: sum.cash + sum.card + sum.transfer,
      card: sum.card,
      cash: sum.cash,
      transfer: sum.transfer,
      refund: 0,
    },
    inpatientVisits: 0,
    reservations: reservationsOf(w, date),
    injection: injectionOf(w, date, visits, groups),
    overlap: overlapOf(visits, groups),
    warnings: { moneyUnconfirmed: false, splitUnconfirmed: false, unpaidVisits: 0, unknownAge: 0, noHistory: false },
  }
}

export function closingDay(args: Row, w: DemoWorld): BitAnswer {
  const { date, groups } = args as ClosingDayArgs
  if (!isYmd(date) || !Array.isArray(groups)) return { error: 'E-HELPER-BAD-MESSAGE' }
  return date > w.today ? { error: 'E-CLOSING-FUTURE-DATE' } : { small: closingOf(w, { date, groups }) }
}

/** 지난 1년(어제까지) 처방과 진료 수, 예약 메모 번호 */
export function closingCodes(w: DemoWorld): BitAnswer {
  const codes = sumByCode(visitsIn(w, addDays(w.today, -365), addDays(w.today, -1)))
    .map(({ code, name, visits }) => ({ code, name, visits }))
    .sort((a, b) => b.visits - a.visits || (a.code < b.code ? -1 : 1))
  return { small: { codes, kinds: MEMO_KINDS.map(([kind, , name]) => ({ kind, name })) } satisfies ClosingCodes }
}

const MAX_FOUND = 30
/** 비트에 등록된 처방에서 찾기: 코드가 그 글자로 시작하거나 이름에 들어 있는 것 */
export function closingFind({ text }: Row): BitAnswer {
  const word = up(String(text))
  const codes = DEMO_CODES.filter(({ code, name }) => up(code).startsWith(word) || up(name).includes(word))
    .map(({ code, name }) => ({ code, name }))
    .sort((a, b) => (a.code < b.code ? -1 : 1))
  return { small: { codes: codes.slice(0, MAX_FOUND) } }
}
