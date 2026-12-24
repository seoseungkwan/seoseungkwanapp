/**
 * 잠긴 글 안 JSON의 모양 검사(specs/phone-memo design.md 3절). 푼 값이 모양과 다르면 null: 지어내지 않는다.
 * 모양이 맞는 값만 그대로(남는 칸 없이) 돌려준다.
 */
import { diffDays, isYmd } from '@/lib/analytics/dates'
import { readFillJob, type FillJob } from '@/lib/erp/fillJob'
import { cleanDxCode, isNoteCode } from '@/lib/precheck/extras'
import type { ChartLine, ExtraNote, ExtraPick, VisitDxLine, VisitExtra } from '@/types/precheck'
import type { ErpWhy } from '@/types/erp'
import { ERP_PULL_STEPS, ERP_REPORT_STATUS, ERP_REPORT_WHY, ERP_STEPS, type ErpEnd, type ErpPull, type ErpReport, type ErpRun, type ErpWarn, type PcSay, type PhoneAbout, type PhoneAsk, type PhoneCounts, type PhoneDoneLine, type PhoneItem, type PhoneNoteEdit, type PhoneOld, type PhonePeriod, type PhonePickEdit, type PhoneRx, type PhoneSpan } from '@/types/phoneMemo'

/** 한 목록 사람 수 · 승인 목록 수 한도(도우미 명령 표 remote.all과 같다) */
export const MAX_ITEMS = 500
/** 기간 목록의 날 수 한도(REQ-19120): 불러오기 명령 claim.month의 maxDays와 같다 */
export const MAX_LIST_DAYS = 35
/** ERP 마감: 한 번에 고를 수 있는 날 수(도우미 erp.fill과 같다) */
export const MAX_ERP_DAYS = 31
/** ERP 쪽지 글 길이 한도(도우미 명령 표 erp.fill job과 같다) */
const MAX_ERP_JOB = 2_000_000
/** 메모 · 특정내역 글 한도 */
const MAX_TEXT = 4000
/** 목록 한 사람의 칸 한도. 보이기만 하는 칸은 목록을 만드는 쪽(list.ts)이 이 안으로 자른다 */
export const ITEM_LIMITS = { name: 40, rx: 200, rxCode: 20, rxName: 200, dx: 100, dxCode: 20, dxName: 200, text: MAX_TEXT, warns: 50, warn: 500, chart: 200, extraName: 200 } as const

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
/** 칸 이름이 정해 둔 것뿐인가(빠진 선택 칸은 된다) */
const onlyKeys = (x: Obj, keys: readonly string[]) => Object.keys(x).every((key) => keys.includes(key))
const isText = (x: unknown, max = MAX_TEXT): x is string => typeof x === 'string' && x.length <= max
const isDay = (x: unknown): x is string => typeof x === 'string' && isYmd(x)
/** 기간 목록의 시작 ~ 끝인가(AC-19120.2 · AC-19120.3): 있는 날짜 · 시작 < 끝 · 35일까지. 시작과 끝이 같으면 하루라 끝(to)을 싣지 않는다 */
export const isListSpan = (day: unknown, to: unknown): boolean => isDay(day) && isDay(to) && day < to && diffDays(day, to) < MAX_LIST_DAYS
/** 글의 날: 하루(to 없음) 또는 기간. 아니면 null */
const span = ({ day, to }: Obj): PhoneSpan | null => (to === undefined ? (isDay(day) ? { day } : null) : isListSpan(day, to) ? { day: day as string, to: to as string } : null)
const isCount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0
const HEX64 = /^[0-9a-f]{64}$/
const isId = (x: unknown): x is string => typeof x === 'string' && HEX64.test(x)
const PAIR = /^[0-9a-f]{64}:[0-9a-f]{64}$/
/** 특정내역 처방코드: PC 목록 코드와 같은 모양(lib/precheck/extras isNoteCode, `도수` · `a_b` · `a-b`도 된다) */
const isNote = (x: unknown): x is string => typeof x === 'string' && isNoteCode(x)
/** 넣을 상병: 그 파일의 상병 모양(cleanDxCode, 점 · 빈칸 없는 대문자). 더 긴 세부 코드가 있는 추천(more)은 고를 수 없어 짧은 모양도 보이기만 한다 */
const isDx = (x: unknown): x is string => typeof x === 'string' && cleanDxCode(x) === x
const MORE_DX = /^[0-9A-Z]{1,20}$/
const ERROR_CODE = /^E-[A-Z0-9]+(-[A-Z0-9]+)*$/
/** 폰에 보낼 수 있는 오류 번호 모양 */
export const isPhoneCode = (x: unknown): x is string => typeof x === 'string' && ERROR_CODE.test(x)
const NONCE = /^[A-Za-z0-9+/]{22}==$/
const SIG = /^[A-Za-z0-9+/]{86}==$/
const AT = /^[1-9][0-9]{0,15}$/
const ABOUT: readonly PhoneAbout[] = ['list', 'edit', 'input', 'state', 'erp', 'erpNums', 'erpFill', 'erpStop']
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

const noteEdit = (x: unknown): PhoneNoteEdit | null => (isObj(x) && onlyKeys(x, ['code', 'text']) && isNote(x.code) && isText(x.text) ? { code: x.code, text: x.text } : null)
const pickEdit = (x: unknown): PhonePickEdit | null => (isObj(x) && onlyKeys(x, ['code', 'on']) && isDx(x.code) && typeof x.on === 'boolean' ? { code: x.code, on: x.on } : null)
const pairText = (x: unknown): string | null => (typeof x === 'string' && PAIR.test(x) ? x : null)

export function readPhoneAsk(x: unknown): PhoneAsk | null {
  if (!isObj(x)) return null
  switch (x.k) {
    case 'ask':
      return onlyKeys(x, ['k', 'q']) && x.q === 'state' ? { k: 'ask', q: 'state' } : null
    case 'list': {
      const days = span(x)
      return days && onlyKeys(x, ['k', 'day', 'to', 'auto']) && (x.auto === undefined || (x.auto === true && days.to === undefined)) ? { k: 'list', ...days, ...(x.auto ? { auto: true as const } : {}) } : null
    }
    case 'edit': {
      const days = span(x)
      if (!days || !onlyKeys(x, ['k', 'day', 'to', 'id', 'memo', 'notes', 'picks']) || !isId(x.id)) return null
      if (x.memo !== undefined && !isText(x.memo)) return null
      const notes = x.notes === undefined ? undefined : list(x.notes, noteEdit, 50)
      const picks = x.picks === undefined ? undefined : list(x.picks, pickEdit, 50)
      if (notes === null || picks === null) return null
      return { k: 'edit', ...days, id: x.id, ...(x.memo === undefined ? {} : { memo: x.memo as string }), ...(notes ? { notes } : {}), ...(picks ? { picks } : {}) }
    }
    case 'input': {
      const days = span(x)
      if (!days || !onlyKeys(x, ['k', 'day', 'to', 'at', 'nonce', 'sig', 'all'])) return null
      if (typeof x.at !== 'string' || !AT.test(x.at) || typeof x.nonce !== 'string' || !NONCE.test(x.nonce) || typeof x.sig !== 'string' || !SIG.test(x.sig)) return null
      const all = list(x.all, pairText, MAX_ITEMS, 1)
      return all && { k: 'input', ...days, at: x.at, nonce: x.nonce, sig: x.sig, all }
    }
    case 'stop':
      return onlyKeys(x, ['k']) ? { k: 'stop' } : null
    case 'erp':
      return onlyKeys(x, ['k']) ? { k: 'erp' } : null
    case 'erpStop':
      return onlyKeys(x, ['k', 'id']) && isJobId(x.id) ? { k: 'erpStop', id: x.id } : null
    case 'erpDrop':
      return onlyKeys(x, ['k', 'id']) && isJobId(x.id) ? { k: 'erpDrop', id: x.id } : null
    case 'erpNums':
      return onlyKeys(x, ['k', 'from', 'to', 'kept']) && isErpSpan(x.from, x.to) && (x.kept === undefined || x.kept === true) ? { k: 'erpNums', from: x.from as string, to: x.to as string, ...(x.kept ? { kept: true as const } : {}) } : null
    case 'erpFill':
      return onlyKeys(x, ['k', 'h', 'at', 'nonce', 'sig']) && isId(x.h) && typeof x.at === 'string' && AT.test(x.at) && typeof x.nonce === 'string' && NONCE.test(x.nonce) && typeof x.sig === 'string' && SIG.test(x.sig)
        ? { k: 'erpFill', h: x.h, at: x.at, nonce: x.nonce, sig: x.sig }
        : null
    default:
      return null
  }
}

// ── PC → 폰 ──

const period = (x: unknown): PhonePeriod | null => (isObj(x) && onlyKeys(x, ['from', 'to']) && isDay(x.from) && isDay(x.to) ? { from: x.from, to: x.to } : null)

const chartLine = (x: unknown): ChartLine | null =>
  isObj(x) && onlyKeys(x, ['kind', 'text']) && (x.kind === null || CHART_KINDS.includes(x.kind as (typeof CHART_KINDS)[number])) && isText(x.text) ? { kind: x.kind as ChartLine['kind'], text: x.text } : null

function extraNote(x: unknown): ExtraNote | null {
  if (!isObj(x) || !onlyKeys(x, ['code', 'name', 'text', 'inBit', 'sent', 'made', 'auto']) || !isNote(x.code) || !isText(x.name, ITEM_LIMITS.extraName) || !isText(x.text)) return null
  if ((x.inBit !== undefined && !isText(x.inBit)) || (x.made !== undefined && !isText(x.made)) || (x.sent !== undefined && x.sent !== true) || (x.auto !== undefined && x.auto !== true)) return null
  return x as ExtraNote
}
function extraPick(x: unknown): ExtraPick | null {
  if (!isObj(x) || !onlyKeys(x, ['code', 'name', 'n', 'more', 'on', 'sent']) || !isText(x.name, ITEM_LIMITS.extraName) || !isCount(x.n) || typeof x.on !== 'boolean') return null
  if (!(x.more === true ? typeof x.code === 'string' && MORE_DX.test(x.code) : isDx(x.code))) return null
  if ((x.more !== undefined && x.more !== true) || (x.sent !== undefined && x.sent !== true)) return null
  return x as ExtraPick
}
function visitExtra(x: unknown): VisitExtra | null {
  if (!isObj(x) || !onlyKeys(x, ['medicaid', 'notes', 'picks']) || typeof x.medicaid !== 'boolean') return null
  const notes = list(x.notes, extraNote, 50)
  const picks = list(x.picks, extraPick, 100)
  return notes && picks && { medicaid: x.medicaid, notes, picks }
}

const rxLine = (x: unknown): PhoneRx | null =>
  isObj(x) && onlyKeys(x, ['code', 'proc', 'name', 'qty', 'benefit']) && (x.code === undefined || isText(x.code, ITEM_LIMITS.rxCode)) && (x.proc === undefined || x.proc === true) && isText(x.name, ITEM_LIMITS.rxName) && (x.qty === null || Number.isFinite(x.qty)) && typeof x.benefit === 'boolean' ? { ...(x.code === undefined ? {} : { code: x.code }), ...(x.proc ? { proc: true as const } : {}), name: x.name, qty: x.qty as number | null, benefit: x.benefit } : null
const DX_MAINS: readonly unknown[] = [true, false, 'x', null]
const dxLine = (x: unknown): VisitDxLine | null =>
  isObj(x) && onlyKeys(x, ['c', 'n', 'm']) && isText(x.c, ITEM_LIMITS.dxCode) && isText(x.n, ITEM_LIMITS.dxName) && DX_MAINS.includes(x.m) ? { c: x.c, n: x.n, m: x.m as VisitDxLine['m'] } : null
const oldMemo = (x: unknown): PhoneOld | null => (isObj(x) && onlyKeys(x, ['how', 'text']) && (x.how === 'replace' || x.how === 'append') && isText(x.text) ? { how: x.how, text: x.text } : null)

const ITEM_KEYS = ['id', 'c', 'name', 'date', 'rx', 'dx', 'old', 'memo', 'only', 'on', 'warns', 'extra', 'today', 'manual', 'chart'] as const
/** 목록 한 사람. 모양이 틀리면 null(PC Worker는 이 검사를 지나지 못한 사람을 목록에서 빼고 확인 필요로 센다) */
export function readPhoneItem(x: unknown): PhoneItem | null {
  if (!isObj(x) || !onlyKeys(x, ITEM_KEYS) || !isId(x.id) || !isId(x.c) || !isText(x.name, ITEM_LIMITS.name) || !isDay(x.date) || !isText(x.memo)) return null
  if (typeof x.only !== 'boolean' || typeof x.on !== 'boolean' || typeof x.today !== 'boolean' || typeof x.manual !== 'boolean') return null
  const warns = list(x.warns, (w) => (isText(w, ITEM_LIMITS.warn) ? w : null), ITEM_LIMITS.warns)
  const chart = list(x.chart, chartLine, ITEM_LIMITS.chart)
  const extra = x.extra === undefined ? undefined : visitExtra(x.extra)
  const rx = list(x.rx, rxLine, ITEM_LIMITS.rx)
  const dx = list(x.dx, dxLine, ITEM_LIMITS.dx)
  const old = x.old === undefined ? undefined : oldMemo(x.old)
  if (!warns || !chart || !rx || !dx || extra === null || old === null) return null
  return { id: x.id, c: x.c, name: x.name, date: x.date, rx, dx, ...(old ? { old } : {}), memo: x.memo, only: x.only, on: x.on, warns, ...(extra ? { extra } : {}), today: x.today, manual: x.manual, chart }
}

const counts = (x: unknown): PhoneCounts | null => (isObj(x) && onlyKeys(x, ['go', 'check', 'done']) && isCount(x.go) && isCount(x.check) && isCount(x.done) ? { go: x.go, check: x.check, done: x.done } : null)
const doneLine = (x: unknown): PhoneDoneLine | null =>
  isObj(x) && onlyKeys(x, ['id', 'name', 'date', 'reason']) && isId(x.id) && isText(x.name, 40) && isDay(x.date) && isText(x.reason, 500) ? { id: x.id, name: x.name, date: x.date, reason: x.reason } : null

// ── ERP 마감(specs/phone-erp design.md 2절) ──

/** 고를 수 있는 기간인가: 있는 날짜 · 시작 ≤ 끝 · 31일까지 */
export const isErpSpan = (from: unknown, to: unknown): boolean => isDay(from) && isDay(to) && from <= to && diffDays(from, to) < MAX_ERP_DAYS

const oneOf = <T extends string>(all: readonly T[], x: unknown): x is T => (all as readonly unknown[]).includes(x)
/** 쪽지 이름표(fillJob.ts id와 같은 길이) */
const isJobId = (x: unknown): x is string => isText(x, 64) && x !== ''
const isMs = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) > 0

/** 채우는 중 하나. 도우미 답(erp.fillState)을 볼 때도 쓴다 */
export function readErpRun(x: unknown): ErpRun | null {
  if (!isObj(x) || !onlyKeys(x, ['id', 'from', 'to', 'days', 'i', 'of', 'day', 'step']) || !isJobId(x.id) || !isErpSpan(x.from, x.to)) return null
  if (!isCount(x.days) || !isCount(x.i) || !isCount(x.of) || x.i > x.of || x.of > MAX_ERP_DAYS || x.days > MAX_ERP_DAYS) return null
  if (!(x.day === null || isDay(x.day)) || !oneOf(ERP_STEPS, x.step)) return null
  return { id: x.id, from: x.from as string, to: x.to as string, days: x.days, i: x.i, of: x.of, day: x.day, step: x.step }
}

const erpReport = (x: unknown): ErpReport | null =>
  isObj(x) && onlyKeys(x, ['s', 'days', 'cells', 'skipped', 'failed', 'missed', 'why']) && oneOf(ERP_REPORT_STATUS, x.s) && oneOf(ERP_REPORT_WHY, x.why) && isCount(x.days) && isCount(x.cells) && isCount(x.skipped) && isCount(x.failed) && isCount(x.missed)
    ? { s: x.s, days: x.days, cells: x.cells, skipped: x.skipped, failed: x.failed, missed: x.missed, why: x.why }
    : null

/** 끝 하나. report가 null이면 결과 모름 */
export function readErpEnd(x: unknown): ErpEnd | null {
  if (!isObj(x) || !onlyKeys(x, ['id', 'at', 'from', 'to', 'days', 'blank', 'report']) || !isJobId(x.id) || !isMs(x.at) || !isErpSpan(x.from, x.to) || !isCount(x.days) || !isCount(x.blank)) return null
  const report = x.report === null ? null : erpReport(x.report)
  if (x.report !== null && report === null) return null
  return { id: x.id, at: x.at, from: x.from as string, to: x.to as string, days: x.days, blank: x.blank, report }
}

/** 의사랑에서 받는 중 하나. 도우미 답(uis.phone.state)을 볼 때도 쓴다 */
export function readErpPull(x: unknown): ErpPull | null {
  if (!isObj(x) || !onlyKeys(x, ['id', 'from', 'to', 'i', 'of', 'day', 'step']) || !isJobId(x.id) || !isErpSpan(x.from, x.to) || !oneOf(ERP_PULL_STEPS, x.step)) return null
  if (!isCount(x.i) || !isCount(x.of) || x.i < 1 || x.i > x.of || x.of > MAX_ERP_DAYS || !isDay(x.day) || x.day < (x.from as string) || x.day > (x.to as string)) return null
  return { id: x.id, from: x.from as string, to: x.to as string, i: x.i, of: x.of, day: x.day, step: x.step }
}

type UisNow = NonNullable<Extract<PcSay, { k: 'erpState' }>['uis']>
function uisNow(x: unknown): UisNow | null {
  if (!isObj(x) || !onlyKeys(x, ['pull', 'ready'])) return null
  const pull = x.pull === null ? null : readErpPull(x.pull)
  if (x.pull !== null && pull === null) return null
  if (x.ready === null) return { pull, ready: null }
  const ready = x.ready
  return isObj(ready) && onlyKeys(ready, ['id', 'from', 'to']) && isJobId(ready.id) && isErpSpan(ready.from, ready.to) ? { pull, ready: { id: ready.id, from: ready.from as string, to: ready.to as string } } : null
}

/** 폰이 그리고 서명할 쪽지 글: 비트나 의사랑 쪽지 · 31일까지. 아니면 null */
export function readErpJob(text: unknown): FillJob | null {
  if (!isText(text, MAX_ERP_JOB)) return null
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  const job = readFillJob(raw)
  return job && isErpSpan(job.days[0].date, job.days[job.days.length - 1].date) ? job : null
}

const ERP_WHYS: readonly ErpWhy[] = ['unpicked', 'unknown', 'missing', 'none', 'direct']

export type ErpSheet = { from: string; to: string; job: string; whys: (ErpWhy | null)[][]; warns: ErpWarn[] }
/** 기간 · 쪽지 글 · 비운 까닭 · 확인할 것이 서로 맞는가. 의사랑 도우미 답(uis.phone.sheet)을 볼 때도 쓴다 */
export function readErpSheet(x: Record<string, unknown>): ErpSheet | null {
  if (!isErpSpan(x.from, x.to)) return null
  const [from, to] = [x.from as string, x.to as string]
  const job = readErpJob(x.job)
  if (!job || job.days.some(({ date }) => date < from || date > to) || !Array.isArray(x.whys) || x.whys.length !== job.days.length) return null
  // 까닭은 빈칸에만 붙는다
  const whys: (ErpWhy | null)[][] = []
  for (const [d, row] of (x.whys as unknown[]).entries()) {
    if (!Array.isArray(row) || row.length !== job.cells.length) return null
    if (!row.every((why, i) => why === null || (oneOf(ERP_WHYS, why) && job.days[d].values[i] === null))) return null
    whys.push([...(row as (ErpWhy | null)[])])
  }
  const dates = new Set(job.days.map((day) => day.date))
  const warns = list(x.warns, (w): ErpWarn | null => (isObj(w) && onlyKeys(w, ['date', 'text']) && typeof w.date === 'string' && dates.has(w.date) && isText(w.text, 500) ? { date: w.date, text: w.text } : null))
  return warns && { from, to, job: x.job as string, whys, warns }
}

function erpNums(x: Obj): PcSay | null {
  if (!onlyKeys(x, ['k', 'from', 'to', 'job', 'whys', 'warns', 'notes', 'uis'])) return null
  const { uis } = x
  if (uis !== undefined && !(isObj(uis) && onlyKeys(uis, ['id', 'at']) && isJobId(uis.id) && isMs(uis.at))) return null
  const sheet = readErpSheet(x)
  // 의사랑 쪽지에는 받기 이름표가 늘 붙고, 비트 쪽지에는 붙지 않는다
  if (sheet && (readErpJob(sheet.job)?.source === 'uisarang') !== (uis !== undefined)) return null
  const notes = list(x.notes, (note) => (isText(note, 500) ? note : null), 50)
  return sheet && notes && { k: 'erpNums', ...sheet, notes, ...(uis === undefined ? {} : { uis: { id: uis.id as string, at: uis.at as number } }) }
}

export function readPcSay(x: unknown): PcSay | null {
  if (!isObj(x)) return null
  switch (x.k) {
    case 'state': {
      if (!onlyKeys(x, ['k', 'period', 'institution', 'ready', 'opens', 'always']) || !isText(x.institution, 20) || typeof x.ready !== 'boolean') return null
      if ((x.opens !== undefined && x.opens !== true) || (x.always !== undefined && x.always !== true)) return null
      const p = x.period === null ? null : period(x.period)
      if (x.period !== null && p === null) return null
      return { k: 'state', period: p, institution: x.institution, ready: x.ready, ...(x.opens ? { opens: true as const } : {}), ...(x.always ? { always: true as const } : {}) }
    }
    case 'list': {
      const days = span(x)
      if (!days || !onlyKeys(x, ['k', 'day', 'to', 'items', 'counts'])) return null
      const items = list(x.items, readPhoneItem)
      const c = counts(x.counts)
      return items && c && { k: 'list', ...days, items, counts: c }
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
    case 'bye':
      return onlyKeys(x, ['k', 'always']) && x.always === true ? { k: 'bye', always: true } : null
    case 'erpState': {
      if (!onlyKeys(x, ['k', 'institution', 'hospital', 'code', 'run', 'end', 'uis']) || !isText(x.institution, 20) || !isText(x.hospital, 60) || !(x.code === null || isPhoneCode(x.code))) return null
      const run = x.run === null ? null : readErpRun(x.run)
      const end = x.end === null ? null : readErpEnd(x.end)
      if ((x.run !== null && run === null) || (x.end !== null && end === null)) return null
      const uis = x.uis === undefined ? undefined : uisNow(x.uis)
      if (uis === null) return null
      return { k: 'erpState', institution: x.institution, hospital: x.hospital, code: x.code, run, end, ...(uis ? { uis } : {}) }
    }
    case 'erpPull': {
      const pull = onlyKeys(x, ['k', 'pull']) ? readErpPull(x.pull) : null
      return pull && { k: 'erpPull', pull }
    }
    case 'erpNums':
      return erpNums(x)
    case 'erpRun': {
      const run = onlyKeys(x, ['k', 'run']) ? readErpRun(x.run) : null
      return run && { k: 'erpRun', run }
    }
    case 'erpEnd': {
      const end = onlyKeys(x, ['k', 'end']) ? readErpEnd(x.end) : null
      return end && { k: 'erpEnd', end }
    }
    default:
      return null
  }
}
