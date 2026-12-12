// spec erp-tab TASK-2(REQ-11401): 청구 도우미의 ERP 마감 숫자 읽기(closing.day · closing.codes · closing.findCodes) C# 시험
// (helper/tests/Precheck.Core.Tests/Closing/*.test.cs, ERP 도우미 feat-erp-pick helper-erp에서 옮김)을 감싼다.
// dotnet test를 한 번 돌리고, AC마다 그 AC ID가 붙은 C# 시험이 실제로 돌았고 하나도 실패하지 않았는지 본다.
// 파일 글자로 보는 것: 옮긴 문장(SQL)이 원본과 글자까지 같음 · 읽기 관문 사슬 · 도우미 입구에 붙임 · 날짜 검사가 등록 확인보다 먼저 · 예약 메모 번호 규칙 한 곳.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { runDotnet } from './runDotnet'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = path.join(ROOT, 'helper', 'src')
const FILTER = 'Precheck.Core.Tests.Closing'
let run: { code: number; output: string } = { code: -1, output: '' }

// 잠금 폴더는 이 PC의 모든 작업 폴더가 같이 쓴다. 다른 쪽 dotnet을 기다리는 시간까지 넉넉히 준다
beforeAll(() => {
  run = runDotnet(FILTER, { timeoutMs: 560_000 })
}, 580_000)

function lines(prefix: 'Passed' | 'Failed', ac: string): number {
  const escaped = ac.replace(/\./g, '\\.')
  return (run.output.match(new RegExp(`^\\s*${prefix} .*\\b${escaped}\\b`, 'gm')) ?? []).length
}

function tail(text: string): string {
  return text.split('\n').slice(-40).join('\n')
}

function expectAc(ac: string) {
  expect(run.code, tail(run.output)).toBe(0)
  expect(lines('Failed', ac), tail(run.output)).toBe(0)
  expect(lines('Passed', ac), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

function read(...parts: string[]): string {
  const file = path.join(SRC, ...parts)
  if (!existsSync(file)) throw new Error(`${path.relative(ROOT, file)} 파일이 없다`)
  return readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
}

/** C# 글에서 // 주석과 /// 문서 주석을 지운다(코드 줄만 본다). 문장 글(@"…")에는 //가 없다 */
function code(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n')
}

/** 메서드 하나의 몸통(이름부터 다음 private/public/internal 선언 전까지) */
function method(text: string, signature: string): string {
  const start = text.indexOf(signature)
  expect(start, `${signature}를 찾지 못했다`).toBeGreaterThan(-1)
  const rest = text.slice(start + signature.length)
  const end = rest.search(/\n {4}(?:public|private|internal) /)
  return end < 0 ? rest : rest.slice(0, end)
}

const closing = (file: string) => code(read('Precheck.Core', 'Closing', file))

describe('REQ-11401 청구 도우미가 마감 숫자를 읽는다 (C# Precheck.Core.Tests.Closing)', () => {
  it('AC-11401.1 closing.day {date, groups} → ClosingDay 하나: ERP 도우미와 같은 가짜 자료로 같은 숫자(환자 · 묶음 · 연령 · 돈 · 예약 · 주사 · overlap.shared · 경고)', () => {
    expectAc('AC-11401.1')
  })

  it('AC-11401.2 오늘보다 뒤 날짜는 등록 저장소 · 비트를 열지 않고 E-CLOSING-FUTURE-DATE, 오늘 · 지난 날은 읽는다', () => {
    expectAc('AC-11401.2')
  })

  it('AC-11401.3 closing.codes {} → 어제까지 365일 외래 처방 코드(코드 · 이름 · 진료 수, 많은 차례 2,000개) + 예약 메모 번호 · 이름', () => {
    expectAc('AC-11401.3')
  })

  it('AC-11401.4 closing.findCodes {text 2~20자} → 오늘 쓸 수 있는 코드 가운데 코드 시작이나 이름에 든 것 30개까지', () => {
    expectAc('AC-11401.4')
  })

  it('AC-11401.5 세 명령의 문장은 목록 문장만 Sql.IsAllowed를 지나고 매개변수만 받는 SELECT 하나이며 병원 범위로 거른다, 등록 안 된 PC는 E-BIT-NOT-REGISTERED', () => {
    expectAc('AC-11401.5')
  })

  it('AC-11401.6 답에 환자를 가리키는 값(이름 · 차트번호 · 진료번호 · 생년월일)이 없다', () => {
    expectAc('AC-11401.6')
  })

  it('AC-11402.1 명령 표가 틀린 칸 · 코드 글자를 비트를 열기 전에 E-HELPER-BAD-MESSAGE로 막는다', () => {
    expectAc('AC-11402.1')
  })
})

describe('REQ-11401 파일 글자 (옮긴 것이 원본과 같은지 · 사슬 · 도우미 입구)', () => {
  // 원본 feat-erp-pick:helper-erp/src/Erp.Core/Closing/ClosingSql.cs의 같은 자리(주석 뺌)로 잰 값. 문장이나 시간 제한 글자가 하나라도 바뀌면 달라진다
  const ORIGINAL_SQL = '401f78512d077467134c70a49dfa7b9590bd5382e853f87f8f8a2abb98dc7978'

  it('AC-11401.1 AC-11401.5 ClosingSql의 문장 · 시간 제한 글자는 ERP 도우미 원본과 하나도 다르지 않다', () => {
    const sql = closing('ClosingSql.cs')
    const from = sql.indexOf('public static readonly TimeSpan ReadTimeout')
    const to = sql.indexOf('private static readonly SqlParam Day =')
    expect(from).toBeGreaterThan(-1)
    expect(to).toBeGreaterThan(from)
    const text = sql
      .slice(from, to)
      .split('\n')
      .map((line) => line.trimEnd())
      .filter((line) => line !== '')
      .join('\n')
    expect(createHash('sha256').update(text).digest('hex')).toBe(ORIGINAL_SQL)
  })

  it('AC-11401.5 Bit/Sql.cs 사슬: IsAllowed와 ParametersOf에 Closing.ClosingSql 한 갈래가 이어져 있다(청구 Sql.All은 그대로)', () => {
    const sql = code(read('Precheck.Core', 'Bit', 'Sql.cs'))
    expect(sql).toContain('|| Closing.ClosingSql.IsAllowed(sql)')
    expect(sql).toContain('if (sql != null && Closing.ClosingSql.IsAllowed(sql)) return Closing.ClosingSql.ParametersOf(sql);')
    expect(sql).not.toMatch(/\[\s*Closing\.ClosingSql\./)
  })

  it('AC-11401.5 ClosingDay · ClosingCodes는 비트를 읽기 관문(ReadOnlyGuard.Query)으로만 읽고 연결(IBitDb.Query)을 바로 부르지 않는다', () => {
    for (const file of ['ClosingDay.cs', 'ClosingCodes.cs']) {
      const source = closing(file)
      expect(source, file).not.toMatch(/\bdb\.Query\(/)
      expect(source, file).not.toMatch(/ErpReadGuard|ErpHospital/)
    }
    expect(closing('ClosingDay.cs')).toContain('return ReadOnlyGuard.Query(')
  })

  it('AC-11401.1 AC-11401.3 AC-11401.4 도우미 입구(Program.NewDispatcher)가 마감 명령을 한 번 붙인다(네이티브 · 창구 두 모드가 같이 쓰는 처리기 묶음)', () => {
    const program = code(read('Precheck.Helper', 'Program.cs'))
    const shared = method(program, 'internal static Dispatcher NewDispatcher(')
    expect(shared).toContain('ClosingCommands.Register(dispatcher, HelperServices.Create());')
    expect(program.split('ClosingCommands.Register(').length - 1).toBe(1)
  })

  it('AC-11401.2 closing.day 처리기는 날짜 검사를 등록 확인(HospitalGate.Open)보다 먼저 한다(closing.codes는 날짜 검사 없음)', () => {
    const commands = closing('ClosingCommands.cs')
    expect(commands).toMatch(/public const string FutureDate = "E-CLOSING-FUTURE-DATE";/)
    const day = commands.slice(commands.indexOf('dispatcher.Register(DayName'))
    const check = day.search(/services\.Today\(\)\.Date/)
    expect(check).toBeGreaterThan(-1)
    expect(day.indexOf('new HelperException(FutureDate)')).toBeGreaterThan(-1)
    expect(day.indexOf('HospitalGate.Open(')).toBeGreaterThan(check)
    const codesHandler = commands.slice(commands.indexOf('dispatcher.Register(CodesName'), commands.indexOf('dispatcher.Register(DayName'))
    expect(codesHandler).not.toContain('FutureDate')
    // 세 명령이 모두 관문을 지난다
    expect(commands.split('HospitalGate.Open(services)').length - 1).toBe(3)
  })

  it('AC-11401.1 AC-11401.3 예약 메모 번호 규칙은 ClosingCodes.MemoKind 한 곳뿐이고 closing.day 예약과 closing.codes 목록이 같이 쓴다', () => {
    const day = closing('ClosingDay.cs')
    const codes = closing('ClosingCodes.cs')
    expect(method(day, 'ClosingReservations ReadReservations(')).toContain('ClosingCodes.MemoKind(')
    expect(method(codes, 'IReadOnlyList<ClosingMemoKind> Kinds(')).toMatch(/\bMemoKind\(/)
    expect(codes).toMatch(/public static string MemoKind\(string\? raw\)/)
    expect(codes.match(/\^Memo\(\[0-9\]\+\)/g)).toHaveLength(1)
    expect(day).not.toMatch(/Memo\(\[0-9\]/)
  })

  it('AC-11401.3 closing.codes는 CodeListSql(50초) · MemoKindsSql(15초)만 쓰고 코드표를 통째로 읽는 문장(TrendTotalsSql · CodeNamesSql)은 쓰지 않는다', () => {
    const sql = closing('ClosingSql.cs')
    expect(sql).toMatch(/public static readonly TimeSpan CodesTimeout = TimeSpan\.FromSeconds\(50\);/)
    expect(sql).toMatch(/\[CodeListSql\] = new\[\] \{ From, To, First, Last, Hospital \}/)
    const codes = closing('ClosingCodes.cs')
    expect(codes).not.toMatch(/\bTrendTotalsSql\b/)
    expect(codes).not.toMatch(/\bCodeNamesSql\b/)
    expect(codes).toContain('ClosingSql.CodeListSql')
    expect(codes).toContain('ClosingSql.CodesTimeout')
    expect(codes).toMatch(/ClosingSql\.MemoKindsSql, [^,]+, Sql\.MetaTimeout\)/)
  })
})
