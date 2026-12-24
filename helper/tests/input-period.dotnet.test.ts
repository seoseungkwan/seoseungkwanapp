// 내원내역 날짜 저절로 맞추기(specs/input-period)의 C# 시험을 감싼다. 날짜 칸과 비트 화면은 가짜다.
// 진짜 윈도우 날짜 칸은 helper/tests/Precheck.Windows.Tests/Input/InputPeriod.test.cs가 GitHub 컴퓨터에서 보고, 실제 비트는 의원 PC에서만 안다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { LATEST_HELPER } from '../../src/lib/bridge/versions'
import { runDotnet } from './runDotnet'

const HELPER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (file: string) => readFileSync(path.join(HELPER, file), 'utf8')

let run: { code: number; output: string } = { code: -1, output: '' }

beforeAll(() => {
  run = runDotnet('InputPeriod', { timeoutMs: 560_000 })
}, 580_000)

function tail(text: string): string {
  return text.split('\n').slice(-60).join('\n')
}

function expectAc(ac: string) {
  const escaped = ac.replace(/\./g, '\\.')
  const count = (prefix: string) => (run.output.match(new RegExp(`^\\s*${prefix} ${escaped}\\b`, 'gm')) ?? []).length
  expect(run.code, tail(run.output)).toBe(0)
  expect(count('Failed'), tail(run.output)).toBe(0)
  expect(count('Passed'), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

describe('REQ-19101 첫 사람 앞에서 날짜 칸을 맞춘다 (C# InputPeriod)', () => {
  it('AC-19101.1 묶음 기간으로 한 번 맞추고 다시 읽은 뒤 이어서 넣는다', () => expectAc('AC-19101.1'))
  it('AC-19101.2 이미 담고 있거나 읽지 못하면 건드리지 않는다', () => expectAc('AC-19101.2'))
  it('AC-19101.3 못 맞추면 아무도 열지 않고 까닭을 붙여 멈춘다', () => expectAc('AC-19101.3'))
  it('AC-19101.4 고른 자리를 알아내 다른 자리만 넣는다', () => expectAc('AC-19101.4'))
  it('AC-19101.5 넣는 동안 시작이 끝보다 늦어지지 않는다', () => expectAc('AC-19101.5'))

  it('AC-19101.7 날짜를 맞추는 동안 [멈추기]를 누르면 멈춘다', () => expectAc('AC-19101.7'))

  it('AC-19101.6 그 칸에만 가는 키로 넣는다: 마우스 · 전체 키보드 · 남의 메모리 · 처방코드 칸을 쓰지 않는다', () => {
    const file = read('src/Precheck.Windows/UChartAutomation.cs')
    const start = file.indexOf('public string? SetListPeriod(')
    expect(start).toBeGreaterThan(0)
    const body = file.slice(start, file.indexOf('private static string? TextOfFirst', start))
    expect(body).toContain('SysDateTimePick32')
    expect(body).toContain('IsWindowEnabled(')
    expect(body).toContain('IsIconic(')
    expect(body).not.toMatch(/Mouse\.|Keyboard\.|SetForegroundWindow|VirtualAllocEx|txtOdrCod|chkOdrExcept|ClickButton|BM_CLICK/)
  })
})

describe('REQ-19102 안내 글과 판', () => {
  it('AC-19102.1 PC 확인 창은 날짜를 저절로 맞춘다고 한다', () => expectAc('AC-19102.1'))

  // 날짜 맞추기는 0.31.6부터 들어 있다. 0.31.7 다음 판 0.32.0(phone-memo)도 그대로 싣는다
  it('AC-19102.3 도우미 판은 0.31.6 다음 판 0.33.0이고 웹의 LATEST_HELPER와 같다', () => {
    expect(read('Directory.Build.props').match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe('0.33.0')
    expect(LATEST_HELPER).toBe('0.33.0')
  })
})
