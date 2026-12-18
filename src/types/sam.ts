import type { ErrorCode } from '@/types/errors'
import type { Basis, Grade, RuleSettings, RuleUpdate } from '@/types/precheck'

// SAM점검(specs/sam-check)에서 Worker와 화면이 함께 쓰는 모양. 이름 · 진료일이 든 모양은 화면과 Worker 메모리에만 있다(ADR-081)

export type SamKind = '건강보험' | '의료급여' | '자동차보험'

/** 상병 한 줄. pos: 주 · 부 · 배제 */
/** name = 비트 상병 이름(청구 점검만, claim-dx-suggest AC-16102.1). SAM 파일에는 없다 */
export type SamDx = { code: string; pos: '주' | '부' | '배제'; name?: string }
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
/** said = 머리줄에 적힌 명세서 수(못 읽으면 없음). 파일이 잘렸는지 본다 */
export type SamFile = { kind: SamKind; institution: string; claims: SamClaim[]; said?: number }

/** 처방별 필요 상병의 등급(specs/claim-own-dx): 청구메모 점검 경고의 세 등급과 '추천 상병 확인' 칸 */
export type OwnGrade = Grade | '추천'
/**
 * 병원이 더한 처방-상병 짝. need = 이 상병이 있어야 함, ok = 이 상병이면 괜찮음.
 * plus가 있는 ok 짝은 청구메모 점검도 본다: 기본 기준은 그대로 두고 이 상병도 통과시킨다(claim-easy AC-15303.2). 없는 ok 짝은 SAM점검만 본다
 * grade는 청구메모 점검에서 need 짝의 상병이 없을 때 보이는 자리(claim-own-dx AC-15201.1). 칸이 없는 옛 짝은 '확인필요'다. SAM점검은 보지 않는다
 */
export type SamPair = { code: string; dx: string[]; mode: 'need' | 'ok'; grade?: OwnGrade; plus?: true }
/** 통보서에서 깎인 처방(이름 · 번호 · 진료일 없음). dx3 = 주상병 앞 세 자리(모르면 빈 글), day = 넣은 날 */
export type SamCut = { code: string; reason: string; dx3: string; n: number; amt: number; day: string }
export type SamSettings = { pairs: SamPair[]; cuts: SamCut[] }

// ── 화면으로 보내는 보기 모양 ─────────────
/** said = 파일에 적힌 명세서 수. 읽은 수(claims)보다 클 때만 있다 */
export type SamFileView = { kind: SamKind; claims: number; from: string; to: string; said?: number }
export type SamClaimView = {
  key: string
  no: string
  kind: SamKind
  name: string
  date: string
  dx: (SamDx & { name: string })[]
  items: (SamItem & { name: string })[]
  memos: string[]
}
/** 처방 하나(또는 한 갈래)에 있어야 할 상병(REQ-13006). dx가 비면 use 글만 보인다. from = 무엇을 보고 만든 표인가 */
export type SamNeed = {
  id: string
  name: string
  kind: string
  use: string
  dx: { code: string; name: string }[]
  /** dx에 다 못 보인, 이 밖에 맞는 상병(약 · 검사) */
  also?: { code: string; name: string }[]
  /** 청구할 때 알아 둘 한 줄 */
  tip?: string
  /** 급여기준이 허가보다 좁은 약. use · dx는 급여되는 것만 있다 */
  narrow?: true
  from: '급여기준' | '허가사항' | '부위' | '갈래' | '우리 의원 짝'
  basis: Basis[]
}
/** 올린 파일에 나온 처방 하나. n = 나온 줄 수, needs가 비면 있어야 할 상병이 아직 정해지지 않은 처방이다 */
export type SamSeen = { code: string; name: string; n: number; needs: SamNeed[] }

/** 걸린 명세서 하나. codes = 걸린 처방 줄의 코드 */
export type SamHit = { claim: string; detail: string; codes: string[]; amt: number; grade: Grade }
/** 까닭 하나. id: 규칙 번호 · `site:` · `kind:` · `drug:`(처방별 상병, SamNeed.id) · `NEED:코드`(병원 짝) · `CUT:코드`(깎인 처방). need = 상병 때문에 걸린 묶음만 */
export type SamGroup = { id: string; title: string; grade: Grade; message: string; basis: Basis[]; need?: SamNeed; amt: number; hits: SamHit[] }
export type SamResult = {
  files: SamFileView[]
  /** 보험 종류마다 명세서 수와 처방 금액 합(한 번만 센 것) */
  kinds: { kind: SamKind; claims: number; amt: number }[]
  /** 명세서 열쇠 → 명세서. 걸린 명세서만 싣는다 */
  claims: Record<string, SamClaimView>
  groups: SamGroup[]
  /** 파일에 나온 처방, 많이 나온 차례(진찰료 빼고) */
  seen: SamSeen[]
  rules: { used: number; skipped: number }
  /** 똑같은 명세서라 한 번만 센 수 */
  repeated: number
}

/** 통보서 칸. code · amt는 꼭 있어야 한다 */
export type NoticeColumn = 'code' | 'amt' | 'reason' | 'name' | 'no' | 'dx'
export type NoticeCols = Partial<Record<NoticeColumn, number>>
/** 사람이 고른 칸. sheet · header는 0부터 센 시트 · 머리글 줄 */
export type NoticePick = { sheet: number; header: number; cols: NoticeCols }
/** 처방 · 까닭 · 주상병 앞 세 자리마다 한 줄. who는 화면에만 보이고 저장하지 않는다 */
export type NoticeRow = { code: string; codeName: string; reason: string; dx3: string; n: number; amt: number; who: { no: string; name: string }[] }
export type NoticeResult =
  | { state: 'ok'; rows: NoticeRow[]; lines: number; amt: number }
  | { state: 'pick'; sheet: number; header: number; heads: string[]; found: NoticeCols }

// ── 도우미가 찾은 청구 파일 ─────────────
/** id = 도우미가 준 번호(주소 아님), place: 안 보냄 · 보냄 · 보관됨, month = 진료한 달 YYYYMM, at = 만든 때(YYYY-MM-DDTHH:mm). month · claims는 못 읽으면 null */
export type SamFound = { id: string; place: 'new' | 'sent' | 'kept'; kind: SamKind; month: string | null; claims: number | null; at: string }
/** found = 송신 프로그램 폴더가 있나. locked = 원본 없이 잠긴 전송본만 남은 파일의 만든 때 */
export type SamFolderView = { found: boolean; files: SamFound[]; locked: string[] }

// ── 화면 ↔ Worker ─────────────
/** 점검할 때 쓰는 설정. settings · updates는 청구메모와 같은 점검 규칙 설정이고 환자 정보가 아니다 */
export type SamOptions = { settings: RuleSettings; updates: RuleUpdate[]; sam: SamSettings }
export type SamAsk =
  | { kind: 'check'; files: ArrayBuffer[]; options: SamOptions }
  /** 도우미가 통로로 준 목록. stream = 그 답의 번호(조각은 통로 포트로 온다) */
  | { kind: 'folder'; stream: string }
  /** 목록에서 고른 파일 점검. streams = 파일마다 그 답의 번호 */
  | { kind: 'found'; streams: string[]; options: SamOptions }
  | { kind: 'recheck'; options: SamOptions }
  /** 처방별 상병 찾기. 처방 코드나 글(환자 값 아님) */
  | { kind: 'needs'; query: string }
  /** file이 null이면 방금 올린 통보서를 고른 칸(pick)으로 다시 읽는다 */
  | { kind: 'notice'; file: ArrayBuffer | null; pick: NoticePick | null }
  | { kind: 'excel' }
  | { kind: 'clear' }
/** bad = 청구 파일이 아니어서 뺀 파일의 차례(0부터) */
export type SamChecked = { result: SamResult; bad: number[] }
export type SamAnswers = { check: SamChecked; folder: SamFolderView; found: SamChecked; recheck: SamChecked; needs: SamNeed[]; notice: NoticeResult; excel: ArrayBuffer; clear: null }
export type SamRequest = SamAsk & { id: number }
export type SamReply = { id: number } & ({ ok: true; value: SamAnswers[keyof SamAnswers] } | { ok: false; code: ErrorCode })
