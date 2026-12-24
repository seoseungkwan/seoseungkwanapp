import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerBy, installFakeHelper } from '@/lib/helperLink/fakeHelper.test.data'
import { connectUis } from './uisClient'
import { checkUisReply } from './uisProtocol'
import bit from './commands.json'
import commands from './uisCommands.json'

// 의사랑 명령 표의 글자 길이 · 개수 한도와 모양(pattern)이 서로 어긋나지 않나(spec uis-helper REQ-18106 · 18101).
// 어긋나면 모양이 맞는 값도 도우미의 표 검사에서 막힌다. 도우미 쪽(C#)의 같은 검사는 StoreDoor.test.cs가 진짜 창구로 본다

type Spec = { type: string; min?: number; max?: number; pattern?: string; items?: Spec; fields?: Record<string, Spec> }

/** 이 PC에 두는 이름(design.md 2절) */
const NAMES = ['m-2026-12', 'people', 'rsv', 'marks', 'index']

const LINK = '0b6f8a52-7c1d-4e39-9a40-5d2c8e7f1a63'
const KEY = `B${'A'.repeat(86)}=`
const NONCE = `${'A'.repeat(22)}==`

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
  // 폰 연결(phone-erp-uis): 비트 명령 표와 같은 칸
  'phone.pair link': [LINK],
  'phone.pair pcKey': [KEY],
  'phone.pair phoneKey': [KEY],
  'phone.pair signKey': [KEY],
  'phone.pair pcNonce': [NONCE],
  'phone.off link': [LINK],
  'phone.host link': [LINK],
  'uis.phone.sheet id': ['c'.repeat(32)],
  'uis.phone.drop id': ['c'.repeat(32)],
  'uis.phone.fill h': ['d'.repeat(64)],
  'uis.phone.fill link': [LINK],
  'uis.phone.fill at': ['1', '1'.repeat(16)],
  'uis.phone.fill nonce': [NONCE],
  'uis.phone.fill sig': [`${'A'.repeat(86)}==`],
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

describe('REQ-20005 · 20007 폰 연결 명령', () => {
  const table = commands.commands as Record<string, { patient: boolean; args: unknown; maxDays?: number }>

  it('AC-20001.3: 폰 짝 · 늘 연결 명령 다섯은 비트 명령 표와 글자 그대로 같다', () => {
    for (const cmd of ['phone.pair', 'phone.off', 'phone.links', 'phone.host', 'phone.hostSay']) {
      expect(table[cmd], cmd).toEqual((bit.commands as Record<string, unknown>)[cmd])
    }
  })

  it('AC-20005.5: 폰이 시킨 채우기에는 숫자를 실을 칸이 없다(쪽지의 해시와 서명만)', () => {
    expect(Object.keys(table['uis.phone.fill'].args as object).sort()).toEqual(['at', 'h', 'link', 'nonce', 'sig'])
    const fill = (bit.commands as unknown as Record<string, { args: Record<string, unknown> }>)['erp.fill'].args
    for (const name of ['link', 'at', 'nonce', 'sig']) expect((table['uis.phone.fill'].args as Record<string, unknown>)[name], name).toEqual(fill[name])
  })

  it('AC-20007.3: 폰 명령은 모두 환자 자료가 아니고, 받기는 31일까지다', () => {
    const names = Object.keys(table).filter((cmd) => cmd.startsWith('uis.phone.'))
    expect(names.sort()).toEqual(['uis.phone.drop', 'uis.phone.fill', 'uis.phone.nums', 'uis.phone.sheet', 'uis.phone.state', 'uis.phone.stop'])
    for (const cmd of names) expect(table[cmd].patient, cmd).toBe(false)
    expect(table['uis.phone.nums'].maxDays).toBe(31)
  })
})

// 폰 명령의 답 모양(design.md 2절). 하나라도 다르면 받지 않는다
const PULL = { id: 'c'.repeat(32), from: '2026-12-20', to: '2026-12-21', i: 1, of: 2, day: '2026-12-20', step: 'income' }
const RUN = { id: 'perp-1', from: '2026-12-20', to: '2026-12-21', days: 2, i: 1, of: 2, day: '2026-12-20', step: 'fill' }
const PHONE = { v: 1, institution: 'a'.repeat(20), setup: true, pull: null, sheet: null, fail: null, fill: { v: 1, state: 'none' } }
const JOB = {
  v: 1,
  id: 'perp-1',
  hospital: '샘플정형외과의원',
  source: 'uisarang',
  madeAt: 1766400000000,
  cells: [{ j: 1, box: '환자현황', row: '신환' }, { j: 1, box: '환자현황', row: '재진' }],
  days: [{ date: '2026-12-20', zero: false, values: ['8', null] }],
}
const SHEET = { id: 'c'.repeat(32), from: '2026-12-20', to: '2026-12-21', at: 1766400000000, job: JSON.stringify(JOB), whys: [[null, 'none']], warns: [{ date: '2026-12-20', text: '확인할 것' }] }

describe('REQ-20004 · 20005 폰 명령의 답', () => {
  it.each([
    ['uis.phone.nums', { id: 'c'.repeat(32) }],
    ['uis.phone.state', PHONE],
    ['uis.phone.state', { ...PHONE, setup: false, pull: PULL }],
    ['uis.phone.state', { ...PHONE, sheet: { id: 'c'.repeat(32), from: '2026-12-20', to: '2026-12-21', at: 1766400000000 } }],
    ['uis.phone.state', { ...PHONE, fail: { id: 'c'.repeat(32), from: '2026-12-20', to: '2026-12-21', at: 1766400000000, code: 'E-AUTO-UIS-LOGIN' } }],
    ['uis.phone.state', { ...PHONE, fill: { v: 1, state: 'run', run: RUN } }],
    ['uis.phone.sheet', SHEET],
    ['uis.phone.stop', {}],
    ['uis.phone.drop', {}],
    ['uis.phone.fill', { started: true }],
    ['phone.links', { links: [{ link: LINK, label: '갤럭시', pairedAt: '2026-12-24T09:00:00.000Z' }] }],
    ['phone.host', { on: false, phase: 'off', say: null, age: null, code: null }],
    ['phone.hostSay', { window: false, do: [{ k: 'pair' }] }],
    ['phone.pair', { paired: true }],
    ['phone.off', { ok: true }],
  ] as const)('AC-20004.2 · AC-20005.2: %s의 맞는 답을 받는다(%#)', (cmd, data) => {
    expect(checkUisReply(cmd, data)).toBe(true)
  })

  it.each([
    ['uis.phone.nums', { id: 'x' }],
    ['uis.phone.state', { ...PHONE, name: '김민수' }],
    ['uis.phone.state', { ...PHONE, institution: 'a'.repeat(64) }],
    ['uis.phone.state', { ...PHONE, pull: { ...PULL, step: 'patients' } }],
    ['uis.phone.state', { ...PHONE, fail: { id: 'c'.repeat(32), from: '2026-12-20', to: '2026-12-21', at: 1, code: '글' } }],
    ['uis.phone.state', { ...PHONE, fill: { v: 1, state: 'run' } }],
    ['uis.phone.sheet', { ...SHEET, whys: [['none', null]] }],
    ['uis.phone.sheet', { ...SHEET, whys: [] }],
    ['uis.phone.sheet', { ...SHEET, job: JSON.stringify({ ...JOB, source: 'bit' }) }],
    ['uis.phone.sheet', { ...SHEET, warns: [{ date: '2026-12-21', text: '쪽지에 없는 날' }] }],
    ['uis.phone.fill', { started: false }],
    ['uis.phone.stop', { ok: true }],
    ['phone.host', { on: false }],
    ['phone.hostSay', { window: false, do: [{ k: 'run' }] }],
  ] as const)('AC-20004.2 · AC-20005.2: %s의 틀린 답은 받지 않는다(%#)', (cmd, data) => {
    expect(checkUisReply(cmd, data)).toBe(false)
  })
})
