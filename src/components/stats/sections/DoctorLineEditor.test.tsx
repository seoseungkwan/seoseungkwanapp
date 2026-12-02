// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RxLine } from '@/components/stats/view'
import { addDoctorLine, DoctorLineStoreError, readDoctorLines, removeDoctorLine } from '@/lib/storage/doctorLines'
import type { NewDoctorLine, SavedDoctorLine } from '@/types/db'
import type { ErrorCode } from '@/types/errors'
import { DoctorLineEditor } from './DoctorLineEditor'
import { useDoctorLines, type DoctorLineStore } from './useDoctorLines'

// 줄 만들기 상자와 만든 줄 훅 (spec room-rx AC-9905.10, 저장은 REQ-9904 doctorLines.ts — 여기서는 가짜). 처방 코드·이름은 모두 지어낸 값이다

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))
vi.mock('@/lib/storage/doctorLines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/doctorLines')>()),
  readDoctorLines: vi.fn(),
  addDoctorLine: vi.fn(),
  removeDoctorLine: vi.fn(),
}))

afterEach(cleanup)

const EMPTY = '아직 없어요. 위에서 코드를 찾아 더해 주세요.'
const CATALOG: RxLine[] = [
  { code: 'INJA', name: '주사약 A' },
  { code: 'INJB', name: '주사약 B' },
  { code: 'MT20', name: '도수치료 20분' },
  { code: 'MT30', name: '도수치료 30분' },
  { code: 'IVF1', name: '수액 A' },
]
const lineId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const saved = (n: number, kind: 'fresh' | 'dose', name: string, codes: string[]): SavedDoctorLine => ({ id: lineId(n), kind, name, codes })
const many = (count: number, kind: 'fresh' | 'dose' = 'fresh') => Array.from({ length: count }, (_, i) => saved(100 + i, kind, `줄${i + 1}`, [`L${i + 1}`]))

type Props = Parameters<typeof DoctorLineEditor>[0]
function drawEditor(over: Partial<Props> = {}) {
  const props: Props = {
    kind: 'fresh',
    lines: [],
    catalog: CATALOG,
    ready: true,
    error: null,
    onAdd: vi.fn(async () => true),
    onRemove: vi.fn(),
    onReread: vi.fn(),
    ...over,
  }
  render(<DoctorLineEditor {...props} />)
  return props
}

const findBox = () => screen.getByRole('textbox', { name: '코드 찾기' }) as HTMLInputElement
const type = (text: string) => fireEvent.change(findBox(), { target: { value: text } })
const hits = () => screen.queryAllByRole('button', { name: /^\+ / }).map((button) => button.textContent)
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const pick = (query: string, label: string) => {
  type(query)
  press(label)
}
const button = (name: string) => screen.queryByRole('button', { name })

describe('AC-9905.10: 줄 만들기 — 코드 찾기', () => {
  it('AC-9905.10: 쳐 넣은 글이 코드(대소문자 무시)나 이름에 든 처방을 `+ {코드} {이름}` 글자 단추로 보인다', () => {
    drawEditor()
    expect(screen.getByText('줄 만들기')).toBeTruthy()
    expect(findBox().placeholder).toBe('코드나 이름')
    expect(hits()).toEqual([])
    type('inj')
    expect(hits()).toEqual(['+ INJA 주사약 A', '+ INJB 주사약 B'])
    type('도수')
    expect(hits()).toEqual(['+ MT20 도수치료 20분', '+ MT30 도수치료 30분'])
    type('   ')
    expect(hits()).toEqual([])
  })

  it('AC-9905.10: 찾은 처방은 최대 6개다', () => {
    drawEditor({ catalog: Array.from({ length: 8 }, (_, i) => ({ code: `X${i + 1}`, name: `가짜 ${i + 1}` })) })
    type('x')
    expect(hits()).toHaveLength(6)
  })

  it('AC-9905.10: 누르면 고른 코드에 더하고 찾기 글을 비우며, 고른 코드는 찾기에 다시 나오지 않는다', () => {
    drawEditor()
    expect(screen.queryByText('고른 코드')).toBeNull()
    pick('inj', '+ INJA 주사약 A')
    expect(findBox().value).toBe('')
    expect(screen.getByText('고른 코드')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'INJA 빼기' }).textContent).toBe('INJA ×')
    type('inj')
    expect(hits()).toEqual(['+ INJB 주사약 B'])
    press('INJA 빼기')
    expect(screen.queryByText('고른 코드')).toBeNull()
  })
})

describe('AC-9905.10: 줄 만들기 — 더하기', () => {
  it('AC-9905.10: 하나면 [줄로 더하기](이름 = 코드)이고 저장되면 고른 것을 비운다', async () => {
    const props = drawEditor({ kind: 'dose' })
    pick('mt2', '+ MT20 도수치료 20분')
    expect(button('한 줄로 묶어 더하기')).toBeNull()
    expect(button('하나씩 더하기')).toBeNull()
    expect(screen.queryByRole('textbox', { name: '묶은 줄 이름' })).toBeNull()
    press('줄로 더하기')
    expect(props.onAdd).toHaveBeenCalledWith([{ kind: 'dose', name: 'MT20', codes: ['MT20'] }])
    await waitFor(() => expect(button('MT20 빼기')).toBeNull())
  })

  it('AC-9905.10: 둘 이상이면 묶은 줄 이름 칸 + [한 줄로 묶어 더하기](이름이 비면 코드를 ·로 이음) + [하나씩 더하기]', async () => {
    const props = drawEditor()
    pick('inj', '+ INJA 주사약 A')
    pick('inj', '+ INJB 주사약 B')
    const name = screen.getByRole('textbox', { name: '묶은 줄 이름' }) as HTMLInputElement
    expect(name.placeholder).toBe('예: 주사')
    expect(button('줄로 더하기')).toBeNull()
    press('한 줄로 묶어 더하기')
    expect(props.onAdd).toHaveBeenLastCalledWith([{ kind: 'fresh', name: 'INJA·INJB', codes: ['INJA', 'INJB'] }])
    await waitFor(() => expect(button('INJA 빼기')).toBeNull())

    pick('inj', '+ INJA 주사약 A')
    pick('inj', '+ INJB 주사약 B')
    fireEvent.change(screen.getByRole('textbox', { name: '묶은 줄 이름' }), { target: { value: ' 주사 ' } })
    press('한 줄로 묶어 더하기')
    expect(props.onAdd).toHaveBeenLastCalledWith([{ kind: 'fresh', name: '주사', codes: ['INJA', 'INJB'] }])
    await waitFor(() => expect(button('INJA 빼기')).toBeNull())

    pick('inj', '+ INJA 주사약 A')
    pick('inj', '+ INJB 주사약 B')
    press('하나씩 더하기')
    expect(props.onAdd).toHaveBeenLastCalledWith([
      { kind: 'fresh', name: 'INJA', codes: ['INJA'] },
      { kind: 'fresh', name: 'INJB', codes: ['INJB'] },
    ])
  })

  it('AC-9905.10: 저장하지 못하면 고른 코드를 그대로 둔다(다시 누를 수 있다)', async () => {
    const props = drawEditor({ onAdd: vi.fn(async () => false) })
    pick('inj', '+ INJA 주사약 A')
    press('줄로 더하기')
    await act(async () => undefined)
    expect(props.onAdd).toHaveBeenCalledTimes(1)
    expect(button('INJA 빼기')).not.toBeNull()
  })

  it('AC-9905.10: 묶은 줄 이름은 40자까지다(코드를 이은 이름도 40자에서 자른다)', () => {
    const codes = Array.from({ length: 9 }, (_, i) => ({ code: `CODE${i + 1}`, name: `가짜 ${i + 1}` }))
    const props = drawEditor({ catalog: codes })
    for (const item of codes) pick(item.code.toLowerCase(), `+ ${item.code} ${item.name}`)
    expect((screen.getByRole('textbox', { name: '묶은 줄 이름' }) as HTMLInputElement).maxLength).toBe(40)
    press('한 줄로 묶어 더하기')
    const [[lines]] = vi.mocked(props.onAdd).mock.calls as [[NewDoctorLine[]]]
    expect([...lines[0]!.name]).toHaveLength(40)
    expect(lines[0]!.name.startsWith('CODE1·CODE2·')).toBe(true)
    expect(lines[0]!.codes).toHaveLength(9)
  })
})

describe('AC-9905.10: 줄 만들기 — 지금 줄', () => {
  it('AC-9905.10: 줄마다 이름(묶은 줄은 옅은 코드 목록)과 [빼기](aria-label `{줄} 빼기`)이고 누르면 그 줄을 지운다', () => {
    const lines = [saved(1, 'fresh', '주사', ['INJA', 'INJB']), saved(2, 'fresh', 'MT20', ['MT20'])]
    const props = drawEditor({ lines })
    const row = screen.getByText('지금 줄').parentElement!
    expect(within(row).getByText('INJA·INJB')).toBeTruthy()
    expect(within(row).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([
      ['빼기', '주사 빼기'],
      ['빼기', 'MT20 빼기'],
    ])
    // 코드 하나인 줄은 코드 목록을 따로 적지 않는다
    expect(row.querySelectorAll('[data-codes]')).toHaveLength(1)
    press('MT20 빼기')
    expect(props.onRemove).toHaveBeenCalledWith(lines[1])
    expect(screen.queryByText(EMPTY)).toBeNull()
  })

  it('AC-9905.10: 줄이 없으면 안내 글이고, 읽기 전에는 안내 글이 없다', () => {
    drawEditor()
    expect(screen.getByText(EMPTY)).toBeTruthy()
    cleanup()
    drawEditor({ ready: false })
    expect(screen.queryByText(EMPTY)).toBeNull()
  })
})

describe('AC-9905.10: 줄 만들기 — 한도', () => {
  it('AC-9905.10: 종류마다 줄 20개 — 20개면 더하기 단추가 없고, 19개면 묶어 더하기만 있다', () => {
    drawEditor({ lines: many(20) })
    pick('inj', '+ INJA 주사약 A')
    expect(button('줄로 더하기')).toBeNull()
    cleanup()
    drawEditor({ lines: many(19) })
    pick('inj', '+ INJA 주사약 A')
    pick('inj', '+ INJB 주사약 B')
    expect(button('한 줄로 묶어 더하기')).not.toBeNull()
    expect(button('하나씩 더하기')).toBeNull()
  })

  it('AC-9905.10: 줄마다 코드 30개 — 31개를 고르면 묶어 더하기 단추가 없다', () => {
    const catalog = Array.from({ length: 31 }, (_, i) => ({ code: `C${String(i + 1).padStart(2, '0')}`, name: `가짜 ${i + 1}` }))
    drawEditor({ catalog })
    for (const item of catalog.slice(0, 30)) pick(item.code, `+ ${item.code} ${item.name}`)
    expect(button('한 줄로 묶어 더하기')).not.toBeNull()
    expect(button('하나씩 더하기')).toBeNull()
    pick('C31', '+ C31 가짜 31')
    expect(button('한 줄로 묶어 더하기')).toBeNull()
  })
})

describe('AC-9905.10: 줄 만들기 — 실패 한 줄', () => {
  it('AC-9905.10: 저장 실패는 상자 아래 오류 문구 한 줄(무엇이 · 어떻게 고치나 · 번호)이다', () => {
    drawEditor({ error: 'E-STATS-LINE-SAVE-FAILED' })
    expect(screen.getByRole('alert').textContent).toBe(
      '만든 줄을 저장하지 못했어요 · 다시 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요. · 오류 번호 E-STATS-LINE-SAVE-FAILED',
    )
    expect(button('다시 읽기')).toBeNull()
  })

  it('AC-9905.10: 읽기 실패는 한 줄 + [다시 읽기]이다', () => {
    const props = drawEditor({ error: 'E-STATS-LINE-READ-FAILED', ready: false })
    expect(screen.getByRole('alert').textContent).toBe(
      '만든 줄을 읽지 못했어요 · [다시 읽기]를 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요. · 오류 번호 E-STATS-LINE-READ-FAILED',
    )
    press('다시 읽기')
    expect(props.onReread).toHaveBeenCalledTimes(1)
  })
})

// ── 만든 줄 훅: 읽기·더하기·빼기는 바로 저장하고 다시 읽는다. 저장 함수 셋은 통계 화면처럼 lib/storage/doctorLines(가짜)를 넘긴다 ──
const STORE: DoctorLineStore = { read: () => readDoctorLines(), add: (line) => addDoctorLine(line), remove: (id) => removeDoctorLine(id) }
describe('AC-9905.10: useDoctorLines — 바로 저장하고 다시 센다', () => {
  const FRESH = saved(1, 'fresh', '주사', ['INJA', 'INJB'])
  const DOSE = saved(2, 'dose', 'INJA', ['INJA'])
  const FRESH2 = saved(3, 'fresh', 'MT20', ['MT20'])

  beforeEach(() => {
    for (const fn of [readDoctorLines, addDoctorLine, removeDoctorLine]) vi.mocked(fn).mockReset()
    vi.mocked(readDoctorLines).mockResolvedValue([FRESH, DOSE, FRESH2])
    vi.mocked(addDoctorLine).mockResolvedValue(undefined)
    vi.mocked(removeDoctorLine).mockResolvedValue(undefined)
  })

  it('AC-9905.10: 처음에 한 번 읽어 종류별로 나누고, 묻기에 실을 줄은 이름·코드만이다', async () => {
    const { result } = renderHook(() => useDoctorLines(STORE))
    expect(result.current.state).toBe('reading')
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(readDoctorLines).toHaveBeenCalledTimes(1)
    expect(result.current.fresh).toEqual([FRESH, FRESH2])
    expect(result.current.dose).toEqual([DOSE])
    expect(result.current.asked).toEqual({
      fresh: [
        { name: '주사', codes: ['INJA', 'INJB'] },
        { name: 'MT20', codes: ['MT20'] },
      ],
      dose: [{ name: 'INJA', codes: ['INJA'] }],
    })
    expect(result.current.error).toBeNull()
  })

  it('AC-9905.10: 더하기는 줄마다 차례로 저장한 뒤 다시 읽고 true다. 줄이 같으면 묻기 줄은 같은 값이다', async () => {
    const { result } = renderHook(() => useDoctorLines(STORE))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    const asked = result.current.asked
    const lines: NewDoctorLine[] = [
      { kind: 'dose', name: 'IVF1', codes: ['IVF1'] },
      { kind: 'dose', name: 'IVF2', codes: ['IVF2'] },
    ]
    let ok: boolean | undefined
    await act(async () => {
      ok = await result.current.add(lines)
    })
    expect(ok).toBe(true)
    expect(vi.mocked(addDoctorLine).mock.calls.map(([line]) => line)).toEqual(lines)
    expect(readDoctorLines).toHaveBeenCalledTimes(2)
    expect(vi.mocked(readDoctorLines).mock.invocationCallOrder[1]).toBeGreaterThan(vi.mocked(addDoctorLine).mock.invocationCallOrder[1]!)
    expect(result.current.asked).toBe(asked)
    vi.mocked(readDoctorLines).mockResolvedValue([FRESH, DOSE, FRESH2, saved(4, 'dose', 'IVF1', ['IVF1'])])
    await act(async () => {
      await result.current.add([{ kind: 'dose', name: 'IVF1', codes: ['IVF1'] }])
    })
    expect(result.current.asked).not.toBe(asked)
    expect(result.current.asked.dose).toEqual([
      { name: 'INJA', codes: ['INJA'] },
      { name: 'IVF1', codes: ['IVF1'] },
    ])
  })

  it('AC-9905.10: 빼기는 그 줄 id를 지운 뒤 다시 읽는다', async () => {
    const { result } = renderHook(() => useDoctorLines(STORE))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    vi.mocked(readDoctorLines).mockResolvedValue([DOSE, FRESH2])
    await act(async () => {
      result.current.remove(FRESH)
    })
    await waitFor(() => expect(result.current.fresh).toEqual([FRESH2]))
    expect(removeDoctorLine).toHaveBeenCalledWith(FRESH.id)
  })

  it('AC-9905.10: 저장 실패는 그 종류의 번호이고 false다. 그래도 다시 읽는다', async () => {
    const { result } = renderHook(() => useDoctorLines(STORE))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    vi.mocked(addDoctorLine).mockRejectedValue(new DoctorLineStoreError('E-STATS-LINE-SAVE-FAILED'))
    let ok: boolean | undefined
    await act(async () => {
      ok = await result.current.add([{ kind: 'dose', name: 'IVF1', codes: ['IVF1'] }])
    })
    expect(ok).toBe(false)
    expect(result.current.error).toEqual({ code: 'E-STATS-LINE-SAVE-FAILED' satisfies ErrorCode, kind: 'dose' })
    expect(readDoctorLines).toHaveBeenCalledTimes(2)
    vi.mocked(removeDoctorLine).mockRejectedValue(new DoctorLineStoreError('E-STATS-LINE-SAVE-FAILED'))
    await act(async () => {
      result.current.remove(FRESH)
    })
    await waitFor(() => expect(result.current.error).toEqual({ code: 'E-STATS-LINE-SAVE-FAILED', kind: 'fresh' }))
  })

  it('AC-9905.10: 저장은 됐는데 다시 읽기만 실패하면 true(고른 코드를 비워 같은 줄을 두 번 넣지 않음)이고 읽기 실패 번호가 보인다', async () => {
    const { result } = renderHook(() => useDoctorLines(STORE))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    vi.mocked(readDoctorLines).mockRejectedValue(new DoctorLineStoreError('E-STATS-LINE-READ-FAILED'))
    let ok: boolean | undefined
    await act(async () => {
      ok = await result.current.add([{ kind: 'dose', name: 'IVF1', codes: ['IVF1'] }])
    })
    expect(addDoctorLine).toHaveBeenCalledTimes(1)
    expect(ok).toBe(true)
    expect(result.current.state).toBe('read-failed')
    expect(result.current.error).toEqual({ code: 'E-STATS-LINE-READ-FAILED', kind: null })
  })

  it('AC-9905.10: 읽기 실패는 두 상자 모두의 번호이고, [다시 읽기]로 읽으면 사라진다', async () => {
    vi.mocked(readDoctorLines).mockRejectedValue(new DoctorLineStoreError('E-STATS-LINE-READ-FAILED'))
    const { result } = renderHook(() => useDoctorLines(STORE))
    await waitFor(() => expect(result.current.state).toBe('read-failed'))
    expect(result.current.error).toEqual({ code: 'E-STATS-LINE-READ-FAILED', kind: null })
    vi.mocked(readDoctorLines).mockResolvedValue([DOSE])
    await act(async () => {
      result.current.reread()
    })
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(result.current.error).toBeNull()
    expect(result.current.dose).toEqual([DOSE])
  })
})
