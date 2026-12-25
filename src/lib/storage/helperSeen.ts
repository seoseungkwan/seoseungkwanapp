import type { SupabaseClient } from '@supabase/supabase-js'
import { inTime } from '@/lib/autoUpload/helperSeen'
import { supabaseBrowser } from '@/lib/supabase/browser'

// 이 PC 도우미의 판을 병원 줄에 적기 (specs/helper-status REQ-18402 · 의사랑은 specs/uis-helper-status REQ-20502, ADR-101). 관리자 › 가입 승인의 '도우미' 칸이 읽는다.
// 보내는 것은 판 번호(와 비트 표시)뿐이고 때는 DB가 적는다. 누가 · 어느 병원에 적을 수 있나는 정의자 함수가 본다.
// 현황 표시 때문에 올리기가 멈추면 안 되므로 거절 · 끊김 · 늦은 답이어도 던지지 않는다(다음에 붙을 때 다시 적는다)

const quietly = async (send: () => PromiseLike<unknown>): Promise<void> => {
  try {
    await inTime(send())
  } catch {
    // 조용히 둔다
  }
}

/** 로그인한 원장 · 데스크. bitMark null = 비트 표시를 모름(그 병원에 묶인 표시가 있으면 DB가 적지 않는다) */
export function noteHelperSeen(version: string, bitMark: string | null): Promise<void> {
  return quietly(() => supabaseBrowser().rpc('note_helper_seen', { p_version: version, p_bit_mark: bitMark }))
}

/** 로그인 없는 조용한 쪽: 병원은 열쇠에서만 정해진다 */
export function noteQuietHelper(client: Pick<SupabaseClient, 'rpc'>, version: string): Promise<void> {
  return quietly(() => client.rpc('key_helper_seen', { p_version: version }))
}

/** 로그인 없는 의사랑 조용한 쪽(/uis-pull): 병원은 의사랑 열쇠에서만 정해진다 (REQ-20504) */
export function noteQuietUis(client: Pick<SupabaseClient, 'rpc'>, version: string): Promise<void> {
  return quietly(() => client.rpc('uis_key_helper_seen', { p_version: version }))
}

/** 웹앱을 며칠 켜 둔 PC가 '연결 없음'으로 보이지 않게 이만큼마다 다시 적는다 */
const UIS_AGAIN_MS = 3_600_000
/** 도우미가 짝을 확인해 주지 않으면 이만큼 뒤 다시 묻는다 */
const UIS_RETRY_MS = 60_000

/**
 * 의사랑 도우미와 이 병원 짝으로 이어져 있는 동안 그 판을 적는다: 바로 한 번, 그 뒤 한 시간마다. 돌려준 함수로 멈춘다.
 * hospitalId = 도우미와 짝지은 병원(지금 로그인한 병원과 다르면 DB가 거절한다), paired = 짝이 있어야 답하는 도우미 명령
 * (통로가 열린 채 [병원 연결 지우기]를 하면 이어짐은 그대로여서, 적기 앞마다 묻는다)
 */
export function keepUisNoted(version: string, hospitalId: string, paired: () => Promise<unknown>): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const note = async () => {
    const ok = await paired().then(
      () => true,
      () => false,
    )
    if (stopped) return
    timer = setTimeout(() => void note(), ok ? UIS_AGAIN_MS : UIS_RETRY_MS)
    if (ok) void quietly(() => supabaseBrowser().rpc('note_uis_helper_seen', { p_version: version, p_hospital_id: hospitalId }))
  }
  void note()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
