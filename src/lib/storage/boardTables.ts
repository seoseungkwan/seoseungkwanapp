import type { SupabaseClient } from '@supabase/supabase-js'
import { isMonth } from '@/lib/analytics/dates'
import type { ErrorCode } from '@/types/errors'
import { GOAL_COUNT_MAX, GOAL_REVENUE_MAX } from '@/types/goals'
import type { SnapshotMonthKey } from '@/types/snapshot'
import type { AdCost, DoctorGoal, GroupGoal, PeerMedian } from '@/types/statsBoard'

// 통계 새 표 셋 읽기·저장·지우기와 비슷한 병원 가운데값 읽기 (spec stats-board REQ-10020 AC-10020.1·AC-10020.2 · REQ-10010 AC-10010.6,
// design.md §6, SQL 20261206000000_stats_board.sql). 브라우저 → Supabase, 권한은 RLS가 막는다(ADR-004 — 데스크는 0줄 · 넣기 42501,
// 관리자 보는 중이면 그 의원 줄 읽기만). 보고 틀 표(stats_report_templates)는 reportTemplates.ts(TASK-9)가 맡는다.
// 보내는 값은 표마다 정해 둔 칸뿐이다(광고비 month · amount / 원장님 목표 month · doctor · visits · new_patients · revenue / 묶음 목표 grp · weekly).
// hospital_id는 DB 기본값이 정한다. 빈 값(null, 원장님 목표는 셋 다 null)이면 그 줄을 지운다. 원장님 · 묶음 목록은 화면이 넘긴다.
// 실패는 goals.ts처럼 번호만 던지고 서버 답·받은 값은 옮기지 않는다(cause도 없다). 새 번호 없이 E-STATS-READ-FAILED · E-STATS-SAVE-FAILED(design.md '결정').
// 칸 검사(달 모양 · 범위 · 이름 길이 · 제어 글자)는 SQL 검사와 같은 값으로 보내기 전에 한 번 더 한다 — 틀리면 보내지 않는다

const AD_TABLE = 'stats_ad_costs'
const DOCTOR_TABLE = 'stats_doctor_goals'
const GROUP_TABLE = 'stats_group_goals'
const PEER_FUNCTION = 'stats_peer_medians'
const READ_FAILED = 'E-STATS-READ-FAILED'
const SAVE_FAILED = 'E-STATS-SAVE-FAILED'

/** 광고비 상한(원) — stats_ad_costs_amount_check */
export const AD_COST_MAX = 100_000_000_000
/** 묶음별 주 목표 상한(건) — stats_group_goals_weekly_check */
export const GROUP_WEEKLY_MAX = 100_000
/** 원장님 이름 · 묶음 열쇠 글자 수 상한(SQL char_length) */
const DOCTOR_MAX = 20
const GROUP_MAX = 40
/** 비슷한 병원 가운데값을 보이는 병원 수 하한(SQL과 같음 — 받은 줄을 한 번 더 거른다) */
const PEER_MIN = 5

/** 비슷한 병원 지표(stats_peer_medians가 board 줄 summary.peer에서 읽는 칸 이름) */
export const PEER_METRICS = ['visits', 'newPatients', 'revenuePerVisit', 'revisit30', 'onceRate', 'perDay'] as const
/** board 줄이 있는 저장본 열쇠(빠른 단추 넷 · 달 고리 · 올해 누적). all · 직접 기간은 board 줄이 없다 */
export type PeerKey = 'q7d' | 'q30d' | 'q90d' | 'q12m' | SnapshotMonthKey | 'ytd'

const PEER_KEY = /^(q7d|q30d|q90d|q12m|m(0[1-9]|1[0-2])|ytd)$/
// PostgreSQL [[:cntrl:]]: C0 · DEL · C1
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/

type Client = Pick<SupabaseClient, 'from' | 'rpc'>
type BoardErrorCode = typeof READ_FAILED | typeof SAVE_FAILED

export class BoardTableError extends Error {
  readonly code: ErrorCode

  constructor(code: BoardErrorCode) {
    super(code)
    this.name = 'BoardTableError'
    this.code = code
  }
}

// 어디서 실패하든(검사·보내기·읽기·클라이언트가 그 자리에서 던짐) 번호 하나로 바꾼다. 원래 오류는 버린다
async function attempt<T>(code: BoardErrorCode, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new BoardTableError(code)
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isInt = (value: unknown, max: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
const isIntOrNull = (value: unknown, max: number): value is number | null => value === null || isInt(value, max)
const isMonthText = (value: unknown): value is string => typeof value === 'string' && isMonth(value)
/** 1 ~ max 글자(코드 포인트, SQL char_length와 같음)이고 제어 글자 없음 */
const isName = (value: unknown, max: number): value is string => {
  if (typeof value !== 'string' || CONTROL.test(value)) return false
  const length = [...value].length
  return length >= 1 && length <= max
}

const isGoalValues = (goal: { visits: unknown; newPatients: unknown; revenue: unknown }) =>
  isIntOrNull(goal.visits, GOAL_COUNT_MAX) && isIntOrNull(goal.newPatients, GOAL_COUNT_MAX) && isIntOrNull(goal.revenue, GOAL_REVENUE_MAX)

/** 줄 목록 답 → 줄마다 바꾸기. null = 줄 없음. 목록이 아니거나 한 줄이라도 모양이 틀리면 던진다 */
async function rowsOf<T>(answer: PromiseLike<{ data: unknown; error: unknown }>, from: (row: unknown) => T): Promise<T[]> {
  const { data, error } = await answer
  if (error) throw error
  if (data === null) return []
  if (!Array.isArray(data)) throw new Error('줄 목록이 아님')
  return data.map(from)
}

async function sent(answer: PromiseLike<{ error: unknown }>): Promise<void> {
  const { error } = await answer
  if (error) throw error
}

// ── 광고비 ──────────

function adOf(row: unknown): AdCost {
  if (!isRecord(row) || !isMonthText(row.month) || !isInt(row.amount, AD_COST_MAX)) throw new Error('광고비 모양이 아님')
  return { month: row.month, amount: row.amount }
}

/** 달마다 광고비(달 차례). 줄이 없으면 빈 목록. 실패·모양이 틀린 줄은 E-STATS-READ-FAILED */
export function loadAdCosts(client: Client): Promise<AdCost[]> {
  return attempt(READ_FAILED, () => rowsOf(client.from(AD_TABLE).select('month, amount').order('month', { ascending: true }), adOf))
}

/** 그 달 광고비 저장(원, 줄 하나 upsert). null이면 그 달 줄을 지운다. 모양이 틀리면 보내지 않고 E-STATS-SAVE-FAILED */
export function saveAdCost(client: Client, month: string, amount: number | null): Promise<void> {
  return attempt(SAVE_FAILED, async () => {
    if (!isMonthText(month) || !isIntOrNull(amount, AD_COST_MAX)) throw new Error('광고비 모양이 아님')
    await sent(
      amount === null
        ? client.from(AD_TABLE).delete().eq('month', month)
        : client.from(AD_TABLE).upsert({ month, amount }, { onConflict: 'hospital_id,month' }),
    )
  })
}

// ── 원장님별 달 목표 ──────────

function doctorGoalOf(row: unknown): DoctorGoal {
  if (!isRecord(row) || !isMonthText(row.month) || !isName(row.doctor, DOCTOR_MAX)) throw new Error('원장님 목표 모양이 아님')
  const goal = { month: row.month, doctor: row.doctor, visits: row.visits, newPatients: row.new_patients, revenue: row.revenue }
  if (!isGoalValues(goal)) throw new Error('원장님 목표 모양이 아님')
  return goal as DoctorGoal
}

/** 원장님별 달 목표 전부(달 · 원장님 차례). 줄이 없으면 빈 목록. 실패·모양이 틀린 줄은 E-STATS-READ-FAILED */
export function loadDoctorGoals(client: Client): Promise<DoctorGoal[]> {
  return attempt(READ_FAILED, () =>
    rowsOf(
      client.from(DOCTOR_TABLE).select('month, doctor, visits, new_patients, revenue').order('month', { ascending: true }).order('doctor', { ascending: true }),
      doctorGoalOf,
    ),
  )
}

/** 그 달 그 원장님 목표 저장(줄 하나 upsert, 빈 칸은 null). 셋 다 null이면 그 줄을 지운다. 모양이 틀리면 보내지 않고 E-STATS-SAVE-FAILED */
export function saveDoctorGoal(client: Client, goal: DoctorGoal): Promise<void> {
  return attempt(SAVE_FAILED, async () => {
    const { month, doctor, visits, newPatients, revenue } = goal
    if (!isMonthText(month) || !isName(doctor, DOCTOR_MAX) || !isGoalValues({ visits, newPatients, revenue })) throw new Error('원장님 목표 모양이 아님')
    await sent(
      visits === null && newPatients === null && revenue === null
        ? client.from(DOCTOR_TABLE).delete().eq('month', month).eq('doctor', doctor)
        : client.from(DOCTOR_TABLE).upsert({ month, doctor, visits, new_patients: newPatients, revenue }, { onConflict: 'hospital_id,month,doctor' }),
    )
  })
}

// ── 묶음별 주 목표 ──────────

function groupGoalOf(row: unknown): GroupGoal {
  if (!isRecord(row) || !isName(row.grp, GROUP_MAX) || !isInt(row.weekly, GROUP_WEEKLY_MAX)) throw new Error('묶음 목표 모양이 아님')
  return { grp: row.grp, weekly: row.weekly }
}

/** 묶음별 주(월–토) 목표 건수. 줄이 없으면 빈 목록. 실패·모양이 틀린 줄은 E-STATS-READ-FAILED */
export function loadGroupGoals(client: Client): Promise<GroupGoal[]> {
  return attempt(READ_FAILED, () => rowsOf(client.from(GROUP_TABLE).select('grp, weekly').order('grp', { ascending: true }), groupGoalOf))
}

/** 그 묶음(통계 탭 묶음 열쇠) 주 목표 저장. null이면 그 줄을 지운다. 모양이 틀리면 보내지 않고 E-STATS-SAVE-FAILED */
export function saveGroupGoal(client: Client, grp: string, weekly: number | null): Promise<void> {
  return attempt(SAVE_FAILED, async () => {
    if (!isName(grp, GROUP_MAX) || !isIntOrNull(weekly, GROUP_WEEKLY_MAX)) throw new Error('묶음 목표 모양이 아님')
    await sent(
      weekly === null
        ? client.from(GROUP_TABLE).delete().eq('grp', grp)
        : client.from(GROUP_TABLE).upsert({ grp, weekly }, { onConflict: 'hospital_id,grp' }),
    )
  })
}

// ── 비슷한 병원 가운데값 ──────────

function peerOf(row: unknown): PeerMedian {
  if (!isRecord(row)) throw new Error('가운데값 모양이 아님')
  const { metric, median, n } = row
  if (typeof metric !== 'string' || !(PEER_METRICS as readonly string[]).includes(metric)) throw new Error('모르는 지표')
  if (typeof median !== 'number' || !Number.isFinite(median) || typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw new Error('가운데값 모양이 아님')
  return { metric, median, n }
}

/** 그 열쇠의 비슷한 병원 가운데값(지표마다 가운데값 · 병원 수, 병원 이름 · id 없음). 5곳 미만 지표는 없다(0줄 = 빈 목록).
 *  모르는 열쇠면 보내지 않는다. 실패·모양이 틀린 줄은 E-STATS-READ-FAILED */
export function readPeerMedians(client: Client, key: PeerKey): Promise<PeerMedian[]> {
  return attempt(READ_FAILED, async () => {
    if (typeof key !== 'string' || !PEER_KEY.test(key)) throw new Error('모르는 열쇠')
    const peers = await rowsOf(client.rpc(PEER_FUNCTION, { p_key: key }), peerOf)
    return peers.filter((peer) => peer.n >= PEER_MIN)
  })
}
