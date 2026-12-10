// 도우미 바로 잇기 창구 틀(helper-direct TASK-2, REQ-10801)의 C# 시험(helper/tests/Precheck.Core.Tests/Direct/*.test.cs)을 감싼다.
// dotnet test를 한 번 돌리고, AC마다 그 AC ID가 붙은 C# 시험이 실제로 돌았고 하나도 실패하지 않았는지 본다.
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

const FILTER = 'Precheck.Core.Tests.Direct'
let run: { code: number; output: string } = { code: -1, output: '' }

beforeAll(() => {
  run = runDotnet(FILTER, { timeoutMs: 280_000 })
}, 300_000)

function lines(prefix: 'Passed' | 'Failed', ac: string): number {
  const escaped = ac.replace(/\./g, '\\.')
  return (run.output.match(new RegExp(`^\\s*${prefix} ${escaped}\\b`, 'gm')) ?? []).length
}

function tail(text: string): string {
  return text.split('\n').slice(-40).join('\n')
}

function expectAc(ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(lines('Failed', ac), tail(run.output)).toBe(0)
  expect(lines('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

describe('REQ-10801 도우미 바로 잇기 창구 틀 (C# Precheck.Core.Tests.Direct)', () => {
  it('AC-10801.2 웹소켓 여는 요청의 Origin이 표의 origin·oldOrigin이 아니거나 없으면 403, 모양이 틀리면 400으로 닫고 명령을 하나도 받지 않는다', () => {
    expectAc('AC-10801.2')
  })

  it('AC-10801.3 Host가 정확히 127.0.0.1:47613이 아니면 403으로 닫는다', () => {
    expectAc('AC-10801.3')
  })

  it("AC-10801.5 이미 붙은 연결이 있으면 두 번째에 {v,id:'',type:'error',code:'E-BRIDGE-BUSY'}를 보내고 1013으로 닫는다", () => {
    expectAc('AC-10801.5')
  })

  it('AC-10801.6 명령 봉투마다 네이티브와 같은 표·검사·답(result·chunk·end·progress·error)을 웹소켓 글 메시지 하나씩으로 보낸다(RFC 6455 프레임)', () => {
    expectAc('AC-10801.6')
  })

  it("AC-10801.7 창구 모드 hello 답 data는 정확히 {helperVersion, protocol, link:'direct'}이고 네이티브 hello는 그대로다", () => {
    expectAc('AC-10801.7')
  })
})
