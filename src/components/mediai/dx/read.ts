import { findDays } from '@/lib/mediai/numbers/days'

// 질문이 '이 처방에 어떤 상병이 있어야 하나'를 묻는 글인지 읽는다(spec mediai-dx REQ-13601, design.md 3절). 순수 함수이고 AI를 부르지 않는다.
// 처방 → 상병 한쪽으로만 답한다. 상병을 들고 처방을 물으면 처방을 권하지 않고 정해 둔 글을 보인다(ADR-081)

/** word = 처방으로 찾을 말(적은 그대로). null = 이 질문이 아님 → 통계 · 메뉴얼로 간다 */
export type DxRead = { kind: 'dx'; word: string } | { kind: 'say'; text: string } | null

const BACKWARD: DxRead = { kind: 'say', text: '상병을 보고 처방을 권해 드리지는 않아요. 처방 이름으로 물으면 있어야 할 상병을 알려 드려요. 예: 도수치료 상병 뭐 있어야 해' }
const NO_ORDER: DxRead = { kind: 'say', text: '어느 처방인지 함께 적어 주세요. 예: 도수치료 상병 뭐 있어야 해' }

// ── 이 질문이 아닌 말 ─────────────────────────────────

/** 이 말이 들면 세는 글 · 병원 일 · 서류와 돈이다. 처방 이름 안에 든 말이 있으면 안 된다(AC-13602.4 시험이 표의 모든 이름으로 본다) */
const OTHER_ASKS = [
  /몇|환자|많|흔|순위|별|비율|통계/,
  /어떻|누가|왜|언제|어디|방법|입력|빠지|바꿔|고쳐|차이|영어|여러\s?개|지워|수정|삭제|저장|등록|검색|전송|찾는|순서|물어|적어|잘못/,
  /확인서|진단서|소견서|서류|영수증|처방전|신청서|실비|보험|산재|자보|얼마|비용|떼|발급/,
]
/** 날짜를 적었는지만 본다. 오늘이 며칠인지는 답에 쓰이지 않아 정해 둔 날로 부른다 */
const hasDate = (question: string) => findDays(question, '2026-01-01').days !== null

// ── 상병 말 · 상병 코드 ───────────────────────────────

/** 주상병 · 부상병 · 상병휴가 · 상병수당은 상병을 묻는 말이 아니다 */
const DX = String.raw`(?:(?<![주부])상병(?!\s?(?:휴가|수당))명?|진단명|(?<!상)병명)`
const DX_WORD = new RegExp(DX)
/** 상병 말 바로 뒤의 토씨. 긴 것부터 */
const DX_WORDS = new RegExp(`${DX}(?:이라면|에는|에서|으로|이면|이랑|이나|은|는|이|가|을|를|도|에|의|로|만|과|와|랑)?`, 'g')
/** 글자 하나 + 숫자 둘이나 셋(M17 · m751). 비타민 B12와 HLA-B27은 상병이 아니고, 숫자 넷(M0111)은 처방 코드일 수 있다 */
const DX_CODE = /(?<![\p{L}\p{N}-])(?<!HLA\s*)(?!B12(?!\d))[A-Z]\d{2,3}(?!\d)/iu

const WHICH = /무슨|어떤|뭐/
const ORDER = /약|주사|처방|치료/
/** 상병 말 없이 'S83이면 어떤 처방 넣어' */
const WHICH_ORDER = /(?:무슨|어떤|뭐).*(?:처방|약|주사|치료)/
/** '무릎 관절염 상병이면 …' */
const GIVEN = new RegExp(String.raw`${DX}(?:이면|이라면|\s?일\s?때|에는|에)(.*)`)

function isBackward(question: string, hasDx: boolean): boolean {
  const code = DX_CODE.exec(question)
  if (code !== null && (hasDx || WHICH_ORDER.test(question.slice(code.index + code[0].length)))) return true
  const after = GIVEN.exec(question)?.[1] ?? ''
  return WHICH.test(after) && ORDER.test(after)
}

// ── 찾을 말 ───────────────────────────────────────────

/** 낱말 통째로만 뗀다. '코드'를 글자로 떼면 '코데인' 같은 이름이 다친다 */
const FILLER = /^(?:(?:뭐|뭘|넣|있|되|돼|알려|잡|필요|가능|인정).*|.*려면|무슨|어떤|해|해요|해야|써|써야|쓸|수|때|찍을|맞는|맞을|좀|거|걸|할|받을|하나요|할까요|주세요|함께|같이|코드[은는이가을를도로에의]?)$/
const EDGE = /^[\s?!.,~'"‘’“”]+|[\s?!.,~'"‘’“”]+$/g

function wordOf(question: string): string {
  const words = question.replace(DX_WORDS, ' ').split(/\s+/)
  return words.filter((word) => !FILLER.test(word.replace(EDGE, ''))).join(' ').replace(EDGE, '')
}

export function readDx(asked: string): DxRead {
  const question = asked.replace(/\s+/g, ' ')
  if (OTHER_ASKS.some((words) => words.test(question)) || hasDate(question)) return null
  const hasDx = DX_WORD.test(question)
  if (isBackward(question, hasDx)) return BACKWARD
  if (!hasDx) return null
  const word = wordOf(question)
  if (word === '') return NO_ORDER
  return Array.from(word).length === 1 ? null : { kind: 'dx', word }
}
