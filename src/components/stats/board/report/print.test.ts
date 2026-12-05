// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { printReport } from './print'

// 보고 탭 [PDF로 받기] (stats-board REQ-10023 AC-10023.1, design.md §10, 요구사항 '시안과 다르게 정한 것' 1).
// 인쇄 창이 열려 있는 동안(window.print 안)의 문서 제목 · body 클래스를 적어 두고, 끝난 뒤 되돌렸는지 본다
// (jsdom 환경의 import.meta.url은 file: 주소가 아니라 저장소 뿌리(cwd)에서 읽는다)
const REQUIREMENTS = readFileSync(join(process.cwd(), 'specs/stats-board/requirements.md'), 'utf8')
// 알림 글 틀은 요구사항 글 그대로 읽는다: '알림 글은 `…`다'
const NOTICE = REQUIREMENTS.match(/알림 글은 `([^`]+)`다/)?.[1] ?? ''
const notice = (fileName: string, n: number) => NOTICE.replace('{파일 이름}', fileName).replace('{n}', String(n))

const FILE = '샘플정형외과의원_월말원장님보고_2026-11'
const TITLE = '통계'

type Seen = { title: string; classes: string[] }
let seen: Seen[] = []
const opened = () => ({ title: document.title, classes: [...document.body.classList] })

beforeEach(() => {
  seen = []
  document.title = TITLE
  document.body.className = 'app-ui'
  vi.spyOn(window, 'print').mockImplementation(() => {
    seen.push(opened())
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('AC-10023.1: [PDF로 받기] — 문서 제목을 파일 이름으로 잠깐 바꿔 A4 인쇄 창을 열고 되돌린다', () => {
  it('AC-10023.1: 요구사항에서 읽은 알림 글 틀에 파일 이름 · 카드 수 자리가 있다(시안과 다른 것 1)', () => {
    expect(NOTICE).toContain('{파일 이름}.pdf')
    expect(NOTICE).toContain('{n}개 카드만 A4에 담겨요')
  })

  it('AC-10023.1: 인쇄 창이 열린 동안만 제목 = 파일 이름 · body에 board-print이고, window.print는 한 번, 끝나면 제목·클래스를 되돌린다', () => {
    printReport({ fileName: FILE, count: 15 })
    expect(window.print).toHaveBeenCalledTimes(1)
    expect(seen).toEqual([{ title: FILE, classes: ['app-ui', 'board-print'] }])
    expect(opened()).toEqual({ title: TITLE, classes: ['app-ui'] })
  })

  it('AC-10023.1: 돌려주는 알림 글은 시안과 다른 것 1의 글이다(파일 이름.pdf · 고른 카드 수)', () => {
    expect(printReport({ fileName: FILE, count: 15 })).toBe(
      `인쇄 창에서 대상을 'PDF로 저장'으로 고르면 ${FILE}.pdf로 저장돼요 · 고른 15개 카드만 A4에 담겨요`,
    )
    expect(printReport({ fileName: FILE, count: 3 })).toBe(notice(FILE, 3))
  })

  it('AC-10023.1: 파일 이름에 확장자(.html · .pdf)가 붙어 와도 제목과 알림은 확장자 없는 이름 하나다(…pdf.pdf가 되지 않음)', () => {
    expect(printReport({ fileName: `${FILE}.html`, count: 15 })).toBe(notice(FILE, 15))
    expect(printReport({ fileName: `${FILE}.PDF`, count: 15 })).toBe(notice(FILE, 15))
    expect(seen.map((s) => s.title)).toEqual([FILE, FILE])
  })

  it('AC-10023.1: 인쇄 창이 실패해(던짐) 끝나도 제목과 클래스는 되돌린다', () => {
    vi.mocked(window.print).mockImplementation(() => {
      seen.push(opened())
      throw new Error('print blocked')
    })
    expect(() => printReport({ fileName: FILE, count: 15 })).toThrow('print blocked')
    expect(seen).toEqual([{ title: FILE, classes: ['app-ui', 'board-print'] }])
    expect(opened()).toEqual({ title: TITLE, classes: ['app-ui'] })
  })

  it('AC-10023.1: 고른 카드가 없으면(0개) 인쇄 창을 열지 않고 제목도 그대로이며 알림 없음(null)이다', () => {
    expect(printReport({ fileName: FILE, count: 0 })).toBeNull()
    expect(window.print).not.toHaveBeenCalled()
    expect(opened()).toEqual({ title: TITLE, classes: ['app-ui'] })
  })
})
