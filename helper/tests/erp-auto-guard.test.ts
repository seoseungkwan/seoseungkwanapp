// ERP 자동 마감 울타리(spec erp-auto TASK-8: AC-17021.1 · .2 · .4)를 소스 글자로 본다.
// - 다른 TASK가 아직 짓는 중이라 있는 폴더 · 파일만 glob으로 훑는다(없으면 볼 것이 없어 지나간다). 파일이 생기면 그때부터 막는다
// - 주석은 빼고 본다(설명 글에 '비밀번호를 두지 않는다' 같은 말이 있어도 되게). 한글 화면 글은 ASCII 무늬에 걸리지 않는다
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = path.join(ROOT, 'helper', 'src')

function rel(file: string): string {
  return path.relative(ROOT, file).split(path.sep).join('/')
}
function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    if (name === 'bin' || name === 'obj' || name === 'node_modules') continue
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}
/** helper/src/ErpAuto.* 폴더(있는 것만) */
function erpAutoProjects(): string[] {
  if (!existsSync(SRC)) return []
  return readdirSync(SRC)
    .filter((name) => /^ErpAuto\./.test(name))
    .map((name) => path.join(SRC, name))
    .filter((dir) => statSync(dir).isDirectory())
}
function filesOf(dirs: string[], ext: RegExp): string[] {
  return dirs.flatMap((dir) => walk(dir)).filter((f) => ext.test(f))
}
function text(file: string): string {
  return readFileSync(file).toString('utf8').replace(/^\uFEFF/, '')
}
/** C# 주석(// … , /* … *\/)을 뺀다. 글자 묶음 안의 // 는 남긴다 */
function csCode(src: string): string {
  let out = ''
  let i = 0
  while (i < src.length) {
    const c = src[i]
    const n = src[i + 1]
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++
    } else if (c === '/' && n === '*') {
      i = src.indexOf('*/', i + 2)
      i = i < 0 ? src.length : i + 2
    } else if (c === '"') {
      const verbatim = src[i - 1] === '@' || (src[i - 1] === '$' && src[i - 2] === '@')
      out += c
      i++
      while (i < src.length) {
        if (verbatim && src[i] === '"' && src[i + 1] === '"') {
          out += '""'
          i += 2
          continue
        }
        if (!verbatim && src[i] === '\\') {
          out += src.slice(i, i + 2)
          i += 2
          continue
        }
        out += src[i]
        if (src[i] === '"') {
          i++
          break
        }
        i++
      }
    } else if (c === "'") {
      const end = src.indexOf("'", i + (src[i + 1] === '\\' ? 3 : 2))
      const stop = end < 0 ? src.length : end + 1
      out += src.slice(i, stop)
      i = stop
    } else {
      out += c
      i++
    }
  }
  return out
}
/** 파일마다 무늬에 걸린 줄 */
function hits(files: string[], patterns: RegExp[]): string[] {
  const found: string[] = []
  for (const file of files) {
    const lines = csCode(text(file)).split(/\r?\n/)
    lines.forEach((line, at) => {
      for (const re of patterns) if (re.test(line)) found.push(`${rel(file)}:${at + 1} ${re} → ${line.trim()}`)
    })
  }
  return found
}

const NETWORK = [
  /\bSystem\.Net\.Http\b/,
  /\bHttpClient\b/,
  /\bHttpWebRequest\b/,
  /\bWebRequest\b/,
  /\bWebClient\b/,
  /\bSystem\.Net\.Sockets\b/,
  /\bTcpClient\b/,
  /\bTcpListener\b/,
  /\bUdpClient\b/,
  /\bSocket\b/,
  /\bClientWebSocket\b/,
  /\bHttpListener\b/,
  /\bWinHttp\w*/,
  /\bInternetOpen\w*/,
  /\bURLDownloadToFile\w*/,
]
const SECRET = [
  /password/i,
  /passwd/i,
  /\bpwd\b/i,
  /\bIsPassword\b/,
  /\bPasswordChar\b/,
  /\bUseSystemPasswordChar\b/,
  /\bSecureString\b/,
  /\bNetworkCredential\b/,
  /\bCred(Read|Write|Enumerate)\w*/,
  /\bProtectedData\b/,
  /\b(login|logon|user)_?(id|pw|pass)\b/i,
  /\btxt(Id|Pw|Pass|Pwd|User)\b/i,
]
const DB = [
  /\bSqlConnection\b/,
  /\bSqlCommand\b/,
  /\bOleDb\w+/,
  /\bOdbc\w+/,
  /\bSQLite\w*/i,
  /\bNpgsql\w*/,
  /\bExecuteNonQuery\b/,
  /\bDbConnection\b/,
]
const FILE_WRITE = [
  /\bFile\.(Write\w*|Create\w*|Delete|Move|Copy|Replace|Append\w*|Open(Write)?|SetAttributes)\b/,
  /\bDirectory\.(Create\w*|Delete|Move)\b/,
  /\bStreamWriter\b/,
  /\bFileMode\.(Create\w*|Append|OpenOrCreate|Truncate)\b/,
  /\bFileAccess\.(Write|ReadWrite)\b/,
  /\.OpenWrite\(/,
]
const REGISTRY_WRITE = [
  /\bCreateSubKey\w*\b/,
  /\bDeleteSubKey\w*\b/,
  /\bDeleteValue\b/,
  /\bReg(SetValue|CreateKey|DeleteKey|DeleteValue|SetKeyValue|DeleteTree|CopyTree|RestoreKey|LoadKey|SaveKey)\w*\b/,
  /\bOpenSubKey\([^)]*,\s*(true|RegistryKeyPermissionCheck\.ReadWriteSubTree|RegistryRights\.\w*Write)/,
  /\bRegistry\.SetValue\b/,
  /"reg(\.exe)?"|\breg(\.exe)?\s+(add|delete|import)\b/i,
]
const SCREENSHOT = [/\bCopyFromScreen\b/, /\bPrintWindow\b/, /\bBitBlt\b/, /\bCaptureScreen\b/, /\bCapture\.(Screen|Element|Rectangle)\b/]

describe('REQ-17021 울타리 — 트레이 네트워크', () => {
  it('AC-17021.1 1판 트레이(helper/src/ErpAuto.Tray) C#에는 HTTP · 소켓 코드가 없다(ERP는 브라우저가 감)', () => {
    const tray = path.join(SRC, 'ErpAuto.Tray')
    // 네트워크 코드가 있어도 되는 자리는 둘뿐이다(spec uis-helper design.md 2.4): 새 판 확인 · 이 PC 안 창구(127.0.0.1:47614)
    const OPEN = ['helper/src/ErpAuto.Tray/Run/Update/', 'helper/src/ErpAuto.Tray/Run/Door/']
    const files = filesOf([tray], /\.cs$/).filter((f) => !OPEN.some((dir) => rel(f).startsWith(dir)))
    expect(hits(files, NETWORK)).toEqual([])
    // csproj도 네트워크 묶음을 직접 부르지 않는다
    const projects = filesOf([tray], /\.csproj$/)
    for (const file of projects) expect(text(file), rel(file)).not.toMatch(/System\.Net\.Http|WebSocket|RestSharp|Flurl/)
  })

  it('AC-17021.1 일꾼 · 셈 · 운전기(ErpAuto.Agent · Core · Uis · Fstat) C#에도 네트워크 코드가 없다', () => {
    const dirs = ['ErpAuto.Agent', 'ErpAuto.Core', 'ErpAuto.Uis', 'ErpAuto.Fstat'].map((d) => path.join(SRC, d))
    expect(hits(filesOf(dirs, /\.cs$/), NETWORK)).toEqual([])
  })
})

describe('REQ-17021 울타리 — 모든 ErpAuto C# 소스', () => {
  const sources = () => filesOf(erpAutoProjects(), /\.cs$/)

  it('AC-17021.2 비밀번호 · 로그인 칸을 읽거나 넣는 코드가 없다', () => {
    expect(hits(sources(), SECRET)).toEqual([])
  })

  it('AC-17021.2 DB에 닿는 코드가 없다', () => {
    expect(hits(sources(), DB)).toEqual([])
  })

  it('AC-17021.2 의사랑 폴더(C:\\ysr2000)를 적은 파일에는 파일 쓰기 · 지우기 코드가 없다', () => {
    const touching = sources().filter((f) => /ysr2000/i.test(csCode(text(f))))
    expect(hits(touching, FILE_WRITE)).toEqual([])
  })

  it('AC-17021.2 레지스트리에 쓰는 코드가 없다(설치 스크립트의 오류 보고 빼기 줄만 예외)', () => {
    expect(hits(sources(), REGISTRY_WRITE)).toEqual([])
    // RegistryKey를 쓰는 파일은 SetValue를 부르지 않는다(읽기만)
    const reg = sources().filter((f) => /\bRegistry(Key)?\b/.test(csCode(text(f))))
    expect(hits(reg, [/\.SetValue\(/])).toEqual([])
  })

  it('AC-17021.2 설치 스크립트(helper/install-erp-auto/*.ps1 · *.cmd)의 레지스트리 자리는 오류 보고 빼기 셋뿐이다', () => {
    const dir = path.join(ROOT, 'helper', 'install-erp-auto')
    const scripts = walk(dir).filter((f) => /\.(ps1|cmd)$/i.test(f))
    expect(scripts.length, 'helper/install-erp-auto에 설치 스크립트가 있어야 한다').toBeGreaterThanOrEqual(3)
    const allowed = new Set([
      'HKLM:\\SOFTWARE\\Microsoft\\Windows\\Windows Error Reporting\\ExcludedApplications',
      'HKLM:\\SOFTWARE\\Microsoft\\Windows\\Windows Error Reporting\\LocalDumps\\ErpAutoAgent.exe',
      'HKLM:\\SOFTWARE\\Microsoft\\Windows\\Windows Error Reporting\\LocalDumps\\ErpAuto.exe',
    ])
    for (const file of scripts) {
      const code = text(file)
        .split(/\r?\n/)
        .filter((line) => !/^\s*(#|rem\b|::)/i.test(line))
        .join('\n')
      for (const m of code.matchAll(/(HK(?:LM|CU|CR|U|EY_[A-Z_]+)[:\\][^'"\r\n]*|Registry::[^'"\r\n]*)/g)) {
        expect(allowed.has(m[1]), `${rel(file)}: ${m[1]}`).toBe(true)
      }
      expect(code, rel(file)).not.toMatch(/\breg(\.exe)?\s+(add|delete|import)\b/i)
    }
  })

  it('AC-17021.2 화면 사진 API(CopyFromScreen · PrintWindow · BitBlt)를 쓰지 않는다', () => {
    expect(hits(sources(), SCREENSHOT)).toEqual([])
  })
})

describe('REQ-17021 울타리 — 일꾼이 싣는 것', () => {
  /** csproj의 ProjectReference를 따라간 전부(있는 것만) */
  function closure(start: string): string[] {
    const seen = new Set<string>()
    const todo = [start]
    while (todo.length > 0) {
      const file = todo.pop() as string
      if (seen.has(file) || !existsSync(file)) continue
      seen.add(file)
      for (const m of text(file).matchAll(/<ProjectReference\s+Include="([^"]+)"/g)) {
        todo.push(path.resolve(path.dirname(file), m[1].replace(/\\/g, '/')))
      }
    }
    return [...seen]
  }

  it('AC-17021.1 일꾼(ErpAuto.Agent)은 Precheck.Core.dll을 싣지 않는다 — 참조 사슬 어디에도 Precheck 프로젝트 · DLL이 없다', () => {
    const agent = path.join(SRC, 'ErpAuto.Agent', 'ErpAuto.Agent.csproj')
    for (const file of closure(agent)) {
      const csproj = text(file)
      expect(rel(file)).not.toMatch(/Precheck\./)
      expect(csproj, rel(file)).not.toMatch(/<ProjectReference\s+Include="[^"]*Precheck\.[^"]*"/)
      expect(csproj, rel(file)).not.toMatch(/<Reference\s+Include="Precheck\./)
      expect(csproj, rel(file)).not.toMatch(/<HintPath>[^<]*Precheck\.Core\.dll/)
      expect(csproj, rel(file)).not.toMatch(/<PackageReference\s+Include="System\.Net\.Http"/)
    }
    // 일꾼 소스도 Precheck.Core 어셈블리를 손으로 싣지 않는다(새 판 확인 파일은 소스로만 잇는다)
    const agentSrc = filesOf([path.join(SRC, 'ErpAuto.Agent')], /\.cs$/)
    expect(hits(agentSrc, [/Assembly\.(Load\w*|UnsafeLoadFrom)\b/, /"Precheck\.Core(\.dll)?"/])).toEqual([])
  })
})

describe('REQ-17021 울타리 — 결정 기록', () => {
  it('AC-17021.4 CLAUDE.md에 ADR-095 예외 한 줄이 있다', () => {
    const md = text(path.join(ROOT, 'CLAUDE.md'))
    const line = md.split(/\r?\n/).find((l) => l.startsWith('- 예외 (ADR-095): ERP 자동 마감(`specs/erp-auto`'))
    expect(line, 'CLAUDE.md의 ADR-095 줄').toBeDefined()
    expect(line).toContain('ErpAutoAgent.exe')
    expect(line).toContain('%ProgramData%\\Seoseungkwan\\ErpAuto\\out')
    expect(line).toContain('비밀번호는 두지 않고')
  })

  it('AC-18101.4 의사랑 도우미 결정(ADR-096~099)이 docs/ADR.md와 CLAUDE.md에 있다', () => {
    const adr = text(path.join(ROOT, 'docs', 'ADR.md'))
    for (const n of ['096', '097', '098', '099']) expect(adr).toMatch(new RegExp(`^### ADR-${n}: `, 'm'))
    const line = text(path.join(ROOT, 'CLAUDE.md')).split(/\r?\n/).find((l) => l.startsWith('- 예외 (ADR-096~099): 의사랑 도우미(`specs/uis-helper`'))
    expect(line, 'CLAUDE.md의 ADR-096~099 줄').toBeDefined()
    expect(line).toMatch(/127\.0\.0\.1:47614/)
    expect(line).toMatch(/서버에는 합계만/)
  })

  it('AC-17021.4 docs/ADR.md에 ADR-095이 있다', () => {
    const md = text(path.join(ROOT, 'docs', 'ADR.md'))
    expect(md).toMatch(/^### ADR-095: ERP 자동 마감/m)
  })
})

describe('AC-17008.3 우리 누르기를 사람 입력으로 보지 않는다', () => {
  it('AC-17008.3 트레이에 알리는 inputAt은 누르기(SendInput)보다 앞에서 적은 시각이다', () => {
    const clicker = csCode(text(path.join(SRC, 'ErpAuto.Fstat', 'RowClicker.cs')))
    const at = clicker.indexOf('sentAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()')
    expect(at).toBeGreaterThan(0)
    expect(clicker.indexOf('Native.SendInput(')).toBeGreaterThan(at)
    // 운전기는 누른 뒤의 시각을 따로 재지 않는다
    expect(csCode(text(path.join(SRC, 'ErpAuto.Fstat', 'FstatDriver.cs')))).not.toMatch(/UtcNow\.ToUnixTimeMilliseconds/)
  })
})
