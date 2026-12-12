import type { SupabaseClient } from '@supabase/supabase-js'
import type { BitErpSettings, UisErpSettings } from '@/types/erp'
import type { ErrorCode } from '@/types/errors'

// ERP 마감 코드 설정 읽기·저장(브라우저 → Supabase RLS, ADR-004. specs/erp-tab design.md 3절, AC-11403.5).
// 표 erp_settings는 병원마다 한 줄: bit = 비트 설정, uis = 의사랑 설정(처방 코드·줄 이름·예약 메모 번호뿐, 환자 값 없음).
// 내 병원 줄만 보이고 hospital_id·updated_at은 DB 기본값·트리거가 채운다. 여기서는 병원 id를 거르지도 보내지도 않는다.
// 두 칸을 따로 저장한다: 몸통에 든 칸만 바뀌어 비트 설정과 의사랑 설정이 서로를 덮지 않는다
// (postgrest upsert는 몸통에 있는 칸만 고치고, 줄이 없으면 나머지 칸은 빈 칸이다).
// 안쪽 모양 검사는 lib/erp/settings.ts(readBitSettings·readUisSettings) 한 곳이고, 여기서는 받은 대로 옮긴다.
// 실패는 ErpStorageError(번호만)다. DB가 준 원래 글은 cause에만 둔다(화면에 보이지 않는다)

/** 싣는 것은 오류 번호뿐이다. DB가 준 원래 글은 cause에만 둔다(화면에 보이지 않는다) */
export class ErpStorageError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, options?: ErrorOptions) {
    super(code, options)
    this.name = 'ErpStorageError'
    this.code = code
  }
}

type Client = Pick<SupabaseClient, 'from'>

/** 칸이 null이면 그 설정을 저장한 적이 없다('처음 한 번' 상태) */
export type ErpSettingsRow = { bit: unknown; uis: unknown }

const TABLE = 'erp_settings'
const COLUMNS = 'bit, uis'
const ON_CONFLICT = { onConflict: 'hospital_id' } as const
const READ_ERROR = 'E-ERP-SETTINGS-READ'
const SAVE_ERROR = 'E-ERP-SETTINGS-SAVE'

/** 읽기 실패를 빈 설정으로 바꾸지 않는다(화면이 '처음 한 번'과 오류 카드를 나눠 보인다) */
export async function loadErpSettings(client: Client): Promise<ErpSettingsRow> {
  let result: { data: Record<string, unknown> | null; error: unknown }
  try {
    result = await client.from(TABLE).select(COLUMNS).maybeSingle<Record<string, unknown>>()
  } catch (cause) {
    throw new ErpStorageError(READ_ERROR, { cause })
  }
  if (result.error) throw new ErpStorageError(READ_ERROR, { cause: result.error })
  return { bit: result.data?.bit ?? null, uis: result.data?.uis ?? null }
}

// 몸통은 칸 하나(bit 또는 uis)뿐이다(아래 두 함수만 부른다). 칸 권한도 이 둘뿐이다(20261212110000_erp_settings.sql)
async function upsertOne(client: Client, body: { bit?: BitErpSettings; uis?: UisErpSettings }): Promise<void> {
  let result: { error: unknown }
  try {
    result = await client.from(TABLE).upsert(body, ON_CONFLICT)
  } catch (cause) {
    throw new ErpStorageError(SAVE_ERROR, { cause })
  }
  if (result.error) throw new ErpStorageError(SAVE_ERROR, { cause: result.error })
}

/** 비트 설정만 내 병원 줄에 넣거나 고친다(의사랑 설정은 건드리지 않는다) */
export async function saveBitErpSettings(client: Client, settings: BitErpSettings): Promise<void> {
  await upsertOne(client, { bit: settings })
}

/** 의사랑 설정만 내 병원 줄에 넣거나 고친다(비트 설정은 건드리지 않는다) */
export async function saveUisErpSettings(client: Client, settings: UisErpSettings): Promise<void> {
  await upsertOne(client, { uis: settings })
}
