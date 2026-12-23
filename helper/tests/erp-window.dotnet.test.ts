// spec erp-tab TASK-11(REQ-11415 · 11416 · 11418): 도우미가 ERP 창을 열고 채우기 프로그램을 넣는 C#을 감싼다.
// - C# Precheck.Core.Tests.Erp: 쪽지 다시 보기(웹과 같은 보기 파일), 넣는 글, 관으로 말하기(부를 이름 11개), 창 하나의 차례(가짜 크롬 · 가짜 시계), erp.open
// - C# Precheck.Windows.Tests.Erp: 크롬 · 엣지 찾기, 켜는 인자, 손잡이 안 물려주고 켜기(진짜 소켓 · 진짜 프로세스), 창 맡은 도우미와 부르는 쪽(진짜 이름 있는 관 ·
//   뮤텍스, 시험용 이름 · 가짜 브라우저). 윈도우에서만 돈다(이 PC). 진짜 크롬 · 진짜 ERP · 깔려 있는 도우미는 건드리지 않는다
//   — 진짜 크롬 확인은 손으로 돌리는 scripts/erp-window-try.ps1
// - Program.cs · UpdateLoop.cs · ErpHelperServices.cs는 net48 exe라 글자로 보고 Release 빌드한다
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { beforeAll, describe, expect, it } from 'vitest'
import { ERP_URL, readFillJob } from '../../src/lib/erp/fillJob'
import { buildDotnet, runDotnet, takeOverStaleLock } from './runDotnet'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const HELPER_SRC = path.join(ROOT, 'helper', 'src')
const HELPER_CSPROJ = path.join('helper', 'src', 'Precheck.Helper', 'Precheck.Helper.csproj')
const WINDOWS_TESTS = path.join('helper', 'tests', 'Precheck.Windows.Tests')
const CORE_OUT = path.join(ROOT, 'helper', 'tests', 'Precheck.Core.Tests', 'bin', 'Debug', 'net10.0')
const TRY_PS1 = path.join(ROOT, 'scripts', 'erp-window-try.ps1')
const LOCK = path.join(os.tmpdir(), 'precheck-dotnet.lock')
const ON_WINDOWS = process.platform === 'win32'

type Run = { code: number; output: string }
let core: Run = { code: -1, output: '' }
let windows: Run = { code: -1, output: '' }

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** runDotnet.ts와 같은 잠금 폴더 안에서 윈도우 시험 프로젝트를 돌린다(같은 PC의 다른 dotnet과 obj/bin이 부딪히지 않게) */
function runWindowsTests(filter: string, timeoutMs: number): Run {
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
  core = runDotnet('Precheck.Core.Tests.Erp', { timeoutMs: 240_000 })
  if (ON_WINDOWS) windows = runWindowsTests('Precheck.Windows.Tests.Erp', 300_000)
}, 560_000)

function tail(text: string): string {
  return text.split('\n').slice(-60).join('\n')
}

function count(run: Run, prefix: 'Passed' | 'Failed', ac: string): number {
  const escaped = ac.replace(/\./g, '\\.')
  return (run.output.match(new RegExp(`^\\s*${prefix} .*\\b${escaped}(?![0-9])`, 'gm')) ?? []).length
}

function expectAc(run: Run, ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(count(run, 'Failed', ac), tail(run.output)).toBe(0)
  expect(count(run, 'Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

/** C# 글에서 주석을 뺀 것(주석에 적힌 낱말로 지나지 않게). 글자 값 안의 https://는 남긴다 */
function code(...parts: string[]): string {
  const file = path.join(HELPER_SRC, ...parts)
  if (!existsSync(file)) throw new Error(`${path.relative(ROOT, file)} 파일이 없다`)
  return readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

/** ERP 창을 다루는 C# 파일 전부(이름 → 주석 뺀 글) */
function erpFiles(): Map<string, string> {
  const files = new Map<string, string>()
  for (const project of ['Precheck.Core', 'Precheck.Windows']) {
    const dir = path.join(HELPER_SRC, project, 'Erp')
    if (!existsSync(dir)) throw new Error(`${path.relative(ROOT, dir)} 폴더가 없다`)
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.cs'))) files.set(`${project}/${name}`, code(project, 'Erp', name))
  }
  files.set('Precheck.Helper/ErpHelperServices.cs', code('Precheck.Helper', 'Commands', 'ErpHelperServices.cs'))
  return files
}

describe('REQ-11415 · REQ-11416 · REQ-11418 (C# Precheck.Core.Tests.Erp)', () => {
  it('AC-11415.3 도우미가 쪽지를 같은 규칙(웹과 같은 보기 파일 · 개수 · 2MB)으로 다시 보고, 틀리면 창을 열지 않고 E-ERP-JOB이다', () => {
    expectAc(core, 'AC-11415.3')
  })

  it('AC-11416.1 맞는 쪽지면 창을 열고 {v:1, opened:true, browser}로 답한다. 느린 화면은 열린 것이고 못 넣으면 E-ERP-OPEN이다', () => {
    expectAc(core, 'AC-11416.1')
  })

  it('AC-11416.2 창을 못 여는 번호(E-ERP-NO-BROWSER)가 그대로 답이 된다', () => {
    expectAc(core, 'AC-11416.2')
  })

  it('AC-11416.3 브라우저와는 관(0 글자로 끊는 JSON)으로만 말하고 깨진 글을 견딘다', () => {
    expectAc(core, 'AC-11416.3')
  })

  it('AC-11416.4 신호 통로 · 프로그램은 화면과 떨어진 자리에만 넣고 ERP 주소가 아니면 첫 줄에서 끝난다', () => {
    expectAc(core, 'AC-11416.4')
  })

  it('AC-11416.5 채우는 중이면 E-ERP-BUSY, 화면이 새로 열리거나 · 떠나거나 · 탭이 닫히면 신호 없이도 풀린다', () => {
    expectAc(core, 'AC-11416.5')
  })

  it('AC-11416.6 drop · 30분(채우는 중에는 세지 않음) 뒤 프로그램을 빼고, 창이 닫히면 남는 것이 없다', () => {
    expectAc(core, 'AC-11416.6')
  })

  it('AC-11416.8 부를 수 있는 이름은 11개뿐이고 답 · 기록에 쪽지가 없다', () => {
    expectAc(core, 'AC-11416.8')
  })

  it('AC-11418.2 erp-fill.js가 도우미 안에 실려 있고 저장소 파일과 글자가 같다', () => {
    expectAc(core, 'AC-11418.2')
    const embedded = readFileSync(path.join(CORE_OUT, 'erp-fill-embedded.out.js'), 'utf8')
    expect(embedded).toBe(readFileSync(path.join(HELPER_SRC, 'Precheck.Core', 'Erp', 'erp-fill.js'), 'utf8'))
  })
})

describe('REQ-17013 ERP 자동 마감이 쓰는 auto 길 (C# Precheck.Core.Tests.Erp, spec erp-auto TASK-3)', () => {
  it('AC-17013.1 옵션 없는 Build(job)는 지금 글자 그대로, Open(job, options)는 회차마다 auto 글을 넣고 앞으로 가져오지 않는다', () => {
    expectAc(core, 'AC-17013.1')
  })

  it('AC-17013.2 report: 모양(상태 일곱 · 셈 다섯 · 정해 둔 까닭)을 읽는다', () => {
    expectAc(core, 'AC-17013.2')
  })

  it('AC-17013.3 report:면 Reported로 알리고 프로그램을 지우며, 모양이 아니면 버린다', () => {
    expectAc(core, 'AC-17013.3')
  })

  it('AC-17021.3 ERP 창 C#이 부르는 CDP 이름은 그대로 11개이고, report 읽기는 파일 · 기록에 쓰지 않는다', () => {
    const files = erpFiles()
    const called = [...files.values()].flatMap((text) => [...text.matchAll(/"((?:Browser|Target|Page|Runtime)\.[A-Za-z]+)"/g)].map((m) => m[1]))
    const events = ['Runtime.bindingCalled', 'Runtime.executionContextsCleared', 'Runtime.executionContextDestroyed', 'Target.detachedFromTarget']
    expect([...new Set(called)].filter((m) => !events.includes(m))).toHaveLength(11)
    const report = files.get('Precheck.Core/ErpReport.cs')
    expect(report).toBeDefined()
    expect(report).not.toMatch(/\bFile\.|StreamWriter|Console\.|Trace\.|Debug\.|\blog\b/i)
    expect(files.get('Precheck.Core/ErpWindow.cs')).toMatch(/if \(options\?\.Auto != true\) Call\("Page\.bringToFront", null, tab\);/)
  })
})

describe('REQ-11416 C#이 만든 글을 Node로 돌려 본다', () => {
  const out = (name: string) => readFileSync(path.join(CORE_OUT, name), 'utf8')

  it('AC-11416.4 따옴표 · 역슬래시 · U+2028 · </script가 든 쪽지도 같은 쪽지로 풀리고, 신호 통로는 그 자리의 sskErpFill이다', () => {
    const script = out('erp-fill-script.out.js')
    const job = JSON.parse(out('erp-fill-script.out.json')) as { hospital: string }
    const channel = () => {}
    const world: Record<string, unknown> = { location: { origin: new URL(ERP_URL).origin }, sskErpFill: channel }
    vm.runInNewContext(script, world)

    const got = world.got as { job: unknown; channel: unknown }
    expect(JSON.parse(JSON.stringify(got.job))).toEqual(job)
    expect(job.hospital).toContain('</script>')
    expect(job.hospital).toContain('\u2028\u2029')
    expect(readFillJob(job)).toEqual(job)
    expect(got.channel).toBe(channel)
  })

  it.each(['https://example.test', 'http://erp.minesolution.com', 'https://erp.minesolution.com.example.test', 'null'])(
    'AC-11416.4 다른 주소(%s)에서는 쪽지를 풀지도 않는다',
    (origin) => {
      const world: Record<string, unknown> = { location: { origin } }
      vm.runInNewContext(out('erp-fill-script.out.js'), world)
      expect(world).toEqual({ location: { origin } })
    },
  )

  it('AC-11416.4 진짜 프로그램을 실은 글도 문법이 맞고 이름을 밖에 남기지 않는다', () => {
    const script = out('erp-fill-whole.out.js')
    expect(() => new vm.Script(script)).not.toThrow()
    const world: Record<string, unknown> = { location: { origin: 'https://example.test' } }
    vm.runInNewContext(script, world)
    expect(Object.keys(world)).toEqual(['location'])
  })
})

describe.runIf(ON_WINDOWS)('REQ-11416 ERP 창 윈도우 부분 (C# Precheck.Windows.Tests.Erp, 이 PC)', () => {
  it('AC-11416.1 창 맡은 도우미를 따로 켜 넘기고, 듣는 소켓을 물려주지 않아 자식이 살아 있어도 같은 번호를 다시 연다', () => {
    expectAc(windows, 'AC-11416.1')
  })

  it('AC-11416.2 크롬 → 엣지 차례로 찾아 도우미 전용 자리로 열고, 크롬이 안 되면 엣지, 둘 다 안 되면 E-ERP-NO-BROWSER다', () => {
    expectAc(windows, 'AC-11416.2')
  })

  it('AC-11416.3 두 프로그램 사이 관으로만 말한다: 손잡이 둘만 넘기고, 이름 있는 관은 이 사용자 · 이 로그인만, 포트 인자 없음', () => {
    expectAc(windows, 'AC-11416.3')
  })

  it('AC-11416.9 가려지거나 내려간 ERP 창의 시계를 크롬이 늦추지 않게 켠다', () => {
    expectAc(windows, 'AC-11416.9')
  })

  it('AC-11416.5 채우는 중이면 부르는 쪽까지 E-ERP-BUSY다', () => {
    expectAc(windows, 'AC-11416.5')
  })

  it('AC-11416.6 창을 닫으면 창 맡은 도우미도 끝나고, 쪽지를 60초 안에 못 받으면 켜지 않고 끝난다', () => {
    expectAc(windows, 'AC-11416.6')
  })

  it('AC-11416.7 창이 열려 있는 동안만 열림(뮤텍스)으로 보인다', () => {
    expectAc(windows, 'AC-11416.7')
  })

  it('AC-11416.8 창 맡은 도우미의 기록은 명령 이름과 오류 번호뿐이다', () => {
    expectAc(windows, 'AC-11416.8')
  })

  it('AC-11415.3 창 맡은 도우미도 쪽지를 다시 본다', () => {
    expectAc(windows, 'AC-11415.3')
  })
})

describe('REQ-11416 배선 · 울타리 (글자 · 빌드)', () => {
  it('AC-11416.1 Program.cs는 --erp면 다른 준비 전에 ErpWindowHost.Run으로 가고(바꿀 수 있는 값은 저장 자리와 기록뿐), erp.open을 한 번 붙인다', () => {
    const program = code('Precheck.Helper', 'Program.cs')
    expect(program).toContain('if (ErpWindowHost.IsErp(args)) return ErpWindowHost.Run(HelperServices.DataDirectory(), log.Write);')
    expect(program.indexOf('ErpWindowHost.Run(')).toBeLessThan(program.indexOf('new HostSignal()'))
    expect(program.split('ErpCommands.Register(dispatcher, ErpHelperServices.Create());').length - 1).toBe(1)
    expect(code('Precheck.Helper', 'Commands', 'ErpHelperServices.cs')).toContain('new ErpWindowLauncher(')
  })

  it('AC-11416.7 UpdateLoop는 ERP 창이 열려 있으면 웹 연결이 있는 것처럼 바꾸기를 미룬다', () => {
    const loop = code('Precheck.Helper', 'Serve', 'UpdateLoop.cs')
    expect(loop).toContain('HasActiveSession = () => server.HasActiveSession || ErpWindowHost.IsOpen()')
  })

  it('AC-11416.1 AC-11416.3 프로그램 켜기는 CleanProcess(CreateProcess) 한 곳뿐이다: Process.Start · HiddenStart를 쓰지 않고 물려줄 손잡이를 정한다', () => {
    const files = erpFiles()
    for (const [name, text] of files) expect(text, name).not.toMatch(/(?<![A-Za-z])Process\.Start\(|ProcessStartInfo|HiddenStart/)
    const creators = [...files].filter(([, text]) => /\bCreateProcess\b/.test(text)).map(([name]) => name)
    expect(creators).toEqual(['Precheck.Windows/CleanProcess.cs'])
    const clean = files.get('Precheck.Windows/CleanProcess.cs')!
    expect(clean).toMatch(/0x00020002/)
    expect(clean).toMatch(/0x08000000/)
  })

  it('AC-11416.3 AC-11416.8 ERP 창 C#에는 포트 인자 · 네트워크 듣기 · 쿠키 · 저장소 · 화면 읽기 부르기가 없다', () => {
    for (const [name, text] of erpFiles()) {
      expect(text, name).not.toMatch(/remote-debugging-port|remote-allow-origins|TcpListener|HttpListener|WebRequest|HttpClient/)
      expect(text, name).not.toMatch(/\b(?:Network|Storage|DOMStorage|IndexedDB|DOM|DOMSnapshot|Fetch|Input|Accessibility)\.[a-z]\w+"/)
      expect(text, name).not.toMatch(/Runtime\.(?:evaluate|callFunctionOn|getProperties)|Page\.(?:captureScreenshot|getResourceContent|printToPDF)/)
    }
    // 부르는 이름은 CdpClient 목록 한 곳에서 거른다
    const called = [...erpFiles().values()].flatMap((text) => [...text.matchAll(/"((?:Browser|Target|Page|Runtime)\.[A-Za-z]+)"/g)].map((m) => m[1]))
    const events = ['Runtime.bindingCalled', 'Runtime.executionContextsCleared', 'Runtime.executionContextDestroyed', 'Target.detachedFromTarget']
    expect([...new Set(called)].filter((m) => !events.includes(m)).sort()).toEqual([
      'Browser.getVersion',
      'Page.addScriptToEvaluateOnNewDocument',
      'Page.bringToFront',
      'Page.enable',
      'Page.navigate',
      'Page.removeScriptToEvaluateOnNewDocument',
      'Runtime.addBinding',
      'Runtime.enable',
      'Target.attachToTarget',
      'Target.createTarget',
      'Target.getTargets',
    ])
  })

  it('AC-11416.4 여는 주소는 웹과 같은 ERP_URL 하나이고, 도우미 명령 · 실행 인자 · 환경 변수로 바꿀 길이 없다', () => {
    const files = erpFiles()
    const addresses = [...files.values()].flatMap((text) => text.match(/https?:\/\/[^"\s]*/g) ?? [])
    expect(addresses).toEqual([new URL(ERP_URL).origin])
    expect(code('Precheck.Core', 'Erp', 'FillScript.cs')).toContain('public const string ClosingUrl = Origin + "/h/closing";')
    // 주소 · 글을 바꿔 끼우는 자리(ErpWindowParts)는 시험과 scripts/erp-window-try.ps1만 쓴다
    const helper = [code('Precheck.Helper', 'Program.cs'), files.get('Precheck.Helper/ErpHelperServices.cs')!, code('Precheck.Helper', 'Serve', 'UpdateLoop.cs')]
    for (const text of helper) expect(text).not.toMatch(/ErpWindowParts|ErpWindowHostParts|ErpLauncherParts|\bUrl\b/)
    for (const [name, text] of files) expect(text, name).not.toMatch(/GetCommandLineArgs|ConfigurationManager/)
    const setters = [...files].filter(([, text]) => /\bUrl\s*=[^=>]/.test(text.replace(/public string Url \{ get; set; \} = FillScript\.ClosingUrl;/, '')))
    expect(setters.map(([name]) => name)).toEqual([])
  })

  it('AC-11416.6 AC-11416.8 쪽지를 파일에 적지 않고(파일 쓰기 없음), 기록에는 erp.open(폰으로 채우기는 erp.fill)과 오류 번호만 넘긴다', () => {
    for (const [name, text] of erpFiles()) {
      expect(text, name).not.toMatch(/File\.(?:Write|Append|Create|Open)|StreamWriter|FileStream|Console\.|Trace\.|Debug\./)
    }
    const host = code('Precheck.Windows', 'Erp', 'ErpWindowHost.cs')
    const logs = [...host.matchAll(/Log\??(?:\.Invoke)?\(([^)]*)\)/g)].map((m) => m[1])
    expect(logs.length).toBeGreaterThan(0)
    for (const args of logs) expect(args).toMatch(/^(?:ErpCommands\.OpenName|ErpFillCommands\.FillName), (?:code|ErpErrors\.\w+|null)$/)
  })

  it('AC-11416.2 scripts/erp-window-try.ps1은 손으로만 돌리고(시험 · 명령 · CI 어디서도 부르지 않음) 실제 ERP에 붙지 않는다', () => {
    const script = readFileSync(TRY_PS1, 'utf8')
    // 여는 주소는 이 PC 안 가짜 서버, 프로그램 안의 진짜 주소는 가짜 주소로 바꾸고 남아 있으면 던진다
    expect(script).not.toContain('minesolution')
    expect(script).toContain('Url = erp.Origin + "/h/closing"')
    expect(script).toContain('"http://127.0.0.1:" + Port')
    expect(script).toContain('.Replace(FillScript.Origin, erp.Origin)')
    expect(script).toContain('if (script.Contains(FillScript.Origin)) throw')
    // 이름으로 모두 끄지 않는다: 이 시험의 임시 자리로 켠 것만
    expect(script.match(/Stop-Process[^\n]*/g)).toEqual([expect.stringContaining('Stop-Process -Id $id')])
    expect(script).not.toMatch(/taskkill|PrecheckHelper['"]?\s*\|/)
    expect(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).not.toContain('erp-window-try')
    expect(readFileSync(path.join(ROOT, '.github', 'workflows', 'helper.yml'), 'utf8')).not.toContain('erp-window-try')
  })

  it('AC-11416.1 AC-11418.2 ERP 창까지 넣은 도우미가 x86 net48 Release로 빌드되고, 옆에 erp-fill.js가 따로 나오지 않는다(zip에 새 파일 없음)', () => {
    const build = buildDotnet(HELPER_CSPROJ, { timeoutMs: 400_000 })
    expect(build.code, tail(build.output)).toBe(0)
    const bin = path.join(HELPER_SRC, 'Precheck.Helper', 'bin', 'Release', 'net48')
    const files = readdirSync(bin)
    expect(files).toContain('PrecheckHelper.exe')
    expect(files.filter((name) => /erp|fill|\.js$/i.test(name))).toEqual([])
    expect(readFileSync(path.join(bin, 'Precheck.Core.dll')).includes(Buffer.from('erp-fill/src/main.ts'))).toBe(true)
  }, 420_000)
})
