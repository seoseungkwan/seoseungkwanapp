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
import { ANY, FIVE, IDEAS, KEEP, LEAN, LEXICON, MONEY, RECIPES, SURNAMES, WITHIN, type Recipe } from './words'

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
/** answer가 누적의 시작을 되물었다는 표. readPlain이 지금 글(WHEN)로 바꿔 내보내므로 밖으로 나가지 않는다 */
const STARTLESS: Say = say(WHEN)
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
const YEARLY = /(?:재작년|작년|지난\s?해)(?:\s?(?:이맘때|요맘때|같은\s?(?:달|때)))?(?:이?랑|하고|과|와|,)?\s?(?:재작년|작년|올\s?해)(?:\s?(?:이맘때|요맘때|같은\s?(?:달|때)))?|(?:재작년|작년|지난\s?해)\s?같은\s?달(?:이?랑|하고|과|와|(?=\s?(?:내원|환자|방문|접수)))|재작년보다/
const YEAR_WORD = /^(?:재작년|작년|지난\s?해|(?:19|20)?\d{2}\s?년)/

type Compared = { cmp: 'prev' | 'yoy'; than: Than | null; days: DateRange | null; problem: DayProblem | null; yearly: boolean; any: boolean; rest: string }
const hide = (text: string, m: RegExpExecArray) => text.slice(0, m.index) + '|'.repeat(m[0].length) + text.slice(m.index + m[0].length)
const yearBefore = (range: DateRange) => JSON.stringify({ from: `${Number(range.from.slice(0, 4)) - 1}${range.from.slice(4)}`, to: `${Number(range.to.slice(0, 4)) - 1}${range.to.slice(4)}` })
const isYear = ({ from }: DateRange, text: string) => from.endsWith('-01-01') && !/월|주|일/.test(text)

/** 견주는 말을 날짜보다 먼저 뗀다(AC-13502.4). 그 말의 날짜는 묻는 날짜가 아니다 */
function comparedIn(text: string, today: string, sideBySide: boolean): Compared {
  const none: Compared = { cmp: 'prev', than: null, days: null, problem: null, yearly: false, any: false, rest: text }
  const rangeOf = (words: string) => findDays(words, today).days
  const yearly = /내원|환자|방문|접수/.test(text) && !/매출/.test(text) ? YEARLY.exec(text) : null
  if (yearly !== null) {
    const rest = hide(text, yearly)
    const days = findDays(rest, today).days
    if (typeof days !== 'string') return { ...none, yearly: true, rest }
    // 작년 재작년 11월이랑 올해 11월
    const same = TWO_DATES.exec(rest)
    const month = same === null ? null : rangeOf(same[2]!)
    if (same !== null && month !== null && typeof month !== 'string' && JSON.stringify(rangeOf(same[1]!)) === JSON.stringify(month)) return { ...none, days: month, yearly: true, rest: hide(rest, same) }
  }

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
  const two = TWO_DATES.exec(text)
  if (two === null) return none
  const ranges = [two[1]!, two[2]!].map((words) => ({ words, range: rangeOf(words) }))
  // 올해 8월이랑 작년 8월 내원: 견주자는 말이 없어도 다른 해의 같은 달을 나란히 적으면 견주는 글이다
  const [one, other] = ranges.map(({ range }) => (range === null || typeof range === 'string' ? null : range))
  const apart = one && other && one.from.slice(0, 4) !== other.from.slice(0, 4) && one.from.slice(4) === other.from.slice(4) && one.to.slice(4) === other.to.slice(4) && /월/.test(two[2]!)
  if (!sideBySide && !apart) return none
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
const NAMEY = /^(?:원장|제일|가장|최고|큰|많은|높은|낮은|적은|오른|여성|남성|여자|남자|어르신|노인|함께|같이|매일|하루|하루하루|동네|지역|단골|허리|무릎|어깨|손목|발목|팔꿈치|고관절|목)$/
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
  `^(?:(?:(?:그|이|저)(?!은)|수치|숫자|데이터|기준|내역|표|차트|정리|분석|결과|상황|때|경우|중|중에서?|가운데|대비|각|각각|점|것|게|데|쪽|곳|보통|주로|대체로|관련|대해서?|대한|요즘|최근|요새|그동안|한테|에게|께|께서|별|별로|금액|돈|같은|달|탭|여태|지금까지|이런|저런|그런|어떤지|얼만큼|때문에|수|건|명|원|번|몇몇|별도|현재|하루|진료|총액|누적|누계|분포|회수|요즘엔|이렇게|그렇게|제대로|더|덜|잘|들|전체적|차지하는|차지해|좋아|좋은|좋았던|나빠|안좋아|나쁜|심해|스타일|어느정도|우리꺼|전부다|확|쭉|요|며칠|회차|사이|나서|와서|가서|그날|예전에|이제|아직|실제로|실제|원래|계속|자꾸|다들|각자|서로|끼리|대충|딱|걍|올|한해|한번|마음대로|대|보다|뒤(?:에|로)?|후에|나은|나아|못한|잘하는|합(?:해서|하면|쳐서|치면|계)?|적(?:이)?|있(?:어|나|을까|지|으면)|없(?:어|나|지)|따로|유입|배정|고르게|골고루|공평하게|나중에|나란히|(?:세워|잡아|걸어|정해)\\s?(?:둔|놓은)|가지고|갖고|점점|갈수록|중간중간|곱해서|(?:순서|차례|순)대로|앞으로|근래|유독|통틀어서?|합산|최종|모아서|계산|앞|반반|방향|항목|몇이(?:고|노|지)?|규모별|뭔가|셈이야|만큼|기여도?|수준(?:이야|이에요|인가|인지)?|괜찮은|기준으로|날(?:이야|이에요|인지)|중에서|(?:안|못|잘)?(?:하는|되는)(?:게|거|것)|(?:하는|한|받는|받은|오는|온|가는|간)(?:사람|분|거|것|게)(?:들)?(?:이|은|는)?(?:있(?:어|나|음|을까)요?)?)(?:${JOSA})?)$`,
)
/** 움직임 말. 뜻은 뜻 낱말이 이미 가져갔고 남은 꼬리는 군말이다 */
const VERB = new RegExp(
  `^(?:(?:많이|잘|보통|주로)?(?:${[
    '(?:하|시키|오|가|보|내|쓰|다니|걸리|나가|나오|들어오|들어가|되|보내|나누|나뉘|벌|모으)(?:는|고|나|지|던|다|다가|면서|는지|는데|네|게|노)',
    '(?:받|맞|잡|놓|먹)(?:은|는|고|나|지|아|다|으러|으면서|던|다가|는지|는데|네|게|노)',
    '한|해|해서|온|와|간|가|본|봐|낸|내|쓴|써|놔|다닌|다녀|걸린|걸려|나간|나와|나온|들어온|들어와|들어간|된|돼|보낸|보내|나눠|나눈|나누면|나뉘어|나뉜|드는|든|들어|들었어|번|합친|올려|올린|올리는|올렸(?:어|나|지|는지)|데려오는|커|큰|있는|있던|있고',
    '(?:갈|올|될|나올|받을|할|벌)(?:지|까)',
    '(?:되|하|가|오|나|늘어나|줄어들|받아\\s?내)고\\s?있(?:어|나|는지|는가|지)(?:요)?|끼(?:면|고|인|어)|잘\\s?(?:되나|돼|되는지)',
    '데려오(?:는|고|는데)|데려온|(?:해|받아|맞아)\\s?(?:본|봤던)|같은데',
    '(?:결제|차지|이용|계산|발생|기여)(?:한|하는|해|하나|하고)',
  ].join('|')}))$`,
)
/** 존댓말로 끝난 움직임 말. 통계만의 말(요일별 · 제일)이 함께 있을 때만 군말이다. 아니면 메뉴얼을 묻는 글이다(도수 몇 번 받아요) */
const POLITE = /^(?:많이\s?)?(?:받아|받나|받는가|해|하나|하는가|내|내나|와|오나|오는가|가|가나|써|쓰나|놔|놓나|걸려|걸리나|잡아|잡나|나와|나오나|들어와|봐|보나|커|많아|적어|높아|낮아|결제해|차지해|차지하나|되나|돼|달라|되는가|되고\\s?있나|하고\\s?있나)요$|^(?:받으|하|오|가|내)세요$|^있(?:어요|나요|을까요)$/
const TOP_WORD = new RegExp(`^(?:제일|가장|최고)(?:${JOSA})?$`)
/** 그대로 두면 사라질 말. 제일 · 오른처럼 순위 · 변화로 읽히는 말도 맨 앞에 홀로 놓이면 이름일 수 있다 */
const isDropped = (word: string) => [NOISE, FILLER, VERB, POLITE, /^(?:큰|오른|함께|같이|많은|적은|높은|낮은)$/, TOP_WORD].some((words) => words.test(word))
const POLITE_END = /(?:요|까|죠)[\s?!.~]*$/
/** 남은 말에 이것이 있으면 메뉴얼을 묻는 글이다 */
const PAPER = /방지|주의|업무|교대|소요|잘못|오류|에러|입력|등록|변경|수정|신청|발급|출력|설정|영수증|판매가|요금|문자|서류|확인서|진단서|소견서|의뢰서|동의서|신청서|단말기|계좌번호|주차|전화|가격|할인|환불|차이(?!나|가)|위치|양식|세트|세팅|[어아와해]야$|세요$|대요$/
/** 얼마나 자주 받아야 하나를 묻는 말(도수 주 몇 회 받아) */
const HOW_OFTEN = /(?:일주일에|한\s?주에|(?<!(?:지난|저번|이번|다음|전|몇|\d)\s?)주(?:에|당)?|하루에?|한\s?달에)\s?(?:몇|\d+)\s?(?:번|회)/
/** 어떻게 해야 하나 · 해도 되나 · 무엇을 챙기나를 묻는 글. 통계 말이 들어 있어도 메뉴얼이다 */
const HOWTO = new RegExp(
  [
    '야\\s?(?:효과|낫|좋|돼|되|하[나는죠지]|해|함|할|될|한다|합|좋)', // 해야 돼 · 받아야 하나요
    '[어여해와가봐돼아려겨줘놔둬써져쳐]도\\s?(?:돼|되|괜찮|됩|될|안\\s?돼)', // 해도 돼
    '(?<!(?:알|볼|채울|달성할|물어볼)\\s?)수\\s?있',
    '면\\s?(?:돼|되|됩|안\\s?돼|안\\s?되|어떻|어떡|뭐라)',
    '냐고|냬|달라(?:는|고|면|네)|달래|[라다자]고\\s?(?:안내|말|하면|하는|해요|화|설명)|라카|[해받와가]라고',
    '어떻게\\s?(?:해|하|처리|접수|받|잡|적|입력|안내|말|설명|고치|고쳐|켜|써|쓰|구별|확인|보내|취소|환불|끊|신청|등록)|어떡|어케|우째',
    '방법|양식|절차|규정|멘트|응대|매뉴얼|메뉴얼|[하되보쓰]는\\s?법|순서(?!대로)|(?:차례|순서)대로\\s?(?:해|하|넣|불|안내|접수)|(?:어떤|무슨)\\s?(?:식|순서)|어쩌|어쩔|어째야',
    '(?:맞고|받고)\\s?(?:나서\\s?)?언제|오면\\s?(?:받|돌려|어디|누구|뭐)|직원(?:들)?\\s?(?:평균\\s?)?(?:나이|연령)', // 주사 맞고 언제 다시 와요
    '[으하가오받]려면|받으러\\s?온\\s?환자',
    '(?:뭐|뭘|무엇을?|어떤\\s?거)(?:부터)?\\s?(?:챙|떼|작성|적|물어|보여|필요|준비|안내|꺼|찍)',
    '(?:누구|어디)(?:한테|에게|다|에|로|서)?\\s?(?:적|신청|연락|있|봐|보여|제출|말|찍|물어|맡|둬|두)',
    '(?<!한\\s?(?:명|사람|시간)[^|]*)(?:명|환자|분)(?:까지|이나|씩|도|들|를|은|는)?\\s?(?:잡아|받아)\\s*[?]*$|로\\s?잡아\\s*[?]*$', // 마감 직전에 온 환자 받아 · 몇 명 잡아
    '[낸온간한된난했됐왔갔었았겼졌]대\\s*[.]*$|[꾸하오가]래\\s*[.]*$', // 카드 두 장으로 나눠 낸대 · 처방 바꾸래
    '누구(?:한테|에게|께)(?!\\s?(?:가|갔|옮|넘어|봤|보러|많|제일|가장|젤|\\|))|누구\\s?(?:먼저|담당)|누가(?!\\s?(?:\\||충격파|체외|프롤로|증식|제일|가장|젤|더|덜|많|높|낮|적|크|커|잘|적|주로|보통|바쁘|바빠|한가|신환|재진|환자|매출|도수|주사|블록|물리|비급여|처방|재방문|치료|목표|오래|실적|노쇼|단골))', // 누구한테 말해 · 마감은 누가 해
    '뭐뭐|뭐부터|뭐라(?:고|카)?|뭐\\s?(?:챙|준비|떼|적|남겨|드려|줘|해\\s?줘)|어디(?:에|에다|다|에서|서|로)?\\s?(?:붙|두|뒀|둬|놔|놓|적|보고|가져|뽑|넣|눌|꽂|저장|있[어나지])|어딨',
    '(?<!평균\\s?)얼마(?:씩|나)?\\s?(?:더\\s?)?(?:받[아나지는을]|붙|쳐\\s?[줘주]|해\\s?[줘주]|라고|로\\s?(?:적|안내|되어|돼))|본인\\s?부담|요금|판매가|정가|가격표|안내문|할인|공짜|무료',
    '(?<![많적늘줄좋높낮])(?:[다라냐자]는데|냐면|냐니)|냐고|까지만?\\s?(?:가능|해|돼|되나|받|말|내야|와야)|며칠\\s?(?:전|안|뒤)?까지|몇\\s?살|얼마까지\\s?(?:돼|가능)',
    '몇\\s?시(?:에|까지만?|부터)?\\s?(?:해|하[나는지]|와야|출근|퇴근|모여|시작|끝나|닫|열[어지]|마감|까지)|언제\\s?(?:돌려|해|하나|보내|줘|주나|와야|내나|올려|전화|연락|확인|나와)|(?:월급|급여)(?:날|일)',
    '접수(?:를|는)?\\s?(?:봐|보[나는])|(?:하는|맡은|쓰는)\\s?사람(?:이|은)?\\s?누구|작성|마감표|온도|촬영|조건|(?:치료|주사|시술)\\s?시간(?!\\s?(?:대|당|별))|휴무|근무\\s?시간|보관|라도\\s?(?:줘|드려)|(?<!(?:주로|많이|제일|보통|환자|신환)[^|]*)몇\\s?시(?:에|까지)?\\s?(?:와|가|나와)(?:요)?\\s*[?]*$',
    '계시(?:나|는|죠|지|나요)|계세요|출근|언제\\s?들어와|몇\\s?장(?:이나|씩|을)?\\s?(?:찍[어나는]|떼|복사|뽑|필요|줘)|(?:신환|환자|예약|접수)(?:을|를|도)?\\s?받(?:아|나|으시나)요?\\s*[?]*$',
    '서류|동의서|의뢰서|진단서|소견서|회의|당번|교대|유니폼|비밀번호|보너스|개인\\s?정보|휴가|근무표|시간표|명세서',
    '(?:챙겨|보내|돌려|넣어|남겨|떼\\s?줘|눕혀|붙여|불러|적어\\s?(?:놔|둬)|줄여|취소해\\s?줘|등록해|신청해|설명해|안내해|연락해|전화해|준비해)(?:\\s?(?:놔|둬|줘|야지))?\\s*[?]*$',
    '필요(?!한\\s?(?:시간|때|요일))|인센티브|수당|뜻이|무슨\\s?뜻|지나야',
    '^[가-힣]{2,4}(?:이|가|은|는)?\\s?(?:뭐(?:야|예요|에요|지|임|고|죠)|뭔가요|뭐죠)\\s*\\??$', // 신환이 뭐야
    // 충격파 며칠 간격으로 해 · 한 부위에 최대 몇 번 · 몇 번까지 돼: 규칙을 묻는 말이다. 최대 몇 번을 지난 일로 물으면 자료다(spec mediai-chat AC-13903.4)
    '간격으로\\s?(?:해|하나|돼)요?(?![가-힣])|최대\\s?몇\\s?(?:번|회)(?!.*[았었였했왔갔봤됐])|몇\\s?(?:번|회)까지\\s?(?:해|돼|가능)',
  ].join('|'),
)
/** 하는 일을 묻는 끝말 */
const DOES = /[가-힣](?:어|아|해|와|(?<!끝)나|나요|가|가요)$/
/** 통계 말이 이어져 있어도 메뉴얼인 글(목표 안 채우면 어떻게 돼요) */
const WHAT_IF = /목표(?:치|를|을)?\s?(?:안\s?|못\s?)?(?:달성하|채우|넘기)면/
/** 세거나 견주는 글의 꼴. 통계 말과 함께면 통계를 묻는 글이다 */
const MEASURES = /몇|얼마|많|적[은어나지]|높|낮|제일|젤|가장|더(?![가-힣])|비율|비중|평균|보통|주로|대체로|순위|비교|추세|추이|늘|줄|떨어|올랐|길어|짧아|편이|차지|합계|(?:환자|사람|분|명|신환|건|회|횟)\s?수(?![가-힣])|(?:사람|환자|손님|분|거|것|적|날|데|건|차이|변화)(?:들)?(?:이|은|도|가)?\s?(?:있|없)(?:어|나|었|을)|잘\s?(?:오|와|지|돌아|나|돼|되)|계속|아직|또|다시/
/** 같은 말로 끝을 맞춰 둘을 견주는 글(오전에 와 오후에 와) */
const CROWD = /(?:환자|사람|손님|고객)(?:분)?들/
const PAIRED = /(?<![가-힣])([가-힣]{1,4})(?![가-힣])[\s,?]+(?:\S+\s+)+\1\s*[?!.~]*$/
/** 통계를 묻는 것이 분명하면 뜻이 없는 말(연령대가 어디야 · 시간이 언제 · 오면 얼마 벌어) */
const SOFT = /^(?:(?:이)?면|인|마다|다음|너무|(?:원|처방|진료|치료)하는|(?:오|보|가|하)면|어디(?:가|야|예요|에요|지|고|임|인지|쯤(?:이야|에요|이에요|인지)?|까지)?|언제(?:야|예요|에요|지|고|인지)?|까지|어느)$/
/** 통계 탭이 세지 않는 것. 이런 말이 남았으면 고른 통계가 아니라 다른 것을 묻는 글이다 */
const UNCOUNTED =
  /네이버|카카오|카톡|인스타|블로그|유튜브|홈페이지|인터넷|리뷰|후기|별점|평점|댓글|조회|택배|식품|외부|외주|의뢰|도수실|주사실|치료실|검사실|진료실|부장|팀장|과장|당근|직업|주차|약국|간호|데스크|치료사|실장|지인|소개|추천|입소문|검색|임대|월세|전기|수도세|관리비|세금|대출|이자|지출|비용|이익|수익|적자|흑자|만족|퇴사|입사|결근|지각|출근|연장|야근|입원|수술|병상|가동|고장|삭감|조정|심사|문의|상담|전화|통화|문자|방문자|재고|주문|불만|민원|컴플/
/** 이름에는 붙지 않는 끝말. 남은 말에 있으면 뜻을 바꾸는 말을 못 알아들은 것이다(간호사별 · 소개로 · 반년 넘게) */
const NOT_NAMED = new RegExp(
  `(?:별로?|마다|까지|부터|처럼|만큼|대로|동안|이상|이하|넘게|초과|미만|[율률]|(?<=[가-힣]{2})(?:료|비|값))(?:${JOSA})?$|[가-힣]{2}(?:으로|로)$|[가-힣](?:치|키|리|기)는$|(?:다가|면서|니까|려고|는데|지만|[어아해여]서(?:야)?|거든|더니|[을를]|한테|에게)$|^(?:예상|평소|전에|최대|최소|최저|첫|두번째|반년|\\d+(?:년|개월|달|회|번|주|일)|한번|하나도|못|안|다음|다음날|없이|오래|(?:값|가격|금액|단가|횟수)(?:이|은|을)?|옆|건물|앞|위|아래|시간|기간|일수|규모|수준|정도|차이|새로운|비슷한|월화수목금|(?:초|말|중순|초반|후반)(?:에|부터)?)$|(?:당|째)$`,
)
/** 병원 · 원장님 · 처방 이름일 법한 남은 말인가. 아니면 고른 통계의 숫자로 답하지 않는다(AC-13503.3) */
const isNameLike = ({ word }: Word) => !UNCOUNTED.test(word) && !NOT_NAMED.test(word)
const COMMON: readonly ItemId[] = ['c1', 'c18', 'c19', 'c20']
const TOPMOST = /제일|가장|젤|최고|최다|순위|랭킹/
/** 몇 분이 사람이거나 잰 시간인 뜻 */
const MINUTES = ['머문', '환자', '신환', '재진', '90일초진', '활성', '끊김', '단골', '자주']
const TELLS_ME = /알려|보여|뽑아|말해|궁금|봐\s?(?:줘|주)|정리/
const JUST_GAP = /(?:간격|주기|횟수|부위)[\s?.!~]*$/
const SCHEDULE = /진료\s?(?:시간(?!\s?당)|요일|일정)|쉬는\s?(?:날|요일)/
/** 있었던 일을 알리는 글(성별 잘못 적었어요). 세거나 견주는 말이 없고 물음표도 없을 때만이다 */
const TELLS = /(?:어요|습니다|대요|네요|는데요?)[\s.!~]*$/
const MEASURING = ['건수', '사람', '얼마', '얼마나', '비율', '순위', '변화', '흐름', '까닭', '몇번', '며칠', '달성']
const PICKS = ['순위', '변화', '크게', '평소', '까닭', '마지막', '함께', '다음', '치료별', '처방별', '빠진', '다른병원', '일손', '달성', '뭐가']
const OFFICE = /서류|당직|근무/
const HOW_GOES = /(?:각각\s?)?어떻게\s?(?:돼|되|됐|됩|나뉘|나눠)[가-힣]*/g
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

type Hit = { at: number; end: number; ideas: readonly string[]; strong: true | 'plain' | undefined; word: string | null }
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

/** 함께 적은 말을 보고 고쳐 읽는 뜻 */
function settle(found: Set<string>, compared: boolean): Set<string> {
  const has = (...ideas: string[]) => ideas.some((idea) => found.has(idea))
  const turn = (from: string, to: string) => found.delete(from) && found.add(to)
  // '예약하고 안 온'은 노쇼다. 예약이란 말이 없으면 그냥 발길을 끊은 것이다
  if (has('예약')) turn('안옴', '노쇼')
  // 손님이 몰리는 때를 물으면 붐비는 것이고, 매출이 몇 사람에게 몰린 것이 아니다
  if (has('요일', '시간대', '언제', '연휴', '시간밖', '신환', '접수', '원장님별')) turn('몰림', '바쁨')
  // '언제'는 요일 · 연휴를 함께 적었으면 그 가운데 언제이고, 아니면 몇 시인가다
  if (has('언제')) turn('언제', has('연휴', '시간대') ? '시간대' : !has('요일') ? '시간대' : has('매출', '신환') ? '요일' : '바쁨')
  // 첫날 · 첫 방문 뒤에 다시 오나를 물으면 신환 이야기다
  if (has('첫날') && has('재방문', '한번만', '유지', '며칠', '다음예약', '그뒤')) found.add('신환')
  if (has('연휴', '요일', '시간대')) found.delete('평소')
  if (has('평소', '요일', '연휴', '빠진')) found.delete('날마다')
  if (has('평소')) ['크게', '변화'].forEach((idea) => found.delete(idea))
  // 원장님마다 처방이 어떻게 다른지는 견주는 말이다
  if (has('원장님별') && !has('주마다')) turn('흐름', '견줌')
  // 남자랑 여자 중에 누가 많이 와
  if (has('누가') && has('성별', '연령')) found.delete('원장님별')
  if (has('바꿈') && has('신환', '첫날')) found.delete('그뒤')
  if (compared && has('순위') && has('치료이름')) found.add('변화')
  return found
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
      for (const m of (peek ? text : rest).matchAll(words)) if (m[0] !== '') hits.push({ at: m.index, end: m.index + m[0].length, ideas, strong, word: word?.(m[0]) ?? null })
      if (!peek) rest = hideAll(rest, words)
    }
  }
  scan(EARLY)
  const compared = comparedIn(rest, today, COMPARES.test(text))
  if (compared.yearly) hits.push({ at: 0, end: 0, ideas: ['해마다'], strong: true, word: null })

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
  // 여러 낱말로 이어진 통계 말의 첫 낱말 · 끝 낱말(그만 오는 · 확 뛴 숫자 · 얼마 더 벌어야 해)과 '제일 많은 달'의 달은 이름이 아니다
  const shown = rest
  const phrases = LATER.filter(({ ideas }) => !ideas.every((one) => /이름$|^순위$/.test(one))).flatMap(({ words, strong }) =>
    Array.from(shown.matchAll(words), (m) => ({ at: m.index, end: m.index + m[0].length, strong, wide: /[^\s|]\s+[^\s|]/.test(m[0]) })),
  )
  const inPhrase = ({ at, word }: Word) =>
    phrases.some(({ at: from, end, strong, wide }) => {
      const to = at + word.length
      if (from > at || end < to) return false
      return wide ? to + 1 < end || (strong !== undefined && from < at) : word === '달' && strong === true
    })
  const strangers = strangersIn(rest, { known: places, drops: isDropped, names: (word, glued) => glued || isNamed(word) }).filter((one) => !inPhrase(one) && !(SURNAMES.includes(one.word) && /^\s원장(?!(?:선생)?님?\s?(?:별|마다))/.test(rest.slice(one.at + 1))) && !/(?:어서|해서|쳐서|면서|[을를])$/.test(one.word))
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

  rest = hideAll(rest, TELL)
  if (NUMBER_OF.test(rest)) hits.push({ at: 0, end: 0, ideas: ['사람'], strong: undefined, word: null })
  NUMBER_OF.lastIndex = 0
  rest = hideAll(rest, NUMBER_OF)
  // '지난달 도수 몇 번 했어'는 몇 번까지 받나가 아니라 건수다
  rest = rest.replace(/몇\s?(?:번|회|차례)(?:\s?(?:이나|정도))?(?=\s?(?:했|하셨|놨|놓았|나갔|시행|처방|들어갔|받았))|얼마나\s?(?:많이\s?)?(?=했|하셨|놨|나갔)/g, (word) => {
    hits.push({ at: 0, end: 0, ideas: ['건수'], strong: undefined, word: null })
    return '|'.repeat(word.length)
  })
  scan(LATER)
  rest = hideAll(rest, HOW_GOES)
  for (const hit of hits) {
    if (!hit.ideas.includes('원장님이름') || hit.word === null) continue
    const { at, word } = hit
    // '물금 원장님'의 물금은 사람이 아니라 병원이고, '많이 보는 원장님'의 보는은 군말이다
    const clinic = hospitals.some((one) => fits(one, word))
    if (clinic) unknown.push({ at, word })
    // '신환 놓치는 원장님'의 놓치는은 뜻이 있는 말이라 남긴다
    else if (BEFORE_DOCTOR.test(word) && !isDropped(word)) unknown.push({ at, word })
    if (clinic || BEFORE_DOCTOR.test(word)) Object.assign(hit, { ideas: ['원장님별'], word: null })
  }

  let polite = false
  for (const { index: at, 0: word } of rest.matchAll(/[\p{L}\p{N}%]+/gu)) {
    const attached = rest[at - 1] === '|'
    if (/^[ᄀ-ᇿ㄰-㆏]+$/.test(word) || NOISE.test(word) || FILLER.test(word) || VERB.test(word) || DID_WORD.test(word) || (attached && TAIL.test(word))) continue
    if (POLITE.test(word)) polite = true
    else unknown.push(attached && /^에../.test(word) ? { at: at + 1, word: word.slice(1) } : { at, word })
  }
  // 최근 5주치 흐름은 주마다 본다
  if (dated.recent?.unit === 'week' && dated.recent.n > 1 && hits.some(({ ideas }) => ideas.includes('흐름'))) hits.push({ at: 0, end: 0, ideas: ['주마다'], strong: undefined, word: null })
  const { asking, left } = clinicsIn(hospitals, { rest: visible, unknown, every, together })
  const found = settle(new Set(hits.flatMap(({ ideas }) => ideas)), compared.any)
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
  // 처방 코드만 적고 무엇이 많은지 물은 글(MT100이랑 MT200 중에 뭐가 많아)도 처방 코드로 센다
  if ((card === 'c45' || (card === null && found.has('순위') && [...found].every((idea) => ANY.has(idea)))) && hasCode(sifted)) return 'c43'
  // '줄고 있나'는 흐름 표가 없는 통계에서도 앞 기간과 견줘 답한다
  if (card === null && found.has('흐름') && found.has('그림')) return cardOf({ ...sifted, found: new Set([...found].filter((idea) => idea !== '흐름')) })
  if (card === null && found.has('흐름') && found.has('늘줄')) return cardOf({ ...sifted, found: new Set([...found].map((idea) => (idea === '흐름' ? '변화' : idea))) })
  // 1월부터가 아닌 기간의 누적 매출은 그 기간 매출이다
  if (card === 'c89' && found.has('누적') && days !== null && typeof days !== 'string' && !days.from.endsWith('-01-01')) return 'c1'
  // 한 해의 흐름은 달마다 본다
  const { recent } = sifted
  const months = recent === null ? 0 : recent.unit === 'year' ? recent.n * 12 : recent.unit === 'month' ? recent.n : 0
  return card === 'c19' && ((found.has('흐름') && months > 0) || (found.has('변화') && months > 5)) ? 'c88' : card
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
const WEIGHT = new Map(IDEAS.flatMap(({ ideas }) => ideas).map((idea) => [idea, 1 / Math.sqrt(Math.max(1, new Set(ORDER.filter(({ recipe }) => [...recipe.need, ...recipe.may].includes(idea)).map(({ id }) => id)).size))]))
/** 이것만으로는 통계를 묻는지 모르는 뜻 */
const FAINT = new Set([...ANY, '직원', '시간밖', '첫날', '마지막', '다음', '진찰만', '치료', '처방', '목표', '연휴', '결제', '함께'])

/** 조리법과 얼마나 가까운가. need를 채운 만큼 크고, 못 채운 need와 그 통계에 없는 뜻만큼 깎는다 */
function closeness({ need, may }: Recipe, ideas: readonly string[], found: ReadonlySet<string>): number {
  const weigh = (list: readonly string[]) => list.reduce((sum, idea) => sum + (WEIGHT.get(idea) ?? 0), 0)
  const whole = ideas.every((idea) => need.includes(idea) || may.includes(idea) || ANY.has(idea)) // 물은 것을 모두 담은 통계다
  return (
    (whole ? 0.5 : 0) +
    weigh(ideas.filter((idea) => need.includes(idea))) +
    0.4 * weigh(ideas.filter((idea) => !need.includes(idea) && may.includes(idea))) -
    0.5 * weigh(need.filter((idea) => !found.has(idea))) -
    0.3 * weigh(ideas.filter((idea) => !need.includes(idea) && !may.includes(idea) && !ANY.has(idea)))
  )
}

/** 가까운 차례로 통계 이름 여섯. 고른 통계가 있으면 그것이 먼저다. 겹치는 뜻이 없으면 빈 목록 */
function nearOf(found: ReadonlySet<string>, card: ItemId | null): string[] {
  const ideas = [...found].filter((idea) => !ANY.has(idea) || idea === '치료이름' || idea === '원장님이름')
  const scores = BOARD_ITEMS.map(({ id, title }) => {
    const fits = RECIPES[id]!.filter(({ need, may }) => ideas.some((idea) => need.includes(idea) || may.includes(idea)))
    return { title, best: fits.length === 0 ? -Infinity : id === card ? Infinity : Math.max(...fits.map((recipe) => closeness(recipe, ideas, found))) }
  })
  return scores
    .filter(({ best }) => best > -Infinity)
    .sort((a, b) => (a.best === b.best ? 0 : b.best - a.best))
    .slice(0, NEAR)
    .map(({ title }) => title)
}

/** 글 속 그 말이 든 낱말 통째(요일'뵬' → 요일뵬). 오타는 낱말째 견줘야 찾는다 */
function wordAt(text: string, { at, word }: Word): Word {
  const start = at - /[\p{L}\p{N}]*$/u.exec(text.slice(0, at))![0].length
  return { at: start, word: text.slice(start, at + word.length) + /^[\p{L}\p{N}]*/u.exec(text.slice(at + word.length))![0] }
}

const NUMBERS: Readonly<Record<string, number>> = { 한: 1, 두: 2, 세: 3, 석: 3, 네: 4, 넉: 4, 다섯: 5, 여섯: 6 }
const MONTHS: Readonly<Record<string, number>> = { ...NUMBERS, 열: 10, 열두: 12 }
type Put = string | ((word: string) => string)
const END = '(?=[\\s?!.~]*$)'
const atEnd = (words: string) => new RegExp(`${words}${END}`, 'g')
const LOWER: readonly [RegExp, Put][] = [
  // 끝말: 사투리와 '함 보자 · 확인 좀요 · 보고 싶어요'
  [atEnd('아이가'), '아니야'],
  [/어떻(?:노|나|습니까)/g, '어때'],
  [/(?:어느|어떤)\s?수준(?:이야|이고|이가|인가|인지|이에요)?/g, '어때'],
  [/(?<=[가-힣])이가(?=[\s?!.~]*$|\s\S+이가[\s?!.~]*$)/g, '인가'],
  [atEnd('(?:뭐|머)(?:꼬|고|노|임)'), '뭐야'],
  [atEnd('누(?:고|꼬)'), '누구야'],
  [atEnd('언제고'), '언제야'],
  [atEnd('(?<=[가-힣])노'), '나'],
  [atEnd('(?<=(?:얼마|며칠|명|건|번|분|프로|퍼센트|%|정도|수준|시)(?:쯤|꼴)?)(?:이고|고)'), '야'],
  [
    atEnd(
      '(?:\\s?(?:(?:으로|(?<!대)로|함|좀|한\\s?번|쭉|쫙|싹|같이|나란히|표로|선으로))?\\s?(?:(?<=\\s)보자|(?:보|알)고\\s?싶[가-힣]*|봤으면[가-힣\\s]*|보여\\s?줄\\s?수\\s?있[가-힣]*|(?<![가-힣])봐\\s?(?:봐|줘|주세요)|궁금[가-힣]*|(?:확인|체크|분석|요약|정리)\\s?(?:좀\\s?)?(?:해\\s?(?:줘|주세요|봐)|좀요?)|(?:보여|뽑아|추려|갈라|짚어|띄워|그려|줄\\s?세워)\\s?(?:봐|줘|주세요)))|(?<=(?:날짜?|거|것|면)\\s?)(?:좀\\s?)?찍어\\s?(?:줘|주세요)',
    ),
    ' 알려줘',
  ],
  [/(얼마|며칠|몇\s?(?:명|건|번|분|일|주|달|프로|퍼센트|시|개월|회|방|할|사람|년))(?:쯤|꼴)(?:로|씩)?/g, '$1'],
  [/어느\s?정도(?!\s?기다)/g, '얼마나'],
  [atEnd('(?<=(?:비율|비중|수|건수|매출|내원|환자|추이|금액))이?요'), ''],
  [/^(\d{1,2})\s?(개월|달|주|년)(?:간|치)?(?=\s.*(?:추이|흐름|그래프|변화))/g, '최근 $1$2'],
  [/(?:최근|지난)\s?[2-9]\s?년(?:간|치)?\s?(?=\d{1,2}\s?월(?![가-힣]))/g, '해마다 '],
  [/(오|가|하|보|내|쓰|받으)시나요/g, '$1나요'],
  [/몇\s?방(?![가-힣]{2})/g, '몇 번'],
  [/(?<![가-힣])한\s?방(?:당|에)/g, '한 번당'],
  [/(비율|비중|몫|명수|인원|건수)([이은는가도]?)\s?(?:대충\s?)?얼마(?!나)/g, '$1$2 얼마나'],
  [/(?<![가-힣])담(?:\s?번)?(?=에|\s?(?:예약|방문|내원|번))/g, '다음'],
  [/(?<!(?:최근|지난|요)\s?)반\s?년\s?치/g, '최근 6개월'],
  [/(?<!(?:최근|지난)\s?)(?:일|한|1)\s?(?:년|해)\s?치/g, '최근 12개월'],
  [/몇\s?할|열(?:\s?명\s?중)?에\s?몇(?:\s?명)?/g, '몇 프로'],
  [/현찰/g, '현금'],
  [/(?:계좌|통장)(?:으)?로(?=\s?(?:들어|입금|받은|넣|보낸|낸|온))/g, '계좌이체'],
  [/(?<![가-힣])(?:사람|환자)\s?하나(?=\s)/g, '환자 한 명'],
  [/(?<=(?:달|주|년|월|일)\s?)꺼/g, ' 것'],
  [/(?<![가-힣\d])(한|두|세|네|다섯|여섯|열|열두|\d{1,2})\s?(?:달|개월)\s?치/g, (word) => `최근 ${Number(/\d+/.exec(word)?.[0] ?? MONTHS[word.replace(/\s?(?:달|개월)\s?치/, '')])}개월`],
  [/(?:최근|지난|요)\s?반\s?년(?:간|\s?동안)?/g, '최근 6개월'],
  [/(?:요|지난|최근)\s?며칠(?:간|\s?동안|\s?새)?/g, '최근'],
  [/(?<=(?:최근|지난|요)\s?)(?:한|두|세|석|네|넉|다섯|여섯)(?=\s?(?:달|주(?!\s?사)|개월|해|년))/g, (word) => `${NUMBERS[word]}`],
  [/계신/g, '있는'],
  [/(나이\s?)드신/g, '$1든'],
  [/(받|맞)으(?:시(?=[는던고나지])|신(?![가-힣]))/g, '$1으'], // 아래에서 다시 다듬는다
  [/(받|맞)으(?=[고나지던])/g, '$1'],
  [/(받|맞)으는/g, '$1는'],
  [/(받|맞)으(?![가-힣])/g, '$1은'],
  [/(오|가|보|하|내|쓰|다니)시(?=는|던|고|나(?!요)|지|다가?(?![가-힣])|다가|면)/g, '$1'],
  [/(오|가|하|보|내)셔(?![가-힣])/g, (word) => ({ 오셔: '와', 가셔: '가', 하셔: '해', 보셔: '봐', 내셔: '내' })[word]!],
  // 1월 1일부터 3월 31일까지처럼 끝 날짜를 적었으면 올해로 바꾸지 않고 적은 기간으로 읽는다(spec mediai-chat AC-13903.7)
  [/연초부터(?=\s?\d)/g, '1월 1일부터'],
  [/(?<!\d)(?:올\s?해\s?)?(?:연초|1월\s?1일)부터(?!\s?\d)(?:\s?(?:지금|오늘|어제|현재)까지)?/g, '올해'],
  [/오신(?![가-힣])|오신(?=분|환자)/g, '온'],
  [/가신(?![가-힣])|가신(?=분|환자)/g, '간'],
  [/하신(?![가-힣])|하신(?=분|환자)/g, '한'],
  [/내신(?![가-힣])|내신(?=분|환자)/g, '낸'],
  [/(?<![가-힣])보신(?![가-힣])/g, '본'],
  [/오셨/g, '왔'],
  [/가셨/g, '갔'],
  [/하셨/g, '했'],
  [/보셨/g, '봤'],
  [/내셨/g, '냈'],
  [/(받|맞)으셨/g, '$1았'],
]
/** 높임말을 예사말로 낮춘다(오신 분 → 온 분). 뜻 낱말 표가 두 벌이 되지 않게 글을 먼저 고른다 */
const lowered = (text: string) => LOWER.reduce((now, [words, put]) => (typeof put === 'string' ? now.replace(words, put) : now.replace(words, put)), text)

/** read = 읽은 결과 · left = 못 알아들은 말(text 속 자리). 오타인지 견줘 본다 · startless = 누적의 시작을 되물었다 */
type Plain = { read: StatsRead; text: string; left: Word[]; startless: boolean }
export type StatsKnown = Known & { isAdmin: boolean; why: Why | null }

function readPlain(question: string, known: StatsKnown): Plain {
  const { today } = known
  const typed = lowered(fixTypos(question.normalize('NFKC').replace(/\|/g, ' ')))
  const { text } = dayNamesIn(typed, findDays(hideDayNames(typed), today).text)
  const plain = (read: StatsRead, left: readonly Word[]): Plain => ({ read: read === STARTLESS ? say(WHEN) : read, text, left: left.map((one) => wordAt(text, one)), startless: read === STARTLESS })
  const list = listOf(text, today)
  if (list !== null) return plain(list, [])
  const title = titleOf(text)
  if (title !== null) {
    const masked = text.slice(0, title.at) + '|'.repeat(title.end - title.at) + text.slice(title.end)
    const sifted = sift(masked, known)
    const own = RECIPES[title.id]!
    if ([...sifted.found].every((idea) => ANY.has(idea) || own.some((recipe) => allows(recipe, idea))) && !(title.short && (sifted.left.length > 0 || sifted.hits.some(({ word }) => word !== null)))) {
      const read = answer(text, sifted, title.id, known)
      if (read !== null) return plain(read, sifted.left)
    }
  }
  const sifted = sift(text, known)
  return plain(answer(text, sifted, null, known), sifted.left)
}

const TOGETHER = /(?:이?랑|하고|[와과])$/
/** '나래봄이랑 도담결 원장님 신환': 원장님 이름과 세는 것만 적고 이름씨로 끝난 글 */
const asksDoctors = (text: string, { found, left }: Sifted) =>
  found.has('원장님이름') &&
  ['신환', '재진', '환자', '내원', '매출', '목표', '비급여'].some((idea) => found.has(idea)) &&
  left.every(({ at, word }) => TOGETHER.test(word) || /^\s?[,·&+]/.test(text.slice(at + word.length))) &&
  /(?:신환|재진|초진|환자|내원|매출액?|목표|비급여|수|건수)[\s?!.~]*$/.test(text)

/** 무게(LEAN)가 이만큼이면 못 알아들은 말이 있어도 통계를 묻는 글로 보고 되묻는다 */
const ASKS = 3
/** 이만큼이면 세는 말이나 강한 말이 없어도, 존댓말로 끝나도 통계를 묻는 글이다(수요일은 하루에 몇 명 와요) */
const SURE = 5
/** 모르는 말 하나가 깎는 무게 */
const UNKNOWN = 0.5
/** 뜻 낱말이 아닌 글 꼴의 무게. LEAN과 같은 자료에서 셌다(때를 적은 글은 통계 203 · 메뉴얼 1) */
const SHAPES: readonly [number, RegExp][] = [
  [3, /요즘|요새|근래|최근|지난|저번|이번|올해|작년|다달이|매달|\d\s?월/],
  [3, /평균|보통|대체로|주로|(?<![가-힣])총(?![가-힣])|전체|통틀|합쳐/],
  [2, /[왔갔했됐봤받맞냈썼었았났렸졌](?:어|나|니|는지|을까)/],
  [2, /사람|(?:환자|신환|분)들|우리/],
  [1, /알려\s?(?:줘|주)|보여\s?(?:줘|주)|비교/],
  [-2, /(?:(?<!(?:알려|보여|말해)\s?)(?:줘|주세요)|돼|되나|하나|[^했왔됐]어)요?[\s?.!~]*$/],
  [-3, /어떻게(?!\s?(?:변|바뀌|달라|다르|움직|흘러|돼|되|됐|나뉘))/],
]
const leanOf = (text: string, found: ReadonlySet<string>) => [...found].reduce((sum, idea) => sum + (LEAN.get(idea) ?? 0), 0) + SHAPES.reduce((sum, [weight, shape]) => sum + (shape.test(text) ? weight : 0), 0)

// ── 남은 말 ────────────────────────────────────────────
// 답하기로 정한 뒤 남은 말은 병원 자료에서 찾는다. 이름일 수 없는 말까지 넘기면 '너무'가 이 병원에 없다고 답하게 된다

/** 아는 말에 빈칸 없이 붙은 한 글자(이탈환자의 자 · 손실금액의 액). 뜻을 바꾸는 글자(도수실 · 치료사)는 없어 되묻는다 */
const CRUMB = /^[자액일꼴순제엔분들당량쯤씩만도벌]$/
/** 풀이말의 끝. 아무 글자나 받으면 이름(나가사키)이나 셀 것을 좁히는 말까지 빠진다 */
const ENDING = '(?:는|은|고|나|지|서|면|네|요|게|냐|노|니|데|가|던|도|야|죠|어|다|는데|는지|는가|는게|는거|나요|지요|어요|더라|었어|었나|었지|었는지|니까)?'
/**
 * 어느 통계에 붙어도 셀 것을 바꾸지 않는 꾸밈말과 풀이말.
 * 깎아준 · 돌아간 · 끝나는 · 벗어난 · 쌓인처럼 셀 것을 좁히는 말은 넣지 않는다(전체 숫자가 그 말의 숫자처럼 나온다). 꼭 필요하면 IDLE_AT에 둔다
 */
const IDLE = new RegExp(
  `^(?:${[
    '딱|너무|어디에|뭔가|결국|점점|갈수록|겨우|거의|도대체|대관절|암튼|아무튼|중간중간|나중에라도|편이야?|이래|지난|걱정|알고\\s?싶다|알고싶[가-힣]*|알고파|궁금[가-힣]*',
    '분(?:들)?(?:이|은|께|도|한테)?|쪽|경우|꼴이?(?:야|고|지)?|셈이?(?:야|고|지)?|뭐였(?:어|는지|나|지)|있는지|아닌지|아니야|아냐|아닌가|맞나|맞아|맞지',
    `(?:긁|먹|갚)(?:는|은|고|어|아|나|였|인|여|아준|이는|기는)${ENDING}|(?:쓰|놓|내|하|받|맞|보|사)고감|(?:나가|들어가|잡아먹|밀려[드들]?|몰려[드들]?|들이닥[치쳐]|미어터[지져]|모자라|올리고|내리고|버나|버는|뜸들[여이]|걸어두|올려줘)${ENDING}`,
  ].join('|')})$`,
)
/** 군말이지만 글 앞이나 날짜 뒤, 이름을 잇는 자리에 오면 병원 이름일 수 있는 말(바로 지난달 매출) */
const MAYBE = /^(?:바로|날|수|순|올|이리|가나|오나|다시|처음|또|후|뒤|해|때|반|할|다음)$/
/** 그 통계에서만 뜻을 바꾸지 않는 말. 통계 이름이나 표의 칸에 이미 든 말이다 */
const IDLE_AT: Readonly<Record<ItemId, RegExp>> = {
  ...Object.fromEntries(['c23', 'c28', 'c30', 'c32', 'c33', 'c34', 'c40', 'c47', 'c53a', 'c53b'].map((id) => [id, /^(?:다시|또|처음|후|뒤|담|다음|재|나갈|해|끝나고|발걸음하는|가나|오나|할)$/])),
  ...Object.fromEntries(['c8', 'c25', 'c57', 'c69', 'c70'].map((id) => [id, /^(?:때|없는|저조한|약한|썰렁해|한산해|많이|나오)$/])),
  c5: /^(?:결제|때|남기고)$/,
  c7: /^(?:빠진|준|뛴|는)$/,
  c74: /^(?:반|때)$/,
  c77: /^놓고$/,
  c9: /^(?:깎아준|깎인|할인한)$/,
  c10: /^(?:결제|거랑?)(?:랑|는)?$/,
  c13: /^(?:고액|소수|특정|내주는|\d+)$/,
  c17: /^(?:부담이?|주는|주느라)$/,
  c24: /^(?:적게|배분)$/,
  c39: /^(?:다른|예약한)$/,
  c44: /^(?:같은날|하루에?|김에)$/,
  c50: /^적게$/,
  c53d: /^(?:약|투여|투약|용량|사용량)$/,
  c56: /^(?:진료일|하루당)$/,
  c75: /^(?:밀려드|막판)$/,
  c76: /^(?:한명이?|한사람이?|맡아|받아)$/,
  c80: /^(?:다른|자주)$/,
  c85: /^(?:월말|말일)(?:에)?$/,
  c88: /^(?:한달에?|기록)$/,
  c91: /^(?:대비|주간|찼어)$/,
  c93: /^(?:한달에?|잡혀)$/,
  c98: /^(?:인한|추정)$/,
  c101: /^(?:기록|자료|데이터|틀린|날짜)$/,
}
/** 누구인지 모르는 원장님(이 원장님 · 온 원장님). '신환이 많이 간 원장님'은 아니다 */
const VAGUE_DOCTOR = /(?<![가-힣]|(?:많이|잘|제일|가장|적게|더|덜|주로)\s?)[이그온간]\s원장/
/** 그냥 간 환자 · 접수만 한 환자 · 많이 낸 환자 · 순매출. 간 · 한 · 낸을 군말에서 빼면 '도수 받고 간 환자'가 깨져 글 꼴로 잡는다 */
const HALF = /(?:(?:그냥|접수만\s?하고)\s?(?:나)?간|접수만\s?한|많이\s?낸|(?<![가-힣])나(?:간|가는))\s?(?:환자|신환|사람|분)|(?<![가-힣])순\s?매출/
/** '많지 않아?'의 않아는 되묻는 말끝이고, '예약하지 않아'의 않아는 뜻이 있는 말이다 */
const TAG = /(?:많|적|크|높|낮|늘|줄|좋|비싸|떨어지|오르|바쁘|한가하|길|짧)지\s?$/
/** 날짜를 '|'로 가린 앞글이 비었거나 이름을 잇는 자리 */
const NAME_SPOT = /^[\s|]*$|(?:이?랑|하고|[와과,·&+])[\s|]*$/
/** 풀이말의 끝. 이름(민지 · 바다)과 겹치는 끝은 넣지 않는다 */
const DOING = /^(?!.*(?:광고|재고|사고|보고|신고|경고|최고|중고|창고)$)[가-힣]+(?:는|던|고|(?:하|되|크|작|맞)게|(?:하|가|오|보|되|으)면|[었았했됐왔갔봤졌렸겼쳤]다|는지|인지|할지)$/

/** 답할 때 병원 자료에서 찾을 말만. sure = 남은 말이 모두 이름일 법한가 */
function spareOf(card: ItemId | null, left: readonly Word[], text: string, today: string): { spare: Word[]; sure: boolean } {
  const letter = (one: string | undefined) => one !== undefined && LETTER.test(one)
  const glued = ({ at, word }: Word) => letter(text[at - 1]) || letter(text[at + word.length])
  const mayName = ({ at }: Word) => NAME_SPOT.test(findDays(text.slice(0, at), today).rest)
  const spare = left.filter((one) => {
    const { at, word } = one
    const here = card !== null && (IDLE_AT[card]?.test(word) ?? false)
    if (glued(one)) return !here && !CRUMB.test(word) && !IDLE.test(word)
    if (/^(?:않아|않나|않니|않을까)$/.test(word)) return !TAG.test(text.slice(0, at))
    const idle = here || IDLE.test(word) || /^(?:바로|날|수|순|올|이리)$/.test(word)
    return !idle || (MAYBE.test(word) && mayName(one))
  })
  const isName = (one: Word) => isNameLike(one) && !(glued(one) && one.word.length === 1) && (!DOING.test(one.word) || /[가-힣]{2}하고$/.test(one.word) || mayName(one))
  return { spare, sure: spare.every(isName) }
}

/** 찾은 뜻 → 통계 · 되묻는 글 · null(메뉴얼) */
function answer(text: string, sifted: Sifted, titled: ItemId | null, { today, isAdmin, why }: StatsKnown): StatsRead {
  const { hits, found, compared, days, recent, vague, asking, polite } = sifted
  // '환자들은 보통 며칠 전에 예약해요'처럼 여럿이 어떻게 하는지를 물으면 병원 일이 아니라 통계다
  const hourly = ['매출', '얼마', '얼마나', '씀'].some((idea) => found.has(idea)) // 시간당은 돈을 셀 때만 통계다(예약 시간당 몇 명 받나)
  const firmly = compared.any || hits.some((hit) => hit.strong === true && (hourly || !hit.ideas.includes('시간당'))) || (polite && /주로|대체로/.test(text))
  const crowd = CROWD.test(text) && (hits.some((hit) => hit.strong === 'plain') || (sifted.left.length === 0 && [...found].some((idea) => !FAINT.has(idea) && !FIVE.has(idea))))
  const strong = firmly || crowd
  const left = sifted.left.filter(({ word }) => !((strong || leanOf(text, found) >= ASKS) && SOFT.test(word)) && !(found.has('전망') && /^말(?:에|까지|이면)?$/.test(word)) && !(found.has('까닭') && word === '안') && !(found.has('평소') && word === '날')) // 이달 말에 얼마
  const card = titled ?? cardOf({ ...sifted, left })
  const lean = leanOf(text, found) - left.length * UNKNOWN
  const sure = left.length === 0 && (lean >= SURE || (lean >= ASKS && /주로|대체로|평균/.test(text)))
  /** 메뉴얼을 묻는 꼴이 아닌데 답을 못 고른 글. 통계 말이 넉넉하면 가까운 통계를 보여 되묻는다 */
  const ask = (): StatsRead => {
    const near = lean >= ASKS ? nearOf(found, card) : []
    return near.length === 0 ? null : say(lines(UNCLEAR, near))
  }
  const shaped = !polite && left.length === 0 && (MEASURES.test(text) || PAIRED.test(text) || DONE.test(text))
  // 다섯 숫자만 물은 글은 숫자 묻기의 답 · 되묻는 글이 먼저다(AC-13501.5)
  const other = compared.any || hasCode(sifted) || [...found].some((idea) => !FIVE.has(idea)) || (titled !== null && !['c1', 'c18', 'c19', 'c20'].includes(titled))
  const tail = left.at(-1)
  if (titled === null && lean < ASKS && !found.has('얼마나') && !found.has('얼마') && tail !== undefined && DOES.test(tail.word) && !PAST_WORD.test(tail.word) && /^[\s?!.~]*$/.test(text.slice(tail.at + tail.word.length))) return null
  const heads = ((shaped || (lean >= SURE && left.length === 0)) && ['신환', '재진', '90일초진', '하루평균'].some((idea) => found.has(idea))) || hits.some((hit) => hit.strong === true && hit.ideas.includes('90일초진')) // 신환 몇명 · 한참 만에 온 환자
  if (!other && (why === 'when' || why === 'day' || (why === 'cannot' && !isAdmin) || (why === null && titled === null && !found.has('매출') && !heads))) return null

  // 메뉴얼을 묻는 글(AC-13501.4)
  if (titled === null && HOWTO.test(hideWords(text, hits.filter((hit) => hit.strong === true).map(({ at, end }) => ({ at, word: text.slice(at, end) }))))) return null
  if (titled === null && WHAT_IF.test(text)) return null
  if (titled === null && /인데/.test(text) && !MEASURES.test(text) && !text.includes('?')) return null // 재진 환자인데 보험이 바뀌었어
  const done = DONE.test(text)
  const range = typeof days === 'string' ? null : days
  const past = done || (range !== null && range.to < today)
  if (titled === null && left.some(({ word }) => PAPER.test(word) || (!past && OFFICE.test(word)))) return null
  const manual = ({ word }: Word) => MANUAL.test(word) || PAPER.test(word) || (!past && OFFICE.test(word)) || (/[요까]$/.test(word) && !PAST_WORD.test(word))
  if (left.length > MAX_WORDS || left.some(manual)) return ask()
  if (found.has('얼마') && titled === null && ![...found].some((idea) => MONEY.has(idea)) && !(found.has('급여') && found.has('비급여'))) return ask()
  const ahead = days === 'future' || (range !== null && range.from >= today && !done)
  if (ahead && titled === null && STAFF.some((idea) => found.has(idea))) return null

  // 치료 이름과 간격 · 횟수 · 부위만 적은 글은 어떻게 받아야 하나를, 원장님별 진료 요일은 근무표를 묻는 말이기 쉽다
  if (titled === null && days === null && JUST_GAP.test(text) && found.size === 2 && found.has('치료이름')) return null
  if (titled === null && SCHEDULE.test(text) && !found.has('시간밖') && !found.has('매출') && !found.has('순위') && !found.has('바쁨') && !MEASURING.some((idea) => found.has(idea))) return null
  if (titled === null && HOW_OFTEN.test(text)) return null
  if (titled === null && done && TELLS.test(text) && !compared.any && !MEASURING.some((idea) => found.has(idea))) return found.has('무엇') ? ask() : null

  // 치료 한 번에 얼마인지는 가격이다(도수 한 번에 얼마 내요)
  if (card === 'c5' && titled === null && found.has('치료이름')) return null
  // '뭐'는 순위 · 변화처럼 고를 것이 있을 때만 통계를 묻는 말이다(결제 수단 뭐 돼요)
  if (found.has('무엇') && titled === null && !PICKS.some((idea) => found.has(idea))) return ask()

  const politely = POLITE_END.test(text) && !done
  if (polite && !sure && (!strong || left.length > 0)) return ask()
  // '몇 분이에요'의 분은 사람이 아니면 걸리는 시간이다. 시간을 재는 통계는 머문 시간 하나다
  if (found.has('몇분') && titled === null && (/걸[려리]/.test(text) ? !found.has('머문') : !MINUTES.some((idea) => found.has(idea)))) return null
  if (politely && titled === null && left.length > 0 && !TELLS_ME.test(text) && !MEASURES.test(text)) return ask()
  const asksMoney = found.has('얼마')
  const counts = found.has('건수') || found.has('사람') || found.has('얼마나') || asksMoney
  // 날짜만 있고 세는 말이 없는 글은 모르는 말이나 지난 일 이야기가 없을 때만이다(어제 예약 취소했어요)
  const dated = days !== null && (found.has('매출') || (left.length === 0 && !done))
  const subject = [...found].some((idea) => !FAINT.has(idea))
  const clear = titled !== null || sure || strong || (!politely && PAIRED.test(text) && found.size > 0) || counts || (shaped && !politely && subject) || dated || asksDoctors(text, sifted) || (found.has('매출') && left.length === 0) || (!politely && left.every(isNameLike) && hits.some((hit) => hit.strong === 'plain' && (left.length === 0 || !hit.ideas.includes('원장님별'))))
  if (!clear) return ask()

  if (card === null && titled === null && found.has('목표') && !strong && POLITE_END.test(text)) return null // 올해 신환 목표 몇 명이에요
  if (card === null) {
    const firm = hits.some((hit) => hit.strong === true && !hit.ideas.every((idea) => ANY.has(idea))) || ((dated || asksMoney || strong || (shaped && subject)) && left.length === 0)
    if (!firm || polite || (found.has('목표') && !strong) || [...found].every((idea) => FAINT.has(idea) || (FIVE.has(idea) && idea !== '매출'))) return ask()
  }
  if (typeof days === 'string') return say(PROBLEM[days])
  // 흔한 통계는 다른 것을 물은 글에도 잘 걸린다. 무엇이 제일인지(뭘로 제일 많이 벌어)나 모르는 것의 비율(야간 진료 비율)은 그 통계가 답하지 못한다
  const { spare, sure: named } = spareOf(card, left, text, today)
  const half = ['c1', 'c18', 'c19'].includes(card ?? '') && HALF.test(text) // 그 말만 센 숫자가 없어, 답하면 전체 숫자가 그 말의 숫자처럼 나온다
  const whose = half || VAGUE_DOCTOR.test(text) || (found.has('철') && card !== 'c77' && !(found.has('달마다') && /(?:봄|여름|가을|겨울)(?:철)?부터/.test(text))) // 이 원장님 · 가을 노쇼 · 겨울보다 늘었나: 누구인지 언제인지 모른다
  const beside = titled === null && card !== null && COMMON.includes(card) && ((found.has('현황') && !found.has('매출')) || (TOPMOST.test(text) && !['날마다', '달마다', '주마다'].some((idea) => found.has(idea))) || (found.has('비율') && spare.length > 0))
  if (card === null || beside || whose || !named) {
    if (!MEASURES.test(text) && hits.every((hit) => hit.strong !== true || hit.ideas.includes('원장님별')) && hits.some((hit) => hit.ideas.includes('원장님별')) && days === null) return ask()
    if (spare.length > 0 && [...found].every((idea) => idea === '원장님별' || ANY.has(idea))) return ask()
    const near = nearOf(found, card)
    return near.length === 0 ? null : say(lines(UNCLEAR, near))
  }
  if (isLost(card, sifted)) {
    const { title } = BOARD_ITEMS.find(({ id }) => id === card)!
    return say(lines(UNCLEAR, [title, ...nearOf(found, card).filter((one) => one !== title)].slice(0, NEAR)))
  }
  if (vague) return say(WHEN)
  // 누적의 시작을 지난달로 짐작하지 않는다. 올해 매출처럼 기간이 정해진 통계는 그대로다.
  // 견주는 말(작년보다 · 지난달보다)이나 달마다가 있으면 그 말이 정한 기간으로 답한다(spec mediai-chat AC-13903.6)
  const ruled = compared.cmp === 'yoy' || compared.than !== null || found.has('달마다')
  if (days === null && found.has('누적') && !ruled && BOARD_ITEMS.find(({ id }) => id === card)!.period === 'view') return STARTLESS
  if (asking.length === 0) return say(WHICH)
  if (asking.length > MAX_HOSPITALS) return say(TOO_MANY)

  // 보는 기간을 고를 수 있는 통계를 달마다 · 주마다 물으면 그만큼 길게 본다
  const long = days === null && ['c2', 'c18', 'c19', 'c20'].includes(card) ? (found.has('달마다') ? '최근 12달' : found.has('주마다') ? '최근 90일' : null) : null
  const span = long === null ? { days, recent } : (findDays(long, today) as { days: DateRange; recent: Recent })
  return { kind: 'stats', hospitals: asking, card, days: span.days, recent: span.recent, cmp: compared.cmp, than: compared.than, words: wordsOf(card, hits, spare), daily: found.has('날마다'), heard: [] } satisfies StatsAsk
}

/** 토씨를 뗀 말(나래봄은 → 나래봄). '은' · '을' · '이' · '가'는 이름의 끝 글자일 수 있어(김가은) 네 글자부터 뗀다 */
const bare = (word: string) => word.replace(/(?:(?<=[가-힣\w]{2})(?:에서는?|에는|에|이랑|하고|는|를)|(?<=[가-힣]{3}|[A-Za-z\d]{2})(?<!엑스레|같)[은을이가])$/, '')

/** 병원 자료와 맞출 말. 적은 차례대로, 같은 말은 한 번 */
function wordsOf(card: ItemId, hits: readonly Hit[], left: readonly Word[]): string[] {
  const both = card === 'c3' && ['급여', '비급여'].every((idea) => hits.some(({ ideas }) => ideas.includes(idea)))
  const several = new Set(hits.flatMap(({ ideas, word }) => (ideas.includes('치료이름') ? [word] : []))).size > 1
  const kept = hits.filter(({ ideas, word }) => {
    if (word === null) return false
    if (ideas.includes('원장님이름')) return true
    if (ideas.includes('한때')) return false
    if (ideas.includes('치료이름')) return !WITHIN[card]?.test(word) && !(several && ['c49', 'c83', 'c94'].includes(card))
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

/**
 * 그대로 읽고, 통계를 못 골랐거나 모르는 말이 남으면 오타를 고쳐 다시 읽어 본다. 고쳐 읽어 나아질 때만 쓴다(AC-13501.9).
 * 정해 둔 글 가운데는 누적의 시작을 되묻는 글만 쓴다: 그대로는 못 읽고 고쳐 읽어 남은 말 없이 닿았을 때다(spec mediai-chat AC-13903.5)
 */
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
    if (now !== first && first.read === null && now.startless && now.left.length === 0) return now.read
    const next = now.left.length === 0 ? null : mend(now.text, now.left, names, LEXICON)
    if (next === null) break
    heard.push(...next.heard)
    now = readPlain(next.text, known)
  }
  return best?.read ?? first.read
}
