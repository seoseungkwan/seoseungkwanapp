// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://erp.minesolution.com/h/closing"}
// spec phone-erp TASK-2(REQ-19404, design.md 5절): 폰에서 시킨 채우기만 셋째 인자에 steps:true가 든다. 그때만 날마다 step: 신호를 보내고
// 멈추는 문(sskErpFillHalt)을 둔다. 사람 길 · ERP 자동 마감(steps 없음)의 신호는 그대로다. 숫자는 지어낸 것이다(환자 정보 없음)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountErpPage, type ErpPage, type ErpPageOptions } from './__tests__/erpPage'
import { ETC_NAMES, makeJob, type JobDay } from './__tests__/job'
import { HOST_ID } from './dock'
import { sskErpFillStart, type Report } from './main'

const N3 = '2026-11-03'
const N4 = '2026-11-04'
const N5 = '2026-11-05'
type PhoneWindow = Window & { sskErpFillHalt?: () => void; sskErpFillUsed?: unknown }
const win = window as PhoneWindow

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-10T10:00:00+09:00'))
})

afterEach(async () => {
  // 시험이 남긴 안내가 있으면 멈추게 하고 화면을 비운다
  win.sskErpFillHalt?.()
  await vi.advanceTimersByTimeAsync(60_000)
  document.body.replaceChildren()
  document.getElementById(HOST_ID)?.remove()
  delete win.sskErpFillUsed
  delete win.sskErpFillHalt
  vi.restoreAllMocks()
  vi.useRealTimers()
  history.replaceState(null, '', '/h/closing')
})

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const saved = (page: ErpPage) => page.saves.map((s) => `${s.which} ${s.date}`)
const both = (...days: string[]) => days.flatMap((d) => [`w1 ${d}`, `w2 ${d}`])
const steps = (sent: string[]) => sent.filter((s) => s.startsWith('step:'))
const reports = (sent: string[]) => sent.filter((s) => s.startsWith('report:')).map((s) => JSON.parse(s.slice('report:'.length)) as Report)

type Start = { days?: (string | JobDay)[]; page?: ErpPageOptions; path?: string; options?: unknown }
function start(o: Start = {}) {
  history.replaceState(null, '', o.path ?? '/h/closing')
  const page = mountErpPage(document, { etcNames: ETC_NAMES, ...o.page })
  const sent: string[] = []
  const options = 'options' in o ? o.options : { auto: true, skipConfirmed: true, steps: true }
  sskErpFillStart(makeJob(o.days ?? [N3, N4]), (word: string) => void sent.push(word), options)
  return { page, sent }
}
/** 그 신호가 올 때까지 조금씩 지나간다 */
async function until(sent: string[], word: string) {
  for (let i = 0; i < 600 && !sent.includes(word); i++) await wait(100)
  expect(sent).toContain(word)
}

describe('AC-19404.2 걸음 신호(steps일 때만)', () => {
  it('AC-19404.2: 날마다 살펴보기 → 칸 채우기 → 첫 저장 바로 앞에 step:몇째:모두:날짜:걸음을 보내고, 끝은 지금처럼 report: 하나 → drop이다', async () => {
    const t = start({ days: [N3, N4, { date: N5, zero: true }] })
    await wait(60_000)
    expect(t.sent).toEqual([
      `step:1:2:${N3}:scan`,
      `step:2:2:${N4}:scan`,
      'running',
      `step:1:2:${N3}:fill`,
      `step:1:2:${N3}:save`,
      `step:2:2:${N4}:fill`,
      `step:2:2:${N4}:save`,
      'idle',
      expect.stringMatching(/^report:/),
      'drop',
    ])
    expect(reports(t.sent)[0]).toMatchObject({ s: 'done', days: 2, failed: 0 })
    expect(saved(t.page)).toEqual(both(N3, N4))
  }, 30_000)

  it('AC-19404.2: save 걸음은 그날 첫 저장을 누르기 바로 앞이다(그때까지 누른 저장은 앞 날 것뿐)', async () => {
    const t = start({ page: { saveMs: 2_000 } })
    await until(t.sent, `step:1:2:${N3}:save`)
    expect(saved(t.page)).toEqual(['w1 2026-11-03'].slice(0, t.page.saves.length))
    await until(t.sent, `step:2:2:${N4}:save`)
    expect(saved(t.page).slice(0, 2)).toEqual(both(N3))
  })

  it('AC-19404.1: 확정된 날은 살펴본 뒤 세지 않는다(칸 채우기 걸음은 채울 날 가운데 몇째)', async () => {
    const t = start({ days: [N3, N4, N5], page: { days: { [N3]: { status: 'confirmed' } } } })
    await wait(60_000)
    expect(steps(t.sent).filter((s) => !s.endsWith(':scan'))).toEqual([`step:1:2:${N4}:fill`, `step:1:2:${N4}:save`, `step:2:2:${N5}:fill`, `step:2:2:${N5}:save`])
    expect(steps(t.sent)[0]).toBe(`step:1:3:${N3}:scan`)
    expect(saved(t.page)).toEqual(both(N4, N5))
    expect(reports(t.sent)[0]).toMatchObject({ s: 'done', days: 2, skipped: 1 })
  })

  it('AC-19404.9: 걸음 신호에는 칸 값 · 병원 이름이 없다(정해 둔 모양 그대로)', async () => {
    const t = start()
    await wait(60_000)
    for (const word of steps(t.sent)) expect(word).toMatch(/^step:[1-9][0-9]*:[1-9][0-9]*:\d{4}-\d{2}-\d{2}:(scan|fill|save)$/)
  })
})

describe('AC-19404.1 확정한 날은 건드리지 않는다(steps일 때 더 조심)', () => {
  /** '마감일지 삭제' 단추 글자가 바뀐 ERP 화면 */
  const renameDelete = () => {
    for (const b of document.querySelectorAll('button')) if (b.textContent === '마감일지 삭제') b.textContent = '일지 지우기'
  }
  /** '상태' 칸을 그날 그려진 뒤 모르는 모양으로 바꾼다 */
  const eachDraw = (change: () => void) => {
    const watch = new MutationObserver(change)
    watch.observe(document.body, { childList: true, subtree: true })
    change()
    return watch
  }
  const statusSelect = () => [...document.querySelectorAll('label')].find((l) => l.textContent === '상태')?.parentElement?.querySelector('select')

  it('AC-19404.1: 마감일지 삭제 단추를 못 알아봐도 상태 칸이 확정이면 그날 칸을 바꾸지 않고 건너뛴다', async () => {
    const t = start({ days: [N3, N4], page: { days: { [N3]: { status: 'confirmed' } } } })
    const watch = eachDraw(renameDelete)
    await wait(60_000)
    watch.disconnect()
    expect(saved(t.page)).toEqual(both(N4))
    expect(reports(t.sent)[0]).toMatchObject({ s: 'done', days: 1, skipped: 1 })
  }, 30_000)

  it.each([
    ['상태 칸이 없음', () => statusSelect()?.remove()],
    ['상태 값이 모르는 글자', () => {
      const select = statusSelect()
      if (select && select.value !== 'CONFIRMED') {
        for (const option of [...select.options]) option.value = 'CONFIRMED'
      }
    }],
  ])('AC-19404.1: 마감일지가 있는데 %s이면 칸을 바꾸기 전에 멈춘다(blocked · cellsMissing)', async (_name, change) => {
    const t = start({ days: [N3, N4], page: { days: { [N3]: { status: 'confirmed' } } } })
    const watch = eachDraw(change)
    await wait(60_000)
    watch.disconnect()
    expect(t.page.saves).toEqual([])
    expect(t.page.log.filter((l) => l.ev === 'input')).toEqual([])
    expect(reports(t.sent)).toEqual([expect.objectContaining({ s: 'blocked', days: 0, why: 'cellsMissing' })])
  }, 30_000)

  it('AC-19404.1: 마감일지가 없는 새 날은 상태 칸이 없어도 채운다', async () => {
    const t = start({ days: [N3], page: { days: {} } })
    const watch = eachDraw(() => {
      if (![...document.querySelectorAll('button')].some((b) => b.textContent === '마감일지 삭제')) statusSelect()?.remove()
    })
    await wait(60_000)
    watch.disconnect()
    expect(saved(t.page)).toEqual(both(N3))
  }, 30_000)

  it('AC-19404.8: ERP 자동 마감(steps 없음)은 지금 그대로다: 상태를 몰라도 멈추지 않는다', async () => {
    const t = start({ days: [N3], page: { days: { [N3]: { status: 'draft' } } }, options: { auto: true, skipConfirmed: true } })
    const watch = eachDraw(() => statusSelect()?.remove())
    await wait(60_000)
    watch.disconnect()
    expect(saved(t.page)).toEqual(both(N3))
  }, 30_000)
})

describe('AC-19404.3 멈추기(sskErpFillHalt)', () => {
  it('AC-19404.3: 칸을 채우는 중에 멈추면 그날의 두 저장까지 끝내고 멈춘다(report stopped, 저장하다 만 날 없음)', async () => {
    const t = start({ days: [N3, N4, N5], page: { saveMs: 1_000 } })
    await until(t.sent, `step:1:3:${N3}:fill`)
    win.sskErpFillHalt?.()
    await wait(60_000)
    expect(saved(t.page)).toEqual(both(N3))
    expect(reports(t.sent)).toEqual([expect.objectContaining({ s: 'stopped', days: 1, failed: 0 })])
    expect(t.sent.at(-1)).toBe('drop')
    expect(document.getElementById(HOST_ID)).toBeNull()
  })

  it('AC-19404.3: 두 저장 사이(업무일지 1을 저장한 뒤)에 멈춰도 업무일지 2까지 저장하고 멈춘다', async () => {
    const t = start({ days: [N3, N4], page: { saveMs: 3_000 } })
    for (let i = 0; i < 600 && t.page.saves.length === 0; i++) await wait(100)
    expect(saved(t.page)).toEqual([`w1 ${N3}`])
    win.sskErpFillHalt?.()
    win.sskErpFillHalt?.()
    await wait(60_000)
    expect(saved(t.page)).toEqual(both(N3))
    expect(reports(t.sent)).toEqual([expect.objectContaining({ s: 'stopped', days: 1 })])
  })

  it('AC-19404.3: 살펴보는 중에 멈추면 바로 stopped로 끝나고 아무 칸도 바꾸지 않는다', async () => {
    const t = start({ days: [N3, N4, N5], page: { loadMs: 1_000 } })
    await until(t.sent, `step:2:3:${N4}:scan`)
    const before = t.sent.length
    win.sskErpFillHalt?.()
    expect(t.sent.slice(before)).toEqual([expect.stringMatching(/^report:/), 'drop'])
    expect(reports(t.sent)[0]).toEqual({ s: 'stopped', days: 0, cells: 0, skipped: 0, failed: 0, missed: 0, why: 'none' })
    const n = t.sent.length
    await wait(60_000)
    expect(t.sent).toHaveLength(n)
    expect(t.page.saves).toEqual([])
    expect(t.page.log.filter((l) => l.ev === 'input')).toEqual([])
  })

  it('AC-19404.3: 화면이 다 그려지기 전(문서 준비 전)에 멈추면 시작하자마자 stopped로 끝난다', async () => {
    const ready = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading')
    const t = start()
    expect(t.sent).toEqual([])
    win.sskErpFillHalt?.()
    expect(t.sent).toEqual([])
    ready.mockReturnValue('interactive')
    window.dispatchEvent(new Event('DOMContentLoaded'))
    await wait(60_000)
    expect(reports(t.sent)).toEqual([expect.objectContaining({ s: 'stopped', days: 0 })])
    expect(t.page.saves).toEqual([])
  })

  it('AC-19404.3: 끝난 뒤 불러도 아무 일도 없다', async () => {
    const t = start({ days: [N3] })
    await wait(60_000)
    const n = t.sent.length
    win.sskErpFillHalt?.()
    await wait(60_000)
    expect(t.sent).toHaveLength(n)
    expect(reports(t.sent)).toEqual([expect.objectContaining({ s: 'done' })])
  })
})

describe('AC-19404.8 다른 길은 그대로', () => {
  it.each([
    ['ERP 자동 마감', { auto: true, skipConfirmed: true }],
    ['steps가 참이 아님', { auto: true, skipConfirmed: true, steps: 1 }],
  ])('AC-19404.8: %s은 걸음을 보내지 않고 멈추는 문도 두지 않는다. 신호는 running · idle · report: · drop뿐이다', async (_name, options) => {
    const t = start({ options })
    expect(win.sskErpFillHalt).toBeUndefined()
    await wait(60_000)
    expect(t.sent).toEqual(['running', 'idle', expect.stringMatching(/^report:/), 'drop'])
    expect(saved(t.page)).toEqual(both(N3, N4))
  })

  it.each([
    ['옵션 없음', undefined],
    ['auto가 아닌데 steps만', { steps: true }],
  ])('AC-19404.8: 사람이 여는 길(%s)은 승인을 기다리고 아무 신호도 보내지 않으며 멈추는 문이 없다', async (_name, options) => {
    const t = start({ options })
    await wait(60_000)
    expect(t.sent).toEqual([])
    expect(win.sskErpFillHalt).toBeUndefined()
    expect(t.page.saves).toEqual([])
    expect(document.getElementById(HOST_ID)).not.toBeNull()
  })
})
