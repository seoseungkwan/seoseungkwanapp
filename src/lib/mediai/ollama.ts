import type { ChatMessage } from '@/types/mediai'

// 이 컴퓨터의 로컬 AI(Ollama) 부르기 한 곳 (spec mediai design.md 5절, ADR-079).
// 이 폴더에서 fetch는 이 파일만 쓴다. 오류 글에 질문 · 메뉴얼 글 · Ollama 답을 싣지 않는다

export const OLLAMA_URL = 'http://127.0.0.1:11434'
const CHAT_MODEL = 'qwen3.5:4b'
const FIND_MODEL = 'bge-m3'
const KEEP = '24h'
const OPTIONS = { temperature: 0, num_ctx: 4096, num_predict: 300 }
/** 답 모양을 로컬 AI가 어기지 못하게 묶는다(prompt.ts readReply와 같은 모양) */
const REPLY_SHAPE = {
  type: 'object',
  properties: { line: { type: 'string' }, found: { type: 'boolean' }, answer: { type: 'string' } },
  required: ['line', 'found', 'answer'],
}
/** 고른 문장이 맞나 되물을 때의 모양(prompt.ts readSame) */
const SAME_SHAPE = { type: 'object', properties: { same: { type: 'boolean' } }, required: ['same'] }
/** 금액을 가린 항목 이름에서 번호를 고를 때의 모양(prompt.ts readChoice) */
const CHOICE_SHAPE = {
  type: 'object',
  properties: { asked: { type: 'string', maxLength: 40 }, picks: { type: 'array', items: { type: 'integer' }, maxItems: 5 } },
  required: ['asked', 'picks'],
}
const SHAPES = { reply: REPLY_SHAPE, same: SAME_SHAPE, choice: CHOICE_SHAPE }
const LOOK_MS = 5_000
/** 모델이 처음 올라오는 30초쯤을 더한 한도 */
const WORK_MS = 120_000

export interface Ollama {
  /** 켜져 있고 모델 둘이 있다. 답 모델이 안 올라와 있으면 미리 올린다(30초쯤). 던지지 않는다 */
  ready(): Promise<boolean>
  embed(texts: readonly string[]): Promise<number[][]>
  chat(messages: readonly ChatMessage[], shape?: keyof typeof SHAPES): Promise<string>
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** 모델 목록 답에 그 이름이 있나('bge-m3'은 'bge-m3:latest'와 같다) */
function hasModel(reply: unknown, name: string): boolean {
  const models = isRecord(reply) && Array.isArray(reply.models) ? reply.models : []
  return models.some((m) => isRecord(m) && (m.name === name || m.name === `${name}:latest`))
}

export function ollama(fetcher: typeof fetch = (input, init) => fetch(input, init)): Ollama {
  async function call(path: string, ms: number, body?: Record<string, unknown>): Promise<unknown> {
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), ms)
    try {
      const got = await fetcher(`${OLLAMA_URL}${path}`, {
        credentials: 'omit',
        signal: stop.signal,
        ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      })
      if (!got.ok) throw new Error('거절')
      return (await got.json()) as unknown
    } catch {
      throw new Error('로컬 AI가 답하지 않았다')
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    async ready() {
      try {
        if (hasModel(await call('/api/ps', LOOK_MS), CHAT_MODEL)) return true
        const have = await call('/api/tags', LOOK_MS)
        if (!hasModel(have, CHAT_MODEL) || !hasModel(have, FIND_MODEL)) return false
        await call('/api/generate', WORK_MS, { model: CHAT_MODEL, keep_alive: KEEP, stream: false, options: OPTIONS })
        return true
      } catch {
        return false
      }
    },

    async embed(texts) {
      const reply = await call('/api/embed', WORK_MS, { model: FIND_MODEL, input: texts, keep_alive: KEEP })
      const rows = isRecord(reply) && Array.isArray(reply.embeddings) ? (reply.embeddings as unknown[]) : []
      const good = rows.filter((row): row is number[] => Array.isArray(row) && row.length > 0 && row.every((n) => typeof n === 'number' && Number.isFinite(n)))
      if (good.length !== texts.length || rows.length !== texts.length) throw new Error('찾기 값이 깨졌다')
      return good
    },

    async chat(messages, shape = 'reply') {
      const reply = await call('/api/chat', WORK_MS, {
        model: CHAT_MODEL,
        messages,
        format: SHAPES[shape],
        think: false,
        stream: false,
        keep_alive: KEEP,
        options: OPTIONS,
      })
      const message = isRecord(reply) && isRecord(reply.message) ? reply.message : {}
      if (typeof message.content !== 'string') throw new Error('로컬 AI 답이 깨졌다')
      return message.content
    },
  }
}
