// spec erp-auto TASK-4(REQ-17011 · REQ-17022): FStat 운전기(helper/src/ErpAuto.Fstat)와 가짜 FStat(helper/tests/FakeFStat)을 감싼다.
// - C# ErpAuto.Fstat.Tests(net48 · x86): 보고서 표 · 이름 목록 단위 시험 + 이 PC 화면에 가짜 FStat을 띄워 운전기를 돌리는 시험. 윈도우에서만 돈다
// - 소스 글자(AC-17011.9 · .5 · .12 · AC-17022.5): btnExcel2는 보고서 표의 4 · 6 줄에만, 메뉴 '환경설정' · '종료' · 다른 단추 이름 · 두 번 누르기 · 네트워크가 없다
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { takeOverStaleLock } from './runDotnet'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = path.join(ROOT, 'helper', 'src', 'ErpAuto.Fstat')
const TESTS = path.join('helper', 'tests', 'ErpAuto.Fstat.Tests')
const LOCK = path.join(os.tmpdir(), 'precheck-dotnet.lock')
/**
 * 화면에 가짜 FStat 창('통계-[가짜의원]')을 15분 넘게 띄우는 시험이라 켤 때만 돈다: FAKE_FSTAT=1
 * (2026-12-22 — 다른 일의 전체 시험에 섞여 사용자 화면에 자꾸 떴다. 소스 글자 시험은 늘 돈다)
 */
const FAKE_ON = process.platform === 'win32' && process.env.FAKE_FSTAT === '1'

type Run = { code: number; output: string }
let run: Run = { code: -1, output: '' }

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** runDotnet.ts와 같은 잠금 폴더 안에서 시험 프로젝트를 돌린다 */
function runTests(timeoutMs: number): Run {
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
    const result = spawnSync(dotnet, ['test', TESTS, '--logger', 'console;verbosity=normal'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: Math.max(1_000, timeoutMs - (Date.now() - started)),
      maxBuffer: 64 * 1024 * 1024,
      env: {
        ...process.env,
        PATH: `${path.join(os.homedir(), '.dotnet')}${path.delimiter}${process.env.PATH ?? ''}`,
        DOTNET_CLI_TELEMETRY_OPTOUT: '1',
        DOTNET_NOLOGO: '1',
        DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1',
        DOTNET_CLI_UI_LANGUAGE: 'en',
        VSLANG: '1033',
      },
    })
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
    if (result.error) return { code: -1, output: `${output}\n${result.error.message}` }
    return { code: result.status ?? -1, output }
  } finally {
    rmSync(LOCK, { recursive: true, force: true })
  }
}

// 화면 시험이 35개 남짓(하나 9~40초)이라 한 번 돌리는 데 15분 가까이 걸린다 — 잠금 기다림까지 넉넉히
beforeAll(() => {
  if (FAKE_ON) run = runTests(1_800_000)
}, 1_860_000)

function tail(text: string): string {
  return text.split('\n').slice(-60).join('\n')
}

function count(prefix: 'Passed' | 'Failed', ac: string): number {
  const escaped = ac.replace(/\./g, '\\.')
  return (run.output.match(new RegExp(`^\\s*${prefix} .*\\b${escaped}(?![0-9])`, 'gm')) ?? []).length
}

function expectAc(ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(count('Failed', ac), tail(run.output)).toBe(0)
  expect(count('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

/** 운전기 C# 글 전부(주석 뺌) */
function sources(): Map<string, string> {
  if (!existsSync(SRC)) throw new Error('helper/src/ErpAuto.Fstat 폴더가 없다')
  const files = new Map<string, string>()
  for (const name of readdirSync(SRC).filter((n) => n.endsWith('.cs'))) {
    const text = readFileSync(path.join(SRC, name), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/.*$/gm, '$1')
    files.set(name, text)
  }
  if (files.size === 0) throw new Error('운전기 C# 파일이 없다')
  return files
}

describe.skipIf(!FAKE_ON)('REQ-17011 · REQ-17022 (C# ErpAuto.Fstat.Tests, 가짜 FStat)', () => {
  for (const [ac, what] of [
    ['AC-17011.1', 'check: 판 · 화면 지문'],
    ['AC-17011.2', 'FStat 없음 · 로그인 창 → E-AUTO-UIS-LOGIN'],
    ['AC-17011.3', '화면 지문 다름 → 안 누르고 E-AUTO-UIS-SCREEN'],
    ['AC-17011.4', '보고서 1 ~ 6을 6절 차례로 받음'],
    ['AC-17011.5', '정해 둔 이름만 누름'],
    ['AC-17011.6', '모르는 창 → 안 누르고 E-AUTO-UIS-WINDOW'],
    ['AC-17011.7', '날짜 다시 읽기 다름 → E-AUTO-UIS-DATE-SET'],
    ['AC-17011.8', '멈추기 규칙 하나(취소 · 한도)'],
    ['AC-17011.9', '일일수입통계 btnExcel2 금지'],
    ['AC-17011.10', '저장 전 다시 읽기 · 사람 입력 · 파일 확인 · 덮어쓰기 물음 아니요'],
    ['AC-17011.11', '아래쪽 표 사유 창: 정한 글만 넣고 확인, 다른 때는 취소'],
    ['AC-17011.12', '줄 클릭 자리 x 60 · y 27 + 19k'],
    ['AC-17011.13', '의사랑 백업 알림: 안 누르고 사라질 때까지 기다림 · 30분 넘으면 E-AUTO-UIS-BACKUP'],
    ['AC-17011.15', '작게 내려간 주 창을 붙기 전에 되살림'],
    ['AC-17011.16', '저장 단계(save-open · save-name · save-press · save-read)'],
    ['AC-17011.18', '다른 프로그램이 잡고 있는 엑셀도 다 저장되면 받음'],
    ['AC-17022.2', '위 표 한 번 클릭으로 아래 표 다시 받기'],
    ['AC-17022.5', 'SendInput 한 번 · 두 번 누르기 없음 · 커서 되돌림 · 조건'],
  ] as const) {
    it(`${ac} ${what}`, () => expectAc(ac))
  }
})

describe('REQ-17011 · REQ-17022 소스 글자', () => {
  it('AC-17011.9 아래쪽 표 엑셀 단추(FstatGrid.Lower)는 보고서 표의 4 · 6 줄에만 있고 엑셀 단추는 그 표로만 고른다', () => {
    const lines = [...sources().entries()].flatMap(([name, text]) =>
      text.split('\n').filter((l) => l.includes('FstatGrid.Lower')).map((l) => `${name}: ${l.trim()}`),
    )
    const table = lines.filter((l) => l.includes('new FstatReport('))
    expect(table).toHaveLength(2)
    expect(table[0]).toMatch(/FstatReports\.cs: new FstatReport\(4,/)
    expect(table[1]).toMatch(/FstatReports\.cs: new FstatReport\(6,/)
    const all = [...sources().values()].join('\n')
    expect(all).not.toContain('btnExcel2')
    expect(all).toMatch(/new FstatReport\(1, "수입통계", "일일수입통계", "frmTwoGrid", FstatGrid\.Upper\)/)
  })

  it('AC-17011.5 메뉴 환경설정 · 종료와 다른 단추 이름을 부르지 않고 쓰는 패턴은 정해 둔 것뿐', () => {
    const all = [...sources().values()].join('\n')
    // btnAgo · btnNext는 날짜 칸 키 말이 안 될 때 날짜 맞추기에만 부른다(명세 고침 5, AC-17011.7)
    for (const bad of ['환경설정', '종료', 'btnOut', 'btnGraph', 'btnLarge', 'btnPrint', 'ckbAdd', 'FGridTwo', 'Keyboard', 'Toggle()']) {
      expect(all, bad).not.toContain(bad)
    }
    expect(all).not.toMatch(/\.Text\s*=|Enter\(|SendKeys|LegacyIAccessible|Patterns\.Text\b|\.Patterns\.Grid|\.Patterns\.Table/)
  })

  it('AC-17022.5 두 번 누르기가 없고 SendInput 한 곳에서만 누른다', () => {
    const all = [...sources().values()].join('\n')
    expect(all).not.toMatch(/(?<!Get)DoubleClick(?!Time)|mouse_event|Mouse\.Click|\.Click\(|DBLCLK/)
    expect(all.match(/SendInput\(/g) ?? []).toHaveLength(2) // 선언 하나 + 부르기 하나
    expect(all.match(/MOUSEEVENTF_LEFTDOWN/g)?.length).toBeGreaterThan(0)
  })

  it('AC-17011.12 FStat 표 창에 GetScrollBarInfo · SBM_ 말을 부르지 않는다(의원 PC에서 FStat이 AccessViolation)', () => {
    const all = [...sources().values()].join('\n')
    expect(all).not.toMatch(/GetScrollBarInfo|GetScrollInfo|SBM_|ScrollBar/)
  })

  it('AC-17011.5 답을 기다리는 창 말은 SendMessageTimeout(SMTO_ABORTIFHUNG, 2초)뿐이고 검색 조건 칸은 목록을 펼치지 않고 CB_SETCURSEL로 고른다', () => {
    const all = [...sources().values()].join('\n')
    expect(all).not.toMatch(/\bSendMessage\s*\(/)
    expect(all).toMatch(/SendMessageTimeout/)
    expect(all).toMatch(/SMTO_ABORTIFHUNG/)
    expect(all).toMatch(/MessageWaitMs\s*=\s*2000\b/)
    // FlaUI ComboBox.Select는 목록을 펼친 채 두고 Expand · Collapse는 진짜 마우스를 쓴다
    expect(all).not.toMatch(/\.Expand\(|\.Collapse\(|AsComboBox|ExpandCollapse/)
    for (const message of ['CB_FINDSTRINGEXACT', 'CB_SETCURSEL', 'CBN_SELCHANGE', 'GW_OWNER']) expect(all, message).toContain(message)
  })

  it('AC-17011.17 글 넣기 · 다시 읽기는 창 말이고 UIA Value로 쓰지 않으며, 단추는 Invoke 유무만으로 막지 않는다', () => {
    const all = [...sources().values()].join('\n')
    expect(all).not.toMatch(/SetValue\(/)
    // UIA Value는 검색 조건 칸 글을 읽을 때(ComboText) 한 줄에만
    expect(all.split('\n').filter((l) => l.includes('Patterns.Value'))).toHaveLength(1)
    expect(all).toMatch(/if \(combo\.Patterns\.Value\.IsSupported\) return combo\.Patterns\.Value\.Pattern\.Value\.ValueOrDefault/)
    // 파일 이름 칸 · 사유 칸 두 곳만 글을 넣는다
    expect(all.match(/Native\.SetText\(/g) ?? []).toHaveLength(2)
    expect(all).toContain('Native.SetText(edit, path)')
    expect(all).toContain('Native.SetText(box, _reason)')
    expect(all).toMatch(/!element\.Patterns\.Invoke\.IsSupported && Native\.ClassOf\(hwnd\)\.IndexOf\("BUTTON"/)
    // 다른 프로세스 메모리에 쓰는 날짜 읽기는 쓰지 않는다(AC-17011.7)
    expect(all).not.toMatch(/DTM_GETSYSTEMTIME/)
  })

  it('AC-17011.5 운전기는 네트워크를 쓰지 않는다', () => {
    const all = [...sources().values()].join('\n')
    expect(all).not.toMatch(/System\.Net|HttpClient|WebClient|Socket|WebRequest/)
  })
})
