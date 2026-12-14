import { BadQuery, readJson, reply, type Ask } from './restQuery'
import type { DemoDb, DemoPack, DemoWorld } from './types'

// 체험의 `/api/` 답(specs/demo design.md 3절 4번). 주소가 정확히 맞는 묶음의 함수가 답하고, 진짜 서버 길(AI)로는 한 번도 가지 않는다
export function createAi({ ai, db, world }: { ai: NonNullable<DemoPack['ai']>; db: DemoDb; world: DemoWorld }) {
  return {
    async answer({ method, url, body }: Ask): Promise<Response> {
      const path = url.pathname
      if (!Object.hasOwn(ai, path)) return reply(404, { error: 'demo: 등록하지 않은 주소' })
      try {
        // 올린 파일 묶음은 그대로, 그 밖은 JSON으로 풀어 준다
        const given = body instanceof FormData ? body : ((await readJson(body)) ?? null)
        return await ai[path]({ path, method, query: url.searchParams, body: given }, db, world)
      } catch (error) {
        return reply(error instanceof BadQuery ? 400 : 500, { error: String(error) })
      }
    },
  }
}
