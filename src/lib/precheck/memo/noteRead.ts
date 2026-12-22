import { REGION, regionOf, RX_PROC, wordRe } from './chart'
import type { MemoItem } from './types'

// 특정내역 문구를 채울 값을 차트 줄에서 읽는다(specs/dx-input AC-18511.3) [환자 자료 구역, 순수 계산].
// 메모 글의 부위 고르기(engine.ts pickSites)와 따로다: 특정내역은 그대로 청구에 들어가므로, 그 처방의 것이 분명하지 않으면 비워 두고 사람이 채운다.
// 그래서 다른 시술이 섞인 조각, 다음에 할 것 · 취소한 것 · 지난 것을 적은 조각의 값은 쓰지 않는다

export type NoteSite = { rg: string; side: string }
export type NoteRead = {
  /** 부위마다 좌우('' = 모름, both = 양쪽). 고르지 못하면 null */
  sites: NoteSite[] | null
  /** 부위를 못 골랐을 때 쓰는, 그 처방 줄에 적힌 좌우 */
  side: string
  round: number | null
  /** 레벨을 읽을 글(그 처방 하나만 적힌 조각) */
  levels: string[]
}
/** 병원이 정한 부위로 알아볼 차트 말(engine SITE_WORDS 가운데 이 처방의 것) */
type SiteWord = { re: RegExp; site: string }

const SIDE = /\b(?:Rt|Lt|both|right|left|bilateral)\b|우측|좌측|양측|양쪽|오른쪽?|왼쪽?/gi
const SIDE_OF: Record<string, string> = { rt: 'Rt', right: 'Rt', 우측: 'Rt', 오른: 'Rt', 오른쪽: 'Rt', lt: 'Lt', left: 'Lt', 좌측: 'Lt', 왼: 'Lt', 왼쪽: 'Lt' }
const OTHER_PROC = new RegExp(`${RX_PROC.source}|도수|물리치료|물치|충격파|운동치료|견인|증식치료|프롤로|주사|\\binj\\b|injection|aspiration|천자|\\bPDRN\\b|\\bPRP\\b`, 'gi')
/** 차단술 · 주사를 가리키는 넓은 말: 이 처방이 차단술 · 주사면 다른 시술이 아니다 */
const NEEDLE = /주사|\binj\b|injection|차단/i
/** 같은 시술의 다른 이름 */
const SAME_NAMES = [['ESWT', '체외충격파', '충격파'], ['도수치료', '도수'], ['증식치료', '프롤로', 'prolo']]
/** 메모 글은 부위로 읽지 않는 줄임말(메모 글자는 그대로 두려고 여기서만 더한다) */
const ALSO: Record<string, string> = { cervical: String.raw`(?<!(?:femoral|femur|humeral|surgical)\s+)\bneck\b|(?<![가-힣])목(?![가-힣])|(?<![가-힣])목(?=과|와|도\s|부위)|\bC\s?[2-7]\b|\bC(?=-?\s?MBB)|(?<=MBB\s)C\b`, lumbar: String.raw`\bLBP\b|\blow(?:er)?\s+back\b|\bL\s?[1-5]\b|\bL(?=-?\s?MBB)|(?<=MBB\s)L\b` }
/** 우리 부위 이름이 없는 곳. 끼어 있으면 부위를 고르지 않는다 */
const NO_NAME = /(?<![가-힣])등(?=\s*(?:$|[,/)]|통증|부위|쪽|과\s|이\s))|흉추|골반|천추|천장|꼬리뼈|종아리|허벅지|T-?spine|thoracic|(?<!low(?:er)?\s+)\bback\b|\bSIJ?\b|coccyx|thigh|\bcalf\b/i
const UNKNOWN = '?'
const REGIONS = REGION.map(([key, , re]) => {
  const source = Object.hasOwn(ALSO, key) ? `${re.source}|${ALSO[key]}` : re.source
  return { key, re: new RegExp(source, 'i'), all: new RegExp(source, 'gi') }
})
/** 예정 · 취소라고 적은 줄은 줄 전체가 오늘 한 것이 아니다(그 말이 없고 시행했다고 적은 조각만 예외) */
const LINE_OFF = /예정|취소|보류/
const DONE = /시행|완료|실시|받음|했/
/** 다음에 할 것 · 하지 않은 것 · 지난 것 · 다른 병원 것. '3주 전부터' · '지난주보다'는 아픈 지 얼마 됐다는 말이라 아니다 */
const PART_OFF = /예정|취소|보류|예약|거부|권유|권함|고려|하기로|안\s*함|못\s*함|미시행|재내원|f\/u|다음\s*(?:주|번|달|에)|담주|내일|모레|(?:지난\s*(?:주|번|달)|어제|\d\s*(?:일|주|개월|달|년)\s*전|작년|이전|예전|과거)(?!\s*(?:부터|보다))|타\s*(?:원|병원|의원)|다른\s*병원|\d\s*(?:일|주|개월|달)\s*(?:뒤|후)/i
/** 오늘 한 것 뒤에 붙인 다음 약속은 떼고 본다: (다음 예약 12/24) · 1주 후 재진 */
const NEXT_VISIT = /(?:\d+\s*(?:일|주|개월|달)\s*(?:뒤|후)|다음\s*주|담주)(?:에)?\s*(?:재진|재내원|내원|방문|예약|경과\s*관찰|f\/u)/gi
/** 처방 줄이 아닌 곳에서 부위를 볼 때 빼는 말: 수술 · 사진 · 괜찮다는 말 */
const NOT_NOW = /수술|\bop\b|s\/p|x-?ray|사진|정상|\bn-?s\b|없(?:음|어|다|고)|괜찮/i
const AMOUNT = /\d+(?:\.\d+)?\s*(?:회차|회|차|분|일|주|cc|ml|mg)/gi
/** 3,4,5 · L4-5, L5-S1처럼 레벨 숫자 사이의 쉼표 · 빗금은 나눔이 아니다. 뒤 숫자가 횟수 · 시간이면 나눔이다 */
const LEVEL_SEP = /(\d)\s*([,/+])\s*(?=(?:[CTLS]-?\s*)?\d+(?!\d)(?!(?!번(?!째))[가-힣])(?!\s*(?:회|차|분|일|주|mg|cc|ml|개월|달|점|:)))/gi
const HELD = '\uE000\uE001\uE002'
// 5/10회차 · 1-2회차 · 1.5회차는 몇 회차인지 또렷하지 않다
const ROUND = /(?<![\d.])(?<!\d\s*[/~,\-–·]\s*)(?<!총\s*)(\d{1,3})\s*(?:회차|차(?![가-힣])(?!\s*(?:병원|의료|의원|기관|검진)))/g
/** 회차 바로 뒤에 와도 되는 말. 나머지(보다 · 효과 · 끊음 · 사고 …)는 오늘 회차인지 모른다 */
const ROUND_NEXT = /^째?\s*(?:$|[^A-Za-z가-힣\s]|(?:시행|완료|실시|진행|치료|도수|충격파|함)(?!\s*(?:후|이후|뒤|하고|받고|까지|끝)))/

/** 다음 약속 · 괜찮다는 괄호를 떼고, 붙은 글자 때문에 다른 부위로 읽히는 말을 떼어 놓는다: 손목이 → 경추(목이)가 아니다, 정형외과 → 족관절(외과)이 아니다 */
const tidy = (value: string) =>
  value
    .replace(/(?<=[가-힣])(?<![뒷앞])목(?=이|은|을)/g, '목 ')
    .replace(NEXT_VISIT, ' ')
    .replace(/\([^()]*\)/g, (group) => (PART_OFF.test(group) || NOT_NOW.test(group) ? ' ' : group))
    .replace(/(?:정형|신경|일반|성형|흉부|구강)\s*외과|외과(?=\s*(?:의원|병원|에서|진료|전문))/g, '병원')

/** 줄 조각: 괄호 밖의 쉼표 · 빗금 · 쌍반점 · 더하기와 문장 끝에서 나눈다 */
function partsOf(line: string): string[] {
  const guarded = line.replace(LEVEL_SEP, (_, digit: string, sep: string) => digit + HELD[',/+'.indexOf(sep)])
  const out: string[] = []
  let cur = ''
  let depth = 0
  for (let i = 0; i < guarded.length; i++) {
    const ch = guarded[i]
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1)
    if (depth === 0 && (',/;+\n'.includes(ch) || (ch === '.' && /\s/.test(guarded[i + 1] ?? '')))) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((part) => part.replace(/[\uE000-\uE002]/g, (held) => ',/+'[HELD.indexOf(held)]).trim()).filter(Boolean)
}

const sidesIn = (value: string) => [...value.matchAll(SIDE)].map(([word]) => SIDE_OF[word.toLowerCase()] ?? 'both')
/** 적힌 좌우를 하나로: 양쪽이거나 오른쪽 · 왼쪽이 다 있으면 both */
function joined(sides: Iterable<string>): string {
  const all = new Set([...sides].filter(Boolean))
  return all.has('both') || all.size > 1 ? 'both' : ([...all][0] ?? '')
}
const only = <T,>(values: Iterable<T>): T | undefined => {
  const all = new Set(values)
  return all.size === 1 ? [...all][0] : undefined
}

function regionsAt(value: string, siteWords: readonly SiteWord[]): { key: string; from: number; to: number }[] {
  const at = (key: string, re: RegExp) => {
    const hit = re.exec(value)
    return hit ? [{ key, from: hit.index, to: hit.index + hit[0].length }] : []
  }
  const found = REGIONS.flatMap(({ key, re }) => at(key, re))
  const one = found.length ? null : regionOf(value)
  if (one) found.push({ key: one, from: 0, to: 0 })
  if (NO_NAME.test(value)) found.push({ key: UNKNOWN, from: value.length, to: value.length })
  for (const { re, site } of siteWords) if (!found.some(({ key }) => key === site)) found.push(...at(site, re))
  return found.sort((a, b) => a.from - b.from)
}

/** 글 하나에 적힌 좌우. 오른쪽 · 왼쪽이 떨어져 있으면 어느 것이 이 부위 것인지 모른다 */
const TOGETHER = /(?:Rt|right|우측|오른쪽?)\.?\s*(?:[/&+,·]|and|및|과|와)?\s*(?:Lt|left|좌측|왼쪽?)|(?:Lt|left|좌측|왼쪽?)\.?\s*(?:[/&+,·]|and|및|과|와)?\s*(?:Rt|right|우측|오른쪽?)/i
const sideIn = (value: string) => only(sidesIn(value)) ?? (TOGETHER.test(value) ? 'both' : '')

/** 글 하나의 부위와 좌우. 부위가 여럿이면 좌우는 바로 앞에 적힌 것만 그 부위의 것이고, 마지막 부위 뒤에도 좌우가 있으면(뒤에 적는 버릇) 모른다 */
function sitesIn(value: string, siteWords: readonly SiteWord[]): NoteSite[] {
  const found = regionsAt(value, siteWords)
  if (found.length === 1) return [{ rg: found[0].key, side: sideIn(value) }]
  if (found.length && sidesIn(value.slice(found[found.length - 1].to)).length) return found.map(({ key }) => ({ rg: key, side: '' }))
  return found.map(({ key, from }, i) => ({ rg: key, side: only(sidesIn(value.slice(i ? found[i - 1].to : 0, from))) ?? '' }))
}

/** 비트 처방 이름의 꼬리(괄호)를 뗀 이름: 도수치료(30분) → 도수치료 */
const bare = (name: string) => name.replace(/\s*[([].*$/, '').trim()
/** 회차 바로 뒤에 부위 · 좌우가 이어지나: 3회차 Rt knee */
function startsWithSite(value: string): boolean {
  const next = value.trimStart()
  return next.search(SIDE) === 0 || REGIONS.some(({ re }) => next.search(re) === 0)
}

/** 부위 · 좌우 · 횟수만 적은 조각인가: 앞뒤 처방 조각에 이어진 말로 본다('도수치료 Rt shoulder, neck') */
function isPure(value: string): boolean {
  let rest = value.replace(AMOUNT, ' ').replace(SIDE, ' ')
  for (const { all } of REGIONS) rest = rest.replace(all, ' ')
  return rest.replace(NO_NAME, ' ').replace(/부위|부(?![가-힣])|쪽|joint|spine|[양및과와]|\band\b|[^A-Za-z가-힣]/gi, '') === ''
}

/**
 * words = 그 처방을 가리키는 말(정한 이름 · 비트 처방 이름 · 코드 표의 메모 이름 · 코드), others = 같은 날 다른 처방의 이름,
 * main = 주상병 이름(차트에 부위가 없을 때만 본다)
 */
export function readNote(items: readonly MemoItem[], ask: { words: string[]; others: string[]; siteWords: readonly SiteWord[]; main: string }): NoteRead {
  const given = ask.words.flatMap((word) => [word, bare(word)])
  const same = SAME_NAMES.filter((group) => given.some((word) => group.some((name) => word.toLowerCase().includes(name.toLowerCase())))).flat()
  const words = [...new Set([...given, ...same].map((word) => word.trim()))].filter((word) => word.length > 1).sort((a, b) => b.length - a.length)
  const mine = words.length ? new RegExp(words.map(wordRe).join('|'), 'gi') : null
  const names = words.join(' ').toLowerCase()
  const needle = NEEDLE.test(names) || words.some((word) => RX_PROC.test(word) && !/ESWT|prolo/i.test(word))
  const strangers = [...new Set(ask.others.map(bare))].filter((name) => name.length > 1 && !names.includes(name.toLowerCase())).map((name) => new RegExp(wordRe(name), 'i'))
  const has = (value: string) => mine !== null && value.search(mine) >= 0
  /** 그 처방 말고 다른 시술도 적혀 있나 */
  const mixed = (value: string) => {
    const rest = mine ? value.replace(mine, ' ') : value
    return [...rest.matchAll(OTHER_PROC)].some(([hit]) => !names.includes(hit.trim().toLowerCase()) && !(needle && NEEDLE.test(hit))) || strangers.some((re) => re.test(rest))
  }

  const lines = items.map((item) => {
    const line = tidy(has(item.t) || !has(item.raw) ? item.t : item.raw)
    const off = LINE_OFF.test(line)
    const parts = partsOf(line).map((value) => ({ value, off: PART_OFF.test(value) || (off && !DONE.test(value)), mixed: mixed(value), mine: has(value) }))
    return { dx: item.k === 'dx', parts, mixed: parts.some((part) => part.mixed) }
  })

  const named: NoteSite[] = []
  const levels: string[] = []
  const rounds: number[] = []
  const sides: string[] = []
  for (const { parts } of lines) {
    parts.forEach((part, at) => {
      if (!part.mine || part.off) return
      if (part.mixed) {
        // 다른 시술과 한 조각: 처방 이름이 곧 부위인 것(SSNB)과 그 이름 바로 앞에 붙은 좌우만 안다
        const [word] = part.value.match(mine!) ?? ['']
        const rg = regionsAt(word, []).at(0)?.key
        const before = part.value.slice(0, part.value.search(mine!)).trimEnd()
        const [near] = /[A-Za-z가-힣]+$/.exec(before) ?? ['']
        if (rg) named.push({ rg, side: joined(sidesIn(near)) })
        return
      }
      const joins = (one: (typeof parts)[number] | undefined) => one !== undefined && !one.off && !one.mixed && !one.mine && isPure(one.value)
      let from = at
      let to = at
      while (joins(parts[from - 1])) from--
      while (joins(parts[to + 1])) to++
      // 앞쪽 조각이 다른 시술에 이어진 것이면 그 시술의 부위다
      if (from > 0 && parts[from - 1].mixed) from = at
      const texts = parts.slice(from, to + 1).map(({ value }) => value)
      const found = texts.flatMap((value) => sitesIn(value, ask.siteWords))
      named.push(...(only(found.map(({ rg }) => rg)) === undefined ? found : [{ rg: found[0].rg, side: joined(texts.map(sideIn)) }]))
      sides.push(...texts.flatMap(sidesIn))
      levels.push(...texts.map((value) => value.replace(AMOUNT, ' ')))
      texts.forEach((value, n) => {
        const said = value.search(mine!)
        for (const hit of value.matchAll(ROUND)) {
          if (said >= 0 && said < hit.index && /후|뒤/.test(value.slice(said, hit.index))) continue
          // '2, 3회차'는 쉼표에서 나뉘어 앞 조각이 숫자로 끝난다
          if (n > 0 && !value.slice(0, hit.index).trim() && /\d\s*$/.test(texts[n - 1])) continue
          const next = value.slice(hit.index + hit[0].length)
          if (ROUND_NEXT.test(next) || startsWithSite(next) || next.trimStart().search(mine!) === 0) rounds.push(Number(hit[1]))
        }
      })
    })
  }

  /** 다른 시술이 없는 줄에서 읽은 부위와 좌우 */
  const seen = (dxOnly: boolean) =>
    lines.filter((line) => (dxOnly ? line.dx : !line.mixed)).flatMap(({ parts }) => parts.filter((part) => !part.off && !part.mixed && !NOT_NOW.test(part.value)).flatMap((part) => sitesIn(part.value, ask.siteWords)))
  /** 그 부위를 적은 곳마다 좌우가 하나로 같을 때만 */
  const sideElsewhere = (rg: string) => only(seen(false).filter((site) => site.rg === rg && site.side).map((site) => site.side)) ?? ''

  const pick = (): NoteSite[] | null => {
    if (named.length) {
      const keys = [...new Set(named.map(({ rg }) => rg))]
      if (keys.includes(UNKNOWN)) return null
      return keys.map((rg) => ({ rg, side: joined(named.filter((site) => site.rg === rg).map((site) => site.side)) || sideElsewhere(rg) }))
    }
    const main = sitesIn(tidy(ask.main), [])
    for (const dxOnly of [true, false]) {
      const keys = [...new Set(seen(dxOnly).map(({ rg }) => rg))]
      // 처방 줄이 아닌 곳의 부위는 하나뿐이고 주상병과 어긋나지 않을 때만
      if (keys.length > 1 || (keys.length === 1 && (keys[0] === UNKNOWN || (main.length > 0 && !main.some(({ rg }) => rg === keys[0]))))) return null
      if (keys.length === 1) return [{ rg: keys[0], side: sideElsewhere(keys[0]) }]
    }
    return main.length === 1 && main[0].rg !== UNKNOWN ? main : null
  }
  return { sites: pick(), side: joined(sides), round: only(rounds) ?? null, levels }
}
