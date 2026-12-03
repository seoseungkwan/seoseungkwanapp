import type { RxGroupDef } from '@/types/analysis'
import type { DoctorBreakdown, Ledger, RsvKindDef, SunapEdit, SunapFixedDay, SunapShareCell, SunapTotals } from '@/types/sunap'

// 수납일지 장부 Worker 메시지 약속 (spec sunap-ilji design.md 'Worker 메시지', REQ-4904) [환자 자료 구역].
// 화면 훅(useSunapWorker)은 이 타입으로 주고받는다. 통로 포트는 기존 connectScreenBridge가 {type: 'bridge-port'}로 넘긴다.
//
// 불러오기 차례(화면): bridge.stream('contact.targets', {kind: 'sunap', from: day, to: day})와
// bridge.stream('store.load', {months: [day의 YYYY-MM]})를 열고, 둘 다 끝나면(또는 거절되면) 그 결과를 load에 실어 보낸다.
// 조각은 통로 포트로 Worker에 바로 가고, 화면이 쥐는 것은 {id}·오류 번호뿐이다

/** 화면이 연 스트림 하나의 결과: 끝났으면 {id}(StreamResult.id), 거절됐으면 {code}(BridgeError.code) */
export type SunapStreamRef = { id: string } | { code: string }

/** 고친 칸 몇 개(값 바꾸기, 빈 비고는 비고 지우기) 또는 칸 하나 되돌리기([비트 값으로]·예약 '비트 따라가기') */
export type SunapPatch = Partial<SunapEdit> | { revert: keyof SunapEdit }

export type SunapLoadMessage = {
  type: 'load'
  day: string // YYYY-MM-DD
  kinds: RsvKindDef[] // 설정의 다음 예약 종류 목록(spec sunap-kinds AC-5502.4). Worker가 readKinds로 다시 본다
  blockDef: RxGroupDef | null // 설정에서 고른 Block 묶음 정의(안 골랐으면 null)
  ptDef: RxGroupDef | null // 물리치료 묶음 정의
  targets: SunapStreamRef // contact.targets {kind: 'sunap', from: day, to: day}
  store: SunapStreamRef // store.load {months: [day.slice(0, 7)]}
}

/**
 * 서버에서 읽은 그날을 PC 값에 합치기(spec sunap-share AC-1104.3). ask = 화면 훅의 정수(같은 ask의 merged·error로 풀림).
 * cells = sunap_edits 칸(null = 지운 칸, 3,000칸까지), closedAt = sunap_days 마감 시각(마감 전 null), fixed = sunap_fixed(줄 없으면 null)
 */
export type SunapMergeMessage = {
  type: 'merge'
  ask: number
  day: string
  cells: SunapShareCell[]
  closedAt: string | null
  fixed: SunapFixedDay | null
}

/**
 * 화면 → Worker. edit·close·reopen·merge·share-done·share-all은 마지막으로 불러온 날에 한다(같은 줄에서 차례대로).
 * share-done = 서버가 받은 칸(그 날이 지금 날이 아니면 버림), share-all = [저장] 때 그날 모든 고친 칸을 달라(spec sunap-share AC-1104.4·1104.5)
 */
export type SunapScreenMessage =
  | SunapLoadMessage
  | { type: 'edit'; chart: string; patch: SunapPatch }
  | { type: 'close'; now: number } // Date.now()
  | { type: 'reopen' }
  | SunapMergeMessage
  | { type: 'share-done'; day: string; cells: SunapShareCell[] }
  | { type: 'share-all'; ask: number }

export type SunapOp = 'load' | 'edit' | 'close' | 'reopen' | 'merge' | 'share-done' | 'share-all'

/**
 * 서버로 보낼 그날 칸(spec sunap-share AC-1104.1·1104.5). cells = 차트번호·칸 이름·값(null = 지운 칸·개인정보 모양 비고)뿐,
 * fixed = 보낼 고정값(없으면 null), held = 개인정보 모양이라 value를 null로 바꾼 비고 수
 */
export type SunapOutbox = { day: string; cells: SunapShareCell[]; fixed: SunapFixedDay | null; held: number }

/**
 * 장부 보기 = buildLedger 결과 + dayTotals. doctors는 장부의 진료의 이름 목록 대신 원장님별 수
 * (ledgerDoctors, spec sunap-doctors AC-5003.2): 원장님(미지정 빼고) 두 분 이상일 때만, 아니면·옛 도우미 답이면 null
 */
export type SunapLedgerView = Omit<Ledger, 'doctors'> & { totals: SunapTotals; doctors: DoctorBreakdown | null }

/**
 * Worker → 화면. edit·close·reopen은 PC 저장(store.save)이 됐다는 답이 온 뒤에만 ledger를 보낸다.
 * closed는 close 저장 뒤 ledger 다음에 온다: 화면이 이 숫자와 고정값으로 서버(saveSunapFixed·closeSunapDay)에 올린다.
 * outbox(ask null)는 load·edit·close·reopen·merge·share-done(바뀌었을 때) 뒤에 저절로 온다 — 화면이 서버로 보낼 칸.
 * share-all의 답은 그 ask를 실은 outbox, merge의 답은 merged(+ 뒤따르는 ask null outbox)다.
 * error는 오류 번호만 싣는다(merge·share-all이면 ask도). 실패한 일(op)은 PC 저장을 바꾸지 않았다
 */
export type SunapWorkerMessage =
  | ({ type: 'ledger' } & SunapLedgerView)
  | { type: 'closed'; day: string; totals: SunapTotals; late: boolean; fixed: SunapFixedDay['fixed'] }
  | { type: 'merged'; ask: number; day: string; taken: number }
  | ({ type: 'outbox'; ask: number | null } & SunapOutbox)
  | { type: 'error'; op: SunapOp; code: string; ask?: number }

/** 비고 칸 글자 수 한도 */
export const SUNAP_NOTE_MAX = 100
