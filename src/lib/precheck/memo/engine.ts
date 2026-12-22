import type { ClaimMonth, History, PrevFill, RxLine, Visit } from '@/types/precheck'
import {
  PCODE, REGION, RG_EN, RX_NONBEN, RX_PROC, SIDE_EN, SIDE_STYLES, SIDE_TOK, FINGER_RE,
  cleanKo, codeSet, dayDiff, distSide, durOf, dxKo, expandAek, filterByRxOriginal, fxOf, imgKo, imgSrc, klOf, lineKindOf, normLine, reEsc, regionOf, segProcNames, sideKey, sideOf, splitProc, stripNonBen, wordRe,
} from './chart'
import { defaultDictionary, dictionaryTerms, normalizeDictionary } from './dictionary'
import { DEFAULT_INTERVAL_CODES, DEFAULT_INTERVAL_DAYS, DEFAULT_MAIN_CENTRAL_CODES, DEFAULT_TWO_SITE_RULES } from './engineDefaults'
import { DEFAULT_ARA } from './phrases'
import type { DrugChoice, DrugPlace, LineFact, MemoCode, MemoDictionary, MemoItem, MemoParts, MemoSegment, MemoTables, MemoVisit, Phrases, PrevCartilage, QuantityMap, Region, RxAddition } from './types'

// 청구메모 글 만들기(원본 mx999_v22.html, seoseungkwan/shared@2a1069b). 원본 스크립트를 끝까지 돌린 뒤의 함수를 옮겼다(design.md 19-2).
// 원본 전역 값(TPL·CODEMAP·RXDATA·FILL_VISIT)은 이 엔진 하나의 안쪽 값이 된다. 문구·표기·약은 받은 설정에서만 읽는다(AC-014.7). [환자 자료 구역]
// 옮기지 않은 것(골든 knownDiffs에 적었다): 병원 모드(TPL.__catalog), 옛 좌우 규칙(검사가 2로 바꾼다), 화면 점검 칸(checks·chips·tags·have), 고친 메모 칸 edits(fullText 밖에서 받는다).
// 일부러 다른 것: 약 규칙(design.md 19-4). 원본 DRUG_EN·리도카인 이름·A49 글자·ARA_RE·drugLocal 대신 procedureDrugs만 본다. 약 계획은 drugPlan이 한 곳에서 정한다

const SIDE_WORD = '(?:\\b(?:both|Rt|Lt|right|left)\\b|양측|양쪽|우측|좌측|\\[좌우\\s*확인\\])'
const MISS_SITE = '[부위 확인]'
const TEMPLATE_TOKENS = ['좌우', '한글방향', '영문방향', '레벨', '부위', '시술', '약제', 'KLG', '검사', '기간', '진단', '영상']
const LEVEL_CODES = new Set(['LA248', 'LA354', 'LA355', 'LA356', 'LA358', 'LA359'])
/** 역할도 깃발도 없는 약의 연골주사 짐작(이름). 병원 약 이름은 createMemoEngine의 cartilageNames가 더한다 */
/** 연골주사 약 이름 짐작. 효소 히알루로니다제(hyaluronidase)는 빼고(drugRoles.ts 'hyaluron(?!idase)'와 같은 뜻, memo-auto AC-10720.4) */
const CARTILAGE_NAME = /아라간|히알(?!루?로니다제|우로니다제)|하이알(?!루?로니다제)|hyal(?!uronidase)|연골\s*주사/i
/** 처방명이 연골주사 약 이름 짐작에 맞나(CARTILAGE_NAME). 저절로 만들기가 연골주사 약을 제외하지 않게 쓴다(memo-auto AC-10721.7) */
export const cartilageDrugNamed = (name: string): boolean => CARTILAGE_NAME.test(name)
/**
 * 연골주사 줄의 안쪽 표시(chart.ts 사전 '연골주사 = 아라간' 등). 차트의 그 병원 연골주사 약 이름도 이 글자로 읽는다(clinic-profile design.md 11절).
 * 메모 글에 이 글자를 쓰지 않는다: 약 이름 자리는 그날 처방한 연골주사 약 이름 → cartilageNames[0] → CARTILAGE_UNKNOWN 차례다
 */
const CARTILAGE_TOKEN = '아라간'
/** 연골주사 약 이름을 모르는 날의 약 이름 자리(AC-6609.2) */
const CARTILAGE_UNKNOWN = '연골주사약'
const IA_SET_CODES = /^(LA274|LA272)$/i
/** IA 줄 부위로 읽는 관절(AC-3001.1). 척추·늑골·상지는 IA 부위가 아니다. 빈칸 단추의 주상병 관절 후보도 이 값이다(claim-memo-tune design.md 6-3) */
export const IA_REGIONS: readonly string[] = ['shoulder', 'knee', 'ankle', 'elbow', 'wrist', 'hip', 'hand', 'foot']
const IA_WORD = /\bIA\b|관절강|관절내|intra.?artic|injection/i
/** 연골주사 날 일반 IA 줄로 고를 차트 줄의 IA 말(AC-3001.2). 'injection'만 있는 줄은 다른 시술 줄이라 고르지 않는다 */
const IA_LINE_WORD = /\bIA\b|관절강|관절내|intra.?artic/i
/** 천자(C8140010) 줄 부위로 먼저 볼 차트 말(design.md 9-1절 표) */
const ASPIRATION_WORD = /aspir|\basp\b|천자|흡인|tapping/i
/** fixedPhrases 칸이 없을 때 쓰는 고정 멘트. 설정 화면도 이 값을 보인다(phrases/constants.ts가 다시 내보냄) */
export const FIXED_FALLBACK: readonly { token: string; text: string; on: boolean }[] = [{ token: 'C-arm', text: 'C-arm guide 하에', on: true }, { token: 'Sono', text: 'Sono guide 하에', on: true }, { token: '시행함', text: '시행함', on: true }]
/** siteNames 칸이 없을 때 쓰는 부위 영어 표기. 설정 화면도 이 값을 보인다 */
export const SITE_FALLBACK: Readonly<Record<string, string>> = { cervical: 'C', lumbar: 'L', shoulder: 'shoulder', knee: 'knee', ankle: 'ankle', elbow: 'elbow', wrist: 'wrist', hand: 'hand', hip: 'hip', chest: 'rib', foot: 'foot', upper: 'upper extremity' }
const LEVEL_NOTATION_SUFFIX = '(?![A-Za-z0-9.])'

const text = (value: unknown) => String(value ?? '')
const upper = (value: unknown) => String(value ?? '').toUpperCase()
const codeEscape = (value: unknown) => text(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 건초내주사로 알아볼 차트 말의 처음 값(TPL.tsWords가 비었을 때, claim-learn AC-9308.4). 설정 화면도 이 글을 보인다 */
export const TS_WORDS_FALLBACK = '건초, tendon sheath, trigger finger, 방아쇠, quervain, tenosyn, TS, STI'
/** 처음 말은 지금까지 쓰던 정규식 조각 그대로다(tenosyn은 tenosynovitis도 잡고, TS·STI는 낱말 경계) */
const TS_WORD_SOURCE: Readonly<Record<string, string>> = { 건초: '건초', 'tendon sheath': 'tendon\\s*sheath', 'trigger finger': 'trigger\\s*finger', 방아쇠: '방아쇠', quervain: 'quervain', tenosyn: 'tenosyn', ts: '\\bTS\\b', sti: '\\bSTI\\b' }
/** 건초내주사 말 정규식(design.md 9절): 칸의 말(쉼표로 나눔)마다 escape하고 영문으로 시작·끝나면 그 쪽은 낱말 경계. 칸이 비면 처음 말 */
function tsWordPattern(words: unknown): RegExp {
  const split = (value: string) => value.split(/[,，\n]/).map((word) => word.trim()).filter(Boolean)
  const list = split(text(words))
  const source = (word: string) =>
    Object.hasOwn(TS_WORD_SOURCE, word.toLowerCase())
      ? TS_WORD_SOURCE[word.toLowerCase()]
      : `${/^[A-Za-z0-9]/.test(word) ? '(?<![A-Za-z0-9])' : ''}${codeEscape(word).replace(/\s+/g, '\\s*')}${/[A-Za-z0-9]$/.test(word) ? '(?![A-Za-z0-9])' : ''}`
  return new RegExp((list.length ? list : split(TS_WORDS_FALLBACK)).map(source).join('|'), 'i')
}
const REGION_KEYS = new Set(REGION.map(([key]) => key))
/** 좌우를 적지 않아도 되는 부위(특정내역 문구, specs/dx-input AC-18511.3) */
const MIDLINE = new Set(['cervical', 'lumbar', 'chest'])
/** 차트 줄이 말하는 손가락(FINGER_RE 이름). 없으면 null */
const fingerOf = (item: MemoItem) => FINGER_RE.find(([re]) => re.test(item.raw || item.t))?.[1] ?? null
/** 글에 나온 부위 키 모두(글에 나온 차례). REGION 말이 없으면 regionOf 덧씌우기(MBB 레벨·neck pain)로 하나 */
function regionsIn(value: string): string[] {
  const found = REGION.map(([key, , re]) => ({ key, at: value.search(re) })).filter(({ at }) => at >= 0).sort((a, b) => a.at - b.at).map(({ key }) => key)
  if (found.length) return found
  const one = regionOf(value)
  return one ? [one] : []
}
/** 차트 줄 조각: 괄호 밖의 쉼표·빗금·쌍반점·더하기로 나눈다(부위 읽기만, claim-learn REQ-9319) */
function lineParts(value: string): string[] {
  const out: string[] = []
  let cur = ''
  let depth = 0
  for (const ch of value) {
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1)
    if (depth === 0 && (ch === ',' || ch === '/' || ch === ';' || ch === '+')) {
      out.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  out.push(cur)
  return out.map((part) => part.trim()).filter(Boolean)
}
const sideTokens = (value: unknown) => [
  ...new Set((text(value).match(/\b(?:Rt|Lt|both|right|left)\b|우측|좌측|양측|양쪽/gi) || []).map((word) => (/^(?:rt|right|우측)$/i.test(word) ? 'Rt' : /^(?:lt|left|좌측)$/i.test(word) ? 'Lt' : 'both'))),
]
const explicitLevel = (value: unknown) => /(?:^|\s)(?:[CTLS]\s*)?\d+(?:\s*[,/\-~]\s*(?:[CTLS]\s*)?\d+)*(?:\s*(?:levels?|레벨))?(?=\s|$)/i.test(text(value))

/** 원본 sideWords: 흔한 좌우 표기를 Rt·Lt·both 또는 우측·좌측·양측으로 */
const koreanSide = (_: string, before: string, side: string) => `${before}${{ 우: '우측', 좌: '좌측', 양: '양측' }[side]} `
const normalizeSideWords = (value: unknown) =>
  text(value)
    .replace(/[(\[]\s*([RLB])\s*[)\]]/g, (_, side: 'R' | 'L' | 'B') => ({ R: 'Rt', L: 'Lt', B: 'both' })[side])
    .replace(/(^|[^A-Za-z0-9])(?:B\/L|bilateral|bilat|bil|bth|bt)(?![A-Za-z0-9])/gi, '$1both')
    .replace(/오른쪽/g, '우측').replace(/왼쪽/g, '좌측').replace(/([우좌양])\s+측/g, '$1측')
    .replace(/(^|[^가-힣])([우좌양])\s*(?=어깨|무릎|슬관절|견관절|고관절|족관절|주관절|허리|발목|손목|팔꿈치|다리|엉덩이|골반|둔부|대퇴|종아리)/g, koreanSide)
    .replace(/(^|[^가-힣])([우좌양])\s+(?=[목발손팔])/g, koreanSide)

/** 원본 normalizeMbbLevels: MBB 레벨 표기를 쉼표로 모은다. 떨어진 레벨의 붙임표는 범위라 그대로 둔다 */
function normalizeMbbLevels(value: unknown): string {
  const source = text(value)
    .replace(/(^|[^A-Za-z0-9])L[ \t]*-?[ \t]*MBB[ \t]*(?=S?\d)/gi, '$1MBB L')
    .replace(/(^|[^A-Za-z0-9])L[ \t]*-?[ \t]*MBB(?![A-Za-z])/gi, '$1MBB L')
    .replace(/(^|[^A-Za-z0-9])C[ \t]*-?[ \t]*MBB(?![A-Za-z])/gi, '$1C-MBB')
    .replace(/(^|[^A-Za-z0-9])MBB([CLT])(?=[ \t]*S?\d)/gi, '$1MBB $2')
    .replace(/(^|[^A-Za-z0-9])mbb(?![A-Za-z])/gi, '$1MBB')
  const head = /(?:^|[^A-Za-z0-9])(?:C-MBB[ \t]*|MBB[ \t]*(?:([CLT])(?![A-Za-z])[ \t]*)?)/gi
  const gap = /[ \t]*([,\-/.~])[ \t]*|[ \t]+|/y
  let out = ''
  let from = 0
  let match: RegExpExecArray | null
  while ((match = head.exec(source))) {
    const digit = /^t$/i.test(match[1] || '') ? '1[0-2]|\\d' : '\\d'
    const token = new RegExp(`(S[ \\t]?[1-5])(?![0-9A-Za-z])|(${digit})(?=$|[^A-Za-z]|S[ \\t]?[1-5]|(?:Rt|Lt|both|right|left)(?![A-Za-z]))`, 'iy')
    const start = head.lastIndex
    const levels: string[] = []
    let at = start
    let last = -1
    let range = false
    for (;;) {
      let next = at
      let sep = ''
      if (levels.length) {
        gap.lastIndex = at
        const found = gap.exec(source)!
        next = at + found[0].length
        sep = found[1] || ''
      }
      token.lastIndex = next
      const found = token.exec(source)
      if (!found) break
      const level = (found[1] || found[2]).replace(/[ \t]/g, '').toUpperCase()
      const order = level[0] === 'S' ? 100 + Number(level.slice(1)) : Number(level)
      if (order <= last) break
      if ((sep === '-' || sep === '~') && !(order - last === 1 || (last === 5 && order === 101))) range = true
      levels.push(level)
      last = order
      at = token.lastIndex
    }
    if (levels.length > 1 && !range) {
      out += source.slice(from, start) + levels.join(',')
      from = at
    }
    head.lastIndex = Math.max(head.lastIndex, at)
  }
  return out + source.slice(from)
}

/** 원본 unresolved: 확인 표시가 남은 메모(AC-014.12). [약 확인: 약 이름]도 걸린다 */
export const unfinished = (memo: unknown) => /\[[^\]\n]*(?:확인|미확인|미정|누락)[^\]\n]*\]|\{[^{}\n]+\}/.test(text(memo))

type Rule = { code: string; names: string[]; codes: string[]; quantity: number | null; mode: string; procedureType: string; conflict: boolean; omit: boolean; preserve: boolean; side: string }
type Renderer = (template: string, vars: Record<string, unknown>) => string
/** 지난 메모로 채우는 연골주사 칸(claim-memo-tune design.md 3-4). 화면 글은 이 차례로 잇는다 */
type PrevField = PrevFill['fields'][number]
const PREV_FIELDS: readonly PrevField[] = ['좌우', '부위', '회차']
/** 연골주사 지난 메모는 이번 날 앞 30일 안만 본다(AC-9410.4) */
const PREV_CARTILAGE_DAYS = 30
/**
 * name은 메모에 쓰는 표기(label), drug는 코드 표의 약 이름([약 확인: 이름]에 쓴다).
 * owner: 시술 2개 이상인 날 그 약이 넣기인 시술 키(procKeys 모양, REQ-3002). 주인 약은 그 시술 줄에만 놓인다. cartilage: 연골주사약(연골주사 줄에 놓인다)
 */
type DrugItem = { name: string; qty: number | null; drug: string; owner?: string; cartilage?: boolean }
type DrugPlan = {
  decisions: Map<string, { use: 'include' | 'exclude' | 'check'; place?: DrugPlace; owner?: string }>
  /** 틀의 {약제} 자리(없으면 {시술} 바로 뒤)에 넣을 약. 연골주사 날의 연골주사약은 그 자리에 넣지 않는다(원본 cartilageLine처럼 연골주사 줄이 있다) */
  afterProc: DrugItem[]
  afterEnding: DrugItem[]
  ownLine: DrugItem[]
  /** [약 확인: 약 이름] */
  checks: string[]
}

export type MemoEngine = ReturnType<typeof createMemoEngine>

/**
 * 수량 뜻(memo-code-text REQ-16410) 화면용: 엔진 procedureType과 같은 차례. 병원이 정한 값(TPL.procedureTypes)이 먼저,
 * 없으면 믿을 수 있는 기준 코드(시술 줄의 standardCode, 비트에서 가져온 사전이 아니면 코드 자신)가 6개 안이면 레벨 수
 */
export function procedureTypeOf(phrases: Pick<Phrases, 'CODEMAP' | 'TPL'>, code: string): 'level' | 'side' {
  const pick = <T,>(map: Record<string, T> | undefined): T | undefined => {
    if (!map) return undefined
    if (Object.hasOwn(map, code)) return map[code]
    const same = Object.keys(map).filter((key) => key.toUpperCase() === code.toUpperCase())
    return same.length === 1 ? map[same[0]] : undefined
  }
  const chosen = pick(phrases.TPL.procedureTypes)
  if (chosen === 'level' || chosen === 'side') return chosen
  const row = pick(phrases.CODEMAP)
  if (!row || row.k !== 'proc' || row.pendingReview === true) return 'side'
  const imported = !!phrases.TPL.__catalog || Object.hasOwn(row, 'bitKind')
  const raw = String(row.standardCode || (!imported ? code : '') || '').trim().toUpperCase()
  const base = /^(?:LA\d{3}|KK\d{3})$/.test(raw) ? raw : /^LA\d{6}$/.test(raw) ? raw.slice(0, 5) : ''
  return LEVEL_CODES.has(base) ? 'level' : 'side'
}
/** 빈칸([부위 확인])이 난 주사·시술 줄의 후보(siteChoices, claim-learn REQ-9319): code = 그 줄 시술 코드, choices = 후보 부위 글 */
export type SiteChoice = { code: string; choices: string[] }

export function createMemoEngine(phrases: Phrases, tables: MemoTables) {
  const TPL = phrases.TPL
  // 원본 applyCfg: 지운 코드는 사전에 없는 코드다
  const deleted = new Set(phrases.CODEMAP_DEL)
  const CODEMAP = Object.fromEntries(Object.entries(phrases.CODEMAP).filter(([code]) => !deleted.has(code)))
  const entries = Object.entries(CODEMAP)
  const hasCode = (key: string) => Object.hasOwn(CODEMAP, key)

  /** 원본 cm: 글자 그대로 → 대문자 → 소문자 */
  function cm(code: unknown): MemoCode | null {
    if (!code) return null
    const raw = String(code)
    for (const key of [raw, raw.toUpperCase(), raw.toLowerCase()]) if (hasCode(key)) return CODEMAP[key]
    return null
  }
  const entry = cm

  /**
   * 그 병원 연골주사 약 이름(design.md 11절): 연골주사 약인 CODEMAP 줄(isCartilageDrug: 깃발 → 역할 → 이름 짐작)의 n·displayName·bitName,
   * 그다음 처방 목록에서 넘어온 이름(tables.cartilageNames). 겹치지 않게(대소문자 무시) 이 차례로 둔다
   */
  const cartilageNames: string[] = (() => {
    const names = new Map<string, string>()
    const add = (value: unknown) => {
      const name = text(value).trim()
      if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name)
    }
    for (const [code, row] of entries) if (row.k === 'drug' && isCartilageDrug({ code, name: '' })) [row.n, row.displayName, row.bitName].forEach(add)
    ;(tables.cartilageNames ?? []).forEach(add)
    return [...names.values()]
  })()
  /** 차트에서 찾는 연골주사 약 이름. 한 글자 이름은 차트의 다른 글자를 잘못 잡을 수 있어 뺀다 */
  const cartilageTerms = cartilageNames.filter((name) => name.length > 1)
  /** 약 이름 하나의 정규식. 영문·숫자로 시작·끝나는 이름은 낱말 경계를 지킨다(normalizeDictionary와 같다) */
  const termSource = (name: string) => `${/^[a-z0-9]/i.test(name) ? '(?<![A-Za-z0-9_])' : ''}${codeEscape(name)}${/[a-z0-9]$/i.test(name) ? '(?![A-Za-z0-9_])' : ''}`
  const CARTILAGE_OWN = cartilageTerms.length ? new RegExp(cartilageTerms.map(termSource).join('|'), 'i') : null
  /** 차트 글 사전(design.md 14절): 문구 사전 줄 + 차트 줄임말(kind 'proc') + 연골주사 약 이름 → 안쪽 표시. 긴 말부터 한 번만 바꾼다(normalizeDictionary) */
  const dictionary: MemoDictionary = (() => {
    const base = tables.dictionary ?? defaultDictionary()
    // 빈 줄임말은 바꿀 글자가 없어 끝나지 않으므로 넣지 않는다(검사가 이미 막는다)
    const words = (phrases.chartWords ?? []).filter((row) => typeof row?.term === 'string' && row.term && typeof row.target === 'string').map(({ term, target }) => ({ kind: 'proc', term, target }))
    // 안쪽 표시와 같은 이름(우리 의원 A49)은 바꿀 것이 없다
    const cartilage = cartilageTerms.filter((name) => name !== CARTILAGE_TOKEN).map((term) => ({ kind: 'proc', term, target: CARTILAGE_TOKEN }))
    return words.length || cartilage.length ? { ...base, aliases: [...base.aliases, ...words, ...cartilage] } : base
  })()
  /** 차트 줄이 연골주사 약을 말하나: 이름 짐작(CARTILAGE_NAME) 또는 그 병원 연골주사 약 이름 */
  const cartilageNamed = (value: unknown) => CARTILAGE_NAME.test(text(value)) || !!CARTILAGE_OWN?.test(text(value))
  /** 연골주사 부위 찾기 낱말: 원본 낱말 + 그 병원 연골주사 약 이름 */
  const CARTILAGE_SITE_WORD = new RegExp([/아라간|히알(?!루?로니다제|우로니다제)|하이알(?!루?로니다제)|hyal(?!uronidase)|연골\s*주사|\bIA\b|관절강|관절내/.source, ...cartilageTerms.map(termSource)].join('|'), 'i')

  // 원본 catalogCache: 코드표에서 얻는 계산은 다시 하지 않는다
  const patterns = new Map<string, RegExp>()
  function compiled(pattern: string, flags = 'i'): RegExp {
    const key = `${flags}|${pattern}`
    let expression = patterns.get(key)
    if (!expression) {
      expression = new RegExp(pattern, flags)
      patterns.set(key, expression)
    }
    expression.lastIndex = 0
    return expression
  }
  const procedureRows = entries.filter(([, row]) => row.k === 'proc' && row.pendingReview !== true)

  // ── 코드 규칙(원본 hospital-code-rules, 병원 모드가 아닐 때) ─────────────────

  function configRow(code: unknown): MemoCode | null {
    const key = String(code || '')
    if (hasCode(key)) return CODEMAP[key]
    const matching = Object.keys(CODEMAP).filter((value) => value.toUpperCase() === key.toUpperCase())
    return matching.length === 1 ? CODEMAP[matching[0]] : null
  }
  function configuredValue(values: Record<string, string>, code: unknown): string | undefined {
    const key = String(code || '')
    if (Object.hasOwn(values, key)) return values[key]
    const matching = Object.keys(values).filter((value) => value.toUpperCase() === key.toUpperCase())
    return matching.length === 1 ? values[matching[0]] : undefined
  }
  const baseOf = (raw: string) => (/^(?:LA\d{3}|KK\d{3})$/.test(raw) ? raw : /^LA\d{6}$/.test(raw) ? raw.slice(0, 5) : '')
  function trustedProcedureBase(code: unknown): string {
    const row = configRow(code)
    if (!row || row.k !== 'proc' || row.pendingReview === true) return ''
    const imported = !!TPL.__catalog || Object.hasOwn(row, 'bitKind')
    return baseOf(String(row.standardCode || (!imported ? code : '') || '').trim().toUpperCase())
  }
  /** 수량 뜻(memo-code-text REQ-16410): 병원이 코드마다 정한 값(TPL.procedureTypes)이 먼저, 없으면 기준 코드 6개만 레벨 수 */
  const procedureType = (code: unknown): 'level' | 'side' => {
    const chosen = configuredValue(TPL.procedureTypes || {}, code)
    if (chosen === 'level' || chosen === 'side') return chosen
    return LEVEL_CODES.has(trustedProcedureBase(code)) ? 'level' : 'side'
  }
  function sidePolicy(code: unknown): { type: string; enabled: boolean; mode: string } {
    const type = procedureType(code)
    const value = configuredValue(TPL.sideByCode || {}, code)
    if (value === 'omit') return { type, enabled: false, mode: 'omit' }
    if (type === 'level') return { type, enabled: true, mode: 'keep' }
    // quantityChart(memo-code-text REQ-16409): 1.5 이상이면 both, 아니면 차트 좌우 그대로 — 규칙을 모을 때 수량으로 정한다
    const mode = value === 'keep' || value === 'quantity' || value === 'quantityChart' ? value : TPL.sideMode === 'chart' ? 'keep' : TPL.sideMode === 'quantityChart' ? 'quantityChart' : 'quantity'
    return { type, enabled: true, mode }
  }
  /** 원본 hospital-code-rules base */
  function procedureBase(code: unknown): string {
    const row = entry(code)
    if (!row || row.k === 'skip' || row.pendingReview === true || row.k !== 'proc') return ''
    return baseOf(String(row.standardCode || (Object.hasOwn(row, 'bitKind') ? '' : code) || '').trim().toUpperCase())
  }
  const procKeys = (v: Pick<Visit, 'rx'>) => new Set(v.rx.filter((item) => { const row = entry(item.code); return row?.k === 'proc' && row.pendingReview !== true }).map((item) => upper(entry(item.code)!.standardCode || item.code)))

  function addQuantity(target: QuantityMap, name: unknown, value: number | null, code: string) {
    const key = String(name || '').trim().toUpperCase()
    if (!key) return
    if (!Object.hasOwn(target, '__nmSideRows')) Object.defineProperty(target, '__nmSideRows', { value: [], enumerable: false })
    target.__nmSideRows!.push({ code: String(code), name: key, quantity: value })
    if (!Object.hasOwn(target, key)) target[key] = value
    else {
      const old = target[key]
      target[key] = old === null || value === null ? null : Math.max(old, value)
    }
  }

  // ── 문구 사전·줄 읽기(원본 review-safety) ──────────────────────────────

  const procedureNamesCache = new Map<boolean, string[]>()
  function procedureNames(levelOnly = false): string[] {
    const cached = procedureNamesCache.get(levelOnly)
    if (cached) return cached
    const names = new Set<string>()
    for (const [code, row] of procedureRows) {
      if (levelOnly && procedureType(code) !== 'level') continue
      for (const value of [row.n, row.templateKey]) if (text(value).trim()) names.add(text(value).trim())
    }
    const result = [...names].sort((a, b) => b.length - a.length)
    procedureNamesCache.set(levelOnly, result)
    return result
  }
  function normalizeLevelNotation(value: unknown, names = procedureNames()): string {
    let result = text(value)
    let found = false
    for (const name of names) {
      const token = codeEscape(name)
      if (compiled(`(^|[^A-Z0-9가-힣])${token}(?=$|[^A-Z가-힣])`, 'i').test(result)) found = true
      result = result.replace(compiled(`(^|[^A-Z0-9가-힣])(${token})(?=\\d)`, 'gi'), '$1$2 ')
    }
    return found ? result.replace(/(\d)(Rt|Lt|both|right|left)(?![A-Z])/gi, '$1 $2') : result
  }
  const normalizeChartLine = (line: unknown) => normalizeLevelNotation(normalizeMbbLevels(normalizeSideWords(normalizeDictionary(text(line), null, dictionary))))
  function normalizeAnalyzedLine(value: unknown): string {
    const normalized = normalizeChartLine(value)
    const protectedNames: string[] = []
    let token = '\uE700NMC\uE701'
    while (normalized.includes(token)) token += '\uE701'
    let result = normalized
    for (const name of procedureNames(true)) {
      result = result.replace(compiled(`(^|[^A-Z0-9가-힣])(${codeEscape(name)})(?![A-Z0-9가-힣])`, 'gi'), (_, prefix: string, match: string) => {
        const marker = `${token}${protectedNames.length}\uE702`
        protectedNames.push(match)
        return prefix + marker
      })
    }
    result = normLine(result)
    protectedNames.forEach((name, index) => {
      result = result.split(`${token}${index}\uE702`).join(name)
    })
    return result
  }
  const hasExplicitLevelProcedure = (value: unknown) => procedureNames(true).some((name) => compiled(`(^|[^A-Z0-9가-힣])${codeEscape(name)}(?![A-Z0-9가-힣])`, 'i').test(text(value))) && explicitLevel(value)
  const hasNamedLevels = (value: unknown, names: string[]) =>
    names.some((name) => compiled(`(^|[^A-Z0-9가-힣])${codeEscape(name)}(?![A-Z0-9가-힣])[ \\t]+(?:${SIDE_WORD}[ \\t]+)?(?:[CTLS][ \\t]*)?\\d+(?:[ \\t]*[,/\\-~][ \\t]*(?:[CTLS][ \\t]*)?\\d+)*(?:[ \\t]*(?:levels?|레벨))?${LEVEL_NOTATION_SUFFIX}`, 'i').test(text(value)))
  const hasNumericProcedure = (value: unknown) => procedureNames().some((name) => compiled(`(^|[^A-Z0-9가-힣])${codeEscape(name)}(?=$|[^A-Z0-9가-힣])`, 'i').test(text(value)))

  /** 레벨 · 좌우를 이름 앞에 적은 레벨 시술(`Rt L5 SNRB`, memo-code-text AC-16402.1). 레벨은 C · T · L · S 글자로 시작하고, 레벨 바로 앞이 다른 시술 이름이면 그 시술의 레벨이라 보지 않는다(AC-16402.2) */
  const hasLevelsBefore = (value: unknown, names: string[]) => {
    const raw = text(value)
    return names.some((name) => {
      const found = compiled(`(^|[^A-Z0-9가-힣])(?:${SIDE_WORD}[ \\t]+)?[CTLS][ \\t]*\\d+(?:[ \\t]*[,/\\-~][ \\t]*(?:[CTLS][ \\t]*)?\\d+)*[ \\t]+(?:${SIDE_WORD}[ \\t]+)?${codeEscape(name)}(?![A-Z0-9가-힣])`, 'i').exec(raw)
      if (!found) return false
      const words = raw.slice(0, found.index + found[1].length).trim().split(/[\s,/]+/).filter(Boolean)
      // 정리 단계가 L-MBB를 MBB L로 바꾸므로 부위 글자 한 자(C · T · L · S)면 그 앞 낱말까지 본다
      const near = /^[CTLS]$/i.test(words[words.length - 1] || '') ? words.slice(-2) : words.slice(-1)
      const isProc = (word: string) => segProcNames(word).length > 0 || procedureNames().some((proc) => proc.toUpperCase() === word.toUpperCase())
      return !near.some(isProc)
    })
  }
  function filterByRx(value: string, names: Set<string>): string {
    const filtered = filterByRxOriginal(value, names)
    if (filtered) return filtered
    const prescribed = new Set([...names].map((name) => text(name).toUpperCase()))
    const levelNames = procedureNames(true).filter((name) => prescribed.has(name.toUpperCase()))
    return hasNamedLevels(value, levelNames) || hasLevelsBefore(value, levelNames) ? value : filtered
  }

  function lineKind(value: string, hint: string | null): string {
    const raw = text(value)
    const contains = (kind: string) => dictionaryTerms(kind, dictionary).some((term) => raw.toLocaleLowerCase().includes(text(term).toLocaleLowerCase()))
    if (contains('cancel') || contains('hold') || contains('conditional') || contains('planned')) return 'plan'
    const result = lineKindOf(raw, hint)
    return (result === 'dx' || result === 'subj') && hasNumericProcedure(raw) && explicitLevel(raw) ? 'proc' : result
  }

  // ── 좌우 규칙(원본 review-safety fixedGroupRules·quantitySideText·renderQuantityProcedure) ─────

  function quantityRules(qmap: QuantityMap | null | undefined, exactCode?: unknown): Rule[] {
    const metadata = qmap?.__nmSideRows
    const groups = new Map<string, { name: string; names: Set<string>; items: { code: string; quantity: number | null | undefined; type: string; enabled: boolean; mode: string }[] }>()
    const items: { code: string; quantity: number | null | undefined }[] = metadata?.length ? metadata : procedureRows.map(([code, row]) => ({ code, quantity: qmap?.[text(row.n).trim().toUpperCase()] }))
    for (const item of items) {
      if (exactCode !== undefined && item.code.toUpperCase() !== text(exactCode).toUpperCase()) continue
      const row = entry(item.code)
      if (!row || row.k !== 'proc' || row.pendingReview === true) continue
      const name = text(row.n).trim()
      if (!name) continue
      const key = name.toUpperCase()
      const group = groups.get(key) ?? { name, names: new Set<string>(), items: [] }
      for (const alias of [name, row.templateKey]) if (text(alias).trim()) group.names.add(text(alias).trim())
      group.items.push({ ...item, ...sidePolicy(item.code) })
      groups.set(key, group)
    }
    return [...groups].map(([code, group]) => {
      for (const name of [...group.names]) {
        const renamed = stripSideWords(applyRename(name))
        if (renamed) group.names.add(renamed)
      }
      const modes = new Set(group.items.map((item) => item.mode))
      const types = new Set(group.items.map((item) => item.type))
      const conflict = modes.size > 1 || types.size > 1
      const values = group.items.map((item) => item.quantity)
      const known = values.length > 0 && values.every((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0)
      const quantity = known ? Math.max(...(values as number[])) : null
      const chosen = conflict ? 'keep' : [...modes][0]
      // 1이면 편측(차트 좌우 그대로), 1.5 이상이면 양측(both)
      const mode = chosen === 'quantityChart' ? (known && quantity! >= 1.5 ? 'quantity' : 'keep') : chosen
      return {
        code,
        names: [...group.names],
        codes: group.items.map((item) => item.code),
        quantity,
        mode,
        procedureType: types.size === 1 ? [...types][0] : 'side',
        conflict,
        omit: mode === 'omit',
        preserve: mode === 'keep',
        side: mode === 'quantity' && known && quantity! >= 1.5 ? 'both' : '',
      }
    })
  }
  const stripSideWords = (value: unknown) => text(value).replace(new RegExp(SIDE_WORD, 'gi'), '').replace(/\s{2,}/g, ' ').trim()
  const matchingRules = (value: unknown, qmap: QuantityMap | null | undefined, exactCode?: unknown) =>
    quantityRules(qmap, exactCode).filter((rule) => rule.names.some((name) => compiled(`(^|[^A-Z0-9가-힣])${codeEscape(name)}(?![A-Z0-9가-힣])`, 'i').test(text(value))))

  function quantitySideText(value: unknown, qmap: QuantityMap | null | undefined, exactCode?: unknown, appendSide = true): string {
    let result = text(value)
    const rules = quantityRules(qmap, exactCode)
    const aliases: { name: string; rule: Rule }[] = []
    for (const rule of rules) if (!rule.preserve) for (const name of rule.names) aliases.push({ name, rule })
    aliases.sort((a, b) => b.name.length - a.name.length)
    const selected = new Map<string, { name: string; rule: Rule }>()
    for (const { name, rule } of aliases) {
      const key = name.toUpperCase()
      if (!selected.has(key)) selected.set(key, { name, rule })
    }
    if (selected.size) {
      const token = [...selected.values()].map(({ name }) => codeEscape(name)).join('|')
      const end = '(?![A-Z0-9가-힣])'
      const marker = text(markOf()).trim()
      const prefix = `(^|[\\n/,;·:：◈◇◆●○▪▸]${marker ? `|${codeEscape(marker)}` : ''})`
      result = result.replace(new RegExp(`${prefix}([ \\t]*)[(\\[]?${SIDE_WORD}[)\\]]?[ \\t]+(${token})${end}`, 'gi'), (_, before: string, space: string, proc: string) => before + space + proc)
      const levelNames = [...selected.values()].map(({ name }) => name)
      if (levelNames.length) {
        result = normalizeLevelNotation(result, levelNames)
        const levels = `([ \\t]+(?:[CTLS][ \\t]*)?\\d+(?:[ \\t]*[,/\\-~][ \\t]*(?:[CTLS][ \\t]*)?\\d+)*(?:[ \\t]*(?:levels?|레벨))?${LEVEL_NOTATION_SUFFIX}(?![ \\t]*회차)|[ \\t]+[CTLS](?![A-Za-z0-9-]))?`
        const sides = `(?:[ \\t]*[(\\[]?${SIDE_WORD}[)\\]]?)*`
        result = result.replace(new RegExp(`(^|[^A-Z0-9가-힣])(${levelNames.map(codeEscape).join('|')})${end}${sides}${levels}${sides}`, 'gi'), (_, before: string, proc: string, level: string | undefined) => {
          const side = appendSide ? selected.get(proc.toUpperCase())!.rule.side : ''
          return before + proc + (level ? ` ${level.trimStart()}` : '') + (side ? ` ${side}` : '')
        })
      }
    }
    return result
  }
  const sideFix = (value: unknown, qmap: QuantityMap | null | undefined) => quantitySideText(value, qmap).trim()

  const CARTILAGE_SIDES: Record<string, [string, string]> = { Rt: ['우측', 'Rt'], Lt: ['좌측', 'Lt'], both: ['양측', 'both'] }
  const cartilageSide = (side: string) => CARTILAGE_SIDES[side][TPL.cartilageSideLang === 'en' ? 1 : 0]
  /** 이번 연골주사 줄을 그리는 동안 지난 메모로 채운 칸(claim-memo-tune design.md 3-4). cartilageRender가 비우고 읽는다 */
  let cartilageFilled: PrevField[] = []
  const filledNow = (field: PrevField) => {
    if (!cartilageFilled.includes(field)) cartilageFilled.push(field)
  }
  /** 연골주사 줄 하나를 그리고 그동안 지난 메모로 채운 칸을 화면 차례(PREV_FIELDS)로 돌려준다. before = 그리기 전에 이미 채운 칸 */
  function cartilageRender(render: () => string, before: readonly PrevField[] = []): { line: string; fields: PrevField[] } {
    cartilageFilled = [...before]
    const line = render()
    const fields = PREV_FIELDS.filter((field) => cartilageFilled.includes(field))
    cartilageFilled = []
    return { line, fields }
  }
  /** 이번 글 진료의 연골주사 지난 메모. fullText 밖(원본 그대로 줄이 있는지만 볼 때·memoText)에서는 없다 */
  const prevOf = () => FILL_VISIT?.prevCartilage ?? null
  function cartilageText(template: string, vars: Record<string, unknown>, rules: Rule[], renderer: Renderer): string {
    const values = { ...vars }
    const charted = sideTokens(values['좌우'])
    const unsure = text(values['좌우']).includes('[좌우 확인]')
    if (rules.some((rule) => rule.mode === 'omit')) values['좌우'] = ''
    const side = rules.some((rule) => rule.mode === 'omit') ? '' : charted.length === 1 ? charted[0] : rules.some((rule) => !rule.preserve && rule.side === 'both') ? 'both' : ''
    values['좌우'] = side ? cartilageSide(side) : !rules.some((rule) => rule.mode === 'omit') && (unsure || charted.length > 1) ? '[좌우 확인]' : ''
    if (!text(values['회차']).trim()) values['회차'] = '[회차 확인]'
    // 엔진이 남긴 빈칸만 같은 환자의 지난 메모로 채운다(REQ-9410): 좌우는 연골주사 좌우 표기, 회차는 앞 회차 + 1. 이번 차트로 채운 칸은 그대로다
    const prev = prevOf()
    if (prev) {
      if (values['좌우'] === '[좌우 확인]' && prev.side) {
        values['좌우'] = cartilageSide(sideKey(prev.side))
        filledNow('좌우')
      }
      if (text(values['부위']).trim() === MISS_SITE && prev.site) {
        values['부위'] = prev.site
        filledNow('부위')
      }
      if (values['회차'] === '[회차 확인]' && prev.round !== null) {
        values['회차'] = String(prev.round + 1)
        filledNow('회차')
      }
    }
    return text(renderer(template, values)).replace(/\[회차 확인\]\s*회차/g, '[회차 확인]').replace(/\s{2,}/g, ' ').trim()
  }
  /** {레벨}: 차트에 적힌 레벨 숫자만(척추 글자·좌우 없이) */
  // 척추 부위마다 있는 레벨 숫자(경추 C8은 신경근, memo-code-text REQ-16404)
  const LEVEL_MAX: Record<string, number> = { C: 8, T: 12, L: 5, S: 5 }
  function levelOf(procedure: unknown): string {
    return levelMatch(procedure)?.level || ''
  }
  /** 레벨 묶음과 그 묶음이 차트 글에 적힌 모양(부위 글자 포함) */
  function levelMatch(procedure: unknown): { level: string; raw: string } | null {
    return levelGroups(procedure)[0] ?? null
  }
  /** 차트 줄의 레벨 묶음 모두(부위 범위 밖 · 1.5cc 같은 소수는 뺀다) */
  function levelGroups(procedure: unknown): { level: string; raw: string; lettered: boolean }[] {
    const groups: { level: string; raw: string; lettered: boolean }[] = []
    const source = normalizeLevelNotation(text(procedure))
    const found = source.matchAll(/(?:^|[^A-Za-z0-9])([CTLS][ \t-]*)?(\d+(?:[ \t]*[,/~-][ \t]*(?:[CTLS][ \t]*)?\d+)*(?:[ \t]*(?:levels?|레벨))?)(?![A-Za-z0-9])/gi)
    for (const match of found) {
      const region = (match[1] || '').trim().charAt(0).toUpperCase()
      // 부위 글자가 붙은 숫자는 그 부위 범위 안이어야 레벨이다. 밖이면 다음 묶음을 본다
      const inRange = [...match[2].matchAll(/([CTLS])?[ \t]*(\d+)/gi)].every(([, letter, num]) => {
        const max = LEVEL_MAX[(letter || region).toUpperCase()]
        return !max || (Number(num) >= 1 && Number(num) <= max)
      })
      const end = (match.index ?? 0) + match[0].length
      const decimal = /^\.\d/.test(source.slice(end)) || /\d\.$/.test(source.slice(0, (match.index ?? 0) + match[0].length - match[2].length - (match[1] || '').length))
      // n회차의 숫자는 레벨이 아니다(memo-code-text AC-16408.3)
      const round = /^[ \t]*회차/.test(source.slice(end))
      if (inRange && !decimal && !round) groups.push({ level: match[2].replace(/[ \t]*([,/~-])[ \t]*/g, '$1').trim(), raw: `${match[1] || ''}${match[2]}`, lettered: !!match[1] })
    }
    return groups
  }
  /** {코드} {처방명}: 이 시술 줄의 보험 코드와 비트에 등록된 처방 이름 */
  function procedureCodeVars(p: unknown, qmap: QuantityMap | null | undefined, exactCode?: unknown) {
    const up = String(p || '').toUpperCase()
    const rows = (exactCode ? [String(exactCode)] : procPool(qmap)).filter((code) => {
      const row = hasCode(code) ? CODEMAP[code] : null
      return row && (exactCode || (row.k === 'proc' && (procNamed(row.n, up) || procNamed(row.templateKey, up))))
    })
    const codes = [...new Set(rows.map((code) => String(procedureBase(code) || CODEMAP[code].standardCode || code).toUpperCase()))]
    const names = [...new Set(rows.map((code) => String(CODEMAP[code].bitName || CODEMAP[code].displayName || CODEMAP[code].n || '').trim()).filter(Boolean))]
    return { 코드: codes.join(', '), 처방명: names.join(', ') }
  }

  /** 약 자리 afterProc에서 틀에 {약제}가 없으면 {시술} 바로 뒤를 그 자리로 삼는다. 첫 시술 줄 한 번만 */
  let drugSlotOpen = false
  function withDrugSlot(template: string): string {
    if (!drugSlotOpen) return template
    drugSlotOpen = false
    if (template.includes('{약제}')) return template
    return template.includes('{시술}') ? template.replace('{시술}', '{시술}{약제}') : `${template}{약제}`
  }

  /**
   * siteSide: {부위}에 붙은 차트 좌우를 떼지 않는다(memoRules.iaSide, AC-3003.1). 그 좌우가 있으면 수량 양측을 더 붙이지 않는다.
   * manySites: {부위}에 고른 부위(또는 빈칸)가 둘 이상이다. 수량은 부위 수라 양측 근거가 아니므로 수량 양측(both)을 붙이지 않는다(claim-learn AC-9319.7)
   */
  function renderQuantityProcedure(procedure: unknown, template0: unknown, vars: Record<string, unknown>, qmap: QuantityMap | null | undefined, renderer: Renderer = fill, exactCode?: unknown, siteSide = false, manySites = false): string {
    const allMatches = matchingRules(procedure, qmap, exactCode)
    const matches = allMatches.filter((rule) => !rule.preserve)
    const values = { ...vars }
    const isCartilage = Object.hasOwn(values, '회차')
    // 시술 문구의 {회차} 뒤 '회차' 글자는 칸 값에 이미 들어 있어 지운다(memo-code-text AC-16408.3)
    const template = isCartilage ? text(template0) : withDrugSlot(text(template0).replace(/\{회차\}\s*회차/g, '{회차}'))
    // {시술}에 넣을 것(memo-code-text REQ-16403 · REQ-16406): 자동이면 좌우 · 레벨 칸이 함께 있을 때 메모 이름만(못 찾으면 제 칸 것만 뺌),
    // 메모 이름만이면 늘 이름만, 차트 줄 그대로면 아무것도 빼지 않는다
    const sideSlot = /\{(?:좌우|영문방향|한글방향)\}/.test(template)
    const slotted = sideSlot || template.includes('{레벨}')
    const procMode = TPL.procToken === 'name' || TPL.procToken === 'line' ? TPL.procToken : 'auto'
    let sideOwn = false
    // 한 줄에 시술이 둘 이상이면 좌우 · 레벨이 어느 시술 것인지 몰라 아무것도 빼지 않는다
    if (!isCartilage && template.includes('{시술}') && procMode !== 'line' && (procMode === 'name' || slotted) && text(values['시술']).trim() && segProcNames(text(procedure)).length <= 1) {
      const original = text(values['시술'])
      const named = memoNamesIn(procedure, qmap)
      // 좌우는 줄에 한 가지일 때만, 차트에 적은 그 낱말 그대로 좌우 칸에 옮긴다.
      // 메모 이름만에서 수량 규칙이 both로 정한 줄은 차트 좌우 낱말이 있어도 both 한 가지로 본다(AC-16406.2)
      // 차트 좌우 낱말(both 말고)이 둘 이상이거나 회차가 둘 이상인 줄은 어느 것인지 몰라 그대로 둔다(줄 글 그대로)
      const chartSides = sideTokens(procedure).filter((side) => side !== 'both')
      const roundCount = new Set([...text(procedure).matchAll(/(\d+)\s*회차/g)].map((found) => found[1])).size
      const quantityBoth = procMode === 'name' && chartSides.length <= 1 && roundCount <= 1 && matches.length > 0 && matches.every((rule) => rule.side === 'both')
      const sides = quantityBoth ? ['both'] : [...new Set(sideTokens(procedure))]
      const SIDE_IN = /(^|[^A-Za-z가-힣])(\b(?:both|Rt|Lt|right|left)\b|양측|양쪽|우측|좌측)(?=$|[^A-Za-z가-힣])/gi
      const written = quantityBoth ? ['both'] : sides.length === 1 ? [...original.matchAll(SIDE_IN)].map((found) => found[2]) : []
      // 병원이 '좌우 쓰지 않음'으로 정한 코드는 칸으로 옮기지 않는다
      const moveSide = sideSlot && written.length > 0 && !allMatches.some((rule) => rule.mode === 'omit')
      // 좌우가 두 가지 이상이거나 레벨 묶음이 둘 이상이면 어느 것인지 몰라 이름만 쓰지 않는다
      const plainLine = sides.length <= 1 && roundCount <= 1 && new Set(levelGroups(procedure).map((group) => group.level)).size <= 1
      if (named.length === 1 && plainLine && (procMode === 'name' || sideSlot)) {
        // 확인 표시([좌우 확인] 등)는 남긴다
        const marks = original.match(/\[[^\]\n]*확인[^\]\n]*\]/g) ?? []
        // 틀에 제 칸이 없는 레벨 · 좌우는 이름 뒤에 붙인다(다른 차트 글은 넣지 않음)
        // 척추 글자가 붙은 레벨만 붙인다(5 days · VAS 7 · 2회차 숫자는 레벨이 아님)
        const levels = template.includes('{레벨}') ? [] : levelGroups(procedure).filter((group) => group.lettered)
        const levelPart = levels.length ? levels[0].raw.trim() : ''
        const sidePart = !sideSlot && written.length && !allMatches.some((rule) => rule.mode === 'omit') ? written[0] : ''
        values['시술'] = [applyRename(named[0]), levelPart, sidePart, ...marks].filter(Boolean).join(' ')
        if (moveSide) {
          values['좌우'] = written[0]
          sideOwn = true
        }
      } else if (slotted) {
        let name = original
        const groups = template.includes('{레벨}') ? levelGroups(procedure) : []
        const level = groups.length === 1 ? groups[0] : null
        const at = level ? name.indexOf(level.raw) : -1
        const after = level && at >= 0 ? name.slice(at + level.raw.length) : ''
        // 부위 글자가 붙은 묶음은 뒤에 한글(2회차)만 아니면, 부위 글자 없는 숫자는 줄 끝 · 쉼표 · 좌우 글 앞일 때만 레벨로 보고 뺀다(5 days · 2회차는 남김)
        const strip = level && at >= 0 && (level.lettered ? !/^[가-힣]/.test(after) : /^(?:\s*$|\s*[,)]|\s+(?:both|Rt|Lt|right|left|양측|양쪽|우측|좌측)(?![A-Za-z가-힣]))/i.test(after))
        if (level && strip) name = name.slice(0, at) + ' ' + after
        if (sideSlot && written.length) name = name.replace(SIDE_IN, '$1 ')
        if (template.includes('{부위}')) name = name.replace(/^\s*[CTLS]\s*-\s*/i, '')
        name = name.replace(/\s*,(?:\s*,)+/g, ',').replace(/\s{2,}/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '')
        if (name) {
          values['시술'] = name
          if (moveSide) {
            values['좌우'] = written[0]
            sideOwn = true
          }
        }
      }
    }
    // 시술 회차 칸(memo-code-text REQ-16408): 차트의 n회차는 {회차}로 보내고 {시술}에서는 뺀다(차트 줄 그대로면 그대로)
    if (!isCartilage && template.includes('{회차}')) {
      // 한 줄에 회차가 둘 이상이면 어느 시술 것인지 몰라 칸은 비우고 {시술}에서 빼지 않는다
      const rounds = [...new Set([...text(procedure).matchAll(/(\d+)\s*회차/g)].map((found) => Number(found[1])))]
      // 차트 줄 그대로면 {시술}에 n회차가 남으므로 칸을 비워 두 번 쓰지 않는다(AC-16408.2)
      values['회차'] = rounds.length === 1 && procMode !== 'line' ? `${rounds[0]}회차` : ''
      if (rounds.length === 1 && procMode !== 'line') values['시술'] = text(values['시술']).replace(/\s*\d+\s*회차/g, '').replace(/\s{2,}/g, ' ').trim()
    }
    if (template.includes('{레벨}') && values['레벨'] === undefined) values['레벨'] = levelOf(procedure) || '[레벨 확인]'
    if (/\{(?:코드|처방명)\}/.test(template)) {
      const found = procedureCodeVars(procedure, qmap, exactCode)
      for (const key of ['코드', '처방명'] as const) if (values[key] === undefined) values[key] = found[key] || ''
    }
    if (isCartilage) return cartilageText(template, values, allMatches, renderer)
    if (allMatches.some((rule) => rule.procedureType === 'level' && rule.preserve && !rule.conflict)) {
      const sides = sideTokens(procedure)
      if (!sideOwn) values['좌우'] = template.includes('{시술}') ? '' : sides.length === 1 ? sides[0] : ''
    }
    if (matches.length) {
      const others = segProcNames(text(procedure)).filter((name) => !matches.some((rule) => rule.names.some((alias) => alias.toUpperCase() === name.toUpperCase())))
      if (!others.length) {
        const sides = new Set(matches.map((rule) => rule.side))
        if (!sideOwn) values['좌우'] = manySites || matches.some((rule) => rule.procedureType === 'level') ? '' : sides.size === 1 ? [...sides][0] : ''
        if (values['부위'] && !siteSide) values['부위'] = text(values['부위']).replace(new RegExp(`^\\s*${SIDE_WORD}\\s*`, 'i'), '')
      }
    }
    const charted = sideTokens(procedure)
    const ruled = ({ rt: 'Rt', right: 'Rt', 우측: 'Rt', lt: 'Lt', left: 'Lt', 좌측: 'Lt', both: 'both', 양측: 'both', 양쪽: 'both' } as Record<string, string>)[text(values['좌우']).trim().toLowerCase()] || ''
    let direction = matches.length ? ruled : ruled || (charted.length === 1 ? charted[0] : '')
    // 방향 칸 틀의 IA·건초내주사 줄(claim-memo-tune REQ-9401, design.md 3-1): {부위}의 차트 좌우가 한 가지면 그 좌우를 방향 자리에 한 번 쓰고(아래에서 부위 안 좌우를 뗀다),
    // 서로 다른 좌우가 둘 이상이면 방향 자리는 비우고 부위 안 좌우를 그대로 둔다. siteSide가 아니거나 방향 칸이 없는 틀은 지금 그대로다
    let keepSides = false
    if (siteSide && /\{(?:영문방향|한글방향)\}/.test(template)) {
      const sited = sideTokens(values['부위'])
      if (sited.length === 1 && (!direction || direction === sited[0])) direction = sited[0]
      else if (sited.length > 1) {
        direction = ''
        keepSides = true
      }
    }
    const held: Record<string, string> = { 한글방향: ({ Rt: '우측', Lt: '좌측', both: '양측' } as Record<string, string>)[direction] || '', 영문방향: direction }
    const markers: [string, string][] = []
    let shaped = template
    for (const [key, value] of Object.entries(held)) {
      if (!shaped.includes(`{${key}}`)) continue
      const marker = `\uE720${markers.length}\uE721`
      markers.push([marker, value])
      shaped = shaped.split(`{${key}}`).join(marker)
    }
    const rendered = renderer(shaped, values)
    const sitedSide = siteSide && sideTokens(values['부위']).length > 0
    const quantitySide = !markers.length && !sitedSide && !manySites
    let output = quantitySideText(rendered, qmap, exactCode, quantitySide)
    const counts = (value: string) => {
      const found: Record<string, number> = {}
      for (const word of text(value).match(/\b(?:both|Rt|Lt)\b/gi) || []) {
        const key = word.toLowerCase()
        found[key] = (found[key] || 0) + 1
      }
      return found
    }
    const before = counts(rendered)
    const after = counts(output)
    if (Object.keys(after).some((key) => after[key] > (before[key] || 0) && (before[key] || 0) > 0)) output = quantitySideText(rendered, qmap, exactCode, false)
    if (markers.length && !keepSides) output = output.replace(/(^|[^A-Za-z가-힣])(?:\b(?:both|Rt|Lt|right|left)\b|양측|양쪽|우측|좌측)(?=$|[^A-Za-z가-힣])/gi, '$1')
    for (const [marker, value] of markers) output = output.split(marker).join(value)
    output = output.replace(/\s{2,}/g, ' ')
    if (quantitySide && output.trim() && matches.length && matches.every((rule) => rule.side === 'both') && !/\bboth\b|양측/i.test(output)) output += ' both'
    return output.trim()
  }

  // ── 표기 ───────────────────────────────────────────────

  const markOf = () => (TPL.mark == null ? '◈' : String(TPL.mark))
  const gapify = (t: string) => t
  const fixedPhrases = () => (Array.isArray(TPL.fixedPhrases) ? TPL.fixedPhrases : FIXED_FALLBACK)
  function siteName(rg: string | null | undefined, fallback?: string): string {
    const names = TPL.siteNames && typeof TPL.siteNames === 'object' ? TPL.siteNames : SITE_FALLBACK
    return rg && Object.hasOwn(names, rg) ? String(names[rg]) : fallback || ''
  }

  let FILL_VISIT: MemoVisit | null = null
  /** 이번 글에서 {약제}가 있는 틀을 썼나(없으면 약 자리를 {시술} 뒤로 잡는다) */
  let drugTokenUsed = false

  /** 원본 fill: 문구 틀의 말 채우기. 모르는 말은 그대로 둔다(AC-014.2) */
  function fill(tpl: unknown, vars: Record<string, unknown>): string {
    let t = String(tpl || '')
    if (t.includes('{약제}')) drugTokenUsed = true
    const side = sideKey(vars['좌우'])
    const extra: Record<string, unknown> = { 한글방향: ({ Rt: '우측', Lt: '좌측', both: '양측' } as Record<string, string>)[side] || '', 영문방향: side }
    // 연골주사 날에는 틀이 {약제}를 스스로 채우지 않는다: 그날 일반 약은 일반 IA 줄(araEtcLine이 약제를 넘김)에만 놓이거나 [약 확인]으로 남는다(AC-3001.3).
    // 연골주사·부위별·Peripheral·시술 이름별·코드별 메모 문구 어느 틀로 와도 같다
    if (!Object.hasOwn(vars, '약제') && FILL_VISIT) extra['약제'] = iaKind(FILL_VISIT) === 'ara' ? '' : drugTxt(FILL_VISIT)
    fixedPhrases().forEach((p) => {
      if (p && p.token) extra[p.token] = p.on === false ? '' : String(p.text || '')
    })
    Object.entries({ ...extra, ...vars }).forEach(([k, val]) => {
      t = t.split(`{${k}}`).join(val == null ? '' : String(val))
    })
    ;[...TEMPLATE_TOKENS, '시술목록', '회차', 'KL1', 'KL2', '투여량', '코드', '처방명', '표기', '골절'].forEach((k) => {
      t = t.split(`{${k}}`).join('')
    })
    return t.replace(/\s{2,}/g, ' ').replace(/\s+([.,)])/g, '$1').replace(/,\s*\./g, '.').replace(/\(\s*\)/g, '').trim()
  }

  function applyRename(t: unknown): string {
    let s = String(t || '')
    String(TPL.rename || '').split(/\n/).forEach((line) => {
      const p = line.split(/\s*(?:>|→|=>|->)\s*/)
      if (p.length < 2) return
      const from = p[0].trim()
      const to = p.slice(1).join(' > ').trim()
      if (!from) return
      const body = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[-\s]+/g, '[-\\s]*')
      const head = /[A-Za-z0-9가-힣]/.test(from[0]) ? '\\b' : ''
      const tail = /[A-Za-z0-9가-힣]/.test(from[from.length - 1]) ? '\\b' : ''
      try {
        s = s.replace(new RegExp(head + body + tail, 'gi'), to)
      } catch {
        // 원본처럼 틀린 표기는 건너뛴다
      }
    })
    return s.replace(/\s{2,}/g, ' ').trim()
  }

  function icnbSideOf(v: Pick<MemoVisit, 'segAll' | 'lines'>): string {
    const segments = (v.segAll || []).map((s) => s.t).filter((t) => /\bICNB\b/i.test(t))
    const explicit = [...new Set(segments.flatMap(sideTokens))]
    if (explicit.length) return explicit.length === 1 ? explicit[0] : ''
    const context = (v.lines || []).filter((t) => /\brib\b|늑골|늑간|\bchest\b|흉부/i.test(t))
    const sides = [...new Set(context.flatMap(sideTokens))]
    return sides.length === 1 ? sides[0] : ''
  }
  const icnbSideShown = () => {
    const codes = Object.keys(CODEMAP).filter((code) => entry(code)?.k === 'proc' && /^ICNB$/i.test(text(entry(code)?.n)))
    return !codes.length || codes.some((code) => sidePolicy(code).enabled)
  }
  function icnbFix(value: unknown, contextSide: string | undefined): string {
    const raw = text(value)
    if (!TPL.icnb || !/\bICNB\b/i.test(raw)) return raw
    const shown = icnbSideShown()
    const ownSides = sideTokens(raw)
    const side = ownSides.length === 1 ? ownSides[0] : ownSides.length ? '' : contextSide || ''
    if (/\b\d+\s*levels?\b|\d+\s*레벨|\b[CT]\d+\b/i.test(raw)) return raw
    const replacement = fill(TPL.icnb, { 좌우: shown ? side || '[좌우 확인]' : '' })
    return raw.replace(/(?:\b(?:both|Rt|Lt|right|left)\s+|(?:우측|좌측|양측|양쪽)\s*)?\bICNB\b(?:\s+(?:both|Rt|Lt|right|left)\b|\s*(?:우측|좌측|양측|양쪽))?/gi, () => replacement).replace(/\s{2,}/g, ' ').trim()
  }

  // ── 시술 줄 문구 고르기 ─────────────────────────────────

  const procNameRe = new Map<string, RegExp>()
  function procNamed(name: unknown, up: string): boolean {
    const n = String(name || '').trim().toUpperCase()
    if (!n) return false
    if (!procNameRe.has(n)) procNameRe.set(n, new RegExp(`(^|[^A-Z0-9])${reEsc(n)}([^A-Z0-9]|$)`))
    return procNameRe.get(n)!.test(up)
  }
  /** 차트 시술 줄에 든, 처방한 시술 코드의 메모 이름(같은 이름은 한 번) */
  function memoNamesIn(procedure: unknown, qmap: QuantityMap | null | undefined): string[] {
    const up = text(procedure).toUpperCase()
    const names = prescribedProcs(qmap)
      .filter((code) => hasCode(code) && CODEMAP[code].k === 'proc' && procNamed(CODEMAP[code].n, up))
      .map((code) => text(CODEMAP[code].n).trim())
    return [...new Set(names)]
  }
  function procPool(qmap: QuantityMap | null | undefined): string[] {
    const pool = qmap && qmap.__nmSideRows && qmap.__nmSideRows.length
      ? qmap.__nmSideRows.map((r) => r.code)
      : qmap
        ? Object.keys(CODEMAP).filter((c) => CODEMAP[c] && Object.hasOwn(qmap, String(CODEMAP[c].n || '').trim().toUpperCase()))
        : []
    return pool.length ? pool : Object.keys(CODEMAP)
  }
  /** 시술 글 p의 처방 시술이 코드 모음 set에 드는가(코드 · 기본 코드 · 표준 코드로, 이름이 글에 든 시술만) */
  function inCodes(set: Set<string>, p: unknown, qmap: QuantityMap | null | undefined): boolean {
    if (!set.size) return false
    const up = String(p || '').toUpperCase()
    return procPool(qmap).some((code) => {
      const row = hasCode(code) ? CODEMAP[code] : null
      if (!row || row.k !== 'proc') return false
      const base = String(procedureBase(code) || row.standardCode || code).toUpperCase()
      return (set.has(base) || set.has(String(code).toUpperCase())) && (procNamed(row.n, up) || procNamed(row.templateKey, up))
    })
  }
  const isCentralProc = (p: unknown, qmap: QuantityMap | null | undefined) => inCodes(codeSet(TPL.mainCentralCodes ?? DEFAULT_MAIN_CENTRAL_CODES), p, qmap)
  /** Peripheral 문구를 쓰는가(memo-periph AC-16301.1·2): 말초 코드 목록이 비었으면 Central이 아닌 시술 모두, 있으면 그 목록에 든 시술만 */
  function isPeripheralProc(p: unknown, qmap: QuantityMap | null | undefined): boolean {
    const periph = codeSet(TPL.mainPeripheralCodes ?? '')
    return !periph.size || inCodes(periph, p, qmap)
  }
  const mainTpl = (p: unknown, qmap: QuantityMap | null | undefined) =>
    (isCentralProc(p, qmap) ? TPL.mainCentral : isPeripheralProc(p, qmap) ? TPL.mainPeripheral : TPL.main) ?? TPL.main
  /** 이번 진료에 처방한 시술 코드(procPool과 같은 길이되 모든 코드로 넓히지 않는다) */
  function prescribedProcs(qmap: QuantityMap | null | undefined): string[] {
    if (!qmap) return []
    if (qmap.__nmSideRows && qmap.__nmSideRows.length) return qmap.__nmSideRows.map((r) => r.code)
    return Object.keys(CODEMAP).filter((c) => CODEMAP[c] && Object.hasOwn(qmap, String(CODEMAP[c].n || '').trim().toUpperCase()))
  }
  /** 시술 코드의 코드별 메모 문구(memo-code-text AC-16401.2·4): 처방한 시술 코드 가운데 {시술}이 든 문구가 있고 메모 이름이 시술 글에 든 코드. {시술}이 없는 문구는 지금처럼 따로 한 줄이다 */
  function codeMemoOf(p: unknown, qmap: QuantityMap | null | undefined): { code: string; row: MemoCode } | undefined {
    const up = String(p || '').toUpperCase()
    for (const code of prescribedProcs(qmap)) {
      const row = hasCode(code) ? CODEMAP[code] : null
      if (row && row.k === 'proc' && /\{시술\}/.test(text(row.memo)) && procNamed(row.n, up)) return { code, row }
    }
    return undefined
  }
  /** 코드 문구를 틀로 쓰는 줄의 코드 몫 칸(표기 · 투여량)을 채우고, 그 코드는 따로 줄을 내지 않게 적어 둔다(memo-code-text AC-16401.2) */
  function codeMemoVars(p: unknown, qmap: QuantityMap | null | undefined): Record<string, unknown> {
    const own = codeMemoOf(p, qmap)
    if (!own) return {}
    memoFramed.add(upper(own.code))
    const qty = qmap?.[text(own.row.n).trim().toUpperCase()]
    return { 표기: own.row.n || '', 투여량: qty ?? '' }
  }
  function tplForProc(p: unknown, rg: string | null | undefined, qmap: QuantityMap | null | undefined): string | undefined {
    const own = codeMemoOf(p, qmap)
    if (own) return text(own.row.memo)
    const upperP = String(p || '').toUpperCase()
    const byP = TPL.byProc || {}
    for (const [, row] of entries) {
      if (row.k !== 'proc' || !row.templateKey || !Object.hasOwn(byP, row.templateKey)) continue
      if (new RegExp(`(^|[^A-Z0-9])${reEsc(String(row.n).toUpperCase())}([^A-Z0-9]|$)`).test(upperP)) return byP[row.templateKey]
    }
    const keys = Object.keys(byP).filter((k) => String(k).trim()).sort((a, b) => b.length - a.length)
    for (const k of keys) {
      if (new RegExp(`(^|[^A-Z0-9])${reEsc(k.toUpperCase())}([^A-Z0-9]|$)`).test(upperP)) return byP[k]
    }
    return (rg && TPL.byRegion && Object.hasOwn(TPL.byRegion, rg) && TPL.byRegion[rg]) || mainTpl(p, qmap)
  }

  // ── 분석(원본 analyze·rebuildMemos·buildMemo) ─────────────────────────

  type Working = Visit & Partial<MemoVisit>

  function applyChartContextDirections(v: Working) {
    const prescribed = v.rx
    const eligible = ([code, row]: [string, MemoCode | null]) => row?.k === 'proc' && row.pendingReview !== true && procedureType(code) === 'level' && sidePolicy(code).enabled
    const namesOf = (rows: [string, MemoCode | null][]) => [...new Set(rows.filter(eligible).map(([, row]) => row!.n))]
    const levelNames = prescribed.length ? namesOf(prescribed.map((item) => [item.code, entry(item.code)])) : namesOf(procedureRows)
    for (const segment of v.segAll || []) {
      if (segment.sourceText === undefined) segment.sourceText = segment.t
      segment.t = segment.sourceText
      const names = levelNames.filter((name) => compiled(`(^|[^A-Z0-9가-힣])${codeEscape(name)}(?![A-Z0-9가-힣])`, 'i').test(segment.t))
      if (!names.length || !segment.rg || !hasNamedLevels(segment.t, names)) continue
      const contexts = (v.items || []).filter((item) => item.rg === segment.rg && ['dx', 'subj', 'exam'].includes(item.k))
      const contextSides = [...new Set(contexts.flatMap((item) => sideTokens(item.t)))]
      if (sideTokens(segment.t).length) continue
      if (contextSides.length === 1) segment.t += ` ${contextSides[0]}`
    }
  }

  function buildMemoOf(v: Working, rg: string): MemoParts {
    const ko = REGION.find((r) => r[0] === rg)![1]
    const items = v.items || []
    const pick = (k: string) => items.filter((i) => i.k === k && i.rg === rg)
    const segAll = v.segAll || []
    const procs = segAll.filter((s) => s.rg === rg)
    const exams = pick('exam')
    const imgs = pick('img')
    const dxs = items.filter((i) => i.k === 'dx' && i.rg === rg)
    const side = procs.map((i) => i.sd).find(Boolean) || dxs.map((i) => i.sd).find(Boolean)
    const isCerv = rg === 'cervical'
    const headTxt = isCerv ? '후경부 통증' : `${side ? `${side} ` : ''}${ko} 통증`
    const examTxt = exams.map((i) => i.t.trim())
    const kl = dxs.map((i) => klOf(i.t)).find(Boolean)
    const klN = (kl || '').match(/(\d)\s*\/\s*(\d)/)
    const klTxt = rg === 'knee' && kl ? `(${kl})` : ''
    const omissions = dictionary.omissions
    const RX_HIDE = /\b(root|epi)\b/i
    const hasCxMBB = segAll.some((x) => x.rg === 'cervical' && /MBB/i.test(x.t))
    const dropANB = (t: string) =>
      omissions.dropShoulderAnbWithCervicalMbb === true && rg === 'shoulder' && hasCxMBB
        ? t.replace(/\bANB\b/gi, '').replace(/[,，]\s*(?=\s|$)/g, ' ').replace(/\s{2,}/g, ' ').replace(/[,，\s]+$/, '').trim()
        : t
    const hideTok = (t: string) => t.replace(/(?:\b[CLT]\s*-\s*)?\b(?:root|epi)\b/gi, '').replace(/[,，]\s*(?=[,，]|$)/g, '').replace(/^[\s,，/]+|[\s,，/]+$/g, '').replace(/\s{2,}/g, ' ').trim()
    let benSegs = procs
      .map((s) => cleanKo(stripNonBen(s.t)))
      .filter((t) => t && !RX_NONBEN.test(t))
      .map((t) => (omissions.dropRootEpi === true && RX_HIDE.test(t) && !hasExplicitLevelProcedure(t) ? hideTok(t) : t))
      .filter((t) => t && !/^(?:both|rt|lt|right|left|양측|우측|좌측)$/i.test(t))
      .map((t) => distSide(expandAek(dropANB(t))))
      .filter(Boolean)
    const rxNames = v.rxNames
    if (rxNames) benSegs = benSegs.map((t) => filterByRx(t, rxNames)).filter(Boolean)
    const ik = iaKind(v)
    if (ik === 'ara' || (ik === 'etc' && TPL.iaEtc)) {
      benSegs = benSegs
        .map((t) => t.replace(/(?:\b(?:both|Both|BOTH|Rt|RT|Lt|LT)\s+)?\bIA\b(?:\s*(?:both|Both|BOTH|Rt|RT|Lt|LT))?/g, '').replace(/\s{2,}/g, ' ').replace(/^[/,\s]+|[/,\s]+$/g, '').trim())
        .filter((t) => t && RX_PROC.test(t))
    }
    const dropped = procs.map((s) => s.t.trim()).filter((t) => RX_NONBEN.test(t))
    let snbSide: string | null = null
    let snbSeg: string | null = null
    benSegs = benSegs
      .map((t) => {
        if (rg !== 'lumbar' || TPL.splitSnb === false) return t
        if (!/\bSNB\b/.test(t)) return t
        const SD = '(both|Both|BOTH|Rt|RT|Lt|LT)'
        const SN_T = new RegExp(`\\s*\\bSNB\\b\\s*${SD}`)
        const SN_L = new RegExp(`^${SD}\\s+\\bSNB\\b`)
        const SN_B = /\s*\bSNB\b/
        let raw = ''
        let rest = t
        let m = t.match(SN_T)
        if (m) {
          raw = m[1]
          rest = t.replace(SN_T, '')
        } else if ((m = t.match(SN_L))) {
          raw = m[1]
          rest = t.replace(SN_L, '')
        } else rest = t.replace(SN_B, '')
        rest = rest.replace(/\s{2,}/g, ' ').replace(/^[/,\s]+|[/,\s]+$/g, '').trim()
        if (new RegExp(`^${SD}$`).test(rest)) rest = ''
        snbSide = /both/i.test(raw) ? '양측' : /rt/i.test(raw) ? '우측' : /lt/i.test(raw) ? '좌측' : side || '양측'
        snbSeg = sideFix(`SNB ${raw || 'both'}`.trim(), v.rxQty)
        return rest
      })
      .filter(Boolean)
    const splitCpb = TPL.splitCpb !== false
    const cpbSegs = splitCpb ? benSegs.filter((t) => /\bCPB\b/i.test(t)) : []
    const mainSegs = splitCpb ? benSegs.filter((t) => !/\bCPB\b/i.test(t)) : benSegs.slice()
    return {
      rg,
      ko,
      side,
      headTxt,
      examTxt,
      procTxt: mainSegs.join(' / '),
      procList: mainSegs.slice(),
      cpbTxt: cpbSegs.join(' / '),
      snbSide,
      snbSeg,
      dropped,
      klTxt,
      araV: ik === 'ara',
      rxQty: v.rxQty || null,
      icnbSide: icnbSideOf({ segAll, lines: v.lines }),
      kl1: klN ? klN[1] : null,
      kl2: klN ? klN[2] : null,
      dxKo: dxs.map((i) => dxKo(i.t)).find(Boolean),
      dur: durOf(items.filter((i) => i.k === 'subj').map((i) => i.t)),
      imgTxt: imgs.map((i) => `${imgSrc(i.t)}상 ${imgKo(i.t)}`).join(', '),
    }
  }

  function rebuildMemos(v: Working) {
    applyChartContextDirections(v)
    const segAll = v.segAll || []
    const finalRgs = [...new Set(segAll.map((s) => s.rg).filter((x): x is string => !!x))]
    let memos = finalRgs.map((rg) => buildMemoOf(v, rg))
    const cx = memos.find((m) => m.rg === 'cervical' && /MBB/i.test(m.procTxt))
    const sh = memos.find((m) => m.rg === 'shoulder' && /SSNB/i.test(m.procTxt))
    if (cx && sh) {
      const merged: MemoParts = {
        rg: 'cx_sh',
        ko: '경추부 + 견관절',
        side: sh.side,
        sub: [cx, sh],
        procTxt: [cx.procTxt, sh.procTxt].filter(Boolean).join(' / '),
        klTxt: '',
        dropped: [...cx.dropped, ...sh.dropped],
      }
      memos = [merged, ...memos.filter((m) => m !== cx && m !== sh)]
    }
    memos = memos.filter((m) => m.procTxt || m.cpbTxt || (m.sub && m.sub.some((x) => x.procTxt || x.cpbTxt)))
    const rxNames = v.rxNames
    const lines = segAll
      .filter((segment) => !segment.rg && hasNumericProcedure(segment.t) && explicitLevel(segment.t))
      .map((segment) => segment.t)
      .filter((line) => !rxNames || segProcNames(line).some((name) => rxNames.has(name)) || [...rxNames].some((name) => line.includes(name)))
    if (lines.length) {
      memos.push({ rg: 'unassigned_level', ko: '[부위 확인]', side: null, headTxt: '', examTxt: [], procTxt: lines.join(' / '), procList: lines, cpbTxt: '', snbSide: null, snbSeg: null, dropped: [], klTxt: '', araV: false, rxQty: v.rxQty || null, icnbSide: icnbSideOf({ segAll, lines: v.lines }), kl1: null, kl2: null })
    }
    v.memos = memos
  }

  function analyze(visit: Visit): Working {
    const v: Working = { ...visit }
    const items: MemoItem[] = visit.lines.map((raw, idx) => {
      const t = normalizeAnalyzedLine(raw)
      const hint = visit.hints[idx] || null
      const k = lineKind(t, hint)
      const it: MemoItem = { t, raw, k, rg: regionOf(t), sd: sideOf(t), hint }
      if (k === 'proc') it.segs = splitProc(t)
      return it
    })
    items.forEach((it, idx) => {
      if (it.rg || !['exam', 'img'].includes(it.k)) return
      for (let d = 1; d < items.length; d++) {
        const b = items[idx - d]
        const f = items[idx + d]
        if (b && b.rg) {
          it.rg = b.rg
          it.inherit = true
          break
        }
        if (f && f.rg) {
          it.rg = f.rg
          it.inherit = true
          break
        }
      }
    })
    const segAll: MemoSegment[] = items.filter((i) => i.k === 'proc').flatMap((i) => i.segs || [])
    const rgs = [...new Set(segAll.map((s) => s.rg).filter((x): x is string => !!x))]
    const orphanSegs = segAll.filter((s) => !s.rg)
    if (orphanSegs.length) {
      const dxr = [...new Set(items.filter((i) => i.k === 'dx' && i.rg).map((i) => i.rg as string))]
      if (rgs.length === 1) orphanSegs.forEach((s) => (s.rg = rgs[0]))
      else if (!rgs.length && dxr.length === 1) {
        orphanSegs.forEach((s) => (s.rg = dxr[0]))
        rgs.push(dxr[0])
      } else if (rgs.length > 1) orphanSegs.forEach((s) => (s.rg = rgs[0]))
      else if (!rgs.length && dxr.length) {
        orphanSegs.forEach((s) => (s.rg = dxr[0]))
        rgs.push(dxr[0])
      }
    }
    const dxRg = new Set(items.filter((i) => i.k === 'dx' && i.rg).map((i) => i.rg as string))
    segAll.filter((s) => !s.rg || s.rg === 'lumbar').forEach((s) => {
      if (!/\bFNB\b|\bSNB\b|\bIA\b|아라간/i.test(s.t)) return
      if (/MBB/i.test(s.t)) return
      const pref = ['knee', 'ankle', 'foot'].find((r) => dxRg.has(r))
      if (pref) s.rg = pref
    })
    segAll.filter((s) => s.rg === 'upper').forEach((s) => {
      const pref = ['wrist', 'hand', 'elbow', 'shoulder'].find((r) => dxRg.has(r))
      if (pref) s.rg = pref
    })
    v.items = items
    v.segAll = segAll
    rebuildMemos(v)
    return v
  }

  // ── 처방(원본 applyRx·iaKind) ──────────────────────────────

  /**
   * 연골주사 약인가(design.md 10절): 처방코드 탭 깃발 → 약 역할(tables.roles, 대문자 코드. 연골주사가 아닌 역할·'아님'이면 아니다) → 이름 짐작.
   * 엔진을 만들 때(cartilageNames) 부르므로 이 함수가 읽는 값은 그보다 먼저 정해져 있어야 한다
   */
  function isCartilageDrug(row: Pick<RxLine, 'code' | 'name'>): boolean {
    const registered = cm(row.code)
    if (registered && registered.k !== 'drug') return false
    if (registered && typeof registered.cartilage === 'boolean') return registered.cartilage
    const role = tables.roles?.get(upper(row.code))
    if (role) return role === 'cartilage'
    return CARTILAGE_NAME.test(String((registered && registered.n) || '')) || CARTILAGE_NAME.test(String(row.name || ''))
  }
  const rxHasAra = (v: Pick<Visit, 'rx'>) => v.rx.some(isCartilageDrug)
  function araInChart(v: Working): boolean {
    const t = [
      ...(v.items || []).map((i) => i.t),
      ...(v.segAll || []).map((s) => s.t),
      ...(v.memos || []).flatMap((m) => [m.procTxt, (m.procList || []).join(' '), ...(m.sub ? m.sub.map((x) => [x.procTxt, (x.procList || []).join(' ')].join(' ')) : [])]),
    ].join(' ')
    return /아라간/.test(t)
  }
  function iaKind(v: Working): 'ara' | 'etc' | null {
    if (!v.rx.some((x) => upper(x.code) === 'KK090')) return null
    return rxHasAra(v) || araInChart(v) ? 'ara' : 'etc'
  }

  function applyRx(v: Working) {
    v.rxAdd = []
    v.rxNone = false
    v.rxNames = null
    v.rxQty = null
    v.shortItv = null
    const list = v.rx
    if (!list.length) v.rxNone = true
    else {
      const names = new Set<string>()
      const qty = Object.create(null) as QuantityMap
      list.forEach(({ code, benefit, qty: q }) => {
        const o = cm(code)
        if (!o || o.k !== 'proc' || o.pendingReview === true || !o.n || !benefit) return
        names.add(o.n)
        addQuantity(qty, o.n, q, code)
      })
      v.rxNames = names
      v.rxQty = qty
    }
    if (v.segAll) rebuildMemos(v)
    const memos = v.memos!
    const rxNames = v.rxNames
    if (rxNames) {
      const esc2 = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const inMemo = memos.map((m) => [m.procTxt, m.cpbTxt, m.snbSeg, ...(m.sub ? m.sub.map((x) => `${x.procTxt} ${x.cpbTxt || ''} ${x.snbSeg || ''}`) : [])].join(' ')).join(' ')
      const segAll = v.segAll || []
      const chartTxt = segAll.map((s) => s.t).join(' ')
      const cxMBB = segAll.some((x) => x.rg === 'cervical' && /MBB/i.test(x.t))
      const onPurpose = (n: string) =>
        (dictionary.omissions.dropShoulderAnbWithCervicalMbb === true && n === 'ANB' && cxMBB && segAll.some((x) => x.rg === 'shoulder' && /\bANB\b/i.test(x.t))) ||
        segAll.some((x) => RX_NONBEN.test(x.t) && new RegExp(`\\b${esc2(n)}\\b`, 'i').test(x.t))
      const hasName = (n: string) =>
        n === 'IA' ? /\bIA\b/i.test(inMemo) || /아라간/.test(inMemo) || /아라간/.test(chartTxt) : new RegExp(`(^|[^A-Z0-9가-힣])${esc2(n)}(?![A-Z0-9가-힣])`, 'i').test(inMemo) || onPurpose(n)
      const seen = new Set<string>()
      v.rx.forEach(({ code, benefit, qty }) => {
        const o = cm(code)
        if (!o || o.k !== 'proc' || !o.n || !benefit) return
        if (seen.has(o.n)) return
        seen.add(o.n)
        if (hasName(o.n)) return
        if (o.add === false) return
        let rg = o.rg
        if (!rg) {
          const rgs = [...new Set(memos.flatMap((m) => (m.sub ? m.sub.map((x) => x.rg) : [m.rg])))]
          if (rgs.length === 1) rg = rgs[0]
          else if (!rgs.length) {
            const dxr = [...new Set((v.items || []).filter((i) => i.k === 'dx' && i.rg).map((i) => i.rg as string))]
            if (dxr.length === 1) rg = dxr[0]
          }
        }
        v.rxAdd!.push({ name: o.n, rg, code, qty })
      })
    }
    if (memos.length) return
    if (!(v.rxAdd.length || iaLinesOf(v as MemoVisit, true).length || noteLines(v as MemoVisit).length)) return
    const rgs = [...new Set(v.rxAdd.map((a) => a.rg).filter((x): x is string => !!x))]
    const RGKO = Object.fromEntries(REGION.map(([k, ko]) => [k, ko]))
    v.memos = [{ rg: 'rx', rxOnly: true, ko: rgs.length ? rgs.map((r) => RGKO[r]).join(' · ') : '처방내역', side: null, headTxt: '', examTxt: [], procTxt: '', procList: [], cpbTxt: '', snbSide: null, snbSeg: null, dropped: [], klTxt: '', araV: false, rxQty: v.rxQty, icnbSide: undefined, kl1: null, kl2: null }]
  }

  function prepareVisit(visit: Visit): MemoVisit {
    const v = analyze(visit)
    applyRx(v)
    return v as MemoVisit
  }

  /** 원본 computeIntervals(hospital-code-rules가 덮어쓴 판, AC-014.6): 읽은 기간 전체의 급여 처방으로 본다. 12개월 이력은 보지 않는다 */
  function computeIntervals(month: Pick<ClaimMonth, 'rxByDay'>, visits: MemoVisit[]) {
    const intervalCodes = String(TPL.intervalCodes ?? DEFAULT_INTERVAL_CODES).toUpperCase().split(/[\s,]+/).filter(Boolean)
    const limit = Number.isInteger(TPL.intervalDays) && TPL.intervalDays! > 0 ? TPL.intervalDays! : DEFAULT_INTERVAL_DAYS
    const sites = new Map<string, Set<string>>()
    for (const visit of visits) {
      visit.shortItv = null
      const t = (visit.segAll || []).map((row) => row.t).join(' ')
      const set = new Set<string>()
      if (/C-?MBB/i.test(t)) set.add('MBB C')
      if (/MBB\s*L/i.test(t)) set.add('MBB L')
      if (set.size) sites.set(`${visit.chart}|${visit.date}`, set)
    }
    const siteOfKey = (key: string) => {
      const set = sites.get(key)
      return set ? [...set] : null
    }
    const history = new Map<string, Map<string, string[]>>()
    for (const [chart, days] of month.rxByDay) {
      for (const [date, list] of days) {
        for (const row of list) {
          if (row.benefit === false) continue
          const code = procedureBase(row.code)
          if (!intervalCodes.includes(code)) continue
          const byCode = history.get(chart) ?? new Map<string, string[]>()
          const dates = byCode.get(code) ?? []
          dates.push(date)
          byCode.set(code, dates)
          history.set(chart, byCode)
        }
      }
    }
    for (const byCode of history.values()) for (const [code, dates] of byCode) byCode.set(code, [...new Set(dates)].sort())
    for (const visit of visits) {
      const past = history.get(visit.chart)
      if (!past) continue
      for (const [code, dates] of past) {
        if (!dates.includes(visit.date)) continue
        const currentSite = code === 'LA358' ? siteOfKey(`${visit.chart}|${visit.date}`) : null
        for (const previous of dates.filter((date) => date < visit.date).reverse()) {
          const previousSite = code === 'LA358' ? siteOfKey(`${visit.chart}|${previous}`) : null
          if (currentSite && previousSite && !previousSite.some((value) => currentSite.includes(value))) continue
          const days = dayDiff(previous, visit.date)
          if (days <= limit && !(visit.shortItv && visit.shortItv.d <= days)) {
            visit.shortItv = {
              nm: code === 'LA358' ? (currentSite?.length === 1 ? currentSite[0] : 'MBB') : code === 'KK090' ? 'IA' : String(cm(code)?.n || code),
              code,
              d: days,
              prev: previous,
              src: '처방',
              lim: limit,
              steroid: false,
              exact: code !== 'LA358' || !!(currentSite && previousSite),
            }
          }
          break
        }
      }
    }
  }

  /** 한 달 분석. 12개월 이력(month.history)을 받으면 진료마다 연골주사 지난 메모(prevCartilage)를 둔다(claim-memo-tune REQ-9410). 이력이 없으면 그 칸이 없다 */
  function analyzeMonth(month: Pick<ClaimMonth, 'visits' | 'rxByDay'> & Partial<Pick<ClaimMonth, 'history'>>): MemoVisit[] {
    const visits = month.visits.map(prepareVisit)
    computeIntervals(month, visits)
    const history = month.history
    if (history) for (const visit of visits) visit.prevCartilage = prevCartilageOf(history, visit)
    return visits
  }

  // ── 연골주사 지난 메모(claim-memo-tune REQ-9410, design.md 3-4) ─────────────────

  /**
   * 같은 차트번호(rules/run.ts와 같은 열쇠)의 이번 날 앞, 30일 안에서 연골주사 줄이 있는 가장 가까운 날 하나의 메모를 읽는다.
   * 더 가까운 날 메모에 연골주사 줄이 없으면 건너뛰고 그 앞 날을 본다(11-29 검토 뒤 바꿈). 30일 안 어디에도 없으면 null. 메모가 빈 날은 지난 메모로 치지 않는다
   */
  function prevCartilageOf(history: History, v: Pick<Visit, 'chart' | 'date'>): PrevCartilage | null {
    const days = history.get(v.chart)
    if (!days) return null
    const near = [...days]
      .filter(([date, row]) => date < v.date && text(row.memo).trim() !== '' && dayDiff(date, v.date) <= PREV_CARTILAGE_DAYS)
      .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    for (const [date, row] of near) {
      const found = readCartilage(text(row.memo), date)
      if (found) return found
    }
    return null
  }
  /** 병원 연골주사 틀(TPL.ara·코드별 cartilageMemo)을 지난 메모 줄 맞추기 식으로: {좌우}는 좌우 말(없어도 됨)·{부위}·{회차}는 잡는 칸, 다른 칸은 아무 글, 빈칸은 있어도 없어도 된다 */
  let cartilagePatternCache: { re: RegExp; slots: string[] }[] | null = null
  function cartilagePatterns(): { re: RegExp; slots: string[] }[] {
    if (cartilagePatternCache) return cartilagePatternCache
    const templates = [...new Set([text(TPL.ara), ...entries.map(([, row]) => text(row.cartilageMemo))].map((value) => value.trim()).filter(Boolean))]
    cartilagePatternCache = templates.flatMap((template) => {
      const slots: string[] = []
      let source = ''
      let literal = false
      for (const part of template.split(/(\{[^{}]+\})/)) {
        const token = /^\{([^{}]+)\}$/.exec(part)?.[1]
        if (token === '좌우') source += `(${SIDE_WORD}?)`
        else if (token === '부위' || token === '회차') source += '(.*?)'
        else if (token !== undefined) source += '.*?'
        else if (part.trim()) {
          literal = true
          source += `\\s*${part.trim().split(/\s+/).map(codeEscape).join('\\s*')}\\s*`
        } else source += '\\s*'
        if (token === '좌우' || token === '부위' || token === '회차') slots.push(token)
      }
      // 글자 없는 틀(칸만 있는 틀)은 아무 줄에나 맞으므로 쓰지 않는다
      return literal ? [{ re: new RegExp(`^\\s*${source}\\s*$`, 'i'), slots }] : []
    })
    return cartilagePatternCache
  }
  const PREV_SIDE: Record<string, NonNullable<PrevCartilage['side']>> = { Rt: '우측', Lt: '좌측', both: '양측' }
  /** 글의 좌우(한 가지일 때만) */
  const prevSide = (value: string): PrevCartilage['side'] => {
    const sides = sideTokens(value)
    return sides.length === 1 ? PREV_SIDE[sides[0]] : null
  }
  /** 글의 첫 부위를 엔진 연골주사 {부위}와 같은 모양(RG_EN)으로 */
  const prevSite = (value: string): string | null => {
    const [rg] = regionsIn(value)
    return rg ? (Object.hasOwn(RG_EN, rg) ? RG_EN[rg] : rg) : null
  }
  const numberIn = (value: string, re: RegExp): number | null => {
    const found = value.match(re)
    return found ? Number(found[1]) : null
  }
  /**
   * 지난 메모 한 날의 연골주사 줄: 병원 연골주사 틀과 맞는 첫 줄, 없으면 '회차'와 연골주사 말(CARTILAGE_SITE_WORD)이 함께 든 첫 줄.
   * 좌우·부위는 틀의 그 칸(비면 줄 전체)에서, 회차는 틀의 {회차} 칸(없으면 줄의 'n회차')에서 읽는다. 연골주사 줄이 없으면 null
   */
  function readCartilage(memo: string, date: string): PrevCartilage | null {
    const mark = markOf().trim()
    const lines = memo
      .split(/\r?\n/)
      .map((line) => {
        const value = line.trim().replace(/^◈\s*/, '')
        return mark && value.startsWith(mark) ? value.slice(mark.length).trim() : value
      })
      .filter(Boolean)
    for (const line of lines) {
      for (const { re, slots } of cartilagePatterns()) {
        const found = re.exec(line)
        if (!found) continue
        const slot = (name: string) => (slots.includes(name) ? (found[slots.indexOf(name) + 1] ?? '') : null)
        const round = slot('회차')
        return { date, side: prevSide(slot('좌우') || line), site: prevSite(slot('부위') || line), round: round === null ? numberIn(line, /(\d+)\s*회차/) : numberIn(round, /(\d+)/) }
      }
    }
    const line = lines.find((value) => /\d+\s*회차/.test(value) && CARTILAGE_SITE_WORD.test(value))
    return line ? { date, side: prevSide(line), site: prevSite(line), round: numberIn(line, /(\d+)\s*회차/) } : null
  }

  // ── 약 규칙(design.md 19-4, 원본과 일부러 다르다) ───────────────────────

  // 표시는 늘 한 줄이다: unfinished 정규식은 줄을 넘지 않아 줄이 나뉘면 표시가 있어도 입력 대상이 된다(AC-014.12). 이름의 줄바꿈은 원본 검사를 지나므로(AC-014.3) 여기서 편다
  const drugCheck = (name: string) => `[약 확인: ${name.replace(/\s+/g, ' ').trim()}]`
  const planCache = new WeakMap<object, DrugPlan>()
  const choiceOf = (proc: string, name: string): DrugChoice | undefined => {
    const drugs = phrases.procedureDrugs
    return Object.hasOwn(drugs, proc) && Object.hasOwn(drugs[proc], name) ? drugs[proc][name] : undefined
  }

  /** 둘 이상인 날: 넣기인 시술이 딱 하나이고 나머지가 모두 빼기면 그 시술(REQ-3002). 하나라도 안 정했거나 넣기가 둘 이상이면 없다 */
  function soleOwner(keys: string[], choices: (DrugChoice | undefined)[]): string | null {
    if (phrases.memoRules?.singleOwnerDrug === false) return null
    if (!choices.every((choice) => choice?.use === 'include' || choice?.use === 'exclude')) return null
    const owners = keys.filter((_, index) => choices[index]!.use === 'include')
    return owners.length === 1 ? owners[0] : null
  }

  /**
   * 그날 처방의 약을 시술별 약 설정으로 나눈다. 시술 종류가 0이면 약 글도 표시도 없다(AC-014.14). 부위 메모가 없는 날도 쓸 줄이 없어 원본처럼 빈 글이다(AC-014.5).
   * 하나: 넣기는 자리에, 빼기는 빼고, 안 정했으면 표시. 둘 이상: 모두 빼기면 빼고, 넣기인 시술이 하나뿐이면 그 시술 줄에(owner, REQ-3002), 나머지는 표시(AC-3002.2).
   * memoRules.singleOwnerDrug가 false면 옛 규칙(AC-014.10)대로 둘 이상인 날은 자동으로 넣지 않는다(AC-3002.5).
   * 설정에 적힌 값만 본다. 이름·역할로 짐작하지 않는다(AC-014.9)
   */
  function drugPlan(v: MemoVisit): DrugPlan {
    const cached = planCache.get(v)
    if (cached) return cached
    const plan: DrugPlan = { decisions: new Map(), afterProc: [], afterEnding: [], ownLine: [], checks: [] }
    const keys = [...procKeys(v)]
    if (keys.length && v.memos.length) {
      const ara = iaKind(v) === 'ara'
      for (const row of v.rx) {
        const o = cm(row.code)
        if (!o || o.k !== 'drug' || !o.n) continue
        const name = o.n
        let decision = plan.decisions.get(name)
        if (!decision) {
          const choices = keys.map((key) => choiceOf(key, name))
          if (keys.length === 1) {
            const [choice] = choices
            decision = !choice ? { use: 'check' } : choice.use === 'exclude' ? { use: 'exclude' } : { use: 'include', place: choice.place ?? 'afterProc' }
          } else if (choices.every((choice) => choice?.use === 'exclude')) decision = { use: 'exclude' }
          else {
            const owner = soleOwner(keys, choices)
            decision = owner ? { use: 'include', place: choiceOf(owner, name)!.place ?? 'afterProc', owner } : { use: 'check' }
          }
          plan.decisions.set(name, decision)
          if (decision.use === 'check') plan.checks.push(drugCheck(name))
        }
        if (decision.use !== 'include') continue
        const label = (keys.length === 1 && choiceOf(keys[0], name)?.label) || (decision.owner && choiceOf(decision.owner, name)?.label) || name
        const item: DrugItem = { name: label, qty: row.qty, drug: name, ...(decision.owner ? { owner: decision.owner } : {}), ...(isCartilageDrug(row) ? { cartilage: true } : {}) }
        if (decision.place === 'afterEnding') plan.afterEnding.push(item)
        else if (decision.place === 'ownLine') plan.ownLine.push(item)
        else if (!(ara && isCartilageDrug(row))) plan.afterProc.push(item)
      }
    }
    planCache.set(v, plan)
    return plan
  }
  /**
   * 연골주사 줄을 쓰는가. 그 줄은 시술 줄이고 넣기·빼기는 약 이름만 정한다(clinic-memo-samples.md 보기 1: 연골주사약 처음 값이 빼기여도 줄을 쓴다).
   * 아직 안 정한 약만 줄 대신 [약 확인]을 남긴다(AC-014.9·AC-014.10). 코드 표의 약이 아니면 약 규칙 대상이 아니라 원본대로 쓴다
   */
  function cartilageWritten(v: MemoVisit, row: Pick<RxLine, 'code'>): boolean {
    const o = cm(row.code)
    if (!o || o.k !== 'drug' || !o.n) return true
    const decision = drugPlan(v).decisions.get(o.n)
    return !decision || decision.use !== 'check'
  }
  /** 처방의 연골주사약이 모두 아직 안 정한 약이라 차트의 연골주사 줄도 쓰지 않는 날 */
  function cartilageHeld(v: MemoVisit): boolean {
    const drugs = cartilageDrugs(v)
    return drugs.length > 0 && !drugs.some((row) => cartilageWritten(v, row))
  }

  function drugNames(items: DrugItem[]): string[] {
    const merged = new Map<string, number>()
    items.forEach(({ name, qty }) => {
      if (name) merged.set(name, (merged.get(name) || 0) + (Number(qty) || 0))
    })
    return [...merged].map(([name, qty]) => (TPL.drugQty === true && qty ? `${name} ${+qty.toFixed(3)}${String(TPL.drugUnit || '')}` : name))
  }
  /** 원본 formatDrugs: 괄호로 묶기(기본) 또는 괄호 없이 · 투여량과 단위 붙이기 */
  function formatDrugs(items: DrugItem[]): string {
    const list = drugNames(items)
    if (!list.length) return ''
    return TPL.drugWrap === 'plain' ? ` ${list.join(', ')}` : `(${list.join(', ')})`
  }
  /** 주인 없는 약(시술 하나인 날). 이 약만 틀의 {약제}·첫 시술 줄 자리에 들어간다 */
  const free = (items: DrugItem[]) => items.filter((item) => !item.owner)
  const ownedBy = (items: DrugItem[], key: string) => items.filter((item) => item.owner === key)
  const drugTxt = (v: MemoVisit) => formatDrugs(free(drugPlan(v).afterProc))
  /** IA 줄에 놓을 연골주사 아닌 약: 시술 하나인 날의 afterProc, 또는 주인이 KK090인 약(자리 무관) */
  function iaBound(plan: DrugPlan): DrugItem[] {
    const owned = [...plan.afterProc, ...plan.afterEnding, ...plan.ownLine].filter((item) => item.owner === 'KK090' && !item.cartilage)
    return [...free(plan.afterProc), ...owned]
  }
  /** 무릎 세트 날(FNB·SNB + IA)에 IA 줄을 생략하는가. kneeSetIaWithDrug가 참이고 IA 줄에 놓을 약이 있으면 쓴다(AC-3003.2) */
  function kneeSetSkips(v: MemoVisit, raw: boolean): boolean {
    if (TPL.kneeSetSkipIa === false || !v.rx.some((x) => IA_SET_CODES.test(String(x.code)))) return false
    return raw || phrases.memoRules?.kneeSetIaWithDrug !== true || !iaBound(drugPlan(v)).length
  }

  // ── 부위 찾기(원본 siteOf. 수량은 부위 근거가 아니라 0으로 부른다) ─────────────

  function siteOf(v: Pick<MemoVisit, 'items' | 'memos'>, kw: RegExp | null, only: string[] | null, finger?: boolean): string {
    const items = v.items || []
    const hit = items.filter((i) => (kw && kw.test(i.raw || i.t)) || (kw && kw.test(i.t)))
    const pool = hit.length ? hit : items
    const ok = (rg: string | null | undefined): rg is string => !!rg && (!only || only.includes(rg))
    let rgs = [...new Set(pool.map((i) => i.rg).filter(ok))]
    if (!rgs.length) rgs = [...new Set(items.filter((i) => i.k === 'dx' || i.k === 'proc').map((i) => i.rg).filter(ok))]
    if (!rgs.length) rgs = [...new Set((v.memos || []).flatMap((m) => (m.sub ? m.sub.map((x) => x.rg) : [m.rg])).filter(ok))]
    if (!rgs.length) rgs = [...new Set(items.map((i) => i.rg).filter(ok))]
    let fg: string | null = null
    if (finger) {
      for (const i of pool.concat(items)) {
        const f = FINGER_RE.find(([re]) => re.test(i.raw || i.t))
        if (f) {
          fg = f[1]
          break
        }
      }
    }
    if (!rgs.length && !fg) return ''
    const sideFor = (rg: string | undefined) => sideAt(pool, items, kw, rg)
    if (fg) return [sideFor(rgs[0] || 'hand'), fg].filter(Boolean).join(' ')
    return rgs.map((rg) => [sideFor(rg), Object.hasOwn(RG_EN, rg) ? RG_EN[rg] : rg].filter(Boolean).join(' ')).join(', ')
  }
  /** 원본 siteOf의 부위 좌우: 말(kw)이 든 시술 조각의 좌우 → 그 부위 줄의 좌우. siteKey는 줄의 부위(처음 값 = 줄 부위) */
  function sideAt(pool: MemoItem[], items: MemoItem[], kw: RegExp | null, rg: string | undefined, siteKey: (item: MemoItem) => string | null = (item) => item.rg): string {
    const ls = pool.filter((i) => !rg || siteKey(i) === rg).concat(items.filter((i) => siteKey(i) === rg))
    let sd: string | null | undefined = null
    for (const i of pool.concat(items)) {
      for (const sg of i.segs || []) {
        if (rg && sg.rg && sg.rg !== rg) continue
        if (kw && !kw.test(sg.t)) continue
        if (sg.sd) {
          sd = sg.sd
          break
        }
      }
      if (sd) break
    }
    if (!sd) {
      const mixed = (i: MemoItem) => i.segs && new Set(i.segs.map((x) => x.sd).filter(Boolean)).size > 1
      sd = ls.filter((i) => !mixed(i)).map((i) => i.sd).find(Boolean)
    }
    if (sd) return Object.hasOwn(SIDE_EN, sd) ? SIDE_EN[sd] : sd
    return ''
  }

  // ── 주사·시술 부위(claim-learn REQ-9308·REQ-9319, design.md 9·9-1절) ─────────────

  const TS_RE = tsWordPattern(TPL.tsWords)
  /**
   * 부위로 알아볼 차트 말(claim-memo-tune REQ-9420, design.md 14-4): 표 차례 그대로, index = 표의 몇째 줄. 처방코드는 대문자로 견주고 말은 wordRe(대소문자 없이)로 찾는다.
   * 엔진은 validatePhrases를 지난 값만 받으므로 줄 모양을 다시 보지 않는다
   */
  const SITE_WORDS = (TPL.siteWords ?? []).map((row, index) => ({ index, codes: new Set(row.codes.map(upper)), re: new RegExp(wordRe(row.word), 'i'), site: row.site, text: row.text }))
  /**
   * 부위를 고르는 시술 하나의 규칙(design.md 9-1절 표). words = (1) 차례로 볼 시술 말(prefer가 든 줄이 있으면 그 줄만 본다), dx = (2) 그 시술의 진단 코드,
   * only = 그 시술 부위로 읽는 부위, finger = 손가락을 말하는 줄은 손 부위이고 손 자리에 손가락 글을 쓴다, bare = 렌더가 {부위}의 좌우를 떼는 줄이라 모든 부위에서 뗀다
   */
  type SiteRule = { code: string; words: RegExp | null; prefer: RegExp | null; dx: RegExp | null; only: readonly string[] | null; finger: boolean; bare: boolean }
  /**
   * many = 쓴 부위(또는 빈칸) 자리가 둘 이상이라 수량 양측을 붙이지 않는 줄(AC-9319.7). rgs = 쓴 부위의 부위 키(빈칸이면 없음, 줄 정보 claim-memo-tune design.md 3-3).
   * parts = 모두 쓴 때 부위마다 { 부위 글, 부위 키 }(글 차례), 빈칸이면 없음(건초내주사 부위마다 한 줄, claim-memo-tune REQ-9420)
   */
  type SitePick = { text: string; choices: string[]; many: boolean; rgs: string[]; parts: { text: string; rg: string }[] }
  /** 빈칸이 난 줄의 후보와 그 줄(글의 줄 차례를 찾으려고) */
  type SiteHole = SiteChoice & { line: string }
  /** 부위 수 한도: 처방 수량, 없거나 1보다 작으면 1, 소수는 올린다(0.5→1·1.5→2·2.5→3·3→3, AC-9308.3·AC-9319.3) */
  const siteLimit = (qty: unknown) => (typeof qty === 'number' && Number.isFinite(qty) && qty >= 1 ? Math.ceil(qty) : 1)
  /** 렌더(renderQuantityProcedure)가 {부위} 앞 좌우를 떼는 줄인가: 차트 좌우를 쓰지 않고(siteSide 끔) 시술 이름이 모두 수량 규칙에 맞을 때 */
  function stripsSiteSide(name: unknown, qmap: QuantityMap | null | undefined, code: unknown, siteSide: boolean): boolean {
    if (siteSide) return false
    const matches = matchingRules(name, qmap, code).filter((rule) => !rule.preserve)
    return matches.length > 0 && segProcNames(text(name)).every((proc) => matches.some((rule) => rule.names.some((alias) => alias.toUpperCase() === proc.toUpperCase())))
  }
  /**
   * 주사·시술 줄 {부위}(REQ-9319): 차례는 (1) 시술 말이 든 차트 줄 (2) 그 시술 진단(상병 dx[].c)의 이름에서 읽은 부위 (3) 그날 차트 진단·시술 줄 (4) 그날 차트 모든 줄이고,
   * 부위가 하나라도 나온 첫 차례만 쓴다. 차트 줄은 조각(괄호 밖 쉼표·빗금·쌍반점·더하기)마다 나온 부위를 모두 읽고, (1)은 시술 말이 든 조각만 본다(한 줄의 첫 부위 하나로 보지 않는다).
   * 부위 하나 = (좌우, 부위)이고 both 또는 그 부위 조각에 우측·좌측이 함께 있으면 양측 = 둘, 좌우 모름은 하나로 센다. 센 수가 처방 수량(siteLimit) 이하면 모두 쓰고,
   * 많으면 수량만큼 [부위 확인]이고 choices = 그 차례 부위들이다. 어느 차례에도 없으면 [부위 확인], choices = []. 수량보다 많은 부위는 쓰지 않는다.
   * 좌우는 그 부위 조각의 좌우, 없으면 원본 siteOf처럼(sideAt) 붙이고, bare면 모든 부위에서 뗀다.
   * 쓴 자리(부위 또는 [부위 확인])가 둘 이상이면 many이고, 그 줄은 수량 양측(both)을 붙이지 않는다(AC-9319.7).
   * 부위로 알아볼 차트 말(REQ-9420, design.md 14-4): 그 처방코드의 줄(받는 부위만)이 있으면 차트 줄 조각에서 엔진 부위 말의 부위에 줄 말의 부위를 더하고(빼지 않음),
   * 부위 글은 그 부위로 맞은 줄 가운데 표에서 맨 위 줄의 글(비면 부위 영어 이름)이다. 줄이 없으면 지금 셈 그대로다
   */
  function pickSites(v: Pick<MemoVisit, 'items' | 'dx'>, rule: SiteRule, qty: unknown): SitePick {
    const items = v.items || []
    const said = (re: RegExp | null) => (re ? items.filter((i) => re.test(i.raw || i.t) || re.test(i.t)) : [])
    const strong = said(rule.prefer)
    const kw = strong.length ? rule.prefer : rule.words
    const hit = strong.length ? strong : said(rule.words)
    const pool = hit.length ? hit : items
    const siteKey = (i: MemoItem) => (rule.finger && fingerOf(i) ? 'hand' : i.rg)
    const ok = (rg: string | null | undefined): rg is string => !!rg && REGION_KEYS.has(rg) && (!rule.only || rule.only.includes(rg))
    /** 이 처방코드의 부위로 알아볼 차트 말(받는 부위만, AC-9420.6·.8). 비면 아래 셈은 지금 그대로다 */
    const rows = SITE_WORDS.filter((row) => row.codes.has(upper(rule.code)) && ok(row.site))
    type Sites = { rgs: string[]; hits: number[] }
    /**
     * 글에 나온 부위 키와 맞은 줄 번호(design.md 14-4 2·3): 엔진 부위 말의 부위(regionsIn, 나온 자리. 덧씌우기 regionOf는 자리 0)에 맞은 줄의 부위(그 말이 나온 자리)를 더해
     * 자리 차례로 놓고 같은 열쇠는 처음 것만 둔다. 줄이 없으면 regionsIn 그대로다
     */
    const regionsAt = (value: string): Sites => {
      if (!rows.length) return { rgs: regionsIn(value), hits: [] }
      const found = REGION.map(([key, , re]) => ({ key, at: value.search(re) })).filter(({ at }) => at >= 0)
      const one = found.length ? null : regionOf(value)
      if (one) found.push({ key: one, at: 0 })
      const matched = rows.map((row) => ({ key: row.site, at: value.search(row.re), index: row.index })).filter(({ at }) => at >= 0)
      const keys = [...found, ...matched].sort((a, b) => a.at - b.at).map(({ key }) => key)
      return { rgs: [...new Set(keys)], hits: matched.map(({ index }) => index) }
    }
    /** 조각 하나의 부위: 손가락 말이면 손, 아니면 조각에 나온 부위 모두 → 줄에 나온 부위 모두 → 줄 부위(이웃 줄에서 물려받은 것). 맞은 줄 번호는 부위를 읽은 글의 것 */
    const partSites = (part: string, i: MemoItem): Sites => {
      if (rule.finger && FINGER_RE.some(([re]) => re.test(part))) return { rgs: ['hand'], hits: [] }
      const own = regionsAt(part)
      if (own.rgs.length) return own
      if (rule.finger && fingerOf(i)) return { rgs: ['hand'], hits: [] }
      const line = regionsAt(i.t)
      return line.rgs.length ? line : { rgs: i.rg ? [i.rg] : [], hits: [] }
    }
    /** hits = 그 조각에서 맞은 부위로 알아볼 차트 말 줄 번호(SITE_WORDS index). 진단 이름 차례·물려받은 부위·손가락은 없음 */
    type Piece = { rgs: string[]; sd: string | null; hits: number[] }
    /** 줄들을 조각으로. word가 있으면 그 말이 든 조각만(든 조각이 없으면 줄 전체). 조각 좌우가 없으면 줄 좌우 */
    const piecesOf = (lines: MemoItem[], word: RegExp | null): Piece[] =>
      lines.flatMap((i) => {
        const parts = lineParts(i.t)
        const picked = word ? parts.filter((part) => word.test(part)) : parts
        const whole = sideOf(i.t)
        return (picked.length ? picked : [i.t]).map((part) => {
          const sites = partSites(part, i)
          return { rgs: sites.rgs.filter(ok), sd: sideOf(part) || whole, hits: sites.hits }
        })
      })
    const tiers: (() => Piece[])[] = [
      () => piecesOf(hit, kw),
      () => (rule.dx ? (v.dx || []).filter((row) => rule.dx!.test(text(row.c))).map((row) => ({ rgs: [regionOf(text(row.n))].filter(ok), sd: null, hits: [] })) : []),
      () => piecesOf(items.filter((i) => i.k === 'dx' || i.k === 'proc'), null),
      () => piecesOf(items, null),
    ]
    let found: Piece[] = []
    for (const tier of tiers) if ((found = tier()).some((piece) => piece.rgs.length)) break
    const rgs = [...new Set(found.flatMap((piece) => piece.rgs))]
    if (!rgs.length) return { text: MISS_SITE, choices: [], many: false, rgs: [], parts: [] }
    const finger = rule.finger ? (pool.concat(items).map(fingerOf).find(Boolean) ?? null) : null
    const sideFor = (rg: string) => {
      const sides = new Set(found.filter((piece) => piece.rgs.includes(rg)).map((piece) => piece.sd).filter((sd): sd is string => !!sd))
      if (sides.has('양측') || (sides.has('우측') && sides.has('좌측'))) return SIDE_EN['양측']
      return sides.size === 1 ? SIDE_EN[[...sides][0]] : sideAt(pool, items, kw, rg, siteKey)
    }
    /** 부위 글을 정하는 줄(AC-9420.5): 고른 차례 조각에서 그 부위로 맞은 줄 가운데 표에서 맨 위 줄. 없으면 null */
    const rowFor = (rg: string) => {
      const hits = found.flatMap((piece) => piece.hits).filter((index) => SITE_WORDS[index].site === rg)
      return hits.length ? SITE_WORDS[Math.min(...hits)] : null
    }
    const units = rgs.map((rg) => {
      const side = sideFor(rg)
      const row = rowFor(rg)
      const name = rg === 'hand' && finger ? finger : row ? (row.text ?? RG_EN[rg]) : Object.hasOwn(RG_EN, rg) ? RG_EN[rg] : rg
      const site = [side, name].filter(Boolean).join(' ')
      return { rg, label: rule.bare ? site.replace(new RegExp(`^\\s*${SIDE_WORD}\\s*`, 'i'), '') : site, count: side === SIDE_EN['양측'] ? 2 : 1 }
    })
    const limit = siteLimit(qty)
    if (units.reduce((sum, unit) => sum + unit.count, 0) <= limit) {
      return { text: units.map((unit) => unit.label).join(', '), choices: [], many: units.length > 1, rgs, parts: units.map((unit) => ({ text: unit.label, rg: unit.rg })) }
    }
    return { text: Array<string>(limit).fill(MISS_SITE).join(', '), choices: units.map((unit) => unit.label), many: limit > 1, rgs: [], parts: [] }
  }
  /** 이번 fullText 글에서 빈칸이 난 줄의 후보. 마지막 fullText의 것은 lastSiteHoles에 남는다 */
  let siteHoles: SiteHole[] = []
  let lastSiteHoles: SiteChoice[] = []
  /** 쓴 줄에 빈칸이 났으면 그 후보를 적는다 */
  function noteHole(line: string, code: string, pick: SitePick) {
    if (line && pick.text.includes(MISS_SITE)) siteHoles.push({ code: upper(code), choices: pick.choices, line })
  }
  /** 건초내주사(KK062) 부위 규칙(design.md 9-1절 표): 관절·손·발만 부위다. 상지·경추·요추·흉곽 말만 있는 차례는 부위 없는 차례다(AC-9319.8), 손가락은 손 */
  const tsRule = (v: MemoVisit, a: RxAddition): SiteRule => ({ code: 'KK062', words: TS_RE, prefer: null, dx: /^M65/i, only: IA_REGIONS, finger: true, bare: stripsSiteSide(a.name, v.rxQty, a.code, iaSide()) })
  const tsQty = (v: MemoVisit, a: RxAddition) => a.qty ?? v.rxQty?.[upper(a.name).trim()] ?? null
  /** 건초내주사 줄 [부위 확인] 자리의 후보(AC-9308.2, siteChoices의 KK062 몫). 빈칸이 없거나 그 줄이 없으면 빈 목록 */
  function tsHoleChoices(visit: Visit | MemoVisit): string[] {
    const v = 'memos' in visit && Array.isArray(visit.memos) ? (visit as MemoVisit) : prepareVisit(visit)
    const a = TPL.ts ? (v.rxAdd || []).find((row) => upper(row.code) === 'KK062') : undefined
    return a ? pickSites(v, tsRule(v, a), tsQty(v, a)).choices : []
  }

  // ── 연골주사(원본 claim-cartilage-rules) ──────────────────────────────

  function cartilageDrugs(v: Pick<Visit, 'rx'>): RxLine[] {
    const seen = new Set<string>()
    return v.rx.filter((row) => {
      const key = upper(row.code)
      if (!key || seen.has(key) || !isCartilageDrug(row)) return false
      seen.add(key)
      return true
    })
  }
  const ownTemplate = (row: Pick<RxLine, 'code'>) => String((cm(row.code) || ({} as MemoCode)).cartilageMemo || '').trim()
  const usesOwnTemplate = (v: Pick<Visit, 'rx'>) => cartilageDrugs(v).some((row) => !!ownTemplate(row))
  function mentions(body: string, value: unknown): boolean {
    const words = String(value || '').trim().split(/\s+/).filter(Boolean)
    return !!words.length && new RegExp(`(?:^|[^A-Za-z0-9가-힣_.-])${words.map(codeEscape).join('\\s*')}(?=$|[^A-Za-z0-9가-힣_.-])`, 'i').test(body)
  }
  function matchedItems(v: Pick<MemoVisit, 'items'>, drug: RxLine, drugs: RxLine[]): MemoItem[] {
    return (v.items || []).filter((item) => {
      const body = String(item.raw || item.t || '')
      const owners = drugs.filter((row) => {
        const registered = cm(row.code) || ({} as MemoCode)
        return mentions(body, row.code) || [registered.n, row.name].filter((name) => typeof name === 'string' && name.trim().length > 1 && name.toUpperCase() !== String(row.code).toUpperCase()).some((name) => mentions(body, name))
      })
      return owners.length === 1 && String(owners[0].code).toUpperCase() === String(drug.code).toUpperCase()
    })
  }
  function hasChartCartilageLine(v: Pick<MemoVisit, 'memos'>): boolean {
    const has = (m: MemoParts): boolean => !m.rxOnly && ((m.procList || []).some((t) => /아라간/.test(t)) || (m.sub || []).some(has))
    return (v.memos || []).some(has)
  }
  function cartilageVars(v: MemoVisit, drug: RxLine | null): Record<string, string> {
    const registered = drug && (cm(drug.code) || ({} as MemoCode))
    const drugs = cartilageDrugs(v)
    const matched = drug ? matchedItems(v, drug, drugs) : []
    if (drug && drugs.length > 1 && !matched.length) {
      return { 좌우: '[좌우 확인]', 회차: '[회차 확인]', 부위: MISS_SITE, 약제: String(registered!.n || drug.name || drug.code), 코드: upper(drug.code) }
    }
    const relevant = matched.length ? matched : (v.items || []).filter((i) => cartilageNamed(i.raw || i.t || ''))
    const rounds = [...new Set(relevant.flatMap((i) => [...String(i.raw || i.t).matchAll(/(\d+)\s*(?:회차|차)/g)].map((m) => m[1])))]
    const site = siteOf(matched.length ? { ...v, items: matched, ...(drugs.length > 1 ? { memos: [] } : {}) } : v, matched.length ? null : CARTILAGE_SITE_WORD, null, false)
    const sides = [...new Set(site.match(/\b(?:Rt|Lt|Both)\b/g) || [])]
    const evidence = [...new Set((matched.length ? matched : relevant).map((i) => sideOf(i.raw || i.t || '')).filter(Boolean))]
    const side = sides.length === 1 && evidence.length < 2 ? ({ Rt: '우측', Lt: '좌측', Both: '양측' } as Record<string, string>)[sides[0]] : '[좌우 확인]'
    return {
      좌우: side,
      회차: rounds.length === 1 ? rounds[0] : '[회차 확인]',
      부위: site.replace(/\b(?:Rt|Lt|Both)\s*/g, '').trim() || MISS_SITE,
      약제: drug ? String(registered!.n || drug.name || drug.code) : knownCartilageName(),
      코드: drug ? upper(drug.code) : '',
    }
  }
  /** 그날 처방한 연골주사 약이 없을 때의 약 이름(AC-6609.2): 그 병원 연골주사 약 이름의 첫째 → '연골주사약' */
  const knownCartilageName = () => cartilageNames[0] ?? CARTILAGE_UNKNOWN
  /**
   * 차트 글로 만든 연골주사 줄의 {약제}. 그날 연골주사 약을 처방했으면 비운다: 그 약은 약 규칙(시술별 약)이 놓고, 이 자리에 원본이 넣던 일반 약은 일반 IA 줄에만 놓인다(AC-3001.3, 골든 cartilage-words).
   * 처방한 연골주사 약이 없는 날만 약 이름 자리를 채운다(AC-6609.2)
   */
  const chartCartilageDrug = (v: Pick<Visit, 'rx'>) => (cartilageDrugs(v).length ? '' : knownCartilageName())
  function cartilageLine(v: MemoVisit, raw: boolean): string[] {
    const drugs = cartilageDrugs(v)
    const custom = drugs.some((row) => !!ownTemplate(row))
    if (!custom && hasChartCartilageLine(v)) return []
    const out: string[] = []
    const seen = new Set<string>()
    for (const drug of drugs.length ? drugs : [null]) {
      // 아직 안 정한 약이면 줄 대신 [약 확인]을 남긴다(AC-014.9·AC-014.10). raw는 원본 그대로 줄이 있는지만 볼 때다
      if (!raw && drug && !cartilageWritten(v, drug)) continue
      let template = (drug && ownTemplate(drug)) || String(TPL.ara || '')
      if (!template.trim()) continue
      const vars = cartilageVars(v, drug)
      // 빼기인 약은 틀에 {약제}가 있어도 이름을 쓰지 않는다(AC-014.9). raw에서는 약 계획을 읽지 않는다: 분석 중에 읽으면 메모가 없는 계획이 캐시에 남는다
      if (!raw && drug && drugPlan(v).decisions.get(String(cm(drug.code)?.n))?.use === 'exclude') vars['약제'] = ''
      // 부위 빈칸은 틀을 고르기 전에 지난 메모로 채운다(REQ-9410): 무릎이면 기본 틀 그대로(슬관절 강내)다. 좌우·회차는 cartilageText가 채운다
      const prev = raw ? null : prevOf()
      const siteFill = prev?.site && vars['부위'] === MISS_SITE ? prev.site : null
      if (siteFill) vars['부위'] = siteFill
      if (template === DEFAULT_ARA && !/\bknee\b/i.test(vars['부위'])) template = template.replace('슬관절 강내', '{부위} 관절강내')
      const ia = v.rx.find((row) => (procedureBase(row.code) || upper(row.code)) === 'KK090')
      const { line, fields } = cartilageRender(() => (ia ? renderQuantityProcedure(cm(ia.code)?.n || 'IA', template, vars, v.rxQty, fill, ia.code) : fill(template, vars)), siteFill ? ['부위'] : [])
      const key = lineKey(line)
      if (line && !seen.has(key)) {
        seen.add(key)
        out.push(markOf() + line)
        if (prev && fields.length) lineFills.set(markOf() + line, { date: prev.date, fields })
      }
    }
    return out
  }
  function withoutLegacyCartilage(m: MemoParts): MemoParts {
    return {
      ...m,
      procList: (m.procList || []).flatMap((line) => (/아라간/.test(line) ? String(line).split(/[,，]/).filter((part) => !/아라간/.test(part)) : [line])),
      ...(m.sub ? { sub: m.sub.map(withoutLegacyCartilage) } : {}),
    }
  }

  // ── 줄 만들기 ──────────────────────────────────────────

  /**
   * fullText가 어느 줄이 시술 줄이고(procOut) 어느 코드의 줄인지(lineTags, 줄 꼬리표, memo-settings design.md 2절) 알게 적어 둔다.
   * 끝맺음 뒤·따로 한 줄 약의 자리와 [코드 확인]은 시술 줄을, 주인 약의 자리(REQ-3002)는 시술 줄의 꼬리표를, 줄 순서(REQ-3005)는 모든 줄의 꼬리표를 본다.
   * 코드별 메모 줄(시술 아닌 코드)은 꼬리표만 있다. 연골주사 줄은 따로 적는다(연골주사약만 그 줄에 놓인다)
   */
  let procOut = new Set<string>()
  /** 이번 글에서 코드 문구를 시술 줄 틀로 쓴 코드(memo-code-text) */
  let memoFramed = new Set<string>()
  let lineTags = new Map<string, Set<string>>()
  let cartilageOut = new Set<string>()
  /**
   * 줄 정보(claim-memo-tune design.md 3-3·3-4): lineTags처럼 줄 글로 찾는다. lineSites = 그 줄의 부위 키(적지 않은 줄은 줄 글의 부위),
   * lineFills = 지난 메모로 채운 연골주사 줄의 지난 메모 날짜와 채운 칸
   */
  let lineSites = new Map<string, string[]>()
  let lineFills = new Map<string, { date: string; fields: PrevField[] }>()
  function siteLine(line: string, rgs: readonly string[]) {
    if (line && !lineSites.has(line)) lineSites.set(line, [...rgs])
  }
  function tagLine(line: string, codes: Iterable<string>): string {
    const tags = lineTags.get(line) ?? new Set<string>()
    for (const code of codes) if (code) tags.add(code)
    lineTags.set(line, tags)
    return line
  }
  function procLine(line: string, codes: Iterable<string>, cartilage = false): string {
    procOut.add(line)
    if (cartilage) cartilageOut.add(line)
    return tagLine(line, codes)
  }
  /** 처방 코드 하나의 꼬리표: 그 코드, 표준 코드(procKeys 모양), 기본 코드 */
  function codeTags(code: unknown): string[] {
    const row = cm(code)
    return [...new Set([upper(code), upper(row?.standardCode || code), procedureBase(code)].filter(Boolean))]
  }
  /** 시술 글에 이름이 든 처방 시술의 꼬리표(procedureCodeVars와 같은 처방 모음에서 찾는다) */
  function lineCodes(p: unknown, qmap: QuantityMap | null | undefined): string[] {
    const up = upper(p)
    return procPool(qmap)
      .filter((code) => {
        const row = hasCode(code) ? CODEMAP[code] : null
        return !!row && row.k === 'proc' && (procNamed(row.n, up) || procNamed(row.templateKey, up))
      })
      .flatMap(codeTags)
  }
  const IA_TAGS = ['KK090']

  function splitProcs(t: string): { c: string; sd: string | null }[] | null {
    const raw = String(t || '').trim().split(/[\s,，]+/).filter(Boolean)
    if (raw.length < 2) return null
    if (!raw.every((x) => PCODE.test(x) || SIDE_TOK.test(x))) return null
    if (!raw.some((x) => PCODE.test(x))) return null
    const units: { c: string; sd: string | null }[] = []
    let pend: string | null = null
    raw.forEach((tk) => {
      if (SIDE_TOK.test(tk)) {
        if (units.length && !units[units.length - 1].sd) units[units.length - 1].sd = tk
        else pend = tk
        return
      }
      units.push({ c: tk, sd: pend })
      pend = null
    })
    if (units.length < 1) return null
    if (units.length === 1 && !units[0].sd) return null
    const given = units.map((u) => u.sd).filter(Boolean)
    if (given.length === 1 && TPL.sideSpread !== 'adjacent') units.forEach((u) => (u.sd = u.sd || given[0]))
    return units
  }

  /** cartilage: 차트의 아라간 글로 만든 연골주사 줄. cartilageDrug: 그 줄의 {약제}(chartCartilageDrug). fill: 그 줄에서 지난 메모로 채운 칸(claim-memo-tune REQ-9410) */
  type ProcText = { t: string; cartilage: boolean; fill?: PrevField[] }
  function procLines(list: string[] | undefined, qmap: QuantityMap | null | undefined, icSide: string | undefined, regionName: string, cartilageDrug = ''): ProcText[] {
    const out: ProcText[] = []
    const push = (t: string, cartilage = false) => out.push({ t, cartilage })
    ;(list || []).forEach((t) => {
      if (/아라간/.test(t) && /[,，]/.test(t)) {
        const ps = t.split(/[,，]/).map((x) => x.trim()).filter(Boolean)
        const ara = ps.filter((x) => /아라간/.test(x))
        const rest = ps.filter((x) => !/아라간/.test(x))
        if (ara.length && rest.length) {
          out.push(...procLines([ara.join(' ')], qmap, icSide, regionName, cartilageDrug))
          rest.forEach((r) => out.push(...procLines([r], qmap, icSide, regionName, cartilageDrug)))
          return
        }
      }
      if (/아라간/.test(t)) {
        const sd = /양|both/i.test(t) ? '양측' : /\bRt\b/i.test(t) ? '우측' : /\bLt\b/i.test(t) ? '좌측' : ''
        const cha = (t.match(/(\d+)\s*차/) || [])[1]
        // {약제}에 일반 약을 넣지 않는다: 원본은 이 자리에 연골주사 날 afterProc 약(연골주사약은 빠짐)을 넣었는데, 그 일반 약은 이제 일반 IA 줄에만 놓이거나
        // [약 확인]으로 남는다(AC-3001.3). 일반 약이 없는 날은 원본과 같다(골든 cartilage-words). 연골주사 약을 처방하지 않은 날만 약 이름 자리를 채운다(AC-6609.2)
        const { line, fields } = cartilageRender(() => renderQuantityProcedure('IA', TPL.ara, { 좌우: sd, 회차: cha || '', 부위: regionName || MISS_SITE, 약제: cartilageDrug }, qmap))
        out.push({ t: line, cartilage: true, ...(fields.length ? { fill: fields } : {}) })
        return
      }
      const units = splitProcs(t)
      if (units) {
        const parts = units.map((u) => sideFix(`${u.c}${u.sd ? ` ${u.sd}` : ''}`.trim(), qmap)).filter(Boolean)
        if (TPL.splitEach) parts.forEach((x) => push(x))
        else push(parts.join(' '))
        return
      }
      push(sideFix(t, qmap))
    })
    return out.filter((x) => x.t).map((x) => ({ ...x, t: applyRename(icnbFix(x.t, icSide)) })).filter((x) => x.t)
  }

  /**
   * 같은 틀 시술은 한 문장으로(memo-periph AC-16302.1·2): TPL.joinSameFrame이 참이면 바로 이어진 시술 줄(연골주사 · 지난 칸 채움 아님)의 틀 글이 같고
   * 그 틀에 {시술}과 빈칸 · 문장 부호 말고 글이 있을 때 시술 글을 ', '로 잇는다. parts는 이은 앞 시술 글들(틀 고르기 · 꼬리표에 쓴다). 꺼져 있으면 그대로다
   */
  function joinSameFrame(lines: ProcText[], rg: string | null | undefined, qmap: QuantityMap | null | undefined): (ProcText & { parts?: string[] })[] {
    if (TPL.joinSameFrame !== true) return lines
    const out: (ProcText & { parts?: string[] })[] = []
    const frames: (string | undefined)[] = []
    for (const line of lines) {
      const frame = line.cartilage || line.fill?.length ? undefined : tplForProc(line.t, rg, qmap)
      const usable = frame !== undefined && joinableFrame(frame) ? frame : undefined
      const last = out[out.length - 1]
      if (usable !== undefined && last && frames[frames.length - 1] === usable) {
        last.parts = [...(last.parts ?? [last.t]), line.t]
        last.t = last.parts.join(', ')
        continue
      }
      out.push({ ...line })
      frames.push(usable)
    }
    return out
  }
  /** 묶을 수 있는 틀: {시술}이 있고, 시술마다 값이 다른 칸이 없고, 켠 고정 멘트를 글로 바꾸면 {시술} 말고 글이 남는다(memo-periph AC-16302.2) */
  function joinableFrame(frame: string): boolean {
    if (!/\{시술\}/.test(frame) || /\{(?:영문방향|한글방향|좌우|레벨|코드|처방명|표기|투여량|회차)\}/.test(frame)) return false
    let rest = frame
    for (const phrase of fixedPhrases()) rest = rest.split(`{${phrase.token}}`).join(phrase.on ? phrase.text : '')
    return rest.replace(/\{[^}]*\}/g, '').replace(/[\s,.·()]/g, '') !== ''
  }

  /** 다 그린 시술 줄 가운데 바로 이어진 같은 틀 줄을 앞뒤 같은 낱말은 한 번만 써서 한 문장으로(memo-code-text REQ-16405) */
  function joinDrawn<T extends { line: string; codes: string[]; cartilage?: boolean; filled?: PrevField[]; frame: string }>(rows: T[]): T[] {
    if (TPL.joinSameFrame !== true) return rows
    const out: T[] = []
    let group: T[] = []
    const flush = () => {
      out.push(...mergeDrawn(group))
      group = []
    }
    for (const row of rows) {
      // 줄마다 값이 다른 칸이 든 틀만(그 밖의 틀은 joinSameFrame이 그리기 전에 묶는다)
      const can = !row.cartilage && !row.filled?.length && row.line.trim() !== '' && /\{(?:영문방향|한글방향|좌우|레벨|코드|처방명|표기|투여량|회차)\}/.test(row.frame)
      if (can && group.length && group[0].frame === row.frame) {
        group.push(row)
        continue
      }
      flush()
      if (can) group = [row]
      else out.push(row)
    }
    flush()
    return out
  }
  function mergeDrawn<T extends { line: string; codes: string[]; frame: string }>(rows: T[]): T[] {
    if (rows.length < 2) return rows
    // 한 번만 쓰는 앞뒤 낱말은 틀의 고정 글(켠 고정 멘트 포함)까지만: 칸에서 온 같은 글({부위}의 L 등)은 줄마다 남긴다
    let literal = rows[0].frame
    for (const phrase of fixedPhrases()) if (phrase && phrase.token) literal = literal.split(`{${phrase.token}}`).join(phrase.on === false ? '' : String(phrase.text || ''))
    const countWords = (part: string) => part.trim().split(/\s+/).filter(Boolean).length
    const first = literal.indexOf('{')
    const last = literal.lastIndexOf('}')
    const headMax = first < 0 ? Infinity : countWords(literal.slice(0, first))
    const tailMax = last < 0 ? Infinity : countWords(literal.slice(last + 1))
    const words = rows.map((row) => row.line.trim().split(/\s+/))
    const shortest = Math.min(...words.map((w) => w.length))
    let head = 0
    while (head < Math.min(shortest - 1, headMax) && words.every((w) => w[head] === words[0][head])) head++
    let tail = 0
    while (tail < Math.min(shortest - head - 1, tailMax) && words.every((w) => w[w.length - 1 - tail] === words[0][words[0].length - 1 - tail])) tail++
    if (!head && !tail) return rows
    const middles = [...new Set(words.map((w) => w.slice(head, w.length - tail).join(' ')))]
    const line = [...words[0].slice(0, head), middles.join(', '), ...words[0].slice(words[0].length - tail)].join(' ')
    return [{ ...rows[0], line, codes: [...new Set(rows.flatMap((row) => row.codes))] }]
  }

  /** 원본 compose(규칙 단계 CL은 늘 0이다: 상세 모드는 옮기지 않는다) */
  function compose(m: MemoParts, cartilageDrug = ''): string {
    if (m.rxOnly) return ''
    if (m.sub) return [compose(m.sub[0], cartilageDrug), compose(m.sub[1], cartilageDrug)].join('\n')
    const isCerv = m.rg === 'cervical'
    const vars: Record<string, unknown> = {
      좌우: isCerv ? '' : m.side || '',
      부위: siteName(m.rg, m.ko),
      시술: applyRename(m.procTxt || ''),
      KLG: m.klTxt || '',
      검사: '',
      기간: '',
      진단: '',
      영상: '',
    }
    const joined = joinSameFrame(procLines(m.procList, m.rxQty, m.icnbSide, m.ko, cartilageDrug), m.rg, m.rxQty)
    // 한 문장으로 묶인 줄의 뒤 코드도 코드 문구를 틀로 쓴 것으로 적는다(따로 줄을 또 내지 않게)
    joined.forEach(({ parts }) => parts?.slice(1).forEach((part) => codeMemoVars(part, m.rxQty)))
    const mains = joinDrawn(
      joined.map(({ t: p, cartilage, fill: filled, parts }) => {
        const frame = tplForProc(parts ? parts[0] : p, m.rg, m.rxQty)
        return {
          line: renderQuantityProcedure(p, frame, { ...vars, ...codeMemoVars(parts ? parts[0] : p, m.rxQty), 시술: p }, m.rxQty),
          codes: cartilage ? IA_TAGS : parts ? [...new Set(parts.flatMap((part) => lineCodes(part, m.rxQty)))] : lineCodes(p, m.rxQty),
          cartilage,
          filled,
          frame: text(frame),
        }
      }),
    )
    const cpbSide = m.cpbTxt ? (m.cpbTxt.match(/\b(both|Rt|Lt)\b/i) || [])[1] : null
    const cpbKo = ({ both: '양측', rt: '우측', lt: '좌측' } as Record<string, string>)[String(cpbSide).toLowerCase()] || m.side || ''
    const cpbLine = m.cpbTxt ? renderQuantityProcedure(m.cpbTxt, TPL.cpb, { ...vars, 좌우: cpbKo, 시술: applyRename(sideFix(m.cpbTxt, m.rxQty)) }, m.rxQty) : null
    const snbLine = m.snbSide ? renderQuantityProcedure(m.snbSeg || 'SNB', TPL.snb, { ...vars, 좌우: m.snbSide, 시술: applyRename(m.snbSeg || 'SNB both') }, m.rxQty) : null
    const klgLine = m.rg === 'knee' && m.araV && TPL.klg && (m.kl1 || m.kl2) ? fill(TPL.klg, { KL1: m.kl1 || '', KL2: m.kl2 || '' }) : null
    const lines = [
      ...mains,
      { line: cpbLine, codes: lineCodes(m.cpbTxt, m.rxQty), cartilage: false },
      { line: snbLine, codes: lineCodes(m.snbSeg || 'SNB', m.rxQty), cartilage: false },
    ]
      .filter((x): x is { line: string; codes: string[]; cartilage: boolean; filled?: PrevField[] } => !!x.line)
      .map((x) => {
        const line = procLine(markOf() + x.line, x.codes, x.cartilage)
        const prev = prevOf()
        if (prev && x.filled?.length) lineFills.set(line, { date: prev.date, fields: x.filled })
        return line
      })
    if (klgLine) lines.push(markOf() + klgLine)
    return lines.join('\n')
  }

  function memoText(v: MemoVisit, m: MemoParts): string {
    return compose(iaKind(v) === 'ara' && usesOwnTemplate(v) ? withoutLegacyCartilage(m) : m, chartCartilageDrug(v))
  }
  /** fullText의 부위 메모: 원본 memoText + 연골주사약을 아직 안 정한 날은 차트의 연골주사 줄도 뺀다(AC-014.9·AC-014.10) */
  function memoTextForFull(v: MemoVisit, m: MemoParts): string {
    return compose(iaKind(v) === 'ara' && (usesOwnTemplate(v) || cartilageHeld(v)) ? withoutLegacyCartilage(m) : m, chartCartilageDrug(v))
  }

  /** 이번 글에서 자리에 넣은 약. 놓을 줄이 없던 약은 [약 확인]으로 돌린다(AC-3001.3) */
  let placedDrugs = new Set<DrugItem>()

  /** IA·건초내주사 줄 {부위}에 차트 좌우를 쓰는가(AC-3003.1) */
  const iaSide = () => phrases.memoRules?.iaSide === true
  /** 관절강 주사(KK090) 부위 규칙(design.md 9-1절 표): (1) IA 말 줄 — 'injection'만 든 줄(다른 시술 줄일 수 있다)보다 IA·관절강 말 줄을 먼저 본다, 진단 차례 없음, IA 관절만 */
  const iaRule = (name: string, qmap: QuantityMap | null | undefined, code: string, siteSide: boolean): SiteRule => ({ code: 'KK090', words: IA_WORD, prefer: IA_LINE_WORD, dx: null, only: IA_REGIONS, finger: false, bare: stripsSiteSide(name, qmap, code, siteSide) })
  /** IA·건초내주사 줄 {약제}의 약: 주인 없는 약 + 그 시술이 주인인 약(REQ-3002) */
  const slotDrugs = (plan: DrugPlan, owner: string) => [...free(plan.afterProc), ...ownedBy(plan.afterProc, owner)]
  /** 그 줄을 썼고 틀에 {약제}가 있으면 그 약은 놓였다. 아니면 [약 확인]으로 돌아간다 */
  function placeSlot(line: string, tpl: string, items: DrugItem[]) {
    if (line && tpl.includes('{약제}')) items.forEach((item) => placedDrugs.add(item))
  }

  /**
   * 연골주사 날의 일반 IA 줄(AC-3001.2): IA 줄에 놓을 일반 약이 있으면 아라간이 아닌 IA 차트 줄의 부위로 iaEtc 줄을 하나 더 쓴다.
   * KK090 수량은 연골주사와 나눠 쓰므로 양측 근거로 보지 않는다(수량 1로 본다). 그런 줄이 없으면 약은 fullTextBody가 [약 확인]으로 돌린다(AC-3001.3)
   */
  function araEtcLine(v: MemoVisit): string[] {
    const tpl = TPL.iaEtc
    const plan = drugPlan(v)
    if (!tpl || !iaBound(plan).length || kneeSetSkips(v, false)) return []
    const chart = (v.items || []).filter((i) => i.k === 'proc' && IA_LINE_WORD.test(i.raw || i.t) && !cartilageNamed(i.raw || i.t))
    if (!chart.length) return []
    const ia = v.rx.find((x) => upper(x.code) === 'KK090')!
    const name = cm(ia.code)?.n || 'IA'
    const one = Object.create(null) as QuantityMap
    addQuantity(one, name, 1, ia.code)
    // 부위 수도 수량 1로 센다(REQ-9319). 차트 줄은 아라간이 아닌 IA 줄만 본다
    const site = pickSites({ items: chart, dx: v.dx }, iaRule(name, one, ia.code, iaSide()), 1)
    const slot = slotDrugs(plan, 'KK090')
    const drugs = [...new Set(slot.map((item) => item.name))]
    const line = renderQuantityProcedure(name, tpl, { 좌우: '', 약제: drugs.length ? `(${drugs.join(', ')})` : '', 투여량: '', 부위: site.text }, one, fill, ia.code, iaSide(), site.many)
    placeSlot(line, tpl, slot)
    noteHole(line, ia.code, site)
    if (line) siteLine(markOf() + line, site.rgs)
    return line ? [markOf() + line] : []
  }

  function iaLinesOf(v: MemoVisit, raw: boolean): string[] {
    const k = iaKind(v)
    // raw는 원본 그대로 줄이 있는지만 볼 때라 약 계획을 읽지 않는다
    if (k === 'ara') return [...cartilageLine(v, raw), ...(raw ? [] : araEtcLine(v))]
    if (!k) return []
    const tpl = TPL.iaEtc
    if (!tpl) return []
    if (kneeSetSkips(v, raw)) return []
    const ia = v.rx.find((x) => upper(x.code) === 'KK090')!
    const slot = raw ? [] : slotDrugs(drugPlan(v), 'KK090')
    const drugs = [...new Set(slot.map((item) => item.name))]
    const name = cm(ia.code)?.n || 'IA'
    const site = pickSites(v, iaRule(name, v.rxQty, ia.code, !raw && iaSide()), ia.qty ?? v.rxQty?.[upper(name).trim()] ?? null)
    const qty = ia.qty ?? 0
    // 부위가 둘 이상이면 수량은 부위 수라 양측 근거가 아니다(AC-9319.7)
    const iaVars = { 좌우: qty >= 2 && !site.many ? ' - both' : '', 약제: drugs.length ? `(${drugs.join(', ')})` : '', 투여량: ia.qty || '', 부위: site.text }
    const line = renderQuantityProcedure(name, tpl, iaVars, v.rxQty, fill, ia.code, !raw && iaSide(), site.many)
    placeSlot(line, tpl, slot)
    if (!raw) noteHole(line, ia.code, site)
    if (!raw && line) siteLine(markOf() + line, site.rgs)
    return line ? [markOf() + line] : []
  }
  /** fullText의 IA 줄: 꼬리표 KK090, 연골주사 줄은 따로 적는다 */
  function iaLines(v: MemoVisit): string[] {
    if (iaKind(v) !== 'ara') return iaLinesOf(v, false).map((line) => procLine(line, IA_TAGS))
    return [...cartilageLine(v, false).map((line) => procLine(line, IA_TAGS, true)), ...araEtcLine(v).map((line) => procLine(line, IA_TAGS))]
  }

  function noteLines(v: MemoVisit): string[] {
    const araVisit = iaKind(v) === 'ara'
    const seen = new Set<string>()
    const out: string[] = []
    v.rx.forEach(({ code, qty }) => {
      const o = cm(code)
      if (!o || !o.memo || o.k === 'skip') return
      const C = upper(code)
      if (araVisit && C === 'KK090') return
      if (o.k === 'proc' && (v.rxAdd || []).some((a) => upper(a.code) === C)) return
      // 시술 줄이 이 코드 문구를 틀로 썼으면 따로 줄을 내지 않는다(memo-code-text AC-16401.2)
      if (o.k === 'proc' && memoFramed.has(C)) return
      const needSite = /\{부위\}/.test(o.memo)
      const needFx = /\{골절\}/.test(o.memo)
      const site = needSite ? pickSites(v, { code: C, words: C === 'C8140010' ? ASPIRATION_WORD : null, prefer: null, dx: null, only: null, finger: false, bare: o.k === 'proc' && stripsSiteSide(o.n, v.rxQty, code, false) }, qty) : null
      // 부위(또는 빈칸)가 둘 이상인 줄이면 수량은 부위 수라 양측 근거가 아니다: 수량 both를 붙이지 않는다(AC-9319.3·AC-9319.7)
      const manySites = !!site?.many
      const noteVars = { 좌우: qty === 1.5 && !manySites ? 'both' : '', 투여량: qty || '', 코드: C, 표기: o.n || '', 부위: site ? site.text : '', 골절: needFx ? fxOf(v.items || []) : '', ...(o.k === 'proc' ? { 시술: o.n || '' } : {}) }
      const line = o.k === 'proc' ? renderQuantityProcedure(o.n, o.memo, noteVars, v.rxQty, fill, code, false, manySites) : fill(o.memo, noteVars)
      if (!line || seen.has(line)) return
      if (araVisit && /\bIA\b/i.test(line)) return
      seen.add(line)
      if (site) noteHole(line, C, site)
      if (site) siteLine(markOf() + line, site.rgs)
      out.push(o.k === 'proc' ? procLine(markOf() + line, codeTags(code)) : tagLine(markOf() + line, codeTags(code)))
    })
    return out
  }

  function rxLines(v: MemoVisit): string[] {
    if (!v.rxAdd || !v.rxAdd.length) return []
    const RGKO = Object.fromEntries(REGION.map(([k, ko]) => [k, ko]))
    const icS = icnbSideOf(v)
    const hasIaLine = !!iaKind(v)
    const empty = { 좌우: '', 부위: '', KLG: '', 검사: '', 기간: '', 진단: '', 영상: '' }
    return v.rxAdd
      .filter((a: RxAddition) => !((a.name === 'IA' || upper(a.code) === 'KK090') && hasIaLine))
      .flatMap((a) => {
        const tags = codeTags(a.code)
        if (upper(a.code) === 'KK062' && TPL.ts) {
          const tsTpl = TPL.ts
          const site = pickSites(v, tsRule(v, a), tsQty(v, a))
          const slot = slotDrugs(drugPlan(v), 'KK062')
          // 건초내주사 부위마다 한 줄(claim-memo-tune REQ-9420, design.md 14-4): 켬이고 쓴 부위가 둘 이상이면 부위마다 한 줄(차트 차례).
          // 줄마다 부위 글의 좌우가 방향 자리로 가고(AC-9401.2) 약 자리가 있으며, 부위가 여럿인 줄처럼(manySites) 수량 both를 붙이지 않는다. 빈칸이 없어 noteHole은 부르지 않는다
          if (TPL.tsEach === true && site.parts.length > 1) {
            return site.parts.map((part) => {
              const each = renderQuantityProcedure(a.name, tsTpl, { 부위: part.text, 좌우: '', 약제: formatDrugs(slot) }, v.rxQty, fill, a.code, iaSide(), true)
              placeSlot(each, tsTpl, slot)
              siteLine(markOf() + each, [part.rg])
              return procLine(markOf() + each, tags)
            })
          }
          const line = renderQuantityProcedure(a.name, TPL.ts, { 부위: site.text, 좌우: '', 약제: formatDrugs(slot) }, v.rxQty, fill, a.code, iaSide(), site.many)
          placeSlot(line, TPL.ts, slot)
          noteHole(line, a.code, site)
          siteLine(markOf() + line, site.rgs)
          return procLine(markOf() + line, tags)
        }
        const txt = applyRename(icnbFix(sideFix(a.name, v.rxQty), icS))
        if (a.name === 'SNB') return procLine(markOf() + renderQuantityProcedure(txt, tplForProc(txt, null, v.rxQty), { ...empty, ...codeMemoVars(txt, v.rxQty), 시술: txt }, v.rxQty), tags)
        const ko = a.rg ? siteName(a.rg, RGKO[a.rg]) : ''
        return procLine(markOf() + renderQuantityProcedure(txt, tplForProc(txt, a.rg, v.rxQty), { ...empty, ...codeMemoVars(txt, v.rxQty), 부위: ko, 시술: txt }, v.rxQty), tags)
      })
  }

  // 2부위 규칙: 기준코드가 처방되고 그 밖의 시술이 함께 있으면 2부위다
  function twoSiteRules() {
    return text(TPL.twoSiteRules ?? DEFAULT_TWO_SITE_RULES)
      .split('\n')
      .map((line) => line.split('='))
      .map(([code, also = '']) => ({ code: code.trim().toUpperCase(), also: also.toUpperCase().split(/[\s,]+/).filter(Boolean) }))
      .filter((rule) => rule.code)
  }
  function twoSites(v: Pick<Visit, 'rx'>): boolean {
    const codes = new Set(v.rx.filter((row) => row.benefit !== false).map((row) => procedureBase(row.code)).filter(Boolean))
    return twoSiteRules().some((rule) => codes.has(rule.code) && [...codes].some((code) => code !== rule.code && !rule.also.includes(code)))
  }
  function patientLines(v: MemoVisit): string[] {
    const twoSiteReason = text(TPL.ia2).trim()
    const intervalReason = text(TPL.itv).trim()
    const two = twoSiteReason && twoSites(v) ? fill(twoSiteReason, {}) : ''
    const gap = intervalReason && v.shortItv ? fill(intervalReason, {}) : ''
    return (TPL.reasonPriority === 'both' ? [two, gap] : TPL.reasonPriority === 'interval' ? [gap || two] : [two || gap]).filter(Boolean)
  }

  const lineKey = (s: unknown) =>
    String(s || '').replace(/^\s*◈\s*/, '').replace(new RegExp(`^\\s*${reEsc(markOf().trim())}\\s*`), '').replace(/\s+/g, '').replace(/[.。]+$/, '').toLowerCase()

  function repeatLevels(list: string): string {
    const head = list.match(/^([CTL])[ \t]*/i)
    if (!head) return list
    return list
      .slice(head[0].length)
      .split(/[ \t]*,[ \t]*/)
      .map((level) => (/^[CTLS]/i.test(level) ? level.toUpperCase() : head[1].toUpperCase() + level))
      .join(', ')
  }
  function formatLevels(value: unknown): string {
    if (TPL.levelSep !== 'dash' && TPL.levelSep !== 'repeat') return text(value)
    const names = procedureNames(true)
    if (!names.length) return text(value)
    return text(value)
      .split('\n')
      .map((line) =>
        names.some((name) => compiled(`(^|[^A-Z0-9가-힣])${codeEscape(name)}(?![A-Z0-9가-힣])`, 'i').test(line))
          ? line.replace(/(?:[CTLS][ \t]*)?\d+(?:[ \t]*,[ \t]*(?:[CTLS][ \t]*)?\d+)+/gi, (list) => (TPL.levelSep === 'repeat' ? repeatLevels(list) : list.replace(/[ \t]*,[ \t]*/g, '-')))
          : line,
      )
      .join('\n')
  }
  /**
   * 레벨 글자 붙여 쓰기(claim-memo-tune REQ-9402, design.md 3-2): TPL.levelTight가 참일 때만 부른다. 레벨 시술 이름이 든 줄(formatLevels와 같은 시험)에서
   * 척추 글자 뒤 빈칸을 뗀다(`MBB L 4,5,6` → `MBB L4,5,6`). 레벨 사이 글자는 건드리지 않는다. 줄 수는 바뀌지 않는다
   */
  function tightLevels(value: string): string {
    const names = procedureNames(true)
    if (!names.length) return value
    return value
      .split('\n')
      .map((line) => (names.some((name) => compiled(`(^|[^A-Z0-9가-힣])${codeEscape(name)}(?![A-Z0-9가-힣])`, 'i').test(line)) ? line.replace(/(^|[^A-Za-z0-9])([CTL])[ \t]+(?=\d)/g, '$1$2') : line))
      .join('\n')
  }
  /** 옮긴 차트 글 자리표(차트 글에 나오지 않는 사용자 영역 글자) */
  const COPY_SLOT = '\uE000'
  /** 한 줄 문장 틀이 차트 시술 줄을 그대로 옮기나({차트시술}, memo-auto AC-10720.1) */
  const copiesChart = () => /\{차트시술\}/.test(text(TPL.sentence))
  /** 그 진료 시술 코드의 메모 이름 · 보이는 이름 · 비트 이름(2자 이상, 겹침 없이, AC-10721.1) */
  function procNamesOf(v: MemoVisit): string[] {
    const out: string[] = []
    for (const line of v.rx || []) {
      const row = entry(line.code)
      if (row?.k !== 'proc' || row.pendingReview === true) continue
      for (const value of [row.n, row.displayName, row.bitName]) {
        const name = text(value).trim()
        if (name.length >= 2 && !out.includes(name)) out.push(name)
      }
    }
    return out
  }
  /** 시술 이름 낱말(앞뒤가 영문 · 숫자 · 한글이 아님, 대소문자 무시) */
  const procWord = (name: string) => compiled(`(?<![A-Za-z0-9가-힣])${codeEscape(name)}(?![A-Za-z0-9가-힣])`)
  /** 시술 시작 말(AC-10721.1 · AC-10721.2) */
  const COPY_START = /C-?arm|Sono|신경간내|관절강내/i
  /** 이유 글의 끝말(AC-10721.2 가): 시술 앞 글에서 마지막으로 나오는 이것까지 뗀다 */
  const COPY_REASON_END = /(?:으로|로|되어|하여|해서|위해|위하여|인해)\s+/g
  /** 한 줄 모드에서 마지막 줄 말고 떼는 끝 '시행(함)' */
  const COPY_DONE_END = /\s*시행(?:함|하였음|했음|하였다)?\.?\s*$/
  /**
   * 옮길 줄 다듬기(AC-10721.2): 첫 시술 시작 자리 앞 글의 마지막 이유 끝말('으로' · '되어' 등)까지 떼고(이유 글. 약 이름 · '2차'는 남긴다),
   * 줄 끝 표시(첫 글자가 아닌 '#'부터 끝까지 · '(t)' · '(LE:P)')를 뗀다
   */
  function trimCopied(line: string, names: readonly string[]): string {
    let out = line
    const at = Math.min(...[COPY_START, ...names.map(procWord)].map((re) => {
      const index = out.search(re)
      return index < 0 ? Infinity : index
    }))
    if (Number.isFinite(at)) {
      const cut = [...out.slice(0, at).matchAll(COPY_REASON_END)].at(-1)
      if (cut && cut.index !== undefined) out = out.slice(cut.index + cut[0].length)
    }
    return out.replace(/(\S)\s*#.*$/, '$1').replace(/(?:\s*\([A-Za-z:]{1,6}\))+\s*$/, '').trim()
  }
  /**
   * 옮길 차트 글(AC-10720.1 · REQ-10721). 연골주사 날은 옮기지 않는다(AC-10721.4). 처방보다 적게 적은 날은 그대로 옮기고 묶음 배우기가 맞춘다(AC-10721.6).
   * '시행'과 시술 말(처방 시술 이름 · C-arm · Sono · 신경간내 · 관절강내)이 든 차트 줄을 차트 차례로 골라(AC-10721.1) 다듬고,
   * 한 줄 모드면 마지막 줄 말고 끝 '시행(함)'을 떼고 ', '로, 아니면 줄바꿈으로 잇는다(AC-10721.2 다). 고를 줄이 없으면 빈 글(병원 문구로 그린다)
   */
  function chartProcText(v: MemoVisit): string {
    if (rxHasAra(v)) return ''
    const names = procNamesOf(v)
    const procish = (line: string) => COPY_START.test(line) || names.some((name) => procWord(name).test(line))
    const lines = (v.items || [])
      .map((item) => text(item.raw).trim())
      .filter((line) => line && /시행/.test(line) && procish(line))
      .map((line) => trimCopied(line, names))
      .filter(Boolean)
    if (!lines.length) return ''
    // 끝맺음: 틀에 끝맺음이 있으면 떼고 틀이 붙인다(AC-10721.8). 처방에 있는데 옮긴 글에 없는 add 시술 이름은 맨 끝, 끝맺음 앞(AC-10721.9)
    const last = lines[lines.length - 1]!
    const ending = copyEnding() ? '' : (last.match(COPY_DONE_END) || [''])[0]
    const bare = lines.map((line, i) => (TPL.lineJoin === 'oneLine' || i === lines.length - 1 ? line.replace(COPY_DONE_END, '') : line))
    const extra = missingProcNames(v, lines.join('\n'))
    if (TPL.lineJoin === 'oneLine') return [...bare, ...extra].join(', ') + ending
    return [...bare.slice(0, -1), [bare[bare.length - 1]!, ...extra].join(', ')].join('\n') + ending
  }
  /** 문장 틀의 {차트시술} 뒤 끝맺음('시행'으로 시작할 때만, AC-10721.8). 없으면 빈 글 */
  function copyEnding(): string {
    const tail = text(TPL.sentence).split('{차트시술}').slice(1).join('')
    return /^\s*시행/.test(tail) ? tail.trim() : ''
  }
  /** 사전 시술 줄 add가 참인 처방 코드 가운데 이름(메모 · 보이는 · 비트 이름)이 글에 없는 것의 메모 이름(AC-10721.9) */
  function missingProcNames(v: MemoVisit, body: string): string[] {
    const out: string[] = []
    for (const row of v.rx) {
      const o = entry(row.code)
      if (!o || o.k !== 'proc' || o.add !== true || o.pendingReview === true || row.benefit === false || !text(o.n).trim()) continue
      const names = [o.n, o.displayName, o.bitName].map((name) => text(name).trim()).filter((name) => name.length >= 2)
      if (out.includes(text(o.n).trim()) || names.some((name) => compiled(`(?<![A-Za-z0-9가-힣])${codeEscape(name)}(?![A-Za-z0-9가-힣])`, 'i').test(body))) continue
      out.push(text(o.n).trim())
    }
    return out
  }

  /**
   * {차트시술} 틀의 연골주사 날 한 문장(AC-10721.4): 연골주사 줄 먼저, 나머지 시술 줄 뒤에 ', '로(줄 끝 '시행(함)'은 떼고),
   * 차트 '시행' 줄의 마지막 끝맺음을 문장 끝에, K-L 줄은 다음 줄에(그날 연골주사 약 문구에 K-L 줄이 있으면 그 줄만). 시술 줄이 없으면 빈 글
   */
  function araSentence(v: MemoVisit, body: string): string {
    const mark = text(markOf()).trim()
    const strip = (line: string) => (mark && line.startsWith(mark) ? line.slice(mark.length).trim() : line)
    const lines = body.split('\n').map((line) => strip(line.trim())).filter(Boolean)
    const isKl = (line: string) => /^K-?L\s*grade/i.test(line)
    const own = cartilageDrugs(v).flatMap((row) => ownTemplate(row).split('\n')).map((line) => line.trim()).filter(isKl)
    const kl = [...new Set(lines.filter(isKl).filter((line) => !own.length || own.includes(line)))]
    const pieces = new Set([...cartilageOut].flatMap((line) => line.split('\n')).map((line) => strip(line.trim())))
    const isCart = (line: string) => pieces.has(line) || /\d+\s*회차|\[회차 확인\]/.test(line)
    const rest = lines.filter((line) => !isKl(line))
    const items = [...rest.filter(isCart), ...rest.filter((line) => !isCart(line))]
      .map((line) => line.replace(/\s*시행(?:함|하였음|했음|하였다)?\s*[.。]?$/, '').trim())
      .filter(Boolean)
    if (!items.length) return ''
    const endings = (v.items || [])
      .map((item) => text(item.raw).replace(/\s*#.*$/, '').trim())
      .filter((line) => /시행/.test(line))
      .map((line) => (line.match(/시행(?:함|하였음|했음|하였다)?\.?$/) || [''])[0])
    const ending = copyEnding() || (endings.filter(Boolean).at(-1) ?? '')
    return [styleSides(items.join(', ') + (ending ? ` ${ending}` : '')), ...kl].join('\n')
  }

  function sentenceMemo(v: MemoVisit, body: unknown, reasons: string[]): string {
    const mark = text(markOf()).trim()
    const lines = text(body).split('\n').map((line) => line.trim()).filter(Boolean).map((line) => (mark && line.startsWith(mark) ? line.slice(mark.length).trim() : line))
    const extra = lines.filter((line) => /^K-?L\s*grade/i.test(line))
    let items = lines.filter((line) => !extra.includes(line)).map((line) => line.replace(/\s*시행(?:함|하였음)?\s*[.。]?$/, '').trim()).filter(Boolean)
    const english = (item: string) => [...new Set((item.match(/\b(?:Rt|Lt|both)\b/gi) || []).map((word) => (/^rt$/i.test(word) ? 'Rt' : /^lt$/i.test(word) ? 'Lt' : 'Both')))]
    const sides = [...new Set(items.flatMap(english))]
    let side = ''
    if (sides.length === 1 && items.every((item) => english(item).length <= 1) && !items.some((item) => /우측|좌측|양측|양쪽/.test(item))) {
      side = sides[0]
      items = items.map((item) => item.replace(/[ \t]*\b(?:Rt|Lt|both)\b/gi, '').replace(/\s{2,}/g, ' ').trim())
    }
    const names = procedureNames()
    const levelNames = procedureNames(true)
    const has = (item: string, name: string) => compiled(`(^|[^A-Z0-9가-힣])${codeEscape(name)}(?![A-Z0-9가-힣])`, 'i').test(item)
    const named = items.map((item) => names.find((name) => has(item, name)) || item)
    const levels = items.filter((item) => levelNames.some((name) => has(item, name))).map(levelOf).filter(Boolean)
    const sites = [...new Set((v.memos || []).map((memo) => siteName(memo.rg, '')).filter(Boolean))]
    const kl = (v.memos || []).map((memo) => text(memo.klTxt)).find(Boolean) || ''
    const copied = copiesChart() ? chartProcText(v) : ''
    // 옮긴 차트 글은 틀 채우기(fill)의 빈칸 다듬기를 받지 않게 자리표로 채운 뒤 넣는다(쉼표 앞 빈칸까지 그대로)
    const values = { 좌우: side, 시술목록: items.join(', '), 시술: [...new Set(named)].join(', '), 레벨: levels.join(', '), 부위: sites.join(', '), KLG: kl, 차트시술: copied ? COPY_SLOT : '' }
    const sentence = items.length || copied ? fill(text(TPL.sentence), values).split(COPY_SLOT).join(copied) : ''
    // 옮긴 차트 글에 K-L 등급이 이미 있으면 엔진의 K-L 줄은 붙이지 않는다(AC-10720.1)
    const klLines = copied && /k-?l/i.test(copied) ? [] : extra
    return [sentence, ...klLines, ...reasons].filter((line) => text(line).trim()).join(TPL.lineJoin === 'oneLine' ? ' ' : '\n')
  }
  function styleSides(t: unknown): string {
    const style = TPL.sideStyle && Object.hasOwn(SIDE_STYLES, TPL.sideStyle) ? SIDE_STYLES[TPL.sideStyle] : null
    if (!style) return t as string
    return String(t).replace(/(^|[^A-Za-z0-9가-힣])(Rt|Lt|both)\.?(?![A-Za-z0-9가-힣])/gi, (_, pre: string, word: string) => pre + style[word.toLowerCase()])
  }
  function oneLineMemo(t: unknown): string {
    const mark = markOf().trim()
    const lines = String(t).split('\n').map((x) => x.trim()).filter(Boolean)
    const sentence = (x: string) => /[.。]$/.test(x)
    const procs = lines.filter((x) => !sentence(x)).map((x) => (mark && x.startsWith(mark) ? x.slice(mark.length).trim() : x))
    return [procs.length ? (mark ? mark : '') + procs.join(', ') : '', ...lines.filter(sentence)].filter(Boolean).join(' ')
  }

  /** IA·건초내주사 시술이 주인인 afterProc 약은 그 줄 {약제}에만 놓인다(그 줄을 만들 때 넣었다) */
  const SLOT_OWNERS = new Set(['KK090', 'KK062'])

  /**
   * 끝맺음 뒤·따로 한 줄 약을 놓는다. 주인 없는 약(시술 하나인 날)은 마지막 시술 줄에, 시술 줄이 없으면 쓸 자리가 없어 쓰지 않는다.
   * 주인 약(REQ-3002)은 꼬리표가 주인 시술인 첫 줄에(연골주사약은 연골주사 줄, 그 밖의 약은 연골주사 아닌 줄): afterProc·afterEnding은 그 줄 끝, ownLine은 그 줄 바로 아래.
   * 자리는 모두 원래 줄에서 찾은 뒤 한 번에 붙인다. 원래 줄마다 [그 줄, 붙은 ◈약: 줄]을 돌려준다(줄 순서가 함께 옮긴다)
   */
  function placeDrugs(lines: string[], plan: DrugPlan): string[][] {
    const slots = new Map<number, { proc: DrugItem[]; ending: DrugItem[]; own: DrugItem[] }>()
    const put = (at: number, key: 'proc' | 'ending' | 'own', items: DrugItem[]) => {
      if (at < 0 || !items.length) return
      const slot = slots.get(at) ?? { proc: [], ending: [], own: [] }
      slot[key].push(...items)
      slots.set(at, slot)
      items.forEach((item) => placedDrugs.add(item))
    }
    let last = -1
    for (let i = lines.length - 1; i >= 0 && last < 0; i--) if (procOut.has(lines[i])) last = i
    put(last, 'ending', free(plan.afterEnding))
    put(last, 'own', free(plan.ownLine))
    const ownerLine = (item: DrugItem) => lines.findIndex((line) => procOut.has(line) && !!lineTags.get(line)?.has(item.owner!) && cartilageOut.has(line) === !!item.cartilage)
    for (const item of plan.afterProc) if (item.owner && !SLOT_OWNERS.has(item.owner) && !placedDrugs.has(item)) put(ownerLine(item), 'proc', [item])
    for (const item of plan.afterEnding) if (item.owner) put(ownerLine(item), 'ending', [item])
    for (const item of plan.ownLine) if (item.owner) put(ownerLine(item), 'own', [item])
    return lines.map((line, at) => {
      const slot = slots.get(at)
      if (!slot) return [line]
      let out = line + formatDrugs(slot.proc)
      if (slot.ending.length) out += ` ${formatDrugs(slot.ending).trim()}`
      return slot.own.length ? [out, `${markOf()}약: ${drugNames(slot.own).join(', ')}`] : [out]
    })
  }

  /** 줄 순서 번호(REQ-3005): 그 줄 꼬리표 코드 중 가장 작은 memoRules.order 번호. 없으면 null */
  function rankOf(line: string): number | null {
    const order = phrases.memoRules?.order
    if (!order) return null
    const ranks = [...(lineTags.get(line) ?? [])].filter((code) => Object.hasOwn(order, code) && Number.isInteger(order[code])).map((code) => order[code])
    return ranks.length ? Math.min(...ranks) : null
  }
  /**
   * 본문 줄 순서(REQ-3005): 번호 있는 줄이 하나라도 있으면 번호 있는 줄을 번호 작은 차례로 먼저, 나머지는 원래 차례로 둔다(안정 정렬).
   * 붙은 ◈약: 줄은 함께 옮기고, 정렬하면 빈 줄 구분은 없앤다. 번호 있는 줄이 없으면 지금 그대로다(AC-3005.1).
   * 돌려주는 것은 남길 묶음 번호의 차례다(줄 정보가 줄을 따라가려고, claim-memo-tune design.md 3-3)
   */
  function lineOrder(groups: string[][], ranks: (number | null)[]): number[] {
    const all = groups.map((_, at) => at)
    if (!ranks.some((rank) => rank !== null)) return all
    const rankAt = (at: number) => ranks[at] ?? Number.POSITIVE_INFINITY
    return all.filter((at) => groups[at][0].trim()).sort((a, b) => (rankAt(a) === rankAt(b) ? a - b : rankAt(a) - rankAt(b)))
  }

  /** 마지막 글 한 줄의 출처: 본문 줄이면 그 원래 줄(◈약: 줄은 그 시술 줄)과 묶음 첫 줄인지, 확인 표시·사유·빈 줄이면 '' */
  type LineSource = { from: string; head: boolean }
  const NO_SOURCE: LineSource = { from: '', head: false }
  /** 이번 fullTextBody 글의 줄 정보와 지난 메모로 채운 줄. 마지막 fullText의 것은 lastFacts·lastFills에 남는다 */
  let textFacts: LineFact[] = []
  let textFills: PrevFill[] = []
  let lastFacts: LineFact[] = []
  let lastFills: PrevFill[] = []
  /**
   * 줄 정보 적기(design.md 3-3): sources가 마지막 글 줄과 수가 같을 때만 줄마다 꼬리표의 그 진료 처방 코드와 부위 키를 적는다(다르면 모름 = []).
   * 지난 메모로 채운 줄(3-4)은 줄을 따라가고, 줄 차례를 모르면(한 줄·문장 모드) 그 줄 글이 든 줄을 찾는다
   */
  function noteFacts(v: MemoVisit, out: string, sources: LineSource[] | null) {
    const finals = out.split('\n')
    const codes = new Set(v.rx.map((row) => upper(row.code)))
    const aligned = !!sources && sources.length === finals.length
    textFacts = aligned
      ? finals
          .map((line, at) => {
            const from = sources[at].from
            if (!from.trim()) return { line, codes: [], regions: [] }
            return { line, codes: [...(lineTags.get(from) ?? [])].filter((code) => codes.has(code)), regions: lineSites.get(from) ?? regionsIn(from).filter((rg) => REGION_KEYS.has(rg)) }
          })
          .filter((fact) => fact.line.trim())
      : []
    if (aligned) {
      textFills = finals.flatMap((line, at) => {
        const filled = sources[at].head ? lineFills.get(sources[at].from) : undefined
        return filled ? [{ line, date: filled.date, fields: [...filled.fields] }] : []
      })
      return
    }
    const mark = markOf().trim()
    const bare = (line: string) => (mark && line.startsWith(mark) ? line.slice(mark.length) : line).trim()
    textFills = [...lineFills].flatMap(([from, filled]) => {
      const found = bare(from) ? finals.find((line) => line.includes(bare(from))) : undefined
      return found ? [{ line: found, date: filled.date, fields: [...filled.fields] }] : []
    })
  }

  const isDeleted = (code: unknown) => [text(code), upper(code), text(code).toLowerCase()].some((key) => deleted.has(key))
  /**
   * 사전에 없는 처방코드(AC-3004.1): 그날 메모에 시술 줄이 있으면 급여 처방 중 사전(CODEMAP)에도 지운 코드(CODEMAP_DEL)에도 없는 코드마다 한 번 [코드 확인: 처방 이름].
   * 이름은 줄바꿈·괄호 없이 한 줄로 쓴다(unfinished 정규식이 줄과 ]를 넘지 않는다, AC-014.12)
   */
  function codeChecks(v: MemoVisit, hasProcLine: boolean): string[] {
    if (!v.memos.length || !hasProcLine) return []
    const seen = new Set<string>()
    const out: string[] = []
    for (const row of v.rx) {
      const key = upper(row.code).trim()
      if (!key || row.benefit === false || cm(row.code) || isDeleted(row.code) || seen.has(key)) continue
      seen.add(key)
      out.push(`[코드 확인: ${text(row.name).replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim() || key}]`)
    }
    return out
  }

  /** 놓을 줄이 없던 약의 표시: 연골주사 날 넣기인 일반 약(일반 IA 줄에만 놓인다, AC-3001.3)과 주인 약(AC-3002.3) */
  function unplacedChecks(v: MemoVisit, plan: DrugPlan): string[] {
    const owned = [...plan.afterProc, ...plan.afterEnding, ...plan.ownLine].filter((item) => item.owner)
    const lost = [...(iaKind(v) === 'ara' ? free(plan.afterProc) : []), ...owned].filter((item) => !placedDrugs.has(item))
    return [...new Set(lost.map((item) => drugCheck(item.drug)))].filter((mark) => !plan.checks.includes(mark))
  }

  function fullTextBody(v: MemoVisit): string {
    procOut = new Set()
    memoFramed = new Set()
    lineTags = new Map()
    cartilageOut = new Set()
    placedDrugs = new Set()
    siteHoles = []
    lineSites = new Map()
    lineFills = new Map()
    textFacts = []
    textFills = []
    const seen = new Set<string>()
    const slot = drugTxt(v)
    const uniq = (line: string) => {
      // 약 자리를 잡아 다시 쓸 때 첫 줄에만 약이 붙으므로 약 글을 빼고 견준다
      const k = lineKey(slot ? line.replace(slot, '') : line)
      if (!k) return true
      if (seen.has(k)) return false
      seen.add(k)
      return true
    }
    const filled = (x: string) => !!x && !!x.trim()
    const regionBlock = v.memos.map((m) => blockText(v, m)).filter(filled).map((b) => b.split('\n').filter(uniq).join('\n')).filter((x) => x.trim()).join('\n\n')
    const rxB = rxLines(v).filter(filled).filter(uniq).join('\n')
    const iaB = iaLines(v).filter(filled).filter(uniq).join('\n')
    const noteB = noteLines(v).filter(filled).filter(uniq).join('\n')
    const procB = [regionBlock, rxB, noteB].filter(filled).join('\n')
    const plan = drugPlan(v)
    const lines = [procB, iaB].filter(filled).join('\n\n').split('\n')
    const ranks = lines.map(rankOf)
    const groups = placeDrugs(lines, plan)
    const order = lineOrder(groups, ranks)
    const base = order.flatMap((at) => groups[at]).join('\n')
    /** base 줄마다의 원래 줄(줄 정보 claim-memo-tune design.md 3-3). 다음 단계(레벨 표기·좌우 표기)는 줄 수를 바꾸지 않는다 */
    const sources = order.flatMap((at) => groups[at].map((_, index): LineSource => ({ from: lines[at], head: index === 0 })))
    // 빈칸 후보는 글의 줄 차례로(줄을 만든 차례는 시술·IA·메모 줄 차례와 다르다)
    const baseLines = base.split('\n')
    const holeAt = (hole: SiteHole) => {
      const at = baseLines.findIndex((line) => line.includes(hole.line))
      return at < 0 ? baseLines.length : at
    }
    siteHoles = siteHoles.map((hole, at) => ({ hole, at, line: holeAt(hole) })).sort((a, b) => a.line - b.line || a.at - b.at).map(({ hole }) => hole)
    // 확인 표시 자리: [약 확인] → 놓을 줄이 없던 약 → [코드 확인]. 사유 문장은 그 뒤다
    const checks = [...plan.checks, ...unplacedChecks(v, plan), ...codeChecks(v, lines.some((line) => procOut.has(line)))]
    const pl = patientLines(v)
    const body = TPL.levelTight === true ? tightLevels(formatLevels(base)) : formatLevels(base)
    // {차트시술} 틀인데 시술 줄이 없는 진료는 줄마다 그린다(빈 메모 방지, AC-10720.1)
    const copies = copiesChart()
    // {차트시술} 틀의 연골주사 날은 엔진 줄로 한 문장(AC-10721.4)
    const ara = copies && rxHasAra(v) ? araSentence(v, body) : ''
    if (ara) {
      const sentence = gapify([ara, ...checks, ...pl].filter((x) => String(x).trim()).join(TPL.lineJoin === 'oneLine' ? ' ' : '\n'))
      noteFacts(v, sentence, null)
      return sentence
    }
    if (String(TPL.sentence || '').trim() && (!copies || chartProcText(v))) {
      // 차트 글을 그대로 옮긴 문장에는 좌우 표기 모양을 입히지 않는다
      const said = sentenceMemo(v, body, [])
      const sentence = gapify([copies ? said : styleSides(said), ...checks, ...pl].filter((x) => String(x).trim()).join(TPL.lineJoin === 'oneLine' ? ' ' : '\n'))
      // 문장 모드는 줄 정보가 없다(진료 전체로 본다, AC-9405.3)
      noteFacts(v, sentence, null)
      return sentence
    }
    const styled = [styleSides(body), ...checks].filter(Boolean).join('\n')
    const memo = pl.length ? `${styled}\n\n${pl.join('\n')}` : styled
    const out = gapify(TPL.lineJoin === 'oneLine' ? oneLineMemo(memo) : memo)
    // 확인 표시·사유·빈 줄은 출처가 없다. 한 줄 모드는 줄 정보가 없다(AC-9405.3)
    const head = styled ? [...(body ? sources : []), ...checks.map(() => NO_SOURCE)] : [NO_SOURCE]
    noteFacts(v, out, TPL.lineJoin === 'oneLine' ? null : pl.length ? [...head, NO_SOURCE, ...pl.map(() => NO_SOURCE)] : head)
    return out
  }
  /** fullText의 부위 묶음 글. 그 묶음 줄의 부위 키는 묶음 부위다(목+어깨 묶음은 둘, design.md 3-3). 학습 부위가 아닌 묶음(부위 모름)은 줄 글의 부위로 둔다 */
  function blockText(v: MemoVisit, m: MemoParts): string {
    const out = memoTextForFull(v, m)
    const rgs = (m.sub ? m.sub.map((x) => x.rg) : [m.rg]).filter((rg) => REGION_KEYS.has(rg))
    if (rgs.length) for (const line of out.split('\n')) siteLine(line, rgs)
    return out
  }

  /** 원본 fullText: 비트에 들어가는 글(AC-014.5). 분석하지 않은 Visit이면 그 진료만 분석한다(내원 간격은 analyzeMonth로만 계산된다) */
  function fullText(visit: Visit | MemoVisit): string {
    const v = 'memos' in visit && Array.isArray(visit.memos) ? (visit as MemoVisit) : prepareVisit(visit)
    const previous = FILL_VISIT
    const outerHoles = siteHoles
    FILL_VISIT = v
    const done = (out: string) => {
      lastSiteHoles = siteHoles.map((hole) => ({ code: hole.code, choices: [...hole.choices] }))
      lastFacts = textFacts
      lastFills = textFills
      return out
    }
    try {
      drugTokenUsed = false
      drugSlotOpen = false
      const first = fullTextBody(v)
      if (!free(drugPlan(v).afterProc).length || drugTokenUsed || iaKind(v) === 'ara') return done(first)
      // 넣을 약이 있는데 {약제} 자리가 어느 틀에도 없었다: 첫 시술 줄의 {시술} 바로 뒤를 자리로 삼아 다시 쓴다(AC-014.9). 주인 약은 이 자리에 오지 않는다(REQ-3002)
      drugSlotOpen = true
      const second = fullTextBody(v)
      drugSlotOpen = false
      return done(second)
    } finally {
      FILL_VISIT = previous
      siteHoles = outerHoles
    }
  }

  /**
   * 빈칸([부위 확인])이 난 주사·시술 줄의 후보(REQ-9319, design.md 9-1절): 그 진료 fullText를 만들어 글의 줄 차례로 돌려준다.
   * code = 그 줄 시술 코드, choices = 그 차례 부위(어느 차례에도 부위가 없으면 빈 목록 = [직접 쓰기]만). 빈칸이 없으면 빈 목록. KK062 몫은 tsHoleChoices와 같다
   */
  function siteChoices(visit: Visit | MemoVisit): SiteChoice[] {
    fullText(visit)
    return lastSiteHoles.map((hole) => ({ code: hole.code, choices: [...hole.choices] }))
  }

  /**
   * 줄 정보(claim-memo-tune REQ-9405, design.md 3-3): 그 진료 fullText를 만들어 마지막 글의 빈 줄 아닌 줄마다 글 차례로 { 줄 글, 그 줄의 처방 코드(대문자), 부위 키 }.
   * 문장 모드·한 줄 모드거나 줄을 따라가지 못하면 빈 목록(진료 전체로 본다). 메모 글은 바뀌지 않는다
   */
  function lineFacts(visit: Visit | MemoVisit): LineFact[] {
    fullText(visit)
    return lastFacts.map((fact) => ({ line: fact.line, codes: [...fact.codes], regions: [...fact.regions] }))
  }

  /** 지난 메모로 채운 연골주사 줄(REQ-9410, siteChoices와 같은 꼴): 그 진료 fullText를 만들어 마지막 글의 { 줄 글, 지난 메모 날짜, 채운 칸 } */
  function prevFills(visit: Visit | MemoVisit): PrevFill[] {
    fullText(visit)
    return lastFills.map((fill) => ({ line: fill.line, date: fill.date, fields: [...fill.fields] }))
  }

  /**
   * 특정내역 문구를 이 진료 값으로 채운다(specs/dx-input AC-18511.3). 메모 글과 따로이고 메모에 아무것도 남기지 않는다.
   * 특정내역 코드는 코드 표에 없는 비급여(도수 등)가 많아 코드 표가 아니라 처방 이름이 적힌 차트 줄에서 읽는다. 찾지 못한 칸은 `[부위 확인]`처럼 남긴다(지어내지 않는다)
   */
  function noteText(visit: Visit | MemoVisit, ask: { code: string; name: string; tpl: string }): string {
    const v = 'memos' in visit && Array.isArray(visit.memos) ? (visit as MemoVisit) : prepareVisit(visit)
    const items = v.items || []
    const rows = v.rx.filter((line) => upper(line.code) === upper(ask.code))
    const row = entry(ask.code)
    const rxName = text(rows.find((line) => line.name)?.name).trim()
    const words = [...new Set([ask.name, rxName, row?.n, row?.templateKey, ask.code].map((word) => text(word).trim()))].filter((word) => word.length > 1)
    const word = words.length ? new RegExp(words.map(wordRe).join('|'), 'i') : null
    const hits = word ? items.filter((i) => word.test(i.raw || i.t) || word.test(i.t)) : []
    /** 그 처방을 적은 줄에서 그 이름이 든 조각(없으면 줄) */
    const said = hits.flatMap((i) => {
      const line = i.raw || i.t
      const parts = lineParts(line).filter((part) => word!.test(part))
      return parts.length ? parts : [line]
    })
    const only = <T,>(values: T[]): T | undefined => (new Set(values).size === 1 ? values[0] : undefined)

    /** 그 처방을 적은 줄에 부위가 여럿이면 줄 좌우를 물려받지 않는다: 옆 시술의 좌우일 수 있다 */
    const crowded = hits.some((i) => regionsIn(i.t).length > 1)
    const ownSide = (rg: string) => {
      const near = said.filter((part) => regionsIn(part).includes(rg)).flatMap(sideTokens)
      const sides = new Set(near.length ? near : items.filter((i) => regionsIn(i.t).join() === rg).flatMap((i) => sideTokens(i.t)))
      return sides.has('both') || sides.size > 1 ? 'both' : ([...sides][0] ?? '')
    }
    /** 부위마다 { 부위 키, 좌우 }. 못 고르면 null */
    const sites = (): { rg: string; side: string }[] | null => {
      const rule: SiteRule = { code: upper(ask.code), words: word, prefer: null, dx: null, only: null, finger: false, bare: false }
      // 수량은 부위 수가 아니라 넉넉히 준다: 여러 부위를 받아들일지는 어느 줄에서 나왔는지로 정한다
      const pick = (from: MemoItem[], by: RegExp | null) => pickSites({ items: from, dx: [] }, { ...rule, words: by }, REGION.length * 2).parts
      const named = hits.length > 0 && pick(hits, word).length > 0
      const parts = pick(items, named ? word : null)
      if (named || parts.length === 1) return parts.map((part) => ({ rg: part.rg, side: crowded ? ownSide(part.rg) : sideKey(/^\S+/.exec(part.text)?.[0]) }))
      if (parts.length) return null
      const main = v.dx.find((line) => line.m === true) ?? (v.dx.length === 1 ? v.dx[0] : undefined)
      const rgs = regionsIn(text(main?.n))
      return rgs.length === 1 ? [{ rg: rgs[0], side: sideKey(sideOf(text(main?.n))) }] : null
    }
    const found = /\{(?:한글방향|한글부위|좌우|부위)\}/.test(ask.tpl) ? sites() : null
    const sideKo: Record<string, string> = { Rt: '우측', Lt: '좌측', both: '양측' }
    const sideOfSite = (site: { rg: string; side: string }, ko: boolean) => (site.side ? (ko ? sideKo[site.side] : site.side) : MIDLINE.has(site.rg) ? '' : '[좌우 확인]')
    /** 좌우 칸이 있는데 부위마다 좌우가 다르면 좌우를 부위 앞에 붙인다 */
    const mixed = (ko: boolean) => !!found && ask.tpl.includes(ko ? '{한글방향}' : '{좌우}') && new Set(found.map((site) => sideOfSite(site, ko))).size > 1
    const sideText = (ko: boolean) => {
      if (found) return mixed(ko) ? '' : sideOfSite(found[0], ko)
      const side = only(said.flatMap((line) => sideTokens(line)))
      return side ? (ko ? sideKo[side] : side) : '[좌우 확인]'
    }
    const siteText = (ko: boolean) =>
      found
        ? found
            .map((site) => [mixed(ko) ? sideOfSite(site, ko) : '', ko ? REGION.find(([key]) => key === site.rg)![1] : Object.hasOwn(RG_EN, site.rg) ? RG_EN[site.rg] : site.rg].filter(Boolean).join(' '))
            .join(', ')
        : MISS_SITE
    const levelProc = procedureType(ask.code) === 'level'
    const round = only(said.flatMap((line) => [...line.matchAll(/(\d+)\s*(?:회차|차(?![가-힣]))/g)].map((hit) => Number(hit[1]))))
    const qty = rows.map((line) => line.qty).filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    const main = v.dx.find((line) => line.m === true) ?? (v.dx.length === 1 ? v.dx[0] : undefined)
    const values: Record<string, () => string> = {
      한글방향: () => sideText(true),
      한글부위: () => siteText(true),
      좌우: () => sideText(false),
      부위: () => siteText(false),
      레벨: () => only(said.flatMap((line) => levelGroups(line).filter((group) => group.lettered || levelProc).map((group) => group.level))) ?? '[레벨 확인]',
      시술: () => (row?.n ? applyRename(row.n) : ask.name || rxName || ask.code),
      회차: () => (round === undefined ? '[회차 확인]' : `${round}회차`),
      투여량: () => (qty.length ? String(qty.reduce((sum, value) => sum + value, 0)) : '[투여량 확인]'),
      골절: () => fxOf(items) || '[골절 확인]',
      처방명: () => ask.name || rxName || ask.code,
      주상병: () => text(main?.n).trim() || text(main?.c).trim() || '[주상병 확인]',
    }
    return ask.tpl
      .replace(/\{회차\}\s*회?차/g, '{회차}')
      .replace(/\{([^{}\n]+)\}/g, (token, key: string) => (Object.hasOwn(values, key) ? values[key]() : token))
      .split('\n')
      .map((line) => line.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([.,)])/g, '$1').replace(/\([ \t]*\)/g, '').trim())
      .join('\n')
      .trim()
  }

  /** 원본 savedMemoMissing: 고친 메모에 없는 사유 문장을 돌려준다. 고친 메모는 건드리지 않는다(AC-014.4) */
  function savedMemoMissing(saved: string | undefined, visit: Visit | MemoVisit): string[] {
    if (saved === undefined) return []
    const v = 'memos' in visit && Array.isArray(visit.memos) ? (visit as MemoVisit) : prepareVisit(visit)
    const norm = (s: unknown) => String(s || '').replace(/\s+/g, ' ').trim()
    const have = norm(saved)
    return patientLines(v).filter((line) => norm(line) && !have.includes(norm(line)))
  }

  function buildMemo(visit: Visit | MemoVisit, region: Region): MemoParts {
    const v = 'memos' in visit && Array.isArray(visit.memos) ? (visit as MemoVisit) : prepareVisit(visit)
    return buildMemoOf(v, region)
  }

  return {
    prepareVisit,
    analyzeMonth,
    computeIntervals,
    buildMemo,
    memoText,
    fullText,
    fill,
    rxLines,
    iaLines,
    noteLines,
    patientLines,
    savedMemoMissing,
    lineKey,
    formatLevels,
    sentenceMemo,
    styleSides,
    gapify,
    oneLineMemo,
    procKeys,
    tsHoleChoices,
    siteChoices,
    lineFacts,
    prevFills,
    noteText,
  }
}

