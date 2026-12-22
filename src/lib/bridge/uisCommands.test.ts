import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerBy, installFakeHelper } from '@/lib/helperLink/fakeHelper.test.data'
import { connectUis } from './uisClient'
import { checkUisReply } from './uisProtocol'
import commands from './uisCommands.json'

// 의사랑 명령 표의 글자 길이 · 개수 한도와 모양(pattern)이 서로 어긋나지 않나(spec uis-helper REQ-18106 · 18101).
// 어긋나면 모양이 맞는 값도 도우미의 표 검사에서 막힌다. 도우미 쪽(C#)의 같은 검사는 StoreDoor.test.cs가 진짜 창구로 본다

type Spec = { type: string; min?: number; max?: number; pattern?: string; items?: Spec; fields?: Record<string, Spec> }

/** 이 PC에 두는 이름(design.md 2절) */
const NAMES = ['m-2026-12', 'people', 'rsv', 'marks', 'index']

/** 모양이 있는 칸마다 허락하는 값: 가장 짧은 것과 가장 긴 것이 들어 있어야 한다. 새 칸이 생기면 여기에도 적는다 */
const SAMPLES: Record<string, string[]> = {
  'uis.pair clinic': ['a'.repeat(64)],
  'uis.key key': ['read', 'state', 'b'.repeat(64)],
  'uis.pull.sheet pull': ['c'.repeat(32)],
  'uis.pull.rx pull': ['c'.repeat(32)],
  'uis.pull.next pull': ['c'.repeat(32)],
  'uis.pull.stop pull': ['c'.repeat(32)],
  'uis.pull.close pull': ['c'.repeat(32)],
  'uis.store.load name': NAMES,
  'uis.store.save name': NAMES,
  'uis.store.save data': ['', 'AA==', 'A'.repeat(700_000)],
}

/** 표의 모든 칸(보내는 글 속 칸 · 목록의 낱개까지) */
function walk(at: string, specs: Record<string, Spec>, found: [string, Spec][]) {
  for (const [name, spec] of Object.entries(specs)) {
    if (spec.fields) walk(at, spec.fields, found)
    else {
      found.push([`${at} ${name}`, spec])
      if (spec.items) found.push([`${at} ${name}[]`, spec.items])
    }
  }
  return found
}
const all = Object.entries(commands.commands as unknown as Record<string, { args: Record<string, Spec> }>).flatMap(([cmd, entry]) => walk(cmd, entry.args, []))

afterEach(() => vi.unstubAllGlobals())

describe('REQ-18106 의사랑 명령 표', () => {
  it('AC-18106.2: 모양이 있는 칸은 허락하는 값이 모두 글자 수 한도 안이다(rsv는 세 글자)', () => {
    const patterned = all.filter(([, spec]) => spec.pattern)
    expect(patterned.map(([at]) => at).sort()).toEqual(Object.keys(SAMPLES).sort())
    for (const [at, spec] of patterned) {
      for (const value of SAMPLES[at]) {
        expect(new RegExp(spec.pattern!).test(value), `${at} 모양 ${value.slice(0, 20)}`).toBe(true)
        expect(value.length >= spec.min! && value.length <= spec.max!, `${at} 글자 수 ${value.slice(0, 20)}`).toBe(true)
      }
    }
  })

  it('AC-18106.2: 한도가 있는 칸은 가장 작은 값이 가장 큰 값보다 크지 않다', () => {
    const limited = all.filter(([, spec]) => ['string', 'int', 'array'].includes(spec.type))
    expect(limited.length).toBeGreaterThan(10)
    for (const [at, spec] of limited) {
      expect(Number.isSafeInteger(spec.min) && Number.isSafeInteger(spec.max) && spec.min! >= 0 && spec.min! <= spec.max!, at).toBe(true)
    }
  })

  it('AC-18106.2: 웹의 통로도 이름 다섯을 그대로 보내고 목록에서 받는다', async () => {
    const helper = installFakeHelper({
      answer: answerBy({
        hello: [{ type: 'result', data: { helperVersion: '1.1.0', protocol: 1, link: 'direct' } }],
        'uis.pair': [{ type: 'result', data: { paired: true } }],
        'uis.store.save': [{ type: 'result', data: { saved: true } }],
      }),
    })
    const door = connectUis({ clinic: 'a'.repeat(64), direct: 'granted', allowPrompt: false })
    let port: MessagePort | undefined
    door.attach({ postMessage: (_, transfer) => (port = transfer[0] as MessagePort) })
    await vi.waitFor(() => expect(door.state()).toBe('ready'))
    NAMES.forEach((name, i) => {
      port!.postMessage({ type: 'ask', ticket: i, cmd: 'uis.store.save', payload: JSON.stringify({ name, part: 0, parts: 1, data: '' }) })
      port!.postMessage({ type: 'ask', ticket: i + 10, cmd: 'uis.store.load', args: { name } })
    })
    const sent = (cmd: string) => helper.last().sent.filter((e) => e.cmd === cmd)
    await vi.waitFor(() => expect(sent('uis.store.load')).toHaveLength(NAMES.length))
    expect(sent('uis.store.load').map((e) => e.args.name)).toEqual(NAMES)
    expect(sent('uis.store.save').map((e) => JSON.parse(e.args.payload as string).name)).toEqual(NAMES)
    expect(checkUisReply('uis.store.list', { items: NAMES.map((name) => ({ name, bytes: 1, at: '2026-12-22T00:00:00+09:00' })) })).toBe(true)
    door.close()
  })
})
