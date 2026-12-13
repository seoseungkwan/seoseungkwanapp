// 가짜 청구 파일(EUC-KR 고정 자리) 만들기. 이름은 '가상환자NN', 주민번호 · 기관기호는 지어낸 값이다. 실제 청구 파일을 저장소에 두지 않는다

export type FakeClaim = {
  name: string
  rrn?: string
  date: string // YYYYMMDD
  dx: [code: string, pos: '1' | '2' | '3'][]
  items: { code: string; price?: number; qty?: number; cnt?: number; days?: number; hang?: string }[]
  out?: { code: string; qty?: number; cnt?: number; days?: number; pay?: string }[]
  memos?: string[]
}
type Form = 'H010' | 'H011' | 'C010'

// 쓰는 한글만 EUC-KR로 바꾼다(브라우저 · Node에는 EUC-KR 만들기가 없다): 두 바이트 전부를 풀어 거꾸로 찾는 표
const table = new Map<string, [number, number]>()
const decoder = new TextDecoder('euc-kr')
for (let a = 0xa1; a <= 0xfe; a++) for (let b = 0xa1; b <= 0xfe; b++) {
  const ch = decoder.decode(new Uint8Array([a, b]))
  if (ch.length === 1 && ch !== '\ufffd') table.set(ch, [a, b])
}
export function euckr(text: string): number[] {
  return [...text].flatMap((ch) => {
    const code = ch.charCodeAt(0)
    if (code < 0x80) return [code]
    const pair = table.get(ch)
    if (!pair) throw new Error('EUC-KR에 없는 글자')
    return pair
  })
}
const left = (text: string, width: number) => {
  const bytes = euckr(text)
  return [...bytes, ...Array(Math.max(0, width - bytes.length)).fill(0x20)].slice(0, width)
}
const right = (value: string | number, width: number) => left(String(value).padStart(width), width)

export function fakeSam(claims: FakeClaim[], form: Form = 'H010', opts: { billNo?: string; newline?: string; said?: number } = {}): Uint8Array {
  const bill = opts.billNo ?? '2026120001'
  const car = form === 'C010'
  // 머리줄 자리는 실제 파일과 같다: 앞 6칸(자동차보험 8칸) · 청구번호 10 · 서식 4 · 기관기호 8 · 7칸 · 진료 연월 6 · 명세서 수 6
  const head = `${car ? '020020  ' : '090090'}${bill}${form}9999999914 01 2${claims[0]?.date.slice(0, 6) ?? '202612'}`
  const lines: number[][] = [[...left(head, car ? 43 : 41), ...right(opts.said ?? claims.length, 6), ...left('', 250)]]
  claims.forEach((claim, i) => {
    const key = `${bill}${String(i + 1).padStart(5, '0')}`
    const put = (type: string, ...parts: number[][]) => lines.push([...left(key + type, 17), ...parts.flat()])
    const rrn = claim.rrn ?? `900101${String(1000000 + i)}`
    const name = left(claim.name, 20)
    if (car) put('AC', left('99999999999', 35), left('99999999-99999-99-999', 30), left('99-999999-9999999', 17), name, left(rrn, 13), left('  1  1  1', 51))
    else put('AH', left('9999999999999999999999 9', 48), left('가상세대주', 20), left('99999999999', 20), name, left(rrn, 13), left('  1  1', 210))
    claim.dx.forEach(([code, pos]) => put(`B${pos}`, left(code, 6), left('01', 4), left(claim.date, 19)))
    claim.items.forEach((item, n) => {
      const { price = 10000, qty = 1, cnt = 1, days = 1, hang = '06' } = item
      const amt = Math.floor(price * qty * cnt * days)
      const body = [left(item.code, 10), right(Math.round(price * 100), 10), right(Math.round(qty * 100), 7), right(cnt, 3), right(days * 10000, 9), right(amt, 10), right(n + 1, 10)]
      put(`C${hang[0]}`, left(`${hang[1] ?? ' '}01   1${/^\d{9}$/.test(item.code) ? '3' : '1'}`, 8), ...body, left('', car ? 17 : 118))
    })
    ;(claim.out ?? []).forEach((item, n) => put('D2', left('202612130001', 12), right(n + 1, 3), left('     03', 7), left(item.code, 9), right(Math.round((item.qty ?? 1) * 10000), 9), right(item.cnt ?? 1, 2), right(item.days ?? 3, 3), left(item.pay ?? '', 1)))
    ;(claim.memos ?? []).forEach((memo) => put('E1', left('', 17), left('MX999', 5), euckr(memo)))
  })
  const eol = euckr(opts.newline ?? '\r\n')
  return new Uint8Array(lines.flatMap((line) => [...line, ...eol]))
}
