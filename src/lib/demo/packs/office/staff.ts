import { addDays, addMonths, addMonthsToDay, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { DEFAULT_PAY_ITEMS, type DayShift, type StaffJob } from '@/types/staff'
import { DemoError } from '../../store'
import type { DemoDb, DemoPack, DemoStaff, DemoWorld, Row } from '../../types'
import { mix, rngOf, seedOf } from '../../world/rng'
import { worldMonths } from '../../world/sums'
import { at, idOf, monthsBack, once } from './common'

// 직원 명부 · 근무 · 휴가. 사람은 세계의 직원 그대로다(원장 셋은 명부가 아니라 병원 정보에 있다). 급여는 pay.ts

type Person = { member: Row; id: string; name: string; hired: string; left: string | null; calendar: string | null; world: DemoStaff | null }

const JOBS: Record<string, StaffJob> = { s4: '간호사', s5: '간호조무사', s6: '간호조무사', s7: '간호조무사', s12: '방사선사', s13: '방사선사' }
const JOB_OF: Record<DemoStaff['job'], StaffJob> = { 원장: '기타', 간호: '간호조무사', 물리치료: '물리치료사', 방사선: '방사선사', 원무: '원무' }
const TOWNS = ['하늘빛동', '물결동', '노을동', '꽃담동', '별마루동', '솔바람동']
const MEMOS: Record<string, string> = {
  s4: '수간호사. 주사실 물품을 함께 챙겨요.',
  s7: '오전 시간제(평일 09:00~13:00)',
  s8: '도수치료 담당. 화요일은 늦게 끝나요.',
  s11: '체외충격파 담당',
  s14: '원무 실장. 청구 · 마감 담당',
}
/** 오전 시간제 */
const PART = 's7'

const personOf = (w: DemoWorld, s: DemoStaff, i: number, left: string | null = null): Person => {
  const id = idOf(`staff:${s.id}`)
  const calendar = ['s8', 's9', 's10', 's11'].includes(s.id) ? s.id : null
  const opened = addMonthsToDay(`${monthOf(w.today)}-02`, -20)
  return {
    id,
    name: s.name,
    hired: s.joined,
    left,
    calendar,
    world: left ? null : s,
    member: {
      id,
      name: s.name,
      job: JOBS[s.id] ?? JOB_OF[s.job],
      job_other: null,
      employment: s.id === PART ? 'part' : s.id === 's16' ? 'contract' : 'regular',
      weekly_hours: s.id === PART ? 20 : 40,
      hired_on: s.joined,
      left_on: left,
      phone: `0100000${String((1207 + i * 613) % 10_000).padStart(4, '0')}`,
      birthday: `${1974 + ((i * 7) % 26)}-${String((i % 12) + 1).padStart(2, '0')}-${String(((i * 5) % 27) + 1).padStart(2, '0')}`,
      address: `한울시 ${TOWNS[i % TOWNS.length]}`,
      bank: null,
      account_no: null,
      calendar_staff_id: calendar,
      memo: MEMOS[s.id] ?? null,
      used_before: 0,
      used_before_from: null,
      carry_start: 0,
      registered_on: s.joined > opened ? s.joined : opened,
      created_at: at(s.joined > opened ? s.joined : opened),
      updated_at: at(s.joined > opened ? s.joined : opened),
    },
  }
}

/** 그만둔 사람: 들어온 달 · 나간 달(이달에서 거꾸로). 새 직원이 들어오기 전 자리를 지켰다 */
const GONE: readonly { id: string; name: string; job: DemoStaff['job']; from: number; to: number }[] = [
  { id: 'gone', name: '구○진', job: '원무', from: -41, to: -3 },
  { id: 'gone2', name: '문○선', job: '간호', from: -44, to: -17 },
  { id: 'gone3', name: '추○연', job: '물리치료', from: -37, to: -20 },
]

/** 지금 직원과 그만둔 사람 */
export const people = once((w: DemoWorld): Person[] => {
  const month = monthOf(w.today)
  const now = w.staff.filter((s) => s.job !== '원장')
  const gone = GONE.map(({ id, name, job, from, to }, i) => personOf(w, { id, name, job, joined: addMonthsToDay(`${month}-01`, from) }, now.length + i, monthRange(addMonths(month, to)).to))
  return [...now.map((s, i) => personOf(w, s, i)), ...gone]
})

const shift = (start: number, end: number, lunch = true): DayShift => ({ start, end, lunchFrom: lunch ? 780 : null, lunchTo: lunch ? 840 : null })
/** 월~일 */
const weekOf = (person: Person, i: number): DayShift[] => {
  if (person.world?.id === PART) return [...Array<DayShift>(5).fill(shift(540, 780, false)), null, null]
  const early = i % 2 === 0
  const day = early ? shift(510, 1050) : shift(570, 1110)
  return [day, day, day, day, day, shift(early ? 510 : 540, 780, false), null]
}

const planRows = (w: DemoWorld): Row[] =>
  people(w).map((person, i) => ({
    id: idOf(`plan:${person.id}`),
    staff_id: person.id,
    from_day: person.hired,
    week: weekOf(person, i),
    sat_rotation: i % 2 === 0 ? '1-3' : '2-4',
  }))

const daysOff = (w: DemoWorld, person: Person, month: string): string[] =>
  eachDay(monthRange(month)).filter(
    (day) =>
      weekdayOf(day) < 6 && w.isOpen(day) && day < w.today && day > addDays(person.hired, 25) && (person.left === null || day <= person.left) && !(person.calendar && w.apptsOn(day).some((appt) => appt.who === person.name)),
  )

/** 자료가 있는 달 모두의 휴가와 앞으로 쉴 날. 같은 날 셋 넘게 쉬지 않고, 시행자는 예약이 없는 날만 쉰다 */
const leaveRows = once((w: DemoWorld): Row[] => {
  const rows: Row[] = []
  const crowd = new Map<string, number>()
  const add = (person: Person, days: readonly string[], more: Row) => {
    const group = idOf(`leave:${person.id}:${days[0]}`)
    for (const day of days) {
      crowd.set(day, (crowd.get(day) ?? 0) + 1)
      rows.push({ id: idOf(`${group}:${day}`), group_id: group, staff_id: person.id, day, kind: 'annual', part: null, paid: true, memo: null, ...more })
    }
  }
  const free = (day: string) => (crowd.get(day) ?? 0) < 2
  const all = people(w)
  all.forEach((person, i) => {
    const rng = rngOf(mix(seedOf('leave'), i))
    // 들어온 지 1년이 안 됐거나 시간제면 생긴 연차가 적어 가끔만 쉰다
    const few = person.world?.id === PART || (person.left === null && addMonthsToDay(person.hired, 12) > w.today)
    for (const month of worldMonths(w)) {
      const days = daysOff(w, person, month).filter(free)
      const summer = month.endsWith('-08') && person.calendar === null && !few
      const start = days[(i * 3) % Math.max(days.length, 1)]
      if (summer && start) {
        add(person, days.filter((day) => day >= start).slice(0, 3), { memo: '여름휴가' })
        continue
      }
      if (days.length === 0 || !rng.chance(few ? 0.25 : 0.86)) continue
      const day = rng.pick(days)
      const half = rng.chance(0.35)
      add(person, [day], half ? { kind: 'half', part: rng.chance(0.5) ? 'am' : 'pm' } : {})
    }
  })
  const of = (id: string) => all.find((person) => person.world?.id === id)
  const after = (n: number) => eachDay({ from: addDays(w.today, n), to: addDays(w.today, n + 14) }).filter((day) => weekdayOf(day) < 6 && w.isOpen(day))
  const [nurse, tech, desk, aide, clerk] = [of('s4'), of('s12'), of('s14'), of('s5'), of('s15')]
  if (aide) add(aide, after(2).slice(0, 1), { memo: '이사' })
  if (clerk) add(clerk, after(3).slice(0, 1), { kind: 'half', part: 'pm', memo: '병원 진료' })
  if (nurse) add(nurse, after(10).slice(0, 1), { kind: 'half', part: 'pm', memo: '아이 학교 행사' })
  if (tech) add(tech, after(14).slice(0, 2), { memo: '가족 여행' })
  if (desk) add(desk, after(21).slice(0, 1), { kind: 'family', memo: '가족 결혼식' })
  return rows
})

/** 날마다 바뀐 근무와 더 일한 시간: 지난 두 달 */
const changeRows = (w: DemoWorld): Row[] => {
  const off = new Set(leaveRows(w).map((row) => `${row.staff_id}:${row.day}`))
  const notes = ['치과 진료로 일찍 퇴근', '재활 교육 듣고 출근', '은행 일로 늦게 출근', '건강 검진']
  return people(w)
    .filter((person) => person.world && person.world.id !== PART)
    .slice(0, 8)
    .flatMap((person, i) => {
      const month = monthsBack(w, 2)[i % 3]
      const day = daysOff(w, { ...person, calendar: null }, month).filter((ymd) => !off.has(`${person.id}:${ymd}`))[(i * 2) % 9]
      return day ? [{ staff_id: person.id, day, start_min: i % 2 ? 630 : 510, end_min: i % 2 ? 1110 : 960, lunch_from: 780, lunch_to: 840, memo: notes[i % notes.length] }] : []
    })
}

export const overtimeRows = once((w: DemoWorld): Row[] => {
  const off = new Set(leaveRows(w).map((row) => `${row.staff_id}:${row.day}`))
  return people(w).flatMap((person, i) => {
    if (person.world?.id === PART) return []
    const rng = rngOf(mix(seedOf('overtime'), i))
    return worldMonths(w).flatMap((month) => {
      const days = daysOff(w, { ...person, calendar: null }, month).filter((day) => !off.has(`${person.id}:${day}`))
      const picked = new Set(Array.from({ length: rng.int(0, 3) }, () => rng.pick(days)).filter(Boolean))
      return [...picked].sort().map((day) => ({ staff_id: person.id, day, kind: 'extended', minutes: rng.pick([30, 30, 60, 60, 90]) }))
    })
  })
})

// ── DB 트리거 흉내 ──────────────────────────────────────────────
/** 예약 시행자의 이름(병원 정보의 사람 이름). 병원 정보에 없는 사람이면 null */
function calendarName(db: DemoDb, id: unknown): string | null {
  const staff = (db.rows('clinic_profiles')[0]?.staff ?? []) as { id: string; name: string }[]
  return staff.find((one) => one.id === id)?.name || null
}
/**
 * 휴가 → 예약표 '휴무' 줄(staff_leave_link). 시행자가 아닌 직원은 하루 종일 휴가만 'm-' + 직원 id로 넣는다.
 * 그날 그 사람 휴무가 이미 있으면(손으로 넣음) 그대로 둔다
 */
function linkLeaves(db: DemoDb, member: Row | undefined, leaves: readonly Row[]) {
  if (!member) return
  const linked = member.calendar_staff_id != null
  const id = linked ? member.calendar_staff_id : `m-${String(member.id).replaceAll('-', '')}`
  const name = linked ? calendarName(db, id) : String(member.name)
  const taken = new Set(db.rows('calendar_allday').filter((row) => row.type === 'off' && row.staff_id === id).map((row) => row.day))
  const days = leaves.filter((leave) => (linked || leave.part == null) && !taken.has(leave.day))
  if (!name || days.length === 0) return
  db.insert('calendar_allday', days.map((leave) => ({ day: leave.day, type: 'off', staff_id: id, staff_name: name, part: leave.part, leave_id: leave.id })))
}

/** 휴가 묶음 고치기(replace_staff_leaves): 들어가지 못할 날이 있으면 아무것도 지우기 전에 막는다 */
function replaceLeaves({ p_group: group, p_rows: given }: Row, db: DemoDb): Row[] {
  if (group == null || !Array.isArray(given) || given.length === 0) throw new DemoError('22023', 'bad leave rows')
  const list = given as Row[]
  const slot = (row: Row) => `${row.staff_id}:${row.day}`
  const taken = new Set(db.rows('staff_leaves').filter((row) => row.group_id !== group).map(slot))
  if (list.some((row) => taken.has(slot(row))) || new Set(list.map(slot)).size !== list.length) throw new DemoError('23505', 'duplicate leave day')
  db.remove('staff_leaves', (row) => row.group_id === group)
  return db.insert('staff_leaves', list.map((row) => ({ ...row, group_id: group })))
}

const CHILDREN = ['staff_week_plans', 'staff_day_changes', 'staff_overtime', 'staff_leaves', 'staff_incentive_rules', 'staff_files']

export const staffPack: DemoPack = {
  rpc: { replace_staff_leaves: replaceLeaves },
  tables: (w) => ({
    get staff_members() {
      return people(w).map((person) => person.member)
    },
    get staff_week_plans() {
      return planRows(w)
    },
    get staff_day_changes() {
      return changeRows(w)
    },
    get staff_overtime() {
      return overtimeRows(w)
    },
    get staff_leaves() {
      return leaveRows(w)
    },
    staff_settings: [{ leave_basis: 'hire', leftover: 'pay', pay_items: DEFAULT_PAY_ITEMS.map((item) => ({ ...item })) }],
  }),
  rules: {
    staff_members: {
      unique: [['name', 'hired_on'], ['calendar_staff_id']],
      defaults: (w) => ({ registered_on: w.today, weekly_hours: 40, used_before: 0, used_before_from: null, carry_start: 0, left_on: null, memo: null }),
      touch: ['updated_at'],
      cascade: CHILDREN.map((table) => ({ table, column: 'staff_id' })),
      before: (row) => {
        if (row.left_on !== null && String(row.left_on) < String(row.hired_on)) throw new DemoError('23514', 'left_on is before hired_on')
        return row
      },
      after: ({ now, old }, db) => {
        if (!now) {
          db.update('staff_pay_lines', (line) => line.staff_id === old?.id, { staff_id: null })
        } else if (old && now.calendar_staff_id !== old.calendar_staff_id) {
          const leaves = db.rows('staff_leaves').filter((leave) => leave.staff_id === now.id)
          const ids = new Set(leaves.map((leave) => leave.id))
          db.remove('calendar_allday', (row) => ids.has(row.leave_id as string))
          linkLeaves(db, now, leaves)
        }
      },
    },
    staff_week_plans: { unique: [['staff_id', 'from_day']], touch: ['updated_at'] },
    staff_day_changes: { unique: [['staff_id', 'day']] },
    staff_overtime: { unique: [['staff_id', 'day', 'kind']] },
    staff_leaves: {
      unique: [['staff_id', 'day']],
      after: ({ now, old }, db) => {
        if (now) linkLeaves(db, db.rows('staff_members').find((member) => member.id === now.staff_id), [now])
        else db.remove('calendar_allday', (row) => row.leave_id === old?.id)
      },
    },
    staff_settings: { key: ['hospital_id'], touch: ['updated_at'] },
  },
}
