import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// AC-13004.10: AST에서 설정 함수만 꺼내 가짜 저장소·설치 목록으로 실행한다.
// 켜기 파일의 몸통, 실제 파일 쓰기, Ollama, 환경 변수, 바로 가기는 실행하지 않는다.
const PS1 = join(process.cwd(), 'tools/mediai-pc/start.ps1')
const functions = ['Stop-WithReason', 'Assert-Settings', 'Read-Settings', 'Resolve-Settings', 'Save-Settings', 'Get-ComputerUrl', 'Get-MissingModels', 'Install-Models']
function run(script: string) {
  const setup = `
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3.0
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$tokens = $null; $errors = $null
$tree = [System.Management.Automation.Language.Parser]::ParseFile($env:MEDIAI_PS1, [ref]$tokens, [ref]$errors)
$wanted = $env:MEDIAI_FUNCTIONS -split ','
foreach ($name in $wanted) {
    $found = @($tree.FindAll({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name }, $true))
    if ($found.Count -ne 1) { throw "Missing function: $name" }
    . ([ScriptBlock]::Create($found[0].Extent.Text))
}
$DefaultModel = 'qwen3.5:4b'
$SiteOrigin = 'https://n-medi.vercel.app'
$OllamaUrl = 'http://127.0.0.1:11434'
$Place = 'C:\\fake-mediai'
$script:Reason = ''
$script:Files = @{}
$script:Writes = @()
function Test-Path { param($LiteralPath) return $script:Files.ContainsKey($LiteralPath) }
function Get-Content { param($LiteralPath, [switch]$Raw, $Encoding) return $script:Files[$LiteralPath] }
function New-Item { param($ItemType, [switch]$Force, $Path) }
function Set-Content { param($LiteralPath, $Value, $Encoding) $script:Files[$LiteralPath] = $Value; $script:Writes += $LiteralPath }
function Move-Item { param($LiteralPath, $Destination, [switch]$Force) $script:Files[$Destination] = $script:Files[$LiteralPath] }
function Write-Host { param($Object) }
function Invoke-RestMethod { param($Uri, $TimeoutSec) return @{ models = @($script:Installed | ForEach-Object { @{ name = $_ } }) } }
function Check($ok, $why) { if (-not $ok) { throw $why } }
function Refuses([scriptblock]$Work) { try { & $Work | Out-Null; return $false } catch { return $true } }
`
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `${setup}\n${script}\n'passed'`], {
    encoding: 'utf8',
    env: { ...process.env, MEDIAI_PS1: PS1, MEDIAI_FUNCTIONS: functions.join(',') },
    timeout: 20_000,
  })
  expect(result.error).toBeUndefined()
  expect(result.status, result.stderr || result.stdout).toBe(0)
  expect(result.stdout.trim()).toBe('passed')
}

describe.runIf(process.platform === 'win32')('AC-13004.10 AI 컴퓨터 설정', () => {
  it('AC-13004.10: 기본값과 저장된 값, CLI의 부분 덮어쓰기를 정확히 합친다', () => {
    run(`
$path = Join-Path $Place 'settings.json'
$settings = Resolve-Settings $path @{}
Check ($settings.model -ceq 'qwen3.5:4b' -and $settings.profile -ceq 'standard') 'defaults'
$script:Files[$path] = '{"model":"local/team:27b","profile":"quality"}'
$settings = Resolve-Settings $path @{}
Check ($settings.model -ceq 'local/team:27b' -and $settings.profile -ceq 'quality') 'saved'
$settings = Resolve-Settings $path @{ Profile = 'standard' }
Check ($settings.model -ceq 'local/team:27b' -and $settings.profile -ceq 'standard') 'profile override'
$settings = Resolve-Settings $path @{ ChatModel = 'another:8b' }
Check ($settings.model -ceq 'another:8b' -and $settings.profile -ceq 'quality') 'model override'
function From-Parameters([string]$ChatModel, [string]$Profile) { Resolve-Settings $path $PSBoundParameters }
$settings = From-Parameters -ChatModel 'from-params:14b'
Check ($settings.model -ceq 'from-params:14b' -and $settings.profile -ceq 'quality') 'bound parameters'
$script:Files[$path] = '{"profile":"quality","model":"local\u002fteam:27b"}'
$settings = Resolve-Settings $path @{}
Check ($settings.model -ceq 'local/team:27b' -and $settings.profile -ceq 'quality') 'JSON escapes and key order'
Check ($script:Writes.Count -eq 0) 'resolving must not write'
`)
  })

  it('AC-13004.10: 깨짐·중복·추가·빠진 필드·다른 자료형은 CLI가 있어도 조용히 기본값으로 바꾸지 않는다', () => {
    run(`
$path = Join-Path $Place 'settings.json'
$bad = @('', 'null', '[]', '{}', '{"model":"a"}', '{"model":"a","profile":"quality","url":"elsewhere"}', '{"model":"a","model":"b","profile":"quality"}', '{"model":false,"profile":"quality"}', '{"model":"a","profile":["quality"]}', '{"model":"a","profile":"Quality"}', '{"Model":"a","profile":"quality"}', '{"model":"a","profile":"quality",}', '{"model":"a","profile":"quality"} trailing')
foreach ($json in $bad) {
    $script:Files[$path] = $json
    Check (Refuses { Resolve-Settings $path @{ ChatModel = 'valid:8b'; Profile = 'standard' } }) "accepted invalid JSON: $json"
}
Check ($script:Writes.Count -eq 0) 'invalid settings must not write'
`)
  })

  it('AC-13004.10: 안전한 ASCII 이름만 받고 URL·경로 넘기기·명령 글·클라우드 이름을 거부한다', () => {
    run(`
$path = Join-Path $Place 'settings.json'
foreach ($name in @('qwen3.5:4b', 'team/local-model:Q4_K_M', ('a' * 120))) {
    $settings = Resolve-Settings $path @{ ChatModel = $name; Profile = 'quality' }
    Check ($settings.model -ceq $name) 'valid model lost'
}
foreach ($name in @('', ' ', '-a', '한글', 'a b', 'a&b', 'a#b', 'a?b', 'a;b', ('a' + [char]10), 'https://host/a', '../a', 'a..b', 'a:cloud', 'a-cloud', 'a:CLOUD', 'a:cloud-fast', 'cloud:8b', ('a' * 121))) {
    Check (Refuses { Resolve-Settings $path @{ ChatModel = $name } }) "accepted invalid model: $name"
}
Check (Refuses { Resolve-Settings $path @{ Profile = '' } }) 'empty explicit profile'
Check (Refuses { Resolve-Settings $path @{ Profile = 'fast' } }) 'unknown profile'
`)
  })

  it('AC-13004.10: 설정은 두 필드만 저장하며 고정 주소의 fragment만 바뀌고 다음 실행에 다시 읽힌다', () => {
    run(`
$settings = Resolve-Settings (Join-Path $Place 'settings.json') @{ ChatModel = 'team/local:27b'; Profile = 'quality' }
Save-Settings $settings
$path = Join-Path $Place 'settings.json'
Check ($script:Files.ContainsKey($path)) 'settings missing'
$saved = $script:Files[$path] | ConvertFrom-Json
Check ((@($saved.PSObject.Properties.Name) -join ',') -ceq 'model,profile') 'extra saved field'
$again = Resolve-Settings $path @{}
Check ($again.model -ceq 'team/local:27b' -and $again.profile -ceq 'quality') 'restart settings'
Check ((Get-ComputerUrl $again) -ceq 'https://n-medi.vercel.app/mediai/computer#model=team%2Flocal%3A27b&profile=quality') 'unsafe or lost URL fragment'
Check (@($script:Writes | Where-Object { -not $_.StartsWith($Place + '\\') }).Count -eq 0) 'outside settings folder'
`)
  })

  it('AC-13004.10: 기본 두 파일만 자동 받기 대상이며 사용자 선택은 둘 다 설치되어야 한다', () => {
    run(`
$settings = [pscustomobject]@{ model = 'qwen3.5:4b'; profile = 'standard' }
Check ((@(Get-MissingModels $settings @()) -join ',') -ceq 'qwen3.5:4b,bge-m3') 'default install list'
Check ((@(Get-MissingModels $settings @('qwen3.5:4b')) -join ',') -ceq 'bge-m3') 'only missing default'
Check (@(Get-MissingModels $settings @('qwen3.5:4b', 'bge-m3:latest')).Count -eq 0) 'latest alias'
$settings.model = 'local:27b'
Check (@(Get-MissingModels $settings @('local:27b', 'bge-m3:latest')).Count -eq 0) 'custom needs no default model'
foreach ($have in @(@(), @('local:27b'), @('bge-m3'), @('qwen3.5:4b', 'bge-m3'))) {
    Check (Refuses { Get-MissingModels $settings $have }) 'custom install must be explicit'
}
$script:Installed = @('local:27b', 'bge-m3:latest')
Install-Models 'C:\\never-execute' $settings
$script:Installed = @('bge-m3:latest')
Check (Refuses { Install-Models 'C:\\never-execute' $settings }) 'missing custom must stop before pull'
`)
  })
})
