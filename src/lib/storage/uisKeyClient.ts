import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { supabaseEnv } from '@/lib/supabase/env'
import { readOnly, REFUSED, SETTING_TABLES } from './keyClient'

// 의사랑 올리기 열쇠로만 말하는 저장소 클라이언트 (specs/uis-helper design.md 8-1절, ADR-100). 조용한 쪽(/uis-pull)만 쓴다.
// 로그인한 웹앱의 저장 코드(saveUisPlan · saveSnapshots)를 그대로 돌리려고 부르는 이름만 열쇠 길로 바꾼다:
//   stats_days · uis_periods · stats_snapshots upsert, stats_coverage insert, save_revenue_range(처방 줄 없음) → uis_key_save(묶음, 줄들)
//   설정 표 다섯 · 병원 짝 값 · 재고 처방 코드 · 정기 주사 코드 → uis_key_settings 한 번 읽기에서 답함 · rpc('uis_key_helper_seen')은 그대로(판 번호만)
// 그 밖의 함수 · 표는 서버로 보내지 않고 거절한다. 이 브라우저의 로그인 세션은 읽지도 쓰지도 않는다

type Row = Record<string, unknown>
type Settings = { pair: string; stockCodes: string[]; /** null = 정기 주사 설정을 저장한 적이 없음(기본 주사를 쓴다) */ injectionCodes: string[] | null }
export type UisKeyClient = SupabaseClient & {
  /** 병원 짝 값과 재고 물품에 이은 처방 코드 · 정기 주사 설정의 코드. 거절 · 끊김 · 다른 모양이면 던진다 */
  settings(): Promise<Settings>
}

const PAIR = /^[0-9a-f]{64}$/
/** 표 이름 → uis_key_save의 묶음 */
const UPSERTS: Record<string, string> = { stats_days: 'days', uis_periods: 'periods', stats_snapshots: 'snapshots' }

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const isCodes = (value: unknown): value is string[] => Array.isArray(value) && value.every((code) => typeof code === 'string')
const isSettings = (value: unknown): value is Row & { pair: string; stock_codes: string[]; injection_codes: string[] | null } =>
  isRow(value) && typeof value.pair === 'string' && PAIR.test(value.pair) && isCodes(value.stock_codes) && (value.injection_codes === null || isCodes(value.injection_codes))

export function uisKeyClient(key: string): UisKeyClient {
  const { url, anonKey } = supabaseEnv()
  const base = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const save = (part: string, rows: unknown) => base.rpc('uis_key_save', { p_key: key, p_part: part, p_rows: rows })

  let reading: ReturnType<typeof read> | undefined
  const read = () =>
    Promise.resolve(base.rpc('uis_key_settings', { p_key: key })).then(
      ({ data, error }) => (!error && isSettings(data) ? data : null),
      () => null,
    )
  const settings = () => (reading ??= read())
  const rowsOf = async (column: string): Promise<Row[] | null> => {
    const found = await settings()
    if (found === null) return null
    const value = found[column]
    if (value === null) return []
    return Array.isArray(value) ? value.filter(isRow) : isRow(value) ? [value] : null
  }

  return {
    from(table: string) {
      if (Object.hasOwn(UPSERTS, table)) return { ...readOnly(() => Promise.resolve(null)), upsert: (rows: unknown) => save(UPSERTS[table]!, rows) }
      if (table === 'stats_coverage') return { ...readOnly(() => Promise.resolve(null)), insert: (row: unknown) => save('cover', [row]) }
      return readOnly(() => (Object.hasOwn(SETTING_TABLES, table) ? rowsOf(SETTING_TABLES[table]!) : Promise.resolve(null)))
    },
    rpc(name: string, args?: Row) {
      if (name === 'uis_key_helper_seen') return base.rpc(name, { p_key: key, p_version: args?.p_version })
      return name === 'save_revenue_range' && args?.p_day_codes === null ? save('revenue', args.p_days) : Promise.resolve(REFUSED)
    },
    async settings() {
      const found = await settings()
      if (found === null) throw new Error('올리기 설정을 읽지 못함')
      return { pair: found.pair, stockCodes: found.stock_codes, injectionCodes: found.injection_codes }
    },
  } as unknown as UisKeyClient
}
