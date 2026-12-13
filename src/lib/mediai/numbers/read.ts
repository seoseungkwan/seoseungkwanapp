import { particle } from '@/lib/contacts/korean'
import { findDays, hideAll, type DayProblem } from './days'
import type { AskHospital, Metric, NumberAsk } from './types'

// 질문이 병원 숫자를 묻는 글인지 읽는다(spec mediai-numbers REQ-13401, design.md 3절). 순수 함수이고 AI를 부르지 않는다.
// 날짜 · 무엇 · 묻는 말을 차례로 '|'로 가리고, 남은 낱말이 군말도 병원 이름도 아니면 못 알아들은 말이다.
// 못 알아들은 말이 하나라도 있으면 숫자를 말하지 않는다. null = 숫자 질문이 아님(메뉴얼 질문일 수 있어 AI 컴퓨터로 간다)

const MAX_HOSPITALS = 10

const WHEN = '언제인지 함께 적어 다시 물어봐 주세요. 예: 12월 3일 환자 몇 명 왔어?'
const WHICH = '어느 병원인지 함께 적어 다시 물어봐 주세요.'
const PROBLEM: Record<DayProblem, string> = {
  bad: '그런 날짜는 없어요. 날짜를 확인해 다시 물어봐 주세요.',
  future: '아직 오지 않은 날이에요. 지난 날짜로 다시 물어봐 주세요.',
  long: '한 번에 1년까지 물어볼 수 있어요.',
  many: '한 번에 하루나 한 기간만 물어봐 주세요.',
}
const cannot = (word: string) => `‘${word}’${particle(word, '은/는')} 아직 답하지 못해요. 지금은 내원 · 신환 · 90일초진 · 재진 · 매출만 답해요. 나머지는 통계 탭에서 봐 주세요.`
const say = (text: string): NumberAsk => ({ kind: 'say', text })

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
const HOW_MANY = new RegExp(`몇\\s?(?:명|건|사람)(?:\\s?(?:이나|정도)?\\s?${BECOMES}|\\s?옴(?![가-힣]))?|몇\\s?분(?=\\s?(?:이나\\s?)?(?:오|왔|내원|방문|다녀))|몇(?=이(?:야|에요|나|었))`, 'g')
/** '환자 수'의 수. 수납 · 수술 · 수액은 아니다 */
const NUMBER_OF = /(?<=환자[분들]{0,2}|신환|초진|재진|내원[자객]?|방문[자객]?|접수|사람|손님|인원)\s?(?:인원|건|명)?\s?수(?=$|[\s|?!.,~]|[는가를도만랑]|몇|하고|이랑|알려|좀|얼마)/g
const HOW_MUCH = new RegExp(`얼마(?:나|정도)?(?:\\s?${BECOMES})?`, 'g')
const HOW_GOES = new RegExp(`(?<=(?:매출액?|진료비|[자환진원]\\s?수)[는은가이]?\\s?)어떻게\\s?${BECOMES}`, 'g')
const TELL =
  /(?:알려|말해|말씀해|보여|가르쳐|찾아|확인해|조회해|계산해|뽑아)\s?(?:줘요?|주세요|주라|주실래요|줄래요?|주시겠어요|주십시오|(?:줄|주실)\s?수\s?있(?:어|나|을까)요?|달라고?|봐\s?줘|봐)|알\s?수\s?있(?:을까|나|어)요?|알고\s?싶(?:어|은데|습니다)요?|부탁(?:해|드려|드립니다|합니다)?요?|궁금(?:해|합니다|한데)?요?/g
const AVERAGE = /(?:(?:하루|1일|일)\s?)?평균/g

// ── 군말 ──────────────────────────────────────────────

const JOSA = '(?:에서는|에서|에는|에도|에만|에|으로|이랑|이나|하고|은|는|이|가|을|를|의|도|랑|와|과|로|만|씩)'
const END = '(?:었|던)?(?:습니까|습니다|을까요?|는지요?|는가요?|는데요?|나요?|네요?|어요?|지요?|죠|니|냐|노|다|고|음|더라|던가요?|대요?)?'
const DID = `(?:많이)?(?:(?:들어|나|찾아)?왔|오셨|다녀갔|있었|했|하셨|됐|되었|봤|보셨|받았|찍었|찍혔|많았|어땠)${END}|많이|많아요?|어때요?`
const IS = `(?:이었|였|이였|이)?(?:에요|예요|야|고|임|습니까|나요?|어요?|지요?|죠|니|냐|노|는지요?|더라|던가요?)|인지요?|인가요?|인데요?|일까요?|입니까|임|(?:온|오신|나온|본)?(?:거(?:야|예요|에요|지요?|죠)|건(?:가|지)요?)`
// 한 글자 말은 토씨를 붙여 보지 않는다('온도' · '한의' · '내과'가 빠져나가지 않게)
const ALONE = '온|오신|본|보신|받은|다녀간|들어온|나온|던|총|다|좀|정도|쯤|대략|혹시|그럼|그러면|근데|그런데|그리고|안녕하세요|저기요?|다해서|합쳐서|그냥|정확히|봐줘요?'
const NOUN = '하루|전체|전부|모두|합계|총합|사람들?|손님들?|인원|우리|저희|병원|의원|지금|현재'
const NOISE = new RegExp(`^(?:${ALONE}|(?:${NOUN})${JOSA}?|${DID}|${IS})$`)
/** 날짜 · 무엇 · 묻는 말 바로 뒤에 붙은 말 */
const TAIL = new RegExp(`^(?:날(?:에|은)?|${JOSA}?요?|에(?:${ALONE})|${JOSA}?(?:정도|쯤)?(?:${DID}|${IS})?)$`)
const VERB = new RegExp(`^${JOSA}?(?:정도|쯤)?(?:${DID}|${IS})$`)
const OURS = /(?:우리|저희|내)\s?(?:병원|의원)|본원/g
/** 병원마다 · 모두를 묻는 말은 자기 병원 숫자로 답하지 않는다 */
const EVERY = /(?:전체|모든|각)\s?(?:병원|의원)|(?:병원|의원)\s?별/g
/** 메뉴얼을 묻는 말. 못 알아들은 말에 이것이 있으면 숫자 질문으로 보지 않는다 */
const MANUAL = /까지|어떻|어떡|어디|언제|누가|누구|왜|방법|규정|기준|제한|예약|받|돼|되|될|해야|면$|세요|가능|필요|마감|몇|있|없|해요|서류|비용|순서|취소/

// ── 병원 이름 ──────────────────────────────────────────

const FIELD = /(?:정형|신경|성형|흉부)?외과|(?:마취)?통증의학과|재활의학과|가정의학과|영상의학과|신경과|내과|소아과|산부인과|피부과|비뇨의학과|안과|이비인후과|치과|한방병원|한의원/g
const GENERIC = /병원|의원|클리닉/g
/** 이름에 들어 있어도 그것만으로는 병원을 가리키지 않는 말(척추 환자) */
const NOT_NAME = /^(?:척추|관절|통증|재활|도수|무릎|어깨|허리|디스크|신경|소아|여성|체형|성장|교정|비만|수술|검진|한방|마취)+$/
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
function fits({ name }: AskHospital, word: string): boolean {
  const own = compact(name)
  const core = own.replace(FIELD, '|').replace(GENERIC, '|')
  return [word, bareOf(word)].some((form) => {
    const plain = form.replace(FIELD, '').replace(GENERIC, '').replace(/(?<=..)점$/, '')
    if (plain === '' || NOT_NAME.test(plain) || fieldsOf(form).some((field) => !own.includes(field))) return false
    return plain.length >= 2 ? covers(core, plain) : own.startsWith(form) && form !== plain
  })
}

/** 낱말이 가장 많이 든 병원들. 진료과는 이름이 맞은 병원 가운데서만 가른다(물금 내과) */
function namedIn(hospitals: readonly AskHospital[], words: readonly string[]): AskHospital[] {
  const scores = hospitals.map((hospital) => {
    const names = words.filter((word) => fits(hospital, word)).length
    return names === 0 ? 0 : names * 10 + words.filter((word) => fieldsOf(hospital.name).includes(bareOf(word))).length
  })
  const best = Math.max(0, ...scores)
  return best === 0 ? [] : hospitals.filter((_, i) => scores[i] === best)
}

// ── 읽기 ──────────────────────────────────────────────

type Word = { at: number; word: string }

export function readNumbers(question: string, { today, hospitals }: { today: string; hospitals: readonly AskHospital[] }): NumberAsk | null {
  // 잘못 친 '왓어'는 왔어로 읽는다
  const { days, text, rest: dayless } = findDays(question.normalize('NFKC').replace(/\|/g, ' ').replace(/왓/g, '왔'), today)
  let rest = dayless
  const take = (words: RegExp) => {
    const before = rest
    rest = hideAll(rest, words)
    return rest !== before
  }

  const unknown: Word[] = Array.from(rest.matchAll(EVERY), (m) => ({ at: m.index, word: m[0] }))
  take(EVERY)
  const ours = take(OURS)
  const goes = take(HOW_GOES)
  const tells = take(TELL)
  take(AMONG)
  const number = take(NUMBER_OF)
  const asked = new Set(WHATS.flatMap(([metrics, words]) => (take(words) ? metrics : [])))
  const came = take(CAME) || /왔|오셨|다녀갔/.test(text)
  const many = take(HOW_MANY)
  const count = number || many || /얼마나\s?(?:많이\s?)?(?:왔|오셨|내원|방문)/.test(text)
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
  unknown.sort((a, b) => a.at - b.at)

  const named = namedIn(hospitals, unknown.map(({ word }) => word))
  const asking = named.length > 0 ? named : hospitals.filter(({ mine }) => mine)
  const left = unknown.filter(({ word }) => {
    if (named.some((hospital) => fits(hospital, word))) return false
    // 이름에 그 진료과 하나만 있는 병원이면 군말이다. 여러 과가 있는 병원의 '내과 환자'는 아니다
    return !(asking.length > 0 && asking.every(({ name }) => fieldsOf(name).join() === bareOf(word)))
  })

  if (metrics.length === 0 && (days === null || (named.length === 0 && !ours))) return null
  // '오늘 초진 얼마예요'는 진료비를 묻는 말이다
  if (explicit && much && !revenue && !count) return null
  if (left.length > 0) {
    const clear = days !== null && (count || revenue) && (explicit || came) && left.length <= 2 && !left.some(({ word }) => MANUAL.test(word))
    return clear ? say(cannot(left.map((one) => shownOf(one, text)).join(' '))) : null
  }
  // '어제 온 환자 재진이에요?'는 세어 달라는 말이 아니다
  if (verb && !(count || much || goes || tells || revenue || /많|어땠|어때/.test(text))) return null
  if (days === null) return revenue || (count && (named.length > 0 || /[왔갔였었했봤됐셨았혔]/.test(text))) ? say(WHEN) : null
  if (typeof days === 'string') return say(PROBLEM[days])
  if (asking.length === 0 || asking.length > MAX_HOSPITALS) return say(WHICH)
  return { kind: 'ask', hospitals: asking, range: days, metrics: metrics.length > 0 ? metrics : ['visits', 'revenue'] }
}

/** 짚어 줄 말. 토씨를 떼고, 한 글자면 붙어 있던 말까지(신환'율') */
function shownOf({ at, word }: Word, text: string): string {
  const bare = word.replace(/(?:에서는?|에는?|이랑|하고|은|는|을|를)$/, '')
  if (word.length > 1) return bare.length > 1 ? bare : word
  const chunk = `${/[\p{L}\p{N}]*$/u.exec(text.slice(0, at))![0]}${/^[\p{L}\p{N}]*/u.exec(text.slice(at))![0]}`
  return chunk.length <= 8 ? chunk : word
}
