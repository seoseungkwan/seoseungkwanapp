import { describe, expect, it } from 'vitest'
import { addDays, addMonths, monthOf } from '@/lib/analytics/dates'
import { loadJob } from '@/workers/stats/jobs'

// 오늘 하루만 읽은 오늘 줄 = 100일을 읽은 오늘 줄 (specs/quiet-upload AC-18208.2). 진짜 계산에 지어낸 비트 답 두 벌을 넣어 견준다
const TODAY = '2026-11-12'
const FROM = addDays(TODAY, -100)
const GROUPS = [{ id: 'g1', codes: ['AA1', 'BB2'] }, { id: 'g2', codes: ['CC3'], out: ['BB2'] }]
const chart = (n: number) => '9' + String(n).padStart(5, '0')
const compact = (day: string) => day.replaceAll('-', '')
const okSet = (period: string) => ({
  ok: true,
  period,
  totalVisits: 1,
  newPatients: 1,
  returnPatients: 0,
  totalAmount: 0,
  insurerAmount: 0,
  noncoveredAmount: 0,
  cashAmount: 0,
  cardAmount: 0,
  transferAmount: 0,
  treatments: { manual: 0, eswt: 0, carm: 0, sono: 0, cryo: 0 },
  laCodes: [],
  financeUnconfirmed: false,
  notes: [],
})

/** [환자, 날, 코드, 첫 내원일] */
type Line = readonly [number, string, string, string]
const OLD = addDays(TODAY, -60)
const LINES: Line[] = [
  [1, OLD, 'AA1', OLD], // 두 달 앞 신환
  [1, addDays(TODAY, -7), 'AA1', OLD],
  [1, TODAY, 'AA1', OLD], // 같은 처방을 또 받은 재진
  [1, TODAY, 'CC3', OLD],
  [2, TODAY, 'BB2', TODAY], // 오늘 신환
  [2, TODAY, 'CC3', TODAY],
  [3, TODAY, 'CC3', '2024-01-05'], // 이 기간 앞에 처음 온 재진
  [4, addDays(TODAY, -3), 'BB2', addDays(TODAY, -3)],
]
function answer(from: string) {
  const lines = LINES.filter(([, day]) => day >= from)
  const visits = [...new Map(lines.map(([who, day, , first]) => [`${who}|${day}`, [chart(who), compact(day), 1, compact(first)] as const])).values()]
  const days = [...new Set(lines.map(([, day]) => day))].sort()
  return JSON.stringify({
    v: 2,
    from,
    to: TODAY,
    summary: {
      visits: visits.length,
      patients: new Set(visits.map(([who]) => who)).size,
      newPatients: visits.filter(([, day, , first]) => day === first).length,
      noChart: 0,
      duplicate: 0,
      noFirst: 0,
    },
    days: days.map((day) => {
      const on = visits.filter((visit) => visit[1] === compact(day))
      return [compact(day), on.length, on.length, on.filter((visit) => visit[3] === visit[1]).length]
    }),
    patientDays: visits,
    codes: ['AA1', 'BB2', 'CC3'].filter((code) => lines.some((line) => line[2] === code)).map((code) => [code, `지어낸 ${code}`]),
    rows: lines.map(([who, day, code, first]) => [chart(who), compact(day), code, compact(first)]),
    report: { daily: [okSet(TODAY), okSet(addDays(TODAY, -1))], monthly: [okSet(monthOf(TODAY)), okSet(addMonths(monthOf(TODAY), -1))] },
  })
}
const todayLine = (from: string) => loadJob(answer(from), { from, to: TODAY, today: TODAY, closeToday: false, groups: GROUPS }).view.days!.find((day) => day.day === TODAY)!

describe('오늘만 읽기', () => {
  it('AC-18208.2: 오늘 줄의 환자 수 · 신환 · 재진 · 처방 · 묶음 숫자가 100일을 읽었을 때와 같다', () => {
    // 같은 처방 재방문(again)은 통계 탭만 쓰는 칸이고 오늘 줄에서는 아직 셀 수 없다
    const long = { ...todayLine(FROM), again: undefined }
    const short = { ...todayLine(TODAY), again: undefined }
    expect(long.totals).toMatchObject({ patients: 3, newPatients: 1, returning: 2 })
    expect(long.groups).toHaveLength(2)
    expect(short).toEqual(long)
  })
})
