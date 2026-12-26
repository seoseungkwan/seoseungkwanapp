import { addDays, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DemoDb, DemoWorld, Row, TableRule } from '../../types'
import { DemoError } from '../../store'
import { injBody, injMonths, isOld, once, savedDays, savedMonths, statsSlot, type MonthBody } from './days'
import { lazyJson } from './lazy'
import { COURSE_SLOT, courseBody, savedMarks, savedWorks, YEAR_SLOT, yearBody, type SavedMark } from './saved'
import { INJ_GROUP, INJ_GROUPS } from './settings'
import { createWarm, type Lane, type Warm } from './warm'

// 통계 숫자 표: 날 · 달 줄, 덮은 기간, 저장본, 주차별 치료 현황, 우리 의원 경험, 신환 1년, 대시보드 날 줄. 표를 열 때는 줄 목록만 만들고 몸은 화면이 읽을 때 센다(lazy.ts)

const warm = once((w): Warm => createWarm(w.today))
const OLD_LANE: Lane = 1
const COUNTED_LANE: Lane = 2

const atKorea = (day: string, time: string) => new Date(`${day}T${time}:00+09:00`).toISOString()
/** 아침 저절로 올리기가 끝난 시각 · 오늘 줄을 마지막으로 저장한 시각. 아직 그 시각이 안 됐으면 지금 */
const stamp = (w: DemoWorld, time: string) => [atKorea(w.today, time), new Date().toISOString()].sort()[0]!

/** 병원마다 한 줄인 합계. 여러 달을 세느라 몇 초 걸려 뒤에서 다 셀 때까지 답을 늦춘다. 뒤 Worker가 없으면 그 자리에서 센다 */
function countedRow(w: DemoWorld, slot: string, count: (w: DemoWorld) => object | null): Row {
  const body = () => {
    const given = warm(w).get(slot, COUNTED_LANE)
    return given === undefined ? count(w) : given
  }
  return { body: lazyJson(body, () => warm(w).when(slot, COUNTED_LANE)), updated_at: stamp(w, '08:40') }
}

/** 통계 화면은 저장본이 도착했다는 신호를 듣고 날 줄을 다시 읽는다 → 세는 동안 비워 둔다. 다른 화면은 듣지 않으니 다 셀 때까지 답을 늦춘다(whenOld) */
const listens = () => /\/stats\/?$/.test(globalThis.location?.pathname ?? '')
const slotOf = (w: DemoWorld, slot: string) =>
  statsSlot(w, slot, (old) => {
    const given = warm(w).get(old, OLD_LANE)
    return given === null && !listens() ? undefined : given
  })

/** 옛 줄이 뒤에서 다 세어질 때까지. 뒤 Worker가 없으면 바로 끝나고 그 자리에서 센다 */
const whenOld = (w: DemoWorld, slot: string) => () => (isOld(w, slot) && !listens() ? warm(w).when(slot, OLD_LANE) : undefined)

/** 그 달들의 통계 줄이 다 세어질 때까지(뒤 Worker가 있을 때만 기다린다) */
export async function monthsReady(w: DemoWorld, months: readonly string[]): Promise<void> {
  const old = savedMonths(w).filter((month) => months.includes(month) && isOld(w, `month/${month}`))
  await Promise.all(old.map((month) => warm(w).when(`month/${month}`, OLD_LANE)))
}

const works = once((w) => new Map(savedWorks(w).map((work) => [work.name, work])))
const quick = once(() => new Map<string, object | null>())
/** 뒤 Worker가 없는 곳(시험 · 아주 옛 브라우저)에서 그 자리에 세는 열쇠: 빠른 단추 셋과 보고 숫자, 이번 달(그 열쇠를 골랐을 때만) */
function quickBody(w: DemoWorld, { slot, key, part }: SavedMark): object | null {
  const made = quick(w)
  if (made.has(slot)) return made.get(slot)!
  const daily = /^q(7|30|90)d$/.test(key) || slot === 'all/report'
  const thisMonth = key === `m${w.today.slice(5, 7)}` && part === 'bit'
  if (!daily && !thisMonth) return null
  for (const [each, body] of works(w).get(key === 'all' ? 'report' : key)!.run()) made.set(each, body)
  return made.get(slot) ?? null
}

/** 주차별 치료 현황: 처음 보이는 주사치료 묶음은 아직이어도 이 자리에서 세고, 다른 묶음은 뒤에서 온 것만 보인다 */
function weekBody(w: DemoWorld, month: string, group: (typeof INJ_GROUPS)[number]): object | null {
  const given = warm(w).get(`inj/${month}/${group.key}`, 0)
  return given ?? (group.key === INJ_GROUP.key ? injBody(w, month, group) : null)
}

const laneOf = once((w) => new Map([...works(w).values()].flatMap((work) => work.slots.map((slot) => [slot, work.lane] as const))))
function savedBody(w: DemoWorld, mark: SavedMark): object | null {
  const given = warm(w).get(mark.slot, laneOf(w).get(mark.slot)!)
  return given === undefined ? quickBody(w, mark) : given
}

export const statsTables = (w: DemoWorld) => ({
  get stats_days(): Row[] {
    const [done, now] = [stamp(w, '08:40'), stamp(w, '15:02')]
    // 첫 화면이 이 표를 연다: 지금부터 옛 줄과 저장본을 뒤에서 세어 둔다
    warm(w).start(OLD_LANE)
    warm(w).start(0)
    return savedDays(w).map((day) => ({ day, partial: day === w.today, source: 'bit', payload: lazyJson(() => slotOf(w, `day/${day}`), whenOld(w, `day/${day}`)), updated_at: day === w.today ? now : done }))
  },
  get stats_months(): Row[] {
    const done = stamp(w, '08:40')
    return savedMonths(w).map((month) => {
      const body = () => slotOf(w, `month/${month}`) as MonthBody | null
      const ready = whenOld(w, `month/${month}`)
      return { month, partial: month === monthOf(w.today), source: 'bit', payload: lazyJson(() => body()?.payload ?? null, ready), sections: lazyJson(() => body()?.sections ?? null, ready), updated_at: done }
    })
  },
  get stats_coverage(): Row[] {
    return [{ id: 1, from_day: w.from, to_day: addDays(w.today, -1), source: 'bit', created_at: stamp(w, '08:40') }]
  },
  get stats_snapshots(): Row[] {
    const done = stamp(w, '08:40')
    return savedMarks(w.today).map((mark) => ({ period_key: mark.key, part: mark.part, as_of: mark.asOf, span: mark.span, sig: mark.sig, body: lazyJson(() => savedBody(w, mark)), updated_at: done }))
  },
  get stats_inj_weeks(): Row[] {
    const done = stamp(w, '08:40')
    return injMonths(w.today).flatMap((month) =>
      INJ_GROUPS.map((group) => ({
        month,
        grp: group.key,
        loaded_to: [monthRange(month).to, w.today].sort()[0],
        page: lazyJson(() => weekBody(w, month, group)),
        updated_at: done,
      })),
    )
  },
  get stats_courses(): Row[] {
    return [countedRow(w, COURSE_SLOT, courseBody)]
  },
  get stats_fresh_years(): Row[] {
    return [countedRow(w, YEAR_SLOT, yearBody)]
  },
  /** 대시보드가 체험 비트를 읽고 스스로 채운다 */
  get dash_days(): Row[] {
    return []
  },
})

/** 다 된 줄을 덜 된 줄이 덮지 못한다 */
const keepDone: TableRule['before'] = (row, old) => (old !== null && old.partial === false && row.partial === true ? old : row)

export const statsRules: Record<string, TableRule> = {
  stats_days: { key: ['hospital_id', 'day'], before: keepDone },
  stats_months: { key: ['hospital_id', 'month'], before: keepDone },
  stats_snapshots: {
    key: ['hospital_id', 'period_key', 'part'],
    before: (row, old) => (old !== null && old.sig === row.sig && String(row.as_of) < String(old.as_of) ? old : row),
  },
  stats_inj_weeks: { key: ['hospital_id', 'month', 'grp'] },
  stats_courses: { key: ['hospital_id'] },
  stats_fresh_years: { key: ['hospital_id'] },
  dash_days: { key: ['hospital_id', 'day'], before: keepDone },
}

/** save_dash_days: 대시보드가 비트에서 읽은 날 줄. 오늘 100일 앞 ~ 오늘만 받는다 */
export function saveDashDays({ p_rows }: Row, db: DemoDb, w: DemoWorld): boolean {
  const rows = p_rows as Row[]
  if (!Array.isArray(rows) || rows.length > 100) throw new DemoError('22023', 'bad rows')
  if (rows.some(({ day }) => typeof day !== 'string' || day > w.today || day < addDays(w.today, -100))) throw new DemoError('22023', 'bad day')
  for (const row of rows) {
    // 매출 합계는 온 때만 바꾼다(spec dash-money AC-18701.2)
    const patch = { partial: row.partial, payload: row.payload, ...(row.sales == null ? {} : { sales: row.sales, sales_at: new Date().toISOString() }) }
    if (db.update('dash_days', ({ day }) => day === row.day, patch).length === 0) db.insert('dash_days', [{ day: row.day, ...patch }])
  }
  return true
}
