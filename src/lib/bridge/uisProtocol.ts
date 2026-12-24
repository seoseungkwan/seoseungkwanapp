// 의사랑 도우미 창구의 말 검사(spec uis-helper design.md 2절) [환자 자료 구역]. 명령 표는 uisCommands.json, 답 모양은 types/uisDoor.ts.
// 환자 자료 조각(data)은 글자인지만 보고 풀지 않는다. 화면으로 가는 답은 여기 적은 칸만 있는 것만 받는다(모르는 칸이 하나라도 있으면 거절)
import { isYmd } from '@/lib/analytics/dates'
import { isErpSpan, readErpJob, readErpPull, readErpSheet } from '@/lib/phoneMemo/messages'
import type { UisCommandName, UisReplies, UisState } from '@/types/uisDoor'
import { isErpFillState } from './closingResult'
import { isErrorCode, isPhoneReply, isRecord } from './protocol'
import commands from './uisCommands.json'

type Entry = { patient: boolean; send?: boolean }
type Rec = Record<string, unknown>
/** 통로가 스스로 하는 명령 둘(화면 · Worker가 부르면 거절) */
type Handshake = 'hello' | 'uis.pair'
export type UisStreamCommand = 'uis.pull.next' | 'uis.store.load'
export type UisSendCommand = 'uis.store.save' | 'uis.erp.codes.save'
/** 답이 result 하나인 숫자 · 상태 명령 */
export type UisCallCommand = Exclude<UisCommandName, Handshake | UisStreamCommand | UisSendCommand>
export type UisReplyKind = 'handshake' | 'stream' | 'send' | 'call'

const TABLE = commands.commands as Record<string, Entry>
const HANDSHAKE: ReadonlySet<string> = new Set<Handshake>(['hello', 'uis.pair'])

/** 명령의 답 종류. 모르는 명령이면 null */
export function uisReplyKind(cmd: unknown): UisReplyKind | null {
  if (typeof cmd !== 'string' || !Object.hasOwn(TABLE, cmd)) return null
  if (HANDSHAKE.has(cmd)) return 'handshake'
  if (TABLE[cmd].send === true) return 'send'
  return TABLE[cmd].patient ? 'stream' : 'call'
}

const only = (x: unknown, keys: readonly string[]): x is Rec =>
  isRecord(x) && keys.every((k) => Object.hasOwn(x, k)) && Object.keys(x).every((k) => keys.includes(k))
const isInt = (x: unknown, min: number, max: number): x is number => Number.isSafeInteger(x) && (x as number) >= min && (x as number) <= max
const isBool = (x: unknown): x is boolean => typeof x === 'boolean'
const isDay = (x: unknown): x is string => typeof x === 'string' && isYmd(x)
const oneOf = (x: unknown, values: readonly unknown[]) => values.includes(x)
const isText = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max
const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/
const PULL_ID = /^[0-9a-f]{32}$/
const STORE_NAME = /^(?:m-\d{4}-(?:0[1-9]|1[0-2])|people|rsv|marks|index)$/
const MAX_RUNS = 500

/** hello: 정확히 세 칸 */
export function isUisHello(x: unknown): x is UisReplies['hello'] {
  return (
    only(x, ['helperVersion', 'protocol', 'link']) &&
    typeof x.helperVersion === 'string' &&
    VERSION.test(x.helperVersion) &&
    x.protocol === commands.protocol &&
    x.link === 'direct'
  )
}

export const isUisPaired = (x: unknown): x is UisReplies['uis.pair'] => only(x, ['paired']) && x.paired === true
const KEY = /^(?:[0-9a-f]{64})?$/
/** 올리기 열쇠 답: 빈 글자나 16진 64자 */
export const isUisKey = (x: unknown): x is UisReplies['uis.key'] => only(x, ['key']) && typeof x.key === 'string' && KEY.test(x.key)
export const isUisSaved = (x: unknown): x is { saved: true } => only(x, ['saved']) && x.saved === true

function isAuto(x: unknown): boolean {
  return (
    only(x, ['on', 'hour', 'minute', 'days', 'which', 'missed']) &&
    isBool(x.on) &&
    isInt(x.hour, 0, 23) &&
    isInt(x.minute, 0, 59) &&
    Array.isArray(x.days) &&
    x.days.length <= 7 &&
    x.days.every((d) => isInt(d, 1, 7)) &&
    oneOf(x.which, ['today', 'yesterday']) &&
    isBool(x.missed)
  )
}

function isRunning(x: unknown): boolean {
  if (x === null) return true
  return only(x, ['from', 'to', 'day', 'step', 'pct']) && isDay(x.from) && isDay(x.to) && isDay(x.day) && isInt(x.step, 1, 5) && isInt(x.pct, 0, 100)
}

function isRun(x: unknown): boolean {
  return (
    only(x, ['date', 'at', 'by', 'result', 'cells', 'code', 'why']) &&
    isDay(x.date) &&
    isText(x.at, 40) &&
    oneOf(x.by, ['auto', 'now', 'span', 'late']) &&
    oneOf(x.result, ['filled', 'part', 'skipped', 'failed']) &&
    (x.cells === null || isInt(x.cells, 0, 10_000)) &&
    (x.code === null || isErrorCode(x.code)) &&
    (x.why === null || isText(x.why, 200))
  )
}

function isState(x: unknown): x is UisState {
  if (!only(x, ['v', 'busy', 'fstat', 'erp', 'update', 'quiet']) || x.v !== 1) return false
  const { erp, update, quiet } = x
  return (
    oneOf(x.busy, [null, 'pull', 'erp', 'codes']) &&
    oneOf(x.fstat, ['running', 'login', 'none', 'unknown']) &&
    only(erp, ['auto', 'codes', 'run', 'runs']) &&
    isAuto(erp.auto) &&
    isInt(erp.codes, 0, 10_000) &&
    isRunning(erp.run) &&
    Array.isArray(erp.runs) &&
    erp.runs.length <= MAX_RUNS &&
    erp.runs.every(isRun) &&
    only(update, ['version', 'applying']) &&
    typeof update.version === 'string' &&
    VERSION.test(update.version) &&
    isBool(update.applying) &&
    only(quiet, ['on', 'due']) &&
    isBool(quiet.on) &&
    isBool(quiet.due)
  )
}

const isStoreItem = (x: unknown): boolean =>
  only(x, ['name', 'bytes', 'at']) && typeof x.name === 'string' && STORE_NAME.test(x.name) && isInt(x.bytes, 0, Number.MAX_SAFE_INTEGER) && isText(x.at, 40)

// 폰이 시킨 ERP 마감(spec phone-erp-uis design.md 2절): 집계 · 날짜 · 번호뿐이다
const INSTITUTION = /^[0-9a-f]{20}$/
const isMs = (x: unknown) => isInt(x, 1, Number.MAX_SAFE_INTEGER)
const isPhoneSpan = (x: Rec): boolean => typeof x.id === 'string' && PULL_ID.test(x.id) && isErpSpan(x.from, x.to) && isMs(x.at)

const isPhoneState = (x: unknown): boolean =>
  only(x, ['v', 'institution', 'setup', 'pull', 'sheet', 'fail', 'fill']) &&
  x.v === 1 &&
  typeof x.institution === 'string' &&
  INSTITUTION.test(x.institution) &&
  isBool(x.setup) &&
  (x.pull === null || readErpPull(x.pull) !== null) &&
  (x.sheet === null || (only(x.sheet, ['id', 'from', 'to', 'at']) && isPhoneSpan(x.sheet))) &&
  (x.fail === null || (only(x.fail, ['id', 'from', 'to', 'at', 'code']) && isPhoneSpan(x.fail) && isErrorCode(x.fail.code))) &&
  isErpFillState(x.fill)

const isPhoneSheet = (x: unknown): boolean =>
  only(x, ['id', 'from', 'to', 'at', 'job', 'whys', 'warns']) && isPhoneSpan(x) && readErpSheet(x) !== null && readErpJob(x.job)?.source === 'uisarang'

/** 숫자 · 상태 명령의 답이 정해 둔 모양인가 */
export function checkUisReply(cmd: UisCallCommand, x: unknown): boolean {
  switch (cmd) {
    case 'uis.state':
      return isState(x)
    case 'uis.pull.start':
      return only(x, ['pull']) && typeof x.pull === 'string' && PULL_ID.test(x.pull)
    case 'uis.key':
      return isUisKey(x)
    case 'uis.pull.sheet':
    case 'uis.pull.rx':
      return only(x, ['ask']) && isInt(x.ask, 0, Number.MAX_SAFE_INTEGER)
    case 'uis.store.list':
      return only(x, ['items']) && Array.isArray(x.items) && x.items.length <= 1000 && x.items.every(isStoreItem)
    case 'uis.erp.fill':
    case 'uis.phone.fill':
      return only(x, ['started']) && x.started === true
    case 'uis.phone.nums':
      return only(x, ['id']) && typeof x.id === 'string' && PULL_ID.test(x.id)
    case 'uis.phone.state':
      return isPhoneState(x)
    case 'uis.phone.sheet':
      return isPhoneSheet(x)
    case 'phone.pair':
    case 'phone.off':
    case 'phone.links':
    case 'phone.host':
    case 'phone.hostSay':
      return isRecord(x) && isPhoneReply(cmd, x)
    case 'uis.erp.codes':
      // 속 모양은 받는 쪽(lib/erp/settings)이 읽을 때 본다
      return only(x, ['codes']) && (x.codes === null || isRecord(x.codes))
    default:
      return only(x, [])
  }
}
