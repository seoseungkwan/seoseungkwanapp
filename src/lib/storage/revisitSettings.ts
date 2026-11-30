import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsStorageError } from './messageTemplates'

// 리비짓 설정 읽기·저장(브라우저 → Supabase RLS, ADR-004. specs/patients-excel design.md 3-4·6절).
// 표 revisit_settings는 병원마다 한 줄: enabled = '리비짓 사용', defaults = 리비짓 캘린더 칸의 '처음 넣는 값'. 환자 값은 없다.
// 내 병원 줄만 보이고 hospital_id·updated_at은 DB 기본값·트리거가 채운다. 여기서는 병원 id를 거르지도 보내지도 않는다.
// 두 칸을 따로 저장한다: 설정 탭 체크 상자는 enabled만, 리비짓 칸 [저장]은 defaults만 보내 서로의 값을 덮지 않는다
// (postgrest upsert는 몸통에 있는 칸만 고치고, 줄이 없으면 나머지 칸은 DB 기본값이다).
// 안쪽 모양 검사는 lib/patients/revisit.ts(readRevisitDefaults·checkRevisitDefaults) 한 곳이고, 여기서는 받은 대로 옮긴다.
// 실패는 PatientsStorageError(번호만)다. DB가 준 원래 글은 cause에만 둔다(화면에 보이지 않는다)

type Client = Pick<SupabaseClient, 'from'>

/** 줄이 없으면 { enabled: false, defaults: null } */
export type RevisitSettingsRow = { enabled: boolean; defaults: unknown }

const TABLE = 'revisit_settings'
const COLUMNS = 'enabled, defaults'
const ON_CONFLICT = { onConflict: 'hospital_id' } as const
// DB 제약 revisit_settings_defaults_ok가 받는 판 번호
const DEFAULTS_VERSION = 1
const READ_ERROR = 'E-PATIENTS-SETTINGS-READ'
const SAVE_ERROR = 'E-PATIENTS-SETTINGS-SAVE'

/** 읽기 실패를 꺼짐으로 바꾸지 않는다(화면이 '꺼짐'과 오류 카드를 나눠 보인다) */
export async function loadRevisitSettings(client: Client): Promise<RevisitSettingsRow> {
  let result: { data: Record<string, unknown> | null; error: unknown }
  try {
    result = await client.from(TABLE).select(COLUMNS).maybeSingle<Record<string, unknown>>()
  } catch (cause) {
    throw new PatientsStorageError(READ_ERROR, { cause })
  }
  if (result.error) throw new PatientsStorageError(READ_ERROR, { cause: result.error })
  if (result.data === null) return { enabled: false, defaults: null }
  return { enabled: result.data.enabled === true, defaults: result.data.defaults ?? null }
}

// 몸통은 칸 하나(enabled 또는 defaults)뿐이다(아래 두 함수만 부른다). 칸 권한도 이 둘뿐이다(20261201100000_revisit_settings.sql)
async function upsertOne(client: Client, body: Record<string, unknown>): Promise<void> {
  let result: { error: unknown }
  try {
    result = await client.from(TABLE).upsert(body, ON_CONFLICT)
  } catch (cause) {
    throw new PatientsStorageError(SAVE_ERROR, { cause })
  }
  if (result.error) throw new PatientsStorageError(SAVE_ERROR, { cause: result.error })
}

/** '리비짓 사용'만 내 병원 줄에 넣거나 고친다(처음 넣는 값은 건드리지 않는다) */
export async function saveRevisitEnabled(client: Client, enabled: boolean): Promise<void> {
  await upsertOne(client, { enabled })
}

/** '처음 넣는 값'만 내 병원 줄에 넣거나 고친다(리비짓 사용은 건드리지 않는다). 판 번호 v는 늘 1이다(넘어온 v는 덮는다) */
export async function saveRevisitDefaults(client: Client, defaults: Record<string, string>): Promise<void> {
  await upsertOne(client, { defaults: { ...defaults, v: DEFAULTS_VERSION } })
}
