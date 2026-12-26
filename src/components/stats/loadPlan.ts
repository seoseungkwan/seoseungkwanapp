import { addDays, addMonths, compareYmd, diffDays, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { DayPayload, MonthPayload } from '@/types/payload'
import type { StatsLoaded } from '@/types/stats'
import { FIRST_DAY, hasFinal, spanLabel } from './periodPick'
import type { SaveInput } from './useStatsData'
import { readSpan, type StatsRange } from './view'

// 통계 비트 '불러올 기간'의 나눠 읽기 계획과 글 (stats-load-range REQ-3301·REQ-3302·REQ-3303, design.md loadPlan.ts).
// 순수 모듈이다. 날짜는 lib/analytics/dates.ts만 쓰고, 날짜 글·받침 조사는 periodPick.ts의 것을 쓴다(두 곳에 두지 않는다).
// 한 번 읽기는 MAX_READ_DAYS 이하(도우미 stats.rows maxDays). 넘으면 오늘이 든 달부터 거꾸로 24달씩 잘라 새것부터 읽는다.
// 조각은 달 1일 ~ 말일이다(가장 새 조각만 오늘에 끝나고 가장 옛 조각만 whole 첫날에 시작): 달 줄은 달마다 덮어쓰므로 반쪽 달로 덮지 않는다.
// 2026-11-09 고침(TASK-6): 넷째 이름 '전체 기간'(읽는 범위는 그대로 2020-01-01부터) · 이웃 여유 31일 · keepAt은 비교 범위 먼저 · 옛 조각 after30 null
// 2026-12-02 더함(stats-view-load REQ-8901): '지금 보는 기간'이 오래된 기간이거나 가장 새 조각 첫날을 걸치면 그 기간 앞뒤만 읽는 지난 기간 계획(past)

export type LoadSpan = 'view' | '1y' | '2y' | 'all'
export const LOAD_SPANS: readonly { span: LoadSpan; name: string }[] = [
  { span: 'view', name: '지금 보는 기간' },
  { span: '1y', name: '최근 1년' },
  { span: '2y', name: '최근 2년' },
  { span: 'all', name: '전체 기간' },
]

// src/lib/bridge/commands.json stats.rows maxDays · stats_coverage 덮은 기간 제약과 같다(AC-3305.1 시험이 묶는다)
export const MAX_READ_DAYS = 800
const PART_MONTHS = 24 // 한 조각(731일 이하). 양쪽에 31일씩 더 읽어도 793일 이하라 한도 안이다
// 이웃 조각 쪽 여유. 30일 창(신환 재방문·같은 처방 재방문의 뒤 30일, '시작'의 앞 30일)을 늘 다 담고 이웃 달(31일 이하)도 늘 통째로 담는다
const NEIGHBOR_DAYS = 31
const LEAD_DAYS = 30 // 같은 처방 재방문의 '시작'이 보는 앞 30일. 또 받음도 뒤 30일까지 본다
const PAST_PART_MONTHS = 21 // 지난 기간 조각. read = 31 + 21달(641일 이하) + 석 달(92일 이하) ≤ 764일. 24달이면 854일로 한도를 넘는다
const WATCH_MONTHS = 3 // dropoff가 지켜보는 석 달(partSave watched와 같다). 지난 기간 조각의 read 끝 = save 끝 달 + 석 달 말일
const SPAN_MONTHS: Record<'1y' | '2y', number> = { '1y': 12, '2y': 24 }
const SPAN_TAG: Record<'1y' | '2y', string> = { '1y': '(1년)', '2y': '(2년)' }
const QUICK_DAYS = 100 // 이 날 수 이하 한 번 읽기는 '빨리 끝나요'
const HALF_MINUTE_DAYS = 400 // 이 날 수 이하는 '30초쯤', 그 위는 '1분쯤'. 나눠 읽으면 조각당 1분으로 친다(어림)
/** 한 번 읽기에 걸리는 시간 어림(비교할 쪽 안내 줄, stats-compare AC-12604.2) */
export const waitText = (days: number) => (days <= QUICK_DAYS ? '금방 끝나요' : days <= HALF_MINUTE_DAYS ? '30초쯤 걸려요' : '1분쯤 걸려요')

// save = 저장할 날들(달 1일 ~ 말일), read = 도우미에 묻는 범위(save에 이웃 조각 쪽으로 31일씩 더함)
export type LoadPart = { save: DateRange; read: DateRange }
// parts는 새것부터. keepAt = Worker 메모리에 남길 조각(비교 범위를 다 담는 가장 새 조각, 없으면 지금 보는 기간을 다 담는 가장 새 조각, 없으면 0).
// past = 지난 기간 계획(stats-view-load AC-8901.1): whole 끝이 오늘이 아니라 지금 보는 기간 끝 달의 말일이다
export type LoadPlan = { span: LoadSpan; whole: DateRange; parts: LoadPart[]; keepAt: number; past: boolean }

const later = (a: string, b: string) => (compareYmd(a, b) >= 0 ? a : b)
const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
const firstOf = (month: string) => monthRange(month).from
const lastOf = (month: string) => monthRange(month).to
const yearName = (ymd: string) => `${Number(ymd.slice(0, 4))}년`
const monthName = (ymd: string) => `${yearName(ymd)} ${Number(ymd.slice(5, 7))}월`

// 단추 첫날. 지금 보는 기간은 없음(range.load 그대로), 최근 1년·2년은 오늘이 든 달의 11·23달 전 달 1일
function spanFirst(today: string, span: LoadSpan): string | null {
  if (span === 'view') return null
  if (span === 'all') return FIRST_DAY
  return firstOf(addMonths(monthOf(today), 1 - SPAN_MONTHS[span]))
}

// whole 끝이 든 달부터 거꾸로 months달씩 자른 save들(새것부터). 가장 새 것은 whole 끝에 끝나고 가장 옛 것은 whole 첫날에 시작한다
function cutSaves(whole: DateRange, months: number): DateRange[] {
  const saves: DateRange[] = []
  for (let end = monthOf(whole.to); ; end = addMonths(end, -months)) {
    const from = later(firstOf(addMonths(end, 1 - months)), whole.from)
    saves.push({ from, to: saves.length === 0 ? whole.to : lastOf(end) })
    if (from === whole.from) break
  }
  return saves
}

// whole이 MAX_READ_DAYS를 넘을 때. 오늘이 든 달부터 거꾸로 24달씩, 새것부터
function splitParts(whole: DateRange): LoadPart[] {
  const saves = cutSaves(whole, PART_MONTHS)
  const oldest = saves.length - 1
  return saves.map((save, i) => ({
    save,
    read: {
      from: i === oldest ? save.from : addDays(save.from, -NEIGHBOR_DAYS),
      to: i === 0 ? save.to : addDays(save.to, NEIGHBOR_DAYS),
    },
  }))
}

// 불러오기가 담아야 할 두 쪽(가장 앞 비교 첫날 ~ 지금 보는 기간 끝). 비교할 쪽을 고른 기간의 작년 같은 달(한 달 보기 year,
// stats-restore AC-17701.6)은 저장된 날 숫자 · 매출로만 읽어 비트에서 불러오지 않는다 → 계획 · 안내 글이 지금과 같다
const loadSpan = (range: StatsRange) => readSpan(range.against === true ? { ...range, lastYear: null } : range)

// read가 범위를 다 담는지(끝은 오늘까지만 본다)
const holds = (read: DateRange, from: string, to: string, today: string) => compareYmd(read.from, from) <= 0 && compareYmd(read.to, earlier(to, today)) >= 0

// 비교 범위(가장 앞 비교 기간 첫날 ~ 지금 보는 기간 끝)를 다 담는 가장 새 조각, 없으면 지금 보는 기간을 다 담는 가장 새 조각, 그것도 없으면 0.
// 끝은 오늘까지만 본다(StatsScreen splitSpan과 같은 범위). 세 칸은 바로 전 기간을 Worker 메모리에 묻기 때문에 비교 범위를 먼저 본다
function keepIndex(today: string, range: StatsRange, parts: readonly LoadPart[]): number {
  const holding = (from: string, to: string) => parts.findIndex(({ read }) => holds(read, from, to, today))
  const compare = loadSpan(range)
  const at = holding(compare.from, compare.to)
  if (at >= 0) return at
  const current = holding(range.current.from, range.current.to)
  return current < 0 ? 0 : current
}

// 지금 계획(stats-load-range 규칙 그대로): whole 끝 = 오늘, 24달 조각. 시험이 지난 기간 계획과 담는 정도를 견주려고 내보낸다
export function normalPlan(today: string, range: StatsRange, span: LoadSpan): LoadPlan {
  const first = spanFirst(today, span)
  const whole = { from: first === null ? range.load.from : earlier(range.load.from, first), to: today }
  const parts = diffDays(whole.from, whole.to) + 1 <= MAX_READ_DAYS ? [{ save: whole, read: whole }] : splitParts(whole)
  return { span, whole, parts, keepAt: keepIndex(today, range, parts), past: false }
}

// 지난 기간 계획(AC-8901.2·AC-8901.3): whole = range.load 첫날 ~ 지금 보는 기간 끝 달의 말일. 조각의 read 끝 = save 끝 달 + 석 달 말일(오늘보다 뒤면 오늘)이라
// partSave가 save 안의 모든 달 dropoff를 남긴다. 한 번에 800일 이하면 조각 하나, 넘으면 whole 끝 달부터 21달씩(read 첫날은 가장 옛 조각이 아니면 save 첫날 − 31일)
function pastPlan(today: string, range: StatsRange): LoadPlan {
  const whole = { from: range.load.from, to: lastOf(monthOf(viewEnd(range))) }
  const readEnd = (saveTo: string) => earlier(lastOf(addMonths(monthOf(saveTo), WATCH_MONTHS)), today)
  const single = diffDays(whole.from, readEnd(whole.to)) + 1 <= MAX_READ_DAYS
  const saves = single ? [whole] : cutSaves(whole, PAST_PART_MONTHS)
  const oldest = saves.length - 1
  const parts = saves.map((save, i) => ({ save, read: { from: i === oldest ? save.from : addDays(save.from, -NEIGHBOR_DAYS), to: readEnd(save.to) } }))
  return { span: 'view', whole, parts, keepAt: keepIndex(today, range, parts), past: true }
}

// 지금 보는 기간 끝. 비교할 쪽을 고른 기간은 상대가 더 뒤일 수 있어 두 쪽의 끝이다(stats-compare AC-12605.2)
const viewEnd = (range: StatsRange) => loadSpan(range).to

// keepAt 조각의 read가 지금 보는 범위(range.current, 끝은 오늘까지)를 다 담는지
// 비교할 쪽을 고른 기간은 두 쪽을 다 담아야 카드마다 비교가 나온다(stats-compare AC-12605.2)
function keepsCurrent(today: string, range: StatsRange, plan: LoadPlan): boolean {
  const { from, to } = range.against === true ? loadSpan(range) : range.current
  return holds(plan.parts[plan.keepAt]!.read, from, to, today)
}

// 담는 정도(AC-8901.1 용어): keepAt read가 바로 전 기간 첫날 ~ 지금 보는 기간 끝(Worker sectionsJob이 견주는 범위)을 담으면 2,
// 지금 보는 범위만 담으면 1, 아니면 0(끝은 오늘까지만 본다). Worker 메모리의 그 조각만큼 비트 전용 칸과 그 비교 칸이 보인다
function keepLevel(today: string, range: StatsRange, plan: LoadPlan): 0 | 1 | 2 {
  const read = plan.parts[plan.keepAt]!.read
  if (holds(read, earlier(range.previous.from, range.current.from), viewEnd(range), today)) return 2
  return holds(read, range.current.from, range.current.to, today) ? 1 : 0
}

// AC-8901.1: 지금 보는 기간 · 지금 계획의 조각 둘 이상 · 지금 보는 기간 끝 달의 말일 < 오늘이고,
// (가) 지금 보는 기간 끝 < 가장 새 조각 첫날이고 지난 기간 계획의 담는 정도 ≥ 지금 계획의 담는 정도
// 또는 (나) 지금 계획의 keepAt read는 지금 보는 범위를 못 담고 지난 기간 계획의 keepAt read는 담을 때 지난 기간 계획.
// cover(기간 줄 [이 기간 불러오기], spec stats-board AC-10027.7): 'view'면 고른 board 기간 + 비교 기간도 덮게 range.load 첫날을 그 첫날까지 당긴다
export function planLoad(today: string, given: StatsRange, span: LoadSpan, cover: DateRange | null = null): LoadPlan {
  const range = span === 'view' && cover !== null && compareYmd(cover.from, given.load.from) < 0 ? { ...given, load: { ...given.load, from: cover.from } } : given
  const normal = normalPlan(today, range, span)
  if (span !== 'view' || normal.parts.length < 2 || compareYmd(lastOf(monthOf(viewEnd(range))), today) >= 0) return normal
  if (compareYmd(viewEnd(range), normal.parts[0]!.save.from) < 0) {
    // 좁혀 읽어 지금 보이는 비트 전용 칸·비교 칸이 사라지면 지금 계획(2026-12-02 최종 검토)
    const past = pastPlan(today, range)
    return keepLevel(today, range, past) >= keepLevel(today, range, normal) ? past : normal
  }
  if (keepsCurrent(today, range, normal)) return normal
  const past = pastPlan(today, range)
  return keepsCurrent(today, range, past) ? past : normal
}

// Worker 답에서 이 조각이 저장할 것만. 이웃 조각 쪽으로 더 읽은 달은 버린다(그 달은 이웃 조각이 저장한다).
// 조각이 하나(save = read)면 거르는 것이 없어 Worker 값 그대로다. sections 열쇠가 없으면(옛 도우미) 넘기지 않는다.
// read가 save 끝 뒤까지 읽은 조각(조각이 둘 이상일 때 가장 새 조각이 아닌 것)은 달·날 줄의 after30을 null로 보낸다(AC-3302.7):
// '30일 넘어 다시 옴'은 read 끝날까지 센 수라 오늘보다 앞에서 끝나는 read로는 다 셀 수 없다. 같은 까닭으로 날 줄 처방 줄의 once(1회 신환)도 뺀다
// (first90 AC-4409.3, 달 줄 처방 줄에는 once가 없다). 통계 합계(admin-view AC-8018.4를 AC-8021.10이 바꿈): 날 줄 sunap은 그날 접수만으로 세는
// 수라 read 끝과 상관없이 남기고, 달 줄 dropoff는 그 달 + 석 달의 끝 ≤ read 끝인 달(석 달 넘게 지켜본 값)만 남기고 다른 달은 뺀다
// (열쇠 없음 = '못 셈'). 다른 칸은 그대로다
export function partSave(view: StatsLoaded, { save, read }: LoadPart): SaveInput {
  const firstMonth = monthOf(save.from)
  const lastMonth = monthOf(save.to)
  const inMonths = (month: string) => month >= firstMonth && month <= lastMonth
  const inDays = (day: string) => compareYmd(day, save.from) >= 0 && compareYmd(day, save.to) <= 0
  const sections = view.sections === undefined ? {} : { sections: view.sections === null ? null : view.sections.filter((row) => inMonths(row.month)) }
  const unsure = compareYmd(read.to, save.to) > 0
  const after30 = <T extends MonthPayload | DayPayload>(row: T): T => (unsure ? { ...row, revisit: { ...row.revisit, after30: null } } : row)
  const dayRow = (row: DayPayload): DayPayload => (unsure ? { ...after30(row), rx: row.rx.map(withoutOnce) } : row)
  const watched = (month: string) => compareYmd(monthRange(addMonths(month, 3)).to, read.to) <= 0
  const monthRow = (row: MonthPayload): MonthPayload => {
    if (!unsure) return row
    const kept = after30(row)
    return watched(row.month) ? kept : without(kept, 'dropoff')
  }
  return {
    months: (view.months ?? []).filter((row) => inMonths(row.month)).map(monthRow),
    days: (view.days ?? []).filter((row) => inDays(row.day)).map(dayRow),
    covered: overlapOf(view.covered, save),
    source: 'bit',
    ...sections,
  }
}

/**
 * 저장할 첫 30일의 '시작한 분'(같은 처방 재방문)은 앞 30일을 읽어야 안다. 그 앞뒤만 한 번 더 읽을 범위(stats-deep-again AC-21510.1).
 * 불러오는 기간을 앞으로 넓히지 않는 것은 화면에 남는 자료와 조각이 함께 바뀌기 때문이다. from = 저장할 첫날. 첫 30일에 시작한 분이 없으면 null
 */
export function leadRange({ days }: SaveInput, from: string, today: string): DateRange | null {
  const last = addDays(from, LEAD_DAYS - 1)
  if (!days.some(({ day, again }) => compareYmd(day, last) <= 0 && again !== undefined && again.rx.length > 0)) return null
  return { from: addDays(from, -LEAD_DAYS), to: earlier(addDays(last, LEAD_DAYS), today) }
}

/**
 * 첫 30일의 같은 처방 재방문만 led(leadRange를 읽어 센 날 줄, 못 읽었으면 null)의 것으로 바꾼다. 두 번 읽는 사이에 비트가 바뀌었으면
 * 다른 날 줄과 어긋날 수 있어(또 받은 날이 30일 뒤까지 걸침) 못 읽은 것과 같게 첫 30일을 모두 뺀다(AC-21510.3)
 */
export function mendLead(save: SaveInput, from: string, led: readonly DayPayload[] | null): SaveInput {
  const last = addDays(from, LEAD_DAYS - 1)
  const to = save.days.reduce((end, { day }) => later(end, day), from)
  const both = { from, to: earlier(to, addDays(last, LEAD_DAYS)) }
  const rows = new Map(led !== null && rxCounts(led, both) === rxCounts(save.days, both) ? led.map((row) => [row.day, row]) : [])
  const mended = (row: DayPayload): DayPayload => {
    if (compareYmd(row.day, last) > 0 || row.again === undefined) return row
    const again = rows.get(row.day)?.again
    return again === undefined ? without(row, 'again') : { ...row, again }
  }
  return { ...save, days: save.days.map(mended) }
}
/** 다 끝난 날마다 처방을 받은 분 수를 이은 글(두 번 읽은 것이 같은지 견줌) */
const rxCounts = (days: readonly DayPayload[], { from, to }: DateRange) =>
  days
    .flatMap(({ day, partial, rx }) => (partial || compareYmd(day, from) < 0 || compareYmd(day, to) > 0 ? [] : [[day, ...rx.map(({ code, patients }) => `${code}=${patients}`)].join('|')]))
    .sort()
    .join('/')

// 새로 만든 줄(after30·dayRow가 만든 복사본)에서 선택 칸 하나를 뺀다(열쇠 없음 = '못 셈')
function without<T extends object>(row: T, key: keyof T): T {
  if (!(key in row)) return row
  const copy = { ...row }
  delete copy[key]
  return copy
}

// 날 줄 처방 줄에서 once 열쇠를 뺀다(null·0이 아니라 열쇠 없음 = '못 셈', AC-4409.2)
function withoutOnce(line: DayPayload['rx'][number]): DayPayload['rx'][number] {
  const copy = { ...line }
  delete copy.once
  return copy
}

function overlapOf(covered: DateRange | null, save: DateRange): DateRange | null {
  if (covered === null) return null
  const from = later(covered.from, save.from)
  const to = earlier(covered.to, save.to)
  return compareYmd(from, to) <= 0 ? { from, to } : null
}

// ── 글 ──────────────────────────────────────────────────

function timeText(plan: LoadPlan): string {
  if (plan.parts.length > 1) return `${plan.parts.length}분쯤 걸려요.`
  const days = diffDays(plan.whole.from, plan.whole.to) + 1
  if (days <= QUICK_DAYS) return '빨리 끝나요.'
  return days <= HALF_MINUTE_DAYS ? '30초쯤 걸려요.' : '1분쯤 걸려요.'
}

// 한 해 보기(stats-restore AC-17704.3): 보는 해(1월 1일부터, 이름 'YYYY년')를 비교할 해와 견주는 고르기. 해 고르기(kind 'year')는 비교할 쪽을 고르지 않아 '기간' 그대로다
const isYearView = (range: StatsRange) => range.against === true && range.current.from.endsWith('-01-01') && range.name === yearName(range.current.from)

// 단추 아래 안내 줄(AC-3301.3·AC-3301.4). 날짜 글은 비교 글처럼 해가 같으면 해 없이, 넘으면 양 끝에 해.
// 불러오기 하나로 환자·처방·매출을 함께 읽는다(stats-revenue AC-4108.1·기본값 12): 첫 줄 끝은 '…의 환자·처방·매출을 함께 읽어요.' · '…을 2년씩 n번에 나눠 읽어요.'
// 지난 기간 계획은 조각이 2년이 아니라 '2년씩 '을 뺀다(stats-view-load AC-8901.6). 한 해 보기는 '지금 보는 해(2026년)와 비교할 2025년이 든 …'
export function loadHint(today: string, range: StatsRange, plan: LoadPlan): string {
  const dates = spanLabel(plan.whole, false)
  const { span } = plan
  let head: string
  if (span === 'view') {
    const names = [range.previous.name, ...(range.lastYear === null || range.against === true ? [] : [range.lastYear.name])].join('·')
    const seen = isYearView(range) ? '해' : '기간'
    head = `지금 보는 ${seen}(${range.name})${hasFinal(seen) ? '과' : '와'} 비교할 ${names}${hasFinal(names) ? '이' : '가'} 든 ${dates}`
  } else {
    head = (span === '1y' || span === '2y') && plan.whole.from === spanFirst(today, span) ? `${dates}${SPAN_TAG[span]}` : dates
  }
  const read = plan.parts.length > 1 ? `의 환자·처방·매출을 ${plan.past ? '' : '2년씩 '}${plan.parts.length}번에 나눠 읽어요.` : '의 환자·처방·매출을 함께 읽어요.'
  const once = span === 'all' ? ' 한 번 저장한 달은 남으니 처음 한 번만 하면 돼요.' : ''
  return `${head}${read} ${timeText(plan)}${once}`
}

// '2022년 12월 – 2024년 11월' · 한 달이면 '2020년 1월'
export function monthsLabel({ from, to }: DateRange): string {
  return monthOf(from) === monthOf(to) ? monthName(from) : `${monthName(from)} – ${monthName(to)}`
}

// 나눠 읽는 중 줄(조각이 둘 이상). at = 읽는 조각의 차례(0부터)
export function progressText(plan: LoadPlan, at: number): string {
  return `비트 PC에서 읽는 중이에요 (${at + 1}/${plan.parts.length} · ${monthsLabel(plan.parts[at].save)}). 다 끝날 때까지 이 창을 닫지 마세요.`
}

// 안내 둘째 줄(stats-revenue AC-4108.1, 시안 notes.md '불러오기'). 불러올 기간·나눠 읽기와 상관없이 같다(기본값 12)
export const REVENUE_HINT = '매출은 이 가운데 아직 가져오지 않은 날만 읽어요. 처음 한 번은 한 달에 10초쯤 더 걸려요.'

// 통계 조각을 모두 저장한 뒤 매출을 읽는 중 줄(AC-4108.3). done = 읽는 덩어리의 차례(1부터), total = 덩어리 수.
// 덩어리가 둘 이상일 때만 차례를 붙인다(기본값 12). 덩어리를 세는 동안(0/0)·하나뿐이면 시안 글 그대로다
export function revenueProgressText(done: number, total: number): string {
  const order = total > 1 ? ` ${done}/${total}` : ''
  return `비트 PC에서 읽는 중이에요 (환자·처방 저장 끝 · 매출 읽는 중${order}). 다 끝날 때까지 이 창을 닫지 마세요.`
}

// 다 저장한 상자. savedTo = 저장한 끝날(오늘 진료 끝이면 오늘, 아니면 어제)
export function doneText(plan: LoadPlan, savedTo: string): [string, string] {
  const { from } = plan.whole
  const since = from.slice(5) === '01-01' ? yearName(from) : monthName(from)
  return [`${spanLabel({ from, to: savedTo }, false)}을 저장했어요.`, `이제 위쪽 기간 고르기에서 ${since}부터 어느 달·해든 볼 수 있어요.`]
}

// 멈춘 상자. done = 저장한 조각 수(1 이상, done번째 다음 조각에서 멈춤), reason = '(오류 번호 …)' 또는 확인 건수 글
export function stoppedText(plan: LoadPlan, done: number, reason: string): [string, string] {
  const saved = { from: plan.parts[done - 1].save.from, to: plan.parts[0].save.to }
  const left = { from: plan.whole.from, to: plan.parts[done].save.to }
  return [
    `${plan.parts.length}번 가운데 ${done}번째까지 저장하고 멈췄어요.`,
    `${monthsLabel(saved)}은 저장됐어요. 남은 ${monthsLabel(left)}은 [이어서 불러오기]로 읽어요. ${reason}`,
  ]
}
