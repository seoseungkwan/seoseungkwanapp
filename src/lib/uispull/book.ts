// 의사랑의 한 달 합계를 여섯 장짜리 엑셀로 만든다.
// 다른 PC에서도 보는 파일이므로 환자를 알아볼 수 있는 칸은 빼고 집계에 필요한 값만 쓴다.
import { compareYmd } from '@/lib/analytics/dates'
import { writeBook, type BookValue } from '@/lib/parsers/uisarang/hapbon/book'
import { hasPrivateShape, MIN_REGION_PATIENTS } from '@/lib/payload/validate'

type Count = { label: string; count: number }
/** null = 모름(못 받음). 0으로 적지 않고 빈칸으로 둔다(AC-18110.5) */
type Amount = number | null

export type UisBookInput = {
  month: string
  made: string
  days: Array<{ day: string; visits: number; fresh: number }>
  sales: Array<{ day: string; total: Amount; covered: Amount; uncovered: Amount; cash: Amount; card: Amount }>
  rx: Array<{ code: string; name: string; qty: number; amount: number }>
  doctors: Array<{ room: string; visits: number; fresh: number; amount: number | null }>
  people: { ages: Count[]; sexes: Count[]; towns: Count[] }
  gaps: string[]
}

type DayRow = [day: string, ...values: Amount[]]

/** 한 칸의 합계. 줄이 없거나 모르는 날이 하나라도 있으면 합계도 모른다 */
const sumOf = (values: readonly Amount[]): Amount => (values.length === 0 ? null : values.reduce((sum, value) => (sum === null || value === null ? null : sum + value)))

function dailyRows(header: string[], rows: DayRow[]): BookValue[][] {
  rows.sort(([a], [b]) => compareYmd(a, b))
  const columns = rows.map(([, ...values]) => values)
  return [header, ...rows, ['합계', ...header.slice(1).map((_, i) => sumOf(columns.map((values) => values[i] ?? null)))]]
}

// 처방 이름이나 못 받은 자료 설명에도 연락처가 섞일 수 있다.
const safeText = (value: string) => (hasPrivateShape(value) ? '가림' : value)

function peopleRows({ ages, sexes, towns }: UisBookInput['people']): BookValue[][] {
  const rows: BookValue[][] = [['나눔', '이름', '온 환자']]
  for (const { label, count } of ages) rows.push(['나이대', safeText(label), count])
  for (const { label, count } of sexes) rows.push(['성별', safeText(label), count])

  let other = 0
  for (const { label, count } of towns) {
    if (count < MIN_REGION_PATIENTS || label === '그 밖') other += count
    else rows.push(['동네', safeText(label), count])
  }
  if (other > 0) rows.push(['동네', '그 밖', other])
  return rows
}

export function uisBook(input: UisBookInput): ArrayBuffer {
  const days = input.days.map<DayRow>(({ day, visits, fresh }) => [safeText(day), visits, fresh, visits - fresh])
  const sales = input.sales.map<DayRow>(({ day, total, covered, uncovered, cash, card }) => [safeText(day), total, covered, uncovered, cash, card])
  const rx = [
    ['처방코드', '처방 이름', '총투여량', '총액'],
    ...input.rx.map(({ code, name, qty, amount }) => [safeText(code), safeText(name), qty, amount]),
  ]
  const doctors = [
    ['진료실', '온 환자', '신환', '총진료비'],
    ...input.doctors.map(({ room, visits, fresh, amount }) => [safeText(room), visits, fresh, amount]),
  ]
  const guide = [
    ['달', safeText(input.month)],
    ['만든 때', safeText(input.made)],
    ['이 파일에는 합계만 담았어요.'],
    ['환자 한 명씩 적힌 줄은 없어요.'],
    ...input.gaps.map((gap) => ['못 받은 자료', safeText(gap)]),
  ]
  if (input.gaps.length === 0) guide.push(['못 받은 자료가 없어요.'])

  return writeBook([
    ['날짜별 환자', dailyRows(['날짜', '온 환자', '신환', '재진'], days)],
    ['날짜별 매출', dailyRows(['날짜', '총진료비', '급여', '비급여', '현금', '카드'], sales)],
    ['처방별', rx],
    ['원장님별', doctors],
    ['나이대 · 성별 · 동네', peopleRows(input.people)],
    ['안내', guide],
  ])
}
