// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://erp.minesolution.com/h/closing"}
// TASK-3 (spec erp-auto design.md 8절): ERP 자동 마감 트레이가 넣는 auto 쪽지. 살펴본 뒤 [덮어쓰고 저장 시작] 없이 채우고, 끝나면 report: 하나 → drop,
// 쪽지 하나는 한 번만, 끊기면 다시 살펴보지 않고 알림, 확정된 날은 건너뜀(skipConfirmed), 병원 줄 대신 auto 판 글. 숫자는 지어낸 것이다(환자 정보 없음)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFillJob } from '../../src/lib/erp/fillJob'
import { mountErpPage, type ErpPage, type ErpPageOptions } from './__tests__/erpPage'
import { CELLS, ETC_NAMES, makeJob, type JobDay } from './__tests__/job'
import { HOST_ID } from './dock'
import { AUTO_TEXT, REPORT_WHY, sskErpFillStart, startPage, WATCH_MS, type Report } from './main'
import { runRange } from './range'
import type { RangeDeps } from './range'

const N3 = '2026-11-03'
const N4 = '2026-11-04'
const N5 = '2026-11-05'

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
  document.body.replaceChildren()
  delete (window as Window & { sskErpFillUsed?: unknown }).sskErpFillUsed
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
const lines = () => [...shadow().querySelectorAll('.pb p, .pb li')].map(text)
const actLabels = () => [...shadow().querySelectorAll('.pb .acts button')].map(text)
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const saved = (page: ErpPage) => page.saves.map((s) => `${s.which} ${s.date}`)
const both = (...days: string[]) => days.flatMap((d) => [`w1 ${d}`, `w2 ${d}`])

type StartOptions = { days?: (string | JobDay)[]; page?: ErpPageOptions | null; path?: string; skipConfirmed?: boolean }
function start(o: StartOptions = {}) {
  history.replaceState(null, '', o.path ?? '/h/closing')
  const page = (o.page === null ? null : mountErpPage(document, { etcNames: ETC_NAMES, ...o.page })) as ErpPage
  const job = readFillJob(makeJob(o.days ?? [N3, N4], { hospital: 'ERP 자동 마감', source: 'uisarang' }))
  if (!job) throw new Error('시험용 쪽지가 틀렸다')
  const sent: string[] = []
  handle = startPage(window, job, (word) => void sent.push(word), {
    open: vi.fn(),
    auto: { skipConfirmed: o.skipConfirmed ?? false, report: (text) => void sent.push(text) },
  })
  return { page, sent }
}
/** 보낸 것 중 report: 하나를 푼다 */
function reportOf(sent: string[]): Report {
  const reports = sent.filter((s) => s.startsWith('report:'))
  expect(reports).toHaveLength(1)
  return JSON.parse(reports[0].slice('report:'.length)) as Report
}

describe('AC-17013.1 auto: 승인 없이 채우고 쪽지는 한 번만', () => {
  it('AC-17013.1: 살펴본 뒤 [덮어쓰고 저장 시작] 없이 채우고 저장하며, 끝나면 report: 뒤 drop을 보내고 안내를 뗀다', async () => {
    const t = start()
    await wait(30_000)
    expect(saved(t.page)).toEqual(both(N3, N4))
    expect(t.sent[0]).toBe('running')
    expect(t.sent.slice(-2)[1]).toBe('drop')
    expect(t.sent.slice(-2)[0]).toMatch(/^report:/)
    expect(t.sent.filter((s) => s === 'drop')).toHaveLength(1)
    expect(host()).toBeNull()
    // 끝난 뒤에는 더 아무것도 하지 않는다
    const before = t.sent.length
    await wait(30_000)
    expect(t.sent).toHaveLength(before)
    expect(saved(t.page)).toEqual(both(N3, N4))
  })

  it('AC-17013.1: 같은 쪽지로 둘째 쪽이 열려도 아무것도 안 함(쪽 안 기억). 다른 쪽지는 돈다', async () => {
    history.replaceState(null, '', '/h/closing')
    const page = mountErpPage(document, { etcNames: ETC_NAMES })
    const job = makeJob([N3], { id: 'auto-20261110-abcd1234', hospital: 'ERP 자동 마감', source: 'uisarang' })
    const first: string[] = []
    sskErpFillStart(job, (w: string) => void first.push(w), { auto: true, skipConfirmed: true })
    await wait(30_000)
    expect(first.filter((s) => s.startsWith('report:'))).toHaveLength(1)
    expect(saved(page)).toEqual(both(N3))
    expect(host()).toBeNull()

    const second: string[] = []
    sskErpFillStart(job, (w: string) => void second.push(w), { auto: true, skipConfirmed: true })
    await wait(30_000)
    expect(second).toEqual([])
    expect(host()).toBeNull()
    expect(saved(page)).toEqual(both(N3))

    const other: string[] = []
    sskErpFillStart({ ...job, id: 'auto-20261110-zzzz9999' }, (w: string) => void other.push(w), { auto: true, skipConfirmed: true })
    await wait(30_000)
    expect(other.filter((s) => s.startsWith('report:'))).toHaveLength(1)
  })

  it('AC-17013.1: 채우는 중에 화면을 떠나면(lost) 다시 살펴보지 않고 report:{s:"elsewhere"} 뒤 drop이고, 돌아와도 다시 하지 않는다', async () => {
    const t = start({ days: [N3, N4, N5], page: { saveMs: 3_000 } })
    for (let i = 0; i < 60 && !t.sent.includes('running'); i++) await wait(500)
    expect(t.sent).toContain('running')
    expect(t.page.saves.length).toBeLessThan(6)
    history.replaceState(null, '', '/h/other')
    await wait(WATCH_MS * 4)
    const report = reportOf(t.sent)
    expect(report.s).toBe('elsewhere')
    expect(t.sent[t.sent.length - 1]).toBe('drop')
    const n = t.page.saves.length
    history.replaceState(null, '', '/h/closing')
    await wait(30_000)
    expect(t.page.saves).toHaveLength(n)
    expect(t.sent.filter((s) => s.startsWith('report:'))).toHaveLength(1)
  })

  it('AC-17013.1: 사람 길(옵션 없음)은 그대로: sskErpFillStart 두 인자면 승인을 기다리고 report:를 보내지 않는다', async () => {
    history.replaceState(null, '', '/h/closing')
    const page = mountErpPage(document, { etcNames: ETC_NAMES })
    const sent: string[] = []
    sskErpFillStart(makeJob([N3]), (w: string) => void sent.push(w))
    await wait(30_000)
    expect(actLabels()).toContain('덮어쓰고 저장 시작')
    expect(page.saves).toEqual([])
    expect(sent).toEqual([])
  })
})

describe('AC-17013.2 report: 하나 — 상태 · 셈 · 정해 둔 까닭', () => {
  it('AC-17013.2: 다 채우면 {s:done, days, cells, skipped, failed, missed, why:none}이고 칸 값 · 병원 이름 · 화면 글은 없다', async () => {
    const t = start({ days: [N3, N4, { date: N5, zero: true }] })
    await wait(30_000)
    const report = reportOf(t.sent)
    expect(report).toEqual({ s: 'done', days: 2, cells: CELLS.length * 2, skipped: 1, failed: 0, missed: 0, why: 'none' })
    const raw = t.sent.find((s) => s.startsWith('report:')) as string
    expect(raw).not.toContain('ERP 자동 마감')
    for (const cell of CELLS) if (cell.value.length > 3) expect(raw).not.toContain(cell.value)
    expect(Object.keys(report).sort()).toEqual(['cells', 'days', 'failed', 'missed', 's', 'skipped', 'why'])
  })

  it('AC-17013.2: 저장을 하나도 못 하면 s:failed, 까닭은 w1', async () => {
    const t = start({ days: [N3], page: { saveResult: () => 'error' } })
    await wait(30_000)
    expect(reportOf(t.sent)).toMatchObject({ s: 'failed', days: 0, failed: 1, why: 'w1' })
  })

  it('AC-17013.2: 일부 날만 못 하면 s:done · failed 1 · 까닭 w2', async () => {
    const t = start({ days: [N3, N4], page: { saveResult: (which, date) => (which === 'w2' && date === N4 ? 'error' : 'ok') } })
    await wait(30_000)
    expect(reportOf(t.sent)).toMatchObject({ s: 'done', days: 1, failed: 1, why: 'w2' })
  })

  it.each<[string, ErpPageOptions, string]>([
    ['읽기 전용', { readOnly: true }, 'readOnly'],
    ['원무 권한(오늘만)', { date: '2026-11-10', todayOnly: true }, 'todayOnly'],
    ['저장 줄 없음', { noSaveBar: true }, 'noSaveBar'],
  ])('AC-17013.2: 멈출 일(%s)이면 s:blocked · why는 그 까닭이고 drop으로 끝난다', async (_name, page, why) => {
    const t = start({ days: [N3], page })
    await wait(30_000)
    expect(reportOf(t.sent)).toMatchObject({ s: 'blocked', why })
    expect(t.sent[t.sent.length - 1]).toBe('drop')
    expect(host()).toBeNull()
  })

  it('AC-17013.10: 그날 의사랑 파일을 올려 ERP가 재진 줄 · 머리 이름을 바꿔도 막히지 않고 모두 채운다', async () => {
    const t = start({ days: [N3], page: { uisFile: true, badges: true } })
    await wait(30_000)
    expect(reportOf(t.sent)).toEqual({ s: 'done', days: 1, cells: CELLS.length, skipped: 0, failed: 0, missed: 0, why: 'none' })
    expect(saved(t.page)).toEqual(both(N3))
    expect(t.page.saves[0].state.RETURN_PATIENT).toBe('52')
  })

  it("AC-17013.10: '진료과별 입력' 줄은 그대로 두고 나머지를 채우며 못 넣은 칸으로 센다", async () => {
    const t = start({ days: [N3], page: { deptKeys: ['CARM_CNT', 'NEW_PATIENT'] } })
    await wait(30_000)
    expect(reportOf(t.sent)).toMatchObject({ s: 'done', days: 1, missed: 2, cells: CELLS.length - 2 })
  })

  it('AC-17013.13: 저장 안 한 입력이 남은 날은 건너뜀이 아니라 blocked draft로 알리고 칸을 바꾸지 않는다', async () => {
    const t = start({ days: [N3], page: { days: { [N3]: { draftNotice: true } } } })
    await wait(30_000)
    expect(reportOf(t.sent)).toMatchObject({ s: 'blocked', days: 0, cells: 0, why: 'draft' })
    expect(t.page.saves).toEqual([])
  })

  /** ERP가 이름을 못 불러왔을 때 보이는 글자 */
  const NO_NAMES: [string, string, string, string] = ['기타1', '기타2', '기타3', '기타4']
  /** 기타 줄 칸 수(건수 신환 · 재진 + 매출) */
  const etc = CELLS.filter(({ where }) => 'card' in where && ETC_NAMES.includes(where.row)).length

  it('AC-17013.14: 기타 줄 이름이 ERP에 없어도 그 줄만 빼고 나머지를 채워 저장한다', async () => {
    expect(etc).toBeGreaterThan(0)
    const t = start({ days: [N3], page: { etcNames: NO_NAMES } })
    await wait(30_000)
    expect(reportOf(t.sent)).toMatchObject({ s: 'done', days: 1, missed: etc, cells: CELLS.length - etc })
    expect(saved(t.page)).toEqual(both(N3))
  })

  it('AC-17013.14: 기타 줄 이름이 늦게 뜨면 기다렸다가 넣는다', async () => {
    const t = start({ days: [N3], page: { etcNames: NO_NAMES } })
    let seen: Element | null = null
    let since = 0
    const names = ETC_NAMES
    // 그날이 다 그려진 지 2초 뒤에야 이름이 바뀐다
    const late = setInterval(() => {
      const cells = [...document.querySelectorAll('td')].filter((td) => /^기타[1-4]$/.test(text(td)))
      if (cells.length === 0) return
      if (cells[0] !== seen) {
        seen = cells[0]
        since = Date.now()
      } else if (Date.now() - since >= 2_000) {
        cells.forEach((td) => void (td.textContent = names[Number(text(td).slice(2)) - 1] ?? text(td)))
      }
    }, 100)
    await wait(30_000)
    clearInterval(late)
    expect(reportOf(t.sent)).toMatchObject({ s: 'done', days: 1, missed: 0, cells: CELLS.length })
  })

  it('AC-17013.2: 로그인 화면이면 s:login, 다른 화면이면 s:elsewhere로 곧바로 알리고 끝난다', async () => {
    const login = start({ path: '/login', page: null })
    await wait(WATCH_MS)
    expect(reportOf(login.sent)).toEqual({ s: 'login', days: 0, cells: 0, skipped: 0, failed: 0, missed: 0, why: 'none' })
    expect(login.sent).toEqual([expect.stringMatching(/^report:/), 'drop'])
    handle?.stop()
    const other = start({ path: '/h/other', page: null })
    await wait(WATCH_MS)
    expect(reportOf(other.sent).s).toBe('elsewhere')
  })

  it('AC-17013.2 AC-17013.13: 까닭 목록은 Block 여덟 · draft · load · w1 · w2 · none뿐이다', () => {
    expect([...REPORT_WHY].sort()).toEqual(
      ['dialog', 'todayOnly', 'noSaveBar', 'readOnly', 'noSaveButton', 'dateChanged', 'cellsMissing', 'unexpected', 'draft', 'load', 'w1', 'w2', 'none'].sort(),
    )
  })
})

describe('AC-17013.4 skipConfirmed: 확정된 날은 건너뜀', () => {
  it('AC-17013.4: 살펴보기 때 확정인 날은 열지 않고 건너뛴 날로 세며, 작성중 · 빈 날은 채운다', async () => {
    const t = start({
      days: [N3, N4, N5],
      skipConfirmed: true,
      page: { days: { [N3]: { status: 'confirmed' }, [N4]: { status: 'draft' } } },
    })
    await wait(40_000)
    expect(saved(t.page)).toEqual(both(N4, N5))
    expect(reportOf(t.sent)).toMatchObject({ s: 'done', days: 2, skipped: 1 })
  })

  it('AC-17013.4: skipConfirmed가 없으면(지금 채우기) 확정된 날도 덮어쓴다', async () => {
    const t = start({ days: [N3], skipConfirmed: false, page: { days: { [N3]: { status: 'confirmed' } } } })
    await wait(30_000)
    expect(saved(t.page)).toEqual(both(N3))
  })

  it('AC-17013.4: 살펴보기 때 상태를 못 읽은 날도 채우기 바로 전에 다시 읽어 확정이면 건너뛴다(skipped에 셈)', async () => {
    const calls: string[] = []
    const deps: RangeDeps = {
      setDate: async (date) => void calls.push(`setDate ${date}`),
      waitLoaded: async () => 'ok',
      blocker: () => null,
      draftNotice: () => false,
      readJournal: () => {
        calls.push('readJournal')
        return { exists: true, status: 'confirmed' }
      },
      dateIs: () => true,
      missingCells: () => [],
      fill: async (date) => {
        calls.push(`fill ${date}`)
        return []
      },
      save: async (which) => {
        calls.push(`save ${which}`)
        return 'ok'
      },
      gone: () => false,
    }
    const out = await runRange([N3], deps, () => {}, () => false, undefined, { skipConfirmed: true })
    expect(calls).toEqual([`setDate ${N3}`, 'readJournal'])
    expect('run' in out && out.run.skipped).toEqual([{ date: N3, why: 'confirmed' }])
    expect('run' in out && out.outcome).toBe('end')
  })
})

describe('AC-17013.7 auto 판 글', () => {
  it('AC-17013.7: auto면 병원 줄 대신 ERP 자동 마감 글을 보이고, 확인 단추가 없다', async () => {
    start({ days: [N3, N4], page: { saveMs: 3_000 } })
    await wait(0)
    expect(lines()).toContain(AUTO_TEXT)
    expect(AUTO_TEXT).toBe('ERP 자동 마감이 채우는 중이에요. 끝날 때까지 이 창은 그대로 두세요.')
    await wait(3_000)
    expect(lines()).toContain(AUTO_TEXT)
    expect(lines().some((l) => l.includes('같은 병원'))).toBe(false)
    expect(actLabels()).not.toContain('덮어쓰고 저장 시작')
  })
})

describe('AC-17021.3 auto도 저장소 · 쿠키에 남기지 않는다', () => {
  it('AC-17021.3: auto 한 번 도는 동안 브라우저 저장소 · 쿠키에 아무것도 쓰지 않는다', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem')
    const cookie = vi.spyOn(Document.prototype, 'cookie', 'set')
    const t = start({ days: [N3] })
    await wait(30_000)
    expect(reportOf(t.sent).s).toBe('done')
    expect(set).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
  })
})
