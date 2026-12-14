import { BOARD_ITEMS, BOARD_TABS } from '@/components/stats/board/registry'
import { findDays, hideAll, type DayProblem, type Recent } from '@/lib/mediai/numbers/days'
import {
  clinicsIn,
  dayNamesIn,
  DID_WORD,
  DONE,
  EVERY,
  FIELD,
  fits,
  fixTypos,
  hideDayNames,
  hideWords,
  isHello,
  JOSA,
  MANUAL,
  NOISE,
  NUMBER_OF,
  OURS,
  OURS_TOO,
  PAST_WORD,
  PROBLEM,
  skipHello,
  strangersIn,
  TAIL,
  TELL,
  WHEN,
  WHICH,
  wholeNames,
  type Known,
} from '@/lib/mediai/numbers/read'
import { fromKeys, mend, namesOf, type Word } from '@/lib/mediai/numbers/typos'
import type { AskHospital, Heard, Why } from '@/lib/mediai/numbers/types'
import type { DateRange } from '@/types/dates'
import type { BoardTabId, ItemId } from '@/types/statsBoard'
import type { Say, StatsAsk, StatsRead, Than } from './types'
import { ANY, FIVE, IDEAS, KEEP, LEXICON, MONEY, RECIPES, WITHIN, type Recipe } from './words'

// 질문에서 통계 89개 가운데 하나를 고른다(spec mediai-stats REQ-13501, design.md 3절). 순수 함수이고 AI를 부르지 않는다.
// 제목 · 견주는 말 · 날짜 · 병원 · 뜻 낱말을 차례로 '|'로 가리고, 찾은 뜻이 조리법(words.ts)에 꼭 맞을 때만 그 통계다.
// 남은 말은 병원 자료를 읽은 뒤 맞춘다(words). 하나로 못 고르면 되묻고, 메뉴얼을 묻는 글이면 null이다.
// 화면이 처음 받는 묶음에 드니 기간 · 카드 모델 · 읽기를 부르지 않는다

const MAX_HOSPITALS = 10
const MAX_WORDS = 3
const NEAR = 6
const MENDS = 3

const ADMIN_ONLY = '이 통계는 아직 관리자만 물어볼 수 있어요. 통계 탭에서 봐 주세요.'
const UNCLEAR = '어떤 통계인지 알아듣지 못했어요. 이 가운데 하나로 다시 물어봐 주세요.'
const TOO_MANY = '통계는 한 번에 열 병원까지 물어볼 수 있어요. 병원 이름을 적어 다시 물어봐 주세요.'
const say = (text: string): Say => ({ kind: 'say', text })
const lines = (first: string, items: readonly string[]) => [first, ...items.map((one) => `· ${one}`)].join('\n')

/** 인사만 적은 글인가(AC-13501.8) */
export const greets = isHello

// ── 제목 ──────────────────────────────────────────────

const LETTER = /[\p{L}\p{N}]/u
const squeeze = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '')
const TITLES = BOARD_ITEMS.map(({ id, title }) => ({ id, title: squeeze(title) })).sort((a, b) => b.title.length - a.title.length)
/** 이보다 짧은 제목(성별 · 신환 수)은 다른 글에도 흔해 남은 말이 군말뿐일 때만 그 통계다 */
const SHORT = 7

type Title = { id: ItemId; at: number; end: number; short: boolean }
/** 글에 통째로 든 제목 가운데 가장 긴 것. 낱말 가운데서 시작하거나(물리치료 건수) 다른 말로 이어지면(신환 수납) 아니다 */
function titleOf(text: string): Title | null {
  const places = Array.from(text, (_, i) => i).filter((i) => LETTER.test(text[i]!))
  const plain = places.map((i) => text[i]).join('')
  for (const { id, title } of TITLES) {
    const i = plain.indexOf(title)
    if (i < 0) continue
    const [at, end] = [places[i]!, places[i + title.length - 1]! + 1]
    const tail = /^[\p{L}\p{N}]*/u.exec(text.slice(end))![0]
    if (!LETTER.test(text[at - 1] ?? ' ') && TAIL.test(tail)) return { id, at, end, short: title.length < SHORT }
  }
  return null
}

// ── 견주는 말 ──────────────────────────────────────────

const SAME = '(?:같은\\s?(?:달|때|기간|날|시기|주)|동기|동월|이맘때|요맘때)'
const THAN = '(?:보다|에\\s?비해서?|\\s?대비(?:해서?)?|(?:이?랑|하고|와|과)\\s?(?=비교|견주|견줘|견줄))'
const YEAR = '(?:재작년|작년|지난\\s?해|올\\s?해|(?:19|20)?\\d{2}\\s?년도?)'
const DATE = `(?:(?:${YEAR}\\s?)?(?:\\d{1,2}\\s?월달?(?:\\s?\\d{1,2}\\s?일)?|(?:지지난|저저번|지난|저번|이번|다음)\\s?(?:달|주(?!\\s?사))|\\d{1,2}[/.]\\d{1,2}|엊그제|어제|그제|그저께|오늘)|${YEAR})`
const YEAR_AGO = new RegExp(`(?<![가-힣])(?:작년|전년|지난\\s?해)도?(?:\\s?${SAME})?\\s?${THAN}`)
const STEPS: [Than, RegExp][] = (
  [
    ['day', '전일|전날'],
    ['week', '전주'],
    ['month', '전월|전달'],
    ['before', '(?:앞|이전|직전|전)\\s?기간|지난번|저번|이전|예전|그\\s?전'],
  ] as const
).map(([than, words]) => [than, new RegExp(`(?<![가-힣])(?:${words})\\s?${THAN}`)])
const DATE_THAN = new RegExp(`(?<![\\d가-힣])(${DATE})\\s?${THAN}`)
const TWO_DATES = new RegExp(`(?<![\\d가-힣])(${DATE})\\s?(?:이?랑|하고|와|과|및|[,·&]|\\s)\\s?(${DATE})`)
const COMPARES = /비교|견주|견줘|견줄|차이/
/** '재작년이랑 작년' · '작년 같은 달이랑'. 내원을 해마다 견주는 통계가 따로 있다 */
const YEARLY = /(?:재작년|작년|지난\s?해)(?:이?랑|하고|과|와|,)?\s?(?:재작년|작년|올\s?해)|(?:재작년|작년|지난\s?해)\s?같은\s?달(?:이?랑|하고|과|와)|재작년보다/
const YEAR_WORD = /^(?:재작년|작년|지난\s?해|(?:19|20)?\d{2}\s?년)/

type Compared = { cmp: 'prev' | 'yoy'; than: Than | null; days: DateRange | null; problem: DayProblem | null; yearly: boolean; any: boolean; rest: string }
const hide = (text: string, m: RegExpExecArray) => text.slice(0, m.index) + '|'.repeat(m[0].length) + text.slice(m.index + m[0].length)
const yearBefore = (range: DateRange) => JSON.stringify({ from: `${Number(range.from.slice(0, 4)) - 1}${range.from.slice(4)}`, to: `${Number(range.to.slice(0, 4)) - 1}${range.to.slice(4)}` })
const isYear = ({ from }: DateRange, text: string) => from.endsWith('-01-01') && !/월|주|일/.test(text)

/** 견주는 말을 날짜보다 먼저 뗀다(AC-13502.4). 그 말의 날짜는 묻는 날짜가 아니다 */
function comparedIn(text: string, today: string): Compared {
  const none: Compared = { cmp: 'prev', than: null, days: null, problem: null, yearly: false, any: false, rest: text }
  const rangeOf = (words: string) => findDays(words, today).days
  const yearly = /내원|환자|방문|접수/.test(text) && !/매출/.test(text) ? YEARLY.exec(text) : null
  if (yearly !== null && findDays(hide(text, yearly), today).days === null) return { ...none, yearly: true, rest: hide(text, yearly) }

  const ago = YEAR_AGO.exec(text)
  if (ago !== null) return { ...none, cmp: 'yoy', any: true, rest: hide(text, ago) }
  for (const [than, words] of STEPS) {
    const m = words.exec(text)
    if (m !== null) return { ...none, than, any: true, rest: hide(text, m) }
  }
  const m = DATE_THAN.exec(text)
  if (m !== null) {
    const than = rangeOf(m[1]!)
    const rest = hide(text, m)
    if (than === null || typeof than === 'string') return { ...none, problem: than, any: true, rest }
    return { ...none, cmp: YEAR_WORD.test(m[1]!) ? 'yoy' : 'prev', than, any: true, rest }
  }
  const two = COMPARES.test(text) ? TWO_DATES.exec(text) : null
  if (two === null) return none
  const ranges = [two[1]!, two[2]!].map((words) => ({ words, range: rangeOf(words) }))
  const rest = hideAll(hide(text, two), /차이(?:가|는|나[가-힣]*)?/g)
  const problem = ranges.map(({ range }) => range).find((range) => typeof range === 'string')
  if (problem !== undefined) return { ...none, problem: problem as DayProblem, any: true, rest }
  const [early, late] = ranges.map(({ words, range }) => ({ words, range: range as DateRange })).sort((a, b) => (a.range.from < b.range.from ? -1 : 1))
  const years = isYear(early!.range, early!.words) && isYear(late!.range, late!.words)
  const cmp = years || yearBefore(late!.range) === JSON.stringify(early!.range) ? 'yoy' : 'prev'
  return { ...none, cmp, than: years ? null : early!.range, days: late!.range, any: true, rest }
}

// ── 병원 이름 ──────────────────────────────────────────

const whole = (words: RegExp) => new RegExp(`^(?:${words.source})(?:${JOSA})?$`, 'i')
/** 치료 말고 통계 뜻이 있는 낱말. '도수 의원' · '주사랑 의원'은 이름일 수 있어 치료 말은 넣지 않는다 */
const PLAIN_IDEAS = IDEAS.filter(({ ideas }) => !ideas.some((one) => /^치료/.test(one))).map(({ words }) => whole(words))
/** 통계 뜻이 있어도 병원 앞에서는 이름인 말(제일 정형외과 · 여성 의원) */
const NAMEY = /^(?:제일|가장|최고|큰|많은|높은|낮은|적은|오른|여성|남성|여자|남자|어르신|노인|함께|같이|매일|하루|하루하루|동네|지역|단골|허리|무릎|어깨|손목|발목|팔꿈치|고관절|목)$/
/** 토씨가 붙은 치료 말(도수를 병원에서) */
const CARE_JOSA = /^(?:도수|주사|충격파|블록|물리)?(?:\s?치료|처방|시술)?(?:[을를은는이가도]|에서?)$/
/** 병원 · 의원 · 진료과 앞에서 이름이 되는 말인가 */
const isNamed = (word: string) => NAMEY.test(word) || (!CARE_JOSA.test(word) && !PLAIN_IDEAS.some((idea) => idea.test(word)))

/** 등록된 이름의 앞부분을 적은 자리(세 글자 이상). 이름 속 말(서면주사랑의 '주사')보다 먼저 본다 */
function namePlaces(rest: string, hospitals: readonly AskHospital[]): Word[] {
  const names = namesOf(hospitals)
    .filter((name) => ![...LEXICON.known, ...LEXICON.counted].some((word) => word.startsWith(name) || name.startsWith(word)))
    .sort((a, b) => b.length - a.length)
  if (names.length === 0) return []
  const words = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map((name) => name.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')).join('|')})(?:\\s?(?:${FIELD.source}|병원|의원|클리닉))*(?=(?:${JOSA})?(?![\\p{L}\\p{N}]))`, 'gu')
  return Array.from(rest.matchAll(words), (m) => ({ at: m.index, word: m[0] }))
}

// ── 군말 ──────────────────────────────────────────────

/** 원장님 앞의 꾸미는 말(많이 보는 원장님). 이름일 수 있는 말(이은 · 하나)은 넣지 않는다 */
const BEFORE_DOCTOR = /는$|^(?:많은|적은|높은|낮은|좋은|바쁜|받은)$/
/** 통계를 묻는 글의 군말. 뜻은 없지만 어느 통계에 붙어도 된다 */
const FILLER = new RegExp(
  `^(?:(?:(?:그|이|저)(?!은)|수치|숫자|데이터|기준|내역|표|차트|정리|분석|결과|상황|때|경우|중|중에서?|가운데|대비|각|각각|점|것|게|데|쪽|곳|보통|주로|대체로|관련|대해서?|대한|요즘|최근|요새|그동안|한테|에게|께|께서|별|별로|금액|돈|같은|달|탭|여태|지금까지|이런|저런|그런|어떤지|얼만큼|때문에|수|건|명|원|번|몇몇|별도|현재|하루|진료|총액|누적|누계|분포|회수|요즘엔|이렇게|그렇게|제대로|더|덜|잘|들|전체적|차지하는|차지해|좋아|좋은|좋았던|나빠|안좋아|나쁜|심해|스타일|성향|경향|패턴|어느정도|우리꺼|전부다)(?:${JOSA})?)$`,
)
const VERB =
  /^(?:(?:많이|잘|보통|주로)?(?:받(?:은|는|고|아|으러|으면서|나|던|다가)|하(?:는|고|나|던)|한|해|해서|내(?:는|고|나)?|낸|온|오(?:는|고|나|던)|와|간|가(?:는|고|나)?|쓴|쓰(?:는|고|나)|써|놓(?:는|은|고|나)|놔|다니(?:는|고)|다녀|걸리(?:는|나)|걸려|걸린|잡(?:은|는|고|아|나)|나(?:가는|간|오는|온|와)|들어(?:오는|온|와)|드는|보(?:는|고|시는)|봐|본|맡(?:는|은)|데려오는|되는|된|돼|되나|있는|있던|번|맞(?:은|는|아)|커|큰|나눠|나눈|나누면|합친))$/
/** 존댓말로 끝난 움직임 말. 통계만의 말(요일별 · 제일)이 함께 있을 때만 군말이다. 아니면 메뉴얼을 묻는 글이다(도수 몇 번 받아요) */
const POLITE = /^(?:많이\s?)?(?:받아|받나|받는가|해|하나|하는가|내|내나|와|오나|오는가|가|가나|써|쓰나|놔|놓나|걸려|걸리나|잡아|잡나|나와|나오나|들어와|봐|보나|커|많아|적어|높아|낮아)요$|^있(?:어|나|을까)요?$/
const TOP_WORD = new RegExp(`^(?:제일|가장|최고)(?:${JOSA})?$`)
/** 그대로 두면 사라질 말. 제일 · 오른처럼 순위 · 변화로 읽히는 말도 맨 앞에 홀로 놓이면 이름일 수 있다 */
const isDropped = (word: string) => [NOISE, FILLER, VERB, POLITE, /^(?:큰|오른|함께|같이|많은|적은|높은|낮은)$/, TOP_WORD].some((words) => words.test(word))
const POLITE_END = /(?:요|까|죠)[\s?!.~]*$/
/** 남은 말에 이것이 있으면 메뉴얼을 묻는 글이다 */
const PAPER = /방지|주의|업무|교대|소요|잘못|오류|에러|입력|등록|변경|수정|신청|발급|출력|설정|영수증|확인서|진단서|소견서|의뢰서|동의서|신청서|단말기|계좌번호|주차|전화|가격|할인|환불|차이|위치|양식|[어아와해]야$|세요$|대요$/
/** 얼마나 자주 받아야 하나를 묻는 말(도수 주 몇 회 받아) */
const HOW_OFTEN = /(?:일주일에|한\s?주에|주(?:에|당)?|하루에?|한\s?달에)\s?(?:몇|\d+)\s?(?:번|회)/
const JUST_GAP = /(?:간격|주기|횟수|부위)[\s?.!~]*$/
const SCHEDULE = /진료\s?(?:시간(?!\s?당)|요일|일정)|쉬는\s?(?:날|요일)/
/** 있었던 일을 알리는 글(성별 잘못 적었어요). 세거나 견주는 말이 없고 물음표도 없을 때만이다 */
const TELLS = /(?:어요|습니다|대요|네요|는데요?)[\s.!~]*$/
const MEASURING = ['건수', '사람', '얼마', '얼마나', '비율', '순위', '변화', '흐름', '까닭', '몇번', '며칠']
const PICKS = ['순위', '변화', '크게', '평소', '까닭', '마지막', '함께', '다음', '치료별', '처방별']
const OFFICE = /서류|당직|근무/
const HOW_GOES = /(?<=(?:매출액?|[수율률]|비율|현황|통계)[는은가이]?\s?)어떻게\s?(?:돼|되|됐|됩)[가-힣]*/g
const STAFF = ['예약', '취소', '노쇼', '직원', '예약하고온', '당일예약']

// ── 물어볼 수 있는 통계 목록 ────────────────────────────

const ASKS_LIST = /(?:무슨|어떤)\s?통계|통계(?:\s?탭)?(?:에는?|은|는|이|가)?\s?(?:뭐|뭘|무엇|무슨|어떤|목록|종류|리스트|항목|이름)/
const LIST_WORDS = /통계(?:\s?탭)?|무슨|어떤|뭐[가-힣]*|뭘|무엇[가-힣]*|목록|종류|리스트|항목|이름|(?:물어\s?)?볼\s?수\s?있[가-힣]*|있[가-힣]*/g
const TAB_WORDS: [RegExp, BoardTabId][] = [
  [/재방문(?:\s?[·,]?\s?끊김)?|끊긴\s?환자|끊김|이탈/, 'retention'],
  [/진료(?:\s?[·,]?\s?처방)?|처방|치료/, 'rx'],
  [/원장님?/, 'people'],
  [/운영(?:\s?[·,]?\s?예약)?|예약/, 'ops'],
  [/매출/, 'revenue'],
  [/환자/, 'patients'],
  [/요약/, 'summary'],
]

/** '통계 뭐 볼 수 있어' · '매출 통계 뭐 있어' · '지난달 통계 알려줘'. 다른 말이 남으면 목록을 묻는 글이 아니다 */
function listOf(text: string, today: string): Say | null {
  if (!text.includes('통계')) return null
  const asks = ASKS_LIST.test(text)
  let rest = hideAll(findDays(text, today).rest, TELL)
  if (!asks && rest === text) return null
  const tab = asks ? TAB_WORDS.find(([words]) => words.test(rest)) : undefined
  if (tab !== undefined) rest = rest.replace(tab[0], (word) => '|'.repeat(word.length))
  rest = hideAll(rest, LIST_WORDS)
  if (Array.from(rest.matchAll(/[\p{L}\p{N}]+/gu)).some(({ index, 0: word }) => !NOISE.test(word) && !(rest[index - 1] === '|' && TAIL.test(word)))) return null
  if (tab !== undefined) {
    const { id, name } = BOARD_TABS.find((one) => one.id === tab[1])!
    return say(lines(`${name}에서 물어볼 수 있는 통계예요.`, BOARD_ITEMS.filter((item) => item.tab === id).map(({ title }) => title)))
  }
  const counts = BOARD_TABS.map(({ id, name }) => `${name} ${BOARD_ITEMS.filter((item) => item.tab === id).length}가지`)
  return say(lines(`통계 탭에 있는 ${BOARD_ITEMS.length}가지를 물어보실 수 있어요. ‘매출 통계 뭐 있어’처럼 물어보시면 이름을 보여 드려요.`, counts))
}

// ── 뜻 찾기 ────────────────────────────────────────────

type Hit = { at: number; ideas: readonly string[]; strong: true | 'plain' | undefined; word: string | null }
type Sifted = {
  hits: Hit[]
  found: Set<string>
  compared: Compared
  days: DateRange | DayProblem | null
  recent: Recent | null
  /** 하루인지 기간인지 모르는 때(한 달 전 · 이번 금요일) */
  vague: boolean
  asking: AskHospital[]
  /** 통계 말도 군말도 병원 이름도 아닌 말 */
  left: Word[]
  polite: boolean
}

const PLAIN_WEEKDAY = /^(?:[월화수목금토일](?:요일|욜)|주말|평일)$/
const LATELY = /^(?:최근|요즘|요새|그동안)$/
const [EARLY, LATER] = [IDEAS.filter(({ early }) => early), IDEAS.filter(({ early }) => !early)]

function sift(text: string, { today, hospitals }: Known): Sifted {
  const hits: Hit[] = []
  let rest = hideDayNames(text)
  const dayNames = dayNamesIn(text, rest).names
  const scan = (entries: typeof IDEAS) => {
    for (const { ideas, words, word, strong, peek } of entries) {
      for (const m of (peek ? text : rest).matchAll(words)) if (m[0] !== '') hits.push({ at: m.index, ideas, strong, word: word?.(m[0]) ?? null })
      if (!peek) rest = hideAll(rest, words)
    }
  }
  scan(EARLY)
  const compared = comparedIn(rest, today)
  if (compared.yearly) hits.push({ at: 0, ideas: ['해마다'], strong: true, word: null })

  const dated = findDays(compared.rest, today)
  rest = dated.rest
  let vague = false
  if (dated.days === null) {
    // 요일은 나눠 보는 말이라 되살린다
    const before = compared.rest
    let at = 0
    while (at < rest.length) {
      let end = at
      while (end < rest.length && rest[end] === '|' && before[end] !== '|') end++
      const word = before.slice(at, end)
      if (PLAIN_WEEKDAY.test(word)) rest = rest.slice(0, at) + word + rest.slice(end)
      else if (word.trim() !== '' && !LATELY.test(word)) vague = true
      at = Math.max(end, at + 1)
    }
  }

  const places = [...wholeNames(hospitals, rest), ...namePlaces(rest, hospitals).map(({ at, word }) => ({ at, end: at + word.length }))]
  const strangers = strangersIn(rest, { known: places, drops: isDropped, names: (word, glued) => glued || isNamed(word) })
  rest = hideWords(rest, strangers)
  const every = Array.from(rest.matchAll(EVERY), (m): Word => ({ at: m.index, word: m[0] }))
  rest = hideAll(rest, EVERY)
  const together = OURS_TOO.test(rest)
  rest = hideAll(rest, OURS)
  const visible = rest
  rest = hideWords(rest, wholeNames(hospitals, rest).map(({ at, end }) => ({ at, word: rest.slice(at, end) })))
  const named = namePlaces(rest, hospitals)
  rest = hideWords(rest, named)
  const unknown: Word[] = [...dayNames, ...strangers, ...named]

  rest = hideAll(hideAll(rest, TELL), HOW_GOES)
  if (NUMBER_OF.test(rest)) hits.push({ at: 0, ideas: ['사람'], strong: undefined, word: null })
  NUMBER_OF.lastIndex = 0
  rest = hideAll(rest, NUMBER_OF)
  // '지난달 도수 몇 번 했어'는 몇 번까지 받나가 아니라 건수다
  rest = rest.replace(/몇\s?(?:번|회|차례)(?:\s?(?:이나|정도))?(?=\s?(?:했|하셨|놨|놓았|나갔|시행|처방|들어갔|받았))|얼마나\s?(?:많이\s?)?(?=했|하셨|놨|나갔)/g, (word) => {
    hits.push({ at: 0, ideas: ['건수'], strong: undefined, word: null })
    return '|'.repeat(word.length)
  })
  scan(LATER)
  for (const hit of hits) {
    if (!hit.ideas.includes('원장님이름') || hit.word === null) continue
    const { at, word } = hit
    // '물금 원장님'의 물금은 사람이 아니라 병원이고, '많이 보는 원장님'의 보는은 군말이다
    const clinic = hospitals.some((one) => fits(one, word))
    if (clinic) unknown.push({ at, word })
    if (clinic || BEFORE_DOCTOR.test(word)) Object.assign(hit, { ideas: ['원장님별'], word: null })
  }

  let polite = false
  for (const { index: at, 0: word } of rest.matchAll(/[\p{L}\p{N}%]+/gu)) {
    const attached = rest[at - 1] === '|'
    if (/^[ᄀ-ᇿ㄰-㆏]+$/.test(word) || NOISE.test(word) || FILLER.test(word) || VERB.test(word) || DID_WORD.test(word) || (attached && TAIL.test(word))) continue
    if (POLITE.test(word)) polite = true
    else unknown.push(attached && /^에../.test(word) ? { at: at + 1, word: word.slice(1) } : { at, word })
  }
  const { asking, left } = clinicsIn(hospitals, { rest: visible, unknown, every, together })
  const found = new Set(hits.flatMap(({ ideas }) => ideas))
  // '예약하고 안 온'은 노쇼다. 예약이란 말이 없으면 그냥 발길을 끊은 것이다
  if (found.has('안옴') && found.has('예약')) {
    found.delete('안옴')
    found.add('노쇼')
  }
  const days = compared.problem ?? (compared.days !== null ? (dated.days === null ? compared.days : 'many') : dated.days)
  return { hits, found, compared, days, recent: dated.recent, vague, asking, left, polite }
}

// ── 고르기 ─────────────────────────────────────────────

const ORDER = Object.entries(RECIPES).flatMap(([id, list]) => list.map((recipe) => ({ id, recipe })))
const allows = ({ need, may }: Recipe, idea: string) => need.includes(idea) || may.includes(idea) || ANY.has(idea)

/** 처방 코드(MT200)와 영상 · 검사 이름. 치료 묶음에는 없고 처방 코드로 센다 */
const CODE = /^(?:[A-Za-z]{1,5}\d{2,}|엑스레이|xray|초음파|골밀도|mri|ct(?![a-z])|피검사|혈액검사|소변검사|심전도)/i
const hasCode = ({ left }: Sifted) => left.some(({ word }) => CODE.test(word))
/** 조리법에 꼭 맞는 통계. need가 많은 것, 같으면 앞선 것 */
function cardOf(sifted: Sifted): ItemId | null {
  const { found, days, left } = sifted
  const fit = ORDER.filter(
    ({ recipe }) =>
      recipe.need.every((idea) => found.has(idea)) && [...found].every((idea) => allows(recipe, idea)) && (!recipe.undated || days === null) && (!recipe.named || (left.length > 0 && (days !== null || hasCode(sifted)))),
  )
  const card = fit.sort((a, b) => b.recipe.need.length - a.recipe.need.length)[0]?.id ?? null
  return card === 'c45' && hasCode(sifted) ? 'c43' : card
}

/** 표에 줄이나 칸이 있는 값. 적지 않은 통계에서는 그 값으로 나눠 볼 수 없다 */
const WITHIN_DAYS: Readonly<Record<ItemId, RegExp>> = { c28: /./, c40: /./, c30: /^(?:7|14|30)일$/, c53b: /^(?:7|14|30)일$/, c53a: /^30일$/, c80: /^30일$/ }
const BANDS: Readonly<Record<ItemId, RegExp>> = { c80: /^(?:20대 이하|70대 이상)$/, c83: /^(?:20대 이하|70대 이상)$/ }
/** 줄이나 칸이 시각인 통계 */
const HOURLY: readonly ItemId[] = ['c74', 'c76', 'c70', 'c25', 'c57']
const PART_OF_AGE = /(?:이상|이하|미만|초반|후반)$/
/** 고른 통계의 표로 나눠 볼 수 없는 값(15시 접수 · 주말 매출)을 물었나. 말없이 빼면 전체 숫자를 그 값의 숫자로 답하게 된다 */
function isLost(card: ItemId, { hits, found }: Sifted): boolean {
  const has = (idea: string, lost: (word: string) => boolean) => hits.some(({ ideas, word }) => ideas.includes(idea) && word !== null && lost(word))
  // '주말에 환자 많아?' · '오전이랑 오후 매출'은 요일이나 시각이 있는 표 전체를 보면 되는 글이다
  const parts = new Set(hits.flatMap(({ ideas, word }) => (ideas.includes('한때') ? [word!] : [])))
  const shown = [...parts].every((part) => (/주말|평일/.test(part) ? KEEP.요일! : HOURLY).includes(card))
  const whole = parts.size > 1 || found.has('순위') || found.has('바쁨') || hits.some(({ ideas, strong, word }) => strong === true && word === null && (ideas.includes('요일') || ideas.includes('시간대')))
  return (
    (parts.size > 0 && !(shown && whole)) ||
    hits.some(({ ideas, word }) => ideas.includes('시간대') && !ideas.includes('한때') && word !== null && !KEEP.시간대!.includes(card)) ||
    has('N일안', (word) => !(WITHIN_DAYS[card]?.test(word) ?? false)) ||
    has('연령', (word) => PART_OF_AGE.test(word) && !(BANDS[card]?.test(word) ?? false)) ||
    (card === 'c102' && found.has('초진'))
  )
}

/** 그 뜻을 쓰는 통계가 적을수록 무겁다(노쇼는 다섯, 원장님별은 열넷) */
const WEIGHT = new Map(IDEAS.flatMap(({ ideas }) => ideas).map((idea) => [idea, 1 / Math.max(1, new Set(ORDER.filter(({ recipe }) => [...recipe.need, ...recipe.may].includes(idea)).map(({ id }) => id)).size)]))
/** 이것만으로는 통계를 묻는지 모르는 뜻 */
const FAINT = new Set([...ANY, '직원', '시간밖', '첫날', '마지막', '다음', '진찰만', '치료', '처방', '목표', '연휴', '결제', '함께'])

/** 뜻이 많이 겹치는 통계 이름 여섯. 겹치는 것이 없으면 빈 목록 */
function nearOf(found: ReadonlySet<string>): string[] {
  const ideas = [...found].filter((idea) => !ANY.has(idea) || idea === '치료이름' || idea === '원장님이름')
  const scores = BOARD_ITEMS.map(({ id, title }) => {
    const best = Math.max(
      ...RECIPES[id]!.map(({ need, may }) => ideas.filter((idea) => need.includes(idea) || may.includes(idea)).reduce((sum, idea) => sum + WEIGHT.get(idea)!, 0) - 0.01 * need.filter((idea) => !found.has(idea)).length),
    )
    return { title, best }
  })
  return scores
    .filter(({ best }) => best > 0)
    .sort((a, b) => b.best - a.best)
    .slice(0, NEAR)
    .map(({ title }) => title)
}

/** 글 속 그 말이 든 낱말 통째(요일'뵬' → 요일뵬). 오타는 낱말째 견줘야 찾는다 */
function wordAt(text: string, { at, word }: Word): Word {
  const start = at - /[\p{L}\p{N}]*$/u.exec(text.slice(0, at))![0].length
  return { at: start, word: text.slice(start, at + word.length) + /^[\p{L}\p{N}]*/u.exec(text.slice(at + word.length))![0] }
}

/** read = 읽은 결과 · left = 못 알아들은 말(text 속 자리). 오타인지 견줘 본다 */
type Plain = { read: StatsRead; text: string; left: Word[] }
export type StatsKnown = Known & { isAdmin: boolean; why: Why | null }

function readPlain(question: string, known: StatsKnown): Plain {
  const { today } = known
  const typed = fixTypos(question.normalize('NFKC').replace(/\|/g, ' '))
  const { text } = dayNamesIn(typed, findDays(hideDayNames(typed), today).text)
  const list = listOf(text, today)
  if (list !== null) return { read: list, text, left: [] }
  const title = titleOf(text)
  if (title !== null) {
    const masked = text.slice(0, title.at) + '|'.repeat(title.end - title.at) + text.slice(title.end)
    const sifted = sift(masked, known)
    const own = RECIPES[title.id]!
    if ([...sifted.found].every((idea) => ANY.has(idea) || own.some((recipe) => allows(recipe, idea))) && !(title.short && (sifted.left.length > 0 || sifted.hits.some(({ word }) => word !== null)))) {
      const read = answer(text, sifted, title.id, known)
      if (read !== null) return { read, text, left: sifted.left.map((one) => wordAt(text, one)) }
    }
  }
  const sifted = sift(text, known)
  return { read: answer(text, sifted, null, known), text, left: sifted.left.map((one) => wordAt(text, one)) }
}

const TOGETHER = /(?:이?랑|하고|[와과])$/
/** '나래봄이랑 도담결 원장님 신환': 원장님 이름과 세는 것만 적고 이름씨로 끝난 글 */
const asksDoctors = (text: string, { found, left }: Sifted) =>
  found.has('원장님이름') &&
  ['신환', '재진', '환자', '내원', '매출'].some((idea) => found.has(idea)) &&
  left.every(({ at, word }) => TOGETHER.test(word) || /^\s?[,·&+]/.test(text.slice(at + word.length))) &&
  /(?:신환|재진|초진|환자|내원|매출액?|수|건수)[\s?!.~]*$/.test(text)

/** 찾은 뜻 → 통계 · 되묻는 글 · null(메뉴얼) */
function answer(text: string, sifted: Sifted, titled: ItemId | null, { today, isAdmin, why }: StatsKnown): StatsRead {
  const { hits, found, compared, days, recent, vague, asking, left, polite } = sifted
  // 다섯 숫자만 물은 글은 숫자 묻기의 답 · 되묻는 글이 먼저다(AC-13501.5)
  const other = compared.any || hasCode(sifted) || [...found].some((idea) => !FIVE.has(idea)) || (titled !== null && !['c1', 'c18', 'c19', 'c20'].includes(titled))
  if (!other && (why === 'when' || why === 'day' || (why === 'cannot' && !isAdmin) || (why === null && titled === null && !found.has('매출')))) return null

  // 메뉴얼을 묻는 글(AC-13501.4)
  const done = DONE.test(text)
  const range = typeof days === 'string' ? null : days
  const past = done || (range !== null && range.to < today)
  const manual = ({ word }: Word) => MANUAL.test(word) || PAPER.test(word) || (!past && OFFICE.test(word)) || (/[요까]$/.test(word) && !PAST_WORD.test(word))
  if (left.length > MAX_WORDS || left.some(manual)) return null
  if (found.has('얼마') && titled === null && ![...found].some((idea) => MONEY.has(idea))) return null
  const ahead = days === 'future' || (range !== null && range.from >= today && !done)
  if (ahead && titled === null && STAFF.some((idea) => found.has(idea))) return null

  // 치료 이름과 간격 · 횟수 · 부위만 적은 글은 어떻게 받아야 하나를, 원장님별 진료 요일은 근무표를 묻는 말이기 쉽다
  if (titled === null && days === null && JUST_GAP.test(text) && found.size === 2 && found.has('치료이름')) return null
  if (titled === null && SCHEDULE.test(text) && !found.has('매출') && !found.has('순위') && !found.has('바쁨') && !MEASURING.some((idea) => found.has(idea))) return null
  if (titled === null && (HOW_OFTEN.test(text) || (done && TELLS.test(text) && !compared.any && !MEASURING.some((idea) => found.has(idea))))) return null

  // '뭐'는 순위 · 변화처럼 고를 것이 있을 때만 통계를 묻는 말이다(결제 수단 뭐 돼요)
  if (found.has('무엇') && titled === null && !PICKS.some((idea) => found.has(idea))) return null

  const politely = POLITE_END.test(text) && !done
  const strong = compared.any || hits.some((hit) => hit.strong === true)
  if (polite && (!strong || left.length > 0)) return null
  const asksMoney = found.has('얼마')
  const counts = found.has('건수') || found.has('사람') || found.has('얼마나') || asksMoney
  // 날짜만 있고 세는 말이 없는 글은 모르는 말이나 지난 일 이야기가 없을 때만이다(어제 예약 취소했어요)
  const dated = days !== null && (found.has('매출') || (left.length === 0 && !done))
  const clear = titled !== null || strong || counts || dated || asksDoctors(text, sifted) || (found.has('매출') && left.length === 0) || (!politely && hits.some((hit) => hit.strong === 'plain'))
  if (!clear) return null

  const card = titled ?? cardOf(sifted)
  if (card === null) {
    const firm = hits.some((hit) => hit.strong === true && !hit.ideas.every((idea) => ANY.has(idea))) || ((dated || asksMoney || strong) && left.length === 0)
    if (!firm || polite || found.has('목표') || [...found].every((idea) => FAINT.has(idea) || (FIVE.has(idea) && idea !== '매출'))) return null
  }
  if (typeof days === 'string') return say(PROBLEM[days])
  if (card === null) {
    const near = nearOf(found)
    return near.length === 0 ? null : say(lines(UNCLEAR, near))
  }
  if (isLost(card, sifted)) {
    const { title } = BOARD_ITEMS.find(({ id }) => id === card)!
    return say(lines(UNCLEAR, [title, ...nearOf(found).filter((one) => one !== title)].slice(0, NEAR)))
  }
  if (vague) return say(WHEN)
  if (asking.length === 0) return say(WHICH)
  if (asking.length > MAX_HOSPITALS) return say(TOO_MANY)

  // 보는 기간을 고를 수 있는 통계를 달마다 · 주마다 물으면 그만큼 길게 본다
  const long = days === null && ['c2', 'c18', 'c19', 'c20'].includes(card) ? (found.has('달마다') ? '최근 12달' : found.has('주마다') ? '최근 90일' : null) : null
  const span = long === null ? { days, recent } : (findDays(long, today) as { days: DateRange; recent: Recent })
  return { kind: 'stats', hospitals: asking, card, days: span.days, recent: span.recent, cmp: compared.cmp, than: compared.than, words: wordsOf(card, hits, left), daily: found.has('날마다'), heard: [] } satisfies StatsAsk
}

/** 토씨를 뗀 말(나래봄은 → 나래봄). '은' · '을' · '이' · '가'는 이름의 끝 글자일 수 있어(김가은) 네 글자부터 뗀다 */
const bare = (word: string) => word.replace(/(?:(?<=[가-힣\w]{2})(?:에서는?|에는|에|이랑|하고|는|를)|(?<=[가-힣]{3}|[A-Za-z\d]{2})(?<!엑스레|같)[은을이가])$/, '')

/** 병원 자료와 맞출 말. 적은 차례대로, 같은 말은 한 번 */
function wordsOf(card: ItemId, hits: readonly Hit[], left: readonly Word[]): string[] {
  const both = card === 'c3' && ['급여', '비급여'].every((idea) => hits.some(({ ideas }) => ideas.includes(idea)))
  const kept = hits.filter(({ ideas, word }) => {
    if (word === null) return false
    if (ideas.includes('원장님이름')) return true
    if (ideas.includes('한때')) return false
    if (ideas.includes('치료이름')) return !WITHIN[card]?.test(word)
    return !both && ideas.some((idea) => KEEP[idea]?.includes(card))
  })
  const tidy = (word: string) => word.replace(/\s+/g, ' ').trim()
  const words = [...kept.map(({ at, word }) => ({ at, word: tidy(word!) })), ...left.map(({ at, word }) => ({ at, word: bare(tidy(word)) }))].sort((a, b) => a.at - b.at)
  return [...new Set(words.map(({ word }) => word))]
}

/**
 * 질문 → 통계 · 정해 둔 글 · null(통계가 아님, AI 컴퓨터로).
 * why = 숫자 묻기(readNumbers)가 숫자 대신 글을 준 까닭. 그 글을 이어받아도 되는지 가른다. null이면 숫자 묻기도 null이었다
 */
export function readStats(question: string, known: StatsKnown): StatsRead {
  if (known.why === 'which') return null
  const read = readMended(skipHello(question, known.hospitals), known)
  return read === null || known.isAdmin ? read : say(ADMIN_ONLY)
}

/** 그대로 읽고, 통계를 못 골랐거나 모르는 말이 남으면 오타를 고쳐 다시 읽어 본다. 고쳐 읽어 나아질 때만 쓴다(AC-13501.9) */
function readMended(question: string, known: StatsKnown): StatsRead {
  const first = readPlain(question, known)
  if (first.read?.kind === 'stats' && first.left.length === 0) return first.read
  const names = namesOf(known.hospitals)
  const typed = /[가-힣]/.test(question) ? null : fromKeys(question.trim())
  let now = typed === null ? first : readPlain(typed, known)
  let best: { read: StatsAsk; left: number } | null = first.read?.kind === 'stats' ? { read: first.read, left: first.left.length } : null
  const heard: Heard[] = []
  for (let i = 0; i <= MENDS; i++) {
    if (now !== first && now.read?.kind === 'stats' && (best === null || now.left.length < best.left)) {
      best = { read: { ...now.read, heard: typed === null ? [...heard] : [{ from: '', to: now.text }] }, left: now.left.length }
    }
    const next = now.left.length === 0 ? null : mend(now.text, now.left, names, LEXICON)
    if (next === null) break
    heard.push(...next.heard)
    now = readPlain(next.text, known)
  }
  return best?.read ?? first.read
}
