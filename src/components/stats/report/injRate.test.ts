import { describe, expect, it } from 'vitest'
import type { InjCell, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import { injRates, type InjRateCell, type InjRateGroup } from './injRate'
import { injPaper, type InjPaperContext } from './injWeekText'

// 원장님별 치료율 보기 (spec treat-rate REQ-2563, design.md 'injRate.ts'). 이름·숫자는 모두 시험 안에서 지은 가짜다.
// 2026년 11월: 고른 묶음 block(김하늘 · 박바다) + 함께 볼 묶음 도수(박바다 · 이구름 · 김하늘) · 충격파(최바람 · 이구름)

const c = (days: number, fresh: number, freshInj: number, again: number, againInj: number, amount: number): InjCell => ({
  days,
  fresh,
  freshInj,
  again,
  againInj,
  amount,
})
const doc = (name: string, total: InjCell) => ({ name, weeks: [], total })
const month = (doctors: InjWeekMonth['doctors'], total: InjCell, over: Partial<InjWeekMonth> = {}): InjWeekMonth => ({
  month: '2026-11',
  from: '2026-11-01',
  to: '2026-11-30',
  last: '2026-11-30',
  weeks: [],
  doctors,
  total,
  ...over,
})

const KIM = '김하늘 원장'
const PARK = '박바다 원장'
const LEE = '이구름 원장'
const CHOI = '최바람 원장'

// block: 김하늘 신환 57/84 · 재진 999/1,234, 박바다 신환 0/0(분모 0) · 재진 118/263, 병원 57/84 · 1,117/1,497
const BLOCK = month([doc(KIM, c(20, 84, 57, 1234, 999, 1)), doc(PARK, c(20, 0, 0, 263, 118, 1))], c(22, 84, 57, 1497, 1117, 2))
// 도수: 박바다 8/10 · 0/20, 이구름 1/3 · 30/40, 김하늘 63/84 · 1,036/1,234, 병원 72/97 · 1,066/1,294
const MANUAL = month(
  [doc(PARK, c(20, 10, 8, 20, 0, 1)), doc(LEE, c(20, 3, 1, 40, 30, 1)), doc(KIM, c(20, 84, 63, 1234, 1036, 1))],
  c(22, 97, 72, 1294, 1066, 3),
)
// 충격파: 최바람 1/2 · 3/10, 이구름 0/3 · 10/40, 병원 1/5 · 13/50
const SHOCK = month([doc(CHOI, c(20, 2, 1, 10, 3, 1)), doc(LEE, c(20, 3, 0, 40, 10, 1))], c(22, 5, 1, 50, 13, 2))

const page = (m: InjWeekMonth): InjWeekPage => ({ month: m, previous: null, fates: [], fees: null })
const BASE = page(BLOCK)
const CTX: InjPaperContext = { hospitalName: '샘플정형외과', groupName: 'block', loadedOn: '2026-12-01', note: '' }
const ALL: InjRateGroup[] = [
  { name: 'block', month: BLOCK },
  { name: '도수', month: MANUAL },
  { name: '충격파', month: SHOCK },
]

const cell = (text: string, sub: string): InjRateCell => ({ text, sub })
const DASH: InjRateCell = { text: '–', sub: null }

describe('injRates 머리 띠 (AC-2563.1)', () => {
  it('AC-2563.1: 제목 = {YYYY}년 {M}월 원장님별 치료율 · 꼬리표 넷 = 병원 · 달 범위 · 원장님 n명(병원 전체 뺌) · 묶음 이름들', () => {
    const view = injRates(BASE, ALL, CTX)
    expect(view.band.title).toBe('2026년 11월 원장님별 치료율')
    expect(view.band.chips).toEqual(['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 4명', '묶음: block · 도수 · 충격파'])
    expect(view.band.right).toEqual(['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-01 불러옴'])
  })

  it('AC-2563.1: 고른 묶음만이면 원장님 수 = 그 달 원장님(통합 글 없음) · 묶음 꼬리표 = 그 이름 하나', () => {
    const view = injRates(BASE, [{ name: 'block', month: BLOCK }], CTX)
    expect(view.band.chips).toEqual(['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 2명', '묶음: block'])
  })

  it('AC-2563.1: 달 범위 글 · 오른쪽 두 줄은 1장 머리 띠와 같다(덜 불러온 달 · 저장본)', () => {
    const partial = page(month(BLOCK.doctors, BLOCK.total, { to: '2026-11-14' }))
    const saved: InjPaperContext = { ...CTX, savedAt: '2026-12-02 09:30' }
    const view = injRates(partial, [{ name: 'block', month: partial.month }], saved)
    const first = injPaper(partial, saved).band
    expect(view.band.chips[1]).toBe('2026.11.01 ~ 2026.11.30 (14일까지)')
    expect(view.band.chips[1]).toBe(first.chips[1])
    expect(view.band.right).toEqual(['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-02 09:30 저장'])
    expect(view.band.right).toEqual(first.right)
  })

  it('AC-2563.1: 달 숫자는 앞 0 없이(2027-01 → 2027년 1월)', () => {
    const jan = month(BLOCK.doctors, BLOCK.total, { month: '2027-01', from: '2027-01-01', to: '2027-01-31', last: '2027-01-31' })
    const view = injRates(page(jan), [{ name: 'block', month: jan }], CTX)
    expect(view.band.title).toBe('2027년 1월 원장님별 치료율')
    expect(view.band.chips[1]).toBe('2027.01.01 ~ 2027.01.31')
  })
})

describe('injRates 줄 차례 · 색 (AC-2563.2)', () => {
  it('AC-2563.2: 고른 묶음 달 원장님 차례 → 다른 묶음에만 있는 이름(묶음 차례 · 그 안 차례, 한 번만) → 마지막 굵은 병원 전체', () => {
    const view = injRates(BASE, ALL, CTX)
    expect(view.rows.map((r) => r.name)).toEqual([KIM, PARK, LEE, CHOI, '병원 전체'])
    expect(view.rows.map((r) => r.total)).toEqual([false, false, false, false, true])
  })

  it('AC-2563.2: 색 = 고른 묶음 달 원장님은 1장과 같은 색, 더한 이름은 그다음 색 차례', () => {
    const view = injRates(BASE, ALL, CTX)
    const first = injPaper(BASE, CTX).rooms.map((room) => room.color)
    expect(view.rows.slice(0, 2).map((r) => r.color)).toEqual(first)
    expect(view.rows.slice(0, 4).map((r) => r.color)).toEqual([0, 1, 2, 3])
  })

  it('AC-2563.2: 고른 묶음 달 원장님 차례가 1장 차례를 따른다(다른 묶음 달 차례가 앞서지 않음)', () => {
    // 도수 달은 박바다가 먼저지만 줄은 block 달 차례(김하늘 → 박바다)
    const view = injRates(BASE, [{ name: 'block', month: BLOCK }, { name: '도수', month: MANUAL }], CTX)
    expect(view.rows.map((r) => r.name)).toEqual([KIM, PARK, LEE, '병원 전체'])
    expect(view.band.chips[2]).toBe('원장님 3명')
  })

  it('AC-2563.2: 그 달이 없는 묶음은 이름을 더하지 않는다', () => {
    const view = injRates(BASE, [{ name: 'block', month: BLOCK }, { name: '도수', month: null }, { name: '충격파', month: SHOCK }], CTX)
    expect(view.rows.map((r) => r.name)).toEqual([KIM, PARK, CHOI, LEE, '병원 전체'])
    expect(view.rows.slice(0, 4).map((r) => r.color)).toEqual([0, 1, 2, 3])
  })
})

describe('injRates 칸 (AC-2563.3)', () => {
  it('AC-2563.3: 묶음마다 [신환, 재진] — 글 = 비율, 작은 글 = 분자/분모(천 단위 쉼표), 없거나 분모 0이면 – · 작은 글 없음', () => {
    const view = injRates(BASE, ALL, CTX)
    expect(view.rows).toEqual([
      {
        name: KIM,
        color: 0,
        total: false,
        cells: [cell('67.9%', '57/84'), cell('81.0%', '999/1,234'), cell('75.0%', '63/84'), cell('84.0%', '1,036/1,234'), DASH, DASH],
      },
      {
        name: PARK,
        color: 1,
        total: false,
        cells: [DASH, cell('44.9%', '118/263'), cell('80.0%', '8/10'), cell('0.0%', '0/20'), DASH, DASH],
      },
      {
        name: LEE,
        color: 2,
        total: false,
        cells: [DASH, DASH, cell('33.3%', '1/3'), cell('75.0%', '30/40'), cell('0.0%', '0/3'), cell('25.0%', '10/40')],
      },
      {
        name: CHOI,
        color: 3,
        total: false,
        cells: [DASH, DASH, DASH, DASH, cell('50.0%', '1/2'), cell('30.0%', '3/10')],
      },
      {
        name: '병원 전체',
        color: expect.any(Number),
        total: true,
        cells: [
          cell('67.9%', '57/84'),
          cell('74.6%', '1,117/1,497'),
          cell('74.2%', '72/97'),
          cell('82.4%', '1,066/1,294'),
          cell('20.0%', '1/5'),
          cell('26.0%', '13/50'),
        ],
      },
    ])
  })

  it('AC-2563.3: 그 묶음 달이 없으면 원장님·병원 전체 모두 그 두 칸이 –', () => {
    const view = injRates(BASE, [{ name: 'block', month: BLOCK }, { name: '도수', month: null }], CTX)
    for (const row of view.rows) {
      expect(row.cells).toHaveLength(4)
      expect(row.cells.slice(2)).toEqual([DASH, DASH])
    }
    expect(view.rows.at(-1)?.cells.slice(0, 2)).toEqual([cell('67.9%', '57/84'), cell('74.6%', '1,117/1,497')])
  })

  it('AC-2563.3: 비율 글은 1장 원장님 표 총합 줄 치료율과 같은 꼴', () => {
    const view = injRates(BASE, ALL, CTX)
    const rooms = injPaper(BASE, CTX).rooms
    rooms.forEach((room, k) => {
      const total = room.rows.at(-1)
      if (total?.kind !== 'total') throw new Error('총합 줄 없음')
      expect(view.rows[k]?.cells[0]?.text).toBe(total.cells[4]?.text)
      expect(view.rows[k]?.cells[1]?.text).toBe(total.cells[10]?.text)
    })
  })

  it('AC-2563.3: 칸 수 = 묶음 수 × 2', () => {
    const view = injRates(BASE, ALL, CTX)
    expect(view.rows).toHaveLength(5)
    for (const row of view.rows) expect(row.cells).toHaveLength(6)
  })
})

describe('injRates 글 (AC-2563.4)', () => {
  it('AC-2563.4: 절 제목 · 작은 글 · 묶음 이름 · 표 아래 글(계산 줄 없음)', () => {
    const view = injRates(BASE, ALL, CTX)
    expect(view.title).toBe('원장님별 치료율')
    expect(view.sub).toBe('신환·재진 가운데 그날 그 묶음을 받은 비율')
    expect(view.groups).toEqual(['block', '도수', '충격파'])
    expect(view.note).toBe(
      '신환치료율 = 그 원장님 신환 중 첫날 그 묶음을 받은 비율 · 재진치료율 = 재진 중 그날 그 묶음을 받은 비율. 원장님 = 접수할 때 정한 진료의.',
    )
    expect(view.note).not.toContain('계산')
    expect(view).not.toHaveProperty('foot')
  })
})

describe('injRates 같은 이름 원장님 두 줄 (AC-2563.2 · AC-2563.3, 검토 고침)', () => {
  // 진료의 코드 둘이 이름 하나를 쓰면 그 달 doctors에 같은 이름이 두 줄 있다(1장·신환 따라가기는 이름 하나로 본다)
  const TWIN = month(
    [doc(KIM, c(10, 40, 30, 600, 500, 1)), doc(PARK, c(20, 10, 5, 100, 50, 1)), doc(KIM, c(10, 44, 27, 634, 499, 1))],
    c(22, 94, 62, 1334, 1049, 3),
  )
  const TWIN_MANUAL = month([doc(KIM, c(10, 40, 20, 600, 300, 1)), doc(LEE, c(20, 3, 1, 40, 30, 1)), doc(KIM, c(10, 44, 22, 634, 317, 1))], c(22, 87, 43, 1274, 647, 2))

  it('AC-2563.2: 같은 이름은 한 줄(처음 나온 자리) · 색은 1장과 같은 색 · 더한 이름은 그다음 색 · 원장님 수는 줄 수', () => {
    const view = injRates(page(TWIN), [{ name: 'block', month: TWIN }, { name: '도수', month: TWIN_MANUAL }], CTX)
    expect(view.rows.map((row) => row.name)).toEqual([KIM, PARK, LEE, '병원 전체'])
    expect(view.rows.map((row) => row.color)).toEqual([0, 1, 3, 3])
    expect(view.band.chips[2]).toBe('원장님 3명')
  })

  it('AC-2563.3: 같은 이름 두 줄의 숫자를 더해 비율을 센다(묶음마다)', () => {
    const view = injRates(page(TWIN), [{ name: 'block', month: TWIN }, { name: '도수', month: TWIN_MANUAL }], CTX)
    const kim = view.rows[0]!
    expect(kim.cells).toEqual([cell('67.9%', '57/84'), cell('81.0%', '999/1,234'), cell('50.0%', '42/84'), cell('50.0%', '617/1,234')])
  })
})

// ── doctor-pick: 원장님 한 분만 보기(spec doctor-pick AC-2723.1, design.md §1 'injRate.ts') ──
describe('injRates — 원장님 한 분만 보기(ctx.only)', () => {
  const ONLY: InjPaperContext = { ...CTX, only: PARK }

  it("AC-2723.1: 머리 띠 셋째 꼬리표는 {X}만 보기, 줄은 X 줄(첫째 색 0) 하나와 '병원 전체'(둘째 색 1, 병원 모든 원장님 합 그대로)", () => {
    const full = injRates(BASE, ALL, CTX)
    const view = injRates(BASE, ALL, ONLY)
    expect(view.band).toEqual({ ...full.band, chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '박바다 원장만 보기', '묶음: block · 도수 · 충격파'] })
    expect(view.rows).toEqual([
      { ...full.rows.find((row) => row.name === PARK)!, color: 0 },
      { ...full.rows.at(-1)!, color: 1 },
    ])
    // 박바다: block 신환 0/0 · 재진 118/263, 도수 8/10 · 0/20, 충격파 없음 / 병원 전체: block 57/84 · 1,117/1,497
    expect(view.rows[0]!.cells).toEqual([DASH, cell('44.9%', '118/263'), cell('80.0%', '8/10'), cell('0.0%', '0/20'), DASH, DASH])
    expect(view.rows[1]).toMatchObject({ name: '병원 전체', total: true })
    expect(view.rows[1]!.cells.slice(0, 2)).toEqual([cell('67.9%', '57/84'), cell('74.6%', '1,117/1,497')])
    expect([view.title, view.sub, view.groups, view.note]).toEqual([full.title, full.sub, full.groups, full.note])
  })

  it('AC-2723.1: X가 그 달 첫째 원장님이어도 X 줄 색 0 · 병원 전체 색 1, 다른 묶음에만 있는 원장님 줄은 없다', () => {
    const view = injRates(BASE, ALL, { ...CTX, only: KIM })
    expect(view.rows.map((row) => [row.name, row.color, row.total])).toEqual([
      [KIM, 0, false],
      ['병원 전체', 1, true],
    ])
    expect(view.band.chips[2]).toBe('김하늘 원장만 보기')
  })

  it('AC-2723.1: 진료의 코드 둘이 이름 하나를 쓰면(같은 이름 줄 둘) X 줄 하나에 두 줄을 더한다', () => {
    const twice = page(month([doc(KIM, c(10, 40, 30, 600, 500, 1)), doc(PARK, c(20, 10, 5, 100, 50, 1)), doc(KIM, c(10, 44, 27, 634, 499, 1))], c(22, 94, 62, 1334, 1049, 3)))
    const view = injRates(twice, [{ name: 'block', month: twice.month }], { ...CTX, only: KIM })
    expect(view.rows).toEqual([
      { name: KIM, color: 0, total: false, cells: [cell('67.9%', '57/84'), cell('81.0%', '999/1,234')] },
      { name: '병원 전체', color: 1, total: true, cells: [cell('66.0%', '62/94'), cell('78.6%', '1,049/1,334')] },
    ])
  })
})

// ── doctor-skip: 원장님 한 분 빼고 보기(spec doctor-skip AC-2732.2 · AC-2732.3, design.md §1 'injRate.ts · injCohort.ts') ──
describe('injRates — 원장님 한 분 빼고 보기(ctx.skip)', () => {
  const full = () => injRates(BASE, ALL, CTX)
  const byName = (name: string) => full().rows.find((row) => row.name === name)!

  it("AC-2732.2: 머리 띠 셋째 꼬리표는 {X} 빼고 보기, 줄은 X 아닌 원장님 줄(차례 그대로, 색 = 나머지 차례 0부터)과 '병원 전체'(숫자 그대로, 색 = 나머지 줄 수)", () => {
    const view = injRates(BASE, ALL, { ...CTX, skip: [KIM] })
    expect(view.band).toEqual({ ...full().band, chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '김하늘 원장 빼고 보기', '묶음: block · 도수 · 충격파'] })
    expect(view.rows).toEqual([
      { ...byName(PARK), color: 0 },
      { ...byName(LEE), color: 1 },
      { ...byName(CHOI), color: 2 },
      { ...full().rows.at(-1)!, color: 3 },
    ])
    expect([view.title, view.sub, view.groups, view.note]).toEqual([full().title, full().sub, full().groups, full().note])
  })

  it('AC-2732.2: 고른 묶음 달 둘째 원장님을 빼면 첫째 색 0, 다른 묶음에만 있는 이름은 나머지 달 원장님 수부터 색', () => {
    const view = injRates(BASE, ALL, { ...CTX, skip: [PARK] })
    expect(view.rows.map((row) => [row.name, row.color, row.total])).toEqual([
      [KIM, 0, false],
      [LEE, 1, false],
      [CHOI, 2, false],
      ['병원 전체', 3, true],
    ])
    expect(view.rows.map((row) => row.cells)).toEqual([byName(KIM).cells, byName(LEE).cells, byName(CHOI).cells, full().rows.at(-1)!.cells])
  })

  it('AC-2732.2: 고른 묶음 달에는 없고 다른 묶음에만 있는 원장님을 빼도 그 줄은 없다(앞 줄 색은 그대로)', () => {
    const view = injRates(BASE, ALL, { ...CTX, skip: [LEE] })
    expect(view.rows.map((row) => [row.name, row.color])).toEqual([
      [KIM, 0],
      [PARK, 1],
      [CHOI, 2],
      ['병원 전체', 3],
    ])
    expect(view.band.chips[2]).toBe('이구름 원장 빼고 보기')
  })

  it('AC-2732.3: 어느 묶음에도 X가 없으면 줄 · 숫자 · 색은 전체 보기 그대로이고 셋째 꼬리표만 {X} 빼고 보기', () => {
    const view = injRates(BASE, ALL, { ...CTX, skip: ['정없음 원장'] })
    expect(view).toEqual({ ...full(), band: { ...full().band, chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '정없음 원장 빼고 보기', '묶음: block · 도수 · 충격파'] } })
  })

  it("AC-2732.2: 진료의 코드 둘이 이름 하나를 쓰면(같은 이름 줄 둘) X 두 줄 모두 빠지고 '병원 전체'는 병원 칸 그대로", () => {
    const twice = page(month([doc(KIM, c(10, 40, 30, 600, 500, 1)), doc(PARK, c(20, 10, 5, 100, 50, 1)), doc(KIM, c(10, 44, 27, 634, 499, 1))], c(22, 94, 62, 1334, 1049, 3)))
    const view = injRates(twice, [{ name: 'block', month: twice.month }], { ...CTX, skip: [KIM] })
    expect(view.rows).toEqual([
      { name: PARK, color: 0, total: false, cells: [cell('50.0%', '5/10'), cell('50.0%', '50/100')] },
      { name: '병원 전체', color: 1, total: true, cells: [cell('66.0%', '62/94'), cell('78.6%', '1,049/1,334')] },
    ])
  })
})

// ── doctor-check: 뺀 이름 여럿(spec doctor-check AC-2742.4, design.md §1 'injRate.ts · injCohort.ts') ──
describe('injRates — 뺀 이름 여럿(ctx.skip)', () => {
  const full = () => injRates(BASE, ALL, CTX)
  const byName = (name: string) => full().rows.find((row) => row.name === name)!

  it("AC-2742.4: 뺀 이름 둘이면 셋째 꼬리표 '{뺀 이름들} 빼고 보기', 줄은 둘 다 뺀 원장님 줄(색 = 남은 차례 — 다른 묶음에만 있는 이름도 뺀다)과 '병원 전체'(숫자 그대로, 색 = 남은 줄 수)", () => {
    const view = injRates(BASE, ALL, { ...CTX, skip: [KIM, LEE] })
    expect(view.band).toEqual({ ...full().band, chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '김하늘 원장 · 이구름 원장 빼고 보기', '묶음: block · 도수 · 충격파'] })
    expect(view.rows).toEqual([
      { ...byName(PARK), color: 0 },
      { ...byName(CHOI), color: 1 },
      { ...full().rows.at(-1)!, color: 2 },
    ])
    expect([view.title, view.sub, view.groups, view.note]).toEqual([full().title, full().sub, full().groups, full().note])
  })

  it('AC-2742.4: 고른 묶음 달 둘째 원장님과 다른 묶음에만 있는 원장님을 빼면 남은 줄 색은 0부터 차례로', () => {
    const view = injRates(BASE, ALL, { ...CTX, skip: [PARK, CHOI] })
    expect(view.rows.map((row) => [row.name, row.color, row.total])).toEqual([
      [KIM, 0, false],
      [LEE, 1, false],
      ['병원 전체', 2, true],
    ])
    expect(view.rows.map((row) => row.cells)).toEqual([byName(KIM).cells, byName(LEE).cells, full().rows.at(-1)!.cells])
  })

  it("AC-2742.4: 어느 묶음에도 뺀 이름이 없으면 줄 · 숫자 · 색은 전체 보기 그대로이고 셋째 꼬리표만 '{뺀 이름들} 빼고 보기'", () => {
    const view = injRates(BASE, ALL, { ...CTX, skip: ['정없음 원장', '한없음 원장'] })
    expect(view).toEqual({ ...full(), band: { ...full().band, chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '정없음 원장 · 한없음 원장 빼고 보기', '묶음: block · 도수 · 충격파'] } })
  })
})
