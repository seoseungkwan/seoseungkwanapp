import { josa } from '@/lib/calendar/josa'
import type { Cite, IndexedSection, Verdict } from '@/types/mediai'
import { numbersIn } from './check'
import { askedItem, asksMore, asksPrice, extraOf, kindsIn, missing, otherEvent, plainOf, specificOf } from './item'
import { callsAi, withoutOrders } from './prompt'
import { CAPTIONS, isCaption, sentences } from './text'

// 가격 질문은 AI보다 코드가 먼저 본다 (spec mediai design.md 5절, AC-13003.7 · AC-13003.8).
// 물은 항목의 말이 모두 든 같은 표 줄 · 같은 문장에 금액이 있을 때만 답하고, 다른 항목의 금액은 답에도 근거에도 넣지 않는다

const MONEY = /(?:\d[\d,.]*\s?[십백천만]*(?:\s?\d[\d,.]*\s?[십백천만]*)*|(?<![가-힣])[일이삼사오육칠팔구십백천만]+)\s?원(?![가-힣]*(?:장|무|내|래|인))|무료|공짜/
const PRICE_HEAD = /가격|값|비용|금액|요금|단가|수가|원\)?$|(?:금|비|료)$/
const PRICE_ONLY = /^(?:가격|값|비용|금액|요금|단가|수가)$/
const NOTE_HEAD = /비고|참고|설명|메모|주의|안내|특이/
const ITEM_HEAD = /항목|품목|이름|명칭|명$|종류|구분|분류|내용|세부|치료|검사|주사|서류|시술|물품|대상|규격|재질/
const BARE = /^(?:약\s?)?\d[\d,.]*(?:\s?[~∼-]\s?\d[\d,.]*)?$/
const UNIT = /단위\s*[:：]?\s*([천만]?\s?원)/
/** 한 답에 늘어놓는 줄 수. 넘으면 되묻는다 */
const SHOW_MAX = 6
const QUOTES = 3
const KINDS_MAX = 8
const ANSWER_MAX = 1000

type Cell = { head: string; text: string }
/** 금액이 든 칸 하나(표) 또는 문장 하나. own은 항목을 적은 글, around는 꼭지 제목과 표 이름 */
type Priced = {
  section: IndexedSection
  quotes: string[]
  own: string
  around: string
  row?: { name: string; /** 이름 앞의 묶음 칸 글 */ group: string; head: string; value: string; more: Cell[]; notes: Cell[] }
}

/** '머리글: 값, 머리글: 값' · '이름 / 값' 줄의 칸들. 표 줄이 아니면 null */
export function cellsOf(line: string): Cell[] | null {
  const cells = line.split(/,\s(?=[^:,]{1,30}:\s)/).map((part) => /^([^:]{1,30}):\s(.+)$/.exec(part.trim()))
  if (cells.length > 1 && cells.every((c) => c !== null)) return cells.map((c) => ({ head: c![1].trim(), text: c![2].trim() }))
  const parts = line.split(' / ').map((p) => p.trim()).filter(Boolean)
  return parts.length > 1 ? parts.map((text) => ({ head: '', text })) : null
}

/** 단위만 따로 적은 표의 숫자에 단위를 붙인다 */
function valueOf(cell: Cell, caption: string): string | null {
  if (cell.text === '-' || cell.text === '') return null
  if (MONEY.test(cell.text)) return cell.text
  const unit = (UNIT.exec(cell.head) ?? /\((천원|만원|원)\)/.exec(cell.head) ?? UNIT.exec(caption))?.[1].replace(/\s/g, '')
  const priced = PRICE_HEAD.test(cell.head)
  if (BARE.test(cell.text) && (priced || (unit && !/번호|코드|전화|날|횟수|시간|나이|수량/.test(cell.head)) || /\d,\d{3}/.test(cell.text))) {
    if (unit === undefined || unit === '원') return `${cell.text}원`
    return unit === '만원' ? `${cell.text}만 원` : `${cell.text}천 원`
  }
  // 금액 칸에 '전화 문의'처럼 글로 적은 것도 그 항목의 답이다
  return priced && !/\d/.test(cell.text) ? cell.text : null
}

function pricedRow(section: IndexedSection, line: string, cells: Cell[], caption: string): Priced[] {
  const values = cells.map((c) => (NOTE_HEAD.test(c.head) ? null : valueOf(c, caption)))
  const keys = cells.filter((c, i) => values[i] === null && !NOTE_HEAD.test(c.head))
  const notes = cells.filter((c) => NOTE_HEAD.test(c.head))
  const around = [section.title, caption.replace(/\([^)]*단위[^)]*\)/g, '')].filter(Boolean).join(' | ')
  return cells.flatMap((cell, i): Priced[] => {
    const value = values[i]
    if (value === null || i === 0) return []
    const named = keys.filter((k, at) => !PRICE_ONLY.test(k.text) && (at === 0 || ITEM_HEAD.test(k.head)))
    const head = cell.head.replace(/\((?:단위[^)]*|천원|만원|원)\)/g, '').trim()
    const own = [...keys.map((k) => k.text), head].join(' | ')
    // 첫 칸이 '가격'이고 열 이름이 항목인 표는 열 이름이 항목이다
    const name = named.length > 0 ? named.map((k) => k.text).join(' ') : head
    return [{ section, quotes: [line], own, around, row: { name, group: named.length > 1 ? named[0].text : '', head: named.length > 0 ? head : '', value, more: keys.filter((k) => !named.includes(k) && !PRICE_ONLY.test(k.text)), notes } }]
  })
}

/** 문장에서 '무엇은' · '무엇이'로 말하는 것과 흔한 말 앞의 이름(폐렴 주사) */
function topicsOf(sentence: string): string[] {
  const marked = [...sentence.matchAll(/([\p{L}\p{N}]{2,})(?:은|는|이|가)(?=[\s,])/gu)].map((m) => m[1]).filter((w) => !/(?:하|되|시키|있|없|않|[가-힣]지)$/.test(w))
  const named = [...sentence.matchAll(/([\p{L}\p{N}]{2,})\s(?:주사|치료|검사|초음파|엑스레이|MRI|CT|진단서|증명서|확인서|보조기|촬영|사진|수술|시술)/gu)].map((m) => m[1])
  return [...marked, ...named]
}
/** 앞 문장에 이어지는 조건 */
const FOLLOWS = /^(?:다만|단,|단\s|그래도|예외|이때|그때|넘으면|그보다|그\s?외)/

function pricedSentences(section: IndexedSection, lines: readonly string[]): Priced[] {
  return lines.flatMap((line, at): Priced[] => {
    if (callsAi(line) || !MONEY.test(line)) return []
    const quotes = [line]
    // 금액 문장이 무엇의 값인지 스스로 말하지 않으면 앞 문장에서 가져온다
    let first = at
    while (first > 0 && at - first < 2 && !callsAi(lines[first - 1]) && extraOf(topicsOf(quotes[0]).join(' '), []).length === 0) quotes.unshift(lines[--first])
    return [{ section, quotes, own: quotes.join(' '), around: section.title }]
  })
}

/** 메뉴얼에서 금액이 든 줄과 문장 모두 */
function pricedOf(sections: readonly IndexedSection[]): Priced[] {
  return sections.map(withoutOrders).flatMap((section) => {
    const out: Priced[] = []
    let captions: string[] = []
    let inTable = false
    let text: string[] = []
    const flush = () => {
      out.push(...pricedSentences(section, text))
      text = []
    }
    for (const line of section.body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
      const cells = cellsOf(line)
      if (cells) {
        flush()
        inTable = true
        out.push(...pricedRow(section, line, cells, captions.join(' | ')))
        continue
      }
      if (inTable) captions = []
      inTable = false
      captions = isCaption(line) ? [...captions, line].slice(-CAPTIONS) : []
      text.push(...sentences(line))
    }
    flush()
    return out
  })
}

/** 물은 항목의 줄인가. 항목 말은 그 줄에 있어야 하고, 제목에서 빌려 올 때는 다른 줄의 것이 아닌지 본다 */
function covers(unit: Priced, words: readonly string[], all: readonly Priced[], question: string): boolean {
  const names = words.map(specificOf).filter(Boolean)
  if (missing(names, `${unit.own} | ${unit.around}`).length > 0) return false
  if (!unit.row && otherEvent(question, unit.own)) return false
  // 갈래(주사 · 검사)가 다르면 이름이 같아도 다른 항목이다. 이름만 적은 줄(독감 | 4만 원)은 제목의 갈래를 본다
  const kinds = kindsIn(words.join(' | '))
  const own = kindsIn(unit.own)
  const near = kindsIn(unit.around)
  const same = (list: readonly string[]) => kinds.some((k) => list.includes(k))
  if (kinds.length > 0 && !same(own) && (own.length > 0 || (near.length > 0 && !same(near)))) return false
  if (names.length === 0) return missing(words, `${unit.own} | ${unit.around}`).length === 0
  if (missing(names, unit.own).length < names.length) return true
  // 이름이 제목에만 있다. 문장이 다른 것을 말하거나, 같은 제목의 다른 줄이 그 이름을 따로 가지면 이 줄의 것이 아니다
  if (!unit.row && extraOf(topicsOf(unit.own).join(' '), words).length > 0) return false
  return !all.some((other) => other !== unit && other.section.title === unit.section.title && missing(names, other.own).length < names.length)
}

const askBack = (shown: string, names: readonly string[]): Verdict => ({
  kind: 'ask',
  answer: `어떤 ${shown}인지 함께 적어 다시 물어봐 주세요. 매뉴얼에 가격이 있는 것: ${names.slice(0, KINDS_MAX).join(', ')}${names.length > KINDS_MAX ? ' 등' : ''}`,
  cites: [],
})
/** 물은 항목의 가격이 메뉴얼에 없을 때(2026-12-13 사용자가 정한 글) */
export const noPrice = (question: string): Verdict => {
  const { shown } = askedItem(question)
  return { kind: 'none', answer: shown ? `현재 매뉴얼에서 ${shown} 가격을 확인하지 못했습니다.` : '현재 매뉴얼에서 물어보신 가격을 확인하지 못했습니다.', cites: [] }
}

const unique = <T>(list: readonly T[]) => [...new Set(list)]
/** 같은 꼭지의 근거는 하나로 묶는다 */
function citesFrom(units: readonly Priced[]): Cite[] {
  const byId = new Map<string, string[]>()
  for (const u of units) byId.set(u.section.id, unique([...(byId.get(u.section.id) ?? []), ...u.quotes]))
  return [...byId].map(([id, quotes]) => ({ id, quotes }))
}
const cellText = (c: Cell) => (c.head ? `${c.head}: ${c.text}` : c.text)

/** 표 줄을 그대로 읽어 적는다 */
function readRows(units: readonly Priced[]): string {
  const rows = units.map((u) => ({ ...u.row!, section: u.section, around: u.around, line: u.quotes[0] }))
  const [one] = rows
  if (rows.length === 1) {
    const extra = [...one.more, ...one.notes].map(cellText)
    const head = one.head === '' ? '가격' : one.head
    const plain = one.head === '' || PRICE_HEAD.test(one.head)
    const end = /(?:원|무료)$/.test(one.value)
    const main = plain && end ? `${one.name} ${head}${josa(head, '은/는')} ${one.value}${one.value.endsWith('원') ? '이에요' : '예요'}.` : `${one.name}${one.head === one.name ? '' : ` ${head}`}: ${one.value}`
    return [main, ...extra].join('\n')
  }
  // 줄 하나의 여러 칸(평일 · 토요일)
  if (new Set(rows.map((r) => r.line)).size === 1) return [one.name, ...rows.map((r) => `${r.head}: ${r.value}`), ...[...one.more, ...one.notes].map(cellText)].join('\n')
  // 줄마다 다른 조건만 이름 뒤에 붙인다
  const differ = (pick: (r: (typeof rows)[number]) => string) => new Set(rows.map(pick)).size > 1
  const label = (r: (typeof rows)[number]) =>
    [r.name, ...r.more.filter((c) => differ((x) => x.more.find((m) => m.head === c.head)?.text ?? '')).map((c) => c.text), ...(differ((x) => x.head) ? [r.head] : [])].filter(Boolean).join(' ')
  const labels = rows.map(label)
  return rows
    .map((r, i) => {
      const twin = labels.filter((l) => l === labels[i]).length > 1
      const note = r.notes.map((n) => ` (${cellText(n)})`).join('')
      return twin ? `${labels[i]} ${r.head || '가격'}: ${r.value} (${r.around.split(' | ').pop()})${note}` : `${labels[i]}: ${r.value}${note}`
    })
    .join('\n')
}

/** 가격 질문의 답. null이면 가격 질문이 아니거나 글을 이해해야 해서 AI에게 묻는다 */
export function priceAnswer(question: string, sections: readonly IndexedSection[]): Verdict | null {
  if (!asksPrice(question) || asksMore(question)) return null
  const { words, shown, simple } = askedItem(question)
  if (words.length === 0) return null
  const all = pricedOf(sections)
  const exactly = all.filter((u) => covers(u, words, all, question))
  // '주차 3시간'처럼 메뉴얼에 없는 시간 · 횟수를 물으면, 규칙을 적은 문장을 그대로 보인다(표에는 그 줄이 있어야 한다)
  const rest = words.filter((w) => !/^\d/.test(plainOf(w)))
  const found = exactly.length > 0 || rest.length === words.length || rest.every((w) => specificOf(w) === '') ? exactly : all.filter((u) => !u.row && missing(rest, u.own).length === 0 && covers(u, rest, all, question))
  if (found.length === 0) return simple ? noPrice(question) : null

  const broad = words.every((w) => specificOf(w) === '')
  const rows = found.filter((u) => u.row)
  // 흔한 말만 물었으면 문장이 바로 그 말의 값을 적은 것만(진단서 ← '진단서는 2만 원이다'), '독감 주사는 …'이면 종류를 되묻는다
  const plainly = (u: Priced) => missing(words, u.own).length === 0 && extraOf(topicsOf(u.own).join(' '), words).length === 0 && (missing(words, u.section.title).length > 0 || extraOf(u.section.title, words).length === 0)
  const written = found.filter((u) => !u.row)
  const lines = broad && written.some(plainly) ? written.filter(plainly) : written
  const vague = broad && !written.some(plainly)
  const headExtra = (u: Priced) => (PRICE_HEAD.test(u.row!.head) ? '' : u.row!.head)
  // 묶음 칸(예방접종 | 독감)의 말은 항목 칸만으로 물은 이름이 다 있으면 보지 않는다. 흔한 말만 물었으면 '일반 진단서'도 종류의 하나다
  const names = words.map(specificOf).filter(Boolean)
  const nameOf = (u: Priced) => {
    const { name, group } = u.row!
    const item = name.slice(group.length).trim()
    return group !== '' && names.length > 0 && missing(names, `${item} | ${u.row!.head}`).length === 0 ? item : name
  }
  const exact = rows.filter((u) => extraOf(`${nameOf(u)} ${headExtra(u)}`, words).length === 0 && !(broad && /일반|기본/.test(u.row!.name) && !/일반|기본/.test(question)))
  const kindsOf = (u: Priced): string[] => {
    if (u.row) return [extraOf(headExtra(u), words).length > 0 && u.row.name !== u.row.head ? `${u.row.name} ${u.row.head}` : u.row.name]
    const topics = extraOf(topicsOf(u.quotes[u.quotes.length - 1]).join(' '), words)
    return topics.length === 0 ? [u.section.title] : words.length > 1 ? topics : topics.map((t) => `${t.replace(/(?:주사|치료|검사)$/, '')} ${words[0]}`)
  }
  if (exact.length === 0 && !broad && !simple) return null
  if (exact.length === 0 && (broad ? vague : rows.length > 0)) return askBack(shown, unique(found.flatMap(kindsOf)))
  if (exact.length > 0) {
    if (exact.length > SHOW_MAX) return askBack(shown, unique(exact.map((u) => [u.row!.name, ...u.row!.more.map((m) => m.text)].join(' '))))
    // 표 밖에 그 항목의 값을 또 적은 문장이 있으면(값이 오름 · 예외) 함께 보인다
    const also = lines.filter((u) => missing(words, u.own).length === 0).slice(0, 2)
    const answer = [readRows(exact.map((u) => ({ ...u, row: { ...u.row!, name: nameOf(u) } }))), ...also.map((u) => `메뉴얼에는 이 말도 있어요: “${u.quotes.join(' ')}”`)].join('\n')
    return answer.length > ANSWER_MAX ? null : { kind: 'answer', answer, cites: citesFrom([...exact, ...also]) }
  }
  // 문장은 고쳐 쓰지 않고 그대로 보인다. 여러 꼭지에 흩어졌거나 사정을 적은 질문이면 어느 문장이 맞는지 AI가 고른다
  const homes = unique(lines.map((u) => u.section.id))
  if (homes.length > 1 || !simple) return null
  const body = sentences(withoutOrders(lines[0].section).body)
  const last = lines[lines.length - 1].quotes.slice(-1)[0]
  const next = body[body.indexOf(last) + 1]
  const quotes = unique([...lines.flatMap((u) => u.quotes), ...(next && FOLLOWS.test(next) && !callsAi(next) ? [next] : [])]).sort((a, b) => body.indexOf(a) - body.indexOf(b))
  if (quotes.length > QUOTES + 1) return null
  return { kind: 'answer', answer: `메뉴얼에는 이렇게 적혀 있어요: “${quotes.join(' ')}”`, cites: [{ id: homes[0], quotes }] }
}

/** 글에 든 금액들(무료는 0) */
const amountsIn = (text: string) => [...text.matchAll(new RegExp(MONEY.source, 'g'))].flatMap(([m]) => (/무료|공짜/.test(m) ? [0] : numbersIn(m).slice(0, 1)))

/**
 * AI가 말한 금액의 근거 줄. 금액마다 물은 항목의 줄에 있어야 하고, 하나라도 아니면 null(다른 항목의 값일 수 있다).
 * 다른 항목의 금액 줄은 근거에서 뺀다. 가격 질문이 아니거나 금액을 말하지 않았으면 받은 근거 그대로다
 */
export function ownPrice(question: string, answer: string, cites: readonly Cite[], sections: readonly IndexedSection[]): Cite[] | null {
  if (!asksPrice(question)) return [...cites]
  const amounts = amountsIn(answer)
  if (amounts.length === 0) return [...cites]
  const { words, asides } = askedItem(question)
  const core = words.filter((w) => !asides.includes(w))
  const all = pricedOf(sections)
  const nameOf = (u: Priced) => (u.row ? `${u.row.name} ${PRICE_HEAD.test(u.row.head) ? '' : u.row.head}` : topicsOf(u.own).join(' '))
  // '손목보조기랑 발목보조기 각각 얼마'처럼 둘을 물으면 줄마다 하나씩 맞으면 된다
  const part = (u: Priced) => asksMore(question) && extraOf(nameOf(u), words).length === 0 && core.some((w) => specificOf(w) !== '' && missing([w], u.own).length === 0)
  const own = core.length === 0 ? [] : all.filter((u) => covers(u, core, all, question) || part(u))
  const used = own.filter((u) => amountsIn(`${u.row?.value ?? ''} ${u.quotes.join(' ')}`).some((n) => amounts.includes(n)))
  const known = used.flatMap((u) => amountsIn(`${u.row?.value ?? ''} ${u.quotes.join(' ')}`))
  if (used.length === 0 || amounts.some((n) => !known.includes(n))) return null
  const other = new Set(all.filter((u) => !own.includes(u)).flatMap((u) => u.quotes))
  for (const u of own) for (const q of u.quotes) other.delete(q)
  const kept = new Map<string, string[]>()
  for (const c of [...cites, ...citesFrom(used)]) kept.set(c.id, unique([...(kept.get(c.id) ?? []), ...c.quotes.filter((q) => !other.has(q))]))
  return [...kept].filter(([, quotes]) => quotes.length > 0).map(([id, quotes]) => ({ id, quotes }))
}
