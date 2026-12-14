import { addDays } from '@/lib/analytics/dates'
import { DemoError } from '../../store'
import type { DemoDb, Row } from '../../types'
import { dayOf, minutesOf, nowStamp, only, patchOnly, stampAt } from './share'

// 카톡알림의 보낼 줄 맞추기. 운영 DB 함수(kakao_plan · kakao_replan · kakao_rekey · kakao_settle)와 예약 트리거를 그대로 흉내 낸다.
// 예약이 생기거나 바뀌면 보낼 줄이 따라가고, 시각이 되면 정리된다. 어디로도 보내지 않는다(AC-14005.3).
// 흉내 내지 않는 것: 1년 지난 줄 지우기(체험 자료에 없다)

const MSGS = 'kakao_msgs'
const APPTS = 'calendar_appts'
const SETTINGS = 'kakao_settings'

const HOUR_MS = 3_600_000
/** 시험(방식 'me')은 하루 10건 */
export const TEST_MAX = 10
/** 다시 맞출 앞날 */
const REPLAN_DAYS = 14
const KINDS_MAX = 100
const TEMPLATE_ID = /^[a-z0-9]{1,20}$/

export type Stage = 'ok' | 'pre' | 'day'
export const STAGES: readonly Stage[] = ['ok', 'pre', 'day']
/** [사람 열쇠, 오실 날] */
export type Pair = readonly [person: string, day: string]

/** 사람 열쇠: 차트번호가 있으면 앞자리 0을 뗀 차트번호, 없으면 이름 */
export function personOf(chart: unknown, name: unknown): string {
  const typed = String(chart ?? '').trim()
  return typed === '' ? `n:${String(name).trim()}` : `c:${typed.replace(/^0+/, '') || '0'}`
}
const personIn = (row: Row) => personOf(row.chart, row.name)
const pairKey = (person: unknown, day: unknown) => `${String(day)}|${String(person)}`
const today = () => dayOf(nowStamp())

/** 켜 둔 설정 줄. 안 켰으면 42501 */
export function kakaoSettings(db: DemoDb): Row {
  const row = only(db, SETTINGS)
  if (row?.enabled !== true) throw new DemoError('42501', 'kakao: not enabled')
  return row
}

// ── 있어야 할 줄 ────────────────────────────────────────────────

/** 산 예약: 도착 전 · 취소 아님 */
const isAlive = (row: Row) => row.status === 'auto' && row.auto === null && row.g_gone !== true

const byStart = (a: Row, b: Row) =>
  Number(a.start_min) - Number(b.start_min) || String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id))

/** 예약들을 (날, 사람)마다 묶어 이른 차례로 */
export function groupAppts(appts: readonly Row[]): Map<string, Row[]> {
  const groups = new Map<string, Row[]>()
  for (const row of appts) {
    const key = pairKey(personIn(row), row.day)
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  for (const group of groups.values()) group.sort(byStart)
  return groups
}

const aliveIn = (db: DemoDb, days: ReadonlySet<string>) => groupAppts(db.rows(APPTS).filter((row) => days.has(String(row.day)) && isAlive(row)))

/** 그 종류 · 단계의 문구: null = 보내지 않음, 정한 것이 없으면 처음 문구(id가 단계 이름과 같다) */
function wordOf(settings: Row, kind: unknown, stage: Stage): string | null {
  const pick = (settings.kind_map as Record<string, Record<string, unknown>> | null)?.[String(kind)]?.[stage]
  if (pick === null) return null
  return typeof pick === 'string' && TEMPLATE_ID.test(pick) ? pick : stage
}

/** 전날 시각 · 당일 시각 · 지금 */
export function dueOf(settings: Row, day: string, when: 'pre' | 'day' | 'now'): string {
  if (when === 'now') return nowStamp()
  return when === 'pre' ? stampAt(addDays(day, -1), minutesOf(String(settings.pre_at))) : stampAt(day, minutesOf(String(settings.day_at)))
}

/** 한 분 · 하루의 예약(이른 차례)으로 그 단계에 있어야 할 줄. template이 null이면 보내지 않는 단계다 */
export function planLine(appts: readonly Row[], stage: Stage, settings: Row): Row {
  const first = appts[0]!
  const kinds = [...new Set(appts.map(({ kind_name: name }) => String(name)))].join(', ').slice(0, KINDS_MAX)
  const template = appts.map(({ kind_id: kind }) => wordOf(settings, kind, stage)).find((word) => word !== null) ?? null
  const day = String(first.day)
  return { person: personIn(first), day, stage, chart: first.chart, name: first.name, start_min: first.start_min, kinds, appt_id: first.id, template, due_at: dueOf(settings, day, stage === 'ok' ? 'now' : stage) }
}

// ── 맞추기 ──────────────────────────────────────────────────────

const SHOWN = ['template', 'chart', 'name', 'start_min', 'kinds', 'appt_id'] as const
const isPast = (stamp: unknown) => Date.parse(String(stamp)) <= Date.now()
const patchMsg = (db: DemoDb, { id }: Row, patch: Row) => void db.update(MSGS, (row) => row.id === id, patch)

/** 산 예약이 안 남은 줄의 까닭 */
function whyGone(db: DemoDb, msg: Row): string {
  const left = db
    .rows(APPTS)
    .filter((row) => row.day === msg.day && personIn(row) === msg.person)
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0]
  if (left) return String(left.status !== 'auto' ? left.status : (left.auto ?? 'gone'))
  return db.rows(APPTS).some(({ id }) => id === msg.appt_id) ? 'moved' : 'cancel'
}

/** (사람, 날) 짝마다 보낼 줄을 산 예약에 맞춘다. 같은 짝을 몇 번 불러도 결과가 같다 */
export function replan(db: DemoDb, pairs: readonly Pair[]): void {
  const settings = only(db, SETTINGS)
  const from = today()
  const asked = new Set(pairs.filter(([, day]) => day >= from).map(([person, day]) => pairKey(person, day)))
  if (settings?.enabled !== true || asked.size === 0) return
  const alive = aliveIn(db, new Set(pairs.map(([, day]) => day)))
  const known = new Map<string, Row>()
  for (const msg of db.rows(MSGS)) if (asked.has(pairKey(msg.person, msg.day))) known.set(`${pairKey(msg.person, msg.day)}|${String(msg.stage)}`, msg)

  const fresh: Row[] = []
  for (const key of asked) {
    const appts = alive.get(key)
    if (!appts) continue
    for (const stage of STAGES) {
      const { due_at: due, ...want } = planLine(appts, stage, settings)
      const msg = known.get(`${key}|${stage}`)
      if (!msg) {
        // 시각 전일 때만 만든다(확정 안내는 예약을 저장한 사람이 고른 때만 생긴다)
        if (stage !== 'ok' && want.template !== null && !isPast(due)) fresh.push({ ...want, due_at: due })
        continue
      }
      const waiting = msg.state === 'wait'
      if (!waiting && !(msg.state === 'cancel' && !isPast(msg.due_at) && want.template !== null)) continue
      if (want.template === null) patchMsg(db, msg, { ...want, template: msg.template, state: 'cancel', why: 'kind', done_at: nowStamp() })
      else if (!waiting || SHOWN.some((column) => msg[column] !== want[column])) patchMsg(db, msg, { ...want, state: 'wait', why: null, done_at: null })
    }
  }
  if (fresh.length > 0) db.insert(MSGS, fresh)

  for (const msg of known.values()) {
    if (msg.state !== 'wait') continue
    const has = alive.has(pairKey(msg.person, msg.day))
    // 환자 탭에서 만든 줄은 같은 날 예약이 생기면 예약 안내로 간다
    if (msg.stage === 'one' && has) patchMsg(db, msg, { state: 'cancel', why: 'appt', done_at: nowStamp() })
    else if (STAGES.includes(msg.stage as Stage) && !has) patchMsg(db, msg, { state: 'cancel', why: whyGone(db, msg), done_at: nowStamp() })
  }
}

/** 같은 예약 · 같은 날에 사람 열쇠만 바뀐 줄(신환에게 차트번호가 생김)은 이어 쓴다 */
function rekey(db: DemoDb, appt: Row, oldPerson: string): void {
  const day = String(appt.day)
  if (aliveIn(db, new Set([day])).has(pairKey(oldPerson, day))) return
  const person = personIn(appt)
  const lines = db.rows(MSGS).filter((msg) => msg.day === day && STAGES.includes(msg.stage as Stage))
  for (const msg of lines) {
    if (msg.person !== oldPerson || lines.some((other) => other.person === person && other.stage === msg.stage)) continue
    patchMsg(db, msg, { person, chart: appt.chart, name: appt.name })
  }
}

/** 카톡에 쓰는 예약 칸. 메모 · 길이 · 시행자만 바뀌면 아무 일도 안 한다 */
const WATCHED = ['day', 'start_min', 'name', 'chart', 'kind_id', 'kind_name', 'status', 'auto', 'g_gone'] as const

/** 예약 트리거: 넣기 · 고치기 · 지우기 뒤에 그 사람 · 그날의 보낼 줄을 맞춘다 */
export function syncKakao(now: Row | null, old: Row | null, db: DemoDb): void {
  if (only(db, SETTINGS)?.enabled !== true) return
  if (now && old && WATCHED.every((column) => now[column] === old[column])) return
  const from = today()
  if (now && old && now.day === old.day && String(now.day) >= from && personIn(now) !== personIn(old) && (old.chart === null || old.name === now.name)) {
    rekey(db, now, personIn(old))
  }
  replan(db, [old, now].flatMap((row) => (row ? [[personIn(row), String(row.day)] as const] : [])))
}

/** 오늘부터 그날까지(null이면 끝없이) 예약과 대기 줄을 모두 다시 맞춘다 */
export function replanDays(db: DemoDb, to: string | null): void {
  const from = today()
  const inRange = ({ day }: Row) => String(day) >= from && (to === null || String(day) <= to)
  const appts = db.rows(APPTS).filter(inRange).map((row) => [personIn(row), String(row.day)] as const)
  const waits = db.rows(MSGS).filter((msg) => msg.state === 'wait' && inRange(msg)).map((msg) => [String(msg.person), String(msg.day)] as const)
  replan(db, [...appts, ...waits])
  patchOnly(db, SETTINGS, { plan_failed_at: null, replanned_at: nowStamp() })
}

/** 1시간 넘게 안 맞췄으면 앞 14일을 다시 맞춘다 */
export function replanIfOld(db: DemoDb): void {
  const { replanned_at: at, plan_failed_at: failed } = kakaoSettings(db)
  if (failed !== null || at === null || Date.parse(String(at)) < Date.now() - HOUR_MS) replanDays(db, addDays(today(), REPLAN_DAYS))
}

// ── 시각이 된 줄 ────────────────────────────────────────────────

const COUNTED: ReadonlySet<unknown> = new Set(['going', 'rec', 'sent', 'arrived', 'fail', 'unsure'])

/** 오늘 보내려고 차지한 시험 수(결과와 상관없이. 도우미가 부르지도 않은 줄은 뺀다) */
export const takenToday = (db: DemoDb): number =>
  db.rows(MSGS).filter((msg) => msg.mode === 'me' && msg.claimed_at !== null && dayOf(String(msg.claimed_at)) === today() && (msg.code !== 'E-KAKAO-TEMPLATE' || msg.msg_type !== null)).length

const byDue = (a: Row, b: Row) =>
  String(a.due_at).localeCompare(String(b.due_at)) || String(a.person).localeCompare(String(b.person)) || String(a.stage).localeCompare(String(b.stage))
/** 시각이 된 대기 줄, 이른 차례 */
export const dueLines = (db: DemoDb): Row[] =>
  db
    .rows(MSGS)
    .filter((msg) => msg.state === 'wait' && isPast(msg.due_at))
    .sort(byDue)

/** 시각이 된 줄 정리(아무것도 보내지 않는다). 하루 한도는 '보낼 때의 한국 날짜'마다 센다 */
export function settle(db: DemoDb): void {
  const settings = kakaoSettings(db)
  const [now, from] = [Date.now(), today()]
  const at = nowStamp()
  db.update(MSGS, (msg) => msg.state === 'going' && Date.parse(String(msg.claimed_at)) < now - HOUR_MS / 6, { state: 'unsure', done_at: at })
  const testsFull = takenToday(db) >= TEST_MAX
  for (const day of [...new Set(dueLines(db).map((msg) => String(msg.due_day)))].sort()) {
    const resumed = settings.resumed_day === day
    const paused = settings.paused_day === day && !resumed
    const counted = db.rows(MSGS).filter((msg) => msg.due_day === day && msg.stage !== 'send' && COUNTED.has(msg.state)).length
    let left = resumed ? Infinity : paused ? 0 : Math.max(Number(settings.day_limit) - counted, 0)
    if (!paused) {
      if (settings.mode === 'me') db.update(MSGS, (msg) => msg.state === 'wait' && msg.due_day === day && Date.parse(String(msg.due_at)) < now - 2 * HOUR_MS, { state: 'late', done_at: at })
      if (settings.mode !== 'me' || testsFull) {
        const lines = dueLines(db).filter((msg) => msg.due_day === day).slice(0, left)
        for (const msg of lines) patchMsg(db, msg, { state: 'rec', mode: settings.mode === 'me' ? 'me' : 'rec', why: settings.mode === 'me' ? 'me-cap' : null, done_at: msg.due_at })
        left -= lines.length
      }
    }
    if (left > 0) continue
    // 한도가 다 찼다: 지난 날은 보내지 않고 끝, 오늘은 멈추고 대기로 둔다
    if (day < from) db.update(MSGS, (msg) => msg.state === 'wait' && msg.due_day === day, { state: 'held', done_at: at })
    else if (dueLines(db).some((msg) => msg.due_day === day)) patchOnly(db, SETTINGS, { paused_day: from })
  }
}
