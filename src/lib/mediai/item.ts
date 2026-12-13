// 질문이 묻는 항목 말을 골라 근거에 그 말이 모두 있는지 견준다 (spec mediai design.md 5절, AC-13003.7 · AC-13003.9).
// '독감 주사 값'에 폐렴 주사 값으로 답한 오류(2026-12-13): '주사'만 같은 줄을 같은 항목으로 보지 않는다

// ── 같은 말 ───────────────────────────────────────────

const COUNT: Record<string, string> = {
  한: '1', 두: '2', 세: '3', 네: '4', 다섯: '5', 여섯: '6', 일곱: '7', 여덟: '8', 아홉: '9', 열: '10', 열두: '12', 스무: '20',
}
const NATIVE = Object.keys(COUNT).sort((a, b) => b.length - a.length).join('|')

/** 누구나 같은 것으로 아는 말. 왼쪽 말로 맞춘다 */
const SAME: [to: string, from: RegExp][] = [
  ['독감', /인플루엔자/g],
  ['주사', /예방\s?접종|예방\s?주사|백신|접종/g],
  ['엑스레이', /x\s?-?\s?ray|엑스선|x선|방사선(?=\s?(?:사진|촬영))/g],
  ['mri', /엠알아이|엠알에이/g],
  ['ct', /씨티/g],
  ['cd', /씨디|시디/g],
  ['영어', /영문/g],
  ['물리치료', /물치(?!료)/g],
  ['충격파', /체외\s?충격파/g],
  ['수액', /링거|링겔/g],
  ['깁스', /기브스|석고\s?붕대/g],
  ['실비', /실손/g],
  ['사본', /복사본|카피/g],
  ['어른', /성인/g],
  ['어린이', /소아|아동|(?<![가-힣])아이(?!스|디|폰|패)/g],
  ['토요일', /토욜/g],
  ['일요일', /일욜/g],
  ['식대', /점심값|밥값|식비/g],
  ['조부모', /할아버지|할머니/g],
]

/** 앞에 한 글자가 붙어 다른 것이 되는 말. 속의 '발급'이 '재발급'과 같아 보이지 않게 다른 글자로 바꿔 둔다 */
const APART = ['재발급', '재신청', '재검사', '재방문', '재진료', '재촬영', '반깁스', '통깁스', '비급여', '비보험', '무보험', '조부모', '초진', '재진']
const hidden = (i: number) => String.fromCodePoint(0xf0000 + i * 2, 0xf0001 + i * 2)

/** 같은 말을 하나로 맞추고 빈칸을 없앤 글. 기호는 칸막이(|)로 남겨 옆 칸 글과 붙지 않게 한다 */
export function plainOf(text: string): string {
  let out = text.normalize('NFKC').toLowerCase()
  for (const [to, from] of SAME) out = out.replace(from, to)
  out = out
    .replace(new RegExp(`(?<![가-힣])(${NATIVE})\\s?(?:번|회|차례)(?![가-힣]*째)`, 'g'), (_, n: string) => `${COUNT[n]}회`)
    .replace(/(\d)\s?(?:번|차례)(?![가-힣]*째)/g, '$1회')
    .replace(/\s+/g, '')
  APART.forEach((word, i) => (out = out.replaceAll(word, hidden(i))))
  return out.replace(/[^\p{L}\p{N}\u{f0000}-\u{f00ff}]+/gu, '|')
}

/** 5회가 15회 안에서 찾아지지 않게 숫자는 앞자리까지 본다 */
const has = (text: string, piece: string) => (/^\d/.test(piece) ? new RegExp(`(?<!\\d)${piece}`, 'u').test(text) : text.includes(piece))

/** word를 두 글자 넘는 조각으로 나눠 모두 text에 있나. 맨 끝 한 글자(진단서'비')는 남아도 된다. 숫자는 단위까지 같아야 한다 */
function within(word: string, text: string): boolean {
  const parts = word.match(/\d+(?:개월|시간|\P{N})?|\P{N}+/gu) ?? []
  if (parts.length > 1) return parts.every((p) => [...p].length < 2 || within(p, text))
  if (/^\d/.test(word)) return has(text, word)
  const letters = [...word]
  if (letters.length < 2) return text.split('|').includes(word)
  if (text.includes(word)) return true
  const ok = [true, ...letters.map(() => false)]
  for (let end = 2; end <= letters.length; end++)
    for (let from = 0; from + 2 <= end && !ok[end]; from++) ok[end] = ok[from] && text.includes(letters.slice(from, end).join(''))
  return ok[letters.length] || (letters.length > 2 && ok[letters.length - 1] && /[가-힣]/.test(letters[letters.length - 1]))
}

/** text에 없는 항목 말 */
export function missing(words: readonly string[], text: string): string[] {
  const where = plainOf(text)
  return words.filter((w) => !within(plainOf(w), where))
}

// ── 가격 질문 ─────────────────────────────────────────

const PRICE = '가격|값|비용|금액|요금|단가'
const HOW_MUCH = /얼마(?!나|\s?(?:만에|동안|뒤|전|지나|안))|몇\s?(?:만|천|백)?\s?원/
// '가격 알려줘' · '비용이 어떻게 돼요' · '값?'. '금액이 다르게 나왔대요' · '비용을 카드로 나눠 내요'는 가격을 묻는 것이 아니다
const ASKS = new RegExp(
  `(?:${PRICE}|(?:치료|검사|주차|진료|입원|수술|시술|접종|주사|촬영|발급|재료)(?:비|료))(?:표|이|은|는|을|를|도)?\\s?(?:좀\\s?)?(?:$|[?!.~]|알려|알고|얼마|어떻게\\s?(?:돼|되)|있|궁금|문의|말해|요\\s*[?!.~]*$|이요|은요|안내|뭐|보여|부탁)`,
)
/** 가격을 묻는 질문인가 */
export function asksPrice(question: string): boolean {
  const q = question.normalize('NFKC').trim()
  return HOW_MUCH.test(q) || ASKS.test(q)
}

/** 값과 함께 다른 것(며칠 · 어디 · 몇 명)도 묻거나 값을 둘 묻나 */
export const asksMore = (question: string): boolean =>
  /며칠|언제|어디|누가|누구|몇\s?(?:시|번|명|개|장|일|주|살|세|달|회|분)|필요|순서|얼마나|얼마\s?만에|각각|왜|차이|달라|다른가/.test(question) ||
  (question.match(/얼마(?!나)/g)?.length ?? 0) > 1 ||
  /[?]\s*\S/.test(question.trim())

// ── 질문의 항목 말 ─────────────────────────────────────

/** 항목이 아닌 말: 부탁 · 인사 · 사람 · 때 · 셈 */
const NOISE = new Set(
  ('그냥 지금 오늘 내일 어제 이번 저번 다음 좀 다 전부 총 모두 대략 정도 쯤 보통 원래 현재 요즘 요새 혹시 그럼 그러면 근데 그런데 그리고 또 다시 더 각각 하나 얼른 빨리 바로 만약 ' +
    '저기요 저기 여기 거기 이거 그거 저거 이건 그건 거 것 걸 건 게 수 때 뭐 뭐지 무슨 어떤 어느 우리 저희 제가 내가 저 나 환자 환자분 손님 분 사람 직원 팀장 병원 의원 원장님 원장 선생님 실장님 미리 같이 따로 대신 없이 넘게 하루 한달 매달 매월 며칠 언제 어디 어디서 어떻게 왜 전 후 뒤 앞 안 밖 때 중 ' +
    '메뉴얼 매뉴얼 기준 원 만원 천원 돈 안내 문의 질문 전화 계산 결제 수납 청구 확인 설명 궁금 1회 한번 한번에 한대 한장 한개 새 새로 옛날 예전 인당 장당 개당 번당 회당 올해 작년 지난해 기존 바뀐 오른 인상 부탁').split(' '),
)
/** 움직임 · 부탁으로 끝나는 말 */
const VERBAL =
  /(?:는데|은데|인데|던데|한데|하면|되면|으면|려면|려고|어서|아서|해서|와서|니까|거든|지만|나요|가요|까요|지요|죠|래요|대요|어요|아요|여요|해요|돼요|되요|예요|에요|이에요|이야|세요|줘|줘요|줄래|주면|달라고|달라는|달래|냐고|다고|라고|는지|은지|인지|할지|하나요|합니까|입니까|습니까|하고|받고|하러|할때|할까|했는데|했어|왔어|갔어|봤어|됐어|돼|되나|되죠|받아|받어|받나|내|내나|내야|드려|들어|나와|나가|주나|주고|싶은|싶다|싶어|있어|없어|있나|없나|있는|없는|하는|받는|맞는|찍는|쓰는|가는|오는|떼는|사는|파는|면요|(?:[아어여해돼되예에와워려가나지까죠줘내봐])요|[하되가나해돼내와]야|[리하받맞치시지]고)$|^(?:안|못)(?:되|돼|하|해|받|맞|온|오)/
/** '찍으면' · '맞고' · '사도' · '뗄'처럼 한 글자 움직임 말 */
const SHORT_VERB = /^(?:찍|맞|받|내|떼|뗄|뽑|끊|끈|사|팔|하|할|되|오|올|가|갈|주|줄|쓰|쓸|묶|보|볼|놓|놔|빼|넣)(?:면|고|도|나|지|러|을|는|은|던|자|게|아|어|음|으면|으러|으려고|려고|으려면|려면)?$/
/** 'X하면' · 'X받는데'의 X는 항목일 수 있다 */
const DOING = /^(.{2,}?)(?:하|해|되|돼|됐|했|받|시키|시켜)(?:면|고|는|는데|려면|려고|서|요|나요|줘|주|달라|던|기|지|도|야|놓고|놓은|을|ㄹ)?\S*$/
const NOT_ITEM = /^(?:필요|가능|얘기|말|생각|문의|질문|전화|확인|계산|결제|수납|설명|궁금|원|그렇게|이렇게|어떻게|추가|이용|사용|진행|방문|안|못)$/
/** 토씨처럼 끝나지만 이름인 말 */
const WHOLE = /(?:엑스레이|강도|밀도|농도|온도|각도|나이|아이|종이|휴가|평가|수가|결과|효과|[내외치안]과|식대|처치|와이파이)$/
const PARTICLE = /(?:이랑|에서는|에게|한테|에서|에는|으로|부터|까지|마다|보다|이나|짜리는|짜리|꺼는|거는|이요|은|는|이|가|을|를|도|의|에|로|와|과|랑|만|꺼|거|요)$/
/** 사정을 적은 말에 붙는 토씨 */
const ASIDE = /(?:에서|에서는|에게|한테|부터|까지)$/
/** 한 글자 몸 이름. 뒤의 말에 붙여 본다(목 보조기) */
const BODY = /^[목손발팔귀코눈배등]$/
/** 나이는 항목이 아니라 조건이다 */
const AGE = /^(?:만)?\d+(?:세|살)\S*$/
/** 항목을 두고 묻거나 부탁하는 움직임 말. 앞의 말이 항목이다 */
const PLAIN_ASK = /알려|물어|궁금|얘기|^(?:받|내|하|되|돼|맞|찍|떼|뽑|끊|사|놓|빌리|빌려|쓰|나오|나와|있|해|드|주|묶|걸리|걸려|필요|가능)/

export type Asked = {
  /** 항목 말 */
  words: string[]
  /** 화면에 쓸 항목 이름(질문에 적힌 글) */
  shown: string
  /** 항목에 바로 붙은 말이 아니라 사정을 적은 말(words 안에 있음) */
  asides: string[]
  /** '독감 주사 값 알려줘'처럼 항목과 값만 있는 질문. 사정을 길게 적은 질문은 낱말만으로 '없다'고 하지 않는다 */
  simple: boolean
}

/** 질문에서 값 말 · 부탁하는 말 · 움직임 말 · 토씨를 뺀 항목 말 */
export function askedItem(question: string): Asked {
  const tokens = question.normalize('NFKC').match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? []
  const kept: { word: string; aside: boolean }[] = []
  let simple = true
  let body = ''
  let last = ''
  for (const token of tokens) {
    const before = last
    last = ''
    if (new RegExp(`^(?:${PRICE}|얼마|몇)`).test(token)) continue
    if (BODY.test(token)) {
      body = token
      continue
    }
    // '주사값' · '검사비용은'처럼 붙은 값 말
    let word = /^(?:점심|밥)값/.test(token) ? '식대' : body + token.replace(new RegExp(`(?:${PRICE}|얼마)\\S*$`), '')
    body = ''
    let aside = ASIDE.test(word)
    const doing = DOING.exec(word)
    if (NOISE.has(word) || AGE.test(word)) continue
    if (doing && !NOT_ITEM.test(doing[1]) && !VERBAL.test(doing[1])) {
      word = doing[1]
      aside = true
      simple = false
    } else if (SHORT_VERB.test(word) || VERBAL.test(word) || doing) {
      if (PLAIN_ASK.test(word) || SHORT_VERB.test(word)) continue
      // 움직임 말 앞의 말은 사정이다(할아버지 '돌아가셨는데' 위로금)
      simple = false
      if (before !== '') kept[kept.length - 1].aside = true
      continue
    } else {
      const bare = WHOLE.test(word) ? word : word.replace(PARTICLE, '')
      if (NOISE.has(bare)) continue
      if ([...bare].length >= 2 || (bare !== '' && /^\d/.test(bare))) word = bare
    }
    if (word === '' || NOISE.has(word) || NOT_ITEM.test(word) || ([...word].length < 2 && !/\d/.test(word))) continue
    kept.push({ word, aside })
    last = word
  }
  // 모두 사정이면 마지막 말이 항목이다
  if (kept.length > 0 && kept.every((k) => k.aside)) kept[kept.length - 1].aside = false
  const core = kept.filter((k) => !k.aside)
  return { words: kept.map((k) => k.word), shown: core.map((k) => k.word).join(' '), asides: kept.filter((k) => k.aside).map((k) => k.word), simple: simple && core.length === kept.length }
}

// ── 항목 이름의 생김새 ─────────────────────────────────

/** 여러 항목이 함께 쓰는 말. 이것만 같으면 같은 항목이 아니다 */
const COMMON = '주사|치료|검사|초음파|엑스레이|mri|ct|진단서|증명서|확인서|소견서|서류|보조기|촬영|사진|수술|시술|수액|깁스|처방|상담|약|재료|기구|용품|제품|항목|종류|비급여'
const COMMON_END = new RegExp(`(?:${COMMON})(?:비|료)?$`)
/** 항목 말에서 흔한 말을 뺀 나머지: 독감주사 → 독감, 주사 → 빈 글 */
export function specificOf(word: string): string {
  const rest = plainOf(word).replace(COMMON_END, '')
  return [...rest].length >= 2 ? rest : ''
}

const KINDS = /주사|검사|치료|진단서|증명서|확인서|소견서|보조기|수술|시술|수액|깁스|초음파|엑스레이|mri|ct/g
/** 글에 나온 갈래 말(주사 · 검사 · 초음파 …). '독감 검사'는 '독감 주사'가 아니다 */
export const kindsIn = (text: string): string[] => plainOf(text).match(KINDS) ?? []

// 값이 아니라 무슨 일이 생겼을 때 받는 돈을 적은 말
const EVENTS: [name: string, pattern: RegExp][] = [
  ['취소', /취소/],
  ['노쇼', /노쇼|(?<![가-힣])안\s?(?:오|왔|온)|오지\s?않|연락\s?없이/],
  ['분실', /분실|잃어버/],
  ['지각', /지각|늦으면|늦게/],
  ['파손', /파손|깨지|깨뜨|망가|부러|찢/],
  ['환불', /환불/],
  ['할인', /할인|깎아/],
  ['추가', /더\s?(?:받|낸|내야)|추가(?:로|되|된|금)|추가\s?(?:비용|요금)/],
]
/** 문장에 적힌 일(취소 · 잃어버림 …) 가운데 질문에 없는 것이 있나. '도수치료 얼마'에 위약금 문장으로 답하지 않는다 */
export const otherEvent = (question: string, text: string): boolean => EVENTS.some(([, pattern]) => pattern.test(text) && !pattern.test(question))

/** 나이 · 요일 · 시간 · 횟수 · 옛 값처럼 같은 항목의 조건을 적은 말 */
const CONDITION =
  /^(?:만)?\d+(?:세|살|분|회|개월|일|주|시간|번|개|장|명|인|cc|ml|mg|cm|kg|%|급|단계|년|월|차|호|부위)?\S{0,3}$|^(?:어른|어린이|청소년|노인|평일|주중|주말|토요일|일요일|공휴일|휴일|야간|초진|재진|첫|추가|보험|실비|비보험|기존|종전|이전|신규|현행|변경|인상|개정|할인|정가|기본|일반|이상|미만|초과|이하|부터|까지|기준|적용|전|후|뒤|때|당|묶음|패키지|회권|전체|공통|뒤로|이후|다음|처음|나머지|초과분|이용|본인|부담|부담금|환자|병원|원|무료|유료|안내|가격|값|비용|금액|요금|단가|표|예방|것|용)$/
/** 이름에서 질문에 없는 말. 조건 · 흔한 말 · 괄호 속 설명은 세지 않는다 */
export function extraOf(name: string, words: readonly string[]): string[] {
  const asked = words.map(plainOf).join('|')
  const tokens = name.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').match(/[\p{L}\p{N}]+/gu) ?? []
  return tokens.filter((token) => {
    const bare = token.replace(/(?:은|는|이|가|을|를|의|에|도|과|와)$/, '')
    const word = [...bare].length >= 2 ? bare : token
    if (CONDITION.test(token) || CONDITION.test(word) || CONDITION.test(plainOf(word))) return false
    if (BODY.test(token)) return !asked.includes(token)
    const own = specificOf(word)
    // '폐렴'으로 물은 '폐렴구균' · '비타민'으로 물은 '비타민D'는 같은 이름이다
    const called = words.some((w) => specificOf(w) !== '' && own.startsWith(specificOf(w)) && own.length - specificOf(w).length <= 2)
    return own !== '' && !called && !within(own, asked) && !asked.includes(own)
  })
}

// ── 짝말 ─────────────────────────────────────────────

const SAT = /토요일|토욜|주말|(?<![가-힣\d])토(?![가-힣])/
const SUN = /일요일|일욜|주말|휴일|빨간\s?날|(?<![가-힣\d])일(?![가-힣])/
const SIDES: RegExp[][] = [
  [/평일|주중|월\s?[~∼-]\s?금/, SAT, SUN],
  [/변경|바꾸|바꿔|바뀌|옮기|미루/, /취소/],
  [/(?<!재)발급/, /재발급|다시\s?(?:떼|뽑|발급)/],
  [/신청|가입/, /해지|탈퇴|해제/],
  [/초진|처음\s?(?:온|오)|첫\s?(?:방문|진료)/, /재진|다시\s?(?:온|오)/],
  [/어른|성인/, /어린이|소아|아동|청소년|(?<![가-힣])(?:아이|애)(?!스|디|폰|패)/],
  [/입사/, /퇴사/],
  [/입원/, /퇴원/],
  [/출근/, /퇴근/],
  [/왼쪽/, /오른쪽/],
  [/남자|남성/, /여자|여성/],
  [/옛\s?(?:값|가격)|구\s?가격|종전|기존\s?(?:값|가격)|작년|인상\s?전|오르기\s?전/, /새\s?(?:값|가격)|신\s?가격|올해|인상\s?(?:후|뒤)|바뀐\s?(?:값|가격)/],
]

/** 질문에 든 짝말은 없고 그 짝의 다른 쪽만 있나. '평일에만 놓는다'는 토요일을 물은 답이 된다 */
export function otherSide(question: string, text: string): boolean {
  return SIDES.some((side) => {
    if (side.some((s) => new RegExp(`(?:${s.source})\\S{0,2}만(?![가-힣])`).test(text))) return false
    const asked = side.filter((s) => s.test(question))
    const told = side.filter((s) => s.test(text))
    return asked.length > 0 && told.length > 0 && !asked.some((s) => told.includes(s))
  })
}
