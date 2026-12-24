import type { ErpWhy } from './erp'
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

/** 폰이 부른 날: 하루(to 없음) 또는 시작 ~ 끝(REQ-19120) */
export type PhoneSpan = { day: string; to?: string }

/** 처방내역 한 줄: 짧은 이름 · 총투여량(못 읽으면 null) · 급여. 처방코드는 옛 PC 목록에는 없다(AC-19121.8) */
export type PhoneRx = Pick<RxRow, 'name' | 'qty' | 'benefit'> & { code?: string; /** 시술 코드(칩 차례가 먼저) */ proc?: true }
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

// ── 폰으로 ERP 마감일지 채우기(specs/phone-erp design.md 2절). 집계 숫자뿐이고 환자를 가리키는 값은 없다 ──

/** 병원 PC가 하는 걸음: ERP 창 열기 · 살펴보기 · 칸 채우기 · 저장 */
export const ERP_STEPS = ['open', 'scan', 'fill', 'save'] as const
export type ErpStep = (typeof ERP_STEPS)[number]
/** 채우는 중. id = 쪽지 이름표(내가 시킨 것인지 가린다), days = 진료가 있는 날 수, i / of = 몇째 날 / 모두(아직 모르면 0), day = 지금 날 */
export type ErpRun = { id: string; from: string; to: string; days: number; i: number; of: number; day: string | null; step: ErpStep }
/** 채우기 프로그램(erp-fill)이 낸 끝 셈. 상태와 까닭은 erp-fill REPORT_WHY와 같다(시험이 견줌) */
export const ERP_REPORT_STATUS = ['done', 'failed', 'blocked', 'stopped', 'login', 'hospital', 'elsewhere'] as const
export const ERP_REPORT_WHY = ['dialog', 'todayOnly', 'noSaveBar', 'readOnly', 'noSaveButton', 'dateChanged', 'cellsMissing', 'unexpected', 'draft', 'load', 'w1', 'w2', 'none'] as const
export type ErpReport = {
  s: (typeof ERP_REPORT_STATUS)[number]
  /** 저장한 날 수 */
  days: number
  /** 저장한 날에 채운 칸 수 */
  cells: number
  /** 건너뛴 날(확정 · 저장 안 한 입력이 남음, 진료 0건 날은 세지 않음) · 저장 못 한 날 · 못 넣은 칸 */
  skipped: number
  failed: number
  missed: number
  why: (typeof ERP_REPORT_WHY)[number]
}
/** 끝. at = 끝난 때(ms), blank = 채울 날들의 빈칸 수, report null = 결과 모름(ERP 창이 닫힘 등) */
export type ErpEnd = { id: string; at: number; from: string; to: string; days: number; blank: number; report: ErpReport | null }
/** 의사랑 병원: 도우미가 숫자를 받는 걸음(specs/phone-erp-uis). wait = 직원이 PC를 쓰는 중이라 기다림, 나머지는 받는 차례(매출 · 치료와 처방 · 환자 수 · 예약) */
export const ERP_PULL_STEPS = ['wait', 'income', 'rx', 'visits', 'rsv'] as const
export type ErpPullStep = (typeof ERP_PULL_STEPS)[number]
/** 의사랑에서 받는 중 하나. id = 받기의 이름표, i = 몇째 날(1부터) / of = 모두, day = 지금 날 */
export type ErpPull = { id: string; from: string; to: string; i: number; of: number; day: string; step: ErpPullStep }
/** 확인할 것 하나 */
export type ErpWarn = { date: string; text: string }

/** 폰 → PC */
export type PhoneAsk =
  | { k: 'ask'; q: 'state' }
  /** auto = 폰이 저절로 부름: PC를 사람이 쓰는 중이면 E-PHONE-BUSY(AC-19116.6) */
  | ({ k: 'list'; auto?: true } & PhoneSpan)
  | ({ k: 'edit'; id: string; memo?: string; notes?: PhoneNoteEdit[]; picks?: PhonePickEdit[] } & PhoneSpan)
  | ({ k: 'input'; at: string; nonce: string; sig: string; all: string[] } & PhoneSpan)
  | { k: 'stop' }
  /** ERP 마감: 지금 상태 · 숫자(31일까지) · 채우고 저장(h = 본 쪽지 글의 SHA-256) · 멈추기(id = 화면에 보이는 채우기) */
  | { k: 'erp' }
  /** kept = 의사랑 도우미가 받아 둔 것을 달라(새로 받지 않음, specs/phone-erp-uis AC-20004.5) */
  | { k: 'erpNums'; from: string; to: string; kept?: true }
  | { k: 'erpFill'; h: string; at: string; nonce: string; sig: string }
  | { k: 'erpStop'; id: string }
  /** 받아 둔 의사랑 숫자를 치운다: 다시 띄우지 않는다(AC-20004.5) */
  | { k: 'erpDrop'; id: string }

/** 오류가 난 일 */
export type PhoneAbout = 'list' | 'edit' | 'input' | 'state' | 'erp' | 'erpNums' | 'erpFill' | 'erpStop'

/** PC → 폰 */
export type PcSay =
  /** opens = 도우미가 비트를 저절로 열고 날짜를 맞춘다(specs/bit-open): 폰은 내원내역 기간과 상관없이 날을 고른다. always = 늘 연결(specs/phone-always): 웹앱이 닫혀 있어도 답한다 */
  | { k: 'state'; period: PhonePeriod | null; institution: string; ready: boolean; opens?: true; always?: true }
  | ({ k: 'list'; items: PhoneItem[]; counts: PhoneCounts } & PhoneSpan)
  | { k: 'run'; order: string[]; done: number; total: number }
  /** code = 멈춘 까닭 번호(E-PHONE-NEED-PC · E-STORE-FAILED 등, 없으면 null), left = 넣지 못하고 남은 사람 수(AC-19109.7) */
  | { k: 'done'; entered: number; lines: PhoneDoneLine[]; stopped: boolean; code: string | null; left: number }
  | { k: 'error'; code: string; about: PhoneAbout }
  /** 늘 연결을 켜서 이 짝을 끊는다(specs/phone-always AC-19706.2): 폰은 다시 연결을 권하는 글을 보인다. 이 글을 모르는 옛 폰 화면은 지금의 끊김이 된다 */
  | { k: 'bye'; always: true }
  /** code = 지금 못 쓰는 까닭 번호(코드 설정 없음 · 옛 도우미), run = 채우는 중, end = 마지막 결과 */
  | { k: 'erpState'; institution: string; hospital: string; code: string | null; run: ErpRun | null; end: ErpEnd | null; /** 의사랑 병원만: 받는 중 · 받아 두고 아직 채우거나 치우지 않은 숫자 */ uis?: { pull: ErpPull | null; ready: { id: string; from: string; to: string } | null } }
  /** from ~ to = 부른 기간(넣을 값이 없는 날은 쪽지에 없다), job = 쪽지(FillJob) JSON 글: 폰은 이 글을 그리고 이 글에 서명한다. whys = 날 × 칸, 비운 까닭 */
  | { k: 'erpNums'; from: string; to: string; job: string; whys: (ErpWhy | null)[][]; warns: ErpWarn[]; notes: string[]; /** 의사랑 병원만: 받기의 이름표 · 받은 때(ms) */ uis?: { id: string; at: number } }
  | { k: 'erpPull'; pull: ErpPull }
  | { k: 'erpRun'; run: ErpRun }
  | { k: 'erpEnd'; end: ErpEnd }
