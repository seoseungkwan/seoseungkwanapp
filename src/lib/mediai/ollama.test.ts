import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ollama, OLLAMA_URL } from './ollama'

// 이 컴퓨터의 로컬 AI 부르기 (spec mediai design.md 5절, ADR-079). 진짜 Ollama 없이 가짜 fetch로 본다

type Call = { url: string; init: RequestInit; body: Record<string, unknown> }
type Answer = { status?: number; json?: unknown } | Error | 'hang'
const TAGS = { models: [{ name: 'qwen3.5:4b' }, { name: 'bge-m3:latest' }] }
const LOADED = { models: [{ name: 'qwen3.5:4b' }] }

function fake(route: (path: string) => Answer) {
  const calls: Call[] = []
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    calls.push({ url, init, body: typeof init.body === 'string' ? JSON.parse(init.body) : {} })
    const got = route(url.slice(OLLAMA_URL.length))
    if (got instanceof Error) throw got
    if (got === 'hang')
      return new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
    return new Response(JSON.stringify(got.json ?? {}), { status: got.status ?? 200 })
  }) as typeof fetch
  return { calls, ai: ollama(fetcher), paths: () => calls.map((c) => c.url.slice(OLLAMA_URL.length)) }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('AC-13003.2 이 컴퓨터의 AI만 부른다', () => {
  it('AC-13003.2: 답하기는 127.0.0.1:11434에 정해 둔 모델과 값으로 묻고 글만 돌려준다', async () => {
    const { ai, calls } = fake(() => ({ json: { message: { role: 'assistant', content: '{"found":true,"answer":"네"}' }, done_reason: 'stop' } }))
    const messages = [{ role: 'user' as const, content: '주차 돼요?' }]
    expect(await ai.chat(messages)).toBe('{"found":true,"answer":"네"}')
    expect(OLLAMA_URL).toBe('http://127.0.0.1:11434')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('http://127.0.0.1:11434/api/chat')
    expect(calls[0].init.credentials).toBe('omit')
    expect(calls[0].body).toMatchObject({
      model: 'qwen3.5:4b',
      think: false,
      stream: false,
      keep_alive: '24h',
      options: { temperature: 0, num_ctx: 4096, num_predict: 300 },
      messages,
    })
    expect(calls[0].body.format).toMatchObject({ type: 'object', required: ['line', 'found', 'answer'] })
  })

  it('AC-13003.3: 되물을 때는 맞다 · 아니다만 쓰는 모양으로 묶는다', async () => {
    const { ai, calls } = fake(() => ({ json: { message: { content: '{"same":true}' } } }))
    expect(await ai.chat([{ role: 'user', content: '맞나요' }], 'same')).toBe('{"same":true}')
    expect(calls[0].body.format).toEqual({ type: 'object', properties: { same: { type: 'boolean' } }, required: ['same'] })
  })

  it('AC-13003.7: 항목 이름을 뽑을 때는 이름 목록만 쓰는 모양으로 묶는다', async () => {
    const { ai, calls } = fake(() => ({ json: { message: { content: '{"asked":"독감 주사","picks":[1]}' } } }))
    expect(await ai.chat([{ role: 'user', content: '골라라' }], 'choice')).toBe('{"asked":"독감 주사","picks":[1]}')
    expect(calls[0].body.format).toEqual({ type: 'object', properties: { asked: { type: 'string', maxLength: 40 }, picks: { type: 'array', items: { type: 'integer' }, maxItems: 5 } }, required: ['asked', 'picks'] })
  })

  it('AC-13003.2: 찾기 값은 bge-m3로 만들고 개수와 모양이 맞을 때만 준다', async () => {
    const ok = fake(() => ({ json: { embeddings: [[0.1, 0.2], [0.3, 0.4]] } }))
    expect(await ok.ai.embed(['가', '나'])).toEqual([[0.1, 0.2], [0.3, 0.4]])
    expect(ok.calls[0].url).toBe('http://127.0.0.1:11434/api/embed')
    expect(ok.calls[0].body).toMatchObject({ model: 'bge-m3', input: ['가', '나'], keep_alive: '24h' })
    for (const json of [{ embeddings: [[0.1]] }, { embeddings: [[0.1], ['x']] }, { embeddings: [[0.1], []] }, {}])
      await expect(fake(() => ({ json })).ai.embed(['가', '나'])).rejects.toThrow()
  })

  it('AC-13003.2: 실패하면 던지고, 오류 글에 질문·메뉴얼 글을 담지 않는다', async () => {
    const secret = '지어낸 질문 글'
    for (const answer of [{ status: 500, json: { error: secret } }, new TypeError(secret), { json: { message: {} } }] as Answer[]) {
      const error = await fake(() => answer)
        .ai.chat([{ role: 'user', content: secret }])
        .then(() => null, (e: unknown) => e)
      expect(error).toBeInstanceOf(Error)
      expect(`${(error as Error).message} ${(error as Error).stack} ${String((error as Error).cause)}`).not.toContain(secret)
    }
  })
})

describe('AC-13004.4 ready: 켜져 있고 모델이 있는지', () => {
  it('AC-13004.4: 답 모델이 이미 올라와 있으면 바로 켜짐이다(다시 올리지 않음)', async () => {
    const { ai, paths } = fake((path) => ({ json: path === '/api/ps' ? LOADED : TAGS }))
    expect(await ai.ready()).toBe(true)
    expect(paths()).not.toContain('/api/generate')
  })

  it('AC-13004.4: 모델이 받아져 있는데 안 올라와 있으면 미리 올리고 켜짐이다', async () => {
    const { ai, calls } = fake((path) => ({ json: path === '/api/ps' ? { models: [] } : path === '/api/tags' ? TAGS : { done: true } }))
    expect(await ai.ready()).toBe(true)
    const load = calls.find((c) => c.url.endsWith('/api/generate'))
    expect(load?.body).toMatchObject({ model: 'qwen3.5:4b', keep_alive: '24h', options: { num_ctx: 4096 } })
    expect(load?.body.prompt).toBeUndefined()
  })

  it('AC-13004.4: 꺼져 있음·오류 답·모델 하나가 없음은 꺼짐이고 던지지 않는다', async () => {
    expect(await fake(() => new TypeError('refused')).ai.ready()).toBe(false)
    expect(await fake(() => ({ status: 403 })).ai.ready()).toBe(false)
    for (const name of ['qwen3.5:4b', 'bge-m3:latest']) {
      const { ai, paths } = fake((path) => ({ json: path === '/api/ps' ? { models: [] } : { models: [{ name }] } }))
      expect(await ai.ready()).toBe(false)
      expect(paths()).not.toContain('/api/generate')
    }
  })
})

describe('AC-13004.4 기다리는 한도', () => {
  const settled = async (work: Promise<unknown>) => {
    let state = 'waiting'
    work.then(() => (state = 'done'), () => (state = 'failed'))
    return { now: () => state }
  }

  it('AC-13004.4: 켜졌는지 묻기는 5초 안에 답이 없으면 꺼짐이다', async () => {
    const { ai } = fake(() => 'hang')
    const work = ai.ready()
    const state = await settled(work)
    await vi.advanceTimersByTimeAsync(4900)
    expect(state.now()).toBe('waiting')
    await vi.advanceTimersByTimeAsync(200)
    expect(await work).toBe(false)
  })

  it('AC-13004.4: 모델이 처음 올라가는 30초는 기다려 주고, 2분이 지나면 멈춘다', async () => {
    const { ai } = fake((path) => (path === '/api/generate' ? 'hang' : { json: path === '/api/ps' ? { models: [] } : TAGS }))
    const work = ai.ready()
    const state = await settled(work)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(state.now()).toBe('waiting')
    await vi.advanceTimersByTimeAsync(61_000)
    expect(await work).toBe(false)
  })

  it('AC-13004.4: 답하기와 찾기 값은 2분이 지나면 멈추고 실패다', async () => {
    const { ai } = fake(() => 'hang')
    for (const start of [() => ai.chat([{ role: 'user', content: '물음' }]), () => ai.embed(['가'])]) {
      const state = await settled(start())
      await vi.advanceTimersByTimeAsync(90_000)
      expect(state.now()).toBe('waiting')
      await vi.advanceTimersByTimeAsync(31_000)
      expect(state.now()).toBe('failed')
    }
    expect(vi.getTimerCount()).toBe(0)
  })
})
