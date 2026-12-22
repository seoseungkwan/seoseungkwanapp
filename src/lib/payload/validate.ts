import { addDays, addMonths, compareYmd, isMonth, isYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import type { FollowUp, Totals } from '@/types/analysis'
import type { NewDoctorLine } from '@/types/db'
import type { InjCell, InjCohort, InjCohortCell, InjFate, InjFee, InjWeekMonth, InjWeekSaveBody, InjWeekSpan } from '@/types/injWeek'
import type { OnceDoctor, PickOnce } from '@/types/monthOnce'
import {
  AGAIN_WINDOWS,
  type AgainCounts,
  type DayAgainPayload,
  type DayPayload,
  type MonthDropoff,
  type MonthPayload,
  type MonthSections,
  type RevisitPayload,
} from '@/types/payload'
import { RX_GROUP_NAME_MAX } from '@/types/rxGroups'
import type { RxPick } from '@/types/rxPicks'
import type { DropoffLine } from '@/types/stats'
import type { SunapRates } from '@/types/sunap'

// 저장 전·읽은 뒤에 쓰는 검사. 병원 계정(서버)에 들어가는 모양의 기준이다.
// 하나라도 어긋나면 null — 고쳐 쓰지 않는다(비트가 원본이라 다시 넣으면 된다).
// 맞으면 정해진 열쇠만 골라 새 객체로 돌려준다(넣은 값을 그대로 넘기지 않는다)

export const MIN_REGION_PATIENTS = 5 // 이보다 적은 동네는 저장하지 않는다(합치지도 않는다)
const MAX_TEXT = 100
const MAX_RX = 5_000
const MAX_GROUPS = 1_000
const MAX_REGIONS = 2_000
const GROUP_ID = /^[A-Za-z0-9-]{1,64}$/ // 묶음 열쇠(`t` + 16진수 16자리, treatment-trend)

// 개인 연락처·식별 번호 모양 글자: 전화(붙임표·점·빈칸으로 나눈 것, 나누지 않은 01x 번호) ·
// 숫자6-숫자7(앞 6자리가 월·일 모양, lib/parsers/bit와 같은 모양) · 메일 주소.
// 앞뒤에 숫자가 더 붙으면 아니다 — 9자리 EDI 처방코드 같은 숫자 글자를 잘못 거르지 않게
const PHONE = /(?<!\d)(?:0\d{1,2}[-. ]\d{3,4}[-. ]\d{4}|01[016789]\d{7,8})(?!\d)/
const NATIONAL_ID = /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])-\d{7}(?!\d)/
const MAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/
// 붙여 쓴 13자리(lib/parsers/bit와 같은 모양). 처방코드에는 쓰지 않는다 — 13자리 의약품 표준코드(880…)와 모양이 같다
const JOINED_NATIONAL_ID = /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[1-8]\d{6}(?!\d)/
// 제어 문자. stats_rx_picks 칸 제약(`[[:cntrl:]]`)보다 일부러 좁게 받는다. 줄·문단 나눔 글자는 글자 분류 설정에 따라 표가 받기도 하지만 여기서는 거른다
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]/u

const MONTH_KEYS = ['schemaVersion', 'quality', 'month', 'partial', 'totals', 'rx', 'groups', 'revisit', 'regions']
const DAY_KEYS = ['schemaVersion', 'quality', 'day', 'partial', 'totals', 'rx', 'groups', 'revisit']
const TOTALS_KEYS = ['patients', 'newPatients', 'returning', 'unknown']
const MONTH_RX_KEYS = ['code', 'name', 'type', 'patients', 'newPatients', 'returning', 'followup']
const DAY_RX_KEYS = ['code', 'name', 'type', 'patients', 'newPatients', 'returning']
const MONTH_GROUP_KEYS = ['id', 'patients', 'newPatients', 'returning', 'followup']
const DAY_GROUP_KEYS = ['id', 'patients', 'newPatients', 'returning']
const REVISIT_KEYS = ['cohort', 'within7', 'within14']
const REVISIT_OPTIONAL_KEYS = ['within30', 'after30'] // 없으면 null로 읽는다
const REGION_KEYS = ['name', 'patients']
const AGAIN_KEYS = ['ready', 'rx']
const AGAIN_RX_KEYS = ['code', 'starts', 'back', 'more']
const RX_PICK_KEYS = ['code', 'name']
// 통계 '원장님별 진료' 만든 줄(room-rx REQ-9904): 표 stats_doctor_lines 칸 제약과 같은 한도
const DOCTOR_LINE_KEYS = ['kind', 'name', 'codes']
const MAX_LINE_NAME = 40
const MAX_LINE_CODES = 30
// 통계 '환자가 머문 시간' 고른 처방 코드(new-stay REQ-10904): 표 stats_stay_codes 칸 제약과 같은 한도
const MAX_STAY_CODE = 40
// 통계 합계 저장(admin-view REQ-8018): 날 줄 sunap(Block 전환 아홉 칸) · 달 줄 dropoff(몇 번까지 받나)
const SUNAP_KEYS = ['visits', 'first_n', 'd90_n', 'ret_n', 'block_n', 'pt_n', 'first_block', 'd90_block', 'ret_block'] as const
const DROPOFF_KEYS = ['asOf', 'lines']
const DROPOFF_LINE_KEYS = ['group', 'n', 'atLeast', 'ten', 'once', 'average', 'drop']
const DROPOFF_STEPS = 6 // atLeast = 1~6회 이상
const MAX_DROP = 5 // 가장 많이 빠지는 곳 k는 1~5

type Fields = Record<string, unknown>

// 정해진 열쇠(keys)가 빠짐없이, 그것만 있는 객체(배열·null 아님). optional 열쇠는 있어도 되고 없어도 된다
function exactly(value: unknown, keys: readonly string[], optional: readonly string[] = []): Fields | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const own = Object.keys(value)
  const complete = keys.every((key) => own.includes(key))
  return complete && own.every((key) => keys.includes(key) || optional.includes(key)) ? (value as Fields) : null
}

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

function isShortText(value: unknown, required: boolean): value is string {
  return typeof value === 'string' && value.length <= MAX_TEXT && !(required && value === '')
}

const hasContact = (value: string) => PHONE.test(value) || NATIONAL_ID.test(value) || MAIL.test(value)

// 전화·붙임표 주민번호·붙여 쓴 13자리·메일 모양(서식 탭이 적은 글과 카드 글에 쓴다, specs/forms)
export const hasPrivateShape = (value: string) => hasContact(value) || JOINED_NATIONAL_ID.test(value)

// 처방코드: 전화·붙임표 주민번호·메일 모양이면 거부(붙여 쓴 13자리는 의약품 표준코드와 가를 수 없어 보지 않는다)
function isCode(value: unknown): value is string {
  return isShortText(value, true) && !hasContact(value)
}

// 처방명·유형·동네 이름: 붙여 쓴 주민번호도 거부. 처방명·유형은 빈 글자일 수 있다(집계 필수값이 아니다)
export function isText(value: unknown, required = false): value is string {
  return isShortText(value, required) && !hasPrivateShape(value)
}

function listOf<T>(value: unknown, max: number, itemOf: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null
  const items: T[] = []
  for (const item of value) {
    const checked = itemOf(item)
    if (checked === null) return null
    items.push(checked)
  }
  return items
}

// 네 열쇠면 patients = 신환 + 재진 + 알 수 없음, first90(90일초진)까지 다섯 열쇠면 patients = 신환 + 90일초진 + 재진 + 알 수 없음.
// 그 밖은 null(spec first90 AC-4402.5). first90이 undefined면 없는 것과 같다(JSON에 남지 않는 값)
function totalsOf(value: unknown): Totals | null {
  const o = exactly(value, TOTALS_KEYS, ['first90'])
  if (o === null) return null
  const { patients, newPatients, returning, unknown, first90 } = o
  if (!isCount(patients) || !isCount(newPatients) || !isCount(returning) || !isCount(unknown)) return null
  if (first90 === undefined) return patients === newPatients + returning + unknown ? { patients, newPatients, returning, unknown } : null
  if (!isCount(first90)) return null
  return patients === newPatients + first90 + returning + unknown ? { patients, newPatients, first90, returning, unknown } : null
}

function followupOf(value: unknown): FollowUp | null {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(isCount)) return null
  return [value[0], value[1], value[2], value[3]]
}

// 환자 수·신환·재진: 신환 + 재진 ≤ 환자(나머지는 알 수 없음)
function countsOf(o: Fields): { patients: number; newPatients: number; returning: number } | null {
  const { patients, newPatients, returning } = o
  if (!isCount(patients) || !isCount(newPatients) || !isCount(returning)) return null
  return newPatients + returning <= patients ? { patients, newPatients, returning } : null
}

// 1회·2회·3~5회·6회+ 네 칸의 합 = 환자 수
function followupFor(value: unknown, patients: number): FollowUp | null {
  const followup = followupOf(value)
  return followup !== null && followup[0] + followup[1] + followup[2] + followup[3] === patients ? followup : null
}

function rxOf(value: unknown, withFollowup: boolean, optional: readonly string[] = []) {
  const o = exactly(value, withFollowup ? MONTH_RX_KEYS : DAY_RX_KEYS, optional)
  if (o === null) return null
  const { code, name, type } = o
  const counts = countsOf(o)
  if (!isCode(code) || !isText(name) || !isText(type) || counts === null) return null
  return { code, name, type, ...counts }
}

// 날 처방 줄. once(1회 신환)는 선택 칸이고 0 이상 그 줄 신환 이하 정수다(spec first90 AC-4409.2).
// 없으면(이 기능 전에 저장한 날) 돌려주는 줄에도 없다. undefined는 없는 것과 같다
function dayRxOf(value: unknown): DayPayload['rx'][number] | null {
  const rx = rxOf(value, false, ['once', 'monthOnce', 'onceDoctors'])
  if (rx === null) return null
  const { once } = value as Fields
  if (once === undefined) return rxMonthOnceOf(rx, value)
  return isCount(once) && once <= rx.newPatients ? rxMonthOnceOf({ ...rx, once }, value) : null
}

function groupOf(value: unknown, withFollowup: boolean) {
  const o = exactly(value, withFollowup ? MONTH_GROUP_KEYS : DAY_GROUP_KEYS)
  if (o === null) return null
  const { id } = o
  const counts = countsOf(o)
  return typeof id === 'string' && GROUP_ID.test(id) && counts !== null ? { id, ...counts } : null
}

function monthRxOf(value: unknown): MonthPayload['rx'][number] | null {
  const rx = rxOf(value, true)
  const followup = rx === null ? null : followupFor((value as Fields).followup, rx.patients)
  return rx === null || followup === null ? null : { ...rx, followup }
}

function monthGroupOf(value: unknown): MonthPayload['groups'][number] | null {
  const group = groupOf(value, true)
  const followup = group === null ? null : followupFor((value as Fields).followup, group.patients)
  return group === null || followup === null ? null : { ...group, followup }
}

const isCountOrPending = (value: unknown): value is number | null => value === null || isCount(value)

// 7일 ≤ 14일 ≤ 30일 ≤ 집단 ≤ 그 칸 신환, 30일 + after30 ≤ 집단.
// 집계 중(null)은 앞에서 뒤로 번진다: 7일 → 14일 → 30일 → after30. 돌려주는 객체에는 다섯 칸이 늘 있다
function revisitOf(value: unknown, newPatients: number): RevisitPayload | null {
  const o = exactly(value, REVISIT_KEYS, REVISIT_OPTIONAL_KEYS)
  if (o === null) return null
  const { cohort, within7, within14, within30 = null, after30 = null } = o
  if (!isCount(cohort) || !isCountOrPending(within7) || !isCountOrPending(within14)) return null
  if (!isCountOrPending(within30) || !isCountOrPending(after30)) return null
  if (cohort > newPatients) return null
  if ((within7 === null && within14 !== null) || (within14 === null && within30 !== null) || (within30 === null && after30 !== null)) return null
  // 뒤 칸이 집계 중이면 집단과 견준다. 숫자인 칸끼리만 이어지므로 이웃만 보면 된다
  if (within7 !== null && within7 > (within14 ?? cohort)) return null
  if (within14 !== null && within14 > (within30 ?? cohort)) return null
  if (within30 !== null && within30 + (after30 ?? 0) > cohort) return null
  return { cohort, within7, within14, within30, after30 }
}

// ── 같은 처방 재방문(again, fu-rate) ──
type AgainReady = DayAgainPayload['ready']

// 참·거짓 셋, 뒤가 true면 앞도 true. 일부인 날(partial)은 모두 false여야 한다
function againReadyOf(value: unknown, partial: boolean): AgainReady | null {
  if (!Array.isArray(value) || value.length !== AGAIN_WINDOWS.length) return null
  const [ready7, ready14, ready30]: unknown[] = value
  if (typeof ready7 !== 'boolean' || typeof ready14 !== 'boolean' || typeof ready30 !== 'boolean') return null
  if ((ready14 && !ready7) || (ready30 && !ready14)) return null
  return partial && ready7 ? null : [ready7, ready14, ready30]
}

// 창마다: ready면 0 이상 정수, 아니면 null(아직 다 지나지 않은 창)
const isAgainCount = (value: unknown, ready: boolean): value is number | null => (ready ? isCount(value) : value === null)

function againCountsOf(value: unknown, ready: AgainReady): AgainCounts | null {
  if (!Array.isArray(value) || value.length !== AGAIN_WINDOWS.length) return null
  const [count7, count14, count30]: unknown[] = value
  if (!isAgainCount(count7, ready[0]) || !isAgainCount(count14, ready[1]) || !isAgainCount(count30, ready[2])) return null
  return [count7, count14, count30]
}

// 처방 한 줄(네 열쇠만). 창마다 back ≤ starts, back ≤ more ≤ N × starts. 숫자인 창끼리 back·more는 7 ≤ 14 ≤ 30.
// ready가 앞에서부터 이어지므로 숫자인 창도 앞에서부터 이어진다 — 처음 만나는 null에서 멈춘다
function againRxOf(value: unknown, ready: AgainReady): DayAgainPayload['rx'][number] | null {
  const o = exactly(value, AGAIN_RX_KEYS)
  if (o === null) return null
  const { code, starts } = o
  if (!isCode(code) || !isCount(starts) || starts < 1) return null
  const back = againCountsOf(o.back, ready)
  const more = againCountsOf(o.more, ready)
  if (back === null || more === null) return null
  let before = { back: 0, more: 0 }
  for (let k = 0; k < AGAIN_WINDOWS.length; k += 1) {
    const backK = back[k]
    const moreK = more[k]
    if (backK === null || moreK === null) break
    if (backK > starts || backK > moreK || moreK > AGAIN_WINDOWS[k] * starts) return null
    if (backK < before.back || moreK < before.more) return null
    before = { back: backK, more: moreK }
  }
  return { code, starts, back, more }
}

// 그날 줄과 견준다: 코드가 그날 rx에 있고 starts ≤ 그 처방 환자 수, 같은 코드는 한 번만. 하나라도 어긋나면 null
function againOf(value: unknown, rx: DayPayload['rx'], partial: boolean): DayAgainPayload | null {
  const o = exactly(value, AGAIN_KEYS)
  if (o === null) return null
  const ready = againReadyOf(o.ready, partial)
  if (ready === null) return null
  const rows = listOf(o.rx, MAX_RX, (item) => againRxOf(item, ready))
  if (rows === null) return null
  const patientsOf = new Map(rx.map((line) => [line.code, line.patients]))
  const seen = new Set<string>()
  for (const row of rows) {
    const patients = patientsOf.get(row.code)
    if (patients === undefined || row.starts > patients || seen.has(row.code)) return null
    seen.add(row.code)
  }
  return { ready, rx: rows }
}

function regionOf(value: unknown): MonthPayload['regions'][number] | null {
  const o = exactly(value, REGION_KEYS)
  if (o === null) return null
  const { name, patients } = o
  return isText(name, true) && isCount(patients) && patients >= MIN_REGION_PATIENTS ? { name, patients } : null
}

// 날 줄 sunap(admin-view REQ-8018): 아홉 칸 모두 0 이상 정수이고 통계 탭 Block 전환과 같은 규칙으로 맞는다 —
// 내원 = 초진 + 90일초진 + 재진, 구분별 Block ≤ 그 구분, Block = 구분별 Block의 합, 물리치료 ≤ 내원. 그 밖은 null
function sunapOf(value: unknown): SunapRates | null {
  const o = exactly(value, SUNAP_KEYS)
  if (o === null || !SUNAP_KEYS.every((key) => isCount(o[key]))) return null
  const rates = Object.fromEntries(SUNAP_KEYS.map((key) => [key, o[key] as number])) as SunapRates
  const { visits, first_n, d90_n, ret_n, block_n, pt_n, first_block, d90_block, ret_block } = rates
  if (visits !== first_n + d90_n + ret_n || block_n !== first_block + d90_block + ret_block) return null
  if (first_block > first_n || d90_block > d90_n || ret_block > ret_n || pt_n > visits) return null
  return rates
}

// 몇 번까지 받나 한 줄: 대상 1명 이상, 1회 이상 = 대상이고 k회 이상은 늘지 않는다, 10회 이상 ≤ 6회 이상, 1회만 = 1회 이상 − 2회 이상,
// 평균은 1 이상 소수 1자리, 가장 많이 빠지는 곳은 1~5 정수. 묶음 열쇠와 숫자뿐이다
function dropoffLineOf(value: unknown): DropoffLine | null {
  const o = exactly(value, DROPOFF_LINE_KEYS)
  if (o === null) return null
  const { group, n, ten, once, average, drop } = o
  if (typeof group !== 'string' || !GROUP_ID.test(group) || !isCount(n) || n < 1) return null
  if (!Array.isArray(o.atLeast) || o.atLeast.length !== DROPOFF_STEPS || !o.atLeast.every(isCount)) return null
  const atLeast = [...o.atLeast] as DropoffLine['atLeast']
  if (atLeast[0] !== n || atLeast.some((count, k) => k > 0 && count > atLeast[k - 1]!)) return null
  if (!isCount(ten) || ten > atLeast[DROPOFF_STEPS - 1] || !isCount(once) || once !== atLeast[0] - atLeast[1]) return null
  if (typeof average !== 'number' || !Number.isFinite(average) || average < 1 || Math.round(average * 10) / 10 !== average) return null
  if (!Number.isSafeInteger(drop) || (drop as number) < 1 || (drop as number) > MAX_DROP) return null
  return { group, n, atLeast, ten, once, average, drop: drop as number }
}

// 달 줄 dropoff: 자료 끝 날(asOf)은 그 달 말일이거나 뒤(그 달 전체를 불러왔을 때만 센다), 같은 묶음 줄은 한 번만. 대상이 없는 달은 빈 목록
function dropoffOf(value: unknown, month: string): MonthDropoff | null {
  const o = exactly(value, DROPOFF_KEYS)
  if (o === null) return null
  const { asOf } = o
  if (typeof asOf !== 'string' || !isYmd(asOf) || compareYmd(asOf, monthRange(month).to) < 0) return null
  const lines = listOf(o.lines, MAX_GROUPS, dropoffLineOf)
  if (lines === null || new Set(lines.map((line) => line.group)).size !== lines.length) return null
  return { asOf, lines }
}

// dropoff는 선택 칸(admin-view REQ-8018): 없으면(이 기능 전에 저장한 줄) 돌려주는 객체에도 없다. undefined는 없는 것과 같다
export function validateMonthPayload(value: unknown): MonthPayload | null {
  const o = exactly(value, MONTH_KEYS, ['dropoff'])
  if (o === null || o.schemaVersion !== 2 || o.quality !== 'valid') return null
  const { month, partial } = o
  if (typeof month !== 'string' || !isMonth(month) || typeof partial !== 'boolean') return null
  const totals = totalsOf(o.totals)
  const rx = listOf(o.rx, MAX_RX, monthRxOf)
  const groups = listOf(o.groups, MAX_GROUPS, monthGroupOf)
  const regions = listOf(o.regions, MAX_REGIONS, regionOf)
  if (totals === null || rx === null || groups === null || regions === null) return null
  const revisit = revisitOf(o.revisit, totals.newPatients)
  if (revisit === null) return null
  const payload: MonthPayload = { schemaVersion: 2, quality: 'valid', month, partial, totals, rx, groups, revisit, regions }
  if (o.dropoff === undefined) return payload
  const dropoff = dropoffOf(o.dropoff, month)
  return dropoff === null ? null : { ...payload, dropoff }
}

// ── 그 달 1회 신환(spec rx-month-once AC-4302.2) ──
// 고른 처방 묶음 열쇠: treatmentView GROUP_KEY와 같은 글(환자 자료 구역 밖 화면 파일을 부르지 않으려고 옮겨 둔다). GROUP_ID는 더 넓어 쓰지 않는다
const PICK_KEY = /^t[0-9a-f]{16}$/
const PICK_ONCE_KEYS = ['key', 'newPatients', 'once']

// 날 처방 줄 monthOnce: 선택 칸, 0 이상 그 줄 신환 이하 정수이고 그 줄에 once가 있으면 once 이상이다(그 달 말일까지 또 안 받은 수 ≥ 끝까지 또 안 받은 수).
// 없으면 돌려주는 줄에도 없다. undefined는 없는 것과 같다.
// onceDoctors(원장님 몫, spec rx-once-doctor AC-2302.2)는 monthOnce가 있는 줄에만 받고, 합이 그 줄 newPatients·monthOnce와 같아야 한다
function rxMonthOnceOf(line: DayPayload['rx'][number], value: unknown): DayPayload['rx'][number] | null {
  const { monthOnce, onceDoctors } = value as Fields
  if (monthOnce === undefined) return onceDoctors === undefined ? line : null
  if (!isCount(monthOnce) || monthOnce > line.newPatients || (line.once !== undefined && line.once > monthOnce)) return null
  if (onceDoctors === undefined) return { ...line, monthOnce }
  const doctors = onceDoctorsOf(onceDoctors, line.newPatients, monthOnce)
  return doctors === null ? null : { ...line, monthOnce, onceDoctors: doctors }
}

// 날 줄 pickOnce: 열쇠가 정확히 셋(+ 선택 doctors), key는 묶음 열쇠 모양, 두 수는 0 이상 정수이고 once ≤ newPatients ≤ 그날 처방 줄 신환 합(한 사람 한 번이라 합보다 클 수 없다).
// doctors(원장님 몫, spec rx-once-doctor AC-2302.2)는 합이 newPatients·once와 같아야 한다. 없으면 돌려주는 값에도 없다
function pickOnceOf(value: unknown, rxNewPatients: number): PickOnce | null {
  const o = exactly(value, PICK_ONCE_KEYS, ['doctors'])
  if (o === null) return null
  const { key, newPatients, once } = o
  if (typeof key !== 'string' || !PICK_KEY.test(key) || !isCount(newPatients) || !isCount(once)) return null
  if (once > newPatients || newPatients > rxNewPatients) return null
  if (o.doctors === undefined) return { key, newPatients, once }
  const doctors = onceDoctorsOf(o.doctors, newPatients, once)
  return doctors === null ? null : { key, newPatients, once, doctors }
}

// ── 원장님 몫(spec rx-once-doctor AC-2302.2·AC-2302.3): 처방 줄 onceDoctors · pickOnce.doctors ──
const ONCE_DOCTOR_KEYS = ['name', 'newPatients', 'once']

// 항목: 열쇠가 정확히 셋, 이름은 isText(이름, true)(빈 글·개인정보 모양·101자 이상 거부), 수는 정수이고 1 ≤ newPatients, 0 ≤ once ≤ newPatients
function onceDoctorOf(value: unknown): OnceDoctor | null {
  const o = exactly(value, ONCE_DOCTOR_KEYS)
  if (o === null) return null
  const { name, newPatients, once } = o
  if (!isText(name, true) || !isCount(newPatients) || !isCount(once)) return null
  return newPatients >= 1 && once <= newPatients ? { name, newPatients, once } : null
}

// 목록: 배열·100개까지·이름 겹침 없음, newPatients 합 = newPatients, once 합 = once(그래서 빈 목록은 신환 0일 때만 맞다). 새 배열·새 객체로 돌려준다
function onceDoctorsOf(value: unknown, newPatients: number, once: number): OnceDoctor[] | null {
  const doctors = listOf(value, MAX_DOCTORS, onceDoctorOf)
  if (doctors === null || new Set(doctors.map((doctor) => doctor.name)).size !== doctors.length) return null
  const sumOf = (pick: (doctor: OnceDoctor) => number) => doctors.reduce((total, doctor) => total + pick(doctor), 0)
  return sumOf((doctor) => doctor.newPatients) === newPatients && sumOf((doctor) => doctor.once) === once ? doctors : null
}

// 날 줄 monthOnceTo·pickOnce. monthOnceTo는 그날 − 1일 ~ 그 달 말일의 날짜이고, 처방 줄 monthOnce나 pickOnce가 있으면 꼭 있어야 한다.
// 돌려주는 것은 있는 칸만 든 새 객체(셋 다 없으면 빈 객체). 그 달 말일을 셀 수 없는 해(9999년 12월)면 null — 던지지 않는다
function dayMonthOnceOf(o: Fields, day: string, rx: DayPayload['rx']): Pick<DayPayload, 'monthOnceTo' | 'pickOnce'> | null {
  const { monthOnceTo, pickOnce } = o
  if (monthOnceTo === undefined) return pickOnce === undefined && rx.every((line) => line.monthOnce === undefined) ? {} : null
  const last = lastDayOf(monthOf(day))
  if (typeof monthOnceTo !== 'string' || !isYmd(monthOnceTo) || last === null) return null
  if (compareYmd(monthOnceTo, addDays(day, -1)) < 0 || compareYmd(monthOnceTo, last) > 0) return null
  if (pickOnce === undefined) return { monthOnceTo }
  const checked = pickOnceOf(pickOnce, rx.reduce((total, line) => total + line.newPatients, 0))
  return checked === null ? null : { monthOnceTo, pickOnce: checked }
}

// again·sunap·monthOnceTo·pickOnce는 선택 칸: 없으면(이 기능 전에 저장한 줄) 돌려주는 객체에도 없다. undefined는 없는 것과 같다(JSON에 남지 않는 값)
export function validateDayPayload(value: unknown): DayPayload | null {
  const o = exactly(value, DAY_KEYS, ['again', 'sunap', 'monthOnceTo', 'pickOnce'])
  if (o === null || o.schemaVersion !== 2 || o.quality !== 'valid') return null
  const { day, partial } = o
  if (typeof day !== 'string' || !isYmd(day) || typeof partial !== 'boolean') return null
  const totals = totalsOf(o.totals)
  const rx = listOf(o.rx, MAX_RX, dayRxOf)
  const groups = listOf(o.groups, MAX_GROUPS, (item) => groupOf(item, false))
  if (totals === null || rx === null || groups === null) return null
  const revisit = revisitOf(o.revisit, totals.newPatients)
  if (revisit === null) return null
  const payload: DayPayload = { schemaVersion: 2, quality: 'valid', day, partial, totals, rx, groups, revisit }
  if (o.again !== undefined) {
    const again = againOf(o.again, rx, partial)
    if (again === null) return null
    payload.again = again
  }
  if (o.sunap !== undefined) {
    const sunap = sunapOf(o.sunap)
    if (sunap === null) return null
    payload.sunap = sunap
  }
  const monthOnce = dayMonthOnceOf(o, day, rx)
  return monthOnce === null ? null : { ...payload, ...monthOnce }
}

/** 통계 탭에서 고른 처방 한 줄(AC-811.1). 코드는 isCode, 이름은 isText를 지나고 둘 다 제어 문자가 없어야 한다 */
export function validateRxPick(value: unknown): RxPick | null {
  const o = exactly(value, RX_PICK_KEYS)
  if (o === null) return null
  const { code, name } = o
  if (!isCode(code) || !isText(name) || CONTROL.test(code) || CONTROL.test(name)) return null
  return { code, name }
}

/**
 * 통계 '원장님별 진료' 만든 줄 하나(room-rx AC-9904.3, 표 stats_doctor_lines에 넣기 전·읽은 뒤).
 * 열쇠 셋(kind·name·codes), 종류 fresh·dose, 이름 1~40자(표 char_length처럼 글자 수로 셈)·제어 문자·연락처 모양 없음,
 * 받은 코드 1~30개 — 코드마다 대문자로 바꾼 뒤 isCode(1~100자, 연락처 모양 아님)·제어 문자 없음, 겹친 코드는 처음 자리에 한 번만.
 * 이름은 붙여 쓴 13자리를 보지 않는다 — '하나씩 더하기'의 이름은 코드라 13자리 의약품 표준코드일 수 있다
 */
export function validateDoctorLine(value: unknown): NewDoctorLine | null {
  const o = exactly(value, DOCTOR_LINE_KEYS)
  if (o === null) return null
  const { kind, name, codes } = o
  if (kind !== 'fresh' && kind !== 'dose') return null
  if (typeof name !== 'string' || CONTROL.test(name) || hasContact(name)) return null
  const length = [...name].length
  if (length < 1 || length > MAX_LINE_NAME) return null
  if (!Array.isArray(codes) || codes.length < 1 || codes.length > MAX_LINE_CODES) return null
  const kept: string[] = []
  for (const code of codes) {
    if (typeof code !== 'string') return null
    const upper = code.toUpperCase()
    if (!isCode(upper) || CONTROL.test(upper)) return null
    if (!kept.includes(upper)) kept.push(upper)
  }
  return { kind, name, codes: kept }
}

/**
 * 통계 '환자가 머문 시간' 고른 처방 코드 하나(new-stay AC-10904.4, 표 stats_stay_codes에 넣기 전·지우기 전·읽은 뒤).
 * 앞뒤 빈칸을 없애고 대문자로 바꾼 글자가 1~40자(표 char_length처럼 글자 수로 셈)·제어 문자 없음·연락처 모양(전화·붙임표 주민번호·메일)
 * 아님이면 그 글자, 아니면 null. 원장님 줄 코드 검사(validateDoctorLine)와 같은 규칙이고 길이만 40자다 —
 * 붙여 쓴 13자리는 의약품 표준코드와 가를 수 없어 보지 않는다
 */
export function validateStayCode(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const code = value.trim().toUpperCase()
  const length = [...code].length
  if (length < 1 || length > MAX_STAY_CODE || CONTROL.test(code) || hasContact(code)) return null
  return code
}

// ── 통계 비트 세 칸 달 합계(sections, spec stats-bit-ai AC-2902.2·AC-2903.2) ──
// 저장 전(lib/storage)과 AI 서버가 읽은 뒤(app/api/ai) 같은 검사를 쓴다. 셈이 늘 지키는 관계도 본다:
// 연령대 명의 합 = 실환자, 요일 합 = 시간 합, 그 요일 접수가 있으면(그때만) 문 연 날이 있다, 원장님 신환 ≤ 실환자
const SECTIONS_KEYS = ['v', 'month', 'partial', 'mix', 'hours', 'doctors']
const MIX_KEYS = ['people', 'age', 'insurance', 'town']
const HOURS_KEYS = ['openDays', 'weekdays', 'hours', 'unknown']
const PEOPLE_KEYS = ['name', 'people']
const DOCTOR_KEYS = ['name', 'patients', 'newPatients', 'amount']
const AGE_ROWS = 10 // 연령대 아홉 묶음 + 생년월일 없음
const WEEK_DAYS = 7
const HOUR_CELLS = 13 // 8~20시
const MAX_WEEKDAY_IN_MONTH = 5 // 한 달에 같은 요일은 많아야 다섯 번
const MAX_INSURANCE = 100
const MAX_TOWNS = 10 // 화면 [동]의 보통 줄 수
const MAX_DOCTORS = 100

type Named = { name: string }

// 이름이 겹치면 AI 지표 ID가 겹친다
const hasUniqueNames = (rows: readonly Named[]) => new Set(rows.map((row) => row.name)).size === rows.length
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)

function peopleRowOf(value: unknown, minPeople: number): { name: string; people: number } | null {
  const o = exactly(value, PEOPLE_KEYS)
  if (o === null) return null
  const { name, people } = o
  return isText(name, true) && isCount(people) && people >= minPeople ? { name, people } : null
}

function countsOfLength(value: unknown, length: number): number[] | null {
  return Array.isArray(value) && value.length === length && value.every(isCount) ? [...value] : null
}

function mixOf(value: unknown): MonthSections['mix'] | null {
  const o = exactly(value, MIX_KEYS)
  if (o === null || !isCount(o.people)) return null
  const people = o.people
  const age = listOf(o.age, AGE_ROWS, (item) => peopleRowOf(item, 0))
  const insurance = listOf(o.insurance, MAX_INSURANCE, (item) => peopleRowOf(item, MIN_REGION_PATIENTS))
  const town = listOf(o.town, MAX_TOWNS, (item) => peopleRowOf(item, MIN_REGION_PATIENTS))
  if (age === null || insurance === null || town === null) return null
  if (age.length !== AGE_ROWS || sum(age.map((row) => row.people)) !== people) return null
  if (![age, insurance, town].every(hasUniqueNames)) return null
  if (![...insurance, ...town].every((row) => row.people <= people)) return null
  return { people, age, insurance, town }
}

function hoursOf(value: unknown): MonthSections['hours'] | null {
  const o = exactly(value, HOURS_KEYS)
  if (o === null || !isCount(o.unknown)) return null
  const openDays = countsOfLength(o.openDays, WEEK_DAYS)
  const weekdays = countsOfLength(o.weekdays, WEEK_DAYS)
  const hours = countsOfLength(o.hours, HOUR_CELLS)
  if (openDays === null || weekdays === null || hours === null) return null
  if (sum(weekdays) !== sum(hours)) return null
  const fits = openDays.every((days, i) => days <= MAX_WEEKDAY_IN_MONTH && (days > 0) === (weekdays[i] > 0))
  return fits ? { openDays, weekdays, hours, unknown: o.unknown } : null
}

function doctorOf(value: unknown): MonthSections['doctors'][number] | null {
  const o = exactly(value, DOCTOR_KEYS)
  if (o === null) return null
  const { name, patients, newPatients, amount } = o
  if (!isText(name, true) || !isCount(patients) || !isCount(newPatients) || !Number.isSafeInteger(amount)) return null
  return newPatients <= patients ? { name, patients, newPatients, amount: amount as number } : null
}

export function validateMonthSections(value: unknown): MonthSections | null {
  const o = exactly(value, SECTIONS_KEYS)
  if (o === null || o.v !== 1) return null
  const { month, partial } = o
  if (typeof month !== 'string' || !isMonth(month) || typeof partial !== 'boolean') return null
  const mix = mixOf(o.mix)
  const hours = hoursOf(o.hours)
  const doctors = listOf(o.doctors, MAX_DOCTORS, doctorOf)
  if (mix === null || hours === null || doctors === null || !hasUniqueNames(doctors)) return null
  return { v: 1, month, partial, mix, hours, doctors }
}

// ── 주사치료 현황 저장본(stats_inj_weeks.page, spec inj-save AC-8202.1) ──
// 저장 전(lib/storage/injWeeks)과 읽은 뒤 같은 검사를 쓴다. 원장님 이름·달·날짜 칸·숫자와 묶음 이름만 있다(환자 자료 없음).
// 셈이 늘 지키는 관계도 본다: 주사 ≤ 신환·재진, 불러오지 않은 주차는 칸 없음, cohort = same + other + none,
// 신환 행방·진료비 줄은 그 달 원장님 이름 가운데 하나씩(원장님 줄은 같은 이름이 둘 이상일 수 있다 — 진료의 코드마다 한 줄)
const INJ_SAVE_KEYS = ['v', 'group', 'month', 'previous', 'fates', 'fees']
const INJ_MONTH_KEYS = ['month', 'from', 'to', 'last', 'weeks', 'doctors', 'total']
const INJ_WEEK_KEYS = ['from', 'to', 'loaded']
const INJ_DOCTOR_KEYS = ['name', 'weeks', 'total']
const INJ_CELL_KEYS = ['days', 'fresh', 'freshInj', 'again', 'againInj', 'amount']
const INJ_FATE_KEYS = ['name', 'cohort', 'same', 'other', 'none', 'waiting']
const INJ_FEE_KEYS = ['name', 'inj', 'plain']
const INJ_FEE_PART_KEYS = ['n', 'amount']
// 신환 따라가기(treat-cohort AC-2572.2): 몸의 선택 열쇠 cohort
const INJ_COHORT_KEYS = ['to', 'last', 'doctors', 'total']
const INJ_COHORT_DOCTOR_KEYS = ['name', 'cell']
const INJ_COHORT_CELL_KEYS = ['fresh', 'back', 'visits', 'grpVisits', 'grpFresh', 'grpFirst', 'span'] as const
// 칸의 선택 열쇠: grpSpan(cohort-revisit) · 첫날 묶음 신환 셋(cohort-repeat AC-2592.1). 셋은 grpSpan이 있을 때만, 셋이 함께 있다
const INJ_COHORT_FIRST_KEYS = ['firstBack', 'firstRepeat', 'firstGap'] as const
const INJ_COHORT_OPTIONAL_KEYS = ['grpSpan', ...INJ_COHORT_FIRST_KEYS] as const
const INJ_COHORT_MAX_GAP = 61 // 첫날과 마지막 내원 날이 그 달 1일 ~ 다음 달 말일 안이라 그 사이는 61일을 넘지 않는다(span ≤ 61 × back)
const INJ_MIN_WEEKS = 4 // 한 달을 일~토로 자르면 4~6주차
const INJ_MAX_WEEKS = 6
const MAX_MONTH_DAYS = 31

const isAmount = (value: unknown): value is number => Number.isSafeInteger(value)
const isDay = (value: unknown): value is string => typeof value === 'string' && isYmd(value)

// 묶음 이름: 표 stats_rx_groups와 같은 1~30자(글자 수로 셈), 제어 문자·개인정보 모양 없음
function isInjGroupName(value: unknown): value is string {
  if (typeof value !== 'string' || CONTROL.test(value) || hasPrivateShape(value)) return false
  const length = [...value].length
  return length >= 1 && length <= RX_GROUP_NAME_MAX
}

// 그 달 말일. 다음 달이 네 자리 해를 넘으면(9999-12) null — 검사는 던지지 않는다
function lastDayOf(month: string): string | null {
  try {
    return monthRange(month).to
  } catch {
    return null
  }
}

// once = 1회 신환 수(treat-week AC-1903.4): 없으면(옛 저장본) 결과 칸에도 없다. 있으면 0 이상 정수이고 그 칸 freshInj 이하
function injCellOf(value: unknown): InjCell | null {
  const o = exactly(value, INJ_CELL_KEYS, ['once'])
  if (o === null) return null
  const { days, fresh, freshInj, again, againInj, amount, once } = o
  if (!isCount(days) || days > MAX_MONTH_DAYS || !isCount(fresh) || !isCount(freshInj) || !isCount(again) || !isCount(againInj)) return null
  if (!isAmount(amount) || freshInj > fresh || againInj > again) return null
  if (once !== undefined && (!isCount(once) || once > freshInj)) return null
  return { days, fresh, freshInj, again, againInj, amount, ...(once === undefined ? {} : { once }) }
}

// 한 장의 모든 칸(주차 칸·원장님 합·병원 합)에 once가 다 있거나 다 없다(AC-1903.4 — 섞이면 2장 막대 폭이 NaN). null 칸은 빼고 본다
function sameOnce(doctors: InjWeekMonth['doctors'], total: InjCell): boolean {
  const has = 'once' in total
  return doctors.every((doctor) => [doctor.total, ...doctor.weeks].every((cell) => cell === null || ('once' in cell) === has))
}

// 주차 하나: 그 달 안 날짜 from ≤ to, loaded 참거짓
function injSpanOf(value: unknown, first: string, last: string): InjWeekSpan | null {
  const o = exactly(value, INJ_WEEK_KEYS)
  if (o === null) return null
  const { from, to, loaded } = o
  if (!isDay(from) || !isDay(to) || typeof loaded !== 'boolean') return null
  const inside = compareYmd(first, from) <= 0 && compareYmd(from, to) <= 0 && compareYmd(to, last) <= 0
  return inside ? { from, to, loaded } : null
}

// 원장님 줄: 이름(1~100자 글) · 주차 칸 수 = 주차 수 · 불러오지 않은 주차는 null · 그 달 합 칸
function injDoctorOf(value: unknown, weeks: readonly InjWeekSpan[]): InjWeekMonth['doctors'][number] | null {
  const o = exactly(value, INJ_DOCTOR_KEYS)
  if (o === null || !isText(o.name, true) || !Array.isArray(o.weeks) || o.weeks.length !== weeks.length) return null
  const cells: (InjCell | null)[] = []
  for (const [i, item] of (o.weeks as unknown[]).entries()) {
    if (item === null) {
      cells.push(null)
      continue
    }
    const checked = weeks[i]!.loaded ? injCellOf(item) : null
    if (checked === null) return null
    cells.push(checked)
  }
  const total = injCellOf(o.total)
  return total === null ? null : { name: o.name, weeks: cells, total }
}

// 장(한 달): 달 모양 · from = 1일 ≤ to ≤ last = 말일 · 주차 4~6 · 원장님 0~100줄 · 병원 합 칸
function injMonthOf(value: unknown): InjWeekMonth | null {
  const o = exactly(value, INJ_MONTH_KEYS)
  if (o === null) return null
  const { month, from, to, last } = o
  if (typeof month !== 'string' || !isMonth(month) || !isDay(from) || !isDay(to) || !isDay(last)) return null
  if (from !== `${month}-01` || last !== lastDayOf(month) || compareYmd(from, to) > 0 || compareYmd(to, last) > 0) return null
  const weeks = listOf(o.weeks, INJ_MAX_WEEKS, (item) => injSpanOf(item, from, last))
  if (weeks === null || weeks.length < INJ_MIN_WEEKS) return null
  const doctors = listOf(o.doctors, MAX_DOCTORS, (item) => injDoctorOf(item, weeks))
  const total = injCellOf(o.total)
  return doctors === null || total === null || !sameOnce(doctors, total) ? null : { month, from, to, last, weeks, doctors, total }
}

function injFateOf(value: unknown): InjFate | null {
  const o = exactly(value, INJ_FATE_KEYS)
  if (o === null) return null
  const { name, cohort, same, other, none, waiting } = o
  if (typeof name !== 'string' || !isCount(cohort) || !isCount(same) || !isCount(other) || !isCount(none) || !isCount(waiting)) return null
  return cohort === same + other + none ? { name, cohort, same, other, none, waiting } : null
}

function injFeePartOf(value: unknown): InjFee['inj'] | null {
  const o = exactly(value, INJ_FEE_PART_KEYS)
  return o !== null && isCount(o.n) && isAmount(o.amount) ? { n: o.n, amount: o.amount } : null
}

function injFeeOf(value: unknown): InjFee | null {
  const o = exactly(value, INJ_FEE_KEYS)
  if (o === null || typeof o.name !== 'string') return null
  const inj = injFeePartOf(o.inj)
  const plain = injFeePartOf(o.plain)
  return inj === null || plain === null ? null : { name: o.name, inj, plain }
}

// 줄마다 이름이 겹치지 않고 모두 그 달 원장님 이름(일부 원장님만 있어도 된다)
const namedIn = (rows: readonly Named[], month: InjWeekMonth) => {
  const names = new Set(month.doctors.map((doctor) => doctor.name))
  return hasUniqueNames(rows) && rows.every((row) => names.has(row.name))
}

// 다음 달 말일(신환 따라가기 기간의 끝, treat-cohort AC-2572.2). 네 자리 해를 넘으면 null — 검사는 던지지 않는다
function nextLastDayOf(month: string): string | null {
  try {
    return monthRange(addMonths(month, 1)).to
  } catch {
    return null
  }
}

// 신환 따라가기 칸(treat-cohort AC-2571.5): 열쇠 일곱 정확(또는 일곱 + grpSpan) · 0 이상 정수 ·
// back ≤ fresh, grpFirst ≤ grpFresh ≤ fresh, grpFresh ≤ grpVisits ≤ visits, fresh ≤ visits, (back = 0) ⇔ (visits = fresh), visits − fresh ≤ span ≤ 61 × back.
// grpSpan(재 묶음 간격 합, cohort-revisit AC-2582.1)은 없으면(옛 저장본) 결과 칸에도 없다. 있으면 0 이상 정수 · grpVisits − grpFresh ≤ grpSpan ≤ span · grpSpan ≤ 61 × grpFresh.
// 첫날 묶음 신환 셋(cohort-repeat AC-2592.1)은 grpSpan이 있을 때만 셋이 함께 있거나 함께 없다(열쇠 모음 일곱 · 여덟 · 열하나). 있으면 0 이상 정수 ·
// firstBack ≤ grpFirst · firstBack ≤ back · firstBack ≤ firstRepeat ≤ grpVisits − grpFresh · (firstBack = 0) ⇔ (firstRepeat = 0) · firstBack ≤ firstGap ≤ 61 × firstBack · firstGap ≤ grpSpan.
// 값이 undefined인 선택 열쇠는 없는 것과 같다. 결과 칸에는 있던 열쇠만
function injCohortCellOf(value: unknown): InjCohortCell | null {
  const o = exactly(value, INJ_COHORT_CELL_KEYS, INJ_COHORT_OPTIONAL_KEYS)
  if (o === null) return null
  const { fresh, back, visits, grpVisits, grpFresh, grpFirst, span, grpSpan, firstBack, firstRepeat, firstGap } = o
  if (!isCount(fresh) || !isCount(back) || !isCount(visits) || !isCount(grpVisits) || !isCount(grpFresh) || !isCount(grpFirst) || !isCount(span)) return null
  if (back > fresh || grpFirst > grpFresh || grpFresh > fresh || grpFresh > grpVisits || grpVisits > visits || fresh > visits) return null
  if ((back === 0) !== (visits === fresh) || span < visits - fresh || span > INJ_COHORT_MAX_GAP * back) return null
  const firsts = [firstBack, firstRepeat, firstGap].filter((part) => part !== undefined).length
  if (grpSpan === undefined) return firsts === 0 ? { fresh, back, visits, grpVisits, grpFresh, grpFirst, span } : null
  if (!isCount(grpSpan) || grpSpan < grpVisits - grpFresh || grpSpan > span || grpSpan > INJ_COHORT_MAX_GAP * grpFresh) return null
  if (firsts === 0) return { fresh, back, visits, grpVisits, grpFresh, grpFirst, span, grpSpan }
  if (!isCount(firstBack) || !isCount(firstRepeat) || !isCount(firstGap)) return null
  if (firstBack > grpFirst || firstBack > back || firstBack > firstRepeat || firstRepeat > grpVisits - grpFresh || (firstBack === 0) !== (firstRepeat === 0)) return null
  if (firstGap < firstBack || firstGap > INJ_COHORT_MAX_GAP * firstBack || firstGap > grpSpan) return null
  return { fresh, back, visits, grpVisits, grpFresh, grpFirst, span, grpSpan, firstBack, firstRepeat, firstGap }
}

// 칸에 있는 선택 열쇠 모음(한 cohort 안 칸은 모두 같아야 한다)
const injCohortShapeOf = (cell: InjCohortCell) => INJ_COHORT_OPTIONAL_KEYS.filter((key) => cell[key] !== undefined)

// 신환 따라가기(treat-cohort AC-2572.2): 열쇠 넷 정확 · last = 그 장 달의 다음 달 말일 · month.to ≤ to ≤ last(그 달을 덜 불러왔으면 to = month.to) ·
// 원장님 0~100줄(열쇠 name·cell, 이름 겹침 없이 그 달 원장님) ·
// 줄 신환 ≤ 그 달 같은 이름 원장님 합 칸 신환(같은 이름 줄이 여럿이면 그 합) · 병원 전체 칸마다 = 줄 합 · 병원 전체 신환 ≤ 그 달 병원 합 신환.
// 줄 칸들과 병원 전체는 모두 같은 열쇠 모음이다(grpSpan cohort-revisit AC-2582.1 · 첫날 묶음 신환 셋 cohort-repeat AC-2592.1, 섞이면 null). 있는 열쇠마다 병원 전체 = 줄 합. 맞으면 새 객체
function injCohortOf(value: unknown, month: InjWeekMonth): InjCohort | null {
  const o = exactly(value, INJ_COHORT_KEYS)
  const last = nextLastDayOf(month.month)
  if (o === null || last === null || o.last !== last) return null
  const { to } = o
  if (!isDay(to) || compareYmd(to, month.to) < 0 || compareYmd(to, last) > 0) return null
  if (compareYmd(month.to, month.last) < 0 && to !== month.to) return null
  const doctors = listOf(o.doctors, MAX_DOCTORS, (item) => {
    const row = exactly(item, INJ_COHORT_DOCTOR_KEYS)
    if (row === null || typeof row.name !== 'string') return null
    const cell = injCohortCellOf(row.cell)
    return cell === null ? null : { name: row.name, cell }
  })
  const total = injCohortCellOf(o.total)
  if (doctors === null || total === null || !namedIn(doctors, month)) return null
  const monthFresh = (name: string) => sum(month.doctors.filter((doctor) => doctor.name === name).map((doctor) => doctor.total.fresh))
  if (!doctors.every(({ name, cell }) => cell.fresh <= monthFresh(name))) return null
  const shape = injCohortShapeOf(total)
  if (!doctors.every(({ cell }) => injCohortShapeOf(cell).join() === shape.join())) return null
  if (![...INJ_COHORT_CELL_KEYS, ...shape].every((key) => total[key] === sum(doctors.map(({ cell }) => cell[key] ?? 0)))) return null
  return total.fresh <= month.total.fresh ? { to, last, doctors, total } : null
}

/**
 * 주사치료 현황 저장본 몸(AC-8202.1). 열쇠 정확 · v = 1 · 묶음 이름 · 그 달 장 · 앞 달 장(null 또는 앞 달 말일까지) · 신환 행방 · 진료비(null 또는 줄).
 * cohort(신환 따라가기, treat-cohort AC-2572.1)는 선택 열쇠: 없으면(undefined 포함) 결과에도 없고, 있으면 맞을 때만 받는다. 맞으면 새 객체
 */
export function validateInjWeekSave(value: unknown): InjWeekSaveBody | null {
  const o = exactly(value, INJ_SAVE_KEYS, ['cohort'])
  if (o === null || o.v !== 1 || !isInjGroupName(o.group)) return null
  const month = injMonthOf(o.month)
  if (month === null) return null
  let previous: InjWeekMonth | null = null
  if (o.previous !== null) {
    previous = injMonthOf(o.previous)
    if (previous === null || previous.month !== addMonths(month.month, -1) || previous.to !== previous.last) return null
  }
  const fates = listOf(o.fates, MAX_DOCTORS, injFateOf)
  if (fates === null || !namedIn(fates, month)) return null
  let fees: InjFee[] | null = null
  if (o.fees !== null) {
    fees = listOf(o.fees, MAX_DOCTORS, injFeeOf)
    if (fees === null || !namedIn(fees, month)) return null
  }
  if (o.cohort === undefined) return { v: 1, group: o.group, month, previous, fates, fees }
  const cohort = injCohortOf(o.cohort, month)
  return cohort === null ? null : { v: 1, group: o.group, month, previous, fates, fees, cohort }
}

// ── 통계 통째 저장본(stats-snapshot) ──
// 저장 전(lib/storage/snapshots)과 읽은 뒤 같은 검사를 쓴다(spec stats-snapshot AC-4202.3~AC-4202.6, ADR-061).
// 몸은 Worker가 화면에 주는 값 그대로라 칸마다 정해 둔 모양·글자 검사·한도만 받는다(묶음 이름·원장님 이름·처방 코드·수·금액뿐).
// 크기는 표 검사 octet_length(body::text)와 같은 jsonbBytes로 잰다. 지금 함수는 고치지 않고 이 묶음 안에만 더한다.
// 이 묶음의 import는 여기 둔다 — 파일 앞쪽은 같은 때 만드는 rx-month-once가 고친다(같은 줄을 겹쳐 고치지 않게)
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { DateRange } from '@/types/dates'
import type { SnapshotBodies, SnapshotKey, SnapshotPart, SnapshotRow, SnapshotSpan, UisSavedCaps } from '@/types/snapshot'
import type { UisCaps } from '@/types/uisMerge'
import type {
  CompareGroup,
  DoctorLine,
  DoctorLines,
  DoctorRow,
  DoctorRxBase,
  DoctorRxView,
  DoctorsView,
  DoseRow,
  FreshRow,
  FreshWindow,
  MixRow,
  MixRowKind,
  MonthValue,
  PatientMix,
  PatientValue,
  PatientValueLine,
  PeriodValue,
  RxInterval,
  RxSplit,
  RxSplitLine,
  RxTimes,
  Split,
  StatsChecks,
  VisitHourRow,
  VisitHours,
  VisitPeak,
} from '@/types/stats'
import type { DoctorBreakdown, DoctorRates } from '@/types/sunap'
import { validateBoardTotals } from './board'
import { jsonbBytes } from './jsonbText'

/** board 칸 몸 크기 한도(바이트, spec stats-board AC-10007.1 — 표 검사 case에 board 1,048,576) */
export const SNAPSHOT_BOARD_BYTES = 1_048_576
const PART_BYTES = { bit: 131_072, split: 262_144, rx: 1_048_576, wide: 65_536, report: 32_768 }
/**
 * 칸마다 몸 크기 한도(바이트, 표 stats_snapshots 검사와 같음). board(SNAPSHOT_BOARD_BYTES)는 열거하지 않는 열쇠로 더한다 —
 * 칸 여섯 모두 이 표로 찾되, 앞 판(stats-snapshot) 다섯 칸 목록(Object.keys·시험 AC-4202.3)은 그대로 두려고
 */
export const SNAPSHOT_PART_BYTES: Readonly<Record<SnapshotPart, number>> = Object.defineProperty({ ...PART_BYTES }, 'board', {
  value: SNAPSHOT_BOARD_BYTES,
  enumerable: false,
}) as typeof PART_BYTES & { board: number }

const SNAP_ROW_KEYS = ['key', 'part', 'asOf', 'span', 'sig', 'body']
const SNAP_SPAN_KEYS = ['from', 'to', 'prevFrom', 'prevTo']
const SNAP_KEY = /^(q7d|q30d|q90d|q12m|m(0[1-9]|1[0-2])|ytd|all)$/
const SNAP_PARTS: readonly SnapshotPart[] = ['bit', 'split', 'rx', 'wide', 'report', 'board']
const SNAP_SIG = /^s[0-9a-f]{16}$/
const SNAP_FIRST_DAY = '2020-01-01' // 표 검사 as_of >= 2020-01-01
// bit 몸
const SNAP_BIT_KEYS = ['v', 'mix', 'hours', 'doctors', 'sunap', 'sunapDoctors', 'period', 'checks']
const SNAP_MIX_PAIR_KEYS = ['all', 'new']
const SNAP_MIX_KEYS = ['total', 'compared', 'age', 'insurance', 'city', 'town']
const SNAP_MIX_TOTAL_KEYS = ['people', 'visits']
const SNAP_MIX_ROW_KEYS = ['label', 'people', 'visits', 'share', 'kind', 'previous']
const SNAP_MIX_KINDS: readonly MixRowKind[] = ['row', 'rest', 'noTown', 'none']
const SNAP_REST_LABEL = /^그 밖 [1-9]\d{0,2}(?:,\d{3})*곳$/ // patientMix '그 밖 N곳'(세 자리 쉼표)
const SNAP_MAX_AGE_ROWS = 20
const SNAP_MAX_INSURANCE = 100
const SNAP_MAX_PLACES = 20 // 동네 목록마다(보통 10줄 + 그 밖·동 없는 주소·주소 없음)
const SNAP_HOURS_KEYS = ['hours', 'rows', 'unknown', 'peak']
const SNAP_HOUR_ROW_KEYS = ['weekday', 'openDays', 'cells']
const SNAP_PEAK_KEYS = ['weekday', 'hour', 'average']
const SNAP_DAY_HOURS = 24
const SNAP_DOCTOR_TABLE_KEYS = ['kind', 'rows', 'total']
const SNAP_DOCTOR_ROW_KEYS = ['label', 'patients', 'newPatients', 'visits', 'amount', 'perVisit', 'share']
const SNAP_BREAKDOWN_KEYS = ['rows', 'total']
const SNAP_RATES_ROW_KEYS = ['code', 'label', 'rates']
const SNAP_VALUE_KEYS = ['n', 'average', 'times', 'perVisit', 'lines']
const SNAP_VALUE_LINE_KEYS = ['groups', 'n', 'average']
const SNAP_MAX_VALUE_LINES = 50
const SNAP_CHECK_KEYS = ['noChart', 'duplicate', 'noFirst']
// split·rx 몸
const SNAP_SPLIT_BODY_KEYS = ['v', 'split']
const SNAP_SPLIT_KEYS = ['from', 'to', 'visits', 'patients', 'newPatients', 'returning', 'lines', 'invalidCodes']
const SNAP_SPLIT_LINE_KEYS = ['code', 'label', 'newPatients', 'returning', 'total']
const SNAP_MAX_SPLIT_LINES = 2_000
const SNAP_RX_BODY_KEYS = ['v', 'doctorRx', 'lines']
const SNAP_RX_READY_KEYS = ['kind', 'doctors', 'visits', 'bases', 'fresh', 'compare', 'dose', 'hasDose']
const SNAP_CELLS_KEYS = ['sum', 'week', 'month']
const SNAP_MONTH_CELL_KEYS = ['key', 'value']
const SNAP_MAX_MONTH_CELLS = 30
const SNAP_BASE_KEYS = ['key', 'with', 'base', 'withCounts', 'only', 'interval', 'waiting', 'times']
const SNAP_PAIR_KEYS = ['visit', 'base']
const SNAP_INTERVAL_KEYS = ['counted', 'd7', 'd14', 'd30', 'days'] as const
const SNAP_TIMES_KEYS = ['patients', 'times', 'sum']
const SNAP_TIMES_STEPS = 4 // 1·2·3·4회 이상
const SNAP_FRESH_KEYS = ['line', 'd7', 'd14', 'd30']
const SNAP_WINDOW_KEYS = ['cohort', 'within']
const SNAP_COMPARE_KEYS = ['key', 'counts', 'codes']
const SNAP_COMPARE_CODE_KEYS = ['code', 'counts']
const SNAP_DOSE_KEYS = ['line', 'n', 'q']
const SNAP_LINES_KEYS = ['fresh', 'dose']
const SNAP_LINE_KEYS = ['name', 'codes']
const SNAP_MAX_LINES = 100 // 만든 줄 종류마다
// wide·report 몸
const SNAP_WIDE_KEYS = ['v', 'dropoff', 'values']
const SNAP_MAX_VALUES = 25
const SNAP_REPORT_KEYS = ['v', 'daily', 'monthly']
const SNAP_REPORT_COUNTS = ['totalVisits', 'newPatients', 'returnPatients'] as const
const SNAP_REPORT_AMOUNTS = ['totalAmount', 'insurerAmount', 'noncoveredAmount', 'cashAmount', 'cardAmount', 'transferAmount'] as const
const SNAP_TREATMENTS = ['manual', 'eswt', 'carm', 'sono', 'cryo'] as const
const SNAP_REPORT_OK_KEYS = ['ok', 'period', ...SNAP_REPORT_COUNTS, ...SNAP_REPORT_AMOUNTS, 'treatments', 'laCodes', 'financeUnconfirmed', 'notes']
const SNAP_REPORT_FAIL_KEYS = ['ok', 'period', 'reason']
const SNAP_LA_KEYS = ['code', 'count']
const SNAP_MAX_LA_CODES = 500 // 도우미 StatsReport.cs MaxLaCodes(500번째까지 넣고 501번째에서 멈춤)
const SNAP_MAX_NOTES = 20
const SNAP_MAX_NOTE = 300

const isShare = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1
const isFiniteRatio = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isNonNegative = (value: unknown): value is number => isFiniteRatio(value) && value >= 0
const isGroupId = (value: unknown): value is string => typeof value === 'string' && GROUP_ID.test(value)
const groupIdOf = (value: unknown): string | null => (isGroupId(value) ? value : null)
const isIndexBelow = (value: unknown, size: number): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) < size

// null이면 null, 아니면 검사한 값. 검사에 걸리면 undefined(틀림)
function nullable<T>(value: unknown, of: (item: unknown) => T | null): T | null | undefined {
  if (value === null) return null
  return of(value) ?? undefined
}

// ── bit 몸 ──

// 환자 구성 한 줄. 동네(place) 목록의 row 줄은 5명 이상, rest 줄 라벨은 '그 밖 N곳'. 증감(previous)은 row 줄만 수
function snapMixRowOf(value: unknown, place: boolean): MixRow | null {
  const o = exactly(value, SNAP_MIX_ROW_KEYS)
  if (o === null) return null
  const { label, people, visits, share, kind, previous } = o
  if (!isText(label, true) || !isCount(people) || !isCount(visits) || !isShare(share)) return null
  const found = SNAP_MIX_KINDS.find((one) => one === kind)
  if (found === undefined) return null
  if (found === 'row' ? previous !== null && !isCount(previous) : previous !== null) return null
  if (place && found === 'row' && people < MIN_REGION_PATIENTS) return null
  if (place && found === 'rest' && !SNAP_REST_LABEL.test(label)) return null
  return { label, people, visits, share, kind: found, previous: previous as number | null }
}

function snapMixOf(value: unknown): PatientMix | null {
  const o = exactly(value, SNAP_MIX_KEYS)
  const total = o === null ? null : exactly(o.total, SNAP_MIX_TOTAL_KEYS)
  if (o === null || total === null || typeof o.compared !== 'boolean') return null
  const { people, visits } = total
  if (!isCount(people) || !isCount(visits)) return null
  const age = listOf(o.age, SNAP_MAX_AGE_ROWS, (item) => snapMixRowOf(item, false))
  const insurance = listOf(o.insurance, SNAP_MAX_INSURANCE, (item) => snapMixRowOf(item, false))
  const city = listOf(o.city, SNAP_MAX_PLACES, (item) => snapMixRowOf(item, true))
  const town = listOf(o.town, SNAP_MAX_PLACES, (item) => snapMixRowOf(item, true))
  if (age === null || insurance === null || city === null || town === null) return null
  return { total: { people, visits }, compared: o.compared, age, insurance, city, town }
}

function snapHourRowOf(value: unknown, cells: number): VisitHourRow | null {
  const o = exactly(value, SNAP_HOUR_ROW_KEYS)
  if (o === null) return null
  const { weekday, openDays } = o
  if (!isCount(weekday) || weekday < 1 || weekday > WEEK_DAYS || !isCount(openDays)) return null
  const counts = countsOfLength(o.cells, cells)
  return counts === null ? null : { weekday, openDays, cells: counts }
}

function snapPeakOf(value: unknown): VisitPeak | null {
  const o = exactly(value, SNAP_PEAK_KEYS)
  if (o === null) return null
  const { weekday, hour, average } = o
  if (!isCount(weekday) || weekday < 1 || weekday > WEEK_DAYS || !isCount(hour) || hour >= SNAP_DAY_HOURS || !isNonNegative(average)) return null
  return { weekday, hour, average }
}

// 시간대별 접수: 시(0~23 오름) · 요일 줄(1~7 겹치지 않음, 칸 수 = 시 수) · 시각 모름 · 가장 붐빈 칸(null 가능)
function snapHoursOf(value: unknown): VisitHours | null {
  const o = exactly(value, SNAP_HOURS_KEYS)
  if (o === null || !isCount(o.unknown)) return null
  const hours = listOf(o.hours, SNAP_DAY_HOURS, (item) => (isCount(item) && item < SNAP_DAY_HOURS ? item : null))
  if (hours === null || hours.some((hour, i) => i > 0 && hour <= hours[i - 1]!)) return null
  const rows = listOf(o.rows, WEEK_DAYS, (item) => snapHourRowOf(item, hours.length))
  if (rows === null || new Set(rows.map((row) => row.weekday)).size !== rows.length) return null
  const peak = nullable(o.peak, snapPeakOf)
  return peak === undefined ? null : { hours, rows, unknown: o.unknown, peak }
}

// 원장님별 한 줄: 이름 · 수 · 금액(원 정수, 음수 가능) · 건당 진료비(정수 또는 null) · 비중(유한 수 또는 null — 환불로 1을 넘을 수 있다)
function snapDoctorRowOf(value: unknown): DoctorRow | null {
  const o = exactly(value, SNAP_DOCTOR_ROW_KEYS)
  if (o === null) return null
  const { label, patients, newPatients, visits, amount, perVisit, share } = o
  if (!isText(label, true) || !isCount(patients) || !isCount(newPatients) || !isCount(visits) || !isAmount(amount)) return null
  if ((perVisit !== null && !isAmount(perVisit)) || (share !== null && !isFiniteRatio(share))) return null
  return { label, patients, newPatients, visits, amount, perVisit, share }
}

function snapDoctorsOf(value: unknown): DoctorsView | null {
  if (exactly(value, ['kind'])?.kind === 'single') return { kind: 'single' }
  const o = exactly(value, SNAP_DOCTOR_TABLE_KEYS)
  if (o === null || o.kind !== 'table') return null
  const rows = listOf(o.rows, MAX_DOCTORS, snapDoctorRowOf)
  const total = snapDoctorRowOf(o.total)
  return rows === null || total === null ? null : { kind: 'table', rows, total }
}

function snapRatesRowOf(value: unknown): DoctorRates | null {
  const o = exactly(value, SNAP_RATES_ROW_KEYS)
  if (o === null) return null
  const { code, label } = o
  const rates = sunapOf(o.rates)
  if ((code !== null && !isCode(code)) || !isText(label, true) || rates === null) return null
  return { code, label, rates }
}

// 원장님별 Block 전환: 원장님 코드(null = 미지정)·이름·아홉 칸 줄과 합계 아홉 칸
function snapBreakdownOf(value: unknown): DoctorBreakdown | null {
  const o = exactly(value, SNAP_BREAKDOWN_KEYS)
  if (o === null) return null
  const rows = listOf(o.rows, MAX_DOCTORS, snapRatesRowOf)
  const total = sunapOf(o.total)
  return rows === null || total === null ? null : { rows, total }
}

// 받은 치료 줄: 묶음 열쇠 목록(null = 그 밖) · 인원 1명 이상(5명 미만도) · 1명당 금액(음수 가능)
function snapValueLineOf(value: unknown): PatientValueLine | null {
  const o = exactly(value, SNAP_VALUE_LINE_KEYS)
  if (o === null) return null
  const { n, average } = o
  const groups = nullable(o.groups, (item) => listOf(item, MAX_GROUPS, groupIdOf))
  if (groups === undefined || !isCount(n) || n < 1 || !isAmount(average)) return null
  return { groups, n, average }
}

// 신환 1명당 숫자: 대상 수 · 1명당·한 번 올 때 금액(음수 가능) · 내원 횟수(0 이상 유한 수) · 줄(50까지, 대상 0이면 없음)
function snapValueOf(o: Fields): PatientValue | null {
  const { n, average, times, perVisit } = o
  if (!isCount(n) || !isAmount(average) || !isAmount(perVisit) || !isNonNegative(times)) return null
  const lines = listOf(o.lines, SNAP_MAX_VALUE_LINES, snapValueLineOf)
  return lines === null || (n === 0 && lines.length > 0) ? null : { n, average, times, perVisit, lines }
}

function snapPeriodValueOf(value: unknown): PeriodValue | null {
  const o = exactly(value, ['from', 'to', ...SNAP_VALUE_KEYS])
  if (o === null) return null
  const { from, to } = o
  if (!isDay(from) || !isDay(to) || compareYmd(from, to) > 0) return null
  const base = snapValueOf(o)
  return base === null ? null : { ...base, from, to }
}

// 달마다 신환 1명당 한 줄: 달 · 센 끝 날(그 달 안)
function snapMonthValueOf(value: unknown): MonthValue | null {
  const o = exactly(value, ['month', 'to', ...SNAP_VALUE_KEYS])
  if (o === null) return null
  const { month, to } = o
  if (typeof month !== 'string' || !isMonth(month) || !isDay(to)) return null
  const last = lastDayOf(month)
  if (last === null || compareYmd(to, `${month}-01`) < 0 || compareYmd(to, last) > 0) return null
  const base = snapValueOf(o)
  return base === null ? null : { ...base, month, to }
}

function snapChecksOf(value: unknown): StatsChecks | null {
  const o = exactly(value, SNAP_CHECK_KEYS)
  if (o === null) return null
  const { noChart, duplicate, noFirst } = o
  return isCount(noChart) && isCount(duplicate) && isCount(noFirst) ? { noChart, duplicate, noFirst } : null
}

function snapBitOf(value: unknown): SnapshotBodies['bit'] | null {
  const o = exactly(value, SNAP_BIT_KEYS)
  if (o === null || o.v !== 1) return null
  const pair = exactly(o.mix, SNAP_MIX_PAIR_KEYS)
  const all = pair === null ? null : snapMixOf(pair.all)
  const fresh = pair === null ? null : snapMixOf(pair.new)
  const hours = snapHoursOf(o.hours)
  const doctors = snapDoctorsOf(o.doctors)
  const checks = snapChecksOf(o.checks)
  if (all === null || fresh === null || hours === null || doctors === null || checks === null) return null
  const sunap = nullable(o.sunap, sunapOf)
  // 원장님별 Block 전환은 Block 전환이 있을 때만 있다
  const sunapDoctors = nullable(o.sunapDoctors, (item) => (sunap === null ? null : snapBreakdownOf(item)))
  const period = nullable(o.period, snapPeriodValueOf)
  if (sunap === undefined || sunapDoctors === undefined || period === undefined) return null
  return { v: 1, mix: { all, new: fresh }, hours, doctors, sunap, sunapDoctors, period, checks }
}

// ── split·rx 몸 ──

function snapSplitLineOf(value: unknown): RxSplitLine | null {
  const o = exactly(value, SNAP_SPLIT_LINE_KEYS)
  if (o === null) return null
  const { code, label, newPatients, returning, total } = o
  if (!isCode(code) || !isText(label) || !isCount(newPatients) || !isCount(returning) || !isCount(total)) return null
  return { code, label, newPatients, returning, total }
}

// 처방별 신환·재진: 기간 = 줄 span의 from·to, 수, 처방 줄(2,000까지)
function snapSplitOf(value: unknown, span: SnapshotSpan): RxSplit | null {
  const o = exactly(value, SNAP_SPLIT_KEYS)
  if (o === null || o.from !== span.from || o.to !== span.to) return null
  const { visits, patients, newPatients, returning, invalidCodes } = o
  if (!isCount(visits) || !isCount(patients) || !isCount(newPatients) || !isCount(returning) || !isCount(invalidCodes)) return null
  const lines = listOf(o.lines, SNAP_MAX_SPLIT_LINES, snapSplitLineOf)
  return lines === null ? null : { from: span.from, to: span.to, visits, patients, newPatients, returning, lines, invalidCodes }
}

function snapSplitBodyOf(value: unknown, span: SnapshotSpan): SnapshotBodies['split'] | null {
  const o = exactly(value, SNAP_SPLIT_BODY_KEYS)
  if (o === null || o.v !== 1) return null
  const split = nullable(o.split, (item) => snapSplitOf(item, span))
  return split === undefined ? null : { v: 1, split }
}

// 원장님마다 한 칸(수)
const snapPerOf =
  (size: number) =>
  (value: unknown): number[] | null =>
    countsOfLength(value, size)

// 총투여량 양 칸: 원장님마다 0 이상 유한 수 또는 null
const snapDoseCellOf =
  (size: number) =>
  (value: unknown): (number | null)[] | null =>
    Array.isArray(value) && value.length === size && value.every((q: unknown) => q === null || isNonNegative(q)) ? [...(value as (number | null)[])] : null

// 칸 셋: 기간 합 · 요일 일곱 · 달마다(열쇠 YYYY-MM, 30칸까지)
function snapCellsOf<T>(value: unknown, cell: (item: unknown) => T | null): Split<T> | null {
  const o = exactly(value, SNAP_CELLS_KEYS)
  if (o === null || !Array.isArray(o.week) || o.week.length !== WEEK_DAYS) return null
  const sum = cell(o.sum)
  const week = listOf(o.week, WEEK_DAYS, cell)
  const month = listOf(o.month, SNAP_MAX_MONTH_CELLS, (item) => {
    const m = exactly(item, SNAP_MONTH_CELL_KEYS)
    if (m === null || typeof m.key !== 'string' || !isMonth(m.key)) return null
    const checked = cell(m.value)
    return checked === null ? null : { key: m.key, value: checked }
  })
  return sum === null || week === null || month === null ? null : { sum, week, month }
}

function snapIntervalOf(size: number) {
  return (value: unknown): RxInterval | null => {
    const o = exactly(value, SNAP_INTERVAL_KEYS)
    if (o === null) return null
    const [counted, d7, d14, d30, days] = SNAP_INTERVAL_KEYS.map((key) => countsOfLength(o[key], size))
    return counted && d7 && d14 && d30 && days ? { counted, d7, d14, d30, days } : null
  }
}

function snapTimesOf(value: unknown, size: number): RxTimes | null {
  const o = exactly(value, SNAP_TIMES_KEYS)
  if (o === null || !Array.isArray(o.times) || o.times.length !== SNAP_TIMES_STEPS) return null
  const patients = countsOfLength(o.patients, size)
  const sum = countsOfLength(o.sum, size)
  const steps = listOf(o.times, SNAP_TIMES_STEPS, snapPerOf(size))
  if (patients === null || sum === null || steps === null) return null
  return { patients, times: [steps[0]!, steps[1]!, steps[2]!, steps[3]!], sum }
}

// 둘(visit·base) 묶음
function snapPairOf<T>(value: unknown, of: (item: unknown) => T | null): { visit: T; base: T } | null {
  const o = exactly(value, SNAP_PAIR_KEYS)
  const visit = o === null ? null : of(o.visit)
  const base = o === null ? null : of(o.base)
  return visit === null || base === null ? null : { visit, base }
}

function snapBaseOf(value: unknown, size: number): DoctorRxBase | null {
  const o = exactly(value, SNAP_BASE_KEYS)
  if (o === null || !isGroupId(o.key) || !isCount(o.waiting)) return null
  const per = snapPerOf(size)
  const withKeys = listOf(o.with, MAX_GROUPS, groupIdOf)
  const base = snapCellsOf(o.base, per)
  const withCounts = listOf(o.withCounts, MAX_GROUPS, (item) => snapCellsOf(item, per))
  const only = snapCellsOf(o.only, per)
  const interval = snapPairOf(o.interval, (item) => snapCellsOf(item, snapIntervalOf(size)))
  const times = snapPairOf(o.times, (item) => snapTimesOf(item, size))
  if (withKeys === null || base === null || withCounts === null || only === null || interval === null || times === null) return null
  if (withCounts.length !== withKeys.length) return null
  return { key: o.key, with: withKeys, base, withCounts, only, interval, waiting: o.waiting, times }
}

function snapWindowOf(value: unknown, size: number): FreshWindow | null {
  const o = exactly(value, SNAP_WINDOW_KEYS)
  const cohort = o === null ? null : snapCellsOf(o.cohort, snapPerOf(size))
  const within = o === null ? null : snapCellsOf(o.within, snapPerOf(size))
  return cohort === null || within === null ? null : { cohort, within }
}

// 신환 재방문 줄: line null = 모든 신환, 숫자 = 만든 신환 줄 차례(그 수보다 작음)
function snapFreshOf(value: unknown, size: number, freshLines: number): FreshRow | null {
  const o = exactly(value, SNAP_FRESH_KEYS)
  if (o === null || (o.line !== null && !isIndexBelow(o.line, freshLines))) return null
  const d7 = snapWindowOf(o.d7, size)
  const d14 = snapWindowOf(o.d14, size)
  const d30 = snapWindowOf(o.d30, size)
  return d7 === null || d14 === null || d30 === null ? null : { line: o.line, d7, d14, d30 }
}

function snapCompareOf(value: unknown, size: number): CompareGroup | null {
  const o = exactly(value, SNAP_COMPARE_KEYS)
  if (o === null || !isGroupId(o.key)) return null
  const counts = snapCellsOf(o.counts, snapPerOf(size))
  const codes = listOf(o.codes, MAX_RX, (item) => {
    const c = exactly(item, SNAP_COMPARE_CODE_KEYS)
    const tally = c === null ? null : countsOfLength(c.counts, size)
    return c === null || tally === null || !isCode(c.code) ? null : { code: c.code, counts: tally }
  })
  return counts === null || codes === null ? null : { key: o.key, counts, codes }
}

// 총투여량 줄: line = 만든 양 줄 차례(그 수보다 작음) · 건 · 양(0 이상 유한 수 또는 null)
function snapDoseOf(value: unknown, size: number, doseLines: number): DoseRow | null {
  const o = exactly(value, SNAP_DOSE_KEYS)
  if (o === null || !isIndexBelow(o.line, doseLines)) return null
  const n = snapCellsOf(o.n, snapPerOf(size))
  const q = snapCellsOf(o.q, snapDoseCellOf(size))
  return n === null || q === null ? null : { line: o.line, n, q }
}

// 원장님별 진료: one 또는 ready(원장님 이름 목록, 모든 칸 길이 = 원장님 수)
function snapDoctorRxOf(value: unknown, lines: DoctorLines): DoctorRxView | null {
  if (exactly(value, ['kind'])?.kind === 'one') return { kind: 'one' }
  const o = exactly(value, SNAP_RX_READY_KEYS)
  if (o === null || o.kind !== 'ready' || typeof o.hasDose !== 'boolean') return null
  const doctors = listOf(o.doctors, MAX_DOCTORS, (item) => (isText(item, true) ? item : null))
  if (doctors === null) return null
  const size = doctors.length
  const visits = snapCellsOf(o.visits, snapPerOf(size))
  const bases = listOf(o.bases, MAX_GROUPS, (item) => snapBaseOf(item, size))
  const fresh = listOf(o.fresh, MAX_GROUPS, (item) => snapFreshOf(item, size, lines.fresh.length))
  const compare = listOf(o.compare, MAX_GROUPS, (item) => snapCompareOf(item, size))
  const dose = listOf(o.dose, MAX_GROUPS, (item) => snapDoseOf(item, size, lines.dose.length))
  if (visits === null || bases === null || fresh === null || compare === null || dose === null) return null
  return { kind: 'ready', doctors, visits, bases, fresh, compare, dose, hasDose: o.hasDose }
}

// 그때 실은 만든 줄: 이름·코드만(validateDoctorLine과 같은 검사, 코드는 대문자·겹침 뺌)
function snapLineOf(value: unknown, kind: 'fresh' | 'dose'): DoctorLine | null {
  const o = exactly(value, SNAP_LINE_KEYS)
  const line = o === null ? null : validateDoctorLine({ kind, name: o.name, codes: o.codes })
  return line === null ? null : { name: line.name, codes: line.codes }
}

function snapLinesOf(value: unknown): DoctorLines | null {
  const o = exactly(value, SNAP_LINES_KEYS)
  if (o === null) return null
  const fresh = listOf(o.fresh, SNAP_MAX_LINES, (item) => snapLineOf(item, 'fresh'))
  const dose = listOf(o.dose, SNAP_MAX_LINES, (item) => snapLineOf(item, 'dose'))
  return fresh === null || dose === null ? null : { fresh, dose }
}

function snapRxBodyOf(value: unknown): SnapshotBodies['rx'] | null {
  const o = exactly(value, SNAP_RX_BODY_KEYS)
  if (o === null || o.v !== 1) return null
  const lines = snapLinesOf(o.lines)
  const doctorRx = lines === null ? null : snapDoctorRxOf(o.doctorRx, lines)
  return lines === null || doctorRx === null ? null : { v: 1, doctorRx, lines }
}

// ── wide·report 몸 ──

function snapWideOf(value: unknown): SnapshotBodies['wide'] | null {
  const o = exactly(value, SNAP_WIDE_KEYS)
  if (o === null || o.v !== 1) return null
  // 몇 번까지 받나: 같은 묶음 한 번
  const dropoff = nullable(o.dropoff, (item) => {
    const lines = listOf(item, MAX_GROUPS, dropoffLineOf)
    return lines !== null && new Set(lines.map((line) => line.group)).size === lines.length ? lines : null
  })
  // 달마다 신환 1명당: 달 오름(겹침 없음) · 25달까지
  const values = nullable(o.values, (item) => {
    const months = listOf(item, SNAP_MAX_VALUES, snapMonthValueOf)
    return months !== null && months.every((one, i) => i === 0 || compareYmd(months[i - 1]!.month, one.month) < 0) ? months : null
  })
  return dropoff === undefined || values === undefined ? null : { v: 1, dropoff, values }
}

// 보고 글(notes·사유): 300자까지 · 제어 글자 없음 · 개인정보 모양 아님. 도우미 notes는 100자가 넘는 글이 있어 isText를 쓰지 않는다
function isSnapReportText(value: unknown): value is string {
  return typeof value === 'string' && [...value].length <= SNAP_MAX_NOTE && !CONTROL.test(value) && !hasPrivateShape(value)
}

function snapLaCodeOf(value: unknown): { code: string; count: number } | null {
  const o = exactly(value, SNAP_LA_KEYS)
  return o !== null && isCode(o.code) && isCount(o.count) ? { code: o.code, count: o.count } : null
}

// 보고 한 벌: ok:true(수 · 금액 · 치료 다섯 칸 · LA 코드 · 금액 확인 표시 · 안내 글) 또는 ok:false(period·reason). period는 정해 둔 값
function snapReportSetOf(value: unknown, period: string): ClinicReportNumbers | null {
  const failed = exactly(value, SNAP_REPORT_FAIL_KEYS)
  if (failed !== null) return failed.ok === false && failed.period === period && isSnapReportText(failed.reason) ? { ok: false, period, reason: failed.reason } : null
  const o = exactly(value, SNAP_REPORT_OK_KEYS, ['financeUnconfirmedReason'])
  if (o === null || o.ok !== true || o.period !== period || typeof o.financeUnconfirmed !== 'boolean') return null
  if (!SNAP_REPORT_COUNTS.every((key) => isCount(o[key])) || !SNAP_REPORT_AMOUNTS.every((key) => isAmount(o[key]))) return null
  const treatments = exactly(o.treatments, SNAP_TREATMENTS)
  if (treatments === null || !SNAP_TREATMENTS.every((key) => isCount(treatments[key]))) return null
  const laCodes = listOf(o.laCodes, SNAP_MAX_LA_CODES, snapLaCodeOf)
  const notes = listOf(o.notes, SNAP_MAX_NOTES, (item) => (isSnapReportText(item) ? item : null))
  const reason = o.financeUnconfirmedReason
  if (laCodes === null || notes === null || (reason !== undefined && !isSnapReportText(reason))) return null
  const numbers = Object.fromEntries([...SNAP_REPORT_COUNTS, ...SNAP_REPORT_AMOUNTS].map((key) => [key, o[key] as number])) as Record<
    (typeof SNAP_REPORT_COUNTS)[number] | (typeof SNAP_REPORT_AMOUNTS)[number],
    number
  >
  const counts = Object.fromEntries(SNAP_TREATMENTS.map((key) => [key, treatments[key] as number])) as Record<(typeof SNAP_TREATMENTS)[number], number>
  return {
    ok: true,
    period,
    ...numbers,
    treatments: counts,
    laCodes,
    financeUnconfirmed: o.financeUnconfirmed,
    ...(reason === undefined ? {} : { financeUnconfirmedReason: reason }),
    notes,
  }
}

// 보고 숫자: 일일 한 벌(period = asOf) · 월말 두 벌(asOf가 든 달, 그 앞 달)
function snapReportOf(value: unknown, asOf: string): SnapshotBodies['report'] | null {
  const o = exactly(value, SNAP_REPORT_KEYS)
  if (o === null || o.v !== 1 || !Array.isArray(o.daily) || o.daily.length !== 1 || !Array.isArray(o.monthly) || o.monthly.length !== 2) return null
  const month = asOf.slice(0, 7)
  const daily = snapReportSetOf(o.daily[0], asOf)
  const current = snapReportSetOf(o.monthly[0], month)
  const previous = snapReportSetOf(o.monthly[1], addMonths(month, -1))
  return daily === null || current === null || previous === null ? null : { v: 1, daily: [daily], monthly: [current, previous] }
}

// ── 줄 ──

// 센 기간: from ≤ to ≤ asOf, 견줄 기간은 둘 다 null(all만)이거나 둘 다 날짜(prevFrom ≤ prevTo, all 아닌 열쇠만), m 열쇠는 from이 그 번호 달 1일,
// ytd는 from이 그해 1월 1일이고 to가 같은 해(spec stats-board AC-10007.1)
function snapSpanOf(value: unknown, key: SnapshotKey, asOf: string): SnapshotSpan | null {
  const o = exactly(value, SNAP_SPAN_KEYS)
  if (o === null) return null
  const { from, to, prevFrom, prevTo } = o
  if (!isDay(from) || !isDay(to) || compareYmd(from, to) > 0 || compareYmd(to, asOf) > 0) return null
  if (key === 'all') return prevFrom === null && prevTo === null ? { from, to, prevFrom: null, prevTo: null } : null
  if (!isDay(prevFrom) || !isDay(prevTo) || compareYmd(prevFrom, prevTo) > 0) return null
  if (key.startsWith('m') && (from.slice(5, 7) !== key.slice(1) || from.slice(8) !== '01')) return null
  if (key === 'ytd' && (from.slice(5) !== '01-01' || to.slice(0, 4) !== from.slice(0, 4))) return null
  return { from, to, prevFrom, prevTo }
}

// 의사랑 저장본의 할 수 있는 것 표(spec uis-helper AC-18110.2): 의사랑에 없는 넷은 늘 false, 글 칸은 짧고 연락처 모양이 아니어야 한다.
// 모자란 날 수 · 다음 예약 첫 날(REQ-18119)은 자료 불러오기로 받은 것이 있을 때만 있다 — 앞서 저장한 줄에는 없다
const UIS_NEVER = ['time', 'dx', 'stay', 'receivable'] as const
const UIS_FLAGS = ['dose', 'nextRsv', 'pay', 'rxAmount'] as const
const UIS_CAPS_KEYS = [...UIS_NEVER, ...UIS_FLAGS, 'payNote', 'rxMonths']
const UIS_GAPS = ['doseGap', 'rsvGap', 'f90Gap'] as const
const UIS_MONTH = /^([1-9]|1[0-2])월$/
const UIS_MISSES_MAX = 20
function uisCapsOfSaved(value: unknown): UisCaps | null {
  const o = exactly(value, UIS_CAPS_KEYS, [...UIS_GAPS, 'nextFrom'])
  if (o === null || UIS_NEVER.some((key) => o[key] !== false) || UIS_FLAGS.some((key) => typeof o[key] !== 'boolean')) return null
  if (UIS_GAPS.some((key) => Object.hasOwn(o, key) && !isCount(o[key])) || (Object.hasOwn(o, 'nextFrom') && !isDay(o.nextFrom))) return null
  if (!isShortText(o.payNote, false) || hasContact(o.payNote)) return null
  if (!Array.isArray(o.rxMonths) || o.rxMonths.length > 12 || !o.rxMonths.every((one) => typeof one === 'string' && UIS_MONTH.test(one))) return null
  const { dose, nextRsv, pay, rxAmount } = o as Pick<UisCaps, (typeof UIS_FLAGS)[number]>
  const extra = Object.fromEntries([...UIS_GAPS, 'nextFrom'].flatMap((key) => (Object.hasOwn(o, key) ? [[key, o[key]]] : []))) as Partial<UisCaps>
  return { time: false, dx: false, dose, stay: false, receivable: false, nextRsv, pay, rxAmount, payNote: o.payNote, rxMonths: [...(o.rxMonths as string[])], ...extra }
}
function uisSavedOf(value: unknown): UisSavedCaps | null {
  const o = exactly(value, ['caps', 'asOf', 'misses'])
  const caps = o === null ? null : uisCapsOfSaved(o.caps)
  if (o === null || caps === null || !isDay(o.asOf)) return null
  if (!Array.isArray(o.misses) || o.misses.length > UIS_MISSES_MAX || !o.misses.every((one) => isShortText(one, true) && !hasContact(one))) return null
  return { caps, asOf: o.asOf, misses: [...(o.misses as string[])] }
}

// board 몸: { v: 1, totals }와 의사랑 저장본에만 있는 uis뿐, totals는 lib/payload/board validateBoardTotals(공통 검사 + 탭마다 모양)를 지난 것의 새 사본
function snapBoardOf(value: unknown): SnapshotBodies['board'] | null {
  const o = exactly(value, ['v', 'totals'], ['uis'])
  if (o === null || o.v !== 1) return null
  const totals = validateBoardTotals(o.totals)
  const uis = o.uis === undefined ? undefined : uisSavedOf(o.uis)
  if (totals === null || uis === null) return null
  return { v: 1, totals: structuredClone(totals), ...(uis === undefined ? {} : { uis }) }
}

function snapBodyOf(part: SnapshotPart, value: unknown, span: SnapshotSpan, asOf: string): SnapshotBodies[SnapshotPart] | null {
  if (part === 'bit') return snapBitOf(value)
  if (part === 'split') return snapSplitBodyOf(value, span)
  if (part === 'rx') return snapRxBodyOf(value)
  if (part === 'wide') return snapWideOf(value)
  if (part === 'board') return snapBoardOf(value)
  return snapReportOf(value, asOf)
}

/**
 * 통째 저장본 한 줄(AC-4202.3, board 칸·ytd 열쇠 stats-board AC-10007.1·AC-10007.2). 여섯 열쇠(key·part·asOf·span·sig·body)만 · 기간 열쇠와 칸 짝(all ↔ wide·report) · asOf 날짜 ·
 * span · sig 모양 · body v 1과 칸마다 모양 · 칸마다 크기 한도(jsonbBytes). 하나라도 틀리면 null, 맞으면 정해 둔 열쇠만 남긴 새 값
 */
export function validateSnapshotRow(value: unknown): SnapshotRow | null {
  const o = exactly(value, SNAP_ROW_KEYS)
  if (o === null) return null
  const { key, asOf, sig } = o
  const part = SNAP_PARTS.find((one) => one === o.part)
  if (typeof key !== 'string' || !SNAP_KEY.test(key) || part === undefined) return null
  if ((key === 'all') !== (part === 'wide' || part === 'report')) return null
  if (!isDay(asOf) || compareYmd(asOf, SNAP_FIRST_DAY) < 0 || typeof sig !== 'string' || !SNAP_SIG.test(sig)) return null
  const span = snapSpanOf(o.span, key as SnapshotKey, asOf)
  const body = span === null ? null : snapBodyOf(part, o.body, span, asOf)
  if (span === null || body === null || jsonbBytes(body) > SNAPSHOT_PART_BYTES[part]) return null
  return { key: key as SnapshotKey, part, asOf, span, sig, body } as SnapshotRow
}

/** 고른 기간 저장본 한 줄(표 uis_spans, spec uis-helper AC-18110.1 · .2) */
export type UisSpanPart = 'bit' | 'split' | 'rx' | 'board'
export type UisSpanRow = { [P in UisSpanPart]: { span: DateRange; part: P; asOf: string; sig: string; body: SnapshotBodies[P] } }[UisSpanPart]
const UIS_SPAN_PARTS: readonly UisSpanPart[] = ['bit', 'split', 'rx', 'board']

/** 다섯 열쇠(span·part·asOf·sig·body)만 · 2020-01-01부터의 앞뒤 맞는 기간 · 나머지는 통째 저장본 한 줄과 같은 검사. 틀리면 null */
export function validateUisSpanRow(value: unknown): UisSpanRow | null {
  const o = exactly(value, ['span', 'part', 'asOf', 'sig', 'body'])
  const span = o === null ? null : exactly(o.span, ['from', 'to'])
  const part = UIS_SPAN_PARTS.find((one) => one === o?.part)
  if (o === null || span === null || part === undefined) return null
  const { from, to } = span
  const { asOf, sig } = o
  if (!isDay(from) || !isDay(to) || compareYmd(from, SNAP_FIRST_DAY) < 0 || compareYmd(from, to) > 0) return null
  if (!isDay(asOf) || compareYmd(asOf, SNAP_FIRST_DAY) < 0 || typeof sig !== 'string' || !SNAP_SIG.test(sig)) return null
  const body = snapBodyOf(part, o.body, { from, to, prevFrom: null, prevTo: null }, asOf)
  if (body === null || jsonbBytes(body) > SNAPSHOT_PART_BYTES[part]) return null
  return { span: { from, to }, part, asOf, sig, body } as UisSpanRow
}
