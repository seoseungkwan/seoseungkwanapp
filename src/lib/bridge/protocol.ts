// 메시지 약속(design.md 4-2·4-3): 명령 표(commands.json)와 답 모양 검사. 환자 자료 조각(data)은 글자인지만 보고 풀지 않는다
import { isYmd } from '@/lib/analytics/dates'
import { readFill, readLink, readMonths, readStatus } from '@/lib/gsheet/reply'
import { readCatalog, readCode, readImport, readPing } from '@/lib/gsheet/settingsReply'
import { readLink as readRevisitLink, readPing as readRevisitPing, readStatus as readRevisitStatus } from '@/lib/revisit/reply'
import type { BitCheckStepName, CallCommand, CommandName, HostSay, PatientCommand, PatientSendCommand, PhoneCommand, Reply } from '@/types/bridge'
import { isClosingCodes, isClosingDay, isErpFillStarted, isErpFillState, isErpFillStopped, isErpOpened, isFoundCodes } from './closingResult'
import commands from './commands.json'
import { isRevenueDays } from './revenueResult'

type Entry = { patient: boolean; send?: boolean }
type Rec = Record<string, unknown>

const TABLE = commands.commands as Record<string, Entry>

export const PROTOCOL: number = commands.protocol

/** 웹이 아는 명령 이름(types/bridge.ts의 CommandName과 같다, protocol.test.ts) */
export const COMMANDS = Object.keys(TABLE) as readonly CommandName[]
/** 숫자·상태 명령과 수납 명령 — 답이 result 하나인 명령(hello는 Bridge.hello()로만) */
export const SMALL_COMMANDS = COMMANDS.filter((c) => !TABLE[c].patient && c !== 'hello') as readonly CallCommand[]
/** 답이 chunk … end인 환자 자료 명령 */
export const PATIENT_COMMANDS = COMMANDS.filter((c) => TABLE[c].patient && !TABLE[c].send) as readonly PatientCommand[]
/** Worker가 만든 글자를 보내는 명령 */
export const SEND_COMMANDS = COMMANDS.filter((c) => TABLE[c].send === true) as readonly PatientSendCommand[]

/** bit.input 한 번에 넣는 사람 수 한도(명령 표). 진행 숫자 total의 끝이다(AC-004.10) */
export const MAX_INPUT_ITEMS: number = commands.commands['bit.input'].args.payload.fields.items.max
/** claim.dates 기간 한도(명령 표). 답의 날짜 수 끝이다 */
const MAX_DATES: number = commands.commands['claim.dates'].maxDays

const BIT_CHECK_STEPS: readonly BitCheckStepName[] = ['find', 'db', 'registration']

export function isRecord(x: unknown): x is Rec {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

const known = (cmd: unknown): cmd is CommandName => typeof cmd === 'string' && Object.hasOwn(TABLE, cmd)

/** 명령 표의 patient 값. 모르는 명령은 false */
export function isPatient(cmd: string): boolean {
  return known(cmd) && TABLE[cmd].patient === true
}

export const isSmallCommand = (cmd: unknown): cmd is CallCommand => SMALL_COMMANDS.includes(cmd as CallCommand)
export const isPatientCommand = (cmd: unknown): cmd is PatientCommand => PATIENT_COMMANDS.includes(cmd as PatientCommand)
export const isSendCommand = (cmd: unknown): cmd is PatientSendCommand => SEND_COMMANDS.includes(cmd as PatientSendCommand)

// 도우미 ErrorCodes.IsCode와 같다: 'E-…'(대문자·숫자·붙임표), 64자 이하
const ERROR_CODE = /^E-[A-Z0-9]+(?:-[A-Z0-9]+)*$/

export function isErrorCode(x: unknown): x is string {
  return typeof x === 'string' && x.length <= 64 && ERROR_CODE.test(x)
}

/** 통로가 거절할 때 싣는 것은 오류 번호뿐이다(원래 오류 글·환자 글자를 싣지 않는다) */
export class BridgeError extends Error {
  readonly code: string

  constructor(code: string) {
    super(code)
    this.name = 'BridgeError'
    this.code = code
  }
}

// ── 모양 검사 ────────────────────────────────────────────

/** 칸이 required를 모두 갖고, required·optional 밖의 칸이 없다 */
function exactKeys(x: Rec, required: readonly string[], optional: readonly string[] = []): boolean {
  return required.every((k) => Object.hasOwn(x, k)) && Object.keys(x).every((k) => required.includes(k) || optional.includes(k))
}

const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0
const isBool = (x: unknown): x is boolean => typeof x === 'boolean'
const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/
const isVersion = (x: unknown): x is string => typeof x === 'string' && VERSION.test(x)
const SHA256 = /^[0-9a-f]{64}$/
const INSTITUTION = /^\d{8}$/
const UPLOAD_KEY = /^(?:|none|[0-9a-f]{64})$/

const REPLY_KEYS = {
  result: ['data'],
  chunk: ['seq', 'data'],
  end: ['count', 'bytes', 'sha256'],
  progress: ['done', 'total'],
  error: ['code'],
} as const

/** 확장이 넘긴 답 봉투를 type마다 정해 둔 칸·종류로만 받는다. 아니면 null(→ E-BRIDGE-BAD-REPLY) */
export function readReply(msg: Rec): Reply | null {
  const type = msg.type
  if (msg.v !== PROTOCOL || typeof msg.id !== 'string' || typeof type !== 'string' || !Object.hasOwn(REPLY_KEYS, type)) return null
  if (!exactKeys(msg, ['v', 'id', 'type', ...REPLY_KEYS[type as keyof typeof REPLY_KEYS]])) return null
  switch (type) {
    case 'result':
      return msg as Reply
    case 'chunk':
      return isCount(msg.seq) && typeof msg.data === 'string' ? (msg as Reply) : null
    case 'end':
      return isCount(msg.count) && isCount(msg.bytes) && typeof msg.sha256 === 'string' && SHA256.test(msg.sha256)
        ? (msg as Reply)
        : null
    case 'progress':
      return isCount(msg.done) && isCount(msg.total) && msg.done <= msg.total && msg.total <= MAX_INPUT_ITEMS
        ? (msg as Reply)
        : null
    default:
      return isErrorCode(msg.code) ? (msg as Reply) : null
  }
}

/** 검사한 hello. link는 어느 길의 모양이었나(확장 길 네 칸 · 바로 잇기 세 칸, spec helper-direct AC-10806.2) */
export type HelloData =
  | { link: 'extension'; helperVersion: string; protocol: number; extensionVersion: string; extensionProtocol: number }
  | { link: 'direct'; helperVersion: string; protocol: number }

const EXTENSION_HELLO = ['helperVersion', 'protocol', 'extensionVersion', 'extensionProtocol'] as const
const DIRECT_HELLO = ['helperVersion', 'protocol', 'link'] as const

/**
 * hello result: 확장 길은 도우미 {helperVersion, protocol} + 확장이 붙인 {extensionVersion, extensionProtocol} 정확히 네 칸,
 * 바로 잇기는 도우미 창구 {helperVersion, protocol, link: 'direct'} 정확히 세 칸. 다른 모양은 null.
 * 어느 길로 온 답인지 맞는지는 통로(client.ts)가 본다
 */
export function checkHello(data: unknown): HelloData | null {
  if (!isRecord(data) || !isVersion(data.helperVersion) || !Number.isSafeInteger(data.protocol)) return null
  const helper = { helperVersion: data.helperVersion, protocol: data.protocol as number }
  if (exactKeys(data, DIRECT_HELLO)) return data.link === 'direct' ? { link: 'direct', ...helper } : null
  if (!exactKeys(data, EXTENSION_HELLO) || !isVersion(data.extensionVersion) || !Number.isSafeInteger(data.extensionProtocol)) return null
  return { link: 'extension', ...helper, extensionVersion: data.extensionVersion, extensionProtocol: data.extensionProtocol as number }
}

/** bit.check 답: {steps, registered, institutionCode?, uploadKey?}. uploadKey는 물었을 때만(빈 글자 · none(맡은 열쇠 없음) · 64자리 16진수, spec quiet-upload REQ-18203). 병원 이름은 도우미가 주지 않는다(hospitalName은 모르는 칸, AC-005.10) */
function isBitCheck(d: Rec): boolean {
  if (!exactKeys(d, ['steps', 'registered'], ['institutionCode', 'uploadKey']) || !isBool(d.registered)) return false
  if (d.institutionCode !== undefined && !(typeof d.institutionCode === 'string' && INSTITUTION.test(d.institutionCode))) return false
  if (d.uploadKey !== undefined && !(typeof d.uploadKey === 'string' && UPLOAD_KEY.test(d.uploadKey))) return false
  const steps = d.steps
  return (
    Array.isArray(steps) &&
    steps.length === BIT_CHECK_STEPS.length &&
    steps.every(
      (s, i) =>
        isRecord(s) &&
        exactKeys(s, ['name', 'ok'], ['code']) &&
        s.name === BIT_CHECK_STEPS[i] &&
        isBool(s.ok) &&
        (s.code === undefined || isErrorCode(s.code)),
    )
  )
}

function isClaimDates(d: Rec): boolean {
  const days = d.days
  return (
    exactKeys(d, ['days']) &&
    Array.isArray(days) &&
    days.length <= MAX_DATES &&
    days.every(
      (x) =>
        isRecord(x) &&
        exactKeys(x, ['date', 'visits', 'memoInBit']) &&
        typeof x.date === 'string' &&
        isYmd(x.date) &&
        isCount(x.visits) &&
        isCount(x.memoInBit),
    )
  )
}

/**
 * 숫자·상태 명령의 result.data가 명령마다 정해 둔 모양인가(AC-004.6).
 * 수납 명령(sheet.*, spec google-link design.md 9-2)은 그 답을 읽는 함수(lib/gsheet/reply·settingsReply — 정해 둔 열쇠 밖이 섞이거나 칸 꼴이 틀리면 null)로 본다.
 * 리비짓 명령 셋(revisit.status·link·ping, spec revisit-sync AC-9715.3)은 lib/revisit/reply로 본다(정한 칸만 있는 숫자·참거짓·64자 이하 글자)
 * ERP 마감 명령(closing.*)과 erp.open(spec erp-tab AC-11402.2), 폰에서 시킨 채우기 erp.fill·fillState·fillStop(spec phone-erp AC-19404.9)은 closingResult로 본다. closing.day가 부른 날짜의 답인지는 부르는 쪽이 isClosingDay(답, 날짜)로 본다
 */
export function checkResult(cmd: CallCommand, data: unknown): boolean {
  if (!isRecord(data)) return false
  switch (cmd) {
    case 'bit.check':
      return isBitCheck(data)
    case 'bit.register':
      return exactKeys(data, ['registered']) && isBool(data.registered)
    case 'claim.dates':
      return isClaimDates(data)
    case 'revenue.days':
      return isRevenueDays(data)
    case 'sheet.status':
      return readStatus(data) !== null
    case 'sheet.link':
      return readLink(data) !== null
    case 'sheet.months':
      return readMonths(data) !== null
    case 'sheet.fill':
      return readFill(data) !== null
    case 'sheet.code':
      return readCode(data) !== null
    case 'sheet.import':
      return readImport(data) !== null
    case 'sheet.ping':
      return readPing(data) !== null
    case 'sheet.catalog':
      return readCatalog(data) !== null
    case 'revisit.status':
      return readRevisitStatus(data) !== null
    case 'revisit.link':
      return readRevisitLink(data) !== null
    case 'revisit.ping':
      return readRevisitPing(data) !== null
    case 'closing.codes':
      return isClosingCodes(data)
    case 'closing.day':
      return isClosingDay(data)
    case 'closing.findCodes':
      return isFoundCodes(data)
    case 'erp.open':
      return isErpOpened(data)
    case 'erp.fill':
      return isErpFillStarted(data)
    case 'erp.fillState':
      return isErpFillState(data)
    case 'erp.fillStop':
      return isErpFillStopped(data)
    case 'phone.pair':
    case 'phone.off':
    case 'phone.links':
    case 'phone.host':
    case 'phone.hostSay':
      return isPhoneReply(cmd, data)
    case 'bit.listPeriod':
      return isListPeriod(data)
  }
}

// 폰 짝(spec phone-memo design.md 6-1): 짝 id는 소문자 uuid, 이름은 1~20자, 짝지은 때는 도우미가 쓰는 ISO 글자(UTC, 밀리초). 서명 열쇠 등 다른 칸은 받지 않는다
const PHONE_LINK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
/** 도우미가 두는 짝 수 끝(PhoneLinkStore.MaxLinks, AC-19105.4) */
const MAX_PHONE_LINKS = 20

const isUtcTime = (x: unknown): boolean => typeof x === 'string' && UTC_TIME.test(x) && new Date(x).toISOString() === x
const isLinkId = (x: unknown): boolean => typeof x === 'string' && PHONE_LINK_ID.test(x)
/** 짝 줄의 세 칸 */
const isLinkRow = (x: Rec): boolean => isLinkId(x.link) && typeof x.label === 'string' && x.label.length >= 1 && x.label.length <= 20 && isUtcTime(x.pairedAt)

/** 폰 짝 · 늘 연결의 답(비트 도우미와 의사랑 도우미가 같다) */
export function isPhoneReply(cmd: PhoneCommand, data: Rec): boolean {
  switch (cmd) {
    case 'phone.pair':
      return exactKeys(data, ['paired']) && isBool(data.paired)
    case 'phone.off':
      return exactKeys(data, ['ok']) && data.ok === true
    case 'phone.links':
      return isPhoneLinks(data)
    case 'phone.host':
      return isPhoneHost(data)
    case 'phone.hostSay':
      return exactKeys(data, ['window', 'do']) && isBool(data.window) && Array.isArray(data.do) && data.do.length <= MAX_PHONE_LINKS && data.do.every(isHostOrder)
  }
}

function isPhoneLinks(data: Rec): boolean {
  const links = data.links
  return (
    exactKeys(data, ['links']) &&
    Array.isArray(links) &&
    links.length <= MAX_PHONE_LINKS &&
    links.every((x) => isRecord(x) && exactKeys(x, ['link', 'label', 'pairedAt']) && isLinkRow(x))
  )
}

// 늘 연결(spec phone-always design.md 3절): 기기 · 날짜 · 수 · 번호뿐이다. 모르는 칸이 하나라도 있으면 받지 않는다
const HOST_PHASES: readonly unknown[] = ['off', 'login', 'starting', 'up', 'lost']
const HOST_ORDERS: readonly unknown[] = ['pair', 'cancelPair', 'stop', 'close', 'signOut']
const isDay = (x: unknown): boolean => typeof x === 'string' && isYmd(x)
const isCodeOrNull = (x: unknown): boolean => x === null || isErrorCode(x)

export function isHostSay(x: unknown): x is HostSay {
  if (!isRecord(x) || !exactKeys(x, ['v', 'devices', 'wait', 'adding', 'run', 'erp', 'working', 'code'])) return false
  const { run, erp } = x
  return (
    x.v === 1 &&
    Array.isArray(x.devices) &&
    x.devices.length <= MAX_PHONE_LINKS &&
    x.devices.every((d) => isRecord(d) && exactKeys(d, ['link', 'label', 'pairedAt', 'seen']) && isLinkRow(d) && (d.seen === null || isUtcTime(d.seen))) &&
    isBool(x.wait) &&
    isBool(x.adding) &&
    isBool(x.working) &&
    isCodeOrNull(x.code) &&
    (run === null || (isRecord(run) && exactKeys(run, ['day', 'total', 'stopping']) && isDay(run.day) && isCount(run.total) && isBool(run.stopping))) &&
    (erp === null || (isRecord(erp) && exactKeys(erp, ['from', 'to']) && isDay(erp.from) && isDay(erp.to)))
  )
}

function isPhoneHost(data: Rec): boolean {
  return (
    exactKeys(data, ['on', 'phase', 'say', 'age', 'code']) &&
    isBool(data.on) &&
    HOST_PHASES.includes(data.phase) &&
    (data.say === null || isHostSay(data.say)) &&
    (data.age === null || isCount(data.age)) &&
    isCodeOrNull(data.code)
  )
}

const isHostOrder = (x: unknown): boolean =>
  isRecord(x) && (x.k === 'unpair' ? exactKeys(x, ['k', 'link']) && isLinkId(x.link) : exactKeys(x, ['k']) && HOST_ORDERS.includes(x.k))

/** 비트 내원내역 기간: 둘 다 YYYY-MM-DD이거나 둘 다 null(못 읽음) */
function isListPeriod(data: Rec): boolean {
  if (!exactKeys(data, ['from', 'to', 'idle'])) return false
  if (data.idle !== null && !(Number.isSafeInteger(data.idle) && (data.idle as number) >= 0)) return false
  if (data.from === null && data.to === null) return true
  return typeof data.from === 'string' && isYmd(data.from) && typeof data.to === 'string' && isYmd(data.to)
}

/** store.save의 답은 {saved: true} 하나뿐이다(AC-004.9) */
export function isSaved(data: unknown): data is { saved: true } {
  return isRecord(data) && exactKeys(data, ['saved']) && data.saved === true
}
