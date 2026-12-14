import { addMonthsToDay } from '@/lib/analytics/dates'
import type { DemoDoctor, DemoPatient, DemoStaff } from '../types'
import { rngOf } from './rng'

// 사람과 동네. 이름은 가운데가 ○이고 전화는 010-0000-으로 시작한다. 동네는 지도에 없는 이름이다(AC-14006.1)

export const DOCTORS: readonly DemoDoctor[] = [
  { id: 'd1', name: '한○우' },
  { id: 'd2', name: '강○린' },
  { id: 'd3', name: '오○찬' },
]

/** 도수치료를 하는 세 사람과 체외충격파를 하는 한 사람 */
export const MANUAL_STAFF = ['조○민', '유○빈', '권○호'] as const
export const ESWT_STAFF = '남○율'

const STAFF: readonly (readonly [string, DemoStaff['job'], number])[] = [
  ['한○우', '원장', -76],
  ['강○린', '원장', -52],
  ['오○찬', '원장', -27],
  ['정○아', '간호', -61],
  ['배○솔', '간호', -38],
  ['송○비', '간호', -17],
  ['임○주', '간호', -6],
  ['조○민', '물리치료', -58],
  ['유○빈', '물리치료', -33],
  ['권○호', '물리치료', -21],
  ['남○율', '물리치료', -30],
  ['장○결', '방사선', -45],
  ['황○음', '방사선', -28],
  ['신○라', '원무', -66],
  ['안○별', '원무', -29],
  ['홍○담', '원무', -2],
]

/** 들어온 날은 오늘의 달에서 거꾸로 센다 */
export const staffOf = (today: string): DemoStaff[] =>
  STAFF.map(([name, job, months], i) => ({ id: `s${i + 1}`, name, job, joined: addMonthsToDay(`${today.slice(0, 7)}-01`, months) }))

// 흔한 성이 열에 여덟
const FAMILY = [...'김김김김김김이이이이박박박최최정정강조윤장임한오신권황안송류홍']
const FAMILY_RARE = [...'전고문손양배백허남심노하곽성차주우구민유진지엄채원천방공현함변염여추도소설마길연위표']
const LAST = { F: [...'희영숙자순옥경미정은지연아현윤서린혜주선빈나원진'], M: [...'수호준식철진우민성현규훈태환섭용욱빈원혁일범'] }

// 우리 의원은 한울시에 있다. 앞의 동네일수록 많이 온다
const TOWNS: readonly (readonly [readonly [string, string], number])[] = [
  [['한울시', '하늘빛동'], 26],
  [['한울시', '물결동'], 18],
  [['한울시', '노을동'], 13],
  [['한울시', '꽃담동'], 10],
  [['한울시', '별마루동'], 8],
  [['한울시', '솔바람동'], 6],
  [['한울시', '은하수동'], 4],
  [['나래시', '바람개비동'], 5],
  [['나래시', '무지개동'], 3],
  [['달보드레군', '달보드레읍'], 4],
  [['달보드레군', '솔뫼꽃면'], 2],
  [['해솔별시', '옹달샘동'], 1],
]

type Who = { seed: number; order: number; sex: 'M' | 'F'; age: number; insurance: DemoPatient['insurance'] }

export function patientOf({ seed, order, sex, age, insurance }: Who, firstDate: string): DemoPatient {
  const rng = rngOf(seed)
  const [city, town] = rng.weigh(TOWNS)
  const birth = addMonthsToDay(`${String(Number(firstDate.slice(0, 4)) - age).padStart(4, '0')}-01-01`, rng.int(0, 11)).slice(0, 8)
  return {
    chart: chartOf(order),
    name: `${rng.pick(rng.chance(0.82) ? FAMILY : FAMILY_RARE)}○${rng.pick(LAST[sex])}`,
    sex,
    birth: `${birth}${String(rng.int(1, 28)).padStart(2, '0')}`,
    phone: `010-0000-${String(rng.int(0, 9999)).padStart(4, '0')}`,
    city,
    town,
    insurance,
    firstDate,
  }
}

/** 차트번호는 처음 온 차례다 */
export const chartOf = (order: number) => String(10_001 + order)
