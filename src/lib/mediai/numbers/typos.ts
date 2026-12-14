import type { AskHospital, Heard } from './types'

// 목록에 없는 오타를 고쳐 읽기(spec mediai-numbers AC-13401.10, design.md 3절 7번). 순수 함수이고 AI를 부르지 않는다.
// 못 알아들은 말 속에서 아는 말과 글자 수가 같고 자모 하나만 다른 자리를 찾아 바꾼다. 바꾼 말은 답에 적어 사람이 알 수 있게 한다

/** 못 알아들은 말과 글 속 자리 */
export type Word = { at: number; word: string }

/**
 * 오타에서 찾을 아는 말. 날짜 · 무엇 · 묻는 말. 다른 말 앞뒤에서 그냥 지나치는 말(하루 · 전체 · 내원 · 방문 · 접수 · 신규)은 넣지 않는다 —
 * 모르는 말이 그것으로 바뀌면 사라져 전체 숫자를 답하게 된다. 병원 · 의원은 앞뒤 말을 함께 본다(clinicOf)
 */
export const KNOWN: readonly string[] =
  '오늘 어제 그저께 어저께 엊그제 이번달 지난달 지지난달 저번달 이번주 지난주 지지난주 저번주 작년 올해 재작년 최근 월요일 화요일 수요일 목요일 금요일 토요일 일요일 환자 신환 초진 재진 매출 매출액 총진료비 진료비 평균 얼마 몇명 알려줘 말해줘 보여줘 알려주세요'.split(' ')

/** 아는 말과 자모 하나 차이지만 뜻이 따로 있는 말. 바꾸지 않는다 */
const REAL: readonly string[] =
  '월마 일마 알마 맹출 환타 언제 이제 어케 어게 어데 어째 어찌 억제 아제 매일 매달 매주 매년 내일 모레 오는 오른 올래 올레 오해 학년 장년 저번날 이번날 지난날 전일 이날 그저 환불 환기 환갑 환아 한자 혼자 재직 재산 재질 재원 작은 작업 신청 신고 신구 신관 추진 촉진 자진 최대 최소 최고 최종 매진 매실 매물 대출 배출 얼음 엄마 설마 몇병 몇편 몇평 병명 병가 병환 의사 의견 직원 초등 이번 저번 다음 모두 영원 점수 접시 접종 모든 전화 수가 수납 수술 수액 수면 내진 대진 정수 항문 순환 퇴근 하부 대원 위원 요원 전치 전제 전원 별원 분원 개원 오진 소진 반문 창문 자원 이원 외원 요일 접속 검수 회원 정원 포진 이탈 깨진'.split(' ')
const LONGEST = 8
/** 이보다 길게 이어진 못 알아들은 말은 낱말이 아니라 견주지 않는다(같은 글자를 길게 누른 글) */
const ENDLESS = 30

/**
 * 다른 읽기(통계 묻기)가 더하는 말. counted = 이름과 헷갈리는 두 글자 말이라 바로 뒤에 세는 말(몇 건)이 올 때만 고친다 · real = 바꾸지 않는 말.
 * 더하지 않으면 다섯 숫자 읽기와 같다
 */
export type Lexicon = { known: readonly string[]; counted: readonly string[]; real: readonly string[] }
const NONE: Lexicon = { known: [], counted: [], real: [] }

const jamoOf = (text: string) => Array.from(text.normalize('NFD'))

/** 자모 하나만 다른가(바뀜 · 끼움 · 빠짐 하나). 같은 말은 아니다 */
export function isNear(a: string, b: string): boolean {
  const [x, y] = [jamoOf(a), jamoOf(b)]
  if (a === b || Math.abs(x.length - y.length) > 1) return false
  let i = 0
  while (i < x.length && x[i] === y[i]) i++
  const rest = (list: readonly string[], from: number) => list.slice(from).join('')
  return rest(x, i + 1) === rest(y, i + 1) || rest(x, i) === rest(y, i + 1) || rest(x, i + 1) === rest(y, i)
}

// 목록에 없는 병원 이름은 아는 말과 자모 하나 차이인 것이 많다(노원 · 예원 · 해진 · 신한의원). 이름일 수 있는 자리면 고치지 않는다(AC-13401.5)

/** 바로 뒤에 병원 · 의원 · 진료과가 오면 병원 이름이다. '병원별'은 아니다 */
const NAMED_AFTER = /^\s?(?:병원|의원|클리닉|한의원|치과|안과|[가-힣]{1,6}과(?![가-힣]))(?!\s?(?:별|마다))/
/** 신환 · 초진 · 재진은 사람 · 병원 이름과 헷갈려 바로 뒤에 세는 말이나 다른 물음, 글 끝이 올 때만 고친다(토씨는 건너뛴다). '신화 총매출'처럼 돈을 묻는 말이면 이름이다 */
const KINDS: ReadonlySet<string> = new Set(['신환', '초진', '재진'])
const COUNTED_AFTER =
  /^(?![은는이가도만]?\s?(?:총\s?(?:매출|진료비|수입)|수입|얼마나\s?벌))(?:[은는이가도만]?\s?(?:환자|수(?![가-힣]*[술납액])|인원|명|건|몇|총|얼마나|좀|알려|말해|보여|왔|오셨|[?!.~]*$)|(?:이랑|랑|하고|와|과|\s?및|\s?[,·&+])\s?(?:신환|초진|재진|환자|매출|내원|90))/
/** 더한 말은 붙은 글자 뒤에 병원이 와도 이름이다(시간돼별의원) */
const CLINIC_RUN = /^[가-힣]*(?:병원|의원|클리닉|과)(?![가-힣])/
const COUNTED_SOON = /^(?:은|는|이|가|도|만)?\s?(?:몇\s?(?:건|번|회)|건수|횟수)/
/** 신환 · 초진 · 재진은 낱말 맨 앞이거나 이 말 · 병원 이름 조각 뒤에 붙었을 때만 고친다. 낱말 속 글자는 다른 말이다(임신한 · 참신한, misread-fix AC-14702.1) */
const KIND_BEFORE = /(?:^|90일|총|전체|온|의|이?랑|하고|별)$/
const afterName = (before: string, names: readonly string[]) =>
  names.some((name) => Array.from({ length: name.length - 1 }, (_, i) => name.slice(0, i + 2)).some((piece) => before.endsWith(piece)))
const EVERY_BEFORE = /(?:^|[^가-힣])(?:각|모든|전체|우리|저희)\s?$/

/** 자모 하나 차이인 말이 둘 이상이면 무엇을 적었는지 모른다(조진 → 초진 · 재진). 고치지 않는 '그제'도 함께 센다 */
const isTorn = (from: string, { known, counted }: Lexicon) => [...KNOWN, '그제', ...known, ...counted].filter((to) => to.length === from.length && isNear(from, to)).length > 1

type Slip = Heard & { at: number }

/** '각 병언' · '병언별'처럼 앞뒤 말로 병원인 것이 분명할 때만 병원 · 의원으로 본다 */
function clinicOf(from: string, before: string, after: string): string[] {
  if (NAMED_AFTER.test(after)) return []
  const every = EVERY_BEFORE.test(before)
  return ['병원', '의원'].filter((to) => isNear(from, to) && (every || (to === '병원' && /^(?:별|마다)/.test(after))))
}

function fits(from: string, to: string, before: string, after: string, names: readonly string[]): boolean {
  if (to.length !== from.length || !isNear(from, to) || NAMED_AFTER.test(after)) return false
  // 두 글자 말은 첫소리까지 다르면 다른 말이다(대출 · 해진 · 퇴근)
  if (to.length === 2 && jamoOf(from)[0] !== jamoOf(to)[0]) return false
  return !KINDS.has(to) || (COUNTED_AFTER.test(after) && (KIND_BEFORE.test(before) || afterName(before, names)))
}

/** 낱말에서 바꿀 자리 하나. 긴 것부터 보고, 같은 길이에 맞는 말이 둘이면 바꾸지 않는다 */
function slipOf(text: string, { at: start, word }: Word, names: readonly string[], more: Lexicon): Slip | null {
  const real = [...REAL, ...more.real]
  const right = new Set([...KNOWN, ...more.known, ...more.counted, ...names, ...real])
  for (let size = Math.min(word.length, LONGEST); size >= 2; size--) {
    const hits: Slip[] = []
    for (let i = 0; i + size <= word.length; i++) {
      const from = word.slice(i, i + size)
      if (right.has(from)) continue
      const after = text.slice(start + i + size)
      const found = new Set([
        ...names.filter((name) => name.length === size && isNear(from, name)),
        ...(isTorn(from, more) ? [] : [...KNOWN, ...(CLINIC_RUN.test(after) ? [] : more.known), ...(COUNTED_SOON.test(after) ? more.counted : [])].filter((to) => fits(from, to, word.slice(0, i), after, names))),
        ...(size === 2 ? clinicOf(from, text.slice(0, start + i), after) : []),
      ])
      // '대출액'처럼 뜻이 있는 말이 든 글자는 두고, '이번댤'처럼 바른 말에도 든 것은 본다
      for (const to of found) if (!real.some((one) => from.includes(one) && !to.includes(one))) hits.push({ at: i, from, to })
    }
    if (hits.length > 0) return hits.length === 1 ? hits[0]! : null
  }
  return null
}

/** 못 알아들은 말마다 한 자리씩 바꾼 글. names = 물을 수 있는 병원 이름 조각. 바꿀 것이 없으면 null */
export function mend(text: string, unknown: readonly Word[], names: readonly string[], more: Lexicon = NONE): { text: string; heard: Heard[] } | null {
  let mended = text
  const heard: Heard[] = []
  // 뒤에서부터 바꿔야 앞말의 자리가 밀리지 않는다
  for (const one of [...unknown].sort((a, b) => b.at - a.at)) {
    const { at, word } = one
    if (word.length > ENDLESS) continue
    const typed = /^[A-Za-z]+$/.test(word) ? fromKeys(word) : null
    const slip = typed !== null ? { at: 0, from: word, to: typed } : slipOf(mended, one, names, more)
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

/** 이름에서 견줄 조각: 진료과와 병원 글자를 뺀 덩어리의 앞에서부터 세 글자 이상. 두 글자는 다른 말과 겹친다('나이' · '사이'와 하이튼튼의 '하이') */
export function namesOf(hospitals: readonly AskHospital[]): string[] {
  const cores = hospitals.flatMap(({ name }) => name.normalize('NFKC').replace(PLAIN, '|').split('|'))
  return [...new Set(cores.flatMap((core) => Array.from({ length: Math.max(0, core.length - 2) }, (_, i) => core.slice(0, i + 3))))]
}
