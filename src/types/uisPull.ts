import type { ExcludeRule, GroupKey } from '@/types/closing'
import type { DateRange } from '@/types/dates'
import type { UisErpSettings } from '@/types/erp'
import type { HapbonParts, Ymd } from '@/types/uisMerge'

// 의사랑 자료 불러오기(spec uis-helper design.md 5절). 저장 덩이(…Blob)는 환자 자료라 Worker 안과 이 PC의 잠근 파일에만 있다.
// 저장 글 = gzip한 JSON. 주민번호 · 주소 원문은 어디에도 없다

/** 하루치 표 가운데 못 받은 것. rxlog · rxqty = 처방(환자 줄 · 처방량) */
export type UisGapSheet = { day: Ymd; kind: 'dayppl' | 'paid' | 'paysum' | 'rxlog' | 'rxqty' }
export type UisRxName = { code: string; name: string }

/** 달 하나(m-YYYY-MM). parts는 uis-merge 합본과 같은 모양이고 처방 기록의 patient 칸은 늘 null */
export type UisMonthBlob = {
  v: 1
  /** 'YYYY-MM' */
  month: string
  /** 만든 때 'YYYY-MM-DD HH:MM' */
  made: string
  parts: HapbonParts
  /** 예약환자통계: 날 합계(예약 · 온 수)와 줄. 의사랑 표에 시각 · 종류 · 취소가 없다. blank = 차트번호가 없어 줄에 못 넣은 예약 수(없으면 0) */
  rsv: { days: Array<[day: Ymd, total: number, visited: number, blank?: number]>; rows: Array<[day: Ymd, chart: string, visited: boolean]> }
  /** 다 받은 날(쉰 날 포함) */
  done: Ymd[]
  gaps: { rx: UisRxName[]; sheets: UisGapSheet[] }
}

/** 이름 · 전화(people). 이 PC에만 둔다 */
export type UisPeopleBlob = { v: 1; rows: Array<[chart: string, name: string, phone: string | null]> }

/** 앞으로의 예약(rsv). 의사랑 표에 시각이 없다 */
export type UisRsvBlob = { v: 1; at: string; span: DateRange; rows: Array<[day: Ymd, chart: string, visited: boolean]> }

/** 저장해 둔 못 받은 것(달마다, 처방 이름 · 날짜만) */
export type UisMonthGaps = { month: string } & UisMonthBlob['gaps']

/** 가진 날 목록(index). 날짜만. since = 이 PC에서 처음 불러온 날(모두 다시 받아도 그대로, AC-18119.3). 옛 목록에는 없다 */
export type UisIndexBlob = { v: 1; at: string; since?: Ymd; months: Record<string, { done: Ymd[]; worked: Ymd[] }> }

// ── 불러오기 Worker ↔ 화면(날짜 · 숫자 · 번호 · 처방 이름만) ──────────────────

/** 여섯 단계(시안): 환자 수 · 매출 · 처방 · 예약 · 새 엑셀 만들기 · 서버에 올리기. 뒤 둘은 화면 쪽 올리기가 돈다 */
export type UisPullStep = 'visits' | 'income' | 'rx' | 'rsv' | 'book' | 'publish'

export type UisPullAsk = {
  type: 'pull'
  span: DateRange
  /** 이미 불러온 날도 다시 받기 */
  again: boolean
  today: Ymd
  nowHm: string
  /** 읽을 처방 코드(앱이 쓰는 것만, 비었으면 모두) */
  codes: string[]
  /** 저절로 불러오기(REQ-18118) */
  quiet: boolean
}

export type UisPullProgress = { step: UisPullStep; done: number; total: number; files: number; filesTotal: number }

export type UisPullEnd = {
  end: 'done' | 'stopped' | 'failed'
  /** 실패 번호(E-AUTO-… · E-UIS-…) */
  code: string | null
  /** 새로 다 받은 진료한 날 */
  days: Ymd[]
  /** 받은 엑셀 수 */
  files: number
  /** 멈췄으면 남은 날의 범위 */
  left: DateRange | null
  gaps: { rx: UisRxName[]; sheets: UisGapSheet[] }
  rsv: boolean
}

export type UisPullMessage = { type: 'progress'; progress: UisPullProgress } | { type: 'index'; index: UisIndexBlob } | { type: 'end'; result: UisPullEnd }

// ── ERP 코드 설정(도우미 settings.json codes 그대로) ─────────────────────────

/** 도우미의 코드 설정. excludes = 같이 있으면 세지 않을 처방(웹은 읽고 그대로 되쓰기만 한다, AC-18114.5) */
export type ErpUisCodesFile = UisErpSettings & { excludes?: Partial<Record<GroupKey, ExcludeRule[]>> }
