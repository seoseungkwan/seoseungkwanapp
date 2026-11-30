import { todayInKorea, weekdayOf } from '@/lib/analytics/dates'
import type { RevisitCounts, RevisitPlan, RevisitRun, RevisitRunKind } from '@/types/revisit'

// 리비짓 넣기 화면 글(spec revisit-sync design.md 3-2 text.ts · 9절 — 시안 docs/mockups/revisit-sync 글 그대로).
// 숫자 · 날짜 · 오류 번호만 받는다(환자 값 없음). 날짜는 dates.ts, 시각은 Asia/Seoul로 읽어 PC 시간대와 상관없다.
// 굵게가 섞인 글(lastLine · firstLead)은 글 조각 목록이다 — 홀수 자리(1, 3, …)를 굵게 그린다.
// 그림이 앞에 붙는 줄(넣었어요 · 처음 1년 넣기 끝)은 머리 글(REVISIT_TEXT)과 뒤 글(…Tail, 빈칸으로 시작)로 나눈다.

/** 굵게 섞인 글: 짝수 자리 보통, 홀수 자리 굵게 */
export type RichText = readonly string[]

export const REVISIT_TEXT = {
  notYet: '아직 넣지 않았어요.',
  failedSince: '그 뒤로 못 넣음',
  busy: '지금 다른 넣기가 돌고 있어요. 잠시 뒤 다시 눌러 주세요.',
  reading: '넣는 중… 비트에서 읽는 중',
  done: '넣었어요',
  firstRunning: '처음 1년 넣는 중',
  firstPaused: '처음 1년 넣기 멈춤',
  firstPausedNote: '[이어 넣기]를 누르거나 내일 처음 열 때 이어 넣어요.',
  firstNote: '비트 PC에서 웹앱을 닫으면 멈추고, 다시 열면 멈춘 묶음부터 이어 넣어요. 진료 중에도 넣을 수 있지만 비트가 조금 느려질 수 있어요.',
  firstDone: '처음 1년 넣기 끝',
  recordsNote:
    '기록은 숫자만 남아요. 누가 빠졌는지는 리비짓이 알려 주지 않아요 — 휴대폰 번호가 없는 분은 비트에서 번호를 넣으면 다음 넣기 때 들어가요.',
} as const

/** 최근 기록 표 머리(AC-9705.5) */
export const RECORD_HEADS = Object.freeze(['온 날', '넣은 때', '어떻게', '보낸 분', '새로', '고침', '그대로', '뺀 분', '꼬리표만 바뀜'] as const)

const WEEKDAY = ['월', '화', '수', '목', '금', '토', '일'] // weekdayOf 1=월 … 7=일
const MINUTE_MS = 60_000

// h23: 자정을 '24:00'이 아니라 '00:00'으로
const KOREA_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

// ── 숫자 · 날짜 ───────────────────────────────────────────

/** 천 단위 쉼표(AC-9705.6) */
export function comma(n: number): string {
  const [whole, fraction] = String(Math.abs(n)).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${n < 0 ? '-' : ''}${grouped}${fraction === undefined ? '' : `.${fraction}`}`
}

function instant(at: string | Date): Date | null {
  const date = typeof at === 'string' ? new Date(at) : at
  return Number.isNaN(date.getTime()) ? null : date
}

const monthDay = (ymd: string) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`
const hmOf = (at: Date) => {
  const parts = Object.fromEntries(KOREA_TIME.formatToParts(at).map((p) => [p.type, p.value]))
  return `${parts.hour}:${parts.minute}`
}

/** 한국 시각 'HH:MM'. 못 읽으면 빈 글 */
export function hmText(at: string | Date): string {
  const date = instant(at)
  return date === null ? '' : hmOf(date)
}

/** 'M월 D일 HH:MM'(한국 시각). 못 읽으면 빈 글 */
export function atText(at: string | Date): string {
  const date = instant(at)
  return date === null ? '' : `${monthDay(todayInKorea(date))} ${hmOf(date)}`
}

/** 'M월 D일 (요일) HH:MM'(한국 시각). 못 읽으면 빈 글 */
export function atWeekText(at: string | Date): string {
  const date = instant(at)
  return date === null ? '' : `${dayText(todayInKorea(date))} ${hmOf(date)}`
}

/** 'YYYY-MM-DD' → 'M월 D일 (요일)' */
export function dayText(ymd: string): string {
  return `${monthDay(ymd)} (${WEEKDAY[weekdayOf(ymd) - 1]})`
}

/** 'YYYY-MM-DD' → 'YYYY년 M월 D일' */
export function longDayText(ymd: string): string {
  return `${ymd.slice(0, 4)}년 ${monthDay(ymd)}`
}

// ── 기록 한 줄의 말 ───────────────────────────────────────

const HOW: Record<RevisitRunKind, string> = { open: '그날 처음 열 때', evening: '저녁 넣기', first: '처음 1년 넣기', manual: '지금 넣기' }

/** 어떻게(AC-9705.1 · 9절). 멈춘 줄은 뒤에 ' (멈춤)' */
export function howText(kind: RevisitRunKind, stopped = false): string {
  return `${HOW[kind]}${stopped ? ' (멈춤)' : ''}`
}

/** 온 날: 처음 1년 '지난 1년' · 하루 · 'A ~ B' · 기간 없음(꼬리표만) '—' */
export function cameText(run: Pick<RevisitRun, 'kind' | 'from' | 'to'>): string {
  if (run.kind === 'first') return '지난 1년'
  if (run.from === null || run.to === null) return '—'
  return run.from === run.to ? dayText(run.from) : `${dayText(run.from)} ~ ${dayText(run.to)}`
}

const REASON: Record<string, string> = {
  'E-REVISIT-KEY': '열쇠를 받지 않음',
  'E-REVISIT-IP': '인터넷 주소가 막힘',
  'E-REVISIT-HOSPITAL': '리비짓 병원 번호가 맞지 않음',
  'E-REVISIT-BUSY': '리비짓이 바빴음',
  'E-REVISIT-NET': '리비짓에 닿지 못함',
  'E-REVISIT-TIMEOUT': '리비짓 답이 늦음',
  'E-REVISIT-FAILED': '리비짓이 끝내지 못함',
  'E-REVISIT-TAGS': '비트에서 꼬리표 조건을 못 봄',
  'E-REVISIT-NOKEY': '이 PC에 열쇠가 없음',
}

/** 실패 까닭(9절 표). 그 밖 번호는 '오류' */
export function failReason(code: string): string {
  return Object.hasOwn(REASON, code) ? REASON[code] : '오류'
}

/** 기록 표 합친 칸(AC-9705.5) */
export function failCell(code: string): string {
  return `넣지 못함 —${failReason(code)} (${code})`
}

/** [지금 넣기] 끝 줄의 실패(9절) */
export function failLine(code: string): string {
  return `넣지 못했어요 — ${failReason(code)} (${code})`
}

/** 보낸 분 = 새로 + 고침 + 그대로 + 휴대폰 없음 + 안 받음(AC-9705.2) */
export function sentOf(c: RevisitCounts): number {
  return c.created + c.updated + c.same + c.noPhone + c.rejected
}

/** 뺀 분 = 휴대폰 없음 + 안 받음 */
export function droppedOf(c: RevisitCounts): number {
  return c.noPhone + c.rejected
}

/** 넣은 때: 끝난 줄은 끝난 때(없으면 시작한 때) */
const putAt = (run: Pick<RevisitRun, 'startedAt' | 'finishedAt'>) => run.finishedAt ?? run.startedAt

/** 마지막 넣기 줄(AC-9705.1): '마지막으로 넣은 때 ' **때** ' · 어떻게 · ' **온 날** '에 온 분' */
export function lastLine(run: Pick<RevisitRun, 'kind' | 'from' | 'to' | 'startedAt' | 'finishedAt' | 'stopped'>): RichText {
  return ['마지막으로 넣은 때 ', atText(putAt(run)), ` · ${howText(run.kind, run.stopped)} · `, cameText(run), '에 온 분']
}

export type RevisitTile = { label: string; value: string; sub: string; warn: boolean }

/** 네 칸(AC-9705.2) — 값 뒤 '명'은 화면이 작게 붙인다 */
export function tileTexts(c: RevisitCounts): RevisitTile[] {
  return [
    { label: '보낸 분', value: comma(sentOf(c)), sub: `그 가운데 꼬리표만 바뀐 분 ${comma(c.tagOnly)}`, warn: false },
    { label: '넣은 분 (새로)', value: comma(c.created), sub: '리비짓에 처음 생긴 분', warn: false },
    { label: '고친 분', value: comma(c.updated), sub: '마지막 내원일 · 꼬리표 등을 고침', warn: false },
    { label: '뺀 분', value: comma(droppedOf(c)), sub: `휴대폰 없음 ${comma(c.noPhone)} · 리비짓이 안 받음 ${comma(c.rejected)}`, warn: true },
  ]
}

// ── [지금 넣기] 줄 ────────────────────────────────────────

export type RunningCounts = { visit: number; tagOnly: number; batchesDone: number; batchesTotal: number }

/** 넣는 중 줄(AC-9705.4). 미리 세기 전(null)은 '비트에서 읽는 중', 묶음은 지금 보내는 차례 */
export function runningLine(p: RunningCounts | null): string {
  if (p === null) return REVISIT_TEXT.reading
  const now = Math.min(p.batchesDone + 1, p.batchesTotal)
  return `넣는 중… 오늘 온 분 ${comma(p.visit)}명 + 꼬리표가 바뀐 분 ${comma(p.tagOnly)}명 · 묶음 ${comma(now)} / ${comma(p.batchesTotal)}`
}

/** 뺀 분 까닭(9절): 휴대폰만 · 안 받음만 · 둘 다 */
function dropReason(c: RevisitCounts): string {
  if (c.noPhone > 0 && c.rejected > 0) return `: 휴대폰 번호 없음 ${comma(c.noPhone)} · 리비짓이 받지 않음 ${comma(c.rejected)}`
  return c.noPhone > 0 ? ': 휴대폰 번호 없음' : ': 리비짓이 받지 않음'
}

/** 끝 줄 '넣었어요'(체크 그림) 뒤 글(AC-9705.4 · 9절): ' — HH:MM · 보낸 분 n (새로 · 고침[ · 그대로][ · 뺀 분 d: 까닭])' */
export function doneTail(at: string | Date, c: RevisitCounts): string {
  const dropped = droppedOf(c)
  const same = c.same > 0 ? ` · 그대로 ${comma(c.same)}` : ''
  const drop = dropped > 0 ? ` · 뺀 분 ${comma(dropped)}${dropReason(c)}` : ''
  return ` — ${hmText(at)} · 보낸 분 ${comma(sentOf(c))} (새로 ${comma(c.created)} · 고침 ${comma(c.updated)}${same}${drop})`
}

// ── 처음 1년 상자 ─────────────────────────────────────────

/** 머리 글(AC-9706.2): 'YYYY년 M월 D일 ~ YYYY년 M월 D일에 온 분 ' **n명** '을 500명씩 넣고 있어요' */
export function firstLead(from: string, to: string, planned: number): RichText {
  return [`${longDayText(from)} ~ ${longDayText(to)}에 온 분 `, `${comma(planned)}명`, '을 500명씩 넣고 있어요']
}

/** '{보냄} / {미리 센 수}명' */
export function firstProgress(sent: number, planned: number): string {
  return `${comma(sent)} / ${comma(planned)}명`
}

/** 남은 시간(9절): (지금 − 시작) ÷ 끝낸 묶음 × 남은 묶음, 분 올림 · 1분 아래면 1분 · 끝낸 묶음이 0이면 '세는 중' */
export function remainText(startedAt: string | Date, now: Date, done: number, total: number): string {
  const start = instant(startedAt)
  if (start === null || done <= 0) return '남은 시간 세는 중'
  const left = ((now.getTime() - start.getTime()) / done) * Math.max(0, total - done)
  return `남은 시간 ${comma(Math.max(1, Math.ceil(left / MINUTE_MS)))}분쯤`
}

/** '묶음 {끝낸} / {전체} · 남은 시간 …' */
export function firstBatchLine(done: number, total: number, startedAt: string | Date, now: Date): string {
  return `묶음 ${comma(done)} / ${comma(total)} · ${remainText(startedAt, now, done, total)}`
}

/** '새로 c · 고침 u · 뺀 분 d (휴대폰 번호 없음 a · 리비짓이 받지 않음 b)' — 0도 적는다 */
export function firstCounts(c: RevisitCounts): string {
  return `새로 ${comma(c.created)} · 고침 ${comma(c.updated)} · 뺀 분 ${comma(droppedOf(c))} (휴대폰 번호 없음 ${comma(c.noPhone)} · 리비짓이 받지 않음 ${comma(c.rejected)})`
}

/** '처음 1년 넣기 끝'(체크 그림) + **때**(atWeekText) 뒤 글(AC-9706.5): ' · {보냄}명 (새로 c · 뺀 분 d)' */
export function firstDoneTail(c: RevisitCounts): string {
  return ` · ${comma(sentOf(c))}명 (새로 ${comma(c.created)} · 뺀 분 ${comma(droppedOf(c))})`
}

// ── 최근 기록 표 ──────────────────────────────────────────

export type RecordRow = { fail: false; cells: string[] } | { fail: true; cells: string[]; note: string }

/** 넣은 때: 끝난 줄은 끝난 때, 넣는 중이면 '오늘 HH:MM ~'(오늘 시작이 아니면 'M월 D일 HH:MM ~') */
function putAtCell(run: RevisitRun, today: string): string {
  if (run.finishedAt !== null) return atText(run.finishedAt)
  const start = instant(run.startedAt)
  if (start === null) return ''
  return `${todayInKorea(start) === today ? `오늘 ${hmOf(start)}` : atText(start)} ~`
}

/**
 * 기록 표 한 줄(AC-9705.5). 오류로 끝난 줄은 앞 세 칸 + 합친 칸 글(note).
 * 처음 1년 줄은 꼬리표만 바뀜 '—', 넣는 중인 처음 1년 줄은 보낸 분 '{보냄} / {미리 센 수}'
 */
export function recordRow(run: RevisitRun, today: string): RecordRow {
  const head = [cameText(run), putAtCell(run, today), howText(run.kind, run.stopped)]
  if (run.error !== null) return { fail: true, cells: head, note: failCell(run.error) }
  const c = run.counts
  const first = run.kind === 'first'
  const sent = first && run.finishedAt === null && run.planned !== null ? `${comma(sentOf(c))} / ${comma(run.planned)}` : comma(sentOf(c))
  return {
    fail: false,
    cells: [...head, sent, comma(c.created), comma(c.updated), comma(c.same), comma(droppedOf(c)), first ? '—' : comma(c.tagOnly)],
  }
}

// ── '언제 · 무엇을 넣나요' 카드 ───────────────────────────

/** 접힌 머리 요약(AC-9707.1 · 9절) */
export function cardSummary(s: Pick<RevisitPlan, 'autoOn' | 'firstOpenOn' | 'eveningOn' | 'eveningAt'>): string {
  if (!s.autoOn) return '저절로 넣기 꺼짐 · 보내는 칸 9개'
  const open = s.firstOpenOn ? ' · 그날 처음 열 때' : ''
  const evening = s.eveningOn ? ` · 저녁 ${s.eveningAt}` : ''
  return `저절로 넣기 켜짐${open}${evening} · 보내는 칸 9개`
}
