import { describe, expect, it } from 'vitest'
import { listAllDay, listCalendarSlots } from '@/lib/storage/calendar'
import type { AdminRow } from '@/lib/storage/adminRows'
import type { CalAllDay, CalSlotRow } from '@/types/calendar'
import { calendarAllDayRows, calendarSlotRows } from './calendarCounts'

// 보는 중 통계 '예약' 칸의 다시 예약·빈자리 줄 검사 (spec stats-snapshot REQ-4206 AC-4206.5, design.md '5. 예약 탭').
// admin_calendar_rows('calendar_slots') 줄(이름·차트번호·메모 없음 + DB가 센 charted·rebook)은 지금 예약 줄 검사(lib/storage/calendar.ts toSlot)와
// 같은 칸 규칙으로 차트번호 없는 CalSlotRow + mark로, admin_rows('calendar_allday') 줄은 toAllDay 칸 규칙으로 휴무 줄만(메모는 버림) 받는다.
// 진짜 Supabase에 붙지 않는다. 같은 줄을 지금 읽기(listCalendarSlots·listAllDay)에 가짜 클라이언트로 넣어 견준다. 값은 모두 지어낸 것이다
const H = '00000000-0000-4000-8000-0000000000d2'
const FROM = '2025-12-01'
const TODAY = '2026-11-13'
const answer = (rows: readonly Record<string, unknown>[]): AdminRow[] => rows.map((row) => ({ hospitalId: H, row: { ...row } }))
/** 그 칸 하나를 뺀 새 객체 */
const without = (row: object, key: string) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== key))

/** 지금 읽기 함수에 넣을 가짜 클라이언트(쪽 하나에 받은 줄 그대로) */
function fakeClient(data: readonly Record<string, unknown>[]) {
  const chain: Record<string, unknown> = {}
  for (const method of ['select', 'gte', 'lte', 'order']) chain[method] = () => chain
  chain.range = async () => ({ data: data.map((row) => ({ ...row })), error: null, status: 200 })
  return { from: () => chain } as unknown as Parameters<typeof listCalendarSlots>[0]
}

// admin_calendar_rows가 주는 DB 칸 모양
const SLOT_ROWS: Record<string, unknown>[] = [
  { day: '2026-10-02', staff_id: 'ga', staff_name: '가짜○○', kind_id: 'dosu', kind_name: '도수', status: 'came', auto: null, start_min: 600, len_min: 30, charted: true, rebook: true },
  { day: '2026-10-03', staff_id: 'ga', staff_name: '가짜○○', kind_id: 'dosu', kind_name: '도수', status: 'auto', auto: 'came', start_min: 0, len_min: 240, charted: true, rebook: false },
  { day: '2026-10-04', staff_id: null, staff_name: null, kind_id: 'inj', kind_name: '주사', status: 'noshow', auto: null, start_min: 1435, len_min: 5, charted: false, rebook: false },
  { day: '2026-10-05', staff_id: 'na', staff_name: '가짜△△', kind_id: 'eswt', kind_name: '충격파', status: 'cancel', auto: 'noshow', start_min: 605, len_min: 15, charted: true, rebook: true },
]
const SLOT_GOOD: CalSlotRow[] = [
  { day: '2026-10-02', staffId: 'ga', staffName: '가짜○○', kindId: 'dosu', kindName: '도수', status: 'came', auto: null, start: 600, len: 30, chart: null, mark: { charted: true, rebook: true } },
  { day: '2026-10-03', staffId: 'ga', staffName: '가짜○○', kindId: 'dosu', kindName: '도수', status: 'auto', auto: 'came', start: 0, len: 240, chart: null, mark: { charted: true, rebook: false } },
  { day: '2026-10-04', staffId: null, staffName: null, kindId: 'inj', kindName: '주사', status: 'noshow', auto: null, start: 1435, len: 5, chart: null, mark: { charted: false, rebook: false } },
  { day: '2026-10-05', staffId: 'na', staffName: '가짜△△', kindId: 'eswt', kindName: '충격파', status: 'cancel', auto: 'noshow', start: 605, len: 15, chart: null, mark: { charted: true, rebook: true } },
]
const base = SLOT_ROWS[0]!
// 지금 toSlot이 빼는 줄(칸 규칙이 같은지)
const SLOT_BAD: Record<string, unknown>[] = [
  { ...base, day: '2026-13-40' },
  { ...base, day: null },
  { ...base, staff_id: null }, // 시행자 한 칸만 null
  { ...base, staff_name: null },
  { ...base, staff_id: '' },
  { ...base, staff_name: '가'.repeat(11) },
  { ...base, kind_id: 'k'.repeat(41) },
  { ...base, kind_id: '' },
  { ...base, kind_name: 7 },
  { ...base, status: 'gone' },
  { ...base, auto: 'cancel' },
  { ...base, start_min: 1440 },
  { ...base, start_min: 603 },
  { ...base, start_min: '600' },
  { ...base, len_min: 0 },
  { ...base, len_min: 245 },
  { ...base, len_min: 7 },
  { ...base, len_min: null },
]
// 표시 칸 규칙: 둘 다 참/거짓이어야 한다
const MARK_BAD: Record<string, unknown>[] = [
  without(base, 'charted'),
  without(base, 'rebook'),
  { ...base, charted: 'true' },
  { ...base, charted: null },
  { ...base, charted: 1 },
  { ...base, rebook: 'false' },
  { ...base, rebook: null },
  { ...base, rebook: 0 },
]

describe("AC-4206.5 calendarSlotRows — admin_calendar_rows('calendar_slots') 줄", () => {
  it('AC-4206.5: 맞는 줄은 받은 차례 그대로 차트번호 없는(chart null) CalSlotRow + mark { charted, rebook }이다(시행자 두 칸 함께 null도 받는다)', () => {
    expect(calendarSlotRows(answer(SLOT_ROWS))).toEqual(SLOT_GOOD)
    expect(calendarSlotRows([])).toEqual([])
  })

  it('AC-4206.5: 칸 규칙은 지금 예약 줄 검사(listCalendarSlots의 toSlot)와 같다 — 같은 줄을 넣으면 같은 줄만 남고 표시만 더해진다', async () => {
    const all = [...SLOT_ROWS, ...SLOT_BAD]
    const plain = await listCalendarSlots(fakeClient(all.map((row) => ({ ...row, chart: null }))), FROM, TODAY)
    expect(plain).toHaveLength(SLOT_ROWS.length)
    const got = calendarSlotRows(answer(all))
    expect(got.map((row) => without(row, 'mark'))).toEqual(plain)
    expect(got.map((row) => row.mark)).toEqual(SLOT_GOOD.map((row) => row.mark))
  })

  it.each(MARK_BAD.map((row, i) => [i, row] as const))('AC-4206.5: 표시 칸 charted·rebook이 없거나 참/거짓이 아니면(%i) 그 줄을 뺀다', (_i, row) => {
    expect(calendarSlotRows(answer([row, SLOT_ROWS[1]!]))).toEqual([SLOT_GOOD[1]])
  })

  it('AC-4206.5: 다른 칸(이름·차트번호·메모·전화·id)은 옮기지 않는다 — 차트번호가 와도 chart는 늘 null이다', () => {
    const leaky = { ...base, id: 'x1', name: '가짜환자', chart: '000123', memo: '가짜 메모', phone: '010-0000-0000', staff_mark: '가' }
    const [got] = calendarSlotRows(answer([leaky]))
    expect(got).toEqual(SLOT_GOOD[0])
    expect(JSON.stringify(got)).not.toMatch(/가짜환자|000123|가짜 메모|010-0000|x1|staff_mark/)
  })

  it('AC-4206.5: row가 객체가 아닌 줄은 뺀다', () => {
    const odd = [{ hospitalId: H, row: null }, { hospitalId: H, row: [] }, { hospitalId: H, row: 'x' }] as unknown as AdminRow[]
    expect(calendarSlotRows([...odd, ...answer([SLOT_ROWS[0]!])])).toEqual([SLOT_GOOD[0]])
  })
})

// admin_rows('calendar_allday')가 주는 DB 칸 모양(lib/storage/calendar.ts ALLDAY_COLUMNS 앞 일곱 칸 — 구글 칸 없음)
const ALLDAY_ROWS: Record<string, unknown>[] = [
  { id: 'off-1', day: '2026-11-02', type: 'off', memo: null, staff_id: 'ga', staff_name: '가짜○○', part: null },
  { id: 'memo-1', day: '2026-11-03', type: 'memo', memo: '가짜 종일 메모', staff_id: null, staff_name: null, part: null },
  { id: 'off-2', day: '2026-11-04', type: 'off', memo: null, staff_id: 'na', staff_name: '가짜△△', part: 'am' },
  { id: 'off-3', day: '2026-11-05', type: 'off', memo: null, staff_id: 'na', staff_name: '가짜△△', part: 'pm' },
  { id: 'off-4', day: '2026-11-06', type: 'off', memo: null, staff_id: 'ga', staff_name: '가짜○○' }, // part 칸 없음 = 종일
]
const ALLDAY_GOOD: CalAllDay[] = [
  { id: 'off-1', day: '2026-11-02', type: 'off', memo: null, staffId: 'ga', staffName: '가짜○○' },
  { id: 'off-2', day: '2026-11-04', type: 'off', memo: null, staffId: 'na', staffName: '가짜△△', part: 'am' },
  { id: 'off-3', day: '2026-11-05', type: 'off', memo: null, staffId: 'na', staffName: '가짜△△', part: 'pm' },
  { id: 'off-4', day: '2026-11-06', type: 'off', memo: null, staffId: 'ga', staffName: '가짜○○' },
]
const off = ALLDAY_ROWS[0]!
const ALLDAY_BAD: Record<string, unknown>[] = [
  { ...off, id: '' },
  { ...off, id: 3 },
  { ...off, day: '2026-02-30' },
  { ...off, memo: '가짜 메모' }, // 휴무 줄에 메모
  { ...off, staff_id: null },
  { ...off, staff_name: '가'.repeat(11) },
  { ...off, staff_id: 'k'.repeat(41) },
  { ...off, part: 'night' },
  { ...off, type: 'holiday' },
  { ...ALLDAY_ROWS[1]!, memo: '가'.repeat(21) },
]

describe("AC-4206.5 calendarAllDayRows — admin_rows('calendar_allday') 줄", () => {
  it('AC-4206.5: 휴무 줄만 받은 차례 그대로 CalAllDay(memo null, 반차는 part)로 받고 메모 줄은 버린다', () => {
    expect(calendarAllDayRows(answer(ALLDAY_ROWS))).toEqual(ALLDAY_GOOD)
    expect(calendarAllDayRows([])).toEqual([])
  })

  it('AC-4206.5: 칸 규칙은 지금 종일 줄 검사(listAllDay의 toAllDay)와 같다 — 같은 줄을 넣으면 같은 줄이 남는다', async () => {
    const all = [...ALLDAY_ROWS, ...ALLDAY_BAD]
    const plain = await listAllDay(fakeClient(all), '2026-09-18', '2026-11-12')
    expect(calendarAllDayRows(answer(all))).toEqual(plain)
  })

  it('AC-4206.5: 메모 글은 어디에도 남지 않고, memo는 늘 null이다', () => {
    const got = calendarAllDayRows(answer([...ALLDAY_ROWS, ...ALLDAY_BAD]))
    expect(got.every((row) => row.memo === null && row.type === 'off')).toBe(true)
    expect(JSON.stringify(got)).not.toContain('메모')
  })
})
