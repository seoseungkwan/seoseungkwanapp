import type { ChatMessage } from '@/types/mediai'
import { MISSINGS, TOOLS } from './chat/understand'
import { DEFAULT_RUNTIME, validRuntime, type RuntimeConfig } from './config'

// 이 컴퓨터의 로컬 AI(Ollama) 부르기 한 곳 (spec mediai design.md 5절, ADR-079).
// 이 폴더에서 fetch는 이 파일만 쓴다. 오류 글에 질문 · 메뉴얼 글 · Ollama 답을 싣지 않는다

export const OLLAMA_URL = 'http://127.0.0.1:11434'
const FIND_MODEL = 'bge-m3'
const KEEP = '24h'
const OPTIONS = {
  standard: { temperature: 0, num_ctx: 4096, num_predict: 300 },
  quality: { temperature: 0, num_ctx: 8192, num_predict: 768 },
}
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
/** 알아듣기 모양: 길 · 바꾼 질문 · 모자란 것(chat/understand.ts readUnderstood, specs/mediai-chat AC-13904.2) */
const UNDERSTAND_SHAPE = {
  type: 'object',
  properties: { tool: { type: 'string', enum: [...TOOLS] }, question: { type: 'string' }, missing: { enum: [...MISSINGS, null] } },
  required: ['tool', 'question', 'missing'],
}
/** 계산 나눔 모양: 근거 문장과 같은 금액끼리 묶은 개수 · 금액(원). 검사 · 셈은 코드가 한다(AC-13905.2) */
const PARTS_SHAPE = {
  type: 'object',
  properties: {
    line: { type: 'string', maxLength: 400 },
    parts: { type: 'array', items: { type: 'object', properties: { count: { type: 'integer' }, amount: { type: 'integer' } }, required: ['count', 'amount'] }, maxItems: 5 },
  },
  required: ['line', 'parts'],
}
/** 따로 묻는 하나씩의 금액(원) 목록(AC-13905.3). 30개를 넘는 개수는 맞춰 볼 수 없어 셈하지 않는다 */
const UNITS_SHAPE = { type: 'object', properties: { units: { type: 'array', items: { type: 'integer' }, maxItems: 30 } }, required: ['units'] }
const SHAPES = { reply: REPLY_SHAPE, same: SAME_SHAPE, choice: CHOICE_SHAPE, understand: UNDERSTAND_SHAPE, parts: PARTS_SHAPE, units: UNITS_SHAPE }
const LOOK_MS = 5_000
/** 모델이 처음 올라오는 30초쯤을 더한 한도 */
const WORK_MS = 120_000

export interface Ollama {
  /** 모델 둘이 로컬에 있고 지원하는 기능이 맞다. 고른 컨텍스트가 안 올라와 있으면 미리 올린다. 던지지 않는다 */
  ready(): Promise<boolean>
  embed(texts: readonly string[]): Promise<number[][]>
  chat(messages: readonly ChatMessage[], shape?: keyof typeof SHAPES): Promise<string>
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const localOnly = (v: Record<string, unknown>) => ['remote_host', 'remote_model'].every((key) => !(key in v) || v[key] === '')
const fullName = (name: string) => (name.slice(name.lastIndexOf('/') + 1).includes(':') ? name : `${name}:latest`)
const digestOf = (v: Record<string, unknown>) => typeof v.digest === 'string' && /^(?:sha256:)?[a-f\d]{64}$/i.test(v.digest) ? v.digest.replace(/^sha256:/i, '').toLowerCase() : null
const unavailable = () => new Error('로컬 AI 모델을 확인할 수 없다')

/** 모델 목록 답에 그 이름이 있나('bge-m3'은 'bge-m3:latest'와 같다) */
function modelOf(reply: unknown, name: string): Record<string, unknown> | null {
  const models = isRecord(reply) && Array.isArray(reply.models) ? reply.models : []
  const matches = models.filter((m): m is Record<string, unknown> => isRecord(m) && [m.name, m.model].some((one) => typeof one === 'string' && fullName(one) === fullName(name)))
  const one = matches.length === 1 ? matches[0] : null
  return one && ['name', 'model'].every((key) => !(key in one) || (typeof one[key] === 'string' && fullName(one[key]) === fullName(name))) ? one : null
}

/** /api/show의 구조 · 기능 · 원격 표시를 모두 확인한다. 로컬처럼 지은 별칭도 원격일 수 있다 */
function localInfo(reply: unknown, capability: 'completion' | 'embedding'): Record<string, unknown> {
  if (!isRecord(reply) || !localOnly(reply) || !isRecord(reply.model_info)) throw unavailable()
  const architecture = reply.model_info['general.architecture']
  if (typeof architecture !== 'string' || architecture.trim() === '' || !Array.isArray(reply.capabilities) || !reply.capabilities.every((one) => typeof one === 'string') || !reply.capabilities.includes(capability)) throw unavailable()
  return reply
}

/** 예전 Ollama에는 thinking 정보가 없었다. 명시한 지원 값이 있을 때는 false를 받을 수 있어야 한다 */
function thinkingOf(info: Record<string, unknown>): { think?: false } {
  if (!(info.capabilities as string[]).includes('thinking')) return {}
  if ('thinking' in info) {
    const thinking = info.thinking
    if (!isRecord(thinking) || !Array.isArray(thinking.values) || !thinking.values.includes(false) || !thinking.values.every((one) => typeof one === 'boolean' || (typeof one === 'string' && one.trim() !== '')) || ('default' in thinking && !thinking.values.includes(thinking.default))) throw unavailable()
  }
  return { think: false }
}

export function ollama(fetcher: typeof fetch = (input, init) => fetch(input, init), config: RuntimeConfig | null = DEFAULT_RUNTIME): Ollama {
  // 만들어진 뒤 호출자가 원래 설정 객체를 바꿔도 모델이 바뀌지 않는다.
  const runtime = validRuntime(config)
  const options = OPTIONS[runtime?.profile ?? 'standard']

  async function call(path: string, ms: number, body?: Record<string, unknown>): Promise<unknown> {
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), ms)
    try {
      const got = await fetcher(`${OLLAMA_URL}${path}`, {
        credentials: 'omit',
        redirect: 'error',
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

  /** 입력을 보내기 직전에 다시 본다. ready 때 로컬이던 별칭이 원격 모델로 바뀌어도 이전 확인을 재사용하지 않는다 */
  async function preflight() {
    if (runtime === null) throw new Error('로컬 AI 실행 설정이 맞지 않다')
    const have = await call('/api/tags', LOOK_MS)
    const chat = modelOf(have, runtime.model)
    const find = modelOf(have, FIND_MODEL)
    if (chat === null || find === null || !localOnly(chat) || !localOnly(find)) throw unavailable()
    const digest = digestOf(chat)
    if (digest === null || digestOf(find) === null) throw unavailable()
    const [chatReply, findReply] = await Promise.all([
      call('/api/show', LOOK_MS, { model: runtime.model }),
      call('/api/show', LOOK_MS, { model: FIND_MODEL }),
    ])
    const info = localInfo(chatReply, 'completion')
    localInfo(findReply, 'embedding')
    const metadata = info.model_info as Record<string, unknown>
    const contextKey = `${metadata['general.architecture']}.context_length`
    const context = metadata[contextKey]
    if (contextKey in metadata && (typeof context !== 'number' || !Number.isSafeInteger(context) || context < options.num_ctx)) throw unavailable()
    return { model: runtime.model, digest, thinking: thinkingOf(info) }
  }

  async function loadedWith(checked: { model: string; digest: string }): Promise<boolean> {
    const live = modelOf(await call('/api/ps', LOOK_MS), checked.model)
    return live !== null && localOnly(live) && digestOf(live) === checked.digest && typeof live.context_length === 'number' && Number.isSafeInteger(live.context_length) && live.context_length >= options.num_ctx
  }

  return {
    async ready() {
      try {
        const checked = await preflight()
        if (await loadedWith(checked)) return true
        const warmed = await call('/api/generate', WORK_MS, { model: checked.model, ...checked.thinking, keep_alive: KEEP, stream: false, truncate: false, shift: false, options })
        // 요청 값이 모델 한도로 줄어들 수 있어 예열 완료 뒤 실제로 올라온 크기를 다시 확인한다.
        return isRecord(warmed) && localOnly(warmed) && warmed.done === true && await loadedWith(checked)
      } catch {
        return false
      }
    },

    async embed(texts) {
      await preflight()
      const reply = await call('/api/embed', WORK_MS, { model: FIND_MODEL, input: texts, truncate: false, keep_alive: KEEP })
      const rows = isRecord(reply) && localOnly(reply) && Array.isArray(reply.embeddings) ? (reply.embeddings as unknown[]) : []
      const good = rows.filter((row): row is number[] => Array.isArray(row) && row.length > 0 && row.every((n) => typeof n === 'number' && Number.isFinite(n)))
      if (good.length !== texts.length || rows.length !== texts.length) throw new Error('찾기 값이 깨졌다')
      return good
    },

    async chat(messages, shape = 'reply') {
      const checked = await preflight()
      const reply = await call('/api/chat', WORK_MS, {
        model: checked.model,
        messages,
        format: SHAPES[shape],
        ...checked.thinking,
        stream: false,
        truncate: false,
        shift: false,
        keep_alive: KEEP,
        options,
      })
      // 토큰 한도에 닿은 답은 우연히 JSON 모양이 맞아도 빠진 조건이 있을 수 있다.
      if (!isRecord(reply) || !localOnly(reply) || reply.done !== true || reply.done_reason !== 'stop') throw new Error('로컬 AI 답이 끝나지 않았다')
      const message = isRecord(reply) && isRecord(reply.message) ? reply.message : {}
      if (typeof message.content !== 'string') throw new Error('로컬 AI 답이 깨졌다')
      return message.content
    },
  }
}
