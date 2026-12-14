import type { CommandName } from '@/types/bridge'

// 체험판 자료 묶음의 약속(specs/demo design.md 5·6절). 값은 모두 지어낸 것이다.
// 세계(DemoWorld) 하나에서 DB 표와 비트 원본 답이 모두 나온다 → 화면끼리 숫자가 맞는다(AC-14006.3)

// ── 한 줄기 자료 ────────────────────────────────────────────────
export type DemoDoctor = { id: 'd1' | 'd2' | 'd3'; name: string }

export type DemoInsurance = '건강보험' | '의료급여1종' | '의료급여2종' | '자동차보험' | '산재' | '일반'

export type DemoPatient = {
  /** 숫자만 */
  chart: string
  /** 가운데가 ○ */
  name: string
  sex: 'M' | 'F'
  /** YYYY-MM-DD */
  birth: string
  /** 010-0000-으로 시작 */
  phone: string
  city: string
  town: string
  insurance: DemoInsurance
  /** 처음 온 날 */
  firstDate: string
}

export type DemoOrderKind = 'fee' | 'block' | 'injection' | 'drug' | 'exam' | 'physio' | 'manual' | 'eswt' | 'other'

export type DemoOrder = {
  kind: DemoOrderKind
  code: string
  name: string
  qty: number
  days: number
  /** 급여면 참, 비급여면 거짓 */
  covered: boolean
  /** 이 줄의 총액(원 단위 정수) */
  amount: number
}

export type DemoNote = { kind: 'subj' | 'exam' | 'img' | 'dx' | 'plan'; text: string }

export type DemoPay = { cash: number; card: number; transfer: number; unpaid: number }

export type DemoVisitKind = 'new' | 'first90' | 'return'

export type DemoNextKind = '주사' | '진료' | '도수' | '체외충격파'

export type DemoVisit = {
  /** 그 접수 하나의 열쇠(날짜 + 차례) */
  key: string
  date: string
  /** HH:MM */
  time: string
  chart: string
  doctor: DemoDoctor['id']
  kind: DemoVisitKind
  orders: readonly DemoOrder[]
  dx: readonly { code: string; name: string; main: boolean }[]
  notes: readonly DemoNote[]
  /** 비트에 이미 들어 있는 청구메모. 없으면 null */
  memo: string | null
  /** 총진료비 = 처방 총액의 합 = 본인부담 + 청구액 */
  total: number
  patientPay: number
  claim: number
  pay: DemoPay
  next: { date: string; time: string; kind: DemoNextKind } | null
}

export type DemoAppt = {
  id: string
  date: string
  time: string
  minutes: number
  chart: string
  kind: DemoNextKind
  /** 시행자(도수·충격파) 이름 또는 원장님 이름 */
  who: string
  state: 'planned' | 'came' | 'noshow' | 'cancelled'
}

export type DemoStaff = { id: string; name: string; job: '원장' | '간호' | '물리치료' | '방사선' | '원무'; joined: string }

export type DemoWorld = {
  /** 한국 날짜 YYYY-MM-DD */
  today: string
  /** 자료가 시작하는 날(24달 전 달의 1일) */
  from: string
  doctors: readonly DemoDoctor[]
  staff: readonly DemoStaff[]
  patients: readonly DemoPatient[]
  patient(chart: string): DemoPatient | null
  /** 문을 연 날인가(일요일·쉬는 날 거짓) */
  isOpen(date: string): boolean
  /** 그날 접수(시각 차례). 쉬는 날·범위 밖·내일부터는 빈 목록 */
  visitsOn(date: string): readonly DemoVisit[]
  /** 그날 예약(지난 1년 ~ 앞으로 8주) */
  apptsOn(date: string): readonly DemoAppt[]
}

// ── 저장 응답기 ─────────────────────────────────────────────────
export type Row = Record<string, unknown>

/** DB의 default·트리거·겹침 열쇠 흉내 */
export type TableRule = {
  /** 줄을 가르는 열쇠 칸(없으면 ['id']) */
  key?: readonly string[]
  /** on_conflict를 말하지 않은 upsert가 보는 겹침 열쇠(없으면 key) */
  conflict?: readonly string[]
  /** 새 줄에 채울 값(빠진 칸만) */
  defaults?: (w: DemoWorld) => Row
  /** 고칠 때 늘 새로 적는 칸(예: updated_at) */
  touch?: readonly string[]
  /** 그 밖의 겹침 열쇠들(unique). 겹치면 23505 */
  unique?: readonly (readonly string[])[]
  /** 줄을 지울 때 함께 지울 표(묶인 줄) */
  cascade?: readonly { table: string; column: string }[]
  /** 이 줄을 쓰는 표. 쓰는 줄이 하나라도 있으면 지우지 못한다(23503) */
  restrict?: readonly { table: string; column: string }[]
  /** 넣거나 고치기 앞의 트리거 · check: 적을 줄을 돌려준다. DemoError를 던지면 그 저장 전체가 막힌다. old는 넣기면 null */
  before?: (row: Row, old: Row | null, db: DemoDb, w: DemoWorld) => Row
  /** 넣기 · 고치기 · 지우기 뒤의 트리거(다른 표 고치기). 넣기면 old가, 지우기면 now가 null */
  after?: (change: { now: Row | null; old: Row | null }, db: DemoDb, w: DemoWorld) => void
}

export type DemoDb = {
  /** 지금 줄(처음 값 + 적은 것). 돌려준 배열을 고쳐도 저장되지 않는다 */
  rows(table: string): Row[]
  insert(table: string, rows: readonly Row[]): Row[]
  update(table: string, match: (row: Row) => boolean, patch: Row): Row[]
  remove(table: string, match: (row: Row) => boolean): Row[]
  /** 표가 아닌 작은 값(도우미 달 파일·연결 상태 등) */
  get(name: string): unknown
  set(name: string, value: unknown): void
}

export type DemoFile = { name: string; type: string; body: string | Uint8Array }

// ── 비트 흉내 ───────────────────────────────────────────────────
/** small = 작은 답 하나 · text = 조각으로 나눠 보낼 글(도우미가 주는 JSON 글자 그대로) · error = 오류 번호 */
export type BitAnswer = { small: unknown } | { text: string } | { error: string }

export type AiRequest = { path: string; method: string; query: URLSearchParams; body: unknown }

export type DemoPack = {
  tables?: (w: DemoWorld) => Record<string, Row[]>
  rules?: Record<string, TableRule>
  rpc?: Record<string, (args: Row, db: DemoDb, w: DemoWorld) => unknown>
  bit?: Partial<Record<CommandName, (args: Row, db: DemoDb, w: DemoWorld) => BitAnswer>>
  /** 열쇠는 주소(`/api/ai/report` 등) */
  ai?: Record<string, (req: AiRequest, db: DemoDb, w: DemoWorld) => Response | Promise<Response>>
  /** 열쇠는 `<바구니>/<경로>` */
  files?: (w: DemoWorld) => Record<string, DemoFile>
}
