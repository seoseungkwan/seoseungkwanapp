// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Ask, Change, FirstEval, MemoWarn } from '@/types/memoAuto'
import { AutoBand, hidesDefaultBand, type AnswerOutcome, type AutoBandState, type RevertOutcome } from './AutoBand'

// 청구 탭 메모 확인 단계의 메모 설정 띠(specs/memo-auto REQ-10711 AC-10711.4~.9, design.md 11-2절, 시안 docs/mockups/memo-auto ?s=first·few·changed·ask·warn).
// 띠 상태와 단추 콜백만 받는 그리기 부품이다: 저장은 부르는 쪽(TASK-8 useMemoAuto)이 한다. 글 · 숫자 · 코드는 모두 지어낸 것이다

afterEach(cleanup)

const change = (over: Partial<Change> & Pick<Change, 'id'>): Change => ({
  at: '2026-12-09',
  who: 'auto',
  kind: 'line',
  label: '처방 문구',
  what: 'KK062 건초내주사',
  before: '{좌우} {부위} 건초내주사 시행 {약제}',
  after: '{좌우} {부위} TS 주사 시행 ({약제})',
  ex: '예: Rt knee TS 주사 시행 (하이알)',
  n: 6,
  of: 7,
  p: 5,
  edits: [{ path: '/CODEMAP/KK062/memo', before: 'a', after: 'b' }],
  ...over,
})

// 처음 만든 묶음(시안 ?s=first): 모양 · 처방 문구 둘 · 차트 말 + 더 만든 둘
const FIRST_CHANGES: Change[] = [
  change({ id: 'f1', group: 'first', kind: 'shape', label: '글 모양', what: '좌우 표기', before: '우측 / 좌측', after: 'Rt / Lt', ex: undefined, n: 1102, of: 1240, p: undefined }),
  change({ id: 'f2', group: 'first', what: 'KK090 관절강내주사', before: '{부위} 관절강내주사 시행 {약제}', after: '{좌우} {부위} IA 시행 {약제} {회차}차', ex: '예: Rt knee IA 시행 하이알 2차', n: 176, of: 214, p: 61 }),
  change({ id: 'f3', group: 'first', what: 'LA358 후지내측지신경차단술', before: '{좌우} {레벨} 내측지 신경차단술 시행', after: '{좌우} {레벨} MBB 시행 (C-arm guide 하에)', ex: undefined, n: 71, of: 96, p: 40 }),
  change({ id: 'f4', group: 'first', kind: 'word', label: '차트 말', what: '차트에 ‘TS’', before: '(없음)', after: '부위 손목(wrist)', ex: undefined, n: 21, of: 23, p: 15 }),
  change({ id: 'f5', group: 'first', what: 'MM042 도수치료', before: '도수치료', after: '도수치료 시행', n: 30, of: 40, p: 20 }),
  change({ id: 'f6', group: 'first', what: 'MM043 체외충격파', before: '체외충격파', after: '체외충격파 시행', n: 30, of: 40, p: 20 }),
]
const FIRST_EVAL: FirstEval = { at: '2026-12-09', memos: 1240, made: 6, visits: 412, before: 128, after: 305 }

// 바뀐 것(시안 ?s=changed): 처방 문구 · 글 모양 · 차트 말
const CHANGED: Change[] = [
  change({ id: 'c1' }),
  change({ id: 'c2', kind: 'shape', label: '글 모양', what: '끝맺음', before: '… 시행', after: '… 시행함', ex: '예: Rt knee IA 시행함 하이알 2차', n: 40, of: 52, p: 38, k: 9 }),
  change({ id: 'c3', kind: 'word', label: '차트 말', what: '차트에 ‘TS’', before: '부위를 빈칸으로 둠', after: '부위 손목(wrist)', ex: undefined, n: 8, of: 9, p: 6 }),
]

// 물음(시안 ?s=ask): 직원끼리 다름(split) · 원장님이 정한 칸과 다름(hand)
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
  a: { text: 'MBB L4,5 Rt', n: 0, edits: [] },
  b: { text: 'MBB Rt L4,5', n: 6, edits: [] },
  of: 7,
}

const WARN: MemoWarn = { ruleId: 'HY-11', title: 'K-L 4등급 기록·무릎 X선 근거', target: '연골주사', need: 'K-L 등급', code: 'KK090', n: 1214, k: 0 }

const EMPTY: AutoBandState = { asks: [], warns: [], changed: [], first: null, few: null }
const SETTINGS = '설정 › 병원 문구 › 저절로 바뀐 것'
const FIXED = '값이 커서 여기서는 되돌릴 수 없어요. 설정에서 손으로 고쳐 주세요.'

function draw(state: Partial<AutoBandState>, over: { revert?: RevertOutcome | Promise<RevertOutcome>; answer?: AnswerOutcome } = {}) {
  const onRevert = vi.fn<(id: string) => Promise<RevertOutcome>>(() => Promise.resolve(over.revert ?? 'ok'))
  const onAnswer = vi.fn<(id: string, pick: 'a' | 'b') => Promise<AnswerOutcome>>(() => Promise.resolve(over.answer ?? 'ok'))
  const onClose = vi.fn<(ids: string[]) => void>()
  const made = render(<AutoBand state={{ ...EMPTY, ...state }} onRevert={onRevert} onAnswer={onAnswer} onClose={onClose} />)
  return { onRevert, onAnswer, onClose, user: userEvent.setup(), ...made }
}
const firstBand = () => screen.getByRole('region', { name: '처음 만든 메모 설정' })
const changedBand = () => screen.getByRole('region', { name: '바뀐 메모 설정' })
const askBand = () => screen.getByRole('region', { name: '메모 설정 물음' })
/** 펼친 줄(무엇 · 전 → 뒤 · 근거 · 단추) */
const rowsOf = (band: HTMLElement) => within(band).queryAllByRole('listitem')
const rowOf = (band: HTMLElement, what: string) => rowsOf(band).find((item) => item.textContent?.includes(what))!

describe('AC-10711.4 처음 만듦 띠', () => {
  it('AC-10711.4: 띠 글은 지난 메모 수 · 이번 기간 그대로 나온 %(버림) · 전 %이고 [바뀐 것 보기] · [닫기]가 있다. 접힌 채로는 줄이 없다', () => {
    draw({ first: { eval: FIRST_EVAL, changes: FIRST_CHANGES } })
    const band = firstBand()
    expect(band.textContent).toContain('지난 메모 1,240건으로 이 병원 메모 설정을 만들었어요. 이번 기간 메모의 74%가 그대로 나와요(전에는 31%).')
    const open = within(band).getByRole('button', { name: '바뀐 것 보기' })
    expect(open.getAttribute('aria-expanded')).toBe('false')
    expect(within(band).getByRole('button', { name: '닫기' })).toBeTruthy()
    expect(rowsOf(band)).toHaveLength(0)
  })

  it('AC-10711.4: [바뀐 것 보기]는 4줄(무엇 · 전 → 뒤 · 근거 · [되돌리기])과 끝 줄을 펼치고 단추 글이 [접기]가 된다. 근거 숫자는 세 자리마다 쉼표다', async () => {
    const { user } = draw({ first: { eval: FIRST_EVAL, changes: FIRST_CHANGES } })
    await user.click(within(firstBand()).getByRole('button', { name: '바뀐 것 보기' }))
    const band = firstBand()
    const close = within(band).getByRole('button', { name: '접기' })
    expect(close.getAttribute('aria-expanded')).toBe('true')
    const rows = rowsOf(band)
    expect(rows).toHaveLength(4)
    expect(rows[0]!.textContent).toContain('글 모양')
    expect(rows[0]!.textContent).toContain('좌우 표기')
    expect(rows[0]!.textContent).toContain('지난 메모 1,240건 중 1,102건이 이렇게 씀')
    expect(rows[1]!.textContent).toContain('진료 214번 중 176번이 이렇게 씀')
    expect(rows[1]!.textContent).toContain('환자 61명')
    expect(rows[1]!.textContent).toContain('예: Rt knee IA 시행 하이알 2차')
    expect(rows[3]!.textContent).toContain('진료 23번 중 21번이 짝')
    expect(rows[3]!.textContent).toContain('(없음)')
    expect(rows[3]!.textContent).toContain('부위 손목(wrist)')
    for (const row of rows) expect(within(row).getByRole('button', { name: '되돌리기' })).toBeTruthy()
    expect(within(band).getByText(/그 밖에/).textContent).toBe(`그 밖에 2개를 더 만들었어요. 모두 보기: ${SETTINGS} · 되돌리면 기본 문구로 돌아가고, 다시 배우지 않아요.`)
    expect(within(band).getByRole('link', { name: SETTINGS }).getAttribute('href')).toBe('/settings?ptab=auto')
    await user.click(close)
    expect(rowsOf(firstBand())).toHaveLength(0)
    expect(within(firstBand()).getByRole('button', { name: '바뀐 것 보기' })).toBeTruthy()
  })

  it("AC-10711.4: 바뀜이 4개 이하면 '그 밖에 …' 글 없이 끝 줄이 '모두 보기 …'다", async () => {
    const { user } = draw({ first: { eval: { ...FIRST_EVAL, made: 2 }, changes: FIRST_CHANGES.slice(0, 2) } })
    await user.click(within(firstBand()).getByRole('button', { name: '바뀐 것 보기' }))
    expect(rowsOf(firstBand())).toHaveLength(2)
    expect(firstBand().textContent).not.toContain('그 밖에')
    expect(within(firstBand()).getByText(/모두 보기/).textContent).toBe(`모두 보기: ${SETTINGS} · 되돌리면 기본 문구로 돌아가고, 다시 배우지 않아요.`)
  })

  it('AC-10711.4: [닫기]는 그 묶음 바뀜 번호를 모두 본 것으로 넘기고 띠 대신 닫았다는 글을 보인다', async () => {
    const { user, onClose } = draw({ first: { eval: FIRST_EVAL, changes: FIRST_CHANGES } })
    await user.click(within(firstBand()).getByRole('button', { name: '닫기' }))
    expect(onClose).toHaveBeenCalledWith(['f1', 'f2', 'f3', 'f4', 'f5', 'f6'])
    expect(screen.queryByRole('region', { name: '처음 만든 메모 설정' })).toBeNull()
    const note = screen.getByRole('status')
    expect(note.textContent).toBe(`띠를 닫았어요. 바뀐 것은 ${SETTINGS}에서 다시 볼 수 있어요.`)
    expect(within(note).getByRole('link', { name: SETTINGS }).getAttribute('href')).toBe('/settings?ptab=auto')
  })

  it('AC-10711.4: 처음 만든 줄의 [되돌리기]는 그 바뀜 번호로 부르고, 되면 그 줄이 되돌렸어요 · 다시 배우지 않아요와 뒤 글 줄 그음이다', async () => {
    const { user, onRevert } = draw({ first: { eval: FIRST_EVAL, changes: FIRST_CHANGES } })
    await user.click(within(firstBand()).getByRole('button', { name: '바뀐 것 보기' }))
    await user.click(within(rowOf(firstBand(), 'KK090 관절강내주사')).getByRole('button', { name: '되돌리기' }))
    expect(onRevert).toHaveBeenCalledWith('f2')
    const row = rowOf(firstBand(), 'KK090 관절강내주사')
    expect(within(row).getByRole('status').textContent).toBe('되돌렸어요다시 배우지 않아요')
    expect(within(row).queryByRole('button', { name: '되돌리기' })).toBeNull()
    expect(row.querySelector('[data-part="after"]')!.className.split(/\s+/)).toContain('line-through')
  })
})

describe('AC-10711.5 지난 메모 적음 띠', () => {
  it('AC-10711.5: 띠 글 · 작은 글 · [처음 질문 하기](/settings/first-run)이고 [닫기]가 없다', () => {
    draw({ few: 18 })
    const band = screen.getByRole('region', { name: '메모 설정 알림' })
    expect(band.textContent).toContain('지난 메모가 적어(18건) 설정을 만들지 못했어요. 처음 질문으로 맞춰 주세요.')
    expect(within(band).getByText('지금 메모는 기본 문구로 만들었어요. 메모 든 진료가 30건 넘게 모이면 다음 불러오기 때 다시 만들어 봐요.')).toBeTruthy()
    expect(within(band).getByRole('link', { name: '처음 질문 하기' }).getAttribute('href')).toBe('/settings/first-run')
    expect(within(band).queryByRole('button', { name: '닫기' })).toBeNull()
  })

  it('AC-10711.5: hidesDefaultBand는 적음 띠가 있을 때만 참이다(그때 기본 문구 띠를 숨긴다)', () => {
    expect(hidesDefaultBand({ ...EMPTY, few: 18 })).toBe(true)
    expect(hidesDefaultBand({ ...EMPTY, few: 0 })).toBe(true)
    expect(hidesDefaultBand(EMPTY)).toBe(false)
    expect(hidesDefaultBand(null)).toBe(false)
  })
})

describe('AC-10711.6 바뀐 것 띠', () => {
  it('AC-10711.6: 띠 글은 바뀐 수(기록 다시 시작 줄은 빼고)와 설명이고 [바뀐 것 보기] · [닫기]가 있다', () => {
    const reset = change({ id: 'r1', kind: 'reset', label: '기록', what: '기록을 새로 시작함', before: '', after: '', edits: [], fixed: true, seen: true })
    draw({ changed: [...CHANGED, reset] })
    const band = changedBand()
    expect(band.textContent).toContain('이번 불러오기부터 메모 설정 3개가 바뀌었어요. 직원이 여러 번 똑같이 고친 것을 넣었어요. 넣어서 그대로 나오는 메모가 줄지 않을 때만 넣어요.')
    expect(within(band).getByRole('button', { name: '바뀐 것 보기' })).toBeTruthy()
    expect(within(band).getByRole('button', { name: '닫기' })).toBeTruthy()
  })

  it("AC-10711.6: 펼친 줄은 작은 종류 + 굵은 이름 · '전' · '뒤'(칸은 파란 글자) · '예: …' · 근거 '진료 {of}번 중 {n}번 이렇게 고침' + '환자 {p}명'(모양은 '· 처방 {k}가지') · [되돌리기]이고 끝 줄이 있다", async () => {
    const { user } = draw({ changed: CHANGED })
    await user.click(within(changedBand()).getByRole('button', { name: '바뀐 것 보기' }))
    const band = changedBand()
    const rows = rowsOf(band)
    expect(rows).toHaveLength(3)
    const line = rows[0]!
    expect(within(line).getByText('처방 문구').className).toContain('text-muted')
    expect(within(line).getByText('KK062 건초내주사').className).toContain('font-semibold')
    expect(within(line).getByText('전')).toBeTruthy()
    expect(within(line).getByText('뒤')).toBeTruthy()
    const before = line.querySelector('[data-part="before"]')!
    expect(before.textContent).toBe('{좌우} {부위} 건초내주사 시행 {약제}')
    const tokens = [...before.querySelectorAll('span')].map((item) => item.textContent)
    expect(tokens).toEqual(['{좌우}', '{부위}', '{약제}'])
    for (const token of before.querySelectorAll('span')) expect(token.className.split(/\s+/)).toContain('text-accent')
    expect(line.querySelector('[data-part="after"]')!.textContent).toBe('{좌우} {부위} TS 주사 시행 ({약제})')
    expect(within(line).getByText('예: Rt knee TS 주사 시행 (하이알)')).toBeTruthy()
    expect(within(line).getByText('진료 7번 중 6번 이렇게 고침')).toBeTruthy()
    expect(within(line).getByText('환자 5명')).toBeTruthy()
    expect(within(line).getByRole('button', { name: '되돌리기' })).toBeTruthy()
    expect(within(rows[1]!).getByText('진료 52번 중 40번 이렇게 고침')).toBeTruthy()
    expect(within(rows[1]!).getByText('환자 38명 · 처방 9가지')).toBeTruthy()
    expect(within(band).getByText(/되돌리면 바로 전 글로/).textContent).toBe(`되돌리면 바로 전 글로 돌아가고, 그 고침은 다시 배우지 않아요. 지난 기록은 ${SETTINGS}에 있어요.`)
  })

  it('AC-10711.6: 펼친 줄은 4줄까지다', async () => {
    const many = [...CHANGED, change({ id: 'c4', what: 'KK091 가상주사' }), change({ id: 'c5', what: 'KK092 가상주사' })]
    const { user } = draw({ changed: many })
    await user.click(within(changedBand()).getByRole('button', { name: '바뀐 것 보기' }))
    expect(rowsOf(changedBand())).toHaveLength(4)
    expect(changedBand().textContent).toContain('메모 설정 5개가 바뀌었어요')
  })

  it('AC-10711.6 · AC-10703.7: 되돌릴 수 없는 바뀜(fixed)은 [되돌리기] 대신 작은 글이고, 이미 되돌린 바뀜은 되돌렸어요 · 다시 배우지 않아요와 뒤 글 줄 그음이다', async () => {
    const { user } = draw({ changed: [change({ id: 'c1', fixed: true }), { ...CHANGED[2]!, undone: '2026-12-10' }] })
    await user.click(within(changedBand()).getByRole('button', { name: '바뀐 것 보기' }))
    const [fixed, undone] = rowsOf(changedBand())
    expect(within(fixed!).queryByRole('button', { name: '되돌리기' })).toBeNull()
    expect(within(fixed!).getByText(FIXED)).toBeTruthy()
    expect(within(undone!).queryByRole('button', { name: '되돌리기' })).toBeNull()
    expect(within(undone!).getByRole('status').textContent).toBe('되돌렸어요다시 배우지 않아요')
    const after = undone!.querySelector('[data-part="after"]')!
    expect(after.className.split(/\s+/)).toEqual(expect.arrayContaining(['line-through', 'text-muted']))
  })

  it('AC-10711.6: [되돌리기]가 되면 그 줄만 되돌렸어요로 바뀌고 다른 줄의 단추는 그대로다', async () => {
    const { user, onRevert } = draw({ changed: CHANGED })
    await user.click(within(changedBand()).getByRole('button', { name: '바뀐 것 보기' }))
    await user.click(within(rowOf(changedBand(), '끝맺음')).getByRole('button', { name: '되돌리기' }))
    expect(onRevert).toHaveBeenCalledTimes(1)
    expect(onRevert).toHaveBeenCalledWith('c2')
    expect(within(rowOf(changedBand(), '끝맺음')).getByRole('status').textContent).toBe('되돌렸어요다시 배우지 않아요')
    expect(within(rowOf(changedBand(), 'KK062 건초내주사')).getByRole('button', { name: '되돌리기' })).toBeTruthy()
  })

  it("AC-10711.6: 되돌리기가 'changed'면 '그 뒤에 이 칸을 고쳐서 되돌리지 않았어요.'이고 단추가 없어진다", async () => {
    const { user } = draw({ changed: CHANGED }, { revert: 'changed' })
    await user.click(within(changedBand()).getByRole('button', { name: '바뀐 것 보기' }))
    await user.click(within(rowOf(changedBand(), 'KK062 건초내주사')).getByRole('button', { name: '되돌리기' }))
    const row = rowOf(changedBand(), 'KK062 건초내주사')
    expect(within(row).getByText('그 뒤에 이 칸을 고쳐서 되돌리지 않았어요.')).toBeTruthy()
    expect(within(row).queryByRole('button', { name: '되돌리기' })).toBeNull()
  })

  it("AC-10711.6 · AC-10703.7: 되돌리기가 'fixed'면 되돌릴 수 없다는 작은 글이다", async () => {
    const { user } = draw({ changed: CHANGED }, { revert: 'fixed' })
    await user.click(within(changedBand()).getByRole('button', { name: '바뀐 것 보기' }))
    await user.click(within(rowOf(changedBand(), 'KK062 건초내주사')).getByRole('button', { name: '되돌리기' }))
    expect(within(rowOf(changedBand(), 'KK062 건초내주사')).getByText(FIXED)).toBeTruthy()
  })

  it('AC-10711.6: 되돌리기가 실패하면 그 줄에 E-MEMO-AUTO-FAILED 오류 카드이고 [되돌리기]로 다시 할 수 있다', async () => {
    const { user, onRevert } = draw({ changed: CHANGED }, { revert: 'failed' })
    await user.click(within(changedBand()).getByRole('button', { name: '바뀐 것 보기' }))
    await user.click(within(rowOf(changedBand(), 'KK062 건초내주사')).getByRole('button', { name: '되돌리기' }))
    const row = rowOf(changedBand(), 'KK062 건초내주사')
    expect(within(row).getByRole('alert').textContent).toContain('오류 번호 E-MEMO-AUTO-FAILED')
    expect(within(row).getByRole('alert').textContent).toContain('메모 설정 저절로 맞추기 기록을 읽거나 저장하지 못했어요')
    await user.click(within(row).getByRole('button', { name: '되돌리기' }))
    expect(onRevert).toHaveBeenCalledTimes(2)
  })

  it('AC-10711.6: 되돌리는 동안 그 단추는 기다림(aria-busy)이고 다시 눌러도 한 번만 부른다', async () => {
    let finish: (value: RevertOutcome) => void = () => {}
    const waiting = new Promise<RevertOutcome>((resolve) => {
      finish = resolve
    })
    const { user, onRevert } = draw({ changed: CHANGED }, { revert: waiting })
    await user.click(within(changedBand()).getByRole('button', { name: '바뀐 것 보기' }))
    const button = within(rowOf(changedBand(), 'KK062 건초내주사')).getByRole('button', { name: '되돌리기' })
    await user.click(button)
    expect(button.getAttribute('aria-busy')).toBe('true')
    await user.click(button)
    expect(onRevert).toHaveBeenCalledTimes(1)
    await act(async () => finish('ok'))
    expect(within(rowOf(changedBand(), 'KK062 건초내주사')).getByRole('status').textContent).toBe('되돌렸어요다시 배우지 않아요')
  })

  it('AC-10711.6: [닫기]는 이 띠의 바뀜 번호를 넘기고 닫았다는 글을 보인다', async () => {
    const { user, onClose } = draw({ changed: CHANGED })
    await user.click(within(changedBand()).getByRole('button', { name: '닫기' }))
    expect(onClose).toHaveBeenCalledWith(['c1', 'c2', 'c3'])
    expect(screen.queryByRole('region', { name: '바뀐 메모 설정' })).toBeNull()
    expect(screen.getByRole('status').textContent).toBe(`띠를 닫았어요. 바뀐 것은 ${SETTINGS}에서 다시 볼 수 있어요.`)
  })
})

describe('AC-10711.7 물음 띠', () => {
  it('AC-10711.7: 띠 글은 물음 수와 작은 글이고 닫기가 없으며 늘 펼쳐 있다', () => {
    draw({ asks: [SPLIT, HAND] })
    const band = askBand()
    expect(within(band).getByText('메모 설정을 정해 주세요 · 물음 2개')).toBeTruthy()
    expect(within(band).getByText('답하기 전에도 메모는 만들어져요. 이 띠는 정할 때까지 남아요.')).toBeTruthy()
    expect(within(band).queryByRole('button', { name: '닫기' })).toBeNull()
    expect(rowsOf(band)).toHaveLength(2)
  })

  it("AC-10711.7: split 줄은 종류 · 이름 · '직원마다 다르게 써요 …' + '정하기 전엔 많이 쓴 쪽으로 써요.'이고 단추는 [Rt knee로] [우측 무릎으로], 둘 다 보조 단추다", () => {
    draw({ asks: [SPLIT] })
    const row = rowsOf(askBand())[0]!
    expect(within(row).getByText('처방 문구')).toBeTruthy()
    expect(within(row).getByText('KK090 관절강내주사')).toBeTruthy()
    expect(within(row).getByText('직원마다 다르게 써요: ‘Rt knee’ 12번 / ‘우측 무릎’ 9번 — 하나로 정해 주세요')).toBeTruthy()
    expect(within(row).getByText('정하기 전엔 많이 쓴 쪽으로 써요.')).toBeTruthy()
    const buttons = within(row).getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual(['Rt knee로', '우측 무릎으로'])
    for (const button of buttons) {
      expect(button.className).toContain('bg-surface')
      expect(button.className).not.toContain('bg-accent ')
    }
  })

  it("AC-10711.7: hand 줄은 '설정은 … 인데 직원은 …로 고쳐요(진료 {of}번 중 {n}번)' + '원장님이 직접 정한 문구라 저절로 바꾸지 않았어요.'이고 단추는 [고친 대로 바꾸기] [그대로]다", () => {
    draw({ asks: [HAND] })
    const row = rowsOf(askBand())[0]!
    expect(within(row).getByText('처방 문구 · 원장님이 정한 문구')).toBeTruthy()
    expect(within(row).getByText('설정은 ‘MBB L4,5 Rt’인데 직원은 ‘MBB Rt L4,5’로 고쳐요(진료 7번 중 6번)')).toBeTruthy()
    expect(within(row).getByText('원장님이 직접 정한 문구라 저절로 바꾸지 않았어요.')).toBeTruthy()
    expect(within(row).getAllByRole('button').map((button) => button.textContent)).toEqual(['고친 대로 바꾸기', '그대로'])
  })

  it("AC-10711.7: 답하면 그 줄이 '정했어요' + 고른 글 + '. 다음 환자 메모부터 이렇게 나와요.'가 되고 띠 글의 물음 수가 준다. 다 답하면 ' · 다 정했어요'", async () => {
    const { user, onAnswer } = draw({ asks: [SPLIT, HAND] })
    await user.click(within(rowOf(askBand(), 'KK090 관절강내주사')).getByRole('button', { name: 'Rt knee로' }))
    expect(onAnswer).toHaveBeenCalledWith('a1', 'a')
    const split = rowOf(askBand(), 'KK090 관절강내주사')
    expect(within(split).getByRole('status').textContent).toBe('정했어요‘Rt knee’로 써요. 다음 환자 메모부터 이렇게 나와요.')
    expect(within(split).queryByRole('button')).toBeNull()
    expect(within(askBand()).getByText('메모 설정을 정해 주세요 · 물음 1개')).toBeTruthy()
    await user.click(within(rowOf(askBand(), 'LA358')).getByRole('button', { name: '고친 대로 바꾸기' }))
    expect(onAnswer).toHaveBeenLastCalledWith('a2', 'b')
    expect(within(rowOf(askBand(), 'LA358')).getByRole('status').textContent).toBe('정했어요‘MBB Rt L4,5’로 바꿨어요. 다음 환자 메모부터 이렇게 나와요.')
    expect(within(askBand()).getByText('메모 설정을 정해 주세요 · 다 정했어요')).toBeTruthy()
  })

  it("AC-10711.7: split의 둘째 단추는 'b', hand의 [그대로]는 'a'이고 '지금 설정 그대로 둬요'다. 받은 상태에 이미 답이 있으면 처음부터 정했어요 줄이다", async () => {
    const { user, onAnswer } = draw({ asks: [SPLIT, HAND, { ...SPLIT, id: 'a3', what: 'KK091 가상주사', answer: 'b', answered: '2026-12-10' }] })
    expect(within(rowOf(askBand(), 'KK091 가상주사')).getByRole('status').textContent).toBe('정했어요‘우측 무릎’으로 써요. 다음 환자 메모부터 이렇게 나와요.')
    expect(within(askBand()).getByText('메모 설정을 정해 주세요 · 물음 2개')).toBeTruthy()
    await user.click(within(rowOf(askBand(), 'KK090 관절강내주사')).getByRole('button', { name: '우측 무릎으로' }))
    expect(onAnswer).toHaveBeenCalledWith('a1', 'b')
    await user.click(within(rowOf(askBand(), 'LA358')).getByRole('button', { name: '그대로' }))
    expect(onAnswer).toHaveBeenLastCalledWith('a2', 'a')
    expect(within(rowOf(askBand(), 'LA358')).getByRole('status').textContent).toBe('정했어요지금 설정 그대로 둬요. 다음 환자 메모부터 이렇게 나와요.')
  })

  it('AC-10711.7: 답 저장이 실패하면 그 줄에 E-MEMO-AUTO-FAILED 오류 카드이고 단추가 남는다', async () => {
    const { user } = draw({ asks: [SPLIT] }, { answer: 'failed' })
    await user.click(within(rowsOf(askBand())[0]!).getByRole('button', { name: 'Rt knee로' }))
    const row = rowsOf(askBand())[0]!
    expect(within(row).getByRole('alert').textContent).toContain('오류 번호 E-MEMO-AUTO-FAILED')
    expect(within(row).getByRole('button', { name: 'Rt knee로' })).toBeTruthy()
    expect(within(askBand()).getByText('메모 설정을 정해 주세요 · 물음 1개')).toBeTruthy()
  })
})

describe('AC-10711.8 청구 기준 경고 띠', () => {
  it("AC-10711.8: 경고마다 주황 띠(! 기호) '이 병원 {target} 메모엔 {need}이/가 없어요. …' · 근거 작은 글 · [설정 열기](/settings?ptab=auto)다", () => {
    draw({ warns: [WARN, { ...WARN, ruleId: 'LA-21', title: '신경차단술 실시 부위·좌우', target: '신경차단술', need: '좌우', code: 'LA358', n: 96, k: 3 }] })
    const bands = screen.getAllByRole('region', { name: '청구 기준 경고' })
    expect(bands).toHaveLength(2)
    const [kl, side] = bands
    expect(kl!.textContent).toContain('이 병원 연골주사 메모엔 K-L 등급이 없어요. 심사 때 물을 수 있어요. 메모는 병원에서 써 온 대로 둬요.')
    expect(within(kl!).getByText('근거: 점검 규칙 ‘K-L 4등급 기록·무릎 X선 근거’ · 지난 KK090 메모 1,214건 중 0건에 있어요.')).toBeTruthy()
    expect(within(kl!).getByRole('link', { name: '설정 열기' }).getAttribute('href')).toBe('/settings?ptab=auto')
    expect(side!.textContent).toContain('이 병원 신경차단술 메모엔 좌우가 없어요.')
    for (const band of bands) {
      const head = band.firstElementChild as HTMLElement
      expect(head.className.split(/\s+/)).toContain('bg-warning-soft')
      expect(head.querySelector('[data-icon="warn"] svg')).not.toBeNull()
    }
  })
})

describe('AC-10711.9 띠 차례 · 색', () => {
  it('AC-10711.9: 차례는 물음 → 경고 → 바뀐 것 → 처음 만듦이다', () => {
    const { container } = draw({ asks: [SPLIT], warns: [WARN], changed: CHANGED, first: { eval: FIRST_EVAL, changes: FIRST_CHANGES } })
    const order = [...container.querySelectorAll('section[aria-label]')].map((band) => band.getAttribute('aria-label'))
    expect(order).toEqual(['메모 설정 물음', '청구 기준 경고', '바뀐 메모 설정', '처음 만든 메모 설정'])
  })

  it('AC-10711.9: 적음 띠는 처음 만듦 자리(맨 끝)다', () => {
    const { container } = draw({ asks: [SPLIT], warns: [WARN], changed: CHANGED, few: 18 })
    const order = [...container.querySelectorAll('section[aria-label]')].map((band) => band.getAttribute('aria-label'))
    expect(order).toEqual(['메모 설정 물음', '청구 기준 경고', '바뀐 메모 설정', '메모 설정 알림'])
  })

  it('AC-10711.9: 알림 · 물음은 파랑(accent-soft), 경고만 주황(warning-soft)이고 빨강은 없다. 띠마다 기호와 글이 함께 있다', () => {
    const { container } = draw({ asks: [SPLIT], warns: [WARN], changed: CHANGED, first: { eval: FIRST_EVAL, changes: FIRST_CHANGES } })
    for (const band of container.querySelectorAll('section[aria-label]')) {
      const head = band.firstElementChild as HTMLElement
      const tone = head.className.split(/\s+/)
      if (band.getAttribute('aria-label') === '청구 기준 경고') {
        expect(tone).toContain('bg-warning-soft')
        expect(tone).not.toContain('bg-accent-soft')
      } else {
        expect(tone).toContain('bg-accent-soft')
        expect(tone).not.toContain('bg-warning-soft')
      }
      expect(head.querySelector('svg')).not.toBeNull()
      expect(head.textContent!.trim().length).toBeGreaterThan(0)
    }
    expect(container.innerHTML).not.toMatch(/negative/)
  })

  it('띠 상태가 모두 비면 아무것도 그리지 않는다', () => {
    const { container } = draw({})
    expect(container.innerHTML).toBe('')
  })
})

describe('AC-10716.3 화면 사진 고침', () => {
  it('AC-10716.3 (가) 펼친 띠 목록은 줄(li)마다 아래 구분선이 있고 마지막 줄만 없다 — 줄 칸에는 선을 두지 않는다', async () => {
    const { user } = draw({ first: { eval: FIRST_EVAL, changes: FIRST_CHANGES } })
    await user.click(within(firstBand()).getByRole('button', { name: '바뀐 것 보기' }))
    for (const row of rowsOf(firstBand())) {
      expect(row.className).toContain('border-b')
      expect(row.className).toContain('border-line')
      expect(row.className).toContain('last:border-b-0')
      expect((row.firstElementChild as HTMLElement).className).not.toContain('border-b')
    }
  })
  it('AC-10716.3 (다) [처음 질문 하기] · [설정 열기] 단추 글자에 밑줄이 없다', () => {
    draw({ few: 18, warns: [WARN] })
    expect(screen.getByRole('link', { name: '처음 질문 하기' }).className).toContain('no-underline')
    expect(screen.getByRole('link', { name: '설정 열기' }).className).toContain('no-underline')
  })
})
