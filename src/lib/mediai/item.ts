// 질문이 묻는 항목 · 조건 · 일을 말로 가른다 (spec mediai design.md 5절, AC-13003.7 · AC-13003.9).
// '독감 주사 값'에 폐렴 주사 값으로 답한 오류(2026-12-13): '주사'만 같은 줄을 같은 항목으로 보지 않는다.
// 질문에서 못 알아본 말은 말없이 버리지 않는다. 그 말이 근거에 없으면 값을 말하지 않는다

// ── 같은 말 ───────────────────────────────────────────

const COUNT: Record<string, string> = {
  한: '1', 두: '2', 세: '3', 네: '4', 다섯: '5', 여섯: '6', 일곱: '7', 여덟: '8', 아홉: '9', 열: '10', 열두: '12', 스무: '20',
}
const NATIVE = Object.keys(COUNT).sort((a, b) => b.length - a.length).join('|')
const COUNTED = new RegExp(`(?<![가-힣])(${NATIVE})(?:\\s?(번|회|차례|시간|부위|군데|장|개|달|곳)|\\s(통|주|명|대|부|켤레|쌍|쪽))(?![가-힣]*째)`, 'g')
/** 1:1 · 2대1. 시각(1:10)은 아니다 */
const ONE_TO_ONE = /(?<![\d:])([1-4])\s?[:：대]\s?1(?![\d:])/g
/** '열 번' → '10번', '1:1' → '일대일' */
export const countUp = (text: string) => text.replace(/(?<![가-힣])반\s?년/g, '6개월').replace(COUNTED, (_, n: string, a?: string, b?: string) => `${COUNT[n]}${a ?? b}`).replace(ONE_TO_ONE, (_, n: string) => `${' 일이삼사'[Number(n)]}대일`)

/** 누구나 같은 것으로 아는 말. 왼쪽 말로 맞춘다 */
const SAME: [to: string, from: RegExp][] = [
  ['독감', /인플루엔자/g],
  ['폐렴', /폐렴\s?(?:구균|사슬알균)/g],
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
  ['실비', /실비\s?보험|실손\s?보험|실손/g],
  ['사본', /복사본|복사|카피/g],
  ['피검사', /혈액\s?검사/g],
  ['어른', /성인/g],
  ['어린이', /소아|아동|초등학생|초등생|(?<![가-힣])(?:아이|애기|아기|애들)(?!스|디|폰|패)/g],
  ['토요일', /토욜/g],
  ['일요일', /일욜/g],
  ['지난해', /작년|지난\s해|전년(?!\s?도)/g],
  ['올해', /금년/g],
  ['양쪽', /양측|양\s쪽/g],
  ['한쪽', /편측|한\s쪽|(?<!\d)1쪽/g],
  ['식대', /점심값|밥값|식비/g],
  ['처음', /(?<![가-힣])첨(?![가-힣])/g],
  ['조부모', /할아버지|할머니/g],
]

/** 앞에 한 글자가 붙거나 뒤에 '사'가 붙어 다른 것이 되는 말. 속의 '발급'이 '재발급'과 같아 보이지 않게 다른 글자로 바꿔 둔다 */
const APART = ['재발급', '재신청', '재검사', '재방문', '재진료', '재촬영', '반깁스', '통깁스', '비급여', '비보험', '무보험', '조부모', '초진', '재진', '치료사']
const hidden = (i: number) => String.fromCodePoint(0xf0000 + i * 2, 0xf0001 + i * 2)

/** 같은 말을 하나로 맞추고 빈칸을 없앤 글. 기호는 칸막이(|)로 남겨 옆 칸 글과 붙지 않게 한다 */
export function plainOf(text: string): string {
  let out = countUp(text.normalize('NFKC').toLowerCase())
  for (const [to, from] of SAME) out = out.replace(from, to)
  out = out
    .replace(/(\d+)\s?시간\s?반/g, (_, h: string) => `${Number(h) * 60 + 30}분`)
    .replace(/(\d+)\s?시간(?:\s?(\d+)\s?분)?/g, (_, h: string, m?: string) => `${Number(h) * 60 + Number(m ?? 0)}분`)
    .replace(/반\s?시간/g, '30분')
    .replace(/(?<!\d)(2[3-9])\s?년/g, '20$1년')
    .replace(/(\d)\s?(?:번|차례)(?![가-힣]*째)/g, '$1회')
    .replace(/(\d)\s?(?:군데|곳)/g, '$1부위')
    .replace(/(\d)\s?달/g, '$1개월')
    .replace(/\s+/g, '')
  APART.forEach((word, i) => (out = out.replaceAll(word, hidden(i))))
  return out.replace(/[^\p{L}\p{N}\u{f0000}-\u{f00ff}]+/gu, '|')
}

/** 5회가 15회 안에서 찾아지지 않게 숫자는 앞자리까지 본다 */
const has = (text: string, piece: string) => (/^\d/.test(piece) ? new RegExp(`(?<!\\d)${piece}`, 'u').test(text) : text.includes(piece))

/** 맞춘 글 word를 두 글자 넘는 조각으로 나눠 모두 맞춘 글 text에 있나. 숫자는 단위까지 같아야 한다 */
function within(word: string, text: string): boolean {
  const parts = word.match(/\d+(?:개월|부위|\P{N})?|\P{N}+/gu) ?? []
  if (parts.length > 1) return parts.every((p) => within(p, text))
  if (/^\d/.test(word)) return has(text, word)
  const letters = [...word]
  if (letters.length < 2) return text.split('|').some((cell) => new RegExp(`${word}(?:은|는|이|가|도|을|값|주사|치료|검사|$)`, 'u').test(cell))
  if (text.includes(word)) return true
  const ok = [true, ...letters.map(() => false)]
  for (let end = 2; end <= letters.length; end++)
    for (let from = 0; from + 2 <= end && !ok[end]; from++) ok[end] = ok[from] && text.includes(letters.slice(from, end).join(''))
  return ok[letters.length] || (letters.length > 2 && ok[letters.length - 1] && /[용형권비료]/.test(letters[letters.length - 1]))
}

/** 사진은 엑스레이 사진이다 */
const ALSO: Record<string, string[]> = { 사진: ['엑스레이', '촬영'], 촬영: ['엑스레이', '사진'], 엑스레이: ['사진'], 사본: ['cd'], 영상: ['cd'] }
/** text에 없는 말 */
export function missing(words: readonly string[], text: string): string[] {
  const where = plainOf(text)
  return words.filter((w) => ![w, ...(ALSO[w] ?? [])].some((x) => within(plainOf(x), where)))
}

// ── 가격 질문 ─────────────────────────────────────────

const PRICE = '가격|값|비용|금액|요금|단가'
/** '주차비' → 주차. '치료' · '준비'의 끝 글자는 돈이 아니다 */
const NOT_FEE = /(?:치료|진료|재료|의료|음료|자료|무료|유료|원료|완료|종료|준비|경비|설비|장비|정비|실비|예비|대비|소비)$/
const feeless = (word: string) => {
  const [, name, end] = /^(.{2,}?)(비|료)(?:는|은|를|을|가|도|만)?$/.exec(word) ?? []
  return name !== undefined && !NOT_FEE.test(name + end) ? name : word
}
// '얼마나 걸려요' · '얼마 만에'는 시간이다
const HOW_MUCH = /얼마(?!\s?(?:만에|동안|뒤|전|지나|안(?!내)))(?!나)|얼마나\s?(?:해|하|들|드|내|낼|받|나와|나오|비싸|줘|주)|얼만(?!큼)|몇\s?(?:만|천|백)\s?원?|몇\s?원|(?:무료|공짜|유료)(?:예요|에요|인가|인지|야|죠|지요|\s?맞|\s?[?]|$)|돈\s?(?:을\s?)?(?:받|내야|드|들)|본인\s?부담금|위약금|보증금|위로금/
const PRICE_WORD = new RegExp(`(?:${PRICE})|(?:치료|검사|주차|진료|입원|수술|시술|접종|주사|촬영|발급|재료|대여|배송)(?:비|료)(?![가-힣]*\\s?보험)`)
// '금액이 다르게 나왔대요' · '치료비 카드로 나눠 내도 돼요' · '비용 처리 어떻게 해요'는 가격을 묻는 것이 아니다
const NOT_PRICE = /카드|현금|계좌|나눠|분할|할부|다르|잘못|틀리|안\s?맞|처리|영수|환불해|돌려|왜|차이|설명해|[해내아어여줘와워]도\s?(?:돼|되|괜찮)|(?:받|내|적|쓰|올리|고치)(?:나요|아요|어요|는지|는\s?법)|어떻게\s?(?:내|받|적|쓰|처리)/
/** 가격을 묻는 질문인가 */
export function asksPrice(question: string): boolean {
  const q = question.normalize('NFKC').trim()
  return HOW_MUCH.test(q) || (PRICE_WORD.test(q) && !NOT_PRICE.test(q))
}

const ALSO_ASKS = /며칠|언제|어디|누가|누구|몇\s?(?:시|번|명|개|장|일|주|살|세|달|회|분)|필요|순서|얼마나\s?(?:걸|기다|자주|오래|있)|얼마\s?만에|왜|차이|달라(?:요|지|[?]|$)|다른가/
/** 값 말고 다른 것도 분명히 묻나. 뒤에 붙인 사정(지금 전화 와있어요)은 묻는 것이 아니다 */
export const asksAlso = (question: string): boolean =>
  ALSO_ASKS.test(question) || (question.match(/[^?]+(?=[?])/g) ?? []).some((one) => !asksPrice(one) && !/(?:받|내)[가-힣]{0,2}\s?(?:거|것|게)?\s?(?:맞|되|돼)[가-힣]*\s*$/.test(one) && nounsOf(one).length > 0)

/** 값과 함께 다른 것(며칠 · 어디 · 몇 명)도 묻나 */
export function asksMore(question: string): boolean {
  if (ALSO_ASKS.test(question)) return true
  const after = /[?]\s*(\S[^?]*)$/.exec(question.trim())?.[1] ?? ''
  return (after.match(/[\p{L}\p{N}]+/gu) ?? []).some((w) => !NOISE.has(w) && !NOISE.has(w.replace(/요$/, '')) && !PERSON.test(w) && !ASKING.test(w) && !new RegExp(`^(?:${PRICE}|얼마)`).test(w))
}

// ── 낱말 가르기 ────────────────────────────────────────

/** 항목이 아닌 말: 부탁 · 인사 · 사람 · 셈 */
const NOISE = new Set(
  ('그냥 오늘 내일 어제 이번 저번 다음 좀 다 전부 총 모두 대략 정도 쯤 보통 원래 혹시 그럼 그러면 근데 그런데 그리고 또 다시 더 각각 둘 둘다 하나 얼른 빨리 빨리좀 바로 만약 딱 막 꼭 제일 아무 이러면 그러니까 이제 ' +
    '저기요 저기 여기 거기 이거 그거 저거 이건 그건 거 것 걸 건 게 수 때 뭐 뭐지 무슨 어떤 어느 우리 저희 제가 내가 저 나 님 씨 요 네 ' +
    '아예 진짜 정말 방금 아까 다들 무조건 약간 대충 아마 계속 일단 당장 직접 요새 역시 완전 실제로 항상 늘 자주 가끔 잠깐 잠시 갑자기 급하게 어차피 아무튼 그래서 혹시나 이왕 겨우 벌써 아직 이미 정확히 정확하게 대체 도대체 지난번 지난번에 나중 나중에 ' +
    '미리 같이 따로 대신 없이 넘게 하루 매달 매월 어떻게 전 후 뒤 앞 안 밖 중 차 곳 똑같은걸로 똑같은 새로 새 ' +
    '메뉴얼 매뉴얼 기준 원 만원 천원 돈 안내 문의 질문 결제 수납 청구 확인 설명 궁금 인당 장당 개당 번당 회당 건강보험 부위 부탁 예방 발급 예약 시간 이용 사용 부담금 본인부담금 본인부담 연락 병원 의원 종류 항목 관련 안내문 가격표 표 이름').split(' '),
)
/** 사람을 부르는 말. 뒤에 토씨나 '인데'가 붙어도 항목이 아니다 */
const PERSON = /^(?:환자|손님|분|사람|본인|직원|거|것|원장님?|선생님?|실장님?|팀장님?|데스크|창구|전화|보호자|엄마|아빠|어머니|아버지|어머|아버|아저씨|아주머니|남편|아내|가족|친구|담당자|그|저|이)(?:분|들|님)*(?:인데|이신데|이라서?|이라고|이랑|에게|한테|께서|께|이|가|은|는|을|를|도|로|으로|요)+$|^(?:환자|손님|환자분|손님분|본인|전화)$/
/** 어디 · 언제처럼 묻는 말 */
const WHICH = /^(?:어디|언제|누가|누구|며칠|왜|어떻|어떡|어때|무엇|뭘|뭔|얼마)/
/** 부탁하거나 묻는 움직임 말 */
const ASKING = /^(?:알려|알고|알 |물어|궁금|얘기|말해|말씀|확인|가르쳐|부탁|설명|보여|찾아|계산)(?!서)|^(?:냐고|라고|달라고|달래|달라는데|해달래|해달라고|해줘|해달라는데)$/
/** '찍으면' · '맞고' · '사도' · '뗄'처럼 한 글자 줄기의 움직임 말 */
const SHORT_VERB = /^(?:찍|맞|받|내|떼|뗀|뗄|땔|뽑|끊|끈(?=[을다])|사|산|살|팔|판|하|한|할|해|되|된|될|돼|됐|오|온|올|왔|가|간|갈|갔|주|준|줄|줘|쓰|쓴|쓸|써|묶|보|본|볼|봐|놓|놔|빼|뺀|넣|낀|끼|차|찬|찰|신|앉|눕|재(?!고)|잰|잴|걸리|걸려|나오|나와|나온|들|드는|들어|있|없|남|넘|빌리|빌려|싶|타|탈|탄)(?:$|(?:으시|시|으|었|았|였|겠|으려|려)?(?:면|고|도|나|지|러|는|은|던|을|자|게|아|어|음|서|데|대|래|요|까|니|려|며|죠|야|다|거|것|건|걸)(?:요|도|서|는|은)?(?:거|것|게|건|걸|분)?$)|^(?:떼|뽑아|받아|가져|찍어|맞고|써|빌려|사)(?:간|갈|온|올|둔|준)/
/** 움직임 말처럼 생겼지만 이름인 말 */
const NOT_VERB = /^(?:남자|사고|신고|보고|보도)/
/** 움직임 말의 끝 */
const VERBAL =
  /(?:[는은던된한할](?:건데|거라|거고|거면)|는데|은데|인데|던데|한데|대요|래요|나요|까요|지요|죠|세요|예요|에요|이야|어요|아요|여요|해요|돼요|네요|려면|려고|으면|하면|되면|지만|니까|거든|다고|라고|냐고|다가|어서|아서|해서|와서|려서|져서|느라|싶\S*|야(?:돼|되|하|해)\S*|[가-힣](?:달래|달라|달란)\S*|[가-힣](?:보고|보면|보려|본다)\S*|[치하되]다|[가-힣](?:드리|드려|드릴|드린)\S*|다친|다쳐\S*|는지|은지|인지|을지|할지|[된한친온간난]지|[된한란간온난인]대|[셨었았했됐왔갔났]\S*|[하되시]고|(?:하|되|받|시키|걸리|나오|있|없|맞|쓰|주|보|드|먹|찍|떼|넘|남|묶|히)(?:는|던)(?:거|것|게|건|걸|분)?)$/
const CONNECTS = /(?:면|고|서|데|니까|지만|다가|대|대요|래|라고|다고|냐고|려고|러|며|느라)(?:요|도|는)?$/
/** 'X하면' · 'X받는데'의 X는 항목일 수 있다 */
const DOING = /^(.{2,}?)(?:하|해|했|한|할|받|되|돼|됐|된|될|시키|시켜|맞|찍|떼|끊)(?:$|[가-힣]{0,3}(?:면|고|는|은|데|서|요|나|지|도|야|던|기|려|러|며|까|대|래|때|음|을|거|게)(?:요|는|도|은)?$)/
/** 토씨처럼 끝나지만 이름인 말 */
const WHOLE = /(?:어린이|지팡이|백일해|[걸잡막]이|엑스레이|강도|밀도|농도|온도|각도|나이|아이|종이|휴가|평가|수가|결과|효과|[내외치안]과|식대|처치|와이파이|프롤로|비만|회의|강의)$/
const PARTICLE = /(?:이랑|에서는|에게|한테|에서|에는|에도|으로|부터|까지|마다|보다|이나|짜리는|짜리|꺼는|거는|하고|이요|엔|은|는|이|가|을|를|도|의|에|로|와|과|랑|만|꺼|거|요)$/
/** 한 글자 몸 이름. 뒤의 말에 붙여 본다(목 보조기) */
const ONE_BODY = /^[목손발팔귀코눈배등]$/
const BODY = /손목|발목|손가락|발가락|팔꿈치|발꿈치|발바닥|뒤꿈치|고관절|무릎|어깨|허리|골반|척추|종아리|허벅지|다리|(?<![가-힣])(?:목(?!발|욕|록|적|요)|손(?!님|실|해|상|꼽)|팔(?!월)|발(?!급|표|병|송|열))(?=보조|보호|깁스|수술|주사|엑스|사진|초음파|치료|\||$)/g
/** 나이 · 돈 · 시각은 항목이 아니다 */
const NOT_COUNT = /^(?:만)?\d[\d,.]*\s?(?:세|살|원|만|천|시(?!간)|대(?!상)|%|퍼센트)/
const COUNT_WORD = /^(\d+(?:\.\d+)?)(분|시간|회|번|차례|개월|달|주|일|년|월|장|개|통|부위|군데|곳|명|부|cc|ml|mg|cm|kg|km|켤레|쌍|단계|급|가|호|차|인(?!실|용)|쪽)?(?:짜리|권|까지|부터|이상|이하|미만|초과|당|에|씩|만|은|는|을|를|이|가|도|정도|쯤|의)*/
/** 요일 · 나이 · 옛 값처럼 같은 항목의 조건을 부르는 말 */
const WHEN = /^(?:평일|주중|[월화수목금](?:요일|욜)|토요일|토욜|일요일|일욜|주말|공휴일|휴일|빨간날|야간|저녁|밤|오전|오후|어른|성인|어린이|소아|아동|청소년|초등학생|중학생|고등학생|학생|애기?|애들|아기|아이|초진|재진|작년|지난해|재작년|올해|금년|옛날|예전|기존|현재|지금|요즘|요새|한쪽|양쪽|양측|편측|보험|비보험|무보험|비급여|급여|당일)(?:날|때|에는|에도|에|엔|은|는|이|가|도|으로|로|용|의|만|꺼|거)*$/
/** '재진환자' · '어린이독감'처럼 앞에 붙은 조건 */
const WHEN_HEAD = /^(평일|토요일|토욜|일요일|주말|공휴일|야간|어른|성인|어린이|소아|청소년|초진|재진|양쪽|한쪽|작년|올해)(?!용|날|때|에|은|는|이|가|도|로|의|만)(.+)$/
const WHEN_NOISE = /^(?:당일|오전|오후|보험|지금|현재|요즘|요새|급여)/
/** 여러 항목이 함께 쓰는 말. 이것만 물었으면 어떤 것인지 되묻는다 */
const BROAD = /^(?:초음파|엑스레이|mri|ct|진단서|증명서|확인서|소견서|서류|보조기|촬영|사진|수술|시술|수액|깁스|약|재료|기구|용품|제품|비급여|영양제|검진|물품)$/
const KIND = /주사|치료|검사/g
const KIND_END = /(?:주사|치료|검사)(?:비|료)?$/

/** 글에 든 갈래 모두 */
export const kindsIn = (text: string): string[] => [...new Set(plainOf(text).match(KIND) ?? [])]
/** 글에서 맨 뒤의 갈래(주사 · 치료 · 검사). 독감 '검사'는 독감 '주사'가 아니다 */
export const kindOf = (text: string): string => plainOf(text).match(KIND)?.pop() ?? ''
const ONE = /^1(?:회|번|차례|장|개|통|부위|군데|곳|명|부|주|일|달|쌍|켤레|쪽|인)?$/
export const isBroad = (word: string) => BROAD.test(plainOf(word))
/** 흔한 끝말을 뺀 이름. 독감주사 → 독감, 사백신 → 사백신(한 글자만 남으면 통째로), 주사 → 빈 글 */
const nameIn = (word: string): string => {
  const plain = plainOf(word)
  const rest = plain.replace(KIND_END, '')
  return rest === '' ? '' : [...rest].length >= 2 ? rest : plain
}

const bareOf = (word: string): string => {
  if (WHOLE.test(word)) return word
  const bare = word.replace(PARTICLE, '')
  return [...bare].length >= 2 ? bare : word
}

type Piece =
  | { as: 'skip' | 'verb' | 'break' | 'price' }
  /** 항목 말. name은 견줄 말(흔한 끝말만이면 빈 글), kind는 주사 · 치료 · 검사 */
  | { as: 'name'; shown: string; name: string; kind: string; ends: boolean; known: boolean }
  | { as: 'when' | 'count'; shown: string; count?: string }
  | { as: 'hint'; shown: string }

const named = (word: string, known: boolean, ends = false): Piece => ({ as: 'name', shown: word, name: nameIn(word), kind: kindOf(word), ends, known })

/** 낱말 하나가 항목 · 조건 · 움직임 가운데 무엇인가. known은 메뉴얼의 금액 줄에 나오는 이름인지 본다 */
function pieceOf(token: string, known: (word: string) => boolean, body = ''): Piece {
  if (body !== '') return named(body + bareOf(token), known(body + bareOf(token)))
  if (new RegExp(`^(?:${PRICE}|얼마|얼만|돈|몇|무료|공짜|유료|본인부담)`).test(token)) return { as: 'price' }
  if (WHICH.test(token)) return { as: 'skip' }
  if (NOISE.has(token) || PERSON.test(token)) return CONNECTS.test(token) && token.length > 2 ? { as: 'break' } : { as: 'skip' }
  if (/^(?:점심|밥)값/.test(token)) return { as: 'name', shown: '점심값', name: '식대', kind: '', ends: false, known: true }
  let word = token.replace(new RegExp(`(?:${PRICE}|얼마)\\S*$`), '')
  word = feeless(word)
  if (word === '' || NOISE.has(word)) return { as: 'skip' }
  if (NOT_COUNT.test(word)) return { as: 'skip' }
  const count = COUNT_WORD.exec(word)
  if (count) {
    const rest = word.slice(count[0].length)
    if ([...rest].length >= 2) {
      const piece = pieceOf(rest, known)
      // '2인실'을 '인실'로 적지 않는다
      return piece.as === 'name' ? { ...piece, shown: word } : piece
    }
    return { as: 'count', shown: `${count[1]}${count[2] ?? ''}`, count: `${count[1]}${count[2] ?? ''}` }
  }
  if (WHEN.test(word)) return WHEN_NOISE.test(word) ? { as: 'skip' } : { as: 'when', shown: bareOf(word) }
  const led = WHEN_HEAD.exec(word)
  if (led && [...led[2]].length >= 2) {
    const rest = pieceOf(led[2], known)
    if (rest.as === 'name') return { ...rest, shown: `${led[1]}${rest.shown}` }
    if (NOISE.has(led[2]) || rest.as === 'skip') return { as: 'when', shown: led[1] }
  }
  if (EVENT_WORD.test(word)) return { as: 'when', shown: EVENT_NAME.exec(word)?.[0] ?? '' }
  if (/^(?:장|번|회|날|달|주)(?:부터|까지|에|은|는|도|씩|당|마다)$/.test(word)) return { as: 'skip' }
  const one = /^([밥약침뜸팩컵옷뼈뇌간폐점혹피털])(?:은|는|이|가|을|도)?$/.exec(word)
  if (one) return { as: 'name', shown: one[1], name: one[1], kind: '', ends: false, known: known(one[1]) }
  if (ASKING.test(word)) return { as: CONNECTS.test(word) ? 'break' : 'verb' }
  if (/백일해$/.test(bareOf(word))) return named(bareOf(word), known(bareOf(word)))
  const doing = DOING.exec(word)
  if (doing && !NOISE.has(doing[1]) && (known(doing[1]) || KIND_END.test(plainOf(doing[1])))) return named(doing[1], true, CONNECTS.test(word))
  if (SHORT_VERB.test(word) && !NOT_VERB.test(word)) return { as: CONNECTS.test(word) ? 'break' : 'verb' }
  const bare = bareOf(word)
  if (NOISE.has(bare) || NOISE.has(word.replace(PARTICLE, ''))) return { as: 'skip' }
  for (const way of [word, bare, bareOf(bare)]) if ([...way].length >= 2 && known(way)) return named(way, true)
  if (KIND_END.test(plainOf(bare)) || isBroad(bare)) return named(bare, false)
  if (VERBAL.test(word)) return { as: CONNECTS.test(word) ? 'break' : 'verb' }
  if ([...bare].length < 2) return { as: 'skip' }
  // '젊은' · '작은'은 꾸미는 말이다. '끈으로' → 끈
  if (/^(?:젊|늙|작|좁|넓|많|적|높|낮|굵|얇|짧|좋|같)은$/.test(word)) return { as: 'hint', shown: word }
  const short = word.replace(/(?:으로|로|을|를)$/, '')
  if (short !== word && [...short].length < 2) return { as: 'hint', shown: short }
  return named(bare, false)
}

export type Asked = {
  /** 물은 항목의 말(흔한 끝말 빼고): 독감 주사 → 독감 */
  names: string[]
  /** 앞에 적은 사정의 말: 할아버지 돌아가셨는데 */
  asides: string[]
  /** 주사 · 치료 · 검사 */
  kind: string
  /** 60분 · 10회 · 2025년 */
  counts: string[]
  /** 끈으로 묶는 거처럼 풀어 적은 말 */
  hints: string[]
  /** 화면에 쓸 항목 이름(질문에 적힌 글) */
  shown: string
  /** '말고' 앞의 말을 뺀 질문 */
  text: string
  /** 적은 그대로의 질문 */
  question: string
  /** 이름과 조건만 적었나(사정 · 부탁 같은 움직임 말이 없다) */
  bare: boolean
}

const WEEK = '일월화수목금토'
const DAY = `[${WEEK}]`
const RANGE = new RegExp(`(?<![가-힣\\d])(${DAY})(?:요일|욜)?\\s?[~∼-]\\s?(${DAY})(?:요일|욜)?(?![가-힣])`, 'gu')
const LISTED = new RegExp(`(?<![가-힣\\d])${DAY}(?:\\s?[·,/]\\s?${DAY})+(?![가-힣])`, 'gu')
/** '일 ~ 목' · '금 · 토'를 뺀 글. '목 밤'의 목은 몸이 아니다 */
const dayless = (text: string) => text.replace(RANGE, ' ').replace(LISTED, ' ')
const TOKENS = /[\p{L}\p{N}]+(?:[-.][\p{L}\p{N}]+)*/gu
const INSTEAD = /(?:\S+\s)?(?:(?:주사|치료|검사|초음파|진단서|보조기)\S{0,2}|바꾸는\s?거|옮기는\s?거)\s?(?:말고|말구|빼고|아니고|아니구|아니라)요?(?=[\s.,]|$)|(?:(?:취소|환불)하\S*\s)?\S+\s?(?:(?:절대|전혀)\s?)?(?:말고|말구|빼고|아니고|아니구|아니라)요?(?=[\s.,]|$)/g

// ── 빼고 물은 것 ──────────────────────────────────────

/** '조영제 없이' · '수면 안 하고' · '깔창 말고'. '파상풍 안 맞으신 분'은 파상풍을 물은 것이다 */
const WITHOUT =
  /([\p{L}\p{N}]+?)(?:\s?(?:주사|치료|검사))?(?:은|는|을|를|이|가|도)?\s?(?:없이|없는|없으면|없음|미포함|불포함|미사용|미시행|제외|뺀(?![가-힣])|빼고|빼구|빼면|말고|말구|아니고|아니구|안\s?(?:넣|들어|섞|함|씀)|안\s?쓰(?:고|구|는|면)|안\s?하(?:고|구|는|면)|안\s?(?:맞|찍|받)(?:고|구)(?!\s?싶))/gu
/** 비수면은 수면 없이다 */
const spelled = (text: string) => text.normalize('NFKC').replace(/비(수면|조영제)/g, '$1 없이')
/** 빼고 물은 항목 말. 예약 없이처럼 항목이 아닌 말은 빼고 */
export const withoutIn = (text: string): string[] => [...spelled(text).matchAll(WITHOUT)].flatMap((m) => nounsOf(m[1]))
/** 질문이 뺀 말 바로 뒤에 코드가 모르는 말로라도 뺐다고 적었나(조영제 불필요 · 조영제 X) */
export const maybeWithout = (question: string, text: string): boolean =>
  withoutIn(question).some((w) => {
    const word = plainOf(w)
    const where = plainOf(text)
    for (let at = where.indexOf(word); at >= 0; at = where.indexOf(word, at + 1)) if (/^.{0,3}(?:없|안|않|미|빼|뺀|제외|불|無|x|×|no)/i.test(where.slice(at + word.length))) return true
    return false
  })
/** 질문과 근거가 똑같이 뺀 말 */
export const bothWithout = (question: string, text: string): string[] => {
  const left = withoutIn(text).join(' | ')
  return withoutIn(question).filter((w) => missing([w], left).length === 0)
}
/** '조영제 없이'를 뺀 글 */
const putAside = (text: string) => text.replace(WITHOUT, (all, word: string) => (nounsOf(word).length > 0 ? ' ' : all))
/** '묶음 말고' · '취소는 아니고' · '조영제 없이'를 뺀 글 */
export const kept = (question: string) => putAside(question.normalize('NFKC').replace(INSTEAD, ' '))

/** 수술 전 · 수술 후. 같은 말 뒤의 전 · 후를 모은다 */
const sidesOf = (text: string) => [...text.normalize('NFKC').matchAll(/(\p{L}{2,}?)\s?(전|후|뒤)(?=에|의|[^\p{L}]|$)/gu)].map((m) => ({ of: plainOf(m[1]), late: m[2] !== '전' }))
/** 빼고 물은 말이 근거에 있나, 근거가 뺀 말을 질문이 넣었나, 같은 일의 전과 후가 다른가 */
export function unlike(asked: string, told: string): boolean {
  const [question, text] = [spelled(asked), spelled(told)]
  if (withoutIn(question).some((w) => missing([w], putAside(text)).length === 0)) return true
  if (withoutIn(text).some((w) => missing([w], kept(question)).length === 0)) return true
  const here = sidesOf(text)
  return sidesOf(question).some((q) => here.some((h) => h.of === q.of) && !here.some((h) => h.of === q.of && h.late === q.late))
}

/** 질문에서 물은 항목을 고른다. 움직임 말로 이어진 앞 사정은 따로 둔다 */
export function askedItem(question: string, known: (word: string) => boolean = () => false): Asked {
  const text = countUp(kept(question))
  const clauses: Piece[][] = [[]]
  let price = -1
  let body = ''
  for (const token of dayless(text).match(TOKENS) ?? []) {
    if (ONE_BODY.test(token)) {
      body = token
      continue
    }
    const piece = pieceOf(token, known, body)
    body = ''
    if (piece.as === 'price' && price < 0) price = clauses.length - 1
    clauses[clauses.length - 1].push(piece)
    if (piece.as === 'break' || (piece.as === 'name' && piece.ends) || (piece.as === 'price' && /고$/.test(token))) clauses.push([])
  }
  const full = (c: Piece[]) => c.some((p) => p.as === 'name')
  const until = price < 0 ? clauses.length - 1 : price
  let at = until
  while (at >= 0 && !full(clauses[at])) at--
  if (at < 0) at = clauses.findIndex(full)
  const names = (list: Piece[]) => list.flatMap((p) => (p.as === 'name' && p.name !== '' ? [p.name] : []))
  const said = (p: Piece) => (p.as === 'name' || p.as === 'when' || (p.as === 'count' && !ONE.test(p.shown)) ? [p.shown] : [])
  // 물은 항목 뒤에 이어 적은 조건('어깨 하는데 양쪽 하면')도 물은 것이다
  const main = at < 0 ? [] : clauses.slice(at, until + 1).flat()
  const all = clauses.flat()
  const core = at < 0 ? [] : clauses[at]
  return {
    names: names(core),
    asides: at < 0 ? [] : names(clauses.slice(0, at).flat()),
    kind: core.flatMap((p) => (p.as === 'name' && p.kind ? [p.kind] : [])).pop() ?? '',
    counts: all.flatMap((p) => (p.as === 'count' && p.count && !ONE.test(p.count) ? [p.count] : [])),
    hints: all.flatMap((p) => (p.as === 'hint' ? [p.shown] : [])),
    shown: main.flatMap(said).filter(Boolean).join(' '),
    text,
    question,
    bare: clauses.length === 1 && all.every((p) => p.as !== 'verb' && p.as !== 'break'),
  }
}

/** 로컬 AI가 뽑은 이름에서 질문에 있는 말만. 질문에 없는 이름을 지어냈으면 null */
export function wordsIn(item: string, question: string): string | null {
  const where = plainOf(question).replaceAll('|', '')
  const words: string[] = []
  for (const word of item.normalize('NFKC').replace(/(\d)\s+(?=분|시간|회|번|부위|군데|장|개|일|달|주)/g, '$1').replace(/(\d\S*)\s+(?=짜리|권(?:\s|$))/g, '$1').split(/\s+/).filter(Boolean)) {
    const plain = plainOf(word).replaceAll('|', '')
    if (plain !== '' && where.includes(plain)) words.push(word)
    else if (plain !== '' && !EVENT_WORD.test(word) && !SHORT_VERB.test(word) && !VERBAL.test(word)) return null
  }
  return words.length > 0 ? words.join(' ') : null
}
// ── 항목 이름의 생김새 ─────────────────────────────────

/** 이름에 붙는 조건 · 흔한 말. 이것만 다르면 같은 항목이다 */
const CONDITION =
  /^(?:평일|주중|주말|토요일|일요일|공휴일|휴일|야간|저녁|오전|오후|어른|어린이|청소년|노인|학생|초진|재진|첫|추가|보험|비보험|기존|종전|이전|신규|현행|변경|인상|개정|할인|정가|일반|기본|이상|미만|초과|이하|부터|까지|기준|적용|전|후|뒤|때|당|묶음|패키지|회권|전체|공통|뒤로|이후|다음|처음|나머지|초과분|이용|본인|부담|부담금|환자|병원|무료|유료|지난해|올해|구|신|한쪽|양쪽|당일|대형|중형|소형|특대|대|중|소|[smlx]+|하루|매달|매월|최대|최소|나이|세|분|신속|간이)(?:용|의|에|은|는|이|가)?$/
const PLAIN_NAME = /^(?:총무|실장|팀장|파트장|행정팀장|원장|간호사|진료|운영|규정|방법|절차|정리|목록|관리|및|등|또는|비급여|급여|판매|구입|구매|떼기|뽑기|찍기|맞기|받기|받는|방법|값|나라|지원|우리|무엇|얼마|가격|비용|금액|요금|단가|것|곳|수)$/

/** 이름 글에 든 항목 말들(조건 · 흔한 말 · 움직임 말 빼고). own은 견줄 말, 주사처럼 흔한 말뿐이면 뺀다 */
export function nounsOf(text: string): string[] {
  let body = ''
  return (dayless(countUp(text.normalize('NFKC'))).match(TOKENS) ?? []).flatMap((token) => {
    if (ONE_BODY.test(token)) {
      body = token
      return []
    }
    const piece = pieceOf(token, () => false, body)
    body = ''
    if (piece.as !== 'name' || piece.name === '') return []
    const plain = plainOf(piece.name)
    return CONDITION.test(plain) || PLAIN_NAME.test(plain) ? [] : [piece.name]
  })
}

/** 이름에서 질문에 없는 말. 값을 단정하기 전에 이 말이 없어야 한다 */
export function extraOf(nouns: readonly string[], asked: Asked): string[] {
  const where = plainOf(asked.text)
  return nouns.filter((noun) => {
    const plain = plainOf(noun)
    if (asked.names.includes(noun) || within(plain, where) || (ALSO[plain] ?? []).some((x) => where.includes(x))) return false
    // '끈형' ← 끈으로 묶는 거 · '돌아가심' ← 돌아가셨는데
    const stem = plain.replace(/(?:형|용|식|타입)$/, '')
    if (asked.hints.includes(stem) || (stem !== plain && [...stem].length >= 2 && where.includes(stem))) return false
    return !(/(?:심|함|됨|임|음|기)$/.test(plain) && [...plain].length >= 3 && where.includes([...plain].slice(0, 2).join('')))
  })
}

// ── 조건 ─────────────────────────────────────────────

const SAT = /토요일|토욜|주말|(?<![가-힣\d])토(?![가-힣])/
const SUN = /일요일|일욜|주말|공휴일|휴일|빨간\s?날|(?<![가-힣\d])일(?![가-힣])/
const CHILD = /어린이|소아|아동|초등학생|초등생|(?<![가-힣])(?:아이|애기|아기|애들|애)(?![가-힣]*(?:스|디|폰|패))/
/** free면 근거에 그 말이 없어도 된다(평일 · 어른은 보통 값이다) */
type Side = { is: RegExp; free?: boolean }
const TIMES: Side[][] = [
  [{ is: /어른|성인/, free: true }, { is: CHILD }, { is: /청소년|중학생|고등학생/ }],
  [{ is: /초진|처음\s?(?:온|오|이)|첫\s?(?:방문|진료)/ }, { is: /재진|두\s?번째/ }],
  [{ is: /처음|(?<![가-힣])첨(?![가-힣])|첫\s?(?:번|장|회)/, free: true }, { is: /(?:두|세|[23])\s?번째|(?<![가-힣])또(?![가-힣])|다시|재발급|한\s?번\s?더|다음\s?장/, free: true }],
  [{ is: /한\s?쪽|편측/, free: true }, { is: /양\s?쪽|양측/ }],
  [{ is: /야간|저녁|(?<!하룻)밤에/ }],
  [{ is: /(?<![가-힣])긴\s?(?:것|거|걸|타입|형)|(?<![가-힣])롱/, free: true }, { is: /짧은|숏/, free: true }],
  [{ is: /(?<![가-힣])큰|대형/, free: true }, { is: /중형|중간\s?(?:것|거|크기)/, free: true }, { is: /작은|소형/, free: true }],
  [{ is: /단단|딱딱/, free: true }, { is: /부드러|말랑/, free: true }],
  [{ is: /두꺼운|두툼/, free: true }, { is: /얇은/, free: true }],
  [
    { is: /비급여|비보험|무보험/, free: true },
    // '실비 보험 되나요' · '보험사에 낸다'는 급여 값을 묻는 말이 아니다
    { is: /(?<!비)급여(?!일|\s?명세)|건강\s?보험|(?<![가-힣]|(?:실비|실손|개인)\s?)보험(?:\s?(?:적용|되면|되는(?!지)|돼서|으로|로(?![가-힣])|가격|값|얼마|비용)|\s*(?:[|:)]|$))/, free: true },
  ],
]
const OLD = /작년|지난\s?해|옛날|옛\s|예전|(?<![가-힣])구\s?(?:가격|값|단가|요금)|종전|(?:이전|기존)\s?(?:가격|값|단가|요금)|(?:인상|변경|개정|바뀌기|오르기)\s?전|월(?:\s?\d+일)?\s?까지|까지\s?(?:받던|쓰던|적용)|받던/
const NEW = /올해|금년|현재|지금|요즘|요새|새\s?(?:가격|값|단가|요금)|(?<![가-힣])신\s?(?:가격|값|단가|요금)|현행|(?:인상|변경|개정)\s?(?:후|뒤|가격|값|된)|바뀐\s?(?:가격|값)|월(?:\s?\d+일)?\s?부터/

/** 글에 든 요일들(일요일 0). '일 ~ 목' · '금 · 토' · '월화수' · 평일 · 주말. 공휴일은 일요일로 본다. 금일 · 수일은 요일이 아니다 */
export function daysIn(text: string): Set<number> {
  const days = new Set<number>()
  const add = (letters: string) => [...letters].forEach((d) => WEEK.includes(d) && days.add(WEEK.indexOf(d)))
  if (/평일|주중/.test(text)) add('월화수목금')
  if (SAT.test(text)) add('토')
  if (SUN.test(text)) add('일')
  for (const [, from, to] of text.matchAll(RANGE)) for (let at = WEEK.indexOf(from); ; at = (at + 1) % 7) {
    days.add(at)
    if (at === WEEK.indexOf(to)) break
  }
  for (const [list] of text.matchAll(LISTED)) add(list)
  for (const [, day] of text.matchAll(/([월화수목금])(?:요일|욜)/g)) add(day)
  for (const [run] of text.matchAll(/(?<![가-힣])월?화?수?목?금?(?:토일?)?(?=$|[^가-힣]|에|로|은|는|이|가|만|도|날)/g)) if (run.length > 1 && !/^(?:수금|월수)$/.test(run)) add(run)
  return days
}

const sidesIn = (dim: readonly Side[], text: string) => dim.filter((s) => s.is.test(text))
/** 옛 값인가 새 값인가. 둘 다이거나 모르면 빈 글 */
function ageOf(text: string, year: number): 'old' | 'new' | '' {
  const [old, now] = [OLD.test(text), NEW.test(text)]
  if (old !== now) return old ? 'old' : 'new'
  const years = [...text.matchAll(/(?<!\d)(?:20)?(2\d)\s?년|(?<![\d,.])20(2\d)(?![\d,.]|\s?(?:원|타|회|번|분))/g)].map((m) => 2000 + Number(m[1] ?? m[2]))
  if (old || years.length === 0) return ''
  return Math.max(...years) < year ? 'old' : Math.min(...years) >= year ? 'new' : ''
}

const MEASURE =
  /(\d+)(?:\s?[~∼-]\s?(\d+))?\s?(분|시간|회|번(?!째)|차례|개월|달|주(?!사|차)|일|장|개|통|부위|군데|곳|명|cc|ml|mg|cm|켤레|쌍|단계|급|가(?!지)|호|종(?!류|목|합)|인실|인용|차(?!트))(?:짜리|권)?\s?(부터|이상|초과|넘|까지|이하|미만|에(?=\s?(?:약\s)?[\d일이삼사오육칠팔구백천만])(?!\s?\d+\s?(?:회|번))|당|마다)?/g
const UNITS: Record<string, string> = { 시간: '분', 번: '회', 차례: '회', 군데: '부위', 곳: '부위', 달: '개월' }
/** 글에 든 셈의 폭: 60분 → 60~60, 6장부터 → 6~, 5장까지 → ~5 */
export const measuresIn = (text: string) =>
  [...countUp(text.normalize('NFKC').toLowerCase()).matchAll(MEASURE)].map(([, a, b, unit, edge = '']) => {
    const many = unit === '시간' ? 60 : 1
    const [from, to] = [Number(a) * many, Number(b ?? a) * many]
    // '1장에 1천 원'은 몇 장이든 쓰는 값이다
    const open = /부터|이상|초과|넘/.test(edge) || (from === many && /에|당|마다/.test(edge))
    const shut = /까지|이하|미만/.test(edge)
    return { unit: UNITS[unit] ?? unit, from: shut && b === undefined ? 0 : /초과|넘/.test(edge) ? from + 1 : from, to: open ? Infinity : edge === '미만' ? to - 1 : to }
  })
/** '얇은 것' · '쇠 든 거'에서 것 앞의 꾸미는 말. '받는 것' · '이 것'은 아니다 */
const shapesIn = (text: string) =>
  [...text.matchAll(/([가-힣]+)\s?(?:것|거|걸|꺼)(?=$|[^가-힣]|[은는이가로만도])/g)].map((m) => m[1]).filter((w) => !/^(?:이|그|저|같은|다른|무슨|어떤|작은|큰)$|는$/.test(w) && (w.charCodeAt(w.length - 1) - 0xac00) % 28 === 4)
/** 둘 다 꾸미는 말이 있는데 하나도 같지 않은가: 얇은 것 ↔ 쇠 든 것 */
export function otherShape(question: string, own: string): boolean {
  const [asked, here] = [shapesIn(question), shapesIn(own)]
  return asked.length > 0 && here.length > 0 && !asked.some((a) => here.includes(a))
}
/** 같은 단위인데 셈이 다른가: 한 부위 ↔ 두 부위 · 13가 ↔ 23가 · 3장 ↔ 6장부터 */
export function otherCount(question: string, own: string): boolean {
  const here = measuresIn(own)
  return measuresIn(question).some((q) => {
    const same = here.filter((h) => h.unit === q.unit)
    return same.length > 0 && !same.some((h) => h.from <= q.to && q.from <= h.to)
  })
}

/** 물은 조건과 근거의 조건. near는 가까운 글부터(마디 → 앞 마디 → 제목)이고, 조건을 적은 첫 글을 본다. other = 다른 쪽의 값, lacks = 근거에 그 조건이 안 적힘, told = 바로 그 조건 */
export function matchTimes(question: string, near: readonly string[], year: number): 'other' | 'lacks' | 'told' | 'ok' {
  let told = false
  const days = daysIn(question)
  if (days.size > 0) {
    const here = near.map(daysIn).find((d) => d.size > 0)
    if (here === undefined) {
      // 평일은 보통 값이다
      if ([...days].every((d) => d === 0 || d === 6)) return 'lacks'
    } else if (![...days].some((d) => here.has(d))) return 'other'
    else told = true
  }
  for (const dim of TIMES) {
    const asked = sidesIn(dim, question)
    if (asked.length === 0) continue
    const has = near.map((text) => sidesIn(dim, text)).find((s) => s.length > 0) ?? []
    if (has.length === 0) {
      if (asked.every((s) => !s.free)) return 'lacks'
      continue
    }
    if (!asked.some((s) => has.includes(s))) return 'other'
    told = true
  }
  const asked = ageOf(question, year)
  if (asked !== '') {
    const here = near.map((text) => ageOf(text, year)).find((age) => age !== '') ?? ''
    if (here === '' && asked === 'old') return 'lacks'
    if (here !== '' && here !== asked) return 'other'
    if (here !== '') told = true
  }
  return told ? 'told' : 'ok'
}

// ── 일이 생겼을 때의 돈 ────────────────────────────────

type Event = {
  /** 근거에 적힌 말 */
  is: RegExp
  /** 질문에 적힌 말. 있으면 근거에도 그 일이 있어야 한다 */
  ask: RegExp
  /** 함께 다니는 일(취소 ↔ 위약금) */
  kin?: RegExp
  /** 근거에만 있어도 이름을 붙여 보일 수 있다(목발은 빌려 주는 값만 있다) */
  mild?: boolean
}
const EVENTS: Event[] = [
  { is: /취소/, ask: /취소/, kin: /위약금/ },
  { is: /노쇼|(?<![가-힣])안\s?(?:오|왔|온)|오지\s?않|연락\s?없이/, ask: /노쇼|(?<![가-힣])안\s?(?:오|왔|온)|오지\s?않|연락\s?없이/, kin: /위약금/ },
  { is: /위약금|벌금/, ask: /위약금|벌금/, kin: /취소|노쇼|(?<![가-힣])안\s?(?:오|왔|온)|연락\s?없이|당일/ },
  { is: /재발급|다시\s?(?:떼|뽑|발급|만들)/, ask: /재발급|다시\s?(?:떼|뽑|발급|만들)|똑같은|1\s?(?:장|통|부)\s?더/, kin: /분실|잃어|다음\s?장|(?:2|두)\s?(?:번째\s)?장/ },
  { is: /분실|잃어버/, ask: /분실|잃어버/, kin: /재발급|다시/ },
  { is: /(?:예약|시간|날짜|일정)\S*\s?(?:변경|바꾸|바꿔|바꿀|옮기|옮겨|옮길|미루|미뤄|미룰)|(?:옮김|미룸)\s?(?:비|값)|변경(?:하면|할\s?때|\s?수수료|\s?비용)|(?:당일|전날)\s?변경/, ask: /(?:예약|시간|날짜|일정)\S*\s?(?:변경|바꾸|바꿔|바꿀|바꾼)|옮기|옮겨|옮길|옮긴|옮김|미루|미뤄|미룰|미룬|변경(?:하|할|해|\s?수수료|\s?비용)/, kin: /변경|바꾸/ },
  { is: /지각|늦으면|늦게\s?(?:오|온)/, ask: /지각/ },
  { is: /파손|깨뜨|망가/, ask: /파손|망가/ },
  { is: /환불|돌려\s?(?:준다|드린다|주는)/, ask: /환불|돌려\s?(?:받|줘)/, kin: /해지|환불|돌려/ },
  { is: /해지/, ask: /해지/ },
  { is: /할인|깎아/, ask: /할인|깎아/ },
  { is: /더\s?(?:받|낸|내야)|추가(?:로|되|된|금)|추가\s?(?:비용|요금)/, ask: /추가/, kin: /넘|초과|더/ },
  { is: /지원금|지원액|보조금/, ask: /지원금|지원액|보조금/, kin: /지원/ },
  { is: /인센티브|수당/, ask: /인센티브|수당/ },
  { is: /(?<![싶한된할될는은던난간온신인운란])대여|빌려|빌릴|빌리|렌탈/, ask: /(?<![싶한된할될는은던난간온신인운란])대여|빌려|빌릴|빌리|렌탈/, mild: true },
  { is: /보증금/, ask: /보증금/, kin: /대여|빌/, mild: true },
  { is: /택배|우편|등기/, ask: /택배|우편|등기/ },
  { is: /직원(?:은|의|용|\s|$)/, ask: /직원|식구/, mild: true },
]
/** 이름이 아니라 일을 적은 말 */
const EVENT_WORD = /^(?:취소|노쇼|분실|잃어|지각|파손|망가|환불|할인|깎|추가|재발급|변경|바꾸|바꿔|바꿀|옮기|옮길|미루|미룰|대여|빌리|빌려|빌릴|렌탈|보증금|위약금|지원금|택배|우편|등기|해지|넘으|넘어|넘는|늦|돌려)/

const EVENT_NAME = /^(?:취소|노쇼|분실|환불|할인|추가|재발급|변경|대여|보증금|위약금|지원금|해지)(?=$|은|는|이|가|을|를|도|로|비|료)/

/** 한쪽을 물었는데 다른 쪽만 적힌 금액은 다른 값이다 */
const EITHER: [RegExp, RegExp][] = [
  [/편도/, /왕복/],
  [/생백신/, /사백신/],
  [/수동/, /전동/],
  [/국산/, /수입/],
  [/대여|빌려|빌릴|빌리|렌탈|보증금/, /구매|구입|(?<![가-힣])(?:사\s?(?:가|갈|간|기|시)|사고\s?싶|살\s?(?:때|수|거))/],
]
/** 근거의 일이 질문과 맞나. other = 묻지 않은 일의 돈이거나 물은 일이 근거에 없음 */
export function matchEvents(question: string, own: string, around: string): 'ok' | 'mild' | 'other' {
  let mild = false
  const q = countUp(question)
  for (const [a, b] of EITHER) {
    // 줄에 없으면 제목을 본다(제목 '물품 대여', 줄 '목발')
    const here = a.test(own) || b.test(own) ? own : around
    if (a.test(q) !== b.test(q) && a.test(here) !== b.test(here) && a.test(q) !== a.test(here)) return 'other'
  }
  for (const e of EVENTS) {
    const told = e.is.test(own)
    if (told && !e.ask.test(q) && !e.kin?.test(q)) {
      if (!e.mild) return 'other'
      // '휠체어를 빌려 가면 보증금 3만 원'은 보증금을 물은 바로 그 값이다
      mild ||= !/보증금/.test(q) || !/보증금/.test(own)
    }
    if (e.ask.test(q) && !told && !e.is.test(around) && !e.kin?.test(`${own} ${around}`)) return 'other'
  }
  return mild ? 'mild' : 'ok'
}

export const bodiesIn = (text: string): string[] => plainOf(text).match(BODY) ?? []

// ── 짝말(가격이 아닌 답) ────────────────────────────────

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
