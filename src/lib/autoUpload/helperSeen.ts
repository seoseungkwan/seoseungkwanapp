import { diffDays, todayInKorea } from '@/lib/analytics/dates'
import { compareVersions } from '@/lib/bridge/handshake'
import { LATEST_UIS_HELPER } from '@/lib/bridge/uisVersions'
import { AUTO_HELPER, LATEST_HELPER } from '@/lib/bridge/versions'
import type { EmrKind } from '@/types/clinicProfile'

// 가입 승인 '승인' 표의 '도우미' 칸 셈과 글 (specs/helper-status REQ-18403, 시안 docs/mockups/helper-status · 의사랑은 specs/uis-helper-status REQ-20503).
// 네트워크 · 저장소를 쓰지 않는다. 날짜는 dates.ts, 시각은 Asia/Seoul로 읽어 PC 시간대와 상관없다

/** 그 병원 PC가 마지막으로 연결됐을 때의 도우미 판과 때(DB가 준 ISO 글자) */
export type HelperSeen = { version: string; seenAt: string }

/** 도우미가 있는 프로그램. 도우미도 판 번호도 서로 다르다 */
export type HelperEmr = Extract<EmrKind, 'bit' | 'uisarang'>

/** new = 가장 새 판, old = 저절로 바뀌는 옛 판, manual = 손으로 한 번 설치해야 하는 판 */
export type HelperKind = 'new' | 'old' | 'manual'

/** 이만큼 지난 날부터 '연결 없음'으로 알린다(주말 이틀은 알리지 않음) */
const STALE_DAYS = 3
// h23: 자정을 '24:00'이 아니라 '00:00'으로. 오전 · 오후는 브라우저마다 AM · PM으로 나오기도 해서 직접 적는다
const KOREA_CLOCK = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** '오후 1:58'(한국 시각) */
function clockText(at: Date): string {
  const [hour, minute] = KOREA_CLOCK.format(at).split(':')
  return `${Number(hour) < 12 ? '오전' : '오후'} ${Number(hour) % 12 || 12}:${minute}`
}

/** 현황은 곁일이라 답을 이만큼만 기다린다. 답이 안 와도 올리기와 가입 승인 화면이 함께 멈추지 않는다 */
export const SEEN_WAIT_MS = 5_000

/** SEEN_WAIT_MS 안에 답이 안 오면 던진다(보낸 것은 거두지 않는다) */
export function inTime<T>(work: PromiseLike<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('helper seen: 답이 늦음')), SEEN_WAIT_MS)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

// 의사랑에는 '손으로 설치'가 없다: 창구가 생긴 첫 판(1.1.0)부터 저절로 바뀐다
const kindOf = (version: string, emr: HelperEmr): HelperKind => {
  if (compareVersions(version, emr === 'bit' ? LATEST_HELPER : LATEST_UIS_HELPER) >= 0) return 'new'
  return emr === 'uisarang' || compareVersions(version, AUTO_HELPER) >= 0 ? 'old' : 'manual'
}

/** 칸의 판 종류와 둘째 줄. today = 한국 오늘 */
export function helperStatus({ version, seenAt }: HelperSeen, today: string, emr: HelperEmr): { kind: HelperKind; when: string; stale: boolean } {
  const kind = kindOf(version, emr)
  const at = new Date(seenAt)
  const day = todayInKorea(at)
  const days = diffDays(day, today)
  if (days >= STALE_DAYS) return { kind, when: `${days}일째 연결 없음`, stale: true }
  const name = days <= 0 ? '오늘' : days === 1 ? '어제' : `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`
  return { kind, when: `${name} ${clockText(at)} 연결`, stale: false }
}

/** 안내 줄의 곳 수. 그 프로그램을 쓰는 의원만 세고, 옛 판에는 손으로 설치할 판도 든다 */
export function helperCounts(rows: readonly { id: string; emr: EmrKind }[], list: ReadonlyMap<string, HelperSeen>, emr: HelperEmr) {
  const kinds = rows.filter((row) => row.emr === emr).map((row) => {
    const seen = list.get(row.id)
    return seen === undefined ? null : kindOf(seen.version, emr)
  })
  const none = kinds.filter((kind) => kind === null).length
  const fresh = kinds.filter((kind) => kind === 'new').length
  return { all: kinds.length, fresh, old: kinds.length - fresh - none, none }
}
