import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import type { BitAnswer, DemoInsurance, DemoOrder, DemoVisit, DemoWorld, Row } from '../../types'
import { DEMO_CODES, visitsIn } from '../../world'

// 도우미 sam.latest 답(specs/demo AC-14005.1): 심평원 송신 프로그램 폴더에 있을 법한 청구 파일 목록과 그 파일의 바이트.
// 파일은 세계의 그 달 내원으로 만든다: EUC-KR 고정 자리 글(읽는 쪽 lib/precheck/sam/parse.ts). 주민번호 · 기관기호는 있을 수 없는 값이다

type Form = 'H010' | 'H011' | 'C010'
const FORMS: readonly { form: Form; insurance: readonly DemoInsurance[] }[] = [
  { form: 'H010', insurance: ['건강보험'] },
  { form: 'H011', insurance: ['의료급여1종', '의료급여2종'] },
  { form: 'C010', insurance: ['자동차보험'] },
]
type SamEntry = { id: string; place: 'new' | 'sent'; form: Form; month: string; at: string }

const STANDARD = new Map(DEMO_CODES.map((code) => [code.code, code.standard]))
/** 처방 줄의 항 번호: 진찰료 01 · 약 04 · 주사 05 · 이학요법 07 · 처치 08 · 영상 S */
const HANG: Partial<Record<DemoOrder['kind'], string>> = { fee: '01', drug: '04', injection: '05', block: '08', physio: '07', manual: '07', exam: 'S ' }
const NO_PERSON = '999999'

/** 지난달 파일은 지난 진료일 저녁에 만들어 아직 안 보냈고, 그 앞 두 달은 다음 달 초에 보냈다 */
function entries(w: DemoWorld): SamEntry[] {
  let made = addDays(w.today, -1)
  while (w.visitsOn(made).length === 0) made = addDays(made, -1)
  return [1, 2, 3].flatMap((back) => {
    const month = addMonths(monthOf(w.today), -back)
    const sent = `${addMonths(month, 1)}-0${2 + back}`
    return FORMS.map(({ form }, index): SamEntry => ({
      id: `${month.replace('-', '')}00000000d${index}`,
      place: back === 1 ? 'new' : 'sent',
      form,
      month,
      at: back === 1 ? `${made}T18:${32 + index * 3}` : `${sent}T18:${24 + index * 2}`,
    }))
  })
}

/** 그 파일에 드는 내원: 그 보험 환자의 급여 처방이 있는 날 */
const claimsOf = (w: DemoWorld, { form, month }: SamEntry): DemoVisit[] => {
  const { insurance } = FORMS.find((item) => item.form === form)!
  const { from, to } = monthRange(month)
  return visitsIn(w, from, to).filter((visit) => insurance.includes(w.patient(visit.chart)!.insurance) && visit.orders.some((order) => order.covered))
}

// ── EUC-KR 글 만들기 ────────────────────────────────────────────
// 브라우저에는 EUC-KR로 바꾸는 길이 없다: 두 바이트 표를 한 번 풀어 거꾸로 찾는다
let pairs: Map<string, readonly [number, number]> | null = null
function pairOf(letter: string): readonly [number, number] {
  if (pairs === null) {
    pairs = new Map()
    for (let a = 0xa1; a <= 0xfe; a++) {
      const row = new Uint8Array(94 * 3)
      for (let i = 0; i < 94; i++) row.set([a, 0xa1 + i, 0x0a], i * 3)
      const letters = new TextDecoder('euc-kr').decode(row).split('\n')
      for (let i = 0; i < 94; i++) if (letters[i]?.length === 1 && letters[i] !== '\ufffd') pairs.set(letters[i]!, [a, 0xa1 + i])
    }
  }
  return pairs.get(letter) ?? [0x3f, 0x3f]
}
/** 바이트 하나를 글자 하나로 적은 글(자리 맞추기용) */
function euckr(text: string): string {
  let out = ''
  for (const letter of text) out += letter < '\x80' ? letter : String.fromCharCode(...pairOf(letter))
  return out
}
const left = (text: string, width: number) => text.slice(0, width).padEnd(width)
const right = (value: string | number, width: number) => String(value).padStart(width)

/** 청구 파일 하나(바이트를 글자로 적은 글) */
function samText(w: DemoWorld, entry: SamEntry): string {
  const car = entry.form === 'C010'
  const bill = `${entry.month.replace('-', '')}000${1 + FORMS.findIndex((item) => item.form === entry.form)}`
  const visits = claimsOf(w, entry)
  const head = `${car ? '020020  ' : '090090'}${bill}${entry.form}0000000014 01 2${entry.month.replace('-', '')}`
  const lines = [left(head, car ? 43 : 41) + right(visits.length, 6)]
  visits.forEach((visit, index) => {
    const key = `${bill}${String(index + 1).padStart(5, '0')}`
    const person = w.patient(visit.chart)!
    const who = left(euckr(person.name), 20) + NO_PERSON + visit.chart.padStart(7, '0')
    const put = (type: string, body: string) => lines.push(left(key + type, 17) + body)
    put(car ? 'AC' : 'AH', ' '.repeat(car ? 82 : 88) + who)
    visit.dx.forEach((dx) => put(dx.main ? 'B1' : 'B2', left(dx.code, 6) + left('05', 4) + visit.date.replaceAll('-', '')))
    const covered = visit.orders.filter((order) => order.covered && STANDARD.get(order.code))
    let line = 0
    for (const order of covered.filter((item) => item.amount > 0)) {
      const price = Math.round((order.amount / (order.qty * order.days)) * 100)
      const code = STANDARD.get(order.code)!
      const hang = HANG[order.kind] ?? '08'
      put(`C${hang[0]}`, `${hang[1]}01   1${/^\d{9}$/.test(code) ? '3' : '1'}` + left(code, 10) + right(price, 10) + right(Math.round(order.qty * 100), 8) + right(1, 3) + right(order.days * 10_000, 9) + right(order.amount, 10) + right(++line, 10))
    }
    covered
      .filter((item) => item.amount === 0)
      .forEach((order, n) => put('D2', `${visit.date.replaceAll('-', '')}${String((index % 9_000) + 1).padStart(4, '0')}${right(n + 1, 3)}     03${STANDARD.get(order.code)}${right(10_000, 9)}${right(order.qty, 2)}${right(order.days, 3)} `))
    if (visit.memo !== null) put('E1', ' '.repeat(17) + 'MX999' + euckr(visit.memo.replaceAll('\n', ' ')))
  })
  return lines.join('\r\n') + '\r\n'
}

/** pick이 없으면 목록, 있으면 그 파일. 폴더에 없는 번호는 도우미처럼 E-SAM-GONE */
export function samLatest({ pick }: Row, w: DemoWorld): BitAnswer {
  const all = entries(w)
  if (pick === undefined) {
    const files = all.map((entry) => ({ id: entry.id, place: entry.place, form: entry.form, month: entry.month.replace('-', ''), claims: claimsOf(w, entry).length, at: entry.at }))
    return { text: JSON.stringify({ v: 1, found: true, files, locked: [] }) }
  }
  const entry = all.find((item) => item.id === pick)
  return entry ? { text: JSON.stringify({ v: 1, data: btoa(samText(w, entry)) }) } : { error: 'E-SAM-GONE' }
}
