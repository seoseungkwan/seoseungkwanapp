import { addDays } from '@/lib/analytics/dates'
import { isLive } from '@/lib/kakao/view'
import type { KakaoSettings } from '@/types/kakao'
import { DemoError } from '../../store'
import type { DemoDb, DemoPack, Row } from '../../types'
import { kakaoTables, TEMPLATE_ROWS } from './kakaoData'
import { dueLines, dueOf, groupAppts, kakaoSettings, personOf, planLine, replan, replanDays, replanIfOld, settle, takenToday, TEST_MAX } from './kakaoEngine'
import { dayOf, nowStamp, only, patchOnly } from './share'

// 카톡알림(/patients?tool=kakao · /kakao): 표 셋과 화면이 부르는 함수 열둘. 운영 DB 함수(kakao_*)의 규칙 그대로이고, 보내는 일은 없다.
// 체험에는 원장과 데스크가 같은 창을 쓰므로 권한(42501)은 '안 켠 의원'만 본다

const MSGS = 'kakao_msgs'
const SETTINGS = 'kakao_settings'
const TEMPLATES = 'kakao_templates'
const TEMPLATES_MAX = 20
const ITEMS_MAX = 200
const PC_TAG = /^[0-9a-f]{16}$/
const CHART = /^[0-9]{1,10}$/
const YMD = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
const CODE = /^E-[A-Z0-9-]{1,40}$/

const bad = (what: string) => new DemoError('22023', `kakao: bad ${what}`)
const today = () => dayOf(nowStamp())
/** '환자에게 보내기'를 켠 설정 줄인가 */
const isOn = (row: Row | null) => row !== null && isLive(row as Pick<KakaoSettings, 'enabled' | 'mode'>)
const isPast = (stamp: unknown) => Date.parse(String(stamp)) <= Date.now()
const msgOf = (db: DemoDb, id: unknown) => db.rows(MSGS).find((row) => row.id === id) ?? null
const templateOf = (db: DemoDb, id: unknown) => db.rows(TEMPLATES).find((row) => row.id === id) ?? null
const patchMsg = (db: DemoDb, id: unknown, patch: Row) => void db.update(MSGS, (row) => row.id === id, patch)

function requirePc(pc: unknown): void {
  if (typeof pc !== 'string' || !PC_TAG.test(pc)) throw bad('pc')
}

// ── 화면을 열 때 · 설정 ─────────────────────────────────────────

/** 처음 열기: 없는 기본 문구만 다시 넣고 오늘부터의 예약으로 보낼 줄을 맞춘다 */
function start(_args: Row, db: DemoDb): Row | null {
  const known = new Set(db.rows(TEMPLATES).map(({ id }) => id))
  const missing = TEMPLATE_ROWS.filter(({ id, builtin }) => builtin === true && !known.has(id)).map((row) => ({ ...row, solapi_id: null, talk: null }))
  if (missing.length > 0 && known.size + missing.length <= TEMPLATES_MAX) db.insert(TEMPLATES, missing)
  if (only(db, SETTINGS)?.enabled === true) replanDays(db, null)
  return only(db, SETTINGS)
}

function tick({ p_pc: pc }: Row, db: DemoDb): Row | null {
  if (pc !== null && pc !== undefined) requirePc(pc)
  const settings = only(db, SETTINGS)
  if (settings?.enabled === true) {
    if (pc === settings.pc_tag) patchOnly(db, SETTINGS, { seen_at: nowStamp() })
    replanIfOld(db)
    settle(db)
  }
  return only(db, SETTINGS)
}

function resume(_args: Row, db: DemoDb): Row | null {
  if (kakaoSettings(db).paused_day === today()) patchOnly(db, SETTINGS, { resumed_day: today(), paused_day: null })
  settle(db)
  return only(db, SETTINGS)
}

function link({ p_pc: pc }: Row, db: DemoDb): Row | null {
  kakaoSettings(db)
  requirePc(pc)
  patchOnly(db, SETTINGS, { pc_tag: pc, seen_at: nowStamp() })
  return only(db, SETTINGS)
}

// ── 보낼 줄 ─────────────────────────────────────────────────────

/** 보내지 않기 · 되돌리기(보낼 시각 전만). 그 줄의 지금 상태 */
function skip({ p_id: id, p_skip: on }: Row, db: DemoDb): unknown {
  if (typeof id !== 'string' || typeof on !== 'boolean') throw bad('skip')
  kakaoSettings(db)
  const msg = msgOf(db, id)
  if (!msg) return null
  if (on && msg.state === 'wait') patchMsg(db, id, { state: 'skip', done_at: nowStamp() })
  else if (!on && msg.state === 'skip' && !isPast(msg.due_at)) {
    patchMsg(db, id, { state: 'wait', done_at: null })
    replan(db, [[String(msg.person), String(msg.day)]]) // 그사이 예약이 바뀌었을 수 있다
  }
  return msgOf(db, id)?.state ?? null
}

/** 예약을 저장한 뒤: 확정 안내 줄과 전날 · 당일 '보내지 않기' */
function afterSave({ p_appt: id, p_confirm: confirm, p_skip: skipped }: Row, db: DemoDb): null {
  if (typeof confirm !== 'boolean' || !Array.isArray(skipped) || !skipped.every((stage) => stage === 'pre' || stage === 'day')) throw bad('save')
  const settings = kakaoSettings(db)
  const appt = db.rows('calendar_appts').find((row) => row.id === id)
  if (!appt) throw new DemoError('22023', 'kakao: no appointment')
  const [person, day] = [personOf(appt.chart, appt.name), String(appt.day)]
  if (day >= today()) {
    replan(db, [[person, day]])
    for (const msg of db.rows(MSGS)) {
      if (msg.person !== person || msg.day !== day || !(msg.stage === 'pre' || msg.stage === 'day')) continue
      if (skipped.includes(msg.stage) && msg.state === 'wait') patchMsg(db, msg.id, { state: 'skip', done_at: nowStamp() })
      if (!skipped.includes(msg.stage) && msg.state === 'skip' && !isPast(msg.due_at)) patchMsg(db, msg.id, { state: 'wait', done_at: null })
    }
    replan(db, [[person, day]])
    if (confirm) addOk(db, settings, person, day)
  }
  settle(db)
  return null
}

function addOk(db: DemoDb, settings: Row, person: string, day: string): void {
  const alive = groupAppts(db.rows('calendar_appts').filter((row) => row.day === day && row.status === 'auto' && row.auto === null)).get(`${day}|${person}`)
  if (!alive || db.rows(MSGS).some((msg) => msg.person === person && msg.day === day && msg.stage === 'ok')) return
  const line = planLine(alive, 'ok', settings)
  if (line.template !== null) db.insert(MSGS, [line])
}

type Item = { chart: string; day: string; template: string }

/** 환자 탭에서 고른 분들의 줄. 그날 산 예약이 있는 분과 이미 만든 분(취소 · 보내지 않기는 빼고)은 만들지 않는다 */
function addLines(db: DemoDb, given: unknown, dayFor: (item: Row) => unknown, due: string): Row {
  if (!Array.isArray(given) || given.length < 1 || given.length > ITEMS_MAX) throw bad('request')
  const items = (given as Row[]).map((item): Item => {
    const day = dayFor(item)
    if (typeof item.chart !== 'string' || !CHART.test(item.chart) || typeof day !== 'string' || !YMD.test(day) || !templateOf(db, item.template)) throw bad('item')
    return { chart: item.chart, day, template: String(item.template) }
  })
  const people = new Map<string, Item>()
  for (const item of items) {
    const person = personOf(item.chart, '')
    if (!people.has(person)) people.set(person, item)
  }
  const days = new Set(items.map(({ day }) => day))
  const alive = groupAppts(db.rows('calendar_appts').filter((row) => days.has(String(row.day)) && row.status === 'auto' && row.auto === null))
  const known = new Map(db.rows(MSGS).map((msg) => [`${String(msg.day)}|${String(msg.person)}|${String(msg.stage)}`, msg]))
  const fresh: Row[] = []
  let [made, appt] = [0, 0]
  for (const [person, { chart, day, template }] of people) {
    if (alive.has(`${day}|${person}`)) {
      appt += 1
      continue
    }
    const stage = day < today() ? 'late' : 'one'
    const msg = known.get(`${day}|${person}|${stage}`)
    if (msg && msg.state !== 'cancel' && msg.state !== 'skip') continue
    made += 1
    if (msg) patchMsg(db, msg.id, { state: 'wait', why: null, done_at: null, template, due_at: due })
    else fresh.push({ person, chart, day, stage, template, due_at: due })
  }
  if (fresh.length > 0) db.insert(MSGS, fresh)
  settle(db)
  return { made, appt, again: items.length - made - appt }
}

const isWhen = (x: unknown): x is 'pre' | 'day' | 'now' => x === 'pre' || x === 'day' || x === 'now'

function addOne({ p_day: day, p_when: when, p_items: items }: Row, db: DemoDb): Row {
  const settings = kakaoSettings(db)
  if (typeof day !== 'string' || !YMD.test(day) || day < today() || day > addDays(today(), 366) || !isWhen(when)) throw bad('request')
  const due = dueOf(settings, day, when)
  if (when !== 'now' && isPast(due)) throw bad('request')
  return addLines(db, items, () => day, due)
}

function addLate({ p_send: send, p_when: when, p_items: items }: Row, db: DemoDb): Row {
  const settings = kakaoSettings(db)
  if (!isWhen(when) || (when === 'now') !== (send === null || send === undefined)) throw bad('request')
  if (when !== 'now' && (String(send) < today() || String(send) > addDays(today(), 1))) throw bad('request')
  // 정기 주사는 '보내는 날'의 시각이다(전날 시각이면 그날 저녁)
  const due = when === 'now' ? nowStamp() : dueOf(settings, when === 'pre' ? addDays(String(send), 1) : String(send), when)
  if (when !== 'now' && isPast(due)) throw bad('request')
  return addLines(db, items, ({ day }) => day, due)
}

// ── 차지 · 결과 적기 ────────────────────────────────────────────

const claimed = (db: DemoDb, msg: Row): Row => {
  const { body, solapi_id, talk } = templateOf(db, msg.template) ?? {}
  return { ...msg, body, solapi_id, talk }
}

/** 이 PC가 지금 보낼 수 있나: 방식 'me' · 보내는 PC · 안 멈춤 · 하루 10건 안 */
function canSend(db: DemoDb, pc: unknown): boolean {
  const settings = only(db, SETTINGS)
  if (settings?.enabled !== true || settings.mode !== 'me' || settings.pc_tag !== pc) return false
  settle(db)
  return only(db, SETTINGS)?.paused_day !== today() && takenToday(db) < TEST_MAX
}

function testLine(db: DemoDb, template: unknown): Row {
  const id = crypto.randomUUID()
  const at = nowStamp()
  const [made] = db.insert(MSGS, [{ id, person: `t:${id.replaceAll('-', '').slice(0, 12)}`, day: today(), stage: 'test', template, due_at: at, state: 'going', mode: 'me', claimed_at: at }])
  return claimed(db, made!)
}

function claim({ p_pc: pc, p_test: test }: Row, db: DemoDb): Row | null {
  requirePc(pc)
  if (!canSend(db, pc)) return null
  if (test === true) return testLine(db, 'pre')
  const line = dueLines(db).find((msg) => templateOf(db, msg.template) !== null)
  if (!line) return null
  patchMsg(db, line.id, { state: 'going', mode: 'me', claimed_at: nowStamp() })
  return claimed(db, msgOf(db, line.id)!)
}

function claimTalk({ p_pc: pc, p_template: template }: Row, db: DemoDb): Row | null {
  requirePc(pc)
  if ((templateOf(db, template)?.talk ?? null) === null) throw new DemoError('22023', 'kakao: template not linked')
  return canSend(db, pc) ? testLine(db, template) : null
}

const SRCS: ReadonlySet<unknown> = new Set(['fu', 'res', 'gcal', 'recall'])
/** 처음 켠 날 보낼 수 있는 수 */
const FIRST_DAY_MAX = 5

/** 환자 한 분 차지하기(specs/kakao-fu-send): 되면 보내는 중 줄과 이은 문구, 안 되면 까닭. 체험은 아무 데도 보내지 않는다 */
function sendClaim({ p_pc: pc, p_src: src, p_chart: chart, p_day: day, p_template: template }: Row, db: DemoDb): Row {
  requirePc(pc)
  const settings = only(db, SETTINGS)
  if (settings === null || !isOn(settings) || settings.pc_tag !== pc) return { why: 'off' }
  settle(db)
  const at = nowStamp()
  const [now, hour] = [today(), new Date(Date.parse(at) + 9 * 3_600_000).getUTCHours()]
  if (hour >= 21 || hour < 8) return { why: 'night' }
  const isDay = typeof day === 'string' && YMD.test(day) && day >= addDays(now, -730) && day <= addDays(now, 366)
  if (!SRCS.has(src) || typeof chart !== 'string' || !CHART.test(chart) || !isDay || day < now !== (template === 'late') || (day < now && src !== 'recall') || !templateOf(db, template)?.talk) throw bad('request')
  const person = personOf(chart, '')
  const alive = groupAppts(db.rows('calendar_appts').filter((row) => row.day === day && row.status === 'auto' && row.auto === null))
  if ((src === 'fu' || src === 'recall') && alive.has(`${day}|${person}`)) return { why: 'appt' }
  const sends = db.rows(MSGS).filter((msg) => msg.stage === 'send')
  const old = sends.find((msg) => msg.person === person && msg.day === day)
  if (old && (old.state !== 'fail' || old.code === 'E-KAKAO-NOTALK')) return { why: 'again' }
  const limit = Number(settings.day_limit)
  const max = settings.live_day !== null && String(settings.live_day) < now ? limit : Math.min(limit, FIRST_DAY_MAX)
  if (sends.filter((msg) => msg.due_day === now && msg.state !== 'fail').length >= max) return { why: 'limit' }
  // 못 간 줄을 다시 차지하면 줄 번호가 바뀐다
  const line = { id: crypto.randomUUID(), chart, template, due_at: at, state: 'going', mode: settings.mode, claimed_at: at, src, msg_type: null, code: null, done_at: null }
  if (old) patchMsg(db, old.id, { ...line, due_day: now })
  else db.insert(MSGS, [{ ...line, person, day, stage: 'send' }])
  return { ...claimed(db, msgOf(db, line.id)!), why: null }
}

function report({ p_id: id, p_pc: pc, p_arrived: arrived, p_type: type, p_code: code }: Row, db: DemoDb): boolean {
  requirePc(pc)
  if (typeof arrived !== 'boolean' || (code !== null && (typeof code !== 'string' || !CODE.test(code)))) throw bad('report')
  const msg = msgOf(db, id)
  if (kakaoSettings(db).pc_tag !== pc || !msg || (msg.state !== 'going' && msg.state !== 'unsure')) return false
  const lost = code === 'E-KAKAO-NET' && !arrived && type === null
  patchMsg(db, id, { state: lost ? 'unsure' : code !== null ? 'fail' : arrived ? 'arrived' : 'sent', msg_type: type, code, done_at: nowStamp() })
  return true
}

// ── 표 ──────────────────────────────────────────────────────────

const EMPTY_MSG: Row = {
  chart: null,
  name: null,
  start_min: null,
  kinds: null,
  appt_id: null,
  state: 'wait',
  why: null,
  msg_type: null,
  code: null,
  done_at: null,
  mode: null,
  claimed_at: null,
  src: null,
}

export const kakao: DemoPack = {
  tables: kakaoTables,
  rules: {
    [SETTINGS]: {
      key: ['hospital_id'],
      // 처음 '환자에게 보내기'를 켠 날은 한 번만 적는다(첫날 5명). 켜는 조건 셋은 체험에서 처음부터 다 되어 있다
      before: (row, old) => (isOn(row) && !isOn(old) ? { ...row, live_day: row.live_day ?? today() } : row),
    },
    [TEMPLATES]: {
      defaults: () => ({ solapi_id: null, talk: null, builtin: false, sort: 0 }),
      before: (row, old, db) => {
        if (old === null && db.rows(TEMPLATES).length >= TEMPLATES_MAX) throw new DemoError('23514', 'kakao: too many templates')
        return row
      },
    },
    [MSGS]: {
      unique: [['person', 'day', 'stage']],
      defaults: () => EMPTY_MSG,
      before: (row) => ({ ...row, due_day: dayOf(String(row.due_at)) }),
    },
  },
  rpc: {
    kakao_start: start,
    kakao_tick: tick,
    kakao_resume: resume,
    kakao_link: link,
    kakao_skip: skip,
    kakao_after_save: afterSave,
    kakao_add_one: addOne,
    kakao_add_late: addLate,
    kakao_claim: claim,
    kakao_claim_talk: claimTalk,
    kakao_send_claim: sendClaim,
    kakao_report: report,
  },
}
