/**
 * 잠긴 글 안 JSON의 모양 검사(specs/phone-memo design.md 3절). 푼 값이 모양과 다르면 null: 지어내지 않는다.
 * 모양이 맞는 값만 그대로(남는 칸 없이) 돌려준다.
 */
import { isYmd } from '@/lib/analytics/dates'
import type { ChartLine, ExtraNote, ExtraPick, VisitExtra } from '@/types/precheck'
import type { PcSay, PhoneAbout, PhoneAsk, PhoneCounts, PhoneDoneLine, PhoneItem, PhoneNoteEdit, PhonePeriod, PhonePickEdit } from '@/types/phoneMemo'

/** 한 목록 사람 수 · 승인 목록 수 한도(도우미 명령 표 remote.all과 같다) */
export const MAX_ITEMS = 500
/** 메모 · 특정내역 글 한도 */
const MAX_TEXT = 4000

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
/** 칸 이름이 정해 둔 것뿐인가(빠진 선택 칸은 된다) */
const onlyKeys = (x: Obj, keys: readonly string[]) => Object.keys(x).every((key) => keys.includes(key))
const isText = (x: unknown, max = MAX_TEXT): x is string => typeof x === 'string' && x.length <= max
const isDay = (x: unknown): x is string => typeof x === 'string' && isYmd(x)
const isCount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0
const HEX64 = /^[0-9a-f]{64}$/
const isId = (x: unknown): x is string => typeof x === 'string' && HEX64.test(x)
const PAIR = /^[0-9a-f]{64}:[0-9a-f]{64}$/
const CODE = /^[A-Za-z0-9.]{1,20}$/
const isCode = (x: unknown): x is string => typeof x === 'string' && CODE.test(x)
const ERROR_CODE = /^E-[A-Z0-9]+(-[A-Z0-9]+)*$/
const NONCE = /^[A-Za-z0-9+/]{22}==$/
const SIG = /^[A-Za-z0-9+/]{86}==$/
const AT = /^[1-9][0-9]{0,15}$/
const ABOUT: readonly PhoneAbout[] = ['list', 'edit', 'input', 'state']
const CHART_KINDS = ['subj', 'exam', 'dx', 'img', 'proc', 'rx', 'plan'] as const

function list<T>(x: unknown, read: (row: unknown) => T | null, max = MAX_ITEMS, min = 0): T[] | null {
  if (!Array.isArray(x) || x.length < min || x.length > max) return null
  const out: T[] = []
  for (const row of x) {
    const value = read(row)
    if (value === null) return null
    out.push(value)
  }
  return out
}

// ── 폰 → PC ──

const noteEdit = (x: unknown): PhoneNoteEdit | null => (isObj(x) && onlyKeys(x, ['code', 'text']) && isCode(x.code) && isText(x.text) ? { code: x.code, text: x.text } : null)
const pickEdit = (x: unknown): PhonePickEdit | null => (isObj(x) && onlyKeys(x, ['code', 'on']) && isCode(x.code) && typeof x.on === 'boolean' ? { code: x.code, on: x.on } : null)
const pairText = (x: unknown): string | null => (typeof x === 'string' && PAIR.test(x) ? x : null)

export function readPhoneAsk(x: unknown): PhoneAsk | null {
  if (!isObj(x)) return null
  switch (x.k) {
    case 'ask':
      return onlyKeys(x, ['k', 'q']) && x.q === 'state' ? { k: 'ask', q: 'state' } : null
    case 'list':
      return onlyKeys(x, ['k', 'day']) && isDay(x.day) ? { k: 'list', day: x.day } : null
    case 'edit': {
      if (!onlyKeys(x, ['k', 'day', 'id', 'memo', 'notes', 'picks']) || !isDay(x.day) || !isId(x.id)) return null
      if (x.memo !== undefined && !isText(x.memo)) return null
      const notes = x.notes === undefined ? undefined : list(x.notes, noteEdit, 50)
      const picks = x.picks === undefined ? undefined : list(x.picks, pickEdit, 50)
      if (notes === null || picks === null) return null
      return { k: 'edit', day: x.day, id: x.id, ...(x.memo === undefined ? {} : { memo: x.memo as string }), ...(notes ? { notes } : {}), ...(picks ? { picks } : {}) }
    }
    case 'input': {
      if (!onlyKeys(x, ['k', 'day', 'at', 'nonce', 'sig', 'all']) || !isDay(x.day)) return null
      if (typeof x.at !== 'string' || !AT.test(x.at) || typeof x.nonce !== 'string' || !NONCE.test(x.nonce) || typeof x.sig !== 'string' || !SIG.test(x.sig)) return null
      const all = list(x.all, pairText, MAX_ITEMS, 1)
      return all && { k: 'input', day: x.day, at: x.at, nonce: x.nonce, sig: x.sig, all }
    }
    case 'stop':
      return onlyKeys(x, ['k']) ? { k: 'stop' } : null
    default:
      return null
  }
}

// ── PC → 폰 ──

const period = (x: unknown): PhonePeriod | null => (isObj(x) && onlyKeys(x, ['from', 'to']) && isDay(x.from) && isDay(x.to) ? { from: x.from, to: x.to } : null)

const chartLine = (x: unknown): ChartLine | null =>
  isObj(x) && onlyKeys(x, ['kind', 'text']) && (x.kind === null || CHART_KINDS.includes(x.kind as (typeof CHART_KINDS)[number])) && isText(x.text) ? { kind: x.kind as ChartLine['kind'], text: x.text } : null

function extraNote(x: unknown): ExtraNote | null {
  if (!isObj(x) || !onlyKeys(x, ['code', 'name', 'text', 'inBit', 'sent', 'made', 'auto']) || !isCode(x.code) || !isText(x.name, 200) || !isText(x.text)) return null
  if ((x.inBit !== undefined && !isText(x.inBit)) || (x.made !== undefined && !isText(x.made)) || (x.sent !== undefined && x.sent !== true) || (x.auto !== undefined && x.auto !== true)) return null
  return x as ExtraNote
}
function extraPick(x: unknown): ExtraPick | null {
  if (!isObj(x) || !onlyKeys(x, ['code', 'name', 'n', 'more', 'on', 'sent']) || !isCode(x.code) || !isText(x.name, 200) || !isCount(x.n) || typeof x.on !== 'boolean') return null
  if ((x.more !== undefined && x.more !== true) || (x.sent !== undefined && x.sent !== true)) return null
  return x as ExtraPick
}
function visitExtra(x: unknown): VisitExtra | null {
  if (!isObj(x) || !onlyKeys(x, ['medicaid', 'notes', 'picks']) || typeof x.medicaid !== 'boolean') return null
  const notes = list(x.notes, extraNote, 50)
  const picks = list(x.picks, extraPick, 100)
  return notes && picks && { medicaid: x.medicaid, notes, picks }
}

const ITEM_KEYS = ['id', 'c', 'name', 'date', 'rx', 'memo', 'only', 'on', 'warns', 'extra', 'today', 'manual', 'chart'] as const
function phoneItem(x: unknown): PhoneItem | null {
  if (!isObj(x) || !onlyKeys(x, ITEM_KEYS) || !isId(x.id) || !isId(x.c) || !isText(x.name, 40) || !isDay(x.date) || !isText(x.rx, 2000) || !isText(x.memo)) return null
  if (typeof x.only !== 'boolean' || typeof x.on !== 'boolean' || typeof x.today !== 'boolean' || typeof x.manual !== 'boolean') return null
  const warns = list(x.warns, (w) => (isText(w, 500) ? w : null), 50)
  const chart = list(x.chart, chartLine, 200)
  const extra = x.extra === undefined ? undefined : visitExtra(x.extra)
  if (!warns || !chart || extra === null) return null
  return { id: x.id, c: x.c, name: x.name, date: x.date, rx: x.rx, memo: x.memo, only: x.only, on: x.on, warns, ...(extra ? { extra } : {}), today: x.today, manual: x.manual, chart }
}

const counts = (x: unknown): PhoneCounts | null => (isObj(x) && onlyKeys(x, ['go', 'check', 'done']) && isCount(x.go) && isCount(x.check) && isCount(x.done) ? { go: x.go, check: x.check, done: x.done } : null)
const doneLine = (x: unknown): PhoneDoneLine | null =>
  isObj(x) && onlyKeys(x, ['id', 'name', 'date', 'reason']) && isId(x.id) && isText(x.name, 40) && isDay(x.date) && isText(x.reason, 500) ? { id: x.id, name: x.name, date: x.date, reason: x.reason } : null

export function readPcSay(x: unknown): PcSay | null {
  if (!isObj(x)) return null
  switch (x.k) {
    case 'state': {
      if (!onlyKeys(x, ['k', 'period', 'institution', 'ready']) || !isText(x.institution, 20) || typeof x.ready !== 'boolean') return null
      const p = x.period === null ? null : period(x.period)
      if (x.period !== null && p === null) return null
      return { k: 'state', period: p, institution: x.institution, ready: x.ready }
    }
    case 'list': {
      if (!onlyKeys(x, ['k', 'day', 'items', 'counts']) || !isDay(x.day)) return null
      const items = list(x.items, phoneItem)
      const c = counts(x.counts)
      return items && c && { k: 'list', day: x.day, items, counts: c }
    }
    case 'run': {
      if (!onlyKeys(x, ['k', 'order', 'done', 'total']) || !isCount(x.done) || !isCount(x.total) || x.done > x.total) return null
      const order = list(x.order, (id) => (isId(id) ? id : null))
      return order && { k: 'run', order, done: x.done, total: x.total }
    }
    case 'done': {
      if (!onlyKeys(x, ['k', 'entered', 'lines', 'stopped', 'code', 'left']) || !isCount(x.entered) || typeof x.stopped !== 'boolean' || !isCount(x.left)) return null
      if (x.code !== null && !(typeof x.code === 'string' && ERROR_CODE.test(x.code))) return null
      const lines = list(x.lines, doneLine)
      return lines && { k: 'done', entered: x.entered, lines, stopped: x.stopped, code: x.code, left: x.left }
    }
    case 'error':
      return onlyKeys(x, ['k', 'code', 'about']) && typeof x.code === 'string' && ERROR_CODE.test(x.code) && ABOUT.includes(x.about as PhoneAbout)
        ? { k: 'error', code: x.code, about: x.about as PhoneAbout }
        : null
    default:
      return null
  }
}
