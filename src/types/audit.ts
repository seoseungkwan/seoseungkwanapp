import type { OwnItem } from './auditOwn'
import type { DateRange } from './dates'
import type { ErrorCode } from './errors'
import type { Basis, Grade, RuleSettings, RuleUpdate } from './precheck'

// 실사 대비(specs/audit-ready design.md 2절): 화면과 Worker가 함께 쓰는 모양. 환자 줄(AuditRow)은 화면 메모리와 components/claim/rows에만 있다

export type AuditMark = 'ok' | 'wrong'
/** own = 원장이 더한 볼 것(specs/audit-own) */
export type AuditOptions = { settings: RuleSettings; updates: RuleUpdate[]; own: OwnItem[] }
/** 한 건. key = `${ruleId}|${chart}|${date}` (표시의 열쇠). 같은 건의 걸린 내용이 다르면 ' / '로 잇는다 */
export type AuditRow = { key: string; date: string; chart: string; name: string; detail: string }
export type AuditGroup = { ruleId: string; title: string; message: string; basis: Basis[]; grade: Grade; kind: 'own' | 'self' | 'blank' | 'rule' | 'case'
  total: number; months: Record<string, number>; last: string; rows: AuditRow[] /* 최근부터 300건 */
  unseen?: string[] /* own만: 다 읽었는데 이 항목으로는 못 본 달 */ }
export type AuditDrugClass = 'local_anesthetic' | 'steroid_injection' | 'contrast'
export type AuditDrug = { key: string; name: string; cls: AuditDrugClass; claimed: Record<string, number>; bought: Record<string, number>; unread: number } // 달 → 수. unread는 수량을 못 읽은 청구 줄
export type AuditMonthState = 'done' | 'empty' | 'failed'
export type AuditView = { months: { month: string; state: AuditMonthState; visits: number }[]; ran: string[]; groups: AuditGroup[]
  drugs: AuditDrug[]; purchase: { files: { name: string; from: string; to: string }[]; months: string[]; loose: number } } // loose: 청구한 약과 잇지 못한 줄
export type PurchaseColumn = 'code' | 'name' | 'qty' | 'date'
export type PurchasePick = { sheet: number; header: number; cols: Partial<Record<PurchaseColumn, number>>; month?: string }
/** unread = 날짜나 수량을 못 읽어 더하지 않은 줄 */
export type PurchaseResult = { state: 'ok'; lines: number; unread: number; from: string; to: string; overlap: boolean } | { state: 'clash'; from: string; to: string } | { state: 'pick'; unread: number; sheet: number; header: number; heads: string[]; found: PurchasePick['cols'] }
/** 사람이 적는 값: 시작할 때 남은 것 · 한 포장에 든 수 */
export type DrugInput = { start: number; pack: number }
export type AuditAsk =
  | { kind: 'month'; month: string; visible: DateRange; stream: string; options: AuditOptions }
  | { kind: 'mark'; month: string; state: 'empty' | 'failed' }
  | { kind: 'gone'; month: string; keys: string[] } // keys 가운데 다시 읽은 그 달에 이제 안 걸리는 것
  | { kind: 'view'; months: string[]; own: OwnItem[] } // own = 지금 항목 목록: 이름 · 메모는 이것을 쓰고 여기 없는 항목은 버린다
  | { kind: 'names' } // 마지막으로 살펴본 달의 처방 목록: 보험코드(없으면 비트 코드) → 이름
  | { kind: 'purchase'; name: string; bytes: ArrayBuffer; pick: PurchasePick | null }
  | { kind: 'purchaseClear' } | { kind: 'clear' }
  | { kind: 'excel'; what: 'risk' | 'wrong'; months: string[]; marks: [string, AuditMark][]; own: OwnItem[] }
  | { kind: 'excel'; what: 'drug'; months: string[]; inputs: [string, DrugInput][] }
export type AuditAnswers = { month: { visits: number }; mark: null; gone: string[]; view: AuditView; names: Record<string, string>; purchase: PurchaseResult; purchaseClear: null; clear: null; excel: ArrayBuffer }
export type AuditRequest = AuditAsk & { id: number }
export type AuditReply = { id: number; ok: true; value: AuditAnswers[AuditAsk['kind']] } | { id: number; ok: false; code: ErrorCode }

/** 화면이 부르는 Worker 입구. 만드는 함수는 workers/auditClient.ts의 createAuditClient(onLost) */
export type AuditClient = {
  worker(): Worker // 통로에 붙일 Worker
  month(month: string, visible: DateRange, stream: string, options: AuditOptions): Promise<{ visits: number }>
  mark(month: string, state: 'empty' | 'failed'): Promise<null>
  gone(month: string, keys: string[]): Promise<string[]>
  view(months: string[], own: OwnItem[]): Promise<AuditView>
  names(): Promise<Record<string, string>>
  purchase(file: File, pick: PurchasePick | null): Promise<PurchaseResult>
  clearPurchase(): Promise<null>
  clear(): Promise<null>
  excel(ask: { what: 'risk' | 'wrong'; months: string[]; marks: [string, AuditMark][]; own: OwnItem[] } | { what: 'drug'; months: string[]; inputs: [string, DrugInput][] }): Promise<ArrayBuffer>
  close(): void
}
/** 안쪽 칸 */
export type AuditTab = 'risk' | 'drug' | 'docs' | 'notice' | 'cases'
/** 기간: 오늘이 든 달부터 n달, 또는 통보 칸에서 넘어온 조사 기간(YYYY-MM) */
export type AuditPeriod = { back: 6 | 12 | 36 } | { from: string; to: string }
