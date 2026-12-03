import { describe, expect, it } from 'vitest'
import type { InjCell, InjFate, InjFee, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import { INJ_BADGE, INJ_KPI_LEAD, INJ_THIN, injPaper, lineText, savedClock, savedMonths, savedStamp, type InjRow, type InjTd } from './injWeekText'

// 주차별 주사치료 현황 종이 글자 (spec inj-week REQ-8403 AC-8403.1~AC-8403.8 · REQ-8405 AC-8405.1~AC-8405.4, design.md §5). 이름·숫자는 모두 시험 안에서 지은 가짜다.
// 2026년 11월: 1일이 일요일 → 주차 11/1~7 · 8~14 · 15~21 · 22~28 · 29~30

const c = (days: number, fresh: number, freshInj: number, again: number, againInj: number, amount: number): InjCell => ({ days, fresh, freshInj, again, againInj, amount })

const NOV_WEEKS = [
  { from: '2026-11-01', to: '2026-11-07', loaded: true },
  { from: '2026-11-08', to: '2026-11-14', loaded: true },
  { from: '2026-11-15', to: '2026-11-21', loaded: true },
  { from: '2026-11-22', to: '2026-11-28', loaded: true },
  { from: '2026-11-29', to: '2026-11-30', loaded: true },
]

// 김하늘: 2주차 신환 8(흐림) · 4주차 재진 9(흐림) · 5주차 신환 0(분모 0)
const KIM = {
  name: '김하늘 원장',
  weeks: [
    c(5, 12, 9, 200, 160, 10_000_000),
    c(6, 8, 8, 240, 180, 12_000_000),
    c(6, 15, 12, 240, 180, 12_345_679),
    c(6, 10, 7, 9, 3, 5_000_000),
    c(2, 0, 0, 60, 30, 3_000_000),
  ],
  total: c(25, 45, 36, 749, 553, 42_345_679),
}
const PARK = {
  name: '박바다 원장',
  weeks: [c(5, 3, 2, 20, 10, 2_000_000), c(6, 4, 3, 30, 15, 3_000_000), c(6, 5, 4, 40, 30, 4_000_000), c(6, 6, 5, 50, 40, 5_000_000), c(2, 2, 1, 10, 5, 1_000_000)],
  total: c(25, 20, 15, 150, 100, 15_000_000),
}
const NOV: InjWeekMonth = {
  month: '2026-11',
  from: '2026-11-01',
  to: '2026-11-30',
  last: '2026-11-30',
  weeks: NOV_WEEKS,
  doctors: [KIM, PARK],
  total: c(26, 65, 51, 899, 653, 57_345_679),
}
// 앞 달: 줄 차례가 박바다 → 김하늘(순번이 아니라 같은 이름으로 견주는지 본다)
const OCT: InjWeekMonth = {
  month: '2026-10',
  from: '2026-10-01',
  to: '2026-10-31',
  last: '2026-10-31',
  weeks: [],
  doctors: [
    { name: '박바다 원장', weeks: [], total: c(25, 20, 16, 150, 105, 10_000_000) },
    { name: '김하늘 원장', weeks: [], total: c(25, 40, 28, 750, 525, 40_000_000) },
  ],
  total: c(30, 60, 45, 900, 630, 50_000_000),
}
// 2장 신환 행방: 김하늘 23/40 = 57.5 → 58% · 3/40 = 7.5 → 8%(글 있음) · 14/40 = 35%, 박바다 다른 원장님 1/20 = 5%(글 없음)
const FATES: InjFate[] = [
  { name: '김하늘 원장', cohort: 40, same: 23, other: 3, none: 14, waiting: 5 },
  { name: '박바다 원장', cohort: 20, same: 5, other: 1, none: 14, waiting: 0 },
]
// 2장 주사한 날 vs 안 한 날: 평균 80,000 · 45,002(45,002.5 버림) · 60,000 · 65,000 → 가장 큰 평균 80,000
const FEES: InjFee[] = [
  { name: '김하늘 원장', inj: { n: 500, amount: 40_000_000 }, plain: { n: 200, amount: 9_000_500 } },
  { name: '박바다 원장', inj: { n: 100, amount: 6_000_000 }, plain: { n: 50, amount: 3_250_000 } },
]
const page = (month: InjWeekMonth, previous: InjWeekMonth | null, more: Partial<Pick<InjWeekPage, 'fates' | 'fees'>> = {}): InjWeekPage => ({ month, previous, fates: FATES, fees: FEES, ...more })
const PAGE = page(NOV, OCT)
const CTX = { hospitalName: '샘플정형외과', groupName: '주사', loadedOn: '2026-12-03', note: '' }

// 11월 14일까지만 불러옴: 3~5주차는 불러오지 않음
const PARTIAL: InjWeekMonth = {
  ...NOV,
  to: '2026-11-14',
  weeks: NOV_WEEKS.map((w, k) => ({ ...w, loaded: k < 2 })),
  doctors: [KIM, PARK].map((d) => ({ ...d, weeks: d.weeks.map((w, k) => (k < 2 ? w : null)) })),
}
const ONE: InjWeekMonth = { ...NOV, doctors: [KIM], total: KIM.total }

const tdText = (td: InjTd) => `${td.lead ?? ''}${td.text}`
const rowTexts = (row: InjRow) => (row.kind === 'wait' ? [row.label, row.text] : row.cells.map(tdText))

describe('injPaper — 1장 주차별 현황', () => {
  it('AC-8403.1: 머리 띠 — 제목 · 꼬리표 넷(병원 · 달 범위 · 원장님 N명 통합 · 주사 묶음) · 오른쪽 MONTHLY REPORT 두 줄 · 쪽 번호 1 / 2', () => {
    const view = injPaper(PAGE, CTX)
    expect(INJ_BADGE).toBe('MONTHLY REPORT')
    expect(view.band).toEqual({
      title: '2026년 11월 주차별 주사치료 현황',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 2명 통합', '주사 묶음: 주사'],
      right: ['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-03 불러옴'],
    })
    expect(view.no).toBe('1 / 2')
    expect(view).not.toHaveProperty('title')
    expect(view).not.toHaveProperty('sub')
  })

  it('AC-8403.1: 말일까지 못 불러온 달은 (N일까지), 원장님 한 분이면 통합이 없다', () => {
    expect(injPaper(page(PARTIAL, OCT), CTX).band.chips).toEqual(['샘플정형외과', '2026.11.01 ~ 2026.11.30 (14일까지)', '원장님 2명 통합', '주사 묶음: 주사'])
    expect(injPaper(page(ONE, null), { ...CTX, groupName: '신경차단' }).band.chips).toEqual(['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 1명', '주사 묶음: 신경차단'])
    const sep = injPaper(page({ ...NOV, month: '2026-09', from: '2026-09-01', to: '2026-09-30', last: '2026-09-30' }, null), CTX)
    expect(sep.band.title).toBe('2026년 9월 주차별 주사치료 현황')
    expect(sep.band.chips[1]).toBe('2026.09.01 ~ 2026.09.30')
  })

  it('AC-8403.2: 요약 칸 여섯 — 이름 · 값 · 전월 대비 꼬리표(주사율도 괄호 없음, 방향)', () => {
    const view = injPaper(PAGE, CTX)
    expect(INJ_KPI_LEAD).toBe('전월 대비 ')
    expect(view.kpis).toEqual([
      { label: '병원 신환주사율', value: '78.5%', delta: { text: '▲ 3.5%p', dir: 'up' } },
      { label: '병원 재진주사율', value: '72.6%', delta: { text: '▲ 2.6%p', dir: 'up' } },
      { label: '하루 재진', value: '34.6건', delta: { text: '▲ 4.6건', dir: 'up' } },
      { label: '일평균 진료비', value: '2,205,603원', delta: { text: '▲ 32.3%', dir: 'up' } },
      { label: '1회 진료비', value: '59,487원', delta: { text: '▲ 14.2%', dir: 'up' } },
      { label: '병원 총 진료비', value: '57,345,679원', delta: { text: '▲ 14.7%', dir: 'up' } },
    ])
  })

  it('AC-8403.2: 앞 달이 없으면 대비는 모두 –, 줄어든 것은 ▼, 차이 0.0이면 ＝ 0.0%p(괄호 없음)', () => {
    const none = injPaper(page(NOV, null), CTX)
    expect(none.kpis.map((k) => k.delta)).toEqual(Array.from({ length: 6 }, () => ({ text: '–', dir: null })))
    const bigger: InjWeekMonth = { ...OCT, total: c(20, 50, 45, 1000, 900, 80_000_000) }
    expect(injPaper(page(NOV, bigger), CTX).kpis.map((k) => k.delta)).toEqual([
      { text: '▼ 11.5%p', dir: 'down' },
      { text: '▼ 17.4%p', dir: 'down' },
      { text: '▼ 15.4건', dir: 'down' },
      { text: '▼ 44.9%', dir: 'down' },
      { text: '▼ 21.9%', dir: 'down' },
      { text: '▼ 28.3%', dir: 'down' },
    ])
    const same: InjWeekMonth = { ...OCT, total: c(30, 65, 51, 899, 653, 50_000_000) }
    const [fresh, again] = injPaper(page(NOV, same), CTX).kpis
    expect(fresh.delta).toEqual({ text: '＝ 0.0%p', dir: 'same' })
    expect(again.delta).toEqual({ text: '＝ 0.0%p', dir: 'same' })
  })

  it('AC-8403.2: 나눌 수가 0이면 그 값과 대비는 –', () => {
    const empty: InjWeekMonth = { ...NOV, doctors: [], total: c(0, 0, 0, 0, 0, 0) }
    const view = injPaper(page(empty, OCT, { fates: [], fees: [] }), CTX)
    expect(view.kpis.map((k) => [k.value, k.delta.text])).toEqual([
      ['–', '–'],
      ['–', '–'],
      ['–', '–'],
      ['–', '–'],
      ['–', '–'],
      ['0원', '▼ 100.0%'],
    ])
    // 앞 달 분모가 0이어도 –
    const prevZero: InjWeekMonth = { ...OCT, total: c(0, 0, 0, 0, 0, 0) }
    expect(injPaper(page(NOV, prevZero), CTX).kpis.map((k) => k.delta.text)).toEqual(['–', '–', '–', '–', '–', '–'])
  })

  it('AC-8403.2: 끝까지 못 불러온 달의 총 진료비는 견주지 않는다', () => {
    const view = injPaper(page(PARTIAL, OCT), CTX)
    expect(view.kpis[5]).toEqual({ label: '병원 총 진료비', value: '57,345,679원', delta: { text: '– (14일까지라 견주지 않아요)', dir: null } })
    expect(view.kpis[0].delta).toEqual({ text: '▲ 3.5%p', dir: 'up' })
  })

  it('AC-8403.3: 원장님 머리 — 색(줄 차례) · 이름 · · M월 글 · 오른쪽 두 값 · 표 머리', () => {
    const [kim, park] = injPaper(PAGE, CTX).rooms
    expect(kim.name).toBe('김하늘 원장')
    expect(kim.color).toBe(0)
    expect(park.color).toBe(1)
    expect(kim.title).toBe('김하늘 원장 · 11월 주차별 주사치료 현황')
    expect(kim.sub).toBe('· 11월 주차별 주사치료 현황')
    expect(kim.stats).toEqual([
      { label: '하루 재진', value: '30.0건' },
      { label: '1회 진료비', value: '53,332원' },
    ])
    expect(park.stats).toEqual([
      { label: '하루 재진', value: '6.0건' },
      { label: '1회 진료비', value: '88,235원' },
    ])
    expect(kim).not.toHaveProperty('summary')
    expect(kim.columns).toEqual(['구분', '진료일수', '신환', '신환 주사', '신환주사율', '신환 전주 대비', '재진', '재진 주사', '재진주사율', '재진 전주 대비', '총 진료비', '일평균 진료비'])
  })

  it('AC-8403.3: 색은 그 이름이 장의 원장님 줄에서 처음 나온 차례', () => {
    const twin = { ...PARK, total: c(1, 0, 0, 1, 0, 0) }
    const rooms = injPaper(page({ ...NOV, doctors: [KIM, PARK, twin] }, OCT), CTX).rooms
    expect(rooms.map((r) => r.color)).toEqual([0, 1, 1])
  })

  it('AC-8403.3: 주차 줄 칸 글자와 총합 줄(전월은 같은 이름 줄과 견줌)', () => {
    const [kim, park] = injPaper(PAGE, CTX).rooms
    expect(kim.rows.map(rowTexts)).toEqual([
      ['1주차 (11/1~11/7)', '5', '12', '9', '75.0%', '–', '200', '160', '80.0%', '–', '10,000,000원', '2,000,000원'],
      ['2주차 (11/8~11/14)', '6', '8', '8', '100.0%', '–', '240', '180', '75.0%', '(▼ 5.0%p)', '12,000,000원', '2,000,000원'],
      ['3주차 (11/15~11/21)', '6', '15', '12', '80.0%', '(▲ 5.0%p)', '240', '180', '75.0%', '(＝ 0.0%p)', '12,345,679원', '2,057,613원'],
      ['4주차 (11/22~11/28)', '6', '10', '7', '70.0%', '(▼ 10.0%p)', '9', '3', '33.3%', '–', '5,000,000원', '833,333원'],
      ['5주차 (11/29~11/30)', '2', '0', '0', '–', '–', '60', '30', '50.0%', '(▼ 25.0%p)', '3,000,000원', '1,500,000원'],
      ['총합', '25', '45', '36', '80.0%', '전월 (▲ 10.0%p)', '749', '553', '73.8%', '전월 (▲ 3.8%p)', '42,345,679원', '1,693,827원'],
    ])
    expect(kim.rows[0].kind).toBe('week')
    expect(kim.rows[5].kind).toBe('total')
    expect(rowTexts(park.rows[5])).toEqual(['총합', '25', '20', '15', '75.0%', '전월 (▼ 5.0%p)', '150', '100', '66.7%', '전월 (▼ 3.3%p)', '15,000,000원', '600,000원'])
    // 대비 칸은 글자와 방향을 따로(화면은 색만 입힌다), '전월 '은 색 밖
    const total = kim.rows[5]
    if (total.kind !== 'total') throw new Error('총합 줄')
    expect(total.cells[5]).toMatchObject({ lead: '전월 ', text: '(▲ 10.0%p)', dir: 'up' })
  })

  it('AC-8403.3: 불러오지 않은 주차는 아직 불러오지 않았어요 한 칸', () => {
    const [kim] = injPaper(page(PARTIAL, OCT), CTX).rooms
    expect(kim.rows.slice(2, 5)).toEqual([
      { kind: 'wait', label: '3주차 (11/15~11/21)', text: '아직 불러오지 않았어요' },
      { kind: 'wait', label: '4주차 (11/22~11/28)', text: '아직 불러오지 않았어요' },
      { kind: 'wait', label: '5주차 (11/29~11/30)', text: '아직 불러오지 않았어요' },
    ])
    expect(kim.rows.map((r) => r.kind)).toEqual(['week', 'week', 'wait', 'wait', 'wait', 'total'])
  })

  it('AC-8403.3: 앞 달이 없거나 같은 이름 줄이 없으면 총합 대비는 –, 나눌 수 0이면 머리 두 값·일평균 –', () => {
    const none = injPaper(page(NOV, null), CTX).rooms[0]
    expect(rowTexts(none.rows[5])[5]).toBe('–')
    expect(rowTexts(none.rows[5])[9]).toBe('–')
    const renamed: InjWeekMonth = { ...OCT, doctors: [{ name: '이산 원장', weeks: [], total: c(25, 40, 28, 750, 525, 40_000_000) }] }
    const other = injPaper(page(NOV, renamed), CTX).rooms[0]
    expect([rowTexts(other.rows[5])[5], rowTexts(other.rows[5])[9]]).toEqual(['–', '–'])
    // 진료비만 있고 환자·날이 없는 진료의
    const payOnly = { name: '진료의 미지정', weeks: NOV_WEEKS.map(() => c(0, 0, 0, 0, 0, 0)), total: c(0, 0, 0, 0, 0, 120_000) }
    const room = injPaper(page({ ...NOV, doctors: [KIM, PARK, payOnly] }, OCT), CTX).rooms[2]
    expect(room.color).toBe(2)
    expect(room.stats.map((s) => s.value)).toEqual(['–', '–'])
    expect(rowTexts(room.rows[0])).toEqual(['1주차 (11/1~11/7)', '0', '0', '0', '–', '–', '0', '0', '–', '–', '0원', '–'])
    expect(rowTexts(room.rows[5])).toEqual(['총합', '0', '0', '0', '–', '–', '0', '0', '–', '–', '120,000원', '–'])
  })

  it('AC-8403.4: 분모가 10보다 작은 주차의 주사율만 흐리고, 전주 대비는 흐리지 않은 가장 가까운 앞 주와 견준다', () => {
    expect(INJ_THIN).toBe(10)
    const [kim] = injPaper(PAGE, CTX).rooms
    const rates = kim.rows.map((r) => (r.kind === 'wait' ? null : [r.cells[4].thin ?? false, r.cells[8].thin ?? false]))
    expect(rates).toEqual([
      [false, false],
      [true, false],
      [false, false],
      [false, true], // 신환 10은 흐리지 않음(10보다 작을 때만)
      [true, false],
      [false, false], // 총합 줄은 흐리지 않음
    ])
    const third = kim.rows[2]
    if (third.kind !== 'week') throw new Error('주차 줄')
    expect(third.cells[5]).toEqual({ text: '(▲ 5.0%p)', dir: 'up' })
    expect(third.cells[9]).toEqual({ text: '(＝ 0.0%p)', dir: 'same' })
  })

  it('AC-8403.4: 주차 줄 주사율 칸에 막대 폭(주사율 ÷ 100, 흐린 칸도), – 이면 막대 없음, 총합 줄은 막대 없음', () => {
    const [kim] = injPaper(PAGE, CTX).rooms
    const [w1, w2, , w4, w5, total] = kim.rows
    if (w1.kind !== 'week' || w2.kind !== 'week' || w4.kind !== 'week' || w5.kind !== 'week' || total.kind !== 'total') throw new Error('줄 모양')
    expect(w1.cells[4]).toEqual({ text: '75.0%', rate: true, bar: 0.75 })
    expect(w1.cells[8]).toEqual({ text: '80.0%', rate: true, bar: 0.8 })
    expect(w2.cells[4]).toEqual({ text: '100.0%', rate: true, thin: true, bar: 1 })
    expect(w4.cells[8]).toMatchObject({ text: '33.3%', rate: true, thin: true })
    expect(w4.cells[8].bar).toBeCloseTo(1 / 3, 9)
    expect(w5.cells[4]).toEqual({ text: '–', rate: true, thin: true }) // 분모 0: 막대 없음
    expect(total.cells[4]).not.toHaveProperty('bar')
    expect(total.cells[8]).not.toHaveProperty('bar')
    // 주사율 칸 말고는 막대가 없다
    expect(w1.cells.filter((td) => 'bar' in td)).toHaveLength(2)
  })

  it('AC-8403.5: 총평 — 병원 줄 · 기준 원장님 견주기 · 덜 불러온 달 · 직접 쓴 말', () => {
    const view = injPaper(page(PARTIAL, OCT), { ...CTX, note: '  재진 상담 문구 다시 정하기 \n' })
    expect(view.review.title).toBe('이달의 총평 · 11월')
    expect(view.review.lines.map(lineText)).toEqual([
      '병원: 신환주사율 78.5% (▲ 3.5%p) · 재진주사율 72.6% (▲ 2.6%p) · 하루 재진 34.6건 ▲ 4.6건 · 일평균 진료비 ▲ 32.3%',
      '김하늘 원장(진료비 가장 많음) 기준 박바다 원장: 신환주사율 ▼ 5.0%p · 재진주사율 ▼ 7.2%p · 진료비 35%',
      '11월은 14일까지 불러온 숫자예요.',
    ])
    expect(view.review.mine).toBe('직접 쓴 말: 재진 상담 문구 다시 정하기')
    // 대비 조각은 방향을 따로 준다
    expect(view.review.lines[0]).toContainEqual({ text: '(▲ 3.5%p)', dir: 'up' })
    expect(view.review.lines[1]).toContainEqual({ text: '▼ 5.0%p', dir: 'down' })
  })

  it('AC-8403.5: 쓴 말이 비었으면 그 줄이 없고, 기준은 진료비가 가장 많은 분(같으면 앞 줄)', () => {
    const full = injPaper(PAGE, { ...CTX, note: '   ' })
    expect(full.review.mine).toBeNull()
    expect(full.review.lines).toHaveLength(2)
    // 박바다가 진료비가 더 많으면 기준이 바뀐다 · 같으면 줄 차례가 앞인 분
    const richPark = { ...PARK, total: { ...PARK.total, amount: 50_000_000 } }
    expect(lineText(injPaper(page({ ...NOV, doctors: [KIM, richPark] }, OCT), CTX).review.lines[1])).toBe(
      '박바다 원장(진료비 가장 많음) 기준 김하늘 원장: 신환주사율 ▲ 5.0%p · 재진주사율 ▲ 7.2%p · 진료비 85%',
    )
    const tiePark = { ...PARK, total: { ...PARK.total, amount: KIM.total.amount } }
    expect(lineText(injPaper(page({ ...NOV, doctors: [KIM, tiePark] }, OCT), CTX).review.lines[1])).toMatch(/^김하늘 원장\(진료비 가장 많음\) 기준 박바다 원장: .* · 진료비 100%$/)
  })

  it('AC-8403.6: 1장에는 원장님 나란히 표와 [원장님별] 탭 안내 줄이 없고, 한 분이면 총평 ② 줄이 없다', () => {
    const view = injPaper(PAGE, CTX)
    expect(view).not.toHaveProperty('side')
    expect(JSON.stringify(view)).not.toContain('[원장님별]')
    expect(JSON.stringify(view)).not.toContain('신환 재방문')
    const one = injPaper(page(ONE, null), CTX)
    expect(one.review.lines.map(lineText)).toEqual(['병원: 신환주사율 80.0% – · 재진주사율 73.8% – · 하루 재진 30.0건 – · 일평균 진료비 –'])
  })

  it('AC-8403.7: 그래프 넷 — 이름 · 원장님별 선 · 가로축 N주 · 주사율 위 100 · 범례는 끝의 원장을 뺀 이름', () => {
    const view = injPaper(PAGE, CTX)
    expect(view.doctors).toEqual(['김하늘', '박바다'])
    expect(view.charts.map((ch) => ch.name)).toEqual(['신환주사율 추이', '재진주사율 추이', '일평균 진료비 추이', '주차별 총 진료비'])
    const [fresh, again, daily, weekly] = view.charts
    expect(fresh.weeks).toEqual(['1주', '2주', '3주', '4주', '5주'])
    expect(fresh.top).toBe(100)
    expect(fresh.ticks).toEqual(['0%', '50%', '100%'])
    expect(again.top).toBe(100)
    expect(again.ticks).toEqual(['0%', '50%', '100%'])
    // 분모 0인 주(김하늘 5주차 신환)는 점이 없다
    expect(fresh.series[0]).toEqual([75, 100, 80, 70, null])
    expect(fresh.series[1].map((v) => (v === null ? null : Math.round(v * 100) / 100))).toEqual([66.67, 75, 80, 83.33, 50])
    expect(again.series[0].map((v) => (v === null ? null : Math.round(v * 100) / 100))).toEqual([80, 75, 75, 33.33, 50])
    expect(daily.series).toEqual([
      [2_000_000, 2_000_000, 2_057_613, 833_333, 1_500_000],
      [400_000, 500_000, 666_666, 833_333, 500_000],
    ])
    expect(weekly.series).toEqual([
      [10_000_000, 12_000_000, 12_345_679, 5_000_000, 3_000_000],
      [2_000_000, 3_000_000, 4_000_000, 5_000_000, 1_000_000],
    ])
  })

  it('AC-8403.7: 범례 — 끝이 원장이 아닌 이름(진료의 미지정·코드)은 그대로', () => {
    const odd = [
      { ...KIM, name: '진료의 미지정' },
      { ...PARK, name: '원장 D01' },
    ]
    expect(injPaper(page({ ...NOV, doctors: odd }, null), CTX).doctors).toEqual(['진료의 미지정', '원장 D01'])
  })

  it('AC-8403.7: 금액 그래프의 위 = 가장 큰 값 × 1.15, 눈금 0 · 가운데 · 위(만 원 반올림)', () => {
    const [, , daily, weekly] = injPaper(PAGE, CTX).charts
    expect(weekly.top).toBeCloseTo(12_345_679 * 1.15, 6)
    expect(weekly.ticks).toEqual(['0', '710만', '1,420만'])
    expect(daily.top).toBeCloseTo(2_057_613 * 1.15, 6)
    expect(daily.ticks).toEqual(['0', '118만', '237만'])
  })

  it('AC-8403.7: 불러오지 않은 주차는 점이 없고, 금액이 모두 0이면 눈금은 0', () => {
    const view = injPaper(page(PARTIAL, OCT), CTX)
    expect(view.charts[0].series[0]).toEqual([75, 100, null, null, null])
    expect(view.charts[3].series[1]).toEqual([2_000_000, 3_000_000, null, null, null])
    expect(view.charts[3].top).toBeCloseTo(12_000_000 * 1.15, 6)
    const zero: InjWeekMonth = { ...NOV, doctors: [{ name: '김하늘 원장', weeks: NOV_WEEKS.map(() => c(0, 0, 0, 0, 0, 0)), total: c(0, 0, 0, 0, 0, 0) }], total: c(0, 0, 0, 0, 0, 0) }
    const flat = injPaper(page(zero, null), CTX).charts
    expect(flat[3].series).toEqual([[0, 0, 0, 0, 0]])
    expect(flat[3].ticks).toEqual(['0', '0', '0'])
    expect(flat[3].top).toBeGreaterThan(0) // 그리는 쪽이 0으로 나누지 않게
    expect(flat[2].series).toEqual([[null, null, null, null, null]]) // 진료일수 0이면 일평균 없음
  })

  it('AC-8403.8: 종이 아래 계산 글(묶음 이름 넣음)', () => {
    expect(injPaper(PAGE, { ...CTX, groupName: '신경차단' }).foot).toBe(
      "계산: 원장님 = 접수할 때 정한 진료의 · 주차 = 그 달 안 일~토 · 신환 = 비트 신환 표시가 있는 환자·날, 재진 = 그 밖의 환자·날(하루에 여러 번 접수해도 1건) · 주사 = 그날 '신경차단' 묶음 처방을 받음 · 진료일수 = 그 원장님이 환자를 본 날 · 진료비 = 비트 총진료비(수납한 날·수납 진료의, '원장님별 환자·매출'과 같음) · 일평균 = 총 진료비 ÷ 진료일수 · 1회 진료비 = 총 진료비 ÷ (신환+재진) · 회색 주사율 = 그 주 건수가 10건보다 적어 흔들림이 커요(전주 대비도 빼요)",
    )
  })
})

describe('injPaper — 2장 원장님 비교(compare)', () => {
  const FOOT2 =
    '계산: 몫 = 병원 합 가운데 그 원장님 몫 · 신환이 다시 왔나 = 그 달 신환이 첫날 다음 날부터 30일 안에 처음 다시 온 날의 원장님(30일이 안 지난 신환은 빼요) · 주사한 날 1회 진료비 = 그 원장님 환자·날의 비트 총진료비 평균(수납한 날이 진료한 날과 같은 것만, 그날 함께 낸 미수금이 섞일 수 있어요)'

  it('AC-8405.1: 2장 머리 띠 — 제목 원장님 비교 · 꼬리표 넷(통합 없음) · 오른쪽은 1장과 같고, 계산 글과 쪽 번호 2 / 2', () => {
    const view = injPaper(PAGE, CTX)
    expect(view.compare.band).toEqual({
      title: '2026년 11월 원장님 비교',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 2명', '주사 묶음: 주사'],
      right: ['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-03 불러옴'],
    })
    expect(view.compare.no).toBe('2 / 2')
    expect(view.compare.foot).toBe(FOOT2)
  })

  it('AC-8405.1: 덜 불러온 달은 범위 꼬리표에 (N일까지), 한 분이면 원장님 1명', () => {
    expect(injPaper(page(PARTIAL, OCT), CTX).compare.band.chips).toEqual(['샘플정형외과', '2026.11.01 ~ 2026.11.30 (14일까지)', '원장님 2명', '주사 묶음: 주사'])
    expect(injPaper(page(ONE, null), { ...CTX, groupName: '신경차단' }).compare.band).toMatchObject({
      title: '2026년 11월 원장님 비교',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 1명', '주사 묶음: 신경차단'],
    })
  })

  it('AC-8405.2: 원장님 나란히 — 제목 · 작은 글 · 표 머리 · 몫(반올림 %) 칸 막대 · 색 · 전월 대비는 같은 이름 줄', () => {
    const side = injPaper(PAGE, CTX).compare.side
    if (side === null) throw new Error('나란히 표')
    expect(side.title).toBe('원장님 나란히')
    expect(side.sub).toBe('· 11월')
    expect(side.columns).toEqual(['원장님', '신환(몫)', '재진(몫)', '하루 재진', '1회 진료비', '진료비(몫)', '일평균 진료비 전월 대비'])
    expect(side.rows.map((r) => r.color)).toEqual([0, 1])
    expect(side.rows.map((r) => r.cells.map(tdText))).toEqual([
      ['김하늘 원장', '45 (69%)', '749 (83%)', '30.0건', '53,332원', '74%', '▲ 5.9%'],
      ['박바다 원장', '20 (31%)', '150 (17%)', '6.0건', '88,235원', '26%', '▲ 50.0%'],
    ])
    expect(side.rows[0].cells).toEqual([
      { text: '김하늘 원장' },
      { text: '45 (69%)', bar: 0.69 },
      { text: '749 (83%)', bar: 0.83 },
      { text: '30.0건' },
      { text: '53,332원' },
      { text: '74%', bar: 0.74 },
      { text: '▲ 5.9%', dir: 'up' },
    ])
    expect(side.rows[1].cells.map((td) => td.bar)).toEqual([undefined, 0.31, 0.17, undefined, undefined, 0.26, undefined])
  })

  it('AC-8405.2: 한 분이면 표가 없고, 병원 합이 0이면 몫은 – · 막대 폭 0, 앞 달 같은 이름이 없으면 전월 대비 –', () => {
    expect(injPaper(page(ONE, OCT), CTX).compare.side).toBeNull()
    const zero: InjWeekMonth = { ...NOV, doctors: [{ ...KIM, total: c(0, 0, 0, 0, 0, 0) }, { ...PARK, total: c(0, 0, 0, 0, 0, 0) }], total: c(0, 0, 0, 0, 0, 0) }
    const rows = injPaper(page(zero, null), CTX).compare.side?.rows ?? []
    expect(rows.map((r) => r.cells.map(tdText))).toEqual([
      ['김하늘 원장', '0 (–)', '0 (–)', '–', '–', '–', '–'],
      ['박바다 원장', '0 (–)', '0 (–)', '–', '–', '–', '–'],
    ])
    expect(rows[0].cells.map((td) => td.bar)).toEqual([undefined, 0, 0, undefined, undefined, 0, undefined])
    const onlyKim: InjWeekMonth = { ...OCT, doctors: [OCT.doctors[1]] }
    expect(injPaper(page(NOV, onlyKim), CTX).compare.side?.rows.map((r) => tdText(r.cells[6]))).toEqual(['▲ 5.9%', '–'])
  })

  it('AC-8405.3 · AC-5703.2: 신환이 다시 왔나 — 제목 · 작은 글 · 원장님마다 쌓은 막대(폭 = 명 ÷ 30일 지난 신환, 글은 반올림 %, 8% 이상만 글) · 큰 재방문율 · 명수 줄 · 이름표 · 안내', () => {
    const fate = injPaper(PAGE, CTX).compare.fate
    expect(fate.title).toBe('신환이 다시 왔나')
    expect(fate.sub).toBe('· 11월 신환, 첫날 뒤 30일 안')
    expect(fate.empty).toBeNull()
    expect(fate.keys).toEqual(['같은 원장님', '다른 원장님', '안 옴'])
    expect(fate.note).toBe('처음 다시 온 날의 원장님으로 나눠요. 30일이 안 지난 신환은 빼고 셌어요.')
    expect(fate.rows).toEqual([
      {
        name: '김하늘 원장',
        color: 0,
        parts: [
          { kind: 'same', width: 23 / 40, label: '같은 원장님 58%' },
          { kind: 'other', width: 3 / 40, label: '다른 원장님 8%' },
          { kind: 'none', width: 14 / 40, label: '안 옴 35%' },
        ],
        big: '65%',
        bigLabel: '30일 안 재방문',
        note: '신환 40명 · 같은 원장님 23명 · 다른 원장님 3명 · 안 옴 14명 · 아직 30일 안 지남 5명(뺌)',
      },
      {
        name: '박바다 원장',
        color: 1,
        parts: [
          { kind: 'same', width: 5 / 20, label: '같은 원장님 25%' },
          { kind: 'other', width: 1 / 20, label: null },
          { kind: 'none', width: 14 / 20, label: '안 옴 70%' },
        ],
        big: '30%',
        bigLabel: '30일 안 재방문',
        note: '신환 20명 · 같은 원장님 5명 · 다른 원장님 1명 · 안 옴 14명',
      },
    ])
  })

  it('AC-5703.2: 조각 폭은 반올림하지 않은 명 ÷ 30일 지난 신환이라 세 조각 합이 100%다(반올림 % 합이 99·101이어도) — 글·큰 %는 반올림 그대로', () => {
    // 1 · 1 · 1 / 3명(글 33 · 33 · 33 = 99%) · 1 · 1 · 4 / 6명(글 17 · 17 · 67 = 101%) · 23 · 3 · 14 / 40명(글 58 · 8 · 35 = 101%)
    const fates: InjFate[] = [
      { name: '김하늘 원장', cohort: 3, same: 1, other: 1, none: 1, waiting: 0 },
      { name: '박바다 원장', cohort: 6, same: 1, other: 1, none: 4, waiting: 0 },
      FATES[0]!,
    ]
    const rows = injPaper(page(NOV, OCT, { fates }), CTX).compare.fate.rows
    rows.forEach((row, i) => {
      const f = fates[i]!
      expect(row.parts.map((part) => part.width), f.name).toEqual([f.same / f.cohort, f.other / f.cohort, f.none / f.cohort])
      expect(row.parts.reduce((sum, part) => sum + part.width, 0), f.name).toBeCloseTo(1, 12)
    })
    expect(rows.map((row) => row.parts.map((part) => part.label))).toEqual([
      ['같은 원장님 33%', '다른 원장님 33%', '안 옴 33%'],
      ['같은 원장님 17%', '다른 원장님 17%', '안 옴 67%'],
      ['같은 원장님 58%', '다른 원장님 8%', '안 옴 35%'],
    ])
    expect(rows.map((row) => row.big)).toEqual(['67%', '33%', '65%'])
  })

  it('AC-8405.3: cohort 0이면 세 칸 폭 0 · 글 없음 · 큰 글 –, 줄 색은 장의 원장님 차례, fates가 비면 이달 신환이 없어요', () => {
    const waitOnly: InjFate[] = [{ name: '박바다 원장', cohort: 0, same: 0, other: 0, none: 0, waiting: 3 }]
    const [row] = injPaper(page(NOV, OCT, { fates: waitOnly }), CTX).compare.fate.rows
    expect(row).toEqual({
      name: '박바다 원장',
      color: 1,
      parts: [
        { kind: 'same', width: 0, label: null },
        { kind: 'other', width: 0, label: null },
        { kind: 'none', width: 0, label: null },
      ],
      big: '–',
      bigLabel: '30일 안 재방문',
      note: '신환 0명 · 같은 원장님 0명 · 다른 원장님 0명 · 안 옴 0명 · 아직 30일 안 지남 3명(뺌)',
    })
    const empty = injPaper(page(NOV, OCT, { fates: [] }), CTX).compare.fate
    expect(empty.rows).toEqual([])
    expect(empty.empty).toBe('이달 신환이 없어요.')
    expect(empty.title).toBe('신환이 다시 왔나')
  })

  it('AC-8405.4: 주사한 날 vs 안 한 날 — 제목 · 작은 글 · 짝 막대(평균 원 미만 버림 · 건) · 폭 = 평균 ÷ (가장 큰 평균 × 1.08) · 차이 꼬리표 · 안내', () => {
    const fee = injPaper(PAGE, CTX).compare.fee
    expect(fee.title).toBe('주사한 날 vs 안 한 날')
    expect(fee.sub).toBe('· 11월 1회 진료비')
    expect(fee.empty).toBeNull()
    expect(fee.note).toBe('그날 그 환자의 비트 총진료비(공단 부담 포함) 평균이에요(수납한 날이 진료한 날과 같은 것만, 그날 함께 낸 미수금이 섞일 수 있어요).')
    const top = 80_000 * 1.08
    expect(fee.rows).toEqual([
      {
        name: '김하늘 원장',
        color: 0,
        bars: [
          { label: '주사한 날', text: '80,000원 · 500건', width: expect.closeTo(80_000 / top, 9), soft: false },
          { label: '안 한 날', text: '45,002원 · 200건', width: expect.closeTo(45_002 / top, 9), soft: true },
        ],
        diff: { text: '+34,998원', dir: 'up', note: '주사한 날이 더' },
      },
      {
        name: '박바다 원장',
        color: 1,
        bars: [
          { label: '주사한 날', text: '60,000원 · 100건', width: expect.closeTo(60_000 / top, 9), soft: false },
          { label: '안 한 날', text: '65,000원 · 50건', width: expect.closeTo(65_000 / top, 9), soft: true },
        ],
        diff: { text: '−5,000원', dir: 'down', note: '안 한 날이 더' },
      },
    ])
  })

  it('AC-8405.4: n이 0인 막대는 – · 폭 0이고 차이도 –(작은 글 없음), 평균이 같으면 0원 · 같아요, 가장 큰 평균은 n > 0인 막대에서만', () => {
    const fees: InjFee[] = [
      { name: '김하늘 원장', inj: { n: 0, amount: 0 }, plain: { n: 10, amount: 500_000 } },
      { name: '박바다 원장', inj: { n: 4, amount: 120_000 }, plain: { n: 2, amount: 60_000 } },
    ]
    const [kim, park] = injPaper(page(NOV, OCT, { fees }), CTX).compare.fee.rows
    expect(kim.bars[0]).toEqual({ label: '주사한 날', text: '–', width: 0, soft: false })
    expect(kim.bars[1].text).toBe('50,000원 · 10건')
    expect(kim.bars[1].width).toBeCloseTo(1 / 1.08, 9)
    expect(kim.diff).toEqual({ text: '–', dir: null, note: null })
    expect(park.bars.map((b) => b.text)).toEqual(['30,000원 · 4건', '30,000원 · 2건'])
    expect(park.diff).toEqual({ text: '0원', dir: 'same', note: '같아요' })
  })

  it('AC-8405.4: 평균이 0보다 작으면 폭 0, 가장 큰 평균이 0 이하면 모두 폭 0(음수 금액 그대로)', () => {
    const mixed: InjFee[] = [{ name: '김하늘 원장', inj: { n: 2, amount: -10_000 }, plain: { n: 1, amount: 50_000 } }]
    const [row] = injPaper(page(NOV, OCT, { fees: mixed }), CTX).compare.fee.rows
    expect(row.bars.map((b) => b.text)).toEqual(['−5,000원 · 2건', '50,000원 · 1건'])
    expect(row.bars[0].width).toBe(0)
    expect(row.bars[1].width).toBeCloseTo(1 / 1.08, 9)
    expect(row.diff).toEqual({ text: '−55,000원', dir: 'down', note: '안 한 날이 더' })
    const low: InjFee[] = [{ name: '박바다 원장', inj: { n: 2, amount: -10_000 }, plain: { n: 1, amount: 0 } }]
    const [flat] = injPaper(page(NOV, OCT, { fees: low }), CTX).compare.fee.rows
    expect(flat.color).toBe(1)
    expect(flat.bars.map((b) => b.width)).toEqual([0, 0])
  })

  it('AC-8405.4: fees가 null(옛 도우미)이면 줄 대신 도우미 안내, 비면 이달 셀 날이 없어요', () => {
    const old = injPaper(page(NOV, OCT, { fees: null }), CTX).compare.fee
    expect(old.rows).toEqual([])
    expect(old.empty).toBe('도우미를 0.11.0으로 올리면 볼 수 있어요.')
    expect(old.note).toBeNull()
    expect(old.title).toBe('주사한 날 vs 안 한 날')
    const none = injPaper(page(NOV, OCT, { fees: [] }), CTX).compare.fee
    expect(none.rows).toEqual([])
    expect(none.empty).toBe('이달 셀 날이 없어요.')
  })
})

// ── 저장본(spec inj-save REQ-8205, design.md §4): 저장 시각 글 · 저장된 달 범위 · 종이 머리 '… 저장' ──
describe('저장본 글 — savedStamp · savedClock · savedMonths', () => {
  it('AC-8205.5: savedStamp는 updated_at(ISO)을 한국 시각 YYYY-MM-DD HH:mm으로 쓴다(시는 00~23 두 자리)', () => {
    expect(savedStamp('2026-11-14T22:52:07.123456+00:00')).toBe('2026-11-15 07:52')
    expect(savedStamp('2026-11-30T15:05:59Z')).toBe('2026-12-01 00:05')
    expect(savedStamp('2026-09-02T09:03:00+09:00')).toBe('2026-09-02 09:03')
    expect(savedStamp('2026-12-31T14:59:00Z')).toBe('2026-12-31 23:59')
  })

  it('AC-8205.4: savedClock은 한국 시각 M월 D일 HH:mm이다(달·날은 앞 0 없음, 시·분은 두 자리)', () => {
    expect(savedClock('2026-11-14T22:52:07.123456+00:00')).toBe('11월 15일 07:52')
    expect(savedClock('2026-11-14T15:30:00Z')).toBe('11월 15일 00:30')
    expect(savedClock('2026-09-02T09:03:00+09:00')).toBe('9월 2일 09:03')
    expect(savedClock('2026-12-31T14:59:00Z')).toBe('12월 31일 23:59')
  })

  it('AC-8205.4: savedMonths는 저장된 첫 달 ~ 마지막 달 — 같은 해면 2026년 9월 ~ 11월, 해가 다르면 양쪽 해, 한 달이면 하나', () => {
    expect(savedMonths(['2026-09', '2026-10', '2026-11'])).toBe('2026년 9월 ~ 11월')
    expect(savedMonths(['2026-09', '2026-11'])).toBe('2026년 9월 ~ 11월')
    expect(savedMonths(['2025-12', '2026-01', '2026-02'])).toBe('2025년 12월 ~ 2026년 2월')
    expect(savedMonths(['2026-09'])).toBe('2026년 9월')
  })
})

describe('injPaper — 저장본 종이 머리', () => {
  it("AC-8205.5: savedAt을 주면 두 장 모두 머리 오른쪽 둘째 줄이 '{YYYY-MM-DD HH:mm} 저장'이고 나머지 머리는 그대로다", () => {
    const view = injPaper(PAGE, { ...CTX, loadedOn: '', savedAt: '2026-11-15 07:52' })
    expect(view.band).toEqual({
      title: '2026년 11월 주차별 주사치료 현황',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 2명 통합', '주사 묶음: 주사'],
      right: ['통계 보고서 · 비트 숫자로 저절로 계산', '2026-11-15 07:52 저장'],
    })
    expect(view.compare.band.right).toEqual(['통계 보고서 · 비트 숫자로 저절로 계산', '2026-11-15 07:52 저장'])
  })

  it("AC-8205.5: 덜 저장한 달도 꼬리표 '(N일까지)'와 'M월은 N일까지 불러온 숫자예요.'는 그대로다", () => {
    const view = injPaper(page(PARTIAL, OCT), { ...CTX, loadedOn: '', savedAt: '2026-11-15 00:30' })
    expect(view.band.chips[1]).toBe('2026.11.01 ~ 2026.11.30 (14일까지)')
    expect(view.band.right[1]).toBe('2026-11-15 00:30 저장')
    expect(view.review.lines.map(lineText)).toContain('11월은 14일까지 불러온 숫자예요.')
  })

  it("AC-8205.5: savedAt이 없으면 지금 그대로 '{loadedOn} 불러옴'이다", () => {
    expect(injPaper(PAGE, CTX).band.right[1]).toBe('2026-12-03 불러옴')
    expect(injPaper(PAGE, { ...CTX, savedAt: undefined }).compare.band.right[1]).toBe('2026-12-03 불러옴')
  })
})
