// spec kakao-alimtalk TASK-9 · TASK-27: 도우미 윈도우 부분과 잇기(솔라피 진짜 HTTP · 열쇠 창 · 저장 · 두 실행 방식).
// - 윈도우 부분(SolapiHttpTransport · KakaoKeyWindow · KakaoHelperServices · Program.cs)은 net48이라 여기서는 글자로 보고 빌드만 한다(revisit-helper와 같은 방법).
//   그 동작 시험(helper/tests/Precheck.Windows.Tests/Kakao, 127.0.0.1 가짜 서버·실제 DPAPI·창 컨트롤)은 윈도우(Actions · 개발 PC)에서 돈다
// - Core 쪽 길(contact.targets kind kakao, 비트 SQL 사슬)은 protocol.dotnet.test.ts가, 열쇠·보내기 논리는 kakao-core.dotnet.test.ts가 본다
// 진짜 솔라피·비트에 붙지 않는다(가짜 서버, 지어낸 값만).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildDotnet } from './runDotnet'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const HELPER_SRC = path.join(ROOT, 'helper', 'src')
const HELPER_CSPROJ = path.join('helper', 'src', 'Precheck.Helper', 'Precheck.Helper.csproj')
const WINDOWS_TESTS_CSPROJ = path.join('helper', 'tests', 'Precheck.Windows.Tests', 'Precheck.Windows.Tests.csproj')
const WINDOWS_TESTS = path.join(ROOT, 'helper', 'tests', 'Precheck.Windows.Tests', 'Kakao')
const TRANSPORT_TESTS = path.join(WINDOWS_TESTS, 'KakaoTransport.test.cs')
const WINDOW_TESTS = path.join(WINDOWS_TESTS, 'KakaoKeyWindow.test.cs')

function tail(text: string): string {
  return text.split('\n').slice(-60).join('\n')
}

/** C# 글에서 주석을 뺀 것(주석에 적힌 낱말로 지나지 않게). 글자 안의 주소(https://)는 남긴다 */
function code(...parts: string[]): string {
  return readFileSync(path.join(HELPER_SRC, ...parts), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '')
}

function count(text: string, part: string): number {
  return text.split(part).length - 1
}

// 기록·출력 길: 도우미 기록 줄은 Dispatcher가 (명령 이름, 오류 번호)만 남긴다. 윈도우 부분은 아무것도 적지 않는다
const LOGGING = /DiagnosticLog|Console\.|Debug\.|Trace\.|EventLog|File\.(?:Write|Append)|\.Write\(\s*null/

describe('REQ-11313 솔라피 요청은 정해 둔 경로만 (SolapiHttpTransport)', () => {
  it('AC-11313.2 HttpWebRequest · TLS 1.2 · 넘겨주기 안 따라감 · 30초(SolapiApi.RequestTimeout), 보내기 전에 SolapiUrls.IsAllowed(방법, 주소), 저절로 다시 보내지 않음', () => {
    const source = code('Precheck.Windows', 'SolapiHttpTransport.cs')
    expect(source).toMatch(/class SolapiHttpTransport\s*:\s*ISolapiTransport/)
    expect(source).toContain('HttpWebRequest')
    expect(source).toContain('SecurityProtocolType.Tls12')
    expect(source).toContain('AllowAutoRedirect = false')
    expect(source).toContain('KeepAlive = false')
    expect(source).toContain('AllowWriteStreamBuffering = false')
    expect(source).toContain('MaxTime = SolapiApi.RequestTimeout')
    const guard = source.indexOf('SolapiUrls.IsAllowed(request.Method, request.Url)')
    expect(guard).toBeGreaterThan(-1)
    expect(source.indexOf('WebRequest.Create(')).toBeGreaterThan(guard)
    expect(count(source, '.GetResponse()')).toBe(1)
    // 주소는 Core SolapiUrls 한 곳에만 있다. 인증서 검사를 끄지 않는다
    expect(source).not.toMatch(/https?:\/\//)
    expect(source).not.toMatch(/ServerCertificateValidationCallback|ServerCertificateCustomValidation/)
    expect(source).not.toMatch(LOGGING)
  })

  it('AC-11313.2 윈도우 동작 시험(127.0.0.1 가짜 서버: 경로·머리·몸통·302·4xx/5xx·막은 주소·시간·끊김·두 번 안 보냄·TLS)이 있고 진짜 주소로 보내지 않는다', () => {
    const tests = readFileSync(TRANSPORT_TESTS, 'utf8')
    expect(count(tests, 'DisplayName = "AC-11313.2')).toBeGreaterThanOrEqual(12)
    expect(tests).toContain('PostIsNeverSentTwice')
    // 주소를 돌리지 않는 공개 만들기 길(진짜 솔라피로 감)은 시험에 없다
    for (const file of [TRANSPORT_TESTS, WINDOW_TESTS]) expect(readFileSync(file, 'utf8')).not.toContain('new SolapiHttpTransport()')
  })
})

describe('REQ-11325 채널 · 문구 읽기도 같은 통로 (SolapiUrls · SolapiHttpTransport)', () => {
  it('AC-11325.4 주소 글자는 SolapiUrls 한 곳에만 있고 쓰는 방법은 POST 하나(보내기) · GET뿐이다, 윈도우 통로 시험이 새 GET 넷과 막힌 주소를 본다', () => {
    const urls = code('Precheck.Core', 'Kakao', 'SolapiUrls.cs')
    expect(count(urls, 'https://')).toBe(1)
    expect(urls).toContain('"/kakao/v2/channels?limit=100"')
    expect(urls).toContain('"/kakao/v2/templates?limit=100"')
    expect(count(urls, '"POST"')).toBe(1)
    expect(urls).toContain('if (method == "POST") return url == Send;')
    expect(urls).not.toMatch(/"(?:PUT|PATCH|DELETE)"/)
    const api = code('Precheck.Core', 'Kakao', 'SolapiApi.cs')
    expect(api).not.toMatch(/https?:\/\/|\/kakao\/v/)
    const tests = readFileSync(TRANSPORT_TESTS, 'utf8')
    expect(count(tests, 'DisplayName = "AC-11325.4')).toBe(1)
    expect(tests).toContain('{ "DELETE", "https://api.solapi.com/kakao/v2/templates?templateId=KA01TP1&limit=1" }')
  })
})

describe('REQ-11323 카톡만 보내는 열쇠 (KakaoKeyWindow)', () => {
  it('AC-11323.2 창 글: 보내는 번호는 문자까지 보낼 때만(Core KakaoPrompt 한 곳), 빈 채 저장하는 윈도우 시험이 있다', () => {
    const form = code('Precheck.Core', 'Kakao', 'KakaoKeyForm.cs')
    expect(form).toContain('카톡만 보낼 열쇠면 보내는 번호를 비워 두세요. 문자까지 보낼 열쇠면 허용 IP에 이 PC 인터넷 주소를 꼭 넣어 주세요.')
    expect(form).toContain('SenderLabel = "보내는 번호 (문자까지 보낼 때만)"')
    expect(form).not.toContain('칸 네 개')
    expect(count(readFileSync(WINDOW_TESTS, 'utf8'), 'DisplayName = "AC-11323.2')).toBe(1)
  })
})

describe('REQ-11313 열쇠 넣기 창 (KakaoKeyWindow)', () => {
  it('AC-11313.1 KakaoKeyWindow는 IKakaoKeyWindow: STA · 맨 위 · 한 번에 하나(이름 붙은 잠금) · 기본 단추 [취소], 글은 Core KakaoPrompt 상수에서, 칸 논리는 KakaoKeyForm에서', () => {
    const source = code('Precheck.Windows', 'KakaoKeyWindow.cs')
    expect(source).toMatch(/class KakaoKeyWindow\s*:\s*IKakaoKeyWindow/)
    expect(source).toContain('Sta.Run(')
    expect(source).toContain('@"Local\\SeoseungkwanPrecheckHelper.Kakao.keyWindow"')
    expect(source).toContain('TopMost = true')
    expect(source).toContain('CancelButton = Cancel')
    expect(source).toContain('ActiveControl = Cancel')
    const prompts = ['Title', 'Width', 'Font', 'Intro', 'ApiKeyLabel', 'SecretLabel', 'SenderLabel', 'TestLabel', 'TestButton', 'SaveButton', 'CancelButton', 'Note', 'Testing']
    for (const name of prompts) expect(source, `KakaoPrompt.${name}`).toContain(`KakaoPrompt.${name}`)
    expect(count(source, 'UseSystemPasswordChar = true')).toBe(1)
    for (const label of ['"보기"', '"숨기기"']) expect(source).toContain(label)
    expect(source).toContain('new KakaoKeyForm()')
    expect(source).toContain('.StatusLine')
    expect(source).toContain('.CanSave')
    // 명세·시안 글은 Core 한 곳(KakaoPrompt)에서만 온다
    for (const copy of ['솔라피', '아직 시험하지', '남은 돈', '10분 동안', '보내는 번호', '시험 번호']) expect(source).not.toContain(copy)
    expect(source).not.toMatch(LOGGING)
  })

  it('AC-11313.1 윈도우 창 시험(제목·600·맑은 고딕·글·[보기]/[숨기기]·시험 전 [저장] 막힘·칸 바꾸면 다시 막힘·10분·한 번에 하나)이 있고 창을 실제로 띄우지 않는다', () => {
    const tests = readFileSync(WINDOW_TESTS, 'utf8')
    expect(count(tests, 'DisplayName = "AC-11313.1')).toBeGreaterThanOrEqual(10)
    expect(tests).not.toMatch(/ShowDialog\(|Application\.Run\(/)
  })
})

describe('REQ-11308 이 PC가 보내는 PC — 저장 · 잇기', () => {
  it('AC-11308.4 KakaoHelperServices: 도우미 저장 폴더 · 파일마다 DpapiProtector(entropy 넷, kakao-fu-send AC-15003.3의 kakao-live.dat 포함) · 창 · 진짜 통로 · 파일 잠금 · 시계', () => {
    const services = code('Precheck.Helper', 'Commands', 'KakaoHelperServices.cs')
    expect(services).toContain('HelperServices.DataDirectory()')
    for (const store of ['KakaoKeyStore', 'KakaoSentStore', 'KakaoPhoneStore', 'KakaoLiveStore']) {
      expect(services).toContain(`new ${store}(folder, new DpapiProtector(${store}.EntropyBytes))`)
    }
    expect(services).not.toMatch(/new DpapiProtector\(\s*\)/)
    for (const part of ['HelperServices.Create()', 'new SolapiHttpTransport()', 'new KakaoKeyWindow()', 'new KakaoLock()', 'new RevisitSystemClock()', 'new RevisitThreadDelay()']) {
      expect(services).toContain(part)
    }
    expect(services).not.toMatch(LOGGING)
    expect(count(readFileSync(WINDOW_TESTS, 'utf8'), 'DisplayName = "AC-11308.4')).toBeGreaterThanOrEqual(2)
  })

  it('AC-11308.1 두 실행 방식(크롬 확장이 켬 · 바로 잇기 창구 --serve) 모두 kakao가 이어진다: 같은 Program.NewDispatcher가 contact.targets에 카톡 이음을 넘기고 둘 다 그것을 쓴다', () => {
    const program = code('Precheck.Helper', 'Program.cs')
    expect(count(program, 'ContactCommands.RegisterTargets(')).toBe(1)
    const shared = program.slice(program.indexOf('static Dispatcher NewDispatcher('), program.indexOf('static int Main('))
    expect(shared).toContain('ContactCommands.RegisterTargets(dispatcher, HelperServices.Create(), KakaoHelperServices.Create());')
    const main = program.slice(program.indexOf('static int Main('))
    expect(main).toContain('NewDispatcher(table, log, HelloMode.Native, null)')
    expect(main.indexOf('NewDispatcher(')).toBeLessThan(main.indexOf('MessageLoop.Run('))
    expect(main).toContain('ServeHost.Run(args, log)')
    const host = code('Precheck.Helper', 'Serve', 'ServeHost.cs')
    expect(host).toContain('Program.NewDispatcher(table, log, HelloMode.Direct, onHello, signal)')
    // 창구 쪽이 contact.targets를 카톡 이음 없이 다시 붙이지 않는다
    expect(host).not.toContain('RegisterTargets(')
    // 기록 줄은 (명령 이름, 오류 번호)와 정해 둔 단계뿐
    expect(program).toContain('new Dispatcher(table, log.Write, log.WriteStep)')
  })

  it('AC-11308.1 AC-11313.1 AC-11313.2 도우미(Program.cs · KakaoHelperServices)와 윈도우 시험(창 · 통로)이 net48로 빌드된다', () => {
    const helper = buildDotnet(HELPER_CSPROJ, { timeoutMs: 560_000 })
    expect(helper.code, tail(helper.output)).toBe(0)
    const windowsTests = buildDotnet(WINDOWS_TESTS_CSPROJ, { timeoutMs: 560_000 })
    expect(windowsTests.code, tail(windowsTests.output)).toBe(0)
  }, 1_200_000)
})
