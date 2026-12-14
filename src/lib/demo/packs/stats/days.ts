import { addDays, addMonths, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import { validateDayPayload, validateMonthPayload, validateMonthSections } from '@/lib/payload/validate'
import type { DateRange } from '@/types/dates'
import type { InjWeekPage } from '@/types/injWeek'
import { injWeekJob, loadJob } from '@/workers/stats/jobs'
import type { DemoWorld } from '../../types'
import { worldMonths } from '../../world'
import { statsRows } from './raw'
import { DEFS, PICK_SET, SUNAP } from './settings'

// 통계 날 줄(stats_days) · 달 줄(stats_months) · 주차별 치료 현황 장. 비트 원본 글(raw.ts)을 화면이 쓰는 진짜 셈(workers/stats/jobs.ts)에 넣은 결과다.
// 24달을 한 번에 세면 화면이 몇 초 멈춘다 → 최근 100일 남짓(대시보드가 여는 만큼)만 그 자리에서 세고, 그 앞은 뒤 Worker(warm.ts)가 통째로 센다.
// 조각으로 세도 통째로 센 것과 글자까지 같다: 읽기 끝은 늘 오늘, 앞으로 한 달 더 읽고, 조각 밖은 조각에 온 환자의 접수만 넣는다(stats.test.ts가 견준다)

export type Loaded = ReturnType<typeof loadJob>
/** 자리 이름 → 값. 자리는 `day/2026-11-02` · `month/2026-11`(달 줄과 세 칸 합계) · `q30d/bit`(저장본, saved.ts) */
export type Slots = [slot: string, value: object | null][]
export type MonthBody = { payload: object; sections: object | null }

/** 값을 세계마다 한 번만 만든다 */
export function once<T>(make: (w: DemoWorld) => T): (w: DemoWorld) => T {
  const made = new WeakMap<DemoWorld, { value: T }>()
  return (w) => {
    const known = made.get(w) ?? { value: make(w) }
    made.set(w, known)
    return known.value
  }
}

export function countStats(w: DemoWorld, read: DateRange, core: DateRange | null = null): Loaded {
  return loadJob(statsRows(w, read, core), { ...read, today: w.today, closeToday: false, groups: DEFS, sunap: SUNAP, monthOnce: { picks: PICK_SET } })
}

/** 그 자리에서 세는 첫날: 오늘 100일 앞이 든 달의 1일(대시보드 · 저절로 올리기 · 통계 [이 기간]이 여기까지 읽는다) */
export const recentFrom = (today: string): string => monthRange(monthOf(addDays(today, -100))).from

function slotsOf(view: Loaded['view'], core: DateRange): Slots {
  const inCore = (day: string) => day >= core.from && day <= core.to
  const sections = new Map((view.sections ?? []).map((row) => [row.month, row]))
  return [
    ...(view.months ?? []).filter(({ month }) => inCore(`${month}-01`)).map((row): Slots[number] => {
      const body: MonthBody = { payload: validateMonthPayload(row)!, sections: validateMonthSections(sections.get(row.month)) }
      return [`month/${row.month}`, body]
    }),
    ...(view.days ?? []).filter(({ day }) => inCore(day)).map((row): Slots[number] => [`day/${row.day}`, validateDayPayload(row)]),
  ]
}

/** core 안의 날 · 달 줄만 센다 */
function countCore(w: DemoWorld, core: DateRange): { slots: Map<string, object | null>; bit: Loaded['bit'] } {
  const { view, bit } = countStats(w, { from: addDays(core.from, -31), to: w.today }, core)
  return { slots: new Map(slotsOf(view, core)), bit }
}

const recent = once((w) => countCore(w, { from: recentFrom(w.today), to: w.today }))

/** 최근 앞의 달들을 24달 통째로 센다(뒤 Worker) */
export function oldSlots(w: DemoWorld): Slots {
  const core = { from: w.from, to: addDays(recentFrom(w.today), -1) }
  return slotsOf(countStats(w, { from: w.from, to: w.today }).view, core)
}

/** 한 달만 먼저(AI 리포트가 견주는 작년 같은 달) */
export const monthSlots = (w: DemoWorld, month: string): Slots => [...countCore(w, monthRange(month)).slots].filter(([slot]) => slot === `month/${month}`)

const chunks = once(() => new Map<string, Map<string, object | null>>())

/** 뒤 Worker가 없을 때 옛 자리 하나: 그 자리가 든 석 달을 그 자리에서 센다 */
function oldSlot(w: DemoWorld, slot: string): object | null {
  const month = slot.split('/')[1]!.slice(0, 7)
  const at = worldMonths(w).indexOf(month)
  const first = addMonths(month, -(at % 3))
  const known = chunks(w).get(first)
  const to = addDays(recentFrom(w.today), -1)
  const end = monthRange(addMonths(first, 2)).to
  const made = known ?? countCore(w, { from: monthRange(first).from, to: end < to ? end : to }).slots
  chunks(w).set(first, made)
  return made.get(slot) ?? null
}

/** 최근 조각보다 앞의 날 · 달인가(뒤 Worker가 세는 것) */
export const isOld = (w: DemoWorld, slot: string): boolean => slot.split('/')[1]! < recentFrom(w.today).slice(0, slot.startsWith('day') ? 10 : 7)

/** 날 · 달 자리의 값. old는 뒤 Worker의 답: undefined면 이 자리에서 세고, null이면 아직 세는 중이다 */
export function statsSlot(w: DemoWorld, slot: string, old: (slot: string) => object | null | undefined): object | null {
  if (!isOld(w, slot)) return recent(w).slots.get(slot) ?? null
  const given = old(slot)
  return given === undefined ? oldSlot(w, slot) : given
}

/** 저장된 날(문 연 날만 — 도우미 답도 접수가 있는 날만 온다) · 저장된 달 */
export const savedDays = once((w) => eachDay({ from: w.from, to: w.today }).filter((day) => w.isOpen(day)))
export const savedMonths = (w: DemoWorld): string[] => worldMonths(w)

/** 주차별 치료 현황을 둘 달: 앞 달까지 다 있는 최근 세 달(저절로 올리기가 두는 만큼) */
export const injMonths = (today: string): string[] => [-2, -1, 0].map((n) => addMonths(monthOf(today), n))
export type InjBody = InjWeekPage & { v: 1; group: string }
/** 묶음 하나의 그 달 장(최근 조각으로 센다 — 통째로 센 것과 같다) */
export function injBody(w: DemoWorld, month: string, group: { key: string; name: string }): InjBody | null {
  const view = injWeekJob(recent(w).bit, { months: [month], group: group.key })
  const page = view.kind === 'ready' ? view.pages[0] : undefined
  return page === undefined ? null : { v: 1, group: group.name, ...page }
}
