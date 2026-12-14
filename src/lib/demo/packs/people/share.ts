import { addDays, todayInKorea, weekdayOf } from '@/lib/analytics/dates'
import type { CalColor } from '@/types/calendar'
import { DEMO_HOSPITAL } from '../../mode'
import type { DemoDb, DemoVisit, DemoWorld, Row } from '../../types'

// 사람 묶음(예약 · 일정 · 환자 · 카톡알림 · 리비짓)이 함께 쓰는 작은 도구. 값은 모두 지어낸 것이다

/** 문구에 넣는 병원 이름 · 전화(지어낸 값) */
export const CLINIC = { name: DEMO_HOSPITAL.name.split(' · ')[0]!, tel: '02-0000-0000' } as const
/** 체험의 '비트 PC' 꼬리표. 카톡알림 · 리비짓의 보내는 PC가 이 PC다 */
export const PC_TAG = 'de0000000000000a'

const MINUTE_MS = 60_000

/** 처음 줄의 id. 새로 고쳐도 같아야 고친 줄이 이어진다 → 표 글자 하나와 번호로만 만든다 */
export const idOf = (table: string, n: number) => `${table}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** 'HH:MM' → 0시부터 분 */
export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
/** 한국 날짜 + 0시부터 분 → DB 시각 글 */
export const stampAt = (day: string, minutes: number) => stampOf(Date.parse(`${day}T00:00:00+09:00`) + minutes * MINUTE_MS)
export const stampOf = (ms: number) => `${new Date(ms).toISOString().slice(0, -1)}+00:00`
export const nowStamp = () => stampOf(Date.now())
/** DB 시각 글의 한국 날짜 */
export const dayOf = (stamp: string) => todayInKorea(new Date(stamp))
/** 지금의 한국 시각(0시부터 분) */
export const minutesNow = () => Math.floor(((Date.now() / MINUTE_MS) % 1440) + 540) % 1440
/** 'YYYY-MM-DD' → 'YYYYMMDD' */
export const compact = (day: string) => day.replaceAll('-', '')
/** 휴대폰 → '010-****-1234' */
export const maskOf = (phone: string) => `010-****-${phone.replace(/\D/g, '').slice(-4)}`

/** from부터 to까지 하루씩 */
export function daysIn(from: string, to: string): string[] {
  const days: string[] = []
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day)
  return days
}

/** from에서 step씩 가며 처음 만나는 문 연 날(60일 안에 없으면 from) */
export function openDay(w: DemoWorld, from: string, step: 1 | -1 = 1): string {
  for (let i = 0, day = from; i < 60; i++, day = addDays(day, step)) if (w.isOpen(day) && weekdayOf(day) !== 7) return day
  return from
}

/** 세계마다 한 번만 셈한다 */
export function once<T>(make: (w: DemoWorld) => T): (w: DemoWorld) => T {
  const known = new WeakMap<DemoWorld, T>()
  return (w) => {
    if (!known.has(w)) known.set(w, make(w))
    return known.get(w)!
  }
}

/** 병원마다 한 줄인 표의 그 줄 */
export const only = (db: DemoDb, table: string): Row | null => db.rows(table)[0] ?? null
export const patchOnly = (db: DemoDb, table: string, patch: Row) => void db.update(table, () => true, patch)

// ── 시행자 ──────────────────────────────────────────────────────

const COLORS: Readonly<Record<string, CalColor>> = { s1: 'blueberry', s2: 'grape', s3: 'basil', s8: 'peacock', s9: 'sage', s10: 'banana', s11: 'tangerine' }

/** 예약을 받는 사람(원장님 · 물리치료). id는 직원 명단(w.staff)의 id, 표시 글자는 성 */
export const bookStaff = once((w) =>
  w.staff.flatMap(({ id, name }) => (Object.hasOwn(COLORS, id) ? [{ id, name, mark: name.slice(0, 1), color: COLORS[id]! }] : [])),
)

// ── 온 날 ───────────────────────────────────────────────────────

export type Came = { chart: string; days: string[]; last: DemoVisit }

/** 24달 동안 온 사람마다 온 날(이른 차례, 하루 한 번)과 마지막 접수 */
export const cameOf = once((w) => {
  const people = new Map<string, Came>()
  for (const day of daysIn(w.from, w.today)) {
    for (const visit of w.visitsOn(day)) {
      const known = people.get(visit.chart)
      if (!known) people.set(visit.chart, { chart: visit.chart, days: [day], last: visit })
      else {
        if (known.days.at(-1) !== day) known.days.push(day)
        known.last = visit
      }
    }
  }
  return people
})
