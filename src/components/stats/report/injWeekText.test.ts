import { describe, expect, it } from 'vitest'
import type { InjCell, InjFate, InjFee, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import {
  INJ_BADGE,
  INJ_KPI_LEAD,
  INJ_THIN,
  injBandRight,
  injColorOf,
  injMonthRange,
  injPaper,
  injPct,
  injViewChip,
  lineText,
  savedClock,
  savedMonths,
  savedStamp,
  type InjRow,
  type InjTd,
} from './injWeekText'

// 주차별 치료 현황 종이 글자 (spec inj-week REQ-8403 · REQ-8405, treat-week REQ-1901 · REQ-1904 · REQ-1905, design.md §4). 이름·숫자는 모두 시험 안에서 지은 가짜다.
// 2026년 11월: 1일이 일요일 → 주차 11/1~7 · 8~14 · 15~21 · 22~28 · 29~30

/** once(1회 신환)는 줄 때만 칸에 싣는다(옛 저장본에는 없다) */
const c = (days: number, fresh: number, freshInj: number, again: number, againInj: number, amount: number, once?: number): InjCell => ({
  days,
  fresh,
  freshInj,
  again,
  againInj,
  amount,
  ...(once === undefined ? {} : { once }),
})
/** 1회 신환을 세기 전 옛 장: 모든 칸에서 once를 뺀다 */
const bare = (cell: InjCell): InjCell => c(cell.days, cell.fresh, cell.freshInj, cell.again, cell.againInj, cell.amount)
const oldMonth = (m: InjWeekMonth): InjWeekMonth => ({
  ...m,
  doctors: m.doctors.map((d) => ({ ...d, weeks: d.weeks.map((w) => (w === null ? null : bare(w))), total: bare(d.total) })),
  total: bare(m.total),
})

const NOV_WEEKS = [
  { from: '2026-11-01', to: '2026-11-07', loaded: true },
  { from: '2026-11-08', to: '2026-11-14', loaded: true },
  { from: '2026-11-15', to: '2026-11-21', loaded: true },
  { from: '2026-11-22', to: '2026-11-28', loaded: true },
  { from: '2026-11-29', to: '2026-11-30', loaded: true },
]

// 김하늘: 2주차 신환 8(흐림) · 4주차 재진 9(흐림) · 5주차 신환 0(분모 0). 1회 신환 3/9 · 2/8 · 6/12 · 5/7 · 0/0 → 16/36
const KIM = {
  name: '김하늘 원장',
  weeks: [
    c(5, 12, 9, 200, 160, 10_000_000, 3),
    c(6, 8, 8, 240, 180, 12_000_000, 2),
    c(6, 15, 12, 240, 180, 12_345_679, 6),
    c(6, 10, 7, 9, 3, 5_000_000, 5),
    c(2, 0, 0, 60, 30, 3_000_000, 0),
  ],
  total: c(25, 45, 36, 749, 553, 42_345_679, 16),
}
// 박바다: 1회 신환 1/2 · 3/3 · 2/4 · 0/5 · 1/1 → 7/15
const PARK = {
  name: '박바다 원장',
  weeks: [
    c(5, 3, 2, 20, 10, 2_000_000, 1),
    c(6, 4, 3, 30, 15, 3_000_000, 3),
    c(6, 5, 4, 40, 30, 4_000_000, 2),
    c(6, 6, 5, 50, 40, 5_000_000, 0),
    c(2, 2, 1, 10, 5, 1_000_000, 1),
  ],
  total: c(25, 20, 15, 150, 100, 15_000_000, 7),
}
// 병원 1회 신환율 23/51 = 45.1%
const NOV: InjWeekMonth = {
  month: '2026-11',
  from: '2026-11-01',
  to: '2026-11-30',
  last: '2026-11-30',
  weeks: NOV_WEEKS,
  doctors: [KIM, PARK],
  total: c(26, 65, 51, 899, 653, 57_345_679, 23),
}
// 앞 달: 줄 차례가 박바다 → 김하늘(순번이 아니라 같은 이름으로 견주는지 본다). 병원 1회 신환율 18/45 = 40.0%
const OCT: InjWeekMonth = {
  month: '2026-10',
  from: '2026-10-01',
  to: '2026-10-31',
  last: '2026-10-31',
  weeks: [],
  doctors: [
    { name: '박바다 원장', weeks: [], total: c(25, 20, 16, 150, 105, 10_000_000, 8) },
    { name: '김하늘 원장', weeks: [], total: c(25, 40, 28, 750, 525, 40_000_000, 10) },
  ],
  total: c(30, 60, 45, 900, 630, 50_000_000, 18),
}
// 2장 신환 행방: 김하늘 23/40 = 57.5 → 58% · 3/40 = 7.5 → 8%(글 있음) · 14/40 = 35%, 박바다 다른 원장님 1/20 = 5%(글 없음)
const FATES: InjFate[] = [
  { name: '김하늘 원장', cohort: 40, same: 23, other: 3, none: 14, waiting: 5 },
  { name: '박바다 원장', cohort: 20, same: 5, other: 1, none: 14, waiting: 0 },
]
// 2장 치료한 날 vs 안 한 날: 평균 80,000 · 45,002(45,002.5 버림) · 60,000 · 65,000 → 가장 큰 평균 80,000
const FEES: InjFee[] = [
  { name: '김하늘 원장', inj: { n: 500, amount: 40_000_000 }, plain: { n: 200, amount: 9_000_500 } },
  { name: '박바다 원장', inj: { n: 100, amount: 6_000_000 }, plain: { n: 50, amount: 3_250_000 } },
]
const page = (month: InjWeekMonth, previous: InjWeekMonth | null, more: Partial<Pick<InjWeekPage, 'fates' | 'fees'>> = {}): InjWeekPage => ({ month, previous, fates: FATES, fees: FEES, ...more })
const PAGE = page(NOV, OCT)
// 묶음 이름에 '주사'가 없다(AC-1901.4)
const CTX = { hospitalName: '샘플정형외과', groupName: '도수', loadedOn: '2026-12-03', note: '' }

// 11월 14일까지만 불러옴: 3~5주차는 불러오지 않음
const PARTIAL: InjWeekMonth = {
  ...NOV,
  to: '2026-11-14',
  weeks: NOV_WEEKS.map((w, k) => ({ ...w, loaded: k < 2 })),
  doctors: [KIM, PARK].map((d) => ({ ...d, weeks: d.weeks.map((w, k) => (k < 2 ? w : null)) })),
}
// 11월 21일까지 불러옴: 3주차(김하늘 신환 치료 12 — 흐리지 않는 수)까지
const PARTIAL3: InjWeekMonth = {
  ...NOV,
  to: '2026-11-21',
  weeks: NOV_WEEKS.map((w, k) => ({ ...w, loaded: k < 3 })),
  doctors: [KIM, PARK].map((d) => ({ ...d, weeks: d.weeks.map((w, k) => (k < 3 ? w : null)) })),
}
const ONE: InjWeekMonth = { ...NOV, doctors: [KIM], total: KIM.total }

const tdText = (td: InjTd) => `${td.lead ?? ''}${td.text}`
const rowTexts = (row: InjRow) => (row.kind === 'wait' ? [row.label, row.text] : row.cells.map(tdText))
const COLUMNS = ['구분', '진료일수', '신환', '신환 치료', '신환치료율', '신환 전주 대비', '1회 신환', '1회 신환율', '재진', '재진 치료', '재진치료율', '재진 전주 대비', '총 진료비', '일평균 진료비']
const FOOT1 =
  "계산: 원장님 = 접수할 때 정한 진료의 · 주차 = 그 달 안 일~토 · 신환 = 비트 신환 표시가 있는 환자·날, 재진 = 그 밖의 환자·날(하루에 여러 번 접수해도 1건) · 치료 = 그날 '신경차단' 묶음 처방을 받음 · 진료일수 = 그 원장님이 환자를 본 날 · 진료비 = 비트 총진료비(수납한 날·수납 진료의, '원장님별 환자·매출'과 같음) · 일평균 = 총 진료비 ÷ 진료일수 · 1회 진료비 = 총 진료비 ÷ (신환+재진) · 회색 치료율 = 그 주 건수가 10건보다 적어 흔들림이 커요(전주 대비도 빼요) · 1회 신환 = 그 주 '신경차단' 묶음을 받은 신환 중 그 달 말일까지 그 묶음을 다시 안 받은 사람(이번 달은 말일 뒤에 굳어요) · 1회 신환율 = 1회 신환 ÷ 신환 치료"
const FOOT2 =
  "계산: 몫 = 병원 합 가운데 그 원장님 몫 · 신환이 다시 왔나 = 그 달 신환이 첫날 다음 날부터 30일 안에 처음 다시 온 날의 원장님(30일이 안 지난 신환은 빼요) · 1회 신환율 = 그 달 '신경차단' 묶음을 받은 신환 중 그 달 말일까지 그 묶음을 다시 안 받은 사람의 비율 · 치료한 날 1회 진료비 = 그 원장님 환자·날의 비트 총진료비 평균(수납한 날이 진료한 날과 같은 것만, 그날 함께 낸 미수금이 섞일 수 있어요)"

describe('injPaper — 1장 주차별 현황', () => {
  it('AC-1901.2 · AC-8403.1: 머리 띠 — 제목 주차별 치료 현황 · 꼬리표 넷(병원 · 달 범위 · 원장님 N명 통합 · 치료 묶음) · 오른쪽 MONTHLY REPORT 두 줄 · 고정 쪽 번호 칸 없음(AC-2553.2)', () => {
    const view = injPaper(PAGE, CTX)
    expect(INJ_BADGE).toBe('MONTHLY REPORT')
    expect(view.band).toEqual({
      title: '2026년 11월 주차별 치료 현황',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 2명 통합', '치료 묶음: 도수'],
      right: ['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-03 불러옴'],
    })
    expect(view).not.toHaveProperty('no')
    expect(view).not.toHaveProperty('title')
    expect(view).not.toHaveProperty('sub')
  })

  it('AC-1901.2 · AC-8403.1: 말일까지 못 불러온 달은 (N일까지), 원장님 한 분이면 통합이 없다', () => {
    expect(injPaper(page(PARTIAL, OCT), CTX).band.chips).toEqual(['샘플정형외과', '2026.11.01 ~ 2026.11.30 (14일까지)', '원장님 2명 통합', '치료 묶음: 도수'])
    expect(injPaper(page(ONE, null), { ...CTX, groupName: '신경차단' }).band.chips).toEqual(['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 1명', '치료 묶음: 신경차단'])
    const sep = injPaper(page({ ...NOV, month: '2026-09', from: '2026-09-01', to: '2026-09-30', last: '2026-09-30' }, null), CTX)
    expect(sep.band.title).toBe('2026년 9월 주차별 치료 현황')
    expect(sep.band.chips[1]).toBe('2026.09.01 ~ 2026.09.30')
  })

  it('AC-1904.1 · AC-1901.2 · AC-8403.2: 요약 칸 일곱 — 신환치료율 · 재진치료율 · 병원 1회 신환율 · 하루 재진 · 일평균 · 1회 진료비 · 총 진료비(대비는 괄호 없는 꼬리표)', () => {
    const view = injPaper(PAGE, CTX)
    expect(INJ_KPI_LEAD).toBe('전월 대비 ')
    expect(view.kpis).toEqual([
      { label: '병원 신환 도수 치료율', value: '78.5%', delta: { text: '▲ 3.5%p', dir: 'up' } },
      { label: '병원 재진 도수 치료율', value: '72.6%', delta: { text: '▲ 2.6%p', dir: 'up' } },
      { label: '병원 1회 신환율', value: '45.1%', delta: { text: '▲ 5.1%p', dir: 'up' } },
      { label: '하루 재진', value: '34.6건', delta: { text: '▲ 4.6건', dir: 'up' } },
      { label: '일평균 진료비', value: '2,205,603원', delta: { text: '▲ 32.3%', dir: 'up' } },
      { label: '1회 진료비', value: '59,487원', delta: { text: '▲ 14.2%', dir: 'up' } },
      { label: '병원 총 진료비', value: '57,345,679원', delta: { text: '▲ 14.7%', dir: 'up' } },
    ])
  })

  it('AC-1904.1: 집계 중인 달의 1회 신환율 칸 — 이름 (집계 중) · 값은 그대로 · 대비는 – (이번 달은 말일 뒤에 굳어요)(색 없음)', () => {
    const view = injPaper(page(PARTIAL, OCT), CTX)
    expect(view.kpis[2]).toEqual({ label: '병원 1회 신환율 (집계 중)', value: '45.1%', delta: { text: '– (이번 달은 말일 뒤에 굳어요)', dir: null } })
    expect(view.kpis.map((k) => k.label)).toEqual(['병원 신환 도수 치료율', '병원 재진 도수 치료율', '병원 1회 신환율 (집계 중)', '하루 재진', '일평균 진료비', '1회 진료비', '병원 총 진료비'])
  })

  it('AC-1904.1: 1회 신환율 대비 — 내려가면 ▼ · 같으면 ＝ 0.0%p · 신환 치료 0이면 값 –, 앞 달이 없으면 –', () => {
    const lower: InjWeekMonth = { ...OCT, total: c(30, 60, 45, 900, 630, 50_000_000, 27) } // 60.0% → ▼ 14.9%p
    expect(injPaper(page(NOV, lower), CTX).kpis[2]).toEqual({ label: '병원 1회 신환율', value: '45.1%', delta: { text: '▼ 14.9%p', dir: 'down' } })
    const same: InjWeekMonth = { ...OCT, total: c(30, 60, 51, 900, 630, 50_000_000, 23) }
    expect(injPaper(page(NOV, same), CTX).kpis[2].delta).toEqual({ text: '＝ 0.0%p', dir: 'same' })
    expect(injPaper(page(NOV, null), CTX).kpis[2]).toEqual({ label: '병원 1회 신환율', value: '45.1%', delta: { text: '–', dir: null } })
    const zero: InjWeekMonth = { ...NOV, total: c(26, 65, 0, 899, 653, 57_345_679, 0) }
    expect(injPaper(page(zero, OCT), CTX).kpis[2]).toEqual({ label: '병원 1회 신환율', value: '–', delta: { text: '–', dir: null } })
  })

  it('AC-1904.1: 이 달이나 앞 달 칸에 once가 없으면(옛 저장본) 1회 신환율 값·대비는 –', () => {
    expect(injPaper(page(NOV, oldMonth(OCT)), CTX).kpis[2]).toEqual({ label: '병원 1회 신환율', value: '45.1%', delta: { text: '–', dir: null } })
    expect(injPaper(page(oldMonth(NOV), OCT), CTX).kpis[2]).toEqual({ label: '병원 1회 신환율', value: '–', delta: { text: '–', dir: null } })
    expect(injPaper(page(oldMonth(PARTIAL), OCT), CTX).kpis[2]).toEqual({ label: '병원 1회 신환율 (집계 중)', value: '–', delta: { text: '–', dir: null } })
  })

  it('AC-8403.2: 앞 달이 없으면 대비는 모두 –, 줄어든 것은 ▼, 차이 0.0이면 ＝ 0.0%p(괄호 없음)', () => {
    const none = injPaper(page(NOV, null), CTX)
    expect(none.kpis.map((k) => k.delta)).toEqual(Array.from({ length: 7 }, () => ({ text: '–', dir: null })))
    const bigger: InjWeekMonth = { ...OCT, total: c(20, 50, 45, 1000, 900, 80_000_000) }
    expect(injPaper(page(NOV, bigger), CTX).kpis.map((k) => k.delta)).toEqual([
      { text: '▼ 11.5%p', dir: 'down' },
      { text: '▼ 17.4%p', dir: 'down' },
      { text: '–', dir: null },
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
    const empty: InjWeekMonth = { ...NOV, doctors: [], total: c(0, 0, 0, 0, 0, 0, 0) }
    const view = injPaper(page(empty, OCT, { fates: [], fees: [] }), CTX)
    expect(view.kpis.map((k) => [k.value, k.delta.text])).toEqual([
      ['–', '–'],
      ['–', '–'],
      ['–', '–'],
      ['–', '–'],
      ['–', '–'],
      ['–', '–'],
      ['0원', '▼ 100.0%'],
    ])
    // 앞 달 분모가 0이어도 –
    const prevZero: InjWeekMonth = { ...OCT, total: c(0, 0, 0, 0, 0, 0, 0) }
    expect(injPaper(page(NOV, prevZero), CTX).kpis.map((k) => k.delta.text)).toEqual(['–', '–', '–', '–', '–', '–', '–'])
  })

  it('AC-8403.2: 끝까지 못 불러온 달의 총 진료비는 견주지 않는다', () => {
    const view = injPaper(page(PARTIAL, OCT), CTX)
    expect(view.kpis[6]).toEqual({ label: '병원 총 진료비', value: '57,345,679원', delta: { text: '– (14일까지라 견주지 않아요)', dir: null } })
    expect(view.kpis[0].delta).toEqual({ text: '▲ 3.5%p', dir: 'up' })
  })

  it('AC-1901.2 · AC-1904.2 · AC-8403.3: 원장님 머리 — 색(줄 차례) · 이름 · · M월 주차별 치료 현황 · 오른쪽 두 값 · 표 머리 열넷', () => {
    const [kim, park] = injPaper(PAGE, CTX).rooms
    expect(kim.name).toBe('김하늘 원장')
    expect(kim.color).toBe(0)
    expect(park.color).toBe(1)
    expect(kim.title).toBe('김하늘 원장 · 11월 주차별 도수 치료 현황')
    expect(kim.sub).toBe('· 11월 주차별 도수 치료 현황')
    expect(kim.stats).toEqual([
      { label: '하루 재진', value: '30.0건' },
      { label: '1회 진료비', value: '53,332원' },
    ])
    expect(park.stats).toEqual([
      { label: '하루 재진', value: '6.0건' },
      { label: '1회 진료비', value: '88,235원' },
    ])
    expect(kim).not.toHaveProperty('summary')
    expect(kim.columns).toEqual(COLUMNS)
    expect(park.columns).toEqual(COLUMNS)
  })

  it('AC-1904.2: 집계 중이면 일곱째 칸 이름이 1회 신환 (집계 중)이다', () => {
    const [kim] = injPaper(page(PARTIAL, OCT), CTX).rooms
    expect(kim.columns).toEqual([...COLUMNS.slice(0, 6), '1회 신환 (집계 중)', ...COLUMNS.slice(7)])
    expect(kim.columns).toHaveLength(14)
  })

  it('AC-8403.3: 색은 그 이름이 장의 원장님 줄에서 처음 나온 차례', () => {
    const twin = { ...PARK, total: c(1, 0, 0, 1, 0, 0, 0) }
    const rooms = injPaper(page({ ...NOV, doctors: [KIM, PARK, twin] }, OCT), CTX).rooms
    expect(rooms.map((r) => r.color)).toEqual([0, 1, 1])
  })

  it('AC-1904.2 · AC-8403.3: 주차 줄 칸 글자(1회 신환 수 · 1회 신환율 더함)와 총합 줄(전월은 같은 이름 줄과 견줌, 1회 신환은 수 · 율만)', () => {
    const [kim, park] = injPaper(PAGE, CTX).rooms
    expect(kim.rows.map(rowTexts)).toEqual([
      ['1주차 (11/1~11/7)', '5', '12', '9', '75.0%', '–', '3', '33.3%', '200', '160', '80.0%', '–', '10,000,000원', '2,000,000원'],
      ['2주차 (11/8~11/14)', '6', '8', '8', '100.0%', '–', '2', '25.0%', '240', '180', '75.0%', '(▼ 5.0%p)', '12,000,000원', '2,000,000원'],
      ['3주차 (11/15~11/21)', '6', '15', '12', '80.0%', '(▲ 5.0%p)', '6', '50.0%', '240', '180', '75.0%', '(＝ 0.0%p)', '12,345,679원', '2,057,613원'],
      ['4주차 (11/22~11/28)', '6', '10', '7', '70.0%', '(▼ 10.0%p)', '5', '71.4%', '9', '3', '33.3%', '–', '5,000,000원', '833,333원'],
      ['5주차 (11/29~11/30)', '2', '0', '0', '–', '–', '0', '–', '60', '30', '50.0%', '(▼ 25.0%p)', '3,000,000원', '1,500,000원'],
      ['총합', '25', '45', '36', '80.0%', '전월 (▲ 10.0%p)', '16', '44.4%', '749', '553', '73.8%', '전월 (▲ 3.8%p)', '42,345,679원', '1,693,827원'],
    ])
    expect(kim.rows[0].kind).toBe('week')
    expect(kim.rows[5].kind).toBe('total')
    expect(rowTexts(park.rows[5])).toEqual(['총합', '25', '20', '15', '75.0%', '전월 (▼ 5.0%p)', '7', '46.7%', '150', '100', '66.7%', '전월 (▼ 3.3%p)', '15,000,000원', '600,000원'])
    // 대비 칸은 글자와 방향을 따로(화면은 색만 입힌다), '전월 '은 색 밖
    const total = kim.rows[5]
    if (total.kind !== 'total') throw new Error('총합 줄')
    expect(total.cells[5]).toMatchObject({ lead: '전월 ', text: '(▲ 10.0%p)', dir: 'up' })
    // 총합 줄 1회 신환 칸 둘은 글만(막대·흐림·굵은 율 표시 없음)
    expect(total.cells[6]).toEqual({ text: '16' })
    expect(total.cells[7]).toEqual({ text: '44.4%' })
  })

  it('AC-1904.2: 1회 신환 수는 천 단위 쉼표, 주차 줄 1회 신환율에는 전주 대비 칸이 없다(칸은 열넷)', () => {
    const big = { name: '이산 원장', weeks: NOV_WEEKS.map(() => c(6, 3000, 2000, 100, 50, 1_000_000, 1234)), total: c(30, 15_000, 10_000, 500, 250, 5_000_000, 6170) }
    const [room] = injPaper(page({ ...NOV, doctors: [big], total: big.total }, null), CTX).rooms
    const week = room.rows[0]
    if (week.kind !== 'week') throw new Error('주차 줄')
    expect(week.cells).toHaveLength(14)
    expect(week.cells[6]).toEqual({ text: '1,234' })
    expect(week.cells[7]).toEqual({ text: '61.7%', rate: true, bar: 0.617 })
    expect(rowTexts(room.rows[5]).slice(6, 8)).toEqual(['6,170', '61.7%'])
  })

  it('AC-1904.2 · AC-8403.3: 불러오지 않은 주차는 아직 불러오지 않았어요 한 칸', () => {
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
    expect(rowTexts(none.rows[5])[11]).toBe('–')
    const renamed: InjWeekMonth = { ...OCT, doctors: [{ name: '이산 원장', weeks: [], total: c(25, 40, 28, 750, 525, 40_000_000, 10) }] }
    const other = injPaper(page(NOV, renamed), CTX).rooms[0]
    expect([rowTexts(other.rows[5])[5], rowTexts(other.rows[5])[11]]).toEqual(['–', '–'])
    // 진료비만 있고 환자·날이 없는 진료의
    const payOnly = { name: '진료의 미지정', weeks: NOV_WEEKS.map(() => c(0, 0, 0, 0, 0, 0, 0)), total: c(0, 0, 0, 0, 0, 120_000, 0) }
    const room = injPaper(page({ ...NOV, doctors: [KIM, PARK, payOnly] }, OCT), CTX).rooms[2]
    expect(room.color).toBe(2)
    expect(room.stats.map((s) => s.value)).toEqual(['–', '–'])
    expect(rowTexts(room.rows[0])).toEqual(['1주차 (11/1~11/7)', '0', '0', '0', '–', '–', '0', '–', '0', '0', '–', '–', '0원', '–'])
    expect(rowTexts(room.rows[5])).toEqual(['총합', '0', '0', '0', '–', '–', '0', '–', '0', '0', '–', '–', '120,000원', '–'])
  })

  it('AC-1904.2: 칸에 once가 없으면(옛 저장본) 1회 신환 두 칸 모두 –이고 막대가 없다', () => {
    const [kim] = injPaper(page(oldMonth(NOV), OCT), CTX).rooms
    const [w1, w2, w3, , , total] = kim.rows
    if (w1.kind !== 'week' || w2.kind !== 'week' || w3.kind !== 'week' || total.kind !== 'total') throw new Error('줄 모양')
    for (const row of [w1, w2, w3]) {
      expect(row.cells[6]).toEqual({ text: '–' })
      expect(row.cells[7].text).toBe('–')
      expect(row.cells[7]).not.toHaveProperty('bar')
    }
    expect([total.cells[6], total.cells[7]]).toEqual([{ text: '–' }, { text: '–' }])
    // 나머지 칸은 그대로
    expect(rowTexts(w1)).toEqual(['1주차 (11/1~11/7)', '5', '12', '9', '75.0%', '–', '–', '–', '200', '160', '80.0%', '–', '10,000,000원', '2,000,000원'])
  })

  it('AC-1904.2 · AC-8403.4: 치료율은 분모가 10보다 작은 주차만 흐리고(1회 신환율은 신환 치료가 10보다 작을 때), 전주 대비는 흐리지 않은 가장 가까운 앞 주와 견준다', () => {
    expect(INJ_THIN).toBe(10)
    const [kim] = injPaper(PAGE, CTX).rooms
    const rates = kim.rows.map((r) => (r.kind === 'wait' ? null : [r.cells[4].thin ?? false, r.cells[7].thin ?? false, r.cells[10].thin ?? false]))
    expect(rates).toEqual([
      [false, true, false], // 1회 신환율: 신환 치료 9 → 흐림
      [true, true, false],
      [false, false, false], // 신환 치료 12 → 흐리지 않음
      [false, true, true], // 신환 10은 흐리지 않음(10보다 작을 때만), 신환 치료 7 → 흐림
      [true, true, false],
      [false, false, false], // 총합 줄은 흐리지 않음
    ])
    const third = kim.rows[2]
    if (third.kind !== 'week') throw new Error('주차 줄')
    expect(third.cells[5]).toEqual({ text: '(▲ 5.0%p)', dir: 'up' })
    expect(third.cells[11]).toEqual({ text: '(＝ 0.0%p)', dir: 'same' })
  })

  it('AC-1904.2: 집계 중이면 주차 줄 1회 신환율은 신환 치료가 10건 이상이어도 흐리다(다른 치료율은 그대로)', () => {
    const [kim] = injPaper(page(PARTIAL3, OCT), CTX).rooms
    const third = kim.rows[2]
    if (third.kind !== 'week') throw new Error('주차 줄')
    expect(third.cells[7]).toEqual({ text: '50.0%', rate: true, thin: true, bar: 0.5 })
    expect(third.cells[4]).toEqual({ text: '80.0%', rate: true, bar: 0.8 })
    // 집계가 끝난 달은 흐리지 않는다
    const [done] = injPaper(PAGE, CTX).rooms
    const full = done.rows[2]
    if (full.kind !== 'week') throw new Error('주차 줄')
    expect(full.cells[7]).toEqual({ text: '50.0%', rate: true, bar: 0.5 })
  })

  it('AC-1904.2 · AC-8403.4: 주차 줄 치료율 칸·1회 신환율 칸에 막대 폭(율 ÷ 100, 흐린 칸도), – 이면 막대 없음, 총합 줄은 막대 없음', () => {
    const [kim] = injPaper(PAGE, CTX).rooms
    const [w1, w2, , w4, w5, total] = kim.rows
    if (w1.kind !== 'week' || w2.kind !== 'week' || w4.kind !== 'week' || w5.kind !== 'week' || total.kind !== 'total') throw new Error('줄 모양')
    expect(w1.cells[4]).toEqual({ text: '75.0%', rate: true, bar: 0.75 })
    expect(w1.cells[10]).toEqual({ text: '80.0%', rate: true, bar: 0.8 })
    expect(w1.cells[7]).toMatchObject({ text: '33.3%', rate: true, thin: true })
    expect(w1.cells[7].bar).toBeCloseTo(1 / 3, 9)
    expect(w2.cells[4]).toEqual({ text: '100.0%', rate: true, thin: true, bar: 1 })
    expect(w2.cells[7]).toEqual({ text: '25.0%', rate: true, thin: true, bar: 0.25 })
    expect(w4.cells[10]).toMatchObject({ text: '33.3%', rate: true, thin: true })
    expect(w4.cells[10].bar).toBeCloseTo(1 / 3, 9)
    expect(w5.cells[4]).toEqual({ text: '–', rate: true, thin: true }) // 분모 0: 막대 없음
    expect(w5.cells[7]).toEqual({ text: '–', rate: true, thin: true })
    expect(total.cells[4]).not.toHaveProperty('bar')
    expect(total.cells[7]).not.toHaveProperty('bar')
    expect(total.cells[10]).not.toHaveProperty('bar')
    // 율 칸 셋 말고는 막대가 없다
    expect(w1.cells.filter((td) => 'bar' in td)).toHaveLength(3)
  })

  it('AC-1904.3 · AC-1901.2 · AC-8403.5: 총평 — 병원 줄(1회 신환율과 앞 달 대비) · 기준 원장님 견주기 · 직접 쓴 말', () => {
    const view = injPaper(PAGE, { ...CTX, note: '  재진 상담 문구 다시 정하기 \n' })
    expect(view.review.title).toBe('이달의 총평 · 11월')
    expect(view.review.lines.map(lineText)).toEqual([
      '병원: 신환 도수 치료율 78.5% (▲ 3.5%p) · 1회 신환율 45.1% (▲ 5.1%p) · 재진 도수 치료율 72.6% (▲ 2.6%p) · 하루 재진 34.6건 ▲ 4.6건 · 일평균 진료비 ▲ 32.3%',
      '김하늘 원장(진료비 가장 많음) 기준 박바다 원장: 신환 도수 치료율 ▼ 5.0%p · 재진 도수 치료율 ▼ 7.2%p · 진료비 35%',
    ])
    expect(view.review.mine).toBe('직접 쓴 말: 재진 상담 문구 다시 정하기')
    // 대비 조각은 방향을 따로 준다
    expect(view.review.lines[0]).toContainEqual({ text: '(▲ 3.5%p)', dir: 'up' })
    expect(view.review.lines[0]).toContainEqual({ text: '(▲ 5.1%p)', dir: 'up' })
    expect(view.review.lines[1]).toContainEqual({ text: '▼ 5.0%p', dir: 'down' })
  })

  it('AC-1904.3 · AC-8403.5: 집계 중이면 병원 줄 1회 신환율 뒤에 (집계 중)이고 대비가 없다, 덜 불러온 달 줄', () => {
    const view = injPaper(page(PARTIAL, OCT), CTX)
    expect(view.review.lines.map(lineText)).toEqual([
      '병원: 신환 도수 치료율 78.5% (▲ 3.5%p) · 1회 신환율 45.1%(집계 중) · 재진 도수 치료율 72.6% (▲ 2.6%p) · 하루 재진 34.6건 ▲ 4.6건 · 일평균 진료비 ▲ 32.3%',
      '김하늘 원장(진료비 가장 많음) 기준 박바다 원장: 신환 도수 치료율 ▼ 5.0%p · 재진 도수 치료율 ▼ 7.2%p · 진료비 35%',
      '11월은 14일까지 불러온 숫자예요.',
    ])
    // 대비 조각은 신환치료율 · 재진치료율 · 하루 재진 · 일평균 넷뿐
    expect(view.review.lines[0].filter((part) => typeof part !== 'string')).toHaveLength(4)
  })

  it('AC-1904.3: 앞 달이 없거나 once가 없으면 1회 신환율 대비는 –', () => {
    expect(lineText(injPaper(page(NOV, oldMonth(OCT)), CTX).review.lines[0])).toBe(
      '병원: 신환 도수 치료율 78.5% (▲ 3.5%p) · 1회 신환율 45.1% – · 재진 도수 치료율 72.6% (▲ 2.6%p) · 하루 재진 34.6건 ▲ 4.6건 · 일평균 진료비 ▲ 32.3%',
    )
    expect(lineText(injPaper(page(oldMonth(NOV), OCT), CTX).review.lines[0])).toBe(
      '병원: 신환 도수 치료율 78.5% (▲ 3.5%p) · 1회 신환율 – – · 재진 도수 치료율 72.6% (▲ 2.6%p) · 하루 재진 34.6건 ▲ 4.6건 · 일평균 진료비 ▲ 32.3%',
    )
  })

  it('AC-1904.3 · AC-8403.5: 쓴 말이 비었으면 그 줄이 없고, 기준은 진료비가 가장 많은 분(같으면 앞 줄) — 견주기 줄에는 1회 신환이 없다', () => {
    const full = injPaper(PAGE, { ...CTX, note: '   ' })
    expect(full.review.mine).toBeNull()
    expect(full.review.lines).toHaveLength(2)
    expect(lineText(full.review.lines[1])).not.toContain('1회')
    // 박바다가 진료비가 더 많으면 기준이 바뀐다 · 같으면 줄 차례가 앞인 분
    const richPark = { ...PARK, total: { ...PARK.total, amount: 50_000_000 } }
    expect(lineText(injPaper(page({ ...NOV, doctors: [KIM, richPark] }, OCT), CTX).review.lines[1])).toBe(
      '박바다 원장(진료비 가장 많음) 기준 김하늘 원장: 신환 도수 치료율 ▲ 5.0%p · 재진 도수 치료율 ▲ 7.2%p · 진료비 85%',
    )
    const tiePark = { ...PARK, total: { ...PARK.total, amount: KIM.total.amount } }
    expect(lineText(injPaper(page({ ...NOV, doctors: [KIM, tiePark] }, OCT), CTX).review.lines[1])).toMatch(/^김하늘 원장\(진료비 가장 많음\) 기준 박바다 원장: .* · 진료비 100%$/)
  })

  it('AC-1904.3 · AC-8403.6: 1장에는 원장님 나란히 표와 [원장님별] 탭 안내 줄이 없고, 한 분이면 총평 ② 줄이 없다', () => {
    const view = injPaper(PAGE, CTX)
    expect(view).not.toHaveProperty('side')
    expect(JSON.stringify(view)).not.toContain('[원장님별]')
    expect(JSON.stringify(view)).not.toContain('신환 재방문')
    const one = injPaper(page(ONE, null), CTX)
    expect(one.review.lines.map(lineText)).toEqual(['병원: 신환 도수 치료율 80.0% – · 1회 신환율 44.4% – · 재진 도수 치료율 73.8% – · 하루 재진 30.0건 – · 일평균 진료비 –'])
  })

  it('AC-1901.2 · AC-8403.7: 그래프 넷 — 이름(신환치료율 · 재진치료율 추이) · 원장님별 선 · 가로축 N주 · 치료율 위 100 · 범례는 끝의 원장을 뺀 이름', () => {
    const view = injPaper(PAGE, CTX)
    expect(view.doctors).toEqual(['김하늘', '박바다'])
    expect(view.charts.map((ch) => ch.name)).toEqual(['신환 도수 치료율 추이', '재진 도수 치료율 추이', '일평균 진료비 추이', '주차별 총 진료비'])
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
    const zero: InjWeekMonth = { ...NOV, doctors: [{ name: '김하늘 원장', weeks: NOV_WEEKS.map(() => c(0, 0, 0, 0, 0, 0, 0)), total: c(0, 0, 0, 0, 0, 0, 0) }], total: c(0, 0, 0, 0, 0, 0, 0) }
    const flat = injPaper(page(zero, null), CTX).charts
    expect(flat[3].series).toEqual([[0, 0, 0, 0, 0]])
    expect(flat[3].ticks).toEqual(['0', '0', '0'])
    expect(flat[3].top).toBeGreaterThan(0) // 그리는 쪽이 0으로 나누지 않게
    expect(flat[2].series).toEqual([[null, null, null, null, null]]) // 진료일수 0이면 일평균 없음
  })

  it('AC-1904.4: 종이 아래 계산 글(치료 · 회색 치료율 · 1회 신환 · 1회 신환율, 묶음 이름 넣음)', () => {
    expect(injPaper(PAGE, { ...CTX, groupName: '신경차단' }).foot).toBe(FOOT1)
    expect(injPaper(page(PARTIAL, OCT), { ...CTX, groupName: '신경차단' }).foot).toBe(FOOT1)
  })
})

describe('injPaper — 2장 원장님 비교(compare)', () => {
  it('AC-1901.2 · AC-8405.1: 2장 머리 띠 — 제목 원장님 비교 · 꼬리표 넷(통합 없음, 치료 묶음) · 오른쪽은 1장과 같고, 고정 쪽 번호 칸 없음(AC-2553.2)', () => {
    const view = injPaper(PAGE, CTX)
    expect(view.compare.band).toEqual({
      title: '2026년 11월 원장님 비교',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 2명', '치료 묶음: 도수'],
      right: ['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-03 불러옴'],
    })
    expect(view.compare).not.toHaveProperty('no')
  })

  it('AC-1905.4: 2장 계산 글(1회 신환율 · 치료한 날 1회 진료비, 묶음 이름 넣음)', () => {
    expect(injPaper(PAGE, { ...CTX, groupName: '신경차단' }).compare.foot).toBe(FOOT2)
  })

  it('AC-8405.1: 덜 불러온 달은 범위 꼬리표에 (N일까지), 한 분이면 원장님 1명', () => {
    expect(injPaper(page(PARTIAL, OCT), CTX).compare.band.chips).toEqual(['샘플정형외과', '2026.11.01 ~ 2026.11.30 (14일까지)', '원장님 2명', '치료 묶음: 도수'])
    expect(injPaper(page(ONE, null), { ...CTX, groupName: '신경차단' }).compare.band).toMatchObject({
      title: '2026년 11월 원장님 비교',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 1명', '치료 묶음: 신경차단'],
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
    const zero: InjWeekMonth = { ...NOV, doctors: [{ ...KIM, total: c(0, 0, 0, 0, 0, 0, 0) }, { ...PARK, total: c(0, 0, 0, 0, 0, 0, 0) }], total: c(0, 0, 0, 0, 0, 0, 0) }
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

  it('AC-1905.1: 1회 신환 환자 칸 — 칸 차례는 나란히 → 신환이 다시 왔나 → 1회 신환 환자 → 치료한 날 vs 안 한 날 · 제목 · 작은 글', () => {
    const view = injPaper(PAGE, CTX)
    expect(Object.keys(view.compare).filter((key) => ['side', 'fate', 'once', 'fee'].includes(key))).toEqual(['side', 'fate', 'once', 'fee'])
    expect(view.compare.once.title).toBe('1회 신환 환자')
    expect(view.compare.once.sub).toBe("· 11월 '도수' 받은 신환 중, 그 달 말일까지 다시 안 받음")
    expect(injPaper(page(PARTIAL, OCT), CTX).compare.once.sub).toBe("· 11월 '도수' 받은 신환 중, 그 달 말일까지 다시 안 받음 · 집계 중")
  })

  it('AC-1905.2: 원장님마다 한 줄 — 색 · 쌓은 막대 둘(1회 · 다시 받음, 폭 = 명 ÷ 신환 치료, 8% 이상만 글) · 큰 1회 신환율 · 명수 줄(병원 1회 신환율)', () => {
    const once = injPaper(PAGE, CTX).compare.once
    expect(once.empty).toBeNull()
    expect(once.rows).toEqual([
      {
        name: '김하늘 원장',
        color: 0,
        parts: [
          { kind: 'once', width: 16 / 36, label: '1회 44%' },
          { kind: 'again', width: 20 / 36, label: '다시 받음 56%' },
        ],
        big: '44.4%',
        bigLabel: '1회 신환율',
        note: "'도수' 받은 신환 36명 · 1회 16명 · 그 달 안에 다시 받음 20명 · 병원 45.1%",
      },
      {
        name: '박바다 원장',
        color: 1,
        parts: [
          { kind: 'once', width: 7 / 15, label: '1회 47%' },
          { kind: 'again', width: 8 / 15, label: '다시 받음 53%' },
        ],
        big: '46.7%',
        bigLabel: '1회 신환율',
        note: "'도수' 받은 신환 15명 · 1회 7명 · 그 달 안에 다시 받음 8명 · 병원 45.1%",
      },
    ])
  })

  it('AC-1905.2: 8%보다 작은 조각은 글이 없고, 신환 치료 0이면 폭 둘 다 0 · 큰 글 –, 수는 천 단위 쉼표, 집계 중이면 1회 신환율(집계 중)', () => {
    const few = { name: '김하늘 원장', weeks: NOV_WEEKS.map(() => c(1, 1, 1, 1, 1, 1, 1)), total: c(25, 30, 20, 100, 50, 1_000_000, 1) } // 1/20 = 5% · 19/20 = 95%
    const edge = { name: '박바다 원장', weeks: NOV_WEEKS.map(() => c(1, 1, 1, 1, 1, 1, 1)), total: c(25, 30, 25, 100, 50, 1_000_000, 23) } // 92% · 2/25 = 8%
    const none = { name: '이산 원장', weeks: NOV_WEEKS.map(() => c(1, 1, 0, 1, 0, 1, 0)), total: c(25, 30, 0, 100, 0, 1_000_000, 0) }
    const many = { name: '최들 원장', weeks: NOV_WEEKS.map(() => c(1, 1, 1, 1, 1, 1, 1)), total: c(25, 3000, 2468, 100, 50, 1_000_000, 1234) }
    const month: InjWeekMonth = { ...NOV, doctors: [few, edge, none, many], total: c(26, 3090, 2513, 400, 150, 4_000_000, 1258) }
    const rows = injPaper(page(month, null), CTX).compare.once.rows
    expect(rows.map((r) => r.parts.map((p) => p.label))).toEqual([
      [null, '다시 받음 95%'],
      ['1회 92%', '다시 받음 8%'],
      [null, null],
      ['1회 50%', '다시 받음 50%'],
    ])
    expect(rows[2].parts.map((p) => p.width)).toEqual([0, 0])
    expect(rows[2].big).toBe('–')
    expect(rows[2].note).toBe("'도수' 받은 신환 0명 · 1회 0명 · 그 달 안에 다시 받음 0명 · 병원 50.1%")
    expect(rows[3].note).toBe("'도수' 받은 신환 2,468명 · 1회 1,234명 · 그 달 안에 다시 받음 1,234명 · 병원 50.1%")
    expect(rows.map((r) => r.color)).toEqual([0, 1, 2, 3])
    // 집계 중
    const partial = injPaper(page(PARTIAL, OCT), CTX).compare.once
    expect(partial.rows.map((r) => r.bigLabel)).toEqual(['1회 신환율(집계 중)', '1회 신환율(집계 중)'])
  })

  it('AC-1905.3: 줄 아래 작은 글은 늘 있고, 원장님 줄이 없으면 이달 신환이 없어요., 병원 합에 once가 없으면 옛 저장본 글', () => {
    const NOTE = '1회 신환율이 높을수록 첫날 치료 뒤 그 치료로 다시 오지 않은 신환이 많아요. 다른 진료로 다시 온 것은 상관없어요.'
    expect(injPaper(PAGE, CTX).compare.once.note).toBe(NOTE)
    const empty = injPaper(page({ ...NOV, doctors: [], total: c(0, 0, 0, 0, 0, 0, 0) }, OCT, { fates: [], fees: [] }), CTX).compare.once
    expect(empty.rows).toEqual([])
    expect(empty.empty).toBe('이달 신환이 없어요.')
    expect(empty.note).toBe(NOTE)
    const old = injPaper(page(oldMonth(NOV), OCT), CTX).compare.once
    expect(old.rows).toEqual([])
    expect(old.empty).toBe('이 종이를 저장할 때는 1회 신환을 세지 않았어요. 다음 저장부터 보여요.')
    expect(old.note).toBe(NOTE)
    expect(old.title).toBe('1회 신환 환자')
  })

  it('AC-1901.3 · AC-8405.4: 치료한 날 vs 안 한 날 — 제목 · 작은 글 · 짝 막대(평균 원 미만 버림 · 건) · 폭 = 평균 ÷ (가장 큰 평균 × 1.08) · 차이 꼬리표 · 안내', () => {
    const fee = injPaper(PAGE, CTX).compare.fee
    expect(fee.title).toBe('치료한 날 vs 안 한 날')
    expect(fee.sub).toBe('· 11월 1회 진료비')
    expect(fee.empty).toBeNull()
    expect(fee.note).toBe('그날 그 환자의 비트 총진료비(공단 부담 포함) 평균이에요(수납한 날이 진료한 날과 같은 것만, 그날 함께 낸 미수금이 섞일 수 있어요).')
    const top = 80_000 * 1.08
    expect(fee.rows).toEqual([
      {
        name: '김하늘 원장',
        color: 0,
        bars: [
          { label: '치료한 날', text: '80,000원 · 500건', width: expect.closeTo(80_000 / top, 9), soft: false },
          { label: '안 한 날', text: '45,002원 · 200건', width: expect.closeTo(45_002 / top, 9), soft: true },
        ],
        diff: { text: '+34,998원', dir: 'up', note: '치료한 날이 더' },
      },
      {
        name: '박바다 원장',
        color: 1,
        bars: [
          { label: '치료한 날', text: '60,000원 · 100건', width: expect.closeTo(60_000 / top, 9), soft: false },
          { label: '안 한 날', text: '65,000원 · 50건', width: expect.closeTo(65_000 / top, 9), soft: true },
        ],
        diff: { text: '−5,000원', dir: 'down', note: '안 한 날이 더' },
      },
    ])
  })

  it('AC-1901.3 · AC-8405.4: n이 0인 막대는 – · 폭 0이고 차이도 –(작은 글 없음), 평균이 같으면 0원 · 같아요, 가장 큰 평균은 n > 0인 막대에서만', () => {
    const fees: InjFee[] = [
      { name: '김하늘 원장', inj: { n: 0, amount: 0 }, plain: { n: 10, amount: 500_000 } },
      { name: '박바다 원장', inj: { n: 4, amount: 120_000 }, plain: { n: 2, amount: 60_000 } },
    ]
    const [kim, park] = injPaper(page(NOV, OCT, { fees }), CTX).compare.fee.rows
    expect(kim.bars[0]).toEqual({ label: '치료한 날', text: '–', width: 0, soft: false })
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

  it('AC-1901.3 · AC-8405.4: fees가 null(옛 도우미)이면 줄 대신 도우미 안내, 비면 이달 셀 날이 없어요', () => {
    const old = injPaper(page(NOV, OCT, { fees: null }), CTX).compare.fee
    expect(old.rows).toEqual([])
    expect(old.empty).toBe('도우미를 0.11.0으로 올리면 볼 수 있어요.')
    expect(old.note).toBeNull()
    expect(old.title).toBe('치료한 날 vs 안 한 날')
    const none = injPaper(page(NOV, OCT, { fees: [] }), CTX).compare.fee
    expect(none.rows).toEqual([])
    expect(none.empty).toBe('이달 셀 날이 없어요.')
  })
})

describe("AC-1901.4: 묶음 이름에 '주사'가 없으면 종이 글 어디에도 '주사'가 없다", () => {
  it.each<[string, InjWeekPage]>([
    ['다 불러온 달', PAGE],
    ['집계 중', page(PARTIAL, OCT)],
    ['원장님 한 분 · 앞 달 없음', page(ONE, null)],
    ['옛 저장본(once 없음) · 옛 도우미', page(oldMonth(NOV), oldMonth(OCT), { fees: null })],
    ['원장님 없음', page({ ...NOV, doctors: [], total: c(0, 0, 0, 0, 0, 0, 0) }, null, { fates: [], fees: [] })],
  ])('AC-1901.4: %s', (_name, p) => {
    const view = injPaper(p, { ...CTX, note: '메모', savedAt: '2026-11-15 07:52' })
    expect(JSON.stringify(view)).not.toContain('주사')
  })
})

// ── 글에 묶음 이름 · 읽는 법(spec treat-rate REQ-2561 · REQ-2562, design.md '공유 약속 / injWeekText.ts') ──
describe('injPaper — 글에 묶음 이름 · 읽는 법 · 도움 함수(treat-rate)', () => {
  const NERVE = { ...CTX, groupName: '신경차단' }

  it('AC-2561.1: 요약 칸 첫째·둘째 이름은 병원 신환 {g} 치료율 · 병원 재진 {g} 치료율이고 나머지 다섯 칸 이름·값은 그대로다', () => {
    const view = injPaper(PAGE, NERVE)
    expect(view.kpis.map((k) => k.label)).toEqual(['병원 신환 신경차단 치료율', '병원 재진 신경차단 치료율', '병원 1회 신환율', '하루 재진', '일평균 진료비', '1회 진료비', '병원 총 진료비'])
    expect(view.kpis.map((k) => k.value)).toEqual(['78.5%', '72.6%', '45.1%', '34.6건', '2,205,603원', '59,487원', '57,345,679원'])
    expect(view.kpis.slice(2)).toEqual(injPaper(PAGE, CTX).kpis.slice(2))
    // 대비도 그대로
    expect(view.kpis.map((k) => k.delta)).toEqual(injPaper(PAGE, CTX).kpis.map((k) => k.delta))
    // 집계 중이어도 이름만 바뀐다
    expect(injPaper(page(PARTIAL, OCT), NERVE).kpis.map((k) => k.label)).toEqual([
      '병원 신환 신경차단 치료율',
      '병원 재진 신경차단 치료율',
      '병원 1회 신환율 (집계 중)',
      '하루 재진',
      '일평균 진료비',
      '1회 진료비',
      '병원 총 진료비',
    ])
  })

  it('AC-2561.2: 원장님 표 title = {이름} · {M}월 주차별 {g} 치료 현황, sub = · {M}월 주차별 {g} 치료 현황 — 칸 이름 열넷과 줄은 그대로다', () => {
    const [kim, park] = injPaper(PAGE, NERVE).rooms
    expect(kim.title).toBe('김하늘 원장 · 11월 주차별 신경차단 치료 현황')
    expect(kim.sub).toBe('· 11월 주차별 신경차단 치료 현황')
    expect(park.title).toBe('박바다 원장 · 11월 주차별 신경차단 치료 현황')
    expect(park.sub).toBe('· 11월 주차별 신경차단 치료 현황')
    expect(kim.columns).toEqual(COLUMNS)
    const [kimDosu, parkDosu] = injPaper(PAGE, CTX).rooms
    expect(kim.rows).toEqual(kimDosu.rows)
    expect(park.rows).toEqual(parkDosu.rows)
    expect(kim.stats).toEqual(kimDosu.stats)
    expect(kim.color).toBe(0)
    expect(park.color).toBe(1)
    const sep = injPaper(page({ ...NOV, month: '2026-09', from: '2026-09-01', to: '2026-09-30', last: '2026-09-30' }, null), NERVE)
    expect(sep.rooms[0].title).toBe('김하늘 원장 · 9월 주차별 신경차단 치료 현황')
    expect(sep.rooms[0].sub).toBe('· 9월 주차별 신경차단 치료 현황')
  })

  it('AC-2561.3: 총평 — 병원 줄은 신환 {g} 치료율 · 재진 {g} 치료율, 견주기 줄은 : 신환 {g} 치료율 · 재진 {g} 치료율이고 다른 글·값은 그대로다', () => {
    const view = injPaper(PAGE, { ...NERVE, note: '재진 상담' })
    expect(view.review.title).toBe('이달의 총평 · 11월')
    expect(view.review.lines.map(lineText)).toEqual([
      '병원: 신환 신경차단 치료율 78.5% (▲ 3.5%p) · 1회 신환율 45.1% (▲ 5.1%p) · 재진 신경차단 치료율 72.6% (▲ 2.6%p) · 하루 재진 34.6건 ▲ 4.6건 · 일평균 진료비 ▲ 32.3%',
      '김하늘 원장(진료비 가장 많음) 기준 박바다 원장: 신환 신경차단 치료율 ▼ 5.0%p · 재진 신경차단 치료율 ▼ 7.2%p · 진료비 35%',
    ])
    expect(view.review.mine).toBe('직접 쓴 말: 재진 상담')
    // 글 조각 차례 · 대비 조각은 그대로
    expect(view.review.lines[0][0]).toBe('병원: 신환 신경차단 치료율 78.5% ')
    expect(view.review.lines[0][4]).toBe(' · 재진 신경차단 치료율 72.6% ')
    expect(view.review.lines[1][0]).toBe('김하늘 원장(진료비 가장 많음) 기준 박바다 원장: 신환 신경차단 치료율 ')
    expect(view.review.lines[1][2]).toBe(' · 재진 신경차단 치료율 ')
    const dosu = injPaper(PAGE, CTX).review
    expect(view.review.lines.map((line) => line.filter((part) => typeof part !== 'string'))).toEqual(dosu.lines.map((line) => line.filter((part) => typeof part !== 'string')))
    // 집계 중 · 한 분
    expect(injPaper(page(PARTIAL, OCT), NERVE).review.lines.map(lineText)).toEqual([
      '병원: 신환 신경차단 치료율 78.5% (▲ 3.5%p) · 1회 신환율 45.1%(집계 중) · 재진 신경차단 치료율 72.6% (▲ 2.6%p) · 하루 재진 34.6건 ▲ 4.6건 · 일평균 진료비 ▲ 32.3%',
      '김하늘 원장(진료비 가장 많음) 기준 박바다 원장: 신환 신경차단 치료율 ▼ 5.0%p · 재진 신경차단 치료율 ▼ 7.2%p · 진료비 35%',
      '11월은 14일까지 불러온 숫자예요.',
    ])
    expect(injPaper(page(ONE, null), NERVE).review.lines.map(lineText)).toEqual([
      '병원: 신환 신경차단 치료율 80.0% – · 1회 신환율 44.4% – · 재진 신경차단 치료율 73.8% – · 하루 재진 30.0건 – · 일평균 진료비 –',
    ])
  })

  it('AC-2561.4: 그래프 넷 — 앞 둘은 신환 {g} 치료율 추이 · 재진 {g} 치료율 추이, 뒤 둘은 그대로, 선·눈금도 그대로다', () => {
    const view = injPaper(PAGE, NERVE)
    expect(view.charts.map((ch) => ch.name)).toEqual(['신환 신경차단 치료율 추이', '재진 신경차단 치료율 추이', '일평균 진료비 추이', '주차별 총 진료비'])
    const dosu = injPaper(PAGE, CTX).charts
    const unnamed = (ch: (typeof dosu)[number]) => ({ ...ch, name: '' })
    expect(view.charts.map(unnamed)).toEqual(dosu.map(unnamed))
  })

  it('AC-2561.5: 머리 띠 제목·꼬리표·오른쪽 · 1장 계산 줄 · 2장(원장님 비교) 글은 지금 그대로다', () => {
    const view = injPaper(PAGE, NERVE)
    expect(view.band).toEqual({
      title: '2026년 11월 주차별 치료 현황',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 2명 통합', '치료 묶음: 신경차단'],
      right: ['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-03 불러옴'],
    })
    expect(view.foot).toBe(FOOT1)
    expect(view.compare.band).toEqual({
      title: '2026년 11월 원장님 비교',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 2명', '치료 묶음: 신경차단'],
      right: ['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-03 불러옴'],
    })
    expect(view.compare.foot).toBe(FOOT2)
    expect(view.compare.side?.title).toBe('원장님 나란히')
    expect(view.compare.side?.columns).toEqual(['원장님', '신환(몫)', '재진(몫)', '하루 재진', '1회 진료비', '진료비(몫)', '일평균 진료비 전월 대비'])
    expect(view.compare.fate.title).toBe('신환이 다시 왔나')
    expect(view.compare.once.sub).toBe("· 11월 '신경차단' 받은 신환 중, 그 달 말일까지 다시 안 받음")
    expect(view.compare.fee.title).toBe('치료한 날 vs 안 한 날')
    // 2장에는 묶음 이름 든 치료율 글이 없다
    expect(JSON.stringify(view.compare)).not.toContain('신경차단 치료율')
  })

  it('AC-2561.5: 내보낸 도움 함수 injMonthRange · injBandRight · injPct · injColorOf는 1장과 같은 값을 낸다', () => {
    // 달 범위 글 = 1장 머리 띠 둘째 꼬리표
    expect(injMonthRange(NOV)).toBe('2026.11.01 ~ 2026.11.30')
    expect(injMonthRange(PARTIAL)).toBe('2026.11.01 ~ 2026.11.30 (14일까지)')
    expect(injMonthRange(PARTIAL)).toBe(injPaper(page(PARTIAL, OCT), CTX).band.chips[1])
    // 머리 띠 오른쪽 두 줄 = 1장과 같음(불러옴 · 저장)
    expect(injBandRight(CTX)).toEqual(['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-03 불러옴'])
    expect(injBandRight({ ...CTX, savedAt: '2026-11-15 07:52' })).toEqual(['통계 보고서 · 비트 숫자로 저절로 계산', '2026-11-15 07:52 저장'])
    expect(injBandRight({ ...CTX, savedAt: '2026-11-15 07:52' })).toEqual(injPaper(PAGE, { ...CTX, savedAt: '2026-11-15 07:52' }).band.right)
    // 비율 글 = 소수 한 자리 %, null이면 –
    expect(injPct((57 * 100) / 84)).toBe('67.9%')
    expect(injPct(100)).toBe('100.0%')
    expect(injPct(0)).toBe('0.0%')
    expect(injPct(null)).toBe('–')
    // 원장님 색 = 그 달 원장님 줄에서 처음 나온 차례, 없으면 원장님 수
    expect(injColorOf(NOV, '김하늘 원장')).toBe(0)
    expect(injColorOf(NOV, '박바다 원장')).toBe(1)
    expect(injColorOf(NOV, '이산 원장')).toBe(2)
    const twin = { ...PARK, total: c(1, 0, 0, 1, 0, 0, 0) }
    expect(injColorOf({ ...NOV, doctors: [KIM, PARK, twin] }, '박바다 원장')).toBe(1)
    expect(injPaper(PAGE, CTX).rooms.map((r) => r.color)).toEqual([injColorOf(NOV, '김하늘 원장'), injColorOf(NOV, '박바다 원장')])
  })

  it("AC-2562.1: guide = 읽는 법 · 신환치료율 = 그 주 신환 중 첫날 '{g}' 묶음을 받은 비율 · 재진치료율 = … · 1회 신환율 = …", () => {
    expect(injPaper(PAGE, NERVE).guide).toBe(
      "읽는 법 · 신환치료율 = 그 주 신환 중 첫날 '신경차단' 묶음을 받은 비율 · 재진치료율 = 재진 중 그날 '신경차단' 묶음을 받은 비율 · 1회 신환율 = '신경차단' 묶음을 받은 신환 중 그 달 다시 안 받은 비율",
    )
    expect(injPaper(page(PARTIAL, OCT), CTX).guide).toBe(
      "읽는 법 · 신환치료율 = 그 주 신환 중 첫날 '도수' 묶음을 받은 비율 · 재진치료율 = 재진 중 그날 '도수' 묶음을 받은 비율 · 1회 신환율 = '도수' 묶음을 받은 신환 중 그 달 다시 안 받은 비율",
    )
    // 원장님이 없어도 글은 있다(그릴지는 화면이 정함, AC-2562.2)
    const empty = injPaper(page({ ...NOV, doctors: [], total: c(0, 0, 0, 0, 0, 0, 0) }, null, { fates: [], fees: [] }), NERVE)
    expect(empty.guide).toBe(injPaper(PAGE, NERVE).guide)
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
  it("AC-8205.5 · AC-1901.2: savedAt을 주면 두 장 모두 머리 오른쪽 둘째 줄이 '{YYYY-MM-DD HH:mm} 저장'이고 나머지 머리는 그대로다", () => {
    const view = injPaper(PAGE, { ...CTX, loadedOn: '', savedAt: '2026-11-15 07:52' })
    expect(view.band).toEqual({
      title: '2026년 11월 주차별 치료 현황',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '원장님 2명 통합', '치료 묶음: 도수'],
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

// ── doctor-pick: 원장님 한 분만 보기(spec doctor-pick REQ-2722, design.md §1). X = 박바다 원장(장의 둘째 줄) ──
describe('injPaper — 원장님 한 분만 보기(ctx.only)', () => {
  const X = '박바다 원장'
  const ONLY = { ...CTX, only: X }
  // 앞 달에 박바다가 없는 장
  const OCT_NO_X: InjWeekMonth = { ...OCT, doctors: OCT.doctors.filter((d) => d.name !== X) }

  it('AC-2722.1: 1장 머리 띠 셋째 꼬리표는 {X}만 보기이고 제목 · 다른 꼬리표 · 오른쪽은 그대로다', () => {
    expect(injPaper(PAGE, ONLY).band).toEqual({
      title: '2026년 11월 주차별 치료 현황',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '박바다 원장만 보기', '치료 묶음: 도수'],
      right: ['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-03 불러옴'],
    })
  })

  it("AC-2722.1: 요약 칸 일곱은 X의 그 달 합과 X의 앞 달 합(같은 이름 줄)으로 세고, 이름은 앞말 '병원 '을 뺀다", () => {
    // 박바다 11월 15/20 · 100/150 · 1회 7/15 · 재진 150 ÷ 25일 · 15,000,000원, 10월 16/20 · 105/150 · 1회 8/16 · 150 ÷ 25일 · 10,000,000원
    expect(injPaper(PAGE, ONLY).kpis).toEqual([
      { label: '신환 도수 치료율', value: '75.0%', delta: { text: '▼ 5.0%p', dir: 'down' } },
      { label: '재진 도수 치료율', value: '66.7%', delta: { text: '▼ 3.3%p', dir: 'down' } },
      { label: '1회 신환율', value: '46.7%', delta: { text: '▼ 3.3%p', dir: 'down' } },
      { label: '하루 재진', value: '6.0건', delta: { text: '▲ 0.0건', dir: 'up' } },
      { label: '일평균 진료비', value: '600,000원', delta: { text: '▲ 50.0%', dir: 'up' } },
      { label: '1회 진료비', value: '88,235원', delta: { text: '▲ 50.0%', dir: 'up' } },
      { label: '총 진료비', value: '15,000,000원', delta: { text: '▲ 50.0%', dir: 'up' } },
    ])
  })

  it("AC-2722.1: 덜 불러온 달이면 1회 신환율 (집계 중), 앞 달에 X가 없으면 대비는 모두 '–'", () => {
    expect(injPaper(page(PARTIAL, OCT), ONLY).kpis.map((k) => k.label)).toEqual(['신환 도수 치료율', '재진 도수 치료율', '1회 신환율 (집계 중)', '하루 재진', '일평균 진료비', '1회 진료비', '총 진료비'])
    const none = injPaper(page(NOV, OCT_NO_X), ONLY)
    expect(none.kpis.map((k) => k.value)).toEqual(['75.0%', '66.7%', '46.7%', '6.0건', '600,000원', '88,235원', '15,000,000원'])
    expect(none.kpis.map((k) => k.delta)).toEqual(Array.from({ length: 7 }, () => ({ text: '–', dir: null })))
  })

  it("AC-2722.2: 총평 첫 줄 앞말은 '{X}: '이고 '(진료비 가장 많음) 기준' 줄은 없다 — 덜 불러온 달 줄 · 직접 쓴 말은 그대로", () => {
    const view = injPaper(PAGE, { ...ONLY, note: ' 상담 문구 ' })
    expect(view.review.title).toBe('이달의 총평 · 11월')
    expect(view.review.lines.map(lineText)).toEqual([
      '박바다 원장: 신환 도수 치료율 75.0% (▼ 5.0%p) · 1회 신환율 46.7% (▼ 3.3%p) · 재진 도수 치료율 66.7% (▼ 3.3%p) · 하루 재진 6.0건 ▲ 0.0건 · 일평균 진료비 ▲ 50.0%',
    ])
    expect(view.review.mine).toBe('직접 쓴 말: 상담 문구')
    expect(injPaper(page(PARTIAL, OCT), ONLY).review.lines.map(lineText)).toEqual([
      '박바다 원장: 신환 도수 치료율 75.0% (▼ 5.0%p) · 1회 신환율 46.7%(집계 중) · 재진 도수 치료율 66.7% (▼ 3.3%p) · 하루 재진 6.0건 ▲ 0.0건 · 일평균 진료비 ▲ 50.0%',
      '11월은 14일까지 불러온 숫자예요.',
    ])
    // 진료의 코드 둘이 이름 하나를 쓰는 달(같은 이름 줄 둘)에도 견주기 줄은 없다
    const twice = injPaper(page({ ...NOV, doctors: [KIM, PARK, { ...PARK, total: { ...PARK.total, amount: 1 } }] }, OCT), ONLY)
    expect(twice.review.lines).toHaveLength(1)
    expect(lineText(twice.review.lines[0])).toMatch(/^박바다 원장: /)
  })

  it('AC-2722.2: 원장님 주차 표는 X 하나(첫째 색 0 — 칸은 전체 보기의 X 표 그대로), 그래프 넷은 X 선 하나 · 범례 X', () => {
    const full = injPaper(PAGE, CTX)
    const view = injPaper(PAGE, ONLY)
    expect(view.rooms).toEqual([{ ...full.rooms[1]!, color: 0 }])
    expect(view.doctors).toEqual(['박바다'])
    expect(view.charts.map((chart) => chart.name)).toEqual(full.charts.map((chart) => chart.name))
    expect(view.charts.map((chart) => chart.series)).toEqual(full.charts.map((chart) => [chart.series[1]]))
    expect(view.charts[0]!.top).toBe(100)
    // 금액 그래프 위 = X 값 가운데 가장 큰 값 × 1.15(박바다 주차별 총 진료비 가장 큰 값 5,000,000원)
    expect(view.charts[3]!.top).toBeCloseTo(5_000_000 * 1.15)
    expect(view.charts[3]!.ticks).toEqual(['0', '288만', '575만'])
    expect(view.foot).toBe(full.foot)
    expect(view.guide).toBe(full.guide)
  })

  it('AC-2722.2: X가 장의 첫째 줄이어도 색은 0이고, 앞 달에 X가 없으면 총합 줄 전월 대비는 –', () => {
    const view = injPaper(page(NOV, OCT_NO_X), ONLY)
    expect(view.rooms.map((room) => [room.name, room.color])).toEqual([[X, 0]])
    expect(rowTexts(view.rooms[0]!.rows.at(-1)!)[5]).toBe('–')
    const kim = injPaper(PAGE, { ...CTX, only: '김하늘 원장' })
    expect(kim.rooms.map((room) => [room.name, room.color])).toEqual([['김하늘 원장', 0]])
    expect(kim.band.chips[2]).toBe('김하늘 원장만 보기')
  })

  it("AC-2722.3: 2장 머리 띠 셋째 꼬리표 {X}만 보기 · '원장님 나란히' 없음 · 신환 행방 · 1회 신환 · 치료한 날 vs 안 한 날은 X 줄만(첫째 색)", () => {
    const full = injPaper(PAGE, CTX).compare
    const view = injPaper(PAGE, ONLY).compare
    expect(view.band).toEqual({ ...full.band, chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '박바다 원장만 보기', '치료 묶음: 도수'] })
    expect(view.band.title).toBe('2026년 11월 원장님 비교')
    expect(view.side).toBeNull()
    expect(view.fate.rows).toEqual([{ ...full.fate.rows[1]!, color: 0 }])
    expect(view.once.rows.map((r) => [r.name, r.color, r.big])).toEqual([[X, 0, '46.7%']])
    expect(view.fee.rows.map((r) => [r.name, r.color, r.bars.map((b) => b.text)])).toEqual([[X, 0, ['60,000원 · 100건', '65,000원 · 50건']]])
    expect(view.foot).toBe(full.foot)
    expect(view.fate.title).toBe(full.fate.title)
    expect(view.once.title).toBe(full.once.title)
    expect(view.fee.title).toBe(full.fee.title)
  })

  it("AC-2722.3: 1회 신환 줄 끝 '병원 N%'는 병원 전체(모든 원장님) 1회 신환율 그대로다(병원 23/51 = 45.1%, X 7/15 = 46.7%)", () => {
    const view = injPaper(PAGE, ONLY).compare
    expect(view.once.rows[0]!.note).toBe("'도수' 받은 신환 15명 · 1회 7명 · 그 달 안에 다시 받음 8명 · 병원 45.1%")
    expect(view.once.rows[0]).toEqual({ ...injPaper(PAGE, CTX).compare.once.rows[1]!, color: 0 })
  })
})

// ── doctor-skip: 원장님 한 분 빼고 보기(spec doctor-skip REQ-2732, design.md §1). 원장님 셋인 달에서 박바다(가운데)를 빼면 김하늘 · 이구름 ──
describe('injPaper — 원장님 한 분 빼고 보기(ctx.skip)', () => {
  const X = '박바다 원장'
  const SKIP = { ...CTX, skip: [X] }
  // 이구름: 1회 신환 0/1 · 1/2 · 0/1 · 1/1 · 0/0 → 2/5
  const LEE = {
    name: '이구름 원장',
    weeks: [c(2, 2, 1, 10, 5, 500_000, 0), c(2, 2, 2, 10, 6, 500_000, 1), c(2, 2, 1, 10, 5, 500_000, 0), c(2, 2, 1, 10, 4, 500_000, 1), c(0, 0, 0, 0, 0, 0, 0)],
    total: c(8, 8, 5, 40, 20, 2_000_000, 2),
  }
  const LEE_OCT = { name: '이구름 원장', weeks: [], total: c(20, 10, 6, 50, 20, 2_500_000, 3) }
  const LEE_FATE: InjFate = { name: '이구름 원장', cohort: 8, same: 2, other: 3, none: 3, waiting: 0 }
  const LEE_FEE: InjFee = { name: '이구름 원장', inj: { n: 20, amount: 1_000_000 }, plain: { n: 28, amount: 1_000_000 } }
  // 병원 칸은 원장님 줄 합이 아니다(진료일수 26 — 같은 날 여러 원장님). 병원 1회 신환율 25/56 = 44.6%
  const NOV3: InjWeekMonth = { ...NOV, doctors: [KIM, PARK, LEE], total: c(26, 73, 56, 939, 673, 59_345_679, 25) }
  const OCT3: InjWeekMonth = { ...OCT, doctors: [...OCT.doctors, LEE_OCT], total: c(30, 70, 51, 950, 650, 52_500_000, 21) }
  const PAGE3 = page(NOV3, OCT3, { fates: [...FATES, LEE_FATE], fees: [...FEES, LEE_FEE] })
  // 박바다가 처음부터 없던 달(병원 칸 = 김하늘 + 이구름 줄 합, 진료일수는 병원 진료일수 26 · 30) — 전체 보기로 그리면 빼고 보기와 숫자가 같아야 한다
  const KL = page(
    { ...NOV3, doctors: [KIM, LEE], total: c(26, 53, 41, 789, 573, 44_345_679, 18) },
    { ...OCT3, doctors: [OCT.doctors[1]!, LEE_OCT], total: c(30, 50, 34, 800, 545, 42_500_000, 13) },
    { fates: [FATES[0]!, LEE_FATE], fees: [FEES[0]!, LEE_FEE] },
  )
  const chipped = (band: ReturnType<typeof injPaper>['band'], chip: string) => ({ ...band, chips: [band.chips[0], band.chips[1], chip, band.chips[3]] })

  it('AC-2732.1: 1장 · 2장 머리 띠 셋째 꼬리표는 {X} 빼고 보기이고 제목 · 다른 꼬리표 · 오른쪽은 그대로다', () => {
    const full = injPaper(PAGE3, CTX)
    const view = injPaper(PAGE3, SKIP)
    expect(view.band).toEqual({
      title: '2026년 11월 주차별 치료 현황',
      chips: ['샘플정형외과', '2026.11.01 ~ 2026.11.30', '박바다 원장 빼고 보기', '치료 묶음: 도수'],
      right: ['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-03 불러옴'],
    })
    expect(view.compare.band).toEqual(chipped(full.compare.band, '박바다 원장 빼고 보기'))
  })

  it("AC-2732.1: 요약 칸 일곱은 나머지 합(김하늘 + 이구름)과 앞 달 나머지 합으로 세고, 이름은 앞말 '병원 '을 뺀다", () => {
    // 11월 나머지 41/53 · 573/789 · 1회 18/41 · 재진 789 ÷ 26일(줄 합 33일과 병원 26일 가운데 작은 값) · 44,345,679원, 10월 나머지 34/50 · 545/800 · 13/34 · 800 ÷ 30일(45일과 30일 가운데) · 42,500,000원
    const view = injPaper(PAGE3, SKIP)
    expect(view.kpis).toEqual([
      { label: '신환 도수 치료율', value: '77.4%', delta: { text: '▲ 9.4%p', dir: 'up' } },
      { label: '재진 도수 치료율', value: '72.6%', delta: { text: '▲ 4.5%p', dir: 'up' } },
      { label: '1회 신환율', value: '43.9%', delta: { text: '▲ 5.7%p', dir: 'up' } },
      { label: '하루 재진', value: '30.3건', delta: { text: '▲ 3.7건', dir: 'up' } },
      { label: '일평균 진료비', value: '1,705,603원', delta: { text: '▲ 20.4%', dir: 'up' } },
      { label: '1회 진료비', value: '52,667원', delta: { text: '▲ 5.3%', dir: 'up' } },
      { label: '총 진료비', value: '44,345,679원', delta: { text: '▲ 4.3%', dir: 'up' } },
    ])
    expect(view.kpis).toEqual(injPaper(KL, CTX).kpis.map((k) => ({ ...k, label: k.label.replace(/^병원 /, '') })))
  })

  it("AC-2732.1: 덜 불러온 달이면 1회 신환율 (집계 중), 앞 달에 나머지 원장님이 없으면 대비는 모두 '–'", () => {
    const partial = page({ ...PARTIAL, doctors: [...PARTIAL.doctors, { ...LEE, weeks: LEE.weeks.map((w, k) => (k < 2 ? w : null)) }] }, OCT3)
    expect(injPaper(partial, SKIP).kpis.map((k) => k.label)).toEqual(['신환 도수 치료율', '재진 도수 치료율', '1회 신환율 (집계 중)', '하루 재진', '일평균 진료비', '1회 진료비', '총 진료비'])
    const onlyX: InjWeekMonth = { ...OCT, doctors: [OCT.doctors[0]!] }
    const none = injPaper(page(NOV3, onlyX), SKIP)
    expect(none.kpis.map((k) => k.value)).toEqual(injPaper(PAGE3, SKIP).kpis.map((k) => k.value))
    expect(none.kpis.map((k) => k.delta)).toEqual(Array.from({ length: 7 }, () => ({ text: '–', dir: null })))
    expect(injPaper(page(NOV3, null), SKIP).kpis.map((k) => k.delta)).toEqual(Array.from({ length: 7 }, () => ({ text: '–', dir: null })))
  })

  it("AC-2732.1: 총평 첫 줄 앞말은 '{X} 빼고: ', 나머지가 둘 이상이면 견주기 줄은 나머지끼리 — 덜 불러온 달 줄 · 직접 쓴 말은 그대로", () => {
    const view = injPaper(PAGE3, { ...SKIP, note: ' 상담 문구 ' })
    expect(view.review.title).toBe('이달의 총평 · 11월')
    expect(view.review.lines.map(lineText)).toEqual([
      '박바다 원장 빼고: 신환 도수 치료율 77.4% (▲ 9.4%p) · 1회 신환율 43.9% (▲ 5.7%p) · 재진 도수 치료율 72.6% (▲ 4.5%p) · 하루 재진 30.3건 ▲ 3.7건 · 일평균 진료비 ▲ 20.4%',
      '김하늘 원장(진료비 가장 많음) 기준 이구름 원장: 신환 도수 치료율 ▼ 17.5%p · 재진 도수 치료율 ▼ 23.8%p · 진료비 5%',
    ])
    expect(view.review.mine).toBe('직접 쓴 말: 상담 문구')
    const kl = injPaper(KL, CTX).review.lines
    expect(view.review.lines.slice(1)).toEqual(kl.slice(1))
    expect(view.review.lines[0]!.slice(1)).toEqual(kl[0]!.slice(1))
  })

  it('AC-2732.1: 원장님 주차 표 · 그래프 · 범례는 나머지 원장님만(색은 나머지 차례 0 · 1 — 칸은 전체 보기 그대로)', () => {
    const full = injPaper(PAGE3, CTX)
    const view = injPaper(PAGE3, SKIP)
    expect(view.rooms).toEqual([
      { ...full.rooms[0]!, color: 0 },
      { ...full.rooms[2]!, color: 1 },
    ])
    expect(view.doctors).toEqual(['김하늘', '이구름'])
    expect(view.charts.map((chart) => chart.series)).toEqual(full.charts.map((chart) => [chart.series[0], chart.series[2]]))
    expect(view.charts).toEqual(injPaper(KL, CTX).charts)
    expect([view.foot, view.guide]).toEqual([full.foot, full.guide])
    // 첫째 원장님을 빼면 둘째가 색 0
    const kim = injPaper(PAGE3, { ...CTX, skip: ['김하늘 원장'] })
    expect(kim.rooms.map((room) => [room.name, room.color])).toEqual([
      ['박바다 원장', 0],
      ['이구름 원장', 1],
    ])
  })

  it("AC-2732.1: 2장 '원장님 나란히'(나머지 둘 이상) · 신환 행방 · 1회 신환 · 치료한 날 진료비는 나머지만 — 몫은 나머지 합 가운데 몫, 색은 나머지 차례", () => {
    const view = injPaper(PAGE3, SKIP).compare
    const kl = injPaper(KL, CTX).compare
    expect(view.side).toEqual(kl.side)
    expect(view.side?.rows.map((row) => [row.color, row.cells[0]?.text, row.cells[1]?.text, row.cells[5]?.text])).toEqual([
      [0, '김하늘 원장', '45 (85%)', '95%'],
      [1, '이구름 원장', '8 (15%)', '5%'],
    ])
    expect(view.fate).toEqual(kl.fate)
    expect(view.fee).toEqual(kl.fee)
    expect(view.fate.rows.map((row) => [row.name, row.color])).toEqual([
      ['김하늘 원장', 0],
      ['이구름 원장', 1],
    ])
    expect(view.once.rows.map((row) => [row.name, row.color, row.big])).toEqual([
      ['김하늘 원장', 0, '44.4%'],
      ['이구름 원장', 1, '40.0%'],
    ])
    expect(view.foot).toBe(injPaper(PAGE3, CTX).compare.foot)
  })

  it("AC-2732.1: 1회 신환 줄 끝 '병원 N%'는 병원 전체(모든 원장님) 1회 신환율 그대로다(병원 25/56 = 44.6%)", () => {
    const view = injPaper(PAGE3, SKIP).compare
    expect(view.once.rows.map((row) => row.note)).toEqual([
      "'도수' 받은 신환 36명 · 1회 16명 · 그 달 안에 다시 받음 20명 · 병원 44.6%",
      "'도수' 받은 신환 5명 · 1회 2명 · 그 달 안에 다시 받음 3명 · 병원 44.6%",
    ])
  })

  it("AC-2732.1: 나머지가 한 분이면 '원장님 나란히' · 견주기 줄 없음 — 숫자는 그 한 분만 보기와 같다", () => {
    const view = injPaper(PAGE, { ...CTX, skip: ['김하늘 원장'] })
    const one = injPaper(PAGE, { ...CTX, only: X })
    expect(view.band.chips[2]).toBe('김하늘 원장 빼고 보기')
    expect(view.kpis).toEqual(one.kpis)
    expect(view.rooms).toEqual(one.rooms)
    expect(view.compare.side).toBeNull()
    expect(view.compare.fate).toEqual(one.compare.fate)
    expect(view.compare.once).toEqual(one.compare.once)
    expect(view.compare.fee).toEqual(one.compare.fee)
    expect(view.review.lines.map(lineText)).toEqual([
      '김하늘 원장 빼고: 신환 도수 치료율 75.0% (▼ 5.0%p) · 1회 신환율 46.7% (▼ 3.3%p) · 재진 도수 치료율 66.7% (▼ 3.3%p) · 하루 재진 6.0건 ▲ 0.0건 · 일평균 진료비 ▲ 50.0%',
    ])
  })

  it('AC-2732.3: 그 달에 X가 없으면 종이는 전체 보기와 같은 숫자 · 글이고 1장 · 2장 셋째 꼬리표만 {X} 빼고 보기(앞 달에 X가 있어도)', () => {
    const full = injPaper(page(NOV, OCT3), CTX)
    const view = injPaper(page(NOV, OCT3), { ...CTX, skip: ['이구름 원장'] })
    expect(view).toEqual({
      ...full,
      band: chipped(full.band, '이구름 원장 빼고 보기'),
      compare: { ...full.compare, band: chipped(full.compare.band, '이구름 원장 빼고 보기') },
    })
  })

  it("AC-2732.1: 그 달 원장님이 X뿐인 장을 받으면(부르는 쪽은 상자를 그린다) 전체 보기로 그린다 · ctx.skip이 없으면 지금과 같다", () => {
    const lone = page(ONE, OCT)
    expect(injPaper(lone, { ...CTX, skip: ['김하늘 원장'] })).toEqual(injPaper(lone, CTX))
    expect(injPaper(PAGE3, { ...CTX, skip: undefined })).toEqual(injPaper(PAGE3, CTX))
  })

  // ── doctor-check: 뺀 이름 여럿(spec doctor-check AC-2742.4, design.md §1). 원장님 넷인 달에서 박바다 · 최바람을 빼면 김하늘 · 이구름(= KL) ──
  const CHOI = {
    name: '최바람 원장',
    weeks: [c(1, 1, 1, 4, 2, 200_000, 1), c(1, 1, 1, 4, 2, 200_000, 1), c(1, 1, 1, 4, 2, 200_000, 1), c(1, 1, 1, 4, 2, 200_000, 1), c(0, 0, 0, 4, 2, 200_000, 0)],
    total: c(4, 4, 4, 20, 10, 1_000_000, 4),
  }
  const CHOI_FATE: InjFate = { name: '최바람 원장', cohort: 4, same: 1, other: 1, none: 2, waiting: 0 }
  const CHOI_FEE: InjFee = { name: '최바람 원장', inj: { n: 10, amount: 500_000 }, plain: { n: 10, amount: 500_000 } }
  // 병원 칸 진료일수 26 그대로(같은 날 여러 원장님). 병원 1회 신환율 29/60 = 48.3%
  const NOV4: InjWeekMonth = { ...NOV3, doctors: [KIM, PARK, LEE, CHOI], total: c(26, 77, 60, 959, 683, 60_345_679, 29) }
  const PAGE4 = page(NOV4, OCT3, { fates: [...FATES, LEE_FATE, CHOI_FATE], fees: [...FEES, LEE_FEE, CHOI_FEE] })
  const TWO = '박바다 원장 · 최바람 원장'

  it("AC-2742.4: 뺀 이름 둘 — 1장 · 2장 셋째 꼬리표는 '{뺀 이름들} 빼고 보기'(' · '로 잇는다), 요약 칸은 남은 원장님 합(앞말 '병원 ' 없음, 진료일수는 병원 진료일수를 넘지 않음)", () => {
    const view = injPaper(PAGE4, { ...CTX, skip: [X, '최바람 원장'] })
    const kl = injPaper(KL, CTX)
    expect(view.band).toEqual(chipped(kl.band, `${TWO} 빼고 보기`))
    expect(view.compare.band).toEqual(chipped(kl.compare.band, `${TWO} 빼고 보기`))
    expect(view.kpis).toEqual(kl.kpis.map((k) => ({ ...k, label: k.label.replace(/^병원 /, '') })))
  })

  it("AC-2742.4: 뺀 이름 둘 — 총평 첫 줄 앞말은 '{뺀 이름들} 빼고: ', 견주기 줄 · 주차 표 · 그래프 · 2장은 남은 원장님끼리(색은 남은 차례), 1회 신환 '병원 N%'는 병원 전체", () => {
    const view = injPaper(PAGE4, { ...CTX, skip: [X, '최바람 원장'] })
    const kl = injPaper(KL, CTX)
    expect(lineText(view.review.lines[0]!)).toBe(
      `${TWO} 빼고: 신환 도수 치료율 77.4% (▲ 9.4%p) · 1회 신환율 43.9% (▲ 5.7%p) · 재진 도수 치료율 72.6% (▲ 4.5%p) · 하루 재진 30.3건 ▲ 3.7건 · 일평균 진료비 ▲ 20.4%`,
    )
    expect(view.review.lines[0]!.slice(1)).toEqual(kl.review.lines[0]!.slice(1))
    expect(view.review.lines.slice(1)).toEqual(kl.review.lines.slice(1))
    expect([view.rooms, view.doctors, view.charts]).toEqual([kl.rooms, kl.doctors, kl.charts])
    expect(view.rooms.map((room) => [room.name, room.color])).toEqual([
      ['김하늘 원장', 0],
      ['이구름 원장', 1],
    ])
    expect([view.compare.side, view.compare.fate, view.compare.fee]).toEqual([kl.compare.side, kl.compare.fate, kl.compare.fee])
    expect(view.compare.once.rows.map((row) => row.note)).toEqual([
      "'도수' 받은 신환 36명 · 1회 16명 · 그 달 안에 다시 받음 20명 · 병원 48.3%",
      "'도수' 받은 신환 5명 · 1회 2명 · 그 달 안에 다시 받음 3명 · 병원 48.3%",
    ])
  })

  it("AC-2742.4: 꼬리표 · 앞말의 이름 차례는 받은 차례 그대로, 남은 원장님이 한 분이면 숫자는 그 한 분만 보기와 같고 견주기 줄 · '원장님 나란히'는 없다", () => {
    expect(injPaper(PAGE4, { ...CTX, skip: ['최바람 원장', X] }).band.chips[2]).toBe('최바람 원장 · 박바다 원장 빼고 보기')
    const view = injPaper(PAGE3, { ...CTX, skip: [X, '이구름 원장'] })
    const one = injPaper(PAGE3, { ...CTX, only: '김하늘 원장' })
    expect(view.band.chips[2]).toBe('박바다 원장 · 이구름 원장 빼고 보기')
    expect([view.kpis, view.rooms, view.charts]).toEqual([one.kpis, one.rooms, one.charts])
    expect(view.compare.side).toBeNull()
    expect([view.compare.fate, view.compare.once, view.compare.fee]).toEqual([one.compare.fate, one.compare.once, one.compare.fee])
    expect(view.review.lines.map(lineText)).toEqual(one.review.lines.map((line) => lineText(line).replace(/^김하늘 원장: /, '박바다 원장 · 이구름 원장 빼고: ')))
    expect(view.review.lines).toHaveLength(1)
  })

  it("AC-2742.4: 그 달에 뺀 이름이 하나도 없으면 '전체'와 같은 숫자에 꼬리표만 '{뺀 이름들} 빼고 보기', 그 달 원장님이 모두 뺀 이름이면 전체 보기, 빈 목록이면 지금과 같다", () => {
    const full = injPaper(page(NOV, OCT3), CTX)
    const view = injPaper(page(NOV, OCT3), { ...CTX, skip: ['이구름 원장', '최바람 원장'] })
    expect(view).toEqual({
      ...full,
      band: chipped(full.band, '이구름 원장 · 최바람 원장 빼고 보기'),
      compare: { ...full.compare, band: chipped(full.compare.band, '이구름 원장 · 최바람 원장 빼고 보기') },
    })
    expect(injPaper(PAGE, { ...CTX, skip: ['김하늘 원장', X] })).toEqual(injPaper(PAGE, CTX))
    expect(injPaper(PAGE3, { ...CTX, skip: [] })).toEqual(injPaper(PAGE3, CTX))
  })

  // ── 1장 '맨 위 요약' 병원 전체(spec stats-board REQ-10055, design.md §35): ctx.hospitalKpis = true면 요약 칸 일곱만 거르기 전 장(병원 합 · 앞 달 병원 합, 앞말 '병원 ') ──
  describe('REQ-10055: 맨 위 요약 병원 전체(ctx.hospitalKpis)', () => {
    const HOSPITAL = { hospitalKpis: true } as const
    const ON = <C extends typeof CTX>(ctx: C) => ({ ...ctx, ...HOSPITAL })
    // 요약 칸을 뺀 나머지(머리 띠 · 총평 · 표 · 그래프 · 2장 등)
    const restOf = (view: ReturnType<typeof injPaper>) => ({ ...view, kpis: [] })
    const HOSPITAL_LABELS = ['병원 신환 도수 치료율', '병원 재진 도수 치료율', '병원 1회 신환율', '하루 재진', '일평균 진료비', '1회 진료비', '병원 총 진료비']
    const partial3 = page({ ...PARTIAL, doctors: [...PARTIAL.doctors, { ...LEE, weeks: LEE.weeks.map((w, k) => (k < 2 ? w : null)) }] }, OCT3)
    // [장, 뺀 · 한 분 보기 ctx] — 뺀 이름 하나 · 둘 · 남은 원장님 한 분 · 한 분만 보기 · 덜 불러온 달(빼고 · 한 분) · 앞 달 없음 · 앞 달에 남은 원장님 없음
    const CASES: [string, InjWeekPage, typeof CTX & { skip?: readonly string[]; only?: string }][] = [
      ['뺀 이름 하나', PAGE3, SKIP],
      ['뺀 이름 둘', PAGE4, { ...CTX, skip: [X, '최바람 원장'] }],
      ['남은 원장님 한 분', PAGE3, { ...CTX, skip: [X, '이구름 원장'] }],
      ['한 분만 보기', PAGE, { ...CTX, only: X }],
      ['덜 불러온 달 · 빼고 보기', partial3, SKIP],
      ['덜 불러온 달 · 한 분만 보기', page(PARTIAL, OCT), { ...CTX, only: X }],
      ['앞 달 없음', page(NOV3, null), SKIP],
      ['앞 달에 남은 원장님 없음', page(NOV3, { ...OCT, doctors: [OCT.doctors[0]!] }), SKIP],
    ]

    it.each(CASES)("AC-10055.1: (%s) 요약 칸 일곱은 skip · only 없는 같은 장의 요약 칸과 같다(이름 · 값 · 대비)", (_name, p, ctx) => {
      expect(injPaper(p, ON(ctx)).kpis).toEqual(injPaper(p, { ...ctx, skip: undefined, only: undefined }).kpis)
      expect(injPaper(p, ON(ctx)).kpis).toEqual(injPaper(p, CTX).kpis)
    })

    it("AC-10055.1: 이름 앞말 '병원 '이고 값은 병원 합 — 남은 합(44,345,679원)이 아니라 병원 합 59,345,679원 · 앞 달 병원 합과 견줌", () => {
      const view = injPaper(PAGE3, ON(SKIP))
      expect(view.kpis.map((k) => k.label)).toEqual(HOSPITAL_LABELS)
      expect(view.kpis.at(-1)).toEqual({ label: '병원 총 진료비', value: '59,345,679원', delta: { text: '▲ 13.0%', dir: 'up' } })
      expect(injPaper(PAGE3, SKIP).kpis.at(-1)!.value).toBe('44,345,679원')
      // 한 분만 보기도 병원 합(57,345,679원)
      expect(injPaper(PAGE, ON({ ...CTX, only: X })).kpis.at(-1)!.value).toBe('57,345,679원')
      // 앞 달에 남은 원장님이 없어도 앞 달 병원 합과 견준다(대비가 '–'가 아님)
      expect(injPaper(page(NOV3, { ...OCT, doctors: [OCT.doctors[0]!] }), ON(SKIP)).kpis.at(-1)!.delta).toEqual({ text: '▲ 18.7%', dir: 'up' })
    })

    it("AC-10055.1: 덜 불러온 달이면 '병원 1회 신환율 (집계 중)' · 총 진료비 '견주지 않아요' 글 그대로, 앞 달이 없으면 대비는 모두 '–'", () => {
      const view = injPaper(page(PARTIAL, OCT), ON({ ...CTX, only: X }))
      expect(view.kpis.map((k) => k.label)).toEqual(['병원 신환 도수 치료율', '병원 재진 도수 치료율', '병원 1회 신환율 (집계 중)', '하루 재진', '일평균 진료비', '1회 진료비', '병원 총 진료비'])
      expect(view.kpis[2]!.delta).toEqual({ text: '– (이번 달은 말일 뒤에 굳어요)', dir: null })
      expect(view.kpis.at(-1)!.delta).toEqual({ text: '– (14일까지라 견주지 않아요)', dir: null })
      expect(injPaper(page(NOV3, null), ON(SKIP)).kpis.map((k) => k.delta)).toEqual(Array.from({ length: 7 }, () => ({ text: '–', dir: null })))
    })

    it('AC-10055.1: hospitalKpis가 없거나 false면 지금 그대로(남은 줄 합 · 앞말 없음), 뺀 이름이 없는 장 · 전체 보기에서는 true여도 종이 전체가 같다', () => {
      for (const [, p, ctx] of CASES) expect(injPaper(p, { ...ctx, hospitalKpis: false })).toEqual(injPaper(p, ctx))
      expect(injPaper(PAGE3, { ...SKIP, hospitalKpis: false }).kpis.map((k) => k.label)).toEqual(HOSPITAL_LABELS.map((label) => label.replace(/^병원 /, '')))
      expect(injPaper(PAGE3, ON(CTX))).toEqual(injPaper(PAGE3, CTX))
      expect(injPaper(page(NOV, OCT3), ON({ ...CTX, skip: ['이구름 원장'] }))).toEqual(injPaper(page(NOV, OCT3), { ...CTX, skip: ['이구름 원장'] }))
      expect(injPaper(page(ONE, OCT), ON({ ...CTX, skip: ['김하늘 원장'] }))).toEqual(injPaper(page(ONE, OCT), CTX))
    })

    it.each(CASES)('AC-10055.2: (%s) 요약 칸 밖(머리 띠 · 총평 · 원장님 표 · 그래프 · 범례 · 2장)은 hospitalKpis가 있고 없고가 같다', (_name, p, ctx) => {
      expect(restOf(injPaper(p, ON(ctx)))).toEqual(restOf(injPaper(p, ctx)))
    })

    it("AC-10055.2: 꼬리표 '{뺀 이름} 빼고 보기' · 총평 첫 줄 숫자(남은 합) · 표 줄은 남은 원장님 그대로다", () => {
      const view = injPaper(PAGE3, ON(SKIP))
      expect(view.band.chips[2]).toBe('박바다 원장 빼고 보기')
      expect(lineText(view.review.lines[0]!)).toBe(
        '박바다 원장 빼고: 신환 도수 치료율 77.4% (▲ 9.4%p) · 1회 신환율 43.9% (▲ 5.7%p) · 재진 도수 치료율 72.6% (▲ 4.5%p) · 하루 재진 30.3건 ▲ 3.7건 · 일평균 진료비 ▲ 20.4%',
      )
      expect(view.rooms.map((room) => room.name)).toEqual(['김하늘 원장', '이구름 원장'])
      expect(view.compare.side?.rows.map((row) => row.cells[0]?.text)).toEqual(['김하늘 원장', '이구름 원장'])
    })
  })

  // ── 1장 맨 위 돈 세 칸 = 매출 탭(spec stats-board REQ-10056, design.md §36): 요약 칸이 병원 전체면 ctx.hospitalSales로 돈 세 칸 · 계산 글 끝 한 문장 ──
  describe('REQ-10056: 맨 위 돈 세 칸 = 매출 탭(ctx.hospitalSales)', () => {
    const SALES_FOOT = '맨 위 병원 진료비 세 칸(일평균 진료비 · 1회 진료비 · 병원 총 진료비) = 매출 탭과 같은 셈(진료의가 없는 돈도 넣어요 · 일평균 = ÷ 진료한 날 · 1회 = ÷ 접수 건수)'
    const NONE_DELTA = { text: '–', dir: null }
    type Sales = { total: number; daily: number; perVisit: number | null }
    const NOW: Sales = { total: 60_000_000, daily: 2_500_000, perVisit: 98_765 }
    const BEFORE: Sales = { total: 50_000_000, daily: 2_000_000, perVisit: 100_000 }
    type Ctx = typeof CTX & { skip?: readonly string[]; only?: string; hospitalKpis?: boolean }
    const withSales = (ctx: Ctx, before: Sales | null = BEFORE, now: Sales = NOW) => ({ ...ctx, hospitalSales: { now, before } })
    const moneyOf = (view: ReturnType<typeof injPaper>) => view.kpis.slice(4)
    // 돈 세 칸 · 계산 글을 뺀 나머지(요약 칸 넷 · 머리 띠 · 총평 · 표 · 그래프 · 2장 등)
    const restOf = (view: ReturnType<typeof injPaper>) => ({ ...view, kpis: view.kpis.slice(0, 4), foot: '' })
    // 요약 칸이 병원 전체(앞말 '병원 ')인 장 · ctx: 전체 보기 · 뺀 이름이 그 달에 없음 · 병원 전체 고르기(뺀 이름 하나 · 둘 · 한 분만 보기)
    const HOSPITAL: [string, InjWeekPage, Ctx][] = [
      ['전체 보기', PAGE3, CTX],
      ['뺀 이름이 그 달에 없음', page(NOV, OCT3), { ...CTX, skip: ['이구름 원장'] }],
      ['병원 전체 · 뺀 이름 하나', PAGE3, { ...SKIP, hospitalKpis: true }],
      ['병원 전체 · 뺀 이름 둘', PAGE4, { ...CTX, skip: [X, '최바람 원장'], hospitalKpis: true }],
      ['병원 전체 · 한 분만 보기', PAGE, { ...CTX, only: X, hospitalKpis: true }],
    ]

    it.each(HOSPITAL)("AC-10056.2: (%s) 돈 세 칸 값 · 대비는 hospitalSales(now · before) — 칸 이름 '일평균 진료비' · '1회 진료비' · '병원 총 진료비' 그대로", (_name, p, ctx) => {
      expect(moneyOf(injPaper(p, withSales(ctx)))).toEqual([
        { label: '일평균 진료비', value: '2,500,000원', delta: { text: '▲ 25.0%', dir: 'up' } },
        { label: '1회 진료비', value: '98,765원', delta: { text: '▼ 1.2%', dir: 'down' } },
        { label: '병원 총 진료비', value: '60,000,000원', delta: { text: '▲ 20.0%', dir: 'up' } },
      ])
      expect(injPaper(p, withSales(ctx)).kpis.map((k) => k.label)).toEqual(injPaper(p, ctx).kpis.map((k) => k.label))
    })

    it.each(HOSPITAL)('AC-10056.2: (%s) 계산 글 끝에 매출 탭 한 문장, 나머지(요약 칸 넷 · 머리 띠 · 총평 · 원장님 표 · 그래프 · 2장)는 hospitalSales가 없을 때와 같다', (_name, p, ctx) => {
      const view = injPaper(p, withSales(ctx))
      const plain = injPaper(p, ctx)
      expect(view.foot).toBe(`${plain.foot} · ${SALES_FOOT}`)
      expect(restOf(view)).toEqual(restOf(plain))
    })

    it("AC-10056.2: before가 null이면 돈 세 칸 대비는 '–', now.perVisit이 null이면 1회 진료비는 '–'(대비도 '–')", () => {
      expect(moneyOf(injPaper(PAGE3, withSales(CTX, null))).map((k) => k.delta)).toEqual([NONE_DELTA, NONE_DELTA, NONE_DELTA])
      expect(moneyOf(injPaper(PAGE3, withSales(CTX, BEFORE, { ...NOW, perVisit: null })))[1]).toEqual({ label: '1회 진료비', value: '–', delta: NONE_DELTA })
      expect(moneyOf(injPaper(PAGE3, withSales(CTX, { ...BEFORE, perVisit: null })))[1]).toEqual({ label: '1회 진료비', value: '98,765원', delta: NONE_DELTA })
    })

    it("AC-10056.2: 덜 불러온 달이면 총 진료비 대비는 '– (14일까지라 견주지 않아요)' 그대로이고 일평균 · 1회는 before와 견준다", () => {
      const money = moneyOf(injPaper(page(PARTIAL, OCT), withSales(CTX)))
      expect(money[2]).toEqual({ label: '병원 총 진료비', value: '60,000,000원', delta: { text: '– (14일까지라 견주지 않아요)', dir: null } })
      expect(money[0]!.delta).toEqual({ text: '▲ 25.0%', dir: 'up' })
    })

    it('AC-10056.3: 요약 칸이 병원 전체가 아니면(체크한 원장님만으로 뺀 장 · 한 분만 보기) hospitalSales가 있어도 종이 전체가 지금과 같다', () => {
      const cases: [InjWeekPage, Ctx][] = [
        [PAGE3, SKIP],
        [PAGE4, { ...CTX, skip: [X, '최바람 원장'] }],
        [PAGE3, { ...SKIP, hospitalKpis: false }],
        [PAGE, { ...CTX, only: X }],
        [page(PARTIAL, OCT), { ...CTX, only: X }],
      ]
      for (const [p, ctx] of cases) expect(injPaper(p, withSales(ctx))).toEqual(injPaper(p, ctx))
    })

    it('AC-10056.3: hospitalSales가 없으면(undefined) 지금과 같다', () => {
      for (const [, p, ctx] of HOSPITAL) expect(injPaper(p, { ...ctx, hospitalSales: undefined })).toEqual(injPaper(p, ctx))
    })
  })
})

describe('injViewChip — 머리 띠 셋째 꼬리표(원장님 칸)', () => {
  it('AC-2732.1 · AC-2732.2: 한 분만 보기 {X}만 보기, 빼고 보기 {X} 빼고 보기, 전체면 null', () => {
    expect(injViewChip(CTX)).toBeNull()
    expect(injViewChip({ ...CTX, only: '박바다 원장' })).toBe('박바다 원장만 보기')
    expect(injViewChip({ ...CTX, skip: ['박바다 원장'] })).toBe('박바다 원장 빼고 보기')
  })

  it("AC-2742.4: 뺀 이름 여럿이면 '{이름들} 빼고 보기'(받은 차례 · ' · '로 잇는다), 빈 목록이면 null", () => {
    expect(injViewChip({ ...CTX, skip: ['이지영', '김병진원장님'] })).toBe('이지영 · 김병진원장님 빼고 보기')
    expect(injViewChip({ ...CTX, skip: ['박바다 원장', '이구름 원장', '최바람 원장'] })).toBe('박바다 원장 · 이구름 원장 · 최바람 원장 빼고 보기')
    expect(injViewChip({ ...CTX, skip: [] })).toBeNull()
  })
})
