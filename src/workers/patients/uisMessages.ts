import type { BitSpan, BitUse } from '@/lib/inventory/bitUse'
import type { InvBitMonth } from '@/types/inventory'
import type {
  ExcelMessage,
  FilteredLapsed,
  FilteredRecall,
  FilteredReservations,
  InjectionsPlan,
  LapsedListFilters,
  PatientsWorkerMessage,
  RecallFilters,
  RecallView,
  ReservationCounts,
  ReservationFilters,
  ReservationPick,
} from '@/types/patients'

// 이 PC의 의사랑 자료를 읽는 Worker(uisLocal.ts) ↔ 화면(specs/uis-helper REQ-18115).
// 고르기 · 표시 · 엑셀의 말은 비트 명단 Worker(PatientsScreenMessage · PatientsWorkerMessage)와 같다: 같은 도구 화면을 쓴다

export type UisListTool = 'lapsed' | 'reservations' | 'recall'

export type UisLocalRequest =
  /** 명단 셋을 만든다. turn이 바뀌면 앞 읽기는 버린다 */
  | { type: 'uis-read'; turn: number; today: string; injections: InjectionsPlan }
  /** 재고: 물은 코드의 날마다 나간 양(환자 값 없음). turn = 이 PC 자료를 읽은 번 */
  | { type: 'uis-use'; ask: number; turn: number; today: string; span: BitSpan; codes: string[] }
  /** 재고: 물품에 이을 코드 목록(달마다 코드 · 이름) */
  | { type: 'uis-codes'; ask: number; turn: number; today: string }
  | { type: 'filter'; tool: 'recall'; filters: RecallFilters }
  | { type: 'filter'; tool: 'reservations'; filters: ReservationFilters }
  | { type: 'filter'; tool: 'lapsed'; filters: LapsedListFilters }
  | { type: 'mark'; key: string; on: boolean; today: string }
  | { type: 'mark-many'; keys: string[]; on: true; today: string }
  | { type: 'recall-mark'; keys: string[]; on: boolean; today: string }
  | { type: 'excel'; ask: number; tool: 'recall'; filters: RecallFilters }
  | { type: 'excel'; ask: number; tool: 'reservations'; filters: ReservationFilters }
  | { type: 'excel'; ask: number; tool: 'lapsed'; filters: LapsedListFilters }

/** 명단 셋의 머리. notes = 무엇을 모르는지(환자 값 없음). recall.view가 null이면 정기 주사 설정을 못 읽은 것(code) */
export type UisLists = {
  /** 보냄 · 연락함 표시를 못 읽은 번호. 명단은 보이고 표시는 막는다 */
  storeCode: string | null
  lapsed: { total: number; notes: string[] }
  reservations: { total: number; notes: string[]; pick: ReservationPick; dayCounts: ReservationCounts }
  recall: { view: RecallView; code: null } | { view: null; code: string }
}

export type UisLocalReply =
  | ({ type: 'uis-lists'; turn: number; ok: true } & UisLists)
  | { type: 'uis-lists'; turn: number; ok: false; code: string }
  | { type: 'uis-use'; ask: number; ok: true; use: BitUse }
  | { type: 'uis-use'; ask: number; ok: false; code: string }
  | { type: 'uis-codes'; ask: number; ok: true; months: InvBitMonth[] }
  | { type: 'uis-codes'; ask: number; ok: false; code: string }
  | FilteredRecall
  | FilteredReservations
  | FilteredLapsed
  | Extract<PatientsWorkerMessage, { type: 'marked' }>
  | ExcelMessage
