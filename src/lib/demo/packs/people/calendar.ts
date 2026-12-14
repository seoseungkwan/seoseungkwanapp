import { addDays, addMonthsToDay } from '@/lib/analytics/dates'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import { DemoError } from '../../store'
import type { BitAnswer, DemoAppt, DemoDb, DemoPack, DemoWorld, Row, TableRule } from '../../types'
import { seedOf } from '../../world/rng'
import { syncKakao } from './kakaoEngine'
import { bookStaff, cameOf, compact, daysIn, idOf, minutesNow, minutesOf, nowStamp, once, openDay, stampAt } from './share'

// 예약(/calendar). 예약 줄은 세계의 apptsOn에서 나오고(지난 12달 ~ 앞으로), 더하기 · 옮기기 · 고치기 · 지우기 · 도착 표시는 그 줄에 그대로 적힌다.
// 트리거 흉내: 자리를 옮기면 처음 자리를 적고 도착 표시를 비움(before) → 바뀜 숫자 + 1, 카톡 보낼 줄 맞춤(after).
// 구글 캘린더는 잇지 않은 병원이다(gcal_links가 비어 있음, AC-14005.4)

// ── 설정 ────────────────────────────────────────────────────────

const SHOCK_MINUTES = 20
const KINDS: Readonly<Record<DemoAppt['kind'], { id: string; name: string }>> = {
  도수: { id: 'dosu', name: '도수' },
  체외충격파: { id: 'shock', name: '충격파' },
  주사: { id: 'inj', name: '주사' },
  진료: { id: 'visit', name: '진료' },
}

const settingsRow = (w: DemoWorld): Row => ({
  kinds: DEFAULT_CAL_SETTINGS.kinds.map((kind) => (kind.id === 'shock' ? { ...kind, len: SHOCK_MINUTES } : kind)),
  staff: bookStaff(w),
  open_hour: 9,
  close_hour: 19,
  sunday: false,
})

// ── 예약 ────────────────────────────────────────────────────────

/** 구글과 잇지 않은 예약의 구글 칸 */
const NO_GOOGLE: Row = {
  g_event_id: null,
  g_updated: null,
  g_title: null,
  g_color: null,
  color_from: 'app',
  g_keep_title: false,
  g_moved: false,
  g_gone: false,
  g_wait: null,
  g_wait_at: null,
  g_note: null,
  g_from: null,
  g_how: null,
}
const MEMOS = ['보호자 동행', '주차 필요', '지난번과 같은 부위', '늦으면 전화 달라고 하심', '엎드리기 힘들어하심', '왼쪽부터', '치료 뒤 원장님 진료', '다음 달부터 오전만 가능']
const AUTO: Readonly<Record<DemoAppt['state'], string | null>> = { came: 'came', noshow: 'noshow', cancelled: null, planned: null }

function apptRow(w: DemoWorld, { id, date, time, minutes, chart, kind, who, state }: DemoAppt): Row {
  const seed = seedOf(id)
  const start = minutesOf(time)
  const staff = bookStaff(w).find(({ name }) => name === who)
  // 스무 건에 하나는 하루나 이틀 앞에서 옮겨 온 예약이다
  const from = seed % 20 === 0 ? openDay(w, addDays(date, -1 - (seed % 2)), -1) : date
  const made = stampAt(addDays(from < w.today ? from : w.today, -3 - (seed % 9)), 540 + (seed % 560))
  return {
    id: idOf('a', Number(id.slice(1))),
    day: date,
    start_min: start,
    len_min: minutes,
    name: w.patient(chart)?.name ?? '이○름',
    chart,
    staff_id: staff?.id ?? null,
    staff_name: staff?.name ?? null,
    staff_mark: staff?.mark ?? null,
    kind_id: KINDS[kind].id,
    kind_name: KINDS[kind].name,
    memo: seed % 9 === 4 ? MEMOS[(seed >>> 8) % MEMOS.length]! : '',
    status: state === 'cancelled' ? 'cancel' : 'auto',
    auto: AUTO[state],
    orig_day: from < date ? from : null,
    orig_start: from < date ? start : null,
    ...NO_GOOGLE,
    created_at: made,
    updated_at: made,
  }
}

/** 처음 예약 줄 모두(지난 12달 ~ 앞으로 8주). 카톡 처음 줄도 이것으로 만든다 */
export const apptRows = once((w) => daysIn(addMonthsToDay(w.today, -12), addDays(w.today, 56)).flatMap((day) => w.apptsOn(day).map((appt) => apptRow(w, appt))))

// ── 종일 메모 · 휴무 ────────────────────────────────────────────

const NO_STAFF: Row = { staff_id: null, staff_name: null, part: null, leave_id: null }
const MEMO_DAYS: readonly (readonly [number, string])[] = [
  [-11, '소독기 점검'],
  [-6, '물품 들어오는 날'],
  [-1, '전화 상담 많은 날'],
  [0, '원내 회의 12:30'],
  [3, '독감 주사 문의 많음'],
  [8, '물품 들어오는 날'],
  [15, '재고 세는 날'],
]
const OFF_MAX = 5

function alldayRows(w: DemoWorld): Row[] {
  const memos = new Map(MEMO_DAYS.map(([ahead, memo]) => [openDay(w, addDays(w.today, ahead)), memo]))
  // 휴무: 문 연 날인데 예약이 하나도 안 잡힌 물리치료 직원(원장님은 진료 자료가 있어 쉬지 않는다)
  const offs = daysIn(addDays(w.today, -10), addDays(w.today, 18))
    .filter((day) => w.isOpen(day) && w.apptsOn(day).length > 0)
    .flatMap((day) => {
      const busy = new Set(w.apptsOn(day).map(({ who }) => who))
      const free = bookStaff(w).filter(({ id, name }) => Number(id.slice(1)) >= 8 && !busy.has(name))
      return free.length > 0 ? [{ day, free: free[seedOf(`off|${day}`) % free.length]! }] : []
    })
  const spread = offs.filter((_, i) => i % Math.ceil(offs.length / OFF_MAX || 1) === 0)
  return [
    ...[...memos].map(([day, memo]) => ({ day, type: 'memo', memo, ...NO_STAFF })),
    ...spread.map(({ day, free }) => ({ day, type: 'off', memo: null, ...NO_STAFF, staff_id: free.id, staff_name: free.name })),
  ].map((row, i) => ({ id: idOf('d', i + 1), ...row, g_event_id: null, g_updated: null, g_wait: false, g_wait_at: null, g_color: null, created_at: stampAt(addDays(w.today, -20), 600 + i) }))
}

// ── 트리거 ──────────────────────────────────────────────────────

/** 다른 PC에 알리는 바뀜 숫자 */
function bump(db: DemoDb): void {
  const rev = Number(db.rows('calendar_rev')[0]?.rev ?? 0)
  db.update('calendar_rev', () => true, { rev: rev + 1, changed_at: nowStamp() })
}

/** 자리가 바뀌면 도착 표시를 비우고 처음 자리를 적는다. 처음 자리로 돌아오면 지운다 */
function move(row: Row, old: Row | null): Row {
  if (!old || (row.day === old.day && row.start_min === old.start_min)) return row
  const orig = old.orig_day === null ? { orig_day: old.day, orig_start: old.start_min } : { orig_day: old.orig_day, orig_start: old.orig_start }
  const home = orig.orig_day === row.day && orig.orig_start === row.start_min
  return { ...row, auto: null, ...(home ? { orig_day: null, orig_start: null } : orig) }
}

const rules: Record<string, TableRule> = {
  calendar_settings: { key: ['hospital_id'], defaults: () => ({ open_hour: 9, close_hour: 19, sunday: false, staff: [] }), after: (_, db) => bump(db) },
  calendar_rev: { key: ['hospital_id'] },
  calendar_appts: {
    defaults: () => ({ memo: '', status: 'auto', auto: null, orig_day: null, orig_start: null, ...NO_GOOGLE }),
    before: move,
    after: ({ now, old }, db) => {
      bump(db)
      syncKakao(now, old, db)
    },
  },
  calendar_allday: {
    unique: [['day', 'staff_id']],
    defaults: () => ({ memo: null, ...NO_STAFF, g_event_id: null, g_updated: null, g_wait: false, g_wait_at: null, g_color: null }),
    before: (row, old) => {
      if (old?.type === 'off' && (row.day !== old.day || row.memo !== old.memo)) throw new DemoError('P0001', 'calendar_allday: off row is fixed')
      return row
    },
    after: (_, db) => bump(db),
  },
}

// ── 비트 흉내: 찾기 · 접수 ──────────────────────────────────────

const FOUND_MAX = 20

/** 환자 이름의 ○는 아무 글자와 맞는다('김하늘'로 '김○늘'을 찾는다) */
function nameHas(name: string, typed: string): boolean {
  const [letters, asked] = [[...name], [...typed]]
  return letters.some((_, at) => asked.every((letter, i) => letters[at + i] !== undefined && (letters[at + i] === '○' || letters[at + i] === letter)))
}

export function calfind(args: Row, _db: DemoDb, w: DemoWorld): BitAnswer {
  const q = String(args.q ?? '').trim()
  const came = cameOf(w)
  const lastOf = (chart: string) => came.get(chart)?.days.at(-1) ?? ''
  const found = w.patients
    .filter(({ chart, name }) => q !== '' && (/^\d+$/.test(q) ? chart.startsWith(q) : nameHas(name, q)))
    .sort((a, b) => Number(b.chart === q) - Number(a.chart === q) || lastOf(b.chart).localeCompare(lastOf(a.chart)) || Number(a.chart) - Number(b.chart))
  const rows = found.slice(0, FOUND_MAX).map(({ chart, name, sex, birth }) => [chart, name, sex, compact(birth), compact(lastOf(chart)) || null])
  return { text: JSON.stringify({ v: 1, kind: 'calfind', today: w.today, more: found.length > FOUND_MAX, rows }) }
}

/** 그 기간에 온 분(차트번호)과 비트 예약. 자료의 오늘은 낮에 멈춰 있어, 시각이 된 오늘 예약은 그때 오신 것으로 친다(안 오신 분은 그대로) */
export function calday(args: Row, db: DemoDb, w: DemoWorld): BitAnswer {
  const [from, to] = [String(args.from), String(args.to)]
  const came = new Set<string>()
  for (const day of daysIn(from, to < w.today ? to : w.today)) for (const { chart } of w.visitsOn(day)) came.add(`${compact(day)}|${chart}`)
  if (from <= w.today && w.today <= to) {
    for (const { day, chart, status, auto, start_min: start } of db.rows('calendar_appts')) {
      if (day === w.today && chart && status === 'auto' && auto !== 'noshow' && Number(start) <= minutesNow()) came.add(`${compact(w.today)}|${String(chart)}`)
    }
  }
  return { text: JSON.stringify({ v: 1, kind: 'calday', from, to, today: w.today, came: [...came].map((pair) => pair.split('|')), rsv: [] }) }
}

export const calendar: DemoPack = {
  tables: (w) => ({
    get calendar_settings() {
      return [settingsRow(w)]
    },
    get calendar_appts() {
      return apptRows(w)
    },
    get calendar_allday() {
      return alldayRows(w)
    },
    calendar_rev: [{ rev: 1, changed_at: stampAt(w.today, 540) }],
    // 구글 캘린더는 '연결 전'
    gcal_links: [],
    gcal_state: [],
    gcal_fixes: [],
    gcal_deletes: [],
    gcal_off_days: [],
  }),
  rules,
  rpc: { calendar_off_names: () => [] }, // 이은 뒤 구글에 올릴 휴무 이름. 연결 전이라 없다
}
