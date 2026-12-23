// ERP 채우기(spec erp-tab) 공용 타입과 시간 상수 — design.md 6-3 · 6-4
import type { Skip } from './fill'

/** 날짜를 바꾼 뒤 그날이 다 그려지기까지 기다리는 한도 */
export const LOAD_TIMEOUT_MS = 30_000
/** 저장 단추를 누른 뒤 성공·오류 쪽지를 기다리는 한도 */
export const SAVE_TIMEOUT_MS = 30_000
/** 다 불러온 신호가 이만큼 이어져야 'ok' */
export const STABLE_MS = 400
/** 날짜 칸으로 안 바뀌면 이만큼 뒤 둘째 길(history.state + popstate) */
export const FALLBACK_MS = 1_000

export type JournalState = { exists: boolean; status: 'draft' | 'confirmed' | null }
/** 폰으로 채우기: 그날을 채워도 되나. confirmed 확정(건너뜀) · unsure 마감일지가 있는데 상태를 모름(멈춤) */
export type JournalGuard = 'ok' | 'confirmed' | 'unsure'
export type LoadResult = 'ok' | 'error' | 'timeout'
export type SaveResult = 'ok' | 'error' | 'timeout' | 'missing'
export type Block =
  | { kind: 'dialog' }
  | { kind: 'todayOnly' }
  | { kind: 'noSaveBar' }
  | { kind: 'readOnly' }
  | { kind: 'noSaveButton' }
  /** w1Saved = 그날 업무일지 1은 이미 저장했다 */
  | { kind: 'dateChanged'; w1Saved?: true }
  /** places = 못 찾은 칸마다 짧은 이름(같은 이름이 겹칠 수 있다) */
  | { kind: 'cellsMissing'; places: string[] }
  | { kind: 'unexpected' }
/** zero 진료 0건 · empty 넣을 숫자가 하나도 없음 · draft ERP에 저장하지 않은 입력이 남음 · confirmed ERP에서 확정된 날(ERP 자동 마감 skipConfirmed, spec erp-auto AC-17013.4) */
export type SkipWhy = 'zero' | 'empty' | 'draft' | 'confirmed'
/** …Missing 저장 단추가 없거나 막혀 누르지 못함 */
export type FailWhy = 'load' | 'w1Error' | 'w1Timeout' | 'w1Missing' | 'w2Error' | 'w2Timeout' | 'w2Missing'
/** 채웠지만 넣지 못한 칸(짧은 이름): therapist 치료사별 입력 줄 · dept 진료과별 입력 줄 · locked 잠긴 칸 · notFound 채우는 순간 화면에서 사라짐 */
export type KeptCell = { place: string; why: Skip }

export type ScanSummary = {
  from: string
  to: string
  /** 채울 날(새로 + 이미 + 못 불러온 날), 옛날부터. S = fill.length */
  fill: string[]
  fresh: string[]
  written: { date: string; status: 'draft' | 'confirmed' | null }[]
  zero: string[]
  empty: string[]
  unloaded: string[]
}

export type RunSummary = {
  from: string
  to: string
  /** 승인 때 S */
  total: number
  saved: string[]
  skipped: { date: string; why: SkipWhy }[]
  failed: { date: string; why: FailWhy }[]
  /** 저장한 날에 넣지 못한 칸(같은 이름이 하루에 겹칠 수 있다) */
  kept: ({ date: string } & KeptCell)[]
  remaining: string[]
}

export type RangeView =
  | { kind: 'login'; hospital: string }
  | { kind: 'elsewhere' }
  /** auto = ERP 자동 마감이 넣은 쪽지(spec erp-auto AC-17013.7) */
  | { kind: 'scanning'; total: number; done: number; auto?: true }
  | { kind: 'confirm'; hospital: string; scan: ScanSummary }
  | { kind: 'running'; total: number; saved: number; current: string; stopping?: boolean; auto?: true }
  | { kind: 'stopped'; run: RunSummary }
  | { kind: 'blocked'; block: Block; run: RunSummary }
  | { kind: 'end'; run: RunSummary }

/** open = [마감일지 열기] · close = [닫기] · [그만두기] · × · Esc */
export type RangeAction = { kind: 'open' } | { kind: 'start' } | { kind: 'stop' } | { kind: 'resume' } | { kind: 'close' }
