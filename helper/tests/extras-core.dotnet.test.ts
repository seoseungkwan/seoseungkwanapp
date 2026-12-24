// 청구메모와 함께 특정내역 · 상병 넣기(specs/dx-input TASK-1)의 C# 시험을 감싼다: 묶음 모양 · 비트 DB 확인 · 넣는 차례 · 끝 답 · 달 자료.
// 비트 화면은 가짜다. 실제 비트에서 들어가는지는 의원 PC에서만 안다.
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

let run: { code: number; output: string } = { code: -1, output: '' }

beforeAll(() => {
  run = runDotnet('InputExtras', { timeoutMs: 560_000 })
}, 580_000)

function tail(text: string): string {
  return text.split('\n').slice(-60).join('\n')
}

function expectAc(ac: string) {
  const escaped = ac.replace(/\./g, '\\.')
  const count = (prefix: string) => (run.output.match(new RegExp(`^\\s*${prefix} [^\\n]*${escaped}\\b`, 'gm')) ?? []).length
  expect(run.code, tail(run.output)).toBe(0)
  expect(count('Failed'), tail(run.output)).toBe(0)
  expect(count('Passed'), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

const CASES: [string, string][] = [
  ['AC-18504.3', 'claim.month가 의료급여 내원번호와 처방 단위 특정내역을 더한다'],
  ['AC-18505.1', '묶음 모양과 명령 표'],
  ['AC-18505.2', 'extraOnly는 메모 없이도 가고, 쓰다 멈춘 사람이면 멈춘다'],
  ['AC-18505.4', '확인 창은 수만 더한다'],
  ['AC-18506.1', '읽고 나서만 넣고, 메모가 끝난 사람만 넣는다'],
  ['AC-18506.2', '보호환자는 특정내역만 넣고 상병은 넣지 않는다'],
  ['AC-18506.3', '특정내역을 넣지 않는 네 까닭'],
  ['AC-18506.4', '상병을 넣지 않는 네 까닭'],
  ['AC-18506.5', '내원 하나만 읽는 SELECT'],
  ['AC-18506.6', '조회 모드면 넣지 않는다'],
  ['AC-18506.7', '비트에 있던 글을 먼저 남기고 바꾼다'],
  ['AC-18507.1', '처방 줄과 메뉴 고르기'],
  ['AC-18507.2', '특정내역 창 확인'],
  ['AC-18507.3', '넣은 뒤 DB로 확인한다'],
  ['AC-18507.4', '떠 있는 특정내역 창이면 멈춘다'],
  ['AC-18507.5', '전 판과 새 판 특정내역 창을 가른다'],
  ['AC-18507.6', '새 판 단추 글을 보고 누른다'],
  ['AC-18507.7', '원외처방 약의 특정내역도 읽는다'],
  ['AC-18508.1', '상병 표에서 멈추면 저장하지 않는다'],
  ['AC-18508.2', '[아니요]를 누르는 창과 환자 다시 확인'],
  ['AC-18508.3', '저장 뒤 DB로 확인한다'],
  ['AC-18508.4', '특정내역 다음에 상병'],
  ['AC-18509.1', '끝 답의 extras'],
  ['AC-18509.2', 'extraOnly는 메모 입력 기록을 바꾸지 않는다'],
]

describe('청구메모와 함께 특정내역 · 상병 넣기 (C# InputExtras)', () => {
  it.each(CASES)('%s %s', (ac) => expectAc(ac))

  // 진단 기록에 무엇이 실리나는 도우미 기록 규칙(LogCounts 숫자만 · Log 오류 번호만)과 같은 길을 쓴다. 새 코드가 기록을 부르지 않는지 본다
  it('AC-18509.4 새 코드는 진단 기록을 부르지 않는다', async () => {
    const { readdirSync, readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const dir = join(process.cwd(), 'helper/src/Precheck.Core/Input/Extras')
    for (const file of readdirSync(dir)) expect(readFileSync(join(dir, file), 'utf8'), file).not.toMatch(/\bLog\b|LogCounts|Console\.|Debug\.|Trace\.|File\./)
  })
})
