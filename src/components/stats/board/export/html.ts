import type { BoardPeriodKey, ItemId, TemplateId } from '@/types/statsBoard'
import type { BoardData } from '../collect'

// 받는 HTML 한 장(spec stats-board AC-10022.1 · AC-10022.2, design.md §9 받기 (4) · 위험 7).
// <!doctype html> 한 장에 <style> · <div id="board-root"> · <script type="application/json" id="board-data"> · <script>보기 꾸러미를 넣는다.
// 자료 글은 '<'를 모두 <로 바꿔(JSON.parse로는 같은 값) script를 벗어나지 못한다. 꾸러미 · CSS 안 '</script' · '</style' · '<!--'도 벗어나지 못하게 바꾼다.
// 폰 전용 모양을 만들지 않는다(viewport meta 없음 — 폰에서도 PC 화면 그대로). 담는 것은 기간마다 합계(BoardData)뿐이다(AC-10024.1)
// 받은 파일도 앱처럼 어두운 모양으로 연다: 앱 CSS의 :root(어두운 값)가 그대로 걸리고, 인쇄하면 인쇄 블록의 밝은 값이라 흰 종이다(ui-glow AC-17102.6, 사용자 2026-12-20 "받은파일도 테마 맞추고").
// 앱 CSS의 선 긋기(data-draw, ui-draw)도 함께 담기지만, 카드가 보일 때 .gl 전환(anim.ts)이 같은 값을 이기므로 받은 파일 선은 지금처럼 긋는다(크롬에서 되감김 없음 확인)

export const MAX_BYTES = 5 * 1024 * 1024
/** 5MB를 넘으면 코드 나눔을 이만큼만 남긴다 */
export const KEEP_CODES = 30

export type ExportPayload = {
  v: 1
  template: { id: TemplateId; name: string; items: ItemId[] }
  /** 처음 여는 기간(보고 기간) */
  start: BoardPeriodKey
  periods: BoardData[]
  /** 대문자 코드 → 이름(화면이 준 것) */
  codeNames: Record<string, string>
  /** 코드를 줄였으면 남긴 대문자 코드, 아니면 null */
  keep: string[] | null
  /**
   * 받은 때 원장님 체크 칸에서 뺀 원장님 이름(REQ-10044 AC-10044.7, 없으면 []). download.ts는 늘 싣고, 칸이 없는 옛 파일은 꾸러미(viewer.tsx)가 []로 읽는다.
   * 이 기능 전에 만든 자료 모양(시험 · e2e)도 그대로 받으려고 타입에서는 빠질 수 있게 둔다 — 없으면 빈 목록
   */
  skip?: string[]
  /**
   * 받은 때 원장님 탭 묶음 고르기에서 고른 묶음(카드 id → 이름 배열, REQ-10053 AC-10053.15). download.ts는 늘 싣고(파일에 담는 기간들의 묶음 이름에 있는
   * 이름만), 칸이 없는 옛 파일은 꾸러미(viewer.tsx)가 {}로 읽는다. 묶음 이름은 코드가 아니라 mapCodes가 꼬리를 붙이지 않고 그대로 옮긴다
   */
  picks?: Record<ItemId, string[]>
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

const LINE_SEP = new RegExp(String.fromCharCode(0x2028), 'g')
const PARA_SEP = new RegExp(String.fromCharCode(0x2029), 'g')

/** script 안에 둘 JSON: '<' · U+2028 · U+2029를 \u 글로 */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(LINE_SEP, '\\u2028').replace(PARA_SEP, '\\u2029')
}

// 파일 안에서는 처방 코드 · 원장님 코드를 'code:' · 'd:'를 붙여 담는다(숫자만인 약 코드 · 원장님 코드가 차트번호 모양 검사에 걸리지 않게 — 저장본 검사와 같은 규칙).
// 꾸러미(viewer.tsx)가 읽을 때 떼어 모델에는 원래 코드가 간다
const CODE = 'code:'
const DOC = 'd:'
const packCode = (code: string) => `${CODE}${code}`
const packDoc = (code: string) => `${DOC}${code}`
const unpackCode = (code: string) => (code.startsWith(CODE) ? code.slice(CODE.length) : code)
const unpackDoc = (code: string) => (code.startsWith(DOC) ? code.slice(DOC.length) : code)

function mapCodes(payload: ExportPayload, code: (one: string) => string, doc: (one: string) => string): ExportPayload {
  return {
    ...payload,
    periods: payload.periods.map((data) => ({
      ...data,
      clinic: {
        ...data.clinic,
        doctors: data.clinic.doctors.map((one) => ({ ...one, code: doc(one.code) })),
        groups: data.clinic.groups.map((group) => ({ ...group, codes: group.codes.map(code) })),
      },
    })),
    codeNames: Object.fromEntries(Object.entries(payload.codeNames).map(([key, name]) => [code(key), name])),
    keep: payload.keep === null ? null : payload.keep.map(code),
  }
}
/** 파일에 담을 모양(코드에 꼬리 붙임) */
export const packPayload = (payload: ExportPayload): ExportPayload => mapCodes(payload, packCode, packDoc)
/** 파일에서 읽은 모양 → 화면 모양(꼬리 뗌) */
export const unpackPayload = (payload: ExportPayload): ExportPayload => mapCodes(payload, unpackCode, unpackDoc)

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export type HtmlParts = { title: string; css: string; script: string; payload: ExportPayload; rootClass?: string }

export function buildHtml({ title, css, script, payload, rootClass = '' }: HtmlParts): string {
  const safeCss = css.replace(/<\/style/gi, '<\\/style').replace(/<!--/g, '<\\!--')
  const safeScript = script.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')
  const cls = rootClass.trim() === '' ? '' : ` class="${escapeHtml(rootClass.trim())}"`
  return [
    '<!doctype html>',
    `<html lang="ko"${cls}>`,
    '<head>',
    '<meta charset="utf-8">',
    `<title>${escapeHtml(title)}</title>`,
    `<style>${safeCss}</style>`,
    '</head>',
    '<body>',
    '<div id="board-root" class="app-ui"></div>',
    `<script type="application/json" id="board-data">${jsonForScript(packPayload(payload))}</script>`,
    `<script>${safeScript}</script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n')
}

// ── 5MB 넘을 때: 코드 나눔을 상위 코드만 ────────────────────────
// 코드 나눔 = 'code:X' 열쇠(byRx · amounts · names 등), key가 'code:X'인 줄, ['code:X', …] 줄, 그리고 code 칸이 그 코드인 줄(매출 코드 합 등).
// 코드마다 그 아래 숫자를 모두 더한 크기로 줄 세워 상위만 남기고 나머지 나눔을 지운다. 묶음 · 합계 · 원장님(clinic)은 건드리지 않는다

const CODE_KEY = /^code:(.+)$/
const upper = (code: string) => code.trim().toUpperCase()
type Json = unknown

function prefixed(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const hit = CODE_KEY.exec(text)
  return hit === null ? null : upper(hit[1]!)
}

/** 'code:' 꼴로 나온 코드 모두 */
function findCodes(value: Json, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) findCodes(item, into)
    return
  }
  if (value === null || typeof value !== 'object') {
    const code = prefixed(value)
    if (code !== null) into.add(code)
    return
  }
  for (const [key, inner] of Object.entries(value)) {
    const code = prefixed(key)
    if (code !== null) into.add(code)
    findCodes(inner, into)
  }
}

/** 줄 하나가 어느 코드의 줄인가(아니면 null) */
function itemCode(item: Json, known: ReadonlySet<string>): string | null {
  if (Array.isArray(item)) return prefixed(item[0])
  if (item === null || typeof item !== 'object') return null
  const row = item as Record<string, unknown>
  const byKey = prefixed(row.key)
  if (byKey !== null) return byKey
  if (typeof row.code === 'string') {
    const code = prefixed(row.code) ?? upper(row.code)
    return known.has(code) ? code : null
  }
  return null
}

function total(value: Json): number {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.abs(value) : 0
  if (Array.isArray(value)) return value.reduce<number>((sum, item) => sum + total(item), 0)
  if (value !== null && typeof value === 'object') return Object.values(value).reduce<number>((sum, item) => sum + total(item), 0)
  return 0
}

function score(value: Json, known: ReadonlySet<string>, into: Map<string, number>): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      const code = itemCode(item, known)
      if (code !== null) into.set(code, (into.get(code) ?? 0) + 1 + total(item))
      else score(item, known, into)
    }
    return
  }
  if (value === null || typeof value !== 'object') return
  for (const [key, inner] of Object.entries(value)) {
    const code = prefixed(key)
    if (code !== null) into.set(code, (into.get(code) ?? 0) + 1 + total(inner))
    else score(inner, known, into)
  }
}

function prune(value: Json, known: ReadonlySet<string>, keep: ReadonlySet<string>): Json {
  if (Array.isArray(value)) {
    return value
      .filter((item) => {
        const code = itemCode(item, known)
        return code === null || keep.has(code)
      })
      .map((item) => prune(item, known, keep))
  }
  if (value === null || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, inner] of Object.entries(value)) {
    const code = prefixed(key)
    if (code !== null && !keep.has(code)) continue
    out[key] = prune(inner, known, keep)
  }
  return out
}

export type Trimmed = { periods: BoardData[]; trimmed: boolean; keep: string[] | null }

/** 코드 나눔을 큰 차례 상위 n코드만 남긴다(기간 모두 같은 코드). n개 이하면 그대로 */
export function trimCodes(periods: readonly BoardData[], n: number = KEEP_CODES): Trimmed {
  const known = new Set<string>()
  for (const data of periods) findCodes(data.slices, known)
  if (known.size <= n) return { periods: [...periods], trimmed: false, keep: null }
  const sizes = new Map<string, number>()
  for (const data of periods) score(data.slices, known, sizes)
  const keep = [...known]
    .sort((a, b) => (sizes.get(b) ?? 0) - (sizes.get(a) ?? 0) || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, n)
  const keepSet = new Set(keep)
  return {
    periods: periods.map((data) => ({ ...data, slices: prune(data.slices, known, keepSet) as BoardData['slices'] })),
    trimmed: true,
    keep,
  }
}
