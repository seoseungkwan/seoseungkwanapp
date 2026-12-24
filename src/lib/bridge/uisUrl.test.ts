// 의사랑 도우미 창구 주소와 명령 표(spec uis-helper, REQ-18101 AC-18101.1 · REQ-18107 AC-18107.1). 비트 도우미 표(commands.json)와 섞이지 않는다
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { UisCommandName } from '@/types/uisDoor'
import bit from './commands.json'
import uis from './uisCommands.json'
import { UIS_HELPER_URL } from './uisUrl'

const HERE = path.dirname(fileURLToPath(import.meta.url))

// types/uisDoor.ts의 명령 이름과 표가 같은지: 빠지면 타입 오류, 남으면 시험이 잡는다
const NAMES: Record<UisCommandName, true> = {
  hello: true,
  'uis.pair': true,
  'uis.key': true,
  'uis.state': true,
  'uis.pull.start': true,
  'uis.pull.sheet': true,
  'uis.pull.rx': true,
  'uis.pull.next': true,
  'uis.pull.stop': true,
  'uis.pull.close': true,
  'uis.store.list': true,
  'uis.store.load': true,
  'uis.store.save': true,
  'uis.quiet.done': true,
  'uis.erp.fill': true,
  'uis.erp.stop': true,
  'uis.erp.window': true,
  'uis.erp.auto': true,
  'uis.erp.codes': true,
  'uis.erp.codes.save': true,
  'phone.pair': true,
  'phone.off': true,
  'phone.links': true,
  'phone.host': true,
  'phone.hostSay': true,
  'uis.phone.nums': true,
  'uis.phone.state': true,
  'uis.phone.sheet': true,
  'uis.phone.drop': true,
  'uis.phone.stop': true,
  'uis.phone.fill': true,
}

describe('의사랑 도우미 창구 표', () => {
  it('AC-18101.1: 주소는 ws://127.0.0.1:47614이고 비트 도우미와 다르다', () => {
    expect(UIS_HELPER_URL).toBe('ws://127.0.0.1:47614')
    expect(UIS_HELPER_URL).toBe(uis.directUrl)
    expect(uis.directUrl).not.toBe(bit.directUrl)
  })

  it('AC-18101.1: 맨 위 칸은 비트 표와 같고 주소 · 명령만 다르다(C# 표 읽기를 그대로 쓴다)', () => {
    expect(Object.keys(uis)).toEqual(Object.keys(bit))
    expect({ ...uis, directUrl: '', commands: {} }).toEqual({ ...bit, directUrl: '', commands: {} })
  })

  it('AC-18101.1: 명령 이름은 타입과 같고, 비트 표와 같은 이름은 인사와 폰 짝 · 늘 연결뿐이다(AC-20001.3)', () => {
    expect(Object.keys(uis.commands).sort()).toEqual(Object.keys(NAMES).sort())
    const shared = Object.keys(uis.commands).filter((name) => Object.hasOwn(bit.commands, name))
    expect(shared.sort()).toEqual(['hello', 'phone.host', 'phone.hostSay', 'phone.links', 'phone.off', 'phone.pair'])
  })

  it('AC-18107.3: 환자 자료가 오가는 명령은 표에 patient로 적혀 있다', () => {
    const patient = Object.entries(uis.commands).filter(([, spec]) => spec.patient).map(([name]) => name)
    expect(patient.sort()).toEqual(['uis.pull.next', 'uis.store.load', 'uis.store.save'])
  })

  it('AC-18107.1: uisUrl.ts는 표에서 값을 꺼내 쓰고 주소 글자를 따로 적지 않는다', () => {
    const lines = readFileSync(path.join(HERE, 'uisUrl.ts'), 'utf8').split(/\r?\n/).filter((line) => !/^\s*\/\//.test(line))
    expect(lines.join('\n')).not.toMatch(/ws:\/\/|127\.0\.0\.1|47614/)
  })
})
