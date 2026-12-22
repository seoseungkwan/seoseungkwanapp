// 화면이 쓰는 의사랑 도우미 통로 입구(spec uis-helper design.md 4절) [환자 자료 구역]. 화면은 병원 번호와 허용 상태만 넘긴다.
// 병원 번호는 도우미에 그대로 가지 않는다: SHA-256(`uis-pair|{병원 번호}`) 16진 글자만 간다(AC-18102.1)
import { connectUis } from './uisClient'

export type { UisDoor, UisDoorState, UisWorkerLike } from './uisClient'
export type { UisCallCommand } from './uisProtocol'

/** 병원 짝 값 */
export async function uisPairOf(hospitalId: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`uis-pair|${hospitalId}`))
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}

export const openUisDoor = connectUis
