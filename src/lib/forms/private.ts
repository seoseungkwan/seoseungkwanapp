import { hasPrivateShape } from '@/lib/payload/validate'

// 바깥 AI로 보내고 받는 서식 글의 개인정보 모양(privacy-wide AC-17901.1, ADR-028).
// hasPrivateShape(처방코드를 잘못 거르지 않게 좁음)에 사람이 손으로 적는 나눔 모양을 더한다.
// 붙여 쓴 9~11자리는 더 보지 않는다: 0으로 시작하는 9자리 처방코드가 있다(붙여 쓴 01x 전화는 hasPrivateShape가 막는다)
const SEP = ' *[-. ] *' // 나눔 하나(앞뒤 빈칸 허용)
const OPT = ' *[-. ]? *' // 나눔 있어도 없어도
const BOXED_PHONE = new RegExp(`(?<!\\d)(?:\\+82${OPT}\\(?0?\\d{1,2}\\)?|\\(?0\\d{1,2}\\))${OPT}\\d{3,4}${OPT}\\d{4}(?!\\d)`)
// 나눔 있는 전화는 실제 국번 모양으로만, 앞이 날짜 나눔(. - /)이 아닐 때만 본다: '12.05 0900 - 1800' · '12.02 0900 - 1800'처럼 날짜 뒤 시간을 전화로 읽지 않게
const AREA = '(?:02|0[3-6][1-5]|01[016789]|070|080|050\\d?)'
const SPLIT_PHONE = new RegExp(`(?<![\\d./-])${AREA}(?:${SEP}\\d{3,4}${OPT}|${OPT}\\d{3,4}${SEP})\\d{4}(?!\\d)`)
const SPLIT_NATIONAL_ID = /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]) *[-. ] *\d{7}(?!\d)/
const SHAPES = [BOXED_PHONE, SPLIT_PHONE, SPLIT_NATIONAL_ID]
const DASHES = /[－—–―‐‑−ㅡ]/g
const NUMBER_MARKS = /\p{No}/gu // ①·² 같은 딸린 숫자

// 검사에만 쓰는 맞춘 글: 줄표 → '-', 탭 → 빈칸, 전각 숫자 → 숫자(NFKC). 번호 글자를 빈칸으로 바꾼 것도 본다(lib/worklog/notes와 같은 까닭)
function formsOf(text: string): string[] {
  const plain = text.replace(DASHES, '-').replace(/\t/g, ' ')
  return [plain.normalize('NFKC'), plain.replace(NUMBER_MARKS, ' ').normalize('NFKC')]
}

export function isPrivateText(text: string): boolean {
  if (hasPrivateShape(text)) return true
  return formsOf(text).some((form) => hasPrivateShape(form) || SHAPES.some((shape) => shape.test(form)))
}
