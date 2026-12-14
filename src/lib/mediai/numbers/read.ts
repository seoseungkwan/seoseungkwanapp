import { particle } from '@/lib/contacts/korean'
import { findDays, hideAll, type DayProblem } from './days'
import type { AskHospital, Heard, Metric, NumberAsk, Why } from './types'
import { fromKeys, mend, namesOf, type Word } from './typos'

// 질문이 병원 숫자를 묻는 글인지 읽는다(spec mediai-numbers REQ-13401, design.md 3절). 순수 함수이고 AI를 부르지 않는다.
// 날짜 · 무엇 · 묻는 말을 차례로 '|'로 가리고, 남은 낱말이 군말도 병원 이름도 아니면 못 알아들은 말이다.
// 못 알아들은 말이 하나라도 있으면 숫자를 말하지 않는다. null = 숫자 질문이 아님(메뉴얼 질문일 수 있어 AI 컴퓨터로 간다)
// 내보낸 낱말 표와 병원 찾기는 통계 묻기(components/mediai/stats/read.ts)도 쓴다

const MAX_HOSPITALS = 10
/** admin_rows가 한 번에 받는 병원 수 */
const MAX_EVERY = 30

export const WHEN = '언제인지 함께 적어 다시 물어봐 주세요. 예: 12월 3일 환자 몇 명 왔어?'
export const WHICH = '어느 병원인지 함께 적어 다시 물어봐 주세요.'
export const PROBLEM: Record<DayProblem, string> = {
  bad: '그런 날짜는 없어요. 날짜를 확인해 다시 물어봐 주세요.',
  future: '아직 오지 않은 날이에요. 지난 날짜로 다시 물어봐 주세요.',
  long: '한 번에 1년까지 물어볼 수 있어요.',
  many: '한 번에 하루나 한 기간만 물어봐 주세요.',
}
/** 영어는 끝 글자 이름의 받침을 본다(MRI는 · URL은) */
const about = (word: string) => particle(word.replace(/[a-z]$/i, (letter) => (/[lmnr]/i.test(letter) ? '엘' : '이')), '은/는')
const cannot = (word: string) => `‘${word}’${about(word)} 아직 답하지 못해요. 지금은 내원 · 신환 · 90일초진 · 재진 · 매출만 답해요. 나머지는 통계 탭에서 봐 주세요.`
const say = (text: string, why: Why): NumberAsk => ({ kind: 'say', text, why })

// ── 흔한 오타 ──────────────────────────────────────────

/** ㅔ/ㅐ와 받침이 틀린 흔한 꼴만. 병원 이름(케어재활) · 다른 말(어제진료) 속의 같은 글자는 두고 바꾼다 */
const TYPOS: [RegExp, string][] = [
  [/[몆몃멷]/g, '몇'],
  [/(?<=[어그])재(?!활|료|고|발|검)/g, '제'],
  [/(?<=그저|어저)깨/g, '께'],
  [/메출|매츌/g, '매출'],
  [/(?<![어그])제진(?!료|단|찰)/g, '재진'],
  [/네원(?!장)/g, '내원'],
  [/주[새셰]요/g, '주세요'],
  [/(?<=[세해돼예에래])용(?![가-힣])/g, '요'],
  [/왔다\s?갔/g, '왔'],
  [/(?<=[어에예나네세데죠까줘가])여(?![가-힣])/g, '요'],
]
/** 받침 ㅅ → ㅆ: 왓어 · 얼마엿지 · 봣나요(한글 차례에서 바로 다음 글자) */
const PAST_TYPO = /[왓엿엇앗햇봣됏됫셧](?=[어나지던는습냐니음노대더네을])/g
export const fixTypos = (question: string) =>
  TYPOS.reduce((text, [wrong, right]) => text.replace(wrong, right), question)
    .replace(PAST_TYPO, (letter) => String.fromCharCode(letter.charCodeAt(0) + 1))
    .replace(/됬/g, '됐')

// ── 무엇 · 묻는 말 ─────────────────────────────────────

const PEOPLE = '환자(?:분들?|들|\\s분들?(?=[\\s이은]))?'
const what = (words: string) => new RegExp(`(?:${words})(?:\\s?${PEOPLE})?`, 'g')
/** 긴 말부터. 뒤에 붙은 '환자'는 그 말의 일부다(신환 환자) */
const WHATS: [Metric[], RegExp][] = [
  [['first90'], what('90\\s?일\\s?초진')],
  [['new'], what('(?:신규|새|(?:새로|처음)\\s?온)\\s?환자|신환|신규(?=\\s?몇)')],
  [['new', 'first90'], what('초진')],
  [['returning'], what('재진')],
  [['revenue'], /총?\s?매출액?|총\s?진료비|수입|벌었/g],
  [['visits'], new RegExp(`(?:(?:내원|방문|접수|진료)\\s?)?${PEOPLE}|(?:내원|방문)(?:객|자(?!료|동|리))|(?:내원|방문|접수)(?!\\s?(?:했|하셨|한|하신|됐|된))`, 'g')],
]
const ORDER: Metric[] = ['visits', 'new', 'first90', 'returning', 'revenue']
/** '내원했어' · '진료 본'은 무엇이 아니라 움직임 말이다 */
const CAME = /(?:내원|방문|접수|진료)\s?(?:했|하셨|한|하신|됐|된|봤|본|받은|받았)|진료(?=\s?몇\s?명)/g

/** '환자 중에 신환'은 신환을 묻는 말이다 */
const AMONG = /(?:(?:내원|방문|접수)\s?)?환자\s?(?:들\s?)?중(?:에서?)?(?=\s?(?:신환|신규|초진|재진|90))/g

const BECOMES = '(?:돼|되|됐|됩)(?:나요?|어요?|니까|니|는지요?|지요?|죠|요)?'
export const HOW_MANY = new RegExp(`몇\\s?(?:명|건|사람)(?:\\s?(?:이나|정도)?\\s?${BECOMES}|\\s?옴(?![가-힣]))?|몇\\s?분(?=\\s?(?:이나\\s?)?(?:오|왔|내원|방문|다녀))|몇(?=이(?:야|에요|나|었))`, 'g')
/** 사람 · 건이 아닌 것을 센 말. 지난 일을 물을 때만 세어 달라는 말이고(약 몇 번 먹어요), 답하지는 못한다 */
const OTHER_COUNT = /몇\s?(?:번|회|개|장|대|통|차례)/g
/** '환자 수'의 수. 수납 · 수술 · 수액은 아니다 */
export const NUMBER_OF = /(?<=환자[분들]{0,2}|신환|초진|재진|내원[자객]?|방문[자객]?|접수|사람|손님|인원)\s?(?:인원|건|명)?\s?수(?=$|[\s|?!.,~]|[는가를도만랑]|몇|하고|이랑|알려|좀|얼마)/g
export const HOW_MUCH = new RegExp(`얼만(?:지|가|데)요?|어느\\s?정도|얼마(?:나|정도)?(?:\\s?${BECOMES})?`, 'g')
const HOW_GOES = new RegExp(`(?<=(?:매출액?|진료비|[자환진원]\\s?수)[는은가이]?\\s?)어떻게\\s?${BECOMES}`, 'g')
const GIVE = '(?:줘\\s?봐요?|줘요?|주세요|주라|주실래요?|줄래요?|주시겠어요|주십시오)'
export const TELL = new RegExp(
  `(?:알려|말해|말씀해|보여|가르쳐|찾아|뽑아|(?:확인|조회|체크|검색|계산)\\s?(?:좀\\s?)?해)\\s?(?:좀\\s?)?(?:${GIVE}|(?:줄|주실)\\s?수\\s?있(?:어|나|을까)요?|달라고?|봐\\s?줘|봐)` +
    '|알\\s?수\\s?있(?:을까|나|어)요?|(?:알|보|확인하)고\\s?싶(?:어|은데|습니다)요?|(?<![가-힣])(?:봐\\s?줄래요?|볼래요?|보자)(?![가-힣])|부탁(?:해|드려|드립니다|합니다)?요?(?![가-힣])|궁금(?:해|합니다|한데)?요?(?![가-힣])',
  'g',
)
const AVERAGE = /(?:(?:하루|1일|일)\s?)?평균/g

// ── 군말 ──────────────────────────────────────────────

export const JOSA = '(?:에서는|에서|에는|에도|에만|에|으로|이랑|이나|하고|은|는|이|가|을|를|의|도|랑|와|과|로|만|씩)'
const END = '(?:었|던)?(?:습니까|습니다|을까요?|는지요?|는가요?|는데요?|나요?|네요?|어요?|지요?|죠|니|냐|노|다|고|음|더라|던가요?|대요?)?'
/** 받침이 ㅆ인 글자(했 · 왔 · 었). 있 · 겠은 지난 일이 아니다 */
const PAST = `[${Array.from({ length: 399 }, (_, i) => String.fromCharCode(0xac00 + i * 28 + 20)).join('').replace(/[있겠]/g, '')}]`
/** '했어' · '맞았나요'로 끝난 낱말 */
export const PAST_WORD = new RegExp(`${PAST}${END}$`)
/** 지난 일을 묻는 글. '왔던' · '왔는데'처럼 이어지는 말은 아니다 */
export const DONE = new RegExp(`${PAST}(?:습니까|을까요?|는지요?|나요?|네요?|어요?|지요?|죠|니|냐|노|음|대요?)(?![가-힣])`)
const DID = `(?:많이)?(?:(?:들어|나|찾아)?왔|오셨|다녀갔|다녀가셨|있었|했|하셨|됐|되었|봤|보셨|받았|찍었|찍혔|많았|어땠)${END}|많이|많아요?|어때요?`
const IS = `(?:이었|였|이였|이)?(?:에요|예요|야|고|임|음|습니까|을까요?|나요?|어요?|지요?|죠|니|냐|노|는지요?|더라|던가요?)|인지요?|인가요?|인데요?|일까요?|입니까|임|(?:온|오신|나온|본)?(?:거(?:야|예요|에요|지요?|죠)|건(?:가|지)요?)`
// 한 글자 말은 토씨를 붙여 보지 않는다('온도' · '한의' · '내과'가 빠져나가지 않게)
const ALONE =
  `온|오신|본|보신|받은|다녀간|다녀가신|들어온|나온|던|총|다|거|같이|함께|(?:둘|셋|넷)\\s?다|둘|셋|나눠서|따로따로|(?:합|더)하면|합치면|(?:좀|쫌)요?|각각(?:의|은)?|각기|따로|(?:확인|조회|체크|검색|요청)(?:좀|요)?|${GIVE}|정도|쯤|대략|혹시|그럼|그러면|근데|그런데|그리고|안녕하세요|저기요?|다해서|합쳐서|그냥|정확히|봐줘요?`
const NOUN = '하루|전체|전부|모두|합계|총합|사람들?|손님들?|인원|우리|저희|병원|의원|지금|현재'
export const NOISE = new RegExp(`^(?:${ALONE}|(?:${NOUN})${JOSA}?|${DID}|${IS})$`)
/** 날짜 · 무엇 · 묻는 말 바로 뒤에 붙은 말 */
export const TAIL = new RegExp(`^(?:날(?:에|은)?|${JOSA}?요?|에(?:${ALONE})|${JOSA}?(?:정도|쯤)?(?:${DID}|${IS})?)$`)
const VERB = new RegExp(`^${JOSA}?(?:정도|쯤)?(?:${DID}|${IS})$`)
export const OURS = /(?:우리|저희|내)\s?(?:병원|의원)|본원/g
/** '하이튼튼이랑 우리 병원' · '우리 병원하고 양산'. 이름과 이어 물은 우리 병원은 함께 센다 */
export const OURS_TOO = /(?:이랑|랑|하고|와|과|및|[,·&+])\s?(?:(?:우리|저희|내)\s?(?:병원|의원)|본원)|(?:(?:우리|저희|내)\s?(?:병원|의원)|본원)(?:은|는|이)?(?:이랑|랑|하고|와|과|\s?및|\s?[,·&+])/
/** 병원마다 · 모두를 묻는 말. 관리자면 승인된 병원 모두, 원장이면 못 알아들은 말이다(자기 병원 숫자로 답하지 않는다) */
export const EVERY = /(?:(?:전체|모든|(?<![가-힣])각)\s?|(?<![가-힣])전\s)(?:병원|의원)|(?:병원|의원)\s?(?:별|마다)/g
/** 세는 말로 끝난 말(초음파 건수) */
const COUNTED = /[건명횟]수[는은가이를을]?$/
/** 무엇과 함께면 숫자를 묻는 말(시간대별 내원 · 재진율) */
const STATISTIC = /(?:별(?:로)?|율|률|비율|비중|평균|추이|추세|통계|순위|증감|비교|대비|그래프)$/
/** 메뉴얼을 묻는 말. 못 알아들은 말에 이것이 있으면 숫자 질문으로 보지 않는다 */
export const MANUAL = /까지|어떻|어떡|어디|언제|누가|누구|왜|방법|규정|기준|제한|받(?!았|은)|돼|되(?!었)|될|해야|면$|가능|필요|마감|몇|[있없](?![었는던])|비용|순서|목표/
/** 지난 일이면 세어 달라는 말이고(어제 예약 몇 건), 아니면 메뉴얼을 묻는 말이다 */
const OFFICE = /예약|취소|서류|당직|근무|직원/

// ── 병원 이름 ──────────────────────────────────────────

const inside = ({ at }: Word, span: Span) => span.at <= at && at < span.end

export const FIELD = /(?:정형|신경|성형|흉부)?외과|(?:마취)?통증의학과|재활의학과|가정의학과|영상의학과|신경과|내과|소아과|산부인과|피부과|비뇨의학과|안과|이비인후과|치과|한방병원|한의원/g
const GENERIC = /병원|의원|클리닉/g
/** 진료 말. 이름에 들어 있어도 그것만으로는 병원을 가리키지 않는다(척추 환자) */
const CARE = /척추|관절|통증|재활|도수|무릎|어깨|허리|디스크|신경|정형|성형|흉부|소아|여성|체형|성장|교정|비만|수술|검진|한방|마취|가정|영상|의학/g
const ENDING = new RegExp(`${JOSA}$`)
const compact = (name: string) => name.replace(/\s/g, '')
const fieldsOf = (word: string): string[] => compact(word).match(FIELD) ?? []
const isField = (word: string) => word.replace(FIELD, '') === ''
/** 토씨를 뗀 말. '내과'의 '과'는 토씨가 아니다 */
const bareOf = (word: string) => (isField(word) ? word : word.replace(ENDING, ''))
/** 낱말이 이름 속 두 글자 이상 말로만 이어졌나(물금바른) */
const covers = (name: string, word: string): boolean =>
  name.includes(word) || Array.from(word).some((_, i) => i >= 2 && word.length - i >= 2 && name.includes(word.slice(0, i)) && covers(name, word.slice(i)))

/** 낱말이 이 병원 이름의 한 부분인가. 진료과와 병원 · 의원만으로는 아니고, 적은 진료과는 이름에도 있어야 한다 */
export function fits({ name }: AskHospital, word: string): boolean {
  const own = compact(name)
  const core = own.replace(FIELD, '|').replace(GENERIC, '|')
  return [word, bareOf(word)].map(compact).some((form) => {
    const plain = form.replace(FIELD, '').replace(GENERIC, '').replace(/(?<=..)점$/, '')
    const proper = plain.replace(CARE, '')
    if (proper === '' || fieldsOf(form).some((field) => !own.includes(field))) return false
    // 붙여 적은 진료 말(참좋은재활)은 이름에도 있어야 한다
    return proper.length >= 2 ? covers(own, plain) && covers(core, proper) : own.startsWith(form) && form !== proper
  })
}

export type Span = { hospital: AskHospital; at: number; end: number }
/** 등록된 이름을 통째로 적은 자리(빈칸은 달라도 된다). 다른 이름 속에 든 이름은 긴 쪽만 */
export function wholeNames(hospitals: readonly AskHospital[], text: string): Span[] {
  const spans = hospitals.flatMap((hospital): Span[] => {
    const letters = Array.from(compact(hospital.name.normalize('NFKC')), (letter) => letter.replace(/[\\^$.*+?()[\]{}|/]/, '\\$&'))
    const m = new RegExp(`(?<![\\p{L}\\p{N}])${letters.join('\\s*')}(?=${JOSA}?(?![\\p{L}\\p{N}]))`, 'u').exec(text)
    return m === null || letters.length === 0 ? [] : [{ hospital, at: m.index, end: m.index + m[0].length }]
  })
  return spans.filter(({ at, end }) => !spans.some((one) => one.at <= at && end <= one.end && one.end - one.at > end - at))
}

/** 낱말이 가장 많이 든 병원들. 진료과는 이름이 맞은 병원 가운데서만 가른다(물금 내과) */
function namedIn(hospitals: readonly AskHospital[], words: readonly Word[], wholes: readonly Span[]): AskHospital[] {
  const scores = hospitals.map((hospital) => {
    const names = words.filter(({ word }) => fits(hospital, word)).length
    return names === 0 ? 0 : names * 10 + words.filter(({ word }) => fieldsOf(hospital.name).includes(bareOf(word))).length
  })
  const best = Math.max(0, ...scores)
  if (best === 0) return wholes.map(({ hospital }) => hospital)
  // 통째로 적은 다른 병원 이름만으로 맞은 병원은 뺀다
  const outside = words.filter((one) => !wholes.some((span) => inside(one, span)))
  return hospitals.filter((hospital, i) => scores[i] === best && (wholes.some((span) => span.hospital === hospital) || wholes.length === 0 || outside.some(({ word }) => fits(hospital, word))))
}

/** 병원을 묻는 말들: unknown = 못 알아들은 말, every = '각 병원' 같은 말의 자리, together = 이름에 우리 병원을 이어 물음 */
type Naming = { rest: string; unknown: readonly Word[]; every: readonly Word[]; together: boolean }

/** 물은 병원들과, 병원 이름도 아닌 남은 말. all = 물을 수 있는 병원 모두 */
export function clinicsIn(hospitals: readonly AskHospital[], { rest, unknown, every, together }: Naming): { asking: AskHospital[]; named: AskHospital[]; all: boolean; left: Word[] } {
  const wholes = wholeNames(hospitals, rest)
  const found = namedIn(hospitals, unknown, wholes)
  const named = found.length > 0 && together ? hospitals.filter((one) => one.mine || found.includes(one)) : found
  // 원장(id null)은 자기 병원만 본다. 이름을 함께 적었으면 어느 병원을 묻는지 모른다
  const all = every.length > 0 && named.length === 0 && hospitals.some(({ id }) => id !== null)
  const words = [...(all ? [] : every), ...unknown].sort((a, b) => a.at - b.at)
  const asking = all ? [...hospitals] : named.length > 0 ? named : hospitals.filter(({ mine }) => mine)
  const left = words.filter((one) => {
    const { word } = one
    if (named.some((hospital) => fits(hospital, word)) || wholes.some((span) => inside(one, span))) return false
    // 이름에 그 진료과 하나만 있는 병원이면 군말이다. 여러 과가 있는 병원의 '내과 환자'는 아니다
    return !(asking.length > 0 && asking.every(({ name }) => fieldsOf(name).join() === bareOf(word)))
  })
  return { asking, named, all, left }
}

// ── 인사 ──────────────────────────────────────────────

const JAMO_HELLO = '(?:(?:ㅎㅇ|\\u1112\\u110B)+)'
const HELLO = `(?:안[녕뇽냥](?:하(?:세|셔|십|시)[가-힣]{1,3})?|하이(?:요|용|염)?|헬로우?|hello|hi|방가(?:방가)?|반가워요?|반갑습니다|${JAMO_HELLO})`
const HELLO_FIRST = new RegExp(`^\\s*(${HELLO})(?:(?<=하(?:세요|십니까))|(?![\\p{L}\\p{N}]))[\\s~!.,?^]*`, 'iu')
const HELLO_ONLY = new RegExp(`^\\s*${HELLO}(?:[\\s~!.,?^ㅎㅋ]+(?:${HELLO})?)*$`, 'iu')

/** 인사만 적은 글(AC-13501.8) */
export const isHello = (question: string) => HELLO_ONLY.test(question)
/** 질문 앞의 인사를 뗀 글. 병원 이름에 든 말(하이튼튼의 '하이')이면 이름으로 보고 둔다 */
export function skipHello(question: string, hospitals: readonly AskHospital[]): string {
  const m = HELLO_FIRST.exec(question)
  const rest = m === null ? '' : question.slice(m[0].length)
  return m === null || rest === '' || hospitals.some((one) => fits(one, m[1]!)) ? question : rest
}

// ── 읽기 ──────────────────────────────────────────────

export type Known = { today: string; hospitals: readonly AskHospital[] }

const MENDS = 3

/** 그대로 읽고, 못 알아들은 말이 있으면 오타를 고쳐 다시 읽어 본다. 고쳐 읽어 숫자를 답할 수 있을 때만 쓴다(AC-13401.10) */
export function readNumbers(asked: string, known: Known): NumberAsk | null {
  const question = skipHello(asked, known.hospitals)
  const first = readPlain(question, known)
  if (!first.lost) return first.read
  const names = namesOf(known.hospitals)
  const typed = /[가-힣]/.test(question) ? null : fromKeys(question.trim())
  let now = typed === null ? first : readPlain(typed, known)
  const heard: Heard[] = []
  for (let i = 0; i <= MENDS; i++) {
    if (now.read?.kind === 'ask' && now !== first) return { ...now.read, heard: typed === null ? heard : [{ from: '', to: now.text }] }
    const next = mend(now.text, now.left, names)
    if (next === null) break
    heard.push(...next.heard)
    now = readPlain(next.text, known)
  }
  return first.read
}

/** read = 읽은 결과 · left = 못 알아들은 말(text 속 자리) · lost = 통계나 메뉴얼로 넘길 글이거나 못 한다는 글 */
type Plain = { read: NumberAsk | null; text: string; left: Word[]; lost: boolean }

function readPlain(question: string, { today, hospitals }: Known): Plain {
  const { days, text, rest: dayless } = findDays(fixTypos(question.normalize('NFKC').replace(/\|/g, ' ')), today)
  let rest = dayless
  const take = (words: RegExp) => {
    const before = rest
    rest = hideAll(rest, words)
    return rest !== before
  }

  const everyWords = Array.from(rest.matchAll(EVERY), (m): Word => ({ at: m.index, word: m[0] }))
  take(EVERY)
  const unknown: Word[] = []
  const together = OURS_TOO.test(rest)
  const ours = take(OURS)
  const goes = take(HOW_GOES)
  const tells = take(TELL)
  take(AMONG)
  const number = take(NUMBER_OF)
  const asked = new Set(WHATS.flatMap(([metrics, words]) => (take(words) ? metrics : [])))
  const came = take(CAME) || /왔|오셨|다녀갔|다녀가[셨신]/.test(text)
  const many = take(HOW_MANY)
  const count = number || many || /얼마나\s?(?:많이\s?)?(?:왔|오셨|내원|방문)/.test(text)
  const done = DONE.test(text)
  const others = done ? Array.from(rest.matchAll(OTHER_COUNT), (m) => ({ at: m.index, word: m[0] })) : []
  unknown.push(...others)
  if (done) take(OTHER_COUNT)
  const much = take(HOW_MUCH)
  const explicit = asked.size > 0
  const revenue = asked.has('revenue')
  if (!explicit && many) asked.add('visits')
  const metrics = ORDER.filter((metric) => asked.has(metric))
  // 기간 답에 하루 평균이 있는 것은 내원과 매출뿐이다. '환자 평균 매출'은 한 명에 얼마인지를 묻는 말이다
  if (metrics.every((metric) => metric === 'visits' || metric === 'revenue')) take(metrics.length === 1 ? AVERAGE : /(?:하루|1일|일)\s?평균/g)

  let verb = came
  for (const { index: at, 0: word } of rest.matchAll(/[\p{L}\p{N}%]+/gu)) {
    const attached = rest[at - 1] === '|'
    verb ||= VERB.test(word)
    if (/^[ᄀ-ᇿ㄰-㆏]+$/.test(word) || NOISE.test(word) || (attached && TAIL.test(word))) continue
    unknown.push(attached && /^에../.test(word) ? { at: at + 1, word: word.slice(1) } : { at, word })
  }
  const { asking, named, all, left } = clinicsIn(hospitals, { rest, unknown, every: everyWords, together })

  // '오늘 초진 얼마예요'는 진료비를 묻는 말이다
  const answer = (read: NumberAsk | null, lost = read === null): Plain => ({ read, text, left, lost })
  if (explicit && much && !revenue && !count) return answer(null)
  if (left.length > 0) {
    const past = done || (days !== null && typeof days !== 'string' && days.to < today)
    // 정해 둔 말이거나, 지금 하는 일을 묻는 끝말(들어가요)이면 메뉴얼을 묻는 글이다
    const manual = ({ word }: Word) => MANUAL.test(word) || (!past && OFFICE.test(word)) || (/[요까]$/.test(word) && !PAST_WORD.test(word))
    const counts = count || others.length > 0 || revenue || left.some(({ word }) => COUNTED.test(word)) || (explicit && (everyWords.length > 0 || left.some(({ word }) => STATISTIC.test(word))))
    const nouns = left.filter(({ word }) => !PAST_WORD.test(word))
    const shown = nouns.length > 0 ? nouns : left
    return answer(days !== null && counts && shown.length <= 3 && !left.some((one) => !others.includes(one) && manual(one)) ? say(cannot(shown.map((one) => shownOf(one, text)).join(' ')), 'cannot') : null, true)
  }
  if (metrics.length === 0 && (days === null || (named.length === 0 && !ours))) return answer(null)
  // '어제 온 환자 재진이에요?'는 세어 달라는 말이 아니다
  if (verb && !(count || much || goes || tells || revenue || /많|어땠|어때/.test(text))) return answer(null)
  if (days === null) return answer(revenue || (count && (named.length > 0 || /[왔갔였었했봤됐셨았혔]/.test(text))) ? say(WHEN, 'when') : null)
  if (typeof days === 'string') return answer(say(PROBLEM[days], 'day'))
  if (asking.length === 0 || asking.length > (all ? MAX_EVERY : MAX_HOSPITALS)) return answer(say(WHICH, 'which'))
  return answer({ kind: 'ask', hospitals: asking, range: days, metrics: metrics.length > 0 ? metrics : ['visits', 'revenue'], ...(all ? { every: true as const } : {}) })
}

/** 짚어 줄 말. 토씨를 떼고, 한 글자면 붙어 있던 말까지(신환'율') */
function shownOf({ at, word }: Word, text: string): string {
  const bare = word.replace(/(?:에서는?|에는?|이랑|하고|(?<![받맞])은|는|을|를)$/, '')
  if (word.length > 1) return bare.length > 1 ? bare : word
  const chunk = `${/[\p{L}\p{N}]*$/u.exec(text.slice(0, at))![0]}${/^[\p{L}\p{N}]*/u.exec(text.slice(at))![0]}`
  return chunk.length <= 8 ? chunk : word
}
