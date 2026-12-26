import { addMonths, diffDays, isYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { isText } from '@/lib/payload/validate'
import type { CourseBody, CourseDx, CourseRx } from '@/types/course'
import { COURSE_CODE, MIN_PEOPLE, RX_KEEP } from './count'
import { WATCH_DAYS, WEEKS } from './span'

// 우리 의원 경험 저장 몸 검사(spec dx-course AC-21803.6). 저장 전 · 읽은 뒤 같은 검사다. 정해진 열쇠만 · 합이 맞을 때만 새 객체로, 아니면 null

const GROUP = /^[A-Za-z0-9-]{1,64}$/
const MAX_DX = 2_000
const MAX_NAMES = 200

type Fields = Record<string, unknown>
function exactly(value: unknown, keys: readonly string[]): Fields | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key)) ? (value as Fields) : null
}
const isCount = (value: unknown, from = 0): value is number => Number.isSafeInteger(value) && (value as number) >= from
const countsOf = (value: unknown, sum: number): number[] | null =>
  Array.isArray(value) && value.length <= WATCH_DAYS && value.every((n) => isCount(n)) && value.reduce((a: number, n: number) => a + n, 0) === sum ? [...(value as number[])] : null

function rxOf(value: unknown, n: number): CourseRx | null {
  const o = exactly(value, ['id', 'people', 'days'])
  if (o === null || typeof o.id !== 'string' || !GROUP.test(o.id)) return null
  if (!isCount(o.people, 1) || o.people > n || !isCount(o.days, 1) || o.days > WATCH_DAYS) return null
  return { id: o.id, people: o.people, days: o.days }
}

function dxOf(value: unknown): CourseDx | null {
  const o = exactly(value, ['code', 'n', 'visits', 'weeks', 'gap', 'rx'])
  if (o === null || typeof o.code !== 'string' || !COURSE_CODE.test(o.code) || !isCount(o.n, MIN_PEOPLE)) return null
  const { code, n } = o
  const [visits, weeks] = [countsOf(o.visits, n), countsOf(o.weeks, n)]
  if (visits === null || visits.at(-1) === 0 || weeks === null || weeks.length !== WEEKS) return null
  const again = n > visits[0]!
  if (again ? !isCount(o.gap, 1) || o.gap >= WATCH_DAYS : o.gap !== null) return null
  if (!Array.isArray(o.rx) || o.rx.length > RX_KEEP) return null
  const rx = o.rx.map((one) => rxOf(one, n))
  if (rx.some((one) => one === null)) return null
  return { code, n, visits, weeks, gap: o.gap as number | null, rx: rx as CourseRx[] }
}

export function courseBodyOf(value: unknown): CourseBody | null {
  const o = exactly(value, ['v', 'span', 'names', 'dx'])
  const span = exactly(o?.span, ['from', 'to'])
  if (o === null || o.v !== 1 || span === null) return null
  const { from, to } = span
  if (typeof from !== 'string' || typeof to !== 'string' || !isYmd(from) || !isYmd(to) || diffDays(from, to) < 0) return null
  if (from !== monthRange(monthOf(from)).from || to !== monthRange(monthOf(to)).to || addMonths(monthOf(from), 11) !== monthOf(to)) return null
  if (typeof o.names !== 'object' || o.names === null || Array.isArray(o.names)) return null
  const names = Object.entries(o.names)
  if (names.length > MAX_NAMES || !names.every(([id, name]) => GROUP.test(id) && isText(name, true))) return null
  if (!Array.isArray(o.dx) || o.dx.length > MAX_DX) return null
  const dx = o.dx.map(dxOf)
  if (dx.some((one) => one === null) || new Set(dx.map((one) => one!.code)).size !== dx.length) return null
  // 이름이 없는 묶음 줄은 화면에서 말없이 빠진다 → 저장하지도 받지도 않는다(AC-21803.8)
  if (dx.some((one) => one!.rx.some(({ id }) => !Object.hasOwn(o.names as object, id)))) return null
  return { v: 1, span: { from, to }, names: Object.fromEntries(names) as Record<string, string>, dx: dx as CourseDx[] }
}
