// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import { neutralPhrases, type Phrases } from '@/lib/precheck/memo'
import { ExamplesTab, firstExamples, type ExampleDraft, type ExampleRun } from './ExamplesTab'

// 설정 › 병원 문구 '예시로 만들기' 탭(memo-examples REQ-16503, 시안 docs/mockups/memo-periph ?s=examples · ?s=made). 글은 모두 지어낸 값이다

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const TODAY = '2026-12-18'
const GUIDE = '설정을 몰라도 돼요. 차트 글과 처방, 그때 비트에 넣고 싶은 메모를 예시로 적고 [예시로 설정 만들기]를 누르면, 그 메모가 나오게 설정을 맞춰요. 차트 칸에는 환자 이름 없이 시술 줄만 적으세요. 예시는 저장하지 않아요.'
const SHOULDER = { chart: 'Lt shoulder pain\nLt shoulder SSNB 시행\nSNB 시행', rx: 'LA247 1\nLA272 1', memo: 'sono 가이드하에 Lt shoulder SSNB, SNB 시행함' }
const note = (n: number, m: number) => `예시 ${n}개 가운데 ${m}개가 원하는 메모와 같아요. 아래 칸이 바뀌었어요. [저장]을 눌러야 실제 메모가 바뀌어요.`

type User = ReturnType<typeof userEvent.setup>
/** HospitalPhrases처럼 초안 · 예시 · 마지막 만들기를 들고 있는 바깥. seen.draft = 지금 초안 */
const seen: { draft: Phrases | null } = { draft: null }
function Harness({ start = neutralPhrases(), readOnly = false }: { start?: Phrases; readOnly?: boolean }) {
  const [draft, setDraft] = useState(start)
  const [examples, setExamples] = useState<ExampleDraft[]>(firstExamples)
  const [run, setRun] = useState<ExampleRun | null>(null)
  seen.draft = draft
  return (
    <ViewingProvider viewing={readOnly ? { hospitalId: 'h2', name: '보기의원' } : null}>
      {/* 다른 묶음에서 초안을 고친 것처럼(AC-16503.6) */}
      <button type="button" onClick={() => setDraft((now) => ({ ...now, TPL: { ...now.TPL, mainPeripheral: '{시술}' } }))}>
        다른 묶음 고침
      </button>
      <button type="button" onClick={() => setDraft((now) => ({ ...now, TPL: { ...now.TPL, procToken: 'bad' as never } }))}>
        틀린 칸 만들기
      </button>
      <ExamplesTab
        draft={draft}
        today={TODAY}
        examples={examples}
        onExamples={setExamples}
        run={run}
        onRun={(next, made) => {
          setDraft(next)
          setRun(made)
        }}
        onUndo={() => {
          if (run) setDraft(run.before)
          setRun(null)
        }}
      />
    </ViewingProvider>
  )
}

const card = (n: number) => screen.getByRole('region', { name: `예시 ${n}` })
async function fill(user: User, n: number, example: { chart: string; rx: string; memo: string }) {
  const box = card(n)
  for (const [label, text] of [
    ['차트 글', example.chart],
    ['처방', example.rx],
    ['원하는 메모', example.memo],
  ] as const) {
    const field = within(box).getByLabelText(label)
    await user.clear(field)
    if (text) {
      await user.click(field)
      await user.paste(text)
    }
  }
}
const make = (user: User) => user.click(screen.getByRole('button', { name: '예시로 설정 만들기' }))

describe('AC-16503.1 예시로 만들기 탭', () => {
  it('AC-16503.1: 안내 글 · 빈 예시 하나(예시 1 · [지우기] · 차트 글 · 처방 · 원하는 메모) · [+ 예시 더하기] · [예시로 설정 만들기]가 있다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    expect(screen.getByText(GUIDE)).toBeTruthy()
    expect(screen.getAllByRole('region', { name: /^예시 \d+$/ })).toHaveLength(1)
    const box = card(1)
    expect(within(box).getByText('예시 1')).toBeTruthy()
    expect(within(box).getByRole('button', { name: '예시 1 지우기' }).textContent).toBe('지우기')
    for (const label of ['차트 글', '처방', '원하는 메모']) expect((within(box).getByLabelText(label) as HTMLTextAreaElement).value).toBe('')
    expect(screen.getByRole('button', { name: '예시로 설정 만들기' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '+ 예시 더하기' }))
    expect(screen.getAllByRole('region', { name: /^예시 \d+$/ })).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: '예시 1 지우기' }))
    expect(screen.getAllByRole('region', { name: /^예시 \d+$/ })).toHaveLength(1)
  })

  it("AC-16501.1: 처방 칸 밑에 '읽은 코드: LA247 ×1, LA272 ×1'을, 코드가 없으면 '처방 코드를 같이 붙여야 정확해요.'를 보인다", async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const rx = within(card(1)).getByLabelText('처방')
    await user.click(rx)
    await user.paste('LA247\t초음파유도하신경차단술\t1\t35,000\n\nLA272 SNB 1 12,000')
    expect(within(card(1)).getByText('읽은 코드: LA247 ×1, LA272 ×1')).toBeTruthy()
    await user.clear(rx)
    await user.paste('초음파유도하신경차단술 35,000')
    expect(within(card(1)).getByText('처방 코드를 같이 붙여야 정확해요.')).toBeTruthy()
  })
})

describe('AC-16503.2 만든 결과', { timeout: 30_000 }, () => {
  it("AC-16503.2: 만들면 예시마다 '원하는 메모' · '지금 설정 메모'와 '같아요'를, 안내 글과 '바뀐 칸' · '전' · '뒤' 표(저장 전 바뀜 목록 이름)를 보인다", async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await fill(user, 1, SHOULDER)
    await make(user)
    expect(await screen.findByText(note(1, 1), {}, { timeout: 8000 })).toBeTruthy()
    const result = within(card(1)).getByRole('group', { name: '예시 1 결과' })
    expect(within(result).getByText('원하는 메모')).toBeTruthy()
    expect(within(result).getByText('지금 설정 메모')).toBeTruthy()
    expect(within(result).getByText('같아요')).toBeTruthy()
    expect(within(result).getAllByText('sono 가이드하에 Lt shoulder SSNB, SNB 시행함')).toHaveLength(2)
    const table = screen.getByRole('table', { name: '예시로 바뀐 칸' })
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['바뀐 칸', '전', '뒤'])
    expect(within(table).getByRole('row', { name: 'Peripheral 시술 문구 {시술} sono 가이드하에 {시술} 시행함' })).toBeTruthy()
    expect(within(table).getByRole('row', { name: '같은 틀 시술 한 문장으로 끔 켬' })).toBeTruthy()
    expect(seen.draft?.TPL.mainPeripheral).toBe('sono 가이드하에 {시술} 시행함')
    expect(screen.getByRole('button', { name: '되돌리기' })).toBeTruthy()
  })

  it("AC-16503.2: 원하는 메모와 다르면 '달라요', 바뀐 칸이 없으면 표 대신 '바뀐 칸이 없어요.'", async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await fill(user, 1, { chart: 'LBP\nMBB L4,5 both 시행', rx: 'LA358 2', memo: '◈MBB L4,5 both' })
    await user.click(screen.getByRole('button', { name: '+ 예시 더하기' }))
    await fill(user, 2, { chart: 'LBP\nMBB L4,5 both 시행', rx: 'LA358 2', memo: '◈MBB L4/5 bilateral' })
    await make(user)
    expect(await screen.findByText(note(2, 1), {}, { timeout: 8000 })).toBeTruthy()
    expect(within(card(1)).getByText('같아요')).toBeTruthy()
    expect(within(card(2)).getByText('달라요')).toBeTruthy()
    expect(screen.getByText('바뀐 칸이 없어요.')).toBeTruthy()
    expect(screen.queryByRole('table', { name: '예시로 바뀐 칸' })).toBeNull()
  })

  it('AC-16502.2: 같은 칸을 다르게 바라는 뒤 예시 밑에 작은 글로 알린다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await fill(user, 1, { chart: 'LBP c Rad pain\nL-SNRB both 3, S1', rx: 'LA354 4', memo: '* 요추부 압통과 하지 방사통으로 C-arm guide하 L-SNRB both 3, S1 시행함' })
    await user.click(screen.getByRole('button', { name: '+ 예시 더하기' }))
    await fill(user, 2, { chart: 'neck pain\nC-SNRB Rt C5,6', rx: 'LA354 2', memo: '* 경추부 통증으로 C-arm guide하 C-SNRB Rt C5,6 시행함' })
    await make(user)
    expect(await within(card(2)).findByText('예시 1과 같은 칸(Central 시술 문구)을 다르게 바라요', {}, { timeout: 8000 })).toBeTruthy()
    expect(within(card(1)).getByText('같아요')).toBeTruthy()
  })
})

describe('AC-16502.3 처음 보는 코드', { timeout: 30_000 }, () => {
  it("AC-16502.3: 이름이 하나로 정해지면 시술로 더하고 그 예시 밑에 '새 코드 LA999 → GNB 시술로 더함'", async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await fill(user, 1, { chart: 'Rt knee pain\nGNB Rt knee 시행', rx: 'LA999 1', memo: '◈GNB' })
    await make(user)
    expect(await within(card(1)).findByText('새 코드 LA999 → GNB 시술로 더함', {}, { timeout: 8000 })).toBeTruthy()
    expect(seen.draft?.CODEMAP.LA999).toEqual({ n: 'GNB', k: 'proc', rg: 'knee' })
  })

  it("AC-16502.3: 못 정하면 '처음 보는 코드 LA998 — 메모에 쓸 이름을 적어 주세요'와 이름 · 구분 · 부위 · [더하기], 더하면 사전에 넣고 다시 만든다", async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await fill(user, 1, { chart: 'Rt knee pain\nPRP 시행\nTPI 시행', rx: 'LA998 1', memo: '◈PRP\n◈TPI' })
    const ask = within(card(1)).getByRole('group', { name: '처음 보는 코드 LA998 — 메모에 쓸 이름을 적어 주세요' })
    expect(within(ask).getAllByRole('option').map((option) => option.textContent)).toEqual(expect.arrayContaining(['시술', '문구', '비움', '무릎']))
    expect((within(ask).getByLabelText('구분') as HTMLSelectElement).value).toBe('proc')
    expect((within(ask).getByRole('button', { name: 'LA998 더하기' }) as HTMLButtonElement).disabled).toBe(true)
    await user.type(within(ask).getByLabelText('이름'), 'PRP')
    await user.selectOptions(within(ask).getByLabelText('부위'), 'knee')
    await user.click(within(ask).getByRole('button', { name: 'LA998 더하기' }))
    expect(await screen.findByText(note(1, 0), {}, { timeout: 8000 })).toBeTruthy()
    expect(seen.draft?.CODEMAP.LA998).toEqual({ n: 'PRP', k: 'proc', rg: 'knee' })
    expect(within(card(1)).queryByText('처음 보는 코드 LA998 — 메모에 쓸 이름을 적어 주세요')).toBeNull()
  })

  it("AC-16502.3: 지운 코드는 되살리지 않고 'LA272는 지운 코드라 메모에 안 넣어요'를 알린다", async () => {
    const user = userEvent.setup()
    const base = neutralPhrases()
    const start: Phrases = { ...base, CODEMAP: Object.fromEntries(Object.entries(base.CODEMAP).filter(([code]) => code !== 'LA272')), CODEMAP_DEL: [...base.CODEMAP_DEL, 'LA272'] }
    render(<Harness start={start} />)
    await fill(user, 1, { chart: 'LBP\nMBB L4,5 both 시행\nSNB 시행', rx: 'LA358 2\nLA272 1', memo: '◈MBB L4,5 both' })
    await make(user)
    expect(await within(card(1)).findByText('LA272는 지운 코드라 메모에 안 넣어요', {}, { timeout: 8000 })).toBeTruthy()
    expect(seen.draft?.CODEMAP.LA272).toBeUndefined()
  })
})

describe('AC-16503.3 되돌리기', { timeout: 30_000 }, () => {
  it('AC-16503.3: [되돌리기]는 초안을 만들기 전으로 돌린다', async () => {
    const user = userEvent.setup()
    const start = neutralPhrases()
    render(<Harness start={start} />)
    await fill(user, 1, SHOULDER)
    await make(user)
    await screen.findByText(note(1, 1), {}, { timeout: 8000 })
    expect(seen.draft).not.toEqual(start)
    await user.click(screen.getByRole('button', { name: '되돌리기' }))
    expect(seen.draft).toEqual(start)
    expect(screen.queryByText(note(1, 1))).toBeNull()
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull()
  })
})

describe('AC-16503.4 예시 글은 화면 메모리에만', { timeout: 30_000 }, () => {
  it('AC-16503.4: 만들어도 예시 글을 브라우저 저장소에 남기거나 네트워크로 보내지 않고, 만든 설정에도 넣지 않는다', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    localStorage.clear()
    sessionStorage.clear()
    render(<Harness />)
    await fill(user, 1, { ...SHOULDER, chart: `가짜환자메모 ${SHOULDER.chart}` })
    await make(user)
    await screen.findByText(note(1, 1), {}, { timeout: 8000 })
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(JSON.stringify(seen.draft)).not.toContain('가짜환자메모')
  })
})

describe('AC-16503.5 읽기만', { timeout: 30_000 }, () => {
  it('AC-16503.5: 읽기만인 화면에서는 [예시로 설정 만들기] · [더하기]가 막힌다', async () => {
    const user = userEvent.setup()
    render(<Harness readOnly />)
    await fill(user, 1, { chart: 'Rt knee pain\nPRP 시행\nTPI 시행', rx: 'LA998 1', memo: '◈PRP\n◈TPI' })
    expect((screen.getByRole('button', { name: '예시로 설정 만들기' }) as HTMLButtonElement).disabled).toBe(true)
    const ask = within(card(1)).getByRole('group', { name: '처음 보는 코드 LA998 — 메모에 쓸 이름을 적어 주세요' })
    await user.type(within(ask).getByLabelText('이름'), 'PRP')
    expect((within(ask).getByRole('button', { name: 'LA998 더하기' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('AC-16503.5: 만든 뒤 읽기만이 되면 [되돌리기]도 막힌다', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<Harness />)
    await fill(user, 1, SHOULDER)
    await make(user)
    await screen.findByText(note(1, 1), {}, { timeout: 8000 })
    rerender(<Harness readOnly />)
    expect((screen.getByRole('button', { name: '되돌리기' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '예시로 설정 만들기' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('AC-16503.6 지금 초안 · 지금 예시로 다시 견줌', { timeout: 30_000 }, () => {
  it('AC-16503.6: 다른 묶음에서 초안을 고치면 결과와 안내 글의 맞은 수가 바로 바뀌고, 틀린 칸이 생기면 결과 칸에 알린다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await fill(user, 1, SHOULDER)
    await make(user)
    await screen.findByText(note(1, 1), {}, { timeout: 8000 })
    await user.click(screen.getByRole('button', { name: '다른 묶음 고침' }))
    expect(screen.getByText(note(1, 0))).toBeTruthy()
    expect(within(card(1)).getByText('달라요')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '틀린 칸 만들기' }))
    expect(within(card(1)).getByText('틀린 칸이 있어 메모를 만들 수 없어요.')).toBeTruthy()
  })

  it('AC-16503.6: 예시 글을 고치면 글자마다가 아니라 멈춘 뒤 다시 견주고, 다르게 바라요 글은 지운다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await fill(user, 1, { chart: 'LBP c Rad pain\nL-SNRB both 3, S1', rx: 'LA354 4', memo: '* 요추부 압통과 하지 방사통으로 C-arm guide하 L-SNRB both 3, S1 시행함' })
    await user.click(screen.getByRole('button', { name: '+ 예시 더하기' }))
    await fill(user, 2, { chart: 'neck pain\nC-SNRB Rt C5,6', rx: 'LA354 2', memo: '* 경추부 통증으로 C-arm guide하 C-SNRB Rt C5,6 시행함' })
    await make(user)
    const conflict = '예시 1과 같은 칸(Central 시술 문구)을 다르게 바라요'
    await within(card(2)).findByText(conflict, {}, { timeout: 8000 })
    await user.type(within(card(1)).getByLabelText('원하는 메모'), ' 끝')
    expect(within(card(2)).queryByText(conflict)).toBeNull()
    // 고친 바로 뒤에는 앞 견줌 그대로, 멈춘 뒤 다시 견준다
    expect(within(card(1)).getByText('같아요')).toBeTruthy()
    expect(await within(card(1)).findByText('달라요', {}, { timeout: 3000 })).toBeTruthy()
  })
})

describe('AC-16503.7 안내 글 자리 · 초점 · 글 길이', { timeout: 30_000 }, () => {
  it('AC-16503.7: 안내 글 자리(role=status)는 처음부터 있고, 만들기가 끝나면 초점이 안내 글로 간다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    expect(screen.getByRole('status')).toBeTruthy()
    await fill(user, 1, SHOULDER)
    await make(user)
    const summary = await screen.findByText(note(1, 1), {}, { timeout: 8000 })
    expect(document.activeElement).toBe(summary)
  })

  it('AC-16503.7: 예시 칸은 3000자까지 받는다', () => {
    render(<Harness />)
    for (const label of ['차트 글', '처방', '원하는 메모']) expect((within(card(1)).getByLabelText(label) as HTMLTextAreaElement).maxLength).toBe(3000)
  })
})
