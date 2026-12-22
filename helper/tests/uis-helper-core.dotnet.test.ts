// spec uis-helper TASK-1(REQ-18101 · 18103 · 18104): 자료 불러오기 관 말과 창구 명령 표.
// helper/tests/ErpAuto.Core.Tests(C#)를 한 번 돌리고 AC 번호가 붙은 시험이 실제로 돌아 하나도 실패하지 않았는지 본다
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

let run: { code: number; output: string } = { code: -1, output: '' }

beforeAll(() => {
  run = runDotnet('ErpAuto.Core.Tests', { project: 'helper/tests/ErpAuto.Core.Tests', timeoutMs: 560_000 })
}, 580_000)

const tail = (text: string) => text.split('\n').slice(-40).join('\n')
const lines = (prefix: 'Passed' | 'Failed', ac: string) =>
  (run.output.match(new RegExp(`^\\s*${prefix} .*\\b${ac.replace(/[-.]/g, '_')}_`, 'gm')) ?? []).length

describe('uis-helper TASK-1 C# 시험 (ErpAuto.Core.Tests)', () => {
  const acs: Array<[string, string]> = [
    ['AC-18101.1', '창구 명령 표가 47614로 실려 있다'],
    ['AC-18103.1', '엑셀 바이트가 한 줄 1MiB 안 조각으로 가고 그대로 이어진다'],
    ['AC-18103.2', '정한 보고서 · 표 · 줄만'],
    ['AC-18103.3', '기간 검사(92일 · 오늘 뒤 · 2020년 앞)'],
    ['AC-18104.2', '못 정한 처방은 miss로'],
    ['AC-18104.3', '먼저 볼 코드 목록'],
  ]
  for (const [ac, title] of acs) {
    it(`${ac} ${title}`, () => {
      expect(run.code, tail(run.output)).toBe(0)
      expect(lines('Failed', ac), tail(run.output)).toBe(0)
      expect(lines('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
    })
  }
})
