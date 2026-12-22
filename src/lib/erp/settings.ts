import { josa } from '@/lib/calendar/josa'
import {
  AMOUNT_KEYS,
  CODE_PATTERN,
  EXCLUDE_KEYS,
  GROUP_KEYS,
  GROUP_NAMES,
  MAX_CODE_LENGTH,
  PREFIX_PATTERN,
  RSV_NAMES,
  RSV_ROWS,
  type AmountKey,
  type AmountRule,
  type ClosingDayArgs,
  type EtcKey,
  type ExcludeRule,
  type GroupKey,
  type OverlapChoice,
} from '@/types/closing'
import { UIS_COUNT_KEYS, UIS_SALES_KEYS, type BitErpSettings, type SettingProblem, type UisErpSettings } from '@/types/erp'
import type { ErpUisCodesFile } from '@/types/uisPull'
import { ETC_CLASH_ROWS } from './bitCells'
import { oneLine } from './text'

// 비트 · 의사랑 코드 설정: 처음 값 · 서버에서 온 값 다듬기 · 도우미에 보낼 묶음 · [저장] 전 검사(specs/erp-tab design.md 3절, 본 확장 settings.ts · uisSettings.ts).
// 처음 값은 모두 비어 있다(의원마다 코드가 다르다). 코드는 도우미가 대문자로 견주므로 대소문자만 다른 것은 같은 코드로 본다. 순수 함수

export const MAX_CODES = 20
export const MAX_PREFIXES = 5
export const MAX_RULES = 20
export const MAX_WITH = 5
export const MAX_ETC_NAME = 20

type Rec = Record<string, unknown>
const ETC_KEYS: readonly EtcKey[] = ['etc1', 'etc2', 'etc3', 'etc4']

const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const recOf = (v: unknown): Rec => (isRec(v) ? v : {})
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const noNames = (): Record<EtcKey, string> => ({ etc1: '', etc2: '', etc3: '', etc4: '' })
const noAmounts = (): Record<AmountKey, AmountRule> => ({ carm: { prefixes: [], codes: [] }, sono: { prefixes: [], codes: [] } })

export const emptyBitSettings = (): BitErpSettings => ({
  v: 1, picks: {}, etcNames: noNames(), reservations: {}, amounts: noAmounts(), excludes: {}, overlap: 'both',
})

export const emptyUisSettings = (): UisErpSettings => ({ v: 1, counts: {}, sales: {}, etcNames: noNames() })

/** 서버에 설정이 아직 없음 = 팝업을 '처음 한 번'으로 연다(AC-11404.4). 빈 설정이라도 저장했으면 아니다 */
export const isFirstTime = (raw: unknown): boolean => raw === null || raw === undefined

// ── 글자 다듬기 ───────────────────────────────────────────

/** 코드 글자(가운데 빈칸은 하나까지, 20자까지). 쓸 수 없으면 null */
export function cleanCode(text: string): string | null {
  const code = text.trim().replace(/ {2,}/g, ' ')
  return code.length <= MAX_CODE_LENGTH && CODE_PATTERN.test(code) ? code : null
}

/** 매출 규칙 앞글자(빈칸 없는 1~10자). 쓸 수 없으면 null */
export function cleanPrefix(text: string): string | null {
  const prefix = text.trim()
  return PREFIX_PATTERN.test(prefix) ? prefix : null
}

/** ERP 기타 줄 이름. ERP 칸을 찾는 글자라 한 줄 · 빈칸 하나로 맞춘다 */
export const cleanEtcName = (text: string): string => oneLine(text, MAX_ETC_NAME)

const sameKey = (text: string) => text.toUpperCase()

function cleanList(raw: unknown, clean: (text: string) => string | null, max = Infinity, skip?: string): string[] {
  const seen = new Set(skip === undefined ? [] : [sameKey(skip)])
  const out: string[] = []
  for (const item of listOf(raw)) {
    const text = typeof item === 'string' ? clean(item) : null
    if (text === null || seen.has(sameKey(text)) || out.length >= max) continue
    seen.add(sameKey(text))
    out.push(text)
  }
  return out
}

/** 정한 묶음만 차례대로. 빈 묶음은 칸을 두지 않는다 */
function cleanGroups<K extends string>(raw: unknown, keys: readonly K[], max?: number): Partial<Record<K, string[]>> {
  const source = recOf(raw)
  const out: Partial<Record<K, string[]>> = {}
  for (const key of keys) {
    const codes = cleanList(source[key], cleanCode, max)
    if (codes.length > 0) out[key] = codes
  }
  return out
}

function cleanNames(raw: unknown): Record<EtcKey, string> {
  const names = noNames()
  for (const key of ETC_KEYS) {
    const name = recOf(raw)[key]
    if (typeof name === 'string') names[key] = cleanEtcName(name)
  }
  return names
}

// ── 읽지 않을 처방 ────────────────────────────────────────

const isAmountKey = (key: GroupKey): key is AmountKey => (AMOUNT_KEYS as readonly GroupKey[]).includes(key)

type Counted = Pick<BitErpSettings, 'picks' | 'amounts'>

/** 씨암 · SONO 매출 앞글자에 드는 코드인가: 앞글자 바로 뒤가 숫자(도우미 ClosingDay의 Counts와 같다) */
function hasPrefix(s: Counted, key: GroupKey, code: string): boolean {
  if (!isAmountKey(key)) return false
  return s.amounts[key].prefixes.some((prefix) => sameKey(code).startsWith(sameKey(prefix)) && /^[0-9]/.test(code.slice(prefix.length)))
}

/**
 * 그 줄의 '이 처방'으로 고를 수 있는 코드: 고른 코드, 씨암 · SONO는 이어서 매출 코드와 매출 앞글자에 드는 코드.
 * 앞글자에 드는 코드는 설정에 글자로 없어 listed(지난 1년 목록)에서 찾는다
 */
export function ruleCodes(s: Counted, key: GroupKey, listed: readonly string[] = []): string[] {
  return cleanList([...(s.picks[key] ?? []), ...(isAmountKey(key) ? s.amounts[key].codes : []), ...listed.filter((code) => hasPrefix(s, key, code))], cleanCode)
}

/** 그 줄에서 세는 코드라 규칙을 둘 수 있나(목록이 없어도 안다) */
export function canRule(s: Counted, key: GroupKey, code: string): boolean {
  return ruleCodes(s, key).some((one) => sameKey(one) === sameKey(code)) || hasPrefix(s, key, code)
}

const ruleKey = (rule: ExcludeRule) => JSON.stringify([sameKey(rule.code), rule.all, rule.with.map(sameKey).sort()])

/** 한 줄의 규칙. 그 줄에서 세지 않는 코드 · 같이 있을 처방이 없는 것 · 똑같은 규칙은 버린다 */
function cleanRules(raw: unknown, s: Counted, key: GroupKey): ExcludeRule[] {
  const seen = new Set<string>()
  const out: ExcludeRule[] = []
  for (const item of listOf(raw)) {
    if (!isRec(item) || typeof item.code !== 'string') continue
    const code = cleanCode(item.code)
    if (code === null || !canRule(s, key, code)) continue
    const rule = { code, with: cleanList(item.with, cleanCode, MAX_WITH, code), all: item.all === true }
    if (rule.with.length === 0 || seen.has(ruleKey(rule)) || out.length >= MAX_RULES) continue
    seen.add(ruleKey(rule))
    out.push(rule)
  }
  return out
}

// ── 서버에서 온 값 ────────────────────────────────────────

const isOverlap = (v: unknown): v is OverlapChoice => v === 'carm' || v === 'sono' || v === 'both'

/** 모르는 칸은 버리고, 모양이 아니면 빈 설정(AC-11404.1). 늘 새 물건이다 */
export function readBitSettings(raw: unknown): BitErpSettings {
  const s = emptyBitSettings()
  if (!isRec(raw) || raw.v !== 1) return s
  s.picks = cleanGroups(raw.picks, GROUP_KEYS, MAX_CODES)
  s.etcNames = cleanNames(raw.etcNames)
  s.reservations = cleanGroups(raw.reservations, RSV_ROWS)
  for (const key of AMOUNT_KEYS) {
    const rule = recOf(recOf(raw.amounts)[key])
    s.amounts[key] = { prefixes: cleanList(rule.prefixes, cleanPrefix, MAX_PREFIXES), codes: cleanList(rule.codes, cleanCode, MAX_CODES) }
  }
  for (const key of EXCLUDE_KEYS) {
    const rules = cleanRules(recOf(raw.excludes)[key], s, key)
    if (rules.length > 0) s.excludes[key] = rules
  }
  if (isOverlap(raw.overlap)) s.overlap = raw.overlap
  return s
}

/** 의사랑 설정. 비트에만 있는 칸은 버린다 */
export function readUisSettings(raw: unknown): UisErpSettings {
  if (!isRec(raw) || raw.v !== 1) return emptyUisSettings()
  return {
    v: 1,
    counts: cleanGroups(raw.counts, UIS_COUNT_KEYS, MAX_CODES),
    sales: cleanGroups(raw.sales, UIS_SALES_KEYS, MAX_CODES),
    etcNames: cleanNames(raw.etcNames),
  }
}

// ── 의사랑 도우미의 코드 설정(spec uis-helper AC-18114.5) ──────────────────

/** 도우미 것을 읽는다. '같이 있으면 세지 않을 처방'(excludes)은 웹이 고치지 않으므로 다듬지 않고 받은 그대로 든다 */
export function readUisCodes(raw: unknown): ErpUisCodesFile {
  const excludes = recOf(raw).excludes
  return { ...readUisSettings(raw), ...(isRec(excludes) ? { excludes: excludes as ErpUisCodesFile['excludes'] } : {}) }
}

/** 웹에서 고친 설정에 도우미의 규칙을 그대로 붙인다 */
export const withRules = (next: UisErpSettings, was: ErpUisCodesFile | null): ErpUisCodesFile => ({
  ...readUisSettings(next),
  ...(was?.excludes === undefined ? {} : { excludes: was.excludes }),
})

/** 고른 코드도 기타 줄 이름도 없음 */
export const isEmptyUis = (s: UisErpSettings): boolean =>
  Object.keys(s.counts).length + Object.keys(s.sales).length === 0 && ETC_KEYS.every((key) => s.etcNames[key] === '')

// ── 도우미에 보낼 묶음 ────────────────────────────────────

/** closing.day 묶음: 코드를 고른 묶음만(AC-11404.2). 매출 규칙 · 읽지 않을 처방은 있을 때만 붙는다. 빈 목록이면 도우미를 부르지 않는다 */
export function toGroups(s: BitErpSettings): ClosingDayArgs['groups'] {
  return GROUP_KEYS.flatMap((key) => {
    const codes = [...(s.picks[key] ?? [])]
    if (codes.length === 0) return []
    const amount = isAmountKey(key) ? s.amounts[key] : null
    const exclude = cleanRules(s.excludes[key], s, key)
    return [{
      key,
      codes,
      ...(amount !== null && amount.prefixes.length + amount.codes.length > 0
        ? { amountPrefixes: [...amount.prefixes], amountCodes: [...amount.codes] }
        : {}),
      ...(exclude.length > 0 ? { exclude } : {}),
    }]
  })
}

// ── [저장] 전 검사 ────────────────────────────────────────

const nameKey = (name: string) => cleanEtcName(name).toLowerCase()
const FIXED_NAMES = new Set(ETC_CLASH_ROWS.map(nameKey))

/** 기타 줄마다 하나씩: 코드를 골랐는데 이름이 빔 → 업무일지 2 고정 줄 이름과 같음 → 다른 기타 줄과 같음. 같으면 두 값이 한 ERP 칸을 다툰다 */
function etcProblems(names: Record<EtcKey, string>, codes: Partial<Record<EtcKey, string[]>>): SettingProblem[] {
  return ETC_KEYS.flatMap((key): SettingProblem[] => {
    const name = cleanEtcName(names[key])
    const row = GROUP_NAMES[key]
    if (name === '') {
      if ((codes[key] ?? []).length === 0) return []
      return [{ row: key, text: `${row}에 코드를 골랐는데 ERP 줄 이름이 비어 있어요. 업무일지 2 줄 이름과 똑같이 넣어 주세요.` }]
    }
    if (FIXED_NAMES.has(nameKey(name))) {
      return [{ row: key, text: `${row} 줄 이름 ‘${name}’${josa(name, '은/는')} 업무일지 2에 이미 있는 줄 이름이에요. 다른 이름을 넣어 주세요.` }]
    }
    const twins = ETC_KEYS.filter((other) => nameKey(names[other]) === nameKey(name))
    if (twins.length < 2) return []
    const first = cleanEtcName(names[twins[0]])
    const rows = twins.map((other) => GROUP_NAMES[other]).join(' · ')
    return [{ row: key, text: `${rows} 줄 이름이 ‘${first}’${josa(first, '로/으로')} 같아요. 서로 다르게 넣어 주세요.` }]
  })
}

/**
 * 비트 설정에서 고칠 것(AC-11404.3). 빈 목록이면 저장할 수 있다.
 * row가 etc1~4면 기타 줄 이름, 그 밖이면 예약 줄이다(예약의 manual · eswt는 처방 묶음과 열쇠 글자가 같다)
 */
export function bitProblems(s: BitErpSettings): SettingProblem[] {
  const memos = RSV_ROWS.flatMap((row) =>
    (s.reservations[row] ?? []).flatMap((memo): SettingProblem[] => {
      const rows = RSV_ROWS.filter((other) => s.reservations[other]?.includes(memo))
      if (rows.length < 2) return []
      return [{ row, text: `예약 메모 ${memo}번이 ${rows.map((other) => RSV_NAMES[other]).join(' · ')} 줄에 함께 있어요. 한 줄에만 두세요.` }]
    }),
  )
  return [...etcProblems(s.etcNames, s.picks), ...memos]
}

/** 의사랑 설정에서 고칠 것(AC-11404.3): 기타 줄 이름만 */
export const uisProblems = (s: UisErpSettings): SettingProblem[] => etcProblems(s.etcNames, s.sales)
