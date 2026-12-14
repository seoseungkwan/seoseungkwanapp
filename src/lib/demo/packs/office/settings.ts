import { addDays, addMonthsToDay, eachDay, weekdayOf } from '@/lib/analytics/dates'
import { CAL_COLORS, type CalColor } from '@/types/calendar'
import type { DayHours } from '@/types/clinicProfile'
import { DEMO_EMAIL } from '../../mode'
import type { DemoPack, DemoWorld, Row } from '../../types'
import { at, idOf } from './common'

// 설정: 병원 정보(clinic_profiles)와 데스크 계정. 사람은 세계의 직원 그대로라 예약표 · 급여 · 청구 메모의 이름이 모두 같다

/** 예약표에 나오는 일곱 명(원장 셋 · 도수 셋 · 충격파 하나)의 표시와 색 */
const ON_CALENDAR: Record<string, readonly [mark: string, color: CalColor]> = {
  s1: ['한', 'blueberry'],
  s2: ['강', 'grape'],
  s3: ['오', 'basil'],
  s8: ['조', 'peacock'],
  s9: ['유', 'sage'],
  s10: ['권', 'banana'],
  s11: ['남', 'tangerine'],
}

const weekday: DayHours = { open: 540, close: 1110, lunchFrom: 780, lunchTo: 840 }
const saturday: DayHours = { open: 540, close: 780, lunchFrom: null, lunchTo: null }
/** 월~일 */
const HOURS: readonly DayHours[] = [weekday, weekday, weekday, weekday, weekday, saturday, null]

/** 앞으로 여덟 주 안의 쉬는 날(일요일 빼고). 세계가 쉬는 날과 같다 */
const closedDays = (w: DemoWorld): string[] => eachDay({ from: w.today, to: addDays(w.today, 56) }).filter((day) => weekdayOf(day) !== 7 && !w.isOpen(day))

const profile = (w: DemoWorld): Row => ({
  id: idOf('clinic-profile'),
  display_name: '샘플정형외과의원',
  phone: '01000000000',
  address: '한울시 하늘빛동',
  honorific: '원장님',
  hours: HOURS.map((day) => day && { ...day }),
  closed_dates: closedDays(w),
  staff: w.staff.map((person, i) => {
    const [mark, color] = ON_CALENDAR[person.id] ?? [person.name.slice(0, 1), CAL_COLORS[i % CAL_COLORS.length]!]
    return { id: person.id, name: person.name, role: person.job === '원장' ? 'doctor' : 'staff', mark, color, calendar: person.id in ON_CALENDAR }
  }),
  logo_path: null,
  emr: 'bit',
})

const DESK_MAX = 5
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export const settingsPack: DemoPack = {
  tables: (w) => ({
    get clinic_profiles() {
      return [profile(w)]
    },
    hospital_members: [
      { id: idOf('desk:1'), email: 'desk1@example.com', created_at: at(addMonthsToDay(w.today, -14)), signed_in_at: at(addDays(w.today, -1), '08:41') },
      { id: idOf('desk:2'), email: 'desk2@example.com', created_at: at(addMonthsToDay(w.today, -3)), signed_in_at: at(addDays(w.today, -3), '08:52') },
    ],
  }),
  rules: {
    clinic_profiles: { key: ['hospital_id'], touch: ['updated_at'] },
    hospital_members: { unique: [['email']] },
  },
  rpc: {
    desk_members: (_args, db) =>
      db
        .rows('hospital_members')
        .map(({ id, email, created_at, signed_in_at = null }) => ({ id, email, created_at, signed_in_at }))
        .sort((a, b) => (String(a.created_at) < String(b.created_at) ? -1 : 1)),
    add_desk_member(args, db) {
      const email = String(args.p_email ?? '').trim().toLowerCase()
      const members = db.rows('hospital_members')
      if (email.length < 3 || email.length > 254 || !EMAIL.test(email)) return 'bad'
      if (email === DEMO_EMAIL || db.rows('hospitals').some((row) => String(row.email).toLowerCase() === email)) return 'taken'
      if (members.some((row) => row.email === email)) return 'used'
      if (members.length >= DESK_MAX) return 'limit'
      db.insert('hospital_members', [{ email, signed_in_at: null }])
      return 'added'
    },
    remove_desk_member(args, db) {
      db.remove('hospital_members', (row) => row.id === args.p_id)
    },
  },
}
