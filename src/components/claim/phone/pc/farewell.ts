import type { PhoneKeys } from '@/lib/phoneLink/keys'
import { endPair, type PairDeps } from '@/lib/phoneLink/pair'

// 늘 연결을 켠 뒤 이 브라우저에 남은 청구 탭 짝 정리(specs/phone-always AC-19704.5 · AC-19706.2).
// 서버는 끝난 짝의 글을 주지 않는다. 그래서 도우미 짝은 켤 때 바로 지우고(폰이 시킬 수 있는 일이 없다), 서버 줄은 폰이 마지막 글(bye)을 읽을 때까지 잠깐 둔다.
// 새 폰 화면은 그 글을 읽으면 스스로 끊는다. 옛 화면은 다음 연락 뒤, 닫아 둔 폰은 10분 뒤 여기서 끊는다. 그 전에 청구 탭을 떠나면 다음에 열 때 이어서 한다

/** 닫아 둔 폰을 기다리는 끝: 켠 바로 뒤 폰을 들어 다시 연결할 만큼 */
export const FAREWELL_MS = 10 * 60_000
const LOOK_MS = 4000
/** 폰이 연락한 뒤 받은 글을 풀고 스스로 끊을 만큼 */
const READ_MS = 8000

export type FarewellDeps = {
  keys: PairDeps['keys'] & Pick<PhoneKeys, 'pcs'>
  server: PairDeps['server']
  /** 아직 이 화면인가 */
  alive(): boolean
  wait?(ms: number): Promise<void>
  now?: () => number
}

export async function endOldPairs({ keys, server, alive, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = Date.now }: FarewellDeps): Promise<void> {
  const from = now()
  async function end(link: string): Promise<void> {
    /** 처음 본 폰 연락 때와, 그 뒤 연락이 온 때 */
    let first: string | null | undefined
    let met: number | null = null
    while (alive()) {
      const row = await server.readLink(link).catch(() => undefined)
      if (!alive() || row === null) return // 관리자 보는 중에는 짝 줄이 안 보인다: 그대로 둔다
      if (row?.state === 'off') return keys.drop('pc', link)
      if (row) {
        if (first === undefined) first = row.phoneSeen
        else if (met === null && row.phoneSeen !== first) met = now()
        if (row.state !== 'on' || (met !== null && now() - met >= READ_MS) || now() - from >= FAREWELL_MS) return endPair({ keys, server }, 'pc', link)
      }
      await wait(LOOK_MS)
    }
  }
  await Promise.all((await keys.pcs()).map(({ link }) => end(link).catch(() => undefined)))
}
