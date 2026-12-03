import { addDays, isYmd, weekdayOf } from '@/lib/analytics/dates'
import { isClosedOn } from '@/lib/calendar/clinic'
import { privacyProblem } from '@/lib/worklog/notes'
import type { DayHours } from '@/types/clinicProfile'
import type { FollowupView, RecallView, RevisitGcalRow, RevisitPick, RevisitRow, RevisitSource, RevisitUndecided } from '@/types/patients'

// 리비짓 캘린더용 줄 계산(spec revisit-day REQ-8602·8603·8604, 바탕 patients-excel) [환자 자료 구역]. 순수 함수다.
// 도구가 이미 가진 보기 모양(F/U·정기 주사, 차트번호 포함)에서 넣을 날짜 하루의 줄을 골라 처음 넣는 값으로
// 리비짓 '엑셀 업로드(날짜 지정)' 양식 7칸을 채운다. 고친 값은 화면 메모리에만 있다.
// 파일 바이트는 Worker가 lib/patients/revisitExcel.ts로 만든다(이 파일은 화면 묶음에 들어가 xlsx·fflate·revisitExcel을 불러오지 않는다)

/** 리비짓 '엑셀 업로드(날짜 지정)' 양식 1번째 줄 칸 차례 그대로(AC-8601.1). 날짜 칸이 없어 파일 하나 = 하루치다 */
export const REVISIT_COLUMNS = ['환자명', '전화번호', '주민등록번호', '차트번호', '예약시간', '진료항목', '담당자'] as const
export type RevisitColumn = (typeof REVISIT_COLUMNS)[number]
export type RevisitTool = 'followup' | 'recall' | 'gcal'

/** 주민등록번호 칸: 리비짓 양식 예시 값(실제 번호가 아님). 웹앱은 비트 주민번호를 읽지 않는다(spec revisit-gcal AC-9006.1) */
export const REVISIT_RRN = '930710-1'

// ── 처음 넣는 값(AC-8604.1~8604.3) ─────────────────────────

export type RevisitDefaults = { itemInjection: string; itemFollowup: string; itemRecall: string; time: string; staff: string; url: string }

export const REVISIT_DEFAULTS: Readonly<RevisitDefaults> = Object.freeze({
  itemInjection: '주사',
  itemFollowup: '진료',
  itemRecall: '',
  time: '',
  staff: '',
  url: '',
})

const SHORT_MAX = 30 // 진료항목·담당자
const URL_MAX = 300
const HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const SCHEME = /^[a-z][a-z\d+.-]*:\/\//i
const REVISIT_HOST = 're-visit.kr'

/** 예약시간 글: 빈칸(리비짓 '시간 미정') 또는 HH:MM(00:00~23:59). 앞뒤 빈칸은 부르는 쪽이 뺀다 */
export const isRevisitTime = (text: string): boolean => text === '' || HHMM.test(text)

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
  itemInjection: (text) => text.length <= SHORT_MAX,
  itemFollowup: (text) => text.length <= SHORT_MAX,
  itemRecall: (text) => text.length <= SHORT_MAX,
  time: isRevisitTime,
  staff: (text) => text.length <= SHORT_MAX,
}
const TEXT_KEYS = Object.keys(FIELD_OK) as TextKey[]

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/**
 * 저장한 defaults(revisit_settings.defaults)를 읽는다. 칸마다 글·길이·모양을 보고 틀린 칸만 기본값으로 바꾼다.
 * 옛 칸(status·memo)과 모르는 칸은 버린다(AC-8604.2)
 */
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

/** [저장] 전 검사(AC-8604.3). 처음 걸린 까닭 하나, 맞으면 null. 화면은 까닭마다 정해 둔 한 줄을 보인다 */
export function checkRevisitDefaults(d: RevisitDefaults): 'length' | 'time' | 'url' | 'private' | null {
  const text = (key: TextKey) => d[key].trim()
  if (!(['itemInjection', 'itemFollowup', 'itemRecall', 'staff'] as const).every((key) => FIELD_OK[key](text(key)))) return 'length'
  if (!isRevisitTime(text('time'))) return 'time'
  if (revisitUrl(d.url) === null) return 'url'
  if (TEXT_KEYS.some((key) => privacyProblem(d[key]))) return 'private'
  return null
}

// ── 표시 열쇠·넣을 날짜(AC-9606.3·8602.1) ───────────────────

/** '리비짓에 넣음' 표시 열쇠: 원래 줄 열쇠 앞에 v| (연락함 f|·r|와 따로) */
export const revisitMarkKey = (key: string) => `v|${key}`

/** 처음 넣을 날짜: 오늘 다음 날 하루(AC-8602.1) */
export function revisitDay(today: string): string {
  return addDays(today, 1)
}

// ── 줄 고르기(AC-8602.2) ────────────────────────────────────

const byName = (a: RevisitSource, b: RevisitSource) => a.name.localeCompare(b.name, 'ko') || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/**
 * 넣을 줄 고르기. F/U는 예정(조건부 아님)이고 다음 날짜가 넣을 날짜 day인 줄과 날짜 미정 줄(날짜와 상관없이), 정기 주사는 다음 예정일이 day인 줄.
 * 차례는 이름 → 줄 열쇠. unsentOnly면 '리비짓에 넣음'(revisit 참) 줄을 빼고 그 수를 hidden에 센다(day가 아닌 줄은 세지 않고, 날짜 미정에서 뺀 줄은 센다)
 */
export function revisitSource(tool: 'followup', view: Pick<FollowupView, 'rows' | 'undecided'>, day: string, unsentOnly: boolean): RevisitPick
export function revisitSource(tool: 'recall', view: Pick<RecallView, 'rows'>, day: string, unsentOnly: boolean): RevisitPick
export function revisitSource(
  tool: RevisitTool,
  view: Pick<FollowupView, 'rows' | 'undecided'> | Pick<RecallView, 'rows'>,
  day: string,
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
      .filter((row) => row.plan === '예정' && row.next === day)
      .filter(keep)
      .map((row): RevisitSource => ({ key: row.key, name: row.name, phone: row.phone, chart: row.chart, date: row.next, visitKind: row.visitKind, label: '', note: row.evidence }))
    const undecided = fu.undecided
      .filter(keep)
      .map((row): RevisitUndecided => ({ key: row.key, name: row.name, phone: row.phone, chart: row.chart, lastVisit: row.lastVisit, note: row.evidence }))
    return { rows: rows.sort(byName), undecided, hidden }
  }
  const rows = (view as Pick<RecallView, 'rows'>).rows
    .filter((row) => row.due === day)
    .filter(keep)
    .map((row): RevisitSource => ({ key: row.key, name: row.name, phone: row.phone, chart: row.chart, date: row.due, visitKind: null, label: row.label, note: row.evidence }))
  return { rows: rows.sort(byName), undecided: [], hidden }
}

// ── 7칸 채우기(AC-8603.2) ──────────────────────────────────

const DASH_OR_SPACE = /[\s\-－—–―‐‑−ㅡ]/g

/** 전화는 줄표·빈칸을 뺀 글(01000001101) */
export function phoneDigits(phone: string): string {
  return phone.replace(DASH_OR_SPACE, '')
}

/** 휴대폰: 줄표·빈칸을 뺀 값이 01[016789]로 시작하는 10~11자리(AC-9605.4) */
export function isMobile(phone: string): boolean {
  return /^01[016789]\d{7,8}$/.test(phoneDigits(phone))
}

// 모든 줄(명단 · 날짜 미정 · 줄 더하기 · 구글 예약)의 주민등록번호는 REVISIT_RRN. 처음 채운 값이라 파란 칸이 아니다(AC-9006.1)
const cellsOf = (d: RevisitDefaults, over: Partial<Record<RevisitColumn, string>>): Record<RevisitColumn, string> => ({
  환자명: '',
  전화번호: '',
  주민등록번호: REVISIT_RRN,
  차트번호: '',
  예약시간: d.time,
  진료항목: '',
  담당자: d.staff,
  ...over,
})

const rowOf = (id: string, key: string | null, cells: Record<RevisitColumn, string>, note: string): RevisitRow => ({ id, key, cells, initial: { ...cells }, note })

/** 명단 줄 하나를 7칸으로(AC-8603.2). 주민등록번호는 웹앱이 읽지 않아 늘 REVISIT_RRN(AC-9006.1). source.date는 고르기에만 쓰고 칸에 넣지 않는다 */
export function revisitRow(source: RevisitSource, d: RevisitDefaults, tool: RevisitTool): RevisitRow {
  const item = tool === 'recall' ? d.itemRecall || source.label : source.visitKind === '주사' ? d.itemInjection : d.itemFollowup
  const cells = cellsOf(d, { 환자명: source.name, 전화번호: phoneDigits(source.phone), 차트번호: source.chart, 진료항목: item })
  return rowOf(source.key, source.key, cells, source.note)
}

/** [줄 더하기] 새 줄(AC-8603.2): 예약시간·담당자만 처음 넣는 값. 표시하지 않는 줄이라 열쇠가 없다 */
export function blankRevisitRow(id: string, d: RevisitDefaults): RevisitRow {
  return rowOf(id, null, cellsOf(d, {}), '')
}

/** 날짜 미정에서 [넣기]한 줄(AC-8603.6): 진료항목 = 'F/U 구분이 F/U' 값. 넣을 날짜는 파일 하나 = 하루라 칸에 없다 */
export function undecidedRevisitRow(u: RevisitUndecided, d: RevisitDefaults): RevisitRow {
  const cells = cellsOf(d, { 환자명: u.name, 전화번호: phoneDigits(u.phone), 차트번호: u.chart, 진료항목: d.itemFollowup })
  return rowOf(u.key, u.key, cells, u.note)
}

/**
 * 구글 예약 줄 하나를 7칸으로(spec revisit-gcal AC-9005.3): 예약시간 = 가장 이른 시간, 진료항목 = 예약 종류 이름,
 * 담당자만 처음 넣는 값(처음 넣는 값의 예약시간·진료항목은 쓰지 않는다). fu = 같은 날 F/U에도 있음, missed = Worker가 번호를 못 찾음
 */
export function gcalRevisitRow(row: RevisitGcalRow, d: RevisitDefaults): RevisitRow {
  const cells = cellsOf(d, { 환자명: row.name, 전화번호: phoneDigits(row.phone), 차트번호: row.chart, 예약시간: row.time, 진료항목: row.items })
  return { ...rowOf(row.key, row.key, cells, row.note), fu: row.fu, missed: phoneDigits(row.phone) === '' }
}

/** 파일에 쓰는 7칸 글(REVISIT_COLUMNS 차례). 원장님이 쓴 말·근거 문구는 넣지 않는다(AC-8603.1) */
export function revisitCells(row: Pick<RevisitRow, 'cells'>): string[] {
  return REVISIT_COLUMNS.map((column) => row.cells[column])
}

// ── 쉬는 날·칸 문제(AC-8602.4·8603.4) ───────────────────────

/** 병원 정보의 요일 진료시간(월~일, null = 휴진 요일)·휴진일. 병원 정보를 못 읽었거나 없으면 null(일요일만 본다) */
export type ClosedInfo = { hours: DayHours[]; closedDates: string[] } | null

const SUNDAY = 7 // weekdayOf: 1=월 … 7=일

/** 일요일이거나 휴진일·휴진 요일(예약 탭 '휴진'과 같은 isClosedOn). 날짜가 아닌 글은 거짓 */
export function isOffDay(day: string, closed: ClosedInfo): boolean {
  if (!isYmd(day)) return false
  if (weekdayOf(day) === SUNDAY) return true
  return closed !== null && isClosedOn({ days: closed.hours, closedDates: closed.closedDates }, day)
}

/**
 * 받기를 막는 칸(칸 차례, AC-8603.4·AC-9006.3): 환자명 빈칸 · 전화번호가 빈칸이거나 줄표·빈칸뿐 · 예약시간이 빈칸·HH:MM이 아님.
 * 앞뒤 빈칸은 빼고 본다. 휴대폰이 아닌 번호는 막지 않는다(알림만)
 */
export function revisitProblems(cells: Record<RevisitColumn, string>): RevisitColumn[] {
  const problems: RevisitColumn[] = []
  if (cells.환자명.trim() === '') problems.push('환자명')
  if (phoneDigits(cells.전화번호) === '') problems.push('전화번호')
  if (!isRevisitTime(cells.예약시간.trim())) problems.push('예약시간')
  return problems
}

// ── 파일 이름(AC-8601.5) ───────────────────────────────────

const EXCEL_NAME: Record<RevisitTool, string> = { followup: 'FU', recall: '정기주사', gcal: '예약' }

/**
 * 리비짓_FU_{넣을 날짜}.xlsx · 리비짓_정기주사_{넣을 날짜}.xlsx · 리비짓_예약_{넣을 날짜}.xlsx(AC-9005.8).
 * 날짜(YYYY-MM-DD)가 아니면 날짜를 넣지 않는다(환자 값이 이름에 들어가지 않게)
 */
export function revisitExcelName(tool: RevisitTool, day: string): string {
  const prefix = `리비짓_${EXCEL_NAME[tool]}`
  return `${isYmd(day) ? `${prefix}_${day}` : prefix}.xlsx`
}
