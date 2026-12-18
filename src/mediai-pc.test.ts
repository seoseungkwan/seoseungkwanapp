import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// AI 컴퓨터 켜기 파일 (specs/mediai REQ-13004 AC-13004.6, design.md 9절 'AI 컴퓨터 켜기', ADR-079).
// 비개발자 관리자가 AI로 쓸 윈도우 컴퓨터에서 AI컴퓨터-켜기.cmd를 두 번 누르면 start.ps1이 Ollama · 모델 · 바로 가기 · 엣지 창을 차례로 본다.
// 여기서는 글자와 바이트(CRLF · BOM), 윈도우 파워셸 5.1 문법만 본다. 켜기 파일을 실행하지 않는다(이 PC의 Ollama · 환경 변수 · 시작 프로그램을 건드리지 않음)

const DIR = join(process.cwd(), 'tools/mediai-pc')
const CMD = 'AI컴퓨터-켜기.cmd'
const PS1 = join(DIR, 'start.ps1')
// 사이트의 정식 주소(commands.json origin). 로그인이 이 주소에 저장되므로 AI 컴퓨터 창도 같은 주소로 연다. 옛 주소로 열면 로그인한 뒤에도 로그인 화면이 나온다(2026-12-14)
const SITE = (JSON.parse(readFileSync('src/lib/bridge/commands.json', 'utf8')) as { origin: string }).origin
const BOM = Buffer.from([0xef, 0xbb, 0xbf])

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const bytesOf = (name: string) => readFileSync(join(DIR, name))
const textOf = (name: string) => strict.decode(bytesOf(name)).replace(/^\uFEFF/, '')
const cmd = () => textOf(CMD)
const ps1 = () => textOf('start.ps1')
const readme = () => textOf('README.md')
// 주석 줄을 뺀 파워셸 글(주석에 적은 낱말은 하는 일이 아니다)
const code = () =>
  ps1()
    .split(/\r?\n/)
    .filter((line) => !/^\s*#/.test(line))
    .join('\n')
// try { … } 안, 곧 차례대로 도는 몸통
const body = () => {
  const src = code()
  const at = src.lastIndexOf('\ntry {')
  expect(at).toBeGreaterThan(0)
  return src.slice(at)
}
const inOrder = (text: string, parts: readonly string[]) => {
  let from = 0
  for (const part of parts) {
    const at = text.indexOf(part, from)
    expect(at, `'${part}'가 차례에 없다`).toBeGreaterThanOrEqual(0)
    from = at + part.length
  }
}

describe('AC-13004.6 AI컴퓨터-켜기.cmd', () => {
  it('AC-13004.6: 폴더에는 켜기 파일 둘과 README 하나뿐이다', () => {
    expect(readdirSync(DIR).map((name) => name.normalize('NFC')).sort()).toEqual([CMD, 'README.md', 'start.ps1'].sort())
  })

  it('AC-13004.6: 줄 끝은 모두 CRLF이고 BOM이 없는 UTF-8이다(명령 창이 첫 줄부터 읽는다)', () => {
    const bytes = bytesOf(CMD)
    expect(bytes.subarray(0, 3).equals(BOM)).toBe(false)
    const raw = strict.decode(bytes)
    expect(raw.endsWith('\r\n')).toBe(true)
    expect(raw.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
  })

  it('AC-13004.6: 시스템 정책을 바꾸지 않고 이번 한 번만 -ExecutionPolicy Bypass로, 같은 폴더의 start.ps1을 윈도우 파워셸로 부른다', () => {
    const calls = cmd()
      .split('\r\n')
      .filter((line) => /powershell/i.test(line))
    expect(calls).toEqual(['"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1"'])
    expect(cmd()).not.toMatch(/runas|setx|reg add|Set-ExecutionPolicy/i)
  })

  it('AC-13004.6: 압축을 풀지 않고 눌러 start.ps1이 없으면 파워셸을 부르기 전에 압축을 풀라고 알리고, 파워셸이 막혀도 글을 남기며, 두 때 모두 창이 바로 닫히지 않는다', () => {
    inOrder(cmd(), ['if not exist "%~dp0start.ps1" goto unzip', 'powershell.exe', 'if "%errorlevel%"=="0" exit /b 0', '켜지 못했어요', 'pause', ':unzip', '압축을 먼저 풀어 주세요', 'pause'])
    expect(cmd().match(/^pause/gm)).toHaveLength(2)
  })

  it('AC-13004.6: 한글은 chcp 65001 다음 줄에만 있다(명령 창 글자가 깨지지 않게)', () => {
    let ready = false
    for (const line of cmd().split('\r\n')) {
      if (line.startsWith('chcp 65001')) ready = true
      if (line.startsWith(':')) ready = false
      if (/[^\x20-\x7e]/.test(line)) expect(ready, line).toBe(true)
    }
  })
})

describe('AC-13004.6 start.ps1 — 파일 모양', () => {
  it('AC-13004.6: BOM이 있는 UTF-8이다(윈도우 파워셸 5.1은 BOM이 없으면 한글을 깨진 글자로 읽는다)', () => {
    const bytes = bytesOf('start.ps1')
    expect(bytes.subarray(0, 3).equals(BOM)).toBe(true)
    expect(bytes.subarray(3, 6).equals(BOM)).toBe(false)
    expect(ps1()).toMatch(/[가-힣]/)
    expect(ps1()).not.toContain('\uFFFD')
  })

  it.runIf(process.platform === 'win32')('AC-13004.6: 윈도우 파워셸 5.1 문법 검사에 틀린 곳이 없다(실행하지 않음)', { timeout: 60_000 }, () => {
    const script =
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8; $tokens = $null; $errors = $null; ' +
      '[void][System.Management.Automation.Language.Parser]::ParseFile($env:MEDIAI_PS1, [ref]$tokens, [ref]$errors); ' +
      '"$($PSVersionTable.PSVersion.Major) errors=$($errors.Count)"; $errors | ForEach-Object { "$($_.Extent.StartLineNumber): $($_.Message)" }'
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', env: { ...process.env, MEDIAI_PS1: PS1 } })
    expect(r.error).toBeUndefined()
    expect(r.stdout.trim()).toBe('5 errors=0')
  })

  it('AC-13004.6: 파워셸 7에만 있는 문법(?? · ?. · && · 삼항)을 쓰지 않는다', () => {
    expect(code()).not.toMatch(/\?\?|\?\.|&&|\|\|/)
  })
})

describe('AC-13004.6 start.ps1 — 하는 일', () => {
  it('AC-13004.6: 차례는 Ollama 찾기 → 우리 사이트 허락 → 메모리 쌓기 끄기 → Ollama 켜기 → 모델 받기 → 바로 가기 → 엣지 창이다', () => {
    inOrder(body(), ['Find-Ollama', 'Find-Edge', 'Set-Origin', 'Set-CacheLimit', 'Enable-Ollama', 'Install-Models', 'Save-Starter', 'Open-Window'])
  })

  it('AC-13004.6: Ollama가 없으면 받는 곳(ollama.com/download)을 알리고 멈춘다', () => {
    expect(body()).toMatch(/if \(-not \$ollama\) \{\s*Stop-WithReason "[^"]*ollama\.com\/download[^"]*"\s*\}/)
  })

  it('AC-13004.6: OLLAMA_ORIGINS에는 우리 사이트 하나만 더하고(별표 없음) 있던 값을 이어 붙이며, 이 사용자의 환경 변수에만 적는다', () => {
    const src = code()
    expect(src).toContain(`$SiteOrigin = '${SITE}'`)
    expect(src).toMatch(/\$items -notcontains \$SiteOrigin/)
    expect(src).toMatch(/\$items -join ','/)
    // 컴퓨터에 적는 환경 변수는 둘뿐이고 모두 이 사용자 것이다
    const writes = src.match(/SetEnvironmentVariable\([^)]*\)/g)
    expect(writes).toEqual(["SetEnvironmentVariable('OLLAMA_ORIGINS', $next, 'User')", "SetEnvironmentVariable('LLAMA_ARG_CACHE_RAM', $CacheRam, 'User')"])
    expect(src).not.toMatch(/OLLAMA_ORIGINS[^\n]*\*/)
    // 다시 켜는 Ollama가 새 값을 물려받게 이 창의 값도 바꾼다
    expect(src).toContain('$env:OLLAMA_ORIGINS = $next')
    expect(src.indexOf('$env:OLLAMA_ORIGINS = $next')).toBeLessThan(src.indexOf('Start-Ollama'))
  })

  it('AC-13004.6: LLAMA_ARG_CACHE_RAM은 정해 둔 값이 없을 때만 0으로 적고(질문마다 앞 글을 메모리에 쌓지 않음), 있던 값은 그대로 둔다', () => {
    const src = code()
    expect(src).toContain("$CacheRam = '0'")
    const at = src.indexOf('function Set-CacheLimit {')
    expect(at).toBeGreaterThan(0)
    const fn = src.slice(at, src.indexOf('\n}', at))
    inOrder(fn, [
      "GetEnvironmentVariable('LLAMA_ARG_CACHE_RAM', 'User')",
      '$env:LLAMA_ARG_CACHE_RAM = $current',
      'return $false',
      "[Environment]::SetEnvironmentVariable('LLAMA_ARG_CACHE_RAM', $CacheRam, 'User')",
      // 다시 켜는 Ollama가 새 값을 물려받게 이 창의 값도 바꾼다
      '$env:LLAMA_ARG_CACHE_RAM = $CacheRam',
      'return $true',
    ])
  })

  it('AC-13004.6: 두 값을 모두 정한 뒤 Ollama를 한 번만 켠다(앞 값이 바뀌어도 뒤 값을 건너뛰지 않고, 둘 다 바뀌어도 다시 켜기는 한 번)', () => {
    inOrder(body(), ['$originChanged = Set-Origin\n', '$cacheChanged = Set-CacheLimit\n', 'Enable-Ollama $ollama ($originChanged -or $cacheChanged)'])
    expect(body().match(/Enable-Ollama/g)).toHaveLength(1)
    expect(body()).not.toMatch(/Stop-Ollama|Start-Ollama/)
  })

  it("AC-13004.6: 값이 그대로면 Ollama를 다시 켜지 않고, 다시 켤 때는 이 윈도우 로그인의 'ollama app.exe'와 'ollama.exe'만 끈 뒤 'ollama app.exe'를 켠다", () => {
    const src = code()
    expect(src).toMatch(/if \(\$next -ceq \$current\) \{ return \$false \}/)
    expect(src).toMatch(/if \(-not \$Changed\) \{/)
    const stops = src.match(/Get-Process -Name [^\n]*/g) ?? []
    expect(stops).toHaveLength(1)
    expect(stops[0]).toContain('SessionId -eq $session')
    expect(src).toMatch(/foreach \(\$name in 'ollama app', 'ollama'\)/)
    expect(src).toMatch(/Start-Process -FilePath \(Join-Path \$Folder 'ollama app\.exe'\)/)
    expect(src).not.toMatch(/taskkill|Stop-Service|Restart-Computer/i)
  })

  it('AC-13004.6: 모델 둘(qwen3.5:4b · bge-m3)은 없을 때만 받고, 오래 걸린다고 알리며, 끊기면 다시 누르라고 알린다', () => {
    const src = code()
    expect(src).toContain("$DefaultModel = 'qwen3.5:4b'")
    expect(src).toContain("$models = @($safe.model, 'bge-m3')")
    expect(src).toContain('/api/tags')
    expect(src).toMatch(/if \(\$need\.Count -eq 0\) \{ return \}/)
    inOrder(src, ['if ($need.Count -eq 0) { return }', '오래 걸려요', "'ollama.exe') pull $model", 'if ($LASTEXITCODE -ne 0)', '인터넷', '다시 눌러 주세요'])
  })

  it("AC-13004.6: start.ps1을 %LOCALAPPDATA%\\MediAi에 복사하고, 시작 프로그램과 바탕화면의 'MediAi 켜기' 바로 가기가 그 복사본을 가리킨다(압축 푼 폴더를 지워도 됨)", () => {
    const src = code()
    expect(src).toContain("$Place = Join-Path $env:LOCALAPPDATA 'MediAi'")
    expect(src).toContain("$kept = Join-Path $Place 'start.ps1'")
    inOrder(src, ['if ($PSCommandPath -ne $kept)', 'Copy-Item -LiteralPath $PSCommandPath -Destination $kept -Force', '.CreateShortcut('])
    expect(src).toContain("$ShortcutName = 'MediAi 켜기.lnk'")
    expect(src).toMatch(/GetFolderPath\('Desktop'\)/)
    expect(src).toMatch(/GetFolderPath\('Startup'\)/)
    expect(src).toMatch(/\$link\.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"\$kept`"/)
  })

  it('AC-13004.6: 엣지는 레지스트리 App Paths와 보통 자리 둘에서 찾고, 없으면 알리고 멈춘다', () => {
    const src = code()
    expect(src).toMatch(/App Paths\\msedge\.exe/)
    expect(src).toContain('${env:ProgramFiles(x86)}, $env:ProgramFiles')
    expect(src).toContain("'Microsoft\\Edge\\Application\\msedge.exe'")
    expect(body()).toMatch(/if \(-not \$edge\) \{\s*Stop-WithReason "[^"]*엣지[^"]*"\s*\}/)
  })

  it('AC-13004.6: 엣지 창은 따로 둔 자리에서 작은 앱 창으로 열고, 뒤에 있어도 느려지지 않게 하는 스위치 셋을 준다. 보안 기능을 끄는 스위치는 없다', () => {
    const src = code()
    expect(src).toContain('$ComputerUrl = "$SiteOrigin/mediai/computer"')
    expect(src).toContain('"--user-data-dir=`"$browser`""')
    expect(src).toContain("$browser = Join-Path $Place 'browser'")
    const switches = [...src.matchAll(/["'](--[a-z-]+)/g)].map((m) => m[1])
    expect(switches).toEqual([
      '--user-data-dir',
      '--app',
      '--window-size',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ])
    expect(src).toContain("'--window-size=520,260'")
  })

  it('AC-13004.6: 관리자 권한 · 시스템 정책 · 방화벽 · 컴퓨터 전체 설정을 건드리지 않고, 부르는 주소는 우리 사이트와 이 컴퓨터의 Ollama뿐이다', () => {
    expect(ps1()).not.toMatch(/RunAsAdministrator|-Verb\s+RunAs|Set-ExecutionPolicy|NetFirewall|netsh|Set-MpPreference|Invoke-Expression|\biex\b|EncodedCommand/i)
    expect(code()).not.toMatch(/(Set-ItemProperty|New-ItemProperty|New-Item)[^\n]*HK(LM|CU)/)
    const urls = [...new Set(code().match(/https?:\/\/[^\s'"/$]+/g) ?? [])].sort()
    expect(urls).toEqual(['http://127.0.0.1:11434', SITE].sort())
  })
})

describe('AC-13004.6 start.ps1 — 사람이 읽는 글', () => {
  it("AC-13004.6: 다 되면 로그인한 뒤 바탕화면의 'MediAi 켜기'를 한 번 더 누르라고 알린다", () => {
    const said = code()
    expect(said).toContain('로그인')
    expect(said).toMatch(/바탕화면의 'MediAi 켜기'를 한 번 더 눌러 주세요/)
  })

  it('AC-13004.6: 멈춘 때에도 다 된 때에도 엔터를 기다려 글을 읽을 수 있다. 윈도우를 켤 때 저절로 돌아 잘된 때만 스스로 닫힌다', () => {
    const src = code()
    expect(src).toMatch(/param\(\[switch\]\$AtLogon, \[string\]\$ChatModel, \[string\]\$Profile\)/)
    expect(src).toContain("' -AtLogon'")
    expect(src.match(/Read-Host/g)).toHaveLength(1)
    inOrder(body(), ['Open-Window', 'if ($AtLogon) { exit 0 }', 'catch {', 'Read-Host'])
    expect(body().match(/\bexit\b/g)).toHaveLength(2)
    expect(body().trimEnd().endsWith('exit 0')).toBe(true)
  })

  it('AC-13004.6: 화면 글은 존댓말이고 개발자 낱말이 없다', () => {
    const said = [...code().matchAll(/(?:Write-Host|Stop-WithReason|Read-Host) (["'])([\s\S]*?)\1/g)].map((m) => m[2]!).filter((text) => /[가-힣]/.test(text))
    expect(said.length).toBeGreaterThan(8)
    for (const text of said) {
      expect(text).not.toMatch(/환경 변수|스크립트|프로세스|서버|포트|모델|PowerShell|파워셸|니다\./)
      expect(text, text).toMatch(/요\)?\.?$/)
    }
  })
})

describe('AC-13004.10 start.ps1 — 선택한 로컬 AI', () => {
  it('AC-13004.10: 설정이 틀리면 컴퓨터를 바꾸기 전에 멈추고 설치 확인 뒤에만 두 값을 저장하고 창을 연다', () => {
    inOrder(body(), ['Resolve-Settings', 'Get-ComputerUrl', 'Find-Ollama', 'Set-Origin', 'Install-Models $ollama $settings', 'Save-Settings $settings', 'Save-Starter', 'Open-Window'])
    expect(code()).toContain("$settings = Resolve-Settings (Join-Path $Place 'settings.json') $PSBoundParameters")
    expect(code()).toContain("$ComputerUrl = Get-ComputerUrl $settings")
  })

  it('AC-13004.10: Ollama는 숨긴 창으로 켜고 대용량 선택은 설치된 목록에서만 확인한다', () => {
    expect(code()).toMatch(/Start-Process -FilePath \(Join-Path \$Folder 'ollama app\.exe'\)[^\n]*-WindowStyle Hidden/)
    expect(code()).toContain('$need = @(Get-MissingModels $Settings $have)')
    expect(code().match(/\bpull\b/g)).toHaveLength(1)
  })

  it('AC-13004.10: README에 새 PC 이전·명시적 선택·설정 복구·로그인 자리 보호를 설명한다', () => {
    const text = readme()
    for (const word of ['새 컴퓨터로 옮길 때', '-ChatModel', '-Profile', 'quality', 'standard', 'settings.json', '설정 복구', 'bge-m3', '브라우저 로그인 폴더', '정확도', '응답 시간'])
      expect(text, word).toContain(word)
  })
})

describe('AC-13004.6 README.md', () => {
  it('AC-13004.6: 켜는 법 · 로그인한 뒤 한 번 더 · 이 기기 연결 허용 · 바뀌는 것 · 되돌리는 법을 적는다', () => {
    const text = readme()
    for (const word of [CMD, 'ollama.com/download', 'MediAi 켜기', '로그인', '한 번 더', '허용', 'OLLAMA_ORIGINS', SITE, 'LLAMA_ARG_CACHE_RAM', '%LOCALAPPDATA%\\MediAi', '되돌리']) expect(text, word).toContain(word)
  })

  it.each(['컴퓨터에서 바뀌는 것', '되돌리는 법'])("AC-13004.6: '%s'에 환경 변수 둘을 모두 적는다", (title) => {
    const part = readme().split('\n## ').find((block) => block.startsWith(title)) ?? ''
    expect(part).toContain('OLLAMA_ORIGINS')
    expect(part).toContain('LLAMA_ARG_CACHE_RAM')
  })
})

describe('AC-13908.4 README.md — 새 PC에서 모델 고르기 (specs/mediai-chat)', () => {
  const part = () => readme().split('\n## ').find((block) => block.startsWith('새 PC에서 모델 고르기')) ?? ''

  it('AC-13908.4: 후보 모델을 켜기 파일로 고른 뒤 같은 대화 시험지로 견주는 명령을 적는다', () => {
    const text = part()
    expect(text).not.toBe('')
    for (const word of ['qwen3.5:9b', 'gemma4:12b', 'qwen3.5:27b', 'gemma4:31b', '-ChatModel', '-Profile quality', 'npx tsx scripts/mediai-chat-eval.ts --model', '--profile quality', 'specs/mediai-chat/eval-set.json', 'specs/mediai-chat/accuracy.md'])
      expect(text, word).toContain(word)
  })

  it('AC-13908.4: 알아듣기 · 계산 · 답 만들기가 모두 고른 모델 · 실행 방식을 쓴다고 적는다', () => {
    for (const word of ['알아듣기', '계산', '답 만들기', '같은 모델']) expect(part(), word).toContain(word)
  })

  it('AC-13908.4: 고르는 차례는 틀린 금액 · 숫자가 없는 것 → 오답이 가장 적은 것 → 시간이다', () => {
    inOrder(part(), ['틀린 금액', '오답이 가장 적은', '시간'])
  })

  it('AC-13908.4: 코드 시험 통과와 실제 AI 답 정확도는 다르다고 적는다', () => {
    expect(part()).toContain('코드 시험')
    expect(part()).toContain('실제 AI')
  })
})
