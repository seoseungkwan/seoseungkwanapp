// 웹 ↔ 확장 ↔ 도우미 메시지 모양(design.md 4-2·6-1, REQ-004). 명령 이름은 src/lib/bridge/commands.json과 같다
// (protocol.test.ts가 맞춰 본다)
import type { FillJob } from '@/lib/erp/fillJob'
import type { ClosingCodes, ClosingCommand, ClosingDay, ClosingDayArgs, FoundCodes } from './closing'
import type { KakaoAsk } from './kakao'
import type { RevenueDaysResult } from './revenue'
import type { RevisitLink, RevisitPing, RevisitStatus } from './revisit'

/**
 * 숫자·상태 명령: 답은 result 하나(모양을 검사해 돌려준다, AC-004.6). hello는 Bridge.hello()로만 부른다.
 * revisit.status·link·ping(spec revisit-sync design.md 3-9)은 환자 자료 아님 — 숫자·참거짓·짧은 글자만(lib/revisit/reply가 본다)
 * closing.codes·day·findCodes와 erp.open(spec erp-tab design.md 2-2)도 환자 자료 아님 — 날짜별 집계·처방 코드·채울 숫자 쪽지뿐(closingResult가 본다)
 * erp.fill·fillState·fillStop(spec phone-erp design.md 4절, PHONE_ERP_HELPER부터)도 환자 자료 아님 — 폰이 서명한 쪽지 글·날짜·셈·걸음뿐
 * phone.pair·off·links와 bit.listPeriod(spec phone-memo design.md 6-1, PHONE_HELPER부터)도 환자 자료 아님 — 짝 id·공개 열쇠·폰 이름·짝지은 때·비트 내원내역 기간뿐
 */
export type SmallCommand = 'bit.check' | 'bit.register' | 'claim.dates'
  | 'revenue.days'
  | 'revisit.status' | 'revisit.link' | 'revisit.ping'
  | ClosingCommand | 'erp.open' | ErpFillCommand
  | PhoneCommand | 'bit.listPeriod'
/** 폰에서 시킨 ERP 채우기(spec phone-erp): 시작은 폰 서명이 맞아야 하고, 상태 묻기 · 멈추기는 창을 켜지 않는다 */
export type ErpFillCommand = 'erp.fill' | 'erp.fillState' | 'erp.fillStop'
/** 폰 짝 명령(spec phone-memo): 짓기는 그 PC 도우미 창 [연결]로만 된다 */
export type PhoneCommand = 'phone.pair' | 'phone.off' | 'phone.links' | 'phone.host' | 'phone.hostSay'
/** 늘 연결(spec phone-always): 청구 탭 카드가 도우미에게 시키는 일 */
export type PhoneHostDo = 'state' | 'on' | 'login' | 'cancelLogin' | 'close' | 'pair' | 'cancelPair' | 'unpair' | 'stop'
/** 이어 주는 쪽이 도우미에 알리는 것: 기기 · 날짜 · 수 · 번호뿐이고 환자 글자는 없다(AC-19704.3) */
export type HostSay = {
  v: 1
  devices: { link: string; label: string; pairedAt: string; seen: string | null }[]
  wait: boolean
  adding: boolean
  run: { day: string; total: number; stopping: boolean } | null
  erp: { from: string; to: string } | null
  working: boolean
  code: string | null
}
/** lost = 로그인이 필요하거나 이어 주는 쪽이 멈춤. age = say를 받은 지 지난 초 */
export type PhoneHostState = { on: boolean; phase: 'off' | 'login' | 'starting' | 'up' | 'lost'; say: HostSay | null; age: number | null; code: string | null }
/** 도우미가 이어 주는 쪽에 시키는 일. 한 번만 준다 */
export type HostOrder = { k: 'unpair'; link: string } | { k: 'pair' | 'cancelPair' | 'stop' | 'close' | 'signOut' }
/** 환자 자료 명령: 답은 늘 chunk … end(통로는 풀지 않는다, AC-004.5) */
export type PatientCommand = 'claim.month' | 'claim.memos' | 'store.load' | 'sam.latest' | 'contact.targets' | 'stats.rows'
/**
 * 보내는 명령: Worker가 만든 JSON 글자를 args.payload에 그대로(AC-004.9). store.save만 답이 result {saved:true}이고
 * bit.input·revisit.push(리비짓 넣기, Worker의 차트 → 꼬리표 표)는 조각(chunk … end)으로 답한다
 */
export type PatientSendCommand = 'store.save' | 'bit.input' | 'revisit.push'
/**
 * 수납일지 구글 시트 명령(spec google-link design.md 9-2): 답은 result 하나(숫자·표시만, 모양은 lib/gsheet/reply.ts가 본다).
 * 모두 patient:false. 코드 주소·함께 쓸 메일 칸은 sheet.link에만 있다(그 PC 도우미 확인 창 [바꾸기]로만 바뀜, ADR-052)
 */
export type SheetCommand =
  | 'sheet.status'
  | 'sheet.code'
  | 'sheet.link'
  | 'sheet.import'
  | 'sheet.ping'
  | 'sheet.catalog'
  | 'sheet.months'
  | 'sheet.fill'
export type CommandName = 'hello' | SmallCommand | SheetCommand | PatientCommand | PatientSendCommand
/** 답이 result 하나인 부르기(Bridge.call): 숫자·상태 명령 + 수납 명령. 통로가 명령마다 정해 둔 모양인지 본다(AC-004.6) */
export type CallCommand = SmallCommand | SheetCommand

type Empty = Record<string, never>
type Period = { from: string; to: string } // YYYY-MM-DD

/** 명령별 args 모양(도우미가 commands.json으로 다시 검사한다) */
export type ArgsMap = {
  hello: Empty
  // uploadKey: 올리기 열쇠(spec quiet-upload) — 'state' = 해시 묻기, 'read' · 'done'(끝까지 했음) = 조용한 쪽만, 64자리 16진수 = 맡기기. QUIET_HELPER부터 보낸다
  'bit.check': { uploadKey?: string }
  'bit.register': Empty
  'claim.dates': Period
  'claim.month': Period
  'claim.memos': Period
  'store.load': { months?: string[]; settings?: boolean; contact?: boolean }
  // 칸이 없으면 이 PC의 청구 파일 목록, pick(목록의 번호)이면 그 파일 하나(spec sam-check REQ-13007)
  'sam.latest': { pick?: string }
  // lastvisit: 리비짓 꼬리표 판정용 마지막 내원 줄(spec revisit-sync). types/patients.ts의 TargetsKind(환자 탭 조각 kind)는 그대로다
  // kakao: 카톡알림 여섯 일(spec kakao-alimtalk design.md 3-5). ask는 이 kind에만 있고 꼭 있다(도우미가 어긋나면 E-HELPER-BAD-MESSAGE).
  // from·to는 명령 표의 날짜 칸을 채우는 한국 오늘이고 도우미는 쓰지 않는다
  'contact.targets':
    | (Period & {
        kind: 'followup' | 'injection' | 'lapsed' | 'reservation' | 'sunap' | 'calfind' | 'calday' | 'lastvisit'
        q?: string
      })
    | (Period & { kind: 'kakao'; ask: KakaoAsk })
  // report: false = 보고 네 벌을 빼고 읽는다(spec quiet-upload AC-18208.2, 도우미 0.30.0부터). 그 도우미가 스스로 연 쪽만 쓴다
  'stats.rows': Period & { report?: false }
  // qty: 도우미 0.28.0부터 날 단위 처방 줄에 총투여량 칸(spec inv-bit-out). 통로가 판을 보고 더한다
  'revenue.days': Period & { qty?: boolean }
  'sheet.status': Empty
  'sheet.code': Empty
  'sheet.link': { url: string; shareWith: string[] }
  'sheet.import': Empty
  'sheet.ping': { settings: Record<string, unknown> }
  'sheet.catalog': { hospital?: string }
  'sheet.months': { settings: Record<string, unknown>; months: string[] }
  'sheet.fill': { day: string; mode: 'fillEmpty' | 'overwrite'; auto: boolean; settings: Record<string, unknown> }
  // 리비짓 열쇠·병원 번호는 웹이 주지 않는다(그 PC 도우미 창에서만 넣음, ADR-057)
  'revisit.status': Empty
  'revisit.link': Empty
  'revisit.ping': Empty
  'closing.codes': Empty
  'closing.day': ClosingDayArgs
  'closing.findCodes': { text: string }
  // 도우미가 ERP 창을 열고 쪽지를 싣는다. 부르기 전에 readFillJob을 지난 것만 넘긴다(도우미도 다시 본다)
  'erp.open': { job: FillJob }
  // job은 폰이 서명한 쪽지 글(JSON 글자) 그대로다. 글자가 하나라도 다르면 도우미가 E-PHONE-SIGN으로 거절한다. 나머지 넷은 bit.input remote의 link · at · nonce · sig와 같은 꼴
  'erp.fill': { job: string; link: string; at: string; nonce: string; sig: string }
  'erp.fillState': Empty
  'erp.fillStop': Empty
  // 짝 id(소문자 uuid) · 공개 열쇠 셋(raw 65바이트 base64) · PC 한 번 값(16바이트 base64 24자, 잠금 값에 쓴 것) · 폰 이름(1~20자).
  // 도우미가 짝 숫자(ssk-phone-pair/2)를 스스로 셈해 창에 보인다(spec phone-memo AC-19105.1 · design.md 2-2)
  'phone.pair': { link: string; pcKey: string; phoneKey: string; signKey: string; pcNonce: string; label: string }
  'phone.off': { link: string }
  'phone.links': Empty
  'phone.host': { do: PhoneHostDo; link?: string }
  'phone.hostSay': { login: 'ok' | 'needed'; say: HostSay }
  'bit.listPeriod': Empty
}
export type ArgsOf<C extends keyof ArgsMap> = ArgsMap[C]

/** bit.check 단계: 비트 찾기 → DB 읽기 → 등록 확인 (AC-005.7) */
export type BitCheckStepName = 'find' | 'db' | 'registration'
export type BitCheckStep = { name: BitCheckStepName; ok: boolean; code?: string }
export type DayCount = { date: string; visits: number; memoInBit: number }

/**
 * 수납 명령 답: 통로가 명령마다 정해 둔 열쇠인지 본(lib/gsheet/reply·settingsReply) 묶음 그대로다.
 * 부르는 쪽은 같은 읽기 함수로 칸을 골라 새로 만든다(받은 값을 그대로 넘기지 않음, spec google-link design.md 10-4)
 */
export type SheetResult = Record<string, unknown>

export type ResultMap = {
  // 병원 이름은 없다: 화면은 사이트가 가진 병원 이름을 쓴다 (AC-005.10)
  'bit.check': { steps: BitCheckStep[]; registered: boolean; institutionCode?: string; uploadKey?: string }
  'bit.register': { registered: boolean }
  'claim.dates': { days: DayCount[] }
  'revenue.days': RevenueDaysResult
  'revisit.status': RevisitStatus
  'revisit.link': RevisitLink
  'revisit.ping': RevisitPing
  'closing.codes': ClosingCodes
  'closing.day': ClosingDay
  'closing.findCodes': FoundCodes
  'erp.open': { v: 1; opened: true; browser: 'chrome' | 'edge' }
  // 창을 열고 넘겼다(끝난 것이 아니다): 어디까지 했는지는 erp.fillState로 묻는다
  'erp.fill': { v: 1; started: true; browser: 'chrome' | 'edge' }
  'erp.fillState': ErpFillState
  'erp.fillStop': { v: 1; ok: true }
  'phone.pair': { paired: boolean }
  'phone.off': { ok: true }
  'phone.links': { links: PhoneLinkRow[] }
  'phone.host': PhoneHostState
  /** window = 보이는 창으로 열렸는가(로그인 글을 보일지) */
  'phone.hostSay': { window: boolean; do: HostOrder[] }
  // 비트 내원내역 창의 조회 기간(YYYY-MM-DD). 못 읽으면 둘 다 null(창이 없으면 옛 도우미는 E-BIT-LIST-WINDOW, 0.34.0부터 둘 다 null)
  /** idle = 그 PC의 마우스 · 키보드를 쓰지 않은 초(못 재면 null, 도우미 0.32.1부터) */
  'bit.listPeriod': { from: string | null; to: string | null; idle: number | null }
} & Record<SheetCommand, SheetResult>
/** 지금 걸음: open 창 여는 중(아직 첫 신호 없음) · scan 살펴보기 · fill 칸 채우기 · save 저장 */
export type ErpFillStep = 'open' | 'scan' | 'fill' | 'save'
/** 도는 채우기. id = 쪽지 이름표, days = 진료가 있는 날 수, i·of = 지금 걸음에서 몇째 · 모두(모르면 0), day = 지금 날(모르면 null) */
export type ErpFillRun = { id: string; from: string; to: string; days: number; i: number; of: number; day: string | null; step: ErpFillStep }
/** 끝난 채우기의 셈(erp-fill의 report에서 skipped만 진료 0건 날을 뺀 것): days 저장한 날 · cells 넣은 칸 · skipped 건너뛴 날(확정 등) · failed 저장 못 한 날 · missed 넣지 못한 칸 · why 첫 까닭 */
export type ErpFillReport = {
  s: 'done' | 'failed' | 'blocked' | 'stopped' | 'login' | 'hospital' | 'elsewhere'
  days: number
  cells: number
  skipped: number
  failed: number
  missed: number
  why:
    | 'dialog'
    | 'todayOnly'
    | 'noSaveBar'
    | 'readOnly'
    | 'noSaveButton'
    | 'dateChanged'
    | 'cellsMissing'
    | 'unexpected'
    | 'draft'
    | 'load'
    | 'w1'
    | 'w2'
    | 'none'
}
/** 끝난 채우기. at = 끝난 때(ms), blank = 진료 있는 날들의 빈칸 수, report가 null이면 결과를 모른다(창이 닫힘 · 신호 없음 · 채우다 로그인 화면으로 바뀜) */
export type ErpFillEnd = { id: string; at: number; from: string; to: string; days: number; blank: number; report: ErpFillReport | null }
/** 폰에서 시킨 채우기의 지금(ERP 창이 있는 동안만 기억한다) */
export type ErpFillState = { v: 1; state: 'none' } | { v: 1; state: 'run'; run: ErpFillRun } | { v: 1; state: 'end'; end: ErpFillEnd }
/** 도우미에 저장된 폰 짝 한 줄(서명 열쇠 · 마지막 승인 때는 도우미 밖으로 나오지 않는다). pairedAt은 ISO 글자(UTC) */
export type PhoneLinkRow = { link: string; label: string; pairedAt: string }
export type ResultOf<C extends CallCommand> = ResultMap[C]

/** 환자 자료 답이 끝났다: 조각은 sink(Worker)로 갔고, 부른 쪽에는 이것만 */
export type StreamResult = { id: string; count: number }
export type SendResult<C extends PatientSendCommand> = C extends 'store.save' ? { saved: true } : StreamResult

// 웹 → 확장 → 도우미
export type Request = { v: 1; id: string; cmd: CommandName; args: Record<string, unknown> }
export type SendRequest = { v: 1; id: string; cmd: PatientSendCommand; args: { payload: string } }
// 도우미 → 확장 → 웹 (메시지 하나 ≤ 1MB)
export type Reply =
  | { v: 1; id: string; type: 'result'; data: unknown }
  | { v: 1; id: string; type: 'chunk'; seq: number; data: string }
  | { v: 1; id: string; type: 'end'; count: number; bytes: number; sha256: string }
  | { v: 1; id: string; type: 'progress'; done: number; total: number }
  | { v: 1; id: string; type: 'error'; code: string }

export type BridgeState =
  | 'connecting'
  | 'ready'
  | 'no-extension'
  | 'no-helper'
  | 'busy'
  | 'update-helper'
  | 'update-extension'
  | 'disconnected'
  // 바로 잇기(spec helper-direct REQ-10804): 크롬이 '이 기기의 다른 앱' 허용을 묻는 중(연결 중과 같다) · 크롬에서 막혀 있음(도우미 없음과 같다)
  | 'asking'
  | 'not-allowed'

/**
 * 크롬의 루프백(이 기기) 접근 허용 상태(spec helper-direct design.md 5.1). 바깥(lib/helperLink)이 묻기만 해서 넘긴다.
 * unknown = 크롬이 허용 이름을 모른다(옛 크롬, 묻는 창 없이 열린다)
 */
export type DirectPermission = 'granted' | 'prompt' | 'denied' | 'unknown'
/**
 * 확장이 없을 때 도우미 창구(HELPER_URL)로 바로 잇기(spec helper-direct AC-10804.5·.6).
 * direct가 없으면(아직 잇지 않은 화면) 웹소켓을 열지 않는다(지금처럼 no-extension). denied면 열지 않고 not-allowed,
 * prompt면 allowPrompt(비트 PC 연결 화면)일 때만 연다(묻는 동안 asking). 아니면 no-helper — 크롬 묻는 창을 띄우지 않는다
 */
export type DirectOptions = { direct?: DirectPermission; allowPrompt?: boolean }

/** 환자 자료 조각을 받는 곳(Worker 전용 포트). 통로는 data를 풀지 않고 넘긴다 */
export type ChunkSink = {
  chunk(id: string, seq: number, data: string): void
  end(id: string, count: number, bytes: number, sha256: string): void
  abort(id: string, code: string): void
}

/** hello 결과. 버전을 받지 못한 상태(no-extension·no-helper·busy·not-allowed)에는 버전 칸이 없다 */
export type HelloResult = {
  state: BridgeState
  helperVersion?: string
  extensionVersion?: string
  /**
   * 바로 잇기(도우미 창구 웹소켓)로 판을 맞췄으면 'direct'(spec helper-direct AC-10806.1, 확장 판 칸 없음).
   * 확장 길은 지금 답 모양 그대로라 이 칸이 없다 — 없으면 확장 길이다
   */
  link?: 'direct'
  helperUpdateAvailable: boolean
}

export type Progress = { id: string; done: number; total: number }

/** 통로가 쓰는 chrome.runtime 모양만. 진짜 chrome.runtime이 이 모양에 맞는다(client.test.ts 타입 시험) */
export type PortLike = {
  postMessage(message: unknown): void
  disconnect(): void
  onMessage: { addListener(fn: (message: unknown) => void): void }
  onDisconnect: { addListener(fn: () => void): void }
}
export type ChromeRuntimeLike = {
  connect(extensionId: string): PortLike
  lastError?: { message?: string }
}

export type Bridge = {
  state(): BridgeState
  onState(fn: (s: BridgeState) => void): () => void
  /** bit.input 진행(숫자만, AC-004.10) */
  onProgress(fn: (p: Progress) => void): () => void
  /** 버전 맞추기까지(AC-004.3·004.4) */
  hello(): Promise<HelloResult>
  /** 숫자·상태 명령과 수납 명령(답 모양 검사, AC-004.6) */
  call<C extends CallCommand>(cmd: C, args: ArgsOf<C>): Promise<ResultOf<C>>
  /** 환자 자료 명령: 조각은 sink로, 약속은 {id, count}(AC-004.5) */
  stream<C extends PatientCommand>(cmd: C, args: ArgsOf<C>): Promise<StreamResult>
  /** Worker가 만든 JSON 글자를 봉투 args.payload에 그대로(AC-004.9) */
  send<C extends PatientSendCommand>(cmd: C, payload: string): Promise<SendResult<C>>
  close(): void
}
