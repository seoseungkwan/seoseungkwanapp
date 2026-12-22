// spec uis-helper TASK-2(REQ-18103 · 18104 · AC-18101.5): 일꾼이 의사랑 표 하나 · 처방 환자 줄을 받아 관으로 넘긴다.
// helper/tests/ErpAuto.Windows.Tests/Agent(C#, 시험용 운전기)를 한 번 돌린다 — 새 시험과 함께 ERP 마감 회차의 하던 시험도 모두 그대로여야 한다(AC-18104.4).
// 의사랑 화면을 만지는 자리는 여기서 못 돌리므로(가짜 의사랑은 돌리지 않음) 운전기 소스 글자로 본다
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const ON_WINDOWS = process.platform === 'win32'
let run = { code: -1, output: '' }

beforeAll(() => {
  if (!ON_WINDOWS) return
  const home = path.join(os.homedir(), '.dotnet', 'dotnet.exe')
  const result = spawnSync(
    existsSync(home) ? home : 'dotnet',
    // 일꾼 · 운전기는 x86이라 시험 호스트도 x86으로 띄운다
    [
      'test',
      path.join('helper', 'tests', 'ErpAuto.Windows.Tests'),
      '--filter',
      'FullyQualifiedName~ErpAuto.Windows.Tests.Agent',
      '--logger',
      'console;verbosity=normal',
      '--',
      'RunConfiguration.TargetPlatform=x86',
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 560_000,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_CLI_UI_LANGUAGE: 'en' },
    },
  )
  run = { code: result.status ?? -1, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}` }
}, 580_000)

const tail = () => run.output.split('\n').slice(-40).join('\n')
const count = (prefix: 'Passed' | 'Failed', ac: string) =>
  (run.output.match(new RegExp(`^\\s*${prefix} ${ac.replace('.', '\\.')}(?![0-9])`, 'gm')) ?? []).length

describe.skipIf(!ON_WINDOWS)('uis-helper TASK-2 C# 시험 (ErpAuto.Windows.Tests/Agent)', () => {
  it('AC-18104.4 ERP 마감 회차의 하던 시험까지 모두 지난다', () => {
    expect(run.code, tail()).toBe(0)
    expect(count('Passed', 'AC-17024.13'), tail()).toBeGreaterThan(0)
  })
  for (const [ac, title] of [
    ['AC-18101.5', '일꾼에 네트워크 코드가 없다'],
    ['AC-18103.1', '표 하나를 그 기간으로 받아 조각으로 넘긴다'],
    ['AC-18103.2', '정한 보고서 · 표만, ERP 회차는 여섯 표 그대로'],
    ['AC-18103.3', '기간이 틀리면 누르지 않고 거절'],
    ['AC-18103.4', 'pick은 검색 없이 줄 누르기'],
    ['AC-18103.5', '실패 · 멈춤 · 끊김 뒤 파일이 남지 않는다'],
    ['AC-18103.6', '사유 글 둘'],
    ['AC-18104.1', '왼쪽 표로 확인한 환자 줄만 넘긴다'],
    ['AC-18104.2', '정하지 못한 코드는 miss'],
    ['AC-18104.3', '볼 코드의 줄만'],
    ['AC-18104.4', '하루짜리 셈은 그대로'],
  ]) {
    it(`${ac} ${title}`, () => {
      expect(count('Failed', ac), tail()).toBe(0)
      expect(count('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail()}`).toBeGreaterThan(0)
    })
  }
})

describe('uis-helper TASK-2 운전기 소스 글자 (ErpAuto.Fstat)', () => {
  const code = (name: string) =>
    readFileSync(path.join(ROOT, 'helper', 'src', 'ErpAuto.Fstat', name), 'utf8')
      .replace(/\r\n/g, '\n')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/.*$/gm, '$1')
  const driver = () => code('FstatDriver.cs')
  /** public 메서드 하나의 글(닫는 괄호까지) */
  const method = (name: string) => {
    const found = new RegExp(`\\n    public [^\\n]* ${name}\\([\\s\\S]*?\\n    }\\n`).exec(driver())
    expect(found, name).not.toBeNull()
    return found?.[0] ?? ''
  }

  it('AC-18103.6 불러오기 길 셋만 불러오기 사유 글을 넣고 ERP 마감 길은 지금 글이 처음 값이다', () => {
    for (const name of ['Sheet', 'SheetRow', 'SheetSlip']) expect(method(name), name).toContain('FstatNames.PullReason')
    for (const name of ['Export', 'ExportSpan', 'Again', 'PickRow', 'RxExport']) expect(method(name), name).not.toContain('PullReason')
    expect(driver().match(/FstatNames\.PullReason/g)).toHaveLength(3)
    expect(driver()).toMatch(/string reason = FstatNames\.PrivacyReason/)
  })

  it('AC-18103.1 검색한 뒤 날짜 칸을 다시 보고, 다르면 엑셀을 누르지 않는다', () => {
    const receive = /private string Receive\([\s\S]*?\n    }\n/.exec(driver())?.[0] ?? ''
    const search = receive.indexOf('Search(s, main, pickers, from, to)')
    const again = receive.indexOf('OnDay(pickers, from, to)')
    expect(search).toBeGreaterThan(0)
    expect(again).toBeGreaterThan(search)
    expect(receive.indexOf('PressExcel(')).toBeGreaterThan(again)
  })

  it('AC-18103.4 pick은 검색 · 날짜 넣기 없이 줄 누르기(PressRow) 하나만 쓰고, 두 번 누르기 · 글쇠 넣기가 없다', () => {
    const row = method('SheetRow')
    expect(row).toContain('RowClicker.PressRow(')
    expect(row).not.toMatch(/Search\(|Conditions\(|TypeDate\(/)
    const all = `${driver()}\n${code('RowClicker.cs')}`
    expect(all).not.toMatch(/(?<!Get)DoubleClick(?!Time)|DBLCLK|KEYEVENTF|INPUT_KEYBOARD|SendKeys|VK_DOWN|VK_RETURN/)
    expect(all.match(/SendInput\(/g)).toHaveLength(1)
  })
})
