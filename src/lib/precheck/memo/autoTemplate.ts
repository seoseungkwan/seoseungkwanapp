import type { FieldPath } from '@/types/memoAuto'
import { AUTO_LIMITS } from '@/types/memoAuto'
import type { Visit } from '@/types/precheck'
import { fieldPath, parsePath, touchedCodes } from './autoFields'
import { REGION, RG_EN, SIDE_STYLES as SIDE_TABLES, reEsc } from './chart'
import { SITE_FALLBACK } from './engine'
import { autoTemplate, lineSlots, regionLabel, slotWords, type SlotWords } from './learn'
import { KLG_TEMPLATES, type Answers, type KlgStyle } from './onboarding/answers'
import type { READ_KEYS } from './onboarding/readMemo'
import { allowedTokens } from './phrases'
import type { MemoCode, Phrases } from './types'

// 엔진 칸 찾기 · 비트 줄 → 엔진 틀 · 보기 값(specs/memo-auto design.md 4-1절, AC-10704.3 · .9 · .10 · .11). 순수 함수만 있다 [환자 자료 구역]
// 처방 문구 틀은 그 코드 줄을 그리는 엔진 칸에 쓴다. 보이는 보기 글은 정해 둔 보기 값으로만 채운다(어느 진료 값도 쓰지 않는다)

const upper = (value: unknown) => String(value ?? '').trim().toUpperCase()
const text = (value: unknown) => (typeof value === 'string' ? value : '')

// ── 보기 값 ─────────────

/** 보기 값(AC-10704.10). {시술}은 그 코드 이름으로 채운다 */
export const SAMPLE_VALUES = { 좌우: 'Rt', 부위: 'knee', 레벨: 'L4,5', 회차: '2', 약제: '하이알', 수량: '1', 투여량: '1', 분: '30' } as const
const SAMPLES: Readonly<Record<string, string>> = SAMPLE_VALUES

/** 틀을 보기 값으로 채운 글(300자). 엔진 {레벨}처럼 앞에 척추 글자가 붙은 L{레벨}은 그 글자를 한 번만 쓴다. 그 밖 토큰은 그대로 둔다 */
export function fillSample(template: string, codeName = ''): string {
  const values: Record<string, string> = codeName ? { ...SAMPLES, 시술: codeName } : { ...SAMPLES }
  return template
    .replace(/([CTLS])\{레벨\}/g, (_all, letter: string) => `${letter}${SAMPLE_VALUES.레벨.replace(/^[CTLS]/, '')}`)
    .replace(/\{([^{}]+)\}/g, (all, name: string) => (Object.hasOwn(values, name) ? values[name] : all))
    .slice(0, AUTO_LIMITS.text)
}

/** 처음 질문 항목(readMemo가 읽는 여덟) */
export type ShapeKey = (typeof READ_KEYS)[number]

/** 모양 항목 이름표(design.md 4-2절) */
export const SHAPE_LABELS: Readonly<Record<ShapeKey, string>> = {
  sideStyle: '좌우 표기',
  carm: 'C-arm 문구',
  sono: '초음파 문구',
  ending: '끝맺음',
  levelSep: '레벨 잇기',
  klg: 'K-L 등급',
  mark: '머리 기호',
  lineJoin: '줄 잇기',
}

type Side = 'rt' | 'lt' | 'both'
/** 좌우 표기를 고르지 않았을 때 엔진이 쓰는 글자 */
const PLAIN_SIDES: Readonly<Record<Side, string>> = { rt: 'Rt', lt: 'Lt', both: 'both' }
const KO_STYLES = new Set(['ko', 'koShort'])
/** 그 좌우 표기 값의 엔진 좌우 글자(chart.ts SIDE_STYLES, 'Rt'·모름은 기본 글자) */
export function sideTable(style: unknown): Readonly<Record<Side, string>> {
  return typeof style === 'string' && Object.hasOwn(SIDE_TABLES, style) ? (SIDE_TABLES[style] as Record<Side, string>) : PLAIN_SIDES
}
const LEVEL_SAMPLE = ['4', '5']
/** 처음 질문 화면의 줄 잇기 이름표 */
const LINE_JOIN_LABELS: Readonly<Record<string, string>> = { lines: '시술마다 한 줄', oneLine: '한 줄로 이어 쓰기' }

/**
 * 모양 보기 글(design.md 4-1절): 좌우 표기는 그 표기로 보기 값 'Rt' · 'knee'(한글 표기면 '우측' · '무릎')를 그린 글 — 오른쪽 글이 기본 표기와 같은 표기(bil)는 양측 글로,
 * 레벨 잇기는 L4 · L5를 그 값으로 이은 글, K-L 등급은 KLG_TEMPLATES를 1 · 2로 채운 글, C-arm · 초음파 · 끝맺음 · 머리 기호는 값 글 그대로(안 쓰면 처음 질문의 '안 씀' · '없음'),
 * 줄 잇기는 처음 질문 이름표
 */
export const SHAPE_SAMPLES: { readonly [K in ShapeKey]: (value: Answers[K]) => string } = {
  sideStyle: (value) => {
    const table = sideTable(value)
    const site = KO_STYLES.has(value) ? regionLabel('knee') : SAMPLE_VALUES.부위
    const side = value !== 'Rt' && table.rt === PLAIN_SIDES.rt ? table.both : table.rt
    return `${side} ${site}`
  },
  carm: (value) => value ?? '안 씀',
  sono: (value) => value ?? '안 씀',
  ending: (value) => value ?? '없음',
  levelSep: (value) => (value === 'repeat' ? LEVEL_SAMPLE.map((level) => `L${level}`).join(', ') : `L${LEVEL_SAMPLE.join(value === 'dash' ? '-' : ',')}`),
  klg: (value) => (KLG_TEMPLATES[value as KlgStyle] ?? KLG_TEMPLATES.paren).replace('{KL1}', '1').replace('{KL2}', '2'),
  mark: (value) => value || '없음',
  lineJoin: (value) => LINE_JOIN_LABELS[value] ?? String(value),
}

/** 모양 바뀜의 before · after 글(design.md 4-2절): 좌우 표기는 '우측 / 좌측'처럼 우 · 좌, 끝맺음은 '… 시행함', 그 밖은 보기 글 */
export function shapeChangeText<K extends ShapeKey>(key: K, value: Answers[K]): string {
  if (key === 'sideStyle') {
    const table = sideTable(value)
    return `${table.rt} / ${table.lt}`
  }
  if (key === 'ending') return value ? `… ${value}` : '…'
  return SHAPE_SAMPLES[key](value)
}

// ── 코드 줄 ─────────────

/** CODEMAP 줄(원본 cm 찾기: 글자 그대로 → 대문자 → 소문자, 지운 코드는 없음) */
function rowOf(phrases: Phrases, code: string): [string, MemoCode] | null {
  const map = phrases.CODEMAP ?? {}
  const deleted = new Set((phrases.CODEMAP_DEL ?? []).map(upper))
  for (const key of [code, code.trim(), upper(code), code.trim().toLowerCase()]) {
    if (Object.hasOwn(map, key) && map[key] && !deleted.has(upper(key))) return [key, map[key]]
  }
  return null
}

/** 처방 이름(CODEMAP n, 없으면 코드) */
export function codeName(phrases: Phrases, code: string): string {
  const name = text(rowOf(phrases, code)?.[1].n).trim()
  return name || upper(code)
}

/** 연골주사 약 이름(엔진 CARTILAGE_NAME과 같은 말) */
const CARTILAGE_NAME = /아라간|히알(?!루?로니다제|우로니다제)|하이알(?!루?로니다제)|hyal(?!uronidase)|연골\s*주사/i
/** 그 진료 처방 가운데 연골주사 약 줄: 약 줄(k drug)이고 연골주사 표시가 참이거나, 표시가 없으면 이름이 연골주사 말 */
function cartilageDrug(phrases: Phrases, rxCodes: readonly string[]): [string, MemoCode] | null {
  for (const code of rxCodes) {
    const hit = rowOf(phrases, code)
    if (!hit || hit[1].k !== 'drug') continue
    const flag = hit[1].cartilage
    if (flag === true || (typeof flag !== 'boolean' && CARTILAGE_NAME.test(text(hit[1].n)))) return hit
  }
  return null
}

/** 그 코드 줄을 그리는 엔진 칸 · 그 칸이 지금 그리는 틀 · 닿는 코드 */
export type TemplateField = { path: FieldPath; template: string; touches: string[] | 'all' }

/**
 * 그 코드 줄을 엔진이 어느 칸으로 그리는가(design.md 4-1절, 엔진과 같은 차례): ① CODEMAP memo(k skip 아님) ② KK090은 연골주사 약의 cartilageMemo(있을 때) · TPL.ara,
 * 연골주사 아니면 TPL.iaEtc, KK062는 TPL.ts(엔진 rxLines와 같이 칸이 있을 때) ③ 시술은 tplForProc 차례 — templateKey 열쇠 → 이름 낱말이 맞는 열쇠 → 새 열쇠 templateKey ?? n
 * (그때 template은 함께 쓰는 TPL.main). rxCodes = 그 진료 처방 코드(연골주사 약을 찾는다). 줄이 없거나 확인 전 · skip이면 null
 */
export function templateFieldOf(phrases: Phrases, code: string, rxCodes: readonly string[] = []): TemplateField | null {
  const hit = rowOf(phrases, code)
  if (!hit) return null
  const [key, row] = hit
  if (row.pendingReview === true || row.k === 'skip') return null
  const C = upper(code)
  const T = phrases.TPL
  if (text(row.memo).trim()) return { path: fieldPath('CODEMAP', key, 'memo'), template: text(row.memo), touches: [C] }
  if (C === 'KK090') {
    const drug = cartilageDrug(phrases, rxCodes)
    if (!drug) return { path: fieldPath('TPL', 'iaEtc'), template: text(T.iaEtc), touches: 'all' }
    const own = text(drug[1].cartilageMemo)
    if (own.trim()) return { path: fieldPath('CODEMAP', drug[0], 'cartilageMemo'), template: own, touches: [C, upper(drug[0])] }
    return { path: fieldPath('TPL', 'ara'), template: text(T.ara), touches: 'all' }
  }
  if (C === 'KK062' && text(T.ts)) return { path: fieldPath('TPL', 'ts'), template: text(T.ts), touches: 'all' }
  if (row.k !== 'proc') return null
  const byProc = T.byProc ?? {}
  const at = (name: string): TemplateField => {
    const path = fieldPath('TPL', 'byProc', name)
    return { path, template: text(byProc[name]), touches: touchedCodes(path, phrases) }
  }
  const templateKey = text(row.templateKey).trim()
  if (templateKey && Object.hasOwn(byProc, templateKey)) return at(templateKey)
  // 엔진은 시술 글(이름 · 레벨 · 좌우)에서 열쇠 낱말을 찾는다. 여기서는 그 코드 이름으로 본다
  const procName = upper(row.n)
  const keys = Object.keys(byProc)
    .filter((name) => name.trim())
    .sort((a, b) => b.length - a.length)
  for (const name of keys) if (new RegExp(`(^|[^A-Z0-9])${reEsc(name.toUpperCase())}([^A-Z0-9]|$)`).test(procName)) return at(name)
  const fresh = templateKey || text(row.n).trim() || C
  const path = fieldPath('TPL', 'byProc', fresh)
  const touches = touchedCodes(path, phrases)
  return { path, template: text(T.main), touches: touches === 'all' ? [C] : touches }
}

// ── 날짜 · 틀 ─────────────

/** 날짜 모양(AC-10704.6 (다)): 앞이 C · T · L · S인 'L4/5' · 'C5/6' 같은 레벨 표기는 날짜가 아니다 */
export const DATE_SHAPES: readonly RegExp[] = [/(?<![CTLSctls\d])\d{1,2}\/\d{1,2}(?!\d)/, /\d{2,4}[-./]\d{1,2}[-./]\d{1,2}/, /\d{1,2}월\s*\d{1,2}일/]
/** 1씩 늘어나는 숫자 셋 이상을 '/'로 이은 레벨 목록(예 'C-MBB 4/5/6') — 날짜가 아니다(AC-10704.12 (가)) */
const LEVEL_CHAIN = /(?<![\d/])\d{1,2}(?:\/\d{1,2}){2,}(?![\d/])/g
/** K-L · KL · grade 줄의 괄호 등급 '(0~4/0~4)' — 날짜가 아니다(AC-10704.12 (나)) */
const KL_LINE = /k-?l|grade/i
const KL_GRADE = /\(\s*[0-4]\s*\/\s*[0-4]\s*\)/g
const consecutive = (chain: string): boolean => chain.split('/').map(Number).every((n, i, all) => i === 0 || n === all[i - 1] + 1)
/** 날짜 모양에서 뺄 글(레벨 목록 · K-L 등급)을 뗀 줄 */
function withoutNonDates(line: string): string {
  const levels = line.replace(LEVEL_CHAIN, (chain) => (consecutive(chain) ? ' ' : chain))
  return KL_LINE.test(levels) ? levels.replace(KL_GRADE, ' ') : levels
}
/** 날짜 모양이 든 글인가(AC-10704.6 (다)) — 줄마다 레벨 목록 · K-L 등급을 떼고 본다(AC-10704.12) */
export const hasDate = (value: string): boolean =>
  value.split(/\r?\n/).some((line) => {
    const rest = withoutNonDates(line)
    return DATE_SHAPES.some((re) => re.test(rest))
  })

/** 칸 경로 → phrases.ts 점 경로('/TPL/byProc/MBB' → 'TPL.byProc.MBB') */
export const dotPath = (path: FieldPath): string => parsePath(path).join('.')

/** 비트 줄을 틀로 바꿀 재료: 설정 · 바뀌는 칸 글자 · 그 진료 약 이름 */
export type TemplateCtx = { phrases: Phrases; words?: SlotWords; drugNames?: readonly string[] }

/** 줄 앞 표시를 떼고 앞뒤 빈칸을 뗀 몸 */
function lineBody(line: string, mark: string): string {
  const trimmed = String(line).trim()
  return mark && trimmed.startsWith(mark) ? trimmed.slice(mark.length).trim() : trimmed
}

/**
 * 비트 줄 → 엔진 틀 글(design.md 4-1절, AC-10704.3 (다) · AC-10704.11): 날짜 모양이 있으면 null. 그 칸에 쓸 수 있는 토큰만 쓴다 —
 * 좌우 · 레벨 · 부위 값(lineSlots) → {좌우} · {레벨} · {부위}(엔진 {레벨}은 척추 글자를 뺀 값이라 'L4,5'는 'L{레벨}'), 그 진료 약 이름(2자 이상, 긴 것부터, 괄호째) → {약제},
 * '숫자+차/회차/회'의 숫자 → {회차}. 허용되지 않은 토큰의 값은 글자 그대로 두고, 그 칸이 모르는 {…}나 짝 없는 괄호가 든 줄은 null
 */
export function toEngineTemplate(bitLine: string, ctx: TemplateCtx, path: FieldPath): string | null {
  if (hasDate(bitLine)) return null
  const allowed = new Set(allowedTokens(dotPath(path), ctx.phrases))
  // 시술 문구의 {회차}(memo-code-text REQ-16408)는 손으로 쓰는 칸이다: 저절로 만들 때는 전처럼 연골주사 칸에서만 회차로 본다(AC-10704.11)
  if (!/(^|\.)ara$|\.cartilageMemo$/.test(dotPath(path))) allowed.delete('회차')
  if (!allowed.size) return null
  const words = ctx.words ?? slotWords(ctx.phrases)
  const body = lineBody(bitLine, words.mark)
  const parts = body.split(/(\{[^{}]*\})/)
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 1 ? !allowed.has(parts[i].slice(1, -1)) : /[{}]/.test(parts[i])) return null
  }
  const found = lineSlots(body, words)
  const slots = Object.fromEntries(Object.entries(found).filter(([kind]) => allowed.has(kind)))
  const letter = typeof slots.레벨 === 'string' ? (slots.레벨.match(/^([CTLS])[ \t]*\d/)?.[1] ?? '') : ''
  const drugs = allowed.has('약제')
    ? [...new Set((ctx.drugNames ?? []).map((name) => String(name ?? '').trim()).filter((name) => name.length >= 2))].sort((a, b) => b.length - a.length)
    : []
  const drugRe = drugs.length ? new RegExp(drugs.map((name) => `\\(\\s*${reEsc(name)}\\s*\\)|${reEsc(name)}`).join('|'), 'gi') : null
  const out = parts
    .map((part, i) => {
      if (i % 2 === 1) return part
      let next = autoTemplate(part, slots, words)
      if (letter) next = next.replace(/\{레벨\}/g, `${letter}{레벨}`)
      if (drugRe) next = next.replace(drugRe, '{약제}')
      if (allowed.has('회차')) next = next.replace(/(?<![\d.,/~-])\d{1,2}(?=\s*(?:회차|차|회)(?![가-힣]))/g, '{회차}')
      return next
    })
    .join('')
    .replace(/[ \t]+/g, ' ')
    .trim()
  return out || null
}

// ── 진료 값 ─────────────

/**
 * 그 진료 약 이름 · 표기(learnJobs visitDrugs와 같은 모음): 처방의 약 줄(CODEMAP k drug)마다 사전 이름 · 보이는 이름 · 비트 이름 · 처방 이름과 그 약의 시술별 표기(procedureDrugs label)
 */
export function visitDrugNames(visit: Pick<Visit, 'rx'>, phrases: Phrases): string[] {
  const names = new Set<string>()
  const add = (value: unknown) => {
    if (typeof value === 'string' && value.trim()) names.add(value.trim())
  }
  const choices = phrases.procedureDrugs ?? {}
  for (const line of visit.rx) {
    const info = rowOf(phrases, line.code)?.[1]
    if (info?.k !== 'drug') continue
    ;[info.n, info.displayName, info.bitName, line.name].forEach(add)
    for (const byProc of Object.values(choices)) if (info.n && Object.hasOwn(byProc, info.n)) add(byProc[info.n].label)
  }
  return [...names]
}

/** 부위 글자와 그 부위 열쇠(learn.ts sitePairs와 같은 모음: 병원 부위 영어 표기(없으면 기본) · 영어 부위 이름 · 한글 부위 이름, 한 글자 표기는 뺀다) */
function sitePairs(phrases: Phrases): [string, string][] {
  const names = phrases.TPL.siteNames && typeof phrases.TPL.siteNames === 'object' ? phrases.TPL.siteNames : SITE_FALLBACK
  return [...Object.entries(names), ...Object.entries(RG_EN), ...REGION.map(([key, ko]): [string, string] => [key, ko])]
    .map(([key, word]): [string, string] => [key, String(word ?? '').trim()])
    .filter(([, word]) => word.length >= 2)
}

/** 부위 글자 → 부위 열쇠(대소문자 무시). 모르면 null */
export function siteKeyOf(word: string, phrases: Phrases): string | null {
  const want = String(word ?? '').trim().toLowerCase()
  if (!want) return null
  return sitePairs(phrases).find(([, name]) => name.toLowerCase() === want)?.[0] ?? null
}

/** 부위 글: 한글(영문) — 예 '손목(wrist)' */
export const siteText = (key: string): string => `${regionLabel(key)}(${RG_EN[key] ?? key})`
