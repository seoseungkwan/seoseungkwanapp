import { addDays } from '@/lib/analytics/dates'
import { DEFAULT_TAGS } from '@/lib/revisit/tags'
import { DemoError } from '../../store'
import type { DemoDb, DemoPack, DemoWorld, Row } from '../../types'
import { cameOf, dayOf, daysIn, idOf, minutesNow, minutesOf, nowStamp, only, openDay, patchOnly, PC_TAG, stampAt } from './share'

// 리비짓 넣기(설정 › 리비짓, 환자 탭의 리비짓 칸). 이미 이어진 병원이고 처음 1년 넣기도 끝난 상태로 시작한다(AC-14005.3).
// [지금 넣기]는 그 기간에 온 분을 세어 '넣었어요' 숫자만 돌려준다. 어디로도 보내지 않는다.
// 잡기 · 보고 함수(revisit_claim · revisit_report …)는 운영 DB 함수의 규칙을 흉내 낸다

const SETTINGS = 'revisit_settings'
const TAGS = 'revisit_tags'
const RUNS = 'revisit_runs'
const TAGS_MAX = 10
/** 지어낸 리비짓 병원 번호 */
const HOSPITAL = 90001
const BATCH = 200
const [BEAT_MS, RETRY_MS] = [3 * 60_000, 30 * 60_000]
const EVENING_AT = '19:30'
const PC_SHAPE = /^[0-9a-f]{16}$/
const STOPS: ReadonlySet<unknown> = new Set(['E-REVISIT-KEY', 'E-REVISIT-IP', 'E-REVISIT-HOSPITAL'])

const bad = (what: string) => new DemoError('22023', `bad revisit ${what}`)

// ── 숫자 ────────────────────────────────────────────────────────

const chartsIn = (w: DemoWorld, from: string, to: string) => new Set(daysIn(from, to < w.today ? to : w.today).flatMap((day) => w.visitsOn(day).map(({ chart }) => chart)))

/** 보낸 분을 새로 · 고침 · 그대로로 나눈다: 그 기간이 첫 내원이면 새로, 나머지의 열에 셋은 고침 */
function split(w: DemoWorld, charts: ReadonlySet<string>, from: string | null, tagOnly: number) {
  const created = from === null ? 0 : [...charts].filter((chart) => (w.patient(chart)?.firstDate ?? '') >= from).length
  const rest = charts.size + tagOnly - created
  const updated = Math.round(rest * 0.3)
  return { created, updated, same: rest - updated }
}

// ── 처음 줄 ─────────────────────────────────────────────────────

const tagRows = (w: DemoWorld): Row[] => DEFAULT_TAGS.map((tag, i) => ({ id: idOf('e', i + 1), ...tag, params: { ...tag.params }, created_at: stampAt(addDays(w.today, -40), 600 + i) }))

const settingsRow = (w: DemoWorld): Row => ({
  enabled: true,
  defaults: { v: 1 },
  auto_on: true,
  first_open_on: true,
  evening_on: true,
  evening_at: EVENING_AT,
  tags_seeded: true,
  pc_tag: PC_TAG,
  revisit_hospital: HOSPITAL,
  linked_at: stampAt(addDays(w.today, -40), 615),
  tested_at: stampAt(addDays(w.today, -1), 520),
  stop_error: null,
  stop_at: null,
  through_day: addDays(w.today, -1),
  first_from: addDays(w.today, -405),
  first_to: addDays(w.today, -41),
  first_state: 'done',
  first_paused_on: null,
  first_finished_at: stampAt(addDays(w.today, -40), 690),
})

const EMPTY_RUN: Row = {
  day_from: null,
  day_to: null,
  finished_at: null,
  stopped: false,
  error: null,
  planned: null,
  planned_visit: null,
  planned_tag_only: null,
  batches_total: null,
  batches_done: 0,
  picked: 0,
  created: 0,
  updated: 0,
  same: 0,
  no_phone: 0,
  rejected: 0,
  duplicate: 0,
  tag_only: 0,
  tag_counts: {},
}
const LOG_DAYS = 12
/** 기록에 보이는 꼬리표별 수 · 꼬리표만 바뀐 분 */
const TAG_SIZES = [38, 21, 64]

/** 문 연 날마다 아침(그날 처음 열 때)과 저녁 넣기. 오늘 할 것은 이미 끝나 있어 화면을 열어도 저절로 넣지 않는다 */
function runRows(w: DemoWorld): Row[] {
  const tagCounts = Object.fromEntries(TAG_SIZES.map((size, i) => [idOf('e', i + 1), size]))
  const days = daysIn(addDays(w.today, -LOG_DAYS), w.today).filter((day) => day === w.today || w.isOpen(day))
  const line = (kind: string, from: string, to: string, day: string, minutes: number, charts: ReadonlySet<string>, tagOnly: number, i: number): Row => {
    const picked = charts.size + tagOnly
    const batches = Math.ceil(picked / BATCH)
    const done = stampAt(day, minutes + batches)
    const planned = { planned: picked, planned_visit: charts.size, planned_tag_only: tagOnly, batches_total: batches, batches_done: batches }
    return { ...EMPTY_RUN, id: idOf('f', i), kind, day_from: from, day_to: to, started_at: stampAt(day, minutes), beat_at: done, finished_at: done, ...planned, picked, tag_only: tagOnly, ...split(w, charts, from, tagOnly), tag_counts: tagCounts, pc_tag: PC_TAG }
  }
  const daily = days.flatMap((day, n) => {
    const isToday = day === w.today
    const before = openDay(w, addDays(day, -1), -1)
    const opened = isToday ? Math.min(521, Math.max(0, minutesNow() - 5)) : 515 + (n % 4) * 3
    const morning = line('open', before, addDays(day, -1), day, opened, chartsIn(w, before, addDays(day, -1)), 6 + (n % 5), n * 2 + 2)
    if (isToday && minutesNow() < minutesOf(EVENING_AT) + 2) return [morning]
    return [morning, line('evening', day, day, day, minutesOf(EVENING_AT), chartsIn(w, day, day), 2 + (n % 3), n * 2 + 3)]
  })
  const { first_from: from, first_to: to } = settingsRow(w) as { first_from: string; first_to: string }
  const year = new Set([...cameOf(w).values()].filter(({ days: came }) => came.some((day) => day >= from && day <= to)).map(({ chart }) => chart))
  return [line('first', from, to, addDays(w.today, -40), 630, year, 0, 1), ...daily]
}

// ── 화면이 부르는 함수 ──────────────────────────────────────────

const today = () => dayOf(nowStamp())

function plan(_args: Row, db: DemoDb): Row | null {
  const s = only(db, SETTINGS)
  if (!s) return null
  const tags = db
    .rows(TAGS)
    .sort((a, b) => Number(a.sort) - Number(b.sort) || String(a.created_at).localeCompare(String(b.created_at)))
    .map(({ id, name, enabled, kind, params, sort }) => ({ id, name, enabled, kind, params, sort }))
  return {
    enabled: s.enabled,
    autoOn: s.auto_on,
    firstOpenOn: s.first_open_on,
    eveningOn: s.evening_on,
    eveningAt: s.evening_at,
    pcTag: s.pc_tag,
    revisitHospital: s.revisit_hospital,
    testedAt: s.tested_at,
    stopError: s.stop_error,
    stopAt: s.stop_at,
    throughDay: s.through_day,
    firstFrom: s.first_from,
    firstTo: s.first_to,
    firstState: s.first_state,
    firstPausedOn: s.first_paused_on,
    firstFinishedAt: s.first_finished_at,
    today: today(),
    tags,
  }
}

function link({ p_pc: pc, p_hospital: hospital }: Row, db: DemoDb): null {
  if (!PC_SHAPE.test(String(pc)) || !Number.isInteger(hospital) || Number(hospital) <= 0) throw bad('link')
  if (only(db, SETTINGS)?.enabled !== true) throw new DemoError('42501', 'revisit not enabled')
  patchOnly(db, SETTINGS, { pc_tag: pc, revisit_hospital: hospital, linked_at: nowStamp(), tested_at: nowStamp(), stop_error: null, stop_at: null })
  return null
}

function test({ p_pc: pc, p_error: error }: Row, db: DemoDb): null {
  if (!PC_SHAPE.test(String(pc))) throw bad('test')
  if (only(db, SETTINGS)?.pc_tag !== pc) return null
  if (error === null) patchOnly(db, SETTINGS, { tested_at: nowStamp(), stop_error: null, stop_at: null })
  else if (STOPS.has(error)) patchOnly(db, SETTINGS, { stop_error: error, stop_at: nowStamp() })
  return null
}

/** 저절로 넣기(그날 처음 · 저녁)를 지금 해도 되나: 켜져 있고, 오늘 아직 안 끝났고, 실패가 세 번 · 30분 안이 아니다 */
function autoReady(db: DemoDb, s: Row, kind: string): boolean {
  const on = kind === 'open' ? s.first_open_on : s.evening_on === true && minutesNow() >= minutesOf(String(s.evening_at))
  if (s.auto_on !== true || on !== true) return false
  const ended = db.rows(RUNS).filter((run) => run.kind === kind && run.finished_at !== null && dayOf(String(run.started_at)) === today())
  const failed = ended.filter((run) => run.error !== null || run.stopped === true)
  return failed.length === ended.length && failed.length < 3 && !failed.some((run) => Date.parse(String(run.finished_at)) > Date.now() - RETRY_MS)
}

function claim({ p_kind: kind, p_from: from, p_to: to, p_pc: pc }: Row, db: DemoDb): unknown {
  if (!['first', 'open', 'evening', 'manual'].includes(String(kind)) || !PC_SHAPE.test(String(pc)) || (from === null) !== (to === null)) throw bad('claim')
  if (from !== null && (String(from) > String(to) || String(to) > today())) throw bad('claim')
  const s = only(db, SETTINGS)
  if (s?.enabled !== true || s.pc_tag !== pc || s.stop_error !== null) return null
  if (db.rows(RUNS).some((run) => run.finished_at === null && Date.parse(String(run.beat_at)) > Date.now() - BEAT_MS)) return null
  for (const lost of db.rows(RUNS).filter((run) => run.finished_at === null)) db.update(RUNS, ({ id }) => id === lost.id, { finished_at: lost.beat_at, stopped: true })
  // 처음 1년은 이미 끝난 병원이다
  if (kind === 'first' || (kind !== 'manual' && !autoReady(db, s, String(kind)))) return null
  return db.insert(RUNS, [{ kind, day_from: from, day_to: to, pc_tag: pc }])[0]!.id
}

function report({ p_run: id, p_done: done, p_stopped: stopped, p_error: error, p_counts, p_tag_counts: tagCounts }: Row, db: DemoDb): null {
  const run = db.rows(RUNS).find((row) => row.id === id && row.finished_at === null)
  if (!run) return null
  const counts = (p_counts ?? {}) as Record<string, number>
  const plus = (column: string, name: string) => Number(run[column]) + (counts[name] ?? 0)
  db.update(RUNS, (row) => row.id === id, {
    picked: plus('picked', 'picked'),
    created: plus('created', 'created'),
    updated: plus('updated', 'updated'),
    same: plus('same', 'same'),
    no_phone: plus('no_phone', 'noPhone'),
    rejected: plus('rejected', 'rejected'),
    duplicate: plus('duplicate', 'duplicate'),
    tag_only: plus('tag_only', 'tagOnly'),
    batches_done: plus('batches_done', 'batches'),
    planned: counts.planned === undefined ? run.planned : Number(run.picked) + counts.planned,
    planned_visit: counts.plannedVisit ?? run.planned_visit,
    planned_tag_only: counts.plannedTagOnly ?? run.planned_tag_only,
    batches_total: counts.batchesLeft === undefined ? run.batches_total : Number(run.batches_done) + counts.batchesLeft,
    tag_counts: tagCounts ?? run.tag_counts,
    error: error ?? null,
    stopped: stopped === true,
    beat_at: nowStamp(),
    finished_at: done === true ? nowStamp() : null,
  })
  if (done !== true) return null
  if ((error ?? null) === null && stopped !== true && run.day_to !== null) {
    const through = [String(only(db, SETTINGS)?.through_day ?? ''), [String(run.day_to), addDays(today(), -1)].sort()[0]!].sort().at(-1)
    patchOnly(db, SETTINGS, { through_day: through })
  }
  if (STOPS.has(error)) patchOnly(db, SETTINGS, { stop_error: error, stop_at: nowStamp() })
  return null
}

// ── 도우미 답 ───────────────────────────────────────────────────

const testedAt = () => new Date().toISOString()

/** 그 기간에 온 분 + 꼬리표만 붙은 분을 세어 한 번에 다 넣은 것으로 답한다. 아무 데도 보내지 않는다 */
function push(args: Row, w: DemoWorld): Row {
  const [from, to] = [args.from as string | null | undefined, args.to as string | null | undefined]
  const charts = from && to ? chartsIn(w, from, to) : new Set<string>()
  const tagOnly = Object.keys((args.tags ?? {}) as Row).filter((chart) => !charts.has(chart)).length
  const picked = charts.size + tagOnly
  if (args.dry === true) return { v: 1, dry: true, picked, visit: charts.size, tagOnly, batches: Math.ceil(picked / BATCH) }
  return { v: 1, dry: false, picked, visit: charts.size, tagOnly, sent: picked, ...split(w, charts, from ?? null, tagOnly), noPhone: 0, rejected: 0, duplicate: 0, left: 0, more: false }
}

export const revisit: DemoPack = {
  tables: (w) => ({
    get revisit_settings() {
      return [settingsRow(w)]
    },
    get revisit_tags() {
      return tagRows(w)
    },
    get revisit_runs() {
      return runRows(w)
    },
  }),
  rules: {
    [SETTINGS]: { key: ['hospital_id'] },
    [TAGS]: {
      defaults: () => ({ enabled: true, params: {}, sort: 0 }),
      before: (row, old, db) => {
        const others = db.rows(TAGS).filter(({ id }) => id !== row.id)
        if (old === null && others.length >= TAGS_MAX) throw new DemoError('23514', 'revisit_tags: too many tags')
        if (others.some(({ name }) => String(name).toLowerCase() === String(row.name).toLowerCase())) throw new DemoError('23505', 'revisit_tags: same name')
        return row
      },
    },
    [RUNS]: { defaults: () => ({ ...EMPTY_RUN, started_at: nowStamp(), beat_at: nowStamp() }) },
  },
  rpc: { revisit_plan: plan, revisit_link: link, revisit_test: test, revisit_claim: claim, revisit_report: report },
  bit: {
    'revisit.status': () => ({ small: { v: 1, hasKey: true, hospital: HOSPITAL, pcTag: PC_TAG, testedAt: testedAt() } }),
    'revisit.ping': () => ({ small: { v: 1, ok: true, hospital: HOSPITAL, testedAt: testedAt() } }),
    'revisit.link': () => ({ small: { v: 1, saved: true, hospital: HOSPITAL, pcTag: PC_TAG, testedAt: testedAt() } }),
    'revisit.push': (args, _db, w) => ({ text: JSON.stringify(push(args, w)) }),
  },
}
