// 청구메모 넣기 빠르게(specs/memo-input-speed TASK-3): 비트 화면 부품과 도우미가 Core의 판단을 그대로 쓰는지 글자로 본다.
// 진짜 창은 Actions 윈도우의 가짜 비트 창 시험(Precheck.Windows.Tests)과 의원 PC에서만 돈다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')

function code(...parts: string[]): string {
  return readFileSync(path.join(SRC, ...parts), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

const automation = () => code('Precheck.Windows', 'UChartAutomation.cs')

function body(source: string, from: string, to: string): string {
  const start = source.indexOf(from)
  expect(start, from).toBeGreaterThan(-1)
  const end = source.indexOf(to, start + from.length)
  expect(end, to).toBeGreaterThan(start)
  return source.slice(start, end)
}

describe('REQ-18301 · 18302 · 18303 환자 찾기 (글자)', () => {
  it('AC-18301.1 검색 기다림은 Core SearchWait 하나이고 DB에서 센 줄 수를 넘긴다', () => {
    const source = automation()
    expect(source).toMatch(/SearchWait\.Wait\(\(\) => GetText\(list\), clock, countBefore, pace\?\.DaysOf\(expChart\)\?\.Count\)/)
    expect(source).not.toContain('WaitSearchCount')
    expect(source).toMatch(/pace\?\.CountSearch\(waited\.Early\)/)
  })

  it('AC-18301.3 OpenPatient는 PatientFinder를 거치고, 안내창 보기는 되돌아가기까지 모두 감싼다', () => {
    const open = body(automation(), 'public ChartOpenResult OpenPatient(', 'private ChartOpenResult OpenRange(')
    expect(open).toMatch(/PatientFinder\.Open\(pace, this, clock, \(fast, started\) => OpenRange\(expChart, expName, expDate, pressUnsavedRx, fast, started\)\)/)
    expect(open.indexOf('ViewModeNotices.Watch(target)')).toBeLessThan(open.indexOf('PatientFinder.Open('))
    expect(open.indexOf('PatientFinder.Open(')).toBeLessThan(open.indexOf('notices.Dispose()'))
  })

  it('AC-18301.3 한 사람의 시간은 되돌아가도 처음부터 이어 센다', () => {
    const range = body(automation(), 'private ChartOpenResult OpenRange(', 'private static string? EnsureChartMode(')
    expect(range).not.toContain('started = clock.NowMs')
  })

  it('AC-18301.5 기간을 읽은 바로 뒤, 앞 검색과 줄 수를 쓰기 전에 기간이 달라졌으면 빠른 길을 끈다', () => {
    const range = body(automation(), 'private ChartOpenResult OpenRange(', 'private static string? EnsureChartMode(')
    const off = range.search(/if \(pace != null && !pace\.Covers\(filter\.From, filter\.To\)\) pace\.TurnOff\(\);/)
    expect(off).toBeGreaterThan(range.indexOf('ReadListFilter()'))
    expect(off).toBeLessThan(range.indexOf('lastSearch.Matches('))
    expect(off).toBeLessThan(range.indexOf('DaysOf('))
  })

  it('AC-18302.1 줄 고르기는 PatientRows가 하고 VisitOpener가 열린 환자와 진료일을 본다', () => {
    const range = body(automation(), 'private ChartOpenResult OpenRange(', 'private static string? EnsureChartMode(')
    expect(range).toMatch(/new PatientRows\(count\.Value, pace, expChart\)/)
    expect(range).toMatch(/VisitOpener\.OpenRows\(this, clock, started, rows,/)
  })

  it('AC-18303.2 앞 검색은 빠른 길일 때만, 창 · 제목 · 검색칸 · 기간이 같을 때 다시 쓰고, 새로 찾기 전에 잊는다', () => {
    const range = body(automation(), 'private ChartOpenResult OpenRange(', 'private static string? EnsureChartMode(')
    expect(range).toMatch(/if \(fast && lastSearch != null && lastSearch\.Matches\(digits, list, GetText\(list\), GetText\(searchBox\)\.Trim\(\), period\)\)/)
    for (const part of ['filter.From', 'filter.To', 'filter.Code', 'filter.CodeExcept']) expect(range).toMatch(new RegExp(`var period = [^;]*${part.replace('.', '\\.')}`))
    // 다시 쓴 것을 알려야 못 찾았을 때 되돌아간다(AC-18301.3)
    expect(range).toMatch(/rows = lastSearch\.Rows;\s*pace\?\.CountReuse\(\);/)
    // 검색칸에 쓰기 전에 앞 검색을 지운다: 중간에 실패하면 다음 사람이 옛 목록을 쓰지 않는다
    expect(range.indexOf('lastSearch = null;')).toBeGreaterThan(-1)
    expect(range.indexOf('lastSearch = null;')).toBeLessThan(range.indexOf('WM_SETTEXT,'))
    // 이름 · 차트번호 · 진료일이 이미 맞는지 보는 곳과 기간 확인은 앞 검색을 다시 쓸 때도 지난다
    expect(range.indexOf('ReadListFilter()')).toBeLessThan(range.indexOf('lastSearch.Matches('))
  })

  it('AC-18303.2 묶음의 재료를 새로 받으면 앞 검색을 잊는다', () => {
    const use = body(automation(), 'public void UsePace(', 'public ChartOpenResult OpenPatient(')
    expect(use).toContain('lastSearch = null')
  })
})

describe('REQ-18304 저장 (글자)', () => {
  it('AC-18304.1 저장 뒤 기다림은 Core SaveWait이고 0.7초를 무조건 쉬는 줄이 없다', () => {
    const source = automation()
    const save = body(source, 'public bool ClickSave(Func<bool> saved)', 'private bool ClickButton(')
    expect(save).toMatch(/if \(!ClickButton\(Located\(\)\.Save\)\) return false;/)
    expect(save).toContain('SaveWait.Wait(clock, saved)')
    expect(source).not.toContain('Thread.Sleep(700)')
  })

  it('AC-18304.4 남은 시간 채우기는 저장을 누른 때부터 센다', () => {
    const save = body(automation(), 'public bool ClickSave(Func<bool> saved)', 'private bool ClickButton(')
    expect(save.indexOf('savedAt = clock.NowMs;')).toBeGreaterThan(save.indexOf('ClickButton(Located().Save)'))
    expect(save.indexOf('savedAt = clock.NowMs;')).toBeLessThan(save.indexOf('SaveWait.Wait('))
    expect(save).toContain('SaveWait.Rest(clock, savedAt)')
  })
})

describe('REQ-18305 잰 숫자 (글자)', () => {
  it('AC-18305.1 네이티브 · 창구 모드 둘 다 숫자만 받는 WriteCounts로 남기고, 기록 개체가 여럿이어도 잠금은 하나다', () => {
    const log = code('Precheck.Helper', 'DiagnosticLog.cs')
    expect(log).toMatch(/public void WriteCounts\(string cmd, IReadOnlyDictionary<string, long> counts\) => Append\(now => LogLine\.FormatCounts\(now, cmd, counts\)\);/)
    expect(log).toMatch(/private static readonly object Gate = new object\(\);/)
    expect(log).toContain('lock (Gate)')
    for (const file of ['InputParts.cs', 'InputCommands.cs']) {
      expect(code('Precheck.Helper', 'Commands', file)).toMatch(/logCounts: new DiagnosticLog\(\)\.WriteCounts\)/)
    }
  })
})

describe('REQ-18306 칸 이름 기억 (글자)', () => {
  it('AC-18306.1 칸 찾기는 Core ControlNames 하나를 거치고, 이름을 묻는 자리는 한 곳뿐이다', () => {
    const source = automation()
    const find = body(source, 'private Dictionary<string, List<nint>> FindAllByIds(', 'private static nint Pick(')
    expect(find).toMatch(/names\.Find\(root, children, ids\)/)
    expect(source.match(/Properties\.AutomationId/g)).toHaveLength(1)
    // 기억은 화면 개체(묶음 하나)에 산다: 다음 묶음으로 넘어가지 않는다
    expect(source).toMatch(/private readonly ControlNames names;/)
    expect(source).not.toMatch(/static[^;\n]*ControlNames/)
  })

  it('AC-18306.3 비트가 만든 칸인지는 창 종류로 가린다', () => {
    expect(automation()).toMatch(/new ControlNames\([\s\S]*?GetCls\([\s\S]*?"WindowsForms"/)
  })

  it('AC-18306.2 보이는 칸인지는 윈도에 묻는다', () => {
    expect(automation()).toMatch(/new ControlNames\([^;]*IsWindowVisible\(/)
  })

  it('AC-18306.4 연 것으로 본 뒤, 안내창 보기가 끝나기 전에 볼 때마다 칸을 다시 찾아 메모 칸을 기다린다', () => {
    const open = body(automation(), 'public ChartOpenResult OpenPatient(', 'private ChartOpenResult OpenRange(')
    const settle = open.search(/if \(opened\.Kind == ChartOpenKind\.Opened\) MemoSettle\.Wait\(ShownMemo, clock\);/)
    expect(settle).toBeGreaterThan(open.indexOf('PatientFinder.Open('))
    expect(settle).toBeLessThan(open.indexOf('notices.Dispose()'))
    // 칸이 새로 만들어졌으면 글이 같아도 다시 센다
    const shown = body(automation(), 'private string? ShownMemo()', '\n    }')
    expect(shown).toMatch(/if \(!Locate\(\)\.Ok\) return null;/)
    expect(shown).toContain('Located().Memo')
  })
})
