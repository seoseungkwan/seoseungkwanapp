// spec kakao-alimtalk TASK-4 · TASK-27: 도우미 Core 카톡알림 시험판(C# Precheck.Core.Tests.Kakao)을 dotnet test로 돌리고 AC마다 결과를 본다.
// 진짜 솔라피·비트에 붙지 않는다(가짜 통로·가짜 DB, 지어낸 값만).
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

const FILTER = 'Precheck.Core.Tests.Kakao'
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

describe('REQ-11312 시험 문자 보내기 — 도우미 몫 (C# Precheck.Core.Tests.Kakao)', () => {
  it('AC-11312.3 같은 줄 번호를 또 받으면 E-KAKAO-AGAIN', () => {
    expectAc('AC-11312.3')
  })

  it('AC-11312.4 환자 이름은 도우미가 채우고 가운데를 가리며, 받는 번호는 저장된 시험 번호', () => {
    expectAc('AC-11312.4')
  })
})

describe('REQ-11313 도우미 — 열쇠 창과 솔라피 (가짜 통로)', () => {
  it('AC-11313.1 열쇠 창 칸 넷·시험 뒤에만 저장, kakao-key.dat에만 있고 답·예외에 없음', () => {
    expectAc('AC-11313.1')
  })

  it('AC-11313.2 정해 둔 경로만·HMAC-SHA256 서명 머리(알려진 값)·30초', () => {
    expectAc('AC-11313.2')
  })

  it('AC-11313.3 받는 번호 칸이 오면 거절, 저장된 번호로만, EUC-KR 90바이트 이하 SMS·넘으면 LMS', () => {
    expectAc('AC-11313.3')
  })

  it('AC-11313.4 하루 10건, 보낸 줄 번호는 보내기 전에 적음', () => {
    expectAc('AC-11313.4')
  })

  it('AC-11313.5 20초까지 도착 보기, 거절은 E-KAKAO-* 번호 하나(모르는 번호는 E-KAKAO-FAILED)', () => {
    expectAc('AC-11313.5')
  })
})

describe('REQ-11314 도우미 — 가린 번호 · 신환 번호 (가짜 비트)', () => {
  it('AC-11314.1 people: 비트 읽기만, [차트번호, 이름, 가린 번호, 종류]', () => {
    expectAc('AC-11314.1')
  })

  it('AC-11314.2 keep: kakao-phones.dat에 예약 id로 남고 90일 지나면 지움', () => {
    expectAc('AC-11314.2')
  })

  it('AC-11314.3 등록 안 된 PC에서 people은 등록 오류, status·link·keep은 비트 없이', () => {
    expectAc('AC-11314.3')
  })
})

describe('REQ-11315 통로 — ask 검사', () => {
  it('AC-11315.2 do 아홉(4차에 talks · talk, kakao-fu-send에 patient)·칸이 정확히 맞을 때만, 아니면 E-HELPER-BAD-MESSAGE', () => {
    expectAc('AC-11315.2')
  })
})

describe('REQ-11320 울타리', () => {
  it('AC-11320.4 솔라피 예약발송 코드가 없고 시험 길은 저장된 시험 번호로만, 환자 번호로 보내는 길은 patient 하나뿐이다(kakao-fu-send)', () => {
    expectAc('AC-11320.4')
  })
})

describe('REQ-11323 4차 — 카톡만 보내는 열쇠', () => {
  it('AC-11323.2 보내는 번호를 비운 열쇠가 저장되고 sender는 null, 시험 번호는 꼭 있어야 하며 전에 저장한 파일은 그대로 읽힌다', () => {
    expectAc('AC-11323.2')
  })
})

describe('REQ-11325 4차 — 솔라피 채널 · 문구 읽기와 시험 알림톡 (가짜 통로)', () => {
  it('AC-11325.1 talks: 채널 · 문구를 읽기만 해 정해 둔 칸만 준다(문구 200개까지, 열쇠 · 남은 돈 · 전화번호 없음)', () => {
    expectAc('AC-11325.1')
  })

  it('AC-11325.2 talk: 받는 번호 칸이 오면 거절, 알림톡 한 통을 저장된 시험 번호로만, 이름은 가리고 문자로 대신 보내기는 끔', () => {
    expectAc('AC-11325.2')
  })

  it('AC-11325.3 하루 10건 · 같은 줄 번호 · 보내기 전에 적기는 문자와 같은 셈 하나, POST는 다시 하지 않음', () => {
    expectAc('AC-11325.3')
  })

  it('AC-11325.4 주소는 정해 둔 꼴만(문구 만들기 · 지우기 · 채널 잇기 · 충전은 막힘)', () => {
    expectAc('AC-11325.4')
  })

  it('AC-11325.5 카톡 거절은 E-KAKAO-TALK(3104 · 3107 · 3010 · 3108은 AC-15003.4), 보내는 번호 없는 열쇠로 send가 오면 보내지 않고 E-KAKAO-TEMPLATE', () => {
    expectAc('AC-11325.5')
  })
})

// 윈도우 받기(core.autocrlf=true)는 @"…" 여러 줄 글에 CRLF를 넣어 SQL 글이 가짜 DB 열쇠·허용 목록과 달라진다(sunap-read 2026-11-17 깨짐).
describe('REQ-15003 도우미가 환자에게 한 통 보내기 (spec kakao-fu-send, 가짜 통로 · 가짜 비트)', () => {
  it('AC-15003.1 patient: 비트에서 읽은 휴대폰으로 알림톡 한 통만 · 가리지 않은 이름, 이름 · 번호 칸은 거절, 답 · 예외 · 저장에 없음, 시험 길은 시험 번호만', () => {
    expectAc('AC-15003.1')
  })

  it('AC-15003.2 이름이나 휴대폰이 없으면 E-KAKAO-PHONE, 비트가 안 열리면 그 번호이고 솔라피를 부르지 않는다', () => {
    expectAc('AC-15003.2')
  })

  it('AC-15003.3 같은 줄 AGAIN · 한국 시각 밤 NIGHT · 하루 1000통 LIMIT, 줄 번호는 POST 전에 적고 POST는 한 번', () => {
    expectAc('AC-15003.3')
  })

  it('AC-15003.4 솔라피 3104 · 3107 NOTALK, 3010 PHONE, 3108 NIGHT', () => {
    expectAc('AC-15003.4')
  })
})

describe('AC-11314.1 KakaoSql 글은 파일 줄바꿈과 상관없다', () => {
  it('AC-11314.1: KakaoSql.cs의 SQL 글은 @"…"·"""…""" 여러 줄 글이 아니다', () => {
    const source = readFileSync(new URL('../src/Precheck.Core/Kakao/KakaoSql.cs', import.meta.url), 'utf8')
    expect(source).toContain('static readonly string PeopleSql =')
    expect(source).not.toMatch(/@"/)
    expect(source).not.toMatch(/"""/)
  })
})
