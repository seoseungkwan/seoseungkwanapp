import type { AskHospital, Heard } from './types'

// 목록에 없는 오타를 고쳐 읽기(spec mediai-numbers AC-13401.10, design.md 3절 7번). 순수 함수이고 AI를 부르지 않는다.
// 못 알아들은 말 속에서 아는 말과 글자 수가 같고 자모 하나만 다른 자리를 찾아 바꾼다. 바꾼 말은 답에 적어 사람이 알 수 있게 한다

/** 못 알아들은 말과 글 속 자리 */
export type Word = { at: number; word: string }

/** 오타에서 찾을 아는 말. 날짜 · 무엇 · 묻는 말 · 병원 묶음 말. 그냥 지나치는 군말(하루 · 전부 · 전체)은 넣지 않는다 — 모르는 말이 사라져 전체 숫자를 답하게 된다 */
export const KNOWN: readonly string[] =
  '오늘 어제 그제 그저께 어저께 엊그제 이번달 지난달 지지난달 저번달 이번주 지난주 지지난주 저번주 작년 올해 재작년 최근 월요일 화요일 수요일 목요일 금요일 토요일 일요일 환자 신환 초진 재진 매출 매출액 내원 방문 접수 총진료비 진료비 신규 평균 얼마 몇명 알려줘 말해줘 보여줘 알려주세요 병원 의원 각병원 모든 모든병원 전체병원 병원별 병원마다'.split(' ')

/** 아는 말과 자모 하나 차이지만 뜻이 따로 있는 말. 바꾸지 않는다 */
const REAL: ReadonlySet<string> = new Set(
  '언제 이제 매일 매달 매주 매년 내일 모레 환불 환기 환갑 한자 재직 재산 재질 신청 작은 작업 오는 영원 병명 병가 직원 의사 의견 점수 접시 접종 최대 최소 최고 초등 모두 모든 전화 수가 수납 수술 수액 수면 이번 저번 다음 대출 배출 매진 내진 대진 자진 촉진 추진 정수 항문 혼자 순환 퇴근 억제 학년 장년 오해 엄마 설마 하부 대원 위원 요원 전치 전제 지난날 전일 전원 이날 그저 별원 분원 개원 신고 신구 신관 환아 오진 소진 반문 창문 병환 자원 이원 외원 요일 오른 올레 최종 매실 접속 검수 회원 정원 재원 포진 이탈 깨진 매물'.split(' '),
)
const LONGEST = 8

const jamoOf = (text: string) => Array.from(text.normalize('NFD'))

/** 자모 하나만 다른가(바뀜 · 끼움 · 빠짐 하나). 같은 말은 아니다 */
function isNear(a: string, b: string): boolean {
  const [x, y] = [jamoOf(a), jamoOf(b)]
  if (a === b || Math.abs(x.length - y.length) > 1) return false
  let i = 0
  while (i < x.length && x[i] === y[i]) i++
  const rest = (list: readonly string[], from: number) => list.slice(from).join('')
  return rest(x, i + 1) === rest(y, i + 1) || rest(x, i) === rest(y, i + 1) || rest(x, i + 1) === rest(y, i)
}

/** 낱말에서 바꿀 자리 하나. 긴 것부터 보고, 같은 길이에 맞는 말이 둘이면 바꾸지 않는다 */
function slipOf(word: string, known: readonly string[]): (Heard & { at: number }) | null {
  for (let size = Math.min(word.length, LONGEST); size >= 2; size--) {
    const hits: (Heard & { at: number })[] = []
    for (let at = 0; at + size <= word.length; at++) {
      const from = word.slice(at, at + size)
      if (REAL.has(from) || known.includes(from)) continue
      for (const to of new Set(known)) if (to.length === size && isNear(from, to)) hits.push({ at, from, to })
    }
    if (hits.length > 0) return hits.length === 1 ? hits[0]! : null
  }
  return null
}

/** 못 알아들은 말마다 한 자리씩 바꾼 글. 바꿀 것이 없으면 null */
export function mend(text: string, unknown: readonly Word[], known: readonly string[]): { text: string; heard: Heard[] } | null {
  let mended = text
  const heard: Heard[] = []
  // 뒤에서부터 바꿔야 앞말의 자리가 밀리지 않는다
  for (const { at, word } of [...unknown].sort((a, b) => b.at - a.at)) {
    const typed = /^[A-Za-z]+$/.test(word) ? fromKeys(word) : null
    const slip = typed !== null ? { at: 0, from: word, to: typed } : slipOf(word, known)
    if (slip === null) continue
    mended = mended.slice(0, at + slip.at) + slip.to + mended.slice(at + slip.at + slip.from.length)
    heard.unshift({ from: slip.from, to: slip.to })
  }
  return heard.length === 0 ? null : { text: mended, heard }
}

// ── 한/영을 바꾸지 않고 친 글(두벌식) ──────────────────────

const KEYS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Array.from('rRseEfaqQtTdwWczxvg', (key, i) => [key, 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'[i]!])),
  ...Object.fromEntries(Array.from('koiOjpuPhynbml', (key, i) => [key, 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅛㅜㅠㅡㅣ'[i]!])),
}
const LEADS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
const VOWELS = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅗㅏ', 'ㅗㅐ', 'ㅗㅣ', 'ㅛ', 'ㅜ', 'ㅜㅓ', 'ㅜㅔ', 'ㅜㅣ', 'ㅠ', 'ㅡ', 'ㅡㅣ', 'ㅣ']
const TAILS = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']
const longest = (list: readonly string[]) => [...list].filter((one) => one !== '').sort((a, b) => b.length - a.length).join('|')
/** 첫소리 + 가운뎃소리 + 받침. 받침 뒤에 가운뎃소리가 오면 그 자음은 다음 글자의 첫소리다 */
const SYLLABLE = new RegExp(`([${LEADS}])(${longest(VOWELS)})((?:${longest(TAILS)})(?![ㅏ-ㅣ]))?`, 'g')

/** 영문 자판으로 친 한글. 글자가 하나라도 온전하지 않으면 null */
export function fromKeys(text: string): string | null {
  // 된소리가 없는 자판 글자는 대문자로 쳐도 같다(CapsLock이 아니라 첫 글자만 큰 글)
  const jamo = Array.from(text, (key) => KEYS[key] ?? KEYS[key.toLowerCase()] ?? key).join('')
  const word = jamo.replace(SYLLABLE, (_, lead: string, vowel: string, tail: string | undefined) =>
    String.fromCharCode(0xac00 + (LEADS.indexOf(lead) * 21 + VOWELS.indexOf(vowel)) * 28 + TAILS.indexOf(tail ?? '')),
  )
  return /[ㄱ-ㅣ]/.test(word) || !/[가-힣]/.test(word) ? null : word
}

// ── 병원 이름 ──────────────────────────────────────────

const PLAIN = /(?:정형|신경|성형|흉부)?외과|(?:마취)?통증의학과|재활의학과|가정의학과|영상의학과|신경과|내과|소아과|산부인과|피부과|비뇨의학과|안과|이비인후과|치과|한방병원|한의원|병원|의원|클리닉|\s/g

/** 이름에서 견줄 조각: 진료과와 병원 글자를 뺀 세 글자 이상 조각. 두 글자는 다른 말과 겹친다('나이' · '사이'와 하이튼튼의 '하이') */
export function namesOf(hospitals: readonly AskHospital[]): string[] {
  const cores = hospitals.flatMap(({ name }) => name.normalize('NFKC').replace(PLAIN, '|').split('|'))
  const pieces = (core: string) => Array.from(core).flatMap((_, at) => Array.from({ length: core.length }, (__, i) => core.slice(at, i + 1)).filter((piece) => piece.length >= 3))
  return [...new Set(cores.flatMap(pieces))]
}
