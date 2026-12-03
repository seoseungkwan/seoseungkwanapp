import type { FollowupView, RevisitGcalAppt, RevisitGcalRow, RevisitGcalView } from '@/types/patients'
import { chartKeys, phoneTokens } from './followup'
import { isMobile, revisitMarkKey } from './revisit'

// 구글 예약 명단 → 리비짓 줄(spec revisit-gcal REQ-9003·9004·9007, design.md 3-2) [환자 자료 구역]. 순수 함수다.
// 예약 탭 하루 예약(8칸)을 한 분 한 줄로 묶고, Worker가 이미 가진 비트 자료에서 차트번호로 전화번호를 찾고,
// 같은 날 F/U 예정 줄과 겹침·'리비짓에 넣음' 표시를 붙인다. 파일 바이트는 만들지 않는다(xlsx·fflate·revisitExcel을 불러오지 않는다)

/** gcal-list 한 번에 받는 예약 줄 수 한도(AC-9007.1) */
export const GCAL_MAX_APPTS = 2000

const ID_MAX = 64
const DAY_MINUTES = 1440
const NAME_MAX = 100
const CHART_MAX = 20
const KIND_MAX = 100
const MARK_MAX = 10

// ── gcal-list 모양 검사(AC-9007.1) ───────────────────────────

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const isText = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max
const isMinute = (x: unknown, max: number): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= max

function readAppt(x: unknown): RevisitGcalAppt | null {
  if (!isRecord(x)) return null
  const { id, start, len, name, chart, kindName, staffMark, cancelled } = x
  if (!isText(id, ID_MAX) || id.length === 0) return null
  if (!isMinute(start, DAY_MINUTES - 1) || !isMinute(len, DAY_MINUTES)) return null
  if (!isText(name, NAME_MAX) || !isText(kindName, KIND_MAX)) return null
  if (chart !== null && !isText(chart, CHART_MAX)) return null
  if (staffMark !== null && !isText(staffMark, MARK_MAX)) return null
  if (typeof cancelled !== 'boolean') return null
  return { id, start, len, name, chart, kindName, staffMark, cancelled }
}

/**
 * 화면이 보낸 예약 줄을 읽는다(AC-9007.1): 배열 · 2,000줄 이하 · 줄마다 id 1~64자 · start 0~1439 정수 · len 0~1440 정수 ·
 * name·kindName 100자까지 · chart null 또는 20자까지 · staffMark null 또는 10자까지 · cancelled 참/거짓. 하나라도 틀리면 null.
 * 8칸 밖의 칸은 버린다
 */
export function readGcalAppts(x: unknown): RevisitGcalAppt[] | null {
  if (!Array.isArray(x) || x.length > GCAL_MAX_APPTS) return null
  const out: RevisitGcalAppt[] = []
  for (const item of x) {
    const appt = readAppt(item)
    if (appt === null) return null
    out.push(appt)
  }
  return out
}

// ── 한 분 한 줄(AC-9003.1~9003.4) ──────────────────────────

const pad2 = (n: number) => String(n).padStart(2, '0')
const hhmm = (minutes: number) => `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`

/**
 * 예약 하나의 구글 예약 글(AC-9003.2): `{HH:MM} {종류}` + ` {길이}분`(종류 이름 안에 그 길이와 같은 `{N}분`이 있으면 없음)
 * + ` ({표시})`(시행자가 없거나 종류 이름 끝이 그 `(표시)`면 없음). 예약 탭 칸 글(components/calendar/rows/parts.tsx kindBits)과 같은 겹침 규칙
 */
export function gcalNote(appt: Pick<RevisitGcalAppt, 'start' | 'len' | 'kindName' | 'staffMark'>): string {
  const kind = appt.kindName.trim()
  const mark = appt.staffMark?.trim() || null
  const lens = [...kind.matchAll(/(\d+)\s*분/g)].map((m) => Number(m[1]))
  const bits = [hhmm(appt.start), kind, lens.includes(appt.len) ? '' : `${appt.len}분`, mark === null || kind.endsWith(`(${mark})`) ? '' : `(${mark})`]
  return bits.filter(Boolean).join(' ')
}

/** 한 분 한 줄(전화번호·fu·revisit 붙이기 전) */
export type GcalGroup = Omit<RevisitGcalRow, 'phone' | 'fu' | 'revisit'>

const byStart = (a: RevisitGcalAppt, b: RevisitGcalAppt) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const byRow = (a: GcalGroup, b: GcalGroup) =>
  (a.time < b.time ? -1 : a.time > b.time ? 1 : 0) || a.name.localeCompare(b.name, 'ko') || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/**
 * 취소한 예약은 빼고 센다. 남은 예약은 차트번호(앞뒤 빈칸 뺌)가 같으면 한 분, 차트번호가 없으면 이름(앞뒤 빈칸 뺌)이 같으면 한 분,
 * 둘 다 없으면 예약마다 한 줄(AC-9003.1). 줄 차례는 예약시간 → 환자명(가나다) → 줄 열쇠(AC-9003.3).
 * 줄 열쇠는 g|{YYYYMMDD}|{차트번호} 또는 g|{YYYYMMDD}|#{가장 이른 예약 id} — 이름은 넣지 않는다(AC-9003.4)
 */
export function gcalGroups(appts: readonly RevisitGcalAppt[], day: string): { groups: GcalGroup[]; cancelled: number } {
  const ymd = day.replaceAll('-', '')
  let cancelled = 0
  const byPerson = new Map<string, RevisitGcalAppt[]>()
  for (const appt of appts) {
    if (appt.cancelled) {
      cancelled += 1
      continue
    }
    const chart = (appt.chart ?? '').trim()
    const name = appt.name.trim()
    const person = chart ? `c|${chart}` : name ? `n|${name}` : `#${appt.id}`
    const list = byPerson.get(person)
    if (list) list.push(appt)
    else byPerson.set(person, [appt])
  }
  const groups = [...byPerson.values()].map((list): GcalGroup => {
    const sorted = [...list].sort(byStart)
    const first = sorted[0]
    const chart = (first.chart ?? '').trim()
    const items = [...new Set(sorted.map((appt) => appt.kindName.trim()).filter(Boolean))]
    return {
      key: `g|${ymd}|${chart || `#${first.id}`}`,
      name: first.name.trim(),
      chart,
      time: hhmm(first.start),
      items: items.join(', '),
      note: sorted.map(gcalNote).join(' · '),
    }
  })
  return { groups: groups.sort(byRow), cancelled }
}

// ── 전화번호 찾기(AC-9004.1·9004.2) ─────────────────────────

export type GcalPhoneSources = {
  /** ① F/U 읽기의 전화표(followupPhones 결과: 차트번호(앞자리 0 뗀 값 포함) → 번호가 하나인 차트의 번호) */
  followup: Readonly<Record<string, string>>
  /** ② 예약 문자 명단 읽기(읽었을 때) */
  reservations: readonly { chart: string | null; phone: string }[]
  /** ③ 장기 미방문 명단 읽기(읽었을 때) */
  lapsed: readonly { chart: string; phone: string }[]
  /** ④ 정기 주사 기록. 늦은 날짜 먼저로 정렬해 쓴다 */
  recall: readonly { chart: string; date: string; phone: string }[]
}

type ChartPhone = { chart: string | null; phone: string }

// 차트번호 열쇠(chartKeys) → 처음 맞는 줄의 전화 글. 차트번호가 없거나 전화 글이 빈 줄은 넣지 않는다
function phoneIndex(rows: readonly ChartPhone[]): Map<string, { at: number; phone: string }> {
  const index = new Map<string, { at: number; phone: string }>()
  rows.forEach((row, at) => {
    const chart = (row.chart ?? '').trim()
    if (!chart || !row.phone.trim()) return
    for (const key of chartKeys(chart)) if (!index.has(key)) index.set(key, { at, phone: row.phone })
  })
  return index
}

// 이 차트(chartKeys 중 하나라도 같음)에 처음 맞는 줄의 전화 글
function firstPhone(index: Map<string, { at: number; phone: string }>, keys: readonly string[]): string | null {
  let best: { at: number; phone: string } | null = null
  for (const key of keys) {
    const hit = index.get(key)
    if (hit && (best === null || hit.at < best.at)) best = hit
  }
  return best?.phone ?? null
}

/**
 * 차트번호 → 전화번호(AC-9004.1). ① F/U 전화표 ② 예약 명단 ③ 장기 미방문 ④ 정기 주사 기록(늦은 날짜 먼저) 차례로
 * 자료마다 차트번호(앞자리 0 뗀 값도 같은 차트)로 처음 맞는 줄의 전화 글을 모아 번호로 나누고(F/U 전화 칸과 같은 phoneTokens),
 * 처음 나온 휴대폰, 휴대폰이 없으면 처음 나온 번호(줄표·빈칸 뺀 글). 차트번호가 없거나 못 찾으면 ''(AC-9004.2)
 */
export function gcalPhoneBook(sources: GcalPhoneSources): (chart: string) => string {
  const recall = [...sources.recall].sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0))
  const indexes = [phoneIndex(sources.reservations), phoneIndex(sources.lapsed), phoneIndex(recall)]
  return (raw: string) => {
    const chart = raw.trim()
    if (!chart) return ''
    const keys = chartKeys(chart)
    const texts: string[] = []
    const fu = keys.map((key) => sources.followup[key]).find((phone) => typeof phone === 'string' && phone.trim() !== '')
    if (fu !== undefined) texts.push(fu)
    for (const index of indexes) {
      const phone = firstPhone(index, keys)
      if (phone !== null) texts.push(phone)
    }
    const numbers = texts.flatMap((text) => phoneTokens(text).values.map((token) => token.number))
    return numbers.find(isMobile) ?? numbers[0] ?? ''
  }
}

// ── F/U 겹침 · 넣음 표시(AC-9004.3·9004.4) ──────────────────

/** 넣을 날짜 day의 F/U 예정 줄(조건부 아님, 다음 날짜 = day) 차트번호를 chartKeys로 펼친 집합. 표시·고르기와 상관없다 */
export function gcalFuCharts(view: Pick<FollowupView, 'rows'> | null, day: string): Set<string> {
  const charts = new Set<string>()
  if (view === null) return charts
  for (const row of view.rows) {
    if (row.plan !== '예정' || row.next !== day) continue
    const chart = row.chart.trim()
    if (chart) for (const key of chartKeys(chart)) charts.add(key)
  }
  return charts
}

/**
 * gcal-view의 보기 모양(AC-9007.1): 한 분 한 줄 + 전화번호(차트번호가 있는 줄만 찾는다) + fu(같은 날 F/U 예정 차트) +
 * revisit(marks의 v|{줄 열쇠}). marks가 null(저장 못 읽음)이면 revisit 모두 거짓 · marksLoaded 거짓
 */
export function buildGcalView(input: {
  day: string
  appts: readonly RevisitGcalAppt[]
  phoneOf(chart: string): string
  fu: ReadonlySet<string>
  marks: Readonly<Record<string, string>> | null
}): RevisitGcalView {
  const { day, appts, phoneOf, fu, marks } = input
  const { groups, cancelled } = gcalGroups(appts, day)
  const rows = groups.map(
    (group): RevisitGcalRow => ({
      ...group,
      phone: group.chart ? phoneOf(group.chart) : '',
      fu: group.chart !== '' && chartKeys(group.chart).some((key) => fu.has(key)),
      revisit: marks !== null && Object.hasOwn(marks, revisitMarkKey(group.key)),
    }),
  )
  return { day, rows, cancelled, marksLoaded: marks !== null }
}
