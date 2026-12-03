import { describe, expect, it } from 'vitest'
import type { InjCell, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import { INJ_KPI_LEAD, INJ_THIN, injPaper, lineText, type InjRow, type InjTd } from './injWeekText'

// 주차별 주사치료 현황 종이 글자 (spec inj-week REQ-8403 AC-8403.1~AC-8403.8, design.md §5). 이름·숫자는 모두 시험 안에서 지은 가짜다.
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
const PAGE: InjWeekPage = { month: NOV, previous: OCT, fates: [], fees: null }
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

describe('injPaper', () => {
  it('AC-8403.1: 머리 — 제목 · 병원 · 달 범위 · 원장님 N명 통합 · 주사 묶음 / 오른쪽 두 줄', () => {
    const view = injPaper(PAGE, CTX)
    expect(view.title).toBe('2026년 11월 주차별 주사치료 현황')
    expect(view.sub).toBe('샘플정형외과 · 2026.11.01 ~ 2026.11.30 · 원장님 2명 통합 · 주사 묶음: 주사')
    expect(view.right).toEqual(['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-03 불러옴'])
  })

  it('AC-8403.1: 말일까지 못 불러온 달은 (N일까지), 원장님 한 분이면 통합이 없다', () => {
    expect(injPaper({ month: PARTIAL, previous: OCT, fates: [], fees: null }, CTX).sub).toBe('샘플정형외과 · 2026.11.01 ~ 2026.11.30 (14일까지) · 원장님 2명 통합 · 주사 묶음: 주사')
    expect(injPaper({ month: ONE, previous: null, fates: [], fees: null }, { ...CTX, groupName: '신경차단' }).sub).toBe('샘플정형외과 · 2026.11.01 ~ 2026.11.30 · 원장님 1명 · 주사 묶음: 신경차단')
    const sep = injPaper({ month: { ...NOV, month: '2026-09', from: '2026-09-01', to: '2026-09-30', last: '2026-09-30' }, previous: null, fates: [], fees: null }, CTX)
    expect(sep.title).toBe('2026년 9월 주차별 주사치료 현황')
    expect(sep.sub).toContain('2026.09.01 ~ 2026.09.30 ·')
  })

  it('AC-8403.2: 요약 칸 여섯 — 이름 · 값 · 전월 대비(방향)', () => {
    const view = injPaper(PAGE, CTX)
    expect(INJ_KPI_LEAD).toBe('전월 대비 ')
    expect(view.kpis).toEqual([
      { label: '병원 신환주사율', value: '78.5%', delta: { text: '(▲ 3.5%p)', dir: 'up' } },
      { label: '병원 재진주사율', value: '72.6%', delta: { text: '(▲ 2.6%p)', dir: 'up' } },
      { label: '하루 재진', value: '34.6건', delta: { text: '▲ 4.6건', dir: 'up' } },
      { label: '일평균 진료비', value: '2,205,603원', delta: { text: '▲ 32.3%', dir: 'up' } },
      { label: '1회 진료비', value: '59,487원', delta: { text: '▲ 14.2%', dir: 'up' } },
      { label: '병원 총 진료비', value: '57,345,679원', delta: { text: '▲ 14.7%', dir: 'up' } },
    ])
  })

  it('AC-8403.2: 앞 달이 없으면 대비는 모두 –, 줄어든 것은 ▼', () => {
    const none = injPaper({ month: NOV, previous: null, fates: [], fees: null }, CTX)
    expect(none.kpis.map((k) => k.delta)).toEqual(Array.from({ length: 6 }, () => ({ text: '–', dir: null })))
    const bigger: InjWeekMonth = { ...OCT, total: c(20, 50, 45, 1000, 900, 80_000_000) }
    expect(injPaper({ month: NOV, previous: bigger, fates: [], fees: null }, CTX).kpis.map((k) => k.delta)).toEqual([
      { text: '(▼ 11.5%p)', dir: 'down' },
      { text: '(▼ 17.4%p)', dir: 'down' },
      { text: '▼ 15.4건', dir: 'down' },
      { text: '▼ 44.9%', dir: 'down' },
      { text: '▼ 21.9%', dir: 'down' },
      { text: '▼ 28.3%', dir: 'down' },
    ])
  })

  it('AC-8403.2: 나눌 수가 0이면 그 값과 대비는 –', () => {
    const empty: InjWeekMonth = { ...NOV, doctors: [], total: c(0, 0, 0, 0, 0, 0) }
    const view = injPaper({ month: empty, previous: OCT, fates: [], fees: null }, CTX)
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
    expect(injPaper({ month: NOV, previous: prevZero, fates: [], fees: null }, CTX).kpis.map((k) => k.delta.text)).toEqual(['–', '–', '–', '–', '–', '–'])
  })

  it('AC-8403.2: 끝까지 못 불러온 달의 총 진료비는 견주지 않는다', () => {
    const view = injPaper({ month: PARTIAL, previous: OCT, fates: [], fees: null }, CTX)
    expect(view.kpis[5]).toEqual({ label: '병원 총 진료비', value: '57,345,679원', delta: { text: '– (14일까지라 견주지 않아요)', dir: null } })
    expect(view.kpis[0].delta).toEqual({ text: '(▲ 3.5%p)', dir: 'up' })
  })

  it('AC-8403.3: 원장님 머리 · 오른쪽 요약 · 표 머리', () => {
    const [kim, park] = injPaper(PAGE, CTX).rooms
    expect(kim.title).toBe('김하늘 원장 · 11월 주차별 주사치료 현황')
    expect(kim.summary).toBe('하루 재진 30.0건 · 1회 진료비 53,332원')
    expect(park.summary).toBe('하루 재진 6.0건 · 1회 진료비 88,235원')
    expect(kim.columns).toEqual(['구분', '진료일수', '신환', '신환 주사', '신환주사율', '신환 전주 대비', '재진', '재진 주사', '재진주사율', '재진 전주 대비', '총 진료비', '일평균 진료비'])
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
    const [kim] = injPaper({ month: PARTIAL, previous: OCT, fates: [], fees: null }, CTX).rooms
    expect(kim.rows.slice(2, 5)).toEqual([
      { kind: 'wait', label: '3주차 (11/15~11/21)', text: '아직 불러오지 않았어요' },
      { kind: 'wait', label: '4주차 (11/22~11/28)', text: '아직 불러오지 않았어요' },
      { kind: 'wait', label: '5주차 (11/29~11/30)', text: '아직 불러오지 않았어요' },
    ])
    expect(kim.rows.map((r) => r.kind)).toEqual(['week', 'week', 'wait', 'wait', 'wait', 'total'])
  })

  it('AC-8403.3: 앞 달이 없거나 같은 이름 줄이 없으면 총합 대비는 –, 나눌 수 0이면 요약·일평균 –', () => {
    const none = injPaper({ month: NOV, previous: null, fates: [], fees: null }, CTX).rooms[0]
    expect(rowTexts(none.rows[5])[5]).toBe('–')
    expect(rowTexts(none.rows[5])[9]).toBe('–')
    const renamed: InjWeekMonth = { ...OCT, doctors: [{ name: '이산 원장', weeks: [], total: c(25, 40, 28, 750, 525, 40_000_000) }] }
    const other = injPaper({ month: NOV, previous: renamed, fates: [], fees: null }, CTX).rooms[0]
    expect([rowTexts(other.rows[5])[5], rowTexts(other.rows[5])[9]]).toEqual(['–', '–'])
    // 진료비만 있고 환자·날이 없는 진료의
    const payOnly = { name: '진료의 미지정', weeks: NOV_WEEKS.map(() => c(0, 0, 0, 0, 0, 0)), total: c(0, 0, 0, 0, 0, 120_000) }
    const room = injPaper({ month: { ...NOV, doctors: [KIM, PARK, payOnly] }, previous: OCT, fates: [], fees: null }, CTX).rooms[2]
    expect(room.summary).toBe('하루 재진 – · 1회 진료비 –')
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
    const week = kim.rows[0]
    if (week.kind !== 'week') throw new Error('주차 줄')
    expect(week.cells[4]).toMatchObject({ text: '75.0%', rate: true })
    const third = kim.rows[2]
    if (third.kind !== 'week') throw new Error('주차 줄')
    expect(third.cells[5]).toEqual({ text: '(▲ 5.0%p)', dir: 'up' })
    expect(third.cells[9]).toEqual({ text: '(＝ 0.0%p)', dir: 'same' })
  })

  it('AC-8403.5: 총평 — 병원 줄 · 기준 원장님 견주기 · 덜 불러온 달 · 직접 쓴 말', () => {
    const view = injPaper({ month: PARTIAL, previous: OCT, fates: [], fees: null }, { ...CTX, note: '  재진 상담 문구 다시 정하기 \n' })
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

  it('AC-8403.5: 쓴 말이 비었으면 그 줄이 없고, 한 분이면 견주기 줄이 없으며, 기준은 진료비가 가장 많은 분(같으면 앞 줄)', () => {
    const full = injPaper(PAGE, { ...CTX, note: '   ' })
    expect(full.review.mine).toBeNull()
    expect(full.review.lines).toHaveLength(2)
    const one = injPaper({ month: ONE, previous: null, fates: [], fees: null }, CTX)
    expect(one.review.lines.map(lineText)).toEqual(['병원: 신환주사율 80.0% – · 재진주사율 73.8% – · 하루 재진 30.0건 – · 일평균 진료비 –'])
    // 박바다가 진료비가 더 많으면 기준이 바뀐다 · 같으면 줄 차례가 앞인 분
    const richPark = { ...PARK, total: { ...PARK.total, amount: 50_000_000 } }
    expect(lineText(injPaper({ month: { ...NOV, doctors: [KIM, richPark] }, previous: OCT, fates: [], fees: null }, CTX).review.lines[1])).toBe(
      '박바다 원장(진료비 가장 많음) 기준 김하늘 원장: 신환주사율 ▲ 5.0%p · 재진주사율 ▲ 7.2%p · 진료비 85%',
    )
    const tiePark = { ...PARK, total: { ...PARK.total, amount: KIM.total.amount } }
    expect(lineText(injPaper({ month: { ...NOV, doctors: [KIM, tiePark] }, previous: OCT, fates: [], fees: null }, CTX).review.lines[1])).toMatch(/^김하늘 원장\(진료비 가장 많음\) 기준 박바다 원장: .* · 진료비 100%$/)
  })

  it('AC-8403.6: 원장님 나란히 표(몫·전월 대비는 같은 이름 줄)와 아래 글', () => {
    const side = injPaper(PAGE, CTX).side
    expect(side?.title).toBe('원장님 나란히 · 11월')
    expect(side?.columns).toEqual(['원장님', '신환(몫)', '재진(몫)', '하루 재진', '1회 진료비', '진료비(몫)', '일평균 진료비 전월 대비'])
    expect(side?.rows.map((r) => r.map(tdText))).toEqual([
      ['김하늘 원장', '45 (69%)', '749 (83%)', '30.0건', '53,332원', '74%', '▲ 5.9%'],
      ['박바다 원장', '20 (31%)', '150 (17%)', '6.0건', '88,235원', '26%', '▲ 50.0%'],
    ])
    expect(side?.rows[0][6]).toEqual({ text: '▲ 5.9%', dir: 'up' })
    expect(side?.foot).toBe("신환이 다시 오는지는 [원장님별] 탭 '원장님별 진료 › 신환 재방문'에서 봐요.")
  })

  it('AC-8403.6: 한 분이면 표가 없고, 병원 합이 0이면 몫은 –, 앞 달 같은 이름이 없으면 전월 대비 –', () => {
    expect(injPaper({ month: ONE, previous: OCT, fates: [], fees: null }, CTX).side).toBeNull()
    const zero: InjWeekMonth = { ...NOV, doctors: [{ ...KIM, total: c(0, 0, 0, 0, 0, 0) }, { ...PARK, total: c(0, 0, 0, 0, 0, 0) }], total: c(0, 0, 0, 0, 0, 0) }
    expect(injPaper({ month: zero, previous: null, fates: [], fees: null }, CTX).side?.rows.map((r) => r.map(tdText))).toEqual([
      ['김하늘 원장', '0 (–)', '0 (–)', '–', '–', '–', '–'],
      ['박바다 원장', '0 (–)', '0 (–)', '–', '–', '–', '–'],
    ])
    const onlyKim: InjWeekMonth = { ...OCT, doctors: [OCT.doctors[1]] }
    expect(injPaper({ month: NOV, previous: onlyKim, fates: [], fees: null }, CTX).side?.rows.map((r) => tdText(r[6]))).toEqual(['▲ 5.9%', '–'])
  })

  it('AC-8403.7: 그래프 넷 — 이름 · 원장님별 선 · 가로축 N주 · 주사율 위 100', () => {
    const view = injPaper(PAGE, CTX)
    expect(view.doctors).toEqual(['김하늘 원장', '박바다 원장'])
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

  it('AC-8403.7: 금액 그래프의 위 = 가장 큰 값 × 1.15, 눈금 0 · 가운데 · 위(만 원 반올림)', () => {
    const [, , daily, weekly] = injPaper(PAGE, CTX).charts
    expect(weekly.top).toBeCloseTo(12_345_679 * 1.15, 6)
    expect(weekly.ticks).toEqual(['0', '710만', '1,420만'])
    expect(daily.top).toBeCloseTo(2_057_613 * 1.15, 6)
    expect(daily.ticks).toEqual(['0', '118만', '237만'])
  })

  it('AC-8403.7: 불러오지 않은 주차는 점이 없고, 금액이 모두 0이면 눈금은 0', () => {
    const view = injPaper({ month: PARTIAL, previous: OCT, fates: [], fees: null }, CTX)
    expect(view.charts[0].series[0]).toEqual([75, 100, null, null, null])
    expect(view.charts[3].series[1]).toEqual([2_000_000, 3_000_000, null, null, null])
    expect(view.charts[3].top).toBeCloseTo(12_000_000 * 1.15, 6)
    const zero: InjWeekMonth = { ...NOV, doctors: [{ name: '김하늘 원장', weeks: NOV_WEEKS.map(() => c(0, 0, 0, 0, 0, 0)), total: c(0, 0, 0, 0, 0, 0) }], total: c(0, 0, 0, 0, 0, 0) }
    const flat = injPaper({ month: zero, previous: null, fates: [], fees: null }, CTX).charts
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
