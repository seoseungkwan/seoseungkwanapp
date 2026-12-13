import { describe, expect, it } from 'vitest'
import { groupKey } from '@/components/stats/treatmentView'
import type { ClinicFacts, ClinicInput, ClinicMember, ConsultTask, DayRow, SunapRow } from '@/types/consulting'
import { BENCH_METRICS, benchmark, benchRange, comparable, ownerBenchmark, sharedCases, sideOf, type Benchmark, type BenchCore, type Side } from './benchmark'
import { makeFacts, makeInput, makeMonth, makeSeries, makeTask } from './fixtures'
import { sumOf } from './period'

const TODAY = '2026-12-13' // 최근 다 찬 석 달 = 9 · 10 · 11월
const staff = (n: number): ClinicMember[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, job: '간호조무사', employment: 'regular', weeklyHours: 40, hiredOn: '2024-01-01', leftOn: null }))
type Size = Partial<DayRow> & { doctors?: number; staff?: number; region?: string; from?: string; facts?: Partial<ClinicFacts>; patch?: Partial<ClinicInput> }

function clinic(id: string, name: string, { doctors = 2, staff: people = 10, region = '부산', from = '2026-09-01', facts = {}, patch = {}, ...day }: Size = {}): ClinicInput {
  const row = { visits: 100, fresh: 10, revenue: 5_000_000, cohort: 10, back7: 4, back14: 5, back30: 6, ...day }
  return makeInput({
    series: makeSeries({ id, from, to: '2026-12-12', day: () => row }),
    clinic: { id, name, own: false, region },
    facts: makeFacts({ id, members: staff(people), ...facts }),
    info: { id, manager: null, openedOn: null, district: null, doctors, beds: null, rooms: null, memo: null },
    today: TODAY,
    ...patch,
  })
}

const NAMES = ['나다정형외과', '라마통증의학과의원', '바사의원', '아자마취통증의학과', '차카정형외과의원', '타파병원']
const MONEY = [4_400_000, 4_800_000, 5_000_000, 5_200_000, 5_600_000]
const mine = () => clinic('me', '가나정형외과', { visits: 90, revenue: 4_000_000 })
const five = () => MONEY.map((revenue, i) => clinic(`c${i}`, NAMES[i], { revenue }))
const ready = (b: ReturnType<typeof benchmark>): Benchmark => {
  if ('why' in b) throw new Error(b.why)
  return b
}
const row = (core: BenchCore, id: string) => {
  const found = core.rows.find((r) => r.id === id)
  if (!found) throw new Error(`${id} 줄이 없어요`)
  return found
}
const side = (input: ClinicInput): Side => {
  const s = sideOf(input)
  if ('why' in s) throw new Error(s.why)
  return s
}

describe('비슷한 의원 찾기', () => {
  it('AC-13216.1: 매출·내원·원장님 수·직원 수·지역·주 진료시간으로 가까운 다섯 곳을 고르고 무엇이 얼마나 비슷한지 준다', () => {
    const huge = clinic('huge', NAMES[5], { visits: 500, revenue: 30_000_000, doctors: 9, staff: 60, region: '서울' })
    const { named, core } = ready(benchmark(mine(), [huge, ...five()]))
    expect(named.peers.map((p) => p.id).sort()).toEqual(['c0', 'c1', 'c2', 'c3', 'c4'])
    expect(core.peers).toBe(5)
    expect(named.peers[0].id).toBe('c0') // 매출이 가장 가깝다
    expect(named.peers[0].alike).toBeGreaterThan(named.peers[4].alike)
    const items = named.peers[0].items
    expect(items.map((i) => i.name)).toEqual(expect.arrayContaining(['한 달 매출', '한 달 내원', '원장님 수', '직원 수', '지역', '주 진료시간']))
    expect(items.find((i) => i.id === 'doctors')).toMatchObject({ mine: '2명', theirs: '2명', level: 'same' })
  })
  it('AC-13216.1: 모르는 항목은 빼고 셈하고 무엇을 몰랐는지 남긴다. 나이 구성은 받았을 때만 쓴다', () => {
    const noStaff = clinic('x', NAMES[5], { staff: 0 })
    const ages = { me: [['30대', 50], ['60대', 50]] as const, x: [['30대', 10], ['60대', 90]] as const }
    const { named } = ready(benchmark(mine(), [noStaff, ...five().slice(0, 4)], { ages }))
    const peer = named.peers.find((p) => p.id === 'x')
    expect(peer?.unknown).toContain('직원 수')
    expect(peer?.items.find((i) => i.id === 'staff')).toBeUndefined()
    expect(peer?.items.find((i) => i.id === 'ages')).toMatchObject({ level: 'far' })
    expect(named.peers.find((p) => p.id === 'c0')?.unknown).toContain('나이 구성')
  })
  it('AC-13216.1: 함께 아는 항목이 네 가지보다 적은 의원은 비슷하다고 하지 않는다', () => {
    const blank = clinic('x', NAMES[5], { staff: 0, doctors: 0, region: '지역 모름', facts: { hoursSaved: false } })
    const { named } = ready(benchmark(mine(), [blank, ...five()]))
    expect(named.peers.map((p) => p.id)).not.toContain('x')
    expect(named.out.find((o) => o.id === 'x')?.why).toMatch(/항목/)
  })
})

describe('지표마다 자리', () => {
  it('AC-13216.2: 이 의원·전체 평균·비슷한 의원 평균·상위 25%·몇 곳 중 몇 번째', () => {
    const far = clinic('far', NAMES[5], { visits: 500, revenue: 10_000_000, doctors: 9, staff: 60, region: '서울' })
    const { core, named } = ready(benchmark(mine(), [...five(), far]))
    const r = row(core, 'revenuePerDay')
    expect(r.mine).toBe(4_000_000)
    expect(r.peer).toEqual({ value: 5_000_000, n: 5 })
    expect(r.all).toEqual({ value: Math.trunc(35_000_000 / 6), n: 6 })
    expect(r.top25).toBe(5_200_000)
    expect([r.rank, r.of]).toEqual([7, 7])
    expect(r.text).toBe('하루 평균 매출 400만 원 — 비슷한 의원 5곳 평균(500만 원)보다 20% 낮아요')
    expect(row(core, 'perVisit').text).toBe('1회 진료비 44,444원 — 비슷한 의원 5곳 평균(50,000원)보다 11.1% 낮아요') // 만 원으로 자르지 않는다
    expect(named.values.revenuePerDay.map((v) => v.name)).toContain(NAMES[0])
    expect(core.range).toEqual({ from: '2026-09-01', to: '2026-11-30' })
    expect(benchRange(TODAY)).toEqual(core.range)
  })
  it('AC-13216.2: 낮을수록 좋은 지표는 낮은 쪽이 앞 차례다', () => {
    const pay = (staffPay: number) => ({ pay: ['2026-09', '2026-10', '2026-11'].map((month) => ({ month, staff: staffPay, employer: null, byJob: {} })) })
    const others = [30, 32, 34, 36].map((m, i) => clinic(`c${i}`, NAMES[i], { facts: pay(m * 1_000_000) }))
    const r = row(ready(benchmark(clinic('me', '가나정형외과', { facts: pay(25_000_000) }), others)).core, 'laborRatio')
    expect([r.rank, r.of, r.verdict]).toEqual([1, 5, 'strong'])
    expect(r.top25).toBeLessThan(r.peer?.value ?? 0)
  })
  it('AC-13216.2: 견줄 의원이 세 곳보다 적으면 평균 대신 까닭을 준다. 내 숫자는 그대로 보인다', () => {
    const { core } = ready(benchmark(mine(), five().slice(0, 2)))
    const r = row(core, 'revenuePerDay')
    expect(r).toMatchObject({ mine: 4_000_000, all: null, peer: null, top25: null, rank: null, verdict: null, gapWon: null })
    expect(r.why).toMatch(/2곳/)
    expect(core.cantCompare.map((c) => c.id)).toContain('revenuePerDay')
  })
  it('AC-13216.2: 내 의원의 석 달이 다 차지 않으면 견주지 않고 까닭을 준다', () => {
    expect(benchmark(clinic('me', '가나정형외과', { from: '2026-10-20' }), five())).toMatchObject({ why: expect.stringMatching(/9월/) })
  })
  it('AC-13216.2: 지표 목록에 하루 평균·비율만 있다(달 합계는 문 연 날 수가 달라 견주지 않는다)', () => {
    for (const id of ['revenue', 'visits', 'fresh', 'back', 'laborCost']) expect(BENCH_METRICS).not.toContain(id)
  })
})

describe('견줄 수 있는지 먼저 살피기', () => {
  const sunap = (block: number): SunapRow => ({ visits: 100, fresh: 10, first90: 0, back: 90, block, pt: 30, rsvFresh: 5, rsvFirst90: 0, blockFresh: 1, blockFirst90: 0, blockBack: 1 })
  const block = (codes: string[]) => ({ groups: [{ id: 'g', name: '블락', codes, sortOrder: 0 }], blockKey: groupKey(codes) })
  it('AC-13216.3: 블락 묶음의 처방 코드가 절반 넘게 겹치지 않으면 견주지 않는다', () => {
    const me = side(clinic('me', '가나', { sunap: sunap(20), facts: block(['LA1', 'LA2', 'LA3']) }))
    const same = side(clinic('a', '나', { sunap: sunap(20), facts: block(['la1', 'LA2', 'LA3', 'LA4']) }))
    const other = side(clinic('b', '다', { sunap: sunap(20), facts: block(['LA1', 'ZZ1', 'ZZ2']) }))
    expect(comparable('blockRate', me, same)).toBeNull()
    expect(comparable('blockRate', me, other)).toMatch(/묶음/)
    expect(comparable('revenuePerDay', me, other)).toBeNull()
  })
  it('AC-13216.3: 의사랑 의원의 재방문율, 회사 부담금이 든 인건비와 안 든 인건비, 참고 금액 매출은 견주지 않는다', () => {
    const me = side(clinic('me', '가나'))
    const uis = side(clinic('a', '나', { cohort: null, back30: null, facts: { emr: 'uisarang' } }))
    expect(comparable('revisit30', me, uis)).toMatch(/의사랑/)
    const pay = (employer: number | null) => ({ pay: ['2026-09', '2026-10', '2026-11'].map((month) => ({ month, staff: 30_000_000, employer, byJob: {} })) })
    expect(comparable('laborRatio', side(clinic('a', '나', { facts: pay(null) })), side(clinic('b', '다', { facts: pay(3_000_000) })))).toMatch(/회사 부담금/)
    expect(comparable('revenuePerDay', me, side(clinic('a', '나', { rough: true })))).toMatch(/참고 금액/)
  })
  it('AC-13216.3: 자료가 든 날 수가 크게 다르거나 표본이 적으면 견주지 않는다', () => {
    const me = side(clinic('me', '가나'))
    const few = clinic('a', '나')
    few.series.days = few.series.days.map((d) => (d.day < '2026-11-10' ? { ...d, fresh: null, back: null } : d))
    expect(comparable('freshPerDay', me, side(few))).toMatch(/날 수/)
    expect(comparable('revisit30', me, side(clinic('b', '다', { cohort: 0, back30: 0 })))).not.toBeNull()
  })
  it('AC-13216.3: 석 달이 다 차지 않은 의원은 통째로 빼고 까닭을 남기며, 못 견준 지표를 따로 모은다', () => {
    const { named, core } = ready(benchmark(mine(), [...five(), clinic('late', NAMES[5], { from: '2026-11-01' })]))
    expect(named.out.find((o) => o.id === 'late')?.why).toMatch(/9월/)
    expect(core.cantCompare.find((c) => c.id === 'laborRatio')?.why).toMatch(/급여/)
    expect(core.cantCompare.map((c) => c.id)).not.toContain('revenuePerDay')
  })
  it('AC-13216.3: 치료별 비율은 처방이 절반 넘게 겹치는 묶음끼리만 견주고 강약을 매기지 않는다', () => {
    const group = (codes: string[], name: string, visits: number) => {
      const groups = [{ id: 'g', name, codes, sortOrder: 0 }]
      const line = { patients: 0, newPatients: 0, visits, returning: 0, prevVisits: null, cohort: 0, back7: 0, back14: 0, back30: 0, once: 0 }
      const months = ['2026-09', '2026-10', '2026-11'].map((m) => makeMonth(m, [], { lines: { [groupKey(codes)]: line } }))
      return { facts: { groups }, patch: { months } }
    }
    const others = [['MX1', 'MX2'], ['MX1', 'MX2'], ['MX1', 'MX2', 'MX3'], ['QQ']].map((codes, i) => clinic(`c${i}`, NAMES[i], group(codes, `도수${i}`, 400)))
    const { core, named } = ready(benchmark(clinic('me', '가나', group(['MX1', 'MX2'], '도수치료', 200)), others))
    const r = row(core, `rx:${groupKey(['MX1', 'MX2'])}`)
    expect(r).toMatchObject({ name: '도수치료 받은 비율', metric: null, better: null, verdict: null, gapWon: null })
    expect(r.all?.n).toBe(3)
    expect(r.mine).toBeGreaterThan(0)
    expect(r.all?.value).toBeCloseTo((r.mine ?? 0) * 2, 6)
    expect(named.skipped[r.id].map((s) => s.id)).toEqual(['c3'])
  })
})

describe('강점 · 약점 · 개선 여지', () => {
  it('AC-13216.4: 비슷한 의원 상위 25%까지의 차이를 한 달 금액으로 어림하고 큰 차례로 준다', () => {
    const me = clinic('me', '가나정형외과', { visits: 90, revenue: 4_000_000, back30: 8 })
    const { core } = ready(benchmark(me, five()))
    const open = sumOf(me.series, core.range, me.facts, TODAY).openDays
    expect(row(core, 'revenuePerDay').gapWon).toBe(Math.trunc((1_200_000 * open) / 3))
    expect(core.weak).toContain('revenuePerDay')
    expect(core.strong).toContain('revisit30')
    expect(core.room[0]).toBe('revenuePerDay')
    expect(core.room).not.toContain('revisit30')
    expect(core.notes.join()).toMatch(/겹쳐/) // 여러 지표의 금액을 더하지 말라는 글
  })
  it('AC-13216.4: 비슷한 의원 평균과 거의 같으면 강점도 약점도 아니다. 재방문에는 금액을 매기지 않는다', () => {
    const { core } = ready(benchmark(clinic('me', '가나정형외과', { revenue: 5_050_000, back30: 4 }), five()))
    expect(row(core, 'revenuePerDay').verdict).toBe('even')
    expect(row(core, 'revisit30')).toMatchObject({ verdict: 'weak', gapWon: null })
  })
})

describe('이름 없이 보이기', () => {
  it('AC-13216.5: 원장님용 글에는 비슷한 의원 몇 곳 평균만 있고 다른 의원 이름 · 번호 · 자리 · 추정 금액이 없다', () => {
    const all = five()
    const { core } = ready(benchmark(mine(), all))
    const owner = ownerBenchmark(core)
    const text = JSON.stringify(owner)
    for (const c of all) for (const word of [c.clinic.name, c.clinic.id]) expect(text).not.toContain(word)
    expect(JSON.stringify(core)).not.toMatch(new RegExp(all.map((c) => c.clinic.name).join('|')))
    expect(owner.basis).toContain('비슷한 의원 5곳 평균')
    expect(owner.rows.find((r) => r.id === 'revenuePerDay')).toEqual({
      id: 'revenuePerDay', name: '하루 평균 매출', mine: '400만 원', peer: '500만 원', verdict: 'weak',
      text: '하루 평균 매출 400만 원 — 비슷한 의원 5곳 평균(500만 원)보다 20% 낮아요',
    })
    expect(text).not.toMatch(/번째|gapWon|rank/)
  })
  it('AC-13216.5: 보기로 정한 성공 과제만, 비슷한 규모의 의원으로, 글 속 의원 이름과 원장님 이름을 지워 보인다', () => {
    const peer = clinic('c0', '라마 통증의학과의원', { facts: { doctors: [{ id: 'd1', name: '홍길동' }] } })
    const far = clinic('far', '타파병원')
    const task = (patch: Partial<ConsultTask>) => makeTask({ clinicId: 'c0', status: 'done', doneOn: '2026-11-01', verdict: 'success', shared: true, category: 'booking', metric: 'noshowRate', ...patch })
    const cases = sharedCases(
      [
        task({ id: 't1', title: '라마의원 홍길동 원장님 예약 하루 전 안내', detail: '부장 메모', owner: '김담당', verdictNote: '홍길동 원장님이 좋아하심' }),
        task({ id: 't2', title: '아직 보기로 안 정함', shared: false }),
        task({ id: 't3', title: '실패한 일', verdict: 'fail' }),
        task({ id: 't4', title: '멀리 있는 의원 일', clinicId: 'far' }),
        task({ id: 't5', title: '라마통증의학과 정 원장님 접수대 안내 바꾸기', verdict: 'partial' }),
      ],
      [peer, far],
      [{ id: 'c0' }],
    )
    expect(cases.map((c) => c.who)).toEqual(['비슷한 규모의 의원', '비슷한 규모의 의원'])
    expect(cases.map((c) => c.verdict)).toEqual(['success', 'partial'])
    const text = JSON.stringify(cases)
    expect(text).not.toMatch(/라마|홍길동|타파|김담당|메모|정 원장|c0|t1/)
    expect(text).toContain('예약 하루 전 안내')
    expect(cases[0].metricName).toBe('안 온 예약')
  })
})
