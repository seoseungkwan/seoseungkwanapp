// spec revisit-sync TASK-3: 도우미 Core 리비짓 넣기 논리(C# Precheck.Core.Tests.Revisit)를 dotnet test로 돌리고 AC마다 결과를 본다.
// 진짜 리비짓·비트에 붙지 않는다(가짜 통로·가짜 DB, 지어낸 값만).
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

const FILTER = 'Precheck.Core.Tests.Revisit'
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

describe('REQ-9711 리비짓 넣기 — 후보·칸·묶음·숫자·보낸 기록 (C# Precheck.Core.Tests.Revisit)', () => {
  it('AC-9711.1 payload 검사 · 후보 = 기간 안 센 접수 ∪ 꼬리표가 기록과 다름 ∪ 못 보냄, 같은 날·같은 꼬리표로 보낸 차트는 뺌, 차트번호 차례', () => {
    expectAc('AC-9711.1')
  })

  it('AC-9711.2 dry: 비트 사람 줄을 읽지 않고 리비짓을 부르지 않으며 {v, dry, picked, visit, tagOnly, batches}만', () => {
    expectAc('AC-9711.2')
  })

  it('AC-9711.3 dry 아님: 후보 앞 500명까지 한 묶음만 보내고 숫자만 조각으로 답, 넣기는 한 PC에 하나씩, 열쇠 없음은 E-REVISIT-NOKEY', () => {
    expectAc('AC-9711.3')
  })

  it('AC-9711.4 리비짓 칸(주민번호 앞 7자리 가림·휴대폰 꼴·성별·생일·내원 시각·보험 맞춤·tagNames), 주소·메모·집 전화 없음, SQL은 LEFT(PbsResNum,7)만', () => {
    expectAc('AC-9711.4')
  })

  it("AC-9711.5 휴대폰 없음은 noPhone · 이름·주민번호가 틀리면 rejected, '못 보냄'으로 적고 그대로면 다시 세지 않음", () => {
    expectAc('AC-9711.5')
  })

  it('AC-9711.6 묶음은 500명 · 몸통 512,000바이트 이하, 넘치는 분은 남은 후보로', () => {
    expectAc('AC-9711.6')
  })

  it("AC-9711.7 리비짓 숫자 셈(same·rejected)과 '보냄' 기록, failed·시간 넘음·연결 실패면 기록에 쓰지 않음", () => {
    expectAc('AC-9711.7')
  })

  it('AC-9711.8 열쇠의 병원 번호가 바뀌면 보낸 기록을 비우고 처음부터', () => {
    expectAc('AC-9711.8')
  })
})

describe('REQ-9712 리비짓 API 부르기 (가짜 통로)', () => {
  it('AC-9712.1 토큰: 머리 두 개·몸통 없음, 메모리 14분(만료 1분 앞), 401이면 한 번만 새로', () => {
    expectAc('AC-9712.1')
  })

  it('AC-9712.2 묶음 POST 머리·idempotency-key, jobIds 모두 GET, 2초(처음 10초)·5초 간격', () => {
    expectAc('AC-9712.2')
  })

  it('AC-9712.3 429·5xx·끊김은 Retry-After(120 상한)·2·4·8초로 3번까지, 그 뒤 BUSY·NET, 5분 넘으면 TIMEOUT', () => {
    expectAc('AC-9712.3')
  })

  it('AC-9712.4 오류 번호 표(KEY·IP·HOSPITAL·FAILED·NOKEY), 모르는 답에도 죽지 않음, 연결 시험 200·404 됨 403 HOSPITAL', () => {
    expectAc('AC-9712.4')
  })

  it('AC-9712.5 바깥 연결은 https://api.re-visit.kr(기본 포트)의 정한 경로만, 다른 주소는 보내기 전에 막음', () => {
    expectAc('AC-9712.5')
  })
})

describe('REQ-9713 리비짓 열쇠 · 상태 · 연결 시험', () => {
  it('AC-9713.2 병원 번호는 Client ID에서 읽고 못 읽으면 직접 넣음, 칸을 바꾸면 시험 결과가 지워져 저장이 막힘', () => {
    expectAc('AC-9713.2')
  })

  it('AC-9713.3 [저장]은 revisit-key.dat(머리·암호화·entropy Revisit.key.v1)·pcTag 그대로/새로, 취소·10분은 saved:false', () => {
    expectAc('AC-9713.3')
  })

  it('AC-9713.4 revisit.status {v, hasKey, hospital, pcTag, testedAt} · revisit.ping {v, ok, hospital, testedAt} 또는 오류 번호', () => {
    expectAc('AC-9713.4')
  })

  it('AC-9713.5 기록 줄·답·예외에 이름·전화·주민번호·차트번호·꼬리표·열쇠·토큰이 없다', () => {
    expectAc('AC-9713.5')
  })
})

describe('REQ-9719 그 PC에 남는 것', () => {
  it('AC-9719.3 넣기 뒤 그 PC에 남는 것은 revisit-sent.dat(16MB 이하, 가장 오래 보낸 것부터 지움)뿐', () => {
    expectAc('AC-9719.3')
  })
})

// 윈도우 받기(core.autocrlf=true)는 @"…" 여러 줄 글에 CRLF를 넣어 SQL 글이 가짜 DB 열쇠·허용 목록과 달라진다(sunap-read 2026-11-17 깨짐).
describe('AC-9711.4 RevisitSql 글은 파일 줄바꿈과 상관없다', () => {
  it('AC-9711.4: RevisitSql.cs의 SQL 글은 @"…"·"""…""" 여러 줄 글이 아니다', () => {
    const source = readFileSync(new URL('../src/Precheck.Core/Revisit/RevisitSql.cs', import.meta.url), 'utf8')
    const starts = [...source.matchAll(/(?:const|static readonly) string \w+ =/g)].map((m) => m.index ?? 0)
    expect(starts.length).toBeGreaterThanOrEqual(3)
    expect(source).toContain('const string VisitsSql =')
    expect(source).toContain('static readonly string ChartsSql =')
    for (const start of starts) {
      const body = source.slice(start, source.indexOf(';', start))
      expect(body).not.toMatch(/@"/)
      expect(body).not.toMatch(/"""/)
    }
  })
})
