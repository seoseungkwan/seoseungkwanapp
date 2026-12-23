'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { DashboardHome } from '@/components/dashboard/briefing/DashboardHome'
import { InventoryAlertCard } from '@/components/dashboard/inventory/InventoryAlertCard'
import type { RulePlace } from '@/components/dashboard/notices/RuleAlert'
import { PhoneBoard } from '@/components/dashboard/phone/PhoneBoard'
import { PhoneHead } from '@/components/dashboard/phone/PhoneHead'
import { sentenceNote } from '@/components/dashboard/summary/DailySection'
import { DashboardAnalysis, type DashboardAnalysisProps } from '@/components/dashboard/summary/DashboardAnalysis'
import { isConnected, type OlderDays, type SummarySource } from '@/components/dashboard/summary/source'
import { longDate, todayView } from '@/components/dashboard/summary/view'
import type { WarrantyLook } from '@/components/dashboard/warranty/WarrantyNotice'
import { useDemo } from '@/components/demo/useDemo'
import { useHiddenTabs } from '@/components/shell/role'
import { usePhone } from '@/components/shell/usePhone'
import { useReadOnly } from '@/components/shell/viewing'
import { Toast } from '@/components/ui/Toast'
import { addDays, compareYmd } from '@/lib/analytics/dates'
import { canReachHelper, chromeRuntime } from '@/lib/helperLink/connect'
import type { DaySales } from '@/lib/revenue/daySales'
import type { Honorific } from '@/types/clinicProfile'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { DayPayload } from '@/types/payload'
import { createStatsWorker } from '@/workers/statsClient'
import { DataBoard } from './DataBoard'
import { DateControl, inDateRange } from './DateControl'
import { BIT_IN_USE, ReadFailed, ReadingBlock, RereadAlert, SavedRefreshAlert, StatusHeader, UnreadableNote, type SavedRefresh } from './ReadStatus'
import { LOOKBACK_DAYS, readBitDays, type ReadResult } from './readBitDays'
import type { DashboardGroups } from './rxGroups'
import { saveBitDays } from './saveBitDays'
import { useDaySales } from './useDaySales'

// 비트에서 읽어 대시보드를 그리는 화면 (bit-dashboard REQ-601, design.md '### 화면', 시안 docs/mockups/bit-dashboard/gen.py state_body).
// 서버가 그린 첫 모양은 initial 그대로이고, 효과 안에서 chrome.runtime이 있거나 크롬 허용이 된(바로 잇기) 때만 읽는다. 화면 상태에는 일 숫자만 담는다(AC-601.9).
// 읽기가 일 숫자로 끝나면 그 날 줄을 saveBitDays로 서버에 조용히 저장한다(spec dash-save REQ-13702, 2026-12-14 사용자 결정 — AC-601.9의 '서버로 보내지 않음'을 바꿈).
// 화면은 그 저장을 기다리지 않고 실패도 보이지 않는다. 묶음을 읽지 못했으면 묶음 숫자가 빈 줄이 남지 않게 저장하지 않는다(AC-13702.3)
// 고른 날은 여기 상태 하나다(design.md '### 날짜 고르기'). 주소·저장소에 두지 않아 새로 열면 오늘이고, 이미 읽은 숫자로 그려 비트를 다시 읽지 않는다(AC-605.6)
// 통계 탭 묶음(groups)은 LiveDashboard가 읽어 넘긴다. 비트 읽기에 묶음 정의를 싣고(AC-606.7), 처방 상위는 그 묶음으로 센다(AC-606.1·AC-606.5).
// 묶음을 아직 읽는 중('pending')이면 저장 숫자로 먼저 그리고 비트 읽기만 묶음이 끝날 때까지 미룬다(dashboard-ux AC-2701.2).
// 숫자가 있으면 머리 줄(StatusHeader)이 상태 표시·시각 글·읽기 단추([저장된 숫자 새로고침]·[비트에서 다시 읽기] 또는 연결 안내)를 맡는다(AC-2701.3·AC-2701.7).
// 저장 숫자 새로고침은 LiveDashboard가 읽고(savedRefresh), 새 처음 자료가 오면 다시 놓지 않고 화면 숫자만 바꾼다(AC-2701.8). 화면 차례는 머리 줄 → 일별 현황(기준일·숫자 칸·보고 문장) → AI 요약 → 기간별 흐름이다(AC-2707.2)
// 병원 호칭(clinic-profile AC-6606.3)은 여기서 useClinicProfile을 한 번 불러 보고 받는 사람 글(숫자 줄 아래 안내 줄·AI 요약 만들기 안내)에 넘긴다.
// 읽는 중·실패면 기본값 '원장님'이다(서버 그림도 '원장님'이라 첫 그림이 어긋나지 않는다)
// 쓰는 EMR(emr-choice AC-7103.1·AC-7103.2, design.md 4절)도 같은 결과에서 받아 DashboardHome에 넘긴다. 병원 정보를 읽었을 때만 그 값이고, 읽는 중·실패는 'bit'(지금 그대로)
// 재고 칸(spec inventory AC-7512.4, design.md 6절 TASK-15)은 비트 자료와 상관없이 놓는다: 숫자가 있으면 보고 문장을 InventoryAlertCard로 감싸 오른쪽(9~12)에,
// 숫자가 없는 모양(연결 전·읽는 중·실패)이면 DashboardHome 앞(대시보드 내용 맨 위)에. 알림이 없으면 칸이 그리지 않아 지금 그대로다.
// LiveDashboard가 저장 숫자 오류 카드 위에 이미 둔 때는 inventoryOnTop={false}로 맨 위 칸을 빼 한 화면에 하나다
// 다른 의원을 보는 중(admin-view AC-8008.3, useReadOnly)이면 이 PC 비트를 읽지 않는다(저절로 읽기 없음) — 보는 의원의 저장 숫자로만 그린다
// 의사랑 의원(uisarang-upload REQ-8811, design.md §10-2 — 병원 정보를 읽었고 EMR이 'uisarang')도 비트를 읽지 않고 저장 숫자(올린 의사랑 엑셀)로만 그린다:
//   화면 상태는 늘 처음 자료(initial) 모양이라, 병원 정보를 읽는 동안(EMR을 아직 몰라 'bit') 시작한 비트 읽기는 의사랑으로 판정되면 효과 정리가 멈추고(abort)
//   그 읽기의 '읽는 중'·답·실패가 화면에 남지 않는다(AC-8811.9). 처음 날은 오늘 이하 가장 늦은 저장된 날(AC-8811.3), 머리 줄은 의사랑 모양(AC-8811.2),
//   일별 현황·보고 문장·기간별 흐름은 셀 수 없는 칸만 안내(AC-8811.4·AC-8811.5), AI 요약은 지금 자리 그대로(AC-8811.8)다.
//   올리기 칸은 uisUpload(그리는 함수, TASK-7이 LiveDashboard에서 넘김)로 머리 줄 아래(folded)·시작 칸(open)에 그린다. 보는 중이면 부르지 않는다(AC-8811.6)
// 확장 없이 바로 잇기(spec helper-direct AC-10813.1): 확장이 없어도 크롬 허용이 granted(또는 옛 크롬 unknown)면 runtime 없이 읽는다(readBitDays가 창구로 잇는다).
//   허용은 묻기만 하고(canReachHelper — 크롬 묻는 창 없음) 답이 온 뒤 읽는다. prompt·denied면 읽지 않아 지금 확장 없을 때처럼 연결 안내다.
//   [비트에서 다시 읽기]를 보일지(bitReadable)도 그 답으로 바꾼다 — 서버 그림·첫 그림은 지금처럼 거짓이고 답이 오면 다시 그린다. 누를 때마다 다시 묻는다

/** 불러오기가 끝나 보일 기간. days = 100일보다 옛 기간의 날 줄(그 밖에는 null) */
export type ShowSpan = { span: DateRange; at: number; days: readonly DayPayload[] | null; onToday(): void }

/** 묶음을 주지 않으면 묶음 없음 */
const NO_GROUPS: DashboardGroups = { lines: [], defs: [] }

/** 올리기 칸 모양: 시작 칸은 펼침(open), 숫자가 있으면 머리 줄 아래 접음(folded) — uisarang-upload design.md §10-1 */
export type UisUploadLook = 'open' | 'folded'

/** 오늘 이하 가장 늦은 날 줄의 날짜(없으면 null). 의사랑 처음 날·머리 줄 끝 날(AC-8811.2·AC-8811.3) */
function latestDay(days: readonly DayPayload[], today: string): string | null {
  let latest: string | null = null
  for (const d of days) if (compareYmd(d.day, today) <= 0 && (latest === null || compareYmd(d.day, latest) > 0)) latest = d.day
  return latest
}

/** upTo 이하에서 환자가 1명이라도 있는 가장 늦은 날(없으면 null). 쉬는 날에 남은 0명 줄은 건너뛴다(view-latest-day AC-12801.1) */
function lastBusyDay(days: readonly DayPayload[], upTo: string): string | null {
  return latestDay(
    days.filter((d) => d.totals.patients > 0),
    upTo,
  )
}

/** 비트 읽기에 실을 묶음 정의. 읽지 못함(null)·읽는 중은 빈 목록이다(읽는 중에는 읽기를 시작하지 않는다) */
const defsOf = (groups: DashboardGroups | null | 'pending') => (groups === null || groups === 'pending' ? [] : groups.defs)

/** 물리치료 칸 열쇠(desk-feedback AC-6302.3). 묶음을 읽지 못함·읽는 중이면 모름(undefined → '자료 없음'), 아니면 groups.pt 그대로(null = 안 고름) */
const ptKeyOf = (groups: DashboardGroups | null | 'pending') => (groups === null || groups === 'pending' ? undefined : groups.pt)

type Status =
  | { kind: 'idle' } // 숫자 없음, 읽지도 않음: 연결 전 모양
  | { kind: 'reading' } // 숫자 없이 처음 읽는 중
  | { kind: 'failed'; code: ErrorCode } // 숫자 없이 실패
  /** readAt: 비트에서 읽은 시각(저장 숫자면 null). reading: 숫자를 둔 채 다시 읽는 중. code: 다시 읽기 실패. unreadable: 직접 눌렀는데 이 PC에서 읽을 수 없음 */
  | { kind: 'data'; days: readonly DayPayload[]; readAt: number | null; reading: boolean; code: ErrorCode | null; unreadable: boolean }

/** 이 PC에서 읽을 수 없음(확장 없고 크롬 허용도 안 됨) */
const NOT_READY: ReadResult = { kind: 'not-ready' }

function firstStatus(initial: SummarySource): Status {
  return isConnected(initial) ? { kind: 'data', days: initial.days, readAt: null, reading: false, code: null, unreadable: false } : { kind: 'idle' }
}

function startRead(status: Status): Status {
  return status.kind === 'data' ? { ...status, reading: true, code: null, unreadable: false } : { kind: 'reading' }
}

function finishRead(status: Status, result: ReadResult, now: number, pressed: boolean): Status {
  if (result.kind === 'days') return { kind: 'data', days: result.days, readAt: now, reading: false, code: null, unreadable: false }
  const code = result.kind === 'failed' ? result.code : null
  if (status.kind === 'data') return { ...status, reading: false, code, unreadable: code === null && pressed }
  return code === null ? { kind: 'idle' } : { kind: 'failed', code }
}

// 이 브라우저에서 확장으로 비트를 읽을 수 있는지(chrome.runtime 있음, AC-2701.7). 서버 그림은 모르므로 false(연결 안내)이고 붙은 뒤에 바꾼다(어긋남 없음).
// 페이지가 떠 있는 동안 확장이 생기거나 없어지는 것은 따라가지 않는다(새로 열면 다시 본다). 확장이 없을 때 바로 잇기는 허용 답(directReach)으로 본다
const noSubscribe = () => () => {}
const hasRuntime = () => chromeRuntime() !== undefined
const serverHasRuntime = () => false

/** 새 처음 자료(저장 숫자 새로고침 성공, AC-2701.8): 화면 숫자가 저장 숫자일 때만 그 숫자로 바꾼다. 비트에서 읽은 숫자는 그대로 둔다 */
function adoptSaved(status: Status, initial: SummarySource): Status {
  return status.kind === 'data' && status.readAt === null && isConnected(initial) ? { ...status, days: initial.days } : status
}

// 상태별 칩·숫자 칸 글(design.md '### 화면', 시안 today_sec·flow_empty)
type EmptyLook = Pick<DashboardAnalysisProps, 'emptyChip' | 'emptyText' | 'emptyNote' | 'gainsTitle' | 'gainsNote' | 'gainsRevisitDesc' | 'emptyCharts'>
const GAINS_OF_READING: EmptyLook = {
  gainsTitle: '읽기가 끝나면 생기는 것 4가지',
  gainsNote: '읽기가 끝나면 이 자리에 그래프 4개가 그려지고, 기간 단추로 7일·30일·90일을 바꿔 볼 수 있어요.',
  gainsRevisitDesc: '처음 온 환자가 7·14일 안에 다시 온 비율이에요.', // 30일 줄은 아직 값이 없다(시안 '바뀌는 곳')
}
const readingLook = (honorific: Honorific): EmptyLook => ({
  ...GAINS_OF_READING,
  emptyChip: '읽는 중',
  emptyText: '읽는 중',
  emptyNote: sentenceNote('읽기가 끝나면', honorific),
})
const FAILED_LOOK: EmptyLook = { ...GAINS_OF_READING, emptyChip: '읽지 못함', emptyText: '읽지 못했어요', emptyNote: null }
const IN_USE_LOOK: EmptyLook = { ...GAINS_OF_READING, emptyChip: '기다리는 중', emptyText: '아직 못 읽었어요', emptyNote: null }
// 읽기는 성공했는데 일 숫자가 없음(AC-601.11): 연결 전 모양으로 돌아가지 않는다
const NO_DAYS_LOOK: EmptyLook = { emptyChip: '자료 없음', emptyText: '자료 없음', emptyNote: null, emptyCharts: true }

// 연결 전(idle)은 DailySection 기본 글('연결하면 …')과 같은 글에 호칭만 넣는다
function emptyLook(status: Status, honorific: Honorific): EmptyLook {
  if (status.kind === 'reading') return readingLook(honorific)
  if (status.kind === 'failed') return status.code === BIT_IN_USE ? IN_USE_LOOK : FAILED_LOOK
  return status.kind === 'data' ? NO_DAYS_LOOK : { emptyNote: sentenceNote('연결하면', honorific) }
}

/**
 * onBitLoaded: 비트 읽기가 일 숫자(days, 빈 배열 포함)로 끝날 때 부른다. LiveDashboard가 저장 숫자 오류 카드를 거두는 때다(AC-601.19).
 * groups: 통계 탭 묶음. 주지 않으면 묶음 없음, null = 묶음을 읽지 못함(비트 읽기는 묶음 없이, 처방 상위는 AC-606.5 글),
 * 'pending' = 묶음을 읽는 중(처방 상위는 "묶음을 읽는 중", 비트 읽기는 묶음이 끝날 때 한 번 시작한다. 그때 다시 놓지 않는다 — AC-2701.2).
 * savedAt: 처음 자료(저장 숫자)의 마지막 저장 시각(readDays latest.at). 머리 줄 시각 글에 쓴다(AC-2701.3). 없으면 null
 * older: 기간별 흐름의 옛 기간 읽기(dashboard-period REQ-1804, LiveDashboard가 저장 숫자로 만든다). 받은 그대로 source 안에 넣는다.
 * 비트 읽기(stats.rows, 오늘 − 100 ~ 오늘)는 지금처럼 열 때와 [비트에서 다시 읽기]에만 하고, 기간을 골라도 하지 않는다(AC-1804.4)
 * savedRefresh: 저장 숫자 새로고침(LiveDashboard가 읽는 중·실패와 누름을 준다, AC-2701.7·AC-2701.8). 주지 않으면 그 단추가 없다.
 * initial이 새 값으로 바뀌면(새로고침 성공) 다시 놓지 않고 화면 숫자만 바꾼다 — 고른 날·AI 요약이 그대로이고 비트 읽기를 새로 시작하지 않는다
 * inventoryOnTop: 숫자가 없는 모양에서 재고 칸을 맨 위에 둔다(기본 참). LiveDashboard가 오류 카드 위에 이미 둘 때 거짓(AC-7512.4)
 * notice: 맨 위 줄 바로 아래 알림(contacts AC-6507.1, 무상 수리). LiveDashboard가 읽어 넘기고 여기서는 DashboardHome에 그대로 넘기기만 한다(읽지 않음)
 * locationNotice: notice 바로 아래 새 경쟁 의원 알림(location AC-7915.2, 관리자만). notice와 같이 LiveDashboard가 읽어 넘기고 그대로 넘기기만 한다(읽지 않음)
 * uisUpload: 의사랑 올리기 칸을 그리는 함수(uisarang-upload design.md §10-1·§10-2). 의사랑 의원 · 보는 중 아님에만 부른다 — 숫자가 있으면 'folded'(머리 줄 아래),
 * 없으면 'open'(시작 칸). 주지 않으면 그 자리에 아무것도 없다. 올리기 상태는 부르는 쪽(LiveDashboard)이 이 컴포넌트의 key 밖에서 든다
 * 시안 B 배치(ui-mockb AC-17204.1, design.md §5): 숫자가 있으면 몸은 DataBoard다. notice는 그리는 함수로도 받는다 — 숫자가 있으면 'card'(오른쪽 칸 무상 수리 카드),
 * 없으면 'line'(지금처럼 맨 위 줄 아래). rules: 점검 규칙 띠 묶음(RuleAlert)을 그리는 함수 — 숫자가 있으면 'below'(숫자 카드 아래), 없으면 'top'(맨 위, 재고 칸보다 앞)
 * show: 의사랑 자료 불러오기가 끝나 보일 기간(uis-helper AC-18112.7). at이 바뀔 때마다 그 기간의 마지막 진료일로 옮긴다. days가 있으면 100일보다 옛 기간이라 그 줄로 그리고,
 *   날짜는 그 기간 안에서만 고르며 [오늘로]가 onToday를 부른다
 * uisPull: 의사랑 자료 불러오기 단추 · 알림 상자(LiveDashboard가 그려 넘김). first = 자료가 하나도 없을 때의 큰 안내
 * [비트에서 다시 읽기] · [저장된 숫자 새로고침]을 눌러 숫자로 끝나면 공용 알림 띠 "다시 읽었어요"(✓)를 띄운다(AC-17204.4, design.md §7). 저절로 읽은 답에는 띄우지 않는다
 */
export function BitDashboard({
  today,
  initial,
  groups = NO_GROUPS,
  savedAt = null,
  older,
  onBitLoaded,
  savedRefresh,
  inventoryOnTop = true,
  notice,
  locationNotice,
  uisUpload,
  rules,
  show = null,
  uisPull,
}: {
  today: string
  initial: SummarySource
  groups?: DashboardGroups | null | 'pending'
  savedAt?: string | null
  older?: OlderDays
  onBitLoaded?: () => void
  savedRefresh?: SavedRefresh
  inventoryOnTop?: boolean
  notice?: ReactNode | ((look: WarrantyLook) => ReactNode)
  locationNotice?: ReactNode
  uisUpload?: (look: UisUploadLook) => ReactNode
  rules?: (place: RulePlace) => ReactNode
  show?: ShowSpan | null
  uisPull?: { button: ReactNode; panel: ReactNode; first: ReactNode }
}) {
  // 체험판에서 주 관리자가 끈 탭은 기능 목차에서도 뺀다(specs/demo AC-14009.5). 로그인한 사람의 목차는 관리자만 보는 탭이 있어도 그대로다
  const hiddenTabs = useHiddenTabs()
  // 폰(768px 미만)은 숫자가 있을 때 머리와 몸을 새 짜임으로 놓는다(specs/phone-app REQ-19306). 읽기 · 고른 날은 여기 그대로라 폭을 오가도 다시 읽지 않는다
  const phone = usePhone()
  const hiddenFeatures = useDemo() ? hiddenTabs : undefined
  const [readStatus, setStatus] = useState(() => firstStatus(initial))
  // 새 처음 자료가 오면(저장 숫자 새로고침 성공) 그리는 중에 상태를 맞춘다 — 다시 놓지 않는다(AC-2701.8)
  const [shownInitial, setShownInitial] = useState(initial)
  if (shownInitial !== initial) {
    setShownInitial(initial)
    setStatus((current) => adoptSaved(current, initial))
  }
  const hasExtension = useSyncExternalStore(noSubscribe, hasRuntime, serverHasRuntime)
  // 확장 없이 크롬 허용이 된 PC(AC-10813.1). 물어야 알아 처음은 거짓이다(서버 그림과 같다)
  const [directReach, setDirectReach] = useState(false)
  const bitReadable = hasExtension || directReach
  const readOnly = useReadOnly()
  const clinic = useClinicProfile()
  const honorific = clinic.profile.honorific
  const emr = clinic.state === 'ready' ? clinic.profile.emr : 'bit'
  // 의사랑 의원(AC-8811.2·AC-8811.9): 비트를 읽지 않고, 화면 상태는 읽기 상태와 상관없이 처음 자료(저장 숫자) 모양이다
  const isUis = clinic.state === 'ready' && emr === 'uisarang'
  // 옛 기간을 보는 중이면 그 기간 날 줄로 그린다(uis-helper AC-18112.7)
  const oldDays = isUis ? (show?.days ?? null) : null
  const status = isUis ? firstStatus(oldDays === null ? initial : { kind: 'data', days: oldDays }) : readStatus
  // 이 PC 비트에서 읽은 오늘 매출(spec dash-money REQ-18702). selling = 날 숫자는 왔고 매출을 읽는 중
  const [bitSales, setBitSales] = useState<{ day: string; value: DaySales } | null>(null)
  const [selling, setSelling] = useState(false)
  const [salesMissed, setSalesMissed] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [picked, setPicked] = useState<string | null>(null) // 고른 지난 날. null이면 오늘이라, 연 채 날짜가 바뀌어도 오늘을 따라간다
  const pressedNow = useRef(false) // 직접 눌렀다는 표시: 다음 읽기 하나에만 쓴다
  // 알림 띠 "다시 읽었어요"(AC-17204.4): 올릴 때마다 새로 띄운다(0 = 아직 없음). 새로고침은 누른 뒤 읽는 중 → 끝으로 본다
  const [toastKey, setToastKey] = useState(0)
  const [refreshPressed, setRefreshPressed] = useState(false)
  const [wasRefreshing, setWasRefreshing] = useState(false)
  // 마지막으로 받은 onBitLoaded·묶음 정의. 읽기 효과의 의존에 넣지 않는다(부모가 다시 그려도 읽기를 다시 시작하지 않게)
  const bitLoaded = useRef(onBitLoaded)
  const groupDefs = useRef(defsOf(groups))
  const groupsKnown = useRef(groups !== null) // 읽기는 묶음이 끝난 뒤에만 시작하므로 여기서 거짓은 '읽지 못함'이다
  useEffect(() => {
    bitLoaded.current = onBitLoaded
    groupDefs.current = defsOf(groups)
    groupsKnown.current = groups !== null
  })
  // 묶음 읽기가 끝났다(왔음·읽지 못함·10초 한도). 끝나기 전에는 비트 읽기를 시작하지 않는다(묶음 정의를 실어야 한다, AC-606.7·AC-2701.2)
  const groupsSettled = groups !== 'pending'
  // 확장이 없으면 붙은 뒤 한 번 허용을 묻는다(크롬 묻는 창 없음). 읽기를 기다리는 동안에도 머리 줄 단추가 맞게 보인다
  useEffect(() => {
    if (chromeRuntime()) return
    let live = true
    void canReachHelper().then((reach) => {
      if (live) setDirectReach(reach)
    })
    return () => {
      live = false
    }
  }, [])
  // 연 채 날이 지나 고른 날이 범위 밖이 되면 오늘로 돌아간다(AC-605.5).
  // 다른 의원을 보는 중이면 처음 날은 오늘까지 가운데 숫자가 있는 마지막 날이고, 없으면 어제다(view-latest-day REQ-12801).
  // 그 의원이 오늘 대시보드를 열었으면 오늘 줄이 저장돼 있어 오늘로 열리고(dash-save AC-13703.1), 아니면 지금처럼 어제까지 가운데서 고른다
  // 의사랑 의원은 오늘 이하 가장 늦은 저장된 날로 연다(AC-8811.3: 엑셀은 진료를 마친 뒤 올려 오늘 줄이 없을 때가 많다)
  const savedLatest = isUis && status.kind === 'data' ? latestDay(status.days, today) : null
  const yesterday = addDays(today, -1)
  const viewedLatest = readOnly && status.kind === 'data' ? lastBusyDay(status.days, today) : null
  const firstDay = savedLatest ?? (readOnly ? (viewedLatest ?? yesterday) : today)
  // 불러오기가 끝난 기간의 마지막 진료일(없으면 지금 처음 날). 고른 횟수가 바뀌면 손으로 고른 날을 지운다
  const [shownAt, setShownAt] = useState(show?.at ?? 0)
  if (show !== null && show.at !== shownAt) {
    setShownAt(show.at)
    setPicked(null)
  }
  const following = isUis && show !== null && status.kind === 'data'
  const shownDay = following ? lastBusyDay(status.days.filter((row) => compareYmd(row.day, show.span.from) >= 0), show.span.to) : null
  const oldSpan = following && oldDays !== null ? { from: status.days.reduce((min, row) => (compareYmd(row.day, min) < 0 ? row.day : min), show.span.from), to: show.span.to } : null
  const canPick = (day: string) => (oldSpan === null ? inDateRange(day, today) : compareYmd(day, oldSpan.from) >= 0 && compareYmd(day, oldSpan.to) <= 0)
  const selected = picked !== null && canPick(picked) ? picked : (shownDay ?? firstDay)
  // picked null = 처음 날을 따라간다. 보는 중에는 5분마다 다시 읽어 처음 날이 어제 → 오늘로 바뀔 수 있어, 직접 고른 지난날은 처음 날과 같아도 기억한다(quiet-upload AC-18208.5)
  const changeDay = (day: string) => {
    if (following && day === today) {
      // [오늘로]: 고른 기간을 그만 따라가고 지금 숫자로 돌아온다
      setPicked(today)
      show.onToday()
    } else setPicked(day === (shownDay ?? firstDay) && !(readOnly && day !== today) ? null : day)
  }

  useEffect(() => {
    // 보는 중: 이 PC 비트는 다른 의원 것이 아니라 읽지 않는다
    if (readOnly) return
    // 의사랑 의원: 비트를 읽지 않는다. 병원 정보를 읽는 동안 시작한 읽기는 이 값이 바뀌어 아래 정리가 멈춘다(AC-8811.9)
    if (isUis) return
    // 묶음을 기다린다: 끝나면 이 효과가 다시 돌아 그때 한 번 읽는다
    if (!groupsSettled) return
    // 저절로 읽은 답은 조용히 둔다(열 때·날짜가 바뀔 때, AC-601.13·AC-601.16)
    const pressed = pressedNow.current
    pressedNow.current = false
    const runtime = chromeRuntime()
    const leaving = new AbortController()
    const read = () => {
      setStatus(startRead)
      const savable = groupsKnown.current // 이 읽기에 실은 묶음 정의로 정한다
      let saving: Promise<boolean> | undefined
      let todayRow: DayPayload[] = []
      void readBitDays({
        runtime,
        createWorker: createStatsWorker,
        today,
        signal: leaving.signal,
        groups: groupDefs.current,
        onDays: (days, institutionCode) => {
          setSelling(true)
          todayRow = days.filter(({ day }) => day === today)
          if (savable) saving = saveBitDays({ today, days, institutionCode })
        },
        // 오늘 매출은 날 숫자 뒤에 온다: 화면에 보이고, 날 줄이 저장됐으면 오늘 줄에 실어 한 번 더 저장한다(dash-money AC-18702.3)
        onSales: (value, institutionCode) => {
          setSelling(false)
          if (leaving.signal.aborted) return
          if (value === null) {
            // 앞 회차의 매출을 새 환자 수 옆에 두지 않는다: 치우고, 그사이 올라온 저장된 매출을 다시 읽는다(AC-18702.2)
            setBitSales(null)
            setSalesMissed((times) => times + 1)
            return
          }
          setBitSales({ day: today, value })
          // 앞 저장을 기다리는 동안 떠났거나 다시 읽기 시작했으면 싣지 않는다: 새 줄을 옛 줄로 덮는다
          if (todayRow.length > 0) void saving?.then((saved) => (saved && !leaving.signal.aborted ? saveBitDays({ today, days: todayRow, institutionCode, sales: value }) : false))
        },
      }).then((result) => {
        // 떠났거나 개발 모드가 효과를 다시 돌렸다: 취소한 읽기의 답은 쓰지 않는다
        if (leaving.signal.aborted) return
        setStatus((current) => finishRead(current, result, Date.now(), pressed))
        if (result.kind === 'days') bitLoaded.current?.()
        // 직접 누른 다시 읽기가 숫자로 끝남(AC-17204.4): 알림 띠 "다시 읽었어요"
        if (result.kind === 'days' && pressed) setToastKey((n) => n + 1)
      })
    }
    if (runtime) read()
    else {
      // 확장 없음(AC-10813.1): 크롬 허용을 묻기만 하고 granted·unknown이면 바로 잇기로 읽는다. 아니면 읽지 않는다(직접 눌렀으면 '읽을 수 없음')
      void canReachHelper().then((reach) => {
        if (leaving.signal.aborted) return
        setDirectReach(reach)
        if (reach) read()
        else if (pressed) setStatus((current) => finishRead(current, NOT_READY, Date.now(), true))
      })
    }
    return () => leaving.abort()
  }, [today, attempt, groupsSettled, readOnly, isUis])

  const readAgain = () => {
    pressedNow.current = true
    setAttempt((n) => n + 1)
  }
  // 저장 숫자 새로고침을 직접 눌렀고(refreshPressed) 읽는 중이 끝나 실패가 아니면 알림 띠(AC-17204.4). 그리는 중에 읽는 중 → 끝을 본다(효과 없이)
  const refreshingNow = savedRefresh?.refreshing === true
  if (refreshingNow !== wasRefreshing) {
    setWasRefreshing(refreshingNow)
    if (!refreshingNow && refreshPressed) {
      setRefreshPressed(false)
      if (savedRefresh?.failed !== true) setToastKey((n) => n + 1)
    }
  }
  const refresh: SavedRefresh | null =
    savedRefresh === undefined
      ? null
      : {
          ...savedRefresh,
          onRefresh: () => {
            setRefreshPressed(true)
            savedRefresh.onRefresh()
          },
        }
  // 매출 카드(spec dash-money REQ-18703): 저장 숫자가 새로 올 때(initial)마다 다시 읽는다. 통계 탭이 숨겨진 계정에는 읽지도 보이지도 않는다
  const showSales = !hiddenTabs.includes('/stats')
  const savedSales = useDaySales(showSales && status.kind === 'data', oldSpan?.from ?? addDays(today, -LOOKBACK_DAYS), oldSpan?.to ?? today, initial, salesMissed)
  const money = {
    sales: savedSales,
    bitSales: !isUis && bitSales?.day === today ? bitSales.value : null,
    waiting: !isUis && status.kind === 'data' && (status.reading || selling),
  }
  const noticeOf = (look: WarrantyLook) => (typeof notice === 'function' ? notice(look) : notice)
  // 묶음·옛 기간 읽기는 DashboardAnalysis의 새 prop이 아니라 source 안으로 간다(tab-frame AC-312.2)
  const source: SummarySource =
    status.kind === 'data'
      ? { kind: 'data', days: status.days, groups: groups === null || groups === 'pending' ? groups : groups.lines, ...(older === undefined ? {} : { older }) }
      : { kind: 'none' }

  // 숫자가 있는 화면(ui-mockb AC-17204.1, design.md §5): 머리 줄 → 알림 줄 → DataBoard(오늘 하루 · Q 띠 · 두 칸 · AI 경영 리포트 · 나머지 그래프) → 사전점검 → 기능 목차.
  // AI 요약은 일 숫자가 하나라도 있을 때만 놓는다(AC-2704.1: 연결 전·뼈대·읽는 중에는 읽지 않는다). 칸마다 차례로 떠오른다(AC-17204.5, 움직임 줄이기면 없음)
  const look = emptyLook(status, honorific)
  const { emptyChip, emptyText, emptyNote } = look
  // 머리말 숫자(ui-glow AC-17112.1): 고른 날 첫 숫자 칸('오늘 환자 수' · '환자 수')과 같은 값(todayView). 그날 줄이 없으면 null → 머리말 "대시보드"(AC-17112.3)
  const selectedPatients = status.kind === 'data' ? (todayView(selected, status.days).counts?.patients ?? null) : null
  const headline = selectedPatients === null ? null : { when: selected === today ? '오늘' : longDate(selected), count: selectedPatients }
  const dates = { today, selected, onChange: changeDay, span: oldSpan }
  const analysis =
    status.kind === 'data' && phone ? (
      <PhoneBoard
        today={today}
        selected={selected}
        days={status.days}
        source={source}
        honorific={honorific}
        uis={isUis}
        ptKey={ptKeyOf(groups)}
        rules={rules?.('todo')}
        notice={noticeOf('todo')}
        money={money}
        statsLink={showSales}
      />
    ) : status.kind === 'data' ? (
      <DataBoard
        today={today}
        selected={selected}
        days={status.days}
        source={source}
        honorific={honorific}
        uis={isUis}
        ptKey={ptKeyOf(groups)}
        emptyChip={emptyChip}
        emptyText={emptyText}
        emptyNote={emptyNote}
        dateLine={<DateControl {...dates} />}
        rules={rules?.('below')}
        notice={noticeOf('card')}
        money={money}
        statsLink={showSales}
      />
    ) : (
      <DashboardAnalysis today={today} day={selected} source={source} {...look} />
    )

  const head =
    status.kind === 'data'
      ? {
          readAt: status.readAt,
          savedAt,
          reading: status.reading,
          failed: status.code !== null,
          onReread: readAgain,
          bitReadable,
          savedRefresh: refresh,
          variant: isUis ? ('uisarang' as const) : ('bit' as const),
          patients: headline,
          action: isUis ? uisPull?.button : undefined,
        }
      : null

  // 올리기 칸(AC-8811.1·AC-8811.2·AC-8811.6): 의사랑 · 보는 중 아님에만 부른다. 시작 칸은 펼침, 숫자가 있으면 머리 줄 아래 접음
  const uploadLook: UisUploadLook | null = !isUis || readOnly ? null : status.kind === 'data' ? 'folded' : 'open'
  const upload = uploadLook === null ? null : (uisUpload?.(uploadLook) ?? null)

  const home = (
    <DashboardHome
      today={today}
      emr={emr}
      readOnly={readOnly}
      uisUpload={uploadLook === 'open' ? upload : null}
      uisPull={isUis ? uisPull : undefined}
      // 숫자가 있으면 날짜 고르기는 일별 현황 기준일 묶음 안이다(AC-2703.1) — 맨 위 날짜 줄을 그리지 않는다
      dateLine={status.kind === 'data' ? null : undefined}
      report={
        status.kind === 'idle' ? null : status.kind === 'reading' ? (
          <ReadingBlock />
        ) : status.kind === 'failed' ? (
          <ReadFailed code={status.code} onRetry={readAgain} />
        ) : (
          <>
            {/* 머리 줄(AC-2701.3·AC-2701.7): h1(ui-glow 숫자 머리말, eyebrow "대시보드") · 상태 · 시각 · 읽기 단추. 다시 읽기 실패·새로고침 실패·읽을 수 없음 안내는 바로 아래 */}
            {head !== null &&
              (phone ? (
                <PhoneHead {...head} dates={dates} days={status.days} />
              ) : (
                <StatusHeader {...head} lastDay={isUis && initial.kind === 'data' ? latestDay(initial.days, today) : null} />
              ))}
            {status.code !== null && (
              <RereadAlert
                code={status.code}
                readAt={status.readAt}
                hasNumbers={status.days.length > 0}
                onRetry={readAgain}
                disabled={savedRefresh?.refreshing === true}
              />
            )}
            {savedRefresh?.failed === true && status.readAt === null && (
              <SavedRefreshAlert refreshing={savedRefresh.refreshing} disabled={savedRefresh.refreshing || status.reading} onRetry={refresh?.onRefresh ?? savedRefresh.onRefresh} />
            )}
            {status.unreadable && <UnreadableNote />}
            {isUis && uisPull?.panel != null && <div className="mt-4">{uisPull.panel}</div>}
            {/* 의사랑 올리기 칸(접은 모양, AC-8811.2): 머리 줄(과 그 아래 오류 상자) 다음 · 알림·일별 현황 앞(시안 ?s=dash-data·?s=dash-ok) */}
            {uploadLook === 'folded' && upload !== null && <div className="mt-4">{upload}</div>}
          </>
        )
      }
      analysis={analysis}
      // 숫자가 있으면 무상 수리 알림은 오른쪽 칸 카드(DataBoard)로 옮긴다 — 맨 위 줄 아래에는 없다
      notice={status.kind === 'data' ? null : noticeOf('line')}
      locationNotice={locationNotice}
      hiddenFeatures={hiddenFeatures}
    />
  )
  // 숫자가 없는 모양: 점검 규칙 띠 묶음 → 재고 칸이 대시보드 내용 맨 위(notices AC-7422.1 · rule-auto AC-7816.3, inventory AC-7512.4).
  // 자리는 모양과 상관없이 늘 두어(숫자가 있으면 빈 자리) 읽는 중 → 숫자로 바뀔 때 DashboardHome이 다시 만들어지지 않는다. 알림 띠는 맨 끝 자리(화면 아래 가운데 고정)
  return (
    <>
      {status.kind !== 'data' ? (rules?.('top') ?? null) : null}
      {status.kind !== 'data' && inventoryOnTop ? <InventoryAlertCard today={today} /> : null}
      {home}
      {toastKey > 0 ? <Toast key={toastKey} text="다시 읽었어요" /> : null}
    </>
  )
}

// LiveDashboard(summary 폴더)는 정해 둔 곳만 불러온다(DashboardAnalysis.test AC-311.8) → 뼈대·오류 카드 위 재고 칸은 이 파일을 거쳐 쓴다
export { InventoryAlertCard }
// 새 경쟁 의원 알림(location AC-7915.2)도 같은 까닭으로 이 파일을 거친다: 읽기 훅과 줄 그림은 LiveDashboard가 쓰고, 여기서는 내보내기만 한다(부르지 않음)
export { LocationAlert } from '@/components/dashboard/location/LocationAlert'
export { useLocationWatch } from '@/components/dashboard/location/useLocationWatch'
export { useViewRefresh } from './useViewRefresh'
