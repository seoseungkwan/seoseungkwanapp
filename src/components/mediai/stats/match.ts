import { cellText } from '@/components/stats/board/format'
import type { BoardData } from '@/components/stats/board/collect'
import { FIELD } from '@/lib/mediai/numbers/read'
import { isNear } from '@/lib/mediai/numbers/typos'
import type { BoardItem, CardModel, ItemId } from '@/types/statsBoard'
import { dimText } from './tell'
import type { Look, Say } from './types'
import { topic } from './when'
import { IDEAS } from './words'

// 질문에 남은 말 → 표 줄 · 원장님 · 처방(spec mediai-stats REQ-13503, design.md 6절). 순수 함수이고 읽지 않는다.
// 말 하나라도 못 맞추면 숫자 대신 글이다 — 말없이 빼면 전체 숫자를 그 사람 · 그 병원 숫자로 답하게 된다.
// 모르는 병원 이름(주사랑의원 · 신화)이 표의 짧은 말(주사 · 신환)에 걸리지 않게, 말이 이름보다 길면 정해 둔 꼬리(치료 · 토씨)만 떼어 본다

/** 이름을 찾을 자료. 원장님 목록은 full, 처방 이름표는 codes로 읽어야 찬다(load.ts) */
export type Names = { clinic: Pick<BoardData['clinic'], 'doctors' | 'groups'>; slices: { rx: Pick<BoardData['slices']['rx'], 'names'> } }

const WHOLE: Look = { rows: [], doc: null, rx: null, heard: [] }
const MOST = 6
const SHORT = 3 // 이보다 짧은 말은 자모 하나 차이로 고쳐 읽지 않는다(신화 · 주산)

/** 원장님이 줄인 표. 원장님으로 거르면 나눌 수 없다고 하므로 그 원장님 줄을 보인다(53c · 54는 원장님이 칸이라 아니다) */
const DOCTOR_ROWS: ReadonlySet<ItemId> = new Set(['c24', 'c34', 'c50', 'c51', 'c52', 'c53a', 'c53b', 'c53d', 'c55', 'c56', 'c57', 'c58', 'c59', 'c60'])
/** 처방 코드로 나누면 통계 탭과 같은 숫자를 낼 자료가 없는 통계(design.md 5절) */
const NO_CODE: ReadonlySet<ItemId> = new Set(['c88', 'c52'])

// ── 정해 둔 글(requirements '화면 글자') ─────────────────────

const say = (text: string): Say => ({ kind: 'say', text })
/** 고른 통계를 다시 묻는 글. c1만 날짜가 없으면 언제인지 되물으니 함께 적는다 */
const againOf = ({ id, title }: BoardItem) => `그 말을 빼고 이렇게 물어보시면 돼요: ${id === 'c1' ? `지난달 ${title}` : title}`
/** 없는 말. again을 주면 다음 줄에 그 통계로 다시 묻게 한다. 병원 이름 꼴이면 그 병원을 물은 것이라 권하지 않는다 */
const noWord = (word: string, again: BoardItem | null = null) =>
  say([`${topic(word)} 이 병원 통계에 없어요. 처방이나 원장님 이름이면 통계 탭에 적힌 이름으로 다시 물어봐 주세요.`, ...(again === null || isStranger(word) ? [] : [againOf(again)])].join('\n'))
const pickOne = (word: string, names: readonly string[]) =>
  say([`‘${word}’에 맞는 것이 여럿이에요. 이 가운데 하나로 다시 물어봐 주세요.`, ...[...new Set(names)].slice(0, MOST).map((name) => `· ${name}`)].join('\n'))

const STRANGER = new RegExp(`(?:${FIELD.source}|병원|의원|클리닉)점?$`)
const isStranger = (word: string) => STRANGER.test(word)
/** 병원 · 의원 · 진료과로 끝난 말은 못 찾은 병원 이름이다. 자료를 읽기 전에 막는다 */
export function strangerOf(words: readonly string[]): Say | null {
  const word = words.find(isStranger)
  return word === undefined ? null : noWord(word)
}

// ── 글자 견주기 ────────────────────────────────────────────

/** 띄어쓰기 · 점 · 대소문자를 뺀 글자 */
const plain = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/** 뜻이 같은 다른 글자(Block · 블럭, 체외충격파 · 충격파)를 같게. 띄어쓰기는 둔다 */
const soft = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/블럭|block/g, '블록')
    .replace(/체외\s*(?=충격파)/, '')
/** soft에 이름 통째의 꼬리(블록치료 · 충격파치료)까지 같게 */
const alike = (text: string) => plain(soft(text)).replace(/^(블록|충격파)(?:치료|주사|시술)$/, '$1')

/** 말 전체가 그 뜻의 낱말인가. pick으로 뜻을 고른다 */
const isIdea = (word: string, pick: (ideas: readonly string[]) => boolean) => IDEAS.some(({ ideas, words, word: kept }) => kept !== undefined && pick(ideas) && word.replace(words, '').trim() === '')
/** 통계 말인가(화요일 · 60대 · 건강보험 · 7일). 부위(허리)는 뒤에 다른 글자가 와야 알아보므로 빈칸을 붙여서도 본다 */
const isStatWord = (word: string) => /^\d{1,3}일$/.test(word) || [word, `${word} `].some((text) => isIdea(text, (ideas) => !ideas.some((idea) => /이름$/.test(idea))))
/** 질문 읽기(words.ts)가 아는 치료 이름(도수 · 충격파 · 주사 · 프롤로)과, 거기 없는 검사 · 영문 약칭(ESWT · TPI) */
const isCare = (word: string) => isIdea(word, (ideas) => ideas.includes('치료이름')) || /^(?:엑스레이|초음파|골밀도|레이저|깁스|[a-z]{3,})$/i.test(word)
/** 치료 말이 이어져야 치료 이름이 되는 말(연골 → 연골 주사, 증식 → 증식치료) */
const isHalfCare = (word: string) => ['주사', '치료', '차단술'].some((tail) => isCare(`${word} ${tail}`))
/** 이름에서 적은 말 바로 뒤에 이어지는 치료 말 */
const CARE_NEXT = /^[^\p{L}\p{N}]*(?:치료|주사[액제]?|시술|요법|차단술?|술)(?!\p{L})/u

/** 이름에서 적은 말 다음에 남는 글. 이름이 그 말로 시작하지 않으면 null */
function restOf(word: string, name: string): string | null {
  let i = 0
  for (const letter of word) {
    while (i < name.length && !/[\p{L}\p{N}]/u.test(name[i]!)) i++
    if (name[i] !== letter) return null
    i++
  }
  return name.slice(i)
}

/**
 * 이름의 앞부분만 적어 그것을 부른 것인가(도수 → 도수치료 30분, 20대 → 20대 이하).
 * 앞글자가 같다고 다 맞추면 모르는 병원 이름(대한 · 하나)이 약 이름(대한포도당주사액 · 하나로정)에 걸려 자기 병원 숫자로 답한다.
 * 그래서 통계가 아는 치료 이름일 때만이고(표의 줄은 통계 말도), 이름의 낱말이 거기서 끝나거나 치료 말로 끝나야 한다(주사 ≠ 주사약 가). 애매하면 없는 말이다
 */
function isStart(word: string, name: string, inRows: boolean): boolean {
  const typed = alike(word)
  const rest = typed.length < 2 ? null : restOf(typed, soft(name))
  if (rest === null || plain(rest) === '' || (/[a-z\d]$/.test(typed) && /^[a-z\d]/.test(rest))) return false // 도수치료 3 ≠ 도수치료 30분
  if (isCare(word) || (inRows && isStatWord(word))) return !/^\p{L}/u.test(rest) || CARE_NEXT.test(rest)
  return isHalfCare(word) && CARE_NEXT.test(rest)
}

type Named<T> = { name: string; value: T }
/** 똑같은 이름(없으면 뜻이 같은 이름) */
function exactIn<T>(list: readonly Named<T>[], word: string): Named<T>[] {
  const same = list.filter(({ name }) => plain(name) === plain(word))
  return same.length > 0 ? same : list.filter(({ name }) => alike(name) === alike(word))
}
const startsIn = <T>(list: readonly Named<T>[], word: string, inRows = false) => list.filter(({ name }) => isStart(word, name, inRows))

/** 원장님 이름의 낱말들(김하나 원장 · 1진료실). 직함은 뗀다 */
const nameParts = (name: string) => name.split(/[^\p{L}\p{N}]+/u).flatMap((part) => part.replace(/(?:대표|부)?(?:원장|과장|선생)님?$/, '') || [])
const SURNAME = /^([가-힣]{1,2})원장$/

// ── 말 하나 ────────────────────────────────────────────────

type Doctor = Names['clinic']['doctors'][number]
type Rx = NonNullable<Look['rx']>
type Hit = { kind: 'row'; label: string } | { kind: 'doc'; doc: Doctor } | { kind: 'rx'; rx: Rx; label: string }
type Known = { rows: Named<Hit>[]; starts: Named<Hit>[]; weekdays: Named<Hit>[]; doctors: readonly Doctor[]; groups: Named<Hit>[]; codes: Named<Hit>[]; rx: boolean }

function knownOf(model: CardModel, item: BoardItem, { clinic, slices }: Names): Known {
  const table = model.kind === 'ok' ? model.table : null
  const labels = (lefts: readonly number[]) => [...new Set((table?.rows ?? []).flatMap((row) => lefts.map((i) => cellText(row[i]))))].map((label): Named<Hit> => ({ name: label, value: { kind: 'row', label } }))
  const codes = Object.entries(slices.rx.names).map(([key, name]) => ({ code: key.replace(/^code:/, ''), name }))
  const rows = labels(table?.lefts ?? [])
  const groups = clinic.groups.map(({ key, name }): Named<Hit> => ({ name, value: { kind: 'rx', rx: { pick: { kind: 'group', key }, name }, label: name } }))
  const twins = new Set(codes.filter(({ code, name }) => codes.some((one) => one.code !== code && one.name === name)).map(({ name }) => name))
  return {
    rows,
    // 원장님 이름은 앞부분만으로 맞추지 않는다(나래 = 병원 이름일 수 있다). 원장님 줄이 섞인 표면 치료 줄만
    starts: DOCTOR_ROWS.has(item.id) || item.id === 'c39' ? rows.filter((row) => groups.some((group) => plain(group.name) === plain(row.name))) : rows,
    weekdays: labels((table?.lefts ?? []).filter((i) => table?.head[i] === '요일')),
    doctors: clinic.doctors,
    groups,
    codes: codes.map(({ code, name }) => ({ name, value: { kind: 'rx', rx: { pick: { kind: 'code', code }, name: name || code }, label: twins.has(name) ? `${name} (${code})` : name || code } })),
    rx: item.rx,
  }
}

const hitsOf = (list: readonly Named<Hit>[]) => list.map(({ value }) => value)
const codeOf = (hit: Hit) => (hit.kind === 'rx' && hit.rx.pick.kind === 'code' ? hit.rx.pick.code.toLowerCase() : null)

/** 이름이 똑같은 원장님. 성만 적었으면(김원장) 성이 같은 분들 */
function doctorsOf(doctors: readonly Doctor[], word: string): Hit[] {
  const surname = SURNAME.exec(word)?.[1]
  const same = doctors.filter(({ name }) => plain(name) === plain(word) || nameParts(name).includes(word))
  const found = same.length > 0 || surname === undefined ? same : doctors.filter(({ name }) => nameParts(name).some((part) => part.startsWith(surname) && part.length > surname.length))
  return found.map((doc) => ({ kind: 'doc', doc }))
}

/** 적은 글자 그대로 찾기: 표의 줄 → 원장님 → 처방 묶음 → 처방 이름 · 코드. 똑같은 이름이 앞부분만 적은 이름(isStart)보다 먼저다 */
function findAs(word: string, { rows, starts, weekdays, doctors, groups, codes, rx }: Known): Hit[] {
  const day = /^([월화수목금토일])요일$/.exec(word)?.[1]
  const row = [...exactIn(rows, word), ...(day === undefined ? [] : exactIn(weekdays, day))]
  if (row.length > 0) return hitsOf(row)
  const doc = doctorsOf(doctors, word)
  if (doc.length > 0) return doc
  const group = hitsOf(exactIn(groups, word))
  const near = hitsOf(startsIn(starts, word, true))
  // 처방으로 나뉘는 통계면 '도수치료'는 '도수치료 30분' 줄이 아니라 도수치료 묶음이다
  if (group.length > 0 && (rx || near.length === 0)) return group
  if (near.length > 0) return near
  const wide = hitsOf(startsIn(groups, word))
  if (wide.length > 0) return wide
  const code = codes.filter(({ value }) => codeOf(value) === plain(word))
  if (code.length > 0) return hitsOf(code)
  const named = exactIn(codes, word)
  return hitsOf(named.length > 0 ? named : startsIn(codes, word))
}

/** 그대로 없으면 토씨(나래봄과)나 '치료'(주사치료)를 떼고 똑같은 이름을 찾는다. 주사랑의 '랑'은 떼지 않는다 */
function find(word: string, known: Known): Hit[] {
  if (isStranger(word)) return []
  const found = findAs(word, known)
  if (found.length > 0) return found
  for (const tail of [/[과와의도만]$/, /\s?치료$/]) {
    const stem = word.replace(tail, '')
    if (stem === word || stem.length < 2) continue
    const exact = [...hitsOf(exactIn(known.rows, stem)), ...doctorsOf(known.doctors, stem), ...hitsOf(exactIn(known.groups, stem)), ...hitsOf(exactIn(known.codes, stem))]
    if (exact.length > 0) return findAs(stem, known)
  }
  return []
}

/** 자모 하나만 다른 이름들(AC-13501.9). 세 글자부터이고 숫자 · 영문이 든 말은 고치지 않는다. 이름 통째가 먼저, 다음이 첫 낱말이다 */
function nearTo(word: string, { rows, doctors, groups, codes }: Known): string[] {
  const typed = plain(word)
  if (typed.length < SHORT || !/^[가-힣]+$/.test(typed) || isStranger(word)) return []
  const names = [...rows.map(({ name }) => name), ...doctors.flatMap(({ name }) => nameParts(name)), ...[...groups, ...codes].map(({ name }) => name)]
  const pick = (list: readonly string[]) => [...new Map(list.filter((name) => isNear(typed, plain(name))).map((name) => [plain(name), name])).values()]
  const whole = pick(names)
  return whole.length > 0 ? whole : pick(names.flatMap((name) => name.split(/\s/).slice(0, 1)))
}

// ── 모두 모으기 ────────────────────────────────────────────

const labelOf = (hit: Hit) => (hit.kind === 'doc' ? hit.doc.name : hit.label)
const distinct = <T>(list: readonly T[], key: (one: T) => string) => [...new Map(list.map((one) => [key(one), one])).values()]
const pickKey = ({ rx: { pick } }: Extract<Hit, { kind: 'rx' }>) => (pick.kind === 'group' ? `group:${pick.key}` : pick.kind === 'code' ? `code:${pick.code}` : 'all')

/** 원장님이 줄인 표에서 그 원장님 줄(나래봄 · 나래봄 내원). 없으면 이름을 그대로 넘겨 자료가 없다고 적게 한다 */
function doctorRows({ name }: Doctor, { rows }: Known): string[] {
  const mine = rows.filter((row) => plain(row.name) === plain(name) || row.name.startsWith(`${name} `)).map((row) => row.name)
  return mine.length > 0 ? mine : [name]
}

/**
 * 남은 말 모두 → 카드를 보는 눈, 또는 정해 둔 글. model = 아무것도 거르지 않은 카드.
 * last가 아니면 아직 읽을 자료(원장님 목록 · 처방 이름표)가 남은 것이라, 못 맞췄거나 여럿에 맞은 말이 있을 때 null이다.
 * own = 자기 병원 하나를 물은 글. 그때만 없는 말 다음 줄에 이 통계를 권한다(다른 병원을 물은 사람에게 자기 병원 숫자를 권하지 않는다)
 */
export function lookOf(words: readonly string[], model: CardModel, item: BoardItem, names: Names, last = true, own = false): Look | Say | null {
  const again = own ? item : null
  const known = knownOf(model, item, names)
  const heard: Look['heard'] = []
  const found: { word: string; hit: Hit }[] = []
  let whole = false // 빈 카드라 지키지 못한 말이 있다: 나머지로도 거르지 않고 카드가 빈 까닭으로 답한다
  for (const word of words) {
    let hits = find(word, known)
    if (hits.length !== 1 && !last) return null
    if (hits.length === 0) {
      // 빈 카드면 그 줄이 있는지 알 수 없으니 통계 말을 없는 말이라고 하지 않는다
      if (model.kind !== 'ok' && isStatWord(word)) {
        whole = true
        continue
      }
      const near = nearTo(word, known)
      if (near.length === 0) return noWord(word, again)
      if (near.length > 1) return pickOne(word, near)
      heard.push({ from: word, to: near[0]! })
      hits = find(near[0]!, known)
      if (hits.length === 0) return noWord(word, again) // 고친 말이 이름의 앞부분뿐이다(대한약품 → 대한약품 포도당)
    }
    if (hits.length !== 1) return pickOne(word, hits.map(labelOf))
    found.push({ word, hit: hits[0]! })
  }

  const rows = found.flatMap(({ hit }) => (hit.kind === 'row' ? [hit.label] : []))
  const docs = distinct(found.flatMap(({ hit }) => (hit.kind === 'doc' ? [hit.doc] : [])), ({ code }) => code)
  const rxs = distinct(found.flatMap(({ hit }) => (hit.kind === 'rx' ? [hit] : [])), pickKey)
  const joined = (kinds: Hit['kind'][]) => found.filter(({ hit }) => kinds.includes(hit.kind))
  const several = (list: typeof found) => pickOne(list.map(({ word }) => word).join(' · '), list.map(({ hit }) => labelOf(hit)))

  let look: Look = { ...WHOLE, rows: [...new Set(rows)], heard }
  if (docs.length > 0) {
    const only = names.clinic.doctors.length === 1 && !known.rows.some((row) => plain(row.name) === plain(docs[0]!.name) || row.name.startsWith(`${docs[0]!.name} `))
    if (DOCTOR_ROWS.has(item.id)) {
      // 원장님이 한 분인 병원의 카드나 빈 카드는 줄이 없다: 카드 통째가 그 원장님 것이다
      look = model.kind !== 'ok' || only ? { ...look, doc: docs[0]! } : { ...look, rows: [...new Set([...look.rows, ...docs.flatMap((doc) => doctorRows(doc, known))])] }
    } else if (!item.doc) {
      if (model.kind === 'ok') return say(dimText(item, 'doc'))
      whole = true
    } else if (docs.length > 1) return several(joined(['doc']))
    else look = { ...look, doc: docs[0]! }
  }
  if (rxs.length > 0) {
    const { rx } = rxs[0]!
    const cannot = !item.rx || (rxs.some((hit) => hit.rx.pick.kind === 'code') && NO_CODE.has(item.id))
    if (cannot) return model.kind === 'ok' ? say(dimText(item, 'rx')) : { ...WHOLE, heard }
    // 처방 줄(도수치료)과 다른 처방(MT200)을 함께 짚었으면 어느 것인지 모른다
    const treatments = new Set([...known.groups, ...known.codes].map(({ name }) => plain(name)))
    const inRows = found.filter(({ hit }) => hit.kind === 'row' && treatments.has(plain(hit.label)))
    if (rxs.length > 1 || inRows.length > 0) return several(found.filter((one) => one.hit.kind === 'rx' || inRows.includes(one)))
    look = { ...look, rx }
  }
  return whole ? { ...WHOLE, heard } : look
}
