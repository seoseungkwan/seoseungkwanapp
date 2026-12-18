import type { DayExpect, DoctorExpect, FollowupView, PlanCounts, VisitDoctor } from '@/types/patients'
import type { LaterState } from './laterReads'

// 원장님별로 보기(spec fu-doctor REQ-15703). F/U 명단과 예정 인원이 같은 단추 · 같은 고르기를 쓴다.
// 나누는 기준은 다음 날짜를 적은 원장님이다. 읽은 기록에 원장님이 두 분 이상일 때만 나눈다: 한 분인 의원은 화면이 그대로다

/** code가 빈 글이면 원장님을 모르는 줄. label 단추 글, name 표에 적는 글 */
export type DoctorOption = { code: string; label: string; name: string }
/** value가 undefined면 전체 */
export type DoctorChoice = { options: readonly DoctorOption[]; value: string | undefined; onPick(code: string | undefined): void }
export const NO_DOCTORS: DoctorChoice = { options: [], value: undefined, onPick: () => {} }

const UNKNOWN: DoctorOption = { code: '', label: '원장님 모름', name: '–' }
const isUnknown = ({ doctor }: { doctor?: string }) => doctor === ''
/** 원장님마다의 수. 나눈 수가 없는 날은 모두 모르는 쪽이다 */
function byOf({ by, visit, inject, therapy, came, missed, late, next }: DayExpect): Record<string, DoctorExpect> {
  if (by) return by
  // 진료만 본 날도 다음 날짜 나눔(spec fu-weekday)을 싣는다
  return visit + inject + therapy > 0 || (next?.seen ?? 0) > 0 ? { '': { visit, inject, therapy, came, missed, ...(late === undefined ? {} : { late }), ...(next ? { next } : {}) } } : {}
}

/** 단추 목록. 두 분이 안 되면 비어 있다. 지난 기록에만 있는 원장님은 뒤에 온다 */
export function doctorOptions({ rows, undecided, doctors }: Pick<FollowupView, 'rows' | 'undecided' | 'doctors'>, later: Pick<LaterState, 'months' | 'doctors'>): DoctorOption[] {
  const known = new Map<string, VisitDoctor>()
  for (const doctor of [...(doctors ?? []), ...(later.doctors ?? [])]) if (!known.get(doctor.code)?.name) known.set(doctor.code, doctor)
  if (known.size < 2) return []
  const named = [...known.values()].map(({ code, name }) => ({ code, name: name && (name.replace(/\s*원장(?:님)?$/, '') || name) }))
  const options = named.map(({ code, name }): DoctorOption => {
    if (!name) return { code, label: `원장님 (${code})`, name: code }
    const isTwin = named.some((other) => other.code !== code && other.name === name)
    return isTwin ? { code, label: `${name} 원장님 (${code})`, name: `${name} (${code})` } : { code, label: `${name} 원장님`, name }
  })
  const some = rows.some(isUnknown) || undecided.some(isUnknown) || [...later.months.values()].some((days) => days.some((day) => byOf(day)[''] !== undefined))
  return some ? [...options, UNKNOWN] : options
}

const ZERO: DoctorExpect = { visit: 0, inject: 0, therapy: 0, came: 0, missed: 0 }

/** 날마다의 수를 그 원장님 것으로 바꾼다. 정기 주사는 나누지 않아 0이다. 그날 늦게 오신 분까지 셌으면 그 원장님 줄이 없는 날도 늦게 오신 분 0이다(spec fu-late) */
export function monthsOfDoctor(months: PlanCounts['months'], doctor: string | undefined): PlanCounts['months'] {
  if (doctor === undefined) return months
  const of = (one: DayExpect): DayExpect => ({ day: one.day, due: 0, ...(byOf(one)[doctor] ?? (one.late === undefined ? ZERO : { ...ZERO, late: 0 })) })
  return new Map([...months].map(([month, days]) => [month, days.map(of)]))
}

/** 그 원장님의 줄인가. 전체면 모두 */
export const isOfDoctor = ({ doctor = '' }: { doctor?: string }, picked: string | undefined) => picked === undefined || doctor === picked

/** 표에 적을 원장님 이름 */
export const doctorName = (options: readonly DoctorOption[], { doctor = '' }: { doctor?: string }) => options.find(({ code }) => code === doctor)?.name ?? UNKNOWN.name
