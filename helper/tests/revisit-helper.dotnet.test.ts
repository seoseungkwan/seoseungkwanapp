// spec revisit-sync TASK-9: 도우미 윈도우 부분과 잇기(열쇠 창 · 진짜 HTTP · 등록 · SQL 허용 사슬).
// - C# Precheck.Core.Tests.Bit.RevisitHelper*: RevisitSql이 Bit/Sql.cs 허용 목록 사슬을 지나는지, 도우미 입구와 같은 표에 revisit.* 넷이 붙는지, 기록 줄
// - 윈도우 부분(RevisitKeyWindow · RevisitHttpTransport · RevisitHelperServices · Program.cs)은 net48이라 여기서는 글자로 보고 빌드만 한다.
//   그 동작 시험(helper/tests/Precheck.Windows.Tests/Revisit, 127.0.0.1 가짜 서버·실제 DPAPI·창 컨트롤)은 윈도우(Actions · 의원 PC)에서 돈다
// 진짜 리비짓·비트에 붙지 않는다(가짜 통로·가짜 DB, 지어낸 값만).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildDotnet, runDotnet } from './runDotnet'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const HELPER_SRC = path.join(ROOT, 'helper', 'src')
const HELPER_CSPROJ = path.join('helper', 'src', 'Precheck.Helper', 'Precheck.Helper.csproj')
const WINDOWS_TESTS_CSPROJ = path.join('helper', 'tests', 'Precheck.Windows.Tests', 'Precheck.Windows.Tests.csproj')
const WINDOWS_TESTS = path.join(ROOT, 'helper', 'tests', 'Precheck.Windows.Tests', 'Revisit', 'RevisitWindows.test.cs')

const FILTER = 'Precheck.Core.Tests.Bit.RevisitHelper'
let run: { code: number; output: string } = { code: -1, output: '' }

// 잠금 폴더는 이 PC의 모든 작업 폴더가 같이 쓴다. 다른 쪽 dotnet을 기다리는 시간까지 넉넉히 준다
beforeAll(() => {
  run = runDotnet(FILTER, { timeoutMs: 560_000 })
}, 580_000)

function lines(prefix: 'Passed' | 'Failed', ac: string): number {
  const escaped = ac.replace(/\./g, '\\.')
  return (run.output.match(new RegExp(`^\\s*${prefix} ${escaped}\\b`, 'gm')) ?? []).length
}

function tail(text: string): string {
  return text.split('\n').slice(-60).join('\n')
}

function expectAc(ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(lines('Failed', ac), tail(run.output)).toBe(0)
  expect(lines('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

/** C# 글에서 주석을 뺀 것(주석에 적힌 낱말로 지나지 않게) */
function code(...parts: string[]): string {
  return readFileSync(path.join(HELPER_SRC, ...parts), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

function count(text: string, part: string): number {
  return text.split(part).length - 1
}

// 기록·출력 길: 도우미 기록 줄은 Dispatcher가 (명령 이름, 오류 번호)만 남긴다. 윈도우 부분은 아무것도 적지 않는다
const LOGGING = /DiagnosticLog|Console\.|Debug\.|Trace\.|EventLog|File\.(?:Write|Append)|\.Write\(\s*null/

describe('REQ-9711 RevisitSql을 Bit/Sql.cs 허용 목록 사슬에 (C# RevisitHelperTests)', () => {
  it('AC-9711.4 Visits·Charts가 Sql.IsAllowed·ParametersOf·ReadOnlyGuard를 정해 둔 매개변수와 함께만 지나고, 밖의 글은 그대로 막힘, 색인 규칙·LEFT(PbsResNum,7)만', () => {
    expectAc('AC-9711.4')
  })

  it('AC-9711.4 Bit/Sql.cs 사슬 글자: IsAllowed와 ParametersOf에 Revisit.RevisitSql이 이어져 있다(청구 Sql.All은 그대로)', () => {
    const sql = code('Precheck.Core', 'Bit', 'Sql.cs')
    expect(sql).toContain('Revisit.RevisitSql.IsAllowed(sql)')
    expect(sql).toContain('Revisit.RevisitSql.ParametersOf(sql)')
    expect(sql).not.toMatch(/\[\s*Revisit\.RevisitSql\./)
  })
})

describe('REQ-9712 진짜 HTTP는 api.re-visit.kr만 (RevisitHttpTransport)', () => {
  it('AC-9712.5 RevisitHttpTransport는 IRevisitTransport: HttpWebRequest · TLS 1.2 · 넘김 따라가지 않음 · 60초, 보내기 전에 RevisitUrls.IsAllowed', () => {
    const source = code('Precheck.Windows', 'RevisitHttpTransport.cs')
    expect(source).toMatch(/class RevisitHttpTransport\s*:\s*IRevisitTransport/)
    expect(source).toContain('HttpWebRequest')
    expect(source).toContain('SecurityProtocolType.Tls12')
    expect(source).toContain('AllowAutoRedirect = false')
    expect(source).toContain('TimeSpan.FromSeconds(60)')
    const guard = source.indexOf('RevisitUrls.IsAllowed(request.Url)')
    expect(guard).toBeGreaterThan(-1)
    expect(source.indexOf('WebRequest.Create(')).toBeGreaterThan(guard)
    expect(source).toContain('RevisitErrors.Net')
    expect(source).not.toMatch(LOGGING)
  })

  it('AC-9712.5 윈도우 동작 시험(127.0.0.1 가짜 서버: 경로·머리·몸통·302·4xx/5xx·막은 주소·시간·연결 거절·TLS)이 있다', () => {
    const tests = readFileSync(WINDOWS_TESTS, 'utf8')
    expect(count(tests, 'DisplayName = "AC-9712.5')).toBeGreaterThanOrEqual(8)
    expect(tests).toContain('new RevisitHttpTransport(')
    expect(tests).not.toMatch(/https:\/\/api\.re-visit\.kr[^"]*"\s*\)\s*\.Send/)
  })
})

describe('REQ-9713 열쇠 창 · 열쇠 저장 · 등록 · 기록 줄', () => {
  it('AC-9713.1 RevisitKeyWindow는 IRevisitKeyWindow: STA · 맨 위 · 600 · 맑은 고딕 · 기본 단추 [취소] · 10분, 글은 Core RevisitPrompt 상수에서', () => {
    const source = code('Precheck.Windows', 'RevisitKeyWindow.cs')
    expect(source).toMatch(/class RevisitKeyWindow\s*:\s*IRevisitKeyWindow/)
    expect(source).toContain('Sta.Run(')
    expect(source).toContain('TopMost = true')
    expect(source).toContain('CancelButton = Cancel')
    expect(source).toContain('ActiveControl = Cancel')
    for (const name of ['Title', 'Width', 'Font', 'Intro', 'ClientIdLabel', 'SecretLabel', 'HospitalLabel', 'Note', 'Testing']) {
      expect(source, `RevisitPrompt.${name}`).toContain(`RevisitPrompt.${name}`)
    }
    expect(source).toContain('UseSystemPasswordChar = true')
    for (const label of ['"보기"', '"숨기기"', '"연결 시험"', '"저장"', '"취소"', '"고치기"']) expect(source).toContain(label)
    // 시안·명세 글은 Core 한 곳(RevisitPrompt · RevisitKeyForm)에서만 온다
    for (const copy of ['붙여 넣어 주세요', '아직 시험하지 않았어요', '연결됐어요', 'Client ID에서 읽', '10분 동안']) expect(source).not.toContain(copy)
    expect(source).toContain('.StatusLine')
    expect(source).toContain('.HospitalLine')
    expect(source).toContain('.CanSave')
    expect(source).not.toMatch(LOGGING)
  })

  it('AC-9713.1 윈도우 창 시험(제목·600·맑은 고딕·글·[보기]/[숨기기]·병원 번호 줄·시험 전 [저장] 막힘·칸 바꾸면 다시 막힘·10분)이 있다', () => {
    const tests = readFileSync(WINDOWS_TESTS, 'utf8')
    expect(count(tests, 'DisplayName = "AC-9713.1')).toBeGreaterThanOrEqual(8)
  })

  it('AC-9713.3 RevisitHelperServices: 도우미 저장 폴더 · 파일마다 DpapiProtector(entropy 둘) · 창 · 진짜 통로 · 넣기 잠금 · 시계', () => {
    const services = code('Precheck.Helper', 'Commands', 'RevisitHelperServices.cs')
    expect(services).toContain('HelperServices.DataDirectory()')
    expect(services).toContain('new RevisitKeyStore(')
    expect(services).toContain('new RevisitSentStore(')
    expect(services).toContain('new DpapiProtector(RevisitKeyStore.EntropyBytes)')
    expect(services).toContain('new DpapiProtector(RevisitSentStore.EntropyBytes)')
    expect(services).not.toMatch(/new DpapiProtector\(\s*\)/)
    expect(services).toContain('HelperServices.Create()')
    expect(services).toContain('new RevisitHttpTransport()')
    expect(services).toContain('new RevisitKeyWindow()')
    expect(services).toContain('new RevisitPushLock()')
    expect(services).toContain('new RevisitSystemClock()')
    expect(services).toContain('new RevisitThreadDelay()')
    expect(services).not.toMatch(LOGGING)
    const tests = readFileSync(WINDOWS_TESTS, 'utf8')
    expect(count(tests, 'DisplayName = "AC-9713.3')).toBeGreaterThanOrEqual(2)
  })

  it('AC-9713.5 Program.cs는 메시지 고리 전에 RevisitCommands.Register 한 줄로 revisit.* 넷을 붙이고, 기록은 log.Write(이름, 번호) · log.WriteStep(이름, 번호, 정해 둔 단계)뿐', () => {
    const program = code('Precheck.Helper', 'Program.cs')
    expect(program).toContain('using Precheck.Core.Revisit;')
    expect(count(program, 'RevisitCommands.Register(')).toBe(1)
    const register = program.indexOf('RevisitCommands.Register(dispatcher, RevisitHelperServices.Create())')
    expect(register).toBeGreaterThan(-1)
    expect(register).toBeLessThan(program.indexOf('MessageLoop.Run('))
    expect(program).toContain('new Dispatcher(table, log.Write, log.WriteStep)')
  })

  it('AC-9713.5 도우미 입구와 같은 표(embedded)에 revisit.* 넷이 모두 붙고 기록 줄은 (명령 이름, 오류 번호)뿐', () => {
    expectAc('AC-9713.5')
  })

  it('AC-9713.1 AC-9712.5 AC-9713.3 도우미(Program.cs · RevisitHelperServices)와 윈도우 시험(창 · 통로)이 net48로 빌드된다', () => {
    const helper = buildDotnet(HELPER_CSPROJ, { timeoutMs: 560_000 })
    expect(helper.code, tail(helper.output)).toBe(0)
    const windowsTests = buildDotnet(WINDOWS_TESTS_CSPROJ, { timeoutMs: 560_000 })
    expect(windowsTests.code, tail(windowsTests.output)).toBe(0)
  }, 1_200_000)
})
