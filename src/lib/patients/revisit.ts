import { addDays, compareYmd, isYmd, weekdayOf } from '@/lib/analytics/dates'
import { isClosedOn } from '@/lib/calendar/clinic'
import { privacyProblem } from '@/lib/worklog/notes'
import type { DayHours } from '@/types/clinicProfile'
import type { FollowupView, RecallView, RevisitPick, RevisitRow, RevisitSource, RevisitUndecided } from '@/types/patients'

// 리비짓 캘린더용 줄 계산(spec patients-excel REQ-9604·9605·9606·9607) [환자 자료 구역]. 순수 함수다.
// 도구가 이미 가진 보기 모양(F/U·정기 주사, 차트번호 포함)에서 줄을 골라 처음 넣는 값으로 리비짓 양식 10칸을 채운다.
// 고친 값은 화면 메모리에만 있다. 파일 바이트는 Worker가 lib/patients/excel.ts로 만든다(이 파일은 xlsx를 불러오지 않는다, AC-9608.2)

/** 리비짓 캘린더 양식(시트 Receptions) 칸 차례 그대로(AC-9606.1) */
export const REVISIT_COLUMNS = ['진료상태', '이름', '전화번호', '주민등록번호', '차트번호', '예약일자', '예약시간', '진료항목', '담당자', '메모'] as const
export type RevisitColumn = (typeof REVISIT_COLUMNS)[number]
export type RevisitTool = 'followup' | 'recall'

// ── 처음 넣는 값(AC-9607.1~9607.3) ─────────────────────────

export type RevisitDefaults = { status: string; itemInjection: string; itemFollowup: string; itemRecall: string; time: string; staff: string; memo: string; url: string }

export const REVISIT_DEFAULTS: Readonly<RevisitDefaults> = Object.freeze({
  status: '예약 예정',
  itemInjection: '주사',
  itemFollowup: '진료',
  itemRecall: '',
  time: '',
  staff: '',
  memo: '',
  url: '',
})

const STATUS_MAX = 30
const SHORT_MAX = 30 // 진료항목·담당자
const MEMO_MAX = 100
const URL_MAX = 300
const HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const SCHEME = /^[a-z][a-z\d+.-]*:\/\//i
const REVISIT_HOST = 're-visit.kr'

const isTime = (text: string) => text === '' || HHMM.test(text)

/** 리비짓 주소: 빈칸은 빈칸, https://가 없으면 붙인다. re-visit.kr·*.re-visit.kr의 https 주소만(계정·포트 없음, 300자까지). 아니면 null */
export function revisitUrl(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed === '') return ''
  const full = SCHEME.test(trimmed) ? trimmed : `https://${trimmed}`
  let url: URL
  try {
    url = new URL(full)
  } catch {
    return null
  }
  const host = url.hostname
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  if (host !== REVISIT_HOST && !host.endsWith(`.${REVISIT_HOST}`)) return null
  return url.href.length <= URL_MAX ? url.href : null
}

type TextKey = Exclude<keyof RevisitDefaults, 'url'>
// 칸마다 받는 글(앞뒤 빈칸을 뺀 값으로 본다). 개인정보 모양은 따로 본다
const FIELD_OK: Record<TextKey, (text: string) => boolean> = {
  status: (text) => text.length >= 1 && text.length <= STATUS_MAX,
  itemInjection: (text) => text.length <= SHORT_MAX,
  itemFollowup: (text) => text.length <= SHORT_MAX,
  itemRecall: (text) => text.length <= SHORT_MAX,
  time: isTime,
  staff: (text) => text.length <= SHORT_MAX,
  memo: (text) => text.length <= MEMO_MAX,
}
const TEXT_KEYS = Object.keys(FIELD_OK) as TextKey[]

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** 저장한 defaults(revisit_settings.defaults)를 읽는다. 칸마다 글·길이·모양을 보고 틀린 칸만 기본값으로 바꾼다(AC-9607.2) */
export function readRevisitDefaults(x: unknown): RevisitDefaults {
  const out: RevisitDefaults = { ...REVISIT_DEFAULTS }
  if (!isRecord(x)) return out
  for (const key of TEXT_KEYS) {
    const value = x[key]
    if (typeof value !== 'string') continue
    const text = value.trim()
    if (FIELD_OK[key](text) && !privacyProblem(text)) out[key] = text
  }
  if (typeof x.url === 'string') out.url = revisitUrl(x.url) ?? REVISIT_DEFAULTS.url
  return out
}

/** [저장] 전 검사(AC-9607.3). 처음 걸린 까닭 하나, 맞으면 null. 화면은 까닭마다 정해 둔 한 줄을 보인다(design.md 8절) */
export function checkRevisitDefaults(d: RevisitDefaults): 'status' | 'length' | 'time' | 'url' | 'private' | null {
  const text = (key: TextKey) => d[key].trim()
  if (!FIELD_OK.status(text('status'))) return 'status'
  if (!(['itemInjection', 'itemFollowup', 'itemRecall', 'staff', 'memo'] as const).every((key) => FIELD_OK[key](text(key)))) return 'length'
  if (!isTime(text('time'))) return 'time'
  if (revisitUrl(d.url) === null) return 'url'
  if (TEXT_KEYS.some((key) => privacyProblem(d[key]))) return 'private'
  return null
}

// ── 표시 열쇠·넣을 날짜(AC-9606.3·9604.3) ───────────────────

/** '리비짓에 넣음' 표시 열쇠: 원래 줄 열쇠 앞에 v| (연락함 f|·r|와 따로) */
export const revisitMarkKey = (key: string) => `v|${key}`

export type RevisitRange = { from: string; to: string }

/** 처음 넣을 날짜: 오늘 다음 날 ~ 30일 뒤 */
export function revisitRange(today: string): RevisitRange {
  return { from: addDays(today, 1), to: addDays(today, 30) }
}

// ── 줄 고르기(AC-9604.4·9605.7) ─────────────────────────────

/** 끝이 시작보다 앞이면 시작 하루(AC-9604.3) */
const inRange = (day: string, range: RevisitRange) => {
  const to = compareYmd(range.to, range.from) < 0 ? range.from : range.to
  return compareYmd(range.from, day) <= 0 && compareYmd(day, to) <= 0
}

const byDateThenName = (a: RevisitSource, b: RevisitSource) =>
  compareYmd(a.date, b.date) || a.name.localeCompare(b.name, 'ko') || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/**
 * 넣을 줄 고르기. F/U는 예정(조건부 아님)이고 다음 날짜가 넣을 날짜 안인 줄과 날짜 미정 줄, 정기 주사는 다음 예정일이 넣을 날짜 안인 줄.
 * 차례는 예약일자 → 이름. unsentOnly면 '리비짓에 넣음'(revisit 참) 줄을 빼고 그 수를 hidden에 센다(넣을 날짜 밖 줄은 세지 않는다)
 */
export function revisitSource(tool: 'followup', view: Pick<FollowupView, 'rows' | 'undecided'>, range: RevisitRange, unsentOnly: boolean): RevisitPick
export function revisitSource(tool: 'recall', view: Pick<RecallView, 'rows'>, range: RevisitRange, unsentOnly: boolean): RevisitPick
export function revisitSource(
  tool: RevisitTool,
  view: Pick<FollowupView, 'rows' | 'undecided'> | Pick<RecallView, 'rows'>,
  range: RevisitRange,
  unsentOnly: boolean,
): RevisitPick {
  let hidden = 0
  const keep = (row: { revisit?: boolean }) => {
    if (unsentOnly && row.revisit === true) {
      hidden += 1
      return false
    }
    return true
  }
  if (tool === 'followup') {
    const fu = view as Pick<FollowupView, 'rows' | 'undecided'>
    const rows = fu.rows
      .filter((row) => row.plan === '예정' && inRange(row.next, range))
      .filter(keep)
      .map((row): RevisitSource => ({ key: row.key, name: row.name, phone: row.phone, chart: row.chart, date: row.next, visitKind: row.visitKind, label: '', note: row.evidence }))
    const undecided = fu.undecided
      .filter(keep)
      .map((row): RevisitUndecided => ({ key: row.key, name: row.name, phone: row.phone, chart: row.chart, lastVisit: row.lastVisit, note: row.evidence }))
    return { rows: rows.sort(byDateThenName), undecided, hidden }
  }
  const rows = (view as Pick<RecallView, 'rows'>).rows
    .filter((row) => inRange(row.due, range))
    .filter(keep)
    .map((row): RevisitSource => ({ key: row.key, name: row.name, phone: row.phone, chart: row.chart, date: row.due, visitKind: null, label: row.label, note: row.evidence }))
  return { rows: rows.sort(byDateThenName), undecided: [], hidden }
}

// ── 10칸 채우기(AC-9604.5·9605.2·9605.7) ───────────────────

const DASH_OR_SPACE = /[\s\-－—–―‐‑−ㅡ]/g

/** 전화는 줄표·빈칸을 뺀 글(01000001101) */
export function phoneDigits(phone: string): string {
  return phone.replace(DASH_OR_SPACE, '')
}

/** 휴대폰: 줄표·빈칸을 뺀 값이 01[016789]로 시작하는 10~11자리(AC-9605.4) */
export function isMobile(phone: string): boolean {
  return /^01[016789]\d{7,8}$/.test(phoneDigits(phone))
}

const cellsOf = (d: RevisitDefaults, over: Partial<Record<RevisitColumn, string>>): Record<RevisitColumn, string> => ({
  진료상태: d.status,
  이름: '',
  전화번호: '',
  주민등록번호: '',
  차트번호: '',
  예약일자: '',
  예약시간: d.time,
  진료항목: '',
  담당자: d.staff,
  메모: d.memo,
  ...over,
})

const rowOf = (id: string, key: string | null, cells: Record<RevisitColumn, string>, note: string): RevisitRow => ({ id, key, cells, initial: { ...cells }, note })

/** 명단 줄 하나를 10칸으로(AC-9604.5). 주민등록번호는 웹앱이 읽지 않아 늘 빈칸 */
export function revisitRow(source: RevisitSource, d: RevisitDefaults, tool: RevisitTool): RevisitRow {
  const item = tool === 'recall' ? d.itemRecall || source.label : source.visitKind === '주사' ? d.itemInjection : d.itemFollowup
  const cells = cellsOf(d, { 이름: source.name, 전화번호: phoneDigits(source.phone), 차트번호: source.chart, 예약일자: source.date, 진료항목: item })
  return rowOf(source.key, source.key, cells, source.note)
}

/** [줄 더하기] 새 줄(AC-9605.2): 진료상태·예약시간·담당자·메모만 처음 넣는 값. 표시하지 않는 줄이라 열쇠가 없다 */
export function blankRevisitRow(id: string, d: RevisitDefaults): RevisitRow {
  return rowOf(id, null, cellsOf(d, {}), '')
}

/** 날짜 미정에서 [넣기]한 줄(AC-9605.7): 예약일자 = 고른 날, 진료항목 = 'F/U 구분이 F/U' 값 */
export function undecidedRevisitRow(u: RevisitUndecided, day: string, d: RevisitDefaults): RevisitRow {
  const cells = cellsOf(d, { 이름: u.name, 전화번호: phoneDigits(u.phone), 차트번호: u.chart, 예약일자: day, 진료항목: d.itemFollowup })
  return rowOf(u.key, u.key, cells, u.note)
}

/** 파일에 쓰는 10칸 글(REVISIT_COLUMNS 차례). 원장님이 쓴 말·근거 문구는 넣지 않는다(AC-9606.1) */
export function revisitCells(row: Pick<RevisitRow, 'cells'>): string[] {
  return REVISIT_COLUMNS.map((column) => row.cells[column])
}

// ── 쉬는 날·칸 문제(AC-9605.3·9605.6) ───────────────────────

/** 병원 정보의 요일 진료시간(월~일, null = 휴진 요일)·휴진일. 병원 정보를 못 읽었거나 없으면 null(일요일만 본다) */
export type ClosedInfo = { hours: DayHours[]; closedDates: string[] } | null

const SUNDAY = 7 // weekdayOf: 1=월 … 7=일
const NEXT_OPEN_DAYS = 60

/** 일요일이거나 휴진일·휴진 요일(예약 탭 '휴진'과 같은 isClosedOn). 날짜가 아닌 글은 거짓 */
export function isOffDay(day: string, closed: ClosedInfo): boolean {
  if (!isYmd(day)) return false
  if (weekdayOf(day) === SUNDAY) return true
  return closed !== null && isClosedOn({ days: closed.hours, closedDates: closed.closedDates }, day)
}

/** [다음 진료일로]: 그 날 다음부터 60일 안에서 쉬는 날이 아닌 첫날. 없거나 날짜가 아니면 null */
export function nextOpenDay(day: string, closed: ClosedInfo): string | null {
  if (!isYmd(day)) return null
  for (let n = 1; n <= NEXT_OPEN_DAYS; n += 1) {
    const next = addDays(day, n)
    if (!isOffDay(next, closed)) return next
  }
  return null
}

/** 받기를 막는 칸(칸 차례): 이름 빈칸 · 예약일자가 있는 날짜(YYYY-MM-DD)가 아님 · 예약시간이 빈칸·HH:MM이 아님. 앞뒤 빈칸은 빼고 본다 */
export function revisitProblems(cells: Record<RevisitColumn, string>): RevisitColumn[] {
  const problems: RevisitColumn[] = []
  if (cells.이름.trim() === '') problems.push('이름')
  if (!isYmd(cells.예약일자.trim())) problems.push('예약일자')
  if (!isTime(cells.예약시간.trim())) problems.push('예약시간')
  return problems
}
