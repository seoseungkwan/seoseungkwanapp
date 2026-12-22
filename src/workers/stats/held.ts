import { compareYmd, isYmd } from '@/lib/analytics/dates'
import type { StatsRowsData } from './helperData'
import type { DateRange } from '@/types/dates'
import type { BitMemory } from './jobs'

// 받은 날만 아는 날(specs/uis-helper AC-18113.2) [환자 자료 구역]. 자료 불러오기는 달을 골라 받을 수 있어 사이가 빌 수 있다(9월 + 12월).
// 통계 메모리의 held = 아는 날 덩어리(coverage.known). 묻는 기간은 그 덩어리 하나에 다 들어야 답하고, 셈은 그 덩어리 끝까지만 본다 —
// 안 받은 날에 온 것을 '안 왔음'으로 세지 않게. held가 없으면(비트 · 손으로 넣은 엑셀뿐) 지금 규칙 그대로 불러온 범위 하나다

type Held = { range: DateRange; held?: readonly DateRange[] }

/** 기간이 맞는 날짜이고 범위 안에 다 들어가는지 */
export function isInside(range: DateRange, { from, to }: DateRange): boolean {
  if (!isYmd(from) || !isYmd(to)) return false
  return compareYmd(from, to) <= 0 && compareYmd(from, range.from) >= 0 && compareYmd(to, range.to) <= 0
}

/** 아는 날 덩어리들 */
export const runsOf = ({ range, held }: Held): readonly DateRange[] => held ?? [range]
/** 그 기간이 다 드는 덩어리. 없으면 null */
export const runOf = (memory: Held, asked: DateRange): DateRange | null => runsOf(memory).find((run) => isInside(run, asked)) ?? null

const cuts = new WeakMap<BitMemory, Map<string, BitMemory>>()

/** 그 덩어리까지만 본 메모리: 끝 뒤의 줄은 뺀다. 앞 줄은 둔다(견줄 앞 기간이 다른 덩어리에 있을 수 있다). 덩어리가 범위 전체면 같은 메모리다 */
function cutTo(bit: BitMemory, run: DateRange): BitMemory {
  if (run.from === bit.range.from && run.to === bit.range.to) return bit
  const done = cuts.get(bit) ?? new Map<string, BitMemory>()
  cuts.set(bit, done)
  const key = `${run.from}|${run.to}`
  const seen = done.get(key)
  if (seen !== undefined) return seen
  const until = (day: string) => compareYmd(day, run.to) <= 0
  const last = run.to.replaceAll('-', '')
  const upTo = <T extends readonly unknown[]>(rows: T[], at: 0 | 1): T[] => rows.filter((row) => (row[at] as string) <= last)
  const { data, extra } = bit
  const more = data.extra
  const cut: BitMemory = {
    ...bit,
    range: { from: run.from, to: run.to },
    extra: extra === null ? null : { ...extra, visits: extra.visits.filter(({ d }) => until(d)), doctorDays: extra.doctorDays.filter(({ d }) => until(d)) },
    patientDays: bit.patientDays.filter(({ date }) => until(date)),
    consumption: bit.consumption.filter(({ date }) => until(date)),
    pays: bit.pays?.filter(({ d }) => until(d)) ?? null,
    doses: bit.doses?.filter(({ d }) => until(d)) ?? null,
    data: {
      ...data,
      from: run.from,
      to: run.to,
      days: upTo(data.days, 0),
      patientDays: upTo(data.patientDays, 1),
      rows: upTo(data.rows, 1),
      ...(more === undefined
        ? {}
        : {
            extra: {
              ...more,
              visits: upTo(more.visits, 1),
              doctorDays: upTo(more.doctorDays, 0),
              ...(more.pays === undefined ? {} : { pays: upTo(more.pays, 1) }),
              ...(more.doses === undefined ? {} : { doses: upTo(more.doses, 1) }),
              ...(more.dx === undefined ? {} : { dx: upTo(more.dx, 1) }),
              ...(more.nonPays === undefined ? {} : { nonPays: upTo(more.nonPays, 1) }),
              ...(more.stays === undefined ? {} : { stays: upTo(more.stays, 1) }),
            } satisfies StatsRowsData['extra'],
          }),
    },
  }
  done.set(key, cut)
  return cut
}

/** 묻는 기간을 답할 메모리. 그 기간을 다 알지 못하면 null */
export function bitIn(bit: BitMemory, asked: DateRange): BitMemory | null {
  const run = runOf(bit, asked)
  return run === null ? null : cutTo(bit, run)
}
