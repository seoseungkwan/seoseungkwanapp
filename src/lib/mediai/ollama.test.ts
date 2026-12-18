import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_RUNTIME, type RuntimeConfig } from './config'
import { ollama, OLLAMA_URL } from './ollama'

// 이 컴퓨터의 로컬 AI 부르기 (spec mediai design.md 5절, ADR-079). 진짜 Ollama 없이 가짜 fetch로 본다

type Call = { url: string; init: RequestInit; body: Record<string, unknown> }
type Answer = { status?: number; json?: unknown } | Error | 'hang'
const CHAT_DIGEST = 'a'.repeat(64)
const FIND_DIGEST = 'b'.repeat(64)
const CHAT_INFO = { model_info: { 'general.architecture': 'qwen35' }, capabilities: ['completion', 'thinking'], thinking: { values: [false, true], default: true } }
const FIND_INFO = { model_info: { 'general.architecture': 'bert' }, capabilities: ['embedding'] }
const tags = (name = DEFAULT_RUNTIME.model) => ({ models: [{ name, model: name, digest: CHAT_DIGEST }, { name: 'bge-m3:latest', model: 'bge-m3:latest', digest: FIND_DIGEST }] })
const loaded = (name = DEFAULT_RUNTIME.model, context: unknown = 4096, digest = CHAT_DIGEST) => ({ models: [{ name, model: name, digest, context_length: context }] })
const complete = (content = '{"line":"주차 가능","found":true,"answer":"네"}') => ({ message: { role: 'assistant', content }, done: true, done_reason: 'stop' })

/** 예열이 끝난 뒤 /ps가 실제로 알려 주는 값은 요청 옵션과 따로 둔다. */
function warming(before: unknown, after: unknown) {
  let warmed = false
  return (path: string): Answer | undefined => {
    if (path === '/api/generate') warmed = true
    return path === '/api/ps' ? { json: warmed ? after : before } : undefined
  }
}

function fake(route: (path: string, body: Record<string, unknown>) => Answer | undefined = () => undefined, config: RuntimeConfig | null = DEFAULT_RUNTIME) {
  const calls: Call[] = []
  const name = config?.model ?? DEFAULT_RUNTIME.model
  const fetcher = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const body: Record<string, unknown> = typeof init.body === 'string' ? JSON.parse(init.body) : {}
    calls.push({ url, init, body })
    const path = url.slice(OLLAMA_URL.length)
    const normal = path === '/api/tags' ? tags(name) : path === '/api/show' ? (body.model === 'bge-m3' ? FIND_INFO : CHAT_INFO) : path === '/api/ps' ? loaded(name) : path === '/api/generate' ? { done: true, done_reason: 'load' } : path === '/api/chat' ? complete() : { embeddings: [[0.1, 0.2]] }
    const got = route(path, body) ?? { json: normal }
    if (got instanceof Error) throw got
    if (got === 'hang')
      return new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
    return new Response(JSON.stringify(got.json ?? {}), { status: got.status ?? 200 })
  }) as typeof fetch
  return { calls, ai: ollama(fetcher, config), paths: () => calls.map((c) => c.url.slice(OLLAMA_URL.length)), payloads: () => calls.filter((c) => /\/api\/(chat|embed|generate)$/.test(c.url)) }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('AC-13003.2 이 컴퓨터의 AI만 부른다', () => {
  it('AC-13003.2: 답하기는 127.0.0.1:11434에 정해 둔 모델과 값으로 묻고 글만 돌려준다', async () => {
    const { ai, calls, payloads } = fake()
    const messages = [{ role: 'user' as const, content: '주차 돼요?' }]
    expect(await ai.chat(messages)).toBe(complete().message.content)
    expect(OLLAMA_URL).toBe('http://127.0.0.1:11434')
    expect(payloads()).toHaveLength(1)
    const chat = payloads()[0]
    expect(chat.url).toBe('http://127.0.0.1:11434/api/chat')
    for (const call of calls) {
      expect(call.url.startsWith(`${OLLAMA_URL}/api/`)).toBe(true)
      expect(call.init.credentials).toBe('omit')
      expect(call.init.redirect).toBe('error')
    }
    expect(chat.body).toMatchObject({ model: 'qwen3.5:4b', think: false, stream: false, truncate: false, shift: false, keep_alive: '24h', options: { temperature: 0, num_ctx: 4096, num_predict: 300 }, messages })
    expect(chat.body.format).toMatchObject({ type: 'object', required: ['line', 'found', 'answer'] })
  })

  it('AC-13003.3: 되물을 때는 맞다 · 아니다만 쓰는 모양으로 묶는다', async () => {
    const { ai, payloads } = fake((path) => path === '/api/chat' ? { json: complete('{"same":true}') } : undefined)
    expect(await ai.chat([{ role: 'user', content: '맞나요' }], 'same')).toBe('{"same":true}')
    expect(payloads()[0].body.format).toEqual({ type: 'object', properties: { same: { type: 'boolean' } }, required: ['same'] })
  })

  it('AC-13003.7: 항목 이름을 뽑을 때는 이름 목록만 쓰는 모양으로 묶는다', async () => {
    const { ai, payloads } = fake((path) => path === '/api/chat' ? { json: complete('{"asked":"독감 주사","picks":[1]}') } : undefined)
    expect(await ai.chat([{ role: 'user', content: '골라라' }], 'choice')).toBe('{"asked":"독감 주사","picks":[1]}')
    expect(payloads()[0].body.format).toEqual({ type: 'object', properties: { asked: { type: 'string', maxLength: 40 }, picks: { type: 'array', items: { type: 'integer' }, maxItems: 5 } }, required: ['asked', 'picks'] })
  })

  it('AC-13904.2: 알아듣기는 다섯 길 가운데 하나 · 바꾼 질문 · 모자란 것만 쓰는 모양으로 묶는다', async () => {
    const content = '{"tool":"manual","question":"소견서 얼마","missing":null}'
    const { ai, payloads } = fake((path) => path === '/api/chat' ? { json: complete(content) } : undefined)
    expect(await ai.chat([{ role: 'user', content: '소견서는?' }], 'understand')).toBe(content)
    expect(payloads()[0].body.format).toEqual({
      type: 'object',
      properties: {
        tool: { type: 'string', enum: ['manual', 'numbers', 'calc', 'ask', 'other'] },
        question: { type: 'string' },
        missing: { enum: ['when', 'which-hospital', 'what', null] },
      },
      required: ['tool', 'question', 'missing'],
    })
  })

  it('AC-13905.2: 계산 나눔은 근거 문장과 같은 금액끼리 묶은 개수 · 금액(원)만 쓰는 모양으로 묶는다', async () => {
    const content = '{"line":"진단서는 2만 원이다.","parts":[{"count":1,"amount":20000}]}'
    const { ai, payloads } = fake((path) => path === '/api/chat' ? { json: complete(content) } : undefined)
    expect(await ai.chat([{ role: 'user', content: '나눠라' }], 'parts')).toBe(content)
    expect(payloads()[0].body.format).toEqual({
      type: 'object',
      properties: {
        line: { type: 'string', maxLength: 400 },
        parts: { type: 'array', items: { type: 'object', properties: { count: { type: 'integer' }, amount: { type: 'integer' } }, required: ['count', 'amount'] }, maxItems: 5 },
      },
      required: ['line', 'parts'],
    })
  })

  it('AC-13905.3: 따로 묻는 낱개 목록은 하나씩의 금액(원) 목록만 쓰는 모양으로 묶는다', async () => {
    const content = '{"units":[20000,1000,1000]}'
    const { ai, payloads } = fake((path) => path === '/api/chat' ? { json: complete(content) } : undefined)
    expect(await ai.chat([{ role: 'user', content: '적어라' }], 'units')).toBe(content)
    expect(payloads()[0].body.format).toEqual({ type: 'object', properties: { units: { type: 'array', items: { type: 'integer' }, maxItems: 30 } }, required: ['units'] })
  })

  it('AC-13003.2: 찾기 값은 bge-m3로 만들고 개수와 모양이 맞을 때만 준다', async () => {
    const ok = fake((path) => path === '/api/embed' ? { json: { embeddings: [[0.1, 0.2], [0.3, 0.4]] } } : undefined)
    expect(await ok.ai.embed(['가', '나'])).toEqual([[0.1, 0.2], [0.3, 0.4]])
    expect(ok.payloads()[0].url).toBe('http://127.0.0.1:11434/api/embed')
    expect(ok.payloads()[0].body).toMatchObject({ model: 'bge-m3', input: ['가', '나'], truncate: false, keep_alive: '24h' })
    for (const json of [{ embeddings: [[0.1]] }, { embeddings: [[0.1], ['x']] }, { embeddings: [[0.1], []] }, {}])
      await expect(fake((path) => path === '/api/embed' ? { json } : undefined).ai.embed(['가', '나'])).rejects.toThrow()
  })

  it('AC-13003.2: 실패하면 던지고, 오류 글에 질문·메뉴얼 글을 담지 않는다', async () => {
    const secret = '지어낸 질문 글'
    for (const answer of [{ status: 500, json: { error: secret } }, new TypeError(secret), { json: { message: {} } }] as Answer[]) {
      const error = await fake((path) => path === '/api/chat' ? answer : undefined)
        .ai.chat([{ role: 'user', content: secret }])
        .then(() => null, (e: unknown) => e)
      expect(error).toBeInstanceOf(Error)
      expect(`${(error as Error).message} ${(error as Error).stack} ${String((error as Error).cause)}`).not.toContain(secret)
    }
  })
})

describe('AC-13004.10 고른 모델과 답 품질', () => {
  it.each(['standard', 'quality'] as const)('AC-13004.10: %s 설정을 답하기와 미리 올리기에 똑같이 쓰고 찾기는 고정한다', async (profile) => {
    const config = { model: 'qwen3.5:9b', profile }
    const { ai, payloads } = fake(warming({ models: [] }, loaded(config.model, profile === 'quality' ? 8192 : 4096)), config)
    expect(await ai.ready()).toBe(true)
    await ai.chat([{ role: 'user', content: '물음' }])
    await ai.embed(['메뉴얼'])
    const options = { temperature: 0, num_ctx: profile === 'quality' ? 8192 : 4096, num_predict: profile === 'quality' ? 768 : 300 }
    expect(payloads().map(({ body }) => body.model)).toEqual([config.model, config.model, 'bge-m3'])
    for (const call of payloads().slice(0, 2)) expect(call.body.options).toEqual(options)
  })

  it.each([null, { model: 'qwen3.5:cloud', profile: 'standard' }, { model: 'qwen3.5:4b', profile: 'unknown' }, { model: '../other', profile: 'quality' }])('AC-13004.10: 잘못된 설정은 준비·답·찾기 모두 통신하지 않는다 — %j', async (config) => {
    const { ai, calls } = fake(undefined, config as RuntimeConfig | null)
    expect(await ai.ready()).toBe(false)
    await expect(ai.chat([{ role: 'user', content: '물음' }])).rejects.toThrow()
    await expect(ai.embed(['메뉴얼'])).rejects.toThrow()
    expect(calls).toEqual([])
  })

  it('AC-13004.10: 만든 뒤 전달한 설정을 바꿔도 선택한 모델과 품질은 바뀌지 않는다', async () => {
    const config = { model: 'qwen3.5:9b', profile: 'quality' as const }
    const { ai, payloads } = fake(undefined, config)
    config.model = 'other:cloud'
    await ai.chat([{ role: 'user', content: '물음' }])
    expect(payloads()[0].body).toMatchObject({ model: 'qwen3.5:9b', options: { num_ctx: 8192, num_predict: 768 } })
  })
})

describe('AC-13003.11 보내기 전에 설치한 로컬 모델 둘을 확인한다', () => {
  it('AC-13003.11: 질문과 메뉴얼을 보내기 전에 목록과 답·찾기 모델 정보를 확인한다', async () => {
    const { ai, paths, calls } = fake()
    await ai.chat([{ role: 'user', content: '비공개 질문' }])
    await ai.embed(['비공개 메뉴얼'])
    expect(paths()).toEqual(['/api/tags', '/api/show', '/api/show', '/api/chat', '/api/tags', '/api/show', '/api/show', '/api/embed'])
    for (const call of calls.filter(({ url }) => /\/api\/(tags|show)$/.test(url))) {
      expect(JSON.stringify(call.body)).not.toContain('비공개')
      if (call.url.endsWith('/show')) expect(Object.keys(call.body)).toEqual(['model'])
    }
  })

  it.each(['qwen3.5:4b', 'bge-m3:latest'])('AC-13003.11: %s가 없으면 이미 답 모델이 올라와 있어도 어떤 입력도 보내지 않는다', async (missing) => {
    const { ai, payloads } = fake((path) => path === '/api/tags' ? { json: { models: tags().models.filter(({ name }) => name !== missing) } } : undefined)
    expect(await ai.ready()).toBe(false)
    await expect(ai.chat([{ role: 'user', content: '질문' }])).rejects.toThrow()
    await expect(ai.embed(['메뉴얼'])).rejects.toThrow()
    expect(payloads()).toEqual([])
  })

  it.each([
    ['remote_host', 'https://ollama.com'], ['remote_model', 'large:cloud'], ['remote_host', null], ['remote_model', false], ['remote_host', {}],
  ])('AC-13003.11: 별칭의 원격 표시나 잘못된 원격 필드는 전송 전에 막는다 — %s=%j', async (field, value) => {
    for (const model of ['qwen3.5:4b', 'bge-m3']) {
      const { ai, payloads } = fake((path, body) => path === '/api/show' && body.model === model ? { json: { ...(model === 'bge-m3' ? FIND_INFO : CHAT_INFO), [field as string]: value } } : undefined)
      expect(await ai.ready()).toBe(false)
      await expect(ai.chat([{ role: 'user', content: '질문' }])).rejects.toThrow()
      await expect(ai.embed(['메뉴얼'])).rejects.toThrow()
      expect(payloads()).toEqual([])
    }
  })

  it('AC-13003.11: 목록에 원격 표시나 불명확한 digest가 있으면 정보 조회 뒤에도 보내지 않는다', async () => {
    for (const patch of [{ remote_host: 'https://ollama.com' }, { remote_model: 'large:cloud' }, { digest: '' }, { digest: null }]) {
      const { ai, payloads } = fake((path) => path === '/api/tags' ? { json: { models: tags().models.map((model) => model.name === 'bge-m3:latest' ? { ...model, ...patch } : model) } } : undefined)
      await expect(ai.chat([{ role: 'user', content: '질문' }])).rejects.toThrow()
      expect(payloads()).toEqual([])
    }
  })

  it.each([
    {}, { model_info: {}, capabilities: ['completion'] }, { model_info: { 'general.architecture': '' }, capabilities: ['completion'] },
    { model_info: { 'general.architecture': 'qwen35' }, capabilities: ['embedding'] }, { ...CHAT_INFO, capabilities: 'completion' },
  ])('AC-13003.11: 로컬 구조나 completion 지원을 확인할 수 없으면 전송하지 않는다 — %j', async (info) => {
    const { ai, payloads } = fake((path, body) => path === '/api/show' && body.model !== 'bge-m3' ? { json: info } : undefined)
    expect(await ai.ready()).toBe(false)
    await expect(ai.chat([{ role: 'user', content: '질문' }])).rejects.toThrow()
    expect(payloads()).toEqual([])
  })

  it('AC-13003.11: 찾기 모델은 embedding 지원이 있어야 하고 다른 설치된 원격 모델은 선택하지 않는다', async () => {
    const bad = fake((path, body) => path === '/api/show' && body.model === 'bge-m3' ? { json: { ...FIND_INFO, capabilities: ['completion'] } } : undefined)
    await expect(bad.ai.embed(['메뉴얼'])).rejects.toThrow()
    expect(bad.payloads()).toEqual([])
    const good = fake((path) => path === '/api/tags' ? { json: { models: [...tags().models, { name: 'other:cloud', remote_host: 'https://ollama.com' }] } } : undefined)
    await expect(good.ai.chat([{ role: 'user', content: '질문' }])).resolves.toBe(complete().message.content)
  })

  it.each(['/api/chat', '/api/embed'] as const)('AC-13003.11: ready 뒤 별칭이 원격으로 바뀌면 %s를 보내지 않는다', async (target) => {
    let remote = false
    const { ai, payloads } = fake((path, body) => path === '/api/show' && remote && body.model === 'bge-m3' ? { json: { ...FIND_INFO, remote_model: 'other:cloud', remote_host: 'https://ollama.com' } } : undefined)
    expect(await ai.ready()).toBe(true)
    remote = true
    await expect(target === '/api/chat' ? ai.chat([{ role: 'user', content: '질문' }]) : ai.embed(['메뉴얼'])).rejects.toThrow()
    expect(payloads()).toEqual([])
  })

  it('AC-13003.11: 연속 답에서도 로컬 확인을 영구 저장하지 않는다', async () => {
    let remote = false
    const { ai, payloads } = fake((path, body) => path === '/api/show' && remote && body.model === 'qwen3.5:4b' ? { json: { ...CHAT_INFO, remote_host: 'https://ollama.com' } } : undefined)
    await ai.chat([{ role: 'user', content: '첫 질문' }])
    remote = true
    await expect(ai.chat([{ role: 'user', content: '다음 질문' }])).rejects.toThrow()
    expect(payloads()).toHaveLength(1)
  })

  it('AC-13003.11: 원격 필드가 빈 문자열인 로컬 메타데이터는 허용한다', async () => {
    const { ai } = fake((path, body) => path === '/api/show' ? { json: { ...(body.model === 'bge-m3' ? FIND_INFO : CHAT_INFO), remote_host: '', remote_model: '' } } : undefined)
    await expect(ai.chat([{ role: 'user', content: '질문' }])).resolves.toBe(complete().message.content)
  })

  it.each([
    ['옛 thinking 메타데이터', { model_info: CHAT_INFO.model_info, capabilities: CHAT_INFO.capabilities }, false],
    ['thinking 없는 모델', { model_info: { 'general.architecture': 'llama' }, capabilities: ['completion'] }, undefined],
  ])('AC-13003.11: %s에는 지원하는 think 값만 보낸다', async (_name, info, think) => {
    const { ai, payloads } = fake((path, body) => path === '/api/show' && body.model !== 'bge-m3' ? { json: info } : undefined)
    await ai.chat([{ role: 'user', content: '질문' }])
    expect(payloads()[0].body.think).toBe(think)
    expect(Object.hasOwn(payloads()[0].body, 'think')).toBe(think !== undefined)
  })

  it.each([{ values: ['low', 'medium', 'high'], default: 'medium' }, { values: [true], default: true }, { values: 'false' }, null])('AC-13003.11: thinking을 끌 수 없다고 명시했거나 메타데이터가 깨졌으면 보내지 않는다 — %j', async (thinking) => {
    const { ai, payloads } = fake((path, body) => path === '/api/show' && body.model !== 'bge-m3' ? { json: { ...CHAT_INFO, thinking } } : undefined)
    expect(await ai.ready()).toBe(false)
    await expect(ai.chat([{ role: 'user', content: '질문' }])).rejects.toThrow()
    expect(payloads()).toEqual([])
  })

  it.each([{ done: true, done_reason: 'length' }, { done: false, done_reason: 'stop' }, { done_reason: 'stop' }, { done: true }])('AC-13003.11: 완성된 JSON처럼 보여도 잘렸거나 완료 확인이 없으면 답으로 쓰지 않는다 — %j', async (ending) => {
    const { ai } = fake((path) => path === '/api/chat' ? { json: { message: complete().message, ...ending } } : undefined)
    await expect(ai.chat([{ role: 'user', content: '질문' }])).rejects.toThrow()
  })

  it.each(['/api/chat', '/api/embed'] as const)('AC-13003.11: %s의 컨텍스트를 넘는 입력은 줄이지 않고 실패하며 오류에도 내용을 싣지 않는다', async (target) => {
    const secret = '앞 조건을 빠뜨리면 안 되는 비공개 글'
    const { ai, payloads } = fake((path, body) => path === target && body.truncate === false && (target === '/api/embed' || body.shift === false) ? { status: 400, json: { error: `context length: ${secret}` } } : undefined)
    const error = await (target === '/api/chat' ? ai.chat([{ role: 'user', content: secret }]) : ai.embed([secret])).then(() => null, (e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(`${(error as Error).message} ${(error as Error).stack} ${String((error as Error).cause)}`).not.toContain(secret)
    expect(payloads()).toHaveLength(1)
  })

  it.each([4096, 8191, 0, null, '8192'])('AC-13004.10: 모델이 알려준 컨텍스트 %j가 quality를 지원하지 않으면 입력을 보내지 않는다', async (context) => {
    const { ai, payloads } = fake((path, body) => path === '/api/show' && body.model !== 'bge-m3' ? { json: { ...CHAT_INFO, model_info: { ...CHAT_INFO.model_info, 'qwen35.context_length': context } } } : undefined, { ...DEFAULT_RUNTIME, profile: 'quality' })
    expect(await ai.ready()).toBe(false)
    await expect(ai.chat([{ role: 'user', content: '질문' }])).rejects.toThrow()
    await expect(ai.embed(['메뉴얼'])).rejects.toThrow()
    expect(payloads()).toEqual([])
  })

  it.each([8192, 32768])('AC-13004.10: 모델이 알려준 컨텍스트 %i가 충분하면 고른 품질로 답한다', async (context) => {
    const { ai, payloads } = fake((path, body) => path === '/api/show' && body.model !== 'bge-m3' ? { json: { ...CHAT_INFO, model_info: { ...CHAT_INFO.model_info, 'qwen35.context_length': context } } } : undefined, { ...DEFAULT_RUNTIME, profile: 'quality' })
    await expect(ai.chat([{ role: 'user', content: '질문' }])).resolves.toBe(complete().message.content)
    expect(payloads()[0].body.options).toMatchObject({ num_ctx: 8192 })
  })
})

describe('AC-13004.4 ready: 켜져 있고 모델이 있는지', () => {
  it('AC-13004.4: 모델 둘이 검증되고 같은 digest의 충분한 컨텍스트가 올라와 있으면 다시 올리지 않는다', async () => {
    const { ai, paths } = fake()
    expect(await ai.ready()).toBe(true)
    expect(paths()).toContain('/api/tags')
    expect(paths().filter((path) => path === '/api/show')).toHaveLength(2)
    expect(paths()).not.toContain('/api/generate')
  })

  it('AC-13004.4: 모델이 받아져 있는데 안 올라와 있으면 미리 올리고 켜짐이다', async () => {
    const { ai, payloads, paths } = fake(warming({ models: [] }, loaded()))
    expect(await ai.ready()).toBe(true)
    expect(payloads()[0].body).toMatchObject({ model: 'qwen3.5:4b', keep_alive: '24h', truncate: false, shift: false, options: { num_ctx: 4096 } })
    expect(payloads()[0].body.prompt).toBeUndefined()
    expect(paths().slice(-3)).toEqual(['/api/ps', '/api/generate', '/api/ps'])
  })

  it.each([4096, null, '8192'])('AC-13004.10: 올라온 컨텍스트 %j로 quality를 확인할 수 없으면 8192로 다시 올린다', async (context) => {
    const { ai, payloads } = fake(warming(loaded(DEFAULT_RUNTIME.model, context), loaded(DEFAULT_RUNTIME.model, 8192)), { ...DEFAULT_RUNTIME, profile: 'quality' })
    expect(await ai.ready()).toBe(true)
    expect(payloads()[0].body.options).toMatchObject({ num_ctx: 8192, num_predict: 768 })
  })

  it('AC-13004.10: 충분한 quality 컨텍스트와 같은 digest일 때만 미리 올리기를 건너뛴다', async () => {
    for (const digest of [CHAT_DIGEST, 'c'.repeat(64)]) {
      const { ai, payloads } = fake(warming(loaded(DEFAULT_RUNTIME.model, 8192, digest), loaded(DEFAULT_RUNTIME.model, 8192)), { ...DEFAULT_RUNTIME, profile: 'quality' })
      expect(await ai.ready()).toBe(true)
      expect(payloads()).toHaveLength(digest === CHAT_DIGEST ? 0 : 1)
    }
  })

  it.each([
    { models: [] }, loaded(DEFAULT_RUNTIME.model, 4096), loaded(DEFAULT_RUNTIME.model, null), loaded(DEFAULT_RUNTIME.model, '8192'),
    loaded(DEFAULT_RUNTIME.model, 8192, 'c'.repeat(64)), { models: [{ ...loaded(DEFAULT_RUNTIME.model, 8192).models[0], remote_host: 'https://ollama.com' }] },
  ])('AC-13004.10: 예열 완료 답만으로 켜짐이라 하지 않고 실제 모델·컨텍스트가 맞아야 한다 — %j', async (after) => {
    const { ai, payloads, paths } = fake(warming({ models: [] }, after), { ...DEFAULT_RUNTIME, profile: 'quality' })
    expect(await ai.ready()).toBe(false)
    expect(payloads()).toHaveLength(1)
    expect(paths().slice(-3)).toEqual(['/api/ps', '/api/generate', '/api/ps'])
  })

  it('AC-13004.4: 꺼져 있음·오류 답은 꺼짐이고 던지지 않는다', async () => {
    expect(await fake(() => new TypeError('refused')).ai.ready()).toBe(false)
    expect(await fake(() => ({ status: 403 })).ai.ready()).toBe(false)
  })

  it('AC-13003.11: 로컬 확인이나 미리 올리기가 거절되면 모델 다운로드나 대체 모델을 요청하지 않는다', async () => {
    const { ai, paths } = fake((path) => path === '/api/ps' ? { json: { models: [] } } : path === '/api/generate' ? { status: 400 } : undefined)
    expect(await ai.ready()).toBe(false)
    expect(paths()).toEqual(['/api/tags', '/api/show', '/api/show', '/api/ps', '/api/generate'])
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
    const { ai } = fake((path) => path === '/api/generate' ? 'hang' : path === '/api/ps' ? { json: { models: [] } } : undefined)
    const work = ai.ready()
    const state = await settled(work)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(state.now()).toBe('waiting')
    await vi.advanceTimersByTimeAsync(61_000)
    expect(await work).toBe(false)
  })

  it('AC-13004.4: 답하기와 찾기 값은 2분이 지나면 멈추고 실패다', async () => {
    const { ai } = fake((path) => path === '/api/chat' || path === '/api/embed' ? 'hang' : undefined)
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
