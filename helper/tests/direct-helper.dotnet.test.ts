// spec helper-direct TASK-6: 도우미 창구 모드(늘 켜짐 · 같은 사용자 · 비트 입력 이어 가기 · 크롬 창)를 감싼다.
// - C# Precheck.Core.Tests.Input.HostSignal*: 끊긴 뒤 30분 신호, bit.input이 끊겨도 끝까지(가짜 비트 화면)
// - C# Precheck.Windows.Tests.Serve: 127.0.0.1 실제 소켓 창구(hello · 403 · 바쁨 · 같은 사용자 · 번호 다시 잡기 · 끊김 뒤 이어 가기),
//   시작 프로그램 · 호스트 등록 고치기(시험용 레지스트리 키 · 임시 폴더), 크롬 창 내리기 판단(가짜 창), 하나만 잠금 · 다시 켜기 한도 · 숨겨 켜기.
//   윈도우에서만 돈다(이 PC). 진짜 Run 키 · 진짜 호스트 키 · 진짜 크롬 창은 건드리지 않는다.
// - Program.cs · Serve/ServeHost.cs · Commands/InputCommands.cs는 net48 exe라 글자로 보고 Release 빌드한다.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildDotnet, runDotnet, takeOverStaleLock } from './runDotnet'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const HELPER_SRC = path.join(ROOT, 'helper', 'src')
const HELPER_CSPROJ = path.join('helper', 'src', 'Precheck.Helper', 'Precheck.Helper.csproj')
const WINDOWS_TESTS = path.join('helper', 'tests', 'Precheck.Windows.Tests')
const LOCK = path.join(os.tmpdir(), 'precheck-dotnet.lock')
const ON_WINDOWS = process.platform === 'win32'

let core: { code: number; output: string } = { code: -1, output: '' }
let windows: { code: number; output: string } = { code: -1, output: '' }

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** runDotnet.ts와 같은 잠금 폴더 안에서 윈도우 시험 프로젝트를 돌린다(같은 PC의 다른 dotnet과 obj/bin이 부딪히지 않게) */
function runWindowsTests(filter: string, timeoutMs: number): { code: number; output: string } {
  const started = Date.now()
  for (;;) {
    try {
      mkdirSync(LOCK)
      writeFileSync(path.join(LOCK, 'pid.tmp'), String(process.pid))
      renameSync(path.join(LOCK, 'pid.tmp'), path.join(LOCK, 'pid'))
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    if (takeOverStaleLock(LOCK)) continue
    if (Date.now() - started > timeoutMs) throw new Error(`잠금 폴더 ${LOCK}을 ${timeoutMs}ms 동안 잡지 못했다`)
    sleep(250)
  }
  try {
    const dotnet = path.join(os.homedir(), '.dotnet', 'dotnet.exe')
    const result = spawnSync(
      dotnet,
      ['test', WINDOWS_TESTS, '--filter', `FullyQualifiedName~${filter}`, '--logger', 'console;verbosity=normal'],
      {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: Math.max(1_000, timeoutMs - (Date.now() - started)),
        maxBuffer: 64 * 1024 * 1024,
        env: {
          ...process.env,
          DOTNET_CLI_TELEMETRY_OPTOUT: '1',
          DOTNET_NOLOGO: '1',
          DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1',
          DOTNET_CLI_UI_LANGUAGE: 'en',
          VSLANG: '1033',
        },
      },
    )
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
    if (result.error) return { code: -1, output: `${output}\n${result.error.message}` }
    const code = result.status ?? -1
    // 거르기에 맞는 시험이 없으면 0으로 끝난다. 아무것도 시험하지 않은 것은 통과가 아니다
    if (code === 0 && /No test matches the given testcase filter/.test(output)) return { code: 1, output }
    return { code, output }
  } finally {
    rmSync(LOCK, { recursive: true, force: true })
  }
}

// 잠금 폴더는 이 PC의 모든 작업 폴더가 같이 쓴다. 다른 쪽 dotnet을 기다리는 시간까지 넉넉히 준다
beforeAll(() => {
  core = runDotnet('Precheck.Core.Tests.Input.HostSignal', { timeoutMs: 240_000 })
  if (ON_WINDOWS) windows = runWindowsTests('Precheck.Windows.Tests.Serve', 300_000)
}, 560_000)

function tail(text: string): string {
  return text.split('\n').slice(-60).join('\n')
}

function count(run: { output: string }, prefix: 'Passed' | 'Failed', ac: string): number {
  const escaped = ac.replace(/\./g, '\\.')
  return (run.output.match(new RegExp(`^\\s*${prefix} ${escaped}\\b`, 'gm')) ?? []).length
}

function expectAc(run: { code: number; output: string }, ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(count(run, 'Failed', ac), tail(run.output)).toBe(0)
  expect(count(run, 'Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

/** C# 글에서 주석을 뺀 것(주석에 적힌 낱말로 지나지 않게) */
function code(...parts: string[]): string {
  return readFileSync(path.join(HELPER_SRC, ...parts), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

describe('REQ-10803 비트 입력 중 끊겨도 끝까지 (C# Precheck.Core.Tests.Input.HostSignal*)', () => {
  it('AC-10803.1 창구 모드 신호는 끊긴 뒤 30분이 지나야 닫힘이고, bit.input은 끊겨도 남은 사람까지 넣는다(30분 넘으면 지금 사람까지)', () => {
    expectAc(core, 'AC-10803.1')
  })

  it('AC-017.9 네이티브 모드 신호는 지금처럼 표준 입력이 닫히면 곧바로 닫힘이다', () => {
    expectAc(core, 'AC-017.9')
  })
})

describe.runIf(ON_WINDOWS)('REQ-10801 · REQ-10802 · REQ-10803 창구 모드 윈도우 부분 (C# Precheck.Windows.Tests.Serve, 이 PC)', () => {
  it('AC-10801.1 127.0.0.1의 그 번호에서만 혼자 듣고, 번호를 남이 쓰면 E-DIRECT-PORT를 남기고 다시 잡아 보며, 손잡기 시간 한도가 있다', () => {
    expectAc(windows, 'AC-10801.1')
  })

  it('AC-10801.4 다른 윈도 사용자의 연결은 닫는다(TCP 표 PID → 토큰 SID), 이 프로세스의 연결은 통과한다', () => {
    expectAc(windows, 'AC-10801.4')
  })

  it("AC-10801.5 붙은 연결이 있으면 두 번째는 {v,id:'',type:'error',code:'E-BRIDGE-BUSY'}를 받고 닫히며, 세션 자리는 연결이 끝나면 풀린다", () => {
    expectAc(windows, 'AC-10801.5')
  })

  it('AC-10802.2 하나만: 잠금을 못 잡으면 바로 끝, 콘솔 창이면 숨겨 다시 켜고 끝, 죽으면 창구를 닫고 잠금을 놓은 뒤 숨겨 다시 켬(한 시간 3번)', () => {
    expectAc(windows, 'AC-10802.2')
  })

  it('AC-10802.3 시작 프로그램 값 · 크롬 호스트 등록 · 등록 파일이 없거나 다른 폴더면 지금 폴더로 다시 적는다(시험용 레지스트리 키)', () => {
    expectAc(windows, 'AC-10802.3')
  })

  it('AC-10803.1 창구 처리기는 연결이 끊겨도 끝까지 돌고 그 연결 신호에 끊김만 남는다(연결마다 새 신호 · 새 처리기 묶음)', () => {
    expectAc(windows, 'AC-10803.1')
  })

  it('AC-10803.2 명령이 올 때 맨 앞 창이 크롬이면 첫 진행 직전에 내리고 끝나면 올린다, 크롬이 아니면 아무 창도 건드리지 않는다', () => {
    expectAc(windows, 'AC-10803.2')
  })
})

describe('창구 모드 배선 (글자 · 빌드)', () => {
  it('AC-10802.2 Program.cs는 --serve면 네이티브 준비 전에 ServeHost.Run으로 가고, 네이티브 길은 그대로(확장이 창을 다룬다)', () => {
    const program = code('Precheck.Helper', 'Program.cs')
    expect(program).toMatch(/if \(ServeArgs\.IsServe\(args\)\) return ServeHost\.Run\(args, log\);/)
    expect(program.indexOf('ServeHost.Run(')).toBeLessThan(program.indexOf('new HostSignal()'))
    expect(program.indexOf('ServeHost.Run(')).toBeLessThan(program.indexOf('MessageLoop.Run('))
    expect(program).toContain('NewDispatcher(table, log, HelloMode.Native, null)')
    expect(program).toContain('Hello.Register(dispatcher, table, mode, onHello);')
    expect(program).not.toMatch(/BrowserWindow|DirectServer|HelloMode\.Direct/)
  })

  it('AC-10802.2 AC-10802.3 AC-10801.4 ServeHost는 하나만 잠금 · 콘솔 숨기기 · 시작 프로그램 고치기 · 같은 사용자 검사 · 숨긴 다시 켜기를 잇는다', () => {
    const host = code('Precheck.Helper', 'Serve', 'ServeHost.cs')
    expect(host).toContain('ServeArgs.Parse(args)')
    expect(host).toContain('HiddenStart.RelaunchIfConsole(exe, args, HiddenStart.ConsoleWindow, Environment.GetEnvironmentVariable, HiddenStart.Start)')
    expect(host).toContain('SingleInstance.TryAcquire(SingleInstance.ServeName)')
    expect(host).toContain('AutoStart.ForCurrentUser(table).Heal(exe)')
    expect(host).toMatch(/new DirectServer\(table, [^;]*sameUser: LoopbackPeer\.SameUser\)/)
    expect(host).toContain('new RestartBudget(')
    expect(host).toContain('HiddenStart.StartServe(exe)')
    expect(host).toContain('ServeRun.Run(')
    expect(host).not.toContain('Process.Start(')
  })

  it('AC-10803.1 AC-10803.2 창구 연결마다 창구 hello · 새 신호 · 크롬 창을 다루는 bit.input을 붙인다(네이티브와 같은 명령 표)', () => {
    const host = code('Precheck.Helper', 'Serve', 'ServeHost.cs')
    expect(host).toContain('Program.NewDispatcher(table, log, HelloMode.Direct, onHello, signal)')
    expect(host).toContain('ServeInputCommands.Register(dispatcher, signal, BrowserWindow.ForDesktop(), log.Write)')
    const input = code('Precheck.Helper', 'Commands', 'InputCommands.cs')
    expect(input).toContain('InputCommands.Register(dispatcher, ')
    expect(input).toContain('browser.LowerBefore(_ => new ProgressWindow())')
    expect(input).toContain('browser.CaptureBefore(() => WorkLock.TryAcquire(WorkLock.InputWaitOf(signal)))')
    expect(input).toMatch(/new InputServices\(\s*HelperServices\.Create\(\),\s*signal,/)
  })

  it('AC-10802.2 다시 켜기는 모두 창 없이(CreateNoWindow · UseShellExecute 끔), 도우미 csproj는 콘솔 exe 그대로다(네이티브 메시징 표준 입출력)', () => {
    const hidden = code('Precheck.Windows', 'Serve', 'HiddenStart.cs')
    expect(hidden).toContain('CreateNoWindow = true')
    expect(hidden).toContain('UseShellExecute = false')
    const csproj = readFileSync(path.join(ROOT, HELPER_CSPROJ), 'utf8')
    expect(csproj).toContain('<OutputType>Exe</OutputType>')
  })

  it('AC-10801.1 AC-10802.2 창구 모드까지 넣은 도우미가 x86 net48 Release로 빌드된다', () => {
    const build = buildDotnet(HELPER_CSPROJ, { timeoutMs: 400_000 })
    expect(build.code, tail(build.output)).toBe(0)
  }, 420_000)
})
