import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { StorageError } from './stats'

// 저장할 주사 묶음 읽기·고르기(브라우저 → Supabase, spec inj-group REQ-8302 AC-8302.1·AC-8302.2).
// 서버로 가는 값은 병원 id와 묶음 id(stats_rx_groups.id) 하나뿐이다. 읽을 병원(보는 의원 → 내 병원 → 데스크 병원)과
// 관리자 확인·인자 검사는 정의자 함수가 한다(supabase/autoUploadInjGroup.rls.test.ts가 증명).
// 실패는 StorageError 하나로 던지고 서버 답은 옮기지 않는다(cause도 없다)

type Client = Pick<SupabaseClient, 'rpc'>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// 어디서 실패하든(클라이언트 만들기·보내기·답 모양) 번호 하나로 바꾼다. 원래 오류는 버린다
async function attempt<T>(code: 'E-STATS-READ-FAILED' | 'E-INJ-GROUP-SAVE-FAILED', work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new StorageError(code)
  }
}

/** rpc('auto_upload_inj_group'): 읽을 병원(보는 의원 → 내 병원 → 데스크 병원)의 고른 묶음 id(소문자 uuid) 또는 null. 실패 StorageError('E-STATS-READ-FAILED') */
export async function readInjGroupChoice(deps?: { client?: Client }): Promise<string | null> {
  return attempt('E-STATS-READ-FAILED', async () => {
    const client = deps?.client ?? supabaseBrowser()
    const { data, error } = await client.rpc('auto_upload_inj_group')
    if (error) throw error
    if (data === null) return null
    // 답은 믿지 않는다: uuid 모양 글이 아니면 실패
    if (typeof data !== 'string' || !UUID.test(data)) throw new Error('묶음 id 모양이 아님')
    return data.toLowerCase()
  })
}

/** rpc('set_auto_upload_inj_group', { p_hospital_id, p_group_id }) — 관리자만. 실패 StorageError('E-INJ-GROUP-SAVE-FAILED') */
export async function saveInjGroupChoice(hospitalId: string, groupId: string | null, deps?: { client?: Client }): Promise<void> {
  return attempt('E-INJ-GROUP-SAVE-FAILED', async () => {
    const client = deps?.client ?? supabaseBrowser()
    // 답은 보지 않는다(void 함수)
    const { error } = await client.rpc('set_auto_upload_inj_group', { p_hospital_id: hospitalId, p_group_id: groupId })
    if (error) throw error
  })
}
