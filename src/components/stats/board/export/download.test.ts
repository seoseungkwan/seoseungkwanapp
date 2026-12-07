// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardPeriod, BoardTemplate, GroupPicks } from '@/types/statsBoard'
import { errorInfo } from '@/lib/errors'
import { collectAll, type BoardData, type BoardSources } from '../collect'
import { FIXTURE_CHART, revenuePeriod, revenueSources } from '../fixtures/revenue'
import { CHART_LIKE, payload as dayPayload, strings, summarySources, workDays } from '../fixtures/summary'
import { BOARD_TEMPLATES } from '../registry'
import { downloadHtml, filePicks, saveFile, setExportSource, type DownloadEnv } from './download'
import { MAX_BYTES, byteLength, unpackPayload, type ExportPayload } from './html'

// [HTML로 받기](spec stats-board AC-10022.1 · AC-10022.2 · AC-10024.1, design.md §9 받기 (1)~(5) · 위험 7).
// 화면(TASK-21)이 setExportSource로 저장본 기간마다 BoardSources를 주면, download.ts가 기간마다 collectAll → 합계(BoardData)만 담고
// 같은 출처 '/board-viewer.js' 글 · 스타일 글과 함께 HTML 한 장을 만들어 받는다. 돌려주는 글이 알림이다. 숫자 · 이름은 모두 지어낸 시험 자료다

const SAVED_AT = '2026-12-05T08:55:00+09:00'
const VIEWER = '/*board viewer*/window.__viewer = 1'
const MONTHLY = BOARD_TEMPLATES.find((tpl) => tpl.id === 'monthly')!
const TEMPLATE: BoardTemplate = { ...MONTHLY, items: [...MONTHLY.items] }
const FILE = '샘플정형외과의원_월말원장님보고_2026-11.html'
const READ_FAILED = (() => {
  const info = errorInfo('E-STATS-READ-FAILED')
  return `${info.what} · ${info.fix} · 오류 번호 E-STATS-READ-FAILED`
})()

function period(key: BoardPeriod['key'], from: string, to: string, name: string): BoardPeriod {
  return { ...revenuePeriod('q30d'), key, name, range: { from, to }, savedAt: SAVED_AT }
}
const Q30 = period('q30d', '2026-11-05', '2026-12-04', '최근 30일')
const NOV = period('m2026-11', '2026-11-01', '2026-11-30', '2026년 11월')
const OCT = period('m2026-10', '2026-10-01', '2026-10-31', '2026년 10월')
const YTD = period('ytd', '2026-01-01', '2026-12-04', '올해 누적')
const LAST: BoardPeriod = { ...NOV, key: 'last', name: '지난달' }
const source = (at: BoardPeriod): BoardSources => revenueSources('q30d', { period: at })

function harness(over: Partial<DownloadEnv> = {}) {
  const saved: { html: string; fileName: string }[] = []
  const fetchText = vi.fn(async (url: string) => {
    if (url === '/board-viewer.js') return VIEWER
    throw new Error('404')
  })
  const env: DownloadEnv = {
    doc: document,
    fetchText,
    loadFont: vi.fn(async () => null),
    save: (html, fileName) => saved.push({ html, fileName }),
    maxBytes: MAX_BYTES,
    ...over,
  }
  return { env, saved, fetchText }
}
/** 파일 안 글 그대로(코드에 꼬리가 붙은 모양) */
function rawPayload(html: string): ExportPayload {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return JSON.parse(doc.querySelector('script#board-data')!.textContent!) as ExportPayload
}
/** 꾸러미가 읽는 모양 */
const readPayload = (html: string): ExportPayload => unpackPayload(rawPayload(html))

afterEach(() => {
  setExportSource(null)
  document.head.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('AC-10022.1: 파일 하나를 받고 알림', () => {
  it('AC-10022.1: {파일 이름} 파일을 받았어요를 돌려주고, 파일 하나를 그 이름으로 받는다', async () => {
    setExportSource(async () => ({ periods: [source(Q30), source(NOV)] }))
    const { env, saved, fetchText } = harness()
    const text = await downloadHtml({ fileName: FILE, template: TEMPLATE, period: LAST }, env)
    expect(text).toBe(`${FILE} 파일을 받았어요`)
    expect(saved).toHaveLength(1)
    expect(saved[0]!.fileName).toBe(FILE)
    expect(fetchText.mock.calls.map(([url]) => url)).toEqual(['/board-viewer.js'])
    const doc = new DOMParser().parseFromString(saved[0]!.html, 'text/html')
    expect(doc.title).toBe(`샘플정형외과의원 ${MONTHLY.name}`)
    expect(saved[0]!.html).toContain(VIEWER)
  })

  it('AC-10022.1: 스타일 글은 지금 문서의 같은 출처 규칙이고 글꼴은 data: 주소로 들어간다', async () => {
    document.head.innerHTML = '<style>.x { color: var(--ink); } @font-face { font-family: p; src: url(/f.woff2); }</style>'
    setExportSource(async () => ({ periods: [source(Q30)] }))
    const loadFont = vi.fn(async () => 'data:font/woff2;base64,AAAA')
    const { env, saved } = harness({ loadFont })
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: Q30 }, env)
    const style = new DOMParser().parseFromString(saved[0]!.html, 'text/html').querySelector('style')!.textContent!
    expect(style).toContain('.x')
    expect(style).toContain('data:font/woff2;base64,AAAA')
    expect(loadFont).toHaveBeenCalledWith(`${location.origin}/f.woff2`)
  })

  it('AC-10022.1: saveFile은 Blob 주소를 a[download]로 눌러 받고 주소를 돌려놓는다', () => {
    const create = vi.fn(() => 'blob:x')
    const revoke = vi.fn()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe(FILE)
      expect(this.getAttribute('href')).toBe('blob:x')
    })
    vi.useFakeTimers()
    try {
      saveFile('<!doctype html>', FILE, document)
      expect(create).toHaveBeenCalledTimes(1)
      expect((create.mock.calls[0] as unknown as [Blob])[0].type).toBe('text/html;charset=utf-8')
      expect(click).toHaveBeenCalledTimes(1)
      expect(revoke).not.toHaveBeenCalled()
      vi.runAllTimers()
      expect(revoke).toHaveBeenCalledWith('blob:x')
    } finally {
      vi.useRealTimers()
    }
    expect(document.querySelector('a[download]')).toBeNull()
  })
})

describe('AC-10022.2: 담는 기간 · 합계만 · 5MB', () => {
  it('AC-10022.2: 저장본 기간을 모두(같은 범위는 하나) 담고, 보고 기간과 범위가 같은 기간으로 연다', async () => {
    setExportSource(async () => ({ periods: [source(Q30), source(NOV), source(OCT), source(YTD), source(LAST)] }))
    const { env, saved } = harness()
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: LAST }, env)
    const data = readPayload(saved[0]!.html)
    expect(data.v).toBe(1)
    expect(data.periods.map((one) => one.period.key)).toEqual(['q30d', 'last', 'm2026-10', 'ytd'])
    expect(data.start).toBe('last')
    expect(data.template).toEqual({ id: MONTHLY.id, name: MONTHLY.name, items: [...MONTHLY.items] })
    expect(data.keep).toBeNull()
  })

  it('AC-10022.2: 보고 기간이 직접이면 그 기간도 담고 그 기간으로 연다', async () => {
    const custom = period('custom', '2026-11-10', '2026-11-20', '직접 고른 기간')
    setExportSource(async () => ({ periods: [source(Q30), source(custom)] }))
    const { env, saved } = harness()
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: custom }, env)
    const data = readPayload(saved[0]!.html)
    expect(data.periods.map((one) => one.period.key)).toEqual(['q30d', 'custom'])
    expect(data.start).toBe('custom')
  })

  it('AC-10022.2: 기간은 15개까지이고, 보고 기간은 늘 남긴다', async () => {
    const months = Array.from({ length: 18 }, (_, i) => {
      const at = new Date(Date.UTC(2026, 10 - i, 1))
      const ym = `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`
      return period(`m${ym}`, `${ym}-01`, `${ym}-28`, `${at.getUTCFullYear()}년 ${at.getUTCMonth() + 1}월`)
    })
    const report = months.at(-1)!
    setExportSource(async () => ({ periods: [source(Q30), ...months.map(source), source(YTD)] }))
    const { env, saved } = harness()
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: report }, env)
    const keys = readPayload(saved[0]!.html).periods.map((one) => one.period.key)
    expect(keys).toHaveLength(15)
    expect(keys).toContain(report.key)
    expect(keys[0]).toBe('q30d')
  })

  it('AC-10022.2 · AC-10024.1: 담은 자료에 차트번호 모양 글 · 환자 칸 이름이 없다', async () => {
    setExportSource(async () => ({ periods: [source(Q30), source(NOV), source(YTD)], codeNames: { DS060: '도수치료 60분' } }))
    const { env, saved } = harness()
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: NOV }, env)
    const data = rawPayload(saved[0]!.html)
    expect(strings(data).filter((one) => CHART_LIKE.test(one))).toEqual([])
    // 지어낸 차트번호(1000000~1000399)가 글로 남지 않는다(금액 숫자는 글이 아니라 따로)
    expect(strings(data).filter((one) => FIXTURE_CHART.test(one))).toEqual([])
    const keys = new Set<string>()
    const walk = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(walk)
      else if (value !== null && typeof value === 'object') for (const [key, inner] of Object.entries(value)) {
        keys.add(key)
        walk(inner)
      }
    }
    walk(data)
    for (const bad of ['chart', 'chartNo', 'patient', 'patientId', 'patientName', 'birth', 'birthday', 'address', 'phone', 'memory', 'patientDays']) expect(keys.has(bad), bad).toBe(false)
    expect(readPayload(saved[0]!.html).codeNames).toEqual({ DS060: '도수치료 60분' })
    // 숫자만인 약 코드도 꼬리를 붙여 담고, 꾸러미가 읽을 때 원래 코드로 돌아온다
    expect(data.periods[0]!.clinic.groups.flatMap((group) => group.codes).every((code) => code.startsWith('code:'))).toBe(true)
    expect(readPayload(saved[0]!.html).periods[0]!.clinic.groups.flatMap((group) => group.codes)).toContain('641900010')
  })

  it('AC-10022.2: 기간 15개 · 글꼴 셋 · 꾸러미를 담아도 5MB 이하다', async () => {
    const font = `data:font/woff2;base64,${'A'.repeat(360_000)}`
    document.head.innerHTML = `<style>${['400', '500', '600'].map((w) => `@font-face { font-family: p; font-weight: ${w}; src: url(/f${w}.woff2); }`).join(' ')}</style>`
    const periods = [Q30, YTD, ...Array.from({ length: 13 }, (_, i) => period(`m2026-${String(i + 1).padStart(2, '0')}` as BoardPeriod['key'], `2026-${String((i % 12) + 1).padStart(2, '0')}-01`, `2026-${String((i % 12) + 1).padStart(2, '0')}-2${i % 9}`, `${i}월`))]
    setExportSource(async () => ({ periods: periods.map(source) }))
    const { env, saved } = harness({ loadFont: async () => font, fetchText: async () => `${VIEWER}${' '.repeat(600_000)}` })
    const text = await downloadHtml({ fileName: FILE, template: TEMPLATE, period: Q30 }, env)
    expect(text).toBe(`${FILE} 파일을 받았어요`)
    expect(readPayload(saved[0]!.html).periods).toHaveLength(15)
    expect(byteLength(saved[0]!.html)).toBeLessThanOrEqual(MAX_BYTES)
  })

  /** 코드 60개가 든 날 숫자(코드 이름이 길다) */
  function manyCodeSources(): BoardSources {
    const days = workDays('2026-11-05', '2026-12-04').map((day) => {
      const row = dayPayload(day)
      return { ...row, rx: [...row.rx, ...Array.from({ length: 60 }, (_, i) => ({ code: `ZZ${String(i).padStart(3, '0')}`, name: `아주 긴 코드 이름 ${'가'.repeat(80)} ${i}`, type: '처치', patients: 60 - i, newPatients: 0, returning: 60 - i }))] }
    })
    return summarySources(undefined, { period: Q30, days })
  }

  it('AC-10022.2: 5MB를 넘으면 코드 나눔을 상위 30개로 줄이고 알림에 코드가 많아 상위 30개만 담았어요를 붙인다', async () => {
    setExportSource(async () => ({ periods: [manyCodeSources()] }))
    const first = harness()
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: Q30 }, first.env)
    const full = byteLength(first.saved[0]!.html)
    const { env, saved } = harness({ maxBytes: full - 1 })
    const text = await downloadHtml({ fileName: FILE, template: TEMPLATE, period: Q30 }, env)
    expect(text).toBe(`${FILE} 파일을 받았어요 · 코드가 많아 상위 30개만 담았어요`)
    const data = readPayload(saved[0]!.html)
    expect(data.keep).toHaveLength(30)
    expect(data.periods[0]!.slices.rx.saved!.codes.length).toBeLessThanOrEqual(30)
    expect(byteLength(saved[0]!.html)).toBeLessThan(full)
  })
})

describe('AC-10022.1: 받지 못할 때는 알림 글(오류 번호)을 돌려주고 파일을 만들지 않는다', () => {
  it('AC-10022.1: 화면이 기간을 주지 않았거나 · 읽기가 실패하거나 · 기간이 0개면 저장된 통계를 읽지 못했어요', async () => {
    const { env, saved } = harness()
    expect(await downloadHtml({ fileName: FILE, template: TEMPLATE, period: Q30 }, env)).toBe(READ_FAILED)
    setExportSource(async () => {
      throw new Error('offline')
    })
    expect(await downloadHtml({ fileName: FILE, template: TEMPLATE, period: Q30 }, env)).toBe(READ_FAILED)
    setExportSource(async () => ({ periods: [] }))
    expect(await downloadHtml({ fileName: FILE, template: TEMPLATE, period: Q30 }, env)).toBe(READ_FAILED)
    expect(saved).toHaveLength(0)
  })

  it('AC-10022.1: 보기 꾸러미(/board-viewer.js)를 읽지 못하면 파일을 만들지 않는다', async () => {
    setExportSource(async () => ({ periods: [source(Q30)] }))
    const { env, saved } = harness({ fetchText: async () => Promise.reject(new Error('404')) })
    expect(await downloadHtml({ fileName: FILE, template: TEMPLATE, period: Q30 }, env)).toBe(READ_FAILED)
    expect(saved).toHaveLength(0)
  })

  it('AC-10022.2: 모으다 던지는 기간은 빼고 나머지로 만든다', async () => {
    // 탭 모으기 하나가 던지면 그 탭만 빈 자료다(AC-10026.3) — 기간 전체가 던지는 것은 원장님 목록처럼 모든 탭이 쓰는 칸이 깨진 때다
    const broken = { ...source(OCT), doctors: null } as unknown as BoardSources
    setExportSource(async () => ({ periods: [source(Q30), broken] }))
    const { env, saved } = harness()
    expect(await downloadHtml({ fileName: FILE, template: TEMPLATE, period: Q30 }, env)).toBe(`${FILE} 파일을 받았어요`)
    expect(readPayload(saved[0]!.html).periods.map((one) => one.period.key)).toEqual(['q30d'])
  })
})

// 원장님 체크 칸(spec stats-board AC-10044.7, design.md §28 화면 잇기): 보고 탭이 준 뺀 목록을 파일 자료(ExportPayload.skip)에 싣는다
describe('AC-10044.7: 받은 때의 뺀 원장님 목록', () => {
  it('AC-10044.7: skip을 주면 파일 자료 skip이 그 이름 배열(새 배열)이고, 안 주면 빈 목록이다', async () => {
    setExportSource(async () => ({ periods: [source(Q30), source(NOV)] }))
    const { env, saved } = harness()
    const skip = ['원장 B']
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: LAST, skip }, env)
    expect(readPayload(saved[0]!.html).skip).toEqual(['원장 B'])
    expect(rawPayload(saved[0]!.html).skip).toEqual(['원장 B'])
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: LAST }, env)
    expect(readPayload(saved[1]!.html).skip).toEqual([])
  })
})

// 원장님 탭 묶음 고르기(spec stats-board AC-10053.15, design.md §33 '보고 · 받은 HTML'): 보고 탭이 준 고른 묶음(picks)을 파일 자료(ExportPayload.picks)에 싣는다.
// 그 파일에 담는 기간들의 처방 묶음 이름(clinic.groups[].name)에 있는 이름만 받은 차례로 남기고, 남은 이름이 없는 카드 칸은 뺀다
// (그 의원에 없는 묶음 — 다른 의원 · 지운 묶음 — 이름은 파일에서 빠짐). 시험 묶음 이름: 도수치료 · 주사 · 물리치료 · 체외충격파(fixtures/revenue)
describe('AC-10053.15: 받은 때의 묶음 고르기', () => {
  /** 한 기간 자료에 지어낸 묶음 하나를 더한다 */
  const withGroup = (data: BoardData, name: string): BoardData => ({ ...data, clinic: { ...data.clinic, groups: [...data.clinic.groups, { key: `k-${name}`, name, codes: ['TR01'] }] } })

  it('AC-10053.15: picks를 주면 파일 자료 picks는 묶음 이름에 있는 이름만 받은 차례로 남긴 새 객체이고, 남은 이름이 없는 카드 칸은 없다', async () => {
    setExportSource(async () => ({ periods: [source(Q30), source(NOV)] }))
    const { env, saved } = harness()
    const picks: GroupPicks = { c55: ['체외충격파', '다른 의원 묶음', '주사'], c54: ['지운 묶음'], c21: [] }
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: LAST, picks }, env)
    expect(readPayload(saved[0]!.html).picks).toEqual({ c55: ['체외충격파', '주사'] })
    expect(rawPayload(saved[0]!.html).picks).toEqual({ c55: ['체외충격파', '주사'] })
    // 받은 값은 그대로
    expect(picks).toEqual({ c55: ['체외충격파', '다른 의원 묶음', '주사'], c54: ['지운 묶음'], c21: [] })
  })

  it('AC-10053.15: picks를 안 주거나 남은 칸이 없으면 파일 자료 picks는 빈 객체다', async () => {
    setExportSource(async () => ({ periods: [source(Q30), source(NOV)] }))
    const { env, saved } = harness()
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: LAST }, env)
    expect(rawPayload(saved[0]!.html).picks).toEqual({})
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: LAST, picks: { c55: ['다른 의원 묶음'], c54: [] } }, env)
    expect(rawPayload(saved[1]!.html).picks).toEqual({})
    await downloadHtml({ fileName: FILE, template: TEMPLATE, period: LAST, picks: {} }, env)
    expect(rawPayload(saved[2]!.html).picks).toEqual({})
  })

  it('AC-10053.15: filePicks는 담는 기간 어느 하나에라도 있는 묶음 이름을 남기고(받은 차례), 새 객체 · 새 배열이다', () => {
    const q30 = collectAll(source(Q30))
    const nov = withGroup(collectAll(source(NOV)), '견인치료')
    const picks: GroupPicks = { c55: ['견인치료', '주사', '없는 묶음', '도수치료'], c54: ['주사', '체외충격파'] }
    const out = filePicks(picks, [q30, nov])
    expect(out).toEqual({ c55: ['견인치료', '주사', '도수치료'], c54: ['주사', '체외충격파'] })
    expect(out).not.toBe(picks)
    expect(out.c54).not.toBe(picks.c54)
    // 그 기간을 담지 않으면 그 기간에만 있는 이름은 빠진다
    expect(filePicks(picks, [q30])).toEqual({ c55: ['주사', '도수치료'], c54: ['주사', '체외충격파'] })
    expect(filePicks(undefined, [q30])).toEqual({})
    expect(filePicks({ c55: ['없는 묶음'] }, [q30])).toEqual({})
  })
})
