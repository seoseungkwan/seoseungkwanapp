import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, addMonths, eachDay } from '@/lib/analytics/dates'
import { validateDayPayload, validateMonthPayload, validateMonthSections } from '@/lib/payload/validate'
import type { DayAgainPayload, DayPayload, MonthDropoff, MonthPayload, MonthSections } from '@/types/payload'
import { StorageError, readCoverage, readDays, readMarkedDays, readMonths, readMonthSections, saveStats, type SupabaseLike } from './stats'

// 통계 숫자 저장·읽기(브라우저 → Supabase). 실제 Supabase에 붙지 않는다 — 가짜 클라이언트가 어느 표에 어떤 칸이
// 몇 번 나갔는지 적어 두고, 읽기는 받은 조건대로 걸러 돌려준다. 권한·제약 자체는 supabase/stats-rls.test.ts가 증명한다
const { supabaseBrowser } = vi.hoisted(() => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

beforeEach(() => {
  supabaseBrowser.mockReset()
})

const RAW = 'permission denied for table stats_days (secret detail)' // 서버 답에 섞여 온 글자. 옮겨지면 안 된다
const SERVER_MAX_ROWS = 1000 // Supabase가 한 번에 주는 줄 수 기본값. 넘는 줄은 알리지 않고 잘라 준다

type Stored = Record<string, unknown>
type WriteCall = { table: string; op: 'upsert' | 'insert'; rows: Stored[]; options?: unknown }
type Filter = ['gte' | 'lte' | 'neq', string, string]
type ReadCall = { table: string; op: 'select'; columns: string; filters: Filter[]; orders: [string, unknown][]; range: [number, number] | null }
type Call = WriteCall | ReadCall
type Setup = { stored?: Record<string, Stored[]>; fail?: (call: Call) => 'error' | 'throw' | null }

function fakeClient({ stored = {}, fail = () => null }: Setup = {}) {
  const calls: Call[] = []

  // 진짜 빌더처럼 await할 때 나간다
  const answer = (call: Call, data: () => unknown) => ({
    then(ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) {
      return Promise.resolve()
        .then(() => {
          calls.push(call)
          const how = fail(call)
          if (how === 'throw') throw new Error(RAW)
          return how === 'error' ? { data: null, error: { message: RAW } } : { data: data(), error: null }
        })
        .then(ok, no)
    },
  })

  const compare = (a: unknown, b: unknown) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)

  const read = (table: string, columns: string) => {
    const call: ReadCall = { table, op: 'select', columns, filters: [], orders: [], range: null }
    const rows = () => {
      const kept = (stored[table] ?? []).filter((row) =>
        call.filters.every(([op, column, value]) => (op === 'neq' ? row[column] !== value : op === 'gte' ? compare(row[column], value) >= 0 : compare(row[column], value) <= 0)),
      )
      for (const [column] of [...call.orders].reverse()) kept.sort((a, b) => compare(a[column], b[column]))
      const [start, end] = call.range ?? [0, SERVER_MAX_ROWS - 1]
      return kept.slice(start, Math.min(end + 1, start + SERVER_MAX_ROWS))
    }
    const builder = {
      neq(column: string, value: string) {
        call.filters.push(['neq', column, value])
        return builder
      },
      gte(column: string, value: string) {
        call.filters.push(['gte', column, value])
        return builder
      },
      lte(column: string, value: string) {
        call.filters.push(['lte', column, value])
        return builder
      },
      order(column: string, options?: unknown) {
        call.orders.push([column, options])
        return builder
      },
      range(start: number, end: number) {
        call.range = [start, end]
        return builder
      },
      ...answer(call, rows),
    }
    return builder
  }

  const from = (table: string) => ({
    upsert: (rows: Stored[], options?: unknown) => answer({ table, op: 'upsert', rows, options }, () => null),
    insert: (rows: Stored | Stored[]) => answer({ table, op: 'insert', rows: [rows].flat() }, () => null),
    select: (columns: string) => read(table, columns),
  })

  return { client: { from } as unknown as SupabaseLike, calls }
}

const writesTo = (calls: Call[], table: string) => calls.filter((c): c is WriteCall => c.op !== 'select' && c.table === table)
const readsOf = (calls: Call[]) => calls as ReadCall[]

function dayPayload(day: string, over: Partial<DayPayload> = {}): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day,
    partial: false,
    totals: { patients: 3, newPatients: 1, returning: 2, unknown: 0 },
    rx: [{ code: 'AA154', name: '가짜 처치', type: '행위', patients: 3, newPatients: 1, returning: 2 }],
    groups: [],
    revisit: { cohort: 1, within7: 1, within14: 1, within30: 1, after30: 0 },
    ...over,
  }
}

function monthPayload(month: string, over: Partial<MonthPayload> = {}): MonthPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    month,
    partial: false,
    totals: { patients: 3, newPatients: 1, returning: 2, unknown: 0 },
    rx: [{ code: 'AA154', name: '가짜 처치', type: '행위', patients: 3, newPatients: 1, returning: 2, followup: [2, 1, 0, 0] }],
    groups: [],
    revisit: { cohort: 1, within7: 1, within14: 1, within30: 1, after30: 0 },
    regions: [{ name: '가짜동', patients: 5 }],
    ...over,
  }
}

const AT = '2026-10-01T00:00:00+00:00'
const storedDay = (day: string, over: Stored = {}): Stored => ({
  day,
  partial: false,
  source: 'bit',
  payload: dayPayload(day),
  updated_at: AT,
  ...over,
})
const storedMonth = (month: string, over: Stored = {}): Stored => ({
  month,
  partial: false,
  source: 'bit',
  payload: monthPayload(month),
  updated_at: AT,
  ...over,
})

type SaveInput = Parameters<typeof saveStats>[0]

const saveInput = (over: Record<string, unknown> = {}) =>
  ({
    months: [monthPayload('2026-09')],
    days: [dayPayload('2026-09-30')],
    covered: { from: '2026-09-01', to: '2026-09-30' },
    source: 'bit',
    ...over,
  }) as unknown as SaveInput

async function failure(work: Promise<unknown>): Promise<StorageError> {
  const error: unknown = await work.then(
    () => null,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(StorageError)
  return error as StorageError
}

const utf8Bytes = (text: string) => new TextEncoder().encode(text).length

// 표가 재는 크기(octet_length(payload::text)). jsonb 글자는 콤마·콜론 뒤에 빈칸이 하나 있다.
// 아래 자료의 글자에는 콤마·콜론이 없어, JSON의 콤마·콜론 수만큼 더하면 같다
function tableBytes(payload: unknown): number {
  const json = JSON.stringify(payload)
  return utf8Bytes(json) + (json.match(/[,:]/g) ?? []).length
}

const NAME_CHARS = 100 // 검사가 받는 처방 이름 길이

// 처방 이름을 채워 표 기준 정확히 target바이트인 값을 만든다. a는 1바이트, 가는 3바이트.
// 줄 수는 target마다 정한다. 적으면 이름 칸에 다 못 채우고, 많으면 빈 이름만으로 target을 넘는다(검사 상한 5,000줄 안이어야 한다)
function sized<P>(target: number, unit: 'a' | '가', build: (names: string[]) => P): P {
  const width = utf8Bytes(unit)
  const emptyRow = tableBytes(build(['', ''])) - tableBytes(build(['']))
  const rows = Math.ceil(target / (emptyRow + NAME_CHARS * width))
  const need = target - tableBytes(build(Array<string>(rows).fill('')))
  const text = unit.repeat(Math.floor(need / width)) + 'a'.repeat(need % width)
  const payload = build(Array.from({ length: rows }, (_, i) => text.slice(i * NAME_CHARS, (i + 1) * NAME_CHARS)))
  expect(tableBytes(payload)).toBe(target)
  return payload
}

const rxRow = (i: number, name: string) => ({
  code: `C${String(i).padStart(4, '0')}`,
  name,
  type: '',
  patients: 0,
  newPatients: 0,
  returning: 0,
})
const dayOfBytes = (target: number, unit: 'a' | '가' = 'a') =>
  sized(target, unit, (names) => dayPayload('2026-09-30', { rx: names.map((name, i) => rxRow(i, name)) }))
const monthOfBytes = (target: number, unit: 'a' | '가' = 'a') =>
  sized(target, unit, (names) =>
    monthPayload('2026-09', { rx: names.map((name, i) => ({ ...rxRow(i, name), followup: [0, 0, 0, 0] })) }),
  )

describe('AC-507.1 saveStats', () => {
  it('AC-507.1 달 → 일 → 덮은 기간 순으로 표 이름·충돌 열쇠를 지켜 보내고, 저장한 줄 수를 준다', async () => {
    const { client, calls } = fakeClient()
    const result = await saveStats(saveInput(), { client })

    expect(calls.map((c) => [c.table, c.op])).toEqual([
      ['stats_months', 'upsert'],
      ['stats_days', 'upsert'],
      ['stats_coverage', 'insert'],
    ])
    expect((calls[0] as WriteCall).options).toEqual({ onConflict: 'hospital_id,month' })
    expect((calls[1] as WriteCall).options).toEqual({ onConflict: 'hospital_id,day' })
    expect(result).toEqual({ saved: 2 })
  })

  it('AC-507.1 보내는 줄의 칸은 month|day·partial·source·payload, 덮은 기간은 from_day·to_day·source뿐이다(hospital_id 없음)', async () => {
    const { client, calls } = fakeClient()
    await saveStats(saveInput({ source: 'file' }), { client })

    const [monthRow] = writesTo(calls, 'stats_months')[0].rows
    const [dayRow] = writesTo(calls, 'stats_days')[0].rows
    const [coverageRow] = writesTo(calls, 'stats_coverage')[0].rows
    // stats-bit-ai AC-2906.3 ①: 달 줄에는 sections 칸이 더해진다(파일 저장이라 null, AC-2902.3)
    expect(Object.keys(monthRow).sort()).toEqual(['month', 'partial', 'payload', 'sections', 'source'])
    expect(Object.keys(dayRow).sort()).toEqual(['day', 'partial', 'payload', 'source'])
    expect(Object.keys(coverageRow).sort()).toEqual(['from_day', 'source', 'to_day'])
    expect(monthRow).toEqual({ month: '2026-09', partial: false, source: 'file', payload: validateMonthPayload(monthPayload('2026-09')), sections: null })
    expect(dayRow).toEqual({ day: '2026-09-30', partial: false, source: 'file', payload: validateDayPayload(dayPayload('2026-09-30')) })
    expect(coverageRow).toEqual({ from_day: '2026-09-01', to_day: '2026-09-30', source: 'file' })
  })

  it('AC-507.1 payload는 검사가 돌려준 값이고, 줄의 month|day·partial은 그 값과 같다', async () => {
    const { client, calls } = fakeClient()
    const day = dayPayload('2026-09-30', { partial: true, revisit: { cohort: 1, within7: 1, within14: 1 } })
    const month = monthPayload('2026-09', { partial: true, revisit: { cohort: 1, within7: 1, within14: 1 } })
    await saveStats(saveInput({ days: [day], months: [month] }), { client })

    const [dayRow] = writesTo(calls, 'stats_days')[0].rows
    const [monthRow] = writesTo(calls, 'stats_months')[0].rows
    expect(dayRow.partial).toBe(true)
    expect(monthRow.partial).toBe(true)
    // 검사가 선택 칸을 null로 채워 돌려준다 — 넣은 값을 그대로 보내면 이 칸이 없다
    expect(dayRow.payload).not.toBe(day)
    expect((dayRow.payload as DayPayload).revisit).toEqual({ cohort: 1, within7: 1, within14: 1, within30: null, after30: null })
    expect((monthRow.payload as MonthPayload).revisit).toEqual({ cohort: 1, within7: 1, within14: 1, within30: null, after30: null })
  })

  it('AC-507.1 덮은 기간이 null이면 stats_coverage에 쓰지 않는다', async () => {
    const { client, calls } = fakeClient()
    await saveStats(saveInput({ covered: null }), { client })

    expect(writesTo(calls, 'stats_coverage')).toEqual([])
    expect(calls.map((c) => c.table)).toEqual(['stats_months', 'stats_days'])
  })

  it('AC-507.1 숫자가 없어도 덮은 기간은 쓴다(그 기간은 휴진이다). 빈 upsert는 보내지 않는다', async () => {
    const { client, calls } = fakeClient()
    const result = await saveStats(saveInput({ months: [], days: [] }), { client })

    expect(calls.map((c) => [c.table, c.op])).toEqual([['stats_coverage', 'insert']])
    expect(result).toEqual({ saved: 0 })
  })

  it('AC-507.1 저장할 것도 덮은 기간도 없으면 아무것도 보내지 않는다', async () => {
    const { client, calls } = fakeClient()
    expect(await saveStats(saveInput({ months: [], days: [], covered: null }), { client })).toEqual({ saved: 0 })
    expect(calls).toEqual([])
  })

  it('AC-507.1 200줄씩 나눠 보내고, 덮은 기간은 다 된 뒤 한 줄이다', async () => {
    const { client, calls } = fakeClient()
    const dayList = eachDay({ from: '2025-01-01', to: addDays('2025-01-01', 449) })
    const monthList = Array.from({ length: 201 }, (_, i) => addMonths('2010-01', i))
    const result = await saveStats(saveInput({ days: dayList.map((d) => dayPayload(d)), months: monthList.map((m) => monthPayload(m)) }), { client })

    expect(writesTo(calls, 'stats_months').map((c) => c.rows.length)).toEqual([200, 1])
    expect(writesTo(calls, 'stats_days').map((c) => c.rows.length)).toEqual([200, 200, 50])
    expect(writesTo(calls, 'stats_days').flatMap((c) => c.rows.map((row) => row.day))).toEqual(dayList)
    expect(writesTo(calls, 'stats_months').flatMap((c) => c.rows.map((row) => row.month))).toEqual(monthList)
    expect(calls.at(-1)?.table).toBe('stats_coverage')
    expect(writesTo(calls, 'stats_coverage')).toHaveLength(1)
    expect(result).toEqual({ saved: 651 })
  })

  it.each(['bit', 'file'])('AC-507.1 덮은 기간은 양 끝을 합쳐 정확히 800일까지 보낸다(%s, 표의 제약과 같다)', async (source) => {
    const { client, calls } = fakeClient()
    const to = addDays('2024-01-01', 799)
    expect(eachDay({ from: '2024-01-01', to })).toHaveLength(800)
    await saveStats(saveInput({ source, covered: { from: '2024-01-01', to } }), { client })

    expect(calls.map((c) => c.table)).toEqual(['stats_months', 'stats_days', 'stats_coverage'])
  })

  it.each(['bit', 'file'])('AC-507.1 양 끝을 합쳐 801일이면(%s) 달·일 숫자도 보내지 않고 E-STATS-SAVE-FAILED다', async (source) => {
    const { client, calls } = fakeClient()
    const to = addDays('2024-01-01', 800)
    expect(eachDay({ from: '2024-01-01', to })).toHaveLength(801)
    const error = await failure(saveStats(saveInput({ source, covered: { from: '2024-01-01', to } }), { client }))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it('AC-507.1 saved는 보낸 줄 수다(완전한 줄을 지키는 트리거가 옛 줄을 남겨도 서버는 오류 없이 답한다)', async () => {
    const { client, calls } = fakeClient()
    const days = [dayPayload('2026-09-29', { partial: true }), dayPayload('2026-09-30', { partial: true })]
    const { saved } = await saveStats(saveInput({ days, months: [], covered: null }), { client })

    expect(saved).toBe(2)
    expect(calls.every((c) => c.op === 'upsert')).toBe(true) // 다시 읽어 보지 않는다
  })

  it('AC-507.1 덮은 기간에 다른 칸이 붙어 와도 날짜 둘과 출처만 보낸다', async () => {
    const { client, calls } = fakeClient()
    const covered = { from: '2026-09-01', to: '2026-09-30', fileName: '환자별소모통계.xlsx' }
    await saveStats(saveInput({ covered }), { client })

    expect(writesTo(calls, 'stats_coverage')[0].rows).toEqual([{ from_day: '2026-09-01', to_day: '2026-09-30', source: 'bit' }])
    expect(JSON.stringify(calls)).not.toContain('환자별소모통계')
  })

  // 표 제약과 같은 한도다(AC-506.3). 달과 날이 다르다
  const SIZED: [string, number, (target: number, unit?: 'a' | '가') => Record<string, unknown>][] = [
    ['날', 65_536, (target, unit) => ({ days: [dayOfBytes(target, unit)] })],
    ['달', 1_048_576, (target, unit) => ({ months: [monthOfBytes(target, unit)] })],
  ]

  it.each(SIZED)('AC-507.1 %s payload가 표 기준 정확히 그 표의 한도(%i바이트)면 보낸다', async (_name, limit, over) => {
    const { client, calls } = fakeClient()
    await saveStats(saveInput(over(limit)), { client })

    expect(calls.map((c) => c.table)).toEqual(['stats_months', 'stats_days', 'stats_coverage'])
  })

  it.each(SIZED)('AC-507.1 %s payload가 그 표의 한도(%i바이트)보다 1바이트 크면 아무것도 보내지 않고 E-STATS-SAVE-FAILED', async (_name, limit, over) => {
    const { client, calls } = fakeClient()
    const error = await failure(saveStats(saveInput(over(limit + 1)), { client }))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it.each(SIZED)('AC-507.1 %s payload 크기는 글자 수가 아니라 UTF-8 바이트다(한글 한 글자 = 3바이트, 한도 %i바이트)', async (_name, limit, over) => {
    const fits = fakeClient()
    await saveStats(saveInput(over(limit, '가')), { client: fits.client })
    expect(fits.calls).toHaveLength(3)

    const input = over(limit + 1, '가')
    expect(JSON.stringify(input).length).toBeLessThan(limit) // 글자 수로 재면 통과하는 크기다
    const tooBig = fakeClient()
    const error = await failure(saveStats(saveInput(input), { client: tooBig.client }))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(tooBig.calls).toEqual([])
  })

  it('AC-507.1 65,537바이트인 달 값은 보내고, 65,537바이트인 일 값은 아무것도 보내지 않는다', async () => {
    const month = fakeClient()
    await saveStats(saveInput({ months: [monthOfBytes(65_537)] }), { client: month.client })
    expect(month.calls.map((c) => c.table)).toEqual(['stats_months', 'stats_days', 'stats_coverage'])

    const day = fakeClient()
    const error = await failure(saveStats(saveInput({ days: [dayOfBytes(65_537)] }), { client: day.client }))
    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(day.calls).toEqual([])
  })

  it('AC-507.1 크기는 콤마·콜론 뒤 빈칸까지 잰다(JSON.stringify로 재면 통과하는 크기도 표는 받지 않는다)', async () => {
    const { client, calls } = fakeClient()
    const big = dayOfBytes(65_537)
    expect(utf8Bytes(JSON.stringify(big))).toBeLessThan(65_536)
    const error = await failure(saveStats(saveInput({ days: [big] }), { client }))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it('AC-507.1 큰 값이 맨 뒤에 있어도 앞 묶음을 보내지 않고 클라이언트도 만들지 않는다', async () => {
    const days = eachDay({ from: '2025-01-01', to: addDays('2025-01-01', 449) }).map((d) => dayPayload(d))
    const error = await failure(saveStats(saveInput({ days: [...days, dayOfBytes(65_537)] })))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(supabaseBrowser).not.toHaveBeenCalled()
  })

  it('AC-507.1 파일의 덜 덮인 달 줄은 보내지 않고 그 일 줄은 보낸다. 덮은 기간 줄도 보내고, 덮은 기간을 읽지 않는다', async () => {
    const { client, calls } = fakeClient()
    const days = [dayPayload('2026-09-29'), dayPayload('2026-09-30', { partial: true })]
    await saveStats(saveInput({ source: 'file', months: [monthPayload('2026-09', { partial: true })], days }), { client })

    expect(writesTo(calls, 'stats_months')).toEqual([])
    expect(writesTo(calls, 'stats_days')[0].rows.map((row) => row.day)).toEqual(['2026-09-29', '2026-09-30'])
    expect(writesTo(calls, 'stats_coverage')[0].rows).toEqual([{ from_day: '2026-09-01', to_day: '2026-09-30', source: 'file' }])
    expect(calls.filter((c) => c.op === 'select')).toEqual([])
  })

  it('AC-507.1 파일의 완전한 달 줄은 보낸다(같이 온 덜 덮인 달 줄만 뺀다)', async () => {
    const { client, calls } = fakeClient()
    const months = [monthPayload('2026-08'), monthPayload('2026-09', { partial: true })]
    await saveStats(saveInput({ source: 'file', months }), { client })

    const [call] = writesTo(calls, 'stats_months')
    expect(call.rows.map((row) => row.month)).toEqual(['2026-08'])
    expect(call.rows[0]).toEqual({ month: '2026-08', partial: false, source: 'file', payload: validateMonthPayload(monthPayload('2026-08')), sections: null })
  })

  it('AC-507.1 비트의 덜 덮인 달 줄은 보낸다', async () => {
    const { client, calls } = fakeClient()
    await saveStats(saveInput({ source: 'bit', months: [monthPayload('2026-09', { partial: true })] }), { client })

    const [call] = writesTo(calls, 'stats_months')
    expect(call.rows.map((row) => [row.month, row.partial, row.source])).toEqual([['2026-09', true, 'bit']])
  })

  it.each<[string, number]>([
    ['file', 3],
    ['bit', 4],
  ])('AC-507.1 saved는 보낸 줄 수다(%s이면 %i줄, 뺀 달 줄은 세지 않는다)', async (source, sent) => {
    const { client, calls } = fakeClient()
    const months = [monthPayload('2026-08'), monthPayload('2026-09', { partial: true })]
    const days = [dayPayload('2026-09-29'), dayPayload('2026-09-30')]
    const { saved } = await saveStats(saveInput({ source, months, days }), { client })

    expect(saved).toBe(sent)
    expect(writesTo(calls, 'stats_months').concat(writesTo(calls, 'stats_days')).flatMap((c) => c.rows)).toHaveLength(sent)
  })

  it('AC-507.1 파일의 덜 덮인 달 줄만 왔으면 달 표에 빈 요청을 보내지 않고 saved는 일 줄 수다', async () => {
    const { client, calls } = fakeClient()
    const result = await saveStats(saveInput({ source: 'file', months: [monthPayload('2026-09', { partial: true })], covered: null }), { client })

    expect(calls.map((c) => c.table)).toEqual(['stats_days'])
    expect(result).toEqual({ saved: 1 })
  })

  it.each<[string, () => MonthPayload]>([
    ['검사에 걸리면', () => monthPayload('2026-09', { partial: true, totals: { patients: 99, newPatients: 1, returning: 2, unknown: 0 } })],
    [
      '크기가 달 한도를 넘으면',
      () => {
        const month = { ...monthOfBytes(1_048_578), partial: true } // true가 false보다 1바이트 짧다
        expect(tableBytes(month)).toBe(1_048_577)
        return month
      },
    ],
  ])('AC-507.1 보내지 않을 파일의 덜 덮인 달 줄도 %s 아무것도 보내지 않고 E-STATS-SAVE-FAILED', async (_name, month) => {
    const { client, calls } = fakeClient()
    const error = await failure(saveStats(saveInput({ source: 'file', months: [month()] }), { client }))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  const phoneLike = () => ['010', '1234', '5678'].join('-')
  it.each<[string, () => Record<string, unknown>]>([
    ['뒤쪽 달 하나의 합계가 어긋남', () => ({ months: [monthPayload('2026-08'), monthPayload('2026-09', { totals: { patients: 99, newPatients: 1, returning: 2, unknown: 0 } })] })],
    ['뒤쪽 날 하나의 합계가 어긋남', () => ({ days: [dayPayload('2026-09-29'), dayPayload('2026-09-30', { totals: { patients: 99, newPatients: 1, returning: 2, unknown: 0 } })] })],
    ['날에 차트번호 칸이 붙음', () => ({ days: [{ ...dayPayload('2026-09-30'), chartNo: '12345' }] })],
    ['달에 파일 이름 칸이 붙음', () => ({ months: [{ ...monthPayload('2026-09'), fileName: 'a.xlsx' }] })],
    ['처방 이름이 전화번호 모양', () => ({ days: [dayPayload('2026-09-30', { rx: [{ code: 'AA154', name: phoneLike(), type: '행위', patients: 3, newPatients: 1, returning: 2 }] })] })],
    ['덮은 기간이 날짜가 아닌 글자', () => ({ covered: { from: '환자별소모통계.xlsx', to: '2026-09-30' } })],
    ['덮은 기간 끝이 시작보다 앞', () => ({ covered: { from: '2026-09-30', to: '2026-09-01' } })],
    ['출처가 bit·file이 아님', () => ({ source: '환자별소모통계.xlsx' })],
  ])('AC-507.1 %s → 아무것도 보내지 않고 E-STATS-SAVE-FAILED', async (_name, over) => {
    const { client, calls } = fakeClient()
    const error = await failure(saveStats(saveInput(over()), { client }))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it('AC-507.1 검사에 걸리면 클라이언트도 만들지 않는다', async () => {
    const error = await failure(saveStats(saveInput({ source: 'nope' })))
    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(supabaseBrowser).not.toHaveBeenCalled()
  })

  it.each(['error', 'throw'] as const)('AC-507.1 달 보내기 실패(%s) → E-STATS-SAVE-FAILED, 뒤 표는 보내지 않고 응답 내용은 옮기지 않는다', async (how) => {
    const { client, calls } = fakeClient({ fail: (c) => (c.table === 'stats_months' ? how : null) })
    const error = await failure(saveStats(saveInput(), { client }))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls.map((c) => c.table)).toEqual(['stats_months'])
    expect(error.message).not.toContain('secret detail')
    expect(error.cause).toBeUndefined()
  })

  it('AC-507.1 일 묶음 중간에 실패하면 → E-STATS-SAVE-FAILED, 남은 묶음·덮은 기간은 보내지 않는다', async () => {
    let batches = 0
    const { client, calls } = fakeClient({
      fail: (c) => {
        if (c.table !== 'stats_days') return null
        batches += 1
        return batches === 2 ? 'error' : null
      },
    })
    const days = eachDay({ from: '2025-01-01', to: addDays('2025-01-01', 449) }).map((d) => dayPayload(d))
    const error = await failure(saveStats(saveInput({ days }), { client }))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(writesTo(calls, 'stats_days')).toHaveLength(2)
    expect(writesTo(calls, 'stats_coverage')).toEqual([])
  })

  it.each(['error', 'throw'] as const)('AC-507.1 덮은 기간 보내기 실패(%s)도 E-STATS-SAVE-FAILED다', async (how) => {
    const { client } = fakeClient({ fail: (c) => (c.table === 'stats_coverage' ? how : null) })
    const error = await failure(saveStats(saveInput(), { client }))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(error.message).not.toContain('secret detail')
    expect(error.cause).toBeUndefined()
  })

  it('AC-507.1 deps가 없으면 supabaseBrowser()로 보낸다', async () => {
    const { client, calls } = fakeClient()
    supabaseBrowser.mockReturnValue(client)
    await saveStats(saveInput())

    expect(supabaseBrowser).toHaveBeenCalledTimes(1)
    expect(calls.map((c) => c.table)).toEqual(['stats_months', 'stats_days', 'stats_coverage'])
  })

  it('AC-507.1 클라이언트를 만들지 못해도 E-STATS-SAVE-FAILED다', async () => {
    supabaseBrowser.mockImplementation(() => {
      throw new Error(RAW)
    })
    const error = await failure(saveStats(saveInput()))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(error.message).not.toContain('secret detail')
  })
})

// 하루 줄 크기와 같은 처방 재방문(again, fu-rate). 처방 코드·숫자는 모두 지어낸 값이다
describe('AC-1304 saveStats 하루 줄 크기와 again', () => {
  const LIMIT = 65_536

  // 시작 1명, 7·14·30일이 모두 센 처방 한 줄(검사를 지나는 가장 작은 숫자)
  const againLine = (code: string): DayAgainPayload['rx'][number] => ({ code, starts: 1, back: [1, 1, 1], more: [1, 2, 3] })

  const withoutAgain = (payload: DayPayload): DayPayload => {
    const rest = { ...payload }
    delete rest.again
    return rest
  }

  // again 없이 표 기준 정확히 baseBytes인 날(지어낸 코드 C0000 …, 처방마다 환자 1명)에, 앞 처방 againRows개의 again을 붙인다
  function dayWithAgain(baseBytes: number, againRows: number, day = '2026-09-30'): DayPayload {
    const base = sized(baseBytes, 'a', (names) =>
      dayPayload(day, { rx: names.map((name, i) => ({ ...rxRow(i, name), patients: 1 })) }),
    )
    return { ...base, again: { ready: [true, true, true], rx: base.rx.slice(0, againRows).map((line) => againLine(line.code)) } }
  }

  // again까지 표 기준 정확히 target바이트인 날. 코드 길이가 같아 again 칸 크기는 rx 줄 수와 상관없다
  function dayWithAgainOfBytes(target: number, againRows: number): DayPayload {
    const probe = dayWithAgain(10_000, againRows)
    const day = dayWithAgain(target - (tableBytes(probe) - tableBytes(withoutAgain(probe))), againRows)
    expect(tableBytes(day)).toBe(target)
    return day
  }

  const smallDay = (day: string) => dayPayload(day, { again: { ready: [true, true, true], rx: [againLine('AA154')] } })

  it.each<[string, () => DayPayload]>([
    ['again까지 넣으면 한도보다 1바이트 큰 날', () => dayWithAgainOfBytes(LIMIT + 1, 3)],
    ['처방이 많아(again 없이 약 51KB) 처방마다 again을 넣으면 한도를 넘는 날', () => dayWithAgain(51_000, 5_000)],
  ])('AC-1304.1 %s은 again 없이 보내고, 다른 날은 again째 그대로 보낸다. 저장은 실패하지 않는다', async (_name, build) => {
    const big = build()
    expect(tableBytes(big)).toBeGreaterThan(LIMIT)
    expect(tableBytes(withoutAgain(big))).toBeLessThanOrEqual(LIMIT)
    const before = smallDay('2026-09-29')
    const after = smallDay('2026-10-01')
    const { client, calls } = fakeClient()
    const result = await saveStats(saveInput({ days: [before, big, after] }), { client })

    expect(result).toEqual({ saved: 4 })
    expect(calls.map((c) => c.table)).toEqual(['stats_months', 'stats_days', 'stats_coverage'])
    const rows = writesTo(calls, 'stats_days')[0].rows
    expect(rows.map((row) => row.day)).toEqual(['2026-09-29', '2026-09-30', '2026-10-01'])
    expect(rows[1]).toEqual({ day: '2026-09-30', partial: false, source: 'bit', payload: validateDayPayload(withoutAgain(big)) })
    expect(rows[1].payload).not.toHaveProperty('again')
    expect(tableBytes(rows[1].payload)).toBeLessThanOrEqual(LIMIT)
    expect(rows[0].payload).toEqual(validateDayPayload(before))
    expect((rows[0].payload as DayPayload).again).toEqual(before.again)
    expect((rows[2].payload as DayPayload).again).toEqual(after.again)
    expect(big.again).toBeDefined() // 넣은 값은 고치지 않는다
  })

  it('AC-1304.1 덜 끝난 날(partial)도 again만 빼고 그 줄의 partial은 그대로 보낸다', async () => {
    // 덜 끝난 날은 창이 모두 아직이다(null이 1보다 길어 again 칸이 더 크다)
    const pendingLine = (code: string): DayAgainPayload['rx'][number] => ({ code, starts: 1, back: [null, null, null], more: [null, null, null] })
    const full = dayWithAgainOfBytes(LIMIT + 1, 3)
    const big: DayPayload = { ...full, partial: true, again: { ready: [false, false, false], rx: full.rx.slice(0, 3).map((line) => pendingLine(line.code)) } }
    expect(tableBytes(big)).toBeGreaterThan(LIMIT)
    expect(tableBytes(withoutAgain(big))).toBeLessThanOrEqual(LIMIT)
    const { client, calls } = fakeClient()
    await saveStats(saveInput({ days: [big] }), { client })

    const [row] = writesTo(calls, 'stats_days')[0].rows
    expect(row.partial).toBe(true)
    expect(row.payload).toEqual(validateDayPayload(withoutAgain(big)))
  })

  it('AC-1304.2 again을 빼도 한도를 넘는 날이 있으면 지금처럼 아무것도 보내지 않고 E-STATS-SAVE-FAILED다(클라이언트도 만들지 않는다)', async () => {
    const tooBig = dayWithAgain(LIMIT + 1, 3)
    expect(tableBytes(withoutAgain(tooBig))).toBe(LIMIT + 1)
    const days = [smallDay('2026-09-29'), tooBig]

    const { client, calls } = fakeClient()
    const error = await failure(saveStats(saveInput({ days }), { client }))
    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])

    const noDeps = await failure(saveStats(saveInput({ days })))
    expect(noDeps.code).toBe('E-STATS-SAVE-FAILED')
    expect(supabaseBrowser).not.toHaveBeenCalled()
  })

  it('AC-1304.2 크기 안의 날은 again을 그대로 보낸다(again까지 표 기준 정확히 한도인 날)', async () => {
    const fits = dayWithAgainOfBytes(LIMIT, 3)
    const { client, calls } = fakeClient()
    await saveStats(saveInput({ days: [fits] }), { client })

    const [row] = writesTo(calls, 'stats_days')[0].rows
    expect(row.payload).toEqual(validateDayPayload(fits))
    expect((row.payload as DayPayload).again).toEqual(fits.again)
    expect(tableBytes(row.payload)).toBe(LIMIT)
  })
})

describe('AC-507.2 readDays', () => {
  const RANGE = { from: '2026-09-01', to: '2026-09-30' }

  it('AC-507.2 정해 둔 칸을 그 기간만, 날짜 순으로 읽어 달라고 한다', async () => {
    const { client, calls } = fakeClient()
    await readDays(RANGE, { client })

    const [call] = readsOf(calls)
    expect(call.table).toBe('stats_days')
    expect(call.columns).toBe('day, partial, source, payload, updated_at')
    expect(call.filters).toEqual(
      expect.arrayContaining([
        ['gte', 'day', '2026-09-01'],
        ['lte', 'day', '2026-09-30'],
      ]),
    )
    expect(call.orders[0]).toEqual(['day', { ascending: true }])
  })

  it('AC-507.2 그 기간 줄만 검사한 값으로 날짜 순으로 돌려준다', async () => {
    const stored = {
      stats_days: [
        storedDay('2026-09-30'),
        storedDay('2026-08-31'),
        storedDay('2026-09-01', { payload: dayPayload('2026-09-01', { revisit: { cohort: 1, within7: 1, within14: 1 } }) }),
        storedDay('2026-10-01'),
      ],
    }
    const { client } = fakeClient({ stored })
    const { rows, dropped } = await readDays(RANGE, { client })

    expect(rows.map((r) => r.day)).toEqual(['2026-09-01', '2026-09-30'])
    expect(rows[0].revisit).toEqual({ cohort: 1, within7: 1, within14: 1, within30: null, after30: null })
    expect(dropped).toBe(0)
  })

  it.each<[string, Stored]>([
    ['모양이 어긋난 payload', { payload: { schemaVersion: 2 } }],
    ['차트번호 칸이 붙은 payload', { payload: { ...dayPayload('2026-09-02'), chartNo: '12345' } }],
    ['날짜 칸과 다른 payload', { payload: dayPayload('2026-09-03') }],
    ['partial 칸과 다른 payload', { payload: dayPayload('2026-09-02', { partial: true }) }],
    ['출처가 bit·file이 아닌 줄', { source: 'nope' }],
  ])('AC-507.2 %s → 그 줄을 빼고 dropped로 센다', async (_name, over) => {
    const stored = { stats_days: [storedDay('2026-09-01'), storedDay('2026-09-02', over)] }
    const { client } = fakeClient({ stored })
    const { rows, dropped } = await readDays(RANGE, { client })

    expect(rows.map((r) => r.day)).toEqual(['2026-09-01'])
    expect(dropped).toBe(1)
  })

  it('AC-507.2 latest는 가장 최근 updated_at과 그 줄의 source다(날짜가 뒤인 줄이 아니라)', async () => {
    const stored = {
      stats_days: [
        storedDay('2026-09-01', { updated_at: '2026-10-05T01:00:00+00:00', source: 'file' }),
        storedDay('2026-09-02', { updated_at: '2026-10-03T01:00:00+00:00', source: 'bit' }),
      ],
    }
    const { client } = fakeClient({ stored })
    const { latest } = await readDays(RANGE, { client })

    expect(latest).toEqual({ at: '2026-10-05T01:00:00+00:00', source: 'file' })
  })

  it('AC-507.2 updated_at이 시각이 아닌 줄은 남고 dropped로 세지 않는다. latest 다툼에서만 빠진다', async () => {
    const stored = {
      stats_days: [
        storedDay('2026-09-01', { updated_at: 'nope', source: 'file' }),
        storedDay('2026-09-02', { updated_at: '2026-10-03T01:00:00+00:00', source: 'bit' }),
        storedDay('2026-09-03', { updated_at: 'nope', source: 'file' }),
      ],
    }
    const { client } = fakeClient({ stored })
    const { rows, dropped, latest } = await readDays(RANGE, { client })

    expect(rows.map((r) => r.day)).toEqual(['2026-09-01', '2026-09-02', '2026-09-03'])
    expect(dropped).toBe(0)
    expect(latest).toEqual({ at: '2026-10-03T01:00:00+00:00', source: 'bit' })
  })

  it('AC-507.2 읽을 수 있는 시각이 하나도 없으면 줄은 그대로 두고 latest는 null이다', async () => {
    const stored = { stats_days: [storedDay('2026-09-01', { updated_at: 'nope' }), storedDay('2026-09-02', { updated_at: 'nope' })] }
    const { client } = fakeClient({ stored })
    const { rows, dropped, latest } = await readDays(RANGE, { client })

    expect(rows.map((r) => r.day)).toEqual(['2026-09-01', '2026-09-02'])
    expect(dropped).toBe(0)
    expect(latest).toBeNull()
  })

  it('AC-507.2 latest는 PostgREST의 소수점 6자리 시각을 읽는다', async () => {
    const stored = {
      stats_days: [
        storedDay('2026-09-01', { updated_at: '2026-10-05T01:00:00+00:00', source: 'file' }),
        storedDay('2026-09-02', { updated_at: '2026-10-05T01:00:00.123456+00:00', source: 'bit' }),
      ],
    }
    const { client } = fakeClient({ stored })
    const { latest } = await readDays(RANGE, { client })

    expect(latest).toEqual({ at: '2026-10-05T01:00:00.123456+00:00', source: 'bit' })
  })

  it('AC-507.2 latest는 소수점 자리 수가 달라도 시각으로 견준다', async () => {
    const stored = {
      stats_days: [
        storedDay('2026-09-01', { updated_at: '2026-10-05T01:00:00+00:00', source: 'file' }),
        storedDay('2026-09-02', { updated_at: '2026-10-05T10:00:00+09:00', source: 'bit' }),
        storedDay('2026-09-03', { updated_at: '2026-10-05T01:00:00.25+00:00', source: 'bit' }),
      ],
    }
    const { client } = fakeClient({ stored })
    const { latest } = await readDays(RANGE, { client })

    expect(latest).toEqual({ at: '2026-10-05T01:00:00.25+00:00', source: 'bit' })
  })

  it('AC-507.2 latest는 검사를 지난 줄에서만 정한다(화면에 없는 숫자의 출처를 보이지 않는다)', async () => {
    const stored = {
      stats_days: [
        storedDay('2026-09-01', { updated_at: '2026-10-03T01:00:00+00:00', source: 'bit' }),
        storedDay('2026-09-02', { updated_at: '2026-10-09T01:00:00+00:00', source: 'file', payload: {} }),
      ],
    }
    const { client } = fakeClient({ stored })
    const { latest, dropped } = await readDays(RANGE, { client })

    expect(latest).toEqual({ at: '2026-10-03T01:00:00+00:00', source: 'bit' })
    expect(dropped).toBe(1)
  })

  it('AC-507.2 줄이 없으면 빈 목록·dropped 0·latest null·fromFile false다', async () => {
    const { client } = fakeClient()
    expect(await readDays(RANGE, { client })).toEqual({ rows: [], dropped: 0, latest: null, fromFile: false })
  })

  it("AC-507.2 최근 줄이 'bit'이고 옛 줄이 'file'이면 latest.source는 'bit', fromFile은 true다", async () => {
    const stored = {
      stats_days: [
        storedDay('2026-09-01', { updated_at: '2026-10-01T01:00:00+00:00', source: 'file' }),
        storedDay('2026-09-02', { updated_at: '2026-10-05T01:00:00+00:00', source: 'bit' }),
      ],
    }
    const { client } = fakeClient({ stored })
    const { latest, fromFile } = await readDays(RANGE, { client })

    expect(latest?.source).toBe('bit')
    expect(fromFile).toBe(true)
  })

  it("AC-507.2 모두 'bit'이면 fromFile은 false다", async () => {
    const { client } = fakeClient({ stored: { stats_days: [storedDay('2026-09-01'), storedDay('2026-09-02')] } })
    const { rows, fromFile } = await readDays(RANGE, { client })

    expect(rows).toHaveLength(2)
    expect(fromFile).toBe(false)
  })

  it('AC-21502.5 날 줄과 함께 비트가 아닌 것으로 저장한 날을 한 번 읽은 답에서 준다. 검사에 걸린 줄은 둘 다에 없다', async () => {
    const stored = { stats_days: [storedDay('2026-09-03', { source: 'file' }), storedDay('2026-09-01', { source: 'uisarang' }), storedDay('2026-09-02'), storedDay('2026-08-31', { source: 'file' }), storedDay('2026-09-04', { source: 'file', payload: {} })] }
    const { client, calls } = fakeClient({ stored })
    const { rows, others } = await readMarkedDays(RANGE, { client })
    expect(rows.map(({ day }) => day).sort()).toEqual(['2026-09-01', '2026-09-02', '2026-09-03'])
    expect([...others].sort()).toEqual(['2026-09-01', '2026-09-03'])
    expect(calls).toHaveLength(1)
  })

  it("AC-507.2 검사에 걸려 뺀 줄만 'file'이면 fromFile은 false다", async () => {
    const stored = { stats_days: [storedDay('2026-09-01'), storedDay('2026-09-02', { source: 'file', payload: {} })] }
    const { client } = fakeClient({ stored })
    const { rows, dropped, fromFile } = await readDays(RANGE, { client })

    expect(rows.map((r) => r.day)).toEqual(['2026-09-01'])
    expect(dropped).toBe(1)
    expect(fromFile).toBe(false)
  })

  it.each<[string, Stored[]]>([
    ['읽을 수 있는 시각이 하나도 없어도', [storedDay('2026-09-01', { updated_at: 'nope', source: 'file' })]],
    ['시각을 읽는 다른 줄이 있어도', [storedDay('2026-09-01', { updated_at: 'nope', source: 'file' }), storedDay('2026-09-02')]],
  ])("AC-507.2 updated_at을 읽지 못해도 남은 'file' 줄이 있으면 fromFile은 true다(%s)", async (_name, rows) => {
    const { client } = fakeClient({ stored: { stats_days: rows } })
    const { dropped, fromFile } = await readDays(RANGE, { client })

    expect(dropped).toBe(0)
    expect(fromFile).toBe(true)
  })

  it("AC-507.2 쪽을 나눠 읽을 때 뒤쪽에만 'file' 줄이 있어도 fromFile은 true다", async () => {
    const days = eachDay({ from: '2020-01-01', to: addDays('2020-01-01', 1202) })
    const rows = days.map((d, i) => storedDay(d, { source: i === 1202 ? 'file' : 'bit' }))
    const { client, calls } = fakeClient({ stored: { stats_days: rows } })
    const { latest, fromFile } = await readDays({ from: days[0], to: days[1202] }, { client })

    expect(calls).toHaveLength(2)
    expect(latest?.source).toBe('bit')
    expect(fromFile).toBe(true)
  })

  it('AC-507.2 서버가 한 번에 주는 줄 수를 넘어도 그 기간 줄을 다 읽는다', async () => {
    const days = eachDay({ from: '2020-01-01', to: addDays('2020-01-01', 1202) })
    const { client, calls } = fakeClient({ stored: { stats_days: days.map((d) => storedDay(d)) } })
    const { rows } = await readDays({ from: days[0], to: days[1202] }, { client })

    expect(rows.map((r) => r.day)).toEqual(days)
    expect(calls).toHaveLength(2)
  })

  it.each(['error', 'throw'] as const)('AC-507.2 읽기 실패(%s) → E-STATS-READ-FAILED, 응답 내용은 옮기지 않는다', async (how) => {
    const { client } = fakeClient({ fail: () => how })
    const error = await failure(readDays(RANGE, { client }))

    expect(error.code).toBe('E-STATS-READ-FAILED')
    expect(error.message).not.toContain('secret detail')
    expect(error.cause).toBeUndefined()
  })

  it('AC-507.2 뒤쪽 쪽을 읽다 실패해도 E-STATS-READ-FAILED다(읽은 만큼만 돌려주지 않는다)', async () => {
    const days = eachDay({ from: '2020-01-01', to: addDays('2020-01-01', 1202) })
    const { client } = fakeClient({
      stored: { stats_days: days.map((d) => storedDay(d)) },
      fail: (c) => ((c as ReadCall).range?.[0] === 1000 ? 'error' : null),
    })
    const error = await failure(readDays({ from: days[0], to: days[1202] }, { client }))

    expect(error.code).toBe('E-STATS-READ-FAILED')
  })

  it('AC-507.2 deps가 없으면 supabaseBrowser()로 읽고, 만들지 못하면 E-STATS-READ-FAILED다', async () => {
    const { client, calls } = fakeClient()
    supabaseBrowser.mockReturnValueOnce(client)
    await readDays(RANGE)
    expect(calls).toHaveLength(1)

    supabaseBrowser.mockImplementationOnce(() => {
      throw new Error(RAW)
    })
    expect((await failure(readDays(RANGE))).code).toBe('E-STATS-READ-FAILED')
  })
})

describe('AC-507.2 readMonths', () => {
  const RANGE = { from: '2026-01', to: '2026-09' }

  it('AC-507.2 정해 둔 칸을 그 기간만, 달 순으로 읽어 달라고 한다', async () => {
    const { client, calls } = fakeClient()
    await readMonths(RANGE, { client })

    const [call] = readsOf(calls)
    expect(call.table).toBe('stats_months')
    expect(call.columns).toBe('month, partial, source, payload, updated_at')
    expect(call.filters).toEqual(
      expect.arrayContaining([
        ['gte', 'month', '2026-01'],
        ['lte', 'month', '2026-09'],
      ]),
    )
    expect(call.orders[0]).toEqual(['month', { ascending: true }])
  })

  it('AC-507.2 그 기간 줄만 달 순으로 돌려주고, 검사에 걸린 줄 수와 가장 최근 updated_at·source를 준다', async () => {
    const stored = {
      stats_months: [
        storedMonth('2026-09', { updated_at: '2026-10-02T01:00:00+00:00', source: 'bit' }),
        storedMonth('2025-12'),
        storedMonth('2026-02', { updated_at: '2026-10-04T01:00:00+00:00', source: 'file' }),
        storedMonth('2026-03', { payload: { schemaVersion: 2, month: '2026-03' } }),
        storedMonth('2026-04', { payload: monthPayload('2026-05') }),
        storedMonth('2026-10'),
      ],
    }
    const { client } = fakeClient({ stored })
    const { rows, dropped, latest } = await readMonths(RANGE, { client })

    expect(rows.map((r) => r.month)).toEqual(['2026-02', '2026-09'])
    expect(dropped).toBe(2)
    expect(latest).toEqual({ at: '2026-10-04T01:00:00+00:00', source: 'file' })
  })

  it('AC-507.2 줄이 없으면 빈 목록·dropped 0·latest null이다', async () => {
    const { client } = fakeClient()
    expect(await readMonths(RANGE, { client })).toEqual({ rows: [], dropped: 0, latest: null })
  })

  it("AC-507.2 readMonths는 'file' 줄이 있어도 fromFile을 돌려주지 않는다", async () => {
    const { client } = fakeClient({ stored: { stats_months: [storedMonth('2026-09', { source: 'file' })] } })
    const result = await readMonths(RANGE, { client })

    expect(result.rows).toHaveLength(1)
    expect(result).not.toHaveProperty('fromFile')
  })

  it.each(['error', 'throw'] as const)('AC-507.2 읽기 실패(%s) → E-STATS-READ-FAILED', async (how) => {
    const { client } = fakeClient({ fail: () => how })
    const error = await failure(readMonths(RANGE, { client }))

    expect(error.code).toBe('E-STATS-READ-FAILED')
    expect(error.cause).toBeUndefined()
  })
})

describe('AC-507.2 readCoverage', () => {
  const RANGE = { from: '2026-09-10', to: '2026-09-20' }
  const covered = (from_day: string, to_day: string): Stored => ({ from_day, to_day, source: 'bit', created_at: AT })

  it('AC-507.2 그 기간과 겹치는 줄을 읽어 달라고 한다', async () => {
    const { client, calls } = fakeClient()
    await readCoverage(RANGE, { client })

    const [call] = readsOf(calls)
    expect(call.table).toBe('stats_coverage')
    expect(call.columns.split(',').map((c) => c.trim())).toEqual(expect.arrayContaining(['from_day', 'to_day']))
    expect(call.filters).toEqual(
      expect.arrayContaining([
        ['lte', 'from_day', '2026-09-20'],
        ['gte', 'to_day', '2026-09-10'],
      ]),
    )
    expect(call.orders[0][0]).toBe('from_day')
  })

  it('AC-507.2 겹치는 덮은 기간만 mergeRanges로 합쳐 준다 — 겹침·맞닿음은 하나, 떨어지면 따로, 기간 밖은 뺀다', async () => {
    const stored = {
      stats_coverage: [
        covered('2026-09-18', '2026-09-25'),
        covered('2026-09-01', '2026-09-10'),
        covered('2026-09-11', '2026-09-12'), // 앞 줄과 맞닿음
        covered('2026-09-05', '2026-09-08'), // 앞 줄 안
        covered('2026-08-01', '2026-09-09'), // 기간과 안 겹침: 읽지 않는다
        covered('2026-09-21', '2026-09-30'), // 기간과 안 겹침: 읽지 않는다
      ],
    }
    const { client } = fakeClient({ stored })

    expect(await readCoverage(RANGE, { client })).toEqual([
      { from: '2026-09-01', to: '2026-09-12' },
      { from: '2026-09-18', to: '2026-09-25' },
    ])
  })

  it('AC-507.2 날짜가 아닌 줄은 빼고 합친다', async () => {
    const stored = { stats_coverage: [covered('2026-09-10', '2026-09-12'), covered('2026-09-11', 'nope')] }
    const { client } = fakeClient({ stored })

    expect(await readCoverage(RANGE, { client })).toEqual([{ from: '2026-09-10', to: '2026-09-12' }])
  })

  it('AC-507.2 줄이 없으면 빈 목록이다', async () => {
    const { client } = fakeClient()
    expect(await readCoverage(RANGE, { client })).toEqual([])
  })

  it('AC-507.2 넣기만 하는 표라 줄이 많아도 다 읽어 합친다(서버가 한 번에 주는 줄 수를 넘어도)', async () => {
    // 이틀에 하루씩 떨어진 하루짜리 줄 1205개: 하나도 합쳐지지 않아 빠진 줄이 그대로 보인다
    const days = Array.from({ length: 1205 }, (_, i) => addDays('2020-01-01', i * 2))
    const { client, calls } = fakeClient({ stored: { stats_coverage: days.map((d) => covered(d, d)) } })
    const merged = await readCoverage({ from: days[0], to: days[1204] }, { client })

    expect(merged.map((r) => r.from)).toEqual(days)
    expect(calls).toHaveLength(2)
  })

  it.each(['error', 'throw'] as const)('AC-507.2 읽기 실패(%s) → E-STATS-READ-FAILED', async (how) => {
    const { client } = fakeClient({ fail: () => how })
    const error = await failure(readCoverage(RANGE, { client }))

    expect(error.code).toBe('E-STATS-READ-FAILED')
    expect(error.cause).toBeUndefined()
  })
})

// ── 달 줄에 세 칸 합계(sections)를 함께 싣기 (spec stats-bit-ai AC-2902.2·AC-2902.3) ──
// 이름은 모두 지어낸 것이다. 시험마다 새로 만든다
function sectionsFor(month: string, over: Partial<MonthSections> = {}): MonthSections {
  return {
    v: 1,
    month,
    partial: false,
    mix: {
      people: 6,
      age: ['10세 미만', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80세 이상', '생년월일 없음'].map((name, i) => ({ name, people: i === 4 ? 6 : 0 })),
      insurance: [{ name: '건강보험', people: 6 }],
      town: [{ name: '가짜동', people: 5 }],
    },
    hours: { openDays: [1, 0, 0, 0, 0, 0, 0], weekdays: [6, 0, 0, 0, 0, 0, 0], hours: [0, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], unknown: 0 },
    doctors: [
      { name: '김가상', patients: 4, newPatients: 1, amount: 123_000 },
      { name: '이가상', patients: 2, newPatients: 0, amount: -1_000 },
    ],
    ...over,
  }
}

// 검사는 넘지만 표 한도(65,536바이트)를 넘는 sections: 100자 이름의 보험 100줄 + 원장님 100줄
function hugeSections(month: string): MonthSections {
  const name = (i: number) => `${String(i).padStart(3, '0')}${'가'.repeat(97)}`
  const base = sectionsFor(month)
  return {
    ...base,
    mix: { ...base.mix, people: 5, age: base.mix.age.map((row, i) => ({ ...row, people: i === 4 ? 5 : 0 })), insurance: Array.from({ length: 100 }, (_, i) => ({ name: name(i), people: 5 })), town: [] },
    doctors: Array.from({ length: 100 }, (_, i) => ({ name: name(i), patients: 1, newPatients: 0, amount: 0 })),
  }
}

describe('AC-2902.2 비트 저장: 달 줄마다 같은 달의 sections를 검사해 싣는다', () => {
  it('AC-2902.2 달 줄마다 같은 달 sections를 검사한 새 값으로 싣는다(넘긴 차례와 상관없이)', async () => {
    const { client, calls } = fakeClient()
    const months = [monthPayload('2026-08'), monthPayload('2026-09', { partial: true })]
    const sections = [sectionsFor('2026-09', { partial: true }), sectionsFor('2026-08')]
    await saveStats(saveInput({ months, sections }), { client })

    const rows = writesTo(calls, 'stats_months')[0].rows
    expect(rows.map((row) => [row.month, row.sections])).toEqual([
      ['2026-08', sectionsFor('2026-08')],
      ['2026-09', sectionsFor('2026-09', { partial: true })],
    ])
    expect(rows[0].sections).not.toBe(sections[1])
    expect(Object.keys(rows[0]).sort()).toEqual(['month', 'partial', 'payload', 'sections', 'source'])
  })

  it('AC-2902.2 그 달 sections가 없거나 검사·크기에 걸리면 그 줄만 sections: null이고 달·일 저장은 그대로 된다', async () => {
    const { client, calls } = fakeClient()
    const months = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].map((month) => monthPayload(month))
    const sections = [
      { ...sectionsFor('2026-05'), v: 2 }, // 검사에 걸림
      hugeSections('2026-06'), // 표가 받지 않는 크기
      sectionsFor('2026-07', { partial: true }), // 달 줄과 partial이 다름(표가 받지 않는다)
      sectionsFor('2026-09'),
    ]
    const result = await saveStats(saveInput({ months, sections }), { client })

    const rows = writesTo(calls, 'stats_months')[0].rows
    expect(rows.map((row) => [row.month, row.sections === null ? null : (row.sections as MonthSections).month])).toEqual([
      ['2026-05', null],
      ['2026-06', null],
      ['2026-07', null],
      ['2026-08', null], // 그 달 sections가 없다
      ['2026-09', '2026-09'],
    ])
    expect(writesTo(calls, 'stats_days')[0].rows).toHaveLength(1)
    expect(writesTo(calls, 'stats_coverage')).toHaveLength(1)
    expect(result).toEqual({ saved: 6 })
  })

  it('AC-2902.2 크기 검사는 표가 재는 바이트다: 큰 sections가 정말 65,536바이트를 넘는다', () => {
    const json = JSON.stringify(hugeSections('2026-06'))
    expect(utf8Bytes(json) + (json.match(/[,:]/g) ?? []).length).toBeGreaterThan(65_536)
    expect(validateMonthSections(hugeSections('2026-06'))).not.toBeNull()
  })

  it('AC-2902.2 sections를 넘기지 않거나 null이거나 배열이 아니면 모든 달 줄이 sections: null이다(옛 값이 남지 않게)', async () => {
    for (const sections of [undefined, null, 'x', { month: '2026-09' }]) {
      const { client, calls } = fakeClient()
      await saveStats(saveInput({ sections }), { client })
      expect(writesTo(calls, 'stats_months')[0].rows.map((row) => row.sections), String(sections)).toEqual([null])
    }
  })
})

describe('AC-2902.3 파일 저장: 달 줄은 늘 sections: null', () => {
  it('AC-2902.3 파일로 불러온 저장은 sections를 넘겨도 null로 보내고, 덜 덮인 파일 달 줄은 지금처럼 보내지 않는다', async () => {
    const { client, calls } = fakeClient()
    const months = [monthPayload('2026-08'), monthPayload('2026-09', { partial: true })]
    await saveStats(saveInput({ source: 'file', months, sections: [sectionsFor('2026-08'), sectionsFor('2026-09', { partial: true })] }), { client })

    const rows = writesTo(calls, 'stats_months')[0].rows
    expect(rows.map((row) => [row.month, row.sections])).toEqual([['2026-08', null]])
  })
})

// ── 통계 합계 저장(admin-view REQ-8018 AC-8018.4): 날 줄 sunap · 달 줄 dropoff는 있어도 없어도 되는 열쇠다(schemaVersion 2 그대로, DB 바꿈 없음) ──
// 숫자·묶음 열쇠는 모두 지어낸 값이다
const SUM_SUNAP = { visits: 3, first_n: 1, d90_n: 1, ret_n: 1, block_n: 2, pt_n: 1, first_block: 1, d90_block: 0, ret_block: 1 }
const SUM_DROPOFF: MonthDropoff = { asOf: '2026-10-31', lines: [{ group: 't00000000000000b1', n: 2, atLeast: [2, 1, 0, 0, 0, 0], ten: 0, once: 1, average: 1.5, drop: 1 }] }
const sunapDay = (day: string) => dayPayload(day, { sunap: { ...SUM_SUNAP } })
const dropoffMonth = (month: string) => monthPayload(month, { dropoff: structuredClone(SUM_DROPOFF) })

describe('AC-8018.4 saveStats·readDays·readMonths: 새 열쇠가 있는 줄과 옛 줄을 함께 저장하고 읽는다', () => {
  it('AC-8018.4 새 열쇠가 있는 날·달 줄과 없는 옛 줄을 한 번에 저장하면 둘 다 검사한 값 그대로 간다', async () => {
    const { client, calls } = fakeClient()
    const months = [dropoffMonth('2026-09'), monthPayload('2026-10')]
    const days = [sunapDay('2026-09-29'), dayPayload('2026-09-30')]
    const result = await saveStats(saveInput({ months, days, covered: { from: '2026-09-01', to: '2026-10-31' } }), { client })
    expect(result).toEqual({ saved: 4 })
    const monthRows = writesTo(calls, 'stats_months')[0].rows
    expect(monthRows.map((row) => row.payload)).toEqual(months)
    expect((monthRows[0].payload as MonthPayload).dropoff).toEqual(SUM_DROPOFF)
    expect('dropoff' in (monthRows[1].payload as MonthPayload)).toBe(false)
    const dayRows = writesTo(calls, 'stats_days')[0].rows
    expect(dayRows.map((row) => row.payload)).toEqual(days)
    expect((dayRows[0].payload as DayPayload).sunap).toEqual(SUM_SUNAP)
    expect('sunap' in (dayRows[1].payload as DayPayload)).toBe(false)
  })

  it('AC-8018.4 새 열쇠의 모양이 틀린 줄이 있으면 지금처럼 아무것도 보내지 않고 E-STATS-SAVE-FAILED다', async () => {
    const { client, calls } = fakeClient()
    const bad = dayPayload('2026-09-30', { sunap: { ...SUM_SUNAP, visits: 4 } })
    const error = await failure(saveStats(saveInput({ days: [bad] }), { client }))
    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it('AC-8018.4 표에 있던 새 열쇠 줄과 옛 줄을 둘 다 읽는다(옛 줄은 열쇠가 없어 화면이 –로 보인다)', async () => {
    const stored = {
      stats_days: [storedDay('2026-09-29', { payload: sunapDay('2026-09-29') }), storedDay('2026-09-30')],
      stats_months: [storedMonth('2026-09', { payload: dropoffMonth('2026-09') }), storedMonth('2026-10')],
    }
    const { client } = fakeClient({ stored })
    const days = await readDays({ from: '2026-09-01', to: '2026-09-30' }, { client })
    expect(days.dropped).toBe(0)
    expect(days.rows.map((row) => row.sunap)).toEqual([SUM_SUNAP, undefined])
    expect('sunap' in days.rows[1]!).toBe(false)
    const months = await readMonths({ from: '2026-09', to: '2026-10' }, { client })
    expect(months.dropped).toBe(0)
    expect(months.rows.map((row) => row.dropoff)).toEqual([SUM_DROPOFF, undefined])
    expect('dropoff' in months.rows[1]!).toBe(false)
  })

  it('AC-8018.4 표에 있던 새 열쇠 줄의 모양이 틀리면 그 줄만 빼고 센다(dropped)', async () => {
    const stored = { stats_days: [storedDay('2026-09-29', { payload: { ...sunapDay('2026-09-29'), sunap: { visits: 1 } } }), storedDay('2026-09-30')] }
    const { client } = fakeClient({ stored })
    const { rows, dropped } = await readDays({ from: '2026-09-01', to: '2026-09-30' }, { client })
    expect(rows.map((row) => row.day)).toEqual(['2026-09-30'])
    expect(dropped).toBe(1)
  })
})

describe('AC-8018.4 하루 줄이 64KB를 넘으면 again만 빼고 sunap은 남긴다', () => {
  const LIMIT = 65_536
  const againLine = (code: string): DayAgainPayload['rx'][number] => ({ code, starts: 1, back: [1, 1, 1], more: [1, 2, 3] })
  const without = (payload: DayPayload, key: 'again' | 'sunap'): DayPayload => {
    const rest = { ...payload }
    delete rest[key]
    return rest
  }
  // 처방이 많아(sunap까지 약 51KB) 처방마다 again을 넣으면 한도를 넘는 날
  function bigDay(): DayPayload {
    const base = sized(51_000, 'a', (names) => dayPayload('2026-09-30', { rx: names.map((name, i) => ({ ...rxRow(i, name), patients: 1 })) }))
    return { ...base, sunap: { ...SUM_SUNAP }, again: { ready: [true, true, true], rx: base.rx.map((line) => againLine(line.code)) } }
  }

  it('AC-8018.4 again을 빼면 한도 안인 날은 again만 빼고 sunap째 보낸다', async () => {
    const big = bigDay()
    expect(tableBytes(big)).toBeGreaterThan(LIMIT)
    expect(tableBytes(without(big, 'again'))).toBeLessThanOrEqual(LIMIT)
    const { client, calls } = fakeClient()
    await saveStats(saveInput({ days: [big] }), { client })
    const [row] = writesTo(calls, 'stats_days')[0].rows
    expect(row.payload).toEqual(validateDayPayload(without(big, 'again')))
    expect(row.payload).not.toHaveProperty('again')
    expect((row.payload as DayPayload).sunap).toEqual(SUM_SUNAP)
    expect(big.again).toBeDefined() // 넣은 값은 고치지 않는다
  })

  it('AC-8018.4 크기 안의 날은 again·sunap을 모두 그대로 보낸다', async () => {
    const small = { ...sunapDay('2026-09-30'), again: { ready: [true, true, true] as [boolean, boolean, boolean], rx: [againLine('AA154')] } }
    const { client, calls } = fakeClient()
    await saveStats(saveInput({ days: [small] }), { client })
    const [row] = writesTo(calls, 'stats_days')[0].rows
    expect(row.payload).toEqual(small)
  })
})

// 그 달 1회 신환(rx-month-once AC-4302.3): again을 빼도 64KB를 넘으면 처방 줄 monthOnce만 뺀다(monthOnceTo·pickOnce는 남긴다).
// 처방 코드·열쇠·숫자는 모두 지어낸 값이다
describe('AC-4302.3 saveStats 하루 줄 크기와 처방 줄 monthOnce', () => {
  const LIMIT = 65_536
  const PICK_ONCE = { key: 't0123456789abcdef', newPatients: 1, once: 1 }
  const againLine = (code: string): DayAgainPayload['rx'][number] => ({ code, starts: 1, back: [1, 1, 1], more: [1, 2, 3] })

  const withoutAgain = (payload: DayPayload): DayPayload => {
    const rest = { ...payload }
    delete rest.again
    return rest
  }
  const withoutMonthOnce = (payload: DayPayload): DayPayload => ({
    ...payload,
    rx: payload.rx.map((line) => {
      const copy = { ...line }
      delete copy.monthOnce
      return copy
    }),
  })
  const monthOnceKeys = (payload: unknown) => (payload as DayPayload).rx.filter((line) => 'monthOnce' in line).length

  // 처방 줄 monthOnce 없이 표 기준 정확히 baseBytes인 날(지어낸 코드 C0000 …, 처방마다 신환 1명, monthOnceTo·pickOnce 있음)에
  // 앞 처방 onceRows개의 monthOnce를 붙인다
  function dayWithMonthOnce(baseBytes: number, onceRows: number): DayPayload {
    const base = sized(baseBytes, 'a', (names) =>
      dayPayload('2026-09-30', {
        rx: names.map((name, i) => ({ ...rxRow(i, name), patients: 1, newPatients: 1 })),
        monthOnceTo: '2026-09-30',
        pickOnce: { ...PICK_ONCE },
      }),
    )
    return { ...base, rx: base.rx.map((line, i) => (i < onceRows ? { ...line, monthOnce: 1 } : line)) }
  }

  // monthOnce까지 표 기준 정확히 target바이트인 날. 코드 길이가 같아 monthOnce 칸 크기는 처방 줄 수와 상관없다
  function dayWithMonthOnceOfBytes(target: number, onceRows: number): DayPayload {
    const probe = dayWithMonthOnce(10_000, onceRows)
    const day = dayWithMonthOnce(target - (tableBytes(probe) - tableBytes(withoutMonthOnce(probe))), onceRows)
    expect(tableBytes(day)).toBe(target)
    return day
  }

  const againOn = (payload: DayPayload): DayPayload => ({
    ...payload,
    again: { ready: [true, true, true], rx: payload.rx.slice(0, 3).map((line) => againLine(line.code)) },
  })

  async function sentDay(day: DayPayload): Promise<Stored> {
    const { client, calls } = fakeClient()
    await saveStats(saveInput({ days: [day] }), { client })
    return writesTo(calls, 'stats_days')[0].rows[0]
  }

  it('AC-4302.3 again이 없고 monthOnce 때문에만 한도를 넘는 날은 처방 줄 monthOnce만 빼고 monthOnceTo·pickOnce째 보낸다', async () => {
    const big = dayWithMonthOnceOfBytes(LIMIT + 1, 3)
    expect(tableBytes(withoutMonthOnce(big))).toBeLessThanOrEqual(LIMIT)
    const row = await sentDay(big)
    expect(row.payload).toEqual(validateDayPayload(withoutMonthOnce(big)))
    expect(monthOnceKeys(row.payload)).toBe(0)
    expect((row.payload as DayPayload).monthOnceTo).toBe('2026-09-30')
    expect((row.payload as DayPayload).pickOnce).toEqual(PICK_ONCE)
    expect(tableBytes(row.payload)).toBeLessThanOrEqual(LIMIT)
    expect(monthOnceKeys(big)).toBe(3) // 넣은 값은 고치지 않는다
  })

  it('AC-4302.3 again을 빼도 넘는 날은 again과 처방 줄 monthOnce를 빼고 monthOnceTo·pickOnce는 남긴다', async () => {
    const big = againOn(dayWithMonthOnceOfBytes(LIMIT + 1, 3))
    expect(tableBytes(withoutAgain(big))).toBeGreaterThan(LIMIT)
    const row = await sentDay(big)
    expect(row.payload).toEqual(validateDayPayload(withoutMonthOnce(withoutAgain(big))))
    expect(row.payload).not.toHaveProperty('again')
    expect(monthOnceKeys(row.payload)).toBe(0)
    expect((row.payload as DayPayload).monthOnceTo).toBe('2026-09-30')
    expect((row.payload as DayPayload).pickOnce).toEqual(PICK_ONCE)
    expect(big.again).toBeDefined()
  })

  it('AC-4302.3 again만 빼면 한도 안인 날은 지금처럼 again만 빼고 처방 줄 monthOnce는 남긴다', async () => {
    const fits = dayWithMonthOnceOfBytes(LIMIT, 3)
    const big = againOn(fits)
    expect(tableBytes(big)).toBeGreaterThan(LIMIT)
    const row = await sentDay(big)
    expect(row.payload).toEqual(validateDayPayload(fits))
    expect(row.payload).not.toHaveProperty('again')
    expect(monthOnceKeys(row.payload)).toBe(3)
  })

  it('AC-4302.3 크기 안의 날은 처방 줄 monthOnce·monthOnceTo·pickOnce를 모두 그대로 보낸다(표 기준 정확히 한도인 날)', async () => {
    const fits = dayWithMonthOnceOfBytes(LIMIT, 3)
    const row = await sentDay(fits)
    expect(row.payload).toEqual(validateDayPayload(fits))
    expect(monthOnceKeys(row.payload)).toBe(3)
    expect(tableBytes(row.payload)).toBe(LIMIT)
  })

  it('AC-4302.3 monthOnce를 빼도 한도를 넘는 날이 있으면 지금처럼 아무것도 보내지 않고 E-STATS-SAVE-FAILED다', async () => {
    const tooBig = againOn(dayWithMonthOnce(LIMIT + 1, 3))
    expect(tableBytes(withoutMonthOnce(withoutAgain(tooBig)))).toBe(LIMIT + 1)
    const { client, calls } = fakeClient()
    const error = await failure(saveStats(saveInput({ days: [dayPayload('2026-09-29'), tooBig] }), { client }))
    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it('AC-4302.3 데스크 길도 같은 줄이기를 쓴다', async () => {
    const big = dayWithMonthOnceOfBytes(LIMIT + 1, 3)
    const rpc = vi.fn(async () => ({ data: null, error: null }))
    const { client } = fakeClient()
    await saveStats(saveInput({ days: [big], months: [], covered: null }), { client: { ...client, rpc } as unknown as SupabaseLike, desk: true })
    const dayCall = rpc.mock.calls.find((call) => (call as unknown[])[0] === 'desk_upsert_stats_days') as unknown as [string, { p_rows: Stored[] }]
    expect(dayCall[1].p_rows[0].payload).toEqual(validateDayPayload(withoutMonthOnce(big)))
  })
})

// 원장님 몫(rx-once-doctor AC-2302.4): 64KB를 넘으면 처방 줄 onceDoctors → again → 처방 줄 monthOnce·pickOnce.doctors 차례로 뺀다.
// 지금 있는 again보다 새 칸(처방 줄 onceDoctors)을 먼저 버린다. 처방 코드·열쇠·원장님 이름·숫자는 모두 지어낸 값이다(이름에 콤마·콜론 없음)
describe('AC-2302.4 saveStats 하루 줄 크기와 원장님 몫', () => {
  const LIMIT = 65_536
  const PICK_KEY = 't0123456789abcdef'
  const DOCTOR = { name: '김원장', newPatients: 1, once: 1 }
  const pickOnce = (doctors = true) => ({ key: PICK_KEY, newPatients: 1, once: 1, ...(doctors ? { doctors: [{ ...DOCTOR }] } : {}) })
  const againLine = (code: string): DayAgainPayload['rx'][number] => ({ code, starts: 1, back: [1, 1, 1], more: [1, 2, 3] })

  const withoutAgain = (payload: DayPayload): DayPayload => {
    const rest = { ...payload }
    delete rest.again
    return rest
  }
  const withoutOnceDoctors = (payload: DayPayload): DayPayload => ({
    ...payload,
    rx: payload.rx.map((line) => {
      const copy = { ...line }
      delete copy.onceDoctors
      return copy
    }),
  })
  // 처방 줄 monthOnce·onceDoctors와 pickOnce.doctors를 뺀 줄(pickOnce 열쇠·두 수·monthOnceTo는 남김)
  const withoutMonthOnce = (payload: DayPayload): DayPayload => ({
    ...payload,
    rx: payload.rx.map((line) => {
      const copy = { ...line }
      delete copy.monthOnce
      delete copy.onceDoctors
      return copy
    }),
    pickOnce: { key: payload.pickOnce!.key, newPatients: payload.pickOnce!.newPatients, once: payload.pickOnce!.once },
  })
  const count = (payload: unknown, key: 'monthOnce' | 'onceDoctors') => (payload as DayPayload).rx.filter((line) => key in line).length

  // 표 기준 정확히 baseBytes인 날(지어낸 코드 C0000 …, 처방마다 신환 1명, monthOnce 1, monthOnceTo·pickOnce(doctors 있음))에
  // 앞 처방 doctorRows개의 onceDoctors와(again이면) 앞 처방 셋의 again을 더한다. 더한 칸 크기는 처방 줄 수와 상관없다
  function doctorDay(baseBytes: number, doctorRows: number, again: boolean, monthOnce = true): DayPayload {
    const base = sized(baseBytes, 'a', (names) =>
      dayPayload('2026-09-30', {
        rx: names.map((name, i) => ({ ...rxRow(i, name), patients: 1, newPatients: 1, ...(monthOnce ? { monthOnce: 1 } : {}) })),
        monthOnceTo: '2026-09-30',
        pickOnce: pickOnce(monthOnce),
      }),
    )
    const rx = base.rx.map((line, i) => (i < doctorRows ? { ...line, monthOnce: 1, onceDoctors: [{ ...DOCTOR }] } : line))
    const day = { ...base, rx, pickOnce: pickOnce() }
    return again ? { ...day, again: { ready: [true, true, true], rx: rx.slice(0, 3).map((line) => againLine(line.code)) } } : day
  }

  // 모든 칸까지 표 기준 정확히 target바이트인 날
  function doctorDayOfBytes(target: number, doctorRows: number, again: boolean): DayPayload {
    const probe = doctorDay(10_000, doctorRows, again)
    const day = doctorDay(target - (tableBytes(probe) - 10_000), doctorRows, again)
    expect(tableBytes(day)).toBe(target)
    return day
  }

  async function sentDay(day: DayPayload): Promise<DayPayload> {
    const { client, calls } = fakeClient()
    await saveStats(saveInput({ days: [day] }), { client })
    return writesTo(calls, 'stats_days')[0].rows[0].payload as DayPayload
  }

  it('AC-2302.4: 크기 안의 날은 처방 줄 onceDoctors·pickOnce.doctors·again을 모두 그대로 보낸다(표 기준 정확히 한도인 날)', async () => {
    const fits = doctorDayOfBytes(LIMIT, 3, true)
    const sent = await sentDay(fits)
    expect(sent).toEqual(validateDayPayload(fits))
    expect(count(sent, 'onceDoctors')).toBe(3)
    expect(sent.again).toBeDefined()
    expect(sent.pickOnce!.doctors).toEqual([DOCTOR])
    expect(tableBytes(sent)).toBe(LIMIT)
  })

  it('AC-2302.4: 처방 줄 onceDoctors만 빼면 맞는 날은 onceDoctors만 빼고 again·pickOnce.doctors·처방 줄 monthOnce는 남긴다', async () => {
    const big = doctorDayOfBytes(LIMIT + 1, 3, true)
    expect(tableBytes(withoutOnceDoctors(big))).toBeLessThanOrEqual(LIMIT)
    const sent = await sentDay(big)
    expect(sent).toEqual(validateDayPayload(withoutOnceDoctors(big)))
    expect(count(sent, 'onceDoctors')).toBe(0)
    expect(count(sent, 'monthOnce')).toBe(big.rx.length)
    expect(sent.again).toEqual(big.again)
    expect(sent.pickOnce).toEqual(pickOnce())
    expect(validateDayPayload(sent)).toEqual(sent)
    expect(count(big, 'onceDoctors')).toBe(3) // 넣은 값은 고치지 않는다
  })

  it('AC-2302.4: onceDoctors를 빼도 넘고 again까지 빼면 맞는 날은 둘을 빼고 처방 줄 monthOnce·pickOnce.doctors는 남긴다', async () => {
    const big = doctorDay(LIMIT, 3, true) // onceDoctors·again을 빼면 정확히 한도
    expect(tableBytes(withoutOnceDoctors(big))).toBeGreaterThan(LIMIT)
    const sent = await sentDay(big)
    expect(sent).toEqual(validateDayPayload(withoutAgain(withoutOnceDoctors(big))))
    expect(sent).not.toHaveProperty('again')
    expect(count(sent, 'onceDoctors')).toBe(0)
    expect(count(sent, 'monthOnce')).toBe(big.rx.length)
    expect(sent.pickOnce).toEqual(pickOnce())
    expect(tableBytes(sent)).toBe(LIMIT)
    expect(validateDayPayload(sent)).toEqual(sent)
  })

  it('AC-2302.4: again까지 빼도 넘는 날은 처방 줄 monthOnce·pickOnce.doctors도 빼고 pickOnce 열쇠·두 수·monthOnceTo는 남긴다', async () => {
    const big = doctorDay(LIMIT + 1, 3, true)
    expect(tableBytes(withoutAgain(withoutOnceDoctors(big)))).toBe(LIMIT + 1)
    const sent = await sentDay(big)
    expect(sent).toEqual(validateDayPayload(withoutMonthOnce(withoutAgain(big))))
    expect(sent).not.toHaveProperty('again')
    expect(count(sent, 'onceDoctors')).toBe(0)
    expect(count(sent, 'monthOnce')).toBe(0)
    expect(sent.monthOnceTo).toBe('2026-09-30')
    expect(sent.pickOnce).toStrictEqual({ key: PICK_KEY, newPatients: 1, once: 1 })
    expect(validateDayPayload(sent)).toEqual(sent)
    expect(big.pickOnce!.doctors).toEqual([DOCTOR]) // 넣은 값은 고치지 않는다
  })

  it('AC-2302.4: again이 없는 날도 처방 줄 onceDoctors를 먼저 빼고, 그래도 넘으면 처방 줄 monthOnce·pickOnce.doctors를 뺀다', async () => {
    const first = doctorDayOfBytes(LIMIT + 1, 3, false)
    const sentFirst = await sentDay(first)
    expect(sentFirst).toEqual(validateDayPayload(withoutOnceDoctors(first)))
    expect(sentFirst.pickOnce).toEqual(pickOnce())
    const second = doctorDay(LIMIT + 1, 3, false)
    const sentSecond = await sentDay(second)
    expect(sentSecond).toEqual(validateDayPayload(withoutMonthOnce(second)))
    expect(sentSecond.pickOnce).toStrictEqual({ key: PICK_KEY, newPatients: 1, once: 1 })
  })

  it('AC-2302.4: 모두 빼도 한도를 넘는 날이 있으면 지금처럼 아무것도 보내지 않고 E-STATS-SAVE-FAILED다', async () => {
    // 처방 줄 monthOnce 없이 LIMIT + 1바이트인 날에 앞 세 줄 monthOnce·onceDoctors, pickOnce.doctors, again을 더한다
    const tooBig = doctorDay(LIMIT + 1, 3, true, false)
    expect(tableBytes(withoutMonthOnce(withoutAgain(tooBig)))).toBe(LIMIT + 1)
    const { client, calls } = fakeClient()
    const error = await failure(saveStats(saveInput({ days: [dayPayload('2026-09-29'), tooBig] }), { client }))
    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it('AC-2302.4: 데스크 길도 같은 줄이기를 쓴다', async () => {
    const big = doctorDayOfBytes(LIMIT + 1, 3, true)
    const rpc = vi.fn(async () => ({ data: null, error: null }))
    const { client } = fakeClient()
    await saveStats(saveInput({ days: [big], months: [], covered: null }), { client: { ...client, rpc } as unknown as SupabaseLike, desk: true })
    const dayCall = rpc.mock.calls.find((call) => (call as unknown[])[0] === 'desk_upsert_stats_days') as unknown as [string, { p_rows: Stored[] }]
    expect(dayCall[1].p_rows[0].payload).toEqual(validateDayPayload(withoutOnceDoctors(big)))
  })
})

// 진짜 Postgres(PGlite, WASM)에 인증 → 통계 → 달 세 칸 마이그레이션을 그대로 돌려 표의 check 제약이 새 열쇠 줄을 받는지 본다(실제 Supabase에는 붙지 않는다)
describe('AC-8018.4 DB 제약: 새 열쇠가 있는 줄도 옛 줄도 stats_days·stats_months가 받는다(DB 바꿈 없음)', () => {
  const migration = (name: string) => readFileSync(fileURLToPath(new URL(`../../../supabase/migrations/${name}`, import.meta.url)), 'utf-8')
  const SUPABASE_MOCK = `
    create role anon nologin;
    create role authenticated nologin;
    grant usage on schema public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key, email text);
    create function auth.jwt() returns jsonb language sql stable
      as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  `
  const USER = '00000000-0000-4000-8000-00000000000a'

  it(
    'AC-8018.4 운영자가 새 열쇠 줄·옛 줄을 넣고 다시 읽은 payload가 검사를 지나 같은 값이다',
    async () => {
      const db = await PGlite.create()
      try {
        await db.exec(SUPABASE_MOCK)
        for (const name of ['20261028000000_auth.sql', '20261101000200_stats.sql', '20261109000000_stats_month_sections.sql']) await db.exec(migration(name))
        await db.query('insert into auth.users (id, email) values ($1, $2)', [USER, 'fake@fake.test'])
        const [{ id }] = (
          await db.query<{ id: string }>(
            `insert into public.hospitals (owner_id, name, applicant_name, email, status) values ($1, '가짜병원', '가짜신청자', 'fake@fake.test', 'approved') returning id`,
            [USER],
          )
        ).rows
        const days = [sunapDay('2026-09-29'), dayPayload('2026-09-30')]
        const months = [dropoffMonth('2026-09'), monthPayload('2026-10')]
        for (const payload of days) {
          await db.query(`insert into public.stats_days (hospital_id, day, partial, source, payload) values ($1, $2, false, 'bit', $3::jsonb)`, [id, payload.day, JSON.stringify(payload)])
        }
        for (const payload of months) {
          await db.query(`insert into public.stats_months (hospital_id, month, partial, source, payload) values ($1, $2, false, 'bit', $3::jsonb)`, [id, payload.month, JSON.stringify(payload)])
        }
        const storedDays = (await db.query<{ payload: unknown }>('select payload from public.stats_days order by day')).rows.map((row) => validateDayPayload(row.payload))
        const storedMonths = (await db.query<{ payload: unknown }>('select payload from public.stats_months order by month')).rows.map((row) => validateMonthPayload(row.payload))
        expect(storedDays).toEqual(days)
        expect(storedMonths).toEqual(months)
      } finally {
        await db.close()
      }
    },
    30_000,
  )
})

// 데스크 계정 올리기(admin-view REQ-8024 AC-8024.6): saveStats(입력, { desk: true })는 같은 검사·크기 줄이기·묶음 규칙(200줄·1,000,000바이트 이하, AC-8701.2) 뒤
// 표 대신 정의자 함수 셋(desk_upsert_stats_months·desk_upsert_stats_days·desk_add_stats_coverage)을 부른다. 출처는 비트만(DB가 'bit'로 넣는다)
describe('AC-8024.6 saveStats(입력, { desk: true })', () => {
  type RpcCall = { fn: string; args: Record<string, unknown> }

  function deskClient(fail: (call: RpcCall) => 'error' | 'throw' | null = () => null) {
    const rpcs: RpcCall[] = []
    const tables: string[] = []
    const client = {
      from(table: string) {
        tables.push(table)
        throw new Error(`데스크는 표를 바로 쓰지 않는다: ${table}`)
      },
      rpc(fn: string, args: Record<string, unknown>) {
        const call = { fn, args }
        return {
          then(ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) {
            return Promise.resolve()
              .then(() => {
                rpcs.push(call)
                const how = fail(call)
                if (how === 'throw') throw new Error(RAW)
                return how === 'error' ? { data: null, error: { message: RAW } } : { data: null, error: null }
              })
              .then(ok, no)
          },
        }
      },
    }
    return { client: client as unknown as SupabaseLike, rpcs, tables }
  }

  const withoutSource = (rows: Stored[]) =>
    rows.map((row) => {
      const rest = { ...row }
      delete rest.source
      return rest
    })

  it('AC-8024.6 달 → 일 → 덮은 기간 차례로 rpc 셋만 부르고(표 없음) 저장한 줄 수를 준다', async () => {
    const { client, rpcs, tables } = deskClient()
    const result = await saveStats(saveInput(), { client, desk: true })
    expect(rpcs.map((call) => call.fn)).toEqual(['desk_upsert_stats_months', 'desk_upsert_stats_days', 'desk_add_stats_coverage'])
    expect(Object.keys(rpcs[0].args)).toEqual(['p_rows'])
    expect(Object.keys(rpcs[1].args)).toEqual(['p_rows'])
    expect(rpcs[2].args).toEqual({ p_from: '2026-09-01', p_to: '2026-09-30' })
    expect(tables).toEqual([])
    expect(result).toEqual({ saved: 2 })
  })

  it('AC-8024.6 보내는 줄은 원장 upsert 줄에서 source만 뺀 것과 같다(같은 검사·sections 고르기·hospital_id 없음)', async () => {
    const sections = [{ month: '2026-09', partial: false }]
    const input = saveInput({ sections })
    const owner = fakeClient()
    const desk = deskClient()
    await saveStats(input, { client: owner.client })
    await saveStats(input, { client: desk.client, desk: true })
    expect(desk.rpcs[0].args.p_rows).toEqual(withoutSource(writesTo(owner.calls, 'stats_months')[0].rows))
    expect(desk.rpcs[1].args.p_rows).toEqual(withoutSource(writesTo(owner.calls, 'stats_days')[0].rows))
    const [month] = desk.rpcs[0].args.p_rows as Stored[]
    expect(Object.keys(month).sort()).toEqual(['month', 'partial', 'payload', 'sections'])
    expect(month.payload).toEqual(validateMonthPayload(monthPayload('2026-09')))
    expect(JSON.stringify(desk.rpcs)).not.toContain('hospital_id')
  })

  it('AC-8024.6 크기 줄이기도 같다: again을 넣으면 한도를 넘는 날은 again 없이 보낸다', async () => {
    const big = dayPayload('2026-09-30', {
      rx: Array.from({ length: 500 }, (_, i) => ({ ...rxRow(i, 'a'.repeat(30)), patients: 1 })),
    })
    const again = { ready: [true, true, true] as [boolean, boolean, boolean], rx: big.rx.map((line) => ({ code: line.code, starts: 1, back: [1, 1, 1], more: [1, 2, 3] })) }
    const day = { ...big, again } as DayPayload
    expect(tableBytes(day)).toBeGreaterThan(65_536)
    expect(tableBytes(big)).toBeLessThanOrEqual(65_536)
    const owner = fakeClient()
    const desk = deskClient()
    await saveStats(saveInput({ days: [day] }), { client: owner.client })
    await saveStats(saveInput({ days: [day] }), { client: desk.client, desk: true })
    const [sent] = desk.rpcs[1].args.p_rows as Stored[]
    expect(sent.payload).not.toHaveProperty('again')
    expect(desk.rpcs[1].args.p_rows).toEqual(withoutSource(writesTo(owner.calls, 'stats_days')[0].rows))
  })

  it('AC-8024.6 200줄씩 나눠 보낸다(450일 → 날 rpc 셋: 200·200·50)', async () => {
    const days = eachDay({ from: '2025-01-01', to: addDays('2025-01-01', 449) }).map((day) => dayPayload(day))
    const months = Array.from({ length: 15 }, (_, i) => monthPayload(addMonths('2025-01', i)))
    const { client, rpcs } = deskClient()
    const result = await saveStats(saveInput({ days, months, covered: { from: '2025-01-01', to: addDays('2025-01-01', 449) } }), { client, desk: true })
    expect(rpcs.map((call) => [call.fn, (call.args.p_rows as unknown[] | undefined)?.length ?? null])).toEqual([
      ['desk_upsert_stats_months', 15],
      ['desk_upsert_stats_days', 200],
      ['desk_upsert_stats_days', 200],
      ['desk_upsert_stats_days', 50],
      ['desk_add_stats_coverage', null],
    ])
    expect(result).toEqual({ saved: 465 })
  })

  it('AC-8024.6 덮은 기간이 없으면 덮음 rpc를 부르지 않는다', async () => {
    const { client, rpcs } = deskClient()
    await saveStats(saveInput({ covered: null }), { client, desk: true })
    expect(rpcs.map((call) => call.fn)).toEqual(['desk_upsert_stats_months', 'desk_upsert_stats_days'])
  })

  it.each<[string, Record<string, unknown>]>([
    ['파일 출처(데스크는 비트만)', { source: 'file' }],
    ['검사를 못 지나는 날 줄', { days: [{ ...dayPayload('2026-09-30'), schemaVersion: 1 }] }],
    ['표가 받지 않는 기간(800일)', { covered: { from: '2024-01-01', to: addDays('2024-01-01', 800) } }],
  ])('AC-8024.6 %s이면 아무것도 보내지 않고 E-STATS-SAVE-FAILED', async (_name, over) => {
    const { client, rpcs, tables } = deskClient()
    const error = await failure(saveStats(saveInput(over), { client, desk: true }))
    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(rpcs).toEqual([])
    expect(tables).toEqual([])
  })

  it.each(['error', 'throw'] as const)('AC-8024.6 rpc가 %s이면 거기서 멈추고 E-STATS-SAVE-FAILED(서버 글 없음)', async (how) => {
    const { client, rpcs } = deskClient((call) => (call.fn === 'desk_upsert_stats_days' ? how : null))
    const error = await failure(saveStats(saveInput(), { client, desk: true }))
    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(error.message).not.toContain('secret')
    expect(rpcs.map((call) => call.fn)).toEqual(['desk_upsert_stats_months', 'desk_upsert_stats_days'])
  })

  it('AC-8024.6 desk가 없거나 거짓이면 지금 표 길 그대로다', async () => {
    const { client, calls } = fakeClient()
    await saveStats(saveInput(), { client, desk: false })
    expect(calls.map((c) => [c.table, c.op])).toEqual([
      ['stats_months', 'upsert'],
      ['stats_days', 'upsert'],
      ['stats_coverage', 'insert'],
    ])
  })
})

// 의사랑 엑셀 출처(specs/uisarang-upload design.md §9, AC-8808.7): 통계 출처는 셋(bit·file·uisarang)이다.
// 의사랑은 날 줄·덮은 기간만 쓰고 달 줄(stats_months)·세 칸 합계는 쓰지 않는다. 비트·파일 길은 위 시험이 그대로 지나 증명한다
describe('AC-8808.7 통계 출처 uisarang', () => {
  const RANGE = { from: '2026-09-01', to: '2026-09-30' }
  const uisInput = (over: Record<string, unknown> = {}) =>
    saveInput({ months: [], days: [dayPayload('2026-09-29'), dayPayload('2026-09-30')], covered: { from: '2026-09-28', to: '2026-09-30' }, source: 'uisarang', ...over })

  it("AC-8808.7: source 'uisarang' · 달 줄 없음이면 날 줄·덮은 기간을 출처 uisarang으로 보내고 달 표에는 보내지 않는다", async () => {
    const { client, calls } = fakeClient()
    expect(await saveStats(uisInput(), { client })).toEqual({ saved: 2 })
    expect(calls.map((c) => [c.table, c.op])).toEqual([
      ['stats_days', 'upsert'],
      ['stats_coverage', 'insert'],
    ])
    expect(writesTo(calls, 'stats_days')[0].rows.map((row) => [row.day, row.source])).toEqual([
      ['2026-09-29', 'uisarang'],
      ['2026-09-30', 'uisarang'],
    ])
    expect(writesTo(calls, 'stats_coverage')[0].rows).toEqual([{ from_day: '2026-09-28', to_day: '2026-09-30', source: 'uisarang' }])
  })

  it("AC-8808.7: sections가 null·없음이면 그대로 보낸다", async () => {
    const { client } = fakeClient()
    await expect(saveStats(uisInput({ sections: null }), { client })).resolves.toEqual({ saved: 2 })
  })

  it.each<[string, Record<string, unknown>]>([
    ['달 줄이 함께 옴', { months: [monthPayload('2026-09')] }],
    ['덜 덮인 달 줄이 함께 옴', { months: [monthPayload('2026-09', { partial: true })] }],
    ['세 칸 합계가 함께 옴', { sections: [] }],
  ])("AC-8808.7: source 'uisarang'인데 %s → 아무것도 보내지 않고 E-STATS-SAVE-FAILED", async (_name, over) => {
    const { client, calls } = fakeClient()
    const error = await failure(saveStats(uisInput(over), { client }))
    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(calls).toEqual([])
  })

  it("AC-8808.7: 데스크 길은 의사랑 출처를 받지 않는다(비트만)", async () => {
    const rpc = vi.fn()
    const error = await failure(saveStats(uisInput(), { client: { from: vi.fn(), rpc } as unknown as SupabaseLike, desk: true }))
    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(rpc).not.toHaveBeenCalled()
  })

  it("AC-8808.7: readDays는 출처 uisarang 줄을 빼지 않고 latest.source가 'uisarang'일 수 있으며 fromFile은 거짓이다", async () => {
    const stored = {
      stats_days: [
        storedDay('2026-09-01', { source: 'bit', updated_at: '2026-10-01T01:00:00+00:00' }),
        storedDay('2026-09-02', { source: 'uisarang', updated_at: '2026-10-05T01:00:00+00:00' }),
      ],
    }
    const { client } = fakeClient({ stored })
    const { rows, dropped, latest, fromFile } = await readDays(RANGE, { client })
    expect(rows.map((r) => r.day)).toEqual(['2026-09-01', '2026-09-02'])
    expect(dropped).toBe(0)
    expect(latest).toEqual({ at: '2026-10-05T01:00:00+00:00', source: 'uisarang' })
    expect(fromFile).toBe(false)
  })

  it("AC-8808.7: fromFile은 'file' 줄이 있을 때만 참이다(uisarang과 섞여도)", async () => {
    const stored = { stats_days: [storedDay('2026-09-01', { source: 'uisarang' }), storedDay('2026-09-02', { source: 'file' })] }
    const { client } = fakeClient({ stored })
    expect((await readDays(RANGE, { client })).fromFile).toBe(true)
  })

  it('AC-8808.7: readCoverage는 출처 uisarang 덮은 기간도 합쳐 준다', async () => {
    const stored = {
      stats_coverage: [
        { from_day: '2026-09-01', to_day: '2026-09-07', source: 'uisarang', created_at: AT },
        { from_day: '2026-09-08', to_day: '2026-09-10', source: 'bit', created_at: AT },
      ],
    }
    const { client } = fakeClient({ stored })
    expect(await readCoverage(RANGE, { client })).toEqual([{ from: '2026-09-01', to: '2026-09-10' }])
  })

  // stats-tabs: SOURCE_NAME은 상태 한 줄 글 규칙(tabs/statsTabs.ts)으로 옮겨졌다(design 결정)
  it("AC-8808.7: 출처 이름 표(통계 탭 SOURCE_NAME)에 uisarang: '의사랑 엑셀'이 있다", () => {
    const screen = readFileSync(fileURLToPath(new URL('../../components/stats/tabs/statsTabs.ts', import.meta.url)), 'utf8')
    expect(screen).toMatch(/const SOURCE_NAME = \{[^}]*uisarang: '의사랑 엑셀'[^}]*\} as const/)
  })

  it("AC-8808.7: 표 줄 모양 출처 칸(types/db.ts StatsSourceColumn)도 셋이다", () => {
    const db = readFileSync(fileURLToPath(new URL('../../types/db.ts', import.meta.url)), 'utf8')
    expect(db).toContain("export type StatsSourceColumn = 'bit' | 'file' | 'uisarang'")
  })
})

// stats-save-batch REQ-8701: 한 요청 = 200줄 이하이면서 보내는 줄들의 JSON 바이트 합 1,000,000 이하.
// 200줄 묶음 한 번이 3MB를 넘어 Supabase 문장 시간 제한(8초)에 걸렸다(2026-12-02). 바이트는 표가 재는 jsonb 글자(빈칸 있음)가 아니라 보내는 JSON이다
describe('AC-8701 저장 묶음은 200줄 이하이면서 1,000,000바이트 이하', () => {
  const LIMIT = 1_000_000
  const sent = (row: unknown) => utf8Bytes(JSON.stringify(row))
  const sum = (rows: readonly unknown[]) => rows.reduce<number>((total, row) => total + sent(row), 0)
  const daysFrom = (count: number) => eachDay({ from: '2025-01-01', to: addDays('2025-01-01', count - 1) })
  // 날짜 글자 길이가 같아 크기는 그대로다
  const bigDays = (count: number, bytes = 30_000) => {
    const base = dayOfBytes(bytes)
    return daysFrom(count).map((day) => ({ ...base, day }))
  }

  // 묶음마다 1 ~ 200줄, 둘 이상이면 합이 상한 이하. 마지막을 뺀 묶음은 다음 줄을 더하면 200줄이나 상한을 넘는다(앞에서부터 채움)
  function expectFilled(batches: readonly (readonly unknown[])[]) {
    expect(batches.length).toBeGreaterThan(0)
    batches.forEach((batch, i) => {
      expect(batch.length).toBeGreaterThan(0)
      expect(batch.length).toBeLessThanOrEqual(200)
      if (batch.length > 1) expect(sum(batch)).toBeLessThanOrEqual(LIMIT)
      const next = batches[i + 1]
      if (next !== undefined) expect(batch.length === 200 || sum(batch) + sent(next[0]) > LIMIT).toBe(true)
    })
  }

  function rpcClient(fail: (fn: string, nth: number) => boolean = () => false) {
    const rpcs: { fn: string; args: Record<string, unknown> }[] = []
    const client = {
      from(table: string): never {
        throw new Error(`데스크는 표를 바로 쓰지 않는다: ${table}`)
      },
      rpc(fn: string, args: Record<string, unknown>) {
        return {
          then(ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) {
            return Promise.resolve()
              .then(() => {
                rpcs.push({ fn, args })
                const nth = rpcs.filter((call) => call.fn === fn).length
                return fail(fn, nth) ? { data: null, error: { message: RAW } } : { data: null, error: null }
              })
              .then(ok, no)
          },
        }
      },
    }
    return { client: client as unknown as SupabaseLike, rpcs }
  }
  const rowsOf = (rpcs: { fn: string; args: Record<string, unknown> }[], fn: string) =>
    rpcs.filter((call) => call.fn === fn).map((call) => call.args.p_rows as Stored[])

  it('AC-8701.1 큰 날 줄 100개는 1,000,000바이트 이하 묶음 여럿으로 차례대로 나눠 보낸다', async () => {
    const { client, calls } = fakeClient()
    const days = bigDays(100)
    const result = await saveStats(saveInput({ days, months: [] }), { client })

    const batches = writesTo(calls, 'stats_days').map((c) => c.rows)
    expect(batches.length).toBeGreaterThan(1)
    expectFilled(batches)
    expect(batches.flat().map((row) => row.day)).toEqual(days.map((d) => d.day))
    expect(calls.at(-1)?.table).toBe('stats_coverage')
    expect(result).toEqual({ saved: 100 })
  })

  it('AC-8701.1 큰 달 줄(세 칸 합계 포함)도 같은 규칙으로 나눠 보내고, 잴 때 sections도 센다', async () => {
    const { client, calls } = fakeClient()
    const base = monthOfBytes(60_000)
    const months = Array.from({ length: 30 }, (_, i) => ({ ...base, month: addMonths('2020-01', i) }))
    const sections = months.map((m) => sectionsFor(m.month))
    await saveStats(saveInput({ months, days: [], sections }), { client })

    const batches = writesTo(calls, 'stats_months').map((c) => c.rows)
    expect(batches.length).toBeGreaterThan(1)
    expect(batches.flat().every((row) => row.sections !== null)).toBe(true)
    expectFilled(batches)
    expect(batches.flat().map((row) => row.month)).toEqual(months.map((m) => m.month))
  })

  it('AC-8701.1 혼자 1,000,000바이트를 넘는 달 줄(표 한도 안)은 그 줄만 든 묶음이고 앞뒤 줄은 다른 묶음이다', async () => {
    const { client, calls } = fakeClient()
    const big = { ...monthOfBytes(1_048_576, '가'), month: '2026-08' }
    const months = [monthPayload('2026-07'), big, monthPayload('2026-09')]
    await saveStats(saveInput({ months, days: [] }), { client })

    const batches = writesTo(calls, 'stats_months').map((c) => c.rows)
    expect(batches.map((batch) => batch.map((row) => row.month))).toEqual([['2026-07'], ['2026-08'], ['2026-09']])
    expect(sent(batches[1][0])).toBeGreaterThan(LIMIT)
  })

  it('AC-8701.1 작은 줄은 지금처럼 200줄씩이다(450일 → 200·200·50)', async () => {
    const { client, calls } = fakeClient()
    const days = daysFrom(450).map((day) => dayPayload(day))
    await saveStats(saveInput({ days }), { client })
    expect(writesTo(calls, 'stats_days').map((c) => c.rows.length)).toEqual([200, 200, 50])
  })

  it('AC-8701.2 데스크 길도 p_rows마다 같은 규칙이고 줄 차례·개수가 그대로다', async () => {
    const { client, rpcs } = rpcClient()
    const days = bigDays(100)
    await saveStats(saveInput({ days, months: [] }), { client: client as never, desk: true })

    const batches = rowsOf(rpcs, 'desk_upsert_stats_days')
    expect(batches.length).toBeGreaterThan(1)
    expect(batches.flat().every((row) => !('source' in row))).toBe(true)
    expectFilled(batches)
    expect(batches.flat().map((row) => row.day)).toEqual(days.map((d) => d.day))
  })

  it('AC-8701.2 데스크 길은 source 없이 보내는 줄로 잰다(합이 딱 1,000,000이면 한 묶음)', async () => {
    const deskRow = (payload: DayPayload) => ({ day: payload.day, partial: payload.partial, payload: validateDayPayload(payload) })
    const unit = bigDays(1, 28_000)[0]
    const count = Math.floor((LIMIT - 20_000) / sent(deskRow(unit)))
    const list = daysFrom(count + 2)
    const head = list.slice(0, count).map((day) => ({ ...unit, day }))
    const need = LIMIT - sum(head.map(deskRow))
    // 보내는 바이트가 need가 되도록 크기를 맞춘다(처방 줄 수가 바뀌면 몇 번 더 맞춘다)
    let target = need
    let fill = { ...dayOfBytes(target), day: list[count] }
    for (let step = 0; step < 10 && sent(deskRow(fill)) !== need; step += 1) {
      target += need - sent(deskRow(fill))
      fill = { ...dayOfBytes(target), day: list[count] }
    }
    expect(sent(deskRow(fill))).toBe(need)
    const days = [...head, fill, dayPayload(list[count + 1])]

    const { client, rpcs } = rpcClient()
    await saveStats(saveInput({ days, months: [] }), { client: client as never, desk: true })
    const batches = rowsOf(rpcs, 'desk_upsert_stats_days')
    expect(batches.map((batch) => batch.length)).toEqual([count + 1, 1])
    expect(sum(batches[0])).toBe(LIMIT)
  })

  it('AC-8701.3 큰 날 줄 묶음 가운데가 실패하면 뒤 묶음·덮은 기간은 보내지 않고 E-STATS-SAVE-FAILED다', async () => {
    let batches = 0
    const { client, calls } = fakeClient({
      fail: (c) => {
        if (c.table !== 'stats_days') return null
        batches += 1
        return batches === 2 ? 'error' : null
      },
    })
    const error = await failure(saveStats(saveInput({ days: bigDays(100), months: [] }), { client }))

    expect(error.code).toBe('E-STATS-SAVE-FAILED')
    expect(writesTo(calls, 'stats_days')).toHaveLength(2)
    expect(writesTo(calls, 'stats_coverage')).toEqual([])
  })
})

describe('AC-21202.2 readMonthSections (spec stats-deep-who)', () => {
  const RANGE = { from: '2026-01', to: '2026-09' }
  const row = (month: string, over: Stored = {}) => ({ ...storedMonth(month), sections: sectionsFor(month), ...over })

  it('AC-21202.2 달 합계 칸만 그 기간을 달 순으로 읽어 달라고 한다', async () => {
    const { client, calls } = fakeClient()
    expect(await readMonthSections(RANGE, { client })).toEqual([])
    const [call] = readsOf(calls)
    expect(call).toMatchObject({ table: 'stats_months', columns: 'month, partial, source, sections, updated_at' })
    expect(call.filters).toEqual(expect.arrayContaining([['gte', 'month', '2026-01'], ['lte', 'month', '2026-09']]))
    expect(call.orders[0]).toEqual(['month', { ascending: true }])
  })

  it('AC-21202.3 검사에 걸리거나 줄과 맞지 않거나 비트가 아니면 합계만 null이고 달은 남는다', async () => {
    const at = '2026-12-11T01:00:00+00:00'
    const { client } = fakeClient({
      stored: {
        stats_months: [
          row('2026-03', { updated_at: at }),
          row('2026-01', { sections: null }),
          row('2026-02', { sections: { ...sectionsFor('2026-02'), v: 2 } }),
          row('2026-04', { sections: sectionsFor('2026-05') }),
          row('2026-05', { sections: sectionsFor('2026-05', { partial: true }) }),
          row('2026-06', { source: 'file' }),
          row('2026-10'),
        ],
      },
    })
    const got = await readMonthSections(RANGE, { client })
    expect(got.map(({ month, sections }) => [month, sections !== null])).toEqual([['2026-01', false], ['2026-02', false], ['2026-03', true], ['2026-04', false], ['2026-05', false], ['2026-06', false]])
    expect(got[2]).toEqual({ month: '2026-03', savedAt: at, sections: sectionsFor('2026-03') })
  })

  it('AC-21201.3 읽기 실패는 E-STATS-READ-FAILED이고 서버 글이 섞이지 않는다', async () => {
    const { client } = fakeClient({ fail: () => 'error' })
    const error = await failure(readMonthSections(RANGE, { client }))
    expect(error.code).toBe('E-STATS-READ-FAILED')
    expect(String(error.message)).not.toContain('permission')
  })
})
