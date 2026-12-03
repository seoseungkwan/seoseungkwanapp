import { describe, expect, it } from 'vitest'
import { diffDays } from '@/lib/analytics/dates'
import type { ApptAuto, ApptStatus, CalSlotRow } from '@/types/calendar'
import { NO_STAFF_ID } from './counts'
import { rebookRates } from './rebook'

// 시행자별 다시 예약 (spec stats-insights REQ-6104 AC-6104.2, design.md '다시 예약').
// 예약 줄은 listCalendarSlots 모양(이름·메모 없음)이고 차트번호·시행자는 모두 지어낸 것이다

const TODAY = '2026-11-18'
const EDGE = '2026-11-04' // 오늘 − 14일

const slot = (
  day: string,
  chart: string | null,
  { staffId = 'ga', status = 'came', auto = null }: { staffId?: string | null; status?: ApptStatus; auto?: ApptAuto } = {},
): CalSlotRow => ({
  day,
  staffId,
  staffName: staffId === null ? null : staffId === 'ga' ? '한○○' : '윤○○',
  kindId: 'dosu',
  kindName: '도수',
  status,
  auto,
  start: 600,
  len: 30,
  chart,
})

// 다섯 명이 와서(대상 5) 셋이 14일 안에 같은 시행자 예약을 또 잡았다
const FIVE = [
  slot('2026-10-01', '91001'),
  slot('2026-10-05', '91001', { status: 'auto' }), // 4일 뒤 — 다시 예약(상태 auto, 아직 표시 없음도 취소가 아니라 든다)
  slot('2026-10-02', '91002'),
  slot('2026-10-16', '91002', { status: 'noshow' }), // 14일 뒤 — 다시 예약(안 옴도 취소가 아니다)
  slot('2026-10-03', '91003'),
  slot('2026-10-04', '91003', { status: 'cancel' }), // 1일 뒤지만 취소 — 아님
  slot('2026-10-04', '91004'),
  slot('2026-10-19', '91004', { status: 'auto' }), // 15일 뒤 — 아님
  slot('2026-10-06', '91005', { status: 'auto', auto: 'came' }), // 보이는 상태가 왔음(비트 도착) — 대상
  slot('2026-10-07', '91005', { status: 'auto' }), // 1일 뒤 — 다시 예약
]

const byStaff = (rows: readonly CalSlotRow[], staffId = 'ga') => rebookRates(rows, TODAY).find((rate) => rate.staffId === staffId)

describe('AC-6104.2 rebookRates: 시행자별 다시 예약', () => {
  it('AC-6104.2: 대상 = 보이는 상태가 왔음·차트번호 있음·오늘 − 14일까지, 다시 예약 = 같은 차트번호·같은 시행자의 취소 아닌 예약이 1~14일 뒤에 있음', () => {
    // 대상 다섯 가운데 91001(4일 뒤)·91002(14일 뒤 안 옴)·91005(1일 뒤)가 다시 예약 → 3/5 = 60%
    expect(byStaff(FIVE)).toEqual({ staffId: 'ga', targets: 5, rebooked: 3, pct: 60 })
  })

  it('AC-6104.2: 왔음이 아닌 예약(안 옴·취소·표시 없음·비트 안 옴)과 차트번호 없는 예약은 대상이 아니다', () => {
    const others = [
      slot('2026-10-08', '92001', { status: 'noshow' }),
      slot('2026-10-08', '92002', { status: 'cancel' }),
      slot('2026-10-08', '92003', { status: 'auto' }),
      slot('2026-10-08', '92004', { status: 'auto', auto: 'noshow' }),
      slot('2026-10-08', null),
    ]
    const follow = others.map((row) => slot('2026-10-10', row.chart, { status: 'auto' }))
    expect(byStaff([...FIVE, ...others, ...follow])).toEqual({ staffId: 'ga', targets: 5, rebooked: 3, pct: 60 })
  })

  it('AC-6104.2: 날이 오늘 − 14일과 같으면 대상, 하루라도 뒤면 대상이 아니다(다시 잡을 14일이 아직 다 지나지 않았다)', () => {
    const edge = [slot(EDGE, '93001'), slot('2026-11-05', '93002'), slot('2026-11-17', '93003')]
    expect(byStaff([...FIVE, ...edge])).toEqual({ staffId: 'ga', targets: 6, rebooked: 3, pct: 50 })
  })

  it('AC-6104.2: 같은 날 또 잡은 예약·앞선 예약·다른 시행자의 예약은 다시 예약이 아니다', () => {
    const rows = [
      ...FIVE.slice(4), // 91003·91004·91005 — 다시 예약 1(91005)
      slot('2026-10-10', '94001'),
      slot('2026-10-10', '94001', { status: 'auto' }), // 같은 날(0일 뒤)
      slot('2026-10-11', '94002'),
      slot('2026-10-09', '94002', { status: 'auto' }), // 앞선 날
      slot('2026-10-12', '94003'),
      slot('2026-10-13', '94003', { staffId: 'na', status: 'auto' }), // 다른 시행자
    ]
    expect(byStaff(rows)).toEqual({ staffId: 'ga', targets: 6, rebooked: 1, pct: 17 })
  })

  it('AC-6104.2: 비율은 반올림 정수 %(62.5 → 63, 14.29 → 14)', () => {
    const eight = Array.from({ length: 8 }, (_, i) => slot(`2026-09-0${i + 1}`, `9500${i}`))
    const fiveBack = eight.slice(0, 5).map((row) => slot('2026-09-12', row.chart, { status: 'auto' }))
    expect(byStaff([...eight, ...fiveBack])?.pct).toBe(63)
    const seven = eight.slice(0, 7)
    expect(byStaff([...seven, slot('2026-09-12', '95000', { status: 'auto' })])?.pct).toBe(14)
  })

  it('AC-6104.2: 대상이 5보다 적으면 비율은 null(4명은 null, 5명부터 숫자)', () => {
    expect(byStaff(FIVE.slice(0, 8))).toEqual({ staffId: 'ga', targets: 4, rebooked: 2, pct: null })
    expect(byStaff(FIVE)?.pct).toBe(60)
  })

  it('AC-6104.2: 시행자마다 따로 센다 — 줄에 나온 차례, 대상이 없는 시행자는 대상 0·null', () => {
    const rows = [slot('2026-10-01', '96001', { staffId: 'na', status: 'auto' }), ...FIVE]
    expect(rebookRates(rows, TODAY)).toEqual([
      { staffId: 'na', targets: 0, rebooked: 0, pct: null },
      { staffId: 'ga', targets: 5, rebooked: 3, pct: 60 },
    ])
    expect(rebookRates([], TODAY)).toEqual([])
  })

  it("AC-8503.3: 시행자 없는 예약(시행자 null)은 '시행자 없음' 한 묶음(id NO_STAFF_ID = 빈 글자)으로 센다 — 다른 시행자 예약과 섞이지 않는다", () => {
    const none = FIVE.map((row) => ({ ...row, staffId: null, staffName: null }))
    const rows = [...none, slot('2026-10-02', '97001'), slot('2026-10-05', '97001', { status: 'auto' })]
    expect(NO_STAFF_ID).toBe('')
    expect(rebookRates(rows, TODAY)).toEqual([
      { staffId: NO_STAFF_ID, targets: 5, rebooked: 3, pct: 60 },
      { staffId: 'ga', targets: 1, rebooked: 1, pct: null },
    ])
    // 시행자 없는 첫 예약 뒤 같은 차트번호를 시행자 있는 예약으로 다시 잡아도 '같은 시행자'가 아니다
    const mixed = [slot('2026-10-01', '98001', { staffId: null }), slot('2026-10-03', '98001', { status: 'auto' })]
    expect(rebookRates(mixed, TODAY)).toEqual([
      { staffId: NO_STAFF_ID, targets: 1, rebooked: 0, pct: null },
      { staffId: 'ga', targets: 0, rebooked: 0, pct: null },
    ])
  })

  it('AC-6104.2: 결과에 차트번호가 없다(시행자 id·대상 수·다시 예약 수·비율만)', () => {
    const result = rebookRates(FIVE, TODAY)
    expect(result.map((rate) => Object.keys(rate).sort())).toEqual([['pct', 'rebooked', 'staffId', 'targets']])
    const text = JSON.stringify(result)
    for (const chart of ['91001', '91002', '91003', '91004', '91005']) expect(text).not.toContain(chart)
  })
})

// ── stats-snapshot REQ-4206 AC-4206.3: 관리자 줄(차트번호 없음 + DB가 센 표시 mark) ──
// admin_calendar_rows(supabase/migrations/20261204010000_admin_calendar_slots.sql)의 표시 규칙을 시험 안에 옮긴 것:
// charted = 차트번호 있음, rebook = charted이고 같은 시행자(둘 다 없음 포함)·같은 차트번호의 취소 아닌 다른 예약이 그날 + 1 ~ + 14일 안이고 to 이하.
// 줄은 차트번호를 지우고(null) 표시만 단다. SQL 쪽 규칙은 supabase/adminCalendarSlots.rls.test.ts가 증명한다
function marked(rows: readonly CalSlotRow[], to: string): CalSlotRow[] {
  return rows.map((a) => {
    const charted = !!a.chart
    const rebook =
      charted &&
      rows.some((b) => b.staffId === a.staffId && b.chart === a.chart && b.status !== 'cancel' && diffDays(a.day, b.day) >= 1 && diffDays(a.day, b.day) <= 14 && b.day <= to)
    return { ...a, chart: null, mark: { charted, rebook } }
  })
}
const marks = (day: string, charted: boolean, rebook: boolean, over: { staffId?: string | null; status?: ApptStatus; auto?: ApptAuto } = {}): CalSlotRow => ({
  ...slot(day, null, over),
  mark: { charted, rebook },
})

describe('AC-4206.3 rebookRates: DB가 센 표시(mark) 줄', () => {
  it('AC-4206.3: mark가 있으면 대상 = 왔음·mark.charted·오늘 − 14일까지, 다시 예약 = mark.rebook이다(차트번호는 보지 않는다)', () => {
    const rows = [
      marks('2026-10-01', true, true),
      marks('2026-10-02', true, true),
      marks('2026-10-03', true, false),
      marks('2026-10-04', true, false),
      marks('2026-10-05', true, true, { status: 'auto', auto: 'came' }), // 보이는 상태가 왔음
      marks('2026-10-06', false, false), // 차트번호 없음 — 대상 아님
      marks('2026-10-07', true, true, { status: 'noshow' }), // 왔음 아님 — 대상 아님
      marks('2026-10-08', true, true, { status: 'auto' }), // 표시 없음 — 대상 아님
      marks(EDGE, true, true), // 오늘 − 14일 — 대상
      marks('2026-11-05', true, true), // 하루 뒤 — 대상 아님
    ]
    expect(byStaff(rows)).toEqual({ staffId: 'ga', targets: 6, rebooked: 4, pct: 67 })
  })

  it('AC-4206.3: mark.rebook은 그대로 쓴다 — 목록에 뒤 예약 줄이 없어도 다시 예약, mark.charted가 거짓이면 왔어도 대상이 아니다', () => {
    const rows = [marks('2026-10-01', true, true), marks('2026-10-02', false, true), ...Array.from({ length: 4 }, (_, i) => marks(`2026-10-1${i}`, true, false))]
    expect(byStaff(rows)).toEqual({ staffId: 'ga', targets: 5, rebooked: 1, pct: 20 })
  })

  it('AC-4206.3: 같은 예약 줄을 차트번호로 센 값과 DB 규칙으로 표시한 줄(차트번호 없음)로 센 값이 같다', () => {
    const others = [
      slot('2026-10-08', '92001', { status: 'noshow' }),
      slot('2026-10-08', '92002', { status: 'cancel' }),
      slot('2026-10-08', '92003', { status: 'auto' }),
      slot('2026-10-08', '92004', { status: 'auto', auto: 'noshow' }),
      slot('2026-10-08', null),
    ]
    const sets: CalSlotRow[][] = [
      FIVE,
      [...FIVE, ...others, ...others.map((row) => slot('2026-10-10', row.chart, { status: 'auto' }))],
      [...FIVE, slot(EDGE, '93001'), slot('2026-11-05', '93002'), slot('2026-11-17', '93003'), slot('2026-11-18', '93001', { status: 'auto' })],
      [
        slot('2026-10-10', '94001'),
        slot('2026-10-10', '94001', { status: 'auto' }),
        slot('2026-10-11', '94002'),
        slot('2026-10-09', '94002', { status: 'auto' }),
        slot('2026-10-12', '94003'),
        slot('2026-10-13', '94003', { staffId: 'na', status: 'auto' }),
      ],
      [...FIVE.map((row) => ({ ...row, staffId: null, staffName: null })), slot('2026-10-02', '97001'), slot('2026-10-05', '97001', { status: 'auto' })],
      [slot('2026-10-01', '98001', { staffId: null }), slot('2026-10-03', '98001', { status: 'auto' })],
      // 뒤 예약이 오늘 뒤(읽은 끝 뒤) — 둘 다 아님
      [slot(EDGE, '99001'), slot('2026-11-19', '99001', { status: 'auto' })],
    ]
    for (const rows of sets) {
      const inside = rows.filter((row) => row.day <= TODAY) // 앱도 DB도 오늘까지 읽는다
      const plain = rebookRates(inside, TODAY)
      expect(rebookRates(marked(inside, TODAY), TODAY)).toEqual(plain)
      expect(plain.some((rate) => rate.targets > 0)).toBe(true)
    }
  })

  it('AC-4206.3: mark가 없는 줄은 지금 셈 그대로다(같은 목록에 섞여도 차트번호 줄은 차트번호로 센다)', () => {
    const rows = [...FIVE, marks('2026-10-20', true, true), marks('2026-10-21', true, false)]
    expect(byStaff(rows)).toEqual({ staffId: 'ga', targets: 7, rebooked: 4, pct: 57 })
  })
})
