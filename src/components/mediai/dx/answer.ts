import type { SamNeed } from '@/types/sam'
import { createSamClient, SamError, type SamClient } from '@/workers/samClient'
import { orderCode, tellDx } from './tell'

// 찾을 말 → SAM점검 '처방별 상병' 표 → 답 글(spec mediai-dx REQ-13604, design.md 2절 · 5절). 표는 점검 Worker 안에 있고 서버로 보내는 것이 없다.
// 부르는 쪽(useAsk)은 이 파일을 import()로만 부른다: 처음 물을 때까지 Worker와 표를 불러오지 않는다

/** Worker가 이만큼 멈춰 있으면 실패로 본다(useAsk의 STUCK_MS와 같다) */
const STUCK_MS = 30_000

export type DxBook = ReturnType<typeof createDxBook>

/** 화면 하나에 하나. createWorker는 시험에서 가짜 Worker를 넣는 자리다 */
export function createDxBook(createWorker?: () => Worker) {
  let client: SamClient | null = null
  /** 표의 모든 줄. 한 번 받으면 그대로 쓴다 */
  let all: Promise<SamNeed[]> | null = null
  let closed = false

  /** 실패하거나 멈추면 그 Worker를 닫는다(기다리던 물음도 함께 실패한다). 다음 물음이 새로 만든다 */
  async function needs(query: string): Promise<SamNeed[]> {
    const mine = (client ??= createSamClient(createWorker))
    const drop = () => {
      mine.close()
      if (client === mine) client = null
    }
    const timer = setTimeout(drop, STUCK_MS)
    try {
      return await mine.needs(query)
    } catch (error) {
      drop()
      throw error
    } finally {
      clearTimeout(timer)
    }
  }
  const allNeeds = () =>
    (all ??= needs('').catch((error: unknown) => {
      all = null
      throw error
    }))
  const stopIfClosed = () => {
    if (closed) throw new SamError('E-SAM-FAILED')
  }

  return {
    /** 답 글(없을 때의 글 · 고르기 글도 답이다). 표를 못 불러오거나 30초가 넘거나 그사이 닫으면 던진다 */
    async find(word: string): Promise<string> {
      stopIfClosed()
      const code = orderCode(word)
      const list = await (code === null ? allNeeds() : needs(code))
      stopIfClosed()
      return tellDx(word, list)
    },
    /** 화면을 떠날 때. 다시 쓸 수 없다 */
    close() {
      closed = true
      client?.close()
    },
  }
}
