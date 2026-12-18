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
/** 숫자 말 목록. 긴 말부터. 뒤에 붙은 '환자'는 그 말의 일부다(신환 환자). 대화 잇기(mediai-chat)도 쓴다 */
export const WHATS: [Metric[], RegExp][] = [
  [['first90'], what('90\\s?일\\s?초진')],
  [['new'], what('(?:신규|새|(?:새로|처음)\\s?온)\\s?환자|신환|신규(?=\\s?몇)')],
  [['new', 'first90'], what('초진')],
  [['returning'], what('재진')],
  [['revenue'], /총?\s?매출액?|총\s?진료비|수입|벌었/g],
  [['visits'], new RegExp(`(?:(?:내원|방문|접수|진료)\\s?)?${PEOPLE}|(?:내원|방문)(?:객|자(?!료|동|리))|(?:내원|방문|접수)(?!\\s?(?:했|하셨|한|하신|됐|된))`, 'g')],
  // '어제 사람 많았어' · '손님 많았나'는 내원을 묻는 말이다(spec mediai-chat AC-13903.1). 그 밖의 사람 · 손님은 군말이다
  [['visits'], /(?:사람|손님)들?(?:이|은|도)?(?=\s?많았)/g],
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
/** 무엇을 했는지 말하지 않는 지난 일 낱말(받았던 · 많이 왔나요). '수술했던'은 모르는 말이다 */
export const DID_WORD = new RegExp(
  `^(?:많이|잘|안|못|더|덜|다시|또|주로|보통|제일|가장)?(?:(?:들어|나|찾아|돌아|다녀)?[왔갔]|(?:다녀)?가셨|오셨|다녔|(?:시행|처방|치료|진료|수납|결제|예약|취소|접수|내원|방문|발생|증가|감소|변)?(?:했|하셨|됐|되었)|봤|보셨|받았|받으셨|맞았|맞으셨|찍었|찍혔|많았|적었|높았|낮았|좋았|나빴|심했|컸|작았|있었|없었|이?었|이?였|벌었|썼|쓰였|냈|내셨|놨|놓았|넣었|들었|걸렸|잡았|잡혔|줄었|늘었|늘어났|줄어들었|올랐|내렸|떨어졌|남았|빠졌|생겼|바뀌었|바꿨|달라졌|많아졌|적어졌|보냈|옮겼|끊겼|끊었|그만뒀|어땠|그랬|이랬)${END}$`,
)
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

// ── 이름일 수 있는 군말 ─────────────────────────────────
// 의원 이름은 흔한 말로 짓는다(하나 · 본 · 온 · 좋은 · 주사랑). 군말이나 토씨로 버리면 물은 병원이 아닌 자기 병원의 숫자를 답하게 된다.
// 병원 · 의원 앞에 오거나, 글 맨 앞에 홀로 놓이거나, 뒤에 꾸밀 말이 없는 군말은 이름으로 보고 못 알아들은 말로 남긴다(AC-13401.5)

const starts = (words: string) => new RegExp(`^(?:${words})`)
const only = (words: string) => new RegExp(`^(?:${words})$`)
const [DOCTOR, WEEKDAY, HOUR] = ['원장(?!(?:선생)?님?\\s?(?:별|마다))', '요일(?!\\s?별)', '시간(?!\\s?대?\\s?별)']
const BY_DOCTOR = starts(DOCTOR)
const WHENEVER = `${WEEKDAY}|${HOUR}|날|달|때`

const CLINIC = new RegExp(`^(.*?)((?:${FIELD.source}|${GENERIC.source})+점?)(?:${JOSA})?$`)
/** 병원 앞에 와도 이름이 아닌 말 */
const NOT_NAME = only('우리|저희|내|각|모든|전체|전|다른|딴|타|비슷한|어느|어떤|무슨|같은|여러|이|그|저|주변|근처|옆|총|지금|현재|혹시|그럼|전부|합계')
/** 글 맨 앞에 흔히 오는 군말. 뒤의 말도 맨 앞에 놓인 것으로 본다(그럼 본 매출) */
const LEAD_IN = only('(?:그|이|저|총|지금|현재|요즘|최근|혹시|그럼|그러면|근데|그런데|그리고|안녕하세요|저기요?|우리|저희|좀|그냥|대략)(?:은|는|의|요)?')
/** 글 맨 앞에 와도 이름이 아닌 다른 군말 */
const OPENER = only(
  `(?:전체|전부|합계|총합|요새|그동안|여태|지금까지|보통|주로|대체로|많이|쫌|병원|의원|수치|숫자|데이터|기준|내역|표|차트|정리|분석|결과|상황|각|각각|각기|따로|따로따로|나눠서|금액|돈|같은|탭|이런|저런|그런|어떤지|몇몇|별도|진료|총액|누적|누계|분포|이렇게|그렇게|전체적|사람들?|손님들?|인원|우리꺼|더|잘|정확히|(?:합|더)하면|합치면|다해서|합쳐서|확인|조회|체크|검색|요청|정도|쯤|요즘|지금|우리|저희)(?:${JOSA}|엔)?|${GIVE}`,
)
const FINITE = /(?:[요까죠]|많아|어때|좋아|나빠|심해)$/

/** 맨 앞의 말마다, 바로 뒤에 이 말이 오면 이름이 아니다(좋은 요일 · 하루 평균) */
const FOLLOWED: [RegExp, RegExp][] = [
  [only('좋은|나쁜'), starts(`${WHENEVER}|치료|${DOCTOR}`)],
  [only('오른'), starts(`${WHENEVER}|치료|처방|이유|까닭|원인|${DOCTOR}`)],
  [only('큰'), starts('순|금액|차이|변화')],
  [only('모두|다|전부다|둘|셋|넷'), starts('몇|합|해서|더|얼마|왔|온|오|다(?![가-힣])')],
  [only('하루'), starts('평균|중|종일|동안|치|환자|매출|내원|접수|방문|진료|몇')],
  [only('함께|같이'), starts('받|하|한|맞|온|오|왔|쓰|쓴|나온|나간|처방|많이|치료|보여|알려')],
  [only('많은|적은|높은|낮은'), starts(`${WHENEVER}|순|환자|사람|치료|처방|매출|${DOCTOR}`)],
  [only('한'), starts('번|달|건|명|사람|시간|해|주|분|곳')],
]
const TOP = only('제일|가장|최고')
const TOP_OF = /많|적[은어]|높|낮|바[쁜빠쁘]|붐|한가|몰|잘|좋|나쁜|큰|커|비싼|자주|오래|인기|늘|줄|떨어|올랐|오른|끊|빠/
/** 날짜 바로 뒤면 그 날짜를 꾸미는 말(어제 하루 · 어제 거) */
const OF_DAY = only('하루|거|것|건|게|점|분|치')

/** 움직임 말이 꾸미는 꼴(본 환자 · 받은 치료) */
const MODIFIER = only(
  '(?:많이|잘|보통|주로)?(?:온|오신|오는|다니는|다니던|본|보신|보는|보시는|받은|받는|다녀간|다녀가신|들어온|들어오는|나온|나오는|나간|나가는|한|하는|하던|낸|내는|쓴|쓰는|놓은|놓는|간|가는|맞은|맞는|맡은|맡는|잡은|잡는|걸린|걸리는|드는|되는|된|있는|있던|데려오는|합친|나눈|던)',
)
/** 돈을 꾸미지 않는 움직임(지난달 온 매출) */
const COMING = only('온|오신|오는|본|보신|다녀간|다녀가신|한')
const PERSON = /환자|사람|손님|인원|신환|신규|초진|재진|90\s?일|몇\s?(?:명|분)/
const MONEY = starts('돈|금액|총|매출|진료비|수입')
const THING = starts(`미수|외상|재료|치료|처방|시술|주사|도수|충격파|블[록럭]|물리|예약|약|검사|거|것|건|걸|게|날|${WEEKDAY}|${HOUR}|우리|저희|전체|모든`)
const PLAINLY = starts('환자|사람|손님|돈(?![가-힣]{2})|치료|처방|시술')

/** 뒤에 꾸밀 말이 꼭 있어야 하는 말. 앞말에 매인 것(다시 온 · 매출에 대한 · 예약하고 온)은 아니다 */
const BEFORE_NOUN = only('본|온|나온|좋은|큰|대한|오른|한')
const BOUND = /(?:다시|또|새로|처음|자주|많이|제일|가장|더|덜|잘|못|안|번|게|고|로|서|에|까지|만|없이|[이가은는을를도])$/
/** 앞말에 붙여 적는 끝말을 띄어 적은 것 */
const ENDED = only('이지|이고|임|음|고')
/** 글 끝에 홀로 놓이면 꾸밀 것이 없는 말(요일별 매출 명가) */
const AT_END = only('가나|명가|별|별이|원|달|해')
/** '많이 하나'의 하나는 묻는 말이다 */
const HOW = /(?:많이|얼마나|자주|주로|보통|잘|제일|가장|더|덜|[건번회를을고])$/

const CARE_WORDS = '(?:체외)?(?:주사|도수|충격파|블[록럭]|물리치료|치료|처방|재활|수액|시술)'
const CARE_ONLY = only(CARE_WORDS)
/** '주사랑 도수'의 랑은 토씨이고, '주사랑 매출' · '주사랑에서'의 주사랑은 이름이다 */
const CARE_AND = new RegExp(`^[가-힣]{0,4}?${CARE_WORDS}랑(${JOSA})?$`)
const CARE_NEXT = starts(`${CARE_WORDS}|물리|함께|같이|비교|프롤로|증식|신경|관절|인대|연골|영양|운동|견인|약|진찰|진료|다음|주로|[A-Za-z]`)
/** 도수하는 환자 · 도수하는 원장님 */
const CARE_DOING = only(`${CARE_WORDS}잘?(?:하는|받는|맞는|놓는|보는)`)
const CARE_DOER = starts(`${DOCTOR}|의사(?!\\s?별)|${WHENEVER}|곳`)

/** '오늘정형외과' · '매일의원'은 날짜가 아니라 이름이다. '오늘병원'은 띄어쓰기를 빠뜨린 글이기 쉬워 넣지 않는다 */
const DAY_NAMED = new RegExp(`(?<![\\p{L}\\p{N}])(?:오늘|내일|매일|어제|요즘|최근)(?:의원|(?:${FIELD.source})(?:병원|의원)?)(?=(?:${JOSA})?(?![\\p{L}\\p{N}]))`, 'gu')
/** 날짜를 찾기 전에 이름 자리를 가린 글. 글자 수는 같다 */
export const hideDayNames = (text: string) => text.replace(DAY_NAMED, (name) => '□'.repeat(name.length))
/** 가린 이름을 되살린 글과 그 자리 */
export function dayNamesIn(question: string, masked: string): { text: string; names: Word[] } {
  const names: Word[] = []
  let text = masked
  for (const [word] of question.matchAll(DAY_NAMED)) {
    const at = text.indexOf('□'.repeat(word.length))
    names.push({ at, word })
    text = text.slice(0, at) + word + text.slice(at + word.length)
  }
  return { text, names }
}

/** 찾은 자리를 가린다 */
export const hideWords = (text: string, words: readonly Word[]) => words.reduce((rest, { at, word }) => rest.slice(0, at) + '|'.repeat(word.length) + rest.slice(at + word.length), text)

type Place = { at: number; end: number }
type Strangers = {
  /** 등록된 병원 이름 자리. 그 속의 말은 보지 않는다 */
  known: readonly Place[]
  /** 어디에도 쓰지 않고 버릴 말인가 */
  drops: (word: string) => boolean
  /** 병원 · 의원 · 진료과 앞에서 이름이 되는 말인가. joined = 붙여 적음 */
  names: (word: string, joined: boolean) => boolean
}
/** first = 글 맨 앞(군말 뒤)에 놓임 · dated = 그 앞에 날짜가 있음 · after = 뒤의 글('|'로 시작하면 날짜) · prev = 앞말 */
type Spot = { word: string; first: boolean; dated: boolean; after: string; prev: string }

/** 군말이 이름으로 놓인 자리인가 */
function isNamed({ word, first, dated, after, prev }: Spot, drops: Strangers['drops']): boolean {
  if ((word.length > 1 && BY_DOCTOR.test(after)) || after.startsWith('있')) return false // 하나 원장님 · 다니고 있는
  if (word === '하나') return !HOW.test(prev)
  const care = CARE_AND.exec(word)
  if (care !== null) return care[1] !== undefined || (!CARE_NEXT.test(after) && !CARE_ONLY.test(prev))
  if (CARE_DOING.test(word)) return after.startsWith('|') || !(PERSON.test(after) || CARE_DOER.test(after))
  if (word === '이음' || (ENDED.test(word) && (first || !/(?:[명건번개회원]|얼마|뭐)$/.test(prev)))) return true
  if (BEFORE_NOUN.test(word) && !/^[\p{L}\p{N}]/u.test(after) && !BOUND.test(prev) && !CARE_ONLY.test(prev)) return true
  if (after === '' && (word === '제일' || (AT_END.test(word) && drops(word) && !HOW.test(prev)))) return true

  if (!first || !drops(word) || [LEAD_IN, OPENER, FINITE, PAST_WORD].some((words) => words.test(word)) || (dated && OF_DAY.test(word))) return false
  const stem = word.replace(ENDING, '')
  if (TOP.test(stem)) return stem !== word || after.startsWith('|') || !TOP_OF.test(after)
  if (FOLLOWED.some(([words, next]) => (words.test(word) || words.test(stem)) && next.test(after))) return false
  if (!MODIFIER.test(word)) return true
  // 어제 온 환자 · 지난달 받은 치료. 날짜 없이 '온 신환'이면 이름일 수 있다
  if (!dated || (word === '한' && PERSON.test(after) && !THING.test(after))) return !PLAINLY.test(after)
  return !PERSON.test(after) && !THING.test(after) && (COMING.test(word) || !MONEY.test(after))
}

/** 군말이나 다른 뜻으로 사라질 말 가운데 병원 이름으로 보이는 것. rest = 날짜를 '|'로 가린 글 */
export function strangersIn(rest: string, { known, drops, names }: Strangers): Word[] {
  const tokens = Array.from(rest.matchAll(/[\p{L}\p{N}]+/gu), ({ index: at, 0: word }) => ({ at, word, end: at + word.length, glued: rest[at - 1] === '|' }))
  const covered = (places: readonly Place[], at: number) => places.some((place) => place.at <= at && at < place.end)

  const clinics = tokens.flatMap((one, i): Place[] => {
    const m = CLINIC.exec(one.word)
    if (m === null || covered(known, one.at)) return []
    const [core, end] = [m[1]!, one.at + m[1]!.length + m[2]!.length]
    if (core !== '') return NOT_NAME.test(core) || (one.glued && TAIL.test(core)) || !names(core, true) ? [] : [{ at: one.at, end }]
    const before = tokens[i - 1]
    if (before === undefined || rest.slice(before.end, one.at).trim() !== '' || (before.glued && TAIL.test(before.word))) return []
    const { at, word } = before
    const plain = [NOT_NAME, LEAD_IN, FINITE].some((words) => words.test(word)) || (OPENER.test(word) && !/^[더잘]$/.test(word))
    return plain || !names(word, false) ? [] : [{ at, end }]
  })

  const alone: Word[] = []
  let first = true
  tokens.forEach(({ at, word, end, glued }, i) => {
    if (covered([...known, ...clinics], at)) {
      first = /(?:이?랑|하고|[와과])$/.test(word)
      return
    }
    const spot = { word, first, dated: rest.slice(0, at).includes('|'), after: rest.slice(end).trimStart(), prev: tokens[i - 1]?.word ?? '' }
    if ((!glued || word === '하나') && isNamed(spot, drops)) alone.push({ at, word })
    first &&= LEAD_IN.test(word) || (glued && TAIL.test(word))
  })
  return [...clinics.map(({ at, end }) => ({ at, word: rest.slice(at, end) })), ...alone].sort((a, b) => a.at - b.at)
}

// ── 인사 ──────────────────────────────────────────────

const JAMO_HELLO = '(?:(?:ㅎㅇ|\\u1112\\u110B)+)'
const HELLO = `(?:안[녕뇽냥](?:하(?:세|셔|십|시)[가-힣]{1,3})?|하이(?:요|용|염)?|헬로우?|hello|hi|방가(?:방가)?|반가워요?|반갑습니다|${JAMO_HELLO})`
const HELLO_FIRST = new RegExp(`^\\s*(${HELLO})(?:(?<=하(?:세요|십니까))|(?![\\p{L}\\p{N}]))[\\s~!.,?^]*`, 'iu')
/** 인사 사이와 뒤의 기호 · 빈칸 · ㅋㅋ. 되풀이 안에 되풀이를 두면 긴 글에서 화면이 멈추므로 사이와 끝을 따로 적는다 */
const HELLO_GAP = '[\\s~!.,?^ㅎㅋ]'
const HELLO_ONLY = new RegExp(`^\\s*${HELLO}(?:${HELLO_GAP}+${HELLO})*${HELLO_GAP}*$`, 'iu')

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

/** 다른 뜻으로 가려질 글자가 든 말(신환병원의 신환) */
const isEaten = (word: string) => [...WHATS.map(([, words]) => words), CAME, AVERAGE, HOW_MANY, HOW_MUCH, TELL].some((words) => word.replace(words, '') !== word)

function readPlain(question: string, { today, hospitals }: Known): Plain {
  const typed = fixTypos(question.normalize('NFKC').replace(/\|/g, ' '))
  const dated = findDays(hideDayNames(typed), today)
  const { days } = dated
  const { text, names } = dayNamesIn(typed, dated.text)
  const isNoise = (word: string) => NOISE.test(word)
  const strangers = strangersIn(dated.rest, { known: wholeNames(hospitals, dated.rest), drops: isNoise, names: (word, glued) => isNoise(word) || (glued && isEaten(word)) })
  let rest = hideWords(dated.rest, strangers)
  const take = (words: RegExp) => {
    const before = rest
    rest = hideAll(rest, words)
    return rest !== before
  }

  const everyWords = Array.from(rest.matchAll(EVERY), (m): Word => ({ at: m.index, word: m[0] }))
  take(EVERY)
  const unknown: Word[] = [...names, ...strangers]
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
