// spec revisit-sync TASK-4: 도우미 contact.targets kind 'lastvisit'(마지막 내원 줄, REQ-9714)의 C# 시험
// (helper/tests/Precheck.Core.Tests/Contact/Read/LastVisitTargets.test.cs)을 dotnet test로 한 번 돌리고,
// AC마다 그 AC ID가 붙은 C# 시험이 실제로 돌았고 하나도 실패하지 않았는지 본다.
// 비트 DB는 가짜(지어낸 값)라 SQL의 뜻은 글자로 못 박는다. 실제 비트에서 숫자·걸린 시간은 새 도우미를 깐 뒤 의원 PC에서 본다.
// embedded 명령 표(commands.json)의 kind에 lastvisit을 더하는 일은 TASK-8이다. C# 시험은 kind를 더한 표를 CommandTable.Parse로 쓴다.
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

const FILTER = 'Precheck.Core.Tests.Contact.Read.LastVisitTargetsTests'
let run: { code: number; output: string } = { code: -1, output: '' }

// 시간에는 다른 작업 사본과 함께 쓰는 잠금을 기다리는 시간도 든다(contact-read 감싸개와 같은 까닭)
beforeAll(() => {
  run = runDotnet(FILTER, { timeoutMs: 300_000 })
}, 310_000)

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

describe('REQ-9714 도우미 contact.targets lastvisit 마지막 내원 줄 (C# Precheck.Core.Tests.Contact.Read.LastVisitTargetsTests)', () => {
  it('AC-9714.1 {kind:lastvisit, from, to}(to ≤ 오늘, 1,100일 이하) → 등록 확인 → SQL 하나(오늘 접수까지, Days≥2 없음) → 환자마다 [차트번호, 마지막 내원일, 날 수, 처방 20개까지]를 chunk … end, 이름·전화·주민번호는 읽지 않음', () => {
    expectAc('AC-9714.1')
  })

  it('AC-9714.2 틀린 기간(to > 오늘·from > to·1,100일 넘음)은 비트를 건드리지 않고 E-HELPER-BAD-MESSAGE, 300,000줄 넘음은 E-BIT-READ-FAILED, SQL은 허용 목록 글자 그대로만', () => {
    expectAc('AC-9714.2')
  })

  it('AC-11202.1 lastvisit SQL 이음: LastVisits↔AllVisits INNER HASH JOIN · 처방 INNER LOOP JOIN · 끝 LastRx LEFT HASH JOIN (spec list-sql-speed)', () => {
    expectAc('AC-11202.1')
  })

  it('AC-11202.2 lastvisit SQL: 이음 낱말 셋을 되돌리면 운영 판(dda9a3b0) 글과 한 글자도 같다', () => {
    expectAc('AC-11202.2')
  })

  it('AC-11202.3 같은 가짜 DB 답이면 마지막 내원 답은 지금과 같다 — AC-9714.1 · AC-9714.2 답 시험이 그대로 통과', () => {
    expectAc('AC-9714.1')
    expectAc('AC-9714.2')
  })
})
