import { compareYmd, eachDay, todayInKorea } from '@/lib/analytics/dates'
import type { Alert } from '@/lib/analytics/alerts'
import type { UisMergeState } from '@/lib/analytics/uisCaps'
import type { BridgeState } from '@/types/bridge'
import type { DateRange } from '@/types/dates'
import type { FileKey } from '@/types/uisMerge'
import type { SnapshotBox } from '../sections/BitEmpty'
import { longDate } from '../sections/parts'
import { bitState, type BitSectionsShown } from '../sections/PatientMixSection'
import { savedMain, savedRest, SNAP_BOX, SNAP_ITEM_TEXT, STALE_REST } from '../snapshot/viewTexts'
import type { SavedSnapshotState } from '../useSavedSnapshot'
import type { SavedLatest } from '../useStatsData'
import type { StatsRange } from '../view'

// 통계 탭 나눠 보기의 순수 규칙 (stats-tabs design.md §1, TASK-1): 탭 목록 · 점 · 요약에서 갈 탭 · 원장님별 탭 상태 · 상태 한 줄 글.
// React·저장소·네트워크를 쓰지 않는다. 부품(탭 줄 · 상태 한 줄 · 칸)은 여기서 계산한 값만 그린다.
// 안내 글(원장님별 탭 빈 자리)은 bitState가 정한다: 칸 파일이 글을 바꾸면 여기도 따라온다

export type StatsTabId = 'summary' | 'patients' | 'revenue' | 'sunap' | 'calendar' | 'rx' | 'ops' | 'doctors' | 'report'
// bitDot = 점 후보(비트 전용 칸이 있고 점을 다는 탭: 환자 · 처방 · 진료 운영 · 원장님별, AC-9108.1)
export type StatsTab = { id: StatsTabId; name: string; bitDot: boolean }

// 탭 아홉의 차례(AC-9101.1)
export const STATS_TABS: readonly StatsTab[] = [
  { id: 'summary', name: '요약', bitDot: false },
  { id: 'patients', name: '환자', bitDot: true },
  { id: 'revenue', name: '매출', bitDot: false },
  { id: 'sunap', name: '예약·전환', bitDot: false },
  { id: 'calendar', name: '예약', bitDot: false },
  { id: 'rx', name: '처방', bitDot: true },
  { id: 'ops', name: '진료 운영', bitDot: true },
  { id: 'doctors', name: '원장님별', bitDot: true },
  { id: 'report', name: '보고', bitDot: false },
]

// 탭 첫 카드 id: 지금 바로가기 띠(StatsToc TOC_LINKS) id 그대로 + 원장님별 새 카드. 요약 링크 뒤 이 카드 제목에 초점이 간다(AC-9107.2)
export const CARD_IDS: Record<StatsTabId, string> = {
  summary: 'stats-summary',
  patients: 'stats-patients',
  revenue: 'stats-revenue',
  sunap: 'stats-sunap',
  calendar: 'stats-calendar',
  rx: 'stats-rx',
  ops: 'stats-ops',
  doctors: 'stats-doctors',
  report: 'stats-report',
}

const TAB_NAME = Object.fromEntries(STATS_TABS.map((tab) => [tab.id, tab.name])) as Record<StatsTabId, string>

// 요약 칸·알림 줄의 갈 곳 글(AC-9107.1·9107.3)
export const goText = (id: StatsTabId) => `${TAB_NAME[id]} 탭에서 보기`

// 매출 · 예약·전환 · 예약 카드를 주지 않은 화면(시험에서만)은 그 탭도 없다. 나머지 차례는 그대로(AC-9101.9)
export function tabsFor(has: { revenue: boolean; sunap: boolean; calendar: boolean }): readonly StatsTab[] {
  return STATS_TABS.filter((tab) => (tab.id === 'revenue' || tab.id === 'sunap' || tab.id === 'calendar' ? has[tab.id] : true))
}

// 이 기간 비트 답이 없어 불러오면 보이는 칸이 있다: 이 기기에서 안 불러옴(null) 또는 불러왔지만 이 기간 없음(none)
export function needsLoad(bit: BitSectionsShown): boolean {
  return bit === null || (bit !== 'waiting' && bit.kind === 'none')
}

// 탭 이름 점(AC-9108.1·9108.4): 이 기기에서 불러올 수 있고(연결 ready · 보는 중 아님 · 의사랑 아님) 이 기간 답이 없을 때만.
// 답이 오거나(ready · 옛 도우미) 기다리는 중이면 없다
export function showDots(bit: BitSectionsShown, loadable: boolean): boolean {
  return loadable && needsLoad(bit)
}

// inner = 카드 안 탭 이름(그 탭을 고른다)
export type TabJump = { tab: StatsTabId; inner?: string }

// 요약 칸 갈 곳(AC-9107.1·9107.2): 환자 요약 칸 넷 → 환자, 총매출 → 매출 '매출 추이', 건당 진료비 → 매출 '건당 진료비'
export const SUMMARY_JUMPS: { patients: TabJump; total: TabJump; perVisit: TabJump } = {
  patients: { tab: 'patients' },
  total: { tab: 'revenue', inner: '매출 추이' },
  perVisit: { tab: 'revenue', inner: '건당 진료비' },
}

const PATIENT_ALERTS: readonly string[] = ['내원', '신환']
const GROUP_TREND = '묶음별 추세'

// '평소와 다른 것' 줄의 갈 곳(AC-9107.3): 예약 안 옴(warn) → 예약, 내원 · 신환 → 환자, 그 밖(묶음 이름) → 처방 '묶음별 추세'
export function alertJump(alert: Pick<Alert, 'kind' | 'name'>): TabJump {
  if (alert.kind === 'warn') return { tab: 'calendar' }
  if (PATIENT_ALERTS.includes(alert.name)) return { tab: 'patients' }
  return { tab: 'rx', inner: GROUP_TREND }
}

// 빈 자리 글. load = 상자에 [이 기간 불러오기]를 둘 갈래인지(안 불러옴 · 이 기간 없음만, AC-9104.2). 이 기기에서 불러올 수 있는지는 부품이 본다
export type BitNote = { title: string; text: string; load: boolean }
// 원장님별 탭(AC-9103.5·9103.6): 기다림(제목·옆 글만) · 빈 자리 하나 · 원장님 한 분 한 줄 · 칸 셋
export type DoctorsTab = { kind: 'waiting' } | { kind: 'note'; note: BitNote } | { kind: 'single' } | { kind: 'ready' }

// 원장님 한 분 판정은 원장님별 환자·매출(doctors) 하나로: 이것이 보는 진료의가 가장 넓어 한 분이면 나머지도 한 분이다(design.md '결정')
export function doctorsTab(bit: BitSectionsShown): DoctorsTab {
  const state = bitState(bit)
  if (state.kind === 'waiting') return { kind: 'waiting' }
  if (state.kind === 'note') return { kind: 'note', note: { title: state.note.title, text: state.note.text, load: needsLoad(bit) } }
  return state.doctors.kind === 'single' ? { kind: 'single' } : { kind: 'ready' }
}

// ── 상태 한 줄 (REQ-9106) ─────────────────────────────────

export type StatusTone = 'ok' | 'part' | 'none'
// name = 굵은 이름, main = 글, rest = 흐린 뒷글(' · '로 시작하거나 빈 글)
export type StatusItem = { tone: StatusTone; name: string; main: string; rest: string }
// 저장된 숫자가 보는 기간을 덮은 정도: 모두 · 일부(센 날 수 days 가운데 덮인 날 수 covered) · 이 기간 없음 · 저장된 숫자 없음
export type Cover = { kind: 'all' } | { kind: 'part'; days: number; covered: number } | { kind: 'none' } | { kind: 'empty' }

const SAVED_NAME = '저장된 숫자'
const BIT_NAME = '비트 자료'
const SOURCE_NAME = { bit: '비트 PC', file: '파일', uisarang: '의사랑 엑셀' } as const
const FILL_HINT = ' · [이 기간 불러오기]를 누르면 채워져요'
const UNSAVED = ' · 방금 불러온 숫자는 아직 저장하지 못했어요'
const NOT_SAVED = ' · 방금 불러온 숫자는 저장하지 않았어요'
const JUST_SAVED = ' · 방금'
const BIT_SECTIONS = '원장님별·시간대별 접수·환자 구성·몇 번까지 받나 등은'

const inRange = (day: string, range: DateRange) => compareYmd(day, range.from) >= 0 && compareYmd(day, range.to) <= 0

// 보는 기간 첫날 ~ (기간 끝과 마지막 끝난 날 중 이른 날)의 날마다 덮였는지 센다. 휴진일도 덮은 기간 안이면 덮인 날이다(AC-9106.2)
export function coverOf(range: StatsRange, covered: readonly DateRange[], lastDay: string, saved: boolean): Cover {
  const { from, to } = range.current
  const end = compareYmd(to, lastDay) > 0 ? lastDay : to
  const days = compareYmd(from, end) > 0 ? [] : eachDay({ from, to: end })
  const hit = days.filter((day) => covered.some((part) => inRange(day, part))).length
  if (hit > 0) return hit === days.length ? { kind: 'all' } : { kind: 'part', days: days.length, covered: hit }
  return saved ? { kind: 'none' } : { kind: 'empty' }
}

const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

// 저장 시각(updated_at) → "11월 13일 18:42"(한국 시간)
export function stampOf(at: string): string {
  const date = new Date(at)
  const day = todayInKorea(date)
  return `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일 ${CLOCK.format(date)}`
}

const lastSaved = (latest: SavedLatest) => (latest === null ? '' : ` · 마지막 저장 ${stampOf(latest.at)} · ${SOURCE_NAME[latest.source]}`)

function coverText(cover: Cover): { tone: StatusTone; main: string } {
  switch (cover.kind) {
    case 'all':
      return { tone: 'ok', main: '이 기간 모두 있어요' }
    case 'part':
      return { tone: 'part', main: `이 기간 일부만 있어요(${cover.days}일 가운데 ${cover.covered}일)` }
    case 'none':
      return { tone: 'none', main: '이 기간은 없어요' }
    case 'empty':
      return { tone: 'none', main: '아직 없어요' }
  }
}

// 뒷글 앞부분: 모두·일부는 마지막 저장. 이 기간 없음·아직 없음은 불러올 수 있으면 채우는 법, 아니면 이 기간 없음만 마지막 저장
function coverRest(cover: Cover, latest: SavedLatest, canLoad: boolean): string {
  if (cover.kind === 'all' || cover.kind === 'part') return lastSaved(latest)
  if (canLoad) return FILL_HINT
  return cover.kind === 'none' ? lastSaved(latest) : ''
}

// '저장된 숫자' 칸(AC-9106.2·9106.3). 뒤에 붙는 글은 하나다: 저장 못 함 > 확인 필요로 저장하지 않음 > 방금(지금 출처 줄과 같은 차례)
export function savedItem(a: { cover: Cover; latest: SavedLatest; justSaved: boolean; unsaved: boolean; notSaved: boolean; canLoad: boolean }): StatusItem {
  const { tone, main } = coverText(a.cover)
  const tail = a.unsaved ? UNSAVED : a.notSaved ? NOT_SAVED : a.justSaved ? JUST_SAVED : ''
  return { tone, name: SAVED_NAME, main, rest: coverRest(a.cover, a.latest, a.canLoad) + tail }
}

// '비트 자료' 칸(AC-9106.4). loadedAt = 이 창에서 마지막으로 불러온 시각 'HH:MM'
export function bitItem(a: { bit: BitSectionsShown; loading: boolean; bridge: BridgeState; loadedAt: string | null }): StatusItem {
  const item = (tone: StatusTone, main: string, rest = ''): StatusItem => ({ tone, name: BIT_NAME, main, rest })
  const { bit } = a
  if (a.loading || bit === 'waiting') return item('none', '불러오는 중')
  if (bit === null) {
    return a.bridge === 'no-extension'
      ? item('none', '이 기기에서는 불러올 수 없어요', ` · ${BIT_SECTIONS} 비트 PC에서 볼 수 있어요`)
      : item('none', '이 창에서 아직 불러오지 않았어요', ` · ${BIT_SECTIONS} 불러오면 보여요`)
  }
  if (bit.kind === 'none') return item('none', '이 기간은 아직 불러오지 않았어요', ` · ${BIT_SECTIONS} 이 기간을 불러오면 보여요`)
  if (bit.kind === 'old-helper') return item('none', '도우미를 업데이트하면 보여요')
  return item('ok', '이 창에 불러왔어요', a.loadedAt === null ? '' : ` · 오늘 ${a.loadedAt}`)
}

// ── 기간 줄 '의사랑 합친 자료' (uis-merge REQ-11111, design.md §6-3, 시안 docs/mockups/uis-merge index.html T.sItem) ──

const UIS_MERGE_NAME = '의사랑 합친 자료'
// '일부만'의 없는 파일 쉬운 이름(시안 FILES), 차례도 시안 차례. 매출 합계(paysum)는 넣지 않는다(환자별 수납이 대신함)
const UIS_FILE_NAMES: ReadonlyArray<readonly [FileKey, string]> = [
  ['rxlog', '처방 기록'],
  ['paid', '환자별 수납'],
  ['dayppl', '환자 목록'],
  ['codes', '처방 목록'],
  ['daysum', '날 합계'],
  ['rxqty', '처방량'],
]

/**
 * 기간 줄 '의사랑 합친 자료' 칸(AC-11111.1~4). state · missing(모자란 종류 열쇠)은 uisCapsOf 답 그대로, mergedAt = 이 창에서 마지막으로 합친 시각 'HH:MM'.
 * none `아직 넣지 않았어요` · part `일부만 있어요 · {없는 파일 이름들} 엑셀이 없어요` · ok `이 창에 합쳤어요 · 오늘 {HH:MM}`
 */
export function uisMergeItem(a: { state: UisMergeState; missing: readonly FileKey[]; mergedAt: string | null }): StatusItem {
  const item = (tone: StatusTone, main: string, rest: string): StatusItem => ({ tone, name: UIS_MERGE_NAME, main, rest })
  if (a.state === 'none') return item('none', '아직 넣지 않았어요', ' · 엑셀을 넣으면 원장님별·나이대·재방문 등이 보여요')
  if (a.state === 'ok') return item('ok', '이 창에 합쳤어요', a.mergedAt === null ? '' : ` · 오늘 ${a.mergedAt}`)
  const names = UIS_FILE_NAMES.filter(([key]) => a.missing.includes(key)).map(([, name]) => name)
  return item('part', '일부만 있어요', names.length === 0 ? '' : ` · ${names.join('·')} 엑셀이 없어요`)
}

/**
 * 기간 줄 '의사랑 자료' 칸(spec uis-helper AC-18113.5): 이 PC에 둔 자료가 보는 기간을 얼마나 덮나. covers = 가진 범위 안에 보는 기간이 다 듦.
 * 처방 목록(codes)은 자료 불러오기에 없는 종류라 모자람으로 세지 않는다
 */
export function uisStoreItem(a: { state: UisMergeState; missing: readonly FileKey[]; covers: boolean }): StatusItem {
  const item = (tone: StatusTone, main: string, rest: string): StatusItem => ({ tone, name: '의사랑 자료', main, rest })
  if (a.state === 'none') return item('none', '이 기간은 아직 안 불러왔어요', '')
  if (a.state === 'ok' || (a.covers && a.missing.every((key) => key === 'codes'))) return item('ok', '이 PC에 있어요', '')
  return item('part', '일부만 있어요', ' · [자료 불러오기]로 빠진 날을 채워 주세요')
}

// ── 보는 의원 통째 저장본 (stats-snapshot REQ-4204, design.md §4) ─────────────────

// '비트 자료' 칸 상태: ok·stale = 그 열쇠 저장본이 있음(저장 시각 updatedAt · 자료 끝 날 asOf), none·custom·old = 저장본 갈래, fail = 읽기 실패
export type SnapshotItemState = { kind: 'ok' | 'stale'; updatedAt: string; asOf: string } | { kind: 'none' | 'custom' | 'old' | 'fail' }

// 보는 중 '비트 자료' 칸(AC-4204.3). ready는 초록 ✓, 오래됨은 주황 반달, 나머지는 회색 점선이다
export function snapshotItem(state: SnapshotItemState): StatusItem {
  if (state.kind === 'ok' || state.kind === 'stale') {
    const rest = savedRest(longDate(state.asOf))
    return {
      tone: state.kind === 'ok' ? 'ok' : 'part',
      name: BIT_NAME,
      main: savedMain(stampOf(state.updatedAt)),
      rest: state.kind === 'ok' ? rest : rest + STALE_REST,
    }
  }
  return { tone: 'none', name: BIT_NAME, ...SNAP_ITEM_TEXT[state.kind] }
}

// 저장본 읽기 상태 → '비트 자료' 칸 상태. 꺼짐·읽는 중이면 칸이 없다(null)
export function snapshotItemState(snap: SavedSnapshotState): SnapshotItemState | null {
  if (snap.kind === 'off' || snap.kind === 'reading') return null
  if (snap.kind === 'fail') return { kind: 'fail' }
  const { key } = snap
  if (key.kind !== 'ready') return { kind: key.kind }
  return { kind: key.stale ? 'stale' : 'ok', updatedAt: key.updatedAt, asOf: key.asOf }
}

// 비트 전용 칸 빈 자리 상자(AC-4204.4, SnapshotBoxContext 값). 꺼짐이면 null(지금 그대로), 읽는 중이면 'reading'(상자 없음), 실패면 실패 상자.
// [보고] 탭은 report 줄 기준(있으면 null, 없으면 none 상자), 다른 탭은 고른 열쇠 기준(ready면 null)이다
export function snapshotBox(snap: SavedSnapshotState, tab: StatsTabId): SnapshotBox | null {
  if (snap.kind === 'off') return null
  if (snap.kind === 'reading') return 'reading'
  if (snap.kind === 'fail') return SNAP_BOX.fail
  if (tab === 'report') return snap.report === null ? SNAP_BOX.none : null
  return snap.key.kind === 'ready' ? null : SNAP_BOX[snap.key.kind]
}
