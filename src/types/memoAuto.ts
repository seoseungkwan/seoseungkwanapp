import type { Phrases } from '@/lib/precheck/memo/types'

// 메모 설정 저절로 맞추기 모양(specs/memo-auto design.md 1절). 런타임 코드 없음 — 상수만.
// 서버 표 claim_memo_auto(병원마다 한 줄)의 앱 모양이다. DB 칸 이름(auto_on · last_eval, 스네이크)과의 바꾸기는 lib/storage/memoAuto.ts 한 곳이다.
// 차트 원문 · 환자 이름 · 차트번호 · 진료 날짜는 없다(틀 글은 서로 다른 환자 2명 이상 · 진료 3번 이상에서 나온 것만, ADR-071)

/** 한도(AC-10703.6 · AC-10702.2 · AC-10703.4) */
export const AUTO_LIMITS = {
  changes: 200,
  blocked: 500,
  pending: 50,
  asks: 30,
  origin: 2000,
  months: 13,
  text: 300,
  handPerSave: 20,
  /** 일곱 칸 UTF-8 바이트 합(앱 한도, DB는 1,000,000) */
  bytes: 900_000,
  /** 사람 적기 칸 값 하나(canon 글) — 넘으면 값 없이 big */
  valueBytes: 4_000,
  /** 처방 문구 · 원장님마다 · 모양 후보의 자리 증거 진료 */
  minEvidence: 5,
  /** 차트 말 후보의 자리 증거 진료 */
  minWordEvidence: 3,
} as const

/** 칸 경로: JSON Pointer(RFC 6901). 목록 칸의 한 줄은 `@열쇠`(`/learned/@l1a2b3c4d`, `/TPL/siteWords/@KK090+KK091|무릎`) */
export type FieldPath = string
/** 칸 주인: 사람이 정함 · 프로그램이 씀 · 기본값 그대로(채울 수 있음) */
export type Owner = 'hand' | 'auto' | 'blank'
/** 칸 주인 기록. v = valueHash(그때 쓴 값) */
export type OriginMark = { who: 'hand' } | { who: 'auto'; v: string }
/** 칸 고침 하나. before · after 칸이 없으면 '없음', big = 값이 커서 값 없이 둠 */
export type FieldEdit = { path: FieldPath; before?: unknown; after?: unknown; big?: true }
export type ChangeKind = 'shape' | 'line' | 'doctor' | 'word' | 'reset'
/** 사람이 바꾼 길(design.md 8-3 표) */
export type HandVia = 'learn' | 'ask' | 'settings' | 'admin' | 'style' | 'drug' | 'first-run' | 'first-learn' | 'revert-learn'
/**
 * 바뀜 하나. label = 작은 종류 글('글 모양' · '처방 문구' · '원장님마다' · '차트 말' · '기록'), what = 굵은 이름(40자까지).
 * before · after = 보이는 틀 글(300자까지, {…} 칸은 그대로), ex = 보기 값으로만 채운 '예: …'. n · of · p · k = 근거 수.
 * fixed = 되돌릴 수 없음(값이 커서 값 없이 둔 고침이 있음 · 기록 다시 시작 줄)
 */
export type Change = {
  id: string
  at: string
  who: 'auto' | 'hand'
  via?: HandVia
  kind: ChangeKind
  label: string
  what: string
  before: string
  after: string
  ex?: string
  n?: number
  of?: number
  p?: number
  k?: number
  edits: FieldEdit[]
  group?: 'first'
  seen?: true
  undone?: string
  fixed?: true
}
/** 띠 물음. split: a = 많이 쓴 쪽 · b = 적게 쓴 쪽 / hand: a = 지금 설정(edits 빔) · b = 직원 고침 */
export type Ask = {
  id: string
  at: string
  kind: 'split' | 'hand'
  key: string
  label: string
  what: string
  a: { text: string; n: number; edits: FieldEdit[] }
  b: { text: string; n: number; edits: FieldEdit[] }
  of: number
  answer?: 'a' | 'b'
  answered?: string
}
/** 청구 기준 경고(AC-10706.2) */
export type MemoWarn = { ruleId: string; title: string; target: string; need: string; code: string; n: number; k: number }
/** 처음 만든 기록. before · after = 같음 수(증거 진료 visits 가운데) */
export type FirstEval = { at: string; memos: number; made: number; visits: number; before: number; after: number }
/** 마지막으로 잰 것. from · to = 잰 기간(불러온 차트 기간) 두 끝, few = 메모가 적어 만들지 못한 때의 메모 수 */
export type LastEval = { at: string; from: string; to: string; visits: number; same: number; first: FirstEval | null; few?: number; warns: MemoWarn[] }
/** 달마다 숫자: v = 증거 진료 수, e = 비트 메모가 우리 메모와 다른 수 */
export type MonthStat = { v: number; e: number }
export type MemoAutoState = {
  on: boolean
  origin: Record<FieldPath, OriginMark>
  changes: Change[]
  blocked: string[]
  pending: Change[]
  asks: Ask[]
  lastEval: LastEval | null
  months: Record<string, MonthStat>
  updatedAt: string | null
}
export type BuildResult =
  | { kind: 'few'; memos: number }
  | { kind: 'none'; memos: number; visits: number; before: number }
  | { kind: 'made'; phrases: Phrases; changes: Change[]; origin: Record<FieldPath, OriginMark>; memos: number; visits: number; before: number; after: number }
  | { kind: 'stopped' }
export type TuneResult = { pending: Change[]; asks: Ask[]; eval: Omit<LastEval, 'first' | 'few' | 'warns'>; months: Record<string, MonthStat>; warns: MemoWarn[] }
/** 값만 고친 줄의 칸 종류(AC-10707.4) */
export type ValueKind = '좌우' | '부위' | '레벨' | '약'
