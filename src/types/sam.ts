import type { Basis, Grade } from '@/types/precheck'

// SAM점검(specs/sam-check)에서 Worker와 화면이 함께 쓰는 모양. 이름 · 진료일이 든 모양은 화면과 Worker 메모리에만 있다(ADR-081)

export type SamKind = '건강보험' | '의료급여' | '자동차보험'

/** 상병 한 줄. pos: 주 · 부 · 배제 */
export type SamDx = { code: string; pos: '주' | '부' | '배제' }
/** 처방 한 줄. amt는 가산 전 금액(원외처방은 0), full = 전액 본인부담(U항), out = 원외처방 */
export type SamItem = { code: string; qty: number; amt: number; full: boolean; out: boolean }

/** 명세서 하나(lib/precheck/sam 안에서만). who는 사람을 가르는 글(이름 + 주민번호)이라 밖으로 내보내지 않는다 */
export type SamClaim = {
  key: string
  no: string
  kind: SamKind
  who: string
  name: string
  date: string
  dx: SamDx[]
  items: SamItem[]
  memos: string[]
}
export type SamFile = { kind: SamKind; institution: string; claims: SamClaim[] }

/** 병원이 더한 처방-상병 짝. need = 이 상병이 있어야 함, ok = 이 상병이면 괜찮음 */
export type SamPair = { code: string; dx: string[]; mode: 'need' | 'ok' }
/** 통보서에서 깎인 처방(이름 · 번호 · 진료일 없음). dx3 = 주상병 앞 세 자리(모르면 빈 글), day = 넣은 날 */
export type SamCut = { code: string; reason: string; dx3: string; n: number; amt: number; day: string }
export type SamSettings = { pairs: SamPair[]; cuts: SamCut[] }

// ── 화면으로 보내는 보기 모양 ─────────────
export type SamFileView = { kind: SamKind; claims: number; from: string; to: string }
export type SamClaimView = {
  key: string
  no: string
  kind: SamKind
  name: string
  date: string
  dx: SamDx[]
  items: (SamItem & { name: string })[]
  memos: string[]
}
/** 걸린 명세서 하나. codes = 걸린 처방 줄의 코드 */
export type SamHit = { claim: string; detail: string; codes: string[]; amt: number; grade: Grade }
export type SamGroup = { id: string; title: string; grade: Grade; message: string; basis: Basis[]; amt: number; hits: SamHit[] }
export type SamResult = {
  files: SamFileView[]
  /** 명세서 열쇠 → 명세서. 걸린 명세서만 싣는다 */
  claims: Record<string, SamClaimView>
  groups: SamGroup[]
  totals: { claims: number; amt: number; high: number; mid: number; low: number; hitAmt: number }
  rules: { used: number; skipped: number }
  /** 같은 명세서라 한 번만 센 수 */
  repeated: number
}

/** 통보서 칸. code · amt는 꼭 있어야 한다 */
export type NoticeColumn = 'code' | 'amt' | 'reason' | 'name' | 'no' | 'dx'
export type NoticePick = { header: number; cols: Partial<Record<NoticeColumn, number>> }
export type NoticeRow = { code: string; codeName: string; reason: string; dx3: string; n: number; amt: number }
export type NoticeResult =
  | { state: 'ok'; rows: NoticeRow[]; lines: number; amt: number; matched: number }
  | { state: 'pick'; header: number; heads: string[]; found: NoticePick['cols'] }
