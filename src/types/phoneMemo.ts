import type { ChartLine, RxRow, VisitDxLine, VisitExtra } from './precheck'

/**
 * 폰으로 청구메모 넣기(specs/phone-memo design.md 3절)의 잠긴 글 안 모양.
 * 서버에는 잠긴 글(base64)만 간다. 여기 모양은 폰 Worker · PC Worker와 그 화면 메모리에만 있다.
 */

/** 글을 보낸 쪽 */
export type PhoneSide = 'pc' | 'phone'
/** 잠긴 글 하나: IV(base64 16자) · 잠긴 글(base64) */
export type PhoneSealed = { iv: string; body: string }
/** 비트 내원내역 창의 기간(YYYY-MM-DD) */
export type PhonePeriod = { from: string; to: string }

/** 처방내역 한 줄: 짧은 이름 · 총투여량(못 읽으면 null) · 급여 */
export type PhoneRx = Pick<RxRow, 'name' | 'qty' | 'benefit'>
/** 비트에 있는 메모(AC-19107.7): 지우고 바꿀 글(replace) 또는 그 뒤에 붙일 글(append) */
export type PhoneOld = { how: 'replace' | 'append'; text: string }
/** 폰 목록 한 사람. id는 내원 열쇠의 SHA-256(차트번호가 보이지 않음), c는 넣을 내용의 해시(design.md 2-4), name은 이름 전체(ADR-106 2차) */
export type PhoneItem = {
  id: string
  c: string
  name: string
  date: string
  rx: PhoneRx[]
  /** 그 진료의 상병. 기간에 상병 자료가 없으면 빈 목록 */
  dx: VisitDxLine[]
  /** 비트에 다른 메모가 있을 때만 */
  old?: PhoneOld
  memo: string
  /** 청구메모는 넣었고 특정내역 · 상병만 넣는 사람 */
  only: boolean
  /** 처음에 켜져 있나(규칙 경고가 없으면 참) */
  on: boolean
  /** 규칙 경고 글 */
  warns: string[]
  extra?: VisitExtra
  today: boolean
  manual: boolean
  chart: ChartLine[]
}
/** 알약 셋: 넣기(넣을 수) · 확인 필요(PC에서 빼 둔 수) · 이미 넣음 */
export type PhoneCounts = { go: number; check: number; done: number }
/** 끝 화면 한 줄: 확인할 사람 */
export type PhoneDoneLine = { id: string; name: string; date: string; reason: string }
export type PhoneNoteEdit = { code: string; text: string }
export type PhonePickEdit = { code: string; on: boolean }

/** 폰 → PC */
export type PhoneAsk =
  | { k: 'ask'; q: 'state' }
  /** auto = 폰이 저절로 부름: PC를 사람이 쓰는 중이면 E-PHONE-BUSY(AC-19116.6) */
  | { k: 'list'; day: string; auto?: true }
  | { k: 'edit'; day: string; id: string; memo?: string; notes?: PhoneNoteEdit[]; picks?: PhonePickEdit[] }
  | { k: 'input'; day: string; at: string; nonce: string; sig: string; all: string[] }
  | { k: 'stop' }

/** 오류가 난 일 */
export type PhoneAbout = 'list' | 'edit' | 'input' | 'state'

/** PC → 폰 */
export type PcSay =
  | { k: 'state'; period: PhonePeriod | null; institution: string; ready: boolean }
  | { k: 'list'; day: string; items: PhoneItem[]; counts: PhoneCounts }
  | { k: 'run'; order: string[]; done: number; total: number }
  /** code = 멈춘 까닭 번호(E-PHONE-NEED-PC · E-STORE-FAILED 등, 없으면 null), left = 넣지 못하고 남은 사람 수(AC-19109.7) */
  | { k: 'done'; entered: number; lines: PhoneDoneLine[]; stopped: boolean; code: string | null; left: number }
  | { k: 'error'; code: string; about: PhoneAbout }
