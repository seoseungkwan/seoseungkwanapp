// 사이트가 새 판이 됐나(specs/phone-always AC-19702.5). 배포하면 묶음 파일 이름이 바뀐다: 제 주소를 다시 읽어 그 이름만 견준다.
// 이어 주는 쪽은 사람이 새로고침하지 않으므로 스스로 안다. 5분마다 보고, 하던 일이 없을 때 다시 연다(10분 안)

export const BUILD_CHECK_MS = 5 * 60_000

/** 묶음 파일 이름 모음(차례 · 겹침 · 물음표 뒤는 보지 않음). 하나도 없으면(오류 화면 등) null */
export function buildNames(html: string): string | null {
  const names = new Set(Array.from(html.matchAll(/\/_next\/static\/[^"'\s\\?<>]+/g), ([name]) => name))
  return names.size === 0 ? null : [...names].sort().join('\n')
}

/** 지금 사이트의 이 주소 글. 로그인 화면 등 다른 곳으로 보내졌거나 못 읽었으면 null */
export async function readOwnPage(): Promise<string | null> {
  const response = await fetch('/phone-host', { cache: 'no-store' })
  return response.ok && !response.redirected ? await response.text() : null
}

/** 처음 읽은 이름과 달라지면 새 판이다 */
export function createBuildWatch(read: () => Promise<string | null> = readOwnPage) {
  let first: string | null = null
  let changed = false
  let timer: ReturnType<typeof setInterval> | null = null
  async function look() {
    const names = buildNames((await read().catch(() => null)) ?? '')
    if (names === null) return
    first ??= names
    changed = names !== first
  }
  return {
    start() {
      if (timer !== null) return
      timer = setInterval(() => void look(), BUILD_CHECK_MS)
      void look()
    },
    stop() {
      if (timer !== null) clearInterval(timer)
      timer = null
    },
    changed: () => changed,
  }
}
export type BuildWatch = ReturnType<typeof createBuildWatch>
