import type { SupabaseClient } from '@supabase/supabase-js'
import { compareYmd } from '@/lib/analytics/dates'
import { validateDayPayload } from '@/lib/payload/validate'
import type { DaySales } from '@/lib/revenue/daySales'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import { readAllPages, type readDays } from './stats'

// 대시보드 날 줄(표 dash_days) 저장 · 읽기 (spec dash-save REQ-13702 · REQ-13704, design.md 3절).
// 비트 PC 대시보드가 비트에서 읽은 날 숫자를 두는 자리다. 통계 날 줄(stats_days)에 섞지 않는다 — 통계 · 컨설팅 · 의원 비교는 그 표에 줄이 있으면
// 매출 · 수납 합계까지 다 올라온 날로 셈한다. 그래서 이 파일은 대시보드와 조용한 쪽(specs/quiet-upload, 같은 saveBitDays)만 부른다(LiveDashboard.test.tsx가 본다).
// 서버로 가는 값은 비트 표시(해시) · 날짜 · 검사한 날 줄 · 오늘 매출 합계 세 숫자(spec dash-money AC-18702.3)뿐이다. 이 병원 비트인지는 저장 함수 save_dash_days가 본다(supabase/dashDays.rls.test.ts)

type SavedDays = Awaited<ReturnType<typeof readDays>>
type DashDay = { payload: DayPayload; at: string }

const BATCH_ROWS = 20 // 한 줄이 64KB까지라 한 요청이 1.3MB를 넘지 않는다
const DASH_WAIT_MS = 2_000 // 통계 날 줄이 온 뒤 더 기다리는 시간

/** 그 날의 매출 합계. 그 날 줄에만 실린다. 싣지 않으면 서버에 있던 매출은 그대로 남는다 */
export type SalesOfDay = { day: string; value: DaySales }

// 대시보드가 쓰지 않는 선택 칸 again(같은 처방 재방문)은 빼고 보낸다
function rowOf(value: DayPayload, sales?: SalesOfDay) {
  const payload = validateDayPayload(value)
  if (payload === null) throw new Error('검사에 걸림')
  delete payload.again
  const row = { day: payload.day, partial: payload.partial, payload }
  if (sales?.day !== payload.day) return row
  const { total, pay, non } = sales.value
  return { ...row, sales: { total, pay, non } }
}

/** 날 줄을 검사한 뒤 rpc('save_dash_days'). 하나라도 검사에 걸리면 아무것도 보내지 않는다. 이 병원 비트가 아니면 false. given = 조용한 쪽의 열쇠 클라이언트(안 주면 로그인 세션) */
export async function saveDashDays(bitMark: string | null, days: readonly DayPayload[], given?: Pick<SupabaseClient, 'rpc'>, sales?: SalesOfDay): Promise<boolean> {
  const rows = days.map((value) => rowOf(value, sales))
  const client = given ?? supabaseBrowser()
  for (let i = 0; i < rows.length; i += BATCH_ROWS) {
    const { data, error } = await client.rpc('save_dash_days', { p_bit_mark: bitMark, p_rows: rows.slice(i, i + BATCH_ROWS) })
    if (error || typeof data !== 'boolean') throw new Error('대시보드 날 줄을 저장하지 못함') // 서버 글은 옮기지 않는다
    if (!data) return false
  }
  return true
}

async function readDashDays({ from, to }: DateRange): Promise<DashDay[]> {
  const client = supabaseBrowser()
  const stored = await readAllPages<{ day: string; partial: boolean; payload: unknown; updated_at: string }>((first, last) =>
    client.from('dash_days').select('day, partial, payload, updated_at').gte('day', from).lte('day', to).order('day', { ascending: true }).range(first, last),
  )
  return stored.flatMap((row) => {
    const payload = validateDayPayload(row.payload)
    return payload === null || payload.day !== row.day || payload.partial !== row.partial ? [] : [{ payload, at: row.updated_at }]
  })
}

/** 둘 다 있는 날에 대시보드 날 줄을 쓰나: 끝난 줄이 먼저(둘 다 끝났으면 통계), 둘 다 덜 끝났으면 환자 수가 많은(늦게 읽은) 쪽 */
function dashWins(stats: DayPayload | undefined, dash: DayPayload): boolean {
  if (stats === undefined) return true
  if (!stats.partial) return false
  return !dash.partial || dash.totals.patients >= stats.totals.patients
}

/**
 * 통계 날 줄(readDays 약속)에 같은 기간의 대시보드 날 줄을 합친다. 대시보드 날 줄을 못 읽거나 늦으면 통계 날 줄 그대로다.
 * saved가 null(부르는 쪽의 실패 · 한도)이면 기다리지 않고 null이다
 */
export async function withDashDays(range: DateRange, saved: Promise<SavedDays | null>): Promise<SavedDays | null> {
  const reading = readDashDays(range).catch((): DashDay[] => [])
  const stats = await saved
  if (stats === null) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<DashDay[]>((resolve) => {
    timer = setTimeout(() => resolve([]), DASH_WAIT_MS)
  })
  const dash = await Promise.race([reading, late])
  clearTimeout(timer)

  const byDay = new Map(stats.rows.map((row) => [row.day, row]))
  const used = dash.filter(({ payload }) => dashWins(byDay.get(payload.day), payload))
  if (used.length === 0) return stats
  for (const { payload } of used) byDay.set(payload.day, payload)
  let { latest } = stats
  for (const { at } of used) if (latest === null || Date.parse(at) > Date.parse(latest.at)) latest = { at, source: 'bit' }
  return { ...stats, rows: [...byDay.values()].sort((a, b) => compareYmd(a.day, b.day)), latest }
}
