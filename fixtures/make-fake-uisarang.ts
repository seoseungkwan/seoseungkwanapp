import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import {
  bookBytes,
  codesRows,
  incomeRows,
  paidRows,
  patientRows,
  rxlogRows,
  rxRows,
  visitsRows,
  type CodeLine,
  type PaidLine,
  type PatientLine,
  type Row,
  type RxLine,
  type RxlogLine,
  type VisitLine,
} from '../src/lib/parsers/uisarang/testBooks'

// 의사랑 엑셀 한 달치를 흉내 낸 **가짜** 생성기(specs/uis-merge REQ-11117). 실제 환자 자료는 한 글자도 쓰지 않는다.
// 이름 '가짜환자NNN' · 주민번호 '생년월일-성별000NNN' · 전화 055-0000-NNNN · 휴대폰 010-0000-NNNN · 주소는 가짜 시·군 동네.
// 엑셀 모양(머리 줄·라벨 줄·합계 줄)은 src/lib/parsers/uisarang/testBooks.ts 꾸러미 그대로 쓰고, 여기서는 서로 맞는 줄과 정답만 만든다.
// 엑셀은 저장소에 두지 않는다(.gitignore가 막음) — 시험이 메모리에서 만들고, `npm run fixtures:uis`는 정답 JSON만
// fixtures/fake-uisarang/에 쓴다. 손으로 넣어 볼 엑셀은 `npm run fixtures:uis -- --books <저장소 밖 폴더> [--format xlsx]`.
// 씨앗이 같으면 같은 바이트다(SheetJS는 만든 시각을 쓰지 않는다 — 시험이 지금 시각을 바꿔 본다).

export const UIS_FAKE_SEED = 20261130
export const UIS_FAKE_MONTH = Object.freeze({ from: '2026-11-01', to: '2026-11-30' })
/** 파일을 읽을 때 줄 오늘(한 달이 다 지난 날) */
export const UIS_FAKE_TODAY = '2026-12-10'
export const UIS_DOCTORS = Object.freeze(['원장 A', '원장 B'] as const)

/** 지어낸 주소 · toRegion 결과(시험이 견줌). 번지가 있는 지번 · 도로명(시까지) · 읍·리 */
export const UIS_FAKE_ADDRESSES: ReadonlyArray<{ address: string; area: string; weight: number }> = Object.freeze([
  { address: '경상남도 가짜시 가상동 12-3', area: '경상남도 가짜시 가상동', weight: 30 },
  { address: '경상남도 가짜시 꾸밈동 45', area: '경상남도 가짜시 꾸밈동', weight: 20 },
  { address: '경상남도 가짜시 지어동 7-1', area: '경상남도 가짜시 지어동', weight: 15 },
  { address: '경상남도 가짜시 가짜대로 101', area: '경상남도 가짜시', weight: 15 },
  { address: '경상남도 가짜군 허구읍 지어리 88', area: '경상남도 가짜군 허구읍 지어리', weight: 10 },
  { address: '부산광역시 가상구 꾸밈동 3-21', area: '부산광역시 가상구 꾸밈동', weight: 10 },
])

export type UisFakeKind = 'rxlog' | 'paid' | 'dayppl' | 'codes' | 'daysum' | 'rxqty' | 'paysum'
export type UisFakeFormat = 'biff8' | 'xlsx' | 'html'
/**
 * 파일 하나. dated = 환자별 수납만: 참이면 날 칸 있는 한 달 파일, 거짓이면 날 칸 없는 하루 파일(같은 자료의 다른 판 —
 * 한 번에 넣는 묶음에는 둘 가운데 하나만), 그 밖 종류는 null. span = 위 꼬리 기간 글(처방 목록은 null)
 */
export type UisFakeFile = {
  name: string
  kind: UisFakeKind
  dated: boolean | null
  span: { from: string; to: string } | null
  rows: Row[]
  bytes: Uint8Array<ArrayBuffer>
}
export type UisFakeDay = { day: string; patients: number; newPatients: number; first90: number; total: number }
export type UisFakeRx = { code: string; name: string; newPatients: number; returning: number; total: number; qty: number; amount: number }
/** 정답(숫자·날짜·처방 코드만 — 차트번호·이름·생년월일·주소 없음) */
export type UisFakeAnswer = {
  note: string
  seed: number
  month: { from: string; to: string }
  today: string
  doctors: string[]
  /** 일부러 넣은 것도 센다: dupRxlog 같은 (차트, 날, 코드) 둘째 줄 · twoPayRows 하루 수납 두 줄인 내원 · examOnly 처방 기록이 없는 내원 … */
  counts: {
    patients: number
    newPatients: number
    noFirst: number
    visits: number
    rxRows: number
    dupRxlog: number
    twoPayRows: number
    examOnly: number
    zeroCharts: number
    noBirth: number
    blankVisit: number
  }
  notInCodes: string[]
  /** 진료한 날마다: 인원(= 내원) · 신규(신환 첫날) · 90일초진(처방 기록 '초진'이면서 신환 첫날 아님) · 총진료비 합 */
  days: UisFakeDay[]
  /** 처방마다(처방 기록에 나온 코드): 한 달 신환·재진(rxVisitSplit 셈) · 처방량(기간별처방통계 총투여량·총액) */
  rx: UisFakeRx[]
  doctorTotals: Array<{ doctor: string; total: number }>
  /** [날, 원장님, 총진료비 합] */
  doctorDays: Array<[string, string, number]>
  /** 날마다 나이대(그날 만 나이 10살 띠 아홉 + 생년월일 모름) · 그중 신환 */
  ages: Array<{ day: string; bands: number[]; newBands: number[] }>
  /** 묶음 이름 → 처방명에 그 낱말이 든 쓰인 코드 */
  groups: Array<{ name: string; codes: string[] }>
  files: Array<{ name: string; kind: UisFakeKind; dated: boolean | null; from: string | null; to: string | null; sha256: string }>
}
/** 파일 속 지어낸 개인 글자(답·저장 값에 나오면 안 되는 것을 훑는 시험용). births = 주민번호가 있는 환자마다 'YYYY-MM-DD' */
export type UisFakePeople = { charts: string[]; names: string[]; births: string[]; areas: string[]; rrns: string[]; phones: string[]; addresses: string[] }
export type UisFakeMonth = { files: UisFakeFile[]; answer: UisFakeAnswer; people: UisFakePeople }

const NOTE = '가짜 자료(fixtures/make-fake-uisarang.ts가 만듦). 실제 환자 자료가 아니다. 엑셀은 시험이 메모리에서 같은 씨앗으로 다시 만든다.'
const GROUP_NAMES = ['도수', '충격파', 'C-arm', '주사', '물리'] as const
const AGE_CELLS = 10 // 10살 띠 아홉(80세 이상까지) + 생년월일 모름
const MASKED_RRN = '******-*******'
const FIRST_EXAM = 18_000 // 초진 진찰료(처방 기록·처방 목록에는 없고 수납에만 든다)
const RETURN_EXAM = 12_900

// ── 처방 코드(사용자코드 · 청구코드 · 처방명 · 구분 · 단가 · 급여 · 한 번에 몇 단위 · 처방 목록에 있나) ──

type Code = { code: string; claim: string | null; name: string; type: string; price: number; covered: boolean; unit: number; listed: boolean }

const C = (code: string, claim: string | null, name: string, type: string, price: number, covered: boolean, unit = 1, listed = true): Code => ({
  code,
  claim,
  name,
  type,
  price,
  covered,
  unit,
  listed,
})

const CODES: readonly Code[] = [
  C('PT01', 'MM042', '물리치료 표층열', '물리치료', 1_050, true),
  C('PT02', 'MM301', '물리치료 간섭파', '물리치료', 2_100, true),
  C('PT03', 'MM302', '물리치료 경피신경자극', '물리치료', 1_900, true),
  C('PT04', 'MM070', '물리치료 심층열', '물리치료', 1_600, true),
  C('PT05', 'MM080', '물리치료 견인 경추', '물리치료', 2_400, true),
  C('PT06', 'MM090', '물리치료 견인 요추', '물리치료', 2_600, true),
  C('PT07', 'MM100', '물리치료 적외선', '물리치료', 900, true),
  C('PT08', null, '물리치료 운동', '물리치료', 30_000, false),
  C('MT20', null, '도수치료 20분', '처치', 50_000, false),
  C('MT30', null, '도수치료 30분', '처치', 70_000, false),
  C('MT50', null, '도수치료 50분', '처치', 100_000, false),
  C('ES1', null, '체외충격파 1000타', '처치', 60_000, false),
  C('ES2', null, '체외충격파 2000타', '처치', 90_000, false),
  C('ES3', null, '체외충격파 고에너지', '처치', 120_000, false),
  C('CA01', 'HA471', 'C-arm 투시', '영상', 14_000, true),
  C('CA02', 'LA321', 'C-arm 신경차단술 요추', '처치', 45_000, true),
  C('CA03', 'LA322', 'C-arm 신경차단술 경추', '처치', 48_000, true),
  C('IN01', 'KK010', '근육주사', '주사', 1_800, true),
  C('IN02', 'KK020', '정맥주사', '주사', 2_500, true),
  C('IN03', 'LA201', '관절강내주사', '주사', 12_000, true),
  C('IN04', 'J0401', '연골주사 히알루론산', '주사', 28_000, true),
  C('IN05', 'LA301', 'TPI 통증유발점주사', '주사', 9_000, true),
  C('IN06', null, '프롤로주사', '주사', 50_000, false),
  C('IN07', null, '콜라겐주사', '주사', 80_000, false),
  C('IN08', 'LA210', '말초신경차단 주사', '주사', 15_000, true),
  C('RX01', '640001', '가짜정 10mg', '약', 120, true, 3),
  C('RX02', '640002', '가짜캡슐 250mg', '약', 85, true, 3),
  C('RX03', '640003', '가짜소염정 50mg', '약', 150, true, 3),
  C('RX04', '640004', '가짜근이완정 5mg', '약', 90, true, 3),
  C('RX05', '640005', '가짜위장정 100mg', '약', 70, true, 3),
  C('RX06', '640006', '가짜파스 3매', '약', 450, true),
  C('RX07', '640007', '가짜연고 20g', '약', 2_300, true),
  C('RX08', '640008', '가짜진통정 325mg', '약', 60, true, 3),
  C('XR01', 'G2501', 'X-ray 요추 2매', '영상', 9_800, true),
  C('XR02', 'G2502', 'X-ray 경추 2매', '영상', 9_600, true),
  C('XR03', 'G2503', 'X-ray 무릎 2매', '영상', 8_900, true),
  C('US01', null, '초음파 어깨', '영상', 40_000, false),
  C('LB01', 'B1010', '일반혈액검사', '검사', 2_800, true),
  C('LB02', 'E7001', '골밀도검사', '검사', 12_000, true),
  C('DR01', 'M0111', '드레싱 소', '처치', 3_100, true),
  C('DR02', 'M0121', '부목 고정', '처치', 15_000, true),
  // 처방 목록을 받은 뒤 새로 만든 처방: 처방 기록·처방량에는 있고 처방 목록에는 없다(AC-11108.4 이름 채우기)
  C('NEW01', null, '가짜 신규주사', '주사', 30_000, false, 1, false),
]
const CODE_OF = new Map(CODES.map((c) => [c.code, c]))
const DRUGS = ['RX01', 'RX02', 'RX03', 'RX04', 'RX05', 'RX06', 'RX07', 'RX08']
const XRAYS = ['XR01', 'XR02', 'XR03']
const NEW_CODE = 'NEW01'

/** 환자 치료 꾸러미(무게) */
const PACKAGES: ReadonlyArray<readonly [readonly string[], number]> = [
  [['PT01', 'PT02'], 30],
  [['PT01', 'PT04', 'PT05'], 10],
  [['PT01', 'PT03', 'PT06'], 10],
  [['PT07', 'PT08'], 5],
  [['IN01'], 8],
  [['IN03', 'PT01'], 8],
  [['IN04'], 6],
  [['IN05', 'PT02'], 6],
  [['IN06'], 3],
  [['IN07'], 2],
  [['IN08', 'IN02'], 3],
  [['MT30', 'PT01'], 8],
  [['MT20'], 4],
  [['MT50'], 2],
  [['ES1'], 6],
  [['ES2', 'PT02'], 4],
  [['ES3'], 2],
  [['CA01', 'CA02'], 5],
  [['CA01', 'CA03'], 3],
  [['DR01'], 2],
  [['DR02', 'PT01'], 2],
]
const INSURANCES: ReadonlyArray<readonly [string, number]> = [
  ['건강보험', 90],
  ['의료급여', 7],
  ['자동차보험', 3],
]

// ── 씨앗 난수(mulberry32 — make-fake-fixtures.ts와 같음). Math.random을 쓰지 않는다 ──

type Rand = () => number

function mulberry32(seed: number): Rand {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = <T>(rand: Rand, items: readonly T[]): T => items[Math.floor(rand() * items.length)]

function pickWeighted<T>(rand: Rand, items: ReadonlyArray<readonly [T, number]>): T {
  let left = rand() * items.reduce((sum, [, w]) => sum + w, 0)
  for (const [item, weight] of items) {
    left -= weight
    if (left < 0) return item
  }
  return items[items.length - 1][0]
}

// ── 날짜: UTC 하루 번호로만 센다(시간대에 따라 하루 밀리지 않게) ──

const DAY_MS = 86_400_000
const pad = (n: number, width = 2) => String(n).padStart(width, '0')

function dayText(day: number): string {
  const d = new Date(day * DAY_MS)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

const dayNumber = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / DAY_MS
const compact = (date: string) => date.replaceAll('-', '')

/** 그날 만 나이 10살 띠 자리(생년월일 모름 = 마지막 칸) */
function bandAt(birth: string | null, day: string): number {
  if (birth === null || birth > day) return AGE_CELLS - 1
  const age = Math.floor((Number(compact(day)) - Number(compact(birth))) / 10000)
  return Math.min(Math.floor(age / 10), AGE_CELLS - 2)
}

// ── 환자 · 내원 만들기 ─────────────────────────────────────

type Patient = {
  chart: string
  name: string
  doctor: string
  insurance: string
  birth: string | null // 주민번호에서 읽히는 생년월일(가려지거나 빈 주민번호면 null)
  rrn: string | null // 엑셀 주민등록번호 칸 글자(빈칸이면 null)
  address: string
  phone: string
  mobile: string
  isNew: boolean // 이 달 처음 온 환자(환자 목록 '신규')
  back90: boolean // 오래 안 왔다가 이 달 첫 내원이 '초진'인 환자
  plan: string[]
  xray: string
  days: string[]
}

type Pay = { total: number; covered: number; insurer: number; copay: number; noncovered: number; paid: number; cash: number; card: number; cashReceipt: number }
type Visit = { p: Patient; day: string; first: boolean; trueFirst: boolean; codes: string[]; text: '초진' | '재진' | null; pays: Pay[] }

type Workday = { date: string; weight: number }

function workdaysOf(from: string, to: string): Workday[] {
  const days: Workday[] = []
  for (let day = dayNumber(from); day <= dayNumber(to); day++) {
    const weekday = new Date(day * DAY_MS).getUTCDay()
    if (weekday !== 0) days.push({ date: dayText(day), weight: weekday === 6 ? 0.5 : 1 }) // 일요일 휴진, 토요일은 적게
  }
  return days
}

/** 후보 날 가운데 서로 다른 날 k개(무게대로, 모자라면 있는 만큼) */
function pickDays(rand: Rand, candidates: readonly Workday[], k: number): string[] {
  const chosen = new Set<string>()
  const weighted = candidates.map((d) => [d.date, d.weight] as const)
  for (let tries = 0; chosen.size < Math.min(k, candidates.length) && tries < k * 20; tries++) chosen.add(pickWeighted(rand, weighted))
  return [...chosen].sort()
}

const PATIENTS = 300

function makePatients(rand: Rand, workdays: readonly Workday[]): Patient[] {
  const weighted = UIS_FAKE_ADDRESSES.map((a) => [a.address, a.weight] as const)
  const patients: Patient[] = []
  for (let i = 0; i < PATIENTS; i++) {
    const no = i + 1
    const isNew = i % 5 < 2 // 다섯에 둘은 이 달 신환
    const doctor = rand() < 0.55 ? UIS_DOCTORS[0] : UIS_DOCTORS[1]
    const insurance = pickWeighted(rand, INSURANCES)
    const year = 1940 + Math.floor(rand() * 80)
    const month = 1 + Math.floor(rand() * 12)
    const date = 1 + Math.floor(rand() * 28)
    const male = rand() < 0.5
    const sexDigit = year < 2000 ? (male ? 1 : 2) : male ? 3 : 4
    const shape = i % 37 === 5 ? 'blank' : i % 37 === 22 ? 'masked' : 'real' // 생년월일을 모르는 환자
    const address = i % 41 === 9 ? '' : pickWeighted(rand, weighted)
    const plan = [...pickWeighted(rand, PACKAGES)]
    if (rand() < 0.3) for (const code of pickWeighted(rand, PACKAGES)) if (!plan.includes(code)) plan.push(code)
    const xray = pick(rand, XRAYS)
    const back90 = !isNew && rand() < 0.15
    const count = isNew ? 1 + Math.floor(rand() * 5) : 1 + Math.floor(rand() * 6)
    let days: string[]
    if (isNew) {
      const firstDay = pickWeighted(rand, workdays.map((w) => [w.date, w.weight] as const))
      const firstAt = workdays.findIndex((d) => d.date === firstDay)
      days = [workdays[firstAt].date, ...pickDays(rand, workdays.slice(firstAt + 1), count - 1)]
    } else {
      days = pickDays(rand, workdays, count)
    }
    patients.push({
      chart: i % 10 === 3 ? `07${pad(no, 4)}` : `77${pad(no, 4)}`, // 열에 하나는 앞 0 차트번호
      name: `가짜환자${pad(no, 3)}`,
      doctor,
      insurance,
      birth: shape === 'real' ? `${year}-${pad(month)}-${pad(date)}` : null,
      rrn: shape === 'real' ? `${pad(year % 100)}${pad(month)}${pad(date)}-${sexDigit}000${pad(no, 3)}` : shape === 'masked' ? MASKED_RRN : null,
      address,
      phone: `055-0000-${pad(no, 4)}`,
      mobile: `010-0000-${pad(no, 4)}`,
      isNew,
      back90,
      plan,
      xray,
      days,
    })
  }
  return patients
}

function visitCodes(rand: Rand, p: Patient, first: boolean, firstInMonth: boolean): string[] {
  const codes = p.plan.filter(() => rand() < 0.75)
  if (codes.length === 0) codes.push(p.plan[0])
  if (first) {
    if (rand() < 0.8) codes.push(p.xray)
    if (rand() < 0.1) codes.push('LB01')
    if (rand() < 0.08) codes.push('US01')
    if (rand() < 0.05) codes.push('LB02')
  } else if (firstInMonth && rand() < 0.1) codes.push(p.xray)
  if (rand() < 0.35) {
    codes.push(pick(rand, DRUGS))
    if (rand() < 0.4) codes.push(pick(rand, DRUGS))
  }
  if (rand() < 0.01) codes.push(NEW_CODE)
  return [...new Set(codes)]
}

function paySplit(rand: Rand, amount: number): Pick<Pay, 'cash' | 'card' | 'cashReceipt'> {
  const r = rand()
  if (r < 0.55) return { cash: 0, card: amount, cashReceipt: 0 }
  if (r < 0.85) return { cash: amount, card: 0, cashReceipt: rand() < 0.5 ? amount : 0 } // 현금영수증은 현금 안에 든다
  const cash = Math.floor(amount / 200) * 100
  return { cash, card: amount - cash, cashReceipt: 0 }
}

function makeVisits(rand: Rand, patients: readonly Patient[]): Visit[] {
  const visits: Visit[] = []
  for (const p of patients) {
    p.days.forEach((day, k) => {
      const first = p.isNew && k === 0
      visits.push({ p, day, first, trueFirst: first || (p.back90 && k === 0), codes: visitCodes(rand, p, first, k === 0), text: null, pays: [] })
    })
  }
  visits.sort((a, b) => a.day.localeCompare(b.day) || a.p.chart.localeCompare(b.p.chart))

  // 일부러 넣는 것은 차례 번호로 정해 어느 씨앗에도 들어가게 한다
  let withNoncovered = 0
  visits.forEach((v, k) => {
    if (k % 25 === 7) v.codes = [] // 진찰료만 받은 내원(처방 기록에 없음)
    if (k % 97 === 11 && v.codes.length > 0 && !v.codes.includes(NEW_CODE)) v.codes.push(NEW_CODE)
    v.text = k % 50 === 23 ? null : v.trueFirst ? '초진' : '재진' // 초/재진 빈칸

    let covered = v.trueFirst ? FIRST_EXAM : RETURN_EXAM
    let noncovered = 0
    for (const code of v.codes) {
      const c = CODE_OF.get(code)!
      if (c.covered) covered += c.price * c.unit
      else noncovered += c.price * c.unit
    }
    const insurer = v.p.insurance === '건강보험' ? Math.floor((covered * 7) / 10) : v.p.insurance === '의료급여' ? covered - Math.min(covered, 1_000) : covered
    const copay = covered - insurer
    if (noncovered > 0 && withNoncovered++ % 5 === 0) {
      // 한 환자 하루 수납 두 줄: 급여 몫 · 비급여 몫(카드)
      v.pays = [
        { total: covered, covered, insurer, copay, noncovered: 0, paid: copay, ...paySplit(rand, copay) },
        { total: noncovered, covered: 0, insurer: 0, copay: 0, noncovered, paid: noncovered, cash: 0, card: noncovered, cashReceipt: 0 },
      ]
    } else {
      const paid = copay + noncovered
      v.pays = [{ total: covered + noncovered, covered, insurer, copay, noncovered, paid, ...paySplit(rand, paid) }]
    }
  })
  return visits
}

const sumOf = <T>(items: readonly T[], value: (item: T) => number) => items.reduce((s, item) => s + value(item), 0)
const payTotal = (v: Visit) => sumOf(v.pays, (pay) => pay.total)

// ── 파일 줄 ──────────────────────────────────────────────

const MONTH_TAG = compact(UIS_FAKE_MONTH.from).slice(0, 6)
const MONTH_SPAN = `${UIS_FAKE_MONTH.from} ~ ${UIS_FAKE_MONTH.to}`

function rxlogLines(visits: readonly Visit[]): { lines: RxlogLine[]; dup: number } {
  const lines: RxlogLine[] = []
  let dup = 0
  for (const v of visits) {
    for (const code of v.codes) {
      const line: RxlogLine = { day: v.day, chart: v.p.chart, code, name: CODE_OF.get(code)!.name, doctor: v.p.doctor, visit: v.text, room: v.p.doctor, patient: v.p.name }
      if (lines.length % 300 === 0) {
        lines.push(line) // 같은 (차트, 날, 코드)가 두 줄(읽으면 한 줄)
        dup++
      }
      lines.push(line)
    }
  }
  return { lines, dup }
}

const paidLineOf = (v: Visit, pay: Pay): PaidLine => ({ day: v.day, chart: v.p.chart, patient: v.p.name, insurance: v.p.insurance, ...pay })

function incomeValues(label: string, group: readonly Visit[]): Record<string, number | string> {
  const pays = group.flatMap((v) => v.pays)
  const sum = (key: keyof Pay) => sumOf(pays, (pay) => pay[key])
  const visits = group.length
  const firsts = group.filter((v) => v.trueFirst).length
  return {
    보험구분: label,
    총진료비: sum('total'),
    급여총액: sum('covered'),
    청구액: sum('insurer'),
    진료수납액: sum('paid'),
    본인부담금: sum('copay'),
    비급여: sum('noncovered'),
    초진수: firsts,
    재진수: visits - firsts,
    인원계: visits,
    방문당진료비: Math.floor(sum('total') / visits),
    방문당청구액: Math.floor(sum('insurer') / visits),
    현금수납액: sum('cash'),
    카드수납액: sum('card'),
    현금영수증수납액: sum('cashReceipt'),
  }
}

const EXT: Readonly<Record<UisFakeFormat, string>> = { biff8: '.xls', xlsx: '.xlsx', html: '.xls' }

// ── 모으기 ───────────────────────────────────────────────

export function makeFakeUisarang(options: { seed?: number; format?: UisFakeFormat } = {}): UisFakeMonth {
  const seed = options.seed ?? UIS_FAKE_SEED
  const format = options.format ?? 'biff8'
  const rand = mulberry32(seed)
  const patients = makePatients(rand, workdaysOf(UIS_FAKE_MONTH.from, UIS_FAKE_MONTH.to))
  const visits = makeVisits(rand, patients)
  const worked = [...new Set(visits.map((v) => v.day))].sort()
  const onDay = (day: string) => visits.filter((v) => v.day === day)
  const used = [...new Set(visits.flatMap((v) => v.codes))].sort().map((code) => CODE_OF.get(code)!)

  const files: UisFakeFile[] = []
  const add = (name: string, kind: UisFakeKind, dated: boolean | null, span: UisFakeFile['span'], rows: Row[]) =>
    files.push({ name: `${name}${EXT[format]}`, kind, dated, span, rows, bytes: bookBytes(rows, format) })
  const daySpan = (day: string) => ({ from: day, to: day })

  const rxlog = rxlogLines(visits)
  add(`특정처방병명기록_${MONTH_TAG}`, 'rxlog', null, { ...UIS_FAKE_MONTH }, rxlogRows({ lines: rxlog.lines, span: MONTH_SPAN, repeatEvery: 1_000 }))
  const paidLines = visits.flatMap((v) => v.pays.map((pay) => paidLineOf(v, pay)))
  add(`일일수입통계_환자별_${MONTH_TAG}`, 'paid', true, { ...UIS_FAKE_MONTH }, paidRows({ lines: paidLines, span: MONTH_SPAN, subtotals: true }))
  const people: PatientLine[] = [...patients]
    .sort((a, b) => a.chart.localeCompare(b.chart))
    .map((p) => ({ chart: p.chart, name: p.name, rrn: p.rrn, isNew: p.isNew, insurance: p.insurance, room: p.doctor, address: p.address === '' ? null : p.address, phone: p.phone, mobile: p.mobile }))
  add(`내원일별환자현황_환자_${MONTH_TAG}`, 'dayppl', null, { ...UIS_FAKE_MONTH }, patientRows({ lines: people, span: MONTH_SPAN }))
  const codeLines: CodeLine[] = CODES.filter((c) => c.listed)
    .map((c) => ({ code: c.code, claim: c.claim, name: c.name, type: c.type, price: c.price, payKind: c.covered ? '급여' : '비급여' }))
    .sort((a, b) => String(a.code).localeCompare(String(b.code)))
  add('기초자료_처방', 'codes', null, null, codesRows({ lines: codeLines }))
  const dayLines: VisitLine[] = worked.map((day) => [day, onDay(day).length, onDay(day).filter((v) => v.first).length])
  add(`내원일별환자현황_${MONTH_TAG}`, 'daysum', null, { ...UIS_FAKE_MONTH }, visitsRows({ lines: dayLines, span: MONTH_SPAN }))
  const usesOf = (code: string) => visits.filter((v) => v.codes.includes(code)).length
  const rxLines: RxLine[] = used.map((c) => ({ code: c.code, claim: c.claim, name: c.name, qty: usesOf(c.code) * c.unit, amount: usesOf(c.code) * c.unit * c.price }))
  add(`기간별처방통계_${MONTH_TAG}`, 'rxqty', null, { ...UIS_FAKE_MONTH }, rxRows({ lines: rxLines, span: MONTH_SPAN }))
  for (const day of worked) {
    const group = onDay(day)
    const insurance = INSURANCES.map(([name]) => name)
      .filter((name) => group.some((v) => v.p.insurance === name))
      .map((name) => incomeValues(name, group.filter((v) => v.p.insurance === name)))
    add(`일일수입통계_${compact(day)}`, 'paysum', null, daySpan(day), incomeRows({ span: day, insurance, total: incomeValues('합계', group) }))
  }
  for (const day of worked) {
    const lines = onDay(day).flatMap((v) => v.pays.map((pay) => paidLineOf(v, pay)))
    add(`일일수입통계_환자별_${compact(day)}`, 'paid', false, daySpan(day), paidRows({ lines, span: day, dated: false }))
  }

  // 정답
  const days: UisFakeDay[] = worked.map((day) => {
    const group = onDay(day)
    return {
      day,
      patients: group.length,
      newPatients: group.filter((v) => v.first).length,
      first90: group.filter((v) => v.codes.length > 0 && v.text === '초진' && !v.first).length,
      total: sumOf(group, payTotal),
    }
  })
  const rx: UisFakeRx[] = used.map((c) => {
    const withCode = visits.filter((v) => v.codes.includes(c.code))
    const seen = new Set(withCode.map((v) => v.p.chart))
    const fresh = new Set(withCode.filter((v) => v.first).map((v) => v.p.chart))
    const qty = withCode.length * c.unit
    return { code: c.code, name: c.name, newPatients: fresh.size, returning: seen.size - fresh.size, total: seen.size, qty, amount: qty * c.price }
  })
  const doctorDays: Array<[string, string, number]> = worked.flatMap((day) =>
    [...UIS_DOCTORS]
      .map((doctor) => [day, doctor, sumOf(onDay(day).filter((v) => v.p.doctor === doctor), payTotal)] as [string, string, number])
      .filter((row) => onDay(day).some((v) => v.p.doctor === row[1])),
  )
  const ages = worked.map((day) => {
    const bands = Array<number>(AGE_CELLS).fill(0)
    const newBands = Array<number>(AGE_CELLS).fill(0)
    for (const v of onDay(day)) {
      const at = bandAt(v.p.birth, day)
      bands[at]++
      if (v.first) newBands[at]++
    }
    return { day, bands, newBands }
  })
  const newCount = patients.filter((p) => p.isNew).length
  const answer: UisFakeAnswer = {
    note: NOTE,
    seed,
    month: { ...UIS_FAKE_MONTH },
    today: UIS_FAKE_TODAY,
    doctors: [...UIS_DOCTORS],
    counts: {
      patients: patients.length,
      newPatients: newCount,
      noFirst: patients.length - newCount,
      visits: visits.length,
      rxRows: sumOf(visits, (v) => v.codes.length),
      dupRxlog: rxlog.dup,
      twoPayRows: visits.filter((v) => v.pays.length === 2).length,
      examOnly: visits.filter((v) => v.codes.length === 0).length,
      zeroCharts: patients.filter((p) => p.chart.startsWith('0')).length,
      noBirth: patients.filter((p) => p.birth === null).length,
      blankVisit: visits.filter((v) => v.codes.length > 0 && v.text === null).length,
    },
    notInCodes: used.filter((c) => !c.listed).map((c) => c.code),
    days,
    rx,
    doctorTotals: UIS_DOCTORS.map((doctor) => ({ doctor, total: sumOf(doctorDays.filter((row) => row[1] === doctor), (row) => row[2]) })),
    doctorDays,
    ages,
    groups: GROUP_NAMES.map((name) => ({ name, codes: used.filter((c) => c.name.includes(name)).map((c) => c.code) })),
    files: files.map((f) => ({
      name: f.name,
      kind: f.kind,
      dated: f.dated,
      from: f.span?.from ?? null,
      to: f.span?.to ?? null,
      sha256: createHash('sha256').update(f.bytes).digest('hex'),
    })),
  }
  const withBirth = patients.filter((p) => p.birth !== null)
  const addresses = [...new Set(patients.map((p) => p.address).filter((a) => a !== ''))].sort()
  return {
    files,
    answer,
    people: {
      charts: patients.map((p) => p.chart),
      names: patients.map((p) => p.name),
      births: withBirth.map((p) => p.birth!),
      areas: [...new Set(addresses.map((a) => UIS_FAKE_ADDRESSES.find((x) => x.address === a)!.area))].sort(),
      rrns: withBirth.map((p) => p.rrn!),
      phones: patients.flatMap((p) => [p.phone, p.mobile]),
      addresses,
    },
  }
}

// ── 쓰기 ─────────────────────────────────────────────────

// 2칸 들여쓰기 JSON. 숫자·글자만 든 배열은 한 줄로(날마다 나이대 열 칸이 300줄이 되지 않게)
const toJson = (value: unknown) =>
  `${JSON.stringify(value, null, 2).replace(/\[\n\s+([^[\]{}]*?)\n\s*\]/g, (_, inner: string) => `[${inner.split(/,\n\s+/).join(', ')}]`)}\n`

/** 파일 이름 → 쓸 글자(fixtures/fake-uisarang/) */
export function uisFixtureJson(seed = UIS_FAKE_SEED): Record<string, string> {
  return { 'answer.json': toJson(makeFakeUisarang({ seed }).answer) }
}

export function writeUisFixtures(outDir: string): string[] {
  mkdirSync(outDir, { recursive: true })
  return Object.entries(uisFixtureJson()).map(([name, text]) => {
    const path = join(outDir, name)
    writeFileSync(path, text)
    return path
  })
}

/** 가짜 엑셀을 폴더에 쓴다(손으로 넣어 볼 때. 저장소 안 폴더는 .gitignore가 커밋을 막는다) */
export function writeUisBooks(outDir: string, format: UisFakeFormat = 'biff8'): string[] {
  mkdirSync(outDir, { recursive: true })
  return makeFakeUisarang({ format }).files.map((f) => {
    const path = join(outDir, f.name)
    writeFileSync(path, f.bytes)
    return path
  })
}

function main(script: string, args: readonly string[]) {
  const root = resolve(dirname(script), '..')
  const written = writeUisFixtures(join(root, 'fixtures', 'fake-uisarang'))
  const books = args.indexOf('--books')
  if (books !== -1) {
    const dir = args[books + 1]
    if (dir === undefined) throw new Error('--books 뒤에 폴더를 주세요')
    const at = args.indexOf('--format')
    const format = (at === -1 ? 'biff8' : args[at + 1]) as UisFakeFormat
    if (!(format in EXT)) throw new Error(`--format은 biff8 · xlsx · html: ${format}`)
    written.push(...writeUisBooks(resolve(dir), format))
  }
  for (const path of written) console.log(relative(root, path))
}

// 직접 돌릴 때만(시험이 import하면 돌지 않는다). import.meta를 쓰지 않는다(make-fake-fixtures.ts와 같은 까닭)
const script = process.argv[1] === undefined ? '' : resolve(process.argv[1])
if (/[\\/]fixtures[\\/]make-fake-uisarang\.ts$/.test(script)) {
  main(script, process.argv.slice(2))
}
