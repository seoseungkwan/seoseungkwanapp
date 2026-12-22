// spec helper-direct TASK-9: 도우미 새 판 받기 · 바꾸기 · 되돌리기(design.md 7.2 윈도 부분 · 7.3)를 감싼다.
// - C# Precheck.Windows.Tests.Update: 받기(가짜 관 · 127.0.0.1 가짜 HTTP 서버, 넘겨주기 hop마다 허용 host · 5번 · 크기 한도),
//   알아보기 차례(가짜 시계: 2분 · 6시간 · hello 1시간, hello를 막지 않음), 바꾸기 · 되돌리기(임시 폴더의 가짜 설치 폴더 · 가짜 켜기,
//   복사 중간 실패 · 준비됨 신호 없음), 진짜 파일(돌고 있는 exe 이름 바꾸기) · 준비됨 이벤트 · 하나만 잠금 놓기/다시 잡기.
//   윈도우에서만 돈다(이 PC). 진짜 네트워크 · 진짜 설치 폴더 · 진짜 레지스트리는 쓰지 않는다.
// - Serve/UpdateLoop.cs · Serve/ServeHost.cs는 net48 exe라 글자로 보고 Release 빌드한다.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildDotnet, takeOverStaleLock } from './runDotnet'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const HELPER_SRC = path.join(ROOT, 'helper', 'src')
const HELPER_CSPROJ = path.join('helper', 'src', 'Precheck.Helper', 'Precheck.Helper.csproj')
const WINDOWS_TESTS = path.join('helper', 'tests', 'Precheck.Windows.Tests')
const LOCK = path.join(os.tmpdir(), 'precheck-dotnet.lock')
const ON_WINDOWS = process.platform === 'win32'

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
  if (ON_WINDOWS) windows = runWindowsTests('Precheck.Windows.Tests.Update', 400_000)
}, 420_000)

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

describe.runIf(ON_WINDOWS)('REQ-10808 새 판 알아보기 — 윈도 부분 (C# Precheck.Windows.Tests.Update, 이 PC)', () => {
  it('AC-10808.1 켜진 지 2분, 그 뒤 6시간마다, hello 때 마지막 확인이 1시간 넘었으면 알림 파일을 읽고(hello는 막지 않음) 그 시각을 data\\update-state.json에 적는다', () => {
    expectAc(windows, 'AC-10808.1')
  })

  it('AC-10808.4 https 허용 host 넷만, 넘겨주기는 손으로 hop마다 같은 검사 · 5번까지, 알림 파일 64KB · zip 20MB, 60초, User-Agent PrecheckHelper/<판>', () => {
    expectAc(windows, 'AC-10808.4')
  })
})

describe.runIf(ON_WINDOWS)('REQ-10810 새 판으로 바꾸기 (C# Precheck.Windows.Tests.Update, 이 PC)', () => {
  it('AC-10810.1 웹 연결이 있거나 일 잠금(Local\\SeoseungkwanPrecheckHelper.Work)을 바로 못 잡으면 바꾸지 않고 10분 뒤 다시(다시 받지 않음)', () => {
    expectAc(windows, 'AC-10810.1')
  })

  it('AC-10810.2 창구 닫기 → 하나만 잠금 놓기 → *.old 이름 바꾸기 → 새 파일 → --serve --after-update --ready로 창 없이 켜기 → 30초 안 준비됨 신호면 끝, 새 도우미가 1분 뒤 *.old · update\\ 지우기', () => {
    expectAc(windows, 'AC-10810.2')
  })

  it('AC-10810.3 복사 중간 실패 · 켜기 실패 · 준비됨 신호 없음이면 새 도우미를 끄고 *.old를 되돌리고 잠금 · 창구를 다시 잡고 24시간 건너뛴다', () => {
    expectAc(windows, 'AC-10810.3')
  })

  it('AC-10810.4 바꾸기 · 되돌리기 · 지우기 모두 data\\ · logs\\ · 등록 파일 · 설치 폴더 밖을 건드리지 않는다', () => {
    expectAc(windows, 'AC-10810.4')
  })
})

describe('새 판 배선 (글자 · 빌드)', () => {
  it('AC-10808.1 ServeHost는 창구를 연 뒤 새 판 고리를 켜고(Started) 창구 연결마다 hello 뒤 새 판 확인을 단다', () => {
    const host = code('Precheck.Helper', 'Serve', 'ServeHost.cs')
    expect(host).toContain('new UpdateLoop(exe, options, serveLock, log)')
    expect(host).toContain('Started = updates.Start')
    expect(host).toMatch(/new DirectServer\(table, signal => NewSession\(table, signal, log, updates\.OnHello\)/)
    expect(host).toContain('Program.NewDispatcher(table, log, HelloMode.Direct, onHello, signal)')
    expect(host).not.toContain('Process.Start(')
  })

  it('AC-10810.2 AC-10810.3 하나만 잠금은 놓았다 다시 잡을 수 있는 칸(ServeLockSlot)으로 ServeRun에 넘긴다', () => {
    const host = code('Precheck.Helper', 'Serve', 'ServeHost.cs')
    expect(host).toContain('new ServeLockSlot(() => SingleInstance.TryAcquire(SingleInstance.ServeName))')
    expect(host).toContain('AcquireLock = serveLock.Acquire')
  })

  it('AC-10808.1 AC-10808.4 UpdateLoop는 진짜 HTTP 관 · data\\update-state.json · 도우미 안 공개 열쇠 · 지금 판으로 알아보기를 켠다', () => {
    const loop = code('Precheck.Helper', 'Serve', 'UpdateLoop.cs')
    expect(loop).toContain('new UpdateDownloader(new UpdateHttpTransport())')
    expect(loop).toContain('new UpdateStateFile(HelperServices.DataDirectory())')
    expect(loop).toContain('PublicKey = UpdateKey.PublicKey()')
    expect(loop).toContain('CurrentVersion = HelperVersion.Value')
    expect(loop).toContain('new UpdateAgent(')
    expect(loop).toMatch(/\.Start\(\);/)
    expect(loop).not.toContain('Process.Start(')
  })

  it('AC-10810.1 AC-10810.2 AC-10810.3 UpdateLoop는 바꾸기에 창구 · 일 잠금 · 하나만 잠금 · 창 없는 켜기를 잇고, 준비되면 이 도우미를 끝낸다', () => {
    const loop = code('Precheck.Helper', 'Serve', 'UpdateLoop.cs')
    expect(loop).toContain('HasActiveSession = () => server.HasActiveSession')
    expect(loop).toContain('TryWorkLock = () => WorkLock.TryAcquire(TimeSpan.Zero)')
    expect(loop).toContain('StopListening = server.Stop')
    expect(loop).toContain('StartListening = server.Start')
    expect(loop).toContain('ReleaseServeLock = serveLock.Release')
    expect(loop).toMatch(/ReacquireServeLock = \(\) => serveLock\.Reacquire\(/)
    expect(loop).toContain('Launch = UpdateProcess.Start')
    expect(loop).toContain('new UpdateApplier(install, new UpdateFiles(), ')
    expect(loop).toContain('Environment.Exit(ServeRun.ExitOk)')
    const work = code('Precheck.Core', 'Input', 'WorkLock.cs')
    expect(work).toContain('public const string MutexName = @"Local\\SeoseungkwanPrecheckHelper.Work";')
    expect(work).toContain('public static WorkLock? TryAcquire(TimeSpan wait) => TryAcquire(wait, MutexName);')
  })

  it('AC-10810.2 AC-10810.4 새 판으로 켜진 도우미(--after-update)는 창구가 들은 뒤 준비됨 신호를 켜고 1분 뒤 설치 폴더의 옛 파일만 지운다', () => {
    const loop = code('Precheck.Helper', 'Serve', 'UpdateLoop.cs')
    expect(loop).toContain('options.AfterUpdate')
    expect(loop).toContain('AfterUpdate.SignalWhenListening(() => server.IsListening, ')
    expect(loop).toContain('AfterUpdate.CleanupDelay')
    expect(loop).toContain('AfterUpdate.Cleanup(install, new UpdateFiles())')
    expect(loop).toContain('Path.GetDirectoryName(exe)')
  })

  it('AC-10810.2 새 판 바꾸기까지 넣은 도우미가 x86 net48 Release로 빌드된다', () => {
    const build = buildDotnet(HELPER_CSPROJ, { timeoutMs: 400_000 })
    expect(build.code, tail(build.output)).toBe(0)
  }, 420_000)
})
