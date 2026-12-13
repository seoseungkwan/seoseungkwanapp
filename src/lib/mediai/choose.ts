import { todayInKorea } from '@/lib/analytics/dates'
import type { IndexedSection, Verdict } from '@/types/mediai'
import { askedItem, bodiesIn, bothWithout, isBroad, kept, kindOf, kindsIn, matchEvents, matchTimes, missing, nounsOf, otherCount, plainOf } from './item'
import { APART_FEE, amountsOf, askAgain, bodiesOf, countedIn, notFound, restOf, takenOut, tellUnits } from './price'
import { rankOf } from './rank'
import { MONEY, pricedOf, type Priced } from './units'

// 사정이 섞인 가격 질문: 로컬 AI가 금액을 가린 항목 이름에서 고르고, 고른 것을 코드가 다시 본 뒤 금액을 읽는다
// (spec mediai design.md 5절, AC-13003.7 · AC-13003.8). 말을 알아듣는 일은 AI가, 금액과 어긋남을 보는 일은 코드가 한다

/** 값이 든 꼭지 수와 항목 수. 늘리면 AI가 읽는 시간이 길어진다(1초에 45토큰쯤) */
const HOMES = 4
const CHOICES = 22
const LABEL_MAX = 160
const KINDS_MAX = 6

/** 같은 표의 같은 이름이면 한 항목. 갈래(평일 · 토요일)는 이름 뒤 괄호에 함께 적는다 */
export type Choice = { label: string; units: Priced[] }

const ALL_MONEY = new RegExp(MONEY.source, 'g')
const PLAIN_HEAD = /^(?:값|가격|금액|비용|요금|수수료|단가|받는\s?돈)$/
const unique = <T>(list: readonly T[]) => [...new Set(list)]

function groupsOf(units: readonly Priced[]): Choice[] {
  const by = new Map<string, Priced[]>()
  for (const unit of units) {
    const key = keyOf({ label: '', units: [unit] })
    by.set(key, [...(by.get(key) ?? []), unit])
  }
  return [...by.values()].map((group) => {
    const [{ around, quotes, row }] = group
    const name = row ? row.name : quotes.join(' ').replace(ALL_MONEY, '○원')
    const kinds = unique(group.flatMap((u) => (u.row ? [...u.row.more.map((c) => c.text), u.row.head] : []))).filter((k) => k !== '' && !PLAIN_HEAD.test(k))
    const label = `${around.split(/ > | \| /).pop()}: ${name}${kinds.length > 0 ? ` (${kinds.slice(0, KINDS_MAX).join(', ')})` : ''}`
    return { label: label.replace(ALL_MONEY, '○원').slice(0, LABEL_MAX), units: group }
  })
}

/** AI에게 보일 항목들. 금액이 든 꼭지만 놓고 질문에 가까운 차례로 고른다 */
export function choicesFor(question: string, qvec: Int8Array | null, sections: readonly IndexedSection[]): Choice[] {
  const all = pricedOf(sections)
  const priced = new Set(all.map((u) => u.section.id))
  const out: Choice[] = []
  for (const { section } of rankOf(question, qvec, sections.filter((s) => priced.has(s.id))).slice(0, HOMES)) {
    const more = groupsOf(all.filter((u) => u.section.id === section.id))
    if (out.length === 0 || out.length + more.length <= CHOICES) out.push(...more)
  }
  return out
}

/** 이름의 낱말. 도수 '기본' · '집중'처럼 흔한 말도 항목을 가른다 */
const wordsOf = ({ units: [{ row, own }] }: Choice) => unique((row ? row.name : own).split(/[^\p{L}\p{N}]+/u).filter((w) => w !== '' && !PLAIN_HEAD.test(w)))
const placeOf = ({ units: [{ around }] }: Choice) => unique(around.split(/[^\p{L}\p{N}]+/u).filter((w) => [...w].length >= 2 && !PLAIN_HEAD.test(w)))
const keyOf = ({ units: [{ around, row, quotes }] }: Choice) => (row ? `${around}|${row.name}` : quotes.join(' '))
/** 해 · 때를 뺀 표 이름과 항목 이름 */
const timeless = (choice: Choice) => plainOf(keyOf(choice).replace(/(?:20)?\d\d\s?년(?:도)?|20\d\d|\d{1,2}월(?:\s?\d{1,2}일)?(?:부터|까지)?|작년|지난해|올해|내년|예전|이전|현재|지금|바뀌기\s?전|바뀐\s?뒤|[옛새]/g, '')).replace(/[^\p{L}\p{N}|]/gu, '')
/** 이름에 있어도 무엇인지 말해 주지 않는 말 */
const COMMON = /^(?:환자|주사|치료|검사|.)$|\d|평일|주말|요일|오전|오후|저녁|야간/u
/** 흔한 말이지만 무엇을 받는지 정하는 말. 물은 것에 있으면 고른 항목에도 있어야 한다 */
const TELLING = /^(?:초음파|엑스레이|mri|ct|진단서|확인서|소견서|수액|깁스)$/
const BOTH = /이랑|랑\s|하고\s|[와과]\s|,\s|\s및\s/

/** 갈래를 가르는 이름 말이 질문에 있으면 그 갈래만. '조영제 안 넣고'처럼 아니라는 말이 붙었으면 좁히지 않는다 */
function narrowed(choice: Choice, says: (word: string) => boolean, asked: string): Choice {
  const { units } = choice
  if (units.length < 2) return choice
  const words = units.map(({ row, own }) => {
    const text = row ? [...row.more.map((c) => c.text), row.head].join(' | ') : own
    // '보증금'은 일을 적은 말이라 이름으로 안 세지만, 열 이름 그대로 물었으면 그 열이다
    const head = row && [...row.head].length >= 2 && !PLAIN_HEAD.test(row.head) ? [row.head] : []
    return unique([...head, ...nounsOf(text), ...(text.match(/(?<![가-힣])(?:특대|대형|중형|소형)(?![가-힣])/g) ?? [])])
  })
  const sure = (w: string) => says(w) && !new RegExp(`${plainOf(w).replace(/[^\p{L}\p{N}]/gu, '')}[가-힣]{0,2}(?:안|없|빼|말|못)`, 'u').test(asked)
  const hits = words.map((own) => own.filter((w) => sure(w) && !words.every((o) => o.includes(w))).length)
  const most = Math.max(...hits)
  return most === 0 ? choice : { ...choice, units: units.filter((_, i) => hits[i] === most) }
}

/** 병 이름이지만 값표에서는 예방 주사인 것 */
const VACCINE = /독감|인플루엔자|대상포진|폐렴|파상풍|간염|백일해|자궁경부|장티푸스|코로나|수두|홍역/
/** 서로 바꿔 부르지 않는 물건 · 촬영 */
const THINGS = [/보조기|아대/, /깁스|기브스/, /엑스레이|x-?ray/i, /초음파/, /mri|엠알아이/i, /(?<![a-z])ct(?![a-z])|씨티/i]
const thingsIn = (text: string) => THINGS.filter((t) => t.test(text))

/** 물은 이름 바로 앞에 이 항목에 없는 이름 말이 붙어 있나(휠체어를 골랐는데 질문은 '전동 휠체어') */
function ledByOther(asked: string, nouns: readonly string[], item: string): boolean {
  const words = asked.split(/[^\p{L}\p{N}-]+/u).filter(Boolean)
  return words.some((word, at) => {
    const noun = nouns.find((n) => plainOf(word).includes(n))
    if (noun === undefined) return false
    const plain = plainOf(word)
    const head = plain.slice(0, plain.indexOf(noun))
    const before = [...head].length >= 2 ? [head] : head === '' && at > 0 ? nounsOf(words[at - 1]).filter((n) => plainOf(words[at - 1]) === plainOf(n) && !/(?:분|님|명|들)$/.test(n)) : []
    return before.some((b) => !isBroad(b) && missing([b], item).length > 0)
  })
}

/** '도수치료' → 도수, '신경차단술' → 신경차단 */
const bare = (name: string) => name.replace(/(?<=..)(?:치료|주사|검사|(?<!수)술)$/, '')
/** '독감 · 폐렴 주사'처럼 여럿을 늘어놓은 제목은 그 줄이 무엇인지 말해 주지 않는다 */
const MANY = /\S\s?[·,/&+]\s?\S|[\p{L}\p{N}]와\s|(?<=[가-힣]{2})(?<!학|내|외|치|안|신|년|인|부|기|후|방)과\s|\S(?:하고|이나|이랑|랑)\s|\s및\s/u
const MANY_AT = /\s?[·,/&+]\s?|와\s|과\s|하고\s|이나\s|이랑\s|랑\s|\s및\s/
/** 줄이나 문장에 적힌 항목 이름. 옮김비처럼 일을 적은 말은 이름이 아니다 */
const namesOf = (own: string) => nounsOf(own).map(plainOf).filter((n) => !isBroad(n) && !/^(?:옮김|미룸|바꿈|미루|바꾸|옮기)|(?:면|지|게)$/.test(n))
/** 표는 줄 이름의 낱말, 글은 마디에 적힌 이름 */
const calledOf = (choice: Choice) => (choice.units[0].row ? wordsOf(choice) : namesOf(choice.units[0].own))
const isMany = (title: string) => MANY.test(title) || new Set(title.match(new RegExp(VACCINE.source, 'g'))).size > 1

/** 질문과 금액 자리를 견주는 잣대들. called는 답에 쓸 수 있는 물은 것의 이름, heard는 AI가 적은 그대로 */
function rulesOf(question: string, all: readonly Choice[], called: string, heard = called) {
  const asked = kept(question)
  const year = Number(todayInKorea().slice(0, 4))
  const bodies = bodiesIn(asked)
  const every = all.flatMap((c) => c.units)
  /** 물은 갈래(주사 · 치료 · 검사). 독감 검사에 독감 주사 값을 말하지 않는다 */
  const said = kindsIn(called).length > 0 ? kindsIn(called) : [askedItem(question).kind].filter(Boolean)
  // '어깨 치료'의 치료는 무엇이든 될 수 있다. '대상포진 치료'는 주사가 아니다
  const kinds = said.join() === '치료' && nounsOf(called || asked).every((n) => isBroad(n) || bodiesIn(n).join('') === plainOf(n)) ? [] : said
  /** 물은 물건이 하나이고 이 자리의 물건도 하나인데 서로 다른가(발목 보조기 ↔ 발목 엑스레이) */
  const things = thingsIn(called || asked)
  const otherThing = ({ own, around }: Priced) => {
    const here = thingsIn(own).length > 0 ? thingsIn(own) : thingsIn(around)
    return things.length === 1 && here.length === 1 && things[0] !== here[0]
  }
  const otherKind = ({ own, around }: Priced) => {
    if (kinds.length === 0 || (kinds.join() === '검사' && /초음파|엑스레이|mri|ct|골밀도/.test(plainOf(`${called} ${asked}`)))) return false
    const here = kindOf(own) || (kindsIn(around).find((k) => kinds.includes(k)) ?? kindOf(around))
    if (kinds.join() === '검사' && kindOf(own) === '' && /검진|건강/.test(around)) return VACCINE.test(own)
    if (here === '') return kinds.join() === '검사'
    // '프롤로 치료' ← 관절 주사 표의 프롤로. 예방 접종 표의 대상포진은 치료가 아니다
    if (kinds.join() === '치료' && here === '주사' && kindOf(own) === '' && !/접종|백신|예방/.test(around) && !VACCINE.test(own)) return false
    return !kinds.includes(here)
  }
  /** 다른 항목과 함께 받을 때의 금액인가. 함께 받는다고 물었을 때만 그 값이다 */
  const bundled = ({ own, row, quotes }: Priced) =>
    !BOTH.test(asked) && !/같이|함께|묶|세트|패키지|\+/.test(asked) && (row ? /\S\s?\+\s?\S/.test(row.name) : /[가-힣]{2,}(?:이랑|와|과|랑)\s?(?:[가-힣]{2,}(?:을|를)?\s?)?(?:같이|함께)/.test(`${own} | ${quotes[quotes.length - 1]}`))
  /** 질문의 조건 · 일과 같은 자리인가. 근거에 안 적힌 조건(토요일 · 취소)을 물었어도 그 값을 말하지 않는다 */
  const fits = (unit: Priced) => {
    const { told, before, around } = unit
    const here = bodiesOf(unit)
    if (bundled(unit) || takenOut(question, unit, every) || otherKind(unit) || otherThing(unit)) return false
    if (bodies.length > 0 && here.length > 0 && !here.some((b) => bodies.includes(b))) return false
    const times = matchTimes(asked, [told, before, around], year)
    return matchEvents(asked, told, `${before} | ${around}`) !== 'other' && times !== 'other' && times !== 'lacks' && !otherCount(asked, countedIn(unit))
  }
  const plain = plainOf(asked)
  const says = (word: string) => [word, bare(word)].some((w) => plain.includes(plainOf(w)) || missing([w], asked).length === 0)
  const together = BOTH.test(asked)
  /**
   * 이 자리의 이름으로 칠 수 있는 제목. 줄이나 문장에 이름이 없으면(40분 · 초진) 제목이 이름이다.
   * 이름이 있는데 묻지 않은 것이면, 물은 이름이 같은 꼭지의 다른 글에도 적혀 있을 때(제목 '보호자 침대', 글 '침대는 무료다. 이불은 하루 3천 원이다')
   * 이 줄은 물은 것이 아니다. 제목에만 있으면(제목 '연골 주사', 줄 '제품: 시노비안') 물은 것의 제품 · 사람 이름이다
   */
  const titlesOf = (unit: Priced) => {
    const { own, around } = unit
    const titles = around.split(/ > | \| /)
    const names = namesOf(own)
    const others = restOf(unit)
    const apart = (n: string) => !isBroad(n) && says(n) && missing([bare(n)], others).length === 0
    // 'MRI 판독'을 물었는데 글이 'MRI는 40만 원이다. 판독은 3만 원이다'면 MRI 값은 판독 값이 아니다
    const last = named.at(-1)
    if (last !== undefined && APART_FEE.test(last) && named.some((n) => missing([bare(n)], own).length === 0) && missing([bare(last)], own).length > 0 && apart(last)) return titles.filter((t) => missing([bare(last)], t).length > 0)
    if (names.length === 0) return titles
    if (!names.some(says)) return titles.filter((t) => !isMany(t) && !nounsOf(t).some(apart))
    // 늘어놓은 제목에서는 이 자리의 이름이 든 토막만. 없으면 다른 자리의 이름이 든 토막을 뺀 것(상급 병실 · 보호자 침대 ← 1인실)
    const has = (part: string, list: readonly string[]) => list.some((n) => missing([bare(n)], part).length === 0)
    const rest = unique(every.filter((o) => o.around === around && o.own !== own).flatMap((o) => namesOf(o.own)))
    return titles.flatMap((title) => {
      if (!isMany(title)) return [title]
      const parts = title.split(new RegExp(MANY_AT.source, 'u'))
      const mine = parts.filter((p) => has(p, names))
      return mine.length > 0 ? mine : parts.filter((p) => !has(p, rest))
    })
  }
  /** AI가 적은 물은 것의 이름 말. '2천타 치는 것'의 '치는'은 이름이 아니다 */
  const heardOf = nounsOf(heard)
    // 질문의 '도수'를 '도수치료'로 다듬어 적는다. 질문에 없는 말은 보지 않는다
    .map((n) => (missing([n], asked).length === 0 ? n : bare(n)))
    .filter((n) => says(n) && (!isBroad(n) || TELLING.test(plainOf(n))) && !/[는은던]$/.test(n))
  // AI가 이름을 못 적었으면 질문에서 주사 · 치료 · 검사 바로 앞에 적힌 마지막 이름을 쓴다(독감 나으신 분이 폐렴 주사 → 폐렴)
  const [, led = ''] = [...asked.matchAll(/(?<![가-힣])([가-힣]{2,}?)\s?(?:주사|치료|검사|접종|백신)(?!실)/g)].pop() ?? []
  const named = heardOf.length > 0 ? heardOf : nounsOf(led).filter((n) => plainOf(n) === plainOf(led) && !isBroad(n) && !/[는은던면서에고만도야히로]$/.test(n))
  // '충격파 받으시던 분인데 이번엔 도수'의 충격파는 앞 사정이다
  const { names, asides } = askedItem(question)
  const main = names.filter((n) => !isBroad(n) && !/[신던는은면러서만야때]$/.test(n))
  const onlyAside = (item: string) => named.length === 0 && main.length > 0 && asides.some((n) => !isBroad(n) && missing([n], item).length === 0) && main.every((n) => missing([n], item).length > 0)
  /** AI가 이름을 못 적었는데 질문에 다른 항목의 이름이 또 있으면(독감 맞으신 분이 폐렴도) 어느 쪽인지 모른다 */
  const others = unique([...(asked.match(new RegExp(VACCINE.source, 'g')) ?? []), ...all.flatMap(calledOf).filter((w) => [...w].length >= 2 && !COMMON.test(w) && !isBroad(w)).map(bare)]).filter(says)
  const rival = (item: string) => heardOf.length === 0 && !together && missing(others, item).length > 0
  /** '도수와 같이 받으면 충격파는 5만 원'의 도수는 그 금액의 항목이 아니다 */
  const alone = (text: string) => (/같이|함께/.test(asked) ? text : text.replace(/[가-힣]{2,}(?:이랑|와|과|랑)\s?(?:[가-힣]{2,}(?:을|를)?\s?)?(?:같이|함께)/g, ''))
  const lacks = (choices: readonly Choice[]) => {
    // 비고에 적힌 다른 항목 이름(폐렴 주사와 같은 날 맞아도 됨)은 이 줄의 이름이 아니다
    const item = choices.flatMap((c) => c.units).map((u) => [alone(u.own), ...titlesOf(u), ...(u.row ? [] : u.quotes.map(alone))].join(' | ')).join(' | ')
    // '피검사'는 '피 · 소변 검사'처럼 나눠 적힌 제목과도 같다
    const whole = `${item} | ${choices.map((c) => c.units[0].around).join(' | ')}`
    const pieces = whole.split(/[^\p{L}\p{N}]+/u)
    const split = (word: string) => [...word].some((_, i) => i > 0 && /^(?:주사|치료|검사)$/.test(word.slice(i)) && pieces.includes(word.slice(0, i)) && missing([word.slice(i)], whole).length === 0)
    return onlyAside(item) || rival(item) || missing(named, item).some((word) => !split(word))
  }
  /** 물은 말과 이름이 하나는 겹쳐야 한다. 흔한 말(주사 · 보조기)만 같은 것은 다른 항목이다 */
  const touches = (choice: Choice, picked: readonly Choice[]) => {
    const { around, quotes, row } = choice.units[0]
    const titles = titlesOf(choice.units[0])
    // 열 이름이 항목인 표('평일 한 번' 줄의 감압 치료)는 남은 자리의 이름을 다 본다
    const item = [...choice.units.map((u) => u.own), ...titles.slice(-1), ...(row ? [] : quotes)].join(' | ')
    // '조영제 없이'로 물었고 이 항목도 조영제 없이면 그 말이 겹친 것이다
    const cut = bothWithout(question, item)
    const nouns = unique([...nounsOf(item).map(plainOf), ...(row ? wordsOf(choice).filter((w) => !COMMON.test(w)) : [])]).filter((n) => !isBroad(n) && (says(n) || (cut.length > 0 && missing([n], cut.join(' | ')).length === 0)))
    const exact = wordsOf(choice).every((w) => TELLING.test(plainOf(w)) && says(w))
    return (nouns.length > 0 || exact) && !ledByOther(asked, nouns, `${item} | ${around}`) && !lacks(together ? picked : [choice])
  }
  /** 고른 것 가운데 물은 이름이 들고 조건에도 맞는 것. 갈래가 질문에 있으면 그 갈래만 */
  const fitting = (picked: readonly Choice[]) =>
    picked.flatMap((c) => {
      const units = c.units.filter(fits)
      if (units.length === 0) return []
      const one = narrowed({ ...c, units }, says, plain)
      return touches(one, picked) ? [one] : []
    })
  return { asked, plain, says, together, fits, fitting }
}

/**
 * 고른 것(picked)과 따로 글을 읽은 AI가 말한 금액(said)을 맞댄다. 금액이 모두 고른 항목 안에 있을 때만 그 자리를 읽어 답하고,
 * 아니면 금액 없이 되묻거나 못 찾았다고 한다. open은 물은 것에 맞는 항목이 하나라도 있나(없으면 어떤 금액을 말해도 답하지 않는다). 둘 가운데 하나만 믿으면 처음 보는 메뉴얼마다 다른 항목의 값을 냈다
 */
export function agreeOn(question: string, picked: readonly Choice[], all: readonly Choice[], said: readonly number[], called = '', heard = called): { verdict: Verdict; own: Priced[]; open: boolean } {
  const { says, fitting } = rulesOf(question, all, called, heard)
  const isHit = (u: Priced) => amountsOf(u).some((n) => said.includes(n))
  // 고른 줄의 이름은 질문에 없는데 같은 표 옆줄의 이름이 있으면(휠체어를 전동으로 ← 수동) 잘못 고른 것이다
  const beside = (c: Choice) => all.filter((o) => !c.units[0].row === !o.units[0].row && o.units[0].around === c.units[0].around && keyOf(o) !== keyOf(c))
  const named = (c: Choice) => calledOf(c).some(says) || (!c.units[0].row && calledOf(c).length === 0) || c.units.some((u) => nounsOf([u.row?.head ?? '', ...(u.row?.more ?? []).map((m) => m.text)].join(' | ')).some(says))
  const swapped = (c: Choice) => !named(c) && beside(c).some((o) => calledOf(o).some((w) => [...w].length >= 2 && says(w)))
  const left = fitting(picked).filter((c) => !swapped(c))
  const open = left.length > 0
  // 견주는 것은 고른 항목 전체다. 글을 읽은 쪽이 옛 값과 새 값을 함께 말했어도 질문에 맞는 자리만 보인다
  const there = picked.flatMap((c) => c.units).flatMap(amountsOf)
  const own = said.length > 0 && said.every((n) => there.includes(n)) && left.some((c) => c.units.some(isHit)) ? settled(left, isHit, says) : []
  // 한 항목으로 좁혀졌는데 이름이 닮은 다른 항목과 가를 말이 질문에 없으면(소견서 ← 국문 · 영문 소견서) 되묻는다
  const mine = picked.filter((c) => c.units.some((u) => own.includes(u)))
  const alone = mine.length === 1 ? tellChoice(question, mine, all, called, heard).verdict : null
  if (alone?.kind === 'ask') return { verdict: alone, own: [], open }
  // 같은 줄의 다른 열 이름도 질문에 나오면(하루만 쓰신다던 분이 한 주로) 어느 열을 물었는지 모른다
  const column = (u: Priced) => u.row !== undefined && [...u.row.head].length >= 2 && !PLAIN_HEAD.test(u.row.head) && says(u.row.head)
  const torn = own.some((u) => column(u) && mine.some((c) => c.units.some((o) => column(o) && !own.includes(o) && o.quotes[0] === u.quotes[0])))
  if (torn) return { verdict: askAgain(question, mine.flatMap((c) => c.units), called), own: [], open }
  if (own.length > 0) return { verdict: tellUnits(question, own, called), own, open }
  const { verdict, own: near } = tellChoice(question, picked, all, called, heard)
  return { verdict: verdict.kind === 'answer' ? askAgain(question, near, called) : verdict, own: [], open }
}

/** 질문에 맞는 여럿(left) 가운데 일부에만 그 금액이 있을 때 답할 자리. 가를 수 없으면 빈 목록 */
function settled(left: readonly Choice[], isHit: (u: Priced) => boolean, says: (word: string) => boolean): Priced[] {
  const hit = left.filter((c) => c.units.some(isHit))
  const hits = hit.flatMap((c) => c.units.filter(isHit))
  const rest = left.filter((c) => !hit.includes(c))
  if (rest.length === 0) return hits
  // 그 항목만의 이름이 질문에 있으면 그것만
  const others = rest.flatMap(wordsOf).map(plainOf)
  if (hit.every((c) => wordsOf(c).some((w) => [...w].length >= 2 && says(w) && !others.includes(plainOf(w))))) return hits
  // '평일 한 번' · '토요일 한 번' 줄의 전신 냉각: 조건만 다른 같은 항목이다
  const heads = unique(hits.map((u) => u.row?.head ?? ''))
  const row = heads.length === 1 && heads[0] !== '' && says(heads[0]) ? left.flatMap((c) => c.units).filter((u) => u.row?.head === heads[0]) : []
  return row.length > hits.length ? row : []
}

/** AI가 고른 항목을 코드가 다시 본 것. 맞대기에서 금액이 다를 때 금액 없이 할 말을 정한다. own은 맞는 금액 자리(없으면 빈 목록) */
export function tellChoice(question: string, picked: readonly Choice[], all: readonly Choice[], called = '', heard = called): { verdict: Verdict; own: Priced[] } {
  if (picked.length === 0) return { verdict: notFound(question, [], called), own: [] }
  const { asked, plain, says, together, fits, fitting } = rulesOf(question, all, called, heard)
  const same = (a: string) => (b: string) => plainOf(a) === plainOf(b)
  const back = (choices: readonly Choice[]) => ({ verdict: askAgain(question, unique([...choices, ...choices.flatMap(kin)]).flatMap((c) => c.units), called), own: [] })
  const tell = (choices: readonly Choice[]) => {
    const own = choices.flatMap((c) => c.units)
    return { verdict: tellUnits(question, own, called), own }
  }

  /** 이름의 낱말을 나눠 가졌고 질문의 조건에도 맞는 다른 항목(국문 소견서 ↔ 영문 소견서) */
  const kin = (one: Choice) => {
    const mine = wordsOf(one)
    return all
      .filter((o) => one.units[0].row && o.units[0].row && keyOf(o) !== keyOf(one) && wordsOf(o).some((w) => mine.some(same(w))))
      .flatMap((o) => (o.units.some(fits) ? [{ ...o, units: o.units.filter(fits) }] : []))
  }
  let left = fitting(picked)
  if (left.length === 0) {
    // '소견서'처럼 흔한 말로만 물어 정할 수 없는 것은 되묻고, 물은 이름이 고른 것에 없거나 조건이 어긋난 것은 못 찾은 것이다
    const items = picked.flatMap((c) => c.units).map((u) => `${u.own} | ${u.around} | ${u.row ? '' : u.quotes.join(' ')}`).join(' | ')
    const vague = picked.some((c) => c.units.some(fits)) && (called === '' ? nounsOf(asked).every(isBroad) : missing(nounsOf(called), items).length === 0)
    return vague ? back(picked) : { verdict: notFound(question, picked.flatMap((c) => c.units), called), own: [] }
  }

  // 한 꼭지의 이어진 문장(10시까지는 무료, 그 뒤에는 얼마)은 함께 보인다
  const oneText = left.every((c) => !c.units[0].row && c.units[0].section.id === left[0].units[0].section.id)
  if (left.length > 1 && oneText) return tell(left)
  if (left.length > 1) {
    // 이름에 물은 말이 든 것만 남긴다. 둘을 함께 물었으면 나란히 답한다
    const words = left.map(wordsOf)
    const hits = words.map((own) => own.filter((w) => [...w].length >= 2 && says(w) && !words.every((o) => o.some((x) => plainOf(x) === plainOf(w)))).length)
    if (together && hits.filter((h) => h > 0).length > 1) return tell(left.filter((_, i) => hits[i] > 0))
    const most = Math.max(...hits)
    if (most > 0) left = left.filter((_, i) => hits[i] === most)
    if (left.length > 1) return back(left)
  }
  const [one] = left
  // 이름이 닮은 다른 항목이 있는데 물은 말로 가를 수 없으면 되묻는다
  const twins = kin(one).filter((o) => {
    // '소견서'를 물었고 바로 그 이름을 골랐으면, 묻지 않은 말이 더 붙은 '영문 소견서'와 헷갈린 것이 아니다
    const more = wordsOf(o).filter((w) => !wordsOf(one).some(same(w)))
    if (more.length > 0 && wordsOf(one).every((w) => wordsOf(o).some(same(w)))) return more.some(says)
    const theirs = [...wordsOf(o), ...placeOf(o)]
    return ![...wordsOf(one), ...placeOf(one)].filter((w) => !theirs.some(same(w))).some(says)
  })
  // 해나 때만 다른 표의 같은 이름이면 표 이름을 붙여 함께 보인다
  const when = twins.every((o) => timeless(o) === timeless(one))
  return when ? tell([one, ...twins.map((o) => narrowed(o, says, plain))]) : back([one])
}
