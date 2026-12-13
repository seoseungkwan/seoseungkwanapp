import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { REGION_UNKNOWN, regionOf } from '@/lib/admin/region'
import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { compareRangeOf } from '@/lib/consulting/period'
import type { ReportArgs } from '@/lib/consulting/report'
import { readFacts, readMonths, readSeries } from '@/lib/storage/consulting'
import { readNotes } from '@/lib/storage/consultingNotes'
import type { Clinic, ClinicInput, ClinicSeries } from '@/types/consulting'

// 다듬을 보고서의 자료 읽기(spec consulting REQ-13220 AC-13220.1, design.md §14). 화면(components/consulting/provider.tsx · store.ts)과
// 같은 함수로 같은 범위를 읽어 같은 ReportArgs를 만든다 — 범위가 바뀌면 두 곳을 함께 고친다(다르면 줄 번호 · 근거 숫자가 어긋나 그 줄이 안 끼워진다).
// 받은 세션 클라이언트만 쓴다. 정의자 함수와 RLS가 관리자인지 다시 본다. 실패는 던지고(원래 오류는 generate.ts가 버린다), 목록에 없는 의원은 null

const BASE_DAYS = 430
const LONG_DAYS = 799
const FACT_MONTHS = 23

type Loaded = Pick<ReportArgs, 'input' | 'others' | 'tasks'>

function clinicOf(row: unknown): Clinic {
  const { hospital_id: id, name, address, region_set: set, region, is_me: own } = (row ?? {}) as Record<string, unknown>
  const texts = [address, region].every((v) => v === null || typeof v === 'string')
  if (typeof id !== 'string' || id === '' || typeof name !== 'string' || typeof set !== 'boolean' || typeof own !== 'boolean' || !texts) throw new Error('clinic list shape')
  return { id, name, own, region: regionOf(address as string | null, set ? (region as string | null) : undefined) ?? REGION_UNKNOWN }
}

async function readClinics(sb: SupabaseClient): Promise<Clinic[]> {
  const { data, error } = await sb.rpc('admin_view_hospitals')
  if (error || !Array.isArray(data)) throw new Error('clinic list read')
  return data.map(clinicOf)
}

export async function loadArgs(sb: SupabaseClient, { hospitalId, month }: { hospitalId: string; month: string }, today: string): Promise<Loaded | null> {
  const clinics = await readClinics(sb)
  if (!clinics.some((c) => c.id === hospitalId)) return null
  const ids = clinics.map((c) => c.id)
  const from = addDays(today, -BASE_DAYS)
  const now = monthOf(today)
  // 작년 같은 달이 430일보다 오래되면 고른 의원만 길게 읽는다(화면의 useLong). 못 읽으면 작년과 견주지 않을 뿐이다
  const older = compareRangeOf(monthRange(month), { kind: 'yoy' }, today).from < from
  const longer = async (): Promise<ClinicSeries | undefined> => {
    if (!older) return undefined
    try {
      return (await readSeries(sb, [hospitalId], addDays(today, -LONG_DAYS), today)).ok[hospitalId]
    } catch {
      return undefined
    }
  }
  const [series, long, facts, months, notes] = await Promise.all([
    readSeries(sb, ids, from, today),
    longer(),
    readFacts(sb, ids, monthRange(addMonths(now, -FACT_MONTHS)).from, monthRange(addMonths(now, 1)).to),
    readMonths(sb, ids),
    readNotes(sb),
  ])
  const inputs = clinics.flatMap((clinic): ClinicInput[] => {
    const { id } = clinic
    const days = (id === hospitalId ? long : undefined) ?? series.ok[id]
    const fact = facts.ok[id]
    if (days === undefined || fact === undefined) return []
    const costs = notes.costs.filter((c) => c.id === id).sort((a, b) => (a.month < b.month ? -1 : 1))
    return [{ clinic, series: days, facts: fact, months: months.ok[id] ?? [], info: notes.infos.find((i) => i.id === id) ?? null, costs, today }]
  })
  const input = inputs.find((one) => one.clinic.id === hospitalId)
  if (input === undefined) throw new Error('clinic numbers read')
  return { input, others: inputs.filter((one) => one !== input), tasks: notes.tasks }
}
