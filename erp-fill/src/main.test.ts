// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://erp.minesolution.com/h/closing"}
// TASK-6 (spec erp-tab design.md 6-3 · 6-4): 쪽지 → 저절로 살펴보기 → 승인 → 하루씩 채우고 저장 → 끝 · 멈춤, 도우미 신호, 로그인 · 다른 화면을
// 시험용 ERP 화면(__tests__/erpPage.ts)으로 시험한다. 진짜 ERP 사이트에는 붙지 않는다. 숫자는 지어낸 것이다(환자 정보 없음)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ERP_URL, readFillJob } from '../../src/lib/erp/fillJob'
import { mountErpPage, type ErpPage, type ErpPageOptions } from './__tests__/erpPage'
import { CELLS, ETC_NAMES, EXPECTED, makeJob, without, type JobDay } from './__tests__/job'
import { HOST_ID } from './dock'
import { OPENING_MS, sskErpFillStart, startPage, WATCH_MS, type Signal } from './main'

// 뜻밖의 오류를 흉내 낼 때만 끼어든다(평소에는 진짜 erpday 그대로)
const hooks = vi.hoisted(() => ({ journal: null as (() => void) | null, draft: null as (() => void) | null, today: null as (() => void) | null }))
vi.mock('./erpday', async (importOriginal) => {
  const real = await importOriginal<typeof import('./erpday')>()
  return {
    ...real,
    readJournal(doc: Document) {
      hooks.journal?.()
      return real.readJournal(doc)
    },
    draftNotice(doc: Document) {
      hooks.draft?.()
      return real.draftNotice(doc)
    },
    todayOnly(doc: Document) {
      hooks.today?.()
      return real.todayOnly(doc)
    },
  }
})

const N2 = '2026-11-02'
const N3 = '2026-11-03'
const N4 = '2026-11-04'
const N5 = '2026-11-05'

/** 닫힌 그림자 뿌리는 화면에서 볼 수 없어, 만들 때 잡아 둔다 */
let shadows: { mode: string; root: ShadowRoot }[] = []
const attach = Element.prototype.attachShadow
let handle: { stop(): void } | null = null

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-10T10:00:00+09:00'))
  shadows = []
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) {
    const root = attach.call(this, init)
    shadows.push({ mode: init.mode, root })
    return root
  })
})

afterEach(() => {
  handle?.stop()
  handle = null
  hooks.journal = null
  hooks.draft = null
  hooks.today = null
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.useRealTimers()
  history.replaceState(null, '', '/h/closing')
})

const host = () => document.getElementById(HOST_ID)
const shadow = () => {
  const last = shadows[shadows.length - 1]
  if (!last || !last.root.host.isConnected) throw new Error('안내가 없다')
  return last.root
}
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const panel = () => shadow().querySelector<HTMLElement>('.panel') as HTMLElement
const title = () => text(shadow().querySelector('.pt'))
const cross = () => shadow().querySelector<HTMLButtonElement>('.x') as HTMLButtonElement
const lead = () => text(shadow().querySelector('.pb .lead'))
const lines = () => [...shadow().querySelectorAll('.pb p, .pb li')].map(text)
const actLabels = () => [...shadow().querySelectorAll('.pb .acts button')].map(text)
const act = (label: string) => {
  const found = [...shadow().querySelectorAll<HTMLButtonElement>('.pb .acts button')].find((b) => text(b) === label)
  if (!found) throw new Error(`[${label}] 단추가 없다: ${actLabels().join(', ')}`)
  return found
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
/** 눌린 저장(어느 저장 · 그날) */
const saved = (page: ErpPage) => page.saves.map((s) => `${s.which} ${s.date}`)
const both = (...days: string[]) => days.flatMap((d) => [`w1 ${d}`, `w2 ${d}`])

type StartOptions = { days?: (string | JobDay)[]; page?: ErpPageOptions | null; path?: string }
function start(o: StartOptions = {}) {
  history.replaceState(null, '', o.path ?? '/h/closing')
  const page = (o.page === null ? null : mountErpPage(document, { etcNames: ETC_NAMES, ...o.page })) as ErpPage
  const job = readFillJob(makeJob(o.days ?? [N3, N4]))
  if (!job) throw new Error('시험용 쪽지가 틀렸다')
  const signals: Signal[] = []
  const opened = vi.fn()
  handle = startPage(window, job, (word) => void signals.push(word), { open: opened })
  return { page, signals, opened }
}
/** 다 살펴볼 때까지 → [덮어쓰고 저장 시작] */
async function approve() {
  await wait(12_000)
  act('덮어쓰고 저장 시작').click()
}
/** 사람이 ERP 마감 일자를 바꾼 흉내(React 길: 기본 value 설정 함수 + input 이벤트) */
function pickDate(date: string) {
  const input = [...document.querySelectorAll<HTMLInputElement>('input.datepicker-input')].find((el) => el.getAttribute('aria-label') !== '연도 선택')
  if (!input) throw new Error('마감 일자 칸이 없다')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, date)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('AC-11417.1 AC-11417.2 저절로 살펴보기 → 확인', () => {
  const page: ErpPageOptions = { days: { [N4]: { status: 'draft', values: { TOTAL_FEE: '5', NEW_PATIENT: '1' } }, [N5]: { status: 'confirmed' } } }

  it('AC-11417.1: 마감일지 화면이면 누르지 않아도 살펴보기를 시작하고, 아무 칸도 바꾸지 않고 저장도 누르지 않는다', async () => {
    const t = start({ page, days: [{ date: N2, zero: true }, N3, N4, N5] })
    expect(title()).toBe('웹앱 숫자 채우기 · 살펴보는 중')
    expect(lines()).toContain('3일 중 0일')
    expect(actLabels()).toEqual(['그만두기'])
    expect(cross().hidden).toBe(true)
    await wait(2_500)
    expect(lines()).toContain('3일 중 1일')
    await wait(12_000)
    expect(t.page.log).toEqual([])
    expect(t.page.clicks).toEqual([])
    expect(t.page.saves).toEqual([])
    expect(t.page.changes).toEqual([])
    expect(t.signals).toEqual([])
    expect(title()).toBe('웹앱 숫자 채우기 · 확인')
    expect(lead()).toBe('11월 2일~5일 중 3일을 웹앱 숫자로 덮어쓰고 저장해요.')
    expect(lines()).toEqual(
      expect.arrayContaining([
        '샘플정형외과의원 숫자예요. 이 ERP 화면이 같은 병원인지 확인해 주세요.',
        '새로 채울 날 1일',
        '이미 적어 둔 날 2일 — 작성중 1일 · 확정 1일 (11/4 · 11/5 확정)',
        '진료 0건이라 건너뛸 날 1일 (11/2)',
      ]),
    )
    expect(actLabels()).toEqual(['닫기', '덮어쓰고 저장 시작'])
    expect(cross().hidden).toBe(false)
  })

  it('AC-11417.1: 업무일지 2 탭이 열려 있으면 1 탭만 누르고 본다', async () => {
    const t = start({ page: { tab: 'w2' }, days: [N3] })
    await wait(8_000)
    expect(title()).toBe('웹앱 숫자 채우기 · 확인')
    expect(t.page.clicks).toEqual(['closing-tab-w1'])
  })

  it('AC-11417.1: 화면이 아직 그날을 불러오는 중이면 다 불러온 뒤에 날짜를 바꾸기 시작한다', async () => {
    const t = start({ page: { loadMs: 1_500 }, days: [N3] })
    pickDate('2026-11-08')
    await wait(1_400)
    expect(t.page.date()).toBe('2026-11-08')
    await wait(700)
    expect(t.page.date()).toBe(N3)
  })

  it('AC-11417.1: 모두 진료 0건이면 열지 않고 채울 날이 없다고 알린다', async () => {
    const t = start({ days: [{ date: N2, zero: true }, { date: N3, zero: true }] })
    await wait(1_000)
    expect(lead()).toBe('11월 2일~3일에는 채울 날이 없어요.')
    expect(actLabels()).toEqual(['닫기'])
    expect(t.page.date()).toBe('2026-11-09')
  })

  it('AC-11417.7: [그만두기]면 곧바로 닫히고 쪽지를 지우라고 알리며, 그 뒤로 날짜도 칸도 바꾸지 않는다', async () => {
    const t = start({ days: [N3, N4] })
    await wait(800)
    expect(t.page.date()).toBe(N3)
    act('그만두기').click()
    expect(host()).toBeNull()
    expect(t.signals).toEqual(['drop'])
    await wait(20_000)
    expect(t.page.date()).toBe(N3)
    expect(t.page.saves).toEqual([])
    expect(host()).toBeNull()
  })
})

describe('AC-11417.3 덮어쓰고 저장', () => {
  it('AC-11417.3: 날마다 채우고 전체 저장 → 일일 상세 저장을 확인한 뒤 다음 날로 간다. 값이 있는 칸만 바꾸고 상태는 그대로다', async () => {
    const hand = { offDuty: '홍길동', 'EXP:cash': '7000', REFUND: '99', NEW_PATIENT: '1', STATUS: 'confirmed' }
    const t = start({
      page: { days: { [N4]: { status: 'confirmed', values: hand } } },
      days: [N3, { date: N4, values: without('REFUND') }, { date: N5, zero: true }],
    })
    await approve()
    await wait(0)
    expect(title()).toBe('웹앱 숫자 채우기 · 저장 중')
    expect(lead()).toBe('2일 중 0일 저장했어요.')
    expect(lines()).toContain('지금: 11월 3일 채우는 중')
    expect(actLabels()).toEqual(['멈추기'])
    expect(cross().hidden).toBe(true)
    expect(t.signals).toEqual(['running'])
    await wait(20_000)
    expect(saved(t.page)).toEqual(both(N3, N4))
    for (const [code, value] of Object.entries(EXPECTED)) {
      expect(t.page.saves[0].state[code], code).toBe(value)
      expect(t.page.saves[3].state[code], code).toBe(code === 'REFUND' ? '99' : value)
    }
    expect(t.page.saves[3].state).toMatchObject({ offDuty: '홍길동', 'EXP:cash': '7000', STATUS: 'confirmed' })
    expect(t.page.log.some((x) => !(x.key in EXPECTED))).toBe(false)
    // 누른 단추는 두 저장뿐(탭은 이미 1 탭), 상태 select는 바뀌지 않았다
    expect(t.page.clicks).toEqual(['전체 저장', '일일 상세 저장', '전체 저장', '일일 상세 저장'])
    expect(t.page.changes).toEqual([])
    expect(title()).toBe('웹앱 숫자 채우기 · 끝')
    expect(lead()).toBe('2일을 웹앱 숫자로 저장했어요.')
    expect(lines()).toContain('건너뛴 날 1일 — 진료 0건 (11/5)')
    expect(t.signals).toEqual(['running', 'idle'])
  })

  it('AC-11417.10: 치료사별 입력 줄 · 잠긴 칸은 그대로 두고 나머지를 저장하며, 끝 안내에 그 칸 이름 · 까닭 · 날짜가 나온다', async () => {
    const t = start({ page: { therapistRows: true, lockedKeys: ['NEW_PATIENT'] }, days: [N3, N4] })
    await approve()
    await wait(20_000)
    expect(saved(t.page)).toEqual(both(N3, N4))
    expect(t.page.saves[0].state.NEW_PATIENT).toBe('')
    expect(t.page.saves[0].state.TOTAL_FEE).toBe(EXPECTED.TOTAL_FEE)
    expect(title()).toBe('웹앱 숫자 채우기 · 끝')
    expect(lines().filter((line) => line.startsWith('넣지 못한 칸')).sort()).toEqual([
      '넣지 못한 칸 — 치료현황 도수치료: 치료사별로 적는 줄이라 그대로 뒀어요 (11/3 · 11/4)',
      '넣지 못한 칸 — 치료현황 충격파(체충): 치료사별로 적는 줄이라 그대로 뒀어요 (11/3 · 11/4)',
      '넣지 못한 칸 — 환자현황 신환: 잠긴 칸이라 그대로 뒀어요 (11/3 · 11/4)',
    ])
    expect(lines()).toContain('이 칸은 ERP에서 직접 확인해 주세요.')
  })

  it('AC-11417.3: 넣을 숫자가 하나도 없는 날은 열지도 저장하지도 않고 끝 안내에 적는다(빈 마감일지가 생기지 않게)', async () => {
    const t = start({ days: [N3, { date: N4, values: CELLS.map(() => null) }] })
    await approve()
    await wait(20_000)
    expect(saved(t.page)).toEqual(both(N3))
    expect(lines()).toContain('건너뛴 날 1일 — 넣을 숫자 없음 (11/4)')
  })

  it('AC-11417.3: 2 저장 뒤 ERP가 다시 불러오는 동안은 다음 날로 가지 않는다(느린 화면에서도 두 날 모두 그날에 저장)', async () => {
    const t = start({ page: { loadMs: 1_200, saveMs: 900 }, days: [N3, N4] })
    await approve()
    await wait(30_000)
    expect(saved(t.page)).toEqual(both(N3, N4))
    expect(t.page.saves.map((s) => s.state.NEW_PATIENT)).toEqual(['7', '7', '7', '7'])
  })
})

describe('AC-11417.4 멈추는 경우', () => {
  it('AC-11417.4: 채우는 도중 ERP 안내 창이 뜨면 다음 날을 저장하지 않고 멈추고, 창을 닫고 [이어서 하기]면 남은 날부터 간다', async () => {
    let page: ErpPage | null = null
    const t = start({
      page: {
        saveResult: (which, date) => {
          if (which === 'w2' && date === N3) page?.showDialog()
          return 'ok'
        },
      },
    })
    page = t.page
    await approve()
    await wait(20_000)
    expect(saved(t.page)).toEqual(both(N3))
    expect(title()).toBe('웹앱 숫자 채우기 · 멈춤')
    expect(lead()).toBe('ERP 화면에 안내 창이 떠서 멈췄어요.')
    expect(lines()).toContain('1일 저장했어요. 남은 1일은 하지 않았어요.')
    expect(actLabels()).toEqual(['닫기', '이어서 하기'])
    expect(t.signals).toEqual(['running', 'idle'])
    // ERP 안내 창의 단추는 누르지 않는다
    expect(t.page.clicks.every((c) => ['전체 저장', '일일 상세 저장'].includes(c))).toBe(true)
    // ERP 창을 Esc로 닫다가 쪽지까지 버리지 않는다
    escape()
    expect(panel().hidden).toBe(false)
    expect(t.signals).toEqual(['running', 'idle'])

    document.querySelector('.dialog-overlay')?.remove()
    act('이어서 하기').click()
    await wait(20_000)
    expect(saved(t.page)).toEqual(both(N3, N4))
    expect(lead()).toBe('2일을 웹앱 숫자로 저장했어요.')
    expect(t.signals).toEqual(['running', 'idle', 'running', 'idle'])
  })

  it('AC-11417.4: 살펴보는 중 안내 창이 있으면 확인으로 가지 않고 멈추고, [이어서 하기]면 다시 살펴본다', async () => {
    const t = start()
    t.page.showDialog()
    await wait(12_000)
    expect(lead()).toBe('ERP 화면에 안내 창이 떠서 멈췄어요.')
    expect(lines()).toContain('0일 저장했어요. 남은 2일은 하지 않았어요.')
    document.querySelector('.dialog-overlay')?.remove()
    act('이어서 하기').click()
    await wait(12_000)
    expect(lead()).toBe('11월 3일~4일 중 2일을 웹앱 숫자로 덮어쓰고 저장해요.')
    expect(t.page.saves).toEqual([])
    expect(t.signals).toEqual([])
  })

  it.each<[string, ErpPageOptions, string, string[]]>([
    ['업무일지 2 저장 줄 없음', { noSaveBar: true }, '업무일지 2 저장 줄이 없어 멈췄어요.', ['닫기', '이어서 하기']],
    ['읽기 전용(본사 열람)', { readOnly: true }, '이 화면은 읽기 전용이라 저장할 수 없어요(본사 열람 등).', ['닫기']],
    ['저장 단추 둘', { saveButtons: { w1: 2 } }, 'ERP 저장 단추를 찾지 못해 멈췄어요.', ['닫기']],
  ])('AC-11417.4: %s이면 살펴보기에서 멈추고 아무것도 바꾸지 않는다', async (_name, page, what, buttons) => {
    const t = start({ page })
    await wait(12_000)
    expect(lead()).toBe(what)
    expect(actLabels()).toEqual(buttons)
    expect(t.page.log).toEqual([])
    expect(t.page.saves).toEqual([])
  })

  it('AC-11417.4: 오늘만 여는 계정이면 날마다 30초씩 기다리지 않고 바로 알린다', async () => {
    const t = start({ page: { date: '2026-11-10', todayOnly: true } })
    await wait(1_500)
    expect(lead()).toBe('이 계정은 오늘 마감일지만 열 수 있어 채울 수 없어요.')
    expect(actLabels()).toEqual(['닫기'])
    expect(t.page.log).toEqual([])
    expect(t.page.saves).toEqual([])
  })

  it('AC-11417.4: 저장하는 사이 마감 일자가 바뀌면 다음 저장 전에 멈추고 바뀐 날에는 저장하지 않으며, [이어서 하기]는 그날부터 간다', async () => {
    let moved = false
    const t = start({
      days: [N3, N4, N5],
      page: {
        saveResult: (which, date) => {
          if (which === 'w1' && date === N4 && !moved) {
            moved = true
            pickDate(N2)
          }
          return 'ok'
        },
      },
    })
    await approve()
    await wait(30_000)
    expect(saved(t.page)).toEqual([...both(N3), `w1 ${N4}`])
    expect(lead()).toBe('채우는 동안 ERP 마감 일자가 바뀌어 멈췄어요.')
    act('이어서 하기').click()
    await wait(30_000)
    expect(saved(t.page)).toEqual([...both(N3), `w1 ${N4}`, ...both(N4, N5)])
    expect(t.page.saves.some((s) => s.date === N2)).toBe(false)
    expect(lead()).toBe('3일을 웹앱 숫자로 저장했어요.')
  })

  it('AC-11417.4: ERP에 없는 칸이 있으면 그날 칸을 하나도 바꾸지 않고 멈추고, 못 찾은 칸 이름을 보인다', async () => {
    const t = start({ page: { etcNames: ['기타1', ETC_NAMES[1], ETC_NAMES[2], ETC_NAMES[3]] } })
    await approve()
    await wait(10_000)
    expect(lead()).toBe('ERP 화면에서 찾지 못한 칸이 4개 있어 멈췄어요.')
    expect(lines().some((l) => l.endsWith('못 찾은 칸: 치료별 건수 크라이오 · 치료별 매출 크라이오'))).toBe(true)
    expect(actLabels()).toEqual(['닫기'])
    expect(t.page.log).toEqual([])
    expect(t.page.saves).toEqual([])
    expect(t.signals).toEqual(['running', 'idle'])
  })

  it('AC-11417.4: 채우다가 뜻밖의 오류가 나면 그때까지의 결과와 함께 멈춘다', async () => {
    const t = start({ days: [N3, N4, N5] })
    await wait(12_000)
    let n = 0
    hooks.draft = () => {
      n += 1
      if (n === 2) throw new Error('뜻밖')
    }
    act('덮어쓰고 저장 시작').click()
    await wait(30_000)
    expect(saved(t.page)).toEqual(both(N3))
    expect(lead()).toBe('채우다가 뜻밖의 문제가 생겨 멈췄어요.')
    expect(lines()).toContain('1일 저장했어요. 남은 2일은 하지 않았어요.')
    expect(actLabels()).toEqual(['닫기'])
    expect(t.signals).toEqual(['running', 'idle'])
  })

  it.each(['today', 'journal'] as const)('AC-11417.4: 살펴보다가 뜻밖의 오류가 나도(%s) 살펴보는 중으로 굳지 않고 멈춤 안내다', async (at) => {
    const t = start()
    hooks[at] = () => {
      throw new Error('뜻밖')
    }
    await wait(8_000)
    expect(lead()).toBe('채우다가 뜻밖의 문제가 생겨 멈췄어요.')
    expect(t.page.saves).toEqual([])
  })
})

describe('AC-11417.5 AC-11417.9 저장 못 한 날 · 건너뛴 날', () => {
  it('AC-11417.5 AC-11417.9: 되살린 입력이 있는 날은 건드리지 않고 건너뛰고, 저장 오류 · 못 불러온 날은 저장 못 한 날이며 나머지는 저장한다', async () => {
    const t = start({
      days: [N2, N3, N4, N5],
      page: {
        days: { [N3]: { draftNotice: true, values: { NEW_PATIENT: '1' } }, [N5]: { loadError: true } },
        saveResult: (which, date) => (which === 'w1' && date === N4 ? 'error' : 'ok'),
      },
    })
    await approve()
    await wait(30_000)
    expect(saved(t.page)).toEqual([...both(N2), `w1 ${N4}`])
    expect(t.page.clicks).not.toContain('되살린 입력 버리기')
    expect(lead()).toBe('1일을 웹앱 숫자로 저장했어요.')
    expect(lines()).toEqual(
      expect.arrayContaining([
        '건너뛴 날 1일 — 저장하지 않은 입력이 남은 날 (11/3)',
        '이 창에서 그날을 열어 [되살린 입력 버리기]를 누른 뒤, 웹앱에서 그날만 골라 다시 채워 주세요.',
        '저장 못 한 날 2일',
        '11/4: ERP가 업무일지 1 저장 오류를 알렸어요.',
        '11/5: ERP가 그날을 불러오지 못했어요.',
      ]),
    )
  })

  it('AC-11417.5: 저장했다는 답이 30초 안에 없으면 그날만 저장 못 한 날이고 다음 날로 간다', async () => {
    const t = start({ page: { saveResult: (which, date) => (which === 'w2' && date === N3 ? 'never' : 'ok') } })
    await approve()
    await wait(60_000)
    expect(saved(t.page)).toEqual(both(N3, N4))
    expect(lines().some((l) => l.startsWith('저장 못 한 날 1일 — 11/3: ERP가 업무일지 2를 저장했다는 답을 주지 않았어요(업무일지 1은 저장됨).'))).toBe(true)
  })
})

describe('AC-11417.6 [멈추기] · [이어서 하기]', () => {
  it('AC-11417.6: [멈추기]면 지금 날을 저장까지 끝내고 멈추고, [이어서 하기]는 다시 묻지 않고 남은 날부터 간다', async () => {
    const t = start({ days: [N2, N3, N4] })
    await approve()
    await wait(500)
    act('멈추기').click()
    expect(actLabels()).toEqual(['멈추는 중…'])
    await wait(20_000)
    expect(saved(t.page)).toEqual(both(N2))
    expect(lead()).toBe('멈췄어요. 1일 저장했어요.')
    expect(lines()).toContain('남은 날 2일 (11/3 · 11/4)')
    expect(actLabels()).toEqual(['닫기', '이어서 하기'])
    expect(t.signals).toEqual(['running', 'idle'])
    act('이어서 하기').click()
    await wait(0)
    expect(lead()).toBe('3일 중 1일 저장했어요.')
    expect(t.signals).toEqual(['running', 'idle', 'running'])
    await wait(20_000)
    expect(saved(t.page)).toEqual(both(N2, N3, N4))
    expect(lead()).toBe('3일을 웹앱 숫자로 저장했어요.')
  })
})

describe('AC-11417.7 닫기 · 떠나기 · 돌아오기', () => {
  it('AC-11417.7: 끝 안내의 [닫기]면 안내가 사라지고 drop을 한 번 알리며, 돌아다녀도 다시 나오지 않는다', async () => {
    const t = start({ days: [N3] })
    await approve()
    await wait(10_000)
    act('닫기').click()
    expect(host()).toBeNull()
    expect(t.signals).toEqual(['running', 'idle', 'drop'])
    history.pushState(null, '', '/h/dashboard')
    await wait(WATCH_MS * 3)
    history.pushState(null, '', '/h/closing')
    await wait(10_000)
    expect(host()).toBeNull()
    expect(t.signals).toHaveLength(3)
  })

  it('AC-11417.7: 확인 안내에서 [닫기] · × · Esc면 아무 칸도 바꾸지 않고 drop이다', async () => {
    for (const how of [() => act('닫기').click(), () => cross().click(), escape]) {
      const t = start({ days: [N3] })
      await wait(5_000)
      expect(title()).toBe('웹앱 숫자 채우기 · 확인')
      how()
      expect(host()).toBeNull()
      expect(t.signals).toEqual(['drop'])
      expect(t.page.log).toEqual([])
      expect(t.page.saves).toEqual([])
      document.body.replaceChildren()
    }
  })

  it('AC-11417.7: 살펴보는 중 · 채우는 중에는 Esc로 닫히지 않고, ERP 화면은 그 키를 그대로 받는다', async () => {
    const t = start({ days: [N3] })
    escape()
    expect(panel().hidden).toBe(false)
    await approve()
    await wait(300)
    escape()
    expect(title()).toBe('웹앱 숫자 채우기 · 저장 중')
    expect(t.page.keys).toEqual(['Escape', 'Escape'])
    await wait(10_000)
    expect(saved(t.page)).toEqual(both(N3))
  })

  it('AC-11417.7 AC-11417.8: 채우는 도중 화면 안 이동으로 떠나면 idle을 알리고 더 저장하지 않으며, 돌아오면 살펴보기부터 다시 한다', async () => {
    const t = start({ days: [N2, N3, N4, N5] })
    await approve()
    await wait(3_000)
    const before = t.page.saves.length
    expect(before).toBeGreaterThan(0)
    history.pushState(null, '', '/h/closing-calendar')
    t.page.root.remove()
    await wait(WATCH_MS)
    expect(t.signals).toEqual(['running', 'idle'])
    expect(lead()).toBe('마감일지 화면을 열면 이어 가요.')
    await wait(30_000)
    expect(t.page.saves).toHaveLength(before)

    history.pushState(null, '', '/h/closing')
    const back = mountErpPage(document, { etcNames: ETC_NAMES })
    await wait(WATCH_MS)
    expect(title()).toBe('웹앱 숫자 채우기 · 살펴보는 중')
    await wait(15_000)
    expect(title()).toBe('웹앱 숫자 채우기 · 확인')
    expect(back.saves).toEqual([])
    expect(back.log).toEqual([])
    expect(t.signals).toEqual(['running', 'idle'])
    expect(document.querySelectorAll(`#${HOST_ID}`)).toHaveLength(1)
  })

  it('AC-11417.7: 채우는 도중 다른 사이트 · 새로고침으로 떠나면 그 자리에서 그만두고, 뒤로 가기로 그대로 되살아나도 살펴보기부터 다시 한다', async () => {
    const t = start({ days: [N2, N3, N4, N5] })
    await approve()
    await wait(3_000)
    const before = t.page.saves.length
    window.dispatchEvent(new Event('pagehide'))
    expect(t.signals).toEqual(['running', 'idle'])
    await wait(WATCH_MS)
    expect(title()).toBe('웹앱 숫자 채우기 · 살펴보는 중')
    await wait(15_000)
    expect(title()).toBe('웹앱 숫자 채우기 · 확인')
    expect(t.page.saves).toHaveLength(before)
    expect(t.signals).toEqual(['running', 'idle'])
  })

  it('AC-11417.7: 0.5초 사이에 떠났다 돌아와도 안내가 저장 중으로 굳지 않고 살펴보기부터 다시 한다', async () => {
    const t = start({ days: [N3, N4], page: { saveMs: 20 } })
    await approve()
    await wait(2_000)
    // 다음 보기(0.5초) 전에 잠깐 다른 주소였다가 돌아온다
    history.pushState(null, '', '/h/closing-calendar')
    await wait(120)
    history.pushState(null, '', '/h/closing')
    await wait(60_000)
    expect(title()).not.toBe('웹앱 숫자 채우기 · 저장 중')
    expect(t.signals.filter((s) => s === 'running')).toHaveLength(t.signals.filter((s) => s === 'idle').length)
  })
})

describe('AC-11417.8 로그인 화면 · 다른 화면', () => {
  it('AC-11417.8: 로그인 화면이면 안내만 있고 로그인 칸은 찾지도 읽지도 바꾸지도 않는다. 로그인해 마감일지가 열리면 살펴보기를 시작한다', async () => {
    const id = document.createElement('input')
    const pw = document.createElement('input')
    pw.type = 'password'
    const touched: string[] = []
    for (const el of [id, pw]) {
      Object.defineProperty(el, 'value', {
        get: () => {
          touched.push('읽음')
          return ''
        },
        set: () => void touched.push('씀'),
      })
      for (const ev of ['input', 'change', 'focus']) el.addEventListener(ev, () => touched.push(ev))
    }
    const form = document.createElement('form')
    form.append(id, pw)
    document.body.append(form)
    const t = start({ path: '/login', page: null, days: [N3] })
    expect(title()).toBe('웹앱 숫자 채우기')
    expect(lines()).toEqual(['로그인하면 이어 가요.', '샘플정형외과의원 숫자예요. ERP도 같은 병원으로 로그인해 주세요.'])
    expect(actLabels()).toEqual([])
    // 로그인하다 누른 Esc로 쪽지를 버리지 않는다
    escape()
    await wait(5_000)
    expect(lines()).toContain('로그인하면 이어 가요.')
    expect(touched).toEqual([])
    expect(t.signals).toEqual([])

    form.remove()
    history.pushState(null, '', '/h/closing')
    mountErpPage(document, { etcNames: ETC_NAMES })
    await wait(WATCH_MS)
    expect(title()).toBe('웹앱 숫자 채우기 · 살펴보는 중')
  })

  it.each(['/h/closing-calendar', '/h/closing-daily', '/h/dashboard', '/h/closing/x', '/'])('AC-11417.8: %s이면 [마감일지 열기]가 있는 안내다', async (path) => {
    const t = start({ path, page: null })
    expect(lines()).toEqual(['마감일지 화면을 열면 이어 가요.'])
    act('마감일지 열기').click()
    expect(t.opened).toHaveBeenCalledTimes(1)
    cross().click()
    expect(host()).toBeNull()
    expect(t.signals).toEqual(['drop'])
  })

  it('AC-11417.8: 마감일지 주소인데 아직 화면이 안 그려졌으면 기다렸다가 시작하고, 10초 넘게 안 그려지면 [마감일지 열기]를 보인다', async () => {
    start({ page: null, days: [N3] })
    expect(panel().hidden).toBe(true)
    await wait(3_000)
    expect(panel().hidden).toBe(true)
    await wait(OPENING_MS)
    expect(lead()).toBe('마감일지 화면을 열면 이어 가요.')
    mountErpPage(document, { etcNames: ETC_NAMES })
    await wait(WATCH_MS)
    expect(title()).toBe('웹앱 숫자 채우기 · 살펴보는 중')
  })
})

describe('AC-11417.1 AC-11419.1 안내 틀', () => {
  it('AC-11419.1: 닫힌 그림자 뿌리라 ERP 화면 쪽 프로그램이 안내 속을 볼 수 없고, ERP 뿌리 밖에 하나만 붙는다', () => {
    const t = start()
    expect(HOST_ID).toBe('erp-fill-host')
    expect(shadows.map((s) => s.mode)).toEqual(['closed'])
    expect(host()?.shadowRoot).toBeNull()
    expect(t.page.root.contains(host())).toBe(false)
    expect(document.querySelectorAll(`#${HOST_ID}`)).toHaveLength(1)
  })

  it('AC-11417.1: ERP가 화면을 다시 그리며 안내를 떼어 내면 0.5초 안에 다시 붙인다', async () => {
    start()
    host()?.remove()
    await wait(WATCH_MS)
    expect(host()).not.toBeNull()
    expect(panel().hidden).toBe(false)
  })

  it('AC-11419.1: 도는 동안 브라우저 저장소 · 쿠키에 아무것도 남기지 않는다', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem')
    const cookie = vi.spyOn(Document.prototype, 'cookie', 'set')
    start({ days: [N3] })
    await approve()
    await wait(10_000)
    expect(title()).toBe('웹앱 숫자 채우기 · 끝')
    expect(set).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
  })
})

describe('AC-11417.1 sskErpFillStart: 도우미가 부르는 문', () => {
  /** 맨 위 창 · 주소 · 문서 준비만 바꿔 끼운 창 */
  function fakeWindow(o: { origin?: string; top?: 'other'; readyState?: DocumentReadyState } = {}) {
    const events = new EventTarget()
    const add = vi.fn((type: string, fn: EventListener, opts?: AddEventListenerOptions) => events.addEventListener(type, fn, opts))
    const win = Object.create(window) as Window
    Object.defineProperties(win, {
      top: { value: o.top ? {} : win },
      location: { value: { origin: o.origin ?? 'https://erp.minesolution.com', pathname: '/login' } },
      document: { value: new Proxy(document, { get: (d, k) => (k === 'readyState' ? (o.readyState ?? 'complete') : bound(d, k)) }) },
      addEventListener: { value: add },
      setInterval: { value: window.setInterval.bind(window) },
      clearInterval: { value: window.clearInterval.bind(window) },
    })
    return { win, ready: () => events.dispatchEvent(new Event('DOMContentLoaded')) }
  }
  function bound(d: Document, k: string | symbol): unknown {
    const value = Reflect.get(d, k, d) as unknown
    return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(d) : value
  }

  it('AC-11417.1: 맞는 쪽지면 안내를 만든다', () => {
    sskErpFillStart(makeJob([N3]), () => {}, fakeWindow().win)
    expect(host()).not.toBeNull()
  })

  it.each<[string, unknown]>([
    ['없음', undefined],
    ['null', null],
    ['모르는 열쇠가 더 있음', { ...makeJob([N3]), extra: 1 }],
    ['판이 다름', { ...makeJob([N3]), v: 2 }],
  ])('AC-11417.1: 쪽지가 틀리면(%s) 아무것도 그리지 않는다', (_name, raw) => {
    sskErpFillStart(raw, () => {}, fakeWindow().win)
    expect(shadows).toEqual([])
    expect(host()).toBeNull()
  })

  it('AC-11417.3: 한 문서에 두 번 넣어도 채우기는 하나만 돈다(두 번 채우고 저장하지 않게)', async () => {
    sskErpFillStart(makeJob([N3]), () => {}, fakeWindow().win)
    sskErpFillStart(makeJob([N4]), () => {}, fakeWindow().win)
    await wait(WATCH_MS * 2)
    expect(shadows).toHaveLength(1)
    expect(document.querySelectorAll(`#${HOST_ID}`)).toHaveLength(1)
  })

  it('AC-11419.1: ERP 주소가 아니거나 맨 위 창이 아니면 아무것도 하지 않는다', () => {
    sskErpFillStart(makeJob([N3]), () => {}, fakeWindow({ origin: 'https://example.com' }).win)
    sskErpFillStart(makeJob([N3]), () => {}, fakeWindow({ origin: 'http://erp.minesolution.com' }).win)
    sskErpFillStart(makeJob([N3]), () => {}, fakeWindow({ top: 'other' }).win)
    expect(host()).toBeNull()
    expect(new URL(ERP_URL).origin).toBe('https://erp.minesolution.com')
  })

  it('AC-11417.1: 문서가 아직 없을 때(document_start) 불려도 문서가 준비된 뒤 시작한다', () => {
    const w = fakeWindow({ readyState: 'loading' })
    sskErpFillStart(makeJob([N3]), () => {}, w.win)
    expect(host()).toBeNull()
    w.ready()
    expect(host()).not.toBeNull()
  })

  it('AC-11417.7: 신호를 받을 함수가 없거나 던져도 안내는 그대로 돈다', () => {
    for (const channel of [undefined, 'x', () => { throw new Error('끊김') }]) {
      sskErpFillStart(makeJob([N3]), channel, fakeWindow().win)
      cross().click()
      expect(host()).toBeNull()
    }
  })
})
