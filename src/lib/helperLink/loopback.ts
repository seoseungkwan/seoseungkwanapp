import type { DirectPermission } from '@/types/bridge'

// 크롬 '이 기기의 다른 앱과 서비스 접근'(로컬 네트워크 접근) 허용 상태 알아 오기 (spec helper-direct design.md 5.1, AC-10804.5·AC-10804.6).
// 환자 자료 구역 밖이다. navigator.permissions.query만 부른다 — 묻는 창을 띄우지 않는다(묻는 창은 통로가 창구를 열 때 크롬이 띄운다).
// 크롬 판마다 이름이 달라 'loopback-network' → 'local-network-access' 차례로 묻는다. 그 이름을 모르면(던지거나 거절) 다음 이름을 보고,
// 둘 다 모르면 'unknown'(그 이름이 없는 옛 크롬은 묻지 않고 열린다). Permissions API 자체가 없으면 null — 허용을 알 길이 없어 바로 잇기를 하지 않는다

const NAMES = ['loopback-network', 'local-network-access'] as const
const KNOWN: ReadonlySet<string> = new Set<DirectPermission>(['granted', 'prompt', 'denied'])

type PermissionsLike = { query(descriptor: { name: string }): Promise<{ state: string }> }

function permissions(): PermissionsLike | null {
  const found = (globalThis as { navigator?: { permissions?: Partial<PermissionsLike> } }).navigator?.permissions
  return found && typeof found.query === 'function' ? (found as PermissionsLike) : null
}

/** 허용 상태를 물을 길(Permissions API)이 있나. 묻지 않고 바로 안다 */
export function canAskLoopback(): boolean {
  return permissions() !== null
}

/** 그 이름의 허용 상태. 모르는 이름·모르는 답이면 null */
async function queryName(api: PermissionsLike, name: string): Promise<DirectPermission | null> {
  try {
    const { state } = await api.query({ name })
    return KNOWN.has(state) ? (state as DirectPermission) : null
  } catch {
    return null
  }
}

/** 이 사이트의 로컬 네트워크 접근 허용 상태. 묻는 창을 띄우지 않는다. Permissions API가 없으면 null */
export async function queryLoopback(): Promise<DirectPermission | null> {
  const api = permissions()
  if (api === null) return null
  for (const name of NAMES) {
    const state = await queryName(api, name)
    if (state !== null) return state
  }
  return 'unknown'
}
