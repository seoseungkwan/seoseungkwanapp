import { describe, expect, it } from 'vitest'
import { ERP_HELPER } from '@/lib/bridge/versions'
import type { BridgeState } from '@/types/bridge'
import type { HelperGate } from '@/types/erp'
import { helperGate } from './gate'

// 도우미 관문(specs/erp-tab design.md 7절 표, AC-11414.1 · AC-11414.5). 판 번호는 ERP_HELPER로만 쓴다(판을 낼 때 바뀔 수 있다)

const [major, minor, patch] = ERP_HELPER.split('.').map(Number)
/** ERP_HELPER 바로 아래 판 */
const BELOW = patch > 0 ? `${major}.${minor}.${patch - 1}` : minor > 0 ? `${major}.${minor - 1}.999` : `${major - 1}.999.999`

const gate = (state: BridgeState, helperVersion?: string, helloError: string | null = null) =>
  helperGate({ state, hello: helperVersion === undefined ? null : { helperVersion }, helloError })

/** 통로 상태 이름 전부(하나라도 빠지면 타입 검사가 막는다). ready는 판이 맞을 때 */
const TABLE: Record<BridgeState, HelperGate> = {
  ready: 'ready',
  'update-helper': 'old',
  connecting: 'wait',
  asking: 'ask',
  'not-allowed': 'blocked',
  busy: 'busy',
  'no-helper': 'missing',
  'no-extension': 'missing',
  disconnected: 'missing',
  'update-extension': 'missing',
}
const STATES = Object.keys(TABLE) as BridgeState[]

describe('도우미 관문', () => {
  it.each(Object.entries(TABLE) as [BridgeState, HelperGate][])('AC-11414.5: 통로가 %s면 관문은 %s', (state, want) => {
    expect(gate(state, ERP_HELPER)).toBe(want)
  })

  it('AC-11414.1: ready는 상태가 ready이고 판이 ERP_HELPER부터일 때뿐이다', () => {
    for (const version of [ERP_HELPER, `${major}.${minor}.${patch + 1}`, `${major}.${minor + 1}.0`, `${major + 1}.0.0`]) expect(gate('ready', version), version).toBe('ready')
    for (const state of STATES.filter((name) => name !== 'ready')) {
      for (const version of [undefined, BELOW, ERP_HELPER]) expect(gate(state, version), state).not.toBe('ready')
    }
  })

  it('AC-11414.5: 낮은 판 · 읽을 수 없는 판 글자는 새 판으로 바꾸라는 관문이다', () => {
    for (const version of [BELOW, '0.0.1', 'beta']) expect(gate('ready', version), version).toBe('old')
  })

  it('AC-11414.5: 상태는 ready인데 판을 모르면(표에 없음) 막는다', () => {
    expect(gate('ready')).toBe('missing')
    expect(helperGate({ state: 'ready', hello: {}, helloError: null })).toBe('missing')
  })

  it('AC-11414.5: hello 오류가 있으면 상태가 무엇이어도 먼저 본다(찾는 중에 머물지 않는다)', () => {
    for (const state of STATES) expect(gate(state, ERP_HELPER, 'E-BRIDGE-BAD-REPLY'), state).toBe('error')
    expect(gate('connecting', undefined, 'E-BRIDGE-DISCONNECTED')).toBe('error')
  })

  it('AC-11414.5: 앞으로 생길 모르는 상태 이름도 막는다', () => {
    for (const state of ['', 'paused', 'toString', 'constructor']) expect(gate(state as BridgeState, ERP_HELPER), state).toBe('missing')
  })
})
