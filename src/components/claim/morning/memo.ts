import { diffDays, isYmd, todayInKorea } from '@/lib/analytics/dates'

// 저절로 점검의 이 브라우저 기록(specs/claim-morning design.md 3절, AC-20707.1): 로그인한 사람마다 한 칸. 날짜 · 수 · 표시뿐이고
// 환자 글자(이름 · 차트번호 · 내원번호 · 메모)는 두지 않는다. 저장소가 막힌 브라우저에서는 조용히 아무것도 기억하지 않는다

/** used = 비트에 연결된 청구 탭을 마지막으로 연 날. 나머지는 모두 day 하루의 것: tries 못 했거나 비킨 수 · off 그날은 저절로 안 함 · done 끝남 · from ~ to 점검한 기간 · fix 고칠 환자 수 */
export type MorningMemo = { used?: string; day?: string; tries?: number; off?: true; done?: true; from?: string; to?: string; fix?: number }

const PREFIX = 'ssk-claim-morning:'
/** 하루에 저절로 다시 해 보는 수(AC-20701.4 · AC-20704.2) */
export const MAX_TRIES = 5
/** 청구 탭을 쓰는 브라우저로 치는 날 수(AC-20701.3) */
const USED_DAYS = 14

export const slotOf = (userId: string) => PREFIX + userId

const DATES = ['used', 'day', 'from', 'to'] as const
const COUNTS = ['tries', 'fix'] as const
const FLAGS = ['off', 'done'] as const

/** 정해 둔 칸을 정해 둔 모양으로만 읽는다 */
function clean(raw: unknown): MorningMemo {
  if (typeof raw !== 'object' || raw === null) return {}
  const value = raw as Record<string, unknown>
  const memo: MorningMemo = {}
  for (const key of DATES) if (typeof value[key] === 'string' && isYmd(value[key])) memo[key] = value[key]
  for (const key of COUNTS) if (Number.isInteger(value[key]) && (value[key] as number) >= 0) memo[key] = value[key] as number
  for (const key of FLAGS) if (value[key] === true) memo[key] = true
  return memo
}

export function readMemo(userId: string): MorningMemo {
  try {
    return clean(JSON.parse(localStorage.getItem(slotOf(userId)) ?? '{}'))
  } catch {
    return {}
  }
}

/** 같은 창에서 바뀐 것을 듣는 곳(storage 사건은 다른 창에서 바뀔 때만 온다) */
const listeners = new Set<() => void>()

function write(userId: string, memo: MorningMemo) {
  try {
    localStorage.setItem(slotOf(userId), JSON.stringify(memo))
  } catch {
    return // 저장소가 막혔거나 가득 찼다: 기억하지 못할 뿐 점검은 그대로다
  }
  for (const listener of [...listeners]) listener()
}

/** 비트에 연결된 청구 탭을 열었다 */
export function writeUsed(userId: string, today: string): void {
  const memo = readMemo(userId)
  if (memo.used !== today) write(userId, { ...memo, used: today })
}

/** 그날의 기록을 고친다. 날이 바뀌었으면 앞날 것은 버린다 */
export function writeDay(userId: string, today: string, patch: Omit<MorningMemo, 'used' | 'day'>): void {
  const memo = readMemo(userId)
  const kept: MorningMemo = memo.day === today ? memo : memo.used ? { used: memo.used } : {}
  write(userId, clean({ ...kept, day: today, ...patch }))
}

/** 그날의 기록만(다른 날 것이면 빈 것) */
export const dayOf = (memo: MorningMemo, today: string): MorningMemo => (memo.day === today ? memo : {})
export const usedLately = (memo: MorningMemo, today: string) => memo.used !== undefined && diffDays(memo.used, today) <= USED_DAYS
/** 자정 앞 이만큼은 시작하지 않는다: 점검하다 날이 바뀌면 새 날을 안 한 채 끝난 것이 된다(AC-20701.8) */
const LATE_MS = 15 * 60_000
/** 오늘 저절로 해도 되나: 자정 바로 앞이 아니고, 멈추지 않았고, 다섯 번을 다 쓰지 않았다 */
export const mayStart = (memo: MorningMemo, today: string, now: Date = new Date()) => {
  const day = dayOf(memo, today)
  return todayInKorea(new Date(now.getTime() + LATE_MS)) === todayInKorea(now) && !day.off && (day.tries ?? 0) < MAX_TRIES
}
/** 탭에 보일 고칠 환자 수(AC-20705.1) */
export const fixCount = (memo: MorningMemo, today: string) => {
  const day = dayOf(memo, today)
  return day.done ? (day.fix ?? 0) : 0
}

/** 기록이 바뀌면 부른다: 이 창에서 쓴 것과 다른 창에서 쓴 것 */
export function subscribeMemo(listener: () => void): () => void {
  const heard = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(PREFIX)) listener()
  }
  listeners.add(listener)
  window.addEventListener('storage', heard)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', heard)
  }
}
