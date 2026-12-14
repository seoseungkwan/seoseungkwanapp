import { addDays, addMonths, addMonthsToDay, diffDays, monthRange, weekdayOf, weekStartOf } from '@/lib/analytics/dates'
import type { ScheduleColor, ScheduleRepeat } from '@/types/schedule'
import { DemoError } from '../../store'
import type { DemoDb, DemoPack, DemoWorld, Row } from '../../types'
import { daysIn, idOf, openDay, stampAt } from './share'

// 일정(/schedule): 팀장 업무 일정. 오늘이 언제든 이번 달이 차 있게 달마다 같은 날 틀로 만든다(쉬는 날이면 다음 문 여는 날).
// 반복 일정의 [이 일정만] · [앞으로 모두]는 DB 함수 schedule_change를 그대로 흉내 낸다

const TABLE = 'schedule_events'

type Event = {
  day: string
  end?: string
  title: string
  /** [시작, 끝] 분. 없으면 하루 종일 */
  time?: readonly [number, number]
  color: ScheduleColor
  repeat?: ScheduleRepeat
  memo?: string
}

const at = (hour: number, minutes: number, long: number) => [hour * 60 + minutes, hour * 60 + minutes + long] as const

/** 달마다 같은 날 틀: [날, 일정] */
const MONTHLY: readonly (readonly [number, Omit<Event, 'day'>])[] = [
  [2, { title: '보험사 담당자 통화', time: at(15, 0, 30), color: 'graphite' }],
  [4, { title: '의료기기 업체 미팅', time: at(15, 0, 60), color: 'grape', memo: '충격파 기계 소모품 값 비교' }],
  [7, { title: '청구 점검 돌리기', time: at(10, 30, 60), color: 'peacock', memo: '지난달 진료분 마지막 점검' }],
  [8, { title: '세무사 통화', time: at(16, 0, 30), color: 'graphite' }],
  [11, { title: '물리치료실 직원 면담', time: at(11, 0, 30), color: 'grape' }],
  [13, { title: '소방 점검 입회', time: at(10, 0, 60), color: 'sage' }],
  [16, { title: '직원 건강검진 예약', time: at(13, 30, 30), color: 'banana' }],
  [18, { title: '데스크 직원 면담', time: at(11, 0, 30), color: 'grape' }],
  [21, { title: '인테리어 업체 미팅', time: at(14, 0, 60), color: 'grape', memo: '대기실 의자 바꾸기 견적' }],
  [23, { title: '재고 세기', time: at(10, 0, 60), color: 'sage' }],
  [28, { title: '월말 결산', color: 'graphite', memo: '매출 · 지출 정리, 세무사에게 보낼 자료 모으기' }],
]

/** 오늘 둘레의 할 일(오늘 화면이 비지 않게) */
const NEAR: readonly (readonly [number, Omit<Event, 'day'>])[] = [
  [0, { title: '물품 발주', time: at(10, 0, 30), color: 'sage', memo: '주사기 · 거즈 남은 양 보고 넣기' }],
  [0, { title: '원장님께 주간 보고', time: at(17, 30, 30), color: 'peacock' }],
  [1, { title: '새 직원 첫 출근 안내', time: at(9, 0, 60), color: 'grape', memo: '사물함 열쇠, 근무표 전하기' }],
  [3, { title: '직원 회식', time: at(19, 0, 120), color: 'grape', memo: '식당 예약 확인' }],
]

function events(w: DemoWorld): Event[] {
  const month = w.today.slice(0, 7)
  const start = `${addMonths(month, -3)}-01`
  const repeats: Event[] = [
    { day: weekStartOf(addDays(start, 6)), title: '주간 회의', time: at(9, 0, 30), color: 'peacock', repeat: 'week', memo: '지난주 할 일 확인, 이번 주 예약 수 보기' },
    { day: addDays(start, 2), title: '물품 점검', time: at(14, 0, 60), color: 'sage', repeat: 'month', memo: '주사기 · 거즈 · 소독약 남은 양 보기' },
    { day: addDays(start, 9), title: '청구 마감', color: 'tomato', repeat: 'month', memo: '청구 보내기 마지막 날' },
    { day: addDays(start, 24), title: '급여 나가는 날', color: 'tomato', repeat: 'month' },
  ]
  const months = [-1, 0, 1].map((n) => monthRange(addMonths(month, n)))
  const planned = months.flatMap(({ from }) => MONTHLY.map(([day, event]) => ({ ...event, day: openDay(w, addDays(from, day - 1)) })))
  const near = NEAR.map(([ahead, event]) => ({ ...event, day: openDay(w, addDays(w.today, ahead)) }))
  const closed = daysIn(months[0]!.from, months[2]!.to).filter((day) => weekdayOf(day) !== 7 && !w.isOpen(day))
  return [...repeats, ...planned, ...near, ...closed.map((day): Event => ({ day, title: '휴진', color: 'graphite' }))]
}

const eventRows = (w: DemoWorld): Row[] =>
  events(w).map(({ day, end = day, title, time, color, repeat = 'none', memo = '' }, i) => ({
    id: idOf('c', i + 1),
    title,
    start_day: day,
    end_day: end,
    all_day: time === undefined,
    start_min: time?.[0] ?? null,
    end_min: time?.[1] ?? null,
    repeat,
    repeat_until: null,
    skip_days: [],
    color,
    memo,
    created_at: stampAt(addMonthsToDay(w.today, -1), 600 + i),
    updated_at: stampAt(addMonthsToDay(w.today, -1), 600 + i),
  }))

// ── schedule_change ─────────────────────────────────────────────

const SKIPS_MAX = 500
const NEW_COLUMNS = ['title', 'start_day', 'end_day', 'all_day', 'start_min', 'end_min', 'repeat', 'color', 'memo'] as const

/** 그날이 이 반복 묶음의 회차인가 */
function isTurn(row: Row, day: string): boolean {
  const [start, until] = [String(row.start_day), row.repeat_until as string | null]
  if (row.repeat === 'none' || day < start || (until !== null && day > until) || (row.skip_days as string[]).includes(day)) return false
  if (row.repeat === 'week') return diffDays(start, day) % 7 === 0
  const months = (Number(day.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(day.slice(5, 7)) - Number(start.slice(5, 7))
  return addMonthsToDay(start, months) === day
}

/** 한 회차를 '이 일정만'(one) 또는 '앞으로 모두'(future)로 고치거나(p_event) 지운다(null). 새 줄을 넣었으면 그 id, 아니면 그 줄 id */
function change({ p_id: id, p_day, p_scope: scope, p_event: given }: Row, db: DemoDb): unknown {
  const day = String(p_day)
  if ((scope !== 'one' && scope !== 'future') || typeof p_day !== 'string') throw new DemoError('22023', 'schedule_change: bad argument')
  const row = db.rows(TABLE).find((one) => one.id === id)
  if (!row) throw new DemoError('P0002', 'schedule_change: no event')
  if (!isTurn(row, day)) throw new DemoError('22023', 'schedule_change: not an occurrence')
  const skips = row.skip_days as string[]
  const patch = (next: Row) => void db.update(TABLE, (one) => one.id === id, next)
  const event = given ? { memo: '', ...Object.fromEntries(NEW_COLUMNS.flatMap((column) => (Object.hasOwn(given as Row, column) ? [[column, (given as Row)[column]]] : []))) } : null
  const add = (next: Row) => db.insert(TABLE, [next])[0]!.id

  if (scope === 'one') {
    if (skips.length >= SKIPS_MAX) throw new DemoError('54000', 'schedule_change: too many skipped days')
    patch({ skip_days: [...skips, day].sort() })
    return event ? add({ ...event, repeat: 'none' }) : id
  }
  if (day === row.start_day) {
    if (!event) {
      db.remove(TABLE, (one) => one.id === id)
      return id
    }
    const next = event as Row
    const same = next.start_day === row.start_day && next.repeat === row.repeat
    const keeps = next.repeat !== 'none' && row.repeat_until !== null && String(row.repeat_until) >= String(next.start_day)
    patch({ ...next, skip_days: same ? skips : [], repeat_until: keeps ? row.repeat_until : null })
    return id
  }
  patch({ repeat_until: addDays(day, -1), skip_days: skips.filter((skip) => skip < day) })
  return event ? add(event) : id
}

export const schedule: DemoPack = {
  tables: (w) => ({
    get schedule_events() {
      return eventRows(w)
    },
  }),
  rules: { [TABLE]: { defaults: () => ({ repeat: 'none', repeat_until: null, skip_days: [], start_min: null, end_min: null, color: 'peacock', memo: '' }) } },
  rpc: { schedule_change: change },
}
