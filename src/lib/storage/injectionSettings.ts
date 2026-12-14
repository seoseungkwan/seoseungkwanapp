import type { SupabaseClient } from '@supabase/supabase-js'
import { injectionsPayload, readInjections } from '@/lib/patients/injections'
import type { InjectionItem } from '@/types/patients'
import { PatientsStorageError } from './messageTemplates'

// 정기 주사 설정 읽기 · 저장(브라우저 → Supabase RLS, ADR-004 · ADR-088. specs/plan-count design.md 6절).
// 표 injection_settings는 병원마다 한 줄이고 환자 값은 없다. 병원 번호와 고친 시각은 DB가 채운다.
// 줄이 없을 때만 기본값이다. 못 읽었거나 모양이 틀린 것을 기본값으로 바꾸면 다른 병원 코드로 모은 기록이 PC에서 지워진다(AC-14904.2).
// 실패는 PatientsStorageError(번호만)다. DB가 준 원래 글은 cause에만 둔다(화면에 보이지 않는다)

type Client = Pick<SupabaseClient, 'from'>

const TABLE = 'injection_settings'
const READ_ERROR = 'E-PATIENTS-SETTINGS-READ'
const SAVE_ERROR = 'E-PATIENTS-SETTINGS-SAVE'

export async function loadInjectionSettings(client: Client): Promise<InjectionItem[]> {
  let result: { data: { items: unknown } | null; error: unknown }
  try {
    result = await client.from(TABLE).select('items').maybeSingle<{ items: unknown }>()
  } catch (cause) {
    throw new PatientsStorageError(READ_ERROR, { cause })
  }
  if (result.error) throw new PatientsStorageError(READ_ERROR, { cause: result.error })
  // readInjections(null)은 기본값이라, 줄은 있는데 칸이 비어 온 것은 틀린 모양으로 넘긴다
  const items = readInjections(result.data === null ? null : (result.data.items ?? {}))
  if (items === null) throw new PatientsStorageError(READ_ERROR)
  return items
}

/** 값 검사(checkInjections)는 부르는 쪽이 먼저 한다 */
export async function saveInjectionSettings(client: Client, items: readonly InjectionItem[]): Promise<void> {
  let result: { error: unknown }
  try {
    result = await client.from(TABLE).upsert({ items: injectionsPayload(items) }, { onConflict: 'hospital_id' })
  } catch (cause) {
    throw new PatientsStorageError(SAVE_ERROR, { cause })
  }
  if (result.error) throw new PatientsStorageError(SAVE_ERROR, { cause: result.error })
}
