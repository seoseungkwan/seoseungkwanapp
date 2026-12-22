import { supabaseBrowser } from '@/lib/supabase/browser'
import { AdminError } from './admin'

// 가입 승인 목록의 의원 숨기기 · 삭제(강제 탈퇴)를 부르는 층(spec clinic-remove design.md 2, ADR-085).
// 바꾸는 것은 정의자 함수뿐이다: 숨기기는 관리자, 삭제는 주 관리자만 되고 함수가 본다(supabase/clinicRemove.rls.test.ts가 증명).
// 실패는 AdminError 하나로 던지고 저절로 다시 부르지 않는다

/** 숨긴 의원 번호들. 실패 · 모양 틀림 → AdminError */
export async function listHidden(): Promise<ReadonlySet<string>> {
  const fail = '숨긴 의원 목록을 읽지 못했어요'
  let result: { data: unknown; error: unknown }
  try {
    result = await supabaseBrowser().rpc('admin_hidden_hospitals')
  } catch (cause) {
    throw new AdminError(fail, { cause })
  }
  if (result.error || !Array.isArray(result.data)) throw new AdminError(fail, { cause: result.error })
  const ids = new Set<string>()
  for (const row of result.data as unknown[]) {
    const id = typeof row === 'object' && row !== null ? (row as Record<string, unknown>).hospital_id : undefined
    if (typeof id !== 'string') throw new AdminError(fail)
    ids.add(id)
  }
  return ids
}

async function call(name: string, args: Record<string, unknown>, fail: string): Promise<void> {
  let error: unknown
  try {
    error = (await supabaseBrowser().rpc(name, args)).error
  } catch (cause) {
    throw new AdminError(fail, { cause })
  }
  if (error) throw new AdminError(fail, { cause: error })
}

/** 가입 승인 목록에서 숨기기(true) · 다시 보이기(false) */
export function setHidden(hospitalId: string, hidden: boolean): Promise<void> {
  return call('set_hospital_hidden', { p_hospital_id: hospitalId, p_hidden: hidden }, '의원을 숨기지 못했어요')
}

/** 원장 로그인 계정과 그 의원의 모든 줄을 지운다(되돌릴 수 없음). 이름은 DB가 다시 견준다 */
export function deleteHospital(hospitalId: string, name: string): Promise<void> {
  return call('admin_delete_hospital', { p_hospital_id: hospitalId, p_name: name }, '의원을 삭제하지 못했어요')
}

/** 파일 길이 '{의원 번호}/…'인 바구니(DB 정책 '삭제한 의원 파일 …'과 같은 여섯) */
export const HOSPITAL_FILE_BUCKETS = ['form-backgrounds', 'clinic-logos', 'staff-files', 'inventory-photos', 'location-photos', 'uis-books'] as const
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const LIST_MAX = 1000
const REMOVE_MAX = 100
const MAX_DEPTH = 4
const MAX_ROUNDS = 20

type Files = ReturnType<ReturnType<typeof supabaseBrowser>['storage']['from']>

/** 폴더 하나와 그 안쪽 폴더의 파일 길(폴더마다 1,000개까지 — 지우고 다시 읽는다). 폴더는 id가 null로 온다 */
async function filesUnder(files: Files, folder: string, depth: number): Promise<string[]> {
  const { data, error } = await files.list(folder, { limit: LIST_MAX })
  if (error || !data) throw new AdminError('파일 목록을 읽지 못했어요', { cause: error })
  const paths: string[] = []
  for (const item of data) {
    const path = `${folder}/${item.name}`
    if (item.id !== null) paths.push(path)
    else if (depth < MAX_DEPTH) paths.push(...(await filesUnder(files, path, depth + 1)))
  }
  return paths
}

async function emptyBucket(bucket: string, hospitalId: string): Promise<boolean> {
  try {
    const files = supabaseBrowser().storage.from(bucket)
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const paths = await filesUnder(files, hospitalId, 1)
      if (paths.length === 0) return true
      for (let at = 0; at < paths.length; at += REMOVE_MAX) {
        const { data, error } = await files.remove(paths.slice(at, at + REMOVE_MAX))
        // 권한이 없으면 오류 없이 빈 답이 온다 → 되풀이하지 않고 멈춘다
        if (error || !data || data.length === 0) return false
      }
    }
  } catch {
    return false
  }
  return false
}

/** 삭제한 의원의 파일을 다섯 바구니에서 지운다. 하나라도 남으면 거짓(던지지 않는다) */
export async function removeHospitalFiles(hospitalId: string): Promise<boolean> {
  if (!UUID.test(hospitalId)) return false
  let all = true
  for (const bucket of HOSPITAL_FILE_BUCKETS) all = (await emptyBucket(bucket, hospitalId)) && all
  return all
}
