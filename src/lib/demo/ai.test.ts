import { describe, expect, it } from 'vitest'
import { createAi } from './ai'
import { createStore, openKeeper } from './store'
import type { AiRequest, DemoPack } from './types'
import { makeWorld } from './world'

// 체험의 `/api/` 답(specs/demo design.md 3절 4번 · 5절). 진짜 서버 길로는 한 번도 가지 않는다
const world = makeWorld('2026-12-14')
const db = createStore({ world, tables: new Map(), rules: {}, keeper: openKeeper(null, world.today) })
const seen: AiRequest[] = []
const ai: NonNullable<DemoPack['ai']> = {
  '/api/ai/report': (req, _db, w) => {
    seen.push(req)
    return Response.json({ today: w.today })
  },
  '/api/ai/broken': () => {
    throw new Error('자료 실수')
  },
}
const app = createAi({ ai, db, world })
const ask = (method: string, path: string, body: unknown = null) =>
  app.answer({ method, url: new URL(`https://n-medi.vercel.app${path}`), headers: new Headers({ 'content-type': 'application/json' }), body })

describe('AC-14003.2 /api/ 답', () => {
  it('AC-14003.2: 주소가 맞는 묶음에게 방법 · 물음 글 · 푼 몸을 준다', async () => {
    const reply = await ask('POST', '/api/ai/report?month=2026-12', '{"month":"2026-12"}')
    expect(await reply.json()).toEqual({ today: '2026-12-14' })
    expect(seen[0]).toMatchObject({ path: '/api/ai/report', method: 'POST', body: { month: '2026-12' } })
    expect(seen[0].query.get('month')).toBe('2026-12')
    const form = new FormData()
    await ask('POST', '/api/ai/report', form)
    expect(seen[1].body).toBe(form)
    await ask('GET', '/api/ai/report')
    expect(seen[2].body).toBeNull()
  })

  it('AC-14003.2: 등록하지 않은 주소는 404, 깨진 몸은 400, 묶음의 실수는 500이다', async () => {
    expect((await ask('POST', '/api/ai/모름', '{}')).status).toBe(404)
    expect((await ask('POST', '/api/ai/report/more', '{}')).status).toBe(404)
    expect((await ask('POST', '/api/ai/report', '{깨짐')).status).toBe(400)
    expect((await ask('POST', '/api/ai/broken', '{}')).status).toBe(500)
  })
})
