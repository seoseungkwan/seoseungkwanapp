'use client'

import { mergeRanges } from '@/lib/analytics/coverage'
import { addDays, compareYmd } from '@/lib/analytics/dates'
import { copyGroupDef } from '@/lib/analytics/groupDef'
import { fillGroupCounts } from '@/lib/payload/groupCounts'
import { toDayPayloads } from '@/lib/payload/toDayPayloads'
import { toMonthPayload } from '@/lib/payload/toMonthPayload'
import type { RxGroupDef } from '@/types/analysis'
import type { FileReport } from '@/types/analyze'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import { runAnalysis } from '@/workers/runAnalysis'
import type { SaveInput } from './useStatsData'

// 파일 읽기 (stats REQ-514 AC-514.4·514.6). 파일 이름은 화면에만 보이고 Worker·서버로 가지 않는다.
// 자료 고르기 상자 부품은 불러오기 줄(LoadControls, stats-tabs REQ-9105 — 옛 기간 카드 PeriodCard는 stats-board AC-10027.8로 지움)로 옮겼고, 여기에는 파일 읽기와 화면 일 타입만 남았다(stats-tabs design.md §5)

// 파일 길의 덮은 기간 상한. stats_coverage 제약(양 끝을 합쳐 800일)을 넘으면 saveStats가 아무것도 보내지 않아 [다시 저장]도 끝없이 실패한다
const MAX_COVERED_DAYS = 800

// 화면의 일은 한 번에 하나다: 비트 불러오기 · 파일 읽기 · [다시 저장]
export type StatsJob = 'bit' | 'file' | 'save'
export type FileFailure = { name: string; code: ErrorCode }
export type FileIncomplete = { failedFiles: number; skippedRows: number }
export type FileOutcome = { failures: FileFailure[]; save: SaveInput | null; incomplete: FileIncomplete | null }

// 성공한 파일의 기간 줄·받아들인 줄 범위를 합친 것 가운데 가장 최근 이어진 구간. 끝은 어제 이하다(파일 길에는 "오늘 진료 끝"이 없다).
// 800일을 넘으면 앞을 줄인다. 일 숫자는 전부 저장하고, 잘린 옛날 날은 0이 아니라 '덮이지 않음'이 된다(화면이 읽는 범위는 731일 이하다)
export function fileCovered(reports: readonly FileReport[], today: string): DateRange | null {
  const yesterday = addDays(today, -1)
  const ranges = reports.flatMap((report) => (report.ok ? (report.period === null ? [report.range] : [report.period, report.range]) : []))
  const finished = ranges.flatMap(({ from, to }) => (compareYmd(from, yesterday) > 0 ? [] : [{ from, to: compareYmd(to, yesterday) > 0 ? yesterday : to }]))
  const latest = mergeRanges(finished).at(-1)
  if (latest === undefined) return null
  const earliest = addDays(latest.to, 1 - MAX_COVERED_DAYS)
  return { from: compareYmd(latest.from, earliest) < 0 ? earliest : latest.from, to: latest.to }
}

// 지금 runAnalysis 길 그대로다. 품질이 incomplete면 저장 모양이 null이라 저장하지 않는다(AC-514.6).
// 묶음(treatment-trend AC-1205.5)을 주면 Worker로 열쇠·처방 코드와 빼는 처방·조건(있을 때만, group-exclude AC-3705.2)만 새로 만들어 넘기고,
// 저장할 일 줄마다 묶음 id 줄을 채운다(그날 없으면 0줄).
// 묶음이 없으면 지금과 똑같다(groups 칸도, 일 줄 손질도 없다)
export async function readFiles(files: File[], today: string, groups: readonly RxGroupDef[] = []): Promise<FileOutcome> {
  const defs = groups.map(copyGroupDef)
  const { files: reports, result } = await runAnalysis(files, defs.length > 0 ? { today, groups: defs } : { today })
  const failures = reports.flatMap((report) => (report.ok ? [] : [{ name: files[report.index]?.name ?? '', code: report.code }]))
  if (result === null) return { failures, save: null, incomplete: null }
  const months = toMonthPayload(result)
  const counted = toDayPayloads(result)
  if (months === null || counted === null) return { failures, save: null, incomplete: { failedFiles: failures.length, skippedRows: result.skippedInvalidRows } }
  const days = defs.length > 0 ? fillGroupCounts(counted, defs.map(({ id }) => id)) : counted
  return { failures, save: { months, days, covered: fileCovered(reports, today), source: 'file' }, incomplete: null }
}
