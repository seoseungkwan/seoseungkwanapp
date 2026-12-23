// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { MemoTableRow, TargetRow } from '@/types/precheck'
import { APPEND_NAME, LEFT_GROUPS, LIST_ORDER } from './leftGroups'
import { MemoDetail, type CopyStatus } from './MemoDetail'

// 오른쪽 고른 환자 상세(memo-split REQ-3105·REQ-3103의 상태 줄, 시안 4의 .detail). 줄은 props로만 받는다. 이름·차트·글은 모두 지어낸 것이다

afterEach(cleanup)

const row = (over: Partial<TargetRow> = {}): TargetRow => ({
  key: 'A',
  date: '2026-11-02',
  text: '◈가상 메모 A\n◈가상 둘째 줄',
  hasMemo: true,
  unfinished: false,
  compare: '비트에 없음',
  chart: '9001',
  name: '가상환자A',
  rx: ['LA901'],
  rxNames: ['가상시술 가'],
  warned: false,
  sameDay: 1,
  foundByPc: false,
  chip: '새 메모',
  done: false,
  chartLines: [],
  rxRows: [],
  ...over,
})
const tableRow = (over: Partial<MemoTableRow> = {}): MemoTableRow => ({
  key: 'A',
  date: '2026-11-02',
  text: '◈가상 메모 A',
  hasMemo: true,
  unfinished: false,
  compare: '비트에 없음',
  chart: '9001',
  name: '가상환자A',
  rxNames: [],
  edited: false,
  missing: [],
  done: false,
  unsaved: false,
  afterEntry: false,
  ...over,
})

type Props = Parameters<typeof MemoDetail>[0]
function propsOf(over: Partial<Props> = {}) {
  const on = { onPrev: vi.fn(), onNext: vi.fn(), onCopy: vi.fn(), onUndone: vi.fn(), onEdit: vi.fn(), onEditDone: vi.fn(), onApprove: vi.fn(), onHeldRetry: vi.fn() }
  const props: Props = {
    row: row(),
    group: 'batch',
    groupName: '입력할 사람',
    position: { index: 2, total: 10 },
    tableRow: undefined,
    canPrev: true,
    canNext: true,
    status: 'ready',
    copying: false,
    failed: false,
    copyDisabled: false,
    undoDisabled: false,
    editing: false,
    locked: false,
    reading: false,
    startBlocked: false,
    showUnsaved: false,
    heldCount: 0,
    card: (
      <div role="group" aria-label="비트에 저장된 청구메모">
        가짜 비트 카드
      </div>
    ),
    ...on,
    ...over,
  }
  return { on: { ...on, ...over }, props }
}
function show(over: Partial<Props> = {}) {
  const { on, props } = propsOf(over)
  const view = render(<MemoDetail {...props} />)
  return { on, view, props }
}
/** 화면(MemoPanel)처럼 고치는 중을 쥐는 감싸개: onEdit이면 열고, onEditDone·onCopy면 닫는다(claim-memo-tune REQ-9417) */
function Live(props: Props) {
  const [editing, setEditing] = useState(props.editing)
  return (
    <MemoDetail
      {...props}
      editing={editing}
      status={editing ? 'editing' : props.status}
      onEdit={() => {
        props.onEdit()
        setEditing(true)
      }}
      onEditDone={(text) => {
        props.onEditDone(text)
        setEditing(false)
      }}
      onCopy={(...text: [string?]) => {
        props.onCopy(...text)
        setEditing(false)
      }}
    />
  )
}
function showLive(over: Partial<Props> = {}) {
  const { on, props } = propsOf(over)
  const view = render(<Live {...props} />)
  return { on, view, props }
}
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const copyButton = () => button(/복사/)
const actionBar = () => copyButton().parentElement as HTMLElement
const statusLine = () => actionBar().lastElementChild as HTMLElement
const markup = (name: 'check' | 'x', size: number) => renderToStaticMarkup(<Icon name={name} size={size} />)

describe('AC-3105.1 머리', () => {
  it("AC-3105.1: 맨 위에 '{묶음 이름} {i} / {n}'(파랑), 크게 이름과 상태 표, '진료일 M/D (요일) | 차트 번호'가 있다", () => {
    show()
    const position = screen.getByText('입력할 사람 2 / 10')
    expect(position.className).toContain('text-accent-strong')
    const name = screen.getByRole('heading', { name: '가상환자A' })
    expect(name.className).toContain('text-title')
    expect(name.className).toContain('font-semibold')
    expect(name.parentElement!.textContent).toBe('가상환자A새 메모')
    expect(screen.getByText('진료일').parentElement!.textContent).toBe('진료일 11/2 (월) | 차트 9001')
  })

  it('AC-3105.1·AC-3103.3: 머리의 상태 표는 목록과 같다(복사 못 함 → 완료 → 메모 바꿈)', () => {
    show({ row: row({ done: true, chip: '메모 바꿈', compare: '다름', inBit: '◈가상 비트 글' }), failed: true })
    const tags = [...screen.getByRole('heading', { name: '가상환자A' }).parentElement!.children].slice(1)
    expect(tags.map((tag) => tag.textContent)).toEqual(['복사 못 함', '완료', '! 메모 바꿈'])
    expect(tags[0].querySelector('svg')!.outerHTML).toBe(markup('x', 12))
    expect(tags[1].querySelector('svg')!.outerHTML).toBe(markup('check', 12))
  })

  it('AC-3105.1: 오른쪽에 [↑ 앞 사람]·[↓ 다음 사람]이 있고 맨 앞·맨 뒤면 막히며, 누르면 알린다. 옆에 키보드 ↑ ↓ 안내가 있다', async () => {
    const user = userEvent.setup()
    const first = show({ canPrev: false, canNext: true })
    expect(button('↑ 앞 사람').disabled).toBe(true)
    expect(button('↓ 다음 사람').disabled).toBe(false)
    await user.click(button('↓ 다음 사람'))
    expect(first.on.onNext).toHaveBeenCalledTimes(1)
    const hint = screen.getByText('키보드')
    expect(hint.textContent).toBe('키보드 ↑ ↓')
    expect([...hint.querySelectorAll('kbd')].map((kbd) => kbd.textContent)).toEqual(['↑', '↓'])
    cleanup()
    const last = show({ canPrev: true, canNext: false })
    expect(button('↑ 앞 사람').disabled).toBe(false)
    expect(button('↓ 다음 사람').disabled).toBe(true)
    await user.click(button('↑ 앞 사람'))
    expect(last.on.onPrev).toHaveBeenCalledTimes(1)
  })

  it.each(LIST_ORDER)('AC-3105.1: 빠지는 묶음(%s)이면 그 묶음의 까닭 글이 머리 아래 있다', (reason) => {
    show({ group: reason, groupName: LEFT_GROUPS[reason].name, row: row({ chip: null }) })
    expect(screen.getByText(LEFT_GROUPS[reason].why)).toBeTruthy()
    expect(screen.getByText(`${LEFT_GROUPS[reason].name} 2 / 10`)).toBeTruthy()
  })

  it('AC-3105.1: 입력할 사람 묶음에는 까닭 글이 없다', () => {
    show()
    const text = document.body.textContent!
    for (const reason of LIST_ORDER) expect(text).not.toContain(LEFT_GROUPS[reason].why)
  })

  it("AC-3105.1: 직접 입력이면 '같은 날 진료 n건' 또는 '지난 입력 때 PC가 찾아냈어요.'가 있다", () => {
    show({ group: 'manual', groupName: '직접 입력', row: row({ chip: null, sameDay: 3 }) })
    expect(screen.getByText('같은 날 진료 3건')).toBeTruthy()
    expect(screen.queryByText('지난 입력 때 PC가 찾아냈어요.')).toBeNull()
    cleanup()
    show({ group: 'manual', groupName: '직접 입력', row: row({ chip: null, sameDay: 1, foundByPc: true }) })
    expect(screen.getByText('지난 입력 때 PC가 찾아냈어요.')).toBeTruthy()
    expect(screen.queryByText(/같은 날 진료 \d+건/)).toBeNull()
    cleanup()
    show({ group: 'held', groupName: '지난번 건너뜀', row: row({ chip: null, sameDay: 2 }) })
    expect(screen.queryByText(/같은 날 진료 \d+건/)).toBeNull()
  })

  it("AC-3105.1: 점검 경고가 있으면 '점검 경고 있음 · 입력은 돼요'가 있다", () => {
    show({ row: row({ warned: true }) })
    expect(screen.getByText('점검 경고 있음 · 입력은 돼요')).toBeTruthy()
    cleanup()
    show()
    expect(screen.queryByText('점검 경고 있음 · 입력은 돼요')).toBeNull()
  })
})

describe('AC-3105.2 단추 줄', () => {
  it('AC-3105.2: 옅은 회색 칸 맨 앞에 초록 [C 복사(완료)](kbd C)가 있고 누르면 onCopy를 부른다', async () => {
    const { on } = show()
    const copy = button('C 복사(완료)')
    for (const name of ['bg-positive', 'text-surface', 'font-semibold']) expect(copy.className).toContain(name)
    expect(copy.querySelector('kbd')!.textContent).toBe('C')
    expect(copy.textContent).toBe('C복사(완료)')
    expect(copy.disabled).toBe(false)
    expect(actionBar().firstElementChild).toBe(copy)
    for (const name of ['bg-canvas', 'border', 'border-line']) expect(actionBar().className).toContain(name)
    await userEvent.setup().click(copy)
    expect(on.onCopy).toHaveBeenCalledTimes(1)
  })

  it("AC-3105.2: 단추 이름은 완료면 'C 다시 복사', 복사 중이면 '복사 중…'이다", () => {
    show({ row: row({ done: true }), status: 'done' })
    expect(button('C 다시 복사').textContent).toBe('C다시 복사')
    cleanup()
    show({ copying: true, copyDisabled: true })
    expect(button('복사 중…').disabled).toBe(true)
    expect(button('복사 중…').textContent).toBe('C복사 중…')
  })

  it.each<[string, CopyStatus]>([
    ['AC-3103.5', 'mark'],
    ['AC-3103.5', 'none'],
    ['AC-3103.6', 'locked'],
    ['AC-3103.6', 'stuck'],
    ['AC-3103.8', 'editing'],
  ])('%s: 초록 단추의 막힘은 받은 copyDisabled 그대로다(%s)', async (_, status) => {
    const { on } = show({ status, copyDisabled: true })
    expect(copyButton().disabled).toBe(true)
    await userEvent.setup().click(copyButton())
    expect(on.onCopy).not.toHaveBeenCalled()
  })

  it('AC-3103.2: 완료한 사람은 [C 다시 복사] 옆에 [완료 풀기]가 있고 누르면 onUndone, undoDisabled면 막힌다', async () => {
    const { on } = show({ row: row({ done: true, compare: '다름', inBit: '◈가상 비트 글' }), status: 'copied' })
    const undo = button('완료 풀기')
    expect(undo.disabled).toBe(false)
    expect(copyButton().nextElementSibling).toBe(undo)
    await userEvent.setup().click(undo)
    expect(on.onUndone).toHaveBeenCalledTimes(1)
    cleanup()
    show({ row: row({ done: true }), status: 'stuck', undoDisabled: true, copyDisabled: true })
    expect(button('완료 풀기').disabled).toBe(true)
  })

  it('AC-3103.2: 완료가 아니면 [완료 풀기]가 없다', () => {
    show()
    expect(screen.queryByRole('button', { name: '완료 풀기' })).toBeNull()
  })

  it("AC-3104.3: 비트 메모가 우리 메모와 같아서 완료인 사람(비교 '같음')은 [완료 풀기]가 없다", () => {
    show({ row: row({ done: true, compare: '같음', inBit: '◈가상 메모 A' }), group: 'done', groupName: '이미 입력됨', status: 'done' })
    expect(button('C 다시 복사')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '완료 풀기' })).toBeNull()
  })

  it('AC-3105.2·AC-9417.3: [메모 고치기] 단추는 없고, 우리 메모가 있는 사람은 우리 메모 칸을 누르면 onEdit이다. 입력 중이거나 메모가 없는 사람은 열리지 않는다', async () => {
    const user = userEvent.setup()
    const memo = () => screen.getByRole('group', { name: '우리 메모' })
    const { on } = show()
    expect(screen.queryByRole('button', { name: '메모 고치기' })).toBeNull()
    await user.click(memo().querySelector('p')!)
    expect(on.onEdit).toHaveBeenCalledTimes(1)
    cleanup()
    const locked = show({ locked: true, status: 'locked', copyDisabled: true })
    expect(screen.queryByRole('button', { name: '메모 고치기' })).toBeNull()
    await user.click(memo().querySelector('p')!)
    expect(locked.on.onEdit).not.toHaveBeenCalled()
    cleanup()
    // 우리 메모가 없는 사람도 단추 없이 칸을 눌러 쓴다(memo-write-own AC-19201.1)
    const none = show({ row: row({ hasMemo: false, text: '', chip: null }), group: 'nomemo', groupName: '메모 없음', status: 'none', copyDisabled: true })
    expect(screen.queryByRole('button', { name: '메모 고치기' })).toBeNull()
    await user.click(memo())
    expect(none.on.onEdit).toHaveBeenCalledTimes(1)
  })

  it("AC-3105.2·AC-9417.2: 글을 다 지워 '메모 없음'으로 간 사람(우리 메모는 있고 글이 빔)도 우리 메모 칸을 누르면 다시 쓸 수 있다. 복사는 막힌 채다", async () => {
    const user = userEvent.setup()
    const blank = { row: row({ hasMemo: true, text: '   \n ', chip: null }), group: 'nomemo', groupName: '메모 없음', status: 'none', copyDisabled: true } as const
    const { on } = show(blank)
    expect(copyButton().disabled).toBe(true)
    expect(screen.getByRole('group', { name: '우리 메모' }).textContent).toBe('우리 메모우리 메모가 없어요.눌러서 직접 쓸 수 있어요.')
    expect(screen.queryByRole('button', { name: '메모 고치기' })).toBeNull()
    await user.click(screen.getByText('우리 메모가 없어요.'))
    expect(on.onEdit).toHaveBeenCalledTimes(1)
    cleanup()
    // 고치는 칸이 열리고 쓴 글로 칸 밖에서 onEditDone을 부른다
    const editing = show({ ...blank, row: row({ hasMemo: true, text: '', chip: null }), editing: true, status: 'editing' })
    const box = screen.getByRole('textbox', { name: '가상환자A 우리 메모 고치기' }) as HTMLTextAreaElement
    expect(box.value).toBe('')
    expect(document.activeElement).toBe(box)
    await user.type(box, '◈가상 새 글')
    await user.tab()
    expect(editing.on.onEditDone).toHaveBeenCalledWith('◈가상 새 글')
  })

  it('AC-3105.2: [바꾸지 않기]는 입력할 사람 가운데 메모 바꿈에만 있고 누르면 onApprove(false), 입력 중이면 막힌다', async () => {
    const changing = row({ chip: '메모 바꿈', compare: '다름', inBit: '◈가상 비트 글' })
    const { on } = show({ row: changing })
    const keep = button('바꾸지 않기')
    expect(keep.disabled).toBe(false)
    expect(copyButton().compareDocumentPosition(keep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await userEvent.setup().click(keep)
    expect(on.onApprove).toHaveBeenCalledWith(false)
    cleanup()
    show({ row: changing, locked: true })
    expect(button('바꾸지 않기').disabled).toBe(true)
    cleanup()
    show()
    expect(screen.queryByRole('button', { name: '바꾸지 않기' })).toBeNull()
  })

  it('AC-3105.2: [이 메모로 바꾸기]는 다른 메모 있음 묶음에만 있고 누르면 onApprove(true), 입력 중·비트 메모 읽는 중이면 막힌다', async () => {
    const diff = { group: 'diff', groupName: '다른 메모 있음', row: row({ chip: null, compare: '다름', inBit: '◈가상 비트 글', declined: true }) } as const
    const { on } = show(diff)
    await userEvent.setup().click(button('이 메모로 바꾸기'))
    expect(on.onApprove).toHaveBeenCalledWith(true)
    for (const over of [{ locked: true }, { reading: true }]) {
      cleanup()
      show({ ...diff, ...over })
      expect(button('이 메모로 바꾸기').disabled).toBe(true)
    }
    cleanup()
    show()
    expect(screen.queryByRole('button', { name: '이 메모로 바꾸기' })).toBeNull()
  })

  it('AC-3105.2: [다시 하기 (n명)]는 지난번 건너뜀 묶음에만 있고 누르면 onHeldRetry, 입력 중·시작이 막혔으면 막힌다', async () => {
    const held = { group: 'held', groupName: '지난번 건너뜀', row: row({ chip: null }), heldCount: 3 } as const
    const { on } = show(held)
    await userEvent.setup().click(button('다시 하기 (3명)'))
    expect(on.onHeldRetry).toHaveBeenCalledTimes(1)
    for (const over of [{ locked: true }, { startBlocked: true }]) {
      cleanup()
      show({ ...held, ...over })
      expect(button('다시 하기 (3명)').disabled).toBe(true)
    }
    cleanup()
    show({ heldCount: 3 })
    expect(screen.queryByRole('button', { name: /다시 하기/ })).toBeNull()
  })

  it('AC-3105.2: 상태 줄은 단추 줄 맨 아래 한 줄이다', () => {
    show({ row: row({ done: true }), status: 'done' })
    expect(statusLine().tagName).toBe('P')
    expect(statusLine().className).toContain('basis-full')
    expect(statusLine().textContent).toContain('완료한 환자예요.')
  })
})

describe('REQ-3103 상태 줄', () => {
  it.each<[string, CopyStatus, string, string, 'alert' | 'status' | null, 'check' | 'x' | '!' | null]>([
    ['AC-3103.8', 'editing', '우리 메모를 고치는 중이에요. 칸 밖을 누르면 반영돼요.', 'text-muted', null, null],
    ['AC-3103.6', 'locked', '입력 중에는 복사할 수 없어요.', 'text-muted', null, null],
    ['AC-3103.6', 'stuck', '저장이 막혀 있는 동안에는 복사할 수 없어요.', 'text-muted', null, null],
    ['AC-3103.3', 'failed', '복사하지 못했어요. 완료로 바뀌지 않았어요. 다시 눌러 주세요.', 'text-negative', 'alert', 'x'],
    ['AC-3103.3', 'failedAgain', '다시 복사하지 못했어요. 완료는 그대로예요. 다시 눌러 주세요.', 'text-negative', 'alert', 'x'],
    ['AC-3104.6', 'reopened', '메모를 고쳐서 완료가 풀렸어요. 고친 메모를 다시 복사(완료)해 주세요.', 'text-warning', null, '!'],
    ['AC-3103.5', 'mark', '확인 표시가 남아 있어 복사할 수 없어요. 우리 메모를 눌러 표시를 지운 뒤 눌러 주세요.', 'text-warning', null, '!'],
    ['AC-3103.5', 'none', '우리 메모가 없어 복사할 게 없어요.', 'text-muted', null, null],
    ['AC-3103.2', 'copied', '복사했고 완료했어요. 비트 메모 칸에 붙여 넣으세요.', 'text-positive', 'status', 'check'],
    ['AC-3103.7', 'done', '완료한 환자예요. 다시 복사해도 완료는 그대로예요.', 'text-positive', null, 'check'],
  ])('%s·AC-4804.2: 상태 %s의 상태 줄 글·색·역할은 그대로다', (_, status, text, tone, role, mark) => {
    show({ status })
    const line = statusLine()
    expect(line.textContent).toBe(mark === '!' ? `!${text}` : text)
    expect(line.className).toContain(tone)
    expect(line.getAttribute('role')).toBe(role)
    if (mark === null) {
      expect(line.querySelector('b')).toBeNull()
      expect(line.querySelector('svg')).toBeNull()
      return
    }
    // 앞 기호(✕ ! ✓)는 따로 굵게, 첫 문장도 굵게(시안 .status .ic · b)
    const sign = line.firstElementChild as HTMLElement
    expect(sign.className).toContain('font-semibold')
    if (mark === '!') expect(sign.textContent).toBe('!')
    else expect(sign.innerHTML).toBe(markup(mark, 14))
    expect(line.querySelector('b')!.textContent).toBe(`${text.split('. ')[0]}.`)
  })

  it('AC-3103.3: 복사하지 못하면 상태 줄이 알림(role=alert)으로 읽힌다', () => {
    show({ status: 'failed', failed: true })
    expect(screen.getByRole('alert').textContent).toBe('복사하지 못했어요. 완료로 바뀌지 않았어요. 다시 눌러 주세요.')
  })

  it('AC-3103.2: 복사하고 완료하면 상태 줄이 상태 알림(role=status)으로 읽힌다', () => {
    show({ status: 'copied', row: row({ done: true }) })
    expect(screen.getByRole('status').textContent).toBe('복사했고 완료했어요. 비트 메모 칸에 붙여 넣으세요.')
  })

  it("AC-4804.1: 상태가 ready(기본)면 단추 상자에 상태 줄이 없다('누르면 우리 메모가 복사되고…' 글 없음, AC-3103.7을 대신함)", () => {
    show({ status: 'ready' })
    expect(actionBar().querySelector('p')).toBeNull()
    // 단추 상자 마지막은 빈 칸이다([메모 고치기]가 없어졌다, claim-memo-tune AC-9417.3)
    expect(statusLine().tagName).toBe('SPAN')
    expect(statusLine().textContent).toBe('')
    expect(document.body.textContent).not.toContain('누르면 우리 메모가 복사되고')
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    // 지운 글은 파일에도 남지 않는다(상태 이름 ready는 memoSplit이 그대로 돌려준다)
    const text = readFileSync(join(process.cwd(), 'src/components/claim/rows/MemoDetail.tsx'), 'utf-8')
    expect(text).not.toContain('누르면 우리 메모가 복사되고')
  })

  it.each<CopyStatus>(['editing', 'locked', 'stuck', 'failed', 'failedAgain', 'reopened', 'mark', 'none', 'copied', 'done'])(
    'AC-4804.2: ready가 아닌 상태(%s)는 상태 줄이 단추 상자 맨 아래에 그대로 있다',
    (status) => {
      show({ status, row: row({ done: status === 'copied' || status === 'done' }) })
      expect(statusLine().tagName).toBe('P')
      expect(statusLine().className).toContain('basis-full')
      expect(statusLine().textContent).not.toBe('')
    },
  )
})

describe('AC-3105.3 두 칸', () => {
  it('AC-3105.3: 단추 줄 아래에 같은 크기 두 칸(왼쪽 우리 메모 | 오른쪽 비트 메모 카드)이 나란히 있다', () => {
    show()
    const ours = screen.getByRole('group', { name: '우리 메모' })
    const card = screen.getByRole('group', { name: '비트에 저장된 청구메모' })
    expect(ours.textContent).toBe('우리 메모◈가상 메모 A\n◈가상 둘째 줄')
    expect(within(ours).getByText(/◈가상 메모 A/).className).toContain('whitespace-pre-wrap')
    expect(card.textContent).toBe('가짜 비트 카드')
    const grid = ours.parentElement!
    expect(card.parentElement).toBe(grid)
    expect(grid.className).toContain('grid-cols-2')
    expect(grid.firstElementChild).toBe(ours)
    expect(actionBar().compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("AC-3105.3·AC-19201.1: 우리 메모가 없으면 '우리 메모가 없어요.' 아래에 '눌러서 직접 쓸 수 있어요.'가 있고, 입력 중이면 그 안내가 없다", () => {
    const none = { row: row({ hasMemo: false, text: '', chip: null }), group: 'nomemo', groupName: '메모 없음', status: 'none' } as const
    show(none)
    expect(screen.getByRole('group', { name: '우리 메모' }).textContent).toBe('우리 메모우리 메모가 없어요.눌러서 직접 쓸 수 있어요.')
    cleanup()
    show({ ...none, locked: true, status: 'locked' })
    expect(screen.getByRole('group', { name: '우리 메모' }).textContent).toBe('우리 메모우리 메모가 없어요.')
  })

  it("AC-3105.3: 우리 메모 칸 아래에 '빠진 문장: …'과 저장되지 않은 고친 글의 '저장 안 됨'(저장이 막혔거나 실패일 때만)이 있다", () => {
    show({ tableRow: tableRow({ missing: ['가상 사유 가', '가상 사유 나'], unsaved: true }), showUnsaved: true })
    expect(screen.getByText('빠진 문장: 가상 사유 가 · 가상 사유 나')).toBeTruthy()
    const unsaved = screen.getByText('저장 안 됨')
    expect(unsaved.className).toContain('text-negative')
    const ours = screen.getByRole('group', { name: '우리 메모' })
    expect(ours.compareDocumentPosition(unsaved) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(ours.contains(unsaved)).toBe(false)
    cleanup()
    show({ tableRow: tableRow({ unsaved: true }), showUnsaved: false })
    expect(screen.queryByText('저장 안 됨')).toBeNull()
    expect(screen.queryByText(/빠진 문장/)).toBeNull()
  })

  it.each([
    ['check', '확인 필요'],
    ['skipped', '건너뜀'],
    ['skippedByHand', '직접 확인'],
    ['writing', '쓰다 멈춤'],
    ['writeUnconfirmed', '쓰다 멈춤'],
  ])("AC-3105.3: 완료가 아니고 지난 입력 기록이 %s이면 '지난 입력: %s'", (journal, text) => {
    show({ tableRow: tableRow({ lastJournal: journal }) })
    expect(screen.getByText(`지난 입력: ${text}`)).toBeTruthy()
    cleanup()
    show({ row: row({ done: true }), status: 'done', tableRow: tableRow({ lastJournal: journal, done: true }) })
    expect(screen.queryByText(/지난 입력/)).toBeNull()
  })

  it('AC-3105.3: 지난 입력 기록이 없거나 done이면 지난 입력 글이 없다', () => {
    for (const lastJournal of [undefined, 'done']) {
      show({ tableRow: tableRow(lastJournal ? { lastJournal } : {}) })
      expect(screen.queryByText(/지난 입력/)).toBeNull()
      cleanup()
    }
  })
})

describe('AC-3105.4 고치는 칸', () => {
  it('AC-3105.4: 고치는 중이면 우리 메모 칸이 그 자리에서 고치는 칸(파란 테두리·이름 붙은 라벨·초점)이 되고 [메모 고치기]는 없다', () => {
    show({ editing: true, status: 'editing', copyDisabled: true })
    const box = screen.getByRole('textbox', { name: '가상환자A 우리 메모 고치기' }) as HTMLTextAreaElement
    expect(box.tagName).toBe('TEXTAREA')
    expect(box.value).toBe('◈가상 메모 A\n◈가상 둘째 줄')
    expect(document.activeElement).toBe(box)
    expect(box.className).toContain('border-accent')
    expect(box.readOnly).toBe(false)
    expect(screen.getByRole('group', { name: '우리 메모' }).contains(box)).toBe(true)
    expect(screen.queryByRole('button', { name: '메모 고치기' })).toBeNull()
  })

  it('AC-3105.4: 칸 밖을 누르면 고친 글로 onEditDone을 부른다', async () => {
    const user = userEvent.setup()
    const { on } = show({ editing: true, status: 'editing', copyDisabled: true })
    const box = screen.getByRole('textbox', { name: '가상환자A 우리 메모 고치기' })
    await user.click(box)
    await user.type(box, ' 더')
    expect(on.onEditDone).not.toHaveBeenCalled()
    await user.tab()
    expect(on.onEditDone).toHaveBeenCalledWith('◈가상 메모 A\n◈가상 둘째 줄 더')
  })

  it('AC-3105.4: 입력 중에는 읽기 전용이고 칸 밖을 눌러도 알리지 않는다', async () => {
    const user = userEvent.setup()
    const { on } = show({ editing: true, locked: true, status: 'locked', copyDisabled: true, undoDisabled: true })
    const box = screen.getByRole('textbox', { name: '가상환자A 우리 메모 고치기' }) as HTMLTextAreaElement
    expect(box.readOnly).toBe(true)
    await user.click(box)
    await user.type(box, '더')
    expect(box.value).toBe('◈가상 메모 A\n◈가상 둘째 줄')
    await user.tab()
    expect(on.onEditDone).not.toHaveBeenCalled()
  })
})

describe('AC-3105.5 증상·처방 표', () => {
  // 모두 지어낸 차트 글과 처방이다
  const LINES: TargetRow['chartLines'] = [
    { kind: 'subj', text: '가상 왼쪽 통증' },
    { kind: 'exam', text: 'Td(+): 가상 부위' },
    { kind: 'dx', text: '가상 진단 글' },
    { kind: 'img', text: 'sono: 가상 소견' },
    { kind: 'proc', text: '가상시술 가 나' },
    { kind: 'rx', text: 'med' },
    { kind: 'plan', text: '1주 뒤 가상 계획' },
    { kind: null, text: '머리말 없는 가상 줄' },
  ]
  const RX: TargetRow['rxRows'] = [
    { kind: 'proc', code: 'LA901', name: '가상신경차단술-가', short: 'GNB', qty: 2, benefit: true },
    { kind: 'proc', code: 'LA902', name: '가상신경차단술-나', short: '', qty: 1, benefit: true },
    { kind: 'drug', code: 'A901', name: '가상주사_(20mL)', short: '가상약', qty: 0.2, benefit: true },
    { kind: 'other', code: 'B901', name: '가상관절주', short: '', qty: null, benefit: false },
    { kind: 'other', code: 'B902', name: '가상물리치료', short: '', qty: 3, benefit: true },
  ]
  const full = () => show({ row: row({ chartLines: LINES, rxRows: RX }) })
  const cells = (tr: Element) => [...tr.querySelectorAll('td')].map((td) => td.textContent)

  it('AC-3105.5: 증상 · 차트 원문 표는 종류 이름표 | 원문이고 바탕색이 없으며 시술 줄의 이름표는 굵다', () => {
    full()
    const chart = screen.getByRole('region', { name: '증상 · 차트 원문' })
    expect(within(chart).getByRole('heading').textContent).toBe('증상 · 차트 원문 8줄')
    const rows = within(chart).getAllByRole('row')
    expect(rows.map(cells)).toEqual([
      ['호소', '가상 왼쪽 통증'],
      ['검사', 'Td(+): 가상 부위'],
      ['진단', '가상 진단 글'],
      ['영상', 'sono: 가상 소견'],
      ['시술', '가상시술 가 나'],
      ['처치', 'med'],
      ['계획', '1주 뒤 가상 계획'],
      ['', '머리말 없는 가상 줄'],
    ])
    for (const element of [...rows, ...chart.querySelectorAll('td')]) expect(element.className).not.toMatch(/(^|\s)bg-/)
    const label = (index: number) => rows[index].querySelector('td')!.className
    expect(label(4)).toContain('font-semibold')
    expect(label(4)).toContain('text-ink')
    for (const index of [0, 1, 2, 3, 5, 6]) {
      expect(label(index)).toContain('text-muted')
      expect(label(index)).not.toContain('font-semibold')
    }
    expect(rows[0].querySelectorAll('td')[1].className).toContain('whitespace-pre-wrap')
  })

  it('AC-3105.5: 처방내역 표는 종류 · 코드 · 처방명(짧은 이름) · 총투여량 ×n(못 읽으면 ×? 주황) · 급여/비급여이고 줄 차례는 받은 그대로다', () => {
    full()
    const rx = screen.getByRole('region', { name: '처방내역' })
    expect(within(rx).getByRole('heading').textContent).toBe('처방내역 5줄 · 시술 2')
    expect(within(rx).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['종류', '코드', '처방명', '총투여량', '급여'])
    const rows = within(rx).getAllByRole('row').slice(1)
    expect(rows.map(cells)).toEqual([
      ['시술', 'LA901', '가상신경차단술-가 GNB', '×2', '급여'],
      ['시술', 'LA902', '가상신경차단술-나', '×1', '급여'],
      ['약제', 'A901', '가상주사_(20mL) 가상약', '×0.2', '급여'],
      ['기타', 'B901', '가상관절주', '×?', '비급여'],
      ['기타', 'B902', '가상물리치료', '×3', '급여'],
    ])
    const td = (index: number, column: number) => rows[index].querySelectorAll('td')[column]
    expect(td(0, 1).className).toContain('font-semibold')
    expect(within(td(0, 2)).getByText('GNB').className).toContain('text-muted')
    expect(td(3, 3).className).toContain('text-warning')
    expect(td(4, 3).className).not.toContain('text-warning')
    expect(td(0, 0).className).toContain('font-semibold')
    expect(td(2, 0).className).toContain('text-muted')
    for (const element of [...rows, ...rx.querySelectorAll('tbody td')]) expect(element.className).not.toMatch(/(^|\s)bg-/)
  })

  it("AC-3105.5: 처방이 없으면 '처방내역이 없어요.'", () => {
    show()
    const rx = screen.getByRole('region', { name: '처방내역' })
    expect(within(rx).getByRole('heading').textContent).toBe('처방내역 0줄 · 시술 0')
    expect(within(rx).getByText('처방내역이 없어요.')).toBeTruthy()
    expect(within(rx).queryByRole('table')).toBeNull()
  })

  it('AC-18510.2: 상병 표는 증상 · 차트 원문 바로 아래 같은 칸에 있고 구분 · 코드 · 상병명이 받은 차례 그대로다', () => {
    show({ row: row({ chartLines: LINES, rxRows: RX, dxLines: [{ c: 'M901', n: '가상통증/ 가 부위', m: true }, { c: 'K902', n: '가상염', m: false }, { c: 'S903', n: '', m: 'x' }, { c: 'Z904', n: '가상 상태', m: null }] }) })
    const dx = screen.getByRole('region', { name: '상병' })
    expect(within(dx).getByRole('heading').textContent).toBe('상병 4개')
    expect(within(dx).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['구분', '코드', '상병명'])
    const rows = within(dx).getAllByRole('row').slice(1)
    expect(rows.map(cells)).toEqual([
      ['주상병', 'M901', '가상통증/ 가 부위'],
      ['부상병', 'K902', '가상염'],
      ['배제상병', 'S903', ''],
      ['상병', 'Z904', '가상 상태'],
    ])
    expect(rows[0].querySelector('td')!.className).toContain('font-semibold')
    expect(rows[1].querySelector('td')!.className).toContain('text-muted')
    const chart = screen.getByRole('region', { name: '증상 · 차트 원문' })
    expect(chart.nextElementSibling).toBe(dx)
    expect(dx.parentElement!.children).toHaveLength(2)
    // 차트 원문이 줄고 상병 표는 칸의 60%까지 늘 보인다
    expect(dx.className.split(/\s+/)).toEqual(expect.arrayContaining(['lg:max-h-3/5', 'lg:shrink-0']))
    expect(within(dx).getByRole('table').parentElement!.className).toContain('lg:overflow-y-auto')
  })

  it("AC-18510.2: 상병이 없으면 '이 진료에 상병이 없어요.', 상병 자료가 없으면 '불러온 자료에 상병이 없어요.'이고, [왜 이렇게?]를 열면 가려진다", () => {
    show({ row: row({ dxLines: [] }) })
    const dx = screen.getByRole('region', { name: '상병' })
    expect(within(dx).getByRole('heading').textContent).toBe('상병 0개')
    expect(within(dx).getByText('이 진료에 상병이 없어요.')).toBeTruthy()
    expect(within(dx).queryByRole('table')).toBeNull()
    cleanup()
    show()
    expect(within(screen.getByRole('region', { name: '상병' })).getByRole('heading').textContent).toBe('상병')
    expect(screen.getByText('불러온 자료에 상병이 없어요.')).toBeTruthy()
    cleanup()
    show({ onWhy: vi.fn(), why: <section aria-label="가짜 출처 표">가짜 출처</section> })
    expect(screen.queryByRole('region', { name: '상병' })).toBeNull()
  })

  it('AC-3105.5: 두 표는 두 칸 아래에 2 : 3 너비로 나란히 있다', () => {
    full()
    const chart = screen.getByRole('region', { name: '증상 · 차트 원문' })
    const rx = screen.getByRole('region', { name: '처방내역' })
    // 증상 칸 안에는 상병 표가 함께 있다(AC-18510.2)
    const left = chart.parentElement!
    expect(left.parentElement).toBe(rx.parentElement)
    expect(rx.parentElement!.className).toContain('grid-cols-[minmax(0,2fr)_minmax(0,3fr)]')
    expect(left.nextElementSibling).toBe(rx)
    const memos = screen.getByRole('group', { name: '우리 메모' })
    expect(memos.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('REQ-4803 lg 이상: 머리 한 줄 · 아래 세 칸', () => {
  // lg 미만은 지금 class 그대로이고 lg: class만 더한다(jsdom은 배치를 재지 않아 class·차례·구조를 본다). 처방·증상은 지어낸 것이다
  const classes = (element: Element) => (element.getAttribute('class') ?? '').split(/\s+/)
  const has = (element: Element, names: string) => expect(classes(element)).toEqual(expect.arrayContaining(names.split(' ')))
  const RX: TargetRow['rxRows'] = [
    { kind: 'proc', code: 'LA901', name: '가상신경차단술-아주 긴 처방 이름 가', short: 'GNB', qty: 2, benefit: true },
    { kind: 'other', code: 'B901', name: '가상관절주', short: '', qty: null, benefit: false },
  ]
  const LINES: TargetRow['chartLines'] = [
    { kind: 'subj', text: '가상 왼쪽 통증이 오래 이어지는 아주 긴 호소 글 가상 왼쪽 통증이 오래 이어지는 아주 긴 호소 글' },
    { kind: 'proc', text: '가상시술 가 나' },
  ]
  const root = (view: ReturnType<typeof show>['view']) => view.container.firstElementChild as HTMLElement
  const head = (view: ReturnType<typeof show>['view']) => root(view).firstElementChild as HTMLElement

  it('AC-4803.1: 머리는 lg에서 한 줄이다: 왼쪽 묶음 lg:contents, 위치 글 lg:order-2 lg:ml-auto, 단추 묶음 lg:order-3 lg:flex-row', () => {
    const { view } = show()
    const top = head(view)
    has(top, 'flex items-start justify-between gap-3 lg:flex-wrap lg:items-center lg:justify-start lg:gap-x-2 lg:gap-y-1')
    expect(top.children).toHaveLength(2)
    const [left, nav] = [...top.children]
    has(left, 'flex min-w-0 flex-col gap-0.5 lg:contents')
    const position = screen.getByText('입력할 사람 2 / 10')
    expect(position.parentElement).toBe(left)
    has(position, 'text-caption font-semibold text-accent-strong lg:order-2 lg:ml-auto')
    expect(nav.contains(button('↑ 앞 사람'))).toBe(true)
    expect(nav.contains(screen.getByText('키보드'))).toBe(true)
    has(nav, 'flex shrink-0 flex-col items-end gap-1 lg:order-3 lg:flex-row lg:items-center')
    // 이름·표시·진료일 줄은 차례(order)를 주지 않아 위치 글·단추 묶음보다 앞(왼쪽)에 선다
    for (const element of [screen.getByRole('heading', { name: '가상환자A' }).parentElement!, screen.getByText('진료일').parentElement!]) {
      expect(element.parentElement).toBe(left)
      expect(classes(element).some((name) => name.includes('order'))).toBe(false)
    }
  })

  it('AC-4803.1: 안내(까닭·PC가 찾음·점검 경고)는 머리 왼쪽 묶음 안 진료일 줄 바로 뒤에 있고 lg에서 가로로 잇는다', () => {
    const { view } = show({ group: 'manual', groupName: '직접 입력', row: row({ chip: null, sameDay: 3, warned: true }) })
    const left = head(view).firstElementChild as HTMLElement
    const info = screen.getByText('점검 경고 있음 · 입력은 돼요').parentElement!
    expect(info.parentElement).toBe(left)
    expect(screen.getByText('진료일').parentElement!.nextElementSibling).toBe(info)
    expect(left.lastElementChild).toBe(info)
    expect([...info.children].map((element) => element.textContent)).toEqual([LEFT_GROUPS.manual.why, '같은 날 진료 3건', '점검 경고 있음 · 입력은 돼요'])
    has(info, 'flex flex-col gap-0.5 text-small text-ink-2 lg:flex-row lg:flex-wrap lg:gap-x-2')
    // 머리 밖(아래)에는 따로 안내 묶음이 없다: 뿌리는 머리 · 아래 둘뿐
    expect(root(view).children).toHaveLength(2)
    cleanup()
    const plain = show()
    expect(head(plain.view).firstElementChild!.children).toHaveLength(3)
  })

  it('AC-4803.2: 머리 아래는 lg에서 세 칸 격자이고 차례는 ① 단추 상자·메모 ② 증상 ③ 처방이다. 뿌리는 남은 높이를 채운다', () => {
    const { view } = show({ row: row({ chartLines: LINES, rxRows: RX }) })
    has(root(view), 'flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:gap-2')
    const lower = root(view).lastElementChild as HTMLElement
    has(lower, 'flex flex-col gap-3 lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[clamp(13.75rem,30%,18.75rem)_minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]')
    expect(lower.children).toHaveLength(2)
    const [side, tables] = [...lower.children]
    has(side, 'flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto lg:gap-2')
    expect(side.firstElementChild).toBe(actionBar())
    const memos = screen.getByRole('group', { name: '우리 메모' }).parentElement!
    expect(side.lastElementChild).toBe(memos)
    // 표 묶음은 lg에서 상자가 없어져(lg:contents) 증상·처방이 바깥 격자의 ②·③ 칸이 된다. lg 미만 2 : 3 두 칸은 그대로
    const chart = screen.getByRole('region', { name: '증상 · 차트 원문' })
    const rx = screen.getByRole('region', { name: '처방내역' })
    has(tables, 'grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 lg:contents')
    expect([...tables.children]).toEqual([chart.parentElement, rx])
    has(chart.parentElement!, 'flex min-w-0 flex-col gap-3 lg:min-h-0')
  })

  it('AC-4803.3: ① 칸의 우리 메모와 비트 메모 카드는 lg에서 남은 높이를 똑같이 나누고, 알림 글은 우리 메모 바로 아래에 온다', () => {
    show({ tableRow: tableRow({ missing: ['가상 사유 가'], unsaved: true, lastJournal: 'check' }), showUnsaved: true })
    const ours = screen.getByRole('group', { name: '우리 메모' })
    const memos = ours.parentElement!
    has(memos, 'grid grid-cols-2 gap-x-3 gap-y-1 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:gap-2')
    has(ours, 'flex min-h-28 min-w-0 flex-col gap-1 rounded-control border border-line bg-canvas px-3 py-2 lg:-order-2 lg:min-h-24 lg:flex-1 lg:overflow-y-auto')
    const notes = screen.getByText('빠진 문장: 가상 사유 가').parentElement!
    has(notes, 'col-start-1 flex flex-col gap-0.5 lg:-order-1')
    expect(notes.textContent).toBe('빠진 문장: 가상 사유 가저장 안 됨지난 입력: 확인 필요')
    // DOM 차례는 그대로(우리 메모 · 비트 메모 카드 · 알림 글)라 lg 미만 두 칸 모양은 같다. lg에서는 order로 우리 메모 → 알림 글 → 카드
    const card = screen.getByRole('group', { name: '비트에 저장된 청구메모' })
    expect([...memos.children]).toEqual([ours, card, notes])
    expect(classes(card).some((name) => name.includes('order'))).toBe(false)
  })

  it('AC-4803.4: 단추 상자는 lg에서 복사 단추가 한 줄을 다 쓰고, 빈 칸은 숨고, 그 밖의 단추는 아래 줄에 나눠 선다', () => {
    show({ row: row({ done: true, compare: '다름', inBit: '◈가상 비트 글', chip: '메모 바꿈' }), status: 'done' })
    has(actionBar(), 'flex flex-wrap items-center gap-2 rounded-control border border-line bg-canvas px-3 py-2 lg:gap-1.5')
    has(copyButton(), 'lg:basis-full')
    const spacer = [...actionBar().children].find((element) => element.tagName === 'SPAN')!
    has(spacer, 'flex-1 lg:hidden')
    for (const name of ['완료 풀기', '바꾸지 않기']) has(button(name), 'lg:flex-1')
    cleanup()
    show({ group: 'diff', groupName: '다른 메모 있음', row: row({ chip: null, compare: '다름', inBit: '◈가상 비트 글', declined: true }) })
    has(button('이 메모로 바꾸기'), 'lg:flex-1')
    cleanup()
    show({ group: 'held', groupName: '지난번 건너뜀', row: row({ chip: null }), heldCount: 2 })
    has(button('다시 하기 (2명)'), 'lg:flex-1')
    // 복사 단추는 늘 맨 앞, 상태 줄은 늘 맨 뒤(그대로)
    expect(actionBar().firstElementChild).toBe(copyButton())
    expect(classes(copyButton())).not.toContain('lg:flex-1')
  })

  it('AC-4803.5: 증상 표는 lg에서 칸 안에서 스크롤되고 글은 자르지 않고 다음 줄로 넘긴다', () => {
    show({ row: row({ chartLines: LINES, rxRows: RX }) })
    const chart = screen.getByRole('region', { name: '증상 · 차트 원문' })
    has(chart, 'flex min-w-0 flex-col gap-1.5 lg:min-h-0')
    const table = within(chart).getByRole('table')
    has(table, 'w-full table-fixed border-collapse border border-line text-small lg:border-0')
    const box = table.parentElement!
    expect(box.tagName).toBe('DIV')
    expect(box.parentElement).toBe(chart)
    has(box, 'lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:border lg:border-line')
    const text = within(chart).getByText(LINES[0].text)
    has(text, 'whitespace-pre-wrap break-words')
    expect(chart.querySelector('[class*="truncate"]')).toBeNull()
    expect(chart.querySelector('[class*="ellipsis"]')).toBeNull()
  })

  it('AC-4803.6: 처방 표는 lg에서 칸 안에서 스크롤되고 표 머리는 위에 붙으며, 처방명은 한 줄로 잘리고 title에 전체 이름이 있다. 짧은 이름은 잘리지 않는다', () => {
    show({ row: row({ chartLines: LINES, rxRows: RX }) })
    const rx = screen.getByRole('region', { name: '처방내역' })
    const table = within(rx).getByRole('table')
    has(table, 'lg:border-0')
    const box = table.parentElement!
    expect(box.parentElement).toBe(rx)
    has(box, 'lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:border lg:border-line')
    has(rx, 'lg:min-h-0')
    for (const th of within(rx).getAllByRole('columnheader')) has(th, 'whitespace-nowrap bg-canvas lg:sticky lg:top-0 lg:z-1')
    const [first, second] = within(rx).getAllByRole('row').slice(1)
    const nameCell = first.querySelectorAll('td')[2]
    has(nameCell, 'break-words')
    const wrap = nameCell.firstElementChild as HTMLElement
    expect(nameCell.children).toHaveLength(1)
    has(wrap, 'lg:flex lg:min-w-0 lg:items-baseline lg:gap-1')
    const name = wrap.firstElementChild as HTMLElement
    expect(name.textContent).toBe('가상신경차단술-아주 긴 처방 이름 가')
    expect(name.getAttribute('title')).toBe('가상신경차단술-아주 긴 처방 이름 가')
    has(name, 'lg:min-w-0 lg:truncate')
    const short = within(wrap).getByText('GNB')
    has(short, 'text-caption text-muted lg:shrink-0 lg:whitespace-nowrap')
    expect(classes(short)).not.toContain('lg:truncate')
    expect(nameCell.textContent).toBe('가상신경차단술-아주 긴 처방 이름 가 GNB')
    // 짧은 이름이 없는 줄도 같은 틀이고 title이 있다
    const plain = second.querySelectorAll('td')[2].firstElementChild!.firstElementChild!
    expect(plain.getAttribute('title')).toBe('가상관절주')
    expect(second.querySelectorAll('td')[2].textContent).toBe('가상관절주')
  })

  it('AC-4803.6: 좁은 lg(1024px 근처)에서도 처방 표는 최소 20rem 폭이라(표 칸 안에서 옆으로 스크롤) 처방명 칸이 0이 되지 않고, 처방명 칸은 넘친 글을 잘라 짧은 이름이 옆 칸(총투여량)과 겹치지 않는다', () => {
    show({ row: row({ chartLines: LINES, rxRows: RX }) })
    const rx = screen.getByRole('region', { name: '처방내역' })
    const table = within(rx).getByRole('table')
    has(table, 'w-full table-fixed lg:min-w-80')
    const nameCell = within(rx).getAllByRole('row')[1].querySelectorAll('td')[2]
    has(nameCell, 'lg:overflow-hidden')
    // 1024px 아래는 그대로(줄바꿈)
    has(nameCell, 'break-words')
  })

  it('AC-4805.1: 짧은 이름이 처방명과 같으면(앞뒤 빈칸 빼고) 쓰지 않고, 다르면 처방명 뒤에 쓴다', () => {
    const rows: TargetRow['rxRows'] = [
      { kind: 'other', code: 'AA901', name: '가상진찰료', short: '가상진찰료', qty: 1, benefit: true },
      { kind: 'other', code: 'AA902', name: '가상관리료 ', short: ' 가상관리료', qty: 1, benefit: true },
      { kind: 'drug', code: 'A901', name: '가상주사_(20mL)', short: '가상약', qty: 1, benefit: true },
      { kind: 'other', code: 'B901', name: '가상물리치료', short: '  ', qty: 1, benefit: true },
    ]
    show({ row: row({ rxRows: rows }) })
    const rx = screen.getByRole('region', { name: '처방내역' })
    const names = within(rx).getAllByRole('row').slice(1).map((tr) => tr.querySelectorAll('td')[2])
    expect(names.map((td) => td.textContent)).toEqual(['가상진찰료', '가상관리료 ', '가상주사_(20mL) 가상약', '가상물리치료'])
    for (const index of [0, 1, 3]) expect(names[index].querySelector('.text-muted')).toBeNull()
    expect(within(names[2]).getByText('가상약').className).toContain('text-muted')
  })
})

describe('AC-6611.1 뒤에 붙이기', () => {
  const diff = { group: 'diff', groupName: '다른 메모 있음', row: row({ chip: null, compare: '다름', inBit: '◈가상 비트 글', declined: true }) } as const
  const tagsOf = () => [...screen.getByRole('heading', { name: '가상환자A' }).parentElement!.children].slice(1).map((tag) => tag.textContent)

  it("AC-6611.1: 다른 메모 있음 묶음에서 도우미가 붙이기를 알면(canAppend) [이 메모로 바꾸기] 바로 옆에 [뒤에 붙이기]가 있고 누르면 onApprove('append'), 입력 중·비트 메모 읽는 중이면 막힌다", async () => {
    const { on } = show({ ...diff, canAppend: true })
    const replace = button('이 메모로 바꾸기')
    const append = button('뒤에 붙이기')
    expect(replace.nextElementSibling).toBe(append)
    expect(append.disabled).toBe(false)
    expect(append.getAttribute('class')).toContain('lg:flex-1')
    await userEvent.setup().click(append)
    expect(on.onApprove).toHaveBeenCalledWith('append')
    expect(on.onApprove).toHaveBeenCalledTimes(1)
    for (const over of [{ locked: true }, { reading: true }]) {
      cleanup()
      show({ ...diff, canAppend: true, ...over })
      expect(button('뒤에 붙이기').disabled).toBe(true)
    }
  })

  it('AC-6611.1: 도우미가 0.12.0보다 옛 판이면(canAppend 거짓·없음) [뒤에 붙이기]가 없고 [이 메모로 바꾸기]는 그대로다', () => {
    for (const canAppend of [false, undefined]) {
      show({ ...diff, canAppend })
      expect(button('이 메모로 바꾸기').disabled).toBe(false)
      expect(screen.queryByRole('button', { name: '뒤에 붙이기' })).toBeNull()
      cleanup()
    }
  })

  it('AC-6611.1: 다른 메모 있음 밖의 묶음(입력할 사람의 메모 바꿈·지난번 건너뜀)에는 [뒤에 붙이기]가 없다', () => {
    show({ row: row({ chip: '메모 바꿈', compare: '다름', inBit: '◈가상 비트 글' }), canAppend: true })
    expect(screen.queryByRole('button', { name: '뒤에 붙이기' })).toBeNull()
    cleanup()
    show({ group: 'held', groupName: '지난번 건너뜀', row: row({ chip: null }), heldCount: 1, canAppend: true })
    expect(screen.queryByRole('button', { name: '뒤에 붙이기' })).toBeNull()
  })

  it("AC-6611.1: [뒤에 붙이기]를 고른 사람(appended)은 입력할 사람에서 상태 표가 '메모 뒤에 붙임'이고 '메모 바꿈'이 아니며, 단추는 [바꾸지 않기](onApprove(false))다", async () => {
    expect(APPEND_NAME).toBe('메모 뒤에 붙임')
    const appending = row({ chip: '메모 바꿈', compare: '다름', inBit: '◈가상 비트 글', appended: '◈가상 비트 글' })
    const { on } = show({ row: appending, canAppend: true })
    expect(tagsOf()).toEqual(['메모 뒤에 붙임'])
    expect(screen.queryByText('! 메모 바꿈')).toBeNull()
    expect(screen.queryByRole('button', { name: '뒤에 붙이기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '이 메모로 바꾸기' })).toBeNull()
    const keep = button('바꾸지 않기')
    expect(keep.disabled).toBe(false)
    await userEvent.setup().click(keep)
    expect(on.onApprove).toHaveBeenCalledWith(false)
    cleanup()
    show({ row: appending, locked: true })
    expect(button('바꾸지 않기').disabled).toBe(true)
  })

  it("AC-6611.1: 붙이는 사람도 복사 못 함 → 완료 표가 지금 차례대로 앞에 오고, 붙이지 않는 메모 바꿈은 '! 메모 바꿈' 그대로다", () => {
    show({ row: row({ chip: '메모 바꿈', compare: '다름', inBit: '◈가상 비트 글', appended: '◈가상 비트 글', done: true }), failed: true })
    expect(tagsOf()).toEqual(['복사 못 함', '완료', '메모 뒤에 붙임'])
    cleanup()
    show({ row: row({ chip: '메모 바꿈', compare: '다름', inBit: '◈가상 비트 글' }) })
    expect(tagsOf()).toEqual(['! 메모 바꿈'])
  })
})

describe('AC-3107.3 환자 줄 울타리', () => {
  it('AC-3107.3: 상세 파일은 정한 것만 불러오고 네트워크·저장소·console·supabase·클립보드가 없다(줄은 props로만 받는다)', () => {
    const text = readFileSync(join(process.cwd(), 'src/components/claim/rows/MemoDetail.tsx'), 'utf-8')
    const imports = [...text.matchAll(/^import\s[^;]*?from\s+'([^']+)'/gm)].map((match) => match[1])
    expect(imports).toEqual(['react', '@/components/common/Icon', '@/components/ui/classes', '@/types/precheck', '../dateList', './dxRole', './leftGroups', './MemoList'])
    expect(text).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|console|supabase|navigator|clipboard|execCommand)\b/)
    expect(text).not.toMatch(/\bimport\(/)
    expect(text).toMatch(/row\.chartLines/)
    expect(text).toMatch(/row\.rxRows/)
  })

  it('AC-3107.3: 같은 props면 같은 상세다(안에 쥔 자료가 없다)', () => {
    const first = show({ status: 'copied', row: row({ done: true }) }).view.container.innerHTML
    cleanup()
    expect(show({ status: 'copied', row: row({ done: true }) }).view.container.innerHTML).toBe(first)
  })
})

// 청구 메모 학습(claim-learn, 시안 ?s=memo, notes '메모 단계' 글 그대로): 빈칸 자리 후보 단추 · [왜 이렇게?] · 학습 확인 필요 노란 줄 · 하루 두 번 · 저절로 학습 띠 자리 · 설정 바뀜 때 복사 막기
describe('claim-learn 메모 상세', () => {
  const HOLED = '◈가상 첫 줄\n◈[좌우 확인] L4,5 가상시술 시행\n◈[부위 확인] 가상주사 시행'
  const holed = (over: Partial<TargetRow> = {}) =>
    row({
      text: HOLED,
      unfinished: true,
      holes: 2,
      holeChoices: [
        { hole: '[좌우 확인]', choices: ['Rt', 'Lt', 'both'] },
        { hole: '[부위 확인]', choices: ['wrist', 'finger'] },
      ],
      chip: null,
      ...over,
    })
  const memoBox = () => screen.getByRole('group', { name: '우리 메모' })
  const hole = (name: string) => within(memoBox()).getByRole('group', { name })

  it('AC-9307.2: 빈칸 자리에 [좌우 확인]은 [Rt][Lt][both], [부위 확인]은 부위 단추와 [직접 쓰기]가 있다. 글은 그대로 보인다', () => {
    show({ group: 'mark', groupName: '확인 필요', row: holed(), status: 'mark' })
    expect(memoBox().textContent).toContain('가상 첫 줄')
    expect(within(hole('빈칸 1 [좌우 확인]')).getAllByRole('button').map((item) => item.textContent)).toEqual(['Rt', 'Lt', 'both', '빼기'])
    expect(within(hole('빈칸 2 [부위 확인]')).getAllByRole('button').map((item) => item.textContent)).toEqual(['wrist', 'finger', '직접 쓰기', '빼기'])
    expect(hole('빈칸 1 [좌우 확인]').textContent).toContain('[좌우 확인]')
  })

  it('AC-9307.3: 후보 단추를 누르면 그 빈칸만 그 글로 바꾼 메모를 알린다. [직접 쓰기]는 메모 고치기 칸을 연다', async () => {
    const user = userEvent.setup()
    const { on } = show({ group: 'mark', groupName: '확인 필요', row: holed(), status: 'mark', onFill: vi.fn() })
    await user.click(within(hole('빈칸 1 [좌우 확인]')).getByRole('button', { name: 'Lt' }))
    expect(on.onFill).toHaveBeenCalledWith('◈가상 첫 줄\n◈Lt L4,5 가상시술 시행\n◈[부위 확인] 가상주사 시행')
    await user.click(within(hole('빈칸 2 [부위 확인]')).getByRole('button', { name: 'wrist' }))
    expect(on.onFill).toHaveBeenLastCalledWith('◈가상 첫 줄\n◈[좌우 확인] L4,5 가상시술 시행\n◈wrist 가상주사 시행')
    await user.click(within(hole('빈칸 2 [부위 확인]')).getByRole('button', { name: '직접 쓰기' }))
    expect(on.onEdit).toHaveBeenCalledTimes(1)
  })

  it('AC-9307.2: 입력 중이거나 후보가 지금 글의 빈칸과 맞지 않으면(고친 글이 아직 오지 않음) 빈칸 표시만 있고 단추가 없다', () => {
    show({ group: 'mark', groupName: '확인 필요', row: holed(), status: 'locked', locked: true, onFill: vi.fn() })
    expect(within(memoBox()).queryAllByRole('button')).toEqual([])
    expect(hole('빈칸 1 [좌우 확인]').textContent).toBe('[좌우 확인]')
    cleanup()
    show({ group: 'mark', groupName: '확인 필요', row: holed({ text: '◈Lt L4,5 가상시술 시행\n◈[부위 확인] 가상주사 시행' }), status: 'mark', onFill: vi.fn() })
    expect(within(memoBox()).queryAllByRole('button')).toEqual([])
    expect(hole('빈칸 1 [부위 확인]')).toBeTruthy()
  })

  it('AC-9306.1: 머리에 [왜 이렇게?]가 있고 누르면 알린다. 열려 있으면 aria-pressed이고 넘겨받은 출처 표가 증상·처방 칸 자리에 보인다', async () => {
    const user = userEvent.setup()
    const first = show({ onWhy: vi.fn() })
    await user.click(button('왜 이렇게?'))
    expect(first.on.onWhy).toHaveBeenCalledTimes(1)
    expect(button('왜 이렇게?').getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('region', { name: '증상 · 차트 원문' })).toBeTruthy()
    cleanup()
    show({ onWhy: vi.fn(), why: <section aria-label="가짜 출처 표">가짜 출처</section> })
    expect(button('왜 이렇게?').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('region', { name: '가짜 출처 표' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: '증상 · 차트 원문' })).toBeNull()
    cleanup()
    show()
    expect(screen.queryByRole('button', { name: '왜 이렇게?' })).toBeNull()
  })

  it("AC-9302.6: 남은 확인이 1 이상인 학습이 쓰인 메모는 머리에 '확인 필요'·'학습: {이름}'이 있고 노란 줄에 남은 확인 수가 있다. 0이면 꼬리표만 있다", () => {
    show({ row: row({ learned: [{ id: 'l0000a001', name: 'LA358 · 허리', left: 2 }] }) })
    const tags = [...screen.getByRole('heading', { name: '가상환자A' }).parentElement!.children].slice(1).map((tag) => tag.textContent)
    expect(tags).toEqual(['새 메모', '확인 필요', '학습: LA358 · 허리'])
    const line = screen.getByText('새 학습이 쓰인 메모예요. 맞으면 그대로 복사·입력하세요. (남은 확인 2번)')
    expect(line.className).toContain('bg-warning-soft')
    cleanup()
    show({ row: row({ learned: [{ id: 'l0000a001', name: 'LA358 · 허리', left: 0 }] }) })
    expect(screen.queryByText(/새 학습이 쓰인 메모예요/)).toBeNull()
    expect(screen.getByText('학습: LA358 · 허리')).toBeTruthy()
  })

  it("AC-9309.1: 같은 날 두 번 진료한 사람은 머리에 '하루 두 번'(빨강)과 빨간 안내 글이 있다. 한 번이면 없다", () => {
    show({ row: row({ sameDay: 2 }) })
    expect(screen.getByText('하루 두 번').className).toBe(ds.chip.negative)
    expect(screen.getByText('이 환자는 이날 두 번 진료했어요. 그날 처방이 두 메모에 똑같이 들어가니 맞는지 봐 주세요.').className).toContain('bg-negative-soft')
    cleanup()
    show()
    expect(screen.queryByText('하루 두 번')).toBeNull()
    expect(screen.queryByText(/이날 두 번 진료했어요/)).toBeNull()
  })

  it('AC-9301.1: 넘겨받은 저절로 학습 띠는 ① 칸의 메모 칸 아래에 있다', () => {
    show({ learnBand: <div role="status">가짜 학습 띠</div> })
    const band = screen.getByText('가짜 학습 띠')
    const memos = screen.getByRole('group', { name: '우리 메모' }).parentElement!
    expect(memos.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(memos.parentElement!.contains(band)).toBe(true)
  })

  it('AC-9301.1·AC-9302.6·AC-9309.1: 띠 묶음은 ① 칸 흐름 안에 차례로 쌓이고(absolute·fixed 아님, 줄지 않음) 띠가 있으면 메모 두 칸 묶음이 lg에서 내용보다 줄지 않아 띠가 두 칸을 덮지 않는다. 넘치면 ① 칸이 세로로 스크롤된다', () => {
    const classes = (element: Element) => (element.getAttribute('class') ?? '').split(/\s+/)
    show({ row: row({ sameDay: 2, learned: [{ id: 'l0000a001', name: 'LA358 · 허리', left: 2 }] }), learnBand: <div role="status">가짜 학습 띠</div> })
    const memos = screen.getByRole('group', { name: '우리 메모' }).parentElement!
    const side = memos.parentElement!
    const bands = screen.getByText('가짜 학습 띠').parentElement!
    expect(bands.parentElement).toBe(side)
    expect(memos.nextElementSibling).toBe(bands)
    expect(side.lastElementChild).toBe(bands)
    expect([...bands.children].map((element) => element.textContent)).toEqual([
      '가짜 학습 띠',
      '새 학습이 쓰인 메모예요. 맞으면 그대로 복사·입력하세요. (남은 확인 2번)',
      '이 환자는 이날 두 번 진료했어요. 그날 처방이 두 메모에 똑같이 들어가니 맞는지 봐 주세요.',
    ])
    for (const element of [side, memos, bands, ...bands.querySelectorAll('*')]) expect(classes(element).some((name) => /(^|:)(absolute|fixed|sticky)$/.test(name))).toBe(false)
    expect(classes(bands)).toEqual(expect.arrayContaining(['flex', 'flex-col', 'shrink-0']))
    // 띠가 있으면 두 칸은 남은 높이를 반씩 나누지 않고(lg:flex-1·lg:min-h-0 없음) 내용 높이대로 한 줄씩 쌓인다(lg:grid-cols-1): 우리 메모 글이 칸 안에서 잘리지 않는다
    expect(classes(memos)).not.toContain('lg:min-h-0')
    expect(classes(memos)).not.toContain('lg:flex-1')
    expect(classes(memos)).toEqual(expect.arrayContaining(['grid', 'grid-cols-2', 'lg:grid-cols-1']))
    expect(classes(side)).toEqual(expect.arrayContaining(['lg:min-h-0', 'lg:overflow-y-auto']))
    // 띠가 없으면 두 칸이 남은 높이를 반씩 쓰는 모양 그대로(AC-4803.3)
    cleanup()
    show()
    expect(classes(screen.getByRole('group', { name: '우리 메모' }).parentElement!)).toContain('lg:min-h-0')
  })

  it("AC-9314.1: 설정 바뀜(stale)이면 상태 줄이 '[다시 점검]을 누른 뒤에 눌러 주세요.'다([비트에 입력] 옆 글과 같다)", () => {
    show({ status: 'stale', copyDisabled: true })
    expect(statusLine().textContent).toBe('[다시 점검]을 누른 뒤에 눌러 주세요.')
    expect(copyButton().disabled).toBe(true)
  })
})

// claim-memo-tune(시안 ?s=holes·drug, requirements.md '화면 글' 빈칸 단추): 꼬리표 · [회차 확인]·[레벨 확인]의 [직접 쓰기] · [약 확인: 이름]의 [넣기]·[빼기].
// 단추는 위로 알리기만 한다(rows/는 네트워크·저장소 없이 그린다)
describe('claim-memo-tune 빈칸 단추', () => {
  const memoBox = () => screen.getByRole('group', { name: '우리 메모' })
  const hole = (name: string) => within(memoBox()).getByRole('group', { name })
  const names = (group: HTMLElement) => within(group).getAllByRole('button').map((item) => item.getAttribute('aria-label') ?? item.textContent)
  const holed = (text: string, holeChoices: NonNullable<TargetRow['holeChoices']>) => row({ text, unfinished: true, holes: holeChoices.length, holeChoices, chip: null })
  const shown = (target: TargetRow, over: Partial<Props> = {}) => show({ group: 'mark', groupName: '확인 필요', row: target, status: 'mark', onFill: vi.fn(), onDrug: vi.fn(), ...over })

  it('AC-9411.2: [부위 확인] 단추에 꼬리표(주상병 · 지난 메모(MM-DD), 둘이면 가운뎃점으로 둘 다)가 단추 안 작은 글로 있고 화면 읽기 이름은 {부위} ({꼬리표})다. 꼬리표 없는 단추는 그대로다', () => {
    shown(holed('◈IA inject of joint- [부위 확인]', [{ hole: '[부위 확인]', choices: ['knee', 'shoulder', 'elbow'], hints: ['주상병 · 지난 메모(11-05)', '지난 메모(11-12)', null] }]))
    const group = hole('빈칸 1 [부위 확인]')
    expect(names(group)).toEqual(['knee (주상병 · 지난 메모(11-05))', 'shoulder (지난 메모(11-12))', 'elbow', '직접 쓰기', '빼기'])
    const knee = within(group).getByRole('button', { name: 'knee (주상병 · 지난 메모(11-05))' })
    expect(knee.textContent).toBe('knee주상병 · 지난 메모(11-05)')
    const tag = within(knee).getByText('주상병 · 지난 메모(11-05)')
    expect(tag.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-accent-soft', 'text-accent-strong', 'text-caption']))
    expect(within(group).getByRole('button', { name: 'elbow' }).textContent).toBe('elbow')
  })

  it('AC-9411.2·AC-9307.3: 꼬리표가 있는 단추를 누르면 그 빈칸만 부위 글로 바꾼 메모를 알린다(꼬리표는 글에 들어가지 않는다)', async () => {
    const user = userEvent.setup()
    const { on } = shown(holed('◈IA inject of joint- [부위 확인]', [{ hole: '[부위 확인]', choices: ['knee'], hints: ['주상병'] }]))
    await user.click(within(hole('빈칸 1 [부위 확인]')).getByRole('button', { name: 'knee (주상병)' }))
    expect(on.onFill).toHaveBeenCalledWith('◈IA inject of joint- knee')
  })

  it('AC-9411.3: 후보가 주상병 부위 하나뿐이면 그 단추(꼬리표 주상병)와 [직접 쓰기]가 있다', () => {
    shown(holed('◈[부위 확인] 건초내주사 시행', [{ hole: '[부위 확인]', choices: ['wrist'], hints: ['주상병'] }]))
    expect(names(hole('빈칸 1 [부위 확인]'))).toEqual(['wrist (주상병)', '직접 쓰기', '빼기'])
  })

  it('AC-9412.1: [회차 확인]은 맨 앞 다음 회차 단추(꼬리표 지난 메모(MM-DD) 다음)·1~5회차·끝에 [직접 쓰기]다', () => {
    shown(holed('◈우측 슬관절 강내 연골주사 [회차 확인]', [{ hole: '[회차 확인]', choices: ['3회차', '1회차', '2회차', '4회차', '5회차'], hints: ['지난 메모(10-15) 다음', null, null, null, null] }]))
    expect(names(hole('빈칸 1 [회차 확인]'))).toEqual(['3회차 (지난 메모(10-15) 다음)', '1회차', '2회차', '4회차', '5회차', '직접 쓰기', '빼기'])
  })

  it('AC-9412.3: [회차 확인]·[레벨 확인] 단추를 누르면 그 빈칸 한 곳만 그 글로 바꾼 메모를 알리고, [직접 쓰기]는 메모 고치기 칸을 연다', async () => {
    const user = userEvent.setup()
    const { on } = shown(
      holed('◈MBB L[레벨 확인] Rt\n◈우측 슬관절 강내 연골주사 [회차 확인]', [
        { hole: '[레벨 확인]', choices: ['4,5', '5,S1'] },
        { hole: '[회차 확인]', choices: ['3회차'], hints: ['지난 메모(10-15) 다음'] },
      ]),
    )
    await user.click(within(hole('빈칸 2 [회차 확인]')).getByRole('button', { name: '3회차 (지난 메모(10-15) 다음)' }))
    expect(on.onFill).toHaveBeenLastCalledWith('◈MBB L[레벨 확인] Rt\n◈우측 슬관절 강내 연골주사 3회차')
    await user.click(within(hole('빈칸 1 [레벨 확인]')).getByRole('button', { name: '5,S1' }))
    expect(on.onFill).toHaveBeenLastCalledWith('◈MBB L5,S1 Rt\n◈우측 슬관절 강내 연골주사 [회차 확인]')
    await user.click(within(hole('빈칸 2 [회차 확인]')).getByRole('button', { name: '직접 쓰기' }))
    expect(on.onEdit).toHaveBeenCalledTimes(1)
  })

  it('AC-9412.2: [레벨 확인]은 읽은 레벨 단추(빈칸 자리에 들어갈 글 그대로)와 [직접 쓰기]이고, 읽은 레벨이 없으면 [직접 쓰기]뿐이다', () => {
    shown(holed('◈MBB [레벨 확인] Rt', [{ hole: '[레벨 확인]', choices: ['L4,5', 'L5,S1'] }]))
    expect(names(hole('빈칸 1 [레벨 확인]'))).toEqual(['L4,5', 'L5,S1', '직접 쓰기', '빼기'])
    cleanup()
    shown(holed('◈MBB L[레벨 확인] Rt', [{ hole: '[레벨 확인]', choices: [] }]))
    expect(names(hole('빈칸 1 [레벨 확인]'))).toEqual(['직접 쓰기', '빼기'])
  })

  it('AC-9412.2: [좌우 확인]에는 [직접 쓰기]가 없다(지금 그대로)', () => {
    shown(holed('◈[좌우 확인] 가상시술', [{ hole: '[좌우 확인]', choices: ['Rt', 'Lt', 'both'] }]))
    expect(names(hole('빈칸 1 [좌우 확인]'))).toEqual(['Rt', 'Lt', 'both', '빼기'])
  })

  const DRUG_TEXT = '◈IA inject of joint- Rt shoulder\n[약 확인: dexa]'
  const drugHole = (procs: { key: string; name: string }[]) => holed(DRUG_TEXT, [{ hole: '[약 확인: dexa]', choices: [], drug: { name: 'dexa', procs } }])

  it('AC-9413.1: [약 확인: dexa]에 그날 시술이 하나면 [넣기]·[빼기], 둘 이상이면 시술마다 [{시술 이름}에 넣기]와 [빼기]가 있다', () => {
    shown(drugHole([{ key: 'KK090', name: 'IA' }]))
    expect(names(hole('빈칸 1 [약 확인: dexa]'))).toEqual(['넣기', '빼기'])
    expect(hole('빈칸 1 [약 확인: dexa]').textContent).toContain('[약 확인: dexa]')
    cleanup()
    shown(drugHole([{ key: 'LA331', name: 'SSNB' }, { key: 'KK090', name: 'IA' }]))
    expect(names(hole('빈칸 1 [약 확인: dexa]'))).toEqual(['SSNB에 넣기', 'IA에 넣기', '빼기'])
  })

  it('AC-9413.1: 사람이 고친 글이라 약 재료(drug)가 없으면 표시만 있고 단추가 없다', () => {
    shown(holed(DRUG_TEXT, [{ hole: '[약 확인: dexa]', choices: [] }]))
    expect(hole('빈칸 1 [약 확인: dexa]').textContent).toBe('[약 확인: dexa]')
    expect(within(memoBox()).queryAllByRole('button')).toEqual([])
  })

  it('AC-9413.2·AC-9413.3: [넣기]·[{시술}에 넣기]는 그 시술 키로, [빼기]는 빈 시술 목록(그날 모든 시술)으로 약 이름과 함께 위에 알린다(글은 위가 Worker로 다시 만든다)', async () => {
    const user = userEvent.setup()
    const { on } = shown(drugHole([{ key: 'LA331', name: 'SSNB' }, { key: 'KK090', name: 'IA' }]))
    await user.click(within(hole('빈칸 1 [약 확인: dexa]')).getByRole('button', { name: 'IA에 넣기' }))
    expect(on.onDrug).toHaveBeenLastCalledWith({ drug: 'dexa', use: 'include', procs: ['KK090'] })
    await user.click(within(hole('빈칸 1 [약 확인: dexa]')).getByRole('button', { name: '빼기' }))
    expect(on.onDrug).toHaveBeenLastCalledWith({ drug: 'dexa', use: 'exclude', procs: [] })
    expect(on.onFill).not.toHaveBeenCalled()
    cleanup()
    const one = shown(drugHole([{ key: 'KK090', name: 'IA' }]))
    await user.click(within(hole('빈칸 1 [약 확인: dexa]')).getByRole('button', { name: '넣기' }))
    expect(one.on.onDrug).toHaveBeenLastCalledWith({ drug: 'dexa', use: 'include', procs: ['KK090'] })
  })

  it('AC-9413.1: 입력 중(locked)이면 약 단추도 없다', () => {
    shown(drugHole([{ key: 'KK090', name: 'IA' }]), { locked: true, status: 'locked' })
    expect(within(memoBox()).queryAllByRole('button')).toEqual([])
  })

  it('AC-9413.1·AC-9307.2: [약 확인: 이름] 빈칸이 후보 목록에 없으면(그 빈칸 재료가 없는 답) 그 자리는 표시만 있고 다른 빈칸의 단추는 그대로다. 다른 빈칸이 맞지 않으면 단추가 없다', () => {
    shown(holed('◈[좌우 확인] 가상시술\n[약 확인: dexa]', [{ hole: '[좌우 확인]', choices: ['Rt', 'Lt'] }]))
    expect(names(hole('빈칸 1 [좌우 확인]'))).toEqual(['Rt', 'Lt', '빼기'])
    expect(hole('빈칸 2 [약 확인: dexa]').textContent).toBe('[약 확인: dexa]')
    cleanup()
    shown(holed('◈[좌우 확인] 가상시술\n[약 확인: dexa]', [{ hole: '[부위 확인]', choices: ['knee'] }]))
    expect(within(memoBox()).queryAllByRole('button')).toEqual([])
  })
})

// claim-memo-tune 11-29 오후(시안 ?s=holeremove, requirements.md '화면 글' 빈칸 [빼기], design.md 13절): 빈칸 묶음 맨 끝 [빼기].
// 누르면 후보 단추와 같은 자리를 지우고 옆 빈칸 하나·기호뿐인 줄을 정리한 글을 위로 알린다(onFill). 새 글은 '빼기'뿐이다
describe('claim-memo-tune 빈칸 [빼기] (REQ-9419)', () => {
  const memoBox = () => screen.getByRole('group', { name: '우리 메모' })
  const hole = (name: string) => within(memoBox()).getByRole('group', { name })
  const names = (group: HTMLElement) => within(group).getAllByRole('button').map((item) => item.getAttribute('aria-label') ?? item.textContent)
  const holed = (text: string, holeChoices: NonNullable<TargetRow['holeChoices']>) => row({ text, unfinished: true, holes: holeChoices.length, holeChoices, chip: null })
  const shown = (target: TargetRow, over: Partial<Props> = {}) => show({ group: 'mark', groupName: '확인 필요', row: target, status: 'mark', onFill: vi.fn(), onDrug: vi.fn(), ...over })
  const ROUND = ['3회차', '1회차', '2회차', '4회차', '5회차']
  const SIDE = ['Rt', 'Lt', 'both']
  /** 빈칸 하나뿐인 글에서 [빼기]를 눌러 알린 글 */
  async function removed(text: string, hole: string, choices: string[], over: Partial<Props> = {}) {
    const { on } = shown(holed(text, [{ hole, choices }]), over)
    await userEvent.setup().click(within(screen.getByRole('group', { name: `빈칸 1 ${hole}` })).getByRole('button', { name: '빼기' }))
    expect(on.onFill).toHaveBeenCalledTimes(1)
    const sent = (on.onFill as ReturnType<typeof vi.fn>).mock.calls[0][0] as string
    cleanup()
    return sent
  }

  it('AC-9419.1: 빈칸 묶음 맨 끝에 [빼기]가 하나 있다 — [회차 확인]·[레벨 확인]·[부위 확인]은 직접 쓰기 뒤, [좌우 확인]·그 밖의 [… 확인]은 마지막 후보 뒤, 읽은 레벨이 없는 [레벨 확인]은 직접 쓰기·빼기', () => {
    shown(holed('◈우측 슬관절 강내 연골주사 [회차 확인]', [{ hole: '[회차 확인]', choices: ROUND, hints: ['지난 메모(10-15) 다음', null, null, null, null] }]))
    expect(names(hole('빈칸 1 [회차 확인]'))).toEqual(['3회차 (지난 메모(10-15) 다음)', '1회차', '2회차', '4회차', '5회차', '직접 쓰기', '빼기'])
    cleanup()
    shown(
      holed('◈[좌우 확인] 가상시술\n◈MBB [레벨 확인] Rt\n◈MBB L[레벨 확인] Lt\n◈[부위 확인] 건초내주사 시행\n◈가상 [수량 확인]', [
        { hole: '[좌우 확인]', choices: SIDE },
        { hole: '[레벨 확인]', choices: ['L4,5', 'L5,S1'] },
        { hole: '[레벨 확인]', choices: [] },
        { hole: '[부위 확인]', choices: ['wrist'], hints: ['주상병'] },
        { hole: '[수량 확인]', choices: ['1', '2'] },
      ]),
    )
    expect(names(hole('빈칸 1 [좌우 확인]'))).toEqual(['Rt', 'Lt', 'both', '빼기'])
    expect(names(hole('빈칸 2 [레벨 확인]'))).toEqual(['L4,5', 'L5,S1', '직접 쓰기', '빼기'])
    expect(names(hole('빈칸 3 [레벨 확인]'))).toEqual(['직접 쓰기', '빼기'])
    expect(names(hole('빈칸 4 [부위 확인]'))).toEqual(['wrist (주상병)', '직접 쓰기', '빼기'])
    expect(names(hole('빈칸 5 [수량 확인]'))).toEqual(['1', '2', '빼기'])
    for (let index = 1; index <= 5; index += 1) {
      const group = within(memoBox()).getAllByRole('group')[index - 1]
      const buttons = within(group).getAllByRole('button')
      expect(buttons.filter((item) => item.textContent === '빼기')).toHaveLength(1)
      expect(group.lastElementChild).toBe(buttons.at(-1))
    }
  })

  it('AC-9419.1: [약 확인: 이름]은 지금 그대로 [넣기]·[빼기]([{시술}에 넣기]·[빼기])이고 [빼기]를 하나 더 달지 않는다', () => {
    shown(holed('◈IA inject of joint- Rt shoulder\n[약 확인: dexa]', [{ hole: '[약 확인: dexa]', choices: [], drug: { name: 'dexa', procs: [{ key: 'KK090', name: 'IA' }] } }]))
    expect(names(hole('빈칸 1 [약 확인: dexa]'))).toEqual(['넣기', '빼기'])
    cleanup()
    shown(holed('◈IA inject of joint- Rt shoulder\n[약 확인: dexa]', [{ hole: '[약 확인: dexa]', choices: [], drug: { name: 'dexa', procs: [{ key: 'LA331', name: 'SSNB' }, { key: 'KK090', name: 'IA' }] } }]))
    expect(names(hole('빈칸 1 [약 확인: dexa]'))).toEqual(['SSNB에 넣기', 'IA에 넣기', '빼기'])
  })

  it('AC-9419.1: 지금 단추가 없는 빈칸(후보가 글과 맞지 않음 · 사람이 고친 글의 [약 확인: 이름] · 후보도 직접 쓰기도 없는 빈칸)에는 [빼기]도 없다', () => {
    shown(holed('◈Lt 가상시술\n◈[부위 확인] 가상주사', [{ hole: '[좌우 확인]', choices: SIDE }, { hole: '[부위 확인]', choices: ['wrist'] }]))
    expect(within(memoBox()).queryAllByRole('button')).toEqual([])
    cleanup()
    shown(holed('◈IA inject of joint- Rt shoulder\n[약 확인: dexa]', [{ hole: '[약 확인: dexa]', choices: [] }]))
    expect(within(memoBox()).queryAllByRole('button')).toEqual([])
    cleanup()
    shown(holed('◈[좌우 확인] 가상시술\n◈가상 [수량 확인]', [{ hole: '[좌우 확인]', choices: [] }, { hole: '[수량 확인]', choices: [] }]))
    expect(within(memoBox()).queryAllByRole('button')).toEqual([])
    expect(hole('빈칸 1 [좌우 확인]').textContent).toBe('[좌우 확인]')
  })

  it('AC-9419.2·AC-9419.3: [빼기]는 빈칸 자리와 옆 빈칸 하나를 지운 글을 알린다 — 줄 끝은 앞 하나 · 양옆 빈칸은 뒤 하나 · 줄머리 기호 바로 뒤는 뒤 하나 · 그 밖은 그대로(틀의 척추 글자 L은 남음)', async () => {
    expect(await removed('◈우측 슬관절 강내 연골주사 [회차 확인]', '[회차 확인]', ROUND)).toBe('◈우측 슬관절 강내 연골주사')
    expect(await removed('◈MBB [레벨 확인] Rt', '[레벨 확인]', ['L4,5'])).toBe('◈MBB Rt')
    expect(await removed('◈MBB L[레벨 확인] Rt', '[레벨 확인]', ['4,5', '5,S1'])).toBe('◈MBB L Rt')
    expect(await removed('◈[부위 확인] 건초내주사 시행', '[부위 확인]', ['wrist'])).toBe('◈건초내주사 시행')
    expect(await removed('◈IA inject of joint- [부위 확인]', '[부위 확인]', ['knee'])).toBe('◈IA inject of joint-')
    expect(await removed('◈[좌우 확인] 슬관절 강내 연골주사 3회차', '[좌우 확인]', SIDE)).toBe('◈슬관절 강내 연골주사 3회차')
    expect(await removed('[좌우 확인] 가상시술', '[좌우 확인]', SIDE)).toBe('가상시술')
    expect(await removed('◈MBB\t[레벨 확인]\tRt', '[레벨 확인]', ['L4,5'])).toBe('◈MBB\tRt')
  })

  it('AC-9419.2: [회차 확인] 단추 글이 모두 {n}회차이고 빈칸 바로 뒤(빈칸 0칸 이상 사이)에 회차가 남아 있으면 그 회차까지 지운다. 단추 글이 {n}이면 남은 틀 글(차·회차)은 그대로다', async () => {
    expect(await removed('◈우측 슬관절 강내 연골주사 [회차 확인]회차', '[회차 확인]', ROUND)).toBe('◈우측 슬관절 강내 연골주사')
    expect(await removed('◈우측 슬관절 강내 연골주사 [회차 확인] 회차', '[회차 확인]', ROUND)).toBe('◈우측 슬관절 강내 연골주사')
    expect(await removed('◈우측 슬관절 강내 연골주사 [회차 확인]회차 시행', '[회차 확인]', ROUND)).toBe('◈우측 슬관절 강내 연골주사 시행')
    expect(await removed('◈우측 슬관절 강내 연골주사 [회차 확인]차', '[회차 확인]', ['3', '1', '2'])).toBe('◈우측 슬관절 강내 연골주사 차')
    expect(await removed('◈우측 슬관절 강내 연골주사 [회차 확인]회차', '[회차 확인]', ['3', '1', '2'])).toBe('◈우측 슬관절 강내 연골주사 회차')
    expect(await removed('◈[회차 확인]회차', '[회차 확인]', [])).toBe('◈회차')
  })

  it('AC-9419.2: 후보 단추도 같은 자리를 바꾼다 — 사람이 고친 [회차 확인]회차에서 [3회차]는 3회차(3회차회차가 아님)이고 엔진 글의 후보 단추 글은 지금 그대로다', async () => {
    const user = userEvent.setup()
    const edited = shown(holed('◈우측 슬관절 강내 연골주사 [회차 확인]회차', [{ hole: '[회차 확인]', choices: ROUND, hints: ['지난 메모(10-15) 다음', null, null, null, null] }]))
    await user.click(within(hole('빈칸 1 [회차 확인]')).getByRole('button', { name: '3회차 (지난 메모(10-15) 다음)' }))
    expect(edited.on.onFill).toHaveBeenLastCalledWith('◈우측 슬관절 강내 연골주사 3회차')
    await user.click(within(hole('빈칸 1 [회차 확인]')).getByRole('button', { name: '5회차' }))
    expect(edited.on.onFill).toHaveBeenLastCalledWith('◈우측 슬관절 강내 연골주사 5회차')
    cleanup()
    const engine = shown(holed('◈우측 슬관절 강내 연골주사 [회차 확인]', [{ hole: '[회차 확인]', choices: ROUND }]))
    await user.click(within(hole('빈칸 1 [회차 확인]')).getByRole('button', { name: '3회차' }))
    expect(engine.on.onFill).toHaveBeenLastCalledWith('◈우측 슬관절 강내 연골주사 3회차')
    cleanup()
    const plain = shown(holed('◈우측 슬관절 강내 연골주사 [회차 확인]차', [{ hole: '[회차 확인]', choices: ['3', '1'] }]))
    await user.click(within(hole('빈칸 1 [회차 확인]')).getByRole('button', { name: '3' }))
    expect(plain.on.onFill).toHaveBeenLastCalledWith('◈우측 슬관절 강내 연골주사 3차')
  })

  it('AC-9419.3: 줄이 줄머리 기호뿐이면 그 줄과 줄바꿈 하나(뒤 줄바꿈, 마지막 줄이면 앞 줄바꿈)를 지우고, 메모가 그 줄 하나뿐이면 빈 글이다', async () => {
    expect(await removed('◈MBB L4,5 Rt\n◈[좌우 확인]', '[좌우 확인]', SIDE)).toBe('◈MBB L4,5 Rt')
    expect(await removed('◈[좌우 확인]\n◈MBB L4,5 Rt', '[좌우 확인]', SIDE)).toBe('◈MBB L4,5 Rt')
    expect(await removed('◈첫 줄\n◈ [좌우 확인] \n◈셋째 줄', '[좌우 확인]', SIDE)).toBe('◈첫 줄\n◈셋째 줄')
    expect(await removed('◈[좌우 확인]', '[좌우 확인]', SIDE)).toBe('')
    expect(await removed('[좌우 확인]', '[좌우 확인]', SIDE)).toBe('')
  })

  it('AC-9419.3: 줄머리 기호는 넘겨받은 병원 기호(mark)다 — ●면 ●[좌우 확인] 줄도 같고, 넘겨받지 않으면 ◈다', async () => {
    const dot = { mark: '●' } as Partial<Props>
    expect(await removed('●MBB L4,5 Rt\n●[좌우 확인]', '[좌우 확인]', SIDE, dot)).toBe('●MBB L4,5 Rt')
    expect(await removed('●[부위 확인] 건초내주사 시행', '[부위 확인]', ['wrist'], dot)).toBe('●건초내주사 시행')
    expect(await removed('●MBB L4,5 Rt\n●[좌우 확인]', '[좌우 확인]', SIDE)).toBe('●MBB L4,5 Rt\n●')
    expect(await removed('◈MBB L4,5 Rt\n◈[좌우 확인]', '[좌우 확인]', SIDE)).toBe('◈MBB L4,5 Rt')
  })

  it('AC-9419.2: 다른 빈칸·다른 줄의 글은 바뀌지 않는다(같은 빈칸 글이 둘이어도 누른 묶음의 것만)', async () => {
    const user = userEvent.setup()
    const { on } = shown(
      holed('◈MBB L[레벨 확인] Rt\n◈우측 슬관절 강내 연골주사 [회차 확인]', [
        { hole: '[레벨 확인]', choices: ['4,5', '5,S1'] },
        { hole: '[회차 확인]', choices: ROUND },
      ]),
    )
    await user.click(within(hole('빈칸 2 [회차 확인]')).getByRole('button', { name: '빼기' }))
    expect(on.onFill).toHaveBeenLastCalledWith('◈MBB L[레벨 확인] Rt\n◈우측 슬관절 강내 연골주사')
    await user.click(within(hole('빈칸 1 [레벨 확인]')).getByRole('button', { name: '빼기' }))
    expect(on.onFill).toHaveBeenLastCalledWith('◈MBB L Rt\n◈우측 슬관절 강내 연골주사 [회차 확인]')
    cleanup()
    const two = shown(holed('◈[좌우 확인] 가상시술 가\n◈[좌우 확인] 가상시술 나', [{ hole: '[좌우 확인]', choices: SIDE }, { hole: '[좌우 확인]', choices: SIDE }]))
    await user.click(within(hole('빈칸 2 [좌우 확인]')).getByRole('button', { name: '빼기' }))
    expect(two.on.onFill).toHaveBeenLastCalledWith('◈[좌우 확인] 가상시술 가\n◈가상시술 나')
    expect(two.on.onDrug).not.toHaveBeenCalled()
  })

  it('AC-9419.5: 입력 중(locked)이면 [빼기]도 다른 빈칸 단추처럼 없다', () => {
    shown(holed('◈MBB [레벨 확인] Rt', [{ hole: '[레벨 확인]', choices: ['L4,5'] }]), { locked: true, status: 'locked' })
    expect(within(memoBox()).queryAllByRole('button')).toEqual([])
    expect(within(memoBox()).queryByText('빼기')).toBeNull()
  })

  it('AC-9419.5: [빼기]를 누르거나 초점을 두고 Enter를 누르면 그 단추 일만 하고 고치는 칸을 열지 않는다', async () => {
    const user = userEvent.setup()
    const { on } = showLive({ group: 'mark', groupName: '확인 필요', status: 'mark', onFill: vi.fn(), row: holed('◈MBB [레벨 확인] Rt', [{ hole: '[레벨 확인]', choices: ['L4,5'] }]) })
    await user.click(within(hole('빈칸 1 [레벨 확인]')).getByRole('button', { name: '빼기' }))
    expect(on.onFill).toHaveBeenCalledTimes(1)
    within(hole('빈칸 1 [레벨 확인]')).getByRole('button', { name: '빼기' }).focus()
    await user.keyboard('{Enter}')
    expect(on.onFill).toHaveBeenCalledTimes(2)
    expect(on.onFill).toHaveBeenLastCalledWith('◈MBB Rt')
    expect(on.onEdit).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('AC-9419.6: [빼기]의 화면 읽기 이름은 빼기 그대로(aria-label 없음)이고 모양은 다른 빈칸 단추와 같으며, 어느 빈칸인지는 묶음 이름 빈칸 {i} {빈칸 글}이 말한다', () => {
    shown(holed('◈[부위 확인] 건초내주사 시행', [{ hole: '[부위 확인]', choices: ['wrist'] }]))
    const group = hole('빈칸 1 [부위 확인]')
    const remove = within(group).getByRole('button', { name: '빼기' })
    expect(remove.getAttribute('aria-label')).toBeNull()
    expect(remove.getAttribute('type')).toBe('button')
    expect(remove.textContent).toBe('빼기')
    expect(remove.className).toBe(within(group).getByRole('button', { name: '직접 쓰기' }).className)
    expect(remove.className).toBe(within(group).getByRole('button', { name: 'wrist' }).className)
    expect(remove.closest('[data-start]')).toBeNull()
  })
})

// claim-memo-tune 11-29 저녁(시안 ?s=directedit·directedit-open·copiednext, requirements.md '화면 글' 그대로): 우리 메모 바로 고치기 · 고치는 중 복사 · 앞 사람 복사함 상태 줄.
// jsdom에는 글자 자리 함수가 없다: 가짜 document.caretPositionFromPoint로 누른 글 마디·자리를 돌려준다(design.md 12-2)
describe('claim-memo-tune 우리 메모 바로 고치기 (REQ-9417)', () => {
  const TEXT = '◈MBB L4,5 Rt\n◈가상 둘째 줄'
  const memoBox = () => screen.getByRole('group', { name: '우리 메모' })
  const editor = () => screen.getByRole('textbox', { name: '가상환자A 우리 메모 고치기' }) as HTMLTextAreaElement
  const classes = (element: Element) => (element.getAttribute('class') ?? '').split(/\s+/)
  const BASE = 'flex min-h-28 min-w-0 flex-col gap-1 rounded-control border border-line bg-canvas px-3 py-2 lg:-order-2 lg:min-h-24 lg:flex-1 lg:overflow-y-auto'
  const OPEN = ['cursor-text', 'hover:border-line-strong', ...ds.focusRing.split(' ')]
  const fakeCaret = (at: () => { node: Node; offset: number } | null) =>
    Object.defineProperty(document, 'caretPositionFromPoint', {
      configurable: true,
      value: vi.fn(() => {
        const got = at()
        return got && { offsetNode: got.node, offset: got.offset }
      }),
    })
  const HOLED = '◈가상 첫 줄\n◈[부위 확인] 가상주사 시행\n[약 확인: dexa]'
  const holed = () =>
    row({
      text: HOLED,
      unfinished: true,
      holes: 2,
      holeChoices: [
        { hole: '[부위 확인]', choices: ['wrist'] },
        { hole: '[약 확인: dexa]', choices: [], drug: { name: 'dexa', procs: [{ key: 'KK062', name: 'TS' }] } },
      ],
      chip: null,
    })
  const holedProps = () => ({ group: 'mark', groupName: '확인 필요', status: 'mark', onFill: vi.fn(), onDrug: vi.fn() }) as const
  afterEach(() => {
    Reflect.deleteProperty(document, 'caretPositionFromPoint')
    Reflect.deleteProperty(document, 'caretRangeFromPoint')
    window.getSelection()?.removeAllRanges()
  })

  it('AC-9417.1: 우리 메모 글을 한 번 누르면 그 자리에서 고치는 칸(파란 테두리·이름·초점)이 열리고 글자 자리는 누른 곳이다', async () => {
    const { on } = showLive({ row: row({ text: TEXT }) })
    const text = memoBox().querySelector('p')!
    expect(text.getAttribute('data-start')).toBe('0')
    const at = TEXT.indexOf('L4,5') + 'L4,5'.length
    fakeCaret(() => ({ node: text.firstChild!, offset: at }))
    await userEvent.setup().click(text)
    expect(on.onEdit).toHaveBeenCalledTimes(1)
    const box = editor()
    expect(memoBox().contains(box)).toBe(true)
    expect(box.className).toContain('border-accent')
    expect(box.value).toBe(TEXT)
    expect(document.activeElement).toBe(box)
    expect([box.selectionStart, box.selectionEnd]).toEqual([at, at])
  })

  it('AC-9417.1: 빈칸이 있는 글은 글 조각마다 data-start(그 조각이 메모 글에서 시작하는 자리)가 있고 단추 글에는 없다. 누른 조각의 자리로 연다', async () => {
    showLive({ row: holed(), ...holedProps() })
    const start = HOLED.indexOf('[부위 확인]')
    const tail = start + '[부위 확인]'.length
    const drug = HOLED.indexOf('[약 확인: dexa]')
    expect([...memoBox().querySelectorAll('[data-start]')].map((element) => [element.getAttribute('data-start'), element.textContent])).toEqual([
      ['0', '◈가상 첫 줄\n◈'],
      [String(start), '[부위 확인]'],
      [String(tail), ' 가상주사 시행\n'],
      [String(drug), '[약 확인: dexa]'],
    ])
    for (const item of within(memoBox()).getAllByRole('button')) expect(item.closest('[data-start]')).toBeNull()
    const piece = memoBox().querySelector(`[data-start="${tail}"]`)!
    fakeCaret(() => ({ node: piece.firstChild!, offset: 3 }))
    await userEvent.setup().click(piece)
    expect(editor().selectionStart).toBe(tail + 3)
  })

  it('AC-9417.1: 누른 곳을 글자 자리로 바꿀 수 없으면(브라우저 함수 없음 · 자리를 알려 주지 않음 · 칸 머리 우리 메모) 글 끝이다. caretRangeFromPoint만 있는 브라우저도 누른 곳이다', async () => {
    const user = userEvent.setup()
    showLive({ row: row({ text: TEXT }) })
    await user.click(memoBox().querySelector('p')!)
    expect(editor().selectionStart).toBe(TEXT.length)
    cleanup()
    showLive({ row: row({ text: TEXT }) })
    fakeCaret(() => null)
    await user.click(memoBox().querySelector('p')!)
    expect(editor().selectionStart).toBe(TEXT.length)
    cleanup()
    showLive({ row: row({ text: TEXT }) })
    const head = within(memoBox()).getByText('우리 메모', { selector: 'b' })
    fakeCaret(() => ({ node: head.firstChild!, offset: 2 }))
    await user.click(head)
    expect(editor().selectionStart).toBe(TEXT.length)
    cleanup()
    Reflect.deleteProperty(document, 'caretPositionFromPoint')
    showLive({ row: row({ text: TEXT }) })
    const text = memoBox().querySelector('p')!
    Object.defineProperty(document, 'caretRangeFromPoint', { configurable: true, value: vi.fn(() => ({ startContainer: text.firstChild, startOffset: 4 })) })
    await user.click(text)
    expect(editor().selectionStart).toBe(4)
  })

  it('AC-9417.1: 고치는 칸 높이는 글 줄 수만큼이고 적어도 3줄이다', () => {
    show({ editing: true, status: 'editing', copyDisabled: true, row: row({ text: '◈하나\n◈둘\n◈셋\n◈넷\n◈다섯' }) })
    expect(editor().rows).toBe(5)
    cleanup()
    show({ editing: true, status: 'editing', copyDisabled: true })
    expect(editor().rows).toBe(3)
  })

  it('AC-9417.1·AC-9417.3: 칸 안 단추(빈칸 후보·[넣기]·[빼기])는 그 단추 일만 하고 고치는 칸을 열지 않는다. [직접 쓰기]는 그 빈칸 바로 앞에서 연다(빈칸 글을 고르지 않는다)', async () => {
    const user = userEvent.setup()
    const { on } = showLive({ row: holed(), ...holedProps() })
    const hole = (name: string) => within(memoBox()).getByRole('group', { name })
    await user.click(within(hole('빈칸 1 [부위 확인]')).getByRole('button', { name: 'wrist' }))
    expect(on.onFill).toHaveBeenCalledTimes(1)
    await user.click(within(hole('빈칸 2 [약 확인: dexa]')).getByRole('button', { name: '넣기' }))
    await user.click(within(hole('빈칸 2 [약 확인: dexa]')).getByRole('button', { name: '빼기' }))
    expect(on.onDrug).toHaveBeenCalledTimes(2)
    expect(on.onEdit).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).toBeNull()
    await user.click(within(hole('빈칸 1 [부위 확인]')).getByRole('button', { name: '직접 쓰기' }))
    expect(on.onEdit).toHaveBeenCalledTimes(1)
    const at = HOLED.indexOf('[부위 확인]')
    expect([editor().selectionStart, editor().selectionEnd]).toEqual([at, at])
  })

  it('AC-9417.1: 글을 끌어 고른 채 손을 뗀 클릭(고른 글이 칸 안에 남음)이면 열지 않는다', () => {
    const { on } = show({ row: row({ text: TEXT }) })
    const text = memoBox().querySelector('p')!
    const range = document.createRange()
    range.selectNodeContents(text)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    fireEvent.click(text)
    expect(on.onEdit).not.toHaveBeenCalled()
    window.getSelection()!.removeAllRanges()
    fireEvent.click(text)
    expect(on.onEdit).toHaveBeenCalledTimes(1)
  })

  it('AC-9417.2·AC-19201.1: 글이 빈 사람은 칸을 누르면 빈 고치는 칸이 열린다. 우리 메모가 없는 사람(hasMemo 거짓)도 누르거나 Enter로 열리고 칸 모양이 같다. 입력 중이면 열리지 않는다', async () => {
    const user = userEvent.setup()
    showLive({ row: row({ text: '', chip: null }), group: 'nomemo', groupName: '메모 없음', status: 'none', copyDisabled: true })
    await user.click(screen.getByText('우리 메모가 없어요.'))
    expect(editor().value).toBe('')
    expect(document.activeElement).toBe(editor())
    cleanup()
    const none = { row: row({ hasMemo: false, text: '', chip: null }), group: 'nomemo', groupName: '메모 없음', status: 'none', copyDisabled: true } as const
    const { on } = show(none)
    expect(classes(memoBox())).toEqual(expect.arrayContaining([...BASE.split(' '), ...OPEN]))
    expect(memoBox().getAttribute('tabindex')).toBe('0')
    await user.click(screen.getByText('눌러서 직접 쓸 수 있어요.'))
    fireEvent.keyDown(memoBox(), { key: 'Enter' })
    expect(on.onEdit).toHaveBeenCalledTimes(2)
    cleanup()
    showLive(none)
    await user.click(memoBox())
    expect(document.activeElement).toBe(editor())
    cleanup()
    const busy = show({ ...none, locked: true, status: 'locked' })
    expect(memoBox().getAttribute('class')).toBe(BASE)
    expect(memoBox().getAttribute('tabindex')).toBeNull()
    await user.click(memoBox())
    fireEvent.keyDown(memoBox(), { key: 'Enter' })
    expect(busy.on.onEdit).not.toHaveBeenCalled()
  })

  it('AC-9417.6: 입력 중이면 우리 메모 칸을 누르거나 Enter를 눌러도 열리지 않고 글 커서·올림 테두리·Tab 초점이 없다', async () => {
    const { on } = show({ row: row({ text: TEXT }), locked: true, status: 'locked', copyDisabled: true, undoDisabled: true })
    expect(memoBox().getAttribute('class')).toBe(BASE)
    expect(memoBox().getAttribute('tabindex')).toBeNull()
    await userEvent.setup().click(memoBox().querySelector('p')!)
    fireEvent.keyDown(memoBox(), { key: 'Enter' })
    expect(on.onEdit).not.toHaveBeenCalled()
  })

  it('AC-9417.7·AC-9417.8: 고칠 수 있는 우리 메모 칸은 Tab으로 초점을 받고(초점 테두리) 글 커서·옅은 올림 테두리가 있으며, Enter를 누르면 글 끝에서 열린다(그 Enter로 새 줄이 들어가지 않는다)', async () => {
    const user = userEvent.setup()
    const { on } = showLive({ row: row({ text: TEXT }) })
    expect(classes(memoBox())).toEqual(expect.arrayContaining([...BASE.split(' '), ...OPEN]))
    expect(memoBox().getAttribute('role')).toBe('group')
    expect(memoBox().getAttribute('aria-label')).toBe('우리 메모')
    copyButton().focus()
    await user.tab()
    expect(document.activeElement).toBe(memoBox())
    await user.keyboard('{Enter}')
    expect(on.onEdit).toHaveBeenCalledTimes(1)
    expect(editor().value).toBe(TEXT)
    expect(editor().selectionStart).toBe(TEXT.length)
    expect(document.activeElement).toBe(editor())
    // 고치는 중에는 칸이 Tab 초점·글 커서를 갖지 않는다(고치는 칸이 받는다)
    expect(memoBox().getAttribute('tabindex')).toBeNull()
    expect(classes(memoBox())).not.toContain('cursor-text')
    cleanup()
    const plain = show({ row: row({ text: TEXT }) })
    expect(fireEvent.keyDown(memoBox(), { key: 'Enter' })).toBe(false)
    expect(plain.on.onEdit).toHaveBeenCalledTimes(1)
  })

  it('AC-9417.7: 칸 안 단추에 초점이 있을 때 Enter는 그 단추 일이고 고치는 칸을 열지 않는다', async () => {
    const user = userEvent.setup()
    const { on } = showLive({ row: holed(), ...holedProps() })
    within(memoBox()).getByRole('button', { name: 'wrist' }).focus()
    await user.keyboard('{Enter}')
    expect(on.onFill).toHaveBeenCalledTimes(1)
    expect(on.onEdit).not.toHaveBeenCalled()
  })

  it('AC-9417.4: Esc를 누르면 칸을 닫고 칸 밖을 누른 것처럼 고친 글로 onEditDone을 한 번 부르며 초점은 우리 메모 칸으로 돌아온다', async () => {
    const user = userEvent.setup()
    const { on } = showLive({ row: row({ text: TEXT }) })
    await user.click(memoBox().querySelector('p')!)
    await user.type(editor(), ' 더')
    await user.keyboard('{Escape}')
    expect(on.onEditDone).toHaveBeenCalledTimes(1)
    expect(on.onEditDone).toHaveBeenCalledWith(`${TEXT} 더`)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(document.activeElement).toBe(memoBox())
    await user.tab()
    expect(on.onEditDone).toHaveBeenCalledTimes(1)
  })

  it('AC-9417.4: 입력 중(읽기 전용) 고치는 칸에서는 Esc도 알리지 않는다', async () => {
    const user = userEvent.setup()
    const { on } = show({ editing: true, locked: true, status: 'locked', copyDisabled: true, undoDisabled: true })
    await user.click(editor())
    await user.keyboard('{Escape}')
    await user.tab()
    expect(on.onEditDone).not.toHaveBeenCalled()
  })

  it('AC-9417.5: 고치는 중 초록 [복사(완료)]는 누를 때 고치는 칸 초점을 지키고(mousedown 기본 동작 막음) 고친 글로 onCopy를 한 번 부른다. 칸 밖 누름(onEditDone)은 따로 오지 않는다. 고치는 중이 아니면 글 없이 부른다', async () => {
    const user = userEvent.setup()
    const { on } = showLive({ row: row({ text: TEXT }) })
    await user.click(memoBox().querySelector('p')!)
    await user.type(editor(), ' 더')
    expect(fireEvent.mouseDown(copyButton())).toBe(false)
    expect(document.activeElement).toBe(editor())
    await user.click(copyButton())
    expect(on.onCopy).toHaveBeenCalledTimes(1)
    expect(on.onCopy).toHaveBeenCalledWith(`${TEXT} 더`)
    expect(screen.queryByRole('textbox')).toBeNull()
    await user.tab()
    expect(on.onEditDone).not.toHaveBeenCalled()
    expect(fireEvent.mouseDown(copyButton())).toBe(true)
    await user.click(copyButton())
    expect(on.onCopy).toHaveBeenCalledTimes(2)
    expect(on.onCopy).toHaveBeenLastCalledWith()
  })

  it('AC-9417.4·AC-9417.1: 고치는 중 칸 머리 우리 메모나 칸 안 빈 곳을 누르면 그 누름의 blur가 한 번 반영하고 닫을 뿐, 이어 오는 click으로 고치는 칸이 다시 열리지 않는다. 닫힌 뒤 누르면 지금처럼 열린다', async () => {
    const user = userEvent.setup()
    const { on } = showLive({ row: row({ text: TEXT }) })
    await user.click(memoBox().querySelector('p')!)
    await user.type(editor(), ' 더')
    await user.click(within(memoBox()).getByText('우리 메모', { selector: 'b' }))
    expect(on.onEditDone).toHaveBeenCalledTimes(1)
    expect(on.onEditDone).toHaveBeenCalledWith(`${TEXT} 더`)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(on.onEdit).toHaveBeenCalledTimes(1)
    await user.click(memoBox().querySelector('p')!)
    expect(on.onEdit).toHaveBeenCalledTimes(2)
    expect(document.activeElement).toBe(editor())
    await user.click(memoBox())
    expect(on.onEditDone).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(on.onEdit).toHaveBeenCalledTimes(2)
    await user.click(memoBox())
    expect(on.onEdit).toHaveBeenCalledTimes(3)
  })

  it('AC-9417.5: 고치는 중 초록 단추를 눌렀는데 부르는 쪽이 반영하지 않고 돌아오면(칸이 열린 채) 고친 글을 잃지 않는다: 이어 칸 밖을 누르면 그 글로 onEditDone을 한 번 부른다', async () => {
    const user = userEvent.setup()
    const { on } = show({ editing: true, status: 'editing', row: row({ text: TEXT }) })
    await user.type(editor(), ' 더')
    await user.click(copyButton())
    expect(on.onCopy).toHaveBeenCalledWith(`${TEXT} 더`)
    expect(document.activeElement).toBe(editor())
    await user.tab()
    expect(on.onEditDone).toHaveBeenCalledTimes(1)
    expect(on.onEditDone).toHaveBeenCalledWith(`${TEXT} 더`)
  })

  it('AC-9417.5: 부르는 쪽이 반영하는 동안 초점이 옮겨 가도(복사 예비 방법의 숨긴 글 칸) 그 blur는 onEditDone을 또 부르지 않는다(한 번 누름에 반영 하나)', async () => {
    const user = userEvent.setup()
    const { props, on } = propsOf({ row: row({ text: TEXT }) })
    function Moving() {
      const [editing, setEditing] = useState(true)
      return (
        <MemoDetail
          {...props}
          editing={editing}
          status={editing ? 'editing' : 'ready'}
          onEditDone={(text) => {
            props.onEditDone(text)
            setEditing(false)
          }}
          onCopy={(...text: [string?]) => {
            props.onCopy(...text)
            setEditing(false)
            const spare = document.createElement('textarea')
            document.body.append(spare)
            spare.focus()
            spare.remove()
          }}
        />
      )
    }
    render(<Moving />)
    await user.type(editor(), ' 더')
    await user.click(copyButton())
    expect(on.onCopy).toHaveBeenCalledTimes(1)
    expect(on.onCopy).toHaveBeenCalledWith(`${TEXT} 더`)
    expect(screen.queryByRole('textbox')).toBeNull()
    await user.tab()
    expect(on.onEditDone).not.toHaveBeenCalled()
  })

  it('AC-9417.8: 확인 표시 상태 줄의 둘째 문장은 우리 메모를 눌러 표시를 지운 뒤 눌러 주세요.이고 [메모 고치기] 글은 화면에 없다', () => {
    show({ row: holed(), ...holedProps() })
    expect(statusLine().textContent).toBe('!확인 표시가 남아 있어 복사할 수 없어요. 우리 메모를 눌러 표시를 지운 뒤 눌러 주세요.')
    expect(document.body.textContent).not.toContain('메모 고치기')
  })

  it('AC-9418.3: 앞 사람 복사함(copiedNext) 상태 줄은 copied와 같은 모양(초록·✓·role=status·굵은 첫 문장)이고 첫 문장 앞에 복사한 사람 이름이 붙는다', () => {
    show({ status: 'copiedNext', copiedName: '가상환자Z' })
    const line = statusLine()
    expect(line.tagName).toBe('P')
    expect(line.textContent).toBe('가상환자Z 메모를 복사했고 완료했어요. 비트 메모 칸에 붙여 넣으세요.')
    expect(line.className).toContain('text-positive')
    expect(line.getAttribute('role')).toBe('status')
    expect((line.firstElementChild as HTMLElement).innerHTML).toBe(markup('check', 14))
    expect(line.querySelector('b')!.textContent).toBe('가상환자Z 메모를 복사했고 완료했어요.')
    expect(screen.getByRole('status')).toBe(line)
  })
})
