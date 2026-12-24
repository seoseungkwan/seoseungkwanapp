import type { ArgsOf, ErpFillState, PhoneCommand, ResultOf } from '@/types/bridge'
import type { DateRange } from '@/types/dates'
import type { ErpWhy } from '@/types/erp'
import type { ErpPull, ErpWarn } from '@/types/phoneMemo'
import type { ErpUisCodesFile } from '@/types/uisPull'

// 의사랑 도우미 창구의 말(spec uis-helper design.md 2절). 명령 표는 lib/bridge/uisCommands.json(C# 트레이와 같은 파일을 읽음).
// 여기 모양 가운데 PullNext · 저장 덩이는 환자 자료라 Worker 안에서만 쓴다. 나머지는 날짜 · 숫자 · 번호뿐이다

export type UisCommandName =
  | 'hello'
  | 'uis.pair'
  | 'uis.key'
  | 'uis.state'
  | 'uis.pull.start'
  | 'uis.pull.sheet'
  | 'uis.pull.rx'
  | 'uis.pull.next'
  | 'uis.pull.stop'
  | 'uis.pull.close'
  | 'uis.store.list'
  | 'uis.store.load'
  | 'uis.store.save'
  | 'uis.quiet.done'
  | 'uis.erp.fill'
  | 'uis.erp.stop'
  | 'uis.erp.window'
  | 'uis.erp.auto'
  | 'uis.erp.codes'
  | 'uis.erp.codes.save'
  | PhoneCommand
  | UisPhoneCommand
/** 폰이 시킨 ERP 마감(spec phone-erp-uis design.md 2절): 도우미가 연 이어 주는 쪽만 쓴다 */
export type UisPhoneCommand = 'uis.phone.nums' | 'uis.phone.state' | 'uis.phone.sheet' | 'uis.phone.drop' | 'uis.phone.stop' | 'uis.phone.fill'

/** 의사랑 통계 보고서: 일일수입통계 · 기간별처방통계 · 내원일별환자현황 · 예약환자통계 */
export type UisReport = 'income' | 'rx' | 'visits' | 'rsv'
export type UisGrid = 'upper' | 'lower'
/** 위 표의 누를 줄(0 ~ 4) */
export type UisPick = 0 | 1 | 2 | 3 | 4

/** 이 PC에 두는 덩이 이름 */
export type UisStoreName = `m-${string}` | 'people' | 'rsv' | 'marks' | 'index'
export type UisStoreItem = { name: UisStoreName; bytes: number; at: string }

/** 명령마다 args */
export type UisArgs = {
  hello: Record<string, never>
  'uis.pair': { clinic: string }
  /** 올리기 열쇠(AC-18118.7): state = 맡은 열쇠의 SHA-256 · 16진 64자 = 맡기기 · read = 원문(도우미가 연 조용한 크롬에만) */
  'uis.key': { key: string }
  'uis.state': Record<string, never>
  'uis.pull.start': { quiet?: boolean }
  'uis.pull.sheet': { pull: string; report: UisReport; grid: UisGrid; pick?: UisPick } & DateRange
  'uis.pull.rx': { pull: string; codes?: string[] } & DateRange
  'uis.pull.next': { pull: string }
  'uis.pull.stop': { pull: string }
  'uis.pull.close': { pull: string }
  'uis.store.list': Record<string, never>
  'uis.store.load': { name: UisStoreName }
  'uis.store.save': { name: UisStoreName; part: number; parts: number; data: string }
  'uis.quiet.done': { ok: boolean }
  'uis.erp.fill': DateRange
  'uis.erp.stop': Record<string, never>
  'uis.erp.window': Record<string, never>
  'uis.erp.auto': UisErpAuto
  'uis.erp.codes': Record<string, never>
  'uis.erp.codes.save': { codes: ErpUisCodesFile }
  /** hospital = 쪽지에 적을 병원 이름(1~60자) */
  'uis.phone.nums': { hospital: string } & DateRange
  'uis.phone.state': Record<string, never>
  'uis.phone.sheet': { id: string }
  'uis.phone.drop': { id: string }
  'uis.phone.stop': { id: string }
  /** h = 도우미가 만든 쪽지 글의 SHA-256. 숫자는 싣지 않는다(AC-20005.5) */
  'uis.phone.fill': { h: string; link: string; at: string; nonce: string; sig: string }
} & { [C in PhoneCommand]: ArgsOf<C> }

/** 환자 자료가 아닌 명령의 답 */
export type UisReplies = {
  hello: { helperVersion: string; protocol: number; link: 'direct' }
  'uis.pair': { paired: true }
  /** 없거나 줄 수 없으면 빈 글자 */
  'uis.key': { key: string }
  'uis.state': UisState
  'uis.pull.start': { pull: string }
  'uis.pull.sheet': { ask: number }
  'uis.pull.rx': { ask: number }
  'uis.pull.stop': Record<string, never>
  'uis.pull.close': Record<string, never>
  'uis.store.list': { items: UisStoreItem[] }
  'uis.quiet.done': Record<string, never>
  'uis.erp.fill': { started: true }
  'uis.erp.stop': Record<string, never>
  'uis.erp.window': Record<string, never>
  'uis.erp.auto': Record<string, never>
  'uis.erp.codes': { codes: ErpUisCodesFile | null }
  'uis.phone.nums': { id: string }
  'uis.phone.state': UisPhoneState
  'uis.phone.sheet': UisPhoneSheet
  'uis.phone.drop': Record<string, never>
  'uis.phone.stop': Record<string, never>
  'uis.phone.fill': { started: true }
} & { [C in PhoneCommand]: ResultOf<C> }

// ── 폰이 시킨 ERP 마감(집계와 번호뿐) ─────────────────────────────────────

type UisPhoneSpan = { id: string; from: string; to: string }
export type UisPhoneState = {
  v: 1
  /** 짝 병원 값의 앞 20자. 폰 서명 글의 병원 자리 */
  institution: string
  /** 코드 설정이 있나 */
  setup: boolean
  pull: ErpPull | null
  /** 받아 두고 아직 채우거나 치우지 않은 것(3시간). at = 받은 때(ms) */
  sheet: (UisPhoneSpan & { at: number }) | null
  /** 마지막 받기가 못 끝난 까닭. 다음 받기가 시작하면 지운다 */
  fail: (UisPhoneSpan & { at: number; code: string }) | null
  fill: ErpFillState
}
/** job = 폰이 그리고 서명할 쪽지(FillJob) 글, whys = 날 × 칸 비운 까닭 */
export type UisPhoneSheet = UisPhoneSpan & { at: number; job: string; whys: (ErpWhy | null)[][]; warns: ErpWarn[] }

// ── 환자 자료 답(Worker 안에서만) ─────────────────────────────────────────

/** uis.pull.next의 답(조각을 이은 JSON). 사건은 한 번에 하나, 없으면 3초까지 기다린 뒤 null */
export type PullNext = { state: 'idle' | 'busy' | 'closed'; done: number; total: number; event: PullEvent | null }
/** ask = 부탁 번호. data = 엑셀 바이트 base64. code · name · qty는 처방 환자 줄(rx)의 표에만 있다 */
export type PullEvent =
  | { type: 'file'; ask: number; code?: string; name?: string; qty?: number | null; data: string }
  | { type: 'miss'; ask: number; code?: string; name?: string; why: string }
  | { type: 'done'; ask: number }
  | { type: 'fail'; ask: number; code: string }
/** uis.store.load의 답: gzip JSON의 base64. 없으면 null */
export type StoreLoaded = { data: string | null }

// ── 상태(환자 값 없음) ───────────────────────────────────────────────────

/** 저절로 채우기 시간표. days = 채울 날의 요일(1 = 월 … 7 = 일, 도우미 설정과 같음), which = 그날 것 · 전날 것, missed = 놓친 날도 채움 */
export type UisErpAuto = { on: boolean; hour: number; minute: number; days: number[]; which: 'today' | 'yesterday'; missed: boolean }

export type UisErpRun = {
  date: string
  at: string
  by: 'auto' | 'now' | 'span' | 'late'
  result: 'filled' | 'part' | 'skipped' | 'failed'
  cells: number | null
  code: string | null
  /** 까닭 글(도우미의 정해 둔 글. 자유 글 아님) */
  why: string | null
}

export type UisState = {
  v: 1
  busy: null | 'pull' | 'erp' | 'codes'
  fstat: 'running' | 'login' | 'none' | 'unknown'
  erp: {
    auto: UisErpAuto
    /** 골라 둔 처방 코드 수 */
    codes: number
    /** step: 엑셀 받기 · 숫자 세기 · ERP 창 열기 · 칸 채우기 · 저장 확인 */
    run: null | (DateRange & { day: string; step: 1 | 2 | 3 | 4 | 5; pct: number })
    runs: UisErpRun[]
  }
  update: { version: string; applying: boolean }
  /** 웹앱을 안 열어도 올리기(REQ-18118): on = 버튼으로 한 번 끝낸 PC, due = 지금 저절로 불러올 때 */
  quiet: { on: boolean; due: boolean }
}
