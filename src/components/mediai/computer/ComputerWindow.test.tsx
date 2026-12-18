// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, within, type RenderResult } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComputerStore, IndexedSection, NextJob, Verdict } from '@/types/mediai'
import type { Ollama } from '@/lib/mediai/ollama'
import { ollama } from '@/lib/mediai/ollama'
import { ComputerWindow } from './ComputerWindow'

// AI 컴퓨터 창 (spec mediai REQ-13004 AC-13004.1·4·7·8·9, design.md 7절, 시안 docs/mockups/mediai/computer.html).
// 엔진(startEngine)은 진짜를 쓴다. 저장 함수 · 로컬 AI · 시계 · 창 잠금 · location만 가짜다. 메뉴얼과 질문은 지어낸 글이다

/** 창 하나가 쓰는 저장 함수 묶음. 어느 창이 질문을 가져갔는지 가른다 */
type Box = { takes: number; beats: number; answers: Verdict[] }
type Door = { promise: Promise<void>; open: () => void }

const { world } = vi.hoisted(() => ({
  world: {
    boxes: [] as { takes: number; beats: number; answers: unknown[] }[],
    ready: async (): Promise<boolean> => true,
    chat: async (shape?: string): Promise<string> => shape ?? '',
    fail: null as unknown,
    slow: null as Promise<void> | null,
    today: 0,
    questions: [] as { id: string; text: string; context?: string[] }[],
  },
}))

const BOOK: IndexedSection[] = [
  { id: 'paper', title: '서류 발급', body: '진단서는 2만 원이다. 진료확인서는 3천 원이다.', vec: null },
]
const QUESTION = { id: 'q1', text: '진단서 어디서 떼요' }
// 되묻기(same)에도 같은 글로 맞다고 한다
const reply = JSON.stringify({ found: true, answer: '진단서는 2만 원이에요.', same: true })

vi.mock('@/lib/storage/mediai', () => ({
  computerStore: (): ComputerStore => {
    const box: Box = { takes: 0, beats: 0, answers: [] }
    world.boxes.push(box)
    return {
      async next(take): Promise<NextJob> {
        if (take) box.takes++
        else box.beats++
        if (world.slow) await world.slow
        if (world.fail) throw world.fail
        return { question: take ? (world.questions.shift() ?? null) : null, ver: 1, todo: 0, today: world.today }
      },
      async answer(_id, verdict) {
        box.answers.push(verdict)
        world.today++
      },
      index: async () => BOOK,
      setVecs: async () => {},
    }
  },
}))
vi.mock('@/lib/mediai/ollama', () => ({
  ollama: vi.fn((): Ollama => ({
    ready: () => world.ready(),
    embed: async () => {
      throw new Error('찾기 값 없이 글자로 찾는다')
    },
    chat: (_messages, shape) => world.chat(shape),
  })),
}))

/** navigator.locks 흉내: steal이면 쥐고 있던 쪽의 약속이 AbortError로 깨지고 새 쪽이 쥔다 */
function fakeLocks() {
  let holder: { lose: (why: unknown) => void } | null = null
  const request = vi.fn((_name: string, options: { steal?: boolean }, work: () => unknown) =>
    new Promise<unknown>((done, fail) => {
      queueMicrotask(() => {
        if (holder && !options.steal) return
        holder?.lose(new DOMException('다른 쪽이 가져갔다', 'AbortError'))
        const me = { lose: fail }
        holder = me
        void Promise.resolve(work()).then((value) => {
          if (holder === me) holder = null
          done(value)
        }, fail)
      })
    }),
  )
  return { request, held: () => holder !== null }
}

function door(): Door {
  let open = () => {}
  const promise = new Promise<void>((done) => {
    open = done
  })
  return { promise, open }
}

const DAY = 24 * 60 * 60 * 1000
const reload = vi.fn()
let locks: ReturnType<typeof fakeLocks>

const setLocks = (value: unknown) => Object.defineProperty(navigator, 'locks', { value, configurable: true })
/** 시계를 흘린다(가짜 타이머와 그 사이 약속들) */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
/** 오래 켜 둔 것으로 시계만 옮긴다(3초마다 도는 일을 하루치 돌리지 않는다) */
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)
const open = async () => {
  const view = render(<ComputerWindow />)
  await pass(0)
  return view
}
const statusOf = (view: RenderResult) => within(view.container).getByRole('status').textContent
const takes = () => world.boxes.map((box) => box.takes)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-13T09:00:00+09:00'))
  world.boxes = []
  world.ready = async () => true
  world.chat = async () => reply
  world.fail = null
  world.slow = null
  world.today = 0
  world.questions = []
  reload.mockReset()
  vi.mocked(ollama).mockClear()
  // jsdom의 location.reload는 바꿔 끼울 수 없다 → location을 통째로 가짜로
  vi.stubGlobal('location', { origin: 'http://localhost:3000', href: 'http://localhost:3000/mediai/computer', hash: '', reload })
  locks = fakeLocks()
  setLocks(locks)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, 'locks')
})

describe('AC-13004.10: 켜기 파일이 정한 모델', () => {
  it('AC-13004.10: 시작할 때 모델과 성능 선택을 읽고 실행 중에는 바꾸지 않는다', async () => {
    location.hash = '#model=clinic%2Fanswer%3Alatest&profile=quality'
    const view = await open()
    expect(ollama).toHaveBeenCalledWith(undefined, { model: 'clinic/answer:latest', profile: 'quality' })
    location.hash = '#model=other:latest&profile=standard'
    view.rerender(<ComputerWindow />)
    await pass(3_000)
    expect(ollama).toHaveBeenCalledTimes(1)
    expect(statusOf(view)).toContain('AI 컴퓨터가 켜져 있어요')
  })

  it('AC-13004.10: 기본 주소는 기본 모델로 켜진다', async () => {
    await open()
    expect(ollama).toHaveBeenCalledWith(undefined, { model: 'qwen3.5:4b', profile: 'standard' })
  })

  it('AC-13004.10: 잘못된 설정이면 질문을 가져가지 않고 설정 복구와 다시 켜기를 안내한다', async () => {
    location.hash = '#model=answer:cloud&profile=quality'
    const view = await open()
    await pass(30_000)
    expect(statusOf(view)).toContain('AI 실행 설정이 맞지 않아요')
    expect(statusOf(view)).toContain('MediAi 켜기를 다시 눌러 주세요')
    expect(statusOf(view)).not.toContain('저절로 이어져요')
    expect(ollama).not.toHaveBeenCalled()
    expect(world.boxes).toHaveLength(0)
  })
})

describe('mediai-chat AC-13908.4: 켜기 파일의 AI 하나로 알아듣기 · 답하기를 모두 한다', () => {
  it('AC-13908.4: 고른 모델 · 실행 방식의 AI 하나가 알아듣기와 답 만들기를 하고, 알아들은 말을 답과 함께 보낸다', async () => {
    location.hash = '#model=clinic%2Fanswer%3Alatest&profile=quality'
    const shapes: (string | undefined)[] = []
    world.chat = async (shape) => {
      shapes.push(shape)
      return shape === 'understand' ? JSON.stringify({ tool: 'manual', question: '진단서 떼는 곳 어디', missing: null }) : reply
    }
    world.questions = [{ ...QUESTION, text: '진단서 어디', context: ['진단서 얼마예요'] }]
    await open()
    await pass(3_000)
    expect(ollama).toHaveBeenCalledTimes(1)
    expect(ollama).toHaveBeenCalledWith(undefined, { model: 'clinic/answer:latest', profile: 'quality' })
    expect(shapes[0]).toBe('understand')
    expect(shapes).toContain(undefined)
    expect(world.boxes[0]!.answers).toEqual([expect.objectContaining({ kind: 'answer', heard: '진단서 떼는 곳 어디' })])
  })
})

describe('AC-13004.1 · AC-13004.4: 여섯 모습의 글', () => {
  it('AC-13004.1: 앱 틀 없이 뿌리가 app-ui이고 제목 MediAi와 상태 글만 있다', async () => {
    const view = await open()
    expect(view.container.children).toHaveLength(1)
    expect(view.container.firstElementChild!.className.split(' ')).toContain('app-ui')
    expect(view.getByRole('heading', { level: 1 }).textContent).toBe('MediAi')
    expect(view.container.querySelector('header, nav, button, a')).toBeNull()
  })

  it('AC-13004.4: AI가 준비되기 전에는 켜고 있다고 하고 답한 수를 보이지 않는다', async () => {
    world.ready = () => new Promise(() => {})
    const view = await open()
    expect(statusOf(view)).toBe('AI를 켜고 있어요조금만 기다려 주세요.')
    expect(view.container.textContent).not.toContain('오늘 답한 질문')
    expect(world.boxes.map((box) => box.beats + box.takes)).toEqual([0])
  })

  it('AC-13004.4: 켜지면 켜져 있다는 글과 오늘 답한 질문 수가 보인다(수는 상태 알림 밖이라 답할 때마다 읽히지 않는다)', async () => {
    world.today = 12
    const view = await open()
    expect(statusOf(view)).toBe('AI 컴퓨터가 켜져 있어요이 창을 닫으면 AI가 답하지 못해요. 작게 내려 두는 것은 괜찮아요.')
    expect(view.getByText('오늘 답한 질문 12개')).toBeTruthy()
    world.questions = [QUESTION]
    await pass(3_000)
    await pass(0)
    expect(view.getByText('오늘 답한 질문 13개')).toBeTruthy()
  })

  it('AC-13004.4: AI를 찾지 못하면 그 글을 보이고 살아 있음을 알리지 않으며, 켜지면 저절로 이어진다', async () => {
    world.ready = async () => false
    const view = await open()
    expect(statusOf(view)).toBe('AI를 찾지 못했어요이 컴퓨터에서 AI 프로그램(Ollama)이 켜져 있는지 확인해 주세요. 켜지면 저절로 이어져요.')
    await pass(60_000)
    expect(world.boxes.map((box) => box.beats + box.takes)).toEqual([0])
    expect(view.container.textContent).not.toContain('오늘 답한 질문')
    world.ready = async () => true
    await pass(5_000)
    expect(statusOf(view)).toContain('AI 컴퓨터가 켜져 있어요')
  })

  it.each([
    ['인터넷이 끊기면', new TypeError('Failed to fetch'), '인터넷이 끊겼어요연결되면 저절로 이어져요.'],
    [
      '로그인이 풀리면',
      Object.assign(new Error('로그인'), { code: 'E-MEDIAI-LOGIN' }),
      '로그인이 풀렸어요바탕화면의 MediAi 켜기를 눌러 다시 로그인해 주세요. 로그인한 뒤 한 번 더 누르면 이어져요.',
    ],
  ])('AC-13004.4: %s 그 글을 보이고(답한 수는 숨김), 되면 저절로 이어진다', async (_when, fail, text) => {
    const view = await open()
    world.fail = fail
    await pass(3_000)
    expect(statusOf(view)).toBe(text)
    expect(view.container.textContent).not.toContain('오늘 답한 질문')
    world.fail = null
    await pass(5_000)
    expect(statusOf(view)).toContain('AI 컴퓨터가 켜져 있어요')
  })
})

describe('AC-13004.9: 창 하나만 일한다', () => {
  it('AC-13004.9: 새 창이 넘겨받으면 옛 창은 멈추고 다른 창에서 켜졌다고 하며, 새 창이 닫혀도 다시 빼앗지 않는다', async () => {
    const old = await open()
    const fresh = await open()
    expect(statusOf(old)).toBe('다른 창에서 켜졌어요이 창은 닫아도 돼요.')
    expect(old.container.textContent).not.toContain('오늘 답한 질문')
    expect(statusOf(fresh)).toContain('AI 컴퓨터가 켜져 있어요')

    const [before] = takes()
    world.questions = [QUESTION]
    await pass(30_000)
    expect(takes()[0]).toBe(before)
    expect(world.boxes[0]!.answers).toHaveLength(0)
    expect(world.boxes[1]!.answers).toHaveLength(1)

    fresh.unmount()
    await pass(60_000)
    expect(takes()[0]).toBe(before)
    expect(statusOf(old)).toContain('다른 창에서 켜졌어요')
    expect(locks.request).toHaveBeenCalledTimes(2)
    const [first, second] = locks.request.mock.calls
    expect(first![0]).toBe(second![0])
    expect(second![1]).toEqual({ steal: true })
  })

  it('AC-13004.9: 엄격 모드에서 두 번 붙어도 자기에게 빼앗긴 것으로 보이지 않고 한쪽만 질문을 가져간다', async () => {
    const view = render(
      <StrictMode>
        <ComputerWindow />
      </StrictMode>,
    )
    await pass(30_000)
    expect(statusOf(view)).toContain('AI 컴퓨터가 켜져 있어요')
    expect(takes().filter((n) => n > 0)).toHaveLength(1)
    expect(locks.held()).toBe(true)
  })

  it('AC-13004.9: 화면을 떼면 엔진이 멈추고 잠금을 놓는다', async () => {
    const view = await open()
    expect(locks.held()).toBe(true)
    view.unmount()
    await pass(0)
    const before = takes()
    await pass(60_000)
    expect(takes()).toEqual(before)
    expect(locks.held()).toBe(false)
  })

  it('AC-13004.9: 창 잠금이 없는 브라우저에서는 그냥 일하고, 떼면 멈춘다', async () => {
    setLocks(undefined)
    const view = await open()
    expect(statusOf(view)).toContain('AI 컴퓨터가 켜져 있어요')
    view.unmount()
    const before = takes()
    await pass(60_000)
    expect(takes()).toEqual(before)
  })
})

describe('AC-13004.8: 하루 한 번 새로 고침', () => {
  it('AC-13004.8: 켠 지 24시간이 넘고 쉬는 때면 한 번 새로 고치고, 그 뒤로는 질문을 가져가지 않는다', async () => {
    await open()
    later(DAY - 60_000)
    await pass(30_000)
    expect(reload).not.toHaveBeenCalled()
    await pass(40_000)
    expect(reload).toHaveBeenCalledTimes(1)
    const before = takes()
    await pass(30_000)
    expect(takes()).toEqual(before)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('AC-13004.8: 인터넷이 끊긴 동안에는 새로 고치지 않고, 이어지면 새로 고친다', async () => {
    const view = await open()
    world.fail = new TypeError('Failed to fetch')
    later(DAY + 60_000)
    await pass(60_000)
    expect(statusOf(view)).toContain('인터넷이 끊겼어요')
    expect(reload).not.toHaveBeenCalled()
    world.fail = null
    await pass(10_000)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('AC-13004.8: 답하는 중이거나 막 가져온 질문이 있으면 답을 보낸 뒤에 새로 고친다', async () => {
    await open()
    const wait = door()
    world.chat = () => wait.promise.then(() => reply)
    world.questions = [QUESTION]
    later(DAY + 60_000)
    await pass(40_000)
    expect(world.boxes[0]!.answers).toHaveLength(0)
    expect(reload).not.toHaveBeenCalled()
    wait.open()
    await pass(3_000)
    expect(world.boxes[0]!.answers).toEqual([expect.objectContaining({ kind: 'answer' })])
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('AC-13004.8 · AC-13004.9: 빼앗긴 창은 하루가 넘어도 새로 고치지 않는다', async () => {
    const old = await open()
    later(DAY - 60_000)
    await open()
    later(2 * 60_000)
    await pass(60_000)
    expect(statusOf(old)).toContain('다른 창에서 켜졌어요')
    expect(reload).not.toHaveBeenCalled()
  })

  it('AC-13004.8 · AC-13004.9: 질문을 물으러 간 사이 빼앗겼으면, 하루가 넘었어도 새로 고쳐 다시 빼앗지 않는다', async () => {
    const old = await open()
    const wait = door()
    world.slow = wait.promise
    later(DAY + 60_000)
    await pass(3_000)
    await open()
    wait.open()
    await pass(3_000)
    expect(statusOf(old)).toContain('다른 창에서 켜졌어요')
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('AC-13004.7: 아무 데도 남기지 않는다', () => {
  it('AC-13004.7: 답하고 실패하는 동안 콘솔 · 브라우저 저장소에 쓰지 않는다', async () => {
    const talks = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => {}))
    const keep = vi.spyOn(Storage.prototype, 'setItem')
    const view = await open()
    world.questions = [QUESTION]
    await pass(3_000)
    expect(world.boxes[0]!.answers).toHaveLength(1)
    world.fail = new Error(`${QUESTION.text} 실패`)
    await pass(10_000)
    expect(view.container.textContent).not.toContain(QUESTION.text)
    for (const talk of talks) expect(talk).not.toHaveBeenCalled()
    expect(keep).not.toHaveBeenCalled()
    expect(document.cookie).toBe('')
  })

  it('AC-13004.7: 이 창의 소스에 콘솔 · 브라우저 저장소 · HTML 넣기 · 바로 부르는 fetch · 폭마다 다른 모양이 없다', () => {
    const files = ['src/components/mediai/computer', 'src/app/(mediai)'].flatMap((dir) => {
      const root = join(process.cwd(), dir)
      if (!existsSync(root)) return []
      return readdirSync(root, { recursive: true, encoding: 'utf8' })
        .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
        .map((name) => join(root, name))
    })
    expect(files.length).toBeGreaterThanOrEqual(2)
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      expect(source, file).not.toMatch(/\bconsole\b|localStorage|sessionStorage|indexedDB|\bcaches\b|document\.cookie/)
      expect(source, file).not.toMatch(/dangerouslySetInnerHTML|innerHTML|\bfetch\s*\(/)
      expect(source, file).not.toMatch(/\b(?:max-)?(?:sm|md|lg|xl|2xl):/)
    }
  })
})
