// spec helper-direct TASK-3: 도우미 스스로 새 판의 Core 부분(C# Precheck.Core.Tests.Update)을 dotnet test로 돌리고 AC마다 결과를 본다.
// 알림 파일 모양·판 비교·허용 host·SHA-256·RSA 서명·zip 항목·실패 건너뛰기. 네트워크에 붙지 않는다(열쇠·zip은 시험 안에서 만듦).
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

const FILTER = 'Precheck.Core.Tests.Update'
let run: { code: number; output: string } = { code: -1, output: '' }

beforeAll(() => {
  run = runDotnet(FILTER, { timeoutMs: 280_000 })
}, 300_000)

function lines(prefix: 'Passed' | 'Failed', ac: string): number {
  const escaped = ac.replace(/\./g, '\\.')
  return (run.output.match(new RegExp(`^\\s*${prefix} ${escaped}\\b`, 'gm')) ?? []).length
}

function tail(text: string): string {
  return text.split('\n').slice(-40).join('\n')
}

function expectAc(ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(lines('Failed', ac), tail(run.output)).toBe(0)
  expect(lines('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

describe('REQ-10808 새 판 알아보기 — Core (C# Precheck.Core.Tests.Update)', () => {
  it('AC-10808.1 (Core 시각 규칙) 켜진 지 2분에 처음, 그 뒤 6시간마다, hello 때는 마지막 확인이 1시간 넘었을 때만', () => {
    expectAc('AC-10808.1')
  })

  it('AC-10808.2 알림 파일은 정확히 {version, url, sha256, signature}(X.Y.Z·그 판 github 릴리스 zip 주소·소문자 64자·base64, 64KB까지)가 아니면 null', () => {
    expectAc('AC-10808.2')
  })

  it('AC-10808.3 알림 파일 판이 지금 판보다 높을 때만 새 판(칸마다 숫자 비교, 같음·낮음은 아무것도 안 함)', () => {
    expectAc('AC-10808.3')
  })

  it('AC-10808.4 (Core 허용 목록) https + host 넷만, 넘겨주기 hop마다 같은 검사, 넘겨주기 5번·알림 파일 64KB·zip 20MB', () => {
    expectAc('AC-10808.4')
  })
})

describe('REQ-10809 새 판 받기·검사 — Core (C# Precheck.Core.Tests.Update)', () => {
  it('AC-10809.1 zip SHA-256이 알림 파일 값과 다르면 E-UPDATE-HASH로 버린다', () => {
    expectAc('AC-10809.1')
  })

  it('AC-10809.2 공개 열쇠로 RSA-SHA256(PKCS#1 v1.5) 서명이 맞지 않으면 E-UPDATE-SIG로 버린다(openssl 서명과 맞음)', () => {
    expectAc('AC-10809.2')
  })

  it('AC-10809.3 app/ 아래 exe·exe.config·dll 말고 다른 파일·.. ·절대 경로·역슬래시·app/PrecheckHelper.exe 없음은 E-UPDATE-ZIP으로 버린다', () => {
    expectAc('AC-10809.3')
  })

  it('AC-10809.4 한 판이 세 번 떨어지면 24시간 건너뛰고, 상태 파일이 깨졌으면 처음부터', () => {
    expectAc('AC-10809.4')
  })
})

describe('REQ-10810 새 판으로 바꾸기 — Core (C# Precheck.Core.Tests.Update)', () => {
  it('AC-10810.3 (Core 건너뛰기) 바꾸기 실패 한 번이면 SkipFor로 그 판을 24시간 건너뛴다', () => {
    expectAc('AC-10810.3')
  })
})
