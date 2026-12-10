// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { errorInfo } from '@/lib/errors'
import { emptyState } from '@/lib/precheck/memo/autoState'
import { fixedText, lastLine } from '@/lib/precheck/memo/autoText'
import type { Ask, Change, FirstEval, LastEval, MemoAutoState, MemoWarn } from '@/types/memoAuto'
import { AutoTab, type AutoAnswerOutcome, type AutoLoad, type AutoRevertOutcome } from './AutoTab'

// 설정 › 병원 문구 › [저절로 바뀐 것](specs/memo-auto REQ-10713, design.md 11-4 · 13절, 시안 docs/mockups/memo-auto ?s=settings).
// AutoTab은 그리기 부품이다: 읽기 · 쓰기는 부르는 쪽(HospitalPhrases)이 하고 결과를 load로 다시 준다. 글은 lib/precheck/memo/autoText.
// 자료는 지어낸 값이다(이름 · 차트번호 · 진료 날짜 없음, 틀 글과 숫자만)

afterEach(cleanup)

const TODAY = '2026-12-10'
const INTRO =
  '청구 탭 [자료 불러오기] 때 비트에 들어간 메모와 우리 메모를 견줘, 직원이 여러 번 똑같이 고친 것을 병원 문구에 넣어요. 넣어서 그대로 나오는 메모가 줄어들면 넣지 않아요. 원장님이 직접 정한 칸은 바꾸지 않고 청구 탭에서 물어봐요.'
const NOW_SAVE = '이 탭의 켜고 끄기와 [되돌리기]는 누르면 바로 저장돼요.'
const OFF_MORE = ' 꺼 두면 지금 설정은 그대로 두고, 더 바꾸지 않아요. 고친 자리 [앞으로도 이렇게] 단추도 숨어요.'
const SAME_MEANS = '비트에 들어간 메모가 우리 메모와 같은 진료예요(줄 끝 빈칸·빈 줄은 안 봐요).'
const NO_EVAL = '아직 잰 것이 없어요. 청구 탭에서 [자료 불러오기]를 하면 재요.'
const FOOT =
  '저절로 = 직원 고침을 보고 프로그램이 바꿈 · 사람 = 고친 자리 [앞으로도 이렇게]·물음 답·설정 [저장]으로 바꿈. 사람이 바꾼 칸은 프로그램이 다시 바꾸지 않아요. 되돌린 것은 다시 배우지 않아요.'
const NOT_REVERTED = '그 뒤에 이 칸을 고쳐서 되돌리지 않았어요.'
const HEADS = ['날짜', '무엇', '전', '뒤', '근거', '누가', '되돌리기']

const FIRST: FirstEval = { at: '2026-12-01', memos: 2105, made: 15, visits: 300, before: 93, after: 204 } // 31% → 68%
const WARN: MemoWarn = { ruleId: 'HY-11', title: 'K-L 4등급 기록·무릎 X선 근거', target: '연골주사', need: 'K-L 등급', code: 'KK090', n: 214, k: 0 }
const EVAL: LastEval = { at: '2026-12-09', from: '2026-11-10', to: '2026-12-09', visits: 412, same: 305, first: FIRST, warns: [WARN] }
const EDIT = [{ path: '/CODEMAP/KK062/memo', before: '가', after: '나' }]
const change = (id: string, over: Partial<Change>): Change => ({ id, at: '2026-12-09', who: 'auto', kind: 'line', label: '처방 문구', what: id, before: '', after: '', edits: EDIT, ...over })
// 저장된 차례를 일부러 섞어 둔다(화면은 날짜 새것부터, 같은 날은 저장 차례)
const CHANGES: Change[] = [
  change('c2', { at: '2026-12-05', who: 'hand', via: 'learn', what: 'MM042 도수치료(가상)', before: '도수치료 {분}분', after: '도수치료 {분}분 시행함' }),
  change('c1', { what: 'KK062 건초내주사', before: '{부위} 건초내주사', after: '{좌우} {부위} TS 주사 시행', n: 21, of: 24, p: 15 }),
  change('c3', { kind: 'word', label: '차트 말', what: '차트에 ‘TS’', before: '(없음)', after: '부위 손목(wrist)', n: 21, of: 23, p: 15 }),
  change('c4', { at: '2026-12-02', kind: 'shape', label: '글 모양', what: '레벨 띄어쓰기', before: 'L4,5', after: 'L4, 5', n: 14, of: 18, p: 11, undone: '2026-12-10' }),
  change('r1', { at: '2026-12-04', kind: 'reset', label: '기록', what: '기록을 새로 시작함', edits: [], fixed: true, seen: true }),
  change('c5', { at: '2026-12-03', what: 'LA358 후지내측지신경차단술', before: '{좌우} {레벨} MBB', after: '{좌우} {레벨} MBB 시행', n: 6, of: 9, p: 5, edits: [{ path: '/CODEMAP/LA358/memo', big: true }], fixed: true }),
  change('g1', { at: '2026-12-01', group: 'first', kind: 'shape', label: '글 모양', what: '좌우 표기', before: '우측 / 좌측', after: 'Rt / Lt', n: 1102, of: 1240 }),
  change('g2', { at: '2026-12-01', group: 'first', what: 'KK090 관절강내주사', before: '{부위} 관절강내주사 시행 {약제}', after: '{좌우} {부위} IA 시행 {약제} {회차}차', n: 176, of: 214, p: 61 }),
]
const SPLIT: Ask = {
  id: 'a1',
  at: '2026-12-09',
  kind: 'split',
  key: 'k1',
  label: '처방 문구',
  what: 'KK090 관절강내주사',
  a: { text: 'Rt knee', n: 12, edits: [] },
  b: { text: '우측 무릎', n: 9, edits: [] },
  of: 21,
}
const HAND: Ask = {
  id: 'a2',
  at: '2026-12-09',
  kind: 'hand',
  key: 'k2',
  label: '처방 문구 · 원장님이 정한 문구',
  what: 'LA358 후지내측지신경차단술',
  a: { text: 'MBB L4,5 Rt', n: 1, edits: [] },
  b: { text: 'MBB Rt L4,5', n: 6, edits: [] },
  of: 7,
}
const DONE_ASK: Ask = { ...SPLIT, id: 'a0', what: '이미 답한 물음', answer: 'a', answered: '2026-12-08' }

const state = (over: Partial<MemoAutoState> = {}): MemoAutoState => ({
  ...emptyState(),
  changes: CHANGES,
  asks: [SPLIT, HAND, DONE_ASK],
  lastEval: EVAL,
  months: { '2026-11': { v: 300, e: 90 }, '2026-12': { v: 236, e: 63 } },
  ...over,
})
const ready = (over: Partial<MemoAutoState> = {}): AutoLoad => ({ kind: 'ready', state: state(over) })

type Calls = {
  onRetry: Mock<() => void>
  onToggle: Mock<(on: boolean) => Promise<void>>
  onRevert: Mock<(id: string) => Promise<AutoRevertOutcome>>
  onAnswer: Mock<(id: string, pick: 'a' | 'b') => Promise<AutoAnswerOutcome>>
  onOpenProc: Mock<() => void>
}
function draw(load: AutoLoad, over: Partial<Calls> = {}) {
  const calls: Calls = {
    onRetry: vi.fn(),
    onToggle: vi.fn(() => Promise.resolve()),
    onRevert: vi.fn(() => Promise.resolve<AutoRevertOutcome>('ok')),
    onAnswer: vi.fn(() => Promise.resolve<AutoAnswerOutcome>('ok')),
    onOpenProc: vi.fn(),
    ...over,
  }
  const user = userEvent.setup()
  const view = render(<AutoTab load={load} today={TODAY} {...calls} />)
  const redraw = (next: AutoLoad) => view.rerender(<AutoTab load={next} today={TODAY} {...calls} />)
  return { user, calls, redraw }
}
const section = (name: string) => screen.getByRole('region', { name })
const log = () => within(section('바뀐 것')).getByRole('table')
const logRows = () => within(log()).getAllByRole('row').slice(1)
const rowTexts = () => logRows().map((tr) => within(tr).getAllByRole('cell').map((td) => td.textContent))
const rowOf = (what: string) => {
  const tr = logRows().find((row) => within(row).getAllByRole('cell')[1]?.textContent?.endsWith(what))
  if (!tr) throw new Error(`${what} 줄 없음`)
  return tr
}
const filter = (name: string) => within(screen.getByRole('group', { name: '누가 바꿨나로 골라 보기' })).getByRole('button', { name })
const classesOf = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)

describe('AC-10713.2 켜고 끄기', () => {
  it("AC-10713.2: 첫 칸은 굵은 '메모 설정 저절로 맞추기' · 설명 · 작은 글 · 스위치(role=switch, 켜짐)", () => {
    draw(ready())
    const title = screen.getByText('메모 설정 저절로 맞추기')
    expect(classesOf(title)).toContain('font-semibold')
    expect(screen.getByText(INTRO)).toBeTruthy()
    expect(screen.getByText(NOW_SAVE)).toBeTruthy()
    const sw = screen.getByRole('switch', { name: '메모 설정 저절로 맞추기' })
    expect(sw.getAttribute('aria-checked')).toBe('true')
    expect(sw.textContent).toBe('켜짐')
    // 첫 칸이 탭 맨 위다
    expect(title.compareDocumentPosition(screen.getByText('마지막으로 잰 것')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("AC-10713.2: 끔이면 스위치 '꺼짐'이고 작은 글 뒤에 끔 설명이 붙는다", () => {
    draw(ready({ on: false }))
    const sw = screen.getByRole('switch', { name: '메모 설정 저절로 맞추기' })
    expect(sw.getAttribute('aria-checked')).toBe('false')
    expect(sw.textContent).toBe('꺼짐')
    expect(screen.getByText(NOW_SAVE + OFF_MORE)).toBeTruthy()
  })

  it('AC-10713.2: 스위치를 누르면 바로 onToggle(반대 값) — 저장 단추를 기다리지 않는다, 보내는 동안 다시 누를 수 없다', async () => {
    let done: () => void = () => {}
    const onToggle = vi.fn(() => new Promise<void>((resolve) => (done = resolve)))
    const { user, redraw } = draw(ready(), { onToggle })
    const sw = screen.getByRole('switch', { name: '메모 설정 저절로 맞추기' })
    await user.click(sw)
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(false)
    expect(sw.getAttribute('aria-busy')).toBe('true')
    await user.click(sw)
    expect(onToggle).toHaveBeenCalledTimes(1)
    done()
    redraw(ready({ on: false }))
    await waitFor(() => expect(sw.getAttribute('aria-busy')).toBeNull())
    expect(sw.getAttribute('aria-checked')).toBe('false')
  })

  it('AC-10713.2: 켜고 끄기 저장이 실패하면 스위치 아래 E-MEMO-AUTO-FAILED 오류 카드, 값은 그대로', async () => {
    const { user } = draw(ready(), { onToggle: vi.fn(() => Promise.reject(new Error('x'))) })
    await user.click(screen.getByRole('switch', { name: '메모 설정 저절로 맞추기' }))
    expect((await screen.findByRole('alert')).textContent).toContain('오류 번호 E-MEMO-AUTO-FAILED')
    expect(screen.getByRole('switch', { name: '메모 설정 저절로 맞추기' }).getAttribute('aria-checked')).toBe('true')
  })
})

describe('AC-10713.3 마지막으로 잰 것', () => {
  it("AC-10713.3: '{M월 D일} 불러오기: 진료 {visits}번 중 {same}번({pct}%) 그대로 나옴' + 막대(이름 · 세로 줄) + 막대 아래 글", () => {
    draw(ready())
    const box = section('마지막으로 잰 것')
    expect(within(box).getByText((_, el) => el?.tagName === 'P' && el.textContent === lastLine(EVAL))).toBeTruthy()
    expect(lastLine(EVAL)).toBe('12월 9일 불러오기: 진료 412번 중 305번(74%) 그대로 나옴')
    const bar = within(box).getByRole('img')
    expect(bar.getAttribute('aria-label')).toBe('그대로 나온 메모 74%, 처음 만들기 전 31%')
    expect(within(box).getByText('0%')).toBeTruthy()
    expect(within(box).getByText('세로 줄 = 처음 만들기 전 31%')).toBeTruthy()
    expect(within(box).getByText('100%')).toBeTruthy()
    // 채움 74% · 세로 줄 31% 자리(토큰 색)
    const [fill, line] = Array.from(bar.children) as HTMLElement[]
    expect(fill.style.width).toBe('74%')
    expect(classesOf(fill)).toContain('bg-accent')
    expect(line.style.left).toBe('31%')
    expect(classesOf(line)).toContain('bg-ink-2')
  })

  it("AC-10713.3: 표 — 이번 달 고친 메모(버림 63/236 → 26%) · 잰 진료 '최근 {일수}일 (MM/DD ~ MM/DD)' · 그대로 나옴이란", () => {
    draw(ready())
    const box = section('마지막으로 잰 것')
    const terms = Array.from(box.querySelectorAll('dt')).map((dt) => dt.textContent)
    const values = Array.from(box.querySelectorAll('dd')).map((dd) => dd.textContent)
    expect(terms).toEqual(['이번 달 고친 메모', '잰 진료', '그대로 나옴이란'])
    expect(values).toEqual(['26% · 진료 236번 중 63번', '최근 30일 (11/10 ~ 12/09)', SAME_MEANS])
  })

  it("AC-10713.3: 이번 달 숫자가 없으면 '—', 처음 만든 기록이 없으면 세로 줄 · 그 글이 없다", () => {
    draw(ready({ months: { '2026-11': { v: 300, e: 90 } }, lastEval: { ...EVAL, first: null } }))
    const box = section('마지막으로 잰 것')
    expect(Array.from(box.querySelectorAll('dd'))[0].textContent).toBe('—')
    const bar = within(box).getByRole('img')
    expect(bar.getAttribute('aria-label')).toBe('그대로 나온 메모 74%')
    expect(bar.children).toHaveLength(1)
    expect(within(box).queryByText(/세로 줄/)).toBeNull()
    expect(within(box).getByText('0%')).toBeTruthy()
    expect(within(box).getByText('100%')).toBeTruthy()
  })

  it("AC-10713.3: last_eval이 없으면 '아직 잰 것이 없어요. 청구 탭에서 [자료 불러오기]를 하면 재요.'(막대 · 표 없음)", () => {
    draw(ready({ lastEval: null }))
    const box = section('마지막으로 잰 것')
    expect(within(box).getByText(NO_EVAL)).toBeTruthy()
    expect(within(box).queryByRole('img')).toBeNull()
    expect(box.querySelector('dl')).toBeNull()
  })
})

describe('AC-10713.4 살펴볼 것', () => {
  it("AC-10713.4: '살펴볼 것' + 주황 칩 {답 안 한 물음 + 경고 수} 아래 물음 줄(띠와 같은 글 · 단추) · 경고 줄 — 답한 물음은 없다", () => {
    draw(ready())
    const box = section('살펴볼 것')
    const chip = within(box).getByText('3')
    expect(classesOf(chip)).toEqual(expect.arrayContaining(['bg-warning-soft', 'text-warning']))
    const items = within(box).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(items[0].textContent).toContain('KK090 관절강내주사')
    expect(within(items[0]).getByText('직원마다 다르게 써요: ‘Rt knee’ 12번 / ‘우측 무릎’ 9번 — 하나로 정해 주세요')).toBeTruthy()
    expect(within(items[0]).getByText('정하기 전엔 많이 쓴 쪽으로 써요.')).toBeTruthy()
    expect(within(items[0]).getAllByRole('button').map((b) => b.textContent)).toEqual(['Rt knee로', '우측 무릎으로'])
    expect(within(items[1]).getByText('처방 문구 · 원장님이 정한 문구')).toBeTruthy()
    expect(within(items[1]).getByText('설정은 ‘MBB L4,5 Rt’인데 직원은 ‘MBB Rt L4,5’로 고쳐요(진료 7번 중 6번)')).toBeTruthy()
    expect(within(items[1]).getAllByRole('button').map((b) => b.textContent)).toEqual(['고친 대로 바꾸기', '그대로'])
    expect(within(box).queryByText('이미 답한 물음')).toBeNull()
  })

  it("AC-10713.4: 경고 줄 — 종류 '청구 기준 경고', 이름은 경고 기호 + '{need} 없음'(주황), 띠와 같은 글 · 근거, [시술별 문구와 약에서 고치기] → onOpenProc", async () => {
    const { user, calls } = draw(ready())
    const warn = within(section('살펴볼 것')).getAllByRole('listitem')[2]
    expect(within(warn).getByText('청구 기준 경고')).toBeTruthy()
    const name = within(warn).getByText('K-L 등급 없음')
    expect(classesOf(name)).toContain('text-warning')
    expect(name.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(within(warn).getByText('이 병원 연골주사 메모엔 K-L 등급이 없어요. 심사 때 물을 수 있어요. 메모는 병원에서 써 온 대로 둬요.')).toBeTruthy()
    expect(within(warn).getByText('근거: 점검 규칙 ‘K-L 4등급 기록·무릎 X선 근거’ · 지난 KK090 메모 214건 중 0건에 있어요.')).toBeTruthy()
    await user.click(within(warn).getByRole('button', { name: '시술별 문구와 약에서 고치기' }))
    expect(calls.onOpenProc).toHaveBeenCalledOnce()
  })

  it('AC-10713.4: 답 안 한 물음도 경고도 없으면 이 칸이 없다', () => {
    draw(ready({ asks: [DONE_ASK], lastEval: { ...EVAL, warns: [] } }))
    expect(screen.queryByRole('region', { name: '살펴볼 것' })).toBeNull()
    expect(screen.queryByText('살펴볼 것')).toBeNull()
  })
})

describe('AC-10713.5 바뀐 것', () => {
  it("AC-10713.5: '바뀐 것' · '최근 200개까지 보여요' · 골라 보기 묶음(모두 눌림) · 표 머리 · 표 아래 작은 글", () => {
    draw(ready())
    const box = section('바뀐 것')
    expect(within(box).getByText('최근 200개까지 보여요')).toBeTruthy()
    const group = within(box).getByRole('group', { name: '누가 바꿨나로 골라 보기' })
    expect(within(group).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['모두', 'true'],
      ['저절로', 'false'],
      ['사람', 'false'],
      ['되돌린 것', 'false'],
    ])
    expect(within(log()).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(HEADS)
    expect(within(box).getByText(FOOT)).toBeTruthy()
  })

  it("AC-10713.5: '모두'는 새것부터(같은 날은 저장 차례) — 날짜 MM/DD · 종류 + 이름 · 전 · 뒤 · 근거(+ 작은 글) · 누가 · 되돌리기, 처음 만든 묶음은 한 줄", () => {
    draw(ready())
    expect(rowTexts()).toEqual([
      ['12/09', '처방 문구KK062 건초내주사', '{부위} 건초내주사', '{좌우} {부위} TS 주사 시행', '진료 24번 중 21번 이렇게 고침환자 15명', '저절로', '되돌리기'],
      ['12/09', '차트 말차트에 ‘TS’', '(없음)', '부위 손목(wrist)', '진료 23번 중 21번이 짝환자 15명', '저절로', '되돌리기'],
      ['12/05', '처방 문구MM042 도수치료(가상)', '도수치료 {분}분', '도수치료 {분}분 시행함', '고친 자리에서 [앞으로도 이렇게]', '사람이 칸은 저절로 안 바꿈', '되돌리기'],
      ['12/04', '기록기록을 새로 시작함', '', '', '', '—', ''],
      ['12/03', '처방 문구LA358 후지내측지신경차단술', '{좌우} {레벨} MBB', '{좌우} {레벨} MBB 시행', '진료 9번 중 6번 이렇게 고침환자 5명', '저절로', fixedText],
      ['12/02', '글 모양레벨 띄어쓰기', 'L4,5', 'L4, 5', '진료 18번 중 14번 이렇게 고침환자 11명', '저절로', '되돌림 12/10다시 안 배움'],
      ['12/01', '처음 만듦 · 지난 메모 2,105건으로 설정 15개를 만들었어요 · 그대로 나온 메모 31% → 68%', '15개 보기'],
    ])
  })

  it("AC-10713.5: 종류는 작은 글, {…} 칸은 파란 글자, '사람' 작은 글은 caption muted", () => {
    draw(ready())
    const cells = within(rowOf('KK062 건초내주사')).getAllByRole('cell')
    expect(classesOf(within(cells[1]).getByText('처방 문구'))).toEqual(expect.arrayContaining(['block', 'text-caption', 'text-muted']))
    const slots = Array.from(cells[3].querySelectorAll('span')).filter((s) => /^\{[^{}]+\}$/.test(s.textContent ?? ''))
    expect(slots.map((s) => s.textContent)).toEqual(['{좌우}', '{부위}'])
    for (const s of slots) expect(classesOf(s)).toContain('text-accent')
    const who = within(rowOf('MM042 도수치료(가상)')).getAllByRole('cell')[5]
    expect(classesOf(within(who).getByText('이 칸은 저절로 안 바꿈'))).toEqual(expect.arrayContaining(['block', 'text-caption', 'text-muted']))
  })

  it("AC-10713.5: 되돌린 줄은 '되돌림 {MM/DD}' + '다시 안 배움', 뒤 글은 줄 그음 · 흐림", () => {
    draw(ready())
    const cells = within(rowOf('레벨 띄어쓰기')).getAllByRole('cell')
    expect(classesOf(cells[3])).toEqual(expect.arrayContaining(['line-through', 'text-muted']))
    expect(classesOf(cells[2])).not.toContain('line-through')
    expect(within(cells[6]).queryByRole('button')).toBeNull()
    expect(classesOf(within(cells[6]).getByText('되돌림 12/10'))).toContain('font-semibold')
  })

  it("AC-10713.5: 처음 만든 묶음 [15개 보기]를 누르면 그 줄들이 바로 아래에 펼쳐지고 [접기]", async () => {
    const { user } = draw(ready())
    const open = within(log()).getByRole('button', { name: '15개 보기' })
    expect(open.getAttribute('aria-expanded')).toBe('false')
    await user.click(open)
    expect(within(log()).getByRole('button', { name: '접기' }).getAttribute('aria-expanded')).toBe('true')
    expect(rowTexts().slice(-3)).toEqual([
      ['12/01', '처음 만듦 · 지난 메모 2,105건으로 설정 15개를 만들었어요 · 그대로 나온 메모 31% → 68%', '접기'],
      ['12/01', '글 모양좌우 표기', '우측 / 좌측', 'Rt / Lt', '지난 메모 1,240건 중 1,102건이 이렇게 씀', '저절로', '되돌리기'],
      ['12/01', '처방 문구KK090 관절강내주사', '{부위} 관절강내주사 시행 {약제}', '{좌우} {부위} IA 시행 {약제} {회차}차', '진료 214번 중 176번이 이렇게 씀환자 61명', '저절로', '되돌리기'],
    ])
    await user.click(within(log()).getByRole('button', { name: '접기' }))
    expect(within(log()).queryByText('좌우 표기')).toBeNull()
  })

  it("AC-10713.5: '저절로'는 프로그램 줄과 처음 만든 묶음(기록 줄 · 사람 줄 없음), '사람'은 사람 줄만, '되돌린 것'은 되돌린 줄만(묶음 줄 없음)", async () => {
    const { user } = draw(ready())
    await user.click(filter('저절로'))
    expect(filter('저절로').getAttribute('aria-pressed')).toBe('true')
    expect(filter('모두').getAttribute('aria-pressed')).toBe('false')
    expect(rowTexts().map((cells) => cells[1])).toEqual([
      '처방 문구KK062 건초내주사',
      '차트 말차트에 ‘TS’',
      '처방 문구LA358 후지내측지신경차단술',
      '글 모양레벨 띄어쓰기',
      '처음 만듦 · 지난 메모 2,105건으로 설정 15개를 만들었어요 · 그대로 나온 메모 31% → 68%',
    ])
    await user.click(filter('사람'))
    expect(rowTexts().map((cells) => cells[1])).toEqual(['처방 문구MM042 도수치료(가상)'])
    await user.click(filter('되돌린 것'))
    expect(rowTexts().map((cells) => cells[1])).toEqual(['글 모양레벨 띄어쓰기'])
  })

  it("AC-10713.5: 맞는 줄이 없으면 '이 조건에 맞는 바뀐 것이 없어요.'", async () => {
    const { user } = draw(ready({ changes: CHANGES.filter((c) => c.who !== 'hand') }))
    await user.click(filter('사람'))
    expect(rowTexts()).toEqual([['이 조건에 맞는 바뀐 것이 없어요.']])
    cleanup()
    draw(ready({ changes: [] }))
    expect(rowTexts()).toEqual([['이 조건에 맞는 바뀐 것이 없어요.']])
  })

  it('AC-10713.5: 처음 만든 기록이 없으면 묶음 줄 없이 그 줄들을 따로 보인다', () => {
    draw(ready({ lastEval: { ...EVAL, first: null } }))
    expect(within(log()).queryByText(/처음 만듦/)).toBeNull()
    expect(rowOf('좌우 표기')).toBeTruthy()
    expect(rowOf('KK090 관절강내주사')).toBeTruthy()
  })
})

describe('AC-10713.6 [되돌리기] · 물음 답은 바로 저장', () => {
  it('AC-10713.6: [되돌리기]는 바로 onRevert(그 번호) — 되면 받은 기록으로 그 줄만 바뀐다', async () => {
    const { user, calls, redraw } = draw(ready())
    await user.click(within(rowOf('KK062 건초내주사')).getByRole('button', { name: '되돌리기' }))
    expect(calls.onRevert).toHaveBeenCalledExactlyOnceWith('c1')
    redraw(ready({ changes: CHANGES.map((c) => (c.id === 'c1' ? { ...c, undone: TODAY } : c)) }))
    await waitFor(() => expect(within(rowOf('KK062 건초내주사')).getAllByRole('cell')[6].textContent).toBe('되돌림 12/10다시 안 배움'))
    expect(within(rowOf('차트에 ‘TS’')).getByRole('button', { name: '되돌리기' })).toBeTruthy()
  })

  it("AC-10713.6: 'changed'면 '그 뒤에 이 칸을 고쳐서 되돌리지 않았어요.', 'fixed'면 되돌릴 수 없음 글(그 줄만)", async () => {
    const onRevert = vi.fn((id: string) => Promise.resolve<AutoRevertOutcome>(id === 'c1' ? 'changed' : 'fixed'))
    const { user } = draw(ready(), { onRevert })
    await user.click(within(rowOf('KK062 건초내주사')).getByRole('button', { name: '되돌리기' }))
    expect(await within(rowOf('KK062 건초내주사')).findByText(NOT_REVERTED)).toBeTruthy()
    await user.click(within(rowOf('차트에 ‘TS’')).getByRole('button', { name: '되돌리기' }))
    expect(await within(rowOf('차트에 ‘TS’')).findByText(fixedText)).toBeTruthy()
    expect(within(rowOf('MM042 도수치료(가상)')).getByRole('button', { name: '되돌리기' })).toBeTruthy()
  })

  it('AC-10713.6: 되돌리기 저장이 실패하면 그 줄 아래 E-MEMO-AUTO-FAILED 오류 카드, 다시 누를 수 있다', async () => {
    const onRevert = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce('ok')
    const { user } = draw(ready(), { onRevert })
    await user.click(within(rowOf('KK062 건초내주사')).getByRole('button', { name: '되돌리기' }))
    const card = await screen.findByRole('alert')
    expect(card.textContent).toContain(errorInfo('E-MEMO-AUTO-FAILED').what)
    expect(rowOf('KK062 건초내주사').nextElementSibling?.contains(card)).toBe(true)
    await user.click(within(rowOf('KK062 건초내주사')).getByRole('button', { name: '되돌리기' }))
    expect(onRevert).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it("AC-10713.6: 물음 단추는 바로 onAnswer — split은 고른 쪽, hand는 [고친 대로 바꾸기] = 'b' · [그대로] = 'a', 되면 '정했어요' 글(그 줄은 남는다)", async () => {
    const { user, calls, redraw } = draw(ready())
    const box = section('살펴볼 것')
    await user.click(within(box).getByRole('button', { name: '우측 무릎으로' }))
    expect(calls.onAnswer).toHaveBeenLastCalledWith('a1', 'b')
    await user.click(within(box).getByRole('button', { name: '그대로' }))
    expect(calls.onAnswer).toHaveBeenLastCalledWith('a2', 'a')
    redraw(
      ready({
        asks: [
          { ...SPLIT, answer: 'b', answered: TODAY },
          { ...HAND, answer: 'a', answered: TODAY },
          DONE_ASK,
        ],
      }),
    )
    const items = within(section('살펴볼 것')).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(within(items[0]).getByRole('status').textContent).toBe('정했어요‘우측 무릎’으로 써요. 다음 환자 메모부터 이렇게 나와요.')
    expect(within(items[1]).getByRole('status').textContent).toBe('정했어요지금 설정 그대로 둬요. 다음 환자 메모부터 이렇게 나와요.')
    expect(within(section('살펴볼 것')).getByText('1')).toBeTruthy() // 남은 것은 경고 하나
  })

  it('AC-10713.6: 물음 답 저장이 실패하면 그 줄 아래 E-MEMO-AUTO-FAILED 오류 카드, 단추는 남는다', async () => {
    const { user } = draw(ready(), { onAnswer: vi.fn(() => Promise.reject(new Error('x'))) })
    await user.click(within(section('살펴볼 것')).getByRole('button', { name: 'Rt knee로' }))
    expect((await screen.findByRole('alert')).textContent).toContain('오류 번호 E-MEMO-AUTO-FAILED')
    expect(within(section('살펴볼 것')).getByRole('button', { name: 'Rt knee로' })).toBeTruthy()
  })
})

describe('AC-10713.7 읽는 중 · 읽기 실패', () => {
  it('AC-10713.7: 읽기 실패면 E-MEMO-AUTO-FAILED 오류 카드와 [다시 불러오기] → onRetry', async () => {
    const { user, calls } = draw({ kind: 'failed' })
    expect(screen.getByText('오류 번호 E-MEMO-AUTO-FAILED')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(calls.onRetry).toHaveBeenCalledOnce()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it("AC-10713.7: 읽는 중이면 '저절로 바뀐 것을 읽는 중이에요…'", () => {
    draw({ kind: 'loading' })
    expect(screen.getByText('저절로 바뀐 것을 읽는 중이에요…')).toBeTruthy()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('AC-10713.2: 줄이 없는 의원(빈 기록)도 같은 모양 — 켜짐, 잰 것 없음, 살펴볼 것 없음, 바뀐 것 없음', () => {
    draw({ kind: 'ready', state: emptyState() })
    expect(screen.getByRole('switch', { name: '메모 설정 저절로 맞추기' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText(NO_EVAL)).toBeTruthy()
    expect(screen.queryByRole('region', { name: '살펴볼 것' })).toBeNull()
    expect(rowTexts()).toEqual([['이 조건에 맞는 바뀐 것이 없어요.']])
  })
})

describe('AC-10716.3 화면 사진 고침', () => {
  it("AC-10716.3 (나) '살펴볼 것' 목록 줄에는 목록 점이 없다(list-none)", () => {
    draw(ready())
    const items = within(section('살펴볼 것')).getAllByRole('listitem')
    expect(items.length).toBeGreaterThan(0)
    for (const item of items) expect(item.className).toContain('list-none')
  })
})
