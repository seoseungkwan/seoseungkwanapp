import { todayInKorea } from '@/lib/analytics/dates'
import { josa } from '@/lib/calendar/josa'
import type { Cite, IndexedSection, Verdict } from '@/types/mediai'
import { numbersIn } from './check'
import { askedItem, asksMore, asksPrice, bodiesIn, bothWithout, countUp, extraOf, isBroad, kept, kindOf, matchEvents, matchTimes, maybeWithout, measuresIn, missing, nounsOf, otherCount, otherShape, plainOf, unlike, withoutIn, type Asked } from './item'
import { withoutOrders } from './prompt'
import { sentences } from './text'
import { cellsOf, MONEY, PRICE_HEAD, pricedOf, type Cell, type Priced } from './units'

// 가격 질문은 AI보다 코드가 먼저 본다 (spec mediai design.md 5절, AC-13003.7 · AC-13003.8).
// 물은 말이 모두 근거에 있고, 근거 이름에 묻지 않은 말이 없고, 조건 · 일이 맞을 때만 값을 말한다.
// 하나라도 어긋나면 금액 없이 되묻거나 확인하지 못했다고 한다

/** 한 답에 늘어놓는 줄 수. 넘으면 되묻는다 */
const SHOW_MAX = 6
/** 서버가 받는 근거 꼭지 수(mediai_answer) */
const HOMES = 4
const QUOTES = 4
const NAMES_MAX = 8
const NEAR_MAX = 5
const ANSWER_MAX = 1000

const unique = <T>(list: readonly T[]) => [...new Set(list)]

// ── 물은 항목의 자리 찾기 ──────────────────────────────

type Found = {
  asked: Asked
  /** 물은 바로 그 항목의 값 */
  exact: Priced[]
  /** 물은 말은 다 있지만 묻지 않은 말도 든 것(주사 → 독감 주사) */
  close: Priced[]
  /** 이름이 닿지만 조건 · 일 · 말이 다른 것 */
  near: Priced[]
}
type Fit = { unit: Priced; extra: string[]; told: boolean; mild: boolean; short: boolean }

const BRACKETS = /\([^)]*\)|\[[^\]]*\]/g
const unwrapped = (text: string) => text.replace(BRACKETS, ' ')
/** 괄호 속 말. '단단한 것'처럼 꾸미는 말도 센다 */
const insideOf = (text: string) => {
  const inside = (text.match(BRACKETS) ?? []).join(' ')
  return unique([...nounsOf(inside), ...(inside.match(/[가-힣]{2,}(?:한|운|은|는)(?=\s|\))/g) ?? [])])
}

/** 셈을 견줄 글. '맞는 횟수: 두 번' · '걸리는 시간: 15분'은 항목을 가르는 셈이 아니다 */
export const countedIn = ({ own, value, row }: Priced) =>
  row ? [row.name, row.head, ...row.more.filter((c) => !/걸리|맞는|받는|소요|권장|필요|간격|주기/.test(c.head)).map((c) => c.text), value].join(' | ') : own
/** 표의 나머지 칸 가운데 항목을 가르는 칸인가(걸리는 날 · 담당은 아니다) */
const SIDE_HEAD = /걸리|시간|담당|자리|위치|보관|번호|누가|준비|횟수|기간|날/
const headOf = (unit: Priced) => unit.row?.head ?? ''
/** 표의 항목 이름. 묶음 칸(예방접종 | 독감)을 빼고도 물은 이름이 다 있으면 항목 칸만 본다 */
function nameOf(unit: Priced, names: readonly string[]): string {
  if (!unit.row) return unit.own
  const { name, group, head } = unit.row
  const item = name.slice(group.length).trim()
  // '밴드형' · '어깨'는 혼자 서는 이름이 아니다(발목 보조기 밴드형 · 충격파 어깨)
  if (group === '' || nounsOf(item).length === 0 || /(?:형|용|타입|것)$/.test(item) || bodiesIn(item).join('') === plainOf(item)) return name
  return nounsOf(group).length === 0 || (names.length > 0 && missing(names, `${item} | ${head}`).length === 0) ? item : name
}
/** 이름이 앞부분이라도 닿나(독감약 ↔ 독감 주사). 못 찾았을 때 알려 줄 것을 고른다 */
const touches = (unit: Priced, names: readonly string[]) => {
  const nouns = nounsOf(unit.own).map((n) => [...plainOf(n)])
  return names.some((name) => {
    if (isBroad(name)) return false
    const word = [...plainOf(name)]
    return missing([name], unit.own).length === 0 || nouns.some((n) => n.length >= 2 && word.length > 2 && (word.join('').startsWith(n.join('')) || n.slice(0, 3).join('') === word.slice(0, 3).join('')))
  })
}
/** 물은 양(3시간 · 12장)에 따라 달라지는 규칙을 적은 자리인가. '30분에 7만 원, 60분에 12만 원'은 규칙이 아니라 종류다 */
const isRule = ({ told, quotes, row }: Priced, counts: readonly string[]) => {
  const text = countUp(row ? told : `${told} ${quotes.join(' ')}`)
  const here = measuresIn(text)
  const units = measuresIn(counts.join(' ')).map((m) => m.unit)
  if (units.length < counts.length || !units.every((u) => here.some((m) => m.unit === u) || text.includes(`${u}당`))) return false
  return /까지|부터|넘|마다|이상|초과|뒤로|당\s/.test(text) || here.some((m) => m.to === Infinity) || new Set(text.match(/\d+(?:분|시간)에/g) ?? []).size === 1
}

/** 빼고 물은 말이 이 자리에 있나(조영제 없이 ↔ MRI(조영제)). 제목의 말은 같은 꼭지의 줄들이 그 말로 갈리지 않을 때만 본다 */
/** 물은 것과 똑같이 뺀 값이 같은 꼭지에 따로 적혀 있으면(초음파 없이 하면 8만 원) 보통 값은 물은 것이 아니다 */
const hasOwn = (question: string, unit: Priced, all: readonly Priced[]) => {
  // '수면 없이 하면 위내시경은 6만 원이고 대장내시경은 10만 원'의 뒤 마디도 수면 없는 값이다
  const scope = ({ told, before, row }: Priced) => (row ? told : `${told} | ${before}`)
  if (withoutIn(question).length === 0 || bothWithout(question, scope(unit)).length > 0) return false
  const names = nounsOf(kept(question))
  const whole = (u: Priced) => `${u.told} | ${u.around}`
  // 이 줄이 물은 이름을 스스로 가졌으면 상대도 스스로 가져야 같은 항목이다(제목 'MRI · CT 값')
  const mine = missing(names, unit.told).length === 0
  const same = (o: Priced) => (mine ? missing(names, o.told).length === 0 || nounsOf(kept(o.own)).every((n) => names.some((name) => plainOf(name).startsWith(plainOf(n).replace(/[은는]$/, '')))) : missing(names, whole(o)).length <= missing(names, whole(unit)).length)
  return all.some((o) => o !== unit && o.section.id === unit.section.id && (bothWithout(question, scope(o)).length > 0 || maybeWithout(question, o.told)) && same(o))
}
/** 같은 꼭지에서 이 자리를 뺀 나머지 글. 열 이름(병실: 2인실)은 그 이름을 따로 말한 것이 아니라 뺀다 */
export const restOf = ({ quotes, section }: Priced) => quotes.reduce((text, quote) => text.replace(quote, ' '), section.body).replace(/(^|,\s)[^:,\n]{1,30}:\s/gm, '$1')
const ACTS = [/취소|노쇼/, /변경|바[꾸꿔꿀뀌껴]|미루|미뤄/, /환불/, /재발급|다시\s?떼/, /분실|잃어/]
/** 물은 일(취소)이 제목에만 있고 이 줄은 항목만 말하는데(도수는 9만 원이다) 그 일은 다른 글에 따로 적혀 있나. 그 줄이 취소 값인지 치료 값인지 글자로는 몰라 코드만으로는 답하지 않는다 */
const toldApart = (question: string, unit: Priced) => {
  const acts = ACTS.filter((act) => act.test(question))
  // '취소는 아니고 시간만 바꾸겠대'처럼 여럿이 나오면 하나라도 이 줄의 일이면 된다
  return acts.some((act) => act.test(restOf(unit))) && !acts.some((act) => act.test(unit.told)) && nounsOf(unit.own).some((n) => missing([n], question).length === 0)
}
export const takenOut = (question: string, unit: Priced, all: readonly Priced[]): boolean =>
  hasOwn(question, unit, all) ||
  unlike(question, unit.told) ||
  (unlike(question, unit.around) && !all.some((o) => o.section.id === unit.section.id && withoutIn(question).some((w) => missing([w], o.own).length === 0)))
/** 글에서 앞 마디가 말한 몸 이름. 이 마디가 스스로 몸을 말하거나 '도수치료는'처럼 새로 말을 꺼내지 않았을 때만 */
const STARTS = /(?<!것|거|경우|때)(?:은|는)(?:\s|$)/
/** 제 주어(…은 · …는)가 있는 문장인가 (specs/mediai-chat AC-13905.2 ④) */
export const ownSubject = (line: string): boolean => STARTS.test(line)
export const bodiesOf = ({ own, before, around, row }: Priced): string[] => [bodiesIn(own), row || STARTS.test(own) ? [] : bodiesIn(before), bodiesIn(around)].find((b) => b.length > 0) ?? []

/** 제목 · 표 이름 가운데 빌려 온 말이 든 토막 */
const partsWith = (around: string, words: readonly string[]) => around.split(/ \| | > /).filter((part) => words.some((w) => missing([w], part).length === 0)).join(' | ')

/** 항목 값과 따로 받는 돈 · 일 */
export const APART_FEE = /^(?:배송|택배|등기|우편|예약금|보증금|위약금|수수|판독|상담|복사|cd|시디)/i

/** 자리 하나를 질문과 견준다. 'near'는 이름만 닿는 것, null은 남의 것 */
function fit(unit: Priced, asked: Asked, all: readonly Priced[], year: number): Fit | 'near' | null {
  const { names, kind } = asked
  const no = touches(unit, names) ? 'near' : null
  if (takenOut(asked.question, unit, all) || toldApart(asked.question, unit)) return no
  // 글은 금액 뒤에 적힌 말도 그 마디의 것이다(4만 원 안에서 케이크를 산다)
  let lost = missing(names, unit.row ? unit.own : `${unit.own} | ${unit.value}`)
  // 어깨 충격파 ↔ 충격파: 자리를 나눠 적지 않은 치료 · 촬영은 그 값이 어깨 값이다
  const anywhere = lost.length > 0 && lost.length < names.length && lost.every((n) => bodiesIn(n).join('') === plainOf(n)) && bodiesOf(unit).length === 0 && !/주사|보조기|수술|깁스|기브스/.test(`${unit.own} ${names.join(' ')} ${plainOf(unit.own)}`)
  if (anywhere) lost = []
  if (missing(lost, unit.around).length > 0) return no
  // 판독 · 예약금 · 배송비처럼 따로 받는 것을 물었는데 제목에만 있으면, 이 줄이 적은 것(MRI · 도수)의 값은 물은 것이 아니다
  const last = names.at(-1)
  if (last !== undefined && lost.includes(last) && lost.length < names.length && APART_FEE.test(last)) return 'near'
  // 목 보조기 ↔ 손목 보조기: 글자가 들어 있어도 몸 이름이 다르면 다른 항목이다
  const bodies = bodiesIn(names.join(' | '))
  const here = bodiesIn(unit.own)
  if (bodies.length > 0 && here.length > 0 && !bodies.some((b) => here.includes(b))) return no

  // 갈래(주사 · 검사)가 다르면 이름이 같아도 다른 항목이다. 이름만 적은 줄(독감 | 4만 원)은 제목의 갈래를 본다
  const scan = kind === '검사' && names.some((n) => /초음파|엑스레이|mri|ct|골밀도/.test(plainOf(n)))
  if (kind !== '' && !scan) {
    const here = kindOf(unit.own) || (plainOf(unit.around).includes(kind) ? kind : kindOf(unit.around))
    if (here !== kind && (here !== '' || names.length === 0 || kind === '검사')) return no
  }

  const head = headOf(unit)
  const nouns = nounsOf(unwrapped(unit.row ? `${nameOf(unit, names)} ${head.replace(PRICE_HEAD, ' ')}` : unit.own))
  // 체성분 검사(인바디): 괄호 안이 딴 이름이면 그 이름으로 물은 것도 이 항목이다. 부위를 적은 괄호는 아니다
  const called = (unit.row ? nameOf(unit, names) : '').match(BRACKETS)?.some((b) => bodiesIn(b).length === 0 && plainOf(b).replaceAll('|', '') === names.map(plainOf).join(''))
  // '초음파 없이 하면'의 초음파는 물을 때도 뺀 말이다
  const cut = bothWithout(asked.question, unit.told)
  let extra = called ? [] : extraOf(nouns, asked).filter((n) => cut.length === 0 || missing([n], cut.join(' | ')).length > 0)
  // 고관절 초음파 ↔ 초음파 사진 출력
  if (anywhere && extra.length > 0) return no
  const siblings = all.filter((o) => o !== unit && o.section.title === unit.section.title && o.quotes[o.quotes.length - 1] !== unit.quotes[unit.quotes.length - 1])
  const title = partsWith(unit.around, [...(lost.length > 0 ? lost : names), kind].filter(Boolean))
  const borrowed = lost.length > 0 || (names.length === 0 && kindOf(unit.own) === '')
  if (borrowed) {
    // 이름이 제목에만 있다. 줄이 다른 것을 말하거나, 같은 제목의 다른 줄이 그 이름을 따로 가지면 이 줄의 것이 아니다
    if (names.length > 0 && siblings.some((o) => missing(names, o.own).length < lost.length)) return no
    if (names.length > 0 && extra.length > 0 && (kind === '' || kindOf(unit.own) !== kind)) return no
    extra = unique([...extra, ...extraOf(nounsOf(title), asked)])
  } else if (names.every(isBroad) && missing([...names, kind].filter(Boolean), unit.around).length === 0) {
    // 흔한 말만 물었으면 제목에 남는 말도 종류다(제목 '영어 진단서', 줄 '진단서 | 2만 원')
    extra = unique([...extra, ...extraOf(nounsOf(title), asked).filter((t) => !siblings.some((o) => missing([t], o.own).length === 0))])
  }

  const context = `${unit.before} | ${unit.around}`
  const events = [matchEvents(asked.text, unit.told, context), ...(borrowed ? [matchEvents(asked.text, title, `${unit.told} | ${context}`)] : [])]
  const times = matchTimes(asked.text, [unit.told, unit.before, unit.around], year)
  if (events.includes('other') || times === 'other' || times === 'lacks' || otherCount(asked.text, countedIn(unit)) || otherShape(asked.text, unit.own)) return 'near'
  const where = plainOf(`${unit.told} | ${unit.around}`)
  const years = asked.counts.filter((c) => /^20\d\d년$/.test(plainOf(c)))
  if (years.some((c) => !where.includes(plainOf(c)) && /20\d\d년/.test(where))) return 'near'
  return { unit, extra, told: times === 'told', mild: events.includes('mild'), short: missing(asked.counts.filter((c) => !years.includes(c)), `${unit.told} | ${unit.around}`).length > 0 }
}

/** 종류를 가르지 않고 꾸미기만 하는 말 */
const DRESS = /^(?:맞춤|일반|기본|보통|정품|국산|수입|일회용|휴대용|원내|종합)+$/

function look(question: Asked, names: readonly string[], all: readonly Priced[], year: number): Found {
  const asked = { ...question, names: unique(names) }
  const broad = asked.names.every(isBroad)
  const fits: Fit[] = []
  const near: Priced[] = []
  for (const unit of all) {
    const got = fit(unit, asked, all, year)
    if (got === 'near') near.push(unit)
    else if (got) fits.push(got)
  }
  const pool = fits.filter((f) => !f.short)
  const close = pool.filter((f) => f.extra.length > 0).map((f) => f.unit)
  let exact = pool.filter((f) => f.extra.length === 0)
  // '깔창' → 맞춤 깔창 하나뿐이면 그 이름을 붙여 답한다. 꾸미는 말이 아니면(신경 주사 ← 교감 신경 주사) 되묻는다
  if (exact.length === 0 && pool.length > 0 && !broad) {
    const called = unique(pool.map((f) => nounsOf(unwrapped(nameOf(f.unit, asked.names))).map(plainOf).join('')))
    const item = asked.names.map(plainOf).join('')
    if (called.length === 1 && called[0].endsWith(item) && DRESS.test(called[0].slice(0, -item.length))) exact = pool
  }
  // 물은 시간 · 횟수가 근거에 없으면 규칙을 적은 자리를 보인다(주차 3시간 ← 30분에 1천 원)
  if (pool.length === 0 && fits.length > 0) {
    const plain = fits.filter((f) => f.extra.length === 0)
    const homes = plain.filter((f) => isRule(f.unit, asked.counts)).map((f) => f.unit.section.title)
    exact = plain.filter((f) => homes.includes(f.unit.section.title))
    if (exact.length === 0) near.push(...fits.map((f) => f.unit))
  }
  if (exact.some((f) => !f.mild)) exact = exact.filter((f) => !f.mild)
  if (exact.some((f) => f.told)) exact = exact.filter((f) => f.told)
  const units = exact.map((f) => f.unit)

  // 괄호 속 설명이 갈리면(단단한 것 · 부드러운 것) 물은 것만 남기고, 안 밝혔으면 되묻는다
  const inside = (u: Priced) => [...insideOf(`${nameOf(u, asked.names)} ${headOf(u)}`), ...(u.row?.more ?? []).filter((c) => c.head !== '' && !SIDE_HEAD.test(c.head)).flatMap((c) => nounsOf(c.text))]
  const hit = units.filter((u) => bothWithout(asked.question, u.told).length > 0 || extraOf(inside(u), asked).length < inside(u).length)
  if (hit.length > 0) return { asked, exact: hit, close, near }
  const split = new Set(units.map((u) => inside(u).map(plainOf).join())).size > 1
  const kinds = asked.kind === '' && new Set(units.map((u) => kindOf(u.own)).filter(Boolean)).size > 1
  const usual = broad && !/일반|기본|진료/.test(asked.text) && units.some((u) => /일반|기본|진료/.test(nameOf(u, asked.names)))
  return split || kinds || usual ? { asked, exact: [], close: [...units, ...close], near } : { asked, exact: units, close, near }
}

/** 사정에 적힌 말까지 맞는 자리를 먼저 찾고, 없으면 물은 항목만으로 찾는다 */
function find(part: Part, sections: readonly IndexedSection[]): Found {
  const all = pricedOf(sections)
  const asked = askedItem(part.text, knownIn(all))
  const year = Number(todayInKorea().slice(0, 4))
  const asides = asked.asides.filter(knownIn(all))
  if (asides.length > 0) {
    const both = look(asked, [...asides, ...asked.names], all, year)
    if (both.exact.length > 0) return both
  }
  return look(asked, asked.names, all, year)
}
/** 메뉴얼의 금액 자리에 나오는 이름인가 */
function knownIn(all: readonly Priced[]) {
  const book = unique(all.flatMap((u) => [u.own, u.around])).join(' | ')
  return (word: string) => missing([word], book).length === 0
}

// ── 답 글 ─────────────────────────────────────────────

/** 같은 꼭지의 근거는 하나로 묶는다 */
function citesFrom(units: readonly Priced[]): Cite[] {
  const byId = new Map<string, string[]>()
  for (const u of units) byId.set(u.section.id, unique([...(byId.get(u.section.id) ?? []), ...u.quotes]))
  return [...byId].map(([id, quotes]) => ({ id, quotes }))
}
const cellText = (c: Cell) => (c.head ? `${c.head}: ${c.text}` : c.text)

/** 표 줄을 그대로 읽어 적는다 */
function readRows(units: readonly Priced[], names: readonly string[]): string {
  const rows = units.map((u) => ({ ...u.row!, name: nameOf(u, names), value: u.value, around: u.around, line: u.quotes[0] }))
  const [one] = rows
  if (rows.length === 1) {
    const head = one.head === '' ? '가격' : one.head
    const plain = (one.head === '' || PRICE_HEAD.test(one.head)) && /(?:원|무료)$/.test(one.value)
    const main = plain ? `${one.name} ${head}${josa(head, '은/는')} ${one.value}${one.value.endsWith('원') ? '이에요' : '예요'}.` : `${one.name}${one.head === one.name ? '' : ` ${head}`}: ${one.value}`
    return [main, ...[...one.more, ...one.notes].map(cellText)].join('\n')
  }
  // 줄 하나의 여러 칸(평일 · 토요일)
  if (new Set(rows.map((r) => `${r.line}${r.name}`)).size === 1) return [one.name, ...rows.map((r) => `${r.head}: ${r.value}`), ...[...one.more, ...one.notes].map(cellText)].join('\n')
  // 줄마다 다른 조건만 이름 뒤에 붙인다
  const differ = (pick: (r: (typeof rows)[number]) => string) => new Set(rows.map(pick)).size > 1
  const labels = rows.map((r) =>
    [r.name, ...r.more.filter((c) => differ((x) => x.more.find((m) => m.head === c.head)?.text ?? '')).map((c) => c.text), ...(differ((x) => x.head) ? [r.head] : [])].filter(Boolean).join(' '),
  )
  return rows
    .map((r, i) => {
      const twin = labels.filter((l) => l === labels[i]).length > 1
      const note = r.notes.map((n) => ` (${cellText(n)})`).join('')
      return twin ? `${labels[i]} ${r.head || '가격'}: ${r.value} (${r.around.split(' | ').pop()})${note}` : `${labels[i]}: ${r.value}${note}`
    })
    .join('\n')
}

/** 앞 문장에 이어지는 조건 */
const FOLLOWS = /^(?:다만|단,|단\s|그래도|예외|이때|그때|넘으면|그보다|그\s?외|그\s?(?:뒤|후|전|다음)|이후)/
/** '그 뒤에 취소하면 1만 8천 원'은 앞 문장의 일을 잇는다. 금액이 있어도 함께 보인다 */
const GOES_ON = /^(?:그\s?(?:뒤|후|전|다음)|이후)/
/** 문장은 고쳐 쓰지 않고 그대로 보인다. 다른 항목의 금액이 섞인 문장은 그 마디만이다 */
function readText(units: readonly Priced[], asked: Asked): Cite[] {
  return citesFrom(units).map(({ id, quotes }) => {
    const body = sentences(withoutOrders(units.find((u) => u.section.id === id)!.section).body)
    const at = (quote: string) => body.findIndex((s) => s.includes(quote))
    const next = body[Math.max(...quotes.map(at)) + 1]
    // 이어 온 앞 문장이 묻지 않은 일의 돈(취소 3만 원)이면 뺀다
    const mine = quotes.filter((q) => !MONEY.test(q) || units.some((u) => u.quotes[u.quotes.length - 1] === q) || matchEvents(asked.text, q, '') !== 'other')
    const all = unique([...mine, ...(next && FOLLOWS.test(next) && (GOES_ON.test(next) || amountsIn(next).length === 0 || extraOf(nounsOf(next), asked).length === 0) ? [next] : [])])
    return { id, quotes: all.filter((q) => !all.some((o) => o !== q && o.includes(q))).sort((a, b) => at(a) - at(b)) }
  })
}

/** 금액 없이 항목 이름만 보일 때의 글 */
function labelOf(unit: Priced, names: readonly string[]): string {
  if (!unit.row) {
    // own은 '무엇은' + '영어로'로 모은 글이다. 원문에 적힌 차례로 되돌린다
    const from = `${unit.before} ${unit.value}`
    const own = unique(unit.own.split(/\s+/))
      .sort((a, b) => from.lastIndexOf(a) - from.lastIndexOf(b))
      .map((w) => w.replace(/(?<=[가-힣]{2})(?:이|가)$|(?<=[가-힣])(?:은|는|도|을|를)$/, ''))
      .join(' ')
    // 흩어진 말을 모은 조각이면 이름으로 읽히지 않는다. 꼭지 제목의 끝 이름을 쓴다
    return nounsOf(own).length > 0 && unit.quotes.join(' ').includes(own) ? own : unit.section.title.split(' > ').pop()!
  }
  const name = nameOf(unit, names)
  const full = nounsOf(name).length === 0 ? `${unit.section.title} ${name}` : name
  const head = headOf(unit)
  return head === '' || head === name || PRICE_HEAD.test(head) || nounsOf(head).length === 0 ? full : `${full} ${head}`
}

const askBack = (asked: Asked, units: readonly Priced[]): Verdict => {
  const names = unique(units.map((u) => labelOf(u, asked.names)))
  return {
    kind: 'ask',
    answer: `어떤 ${asked.shown}인지 함께 적어 다시 물어봐 주세요. 매뉴얼에 가격이 있는 것: ${names.slice(0, NAMES_MAX).join(', ')}${names.length > NAMES_MAX ? ' 등' : ''}`,
    cites: [],
  }
}

const lost = (asked: Asked, near: readonly Priced[]): Verdict => {
  const names = unique(near.map((u) => labelOf(u, asked.names))).slice(0, NEAR_MAX)
  const said = `현재 매뉴얼에서 ${asked.shown} 가격을 확인하지 못했습니다.`
  return { kind: 'none', answer: names.length > 0 ? `${said}\n이름이 비슷한 것 가운데 가격이 있는 것: ${names.join(', ')}` : said, cites: [] }
}

const UNSURE: Verdict = { kind: 'none', answer: '현재 매뉴얼에서 물어보신 가격을 확인하지 못했습니다.', cites: [] }
/** 찾은 것을 답 글로. 여러 꼭지의 글에 흩어져 있으면 null(AI가 고른다) */
function say({ asked, exact, close, near }: Found): Verdict | null {
  if (asked.names.length === 0 && asked.kind === '') return UNSURE
  if (exact.length === 0) {
    if (close.length > 0) return askBack(asked, close)
    return lost(asked, near)
  }
  return shown(asked, exact)
}

/** 자리들의 금액을 답 글로. 글이 여러 꼭지에 흩어져 있으면 null */
function shown(asked: Asked, exact: readonly Priced[]): Verdict | null {
  const rows = exact.filter((u) => u.row)
  const written = readText(exact.filter((u) => !u.row), asked)
  const homes = unique(exact.map((u) => u.section.id)).length
  if (rows.length === 0) {
    if (homes > HOMES || written.flatMap((c) => c.quotes).length > QUOTES) return null
    const answer = `메뉴얼에는 이렇게 적혀 있어요: ${written.map((c) => `“${c.quotes.join(' ')}”`).join('\n')}`
    return answer.length > ANSWER_MAX ? null : { kind: 'answer', answer, cites: written }
  }
  if (rows.length > SHOW_MAX || homes > HOMES) return askBack(asked, rows)
  // 표 밖에 그 항목의 값을 또 적은 문장이 있으면(값이 오름 · 예외) 함께 보인다
  const also = written.slice(0, 2)
  const answer = [readRows(rows, asked.names), ...also.map((c) => `메뉴얼에는 이 말도 있어요: “${c.quotes.join(' ')}”`)].join('\n')
  return answer.length > ANSWER_MAX ? askBack(asked, rows) : { kind: 'answer', answer, cites: together([...citesFrom(rows), ...also]) }
}

// 로컬 AI가 고른 자리(choose.ts)의 답 글. 사정이 긴 질문은 통째로 이름으로 쓰지 않고 AI가 적은 이름(called)을 쓴다
const CALLED_MAX = 14
const PRICE_END = /(?:^|\s*)(?:값|가격|비용|요금|금액|단가|수수료|얼마\S*)$/
const calledIn = (question: string, units: readonly Priced[], called: string, other: string): Asked => {
  const asked = askedItem(question, knownIn(units))
  const name = called.replace(PRICE_END, '')
  const shown = called === '' && asked.bare ? asked.shown : name
  return { ...asked, shown: shown !== '' && [...shown].length <= CALLED_MAX ? shown : other }
}
export const tellUnits = (question: string, units: readonly Priced[], called: string): Verdict => shown(calledIn(question, units, called, '것'), units) ?? askAgain(question, units, called)
export const askAgain = (question: string, units: readonly Priced[], called: string): Verdict => askBack(calledIn(question, units, called, '것'), units)
/** near는 AI가 골랐지만 어긋난 자리. 금액 없이 이름만 보인다 */
export const notFound = (question: string, near: readonly Priced[], called: string): Verdict => lost(calledIn(question, near, called, '물어보신'), near)

const together = (cites: readonly Cite[]): Cite[] => {
  const byId = new Map<string, string[]>()
  for (const c of cites) byId.set(c.id, unique([...(byId.get(c.id) ?? []), ...c.quotes]))
  return [...byId].map(([id, quotes]) => ({ id, quotes }))
}

// ── 둘을 함께 물을 때 ──────────────────────────────────

const JOIN = /([\p{L}\p{N}]{2,}?)(?:이랑|랑|하고|와|과|,|\s?및|\s?\/|\s?\+|\s?&)\s+(?=[\p{L}\p{N}])/gu
const JOIN_ANY = new RegExp(JOIN.source, 'u')
const TAIL = /보조기|진단서|확인서|증명서|소견서|초음파|주사|접종|백신|치료|충격파|검사|엑스레이|MRI|CT|깁스/i
/** '한 번에 얼마고 12번 끊으면 얼마' */
const TWICE = /^(.*얼마)(?:이?고|이?며)[,\s]+(.*얼마.*)$/
/** 뒤쪽이 앞에 말한 항목의 셈만 바꾼 물음인가(12번 끊으면 얼마) */
const MORE = /^\s*(?:\d+|한|두|세|네|다섯|열)\s?(?:번|회|장|개|통|시간|분)[을를씩]?\s(?:더\s)?(?:끊|떼|하|맞|받|쓰)[가-힣]{0,3}\s얼마[가-힣]*[?]?\s*$/
/** leans = 항목을 적지 않아 앞에서 물은 항목을 이어받은 물음 */
type Part = { text: string; leans?: true }
/** 항목 이름이 든 글인가 */
const named = (part: string, known: (word: string) => boolean) => {
  const { names, kind } = askedItem(part, known)
  return names.length > 0 || kind !== ''
}
/** '진단서랑 소견서 얼마예요' → 둘. 뒤에만 적힌 흔한 말은 앞에도 붙인다(손목이랑 발목 보조기) */
function partsOf(question: string, sections: readonly IndexedSection[]): Part[] {
  const text = question.normalize('NFKC')
  // '파상풍이랑 백일해 같이 된 주사'는 하나의 이름이다
  if (JOIN_ANY.test(text) && find({ text }, sections).exact.length > 0) return [{ text }]
  const twice = TWICE.exec(text)
  const known = knownIn(pricedOf(sections))
  if (twice) {
    const front = partsOf(twice[1], sections)
    const { names, kind } = askedItem(twice[2], known)
    if (names.length > 0 || kind !== '') return [...front, ...partsOf(twice[2], sections)]
    // '한 번에 얼마고 12번 끊으면 얼마'의 뒤쪽은 앞에 말한 항목이다
    const item = askedItem(twice[1].replace(/\d+\s?(?:회|번)|(?:한|두|세)\s?번/g, ' '), known).shown
    return [...front, { text: `${item} ${twice[2]}`, leans: true }]
  }
  const parts: string[] = []
  let from = 0
  for (const m of text.matchAll(JOIN)) {
    if (!named(m[1], known) || !(known(m[1]) || TAIL.test(m[1])) || !named(text.slice(m.index + m[0].length), known)) continue
    parts.push(text.slice(from, m.index + m[1].length))
    from = m.index + m[0].length
  }
  const last = text.slice(from)
  const tail = TAIL.exec(last)?.[0] ?? ''
  return [...parts.map((p) => `${TAIL.test(p) || tail === '충격파' ? p : `${p} ${tail}`} 얼마`), last].map((part) => ({ text: part }))
}

/** 여러 답을 하나로. 하나라도 답이 있으면 답이고, 나머지는 못 찾은 까닭을 그대로 적는다 */
function join(said: readonly Verdict[]): Verdict {
  if (said.length === 1) return said[0]
  const kind = said.some((v) => v.kind === 'answer') ? 'answer' : said.some((v) => v.kind === 'ask') ? 'ask' : 'none'
  return { kind, answer: said.map((v) => v.answer).join('\n').slice(0, ANSWER_MAX), cites: together(said.flatMap((v) => v.cites)).slice(0, HOMES) }
}

// ── 밖에서 부르는 것 ───────────────────────────────────

/** 가격 질문의 답. null이면 가격 질문이 아니거나, 다른 것도 함께 물었거나, 글을 이해해야 해서 AI에게 묻는다 */
export function priceAnswer(question: string, sections: readonly IndexedSection[]): Verdict | null {
  if (!asksPrice(question) || asksMore(question)) return null
  return tell(partsOf(question, sections), sections)
}
/**
 * 질문의 가격 줄 (specs/mediai-chat design.md 5-3절). 물은 바로 그 항목의 자리(없으면 말이 더 붙은 자리)와 그 서로 다른 줄 · 문장.
 * 줄이 둘 이상이면(도수치료 40분 · 60분) 계산하지 않고 어느 것인지 되묻는다
 */
/** 물은 항목 바로 그 자리로 읽은 가격 줄 · 마디만(exact). 묻지 않은 말이 더 붙은 자리(close, 영문 진단서)는 넣지 않는다 — 계산 검사(AC-13905.2 ④)가 쓴다 */
export const pricedExact = (question: string, sections: readonly IndexedSection[]): Priced[] => find({ text: question }, sections).exact

export function pricedKinds(question: string, sections: readonly IndexedSection[]): { units: Priced[]; lines: string[] } {
  const { exact, close } = find({ text: question }, sections)
  const units = exact.length > 0 ? exact : close
  return { units, lines: unique(units.map((u) => u.quotes[0])) }
}

function tell(parts: readonly Part[], sections: readonly IndexedSection[]): Verdict | null {
  if (parts.length === 0) return null
  const found = parts.map((part) => find(part, sections))
  if (found.some(({ asked }) => asked.names.length === 0 && asked.kind === '')) return null
  const said = found.map((one) => {
    const verdict = say(one)
    return verdict?.kind === 'none' ? (spoken(one.asked, sections) ?? verdict) : verdict
  })
  return said.some((v, i) => v === null || (parts[i].leans && v.kind !== 'answer')) ? null : join(said as Verdict[])
}

/** '합의금이 얼마가 맞냐고 물으면 모른다고 한다'처럼 금액 없이 그 항목의 값을 말한 문장. 있으면 그대로 보인다 */
function spoken({ names, kind }: Asked, sections: readonly IndexedSection[]): Verdict | null {
  if (names.length === 0 || names.every(isBroad)) return null
  for (const section of sections)
    for (const line of sentences(withoutOrders(section).body))
      if (/얼마|가격|값(?!이\s?나)|비용|요금/.test(line) && /다[.]?$|요[.]?$/.test(line) && amountsIn(line).length === 0 && !/단위/.test(line) && missing([...names, kind].filter(Boolean), line).length === 0)
        return { kind: 'answer', answer: `메뉴얼에는 이렇게 적혀 있어요: “${line}”`, cites: [{ id: section.id, quotes: [line] }] }
  return null
}

/** 금액을 말하지 않은 답인가('합의금이 얼마냐고 물으면 모른다고 한다' 같은 문장) */
export const saysNoAmount = (verdict: Verdict): boolean => verdict.kind === 'answer' && amountsIn(verdict.answer).length === 0

/** 이름에 붙여 적은 조건이나 일('어린이독감' · '진단서재발급') */
const GLUED = /직원|가족|보호자|원장|어린이|소아|아동|유아|청소년|성인|어른|노인|임산부|평일|주말|요일|토욜|일욜|야간|저녁|밤|휴일|초진|재진|양쪽|한쪽|보험|수면|조영|취소|변경|환불|발급|분실|예약|대여|작년|올해|내년|옛/
/** 항목 이름 하나만 적은 글인가(횟수 · 분은 있어도 된다) */
function lone(text: string, known: (word: string) => boolean): boolean {
  const { bare, names, kind, shown } = askedItem(text, known)
  const words = (countUp(text).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !/^(?:\d(?!\d*년)|얼마)/.test(w))
  return bare && words.length === 1 && names.length === 1 && kind === '' && !isBroad(names[0]) && nounsOf(names[0]).length > 0 && bodiesIn(shown).length === 0 && !APART_FEE.test(names[0]) && !GLUED.test(words[0])
}
/** 어느 표의 줄인가(꼭지 · 소제목 · 열 이름). 열 이름이 적힌 표의 줄이 아니거나, 답에 안 적히는 묶음 칸(구분 · 분류)이 있으면 빈 글 */
function tableOf({ section, around, quotes, row }: Priced): string {
  const cells = row && row.group === '' && quotes.length === 1 ? cellsOf(quotes[0]) : null
  return cells && cells.every((c) => c.head !== '') ? [section.id, around, ...cells.map((c) => c.head)].join('|') : ''
}
/** 이름과 조건만 적은 짧은 질문인가. 이런 질문은 코드가 읽은 것을 그대로 믿고 AI를 부르지 않는다 */
export function isPlainAsk(question: string, sections: readonly IndexedSection[]): boolean {
  const known = knownIn(pricedOf(sections))
  const text = question.normalize('NFKC')
  const twice = TWICE.exec(text)
  if (!twice) return askedItem(question, known).bare
  // '한 번에 얼마고 12번 끊으면 얼마' · '파라핀은 얼마고 자기장은 얼마'. 앞에 적은 요일 · 나이 · 사람 · 일을 뒤쪽이 이어받는지,
  // 뒤에 적은 수선비가 어느 항목의 것인지 코드는 모른다. 이름만 적었고 둘 다 같은 표의 줄 하나씩일 때만 그대로 믿는다
  if (JOIN_ANY.test(text) || kept(text) !== text || withoutIn(text).length > 0 || !lone(twice[1], known) || !(MORE.test(twice[2]) || lone(twice[2], known))) return false
  const found = partsOf(question, sections).map((part) => find(part, sections).exact)
  const tables = unique(found.flat().map(tableOf))
  return tables.length === 1 && tables[0] !== '' && found.every((units) => unique(units.map((u) => u.row?.name)).length === 1)
}

/** AI 없이 답하는 가격 질문의 글. 짧은 질문은 코드가 읽은 값 그대로, 사정이 섞인 질문은 물은 것을 잘못 짚을 수 있어 금액 없이 찾은 이름만 보인다(AC-13003.8) */
export function priceFallback(question: string, sections: readonly IndexedSection[]): Verdict {
  const found = partsOf(question, sections).map((part) => find(part, sections))
  const said = join(found.map((one) => say(one) ?? askBack(one.asked, one.exact)))
  if (said.kind !== 'answer' || isPlainAsk(question, sections)) return said
  const names = unique(found.flatMap((one) => one.exact.map((u) => labelOf(u, one.asked.names)))).slice(0, NAMES_MAX)
  return { kind: 'ask', answer: `사정은 빼고 이름만 짧게 적어 다시 물어봐 주세요. 매뉴얼에 가격이 있는 것: ${names.join(', ')}`, cites: [] }
}

/** 자리에 적힌 금액들. 비고 칸의 옛 값('10월 전에는 8,200원')도 */
export const amountsOf = ({ value, row }: Priced): number[] => amountsIn([value, ...(row?.notes ?? []).map((n) => n.text)].join(' | '))
/** 글에 든 금액들(무료는 0). '130,000이에요'처럼 원을 빼고 적은 것도 센다 */
const LOOSE = new RegExp(`${MONEY.source}|\\d{1,3}(?:,\\d{3})+|\\d[\\d.]*\\s?만(?:\\s?\\d[\\d,.]*\\s?천?)?(?=이|은|을|에|\\s|$)`, 'g')
export const amountsIn = (text: string) => [...text.matchAll(LOOSE)].flatMap(([m]) => (/받/.test(m) ? [] : /무료|공짜/.test(m) ? [0] : numbersIn(m).slice(0, 1)))

/**
 * AI가 말한 금액의 근거 줄. 금액마다 물은 항목의 자리(own은 로컬 AI가 고르고 코드가 다시 본 것)에 있어야 하고, 하나라도 아니면 null(다른 항목의 값일 수 있다).
 * 다른 항목의 금액 줄은 근거에서 뺀다. 금액을 말하지 않았으면 받은 근거 그대로다
 */
export function ownPrice(question: string, answer: string, cites: readonly Cite[], sections: readonly IndexedSection[], own?: readonly Priced[]): Cite[] | null {
  const amounts = amountsIn(answer)
  if (amounts.length === 0) return [...cites]
  const all = pricedOf(sections)
  if (!asksPrice(question)) {
    // 값을 물은 것이 아니라도, 물은 이름이 하나도 없는 줄의 금액은 보내지 않는다
    const { names, asides } = askedItem(question, knownIn(all))
    const said = [...asides, ...names]
    const known = said.filter((n) => !isBroad(n) && knownIn(all)(n))
    const words = known.length > 0 ? known : said
    const bodies = bodiesIn(question)
    const told = all.filter((u) => amountsIn(`${u.value} ${u.quotes.join(' ')}`).some((n) => amounts.includes(n)))
    const mine = (u: Priced) => {
      const here = bodiesIn(u.own)
      return missing(words, `${u.own} | ${u.around} | ${u.quotes.join(' ')}`).length < words.length && (bodies.length === 0 || here.length === 0 || here.some((b) => bodies.includes(b)))
    }
    return told.length === 0 || words.length === 0 || told.some(mine) ? [...cites] : null
  }
  const parts = own
    ? unique(own.map((u) => u.own)).map((name) => ({ names: nounsOf(name), units: own.filter((u) => u.own === name) }))
    : partsOf(question, sections).map((part) => find(part, sections)).map(({ asked, exact }) => ({ names: asked.names, units: exact }))
  const mine = parts.flatMap((p) => p.units)
  const holds = (units: readonly Priced[], n: number) => units.some((u) => amountsIn(u.value).includes(n))
  if (amounts.some((n) => !holds(mine, n))) return null
  // 둘을 물었으면 값이 뒤바뀌지 않았는지 마디마다 본다
  if (parts.length > 1) {
    for (const clause of answer.split(/(?<!\d),\s*|(?<=원),?\s+|[.\n]|(?<=고)\s/)) {
      const here = parts.filter((p) => p.names.length > 0 && missing(p.names, clause).length === 0)
      if (here.length === 1 && amountsIn(clause).some((n) => !holds(here[0].units, n))) return null
    }
  }
  const used = mine.filter((u) => amounts.some((n) => holds([u], n)))
  const other = new Set(all.filter((u) => !mine.includes(u)).flatMap((u) => u.quotes))
  for (const u of mine) for (const q of u.quotes) other.delete(q)
  return together([...cites, ...citesFrom(used)])
    .map(({ id, quotes }) => ({ id, quotes: quotes.filter((q) => !other.has(q)) }))
    .filter(({ quotes }) => quotes.length > 0)
}
