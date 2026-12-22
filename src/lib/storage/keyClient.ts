import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { supabaseEnv } from '@/lib/supabase/env'

// 올리기 열쇠로만 말하는 저장소 클라이언트 (specs/quiet-upload design.md 4절, ADR-100). 조용한 쪽(/quiet)만 쓴다.
// 지금 있는 데스크 저장 코드(desk_* 함수와 설정 표 읽기)를 그대로 돌리려고, 부르는 이름만 열쇠 길로 바꾼다:
//   rpc('desk_x') → key_x · rpc('save_dash_days') → key_save_dash_days · rpc('key_helper_seen')은 그대로 (열쇠 p_key는 본문에만)
//   설정 표 다섯과 auto_upload_inj_group → key_upload_settings 한 번 읽기에서 답함
// 그 밖의 함수 · 표는 서버로 보내지 않고 거절한다. 이 브라우저의 로그인 세션은 읽지도 쓰지도 않는다(관리자가 로그인돼 있어도 섞이지 않는다)

type Reply = { data: unknown; error: { code: string } | null }
type Row = Record<string, unknown>
export type KeyFlags = {
  /** 예약 탭을 쓰는 병원인가(최근 60일이나 앞날의 예약 줄이 있음) */
  hasAppts: boolean
  /** 오늘 줄이 60분 안에 저장됐나 */
  todayFresh: boolean
  /** 오늘 줄이 8분 안에 저장됐나(오늘만 올리는 쪽이 비트를 또 읽지 않게, AC-18208.3) */
  todayNew: boolean
}
export type KeyClient = SupabaseClient & { flags(): Promise<KeyFlags> }

export const REFUSED: Reply = { data: null, error: { code: '42501' } }
const RENAMED: Record<string, string> = { save_dash_days: 'key_save_dash_days', key_helper_seen: 'key_helper_seen' }
// 표 이름 → 설정 묶음의 칸
export const SETTING_TABLES: Record<string, string> = {
  stats_rx_groups: 'rx_groups',
  sunap_settings: 'sunap',
  stats_rx_picks: 'picks',
  stats_doctor_lines: 'lines',
  stats_stay_codes: 'stay',
}

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)

/** 표 읽기 흉내: 차례는 서버가 이미 맞춰 준다. 읽기만 있고 넣기 · 고치기 · 지우기는 없다 */
export function readOnly(rows: () => Promise<Row[] | null>) {
  const answer = async (pick: (rows: Row[]) => unknown): Promise<Reply> => {
    const found = await rows()
    return found === null ? REFUSED : { data: pick(found), error: null }
  }
  const query = {
    select: () => query,
    order: () => query,
    range: (first: number, last: number) => answer((found) => found.slice(first, last + 1)),
    maybeSingle: () => answer((found) => found[0] ?? null),
    then: <A, B>(ok: (reply: Reply) => A, bad?: (reason: unknown) => B) => answer((found) => found).then(ok, bad),
  }
  return query
}

/** 이 브라우저의 로그인 세션을 읽지도 저장하지도 않는 클라이언트. 조용한 쪽은 이것으로만 서버와 말한다 */
export function plainClient(): SupabaseClient {
  const { url, anonKey } = supabaseEnv()
  return createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
}

export function keyClient(key: string): KeyClient {
  const base = plainClient()
  const send = (name: string, args?: Row) => base.rpc(name, { ...args, p_key: key })

  // 설정 묶음은 한 번만 읽는다. 거절 · 끊김 · 모양이 틀리면 null(그 읽기가 실패한다)
  let reading: Promise<Row | null> | undefined
  const settings = () =>
    (reading ??= Promise.resolve(send('key_upload_settings')).then(
      ({ data, error }) => (!error && isRow(data) && typeof data.has_appts === 'boolean' && typeof data.today_fresh === 'boolean' && typeof data.today_new === 'boolean' ? data : null),
      () => null,
    ))
  const rowsOf = async (column: string): Promise<Row[] | null> => {
    const found = await settings()
    if (found === null) return null
    const value = found[column]
    if (value === null) return []
    return Array.isArray(value) ? value.filter(isRow) : isRow(value) ? [value] : null
  }

  return {
    rpc(name: string, args?: Row) {
      if (name === 'auto_upload_inj_group') return settings().then((found) => (found === null ? REFUSED : { data: found.inj_group, error: null }))
      const to = RENAMED[name] ?? (name.startsWith('desk_') ? name.replace(/^desk_/, 'key_') : null)
      return to === null ? Promise.resolve(REFUSED) : send(to, args)
    },
    from: (table: string) => readOnly(() => (table in SETTING_TABLES ? rowsOf(SETTING_TABLES[table]!) : Promise.resolve(null))),
    async flags() {
      const found = await settings()
      if (found === null) throw new Error('올리기 설정을 읽지 못함')
      return { hasAppts: found.has_appts === true, todayFresh: found.today_fresh === true, todayNew: found.today_new === true }
    },
  } as unknown as KeyClient
}
