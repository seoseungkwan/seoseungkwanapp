// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { errorInfo } from '@/lib/errors'
import type { FirstLearnBit, FirstLearnKind, FirstLearnShape } from '@/types/precheck'
import { FirstLearn, type FirstUseBand } from './FirstLearn'

// 처음 학습(claim-learn REQ-9305, 시안 ?s=first, notes '처음 학습' 글 그대로). 종류·예시 진료는 props로만 받는다. 글·코드는 지어낸 것이다

afterEach(cleanup)

const kind = (key: string, count: number, over: Partial<FirstLearnKind> = {}): FirstLearnKind => ({
  key,
  name: `가상 종류 ${key}`,
  count,
  done: false,
  example: { visitKey: `v-${key}`, chart: [`가상 차트 ${key} 1`, `가상 차트 ${key} 2`], rx: [{ code: 'LA358', name: '가상신경차단술', qty: 2 }, { code: 'B9001', name: '가상약', qty: null }], memo: `◈가상 메모 ${key}\n◈둘째 줄` },
  ...over,
})
const KINDS = [kind('a', 40, { done: true }), kind('b', 30), kind('c', 20), kind('d', 10)]

function open(over: Partial<Parameters<typeof FirstLearn>[0]> = {}) {
  const on = { onRight: vi.fn(), onFix: vi.fn(), onStop: vi.fn(), onLoadMonth: vi.fn(), onUse: vi.fn(), onRetry: vi.fn(), onStyleAll: vi.fn(), onStyleLine: vi.fn(), onStyleSkip: vi.fn() }
  const props = { total: 100, kinds: KINDS, confirmed: new Set<string>(), short: false, locked: false, used: null as FirstUseBand | null, ...on, ...over }
  const view = render(<FirstLearn {...props} />)
  return { on, props, view, user: userEvent.setup() }
}
const panel = () => screen.getByRole('region', { name: '처음 학습' })
const heading = () => within(panel()).getByRole('heading', { level: 3 }).textContent

describe('AC-9305.1 처음 학습: 종류 하나씩', () => {
  it("AC-9305.1: 제목·설명·[그만]이 있고, 덮은 비율은 확인한 종류의 진료 수 ÷ 불러온 진료 수(내림 정수 %)와 '({k} / {n} 종류)'다", () => {
    open()
    expect(within(panel()).getByRole('heading', { level: 2, name: '처음 학습' })).toBeTruthy()
    expect(within(panel()).getByText('자주 나온 진료부터 하나씩 봐요. 맞으면 [맞아요], 다르면 [고치기]로 고쳐 학습해요. 언제든 [그만]하고 나중에 이어서 할 수 있어요.')).toBeTruthy()
    expect(within(panel()).getByText('확인한 종류가 불러온 진료의 40%예요 (1 / 4 종류)')).toBeTruthy()
    expect(within(panel()).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('40')
    cleanup()
    open({ total: 101, confirmed: new Set(['b']) })
    expect(within(panel()).getByText('확인한 종류가 불러온 진료의 69%예요 (2 / 4 종류)')).toBeTruthy()
  })

  it("AC-9305.1: 확인 안 한 종류부터 '{종류 이름} · 진료 {n}건'과 예시 진료의 차트·처방·지금 메모, [맞아요]·[고치기]·[건너뛰기]가 있다", () => {
    open()
    expect(heading()).toBe('가상 종류 b · 진료 30건')
    const box = (name: string) => within(panel()).getByRole('group', { name })
    expect(box('차트').textContent).toBe('차트가상 차트 b 1가상 차트 b 2')
    expect(box('처방').textContent).toBe('처방LA358 가상신경차단술 2B9001 가상약')
    expect(box('지금 메모').textContent).toBe('지금 메모◈가상 메모 b◈둘째 줄')
    expect(within(panel()).getAllByRole('button').map((item) => item.textContent)).toEqual(['그만', '맞아요', '고치기', '건너뛰기'])
  })
})

describe('AC-9305.2 맞아요·고치기·건너뛰기', () => {
  it('AC-9305.2: [맞아요]는 그 종류를 알리고 다음 종류로 간다(확인한 종류는 위가 confirmed로 준다)', async () => {
    const { on, props, view, user } = open()
    await user.click(within(panel()).getByRole('button', { name: '맞아요' }))
    expect(on.onRight).toHaveBeenCalledWith(KINDS[1])
    view.rerender(<FirstLearn {...props} confirmed={new Set(['b'])} />)
    expect(heading()).toBe('가상 종류 c · 진료 20건')
  })

  it('AC-9305.2: [건너뛰기]는 알리지 않고 다음 종류로 간다. [고치기]는 그 종류를 알린다. [그만]은 닫는다', async () => {
    const { on, user } = open()
    await user.click(within(panel()).getByRole('button', { name: '건너뛰기' }))
    expect(on.onRight).not.toHaveBeenCalled()
    expect(heading()).toBe('가상 종류 c · 진료 20건')
    await user.click(within(panel()).getByRole('button', { name: '고치기' }))
    expect(on.onFix).toHaveBeenCalledWith(KINDS[2])
    await user.click(within(panel()).getByRole('button', { name: '그만' }))
    expect(on.onStop).toHaveBeenCalledTimes(1)
  })

  it("AC-9305.2: 종류를 다 보면 '불러온 진료의 종류를 다 봤어요.'다", async () => {
    const { user } = open({ kinds: KINDS.slice(0, 2) })
    await user.click(within(panel()).getByRole('button', { name: '건너뛰기' }))
    expect(within(panel()).getByText('불러온 진료의 종류를 다 봤어요.')).toBeTruthy()
    expect(within(panel()).queryByRole('button', { name: '맞아요' })).toBeNull()
  })
})

describe('AC-9305.4 한 달 불러오기', () => {
  it("AC-9305.4: 불러온 기간이 짧거나 진료가 없으면 '한 달 불러오기' 글과 [지난 30일 불러오기]가 있고 누르면 알린다", async () => {
    const { on, user } = open({ short: true })
    expect(within(panel()).getByText('처음 학습은 한 달쯤 불러온 진료로 하면 좋아요. 지금 불러온 기간이 짧아요.')).toBeTruthy()
    await user.click(within(panel()).getByRole('button', { name: '지난 30일 불러오기' }))
    expect(on.onLoadMonth).toHaveBeenCalledTimes(1)
    cleanup()
    open()
    expect(screen.queryByRole('button', { name: '지난 30일 불러오기' })).toBeNull()
  })

  it('AC-9305.4: 진료가 없으면 종류 카드 없이 한 달 불러오기만 있다', () => {
    open({ total: 0, kinds: [], short: true })
    expect(within(panel()).getByRole('button', { name: '지난 30일 불러오기' })).toBeTruthy()
    expect(within(panel()).queryByRole('button', { name: '맞아요' })).toBeNull()
  })
})

describe('AC-9305 처음 학습 울타리', () => {
  it('AC-9305.1: 네트워크·저장소·console·supabase를 쓰지 않는다(확인한 종류 저장은 위가 한다)', () => {
    const text = readFileSync(join(process.cwd(), 'src/components/claim/rows/FirstLearn.tsx'), 'utf-8')
    expect(text).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|console|supabase)\b/)
  })
})

// ── first-learn-bit(시안 ?s=shapes·same·none·after·cut, requirements.md 따옴표 글 그대로): '비트에 실제 쓴 메모' 상자와 [이걸로] 결과 띠. 메모 글은 지어낸 것이다 ──────────

const FOLLOWS = Node.DOCUMENT_POSITION_FOLLOWING
const shape = (visitKey: string, text: string, count: number, over: Partial<FirstLearnShape> = {}): FirstLearnShape => ({ visitKey, text, count, here: false, same: false, ...over })
const SHAPES = [shape('v-b', '◈가상 비트 메모 가\n\n  \n◈가상 비트 둘째 줄', 21, { here: true }), shape('v-b2', '◈가상 비트 메모 나', 9), shape('v-b3', '◈가상 비트 메모 다 / 셋째', 4)]
/** 둘째 종류(b, 지금 보이는 종류)에 비트 메모 모양을 싣는다 */
const withBit = (bit: FirstLearnBit) => [kind('a', 40, { done: true }), kind('b', 30, { bit }), kind('c', 20)]
const HELP = '이 종류 진료에서 많이 쓴 차례예요. 맞는 메모가 있으면 [이걸로]를 눌러 바로 학습해요.'
const LEARNED = '학습했어요. 처음 3번은 ‘확인 필요’로 보여 드려요.'
const VALUE_ONLY = (n: number) => `이 환자 값(좌우·부위·레벨·약)만 고친 줄 ${n}개는 학습하지 않았어요.`
const PERSONAL = (n: number) => `전화번호·주민번호 같은 글이 있는 줄 ${n}개는 학습하지 않았어요.`
const bitBox = () => within(panel()).getByRole('group', { name: '비트에 실제 쓴 메모' })
const useButtons = () => within(bitBox()).getAllByRole('button', { name: '이걸로' }) as HTMLButtonElement[]
const classes = (element: Element) => (element.getAttribute('class') ?? '').split(/\s+/)
/** 2판(AC-9922.7) 띠 덧붙임이 없는 값 */
const NOTE = { off: [], reverted: [], styles: [] }

describe('AC-9922.1~AC-9922.4 비트에 실제 쓴 메모 상자', () => {
  it('AC-9922.1: 모양이 있으면 지금 메모 상자 아래·버튼 줄 위에 제목·도움 글과 모양마다 한 줄(메모 글은 줄마다 한 줄, 빈 줄 뺌 · {n}건 · [이걸로])이 차례대로 있다', () => {
    open({ kinds: withBit({ shapes: SHAPES, other: 0, none: 0, ours: 0 }) })
    const box = bitBox()
    expect(within(box).getByText('비트에 실제 쓴 메모')).toBeTruthy()
    expect(within(box).getByText(HELP)).toBeTruthy()
    const rows = within(box).getAllByRole('listitem')
    expect(rows.map((item) => item.textContent)).toEqual(['위 진료의 메모◈가상 비트 메모 가◈가상 비트 둘째 줄21건이걸로', '◈가상 비트 메모 나9건이걸로', '◈가상 비트 메모 다 / 셋째4건이걸로'])
    expect(within(rows[0]).getByText('◈가상 비트 메모 가')).toBeTruthy()
    expect(within(rows[0]).getByText('◈가상 비트 둘째 줄')).toBeTruthy()
    expect(within(rows[0]).getByText('21건')).toBeTruthy()
    const memo = within(panel()).getByRole('group', { name: '지금 메모' })
    expect(memo.contains(box)).toBe(false)
    expect(memo.compareDocumentPosition(box) & FOLLOWS).toBeTruthy()
    expect(box.compareDocumentPosition(within(panel()).getByRole('button', { name: '맞아요' })) & FOLLOWS).toBeTruthy()
    expect(within(panel()).getAllByRole('button').map((item) => item.textContent)).toEqual(['그만', '이걸로', '이걸로', '이걸로', '맞아요', '고치기', '건너뛰기'])
  })

  it("AC-9922.2: here면 '위 진료의 메모'(파랑), same이면 '지금 메모와 같아요'(초록) 꼬리표가 메모 글 위에 있고, 둘 다면 그 차례로 둘이다", () => {
    open({ kinds: withBit({ shapes: [shape('v1', '◈가상 하나', 5, { here: true, same: true }), shape('v2', '◈가상 둘', 4, { same: true }), shape('v3', '◈가상 셋', 3)], other: 0, none: 0, ours: 0 }) })
    const [both, same, plain] = within(bitBox()).getAllByRole('listitem')
    const here = within(both).getByText('위 진료의 메모')
    const sameTag = within(both).getByText('지금 메모와 같아요')
    expect(here.compareDocumentPosition(sameTag) & FOLLOWS).toBeTruthy()
    expect(sameTag.compareDocumentPosition(within(both).getByText('◈가상 하나')) & FOLLOWS).toBeTruthy()
    expect(classes(here)).toEqual(expect.arrayContaining(['bg-accent-soft', 'text-accent-strong']))
    expect(classes(sameTag)).toEqual(expect.arrayContaining(['bg-positive-soft', 'text-positive']))
    expect(within(same).queryByText('위 진료의 메모')).toBeNull()
    expect(within(same).getByText('지금 메모와 같아요').compareDocumentPosition(within(same).getByText('◈가상 둘')) & FOLLOWS).toBeTruthy()
    expect(within(plain).queryByText('위 진료의 메모')).toBeNull()
    expect(within(plain).queryByText('지금 메모와 같아요')).toBeNull()
  })

  it("AC-9922.3: 상자 아래 줄은 0이 아닌 것만 '그 밖 모양 {n}건' · '비트 메모 없음 {n}건' · '이 앱이 넣은 메모 {n}건' 차례로 ' · '로 잇고, 모두 0이면 없다", () => {
    open({ kinds: withBit({ shapes: SHAPES, other: 2, none: 1, ours: 3 }) })
    const foot = within(bitBox()).getByText('그 밖 모양 2건 · 비트 메모 없음 1건 · 이 앱이 넣은 메모 3건')
    const rows = within(bitBox()).getAllByRole('listitem')
    expect(rows.at(-1)!.compareDocumentPosition(foot) & FOLLOWS).toBeTruthy()
    expect(classes(rows.at(-1)!)).toContain('border-b')
    cleanup()
    open({ kinds: withBit({ shapes: SHAPES, other: 2, none: 0, ours: 3 }) })
    expect(within(bitBox()).getByText('그 밖 모양 2건 · 이 앱이 넣은 메모 3건')).toBeTruthy()
    cleanup()
    open({ kinds: withBit({ shapes: SHAPES, other: 0, none: 4, ours: 0 }) })
    expect(within(bitBox()).getByText('비트 메모 없음 4건')).toBeTruthy()
    cleanup()
    open({ kinds: withBit({ shapes: SHAPES, other: 0, none: 0, ours: 0 }) })
    expect(within(bitBox()).queryByText(/그 밖 모양|비트 메모 없음|이 앱이 넣은 메모/)).toBeNull()
    expect(classes(within(bitBox()).getAllByRole('listitem').at(-1)!)).not.toContain('border-b')
  })

  it("AC-9922.4: 모양이 없는 종류면 상자에는 제목과 '이 종류는 비트에서 읽은 메모가 없어요.'만 있고 [맞아요][고치기][건너뛰기]는 그대로다. bit이 없으면(옛 Worker) 상자가 없다", () => {
    open({ kinds: withBit({ shapes: [], other: 0, none: 5, ours: 2 }) })
    expect(bitBox().textContent).toBe('비트에 실제 쓴 메모이 종류는 비트에서 읽은 메모가 없어요.')
    expect(within(panel()).getAllByRole('button').map((item) => item.textContent)).toEqual(['그만', '맞아요', '고치기', '건너뛰기'])
    cleanup()
    open()
    expect(within(panel()).queryByRole('group', { name: '비트에 실제 쓴 메모' })).toBeNull()
    expect(within(panel()).queryByText(HELP)).toBeNull()
  })
})

describe('AC-9922.5 [이걸로]', () => {
  it('AC-9922.5: [이걸로]를 누르면 그 종류와 그 모양을 알리고, 학습 저장 중(busy)에는 모든 [이걸로]가 눌리지 않는다', async () => {
    const kinds = withBit({ shapes: SHAPES, other: 0, none: 0, ours: 0 })
    const { on, props, view, user } = open({ kinds })
    await user.click(useButtons()[1])
    expect(on.onUse).toHaveBeenCalledWith(kinds[1], SHAPES[1])
    expect(on.onRight).not.toHaveBeenCalled()
    view.rerender(<FirstLearn {...props} used={{ phase: 'saving', personal: 0, valueOnly: 0, ...NOTE }} />)
    expect(useButtons().map((button) => button.disabled)).toEqual([true, true, true])
    await user.click(useButtons()[0])
    expect(on.onUse).toHaveBeenCalledTimes(1)
    view.rerender(<FirstLearn {...props} used={{ phase: 'learned', personal: 0, valueOnly: 0, ...NOTE }} />)
    expect(useButtons().map((button) => button.disabled)).toEqual([false, false, false])
  })
})

describe('AC-9922.6 [이걸로] 결과 띠', () => {
  const kinds = withBit({ shapes: SHAPES, other: 0, none: 0, ours: 0 })

  it("AC-9922.6: 학습함이면 진행 막대 아래·종류 칸 위에 초록 '학습했어요. 처음 3번은 ‘확인 필요’로 보여 드려요.'가 있다", () => {
    open({ kinds, used: { phase: 'learned', personal: 0, valueOnly: 0, ...NOTE } })
    const line = within(panel()).getByText(LEARNED)
    expect(within(panel()).getByRole('progressbar').compareDocumentPosition(line) & FOLLOWS).toBeTruthy()
    expect(line.compareDocumentPosition(within(panel()).getByRole('heading', { level: 3 })) & FOLLOWS).toBeTruthy()
    expect(classes(line)).toEqual(expect.arrayContaining(['bg-positive-soft', 'text-positive']))
    expect(within(panel()).queryByText(/학습하지 않았어요/)).toBeNull()
    expect(within(panel()).queryByRole('button', { name: '다시 저장' })).toBeNull()
  })

  it('AC-9922.6: 값만 고친 줄·개인정보 줄이 0보다 많으면 그 줄 글이 있다. 학습함이 아니면(덧붙임만) 초록 글은 없다', () => {
    open({ kinds, used: { phase: 'learned', personal: 1, valueOnly: 2, ...NOTE } })
    expect(within(panel()).getByText(LEARNED)).toBeTruthy()
    expect(classes(within(panel()).getByText(VALUE_ONLY(2)))).toContain('bg-canvas')
    expect(classes(within(panel()).getByText(PERSONAL(1)))).toContain('bg-warning-soft')
    cleanup()
    open({ kinds, used: { phase: 'note', personal: 3, valueOnly: 0, ...NOTE } })
    expect(within(panel()).getByText(PERSONAL(3))).toBeTruthy()
    expect(within(panel()).queryByText(LEARNED)).toBeNull()
    expect(within(panel()).queryByText(/만 고친 줄/)).toBeNull()
  })

  it('AC-9922.6: 저장 못 함이면 그 오류 번호의 오류 카드(지금 글 그대로)와 [다시 저장]이 있고, 누르면 알린다', async () => {
    const { on, user } = open({ kinds, used: { phase: 'failed', code: 'E-LEARN-SAVE', personal: 1, valueOnly: 0, ...NOTE } })
    const card = within(panel()).getByRole('alert')
    const info = errorInfo('E-LEARN-SAVE')
    expect(card.textContent).toBe(`${info.what}${info.fix}오류 번호 E-LEARN-SAVE`)
    expect(within(panel()).getByText(PERSONAL(1)).compareDocumentPosition(card) & FOLLOWS).toBeTruthy()
    expect(within(panel()).getByRole('progressbar').compareDocumentPosition(card) & FOLLOWS).toBeTruthy()
    expect(within(panel()).queryByText(LEARNED)).toBeNull()
    await user.click(within(panel()).getByRole('button', { name: '다시 저장' }))
    expect(on.onRetry).toHaveBeenCalledTimes(1)
    cleanup()
    open({ kinds, used: { phase: 'failed', code: 'E-LEARN-PERSONAL', personal: 0, valueOnly: 0, ...NOTE } })
    const personal = errorInfo('E-LEARN-PERSONAL')
    expect(within(panel()).getByRole('alert').textContent).toBe(`${personal.what}${personal.fix}오류 번호 E-LEARN-PERSONAL`)
  })

  it('AC-9922.6: 띠가 없거나(null) 저장 중이면 결과 글이 없고, 종류를 다 봤어도 띠는 남는다', () => {
    open({ kinds })
    expect(within(panel()).queryByText(LEARNED)).toBeNull()
    expect(within(panel()).queryByRole('alert')).toBeNull()
    cleanup()
    open({ kinds, used: { phase: 'saving', personal: 1, valueOnly: 1, ...NOTE } })
    expect(within(panel()).queryByText(LEARNED)).toBeNull()
    expect(within(panel()).queryByText(/학습하지 않았어요/)).toBeNull()
    expect(within(panel()).queryByRole('button', { name: '다시 저장' })).toBeNull()
    cleanup()
    open({ kinds: [kind('a', 40, { done: true })], used: { phase: 'learned', personal: 0, valueOnly: 0, ...NOTE } })
    expect(within(panel()).getByText('불러온 진료의 종류를 다 봤어요.')).toBeTruthy()
    expect(within(panel()).getByText(LEARNED)).toBeTruthy()
  })
})

// ── first-learn-bit 2판(TASK-3, 시안 ?s=cut 2판): 끈 학습 알림·모양 고침 물음(메모 칸 학습 띠와 같은 글)·입력 중 막기 ──────────

const SIDE = { field: 'sideStyle' as const, label: '좌우 표기', from: 'Lt', to: '좌측', patch: {} }
const LEVEL = { field: 'levelTight' as const, label: '레벨 글자 띄어쓰기', from: 'L 4,5,6', to: 'L4,5,6', patch: { TPL: { levelTight: true } } }
const SIDE_Q = '이 고침은 모든 메모의 좌우 표기예요. 모든 메모에서 ‘Lt’을 ‘좌측’으로 바꿀까요?'
const LEVEL_Q = '이 고침은 모든 메모의 레벨 글자 띄어쓰기예요. 모든 메모에서 ‘L 4,5,6’을 ‘L4,5,6’로 바꿀까요?'
const OFF = (name: string) => `‘${name}’ 학습은 두 번 잇달아 고쳐져서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.`
const REVERTED = (name: string) => `‘${name}’ 학습은 원래 글로 되돌려 고쳐서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.`
const SAVE_ERROR = `${errorInfo('E-LEARN-SAVE').what}${errorInfo('E-LEARN-SAVE').fix}오류 번호 E-LEARN-SAVE`
/** 메모 칸 LEARN_BLUE와 같은 class 글(design.md 2판) */
const BLUE = 'flex flex-wrap items-center gap-2 rounded-control bg-accent-soft px-3 py-1.5 text-small text-ink'.split(' ')

describe('AC-9922.6·AC-9922.7 2판 결과 띠', () => {
  const kinds = withBit({ shapes: SHAPES, other: 0, none: 0, ours: 0 })

  it('AC-9922.6·AC-9922.7: 띠 차례는 학습함 → 값만 고친 줄 → 개인정보 줄 → 잇달아 고침으로 끈 학습 → 되돌림으로 끈 학습 → 물음(아직·저장 못 함만, 저장 못 함은 아래 E-LEARN-SAVE 오류 카드)이다', () => {
    const styles = [
      { change: SIDE, state: 'ask' as const },
      { change: SIDE, state: 'all' as const },
      { change: LEVEL, state: 'failed' as const },
      { change: LEVEL, state: 'skip' as const },
      { change: SIDE, state: 'line' as const },
    ]
    open({ kinds, used: { phase: 'learned', personal: 1, valueOnly: 2, off: ['가상 학습 가'], reverted: ['가상 학습 나'], styles } })
    const band = within(panel()).getByText(LEARNED).parentElement!
    expect([...band.children].map((element) => element.textContent)).toEqual([
      LEARNED,
      VALUE_ONLY(2),
      PERSONAL(1),
      OFF('가상 학습 가'),
      REVERTED('가상 학습 나'),
      `${SIDE_Q}모든 메모에이 학습만`,
      `${LEVEL_Q}모든 메모에이번만${SAVE_ERROR}`,
    ])
    expect(classes(within(panel()).getByText(OFF('가상 학습 가')))).toEqual(expect.arrayContaining(['bg-warning-soft', 'text-warning']))
    expect(classes(within(panel()).getByText(REVERTED('가상 학습 나')))).toEqual(expect.arrayContaining(['bg-warning-soft', 'text-warning']))
    expect(classes(within(panel()).getByText(SIDE_Q).parentElement!)).toEqual(expect.arrayContaining(BLUE))
    expect(within(panel()).getAllByRole('alert')).toHaveLength(1)
  })

  it('AC-9922.6·AC-9922.7: 저장 못 함이면 끈 학습 알림·물음 다음 맨 아래에 오류 카드와 [다시 저장]이다', () => {
    open({ kinds, used: { phase: 'failed', code: 'E-LEARN-SAVE', personal: 0, valueOnly: 0, off: ['가상 학습 가'], reverted: [], styles: [{ change: SIDE, state: 'ask' }] } })
    const band = within(panel()).getByText(OFF('가상 학습 가')).parentElement!
    expect([...band.children].map((element) => element.textContent)).toEqual([OFF('가상 학습 가'), `${SIDE_Q}모든 메모에이 학습만`, `${SAVE_ERROR}다시 저장`])
    expect(within(panel()).queryByText(LEARNED)).toBeNull()
  })

  it('AC-9922.7: 물음 단추는 [모든 메모에](primarySmall) + [이 학습만](레벨 글자 띄어쓰기면 [이번만], secondarySmall)이고, 누르면 그 물음 차례 번호를 알린다', async () => {
    const styles = [{ change: SIDE, state: 'all' as const }, { change: SIDE, state: 'ask' as const }, { change: LEVEL, state: 'ask' as const }]
    const { on, user } = open({ kinds, used: { phase: 'note', personal: 0, valueOnly: 0, off: [], reverted: [], styles } })
    const all = within(panel()).getAllByRole('button', { name: '모든 메모에' })
    expect(all).toHaveLength(2)
    expect(all[0].className).toBe(ds.button.primarySmall)
    const line = within(panel()).getByRole('button', { name: '이 학습만' })
    const skip = within(panel()).getByRole('button', { name: '이번만' })
    expect(line.className).toBe(ds.button.secondarySmall)
    expect(skip.className).toBe(ds.button.secondarySmall)
    expect(within(within(panel()).getByText(LEVEL_Q).parentElement!).queryByRole('button', { name: '이 학습만' })).toBeNull()
    await user.click(all[0])
    await user.click(all[1])
    await user.click(line)
    await user.click(skip)
    expect(on.onStyleAll.mock.calls).toEqual([[1], [2]])
    expect(on.onStyleLine.mock.calls).toEqual([[1]])
    expect(on.onStyleSkip.mock.calls).toEqual([[2]])
    expect(on.onRetry).not.toHaveBeenCalled()
  })

  it('AC-9922.7: 덧붙임만(학습함이 아님)이어도 끈 학습 알림이나 물음이 있으면 띠가 보이고, 모두 없거나 물음이 다 끝났으면 띠가 없다', () => {
    open({ kinds, used: { phase: 'note', personal: 0, valueOnly: 0, off: ['가상 학습 가'], reverted: [], styles: [] } })
    expect(within(panel()).getByText(OFF('가상 학습 가'))).toBeTruthy()
    cleanup()
    open({ kinds, used: { phase: 'note', personal: 0, valueOnly: 0, off: [], reverted: ['가상 학습 나'], styles: [] } })
    expect(within(panel()).getByText(REVERTED('가상 학습 나'))).toBeTruthy()
    cleanup()
    open({ kinds, used: { phase: 'note', personal: 0, valueOnly: 0, off: [], reverted: [], styles: [{ change: LEVEL, state: 'failed' }] } })
    expect(within(panel()).getByText(LEVEL_Q)).toBeTruthy()
    expect(within(panel()).getByRole('alert').textContent).toBe(SAVE_ERROR)
    cleanup()
    open({ kinds, used: { phase: 'note', personal: 0, valueOnly: 0, off: [], reverted: [], styles: [{ change: SIDE, state: 'all' }, { change: LEVEL, state: 'skip' }] } })
    expect(within(panel()).queryByText(/바꿀까요|껐어요|학습했어요|학습하지 않았어요/)).toBeNull()
    expect(within(panel()).queryByRole('button', { name: '모든 메모에' })).toBeNull()
  })
})

describe('AC-9923.5 입력 중 막기', () => {
  it('AC-9923.5: 비트에 입력하는 중(locked)이면 [이걸로]가 모두 눌리지 않고 알리지 않는다. [맞아요]·[고치기]·[건너뛰기]는 그대로다', async () => {
    const kinds = withBit({ shapes: SHAPES, other: 0, none: 0, ours: 0 })
    const { on, props, view, user } = open({ kinds, locked: true })
    expect(useButtons().map((button) => button.disabled)).toEqual([true, true, true])
    await user.click(useButtons()[0])
    expect(on.onUse).not.toHaveBeenCalled()
    expect((within(panel()).getByRole('button', { name: '맞아요' }) as HTMLButtonElement).disabled).toBe(false)
    view.rerender(<FirstLearn {...props} locked={false} />)
    expect(useButtons().map((button) => button.disabled)).toEqual([false, false, false])
  })
})

describe('first-learn-bit 울타리', () => {
  it('AC-9922.1·AC-9922.6: 새 상자·띠도 환자 줄 구역 안이다 — memo 폴더를 가져오지 않는다(모양 class는 이 파일에 둔다)', () => {
    const text = readFileSync(join(process.cwd(), 'src/components/claim/rows/FirstLearn.tsx'), 'utf-8')
    expect(text).not.toMatch(/from ['"](\.\.\/memo|@\/components\/claim\/memo)/)
    expect(text).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|console|supabase)\b/)
  })
})
