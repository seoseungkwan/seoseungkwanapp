// specs/quiet-upload TASK-2: 올리기 열쇠를 도우미와 주고받는 선택 칸 (bit.check의 uploadKey)
import { describe, expect, expectTypeOf, it } from 'vitest'
import table from './commands.json'
import { checkResult } from './protocol'
import { LATEST_HELPER, QUIET_HELPER } from './versions'
import type { ArgsOf, ResultOf } from '@/types/bridge'

const KEY = 'ab'.repeat(32)
const CHECK = { steps: ['find', 'db', 'registration'].map((name) => ({ name, ok: true })), registered: true, institutionCode: '12345678' }

describe('bit.check의 uploadKey', () => {
  it('AC-18203.5: 새 명령 이름 없이 bit.check에 빠져도 되는 칸 하나를 더한다(옛 확장은 명령 이름만 본다)', () => {
    const commands = table.commands as Record<string, { patient: boolean; args: Record<string, { type: string; optional?: boolean; pattern?: string }> }>
    expect(Object.keys(commands)).toHaveLength(38) // 폰 명령 넷(phone-memo AC-19115.1)과 폰으로 ERP 채우기 셋(phone-erp AC-19406.2) · 늘 연결 둘(phone-always AC-19704.3)을 더한 수
    expect(commands['bit.check'].patient).toBe(false)
    expect(Object.keys(commands['bit.check'].args)).toEqual(['uploadKey'])
    const { type, optional, pattern } = commands['bit.check'].args.uploadKey!
    expect({ type, optional }).toEqual({ type: 'string', optional: true })
    const shape = new RegExp(pattern!)
    for (const ok of ['state', 'read', 'done', KEY]) expect([ok, shape.test(ok)]).toEqual([ok, true])
    for (const bad of ['', 'State', KEY.toUpperCase(), KEY.slice(1), `${KEY}0`, `${KEY} `, 'read ', 'Done']) expect([bad, shape.test(bad)]).toEqual([bad, false])
  })

  it('AC-18203.2: 답의 uploadKey는 없거나 빈 글자거나 none(이 등록의 열쇠 없음, AC-18203.3)이거나 64자리 16진수다. 그 밖은 틀린 답이다', () => {
    expect(checkResult('bit.check', CHECK)).toBe(true)
    for (const uploadKey of ['', 'none', KEY]) expect(checkResult('bit.check', { ...CHECK, uploadKey })).toBe(true)
    for (const uploadKey of [null, 1, 'state', KEY.toUpperCase(), KEY.slice(1)]) expect([uploadKey, checkResult('bit.check', { ...CHECK, uploadKey })]).toEqual([uploadKey, false])
    expectTypeOf<ResultOf<'bit.check'>['uploadKey']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<{ uploadKey: string }>().toMatchTypeOf<ArgsOf<'bit.check'>>()
  })

  it('AC-18203.1: 열쇠를 아는 도우미는 0.30.0부터다', () => {
    expect(QUIET_HELPER).toBe('0.30.0')
    expect(LATEST_HELPER).toBe('0.33.0')
  })
})
