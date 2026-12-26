import { aggregate } from '@/lib/analytics/aggregate'
import { buildSummary } from '@/lib/analytics/compare'
import { addDays, addMonths, compareYmd, monthRange } from '@/lib/analytics/dates'
import {
  ANY_CODE,
  formatRxVisitSplit,
  rxVisitHeadline,
  rxVisitSplit,
  rxVisitSplitDays,
  type RxSplitDayTotals,
  type RxSplitTotals,
} from '@/lib/analytics/rxVisitSplit'
import { nameFinder, oneSpelling } from '@/lib/analytics/board/patients'
import { countCourse } from '@/lib/analytics/course/count'
import { doctorRx } from '@/lib/analytics/doctorRx'
import { doctorStats } from '@/lib/analytics/doctorStats'
import { dropoff } from '@/lib/analytics/dropoff'
import { createYearBook, type YearBook } from '@/lib/analytics/freshYear/count'
import { yearParts } from '@/lib/analytics/freshYear/span'
import { injWeekMonth, injWeekMonths } from '@/lib/analytics/injWeek'
import { injWeekMore } from '@/lib/analytics/injWeekMore'
import { onceDoctorOf } from '@/lib/analytics/onceDoctor'
import { patientMix } from '@/lib/analytics/patientMix'
import { monthValues, periodValue, type ValuePay } from '@/lib/analytics/patientValue'
import { sunapDoctors, sunapRates } from '@/lib/analytics/sunapRates'
import type { UisRsv, UisRsvView } from '@/lib/analytics/uisRsv'
import { visitHours } from '@/lib/analytics/visitHours'
import { createPatientIds } from '@/lib/parsers/bit'
import { emptyUisStore, type UisStore } from '@/lib/parsers/uisarang/merge/store'
import { fillGroupCounts } from '@/lib/payload/groupCounts'
import { dropoffByMonth, sunapByDay, withDaySunap, withMonthDropoff } from '@/lib/payload/statSums'
import { toDayPayloads } from '@/lib/payload/toDayPayloads'
import { toMonthPayload } from '@/lib/payload/toMonthPayload'
import { toMonthSections } from '@/lib/payload/toMonthSections'
import type { PatientDay, RxGroupDef } from '@/types/analysis'
import type { AnalysisResult } from '@/types/analyze'
import type { ConsumptionRow } from '@/types/consumption'
import type { DateRange } from '@/types/dates'
import type { YearAsk, YearTotals } from '@/types/freshYear'
import type { InjWeekPage, InjWeekView, StatsInjWeekRequest } from '@/types/injWeek'
import type { MonthOnceAsk } from '@/types/monthOnce'
import type {
  BitSectionsView,
  DoctorLines,
  DoseLine,
  DropoffLine,
  MonthValue,
  RxSplitLine,
  RxSplitView,
  StatsBoardRequest,
  StatsChecks,
  StatsLoaded,
  StatsLoadRequest,
  StatsSectionsRequest,
  StatsSplitRequest,
  StatsSunapGroups,
  StatsWorkerMessage,
} from '@/types/stats'
import type { DoctorBreakdown } from '@/types/sunap'
import type { StatsUisHapbonRequest, StatsUisMergeRequest, StatsUisSettleRequest, StatsUisStoreRequest } from '@/types/uisMerge'
import { createDoor, DoorError, type Door, type DoorPort } from '../uispull/door'
import { createAssembler, StatsDataError } from './assemble'
import { boardJob } from './board'
import {
  dashed,
  isRecord,
  parseStatsRows,
  toConsumptionRows,
  toDoseLines,
  toFirstVisits,
  toPatientDays,
  toPatientPays,
  toStatsExtra,
  toVisitRows,
  type StatsExtra,
  type StatsRowsData,
  type StatsSummary,
  type VisitRow,
} from './helperData'
import { bitIn, isInside, runOf, runsOf } from './held'
import { uisHapbonJob, uisMergeJob, uisReadsJob, type UisMergeOutcome } from './uisMerge'
import { readUisStore } from './uisStore'

// 통계 Worker의 일 [환자 자료 구역]. 시험은 이 함수들을 바로 부른다(stats.worker.ts는 포트와 잇기만 한다).
// 화면에는 StatsLoaded(숫자·처방코드·처방 이름·날짜)만 가고, 진료 줄은 memory로 Worker 안에만 남는다. 접수 줄은 세는 데만 쓰고 남기지 않는다.
// v3 답의 접수 줄·사람 표·원장님 표는 bit로 Worker 안에만 남고(저장·서버로 안 감), 화면에는 세 칸 보기(묶음 이름과 수)만 간다

// 처방별 신환·재진(split 일)이 쓰는 값. Worker 밖으로 나가지 않는다. 다음 load가 덮어쓴다(keep: false인 load는 덮지 않는다)
export type StatsMemory = {
  range: { from: string; to: string }
  rows: VisitRow[]
  summary: StatsSummary // 불러온 범위 전체의 도우미 합계. 머리 글은 이것이 아니라 days의 합이다
  days: { date: string; visits: number; patients: number; newPatients: number }[]
  names: ReadonlyMap<string, string>
  /** 아는 날 덩어리(자료 불러오기로 받은 의사랑, held.ts). 없으면 range 하나 */
  held?: readonly DateRange[]
}

// 비트 전용 세 칸(sections 일)이 쓰는 값. Worker 밖으로 나가지 않고 저장하지 않는다. 다음 load가 memory와 함께 덮어쓴다.
// v = 답의 판(4·5면 날 숫자에 90일초진 first90이 있다, spec first90. 5면 신환은 비트 신환 표시 날이다, spec new-mark),
// extra = v3~v5 접수 줄·사람 표·원장님 표·날·원장님 금액(v2 답이면 null),
// first = 환자 → 첫 내원일(v5면 가장 이른 신환 날, v2면 비어 있다).
// patientDays·consumption = 통계 '예약·전환' Block 전환(spec sunap-ilji AC-4906.3)이 세는 접수 줄(환자·날)과 진료 줄. aggregate에 넣은 것과 같은 배열이다.
// groups = 이 load가 실은 묶음 정의(열쇠·코드만). 몇 번까지 받나(stats-insights AC-6103.1)가 메모리 전체를 이것으로 센다.
// pays = 도우미 0.11.0의 v5 답·v6 답의 환자·날 금액(stats-insights AC-6106.2, 금액 줄이 없는 답이면 null). 신환 1명당 매출(그 달 신환, bit-total AC-6911.1)·
// 원장님별 매출(접수 원장님, stats-board AC-10009.2)·주차별 주사 진료비가 쓰고 Worker 밖으로 나가지 않는다.
// doses = 도우미 0.17.0의 v6 답의 환자·날·코드 양(room-rx AC-9903.1, 환자 번호·YYYY-MM-DD, v2~v5 답이면 null). 원장님별 진료(doctorRx)의 총투여량만 쓰고
// Worker 밖으로 나가지 않는다. 진료 줄과 같은 BitMemory에 있어 같은 때 남고 같은 때 바뀐다(keep 규칙 그대로).
// data = 도우미 답 그대로(검사한 StatsRowsData). 통계 카드 새 합계(board 일, stats-board AC-10007.1)가 computeBoard에 그대로 넘기고 Worker 밖으로 나가지 않는다
export type BitMemory = {
  v: StatsRowsData['v']
  range: DateRange
  extra: StatsExtra | null
  first: ReadonlyMap<number, string>
  patientDays: readonly PatientDay[]
  consumption: readonly ConsumptionRow[]
  groups: readonly RxGroupDef[]
  pays: readonly ValuePay[] | null
  doses: readonly DoseLine[] | null
  data: StatsRowsData
  /** 이 PC에 둔 의사랑 예약(specs/uis-helper REQ-18119). 비트 · 의사랑 예약 없음이면 없거나 null — 그때는 예약 탭 예약으로 센다 */
  rsv?: UisRsvView | null
  /** 아는 날 덩어리(자료 불러오기로 받은 의사랑, held.ts). 없으면 range 하나 */
  held?: readonly DateRange[]
}

const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)

// 묻기에 만든 줄이 없을 때(room-rx AC-9903.2). doctorRx는 줄을 바꾸지 않는다
const NO_LINES: DoctorLines = { fresh: [], dose: [] }

// 몇 번까지 받나는 고른 기간과 상관없어 메모리(BitMemory)마다 한 번만 센다. 다음 load가 메모리를 바꾸면 새로 센다
const dropoffs = new WeakMap<BitMemory, DropoffLine[]>()
function dropoffOf(bit: BitMemory): DropoffLine[] {
  let lines = dropoffs.get(bit)
  if (lines === undefined) {
    lines = dropoff({ rows: bit.consumption, first: bit.first, groups: bit.groups, range: bit.range })
    dropoffs.set(bit, lines)
  }
  return lines
}

// 신환 1명당 매출(달마다 그 달 신환)도 고른 기간과 상관없어 메모리마다 한 번만 센다(금액 줄이 있을 때만 부른다).
// 그 달 신환 = 접수 줄 firstVisit(v5 답 = 비트 신환 표시, toPatientDays) — 금액 줄은 v5 답에만 있어 늘 그 표시다
const monthly = new WeakMap<BitMemory, MonthValue[]>()
function valuesOf(bit: BitMemory, pays: readonly ValuePay[]): MonthValue[] {
  let values = monthly.get(bit)
  if (values === undefined) {
    values = monthValues({ days: bit.patientDays, rows: bit.consumption, pays, groups: bit.groups, range: bit.range })
    monthly.set(bit, values)
  }
  return values
}

// 날(YYYY-MM-DD) → 그날 신환인 접수 줄 수. v5 접수 줄의 firstVisit은 신환 날이다(toPatientDays)
function newLinesByDay(patientDays: readonly PatientDay[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const { date, firstVisit } of patientDays) {
    if (firstVisit) counts.set(date, (counts.get(date) ?? 0) + 1)
  }
  return counts
}

// groups = 화면이 준 묶음 열쇠·코드(없으면 []). 일 줄에는 열쇠마다 한 줄을 채우고(그날 없으면 0줄, treatment-trend AC-1205.4),
// 달 줄은 aggregate가 준 그대로 둔다. sunap = 수납일지 Block·물리치료 묶음 정의(없으면 날 줄에 sunap 열쇠가 없다, admin-view REQ-8018).
// monthOnce = '그 달 1회 신환' 셈 요청(rx-month-once AC-4301.3): 있으면 aggregate에 고른 코드(picks null이면 [])를, toDayPayloads에 셈 끝 날의 기준
// lastDone(저장할 덮은 기간 끝과 같은 날)과 고른 처방 열쇠(picks null이면 null)를 준다. 없으면 둘 다 지금처럼 부른다.
// monthOnce가 있고 답에 접수 줄 진료의(extra, v3 이상)가 있으면 aggregate에 원장님 몫 찾기(doctorOf = onceDoctorOf)도 준다(rx-once-doctor AC-2301.6).
// v2 답(extra 없음)이면 doctorOf 없이 지금처럼
export function loadJob(
  text: string,
  opts: {
    from: string
    to: string
    today: string
    closeToday: boolean
    groups?: readonly RxGroupDef[]
    sunap?: StatsSunapGroups
    monthOnce?: MonthOnceAsk
    report?: false
  },
): { view: StatsLoaded; memory: StatsMemory; bit: BitMemory } {
  const { from, to, today, closeToday, groups = [], sunap, monthOnce, report } = opts
  const data = parseStatsRows(text, { from, to, report })
  const ids = createPatientIds()
  const consumption = toConsumptionRows(data, ids)
  const patientDays = toPatientDays(data, ids)
  // 같은 ids로 바꾼다: 진료 줄·접수 줄·사람 표에서 같은 환자 = 같은 번호(진료 줄·접수 줄 번호는 위 두 줄이 이미 정했다). view는 v2 답과 같다(AC-2708.1)
  const extra = toStatsExtra(data, ids)
  const picks = monthOnce?.picks?.codes ?? []
  const aggregates =
    monthOnce === undefined
      ? aggregate(consumption, groups, patientDays)
      : aggregate(
          consumption,
          groups,
          patientDays,
          extra === null ? { picks } : { picks, doctorOf: onceDoctorOf(extra.visits, extra.doctors) },
        )

  const { noChart, duplicate, noFirst } = data.summary
  const checks: StatsChecks = { noChart, duplicate, noFirst }
  const quality = noChart === 0 && duplicate === 0 && noFirst === 0 ? 'valid' : 'incomplete'
  const result: AnalysisResult = {
    quality,
    skippedInvalidRows: 0,
    unknownVisitRows: 0,
    aggregates,
    // 오늘 줄까지 덮었다고 본다. 오늘 진료가 끝났으면 요약의 오늘을 내일로 넘겨 오늘을 끝난 날로 만든다
    summary: buildSummary({
      aggregates,
      covered: [{ from, to: earlier(to, today) }],
      quality,
      today: closeToday ? addDays(today, 1) : today,
    }),
  }

  // 끝나지 않은 오늘을 덮은 날로 저장하면 다음 날 그날이 휴진 0으로 읽힌다
  const lastDone = earlier(to, closeToday ? today : addDays(today, -1))
  const days = monthOnce === undefined ? toDayPayloads(result) : toDayPayloads(result, { lastDone, pickKey: monthOnce.picks?.key ?? null })
  const view: StatsLoaded = {
    range: { from, to },
    covered: compareYmd(from, lastDone) <= 0 ? { from, to: lastDone } : null,
    quality,
    checks,
    // 도우미는 동네를 읽지 않는다. 모두 '주소 없음'이 된 칸을 저장하지 않는다
    months: toMonthPayload(result)?.map((month) => ({ ...month, regions: [] })) ?? null,
    days: days === null ? null : fillGroupCounts(days, groups.map((group) => group.id)),
    report: data.report,
  }
  // v5·v6 답이면 날 합계의 신환은 도우미 날 숫자(VisitDaysSql) 대신 그날 신환 날인 접수 줄 수다(AC-6202.4). v2~v4는 도우미 숫자 그대로
  const newOn = data.v >= 5 ? newLinesByDay(patientDays) : null
  const memory: StatsMemory = {
    range: { from, to },
    rows: toVisitRows(data, ids),
    summary: data.summary,
    days: data.days.map(([day, visits, patients, newPatients]) => {
      const date = dashed(day)
      return { date, visits, patients, newPatients: newOn === null ? newPatients : (newOn.get(date) ?? 0) }
    }),
    names: new Map(data.codes),
  }
  const bit: BitMemory = {
    v: data.v,
    range: { from, to },
    extra,
    first: extra === null ? new Map() : toFirstVisits(data, ids),
    patientDays,
    consumption,
    groups,
    pays: toPatientPays(data, ids),
    doses: toDoseLines(data, ids),
    data,
  }
  // v3 답이면 달 줄마다 같은 달의 세 칸 합계를 싣는다(묶음 이름과 수만, spec stats-bit-ai AC-2901.1). 달 줄이 없으면(incomplete) null.
  // v2 답이면 열쇠를 두지 않는다(AC-2901.6) — 화면 값이 지금과 글자 그대로 같다
  if (extra !== null) {
    view.sections =
      view.months === null
        ? null
        : toMonthSections({
            months: view.months,
            from,
            to,
            today,
            visits: extra.visits,
            people: extra.people,
            first: bit.first,
            doctors: extra.doctors,
            pays: bit.pays,
          })
    // 통계 합계 저장(admin-view REQ-8018): 통계 탭과 같은 셈을 저장 줄에 붙인다(세 칸과 같이 v3 이상 답만, v2 답은 열쇠가 없다).
    // 날 줄 sunap = 그날 Block 전환 아홉 칸(묶음 정의를 실었을 때만). 달 줄 dropoff = 첫 진료가 그달인 신환의 몇 번까지 받나
    // (묶음을 실었을 때만, 달 전체가 불러온 범위 안인 달만, 자료 끝 날 = 불러온 끝 날). 첫 내원일은 세 칸과 같은 first다
    if (view.days !== null && sunap !== undefined) {
      view.days = withDaySunap(view.days, sunapByDay({ from, to, days: patientDays, rows: consumption, block: sunap.block, pt: sunap.pt }))
    }
    if (view.months !== null && groups.length > 0) {
      view.months = withMonthDropoff(view.months, dropoffByMonth({ rows: consumption, first: bit.first, groups, range: { from, to } }))
    }
  }
  return { view, memory, bit }
}

// 머리 글의 기간 합계 = 고른 기간 날 숫자의 합(불러온 범위 전체든 일부든, 미완성 불러오기든, AC-509.4).
// 환자 수는 접수 건수라 내원과 같고, 재진은 rxVisitSplit이 환자 − 신환으로 낸다. 처방 줄만 서로 다른 환자 수다
function periodTotals(days: readonly RxSplitDayTotals[]): RxSplitTotals {
  let visits = 0
  let newPatients = 0
  for (const day of days) {
    visits += day.visits
    newPatients += day.newPatients
  }
  return { visits, patients: visits, newPatients }
}

const isPrescription = (line: RxSplitLine) => line.code !== ANY_CODE
const biggestFirst = (a: RxSplitLine, b: RxSplitLine) => b.total - a.total || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)

// 화면이 기간을 주면 메모리의 진료 줄로 처방별 결과를 낸다. 결과에는 처방마다 수와 이름만 있다(AC-509.4)
export function splitJob(memory: StatsMemory | null, { from, to }: { from: string; to: string }): RxSplitView {
  if (memory === null || runOf(memory, { from, to }) === null) return { kind: 'none' }

  const within = (day: string) => compareYmd(day, from) >= 0 && compareYmd(day, to) <= 0
  // 대소문자만 다른 코드는 한 줄로 센다(misread-fix AC-14703.2)
  const inRange = memory.rows.filter((row) => within(row.d))
  const spell = oneSpelling(new Set(inRange.map((row) => row.c)))
  const rows = inRange.map((row) => {
    const c = spell(row.c)
    return c === row.c ? row : { ...row, c }
  })
  const days = memory.days.filter((day) => within(day.date))
  const range = { from, to }
  const codes = [...new Set(rows.map((row) => row.c))]
  const nameOf = nameFinder(memory.names)
  const names = new Map(codes.map((code) => [code, nameOf(code) ?? code]))
  const whole = rxVisitSplit(rows, periodTotals(days), codes, range, names)
  // 원본의 '고른 처방 중 하나라도' 줄은 뺀다: 코드 목록이 그 기간 처방 전부라 고른 것이 없고, 줄은 합계가 큰 차례여야 한다
  const lines = whole.lines.filter(isPrescription).sort(biggestFirst)
  const split = { ...whole, lines }
  return {
    kind: 'split',
    split,
    days: rxVisitSplitDays(rows, days, lines.map((line) => line.code), names).map((day) => ({
      ...day,
      lines: day.lines.filter(isPrescription),
    })),
    text: formatRxVisitSplit('', split), // Worker에는 병원 이름이 가지 않는다(AC-505.7)
    headline: rxVisitHeadline(split),
  }
}

// 화면이 고른 기간과 견줄 기간을 주면 메모리의 접수 줄로 세 칸 보기를 낸다. 결과에는 묶음 이름과 수만 있다(AC-2702.3·AC-2702.4).
// 견줄 기간은 불러온 범위 안에 다 들어갈 때만 센다(일부만 걸치면 견주지 않는다, AC-2703.9). 시간대별·원장님별은 견주지 않는다(범위 밖).
// 묻기에 Block·물리치료 묶음(sunap)이 있으면 같은 기간의 sunapRates(숫자 아홉 칸)를 함께 싣는다(spec sunap-ilji AC-4906.3). 없으면 열쇠가 없다.
// 같은 때 같은 입력 + 접수 줄 진료의로 원장님별 표(sunapDoctors, 원장님 한 분 이하면 null)도 싣는다(spec sunap-doctors AC-5004.1).
// 불러올 때 묶음을 실었으면 몇 번까지 받나(dropoff)도 싣는다(stats-insights AC-6103.1): 고른 기간과 상관없이 불러온 범위 전체, 자료 끝 날 = 불러온 끝.
// 첫 내원일은 세 칸과 같은 first(toFirstVisits)라 v5 답이면 신환 날을 따른다(spec new-mark). 묶음이 없으면 열쇠가 없다.
// 답에 금액 줄(도우미 0.11.0의 v5 pays)이 있었으면 신환 1명당 매출을 달마다(values) 싣는다(bit-total AC-6911.3): 고른 기간과 상관없이 불러온 범위 전체,
// 대상은 그 달 신환 표시가 있는 환자, 묶음은 dropoff와 같고 묶음이 없어도 센다(받은 치료는 모두 진료만). 금액 줄이 없으면 열쇠가 없다.
// 같은 때 묻기의 고른 기간(from~to) 그대로 센 신환 1명당 매출(period)도 싣는다(pv-month AC-7201.2, 통계 탭 '신환 1명당'이 쓴다).
// 불러올 때 묶음을 실었으면 원장님별 진료(doctorRx)도 싣는다(room-rx AC-9903.3): 고른 기간, 끝 날 = 불러온 끝, 메모리의 진료 줄·접수 줄·접수 날·원장님·묶음·양
// (v6 답만, 아니면 null)과 묻기에 실린 만든 줄(없거나 null이면 빈 줄). 묶음이 없으면 열쇠가 없다. 결과에는 원장님 이름·묶음 열쇠·처방 코드·달·숫자만 있다
export function sectionsJob(
  whole: BitMemory | null,
  request: { from: string; to: string; previous?: DateRange | null; sunap?: StatsSunapGroups; lines?: DoctorLines | null },
): BitSectionsView {
  const { from, to } = request
  const bit = whole === null ? null : bitIn(whole, { from, to })
  if (bit === null) return { kind: 'none' }
  const { extra, first } = bit
  if (extra === null) return { kind: 'old-helper' }

  const previous = request.previous ?? null
  const input = {
    from,
    to,
    previous: previous !== null && runOf(bit, previous) !== null ? { from: previous.from, to: previous.to } : null,
    visits: extra.visits,
    people: extra.people,
    first,
  }
  const view: Extract<BitSectionsView, { kind: 'ready' }> = {
    kind: 'ready',
    mix: { all: patientMix(input, 'all'), new: patientMix(input, 'new') },
    hours: visitHours(extra.visits, from, to),
    // 원장님별 매출 = 환자·날 진료비를 그날 접수 원장님에게(stats-board AC-10009.2). 금액 줄이 없는 답이면 매출을 모른다(건당 진료비 null)
    doctors: doctorStats({ from, to, visits: extra.visits, first, doctors: extra.doctors, pays: bit.pays }),
  }
  if (bit.groups.length > 0) {
    view.dropoff = dropoffOf(bit)
    view.doctorRx = doctorRx({
      from,
      to,
      end: bit.range.to,
      rows: bit.consumption,
      visits: extra.visits,
      days: bit.patientDays,
      doctors: extra.doctors,
      groups: bit.groups,
      doses: bit.doses,
      lines: request.lines ?? NO_LINES,
    })
  }
  if (bit.pays !== null) {
    view.values = valuesOf(bit, bit.pays)
    // 고른 기간 그대로(pv-month AC-7201.2): 기간마다 새로 센다(메모리 한 번 훑기)
    view.period = periodValue({ days: bit.patientDays, rows: bit.consumption, pays: bit.pays, groups: bit.groups, span: { from, to } })
  }
  const { sunap } = request
  if (sunap === undefined) return view
  const counted = { from, to, days: bit.patientDays, rows: bit.consumption, block: sunap.block, pt: sunap.pt }
  return {
    ...view,
    sunap: sunapRates(counted),
    sunapDoctors: withoutCodes(sunapDoctors({ ...counted, visits: extra.visits, doctors: extra.doctors })),
  }
}

// 주차별 주사치료 현황(inj-week AC-8401.1·AC-8401.6~8401.8). 메모리가 없으면 none, v2 답(extra 없음)이면 old-helper, 고른 묶음 열쇠가 불러온 묶음에 없으면 no-group.
// 아니면 고를 수 있는 달(1일이 불러온 범위 안인 달)·불러온 범위와 함께, 묻은 달(비면 기본 달 하나, 기본 달도 없으면 없음) 가운데 고를 수 있는 달마다 한 장을 싣는다.
// 장 = 그 달(메모리의 진료 줄·접수 줄·접수 날·원장님·진료비 날 줄·고른 묶음으로 센 injWeekMonth) + 앞 달(불러온 범위 안에 다 들 때만, 아니면 null)
// + 2장 신환 행방·주사한 날 진료비(같은 입력 + 환자·날 금액 줄·그 달 원장님 차례로 센 injWeekMore, AC-8401.9·AC-8401.10).
// 결과에는 원장님 이름·달·날짜 칸·숫자만 있다(AC-8401.5)
export function injWeekJob(bit: BitMemory | null, request: { months: readonly string[]; group: string }): InjWeekView {
  if (bit === null) return { kind: 'none' }
  const { range } = bit
  if (bit.extra === null) return { kind: 'old-helper' }
  const group = bit.groups.find((def) => def.id === request.group)
  if (group === undefined) return { kind: 'no-group' }

  // 고를 수 있는 달은 아는 날 덩어리마다 센다(덩어리가 하나면 불러온 범위 그대로)
  const choices = runsOf(bit).map(injWeekMonths)
  const available = choices.flatMap((one) => one.available)
  const fallback = choices.findLast((one) => one.fallback !== null)?.fallback ?? null
  const asked = request.months.length > 0 ? request.months : fallback === null ? [] : [fallback]
  const pages: InjWeekPage[] = asked.flatMap((month): InjWeekPage[] => {
    const own = available.includes(month) ? bitIn(bit, { from: `${month}-01`, to: `${month}-01` }) : null
    if (own === null || own.extra === null) return []
    const { extra } = own
    const same = { range: own.range, rows: own.consumption, visits: extra.visits, days: own.patientDays, doctors: extra.doctors, group }
    const countMonth = (one: string) => injWeekMonth({ ...same, month: one, doctorDays: extra.doctorDays })
    const before = addMonths(month, -1)
    const counted = countMonth(month)
    const order = counted.doctors.map((doctor) => doctor.name)
    return [
      {
        month: counted,
        previous: isInside(own.range, monthRange(before)) ? countMonth(before) : null,
        ...injWeekMore({ ...same, month, pays: own.pays, order }),
      },
    ]
  })
  return { kind: 'ready', range: { from: range.from, to: range.to }, available, pages }
}

// 화면에는 원장님 이름과 수만 보낸다: 진료의 코드는 비운다(stats-bit-sections AC-2702.4, 화면 표는 이름만 쓴다).
// 이름이 없는 진료의는 label이 이미 코드다(AC-2705.3과 같음)
function withoutCodes(table: DoctorBreakdown | null): DoctorBreakdown | null {
  if (table === null) return null
  return { rows: table.rows.map(({ label, rates }) => ({ code: null, label, rates })), total: table.total }
}

// 신환 1년(fresh-year AC-21902.8): 이어 세는 중인 책과 다음에 와야 할 조각. 환자 줄은 이 Worker 메모리에만 있고 마지막 조각에서 합계만 남기고 버린다
type YearGoing = { from: string; to: string; next: number; book: YearBook }

/** 조각 하나를 더한다. 차례 · 기간이 다르면 던지고, 금액 줄이 없는 답이면 null이다. 둘 다, 그리고 화면이 저장하지 않을 자료(valid 아님)면 이어 세지 않는다 */
function yearStep(going: YearGoing | null, { from, to, part }: YearAsk, { bit: { data }, view: { quality } }: ReturnType<typeof loadJob>, groups: readonly RxGroupDef[]): { going: YearGoing | null; year: YearTotals | 'more' | null } {
  const parts = yearParts({ from, to })
  const now = part === 0 ? { from, to, next: 0, book: createYearBook({ from, to }, groups) } : going
  const range = parts[part]
  if (now === null || now.next !== part || now.from !== from || now.to !== to || range?.from !== data.from || range.to !== data.to) throw new Error('조각 차례가 다름')
  const pays = data.extra?.pays
  if (pays === undefined) return { going: null, year: null }
  if (quality !== 'valid' && part < parts.length - 1) return { going: null, year: 'more' }
  now.book.add({ patientDays: data.patientDays, rows: data.rows, pays })
  return part === parts.length - 1 ? { going: null, year: now.book.finish() } : { going: { ...now, next: part + 1 }, year: 'more' }
}

type PendingText = { promise: Promise<string>; resolve(text: string | Promise<string>): void; reject(reason: unknown): void }

function pendingText(): PendingText {
  let resolve!: PendingText['resolve']
  let reject!: PendingText['reject']
  const promise = new Promise<string>((res, rej) => {
    resolve = res
    reject = rej
  })
  promise.catch(() => {}) // load가 오기 전에 실패해도 잡히지 않은 거절로 남지 않게
  return { promise, resolve, reject }
}

// 통로 포트의 조각과 화면의 load를 잇는다. 둘은 다른 길로 오므로 load가 end보다 먼저 올 수 있다.
// 의사랑 의원은 통로 대신 파일 바이트로 uis-merge를 보낸다(uis-merge design.md §9): 합친 자료(창 메모리 uis)는 이 Worker 안에만 있고(AC-11107.5),
// 합친 StatsRowsData로 만든 통계 메모리가 비트 불러오기와 같은 memory · bit 자리에 들어가 처방별 나눔 · 세 칸 · 주사치료 현황 · 보드가 같은 길로 답한다.
// 비트 load가 오면 창 메모리를 비운다(두 자료가 섞이지 않게). send의 transfer는 합본 바이트를 옮겨 줄 때만 있다.
// 합치기 답을 화면이 받았는지는 화면이 uis-settle로 알린다: 받지 못했으면(시간 한도 · 실패) 그 합치기 앞 상태로 되돌린다(AC-11109.5)
export function createStatsHost(send: (message: StatsWorkerMessage, transfer?: Transferable[]) => void): {
  fromBridge(message: unknown): void
  load(request: StatsLoadRequest): Promise<void>
  split(request: StatsSplitRequest): void
  sections(request: StatsSectionsRequest): void
  injWeek(request: StatsInjWeekRequest): void
  board(request: StatsBoardRequest): void
  uisMerge(request: StatsUisMergeRequest): void
  uisSettle(request: StatsUisSettleRequest): void
  uisHapbon(request: StatsUisHapbonRequest): void
  /** 의사랑 도우미 통로가 준 포트(비트 통로의 포트와 다르다) */
  uisPort(port: DoorPort): void
  /** 이 PC에 둔 달 자료 넣기 */
  uisLoad(request: StatsUisStoreRequest): Promise<void>
  memory(): StatsMemory | null
  uisStore(): UisStore
} {
  const assembler = createAssembler()
  const texts = new Map<string, PendingText>()
  let memory: StatsMemory | null = null
  let bit: BitMemory | null = null
  let latest: string | null = null
  let uis = emptyUisStore()
  // 손으로 넣은 것만. 이 PC에 둔 달 자료를 다시 읽을 때 앞에 읽은 것을 빼고 새로 만든다(uis-helper AC-18109.4)
  let hand = uis
  // 이 PC에 둔 의사랑 예약. 달 자료를 읽을 때 갈아 끼우고, 엑셀을 더 넣어도 그대로다(uis-helper REQ-18119)
  let rsv: UisRsv | null = null
  let door: Door | null = null
  let bitLoads = 0
  let yearGoing: YearGoing | null = null
  // 화면이 아직 받았다고 알리지 않은 마지막 합치기(streamId)와 그 앞 창 메모리 · 통계 메모리. 화면이 받지 못했으면 이것으로 되돌린다(AC-11109.5)
  let undo: { streamId: string; uis: UisStore; hand: UisStore; rsv: UisRsv | null; memory: StatsMemory | null; bit: BitMemory | null } | null = null

  const textOf = (id: string) => {
    let text = texts.get(id)
    if (text === undefined) {
      text = pendingText()
      texts.set(id, text)
    }
    return text
  }

  // 합친 결과를 창 메모리로. 바꾸기 전 상태를 undo에 둔다 — 화면이 시간 한도로 이 답을 받지 못하면 uis-settle(took false)로 되돌린다
  function keepMerged(streamId: string, outcome: UisMergeOutcome, nextRsv: UisRsv | null, nextHand: (drop: Parameters<UisStore['add']>[0]) => UisStore) {
    if (!outcome.ok) {
      send({ type: 'failed', streamId, code: outcome.code })
      return
    }
    undo = { streamId, uis, hand, rsv, memory, bit }
    uis = outcome.store
    rsv = nextRsv
    hand = nextHand(outcome.drop)
    if (outcome.loaded !== null) {
      memory = outcome.loaded.memory
      bit = outcome.loaded.bit
    }
    send({ type: 'uis-merged', streamId, reply: outcome.reply })
  }

  return {
    fromBridge(message) {
      if (!isRecord(message) || typeof message.id !== 'string') return
      const { type, id, seq, data, count, bytes, sha256, code } = message
      if (type === 'chunk' && typeof seq === 'number' && typeof data === 'string') {
        assembler.chunk(id, seq, data)
      } else if (type === 'end' && typeof count === 'number' && typeof bytes === 'number' && typeof sha256 === 'string') {
        textOf(id).resolve(assembler.end(id, count, bytes, sha256))
      } else if (type === 'abort' && typeof code === 'string') {
        assembler.abort(id, code)
        yearGoing = null // 끊긴 조각이면 이어 세던 환자 줄을 바로 버린다(fresh-year AC-21903.4)
        textOf(id).reject(new StatsDataError(code))
      }
    },

    async load({ streamId, from, to, today, closeToday, groups, keep, sunap, monthOnce, report, course, year }) {
      latest = streamId
      bitLoads += 1
      uis = hand = emptyUisStore()
      rsv = null
      undo = null // 비트 자료가 들어오면 앞 합치기로 되돌리지 않는다
      const going = yearGoing
      yearGoing = null // 이 답이 다음 조각일 때만 다시 이어 센다(fresh-year AC-21903.4)
      let reply: StatsWorkerMessage
      try {
        const text = await textOf(streamId).promise
        if (latest !== streamId) return // 화면이 포기하고 새로 불렀다. 옛 자료로 메모리를 되돌리지 않는다
        const loaded = loadJob(text, { from, to, today, closeToday, groups: groups ?? [], ...(sunap ? { sunap } : {}), ...(monthOnce ? { monthOnce } : {}), report })
        // keep: false = 나눠 읽기의 다른 조각. 답만 보내고 처방별·세 칸은 앞서 남긴 조각으로 답한다(AC-3304.1)
        if (keep !== false) {
          memory = loaded.memory
          bit = loaded.bit
        }
        // 우리 의원 경험(dx-course AC-21803.1): 이 답의 상병 줄 · 진료 줄로 센 합계만 싣는다. 상병 줄이 없는 옛 도우미면 null
        if (course !== undefined) {
          const { rows, extra } = loaded.bit.data
          loaded.view.course = extra?.dx === undefined ? null : countCourse({ dx: extra.dx, rows, span: course, groups: groups ?? [] })
        }
        if (year !== undefined) {
          const step = yearStep(going, year, loaded, groups ?? [])
          yearGoing = step.going
          loaded.view.year = step.year
        }
        reply = { type: 'loaded', streamId, view: loaded.view }
      } catch (e) {
        if (latest !== streamId) return
        // 예외 메시지·스택에는 자료 조각이 섞일 수 있어 번호만 보낸다
        reply = { type: 'failed', streamId, code: e instanceof StatsDataError ? e.code : 'E-ANALYZE-FAILED' }
      }
      texts.clear() // 다 쓴 글자와 버려진 답을 들고 있지 않는다
      send(reply)
    },

    split(request) {
      let reply: StatsWorkerMessage
      try {
        reply = { type: 'split-result', streamId: request.streamId, view: splitJob(memory, request) }
      } catch {
        // 예외 메시지·스택에는 자료 조각이 섞일 수 있어 번호만 보낸다
        reply = { type: 'failed', streamId: request.streamId, code: 'E-ANALYZE-FAILED' }
      }
      send(reply)
    },

    sections(request) {
      let reply: StatsWorkerMessage
      try {
        reply = { type: 'sections-result', streamId: request.streamId, view: sectionsJob(bit, request) }
      } catch {
        // 예외 메시지·스택에는 자료 조각이 섞일 수 있어 번호만 보낸다
        reply = { type: 'failed', streamId: request.streamId, code: 'E-ANALYZE-FAILED' }
      }
      send(reply)
    },

    // 주차별 주사치료 현황(inj-week AC-8401.1·AC-8401.8). 메모리를 바꾸지 않는다
    injWeek(request) {
      let reply: StatsWorkerMessage
      try {
        reply = { type: 'inj-week-result', streamId: request.streamId, view: injWeekJob(bit, request) }
      } catch {
        // 예외 메시지·스택에는 자료 조각이 섞일 수 있어 번호만 보낸다
        reply = { type: 'failed', streamId: request.streamId, code: 'E-ANALYZE-FAILED' }
      }
      send(reply)
    },

    // 통계 카드 새 합계(stats-board AC-10007.1). 메모리를 바꾸지 않는다. 답은 검사를 지난 합계(또는 null)뿐이다
    board(request) {
      let reply: StatsWorkerMessage
      try {
        reply = { type: 'board-result', streamId: request.streamId, totals: boardJob(bit, request) }
      } catch {
        // 예외 메시지·스택에는 자료 조각이 섞일 수 있어 번호만 보낸다
        reply = { type: 'failed', streamId: request.streamId, code: 'E-ANALYZE-FAILED' }
      }
      send(reply)
    },

    // 의사랑 합치기(uis-merge AC-11109.1). 실패 · 70만 줄 넘음이면 번호만 보내고 창 메모리 · 통계 메모리는 앞 것 그대로다(AC-11108.10 · AC-11109.5).
    uisMerge(request) {
      keepMerged(request.streamId, uisMergeJob(uis, request, loadJob, rsv), rsv, (drop) => hand.add(drop))
    },

    uisPort(port) {
      door = createDoor(port)
    },

    // 이 PC에 둔 달 자료(uis-helper AC-18109.4): 고른 기간의 달을 합본으로 넣는다. 앞에 읽은 달 자료는 갈아 끼우고, 손으로 넣은 원본 엑셀이 이긴다.
    // 답 · 되돌리기 · 실패 규칙은 합치기와 같다. 못 읽는 달이 있으면 번호만 보내고 앞 것을 그대로 둔다
    async uisLoad(request) {
      const { streamId } = request
      const started = bitLoads
      try {
        const { files, rsv: read, gaps } = await readUisStore(door, request.span)
        if (started !== bitLoads) throw new DoorError('E-ANALYZE-FAILED') // 읽는 동안 비트 자료가 들어왔다
        const outcome = uisReadsJob(hand, () => files, request, loadJob, read)
        keepMerged(streamId, outcome.ok ? { ...outcome, reply: { ...outcome.reply, gaps } } : outcome, read, () => hand)
      } catch (e) {
        // 예외 메시지·스택에는 자료 조각이 섞일 수 있어 번호만 보낸다
        send({ type: 'failed', streamId, code: e instanceof DoorError ? e.code : 'E-ANALYZE-FAILED' })
      }
    },

    // 합치기 답을 화면이 받았나(uis-merge AC-11109.5). 마지막 합치기의 번호가 아니면(이미 정함 · 비트 불러오기 뒤) 아무것도 바꾸지 않는다.
    // took false = 화면은 그 합치기를 모른다 → 그 앞 창 메모리 · 통계 메모리로. 같은 파일을 다시 넣으면 새로 덮은 것으로 보고 저장 계획이 다시 나온다
    uisSettle({ streamId, took }) {
      if (undo === null || undo.streamId !== streamId) return
      if (!took) {
        uis = undo.uis
        hand = undo.hand
        rsv = undo.rsv
        memory = undo.memory
        bit = undo.bit
      }
      undo = null
    },

    // 의사랑 합본 받기(uis-merge AC-11113.2): 창 메모리 전체로 만든 바이트를 transfer로 옮긴다. 메모리를 바꾸지 않는다
    uisHapbon(request) {
      let made: { bytes: ArrayBuffer; fileName: string }
      try {
        made = uisHapbonJob(uis, request)
      } catch {
        // 예외 메시지·스택에는 자료 조각이 섞일 수 있어 번호만 보낸다
        send({ type: 'failed', streamId: request.streamId, code: 'E-ANALYZE-FAILED' })
        return
      }
      send({ type: 'uis-hapbon-result', streamId: request.streamId, bytes: made.bytes, fileName: made.fileName }, [made.bytes])
    },

    memory: () => memory,
    uisStore: () => uis,
  }
}
