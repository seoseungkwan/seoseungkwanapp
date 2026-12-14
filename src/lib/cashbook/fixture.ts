import { addMonths, eachDay, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { CashCode, CashData, CashDay, CashFixed, CashGroup, CashItem, CashLine, CashReceipt, CashRecipe, CashSpend, CashUse } from '@/types/cashbook'
import { MATERIAL_ITEM } from './items'

// 지어낸 2026-05 ~ 2026-12 자료(시험 · 화면 확인용). 승인 시안(docs/mockups/cashbook)의 예시 숫자와 비슷하게 맞췄고, 병원 · 환자 · 거래처와 상관없다.
// 2026-11은 다 찬 달, 2026-12는 급여 없는 이번 달(12월 13일까지)이다. 부를 때마다 새로 만들어 시험이 고쳐도 서로 섞이지 않는다

export const SAMPLE_TODAY = '2026-12-14'
const LAST_DAY = '2026-12-13' // 매출이 들어온 마지막 날

// 달마다: 비급여 · 환자가 낸 급여 진료비 · 공단에서 받을 돈 · 재고 탭에서 산 재료 · 광고비 · 급여(없으면 null)
type SampleMonth = { month: string; split: [number, number, number]; material: number; ad: number; pay: [cost: number, count: number] | null }
const MONTHS: readonly SampleMonth[] = [
  { month: '2026-05', split: [86_000_000, 49_400_000, 56_600_000], material: 22_100_000, ad: 3_000_000, pay: [60_200_000, 13] },
  { month: '2026-06', split: [88_200_000, 50_100_000, 57_900_000], material: 21_900_000, ad: 3_000_000, pay: [60_200_000, 13] },
  { month: '2026-07', split: [90_450_000, 51_200_000, 59_000_000], material: 24_300_000, ad: 3_000_000, pay: [60_200_000, 13] },
  { month: '2026-08', split: [86_100_000, 49_800_000, 57_100_000], material: 21_700_000, ad: 4_500_000, pay: [61_100_000, 13] },
  { month: '2026-09', split: [92_300_000, 51_900_000, 60_200_000], material: 24_600_000, ad: 4_500_000, pay: [61_100_000, 13] },
  { month: '2026-10', split: [97_100_000, 54_200_000, 62_300_000], material: 23_900_000, ad: 4_500_000, pay: [62_400_000, 14] },
  { month: '2026-11', split: [98_600_000, 53_400_000, 61_500_000], material: 25_500_000, ad: 4_500_000, pay: [62_400_000, 14] },
  { month: '2026-12', split: [43_800_000, 23_900_000, 27_600_000], material: 9_840_000, ad: 4_500_000, pay: null },
]
const WEEKDAY_WEIGHT = [0, 116, 102, 96, 104, 100, 83, 0] // 1=월 … 7=일(쉼)
const ROUGH_DAY = '2026-08-10' // 총액을 몰라 참고 금액만 있는 날
const NO_SPLIT_DAY = '2026-09-07' // 나눔을 모르는 날

// 무게대로 10원 단위로 나누고 나머지는 마지막 몫에 더한다. 합은 늘 total이다
function spread(total: number, weights: readonly number[]): number[] {
  const all = weights.reduce((sum, w) => sum + w, 0)
  const parts = weights.map((w) => Math.floor((total * w) / all / 10) * 10)
  const last = weights.findLastIndex((w) => w > 0)
  parts[last] += total - parts.reduce((sum, p) => sum + p, 0)
  return parts
}

function sampleDays({ month, split }: SampleMonth): CashDay[] {
  const dates = eachDay(monthRange(month)).filter((date) => date <= LAST_DAY)
  const weights = dates.map((date) => {
    const base = WEEKDAY_WEIGHT[weekdayOf(date)]
    return base === 0 ? 0 : base + ((Number(date.slice(8)) * 7) % 13) // 날마다 조금씩 다르게
  })
  const [noncovered, copay, insurer] = split.map((total) => spread(total, weights))
  return dates.map((date, i) => {
    const total = noncovered[i] + copay[i] + insurer[i]
    if (date === ROUGH_DAY) return { date, total: null, roughTotal: total, noncovered: null, copay: null, insurer: null }
    if (date === NO_SPLIT_DAY) return { date, total, roughTotal: null, noncovered: null, copay: null, insurer: null }
    return { date, total, roughTotal: null, noncovered: noncovered[i], copay: copay[i], insurer: insurer[i] }
  })
}

function sampleReceipts({ month, material }: SampleMonth): CashReceipt[] {
  const template: [day: string, vendor: string | null, share: number, lines: number, officeAmount: number, officeLines: number][] = [
    ['05', '예시약품', 34, 9, 0, 0],
    ['12', '가상메디칼', 26, 5, 184_000, 2], // 재료와 사무 · 생활용품이 함께 든 거래명세서
    ['19', null, 19, 3, 0, 0],
    ['27', '예시약품', 21, 7, 0, 0],
  ]
  const used = template.filter(([day]) => `${month}-${day}` <= LAST_DAY)
  const amounts = spread(material, used.map(([, , share]) => share))
  const receipts = used.map(([day, vendor, , lines, officeAmount, officeLines], i): CashReceipt => ({
    id: `receipt-${month}-${day}`,
    day: `${month}-${day}`,
    vendor,
    material: { amount: amounts[i], lines },
    office: { amount: officeAmount, lines: officeLines },
  }))
  const officeOnly: CashReceipt = { id: `receipt-${month}-10`, day: `${month}-10`, vendor: '보기문구', material: { amount: 0, lines: 0 }, office: { amount: 96_000, lines: 4 } }
  return [...receipts, officeOnly]
}

function sampleSpends({ month }: SampleMonth): CashSpend[] {
  const template: [day: string, kind: CashSpend['kind'], memo: string, amount: number][] = [
    ['04', 'card', '직원 간식', 186_000],
    ['11', 'etc', '세탁비', 274_000],
    ['18', 'card', '커피 · 차', 132_000],
    ['24', 'card', '소모품 카드 결제', 340_000],
    ['26', 'parking', '주차 지원', 24_000],
    ['27', 'cash', '약값 현금으로 냄', 120_000],
    ['30', 'cash', '생수 · 종이컵', 38_000],
  ]
  return template
    .map(([day, kind, memo, amount]): CashSpend => ({ id: `spend-${month}-${day}`, day: `${month}-${day}`, kind, memo, amount }))
    .filter((spend) => spend.day <= LAST_DAY)
}

function sampleLines({ month, ad }: SampleMonth): CashLine[] {
  const name = `${Number(month.slice(5))}월분`
  const done = month < '2026-12'
  return [
    { id: `line-${month}-ad`, day: `${month}-${done ? '28' : '10'}`, kind: 'out', item: '광고비', memo: `지역 광고 ${name}`, amount: ad },
    { id: `line-${month}-vending`, day: `${month}-${done ? '26' : '11'}`, kind: 'in', item: '그 밖의 수입', memo: '자판기 수수료', amount: 500_000 },
  ]
}

const sampleFixed = (): CashFixed[] => {
  const fixed = (id: string, name: string, payDay: number, memo: string, steps: [from: string, amount: number][], until: string | null = null): CashFixed => ({
    id,
    name,
    payDay,
    memo,
    until,
    steps: steps.map(([from, amount]) => ({ from, amount })),
  })
  const everyMonth = (amounts: number[]) => amounts.map((amount, i): [string, number] => [addMonths('2026-05', i), amount])
  return [
    fixed('rent', '월세', 31, '', [['2026-05', 14_000_000]]),
    fixed('doctor', '원장님 급여', 25, '', [['2026-05', 30_000_000]]),
    fixed('tax', '세금 · 4대보험', 10, '세무사 안내 금액', [['2026-05', 8_600_000], ['2026-08', 8_700_000], ['2026-10', 8_900_000]]),
    fixed('lease', '장비 리스', 25, '체외충격파 · 초음파, 2028년 5월까지', [['2026-05', 6_500_000]]),
    fixed('mgmt', '관리비', 31, '달마다 달라서 고쳐 적음', everyMonth([2_800_000, 2_900_000, 3_400_000, 3_600_000, 3_100_000, 2_950_000, 3_200_000])),
    fixed('outside', '청소 · 세무 외주비', 31, '', [['2026-05', 2_150_000]]),
    fixed('interest', '이자', 20, '', everyMonth([1_950_000, 1_930_000, 1_910_000, 1_900_000, 1_880_000, 1_860_000, 1_850_000, 1_840_000])),
    fixed('water', '정수기 빌림', 15, '', [['2026-05', 88_000]], '2026-09'), // 끝난 항목
  ]
}

const sampleItems = (): CashItem[] => {
  const item = (id: string, name: string, unit: string, price: number | null, hidden = false): CashItem => ({ id, name, unit, price, hidden })
  return [
    item('hyal', '관절 주사약', '개', 18_250),
    item('coll', '콜라겐 주사제', '개', 54_000),
    item('anes', '국소마취제 앰플', '개', 1_200),
    item('cont', '조영제', '개', 3_000),
    item('syr', '주사기 · 바늘', '개', 650),
    item('glove', '멸균 장갑', '켤레', 900),
    item('prep', '소독 세트', '개', 1_600),
    item('cover', '초음파 젤 · 덮개', '개', 1_600),
    item('gel', '충격파 젤', '회', 350),
    item('swab', '알코올솜', '장', 200),
    item('fluid', '수액제', '병', 9_800),
    item('line', '수액줄', '개', 3_200),
    item('tape', '고정 반창고', '장', 950),
    item('gauze', '멸균 거즈', '장', null), // 단가를 안 적은 물품
    item('old', '안 쓰는 주사기', '개', 500, true), // 재고 탭에서 숨긴 물품
  ]
}

const sampleGroups = (): CashGroup[] => [
  { id: 'regen', name: '콜라겐 주사', codes: ['COL01'], sortOrder: 0 },
  { id: 'joint', name: '관절 주사', codes: ['HYAL01', 'HYAL02'], sortOrder: 1 },
  { id: 'iv', name: '수액', codes: ['IV01'], sortOrder: 2 },
  { id: 'block', name: '신경차단 주사', codes: ['BLK01', 'BLK02'], sortOrder: 3 },
  { id: 'sono', name: '초음파 유도 주사', codes: ['SONO01', 'blk02'], sortOrder: 4 }, // blk02는 앞 묶음에서만 센다
  { id: 'eswt', name: '체외충격파', codes: ['SW01'], sortOrder: 5 },
  { id: 'manual', name: '도수치료', codes: ['MT01'], sortOrder: 6 },
  { id: 'cast', name: '깁스', codes: ['CAST01', 'CAST02'], sortOrder: 7 }, // 재료를 안 적은 묶음
]

const sampleRecipes = (): CashRecipe[] => {
  const inv = (itemId: string, qty = 1): CashUse => ({ src: 'inv', itemId, qty })
  return [
    { groupId: 'regen', uses: [inv('coll'), inv('cont'), inv('anes'), inv('syr', 2), inv('glove'), inv('prep')] },
    { groupId: 'joint', uses: [inv('hyal'), inv('syr'), inv('glove'), inv('prep'), { src: 'own', name: '일회용 방수포', price: 1_300, qty: 1 }] },
    { groupId: 'iv', uses: [inv('fluid'), inv('line'), inv('swab'), inv('syr'), inv('tape'), inv('gauze', 2)] },
    { groupId: 'block', uses: [inv('cont', 2), inv('anes', 2), inv('syr', 2), inv('glove'), inv('prep'), inv('swab', 2)] },
    { groupId: 'sono', uses: [inv('anes', 0.5), inv('syr'), inv('glove'), inv('prep'), inv('cover')] },
    { groupId: 'eswt', uses: [inv('gel')] },
    { groupId: 'manual', uses: [] }, // 재료 없음
  ]
}

export function sampleData(): CashData {
  return {
    from: '2026-05',
    to: '2026-12',
    days: MONTHS.flatMap(sampleDays),
    pay: MONTHS.flatMap(({ month, pay }) => (pay === null ? [] : [{ month, cost: pay[0], count: pay[1] }])),
    receipts: MONTHS.flatMap(sampleReceipts),
    spends: MONTHS.flatMap(sampleSpends),
    fixed: sampleFixed(),
    lines: [
      ...MONTHS.flatMap(sampleLines),
      { id: 'line-aircon', day: '2026-09-16', kind: 'out', item: '수리 · 집기', memo: '에어컨 수리', amount: 380_000 },
      { id: 'line-interest', day: '2026-10-20', kind: 'in', item: '이자 수입', memo: '', amount: 12_400 },
      { id: 'line-cash-drug', day: '2026-10-21', kind: 'out', item: MATERIAL_ITEM, memo: '급하게 산 붕대', amount: 64_000 },
      { id: 'line-blank', day: '2026-11-25', kind: 'out', item: '그 밖의 지출', memo: '', amount: 55_000 }, // 내용을 안 적은 줄
    ],
    skips: [
      { month: '2026-11', key: 'sunap:spend-2026-11-24' }, // 거래명세서에도 있어 두 번 들어온 돈
      { month: '2026-09', key: 'fix:water' },
    ],
    recipes: sampleRecipes(),
    items: sampleItems(),
    groups: sampleGroups(),
    cares: [],
    goal: 30,
  }
}

/** 2026-11 처방 코드 합. 묶음에 없는 처방과 '_REST' 줄, 금액을 모르는 처방(CAST02)도 들어 있다 */
export const sampleCodes = (): CashCode[] => [
  { code: 'COL01', count: 96, amount: 14_400_000 },
  { code: 'HYAL01', count: 250, amount: 20_000_000 },
  { code: 'hyal02', count: 60, amount: 4_800_000 },
  { code: 'IV01', count: 120, amount: 8_400_000 },
  { code: 'BLK01', count: 300, amount: 27_000_000 },
  { code: 'BLK02', count: 120, amount: 10_800_000 },
  { code: 'SONO01', count: 380, amount: 26_600_000 },
  { code: 'SW01', count: 700, amount: 49_000_000 },
  { code: 'MT01', count: 250, amount: 25_000_000 },
  { code: 'CAST01', count: 41, amount: 3_280_000 },
  { code: 'CAST02', count: 2, amount: null },
  { code: 'XRAY01', count: 640, amount: 9_600_000 },
  { code: '_REST', count: 512, amount: 7_300_000 },
]
