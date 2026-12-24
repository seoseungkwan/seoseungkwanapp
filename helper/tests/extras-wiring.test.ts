// 특정내역 · 상병 넣기(specs/dx-input TASK-2): 비트 화면 부품이 Core의 판단을 그대로 쓰고, 정해 둔 단추만 누르는지 글자로 본다.
// 진짜 창은 Actions 윈도우의 가짜 외래진료실 시험(Precheck.Windows.Tests ChartExtras)과 의원 PC에서만 돈다.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HELPER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const raw = (...parts: string[]) => readFileSync(path.join(HELPER, ...parts), 'utf8')
const code = (...parts: string[]) => raw('src', ...parts).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

const extras = () => code('Precheck.Windows', 'ChartExtras.cs')
const keys = () => code('Precheck.Windows', 'ScreenInput.cs')
const grid = () => code('Precheck.Windows', 'GridColumn.cs')

function body(source: string, from: string, to: string): string {
  const start = source.indexOf(from)
  expect(start, from).toBeGreaterThan(-1)
  const end = source.indexOf(to, start + from.length)
  expect(end, to).toBeGreaterThan(start)
  return source.slice(start, end)
}

function inOrder(source: string, ...parts: string[]) {
  let at = -1
  for (const part of parts) {
    const next = source.indexOf(part, at + 1)
    expect(next, part).toBeGreaterThan(at)
    at = next
  }
}

describe('특정내역 · 상병 화면 부품 (글자)', () => {
  it('AC-18506.1 UChartAutomation이 화면 부품을 내주고 도우미는 그것으로 ExtrasRunner를 만든다', () => {
    const automation = code('Precheck.Windows', 'UChartAutomation.cs')
    expect(automation).toMatch(/class UChartAutomation : IChartUi, IVisitRowScreen, IHasChartExtras/)
    expect(automation).toMatch(/public IChartExtras Extras/)
    expect(code('Precheck.Core', 'Input', 'InputCommands.cs')).toMatch(/ui is IHasChartExtras screen \? new ExtrasRunner\(screen\.Extras, new BitExtrasReads\(services\.Bit\)/)
  })

  it('AC-18507.1 처방 줄과 메뉴 항목은 Core 규칙이 고르고, 메뉴는 접근성 동작으로 부르지 않는다', () => {
    const note = body(extras(), 'private ExtraStep Note(', 'private ExtraStep FillNote(')
    inOrder(note, 'NoteWindowOpen()', 'GridPick.RowOf(', 'ScreenInput.RightClick(', 'MenuPick.NoteItem(', 'ScreenInput.LeftClick(', 'FillNote(')
    expect(extras()).not.toMatch(/accDoDefaultAction/)
  })

  it('AC-18507.1 메뉴를 닫는 Esc는 비트가 답하고 메뉴가 보일 때 한 번만 누른다(답이 없으면 누르지 않고 기다리기만)', () => {
    const close = body(extras(), 'private bool CloseMenu(', 'private IntPtr WaitNoteWindow(')
    expect(close).toMatch(/if \(!ScreenInput\.Settle\(menu\) \|\| !IsWindowVisible\(menu\)\) return Wait\(MenuGoneWaitMs, Gone\);/)
    expect(close.match(/PressEscape\(/g)).toHaveLength(1)
  })

  it('AC-18507.2 그 처방의 JX999 빈 창(바꾸는 때는 있던 글이 뜬 창)일 때만 쓰고, 쓴 글을 다시 읽어 같을 때만 [추가]나 [수정] · [종료]를 누른다', () => {
    const fill = body(extras(), 'private ExtraStep FillNote(', 'private bool CloseNote(')
    inOrder(fill, 'samePatient()', 'NoteWindowRules.IsFor(', 'NoteWindowRules.IsPlainNote(', 'ReplaceText(', 'MemoCompare.Matches(', 'samePatient()', '!picked()', '!Pressable()', 'ClickPart(window, enter)', 'CloseNote(')
    // 목록 · 구분을 만지는 사이 뜬 창이 있으면 쓰기 전에도, 누르기 전에도 멈춘다. 두 번 누르기는 누를 때마다 자리를 다시 본다
    inOrder(fill, 'opened = Windows()', 'PickOldNote(', 'if (Popped()) return ExtraStep.Stop(Unknown)', 'ReplaceText(', 'before = Windows()', 'if (Popped()) return ExtraStep.Stop(Unknown)', 'ClickPart(window, enter)')
    // 그런 창이 떠 있으면 [닫기]도 누르지 않는다
    expect(fill).toMatch(/ExtraStep Leave\(string reason\) => Popped\(\) \? ExtraStep\.Stop\(Unknown\) : CloseNote\(/)
    expect(body(extras(), 'private static Func<bool>? PickOldNote(', 'private static bool PickPlainKind(')).toMatch(/DoubleClick\([\s\S]*loaded\(\) && Picked\(\)\) \? Picked : null/)
    expect(keys()).toMatch(/DoubleClick\(IntPtr owner, int x, int y\) => LeftClick\(owner, x, y\) && LeftClick\(owner, x, y\);/)
    expect(fill).toMatch(/enter = parts\[existing == null \? AddButton : layout\.Modify\]/)
    expect(fill).toMatch(/Pressable\(\) => layout\.CanPress\(ScreenInput\.TextOf\(enter\), existing != null\)/)
    expect(extras()).toMatch(/AddButton = "btnAdd"/)
    expect(extras()).toMatch(/CloseButton = "btnClose"/)
    // 구분 칸 · [수정] 이름은 비트 판마다 다르고 Core NoteLayout이 안다(AC-18507.5)
    expect(extras()).toMatch(/NoteLayout\.Of\(/)
    expect(extras()).not.toMatch(/"cbxRefCod"|"lstRefCod"|"btnModify"/)
    expect(extras()).not.toMatch(/btnDelete|btnDelCur|btnClear|btnComment/)
    // 목록에서 고칠 줄은 처방코드와 글이 모두 같은 줄 하나뿐일 때만 누른다: 그날 다른 처방의 특정내역도 같은 목록에 있다
    const pick = body(extras(), 'private static Func<bool>? PickOldNote(', 'private static bool PickPlainKind(')
    inOrder(pick, 'GridColumn.Read(', 'GridPick.SameCode(', 'SameNote(', 'rows.Count != 1', 'IsSelected(', 'ScreenInput.DoubleClick(', 'ScreenInput.LeftClick(', 'Wait(KindWaitMs, Picked) ? Picked : null')
  })

  it('AC-18508.1 상병은 마지막 글 다음 빈 줄에만 치고, 초점 · 편집 칸을 확인한 뒤에만 Enter를 누른다', () => {
    const type = body(extras(), 'private ExtraStep TypeOne(', 'public ExtraStep SaveChart(')
    inOrder(type, 'GridPick.NextEmpty(', 'ScreenInput.HoldFocus(', 'ScreenInput.TypeChars(', 'StillOn(', 'ScreenInput.PressEnter(', 'GridPick.DxTaken(')
    expect(extras()).toMatch(/GridPick\.SameDx\(/)
    expect(extras()).toMatch(/"BitByungList"/)
    expect(keys()).toMatch(/TypingFocus\.Next\(/)
  })

  it('AC-18508.2 [저장] 뒤 창은 Core SaveDialogRules가 고른 단추와 처방전 창의 [닫기]만 누르고, 늦게 뜨는 창을 기다린다', () => {
    const save = body(extras(), 'public ExtraStep SaveChart(', 'private bool Answer(')
    inOrder(save, 'IsWindowEnabled(save)', 'samePatient()', 'BmClick', 'WaitNextWindow(', 'Answer(', 'Responsive(main)')
    const answer = body(extras(), 'private bool Answer(', 'private IntPtr WaitNextWindow(')
    inOrder(answer, 'FormButtonOf(', 'BmClick', 'DialogButtonOf(', 'GetDlgCtrlID(button)', 'IsPair(', 'WmCommand')
    expect(extras()).toMatch(/SaveDialogRules\.IsWarning\(/)
    expect(extras()).toMatch(/SaveDialogRules\.IsDurSave\(/)
    expect(extras()).toMatch(/SaveDialogRules\.Button\(/)
    expect(extras()).toMatch(/SaveDialogRules\.IsSlipClose\(/)
    expect(extras()).not.toContain('예(&Y)')
    expect(extras()).not.toContain('btnPrint')
    expect(extras()).toMatch(/"pnlButton"/)
  })

  it('AC-18509.4 새 화면 부품은 그림을 뜨지 않고, 파일 · 기록에 아무것도 남기지 않는다', () => {
    for (const source of [extras(), keys(), grid()]) expect(source).not.toMatch(/CopyFromScreen|Bitmap|\bLog\b|LogCounts|Console\.|Debug\.|Trace\.|File\.|Clipboard/)
  })

  it('AC-18506.7 문구로 만든 글의 표시(ifEmpty)를 명령에서 읽어 넘긴다', () => {
    const read = readFileSync(path.join(HELPER, 'src', 'Precheck.Core', 'Input', 'InputCommands.cs'), 'utf8')
    expect(read).toMatch(/new NoteItem\(Text\(note, "code", request\), Text\(note, "text", request\),\s*note\.TryGetProperty\("ifEmpty"/)
  })

  // EXTRA_HELPER는 이 칸을 처음 제대로 쓰는 판에 둔다: 새 판이 깔리는 몇 분 동안 칸이 사라지지 않는다(0.31.2는 비트에 다른 글이 있으면 넘어갈 뿐이다)
  it('AC-18505.3 도우미 판은 0.34.1이고 웹의 LATEST_HELPER와 같으며 EXTRA_HELPER는 0.31.2 · MADE_NOTE_HELPER는 0.31.5 그대로다', () => {
    expect(raw('Directory.Build.props').match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe('0.34.1')
    const versions = readFileSync(path.join(HELPER, '..', 'src', 'lib', 'bridge', 'versions.ts'), 'utf8')
    expect(versions).toContain("LATEST_HELPER = '0.34.1'")
    expect(versions).toContain("EXTRA_HELPER = '0.31.2'")
    expect(versions).toContain("MADE_NOTE_HELPER = '0.31.5'")
  })
})
