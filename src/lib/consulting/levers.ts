// 경영 시뮬레이터의 가정 열여덟 가지(spec consulting REQ-13215, design.md §11). 칸의 처음 값(base)은 실제 숫자가 아니라 고쳐 쓰라고 넣어 둔 가정이다.
// 늘어날 환자 · 치료 건의 처음 값은 늘 0이다 — 사람을 뽑거나 방을 늘린다고 환자가 저절로 는다고 셈하지 않는다

export const LEVER_GROUPS = [
  { id: 'people', name: '사람' },
  { id: 'time', name: '진료 시간' },
  { id: 'place', name: '공간 · 장비' },
  { id: 'money', name: '비용' },
  { id: 'patients', name: '환자' },
] as const
export type LeverGroup = (typeof LEVER_GROUPS)[number]['id']

export type FieldUnit = '명' | '%' | '원' | '건' | '시간' | '일' | '개' | '개월'
export type LeverField = { id: string; name: string; unit: FieldUnit; min: number; max: number; step: number; base: number; help?: string }
export type LeverId =
  | 'doctorHire' | 'ptHire' | 'nurseHire' | 'radiologistHire' | 'deskHire' | 'raise'
  | 'saturday' | 'night' | 'hours' | 'closedDay'
  | 'room' | 'bed' | 'equipment'
  | 'rent' | 'fixed' | 'laborOther'
  | 'fresh' | 'perVisit'
export type Lever = { id: LeverId; group: LeverGroup; name: string; help: string; fields: LeverField[] }
/** 켠 가정만 든다. 빠진 칸은 그 칸의 처음 값(base)으로 본다 */
export type LeverValues = Partial<Record<LeverId, Record<string, number>>>

const won = (id: string, name: string, max: number, base: number, step = 100_000, help?: string): LeverField => ({ id, name, unit: '원', min: 0, max, step, base, help })
const count: LeverField = { id: 'count', name: '사람 수', unit: '명', min: 0, max: 10, step: 1, base: 1 }
const burden: LeverField = { id: 'burden', name: '병원 부담률', unit: '%', min: 0, max: 30, step: 1, base: 10, help: '4대보험처럼 월급 밖에 병원이 더 내는 몫이에요' }
const more: LeverField = { id: 'visits', name: '한 명마다 하루 더 볼 수 있는 환자', unit: '명', min: 0, max: 60, step: 1, base: 0, help: '적지 않으면 비용만 늘어요' }
const perDay = (name: string, max = 80): LeverField => ({ id: 'perDay', name, unit: '건', min: 0, max, step: 1, base: 0, help: '적지 않으면 비용만 늘어요' })
const fee = (base: number): LeverField => won('fee', '한 건 금액', 1_000_000, base, 1_000)
const perHour: LeverField = { id: 'visits', name: '시간마다 올 환자', unit: '명', min: 0, max: 60, step: 1, base: 0, help: '적지 않으면 비용만 늘어요' }
const hourPay: LeverField = won('pay', '시간마다 더 드는 인건비', 1_000_000, 100_000, 10_000, '나와 있는 사람 모두의 수당 합이에요')

const hire = (id: LeverId, name: string, help: string, pay: number): Lever => ({ id, group: 'people', name, help, fields: [count, won('pay', '한 명 월급', 20_000_000, pay), burden, more] })

export const LEVERS: readonly Lever[] = [
  {
    id: 'doctorHire', group: 'people', name: '부원장 채용', help: '새 원장님이 하루에 볼 환자와, 그 자리가 얼마나 찰지를 적어요',
    fields: [
      count, won('pay', '한 분 월급', 60_000_000, 15_000_000, 500_000), { ...burden, base: 5 },
      { id: 'visits', name: '한 분마다 하루 진료할 수 있는 환자', unit: '명', min: 0, max: 150, step: 1, base: 0, help: '적지 않으면 비용만 늘어요' },
      { id: 'fill', name: '그 가운데 실제로 찰 비율', unit: '%', min: 0, max: 100, step: 5, base: 50 },
    ],
  },
  { id: 'ptHire', group: 'people', name: '물리치료사 채용', help: '치료실이 꽉 차 있을 때만 건수가 늘어요', fields: [count, won('pay', '한 명 월급', 20_000_000, 3_000_000), burden, perDay('한 명마다 하루 더 할 수 있는 치료'), fee(30_000)] },
  hire('nurseHire', '간호조무사 채용', '처치와 주사 준비를 나눠 맡아 진료가 빨라질 때 환자가 늘어요', 2_500_000),
  hire('radiologistHire', '방사선사 채용', '촬영을 기다리는 시간이 줄 때 환자가 늘어요', 3_000_000),
  hire('deskHire', '원무 채용', '접수와 수납, 예약 전화를 놓치지 않게 될 때 환자가 늘어요', 2_500_000),
  {
    id: 'raise', group: 'people', name: '인건비 인상', help: '직원 급여를 올릴 때 한 달에 더 드는 돈이에요(원장님 급여는 빼고)',
    fields: [
      { id: 'rate', name: '올리는 비율', unit: '%', min: 0, max: 30, step: 0.5, base: 0 },
      { id: 'share', name: '올려 줄 사람들이 급여에서 차지하는 비율', unit: '%', min: 0, max: 100, step: 5, base: 100, help: '모두 올리면 100이에요' },
    ],
  },
  { id: 'saturday', group: 'time', name: '토요일 연장', help: '토요일마다 더 여는 시간이에요(한 달 4.35번)', fields: [{ id: 'hours', name: '늘릴 시간', unit: '시간', min: 0, max: 8, step: 0.5, base: 0 }, perHour, hourPay] },
  { id: 'night', group: 'time', name: '야간진료', help: '평일 저녁에 더 여는 날과 시간이에요', fields: [{ id: 'days', name: '한 주에 며칠', unit: '일', min: 0, max: 5, step: 1, base: 1 }, { id: 'hours', name: '하루 늘릴 시간', unit: '시간', min: 0, max: 5, step: 0.5, base: 0 }, perHour, hourPay] },
  { id: 'hours', group: 'time', name: '근무시간 변경', help: '한 주 근무시간을 늘리거나 줄여요. 줄이면 그 시간에 오던 환자도 함께 줄어요', fields: [{ id: 'hours', name: '한 주에 바뀌는 시간', unit: '시간', min: -20, max: 20, step: 0.5, base: 0 }, { ...perHour, name: '그 시간에 시간마다 오는 환자', help: '적지 않으면 환자 수는 그대로로 봐요' }, hourPay] },
  { id: 'closedDay', group: 'time', name: '휴진일 변경', help: '한 달에 더 쉬면 +, 덜 쉬면 −예요. 하루 평균 매출로 셈해요', fields: [{ id: 'days', name: '한 달에 바뀌는 휴진일', unit: '일', min: -8, max: 15, step: 1, base: 0 }] },
  { id: 'room', group: 'place', name: '치료실 추가', help: '치료할 사람도 함께 필요하면 채용 가정을 같이 켜요', fields: [{ id: 'count', name: '늘릴 방', unit: '개', min: 0, max: 10, step: 1, base: 1 }, perDay('방마다 하루 더 할 치료'), fee(50_000), won('price', '방 하나 꾸미는 값', 200_000_000, 10_000_000, 1_000_000)] },
  { id: 'bed', group: 'place', name: '물리치료 베드 추가', help: '베드가 모자라 기다리는 환자가 있을 때만 건수가 늘어요', fields: [{ id: 'count', name: '늘릴 베드', unit: '개', min: 0, max: 20, step: 1, base: 1 }, perDay('베드마다 하루 더 할 치료', 40), fee(20_000), won('price', '베드 하나 값', 20_000_000, 1_000_000)] },
  {
    id: 'equipment', group: 'place', name: '의료장비 구입', help: '산 값은 회수 기간으로, 할부로 사면 다달이 비용으로도 보여요',
    fields: [won('price', '장비 값', 1_000_000_000, 30_000_000, 1_000_000), perDay('하루 늘어날 건'), fee(50_000), won('supply', '한 건 소모품 값', 500_000, 0, 1_000), won('upkeep', '한 달 유지비', 20_000_000, 0, 50_000), { id: 'months', name: '할부', unit: '개월', min: 0, max: 84, step: 1, base: 0, help: '0이면 한 번에 사요. 이자는 넣지 않았어요' }],
  },
  { id: 'rent', group: 'money', name: '월세 변경', help: '오르면 +, 내리면 −예요', fields: [{ ...won('won', '한 달에 바뀌는 금액', 50_000_000, 0), min: -50_000_000 }] },
  { id: 'fixed', group: 'money', name: '고정비 변경', help: '리스 · 관리비 · 외주비처럼 다달이 나가는 돈이에요', fields: [{ ...won('won', '한 달에 바뀌는 금액', 50_000_000, 0), min: -50_000_000 }] },
  { id: 'laborOther', group: 'money', name: '그 밖의 인건비 변경', help: '초과근무를 줄이거나 자리가 비는 것처럼 채용 밖의 변화예요', fields: [{ ...won('won', '한 달에 바뀌는 금액', 50_000_000, 0), min: -50_000_000 }] },
  { id: 'fresh', group: 'patients', name: '신환 증감', help: '신환 한 분의 매출은 첫 방문과 30일 안에 한 번 더 온 비율로만 쳐요', fields: [{ id: 'rate', name: '신환이 바뀌는 비율', unit: '%', min: -50, max: 100, step: 1, base: 0 }] },
  { id: 'perVisit', group: 'patients', name: '1회 진료비 변화', help: '진료 구성이 바뀔 때를 볼 때만 써요. 목표로 정하는 숫자가 아니에요', fields: [{ id: 'rate', name: '1회 진료비가 바뀌는 비율', unit: '%', min: -30, max: 30, step: 0.5, base: 0 }] },
]

const byId = new Map(LEVERS.map((l) => [l.id as string, l]))
export const leverOf = (id: string): Lever | null => byId.get(id) ?? null
/** 가정을 처음 켤 때의 칸 값 */
export const baseOf = (lever: Lever): Record<string, number> => Object.fromEntries(lever.fields.map((f) => [f.id, f.base]))
