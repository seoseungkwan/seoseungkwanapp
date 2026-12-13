import type { IndexedSection } from '@/types/mediai'
import { bodiesIn, missing, nounsOf, withoutIn } from './item'
import { callsAi, withoutOrders } from './prompt'
import { CAPTIONS, isCaption, sentences } from './text'

// 메뉴얼에서 금액이 든 자리를 모두 '무엇의 값인가'와 함께 읽는다 (spec mediai design.md 5절, AC-13003.7).
// 표는 금액 칸 하나, 글은 금액이 든 마디 하나가 자리 하나다. 마디가 무엇의 값인지 스스로 말하지 않을 때만 앞 마디 · 앞 문장에서 가져온다

/** 금액. '사원증'의 사원은 아니다. '돈을 받지 않는다'도 값이다 */
export const MONEY = /(?:\d[\d,.]*\s?[십백천만]*(?:\s?\d[\d,.]*\s?[십백천만]*)*|(?<![가-힣])(?=[일이삼사오육칠팔구]*[십백천만])[일이삼사오육칠팔구십백천만]+)\s?원(?![가-힣]*(?:장|무|내|래|인(?!데)))|무료|공짜|(?:돈|값|비용|요금|금액)(?:을|은|도)?\s(?:따로\s|더\s)?(?:받지\s?않|안\s?받)/
export const PRICE_HEAD = /가격|값|비용|금액|요금|단가|수가|(?<![정인의병회직])원\)?$|금$|비$|(?<!치|진|재|의|자)료$/
const PRICE_ONLY = /^(?:가격|값|비용|금액|요금|단가|수가)$/
const NOTE_HEAD = /비고|참고|설명|메모|주의|안내|특이|알아|유의|기타|챙길/
/** '독감과 같이 맞아도 된다'처럼 풀어 적은 칸은 이름이 아니라 비고다 */
const isNote = ({ head, text }: Cell) => NOTE_HEAD.test(head) || (text.length > 8 && /\s/.test(text) && /(?:다|요|(?<!포)함|됨|(?<!묶)음)\.?$/.test(text))
const ITEM_HEAD = /항목|품목|이름|명칭|명$|종류|구분|분류|내용|세부|치료|검사|주사|서류|시술|물품|대상|규격|재질|부위|방법|모양|형태|모델/
/** 뒤 칸의 이름을 묶는 칸(구분: 호흡기 | 백신: 독감) */
const GROUP_HEAD = /구분|분류|갈래|부문|계열|종류/
const SIDE_HEAD = /걸리|담당|위치|자리|준비|보관|장소|기간|회차/
const COUNT_HEAD = /번호|코드|전화|날|횟수|나이|수량|연령|순번|(?<!특)수$|수\s?\((?:명|장|회|개)\)|정원|적립|주입량|^회차$|^차수|적용일|적용\s?(?:시작|날|기간)|시행일|(?<![대중소])용량|용법|권장|샷|무게|길이|높이|세기|강도|온도|점수|^no|소요|기간|일수|^(?:분|시간|회|매|장|층|개|장수|매수|개수|인원|부위|시간\(분\))$/i
/** 금액 열과 나란히 있어도 금액을 적는 열 */
const PRICED_BY = /평일|주중|주말|토요|^토$|일요|공휴|휴일|야간|오전|오후|초진|재진|급여|보험|묶음|패키지|권$|\d\s?(?:회|번|분|차|단계|부위|장)|첫|한\s?번|한쪽|양쪽|양측|편측|원장|실장|치료사|재발급|사본|대용량|소용량|어른|성인|어린이|소아|학생|추가|할인|본인|환자|직원|작년|올해|20\d\d|[옛새]/
const BARE = /^(?:약\s?)?\d[\d,.]*(?:\s?[~∼-]\s?\d[\d,.]*)?$/
const THOUSANDS = /\d,\d{3}/
/** 2026.10.01 · 2026.10 */
const DATED = /^20\d\d\.\s?\d{1,2}(?:\.|$)/
const UNIT = /단위\s*[:：]?\s*([십백천만]?\s?원)/
/** 열 이름 끝에 적은 단위: 값(만 원) */
const HEAD_UNIT = /\(([십백천만]?\s?원)\)/
/** '116'(천 원)은 116,000원으로 읽어 보인다 */
const TIMES: Record<string, number> = { 십원: 10, 백원: 100, 천원: 1000 }

export type Cell = { head: string; text: string }
/** 금액 자리 하나 */
export type Priced = {
  section: IndexedSection
  /** 원문 그대로의 줄 · 문장 · 마디 */
  quotes: string[]
  /** 무엇의 값인지 적은 글(표: 항목 칸과 열 이름, 글: '무엇은') */
  own: string
  /** 조건 · 일을 견줄 글(표: own과 값, 글: 금액이 든 마디) */
  told: string
  /** 글에서 그 마디 앞에 이어진 마디 · 문장 */
  before: string
  /** 꼭지 제목과 표 이름 */
  around: string
  /** 금액이 적힌 글 */
  value: string
  row?: { name: string; /** 이름 앞의 묶음 칸 글 */ group: string; head: string; more: Cell[]; notes: Cell[] }
}

/** '머리글: 값, 머리글: 값' · '이름 / 값' 줄의 칸들. 표 줄이 아니면 null */
export function cellsOf(line: string): Cell[] | null {
  const cells = line.split(/,\s(?=[^:,]{1,30}:\s)/).map((part) => /^([^:]{1,30}):\s(.+)$/.exec(part.trim()))
  if (cells.length > 1 && cells.every((c) => c !== null)) return cells.map((c) => ({ head: c![1].trim(), text: c![2].trim() }))
  const parts = line.split(' / ').map((p) => p.trim()).filter(Boolean)
  return parts.length > 1 ? parts.map((text) => ({ head: '', text })) : null
}

/** '- 도수치료 30분: 70,000원' · '소견서 10,000원'처럼 이름과 금액만 적은 줄 */
const LISTED = new RegExp(`^(?:[-–•·*▪○●]\\s*|\\d{1,2}[.)]\\s+)?([^:：]{1,40}?)\\s*(?:[:：]|\\s[-–]\\s|\\.{2,}|…+|\\s)\\s*((?:약\\s?)?(?:${MONEY.source})(?:\\s?\\([^)]*\\))?)$`)
export function listedOf(line: string): Cell[] | null {
  const found = LISTED.exec(line)
  if (!found || nounsOf(found[1]).length === 0 || /(?:은|는|이|가|도)$/.test(found[1]) || MONEY.test(found[1])) return null
  return [{ head: '', text: found[1].trim() }, { head: '', text: found[2].trim() }]
}

/** 단위만 따로 적은 표의 숫자에 단위를 붙인다. 금액 칸이 아니면 null. heads는 다른 줄에 1,100처럼 금액을 적은 열(그 열의 800도 금액이다) */
function valueOf(cell: Cell, caption: string, heads: ReadonlySet<string>, led: boolean): string | null {
  if (cell.text === '-' || cell.text === '') return null
  if (MONEY.test(cell.text)) return cell.text
  const unit = (UNIT.exec(cell.head) ?? HEAD_UNIT.exec(cell.head) ?? UNIT.exec(caption))?.[1].replace(/\s/g, '')
  const priced = PRICE_HEAD.test(cell.head)
  // 금액 열이 따로 있는 줄에서는 평일 · 10회처럼 값을 가르는 열만 금액이다
  const other = !priced && cell.head !== '' && (COUNT_HEAD.test(cell.head) || (led && !PRICED_BY.test(cell.head)))
  if (BARE.test(cell.text) && !DATED.test(cell.text) && !other && (priced || unit || THOUSANDS.test(cell.text) || heads.has(cell.head))) {
    return unit === undefined || unit === '원' ? `${cell.text}원` : unit === '만원' ? `${cell.text}만 원` : `${cell.text.replace(/\d[\d,.]*/g, (n) => (Number(n.replaceAll(',', '')) * TIMES[unit]).toLocaleString('en'))}원`
  }
  // 금액 칸에 '전화 문의'처럼 글로 적은 것도 그 항목의 답이다
  return priced && !/\d/.test(cell.text) ? cell.text : null
}

/** 옆으로 되풀이되는 표(항목 · 금액 · 항목 · 금액)를 한 벌씩 나눈다 */
function setsOf(cells: readonly Cell[], values: readonly (string | null)[]): number[][] {
  const heads = cells.map((c) => c.head).filter((h) => h !== '')
  const again = new Set(heads).size < heads.length
  const sets: number[][] = [[]]
  cells.forEach((cell, i) => {
    const now = sets[sets.length - 1]
    const full = again
      ? now.some((at) => cells[at].head === cell.head)
      : heads.length === 0 && values[i] === null && now.some((at) => values[at] !== null) && values.slice(i).some((v) => v !== null)
    if (full) sets.push([i])
    else now.push(i)
  })
  return sets
}

function pricedRow(section: IndexedSection, line: string, all: readonly Cell[], caption: string, unit: string, heads: ReadonlySet<string>): Priced[] {
  const around = [section.title, caption.replace(/\([^)]*단위[^)]*\)/g, '')].filter(Boolean).join(' | ')
  const led = all.some((c) => PRICE_HEAD.test(c.head) && /\d/.test(c.text))
  // 줄의 첫 칸은 줄 이름이다. 비고로 보면 열 이름만 남아 같은 열의 다른 줄과 섞인다('평일 열 번 묶음'). 열 이름이 비고인 것만 비고다
  const note = (c: Cell) => (c === all[0] ? /^(?:비고|참고(?:\s?사항)?|안내(?:\s?사항)?|설명|메모)$/.test(c.head) : isNote(c))
  // '15,000원 이하'로 나눈 줄 이름은 금액이 아니다
  const span = (c: Cell) => c === all[0] && /이하|이상|초과|미만|까지|부터|[~∼–]/.test(c.text)
  const found = all.map((c) => (note(c) || span(c) ? null : valueOf(c, `${caption} | ${unit}`, heads, led)))
  return setsOf(all, found).flatMap((set): Priced[] => {
    const cells = set.map((i) => all[i])
    const values = set.map((i) => found[i])
    const keys = cells.filter((c, i) => values[i] === null && !note(c))
    const notes = cells.filter((c, i) => values[i] === null && note(c))
    const led = keys.length > 1 && GROUP_HEAD.test(keys[0].head) && !COUNT_HEAD.test(keys[1].head) && !SIDE_HEAD.test(keys[1].head)
    const items = keys.filter((k, at) => !PRICE_ONLY.test(k.text) && (at === 0 || ITEM_HEAD.test(k.head) || (led && at === 1)))
    return cells.flatMap((cell, i): Priced[] => {
      const value = values[i]
      if (value === null || (i === 0 && cell.head === '')) return []
      const head = cell.head.replace(/\((?:단위[^)]*|[십백천만]?\s?원)\)/g, '').trim()
      const own = [...keys.map((k) => k.text), head].join(' | ')
      // 첫 칸이 '가격'이고 열 이름이 항목인 표는 열 이름이 항목이다
      const name = items.length > 0 ? items.map((k) => k.text).join(' ') : head
      const row = { name, group: items.length > 1 ? items[0].text : '', head: items.length > 0 ? head : '', more: keys.filter((k) => !items.includes(k) && !PRICE_ONLY.test(k.text)), notes }
      return [{ section, quotes: [line], own, told: `${own} | ${value}`, before: '', around, value, row }]
    })
  })
}

// ── 글로 적은 값 ───────────────────────────────────────

/** '맞고,' · '5만 원이고' · 쉼표에서 나눈 마디. 모두 원문에 그대로 있는 글이다 */
const clausesOf = (sentence: string) =>
  sentence
    .split(/(?<=[가-힣](?:고|며|지만|는데|은데|인데))(?<![빼말]고),?\s+|(?<!\d),\s+|(?<=원),\s*/)
    .map((c) => c.trim())
    .filter(Boolean)

/** 토씨 은 · 는 · 도가 붙은 이름 말인가('받는' · '젊은'은 아니다) */
const MARKED = /[\p{L}\p{N})](?:은|는|도)$/u
const NOT_MARKED = /(?:하|되|있|없|않|받|맞|쓰|오|가|까지|부터|에서|뒤로|젊|많|적|늦|보다|찍|나오|드)(?:은|는|도)$/
/** '해서' · '와서'의 서. 의뢰서 · 소견서는 이름이다 */
const SO = '(?:에|해|와|아|어|여|려|져|라|면|가|쳐|겨|워)서'
const OBLIQUE = new RegExp(`(?:에게|한테|부터|까지|마다|보다|에|면|고|데|${SO})$`)
const LINKS = new RegExp(`(?:은|는|도|이|가|을|를|에|고|면|로|데|며|같이|함께|[,.]|${SO})$`)
const ACTS = /[가-힣]{2,}(?:하면|하려면|할)$/

/** '카드 값을 빼고'처럼 셈에 들어가는 다른 돈 */
const TAKEN = /(?:[\p{L}\p{N}]+\s)?[\p{L}\p{N}]+(?:을|를)\s(?:빼고|떼고|제하고|내고|대고|대서)/gu

/**
 * 마디가 말하는 것. what은 '무엇은 · 무엇도'(없으면 금액 앞의 이름 말), how는 뒤에 이어지는 '영어로 · 복사하면'.
 * what이 없는 마디는 앞에서 이어받지만 how는 그 마디만의 것이다
 */
function topicOf(clause: string): { what: string; how: string } {
  const found = topicIn(clause)
  // '초음파 없이 하면 8만 원'은 무엇의 값인지 말하지 않았다. 뺀 말 앞의 이름(증식치료에서 초음파 빼고)이나 앞 문장의 이름을 쓴다
  const money = MONEY.exec(clause)
  const said = money ? clause.slice(0, money.index) : clause
  const gone = withoutIn(said).join(' | ')
  if (gone === '' || missing(nounsOf(found.what), gone).length > 0) return found
  const names = said.split(/\s+/).filter((w) => missing(nounsOf(w), gone).length > 0)
  return { what: names.join(' '), how: `${gone} 없이 ${found.how}`.trim() }
}
function topicIn(clause: string): { what: string; how: string } {
  const money = MONEY.exec(clause)
  const words = (money ? clause.slice(0, money.index) : clause).replace(TAKEN, ' ').replace(/\s(?:약|총|각각?|대략|보통)\s*$/, '').split(/\s+/).filter(Boolean)
  const how = (w: string) => /(?:로|으로)$/.test(w) || ACTS.test(w)
  // '예약 없이 9만 원'의 없이만 남기면 이름을 뺀 말이 된다
  const hung = (w: string) => /^(?:없이|없는|없으면|빼고|빼면|제외|말고)$/.test(w)
  const at = (test: (w: string) => boolean) => words.flatMap((w, i) => (test(w) ? [i] : [])).reverse()
  for (const end of [...at((w) => MARKED.test(w) && !NOT_MARKED.test(w)), ...at((w) => /[\p{L}\p{N})](?:이|가)$/u.test(w))]) {
    let from = end
    // '독감 주사와 같이 맞으면 폐렴 주사는'의 앞쪽은 다른 말이다
    while (from > 0 && !LINKS.test(words[from - 1])) from--
    const what = words.slice(from, end + 1).join(' ')
    if (nounsOf(what).length === 0) continue
    const rest = words.slice(end + 1)
    return { what, how: rest.filter((w, i) => !hung(w) && (how(w) || (i === rest.length - 1 && !OBLIQUE.test(w)))).join(' ') }
  }
  const said = words.filter((w) => !OBLIQUE.test(w) || ACTS.test(w))
  return { what: said.filter((w) => !how(w)).join(' '), how: said.filter(how).join(' ') }
}
/** 몸마다 값이 다른 것. '손목 통깁스는 5만 원이고 반깁스는 3만 원'의 반깁스는 손목의 것이다 */
const BODILY = /깁스|기브스|보조기|아대|엑스레이|초음파|mri|ct/i
/** 깁스 종류만 말했나. 보조기 수선 · 초음파 사진 출력은 딴 물건이다 */
const sameThing = (what: string) => nounsOf(what.replace(/(?:방수\s?)?[통반]?(?:깁스|기브스|보조기|아대|엑스레이|초음파|mri|ct)/gi, ' ')).length === 0 && !/수선|수리|출력|복사|사진|cd|제거|대여|교체/i.test(what)
/** 무엇의 값인지 이름이 있나 */
const speaks = ({ what }: { what: string }) => nounsOf(what).length > 0

function pricedText(section: IndexedSection, lines: readonly string[]): Priced[] {
  return lines.flatMap((line, at): Priced[] => {
    // '도수치료 요금 (단위: 천원)'의 원은 금액이 아니다
    if (callsAi(line) || !MONEY.test(line.replace(/\([^)]*단위[^)]*\)/g, ''))) return []
    const clauses = clausesOf(line)
    const topics = clauses.map(topicOf)
    /** 마디마다 무엇의 값인지. 없으면 앞 마디의 것 */
    const whats = clauses.map((_, i) => topics.slice(0, i + 1).reverse().find(speaks)?.what ?? '')
    // 한 문장에 다른 항목이 함께 있으면 그 마디만 근거로 쓴다
    const mixed = new Set(whats.filter(Boolean).map((w) => nounsOf(w).join())).size > 1
    return clauses.flatMap((clause, i): Priced[] => {
      if (!MONEY.test(clause)) return []
      const quotes = [mixed ? clause : line]
      let what = whats[i]
      const before = clauses.slice(0, i)
      // 문장이 무엇의 값인지 말하지 않으면 앞 문장에서 가져온다
      for (let first = at - 1; what === '' && first >= 0 && at - first <= 2 && !callsAi(lines[first]); first--) {
        quotes.unshift(lines[first])
        before.unshift(lines[first])
        what = clausesOf(lines[first]).map(topicOf).reverse().find(speaks)?.what ?? ''
      }
      const kind = BODILY.exec(what)?.[0].toLowerCase()
      const same = kind === undefined || !sameThing(what) || bodiesIn(what).length > 0 ? undefined : whats.slice(0, i).reverse().find((w) => w.toLowerCase().includes(kind) && bodiesIn(w).length > 0)
      if (same !== undefined) {
        what = `${bodiesIn(same).join(' ')} ${what}`
        quotes.splice(0, quotes.length, line)
      }
      const own = `${what} ${topics[i].how}`.trim()
      return [{ section, quotes, own, told: `${own} ${clause}`, before: before.join(' '), around: section.title, value: clause }]
    })
  })
}

const read = new WeakMap<readonly IndexedSection[], Priced[]>()
/** 메뉴얼의 금액 자리 모두 */
export function pricedOf(sections: readonly IndexedSection[]): Priced[] {
  const before = read.get(sections)
  if (before) return before
  const all = sections.map(withoutOrders).flatMap((section) => {
    const out: Priced[] = []
    let captions: string[] = []
    /** 표 앞에 '(단위: 원) 발급은 …'처럼 설명과 함께 적은 단위 */
    let unit = ''
    const body = section.body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    const heads = new Set(body.flatMap((l) => (cellsOf(l) ?? []).filter((c) => c.head !== '' && BARE.test(c.text) && THOUSANDS.test(c.text)).map((c) => c.head)))
    let inTable = false
    let text: string[] = []
    const flush = () => {
      out.push(...pricedText(section, text))
      text = []
    }
    for (const line of body) {
      const cells = cellsOf(line) ?? listedOf(line)
      if (cells) {
        flush()
        inTable = true
        out.push(...pricedRow(section, line, cells, captions.join(' | '), unit, heads))
        continue
      }
      if (inTable) captions = []
      unit = UNIT.exec(line)?.[0] ?? (inTable ? '' : unit)
      inTable = false
      captions = isCaption(line) ? [...captions, line].slice(-CAPTIONS) : []
      // '독감: 데스크에 문의'는 혼자 서는 줄이다. 다음 줄과 잇지 않는다
      if (/^[^:：]{1,30}[:：]\s/.test(line) && !/[.!?]$/.test(line) && !MONEY.test(line)) flush()
      else text.push(...sentences(line))
    }
    flush()
    return out
  })
  read.set(sections, all)
  return all
}
