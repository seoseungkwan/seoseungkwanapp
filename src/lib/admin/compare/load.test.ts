import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMPARE_KINDS, loadHospital, type CompareKind, type CompareRead } from './load'

// 의원 비교 옛 세 표(의원 순위 · 월급 · 매출) 불러오기(spec admin-view REQ-8014, compare-all REQ-12516 AC-12516.4).
// 의원 하나 = admin_rows 열 종류 + admin_uis_rows 두 종류(spec uisarang-upload REQ-8813). read는 readAdminRows 모양의 가짜이고 줄은 지어낸 jsonb다

const H = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'

// 세 표가 쓰는 종류 열둘(compare-all design.md §13)
const KINDS: CompareKind[] = [
  'stats_days',
  'stats_months',
  'stats_rx_groups',
  'stats_goals',
  'sales_days',
  'sunap_days',
  'calendar_counts',
  'staff_members',
  'staff_pay',
  'staff_settings',
  'uis_periods',
  'clinic_emr',
]

type Call = { kind: CompareKind; ids: readonly string[]; from: string; to: string }

function fakeRead(rows: Partial<Record<CompareKind, { hospitalId: string; row: Record<string, unknown> }[]>> = {}) {
  const calls: Call[] = []
  const read: CompareRead = async (kind, ids, from, to) => {
    calls.push({ kind, ids, from, to })
    return rows[kind] ?? []
  }
  return { read, calls }
}

describe('AC-8014.1·AC-8014.2·AC-12516.4 불러오기: 종류 열둘 · 고른 달', () => {
  it('AC-12516.4: 종류는 세 표가 쓰는 열둘뿐이다 — 옛 나란히 보기만 쓰던 여덟(휴일 날 합계 · 덮음 · 코드 매출 둘 · 설정 셋 · 종일 일정)은 읽지 않는다', () => {
    expect([...COMPARE_KINDS]).toEqual(KINDS)
  })

  it('AC-8014.1·AC-8014.2·AC-12516.4: loadHospital은 종류마다 한 번씩 그 의원 하나만, 고른 달 1일 ~ 말일로 읽는다(해가 바뀌는 달 · 윤년 2월도)', async () => {
    for (const [month, from, to] of [
      ['2026-10', '2026-10-01', '2026-10-31'],
      ['2026-01', '2026-01-01', '2026-01-31'],
      ['2028-02', '2028-02-01', '2028-02-29'],
    ] as const) {
      const { read, calls } = fakeRead()
      await loadHospital(read, H, month)
      expect(calls.map((c) => c.kind).sort(), month).toEqual([...KINDS].sort())
      for (const call of calls) expect(call, month).toEqual({ kind: call.kind, ids: [H], from, to })
    }
  })

  it('AC-8014.1·AC-8014.2: 줄은 종류별로 jsonb 그대로 묶고 다른 의원 줄은 버리며, 줄이 없는 종류는 빈 목록이다', async () => {
    const day1 = { day: '2026-10-01', visits: 120, new_patients: 8, total: 4_000_000, rough_total: null }
    const day2 = { day: '2026-10-02', visits: 98, new_patients: 5, total: null, rough_total: 2_500_000 }
    const pay = { month: '2026-10-01', staff_id: 's-1', amounts: { base: 2_500_000 }, incentives: [], adjust: 0 }
    const { read } = fakeRead({
      sales_days: [
        { hospitalId: H, row: day1 },
        { hospitalId: OTHER, row: { day: '2026-10-01', visits: 1 } },
        { hospitalId: H, row: day2 },
      ],
      staff_pay: [{ hospitalId: H, row: pay }],
    })
    const raw = await loadHospital(read, H, '2026-10')
    expect(Object.keys(raw).sort()).toEqual([...KINDS].sort())
    expect(raw.sales_days).toEqual([day1, day2])
    expect(raw.sales_days[0]).toBe(day1) // 고치지 않고 그대로
    expect(raw.staff_pay).toEqual([pay])
    expect(raw.stats_days).toEqual([])
    expect(raw.staff_members).toEqual([])
  })

  it('AC-8014.1·AC-8014.2: 읽기 하나가 실패하면 그 오류로 실패한다', async () => {
    const boom = new Error('읽기 실패(가짜)')
    const read: CompareRead = async (kind) => {
      if (kind === 'staff_pay') throw boom
      return []
    }
    await expect(loadHospital(read, H, '2026-10')).rejects.toBe(boom)
  })
})

// readAdminRows가 함수 없음(PGRST202·42883)에 다는 표시와 같은 모양의 가짜 오류
const missingError = () => Object.assign(new Error('함수 없음(가짜)'), { missing: true })

describe('AC-8813.7 admin_uis_rows 함수가 DB에 없을 때 — 새 두 종류만 빈 목록', () => {
  it('AC-8813.7: uis_periods·clinic_emr 읽기가 함수 없음이면 그 둘만 빈 목록이고 나머지 열은 읽은 그대로 — 의원 읽기가 실패하지 않는다', async () => {
    const day = { day: '2026-10-01', visits: 120, new_patients: 8, total: 4_000_000, rough_total: null }
    const calls: CompareKind[] = []
    const read: CompareRead = async (kind) => {
      calls.push(kind)
      if (kind === 'uis_periods' || kind === 'clinic_emr') throw missingError()
      return kind === 'sales_days' ? [{ hospitalId: H, row: day }] : []
    }
    const raw = await loadHospital(read, H, '2026-10')
    expect(raw.uis_periods).toEqual([])
    expect(raw.clinic_emr).toEqual([])
    expect(raw.sales_days).toEqual([day])
    expect(Object.keys(raw).sort()).toEqual([...KINDS].sort())
    expect(calls.sort()).toEqual([...KINDS].sort()) // 저절로 다시 읽지 않는다
  })

  it('AC-8813.7: 함수가 있으면 새 두 종류도 그 의원 줄만 jsonb 그대로 묶는다', async () => {
    const emr = { emr: 'uisarang' }
    const rx = { kind: 'rx', from_day: '2026-10-01', to_day: '2026-10-31', payload: { v: 1, rows: [], total: null } }
    const { read, calls } = fakeRead({
      clinic_emr: [{ hospitalId: H, row: emr }, { hospitalId: OTHER, row: { emr: 'bit' } }],
      uis_periods: [{ hospitalId: OTHER, row: { ...rx } }, { hospitalId: H, row: rx }],
    })
    const raw = await loadHospital(read, H, '2026-10')
    expect(raw.clinic_emr).toEqual([emr])
    expect(raw.uis_periods).toEqual([rx])
    const uisCalls = calls.filter((call) => call.kind === 'uis_periods' || call.kind === 'clinic_emr')
    expect(uisCalls).toEqual(
      expect.arrayContaining([
        { kind: 'uis_periods', ids: [H], from: '2026-10-01', to: '2026-10-31' },
        { kind: 'clinic_emr', ids: [H], from: '2026-10-01', to: '2026-10-31' },
      ]),
    )
  })

  it.each(['uis_periods', 'clinic_emr'] as const)('AC-8813.7: %s의 그 밖 오류(함수 없음 아님)는 지금처럼 의원 읽기 실패다', async (failing) => {
    const boom = new Error('권한 없음(가짜)')
    const read: CompareRead = async (kind) => {
      if (kind === failing) throw boom
      return []
    }
    await expect(loadHospital(read, H, '2026-10')).rejects.toBe(boom)
  })

  it('AC-8813.7: missing이 참이 아닌 표시(거짓·글)는 함수 없음으로 보지 않는다', async () => {
    for (const missing of [false, 'true', 1]) {
      const boom = Object.assign(new Error('가짜'), { missing })
      const read: CompareRead = async (kind) => {
        if (kind === 'uis_periods') throw boom
        return []
      }
      await expect(loadHospital(read, H, '2026-10')).rejects.toBe(boom)
    }
  })

  it.each(['stats_days', 'sales_days', 'staff_settings'] as const)('AC-8813.7: admin_rows 종류(%s)의 함수 없음은 받아 주지 않고 지금처럼 실패다', async (failing) => {
    const boom = missingError()
    const read: CompareRead = async (kind) => {
      if (kind === failing) throw boom
      return []
    }
    await expect(loadHospital(read, H, '2026-10')).rejects.toBe(boom)
  })
})

describe('AC-12516.4 옛 나란히 보기를 지움', () => {
  const SRC = join(process.cwd(), 'src')
  const OLD = ['CompareStats', 'CompareCells', 'statsInput', 'ComparePickers']

  it('AC-12516.4: 옛 나란히 보기 · 옛 고르기 파일 넷과 그 시험이 없다', () => {
    const folder = join(SRC, 'components/admin/compare')
    for (const name of OLD) for (const end of ['.tsx', '.ts', '.test.tsx', '.test.ts']) expect(existsSync(join(folder, name + end)), name + end).toBe(false)
  })

  it('AC-12516.4: 그 넷을 부르는 파일이 src 어디에도 없다', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name))
    expect(files.length).toBeGreaterThan(500)
    const uses = new RegExp(`['"][^'"]*/(?:${OLD.join('|')})['"]`)
    expect(files.filter((name) => uses.test(readFileSync(join(SRC, name), 'utf8')))).toEqual([])
  }, 60_000) // src 전체를 읽어 PC가 바쁘면 5초를 넘는다
})
