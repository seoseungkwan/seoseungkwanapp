// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DemoContext } from '@/components/demo/useDemo'
import { withoutFolds } from '@/components/ui/folds.test.data'
import { BridgeError } from '@/lib/bridge/protocol'
import { buildBitList } from '@/lib/erp/bitList'
import { bitAll, sampleDay, zeroDay } from '@/lib/erp/erp.test.data'
import { readFillJob, type FillJob } from '@/lib/erp/fillJob'
import { jobOf } from '@/lib/erp/job'
import { allPicked, dayOf, nonePicked } from '@/lib/erp/uis.test.data'
import { buildUisList } from '@/lib/erp/uisList'
import { errorInfo } from '@/lib/errors'
import type { ErpList, HelperGate } from '@/types/erp'
import type { ErrorCode } from '@/types/errors'
import { FillDialog, type FillDialogProps } from './FillDialog'

// [ERP에 채우기] 창(specs/erp-tab REQ-11414). 글은 승인 시안 파일과 맞춰 본다. 숫자 · 이름은 모두 지어낸 값이다

// 여러 시험이 나란히 돌아 PC가 바쁠 때도 시간으로 떨어지지 않게 한다
vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 20_000 })

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const HOSPITAL = '샘플정형외과의원'
const ALL_GATES: HelperGate[] = ['ready', 'old', 'error', 'wait', 'ask', 'blocked', 'busy', 'missing']
const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}`
/** 11/1(일) 진료 0건 · 11/2 · 11/3 */
const LIST = buildBitList([zeroDay(day(1)), sampleDay(day(2)), sampleDay(day(3))], bitAll())

// ── 시안 글 ──

const MOCKUP = readFileSync(join(process.cwd(), 'docs/mockups/erp-tab/index.html'), 'utf8')
const tidy = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim()
/** 창 안의 글: 제목 · 글 · 차례 · 단추를 나오는 차례대로, 그리고 굵은 글 */
const wordsOf = (root: ParentNode) => ({
  lines: [...root.querySelectorAll('h2, p, li, button, a')].map((el) => `${el.tagName === 'A' ? 'BUTTON' : el.tagName} ${tidy(el.textContent)}`),
  bold: [...root.querySelectorAll('b')].map((el) => tidy(el.textContent)),
})
/** 시안 `?s=fill-web`의 창 하나. slots = 시안 글틀 자리에 넣을 값 */
function mockWindow(step: 'ok' | 'opened' | 'nohelper', slots: Record<string, string> = {}) {
  const at = MOCKUP.indexOf(`${step}: () =>`, MOCKUP.indexOf('const FILL_STEPS'))
  const start = MOCKUP.indexOf('`<h2', at) + 1
  let html = MOCKUP.slice(start, MOCKUP.indexOf('</div>`', start) + '</div>'.length)
  for (const [slot, value] of Object.entries({ ...slots, '${ICON.monitor}': '' })) html = html.replaceAll(slot, value)
  expect(html).not.toContain('${')
  const root = document.createElement('div')
  root.innerHTML = html
  return wordsOf(root)
}
const okWindow = (first: string, last: string, open: number, skip: string) =>
  mockWindow('ok', {
    '${mdw(ds[0])}': first,
    '${mdw(ds[ds.length - 1])}': last,
    '${open.length}': String(open),
    "${skip ? ` 진료 0건인 ${skip}일은 건너뛰어요.` : ''}": skip,
  })

// ── 화면 ──

type Call = (cmd: string, args: { job: FillJob }) => Promise<unknown>
const OPENED = { v: 1, opened: true, browser: 'chrome' }
type Options = { list?: ErpList; hospital?: string; gate?: HelperGate; helloError?: string | null; call?: Call; demo?: boolean }

/** 묶는 화면(TASK-12)처럼: 단추가 창을 열고, 관문 · 통로를 넘긴다 */
function start({ list = LIST, hospital = HOSPITAL, gate = 'ready', helloError = null, call = async () => OPENED, demo = false }: Options = {}) {
  const user = userEvent.setup()
  const calls = vi.fn(call)
  const onRetry = vi.fn()
  const onClose = vi.fn()
  function Host(props: { gate: HelperGate; helloError: string | null }) {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          채우기 단추
        </button>
        {open && (
          <FillDialog
            list={list}
            hospital={hospital}
            call={calls as unknown as FillDialogProps['call']}
            onRetry={onRetry}
            onClose={() => {
              onClose()
              setOpen(false)
            }}
            {...props}
          />
        )}
      </>
    )
  }
  const view = render(<Host gate={gate} helloError={helloError} />, { wrapper: ({ children }) => <DemoContext value={demo}>{children}</DemoContext> })
  return {
    user,
    calls,
    onRetry,
    onClose,
    press: () => user.click(screen.getByRole('button', { name: '채우기 단추' })),
    to: (next: HelperGate, error: string | null = null) => view.rerender(<Host gate={next} helloError={error} />),
    unmount: view.unmount,
  }
}
async function opened(options: Options = {}) {
  const t = start(options)
  await t.press()
  return t
}
const box = () => screen.getByRole('dialog')
const title = () => within(box()).getByRole('heading', { level: 2 }).textContent
const button = (name: string) => within(box()).getByRole('button', { name })
const noButton = (name: string) => expect(within(box()).queryByRole('button', { name })).toBeNull()
/** 손으로 끝내는 답 */
function later<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

describe('AC-11414.1 시작 전 확인 창', () => {
  it('AC-11414.1: 도우미가 되면 시안 fill-web&v=ok 글 그대로이고, 열기만 해서는 도우미를 부르지 않는다', async () => {
    const t = await opened()
    expect(wordsOf(box())).toEqual(okWindow('11/1 (일)', '11/3 (화)', 2, ' 진료 0건인 1일은 건너뛰어요.'))
    expect(box().getAttribute('aria-modal')).toBe('true')
    expect(document.getElementById(box().getAttribute('aria-labelledby') ?? '')?.textContent).toBe('ERP에 채우기')
    expect(t.calls).not.toHaveBeenCalled()
  })

  it('AC-11414.1: 건너뛸 날이 없으면 그 글이 없다(의사랑 목록도 같은 창)', async () => {
    await opened({ list: buildUisList([dayOf({}, '2026-12-07'), dayOf({}, '2026-12-08')], allPicked()) })
    expect(wordsOf(box())).toEqual(okWindow('12/7 (월)', '12/8 (화)', 2, ''))
  })

  it('AC-11414.1: 하루치 목록이면 기간처럼 적지 않고 그 하루만 적는다', async () => {
    await opened({ list: buildBitList([sampleDay(day(2))], bitAll()) })
    expect(box().textContent).toContain('11/2 (월) 하루를 ERP 마감일지에 채워요.')
    expect(box().textContent).not.toContain('가운데')
  })

  it('AC-11414.1: 넣을 숫자가 하나도 없는 날은 진료 0건이라고 하지 않고 따로 알린다', async () => {
    const onlyRsv = dayOf({ income: null, rx: null, visits: null, visitPatients: null, rsvPatients: null }, '2026-12-08')
    await opened({ list: buildUisList([dayOf({}, '2026-12-07'), onlyRsv], nonePicked()) })
    expect(box().textContent).toContain('가운데 1일을 ERP 마감일지에 채워요. 넣을 숫자가 없는 1일은 건너뛰어요.')
    expect(box().textContent).not.toContain('진료 0건')
  })

  it('AC-11414.1: 병원 이름은 쪽지에 실리는 이름 그대로 보인다', async () => {
    const t = await opened({ hospital: '  샘플\n 정형외과  ' })
    expect(box().textContent).toContain('샘플 정형외과 숫자예요. ERP도 같은 병원으로 로그인해 주세요.')
    await t.user.click(button('ERP 열기'))
    expect(t.calls.mock.calls[0][1].job.hospital).toBe('샘플 정형외과')
  })

  it('AC-11414.1: 이제 막 도우미를 찾으면(의사랑) 찾는 중 → 허용 기다림 → 확인 창으로 이어지고 저절로 열지 않는다', async () => {
    const t = await opened({ gate: 'wait' })
    expect(box().textContent).toContain('도우미를 찾는 중이에요.')
    noButton('ERP 열기')
    t.to('ask')
    expect(box().textContent).toContain('크롬이 물으면 [허용]을 눌러 주세요.')
    noButton('ERP 열기')
    t.to('ready')
    expect(button('ERP 열기')).toBeTruthy()
    expect(t.calls).not.toHaveBeenCalled()
  })
})

describe('AC-11414.2 ERP 열기', () => {
  it('AC-11414.2: 두 번 눌러도 erp.open { job }을 한 번만 부르고, 답이 올 때까지 막히며, 열리면 시안 &v=opened 창이 된다', async () => {
    const answer = later<unknown>()
    const t = await opened({ call: () => answer.promise })
    const open = button('ERP 열기')
    // 다시 그리기 전에 온 두 번째 누름까지
    act(() => {
      open.click()
      open.click()
    })
    expect(button('여는 중…').getAttribute('aria-busy')).toBe('true')
    await t.user.click(button('여는 중…'))
    expect(t.calls).toHaveBeenCalledTimes(1)
    const [cmd, args] = t.calls.mock.calls[0]
    expect(cmd).toBe('erp.open')
    expect(Object.keys(args)).toEqual(['job'])
    await act(async () => answer.resolve(OPENED))
    expect(wordsOf(box())).toEqual(mockWindow('opened'))
    expect(t.calls).toHaveBeenCalledTimes(1)
  })

  it('AC-11414.2: 쪽지는 누른 때 만든 이 목록의 것이고, 누를 때마다 번호가 다르다', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_765_500_000_000)
    const t = await opened({ call: async () => Promise.reject(new BridgeError('E-ERP-OPEN')) })
    await t.user.click(button('ERP 열기'))
    await screen.findByRole('alert')
    await t.user.click(button('ERP 열기'))
    const [first, second] = t.calls.mock.calls.map(([, { job }]) => job)
    expect(first).toEqual(jobOf(LIST, HOSPITAL, 1_765_500_000_000, first.id))
    expect(readFillJob(first)).toEqual(first)
    expect(second.id).not.toBe(first.id)
  })

  it('AC-14005.3: 체험판에서는 ERP 창이 열리지 않는다고 알린다(진짜 화면 글은 그대로)', async () => {
    const t = await opened({ demo: true })
    await t.user.click(button('ERP 열기'))
    await waitFor(() => expect(title()).toBe('체험판이라 ERP 창은 열리지 않아요'))
    expect(box().textContent).toContain('실제로는 이 PC 도우미가 ERP 창을 따로 열어')
    expect(box().textContent).not.toContain('작업 표시줄')
    await t.user.click(button('닫기'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-11414.2: 쪽지를 브라우저에 저장하거나 인터넷으로 보내지 않는다', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const fetched = vi.fn()
    vi.stubGlobal('fetch', fetched)
    const t = await opened()
    await t.user.click(button('ERP 열기'))
    await waitFor(() => expect(title()).toBe('ERP 창을 열었어요'))
    expect(setItem).not.toHaveBeenCalled()
    expect(fetched).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it.each(['열림', '오류'])('AC-11414.2: 창을 닫은 뒤 늦게 온 답(%s)은 화면을 바꾸지 않는다', async (kind) => {
    const answer = later<unknown>()
    const t = await opened({ call: () => answer.promise })
    await t.user.click(button('ERP 열기'))
    await t.user.click(button('닫기'))
    expect(screen.queryByRole('dialog')).toBeNull()
    await t.press()
    await act(async () => (kind === '열림' ? answer.resolve(OPENED) : answer.reject(new BridgeError('E-ERP-OPEN'))))
    expect(title()).toBe('ERP에 채우기')
    expect(button('ERP 열기').getAttribute('aria-busy')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(t.onClose).toHaveBeenCalledTimes(1)
  })

  it('AC-11414.2: 연 뒤에는 도우미 연결이 끊겨도 연 뒤 글이 그대로 있다', async () => {
    const t = await opened()
    await t.user.click(button('ERP 열기'))
    await waitFor(() => expect(title()).toBe('ERP 창을 열었어요'))
    t.to('missing')
    expect(title()).toBe('ERP 창을 열었어요')
    await t.user.click(button('닫기'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('AC-11414.3 열지 못함', () => {
  it.each<ErrorCode>(['E-ERP-NO-BROWSER', 'E-ERP-BUSY', 'E-ERP-OPEN', 'E-ERP-JOB', 'E-BRIDGE-BAD-REPLY'])('AC-11414.3: %s면 창은 그대로 두고 그 번호의 글을 보이며 다시 누를 수 있다', async (code) => {
    const answers: Call[] = [async () => Promise.reject(new BridgeError(code)), async () => OPENED]
    const t = await opened({ call: (cmd, args) => answers.shift()!(cmd, args) })
    await t.user.click(button('ERP 열기'))
    const alert = await screen.findByRole('alert')
    const { what, fix } = errorInfo(code)
    expect([...alert.querySelectorAll('p')].map((p) => p.textContent)).toEqual([what, fix, `오류 번호 ${code}`])
    expect(title()).toBe('ERP에 채우기')
    expect(box().textContent).toContain('가운데 2일을 ERP 마감일지에 채워요.')
    await t.user.click(button('ERP 열기'))
    await waitFor(() => expect(title()).toBe('ERP 창을 열었어요'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(t.calls).toHaveBeenCalledTimes(2)
  })

  it('AC-11414.3: 다시 누르는 동안에는 앞 오류 글이 없다', async () => {
    const answer = later<unknown>()
    const answers: Call[] = [async () => Promise.reject(new BridgeError('E-ERP-BUSY')), () => answer.promise]
    const t = await opened({ call: (cmd, args) => answers.shift()!(cmd, args) })
    await t.user.click(button('ERP 열기'))
    await screen.findByRole('alert')
    await t.user.click(button('ERP 열기'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(button('여는 중…')).toBeTruthy()
  })

  it('AC-11414.3: 글이 없는 번호 · 뜻밖의 오류도 원인 · 할 일 · 번호로 보인다', async () => {
    const answers: Call[] = [async () => Promise.reject(new BridgeError('E-ERP-STRANGE')), () => { throw new Error('지어낸 속사정') }]
    const t = await opened({ call: (cmd, args) => answers.shift()!(cmd, args) })
    await t.user.click(button('ERP 열기'))
    expect((await screen.findByRole('alert')).textContent).toContain('ERP 창을 열지 못했어요')
    expect(screen.getByRole('alert').textContent).toContain('E-ERP-STRANGE')
    await t.user.click(button('ERP 열기'))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-ERP-JOB'))
    expect(box().textContent).not.toContain('속사정')
  })

  it('AC-11414.3: 도우미가 모르는 명령이면(E-HELPER-UNKNOWN-COMMAND) 새 판으로 바꾸라는 글이고, [다시 확인] 뒤 되면 확인 창으로 돌아온다', async () => {
    const t = await opened({ call: async () => Promise.reject(new BridgeError('E-HELPER-UNKNOWN-COMMAND')) })
    await t.user.click(button('ERP 열기'))
    await waitFor(() => expect(title()).toBe('도우미를 새 판으로 바꿔 주세요'))
    noButton('ERP 열기')
    await t.user.click(button('다시 확인'))
    expect(t.onRetry).toHaveBeenCalledTimes(1)
    t.to('wait')
    t.to('ready')
    expect(title()).toBe('ERP에 채우기')
    expect(button('ERP 열기')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-11414.3: 여는 중에 연결이 끊기면 도우미 없음 창이 되고, 다시 이어지면 앞 오류 없이 다시 누를 수 있다', async () => {
    const answer = later<unknown>()
    const t = await opened({ call: () => answer.promise })
    await t.user.click(button('ERP 열기'))
    t.to('missing')
    await act(async () => answer.reject(new BridgeError('E-HELPER-MISSING')))
    expect(title()).toBe('이 PC에 도우미가 있어야 채울 수 있어요')
    expect(screen.queryByRole('alert')).toBeNull()
    t.to('wait')
    t.to('ready')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(button('ERP 열기').getAttribute('aria-busy')).toBeNull()
  })
})

describe('AC-11414.4 채울 수 없는 목록', () => {
  const iso = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)
  const long = buildBitList(Array.from({ length: 367 }, (_, i) => sampleDay(iso(i))), bitAll())

  it.each<[string, ErpList, string]>([
    ['366일보다 긴 목록', long, '한 번에 366일까지 채울 수 있어요. 기간을 나눠 주세요.'],
    ['모두 진료 0건인 목록', buildBitList([zeroDay(day(1))], bitAll()), '채울 날이 없어요.'],
    ['날이 없는 목록', buildUisList([], nonePicked()), '채울 날이 없어요.'],
  ])('AC-11414.4: %s으로는 까닭만 보이고 ERP를 열 수 없다', async (_, list, why) => {
    const t = await opened({ list })
    expect(box().textContent).toContain(why)
    noButton('ERP 열기')
    expect(document.activeElement).toBe(button('닫기'))
    expect(t.calls).not.toHaveBeenCalled()
  })

  it('AC-11414.4: 366일까지는 된다', async () => {
    const t = await opened({ list: buildBitList(long.days.slice(0, 366).map(({ date }) => sampleDay(date)), bitAll()) })
    await t.user.click(button('ERP 열기'))
    expect(t.calls.mock.calls[0][1].job.days).toHaveLength(366)
  })
})

describe('AC-11414.5 도우미를 쓸 수 없을 때', () => {
  it('AC-11414.5: 도우미가 없으면 시안 fill-web&v=nohelper 글 그대로이고, [도우미 받기]는 비트 PC 연결로, [다시 확인]은 다시 찾는다', async () => {
    const t = await opened({ gate: 'missing' })
    expect(wordsOf(box())).toEqual(mockWindow('nohelper'))
    expect(within(box()).getByRole('link', { name: '도우미 받기' }).getAttribute('href')).toBe('/claim/setup')
    await t.user.click(button('다시 확인'))
    expect(t.onRetry).toHaveBeenCalledTimes(1)
    expect(t.onClose).not.toHaveBeenCalled()
  })

  it.each<[HelperGate, string, string, boolean]>([
    ['old', '도우미를 새 판으로 바꿔 주세요', '새 도우미가 ERP 칸을 채워요. 비트 PC 연결 화면에서 바꿀 수 있어요.', true],
    ['blocked', '크롬이 이 PC 도우미와 잇는 것을 막고 있어요', '주소 칸 왼쪽 단추에서 허용으로 바꿔 주세요.', true],
    ['busy', '다른 창이 도우미를 쓰는 중이에요', '그 창을 닫고 [다시 확인]을 눌러 주세요.', false],
  ])('AC-11414.5: 관문이 %s면 첫 두 줄만 그 까닭으로 바뀐다', async (gate, head, text, setup) => {
    const t = await opened({ gate })
    const mock = mockWindow('nohelper')
    expect(wordsOf(box()).lines).toEqual([`H2 ${head}`, `P ${text}`, ...mock.lines.slice(2).filter((line) => setup || line !== 'BUTTON 도우미 받기')])
    await t.user.click(button('다시 확인'))
    expect(t.onRetry).toHaveBeenCalledTimes(1)
  })

  it('AC-11414.5: hello 오류면 그 번호의 글과 [다시 확인]이다', async () => {
    const t = await opened({ gate: 'error', helloError: 'E-BRIDGE-DISCONNECTED' })
    const { what, fix } = errorInfo('E-BRIDGE-DISCONNECTED')
    expect([...within(box()).getByRole('alert').querySelectorAll('p')].map((p) => p.textContent)).toEqual([what, fix, '오류 번호 E-BRIDGE-DISCONNECTED'])
    await t.user.click(button('다시 확인'))
    expect(t.onRetry).toHaveBeenCalledTimes(1)
    t.to('error', 'E-STRANGE')
    expect(within(box()).getByRole('alert').textContent).toContain('E-STRANGE')
  })

  it('AC-11414.5: 관문이 ready가 아니면 어느 것이든 [ERP 열기]가 없고, 확장을 깔라는 글도 없다', async () => {
    const t = await opened()
    for (const gate of ALL_GATES.filter((name) => name !== 'ready')) {
      t.to(gate, gate === 'error' ? 'E-BRIDGE-DISCONNECTED' : null)
      noButton('ERP 열기')
      expect(box().textContent?.replace('크롬 확장은 필요 없어요.', ''), gate).not.toContain('확장')
    }
    expect(t.calls).not.toHaveBeenCalled()
  })
})

describe('창 다루기', () => {
  it('AC-11414.1: 열리면 초점이 창 안 [ERP 열기]로 오고, Tab은 창 안에서만 돌며, Esc로 닫으면 연 단추로 돌아간다', async () => {
    const t = await opened()
    expect(document.activeElement).toBe(button('ERP 열기'))
    await t.user.tab()
    expect(document.activeElement).toBe(button('닫기'))
    await t.user.tab({ shift: true })
    expect(document.activeElement).toBe(button('ERP 열기'))
    await t.user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '채우기 단추' }))
  })

  it('AC-11414.2: 창이 바뀌어 누른 단추가 사라져도 초점이 창 밖으로 나가지 않는다', async () => {
    const t = await opened({ gate: 'missing' })
    expect(document.activeElement).toBe(button('다시 확인'))
    t.to('wait')
    expect(document.activeElement).toBe(button('닫기'))
    t.to('ready')
    expect(document.activeElement).toBe(button('닫기'))
    await t.user.click(button('ERP 열기'))
    await waitFor(() => expect(title()).toBe('ERP 창을 열었어요'))
    expect(document.activeElement).toBe(button('닫기'))
  })

  it('AC-11414.2: 누르고 있는 Enter의 자동 반복은 [ERP 열기]를 누르지 않는다', async () => {
    const t = await opened()
    expect(fireEvent.keyDown(button('ERP 열기'), { key: 'Enter', repeat: true })).toBe(false)
    expect(fireEvent.keyDown(button('ERP 열기'), { key: 'Enter' })).toBe(true)
    expect(t.calls).not.toHaveBeenCalled()
  })

  // 글자가 눌리지 않게 접는 규칙만 예외다(phone-text AC-21704.9)
  it('AC-11414.1: PC 화면 하나뿐이다(폭에 따라 바뀌는 모양이 없다)', async () => {
    const t = await opened()
    for (const gate of ALL_GATES) {
      t.to(gate)
      expect(withoutFolds(box().parentElement?.innerHTML ?? ''), gate).not.toMatch(/\b(?:max-)?(?:sm|md|lg|xl|2xl):/)
    }
  })
})
