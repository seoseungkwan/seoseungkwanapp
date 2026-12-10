import { compareYmd, eachDay } from '@/lib/analytics/dates'
import type { UisRowStatus, UisRowTone } from '@/lib/analytics/uisCaps'
import { dayListText } from '@/lib/analytics/uisarang'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { UisSpan } from '@/types/uisarang'
import type { FileKey, UisCoverage, UisMergeFileResult, UisMergeNotice, Ymd } from '@/types/uisMerge'
import {
  UM_CHIP,
  UM_HAP,
  UM_RSV_NAME,
  UM_SKIPPED_RSV,
  UM_SKIPPED_SAME,
  UM_STATUS,
  UM_UNKNOWN_KIND,
  umCodesCount,
  umFile,
  umGroupDays,
  umGroupName,
  umMissingColumns,
  umRefusedSpan,
  umResultCounts,
  umRowAt,
} from './texts'

// 올리기 칸의 순수 셈(spec uis-merge design.md §6-1 · §6-2): 넣을 파일 표 상태 글 · 결과 줄(종류 글 · 같은 달 하루 파일 묶음 · 칩 · 줄 아래 카드) · 아직 없는 파일.
// 받는 것은 Worker 답의 숫자 · 날짜 · 종류와 화면 상태의 파일 이름뿐이다. 날짜는 'YYYY-MM-DD' 글을 그대로 읽는다(Date를 쓰지 않음).
// 기간 글은 지금 대시보드 칸 규칙(components/uisarang/spanText.ts의 rangeText · spanOf)과 같다 — 그 파일은 고치지 않고 같은 규칙을 여기 둔다

/** 결과 줄 하나의 파일: 놓은 파일 이름(화면 상태에만) · Worker 결과 · 저장 못 함 */
export type UisMergeFile = { name: string; result: UisMergeFileResult; failed: boolean }
/** 방금 넣은 번의 결과(TASK-16 useUisMerge가 만듦). coverage = 합친 뒤 창 메모리 전체의 덮은 날, today = 넣은 때의 오늘 */
export type UisMergeResult = { files: readonly UisMergeFile[]; notices: readonly UisMergeNotice[]; coverage: UisCoverage; today: Ymd }
export type UisMergeChip = keyof typeof UM_CHIP
/** 줄 아래: 오류 카드(번호 · 덧붙임) 또는 건너뜀 글 */
export type UisResultBelow = { type: 'error'; code: ErrorCode; detail?: string } | { type: 'text'; text: string }
/** 결과 줄: 이름 · 종류 글 · 칩 · 이 줄의 파일 차례 · 줄 아래 */
export type UisResultRow = { name: string; kind: string; chip: UisMergeChip; files: number[]; below: UisResultBelow[] }
/** 아직 없는 파일에 드는 종류(시안 차례) — 매출 합계 · 처방 목록은 넣지 않는다(AC-11102.4) */
export type UisMissingKey = 'rxlog' | 'paid' | 'dayppl' | 'daysum' | 'rxqty'
export type UisMissingRow = { key: UisMissingKey; label: string; days: Ymd[]; dayText: string }

const MISSING_KEYS: readonly UisMissingKey[] = ['rxlog', 'paid', 'dayppl', 'daysum', 'rxqty']

// ── 날짜 글(지금 spanText.ts와 같은 규칙: 올해가 아니면 앞에 {YYYY}년, 끝 날 해가 다르면 끝에도) ──
const yearOf = (ymd: Ymd) => ymd.slice(0, 4)
const monthDay = (ymd: Ymd) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`
const withYear = (ymd: Ymd, year: string) => `${yearOf(ymd) === year ? '' : `${yearOf(ymd)}년 `}${monthDay(ymd)}`
const monthText = (ymd: Ymd, year: string) => `${yearOf(ymd) === year ? '' : `${yearOf(ymd)}년 `}${Number(ymd.slice(5, 7))}월`

function rangeText({ from, to }: DateRange, year: string): string {
  const head = withYear(from, year)
  if (from === to) return head
  return `${head} ~ ${yearOf(to) === yearOf(from) ? monthDay(to) : `${yearOf(to)}년 ${monthDay(to)}`}`
}

function spanText(span: UisSpan, year: string): string {
  if (span.unit === 'month') return `${monthText(span.from, year)} 한 달`
  if (span.unit === 'week') return `${rangeText(span, year)} (한 주)`
  return withYear(span.from, year)
}

const isIn = (day: Ymd, ranges: readonly DateRange[]) => ranges.some(({ from, to }) => compareYmd(from, day) <= 0 && compareYmd(day, to) <= 0)

/** 줄 이름 글 `{쉬운 이름} ({의사랑 표})` */
export const fileLabel = (key: FileKey): string => `${umFile(key).name} (${umFile(key).uis})`

/** 넣을 파일 표 상태 칸: 점 색 · 글(design.md §6-1) */
export function statusView(status: UisRowStatus): { tone: UisRowTone; text: string } {
  if (status.kind === 'byPaid') return { tone: 'ok', text: UM_STATUS.byPaid }
  if (status.kind === 'codes') return status.tone === 'ok' ? { tone: 'ok', text: UM_STATUS.list(status.count) } : { tone: 'none', text: UM_STATUS.none }
  const text = status.tone === 'ok' ? UM_STATUS.all : status.tone === 'none' ? UM_STATUS.none : UM_STATUS.part(status.n, status.m)
  return { tone: status.tone, text }
}

/** 파일 칩: 받지 않음 · 건너뜀 · (읽음 · 합본) 저장함 / 저장 못 함 */
export function chipOf(file: UisMergeFile): UisMergeChip {
  if (file.result.status === 'refused') return 'refused'
  if (file.result.status === 'skipped') return 'skipped'
  return file.failed ? 'failed' : 'saved'
}

/** 결과 머리 옆 셈 글 — n은 모두 파일 수(묶음 한 줄이 파일 25개면 25), 저장 못 함은 저장에 넣지 않는다 */
export function countsText(files: readonly UisMergeFile[]): string {
  const count = (chip: UisMergeChip) => files.filter((file) => chipOf(file) === chip).length
  return umResultCounts(count('saved'), count('refused'), count('skipped'))
}

// 종류 글(AC-11102.2): 날 칸 종류는 덮은 날, 조회일 종류는 조회일 글, 처방 목록은 개수, 합본은 덮은 범위.
// 받지 않음은 `{종류} · 조회일 {기간}`, 건너뜀은 `{종류} · {조회일 글}`(지금 대시보드 칸과 같은 꼴)
function kindText(result: UisMergeFileResult, year: string): string {
  switch (result.status) {
    case 'read':
      if ('covered' in result) return `${fileLabel(result.kind)} · ${rangeText(result.covered, year)}`
      if ('span' in result) return `${fileLabel(result.kind)} · ${spanText(result.span, year)}`
      return `${fileLabel('codes')} · ${umCodesCount(result.count)}`
    case 'hapbon':
      return `${UM_HAP.name} · ${rangeText(result, year)}`
    case 'skipped': {
      const label = result.kind === 'rsv' || result.kind === 'rsvPatients' ? UM_RSV_NAME : fileLabel(result.kind)
      if (result.span === null) return label
      return `${label} · ${'unit' in result.span ? spanText(result.span, year) : rangeText(result.span, year)}`
    }
    case 'refused': {
      const label = result.kind === null ? UM_UNKNOWN_KIND : result.kind === 'hapbon' ? UM_HAP.name : fileLabel(result.kind)
      return result.span === null ? label : `${label} · ${umRefusedSpan(rangeText(result.span, year))}`
    }
  }
}

// 받지 않은 파일 카드의 덧붙임(지금 UisResult와 같음): 빠진 칸 · 줄 번호(그 번호일 때만). 건너뜀은 지금 건너뜀 글
function ownBelow(result: UisMergeFileResult): UisResultBelow[] {
  if (result.status === 'skipped') return [{ type: 'text', text: result.why === 'rsv' ? UM_SKIPPED_RSV : UM_SKIPPED_SAME }]
  if (result.status !== 'refused') return []
  const detail =
    result.code === 'E-UIS-COLUMN' && result.columns !== undefined && result.columns.length > 0
      ? umMissingColumns(result.columns)
      : result.code === 'E-UIS-ROW' && result.row !== undefined
        ? umRowAt(result.row)
        : undefined
  return [detail === undefined ? { type: 'error', code: result.code } : { type: 'error', code: result.code, detail }]
}

// 바꿈 알림(AC-11107.2 · 3): 이 줄 파일들의 알림을 종류마다 한 장으로(날은 합침), 처음 나온 차례
function noticeCards(at: readonly number[], notices: readonly UisMergeNotice[], today: Ymd): UisResultBelow[] {
  const byKind = new Map<FileKey, Ymd[]>()
  for (const notice of notices) {
    if (!at.includes(notice.file)) continue
    byKind.set(notice.kind, [...(byKind.get(notice.kind) ?? []), ...notice.days])
  }
  return [...byKind].map(([kind, days]) => ({ type: 'error', code: 'E-UIS-REPLACED', detail: `${umFile(kind).name} · ${dayListText(days, today)}` }))
}

// 하루 파일(덮은 날 · 조회일이 하루)의 종류 · 날. 처방 목록 · 합본은 하루 파일이 아니다
function oneDay(result: UisMergeFileResult): { kind: FileKey; day: Ymd } | null {
  if (result.status !== 'read') return null
  if ('covered' in result) return result.covered.from === result.covered.to ? { kind: result.kind, day: result.covered.from } : null
  if ('span' in result) return result.span.unit === 'day' ? { kind: result.kind, day: result.span.from } : null
  return null
}

/**
 * 결과 줄(AC-11102.2 · 3 · 8, AC-11107.2 · 3). 넣은 차례 그대로이고, 저장함인 같은 종류 하루 파일이 같은 달에 둘 이상이면
 * 첫 파일 자리에 한 줄로 묶는다(이름 `{첫 파일 이름} 외 {n−1}개` · `{M}월 진료한 {n}일`). 받지 않음 · 건너뜀 · 저장 못 함은 묶지 않는다
 */
export function resultRows(files: readonly UisMergeFile[], notices: readonly UisMergeNotice[], today: Ymd): UisResultRow[] {
  const year = yearOf(today)
  const groupKey = (at: number) => {
    const one = chipOf(files[at]!) === 'saved' ? oneDay(files[at]!.result) : null
    return one === null ? null : `${one.kind}|${one.day.slice(0, 7)}`
  }
  const groups = new Map<string, number[]>()
  files.forEach((_, at) => {
    const key = groupKey(at)
    if (key !== null) groups.set(key, [...(groups.get(key) ?? []), at])
  })

  const rows: UisResultRow[] = []
  const shown = new Set<number>()
  files.forEach((file, at) => {
    if (shown.has(at)) return
    const key = groupKey(at)
    const group = key === null ? [at] : groups.get(key)!
    if (group.length < 2) {
      rows.push({ name: file.name, kind: kindText(file.result, year), chip: chipOf(file), files: [at], below: [...ownBelow(file.result), ...noticeCards([at], notices, today)] })
      return
    }
    for (const member of group) shown.add(member)
    const { kind, day } = oneDay(file.result)!
    const dayCount = new Set(group.map((member) => oneDay(files[member]!.result)!.day)).size
    rows.push({
      name: umGroupName(file.name, group.length),
      kind: `${fileLabel(kind)} · ${umGroupDays(monthText(day, year), dayCount)}`,
      chip: 'saved',
      files: group,
      below: noticeCards(group, notices, today),
    })
  })
  return rows
}

// 이번 파일이 덮은 날(받은 파일만): 날 칸 종류는 덮은 날, 조회일 종류는 조회일, 합본은 덮은 범위. 처방 목록은 날을 덮지 않는다
function droppedRange(result: UisMergeFileResult): DateRange | null {
  if (result.status === 'hapbon') return { from: result.from, to: result.to }
  if (result.status !== 'read') return null
  if ('covered' in result) return result.covered
  if ('span' in result) return { from: result.span.from, to: result.span.to }
  return null
}

/**
 * 아직 없는 파일(AC-11102.4): 이번 파일들이 덮은 날 가운데 일한 날(coverage.worked)마다, 그 날을 덮지 않는 종류
 * (처방 기록 · 환자별 수납 · 환자 목록 · 날 합계 · 처방량 — 처방량은 처방량 기간)를 시안 차례로. 날 글은 지금 dayListText
 */
export function missingRows(files: readonly UisMergeFileResult[], coverage: UisCoverage, today: Ymd): UisMissingRow[] {
  const worked = new Set(coverage.worked)
  const dropped = new Set(files.flatMap((result) => {
    const range = droppedRange(result)
    return range === null ? [] : eachDay(range)
  }))
  const days = [...dropped].filter((day) => worked.has(day)).sort(compareYmd)
  const covers = (key: UisMissingKey) => (key === 'rxqty' ? coverage.rxPeriods : coverage.kinds[key])
  return MISSING_KEYS.flatMap((key) => {
    const lacking = days.filter((day) => !isIn(day, covers(key)))
    return lacking.length === 0 ? [] : [{ key, label: fileLabel(key), days: lacking, dayText: dayListText(lacking, today) }]
  })
}
