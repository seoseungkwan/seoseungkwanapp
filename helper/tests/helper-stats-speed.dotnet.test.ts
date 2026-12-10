// 도우미 통계 읽기 속도(TASK-1, REQ-3401)의 C# 시험을 감싼다.
// 거르기 이름 SqlTests 하나로 StatsSqlTests·RevenueSqlTests·BitReadSpeedSqlTests·HelperStatsSpeedSqlTests·MoneyHashSqlTests를 한 번에 돌린다.
// AC-3401.3은 기존 사본 대조 시험 이름의 셋째 ID라서 줄 머리에 묶지 않고 찾는다.
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

// 기간 합계·날짜별 사본 대조 하나와 접수 줄 사본 대조 하나
const COPY_CHECKS = 2

let run: { code: number; output: string } = { code: -1, output: '' }

beforeAll(() => {
  run = runDotnet('SqlTests', { timeoutMs: 280_000 })
}, 300_000)

function count(prefix: 'Passed' | 'Failed', ac: string): number {
  const escaped = ac.replace(/\./g, '\\.')
  return (run.output.match(new RegExp(`^\\s*${prefix} .*\\b${escaped}\\b`, 'gm')) ?? []).length
}

function tail(text: string): string {
  return text.split('\n').slice(-40).join('\n')
}

function expectAc(ac: string) {
  expect(count('Failed', ac), tail(run.output)).toBe(0)
  expect(count('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

describe('REQ-3401 세 문장은 첫 내원 표를 해시 잇기로 한 번만 만든다 (C# *SqlTests)', () => {
  it('AC-3401.1 세 문장에 해시 잇기 글이 한 번씩 있고 힌트 없는 잇기·OPTION·;·주석은 없다', () => {
    expectAc('AC-3401.1')
  })

  it('AC-3401.2 그 밖의 비트 문장에는 HASH 낱말이 없다(정상수납 매출 셋 셋은 끝 OPTION (HASH JOIN) 한 번 말고는, AC-10041.5)', () => {
    expectAc('AC-3401.2')
  })

  it('AC-3401.3 사본 대조 두 시험이 모두 돌아, 상수는 사본에 두 바꿈만 더한 글과 맞는다', () => {
    expectAc('AC-3401.3')
    expect(count('Passed', 'AC-3401.3'), tail(run.output)).toBe(COPY_CHECKS)
  })

  it('AC-3401.4 세 문장의 매개변수 표가 그대로이고 허용 목록·관문을 지난다', () => {
    expectAc('AC-3401.4')
  })

  it('AC-3401.3 통계·매출 SQL 시험 전체가 실패 없이 끝난다', () => {
    expect(run.code, tail(run.output)).toBe(0)
  })
})

// spec stats-board TASK-5: 도우미 0.18.0 v7 새 문장(성별·상병·비급여 둘). 실제 11월 비트 크기 시간 재기는 의원 PC에서만 할 수 있어(이 서버에 비트 DB 없음),
// 여기서는 느려지는 모양이 없는지를 글자로 본다: 해시 힌트·감싼 칸 잇기·SQL 글자 바꾸기 없음, 이미 쓰는 잇기(접수 번호·환자 표 차트번호)만, 매개변수 SELECT 하나
describe('REQ-10018 v7 새 문장은 느려지는 모양 없이 관문을 지난다 (C# StatsSqlTests)', () => {
  it('AC-10018.5 새 문장은 매개변수를 받는 SELECT 하나이고 HASH(정상수납 비급여는 끝 OPTION (HASH JOIN) 한 번 말고는, AC-10041.5)·감싼 칸 잇기·REPLACE가 없으며 허용 목록·관문을 지난다', () => {
    expectAc('AC-10018.5')
    expect(run.code, tail(run.output)).toBe(0)
  })
})

// spec stats-board TASK-49: 도우미 0.18.1 정상수납 매출 셋(원장님·환자·비급여) 끝에 OPTION (HASH JOIN) 한 덩어리. 실측(의원 비트 DB, 아홉 문장 · 여섯 달 + 하루)은
// design.md §26에 적었다(줄마다 같음, 321초 → 8초). 여기서는 글자 · 매개변수 · 관문을 본다(C# MoneyHashSqlTests)
describe('REQ-10041 정상수납 매출 셋은 원본 사본 글 끝에 OPTION (HASH JOIN)만 단다 (C# MoneyHashSqlTests)', () => {
  it('AC-10041.1 정상수납 셋은 지금 글 + 끝 OPTION (HASH JOIN) 한 번이고(const HashHint) 그 밖의 HASH · OPTION · ; · 주석은 없다, 미수입금 셋은 그대로다', () => {
    expectAc('AC-10041.1')
  })

  it('AC-10041.2 정상수납 셋 밖의 통계 · 매출 · 수납 허용 문장에는 OPTION 낱말이 없다', () => {
    expectAc('AC-10041.2')
  })

  it('AC-10041.3 정상수납 셋의 매개변수 표 · 관문은 그대로이고 힌트를 뺀 옛 글은 관문을 지나지 못한다', () => {
    expectAc('AC-10041.3')
    expect(run.code, tail(run.output)).toBe(0)
  })
})

// spec new-stay TASK-1: stats.rows v8 새 문장(머문 시간 줄, OrcInf를 접수 번호로 찾는 하위 질의 하나). 2년 기간 실제 시간 재기는 의원 비트 DB에서만 할 수 있어
// (design.md '위험' — 느리면 r.OrcAccDte >= LEFT(@from,8) 조건만 더한다), 여기서는 느려지는 모양이 없는지를 글자로 본다(C# StatsSqlTests)
describe('REQ-10901 v8 머문 시간 줄 SQL은 느려지는 모양 없이 관문을 지난다 (C# StatsSqlTests)', () => {
  it('AC-10901.1 새 문장은 Visits 글 + SELECT 하나이고 매개변수만 받으며 HASH 힌트·OPTION·감싼 칸 잇기·OcmStrDtm이 없고 허용 목록·관문을 지난다', () => {
    expectAc('AC-10901.1')
    expect(run.code, tail(run.output)).toBe(0)
  })

  it('AC-10901.5 새 문장이 읽는 표는 OcmInf·DepMst·OrcInf뿐이고 환자 표(PbsInf)·금액 칸은 읽지 않는다', () => {
    expectAc('AC-10901.5')
  })
})
