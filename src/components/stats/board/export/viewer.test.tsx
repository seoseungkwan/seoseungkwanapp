// @vitest-environment jsdom
import { act } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { collectAll } from '../collect'
import { revenuePeriod, revenueSources } from '../fixtures/revenue'
import { BOARD_TEMPLATES, itemById } from '../registry'
import { buildHtml, type ExportPayload } from './html'
import { BAD_FILE, mountViewer, readPayload } from './viewer'

// 받은 파일 안 보기 꾸러미의 시작점(spec stats-board AC-10022.1 · AC-10022.3, design.md §9 보기 꾸러미).
// 파일 안 <script type="application/json" id="board-data">를 읽어 #board-root에 받은 화면(ReportView)을 그린다. 네트워크 · 저장소를 쓰지 않는다.
// 자료가 깨졌으면 던지지 않고 한 줄 안내를 보인다. 숫자 · 이름은 지어낸 시험 자료다

const MONTHLY = BOARD_TEMPLATES.find((tpl) => tpl.id === 'monthly')!
function payload(): ExportPayload {
  const data = collectAll(revenueSources('q30d', { period: { ...revenuePeriod('q30d'), savedAt: '2026-12-05T08:55:00+09:00' } }))
  return { v: 1, template: { id: MONTHLY.id, name: MONTHLY.name, items: [...MONTHLY.items] }, start: 'q30d', periods: [data], codeNames: {}, keep: null, skip: [] }
}
/** buildHtml이 만든 몸을 지금 문서에 넣는다(꾸러미 script는 빼고) */
function load(text: string) {
  const parsed = new DOMParser().parseFromString(text, 'text/html')
  document.body.innerHTML = ''
  for (const node of [...parsed.body.childNodes]) if (!(node instanceof HTMLScriptElement && node.id !== 'board-data')) document.body.append(document.importNode(node, true))
}

let unmount: (() => void) | null = null
afterEach(() => {
  act(() => unmount?.())
  unmount = null
  document.body.innerHTML = ''
  document.body.className = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('AC-10022.1: 파일 안 자료로 그린다', () => {
  it('AC-10022.1: readPayload는 board-data 글을 읽고, 모양이 틀리면 null', () => {
    load(buildHtml({ title: 't', css: '', script: '', payload: payload() }))
    expect(readPayload(document)?.template.name).toBe(MONTHLY.name)
    // 파일 안 'code:' · 'd:' 꼬리는 읽을 때 뗀다
    expect(readPayload(document)?.periods[0]!.clinic).toEqual(payload().periods[0]!.clinic)
    document.querySelector('#board-data')!.textContent = '{"v":2,"periods":[]}'
    expect(readPayload(document)).toBeNull()
    document.querySelector('#board-data')!.textContent = 'not json'
    expect(readPayload(document)).toBeNull()
    document.querySelector('#board-data')!.remove()
    expect(readPayload(document)).toBeNull()
  })

  it('AC-10022.1: mountViewer는 #board-root에 틀 카드를 그리고 fetch · XMLHttpRequest를 부르지 않는다', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open')
    load(buildHtml({ title: 't', css: '', script: '', payload: payload() }))
    act(() => {
      unmount = mountViewer(document)
    })
    const root = document.getElementById('board-root')!
    const ids = [...root.querySelectorAll('article[data-id]')].map((el) => el.getAttribute('data-id'))
    expect(ids.length).toBe(MONTHLY.items.filter((id) => itemById(id) !== undefined).length)
    expect(root.textContent).toContain(MONTHLY.name)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(xhr).not.toHaveBeenCalled()
  })

  it('AC-10022.1: 자료가 깨졌으면 던지지 않고 한 줄 안내를 보인다', () => {
    load(buildHtml({ title: 't', css: '', script: '', payload: payload() }))
    document.querySelector('#board-data')!.textContent = '{'
    act(() => {
      unmount = mountViewer(document)
    })
    expect(document.getElementById('board-root')!.textContent).toBe(BAD_FILE)
    expect(BAD_FILE).toBe('파일 안 자료를 읽지 못했어요 · 웹앱 보고 탭에서 [HTML로 받기]를 다시 눌러 주세요')
  })

  it('AC-10022.1: 그릴 자리(#board-root)가 없으면 아무것도 하지 않는다', () => {
    document.body.innerHTML = ''
    expect(() => {
      unmount = mountViewer(document)
    }).not.toThrow()
  })
})

// 원장님 체크 칸(spec stats-board AC-10044.7, design.md §28 화면 잇기): 파일 안 skip은 글자 배열로 거른다 —
// 칸이 없는 옛 파일 · 배열이 아니면 빈 목록, 배열 안 글자 아닌 칸은 버린다. 받은 화면은 그 목록으로 그린다
describe('AC-10044.7: 파일 안 뺀 원장님 목록 거르기', () => {
  /** 파일 안 자료 글의 skip 칸만 바꾼다(undefined = 칸 지움) */
  function withSkip(skip: unknown) {
    load(buildHtml({ title: 't', css: '', script: '', payload: payload() }))
    const node = document.querySelector('#board-data')!
    const raw = JSON.parse(node.textContent!) as Record<string, unknown>
    if (skip === undefined) delete raw.skip
    else raw.skip = skip
    node.textContent = JSON.stringify(raw)
  }
  const doctorButtons = () => {
    const group = document.querySelector('[role="group"][aria-label="원장님"]')!
    return [...group.querySelectorAll('button')].map((button) => button.textContent)
  }

  it('AC-10044.7: skip 칸이 없는 옛 파일은 빈 목록으로 읽고 지금처럼 그린다(원장님 단추 모두 · 꼬리표 없음)', () => {
    withSkip(undefined)
    expect(readPayload(document)?.skip).toEqual([])
    act(() => {
      unmount = mountViewer(document)
    })
    expect(doctorButtons()).toEqual(['전체', '원장 A', '원장 B'])
    expect(document.getElementById('board-root')!.textContent).not.toContain('빼고 보기')
  })

  it('AC-10044.7: skip이 글자 배열이 아니면 빈 목록, 배열 안 글자 아닌 칸은 버린다', () => {
    for (const bad of ['원장 B', 3, null, { name: '원장 B' }, true]) {
      withSkip(bad)
      expect(readPayload(document)?.skip, JSON.stringify(bad)).toEqual([])
    }
    withSkip(['원장 B', 7, null, { a: 1 }, ['원장 A'], '원장 C'])
    expect(readPayload(document)?.skip).toEqual(['원장 B', '원장 C'])
    // 나머지 자료는 그대로 읽는다
    expect(readPayload(document)?.template.name).toBe(MONTHLY.name)
  })

  it('AC-10044.7: skip이 있으면 받은 화면은 그 원장님 단추를 빼고 머리에 꼬리표를 둔다', () => {
    withSkip(['원장 B'])
    act(() => {
      unmount = mountViewer(document)
    })
    expect(doctorButtons()).toEqual(['전체', '원장 A'])
    expect(document.querySelector('[data-part="cover"]')!.textContent).toContain('원장 B 빼고 보기')
  })
})

// 원장님 탭 묶음 고르기(spec stats-board AC-10053.15, design.md §33 '보고 · 받은 HTML'): 파일 안 picks는 기억 읽기(cleanPicks)와 같은 규칙으로 거른다 —
// 칸이 없는 옛 파일 · 객체가 아니면 빈 객체, 값이 배열이 아닌 칸은 버리고, 배열 안 글자 아닌 칸은 버린다. 받은 화면에는 묶음 고르기 단추가 없다
describe('AC-10053.15: 파일 안 묶음 고르기 거르기', () => {
  /** 파일 안 자료 글의 picks 칸만 바꾼다(undefined = 칸 지움) */
  function withPicks(picks: unknown) {
    load(buildHtml({ title: 't', css: '', script: '', payload: payload() }))
    const node = document.querySelector('#board-data')!
    const raw = JSON.parse(node.textContent!) as Record<string, unknown>
    if (picks === undefined) delete raw.picks
    else raw.picks = picks
    node.textContent = JSON.stringify(raw)
  }

  it('AC-10053.15: picks 칸이 없는 옛 파일은 빈 객체로 읽고 지금처럼 그린다', () => {
    withPicks(undefined)
    expect(readPayload(document)?.picks).toEqual({})
    act(() => {
      unmount = mountViewer(document)
    })
    const root = document.getElementById('board-root')!
    expect(root.textContent).not.toContain(BAD_FILE)
    expect(root.querySelector('[data-part="cover"]')).not.toBeNull()
  })

  it('AC-10053.15: picks가 객체가 아니면(배열 · 글자 · 숫자 · null) 빈 객체, 값이 배열이 아닌 칸은 버리고 배열 안 글자 아닌 칸은 버린다', () => {
    for (const bad of [['주사'], '주사', 3, null, true]) {
      withPicks(bad)
      expect(readPayload(document)?.picks, JSON.stringify(bad)).toEqual({})
    }
    withPicks({ c55: ['주사', 7, null, { a: 1 }, ['도수치료'], '도수치료'], c54: '주사', c21: { name: '주사' }, c56: null, c57: 3 })
    expect(readPayload(document)?.picks).toEqual({ c55: ['주사', '도수치료'] })
    // 나머지 자료는 그대로 읽는다
    expect(readPayload(document)?.template.name).toBe(MONTHLY.name)
    expect(readPayload(document)?.skip).toEqual([])
  })

  it('AC-10053.15: picks가 있으면 그대로 읽고 받은 화면을 그리며 묶음 고르기 단추는 없다', () => {
    withPicks({ c55: ['체외충격파', '주사'], c54: ['도수치료'] })
    expect(readPayload(document)?.picks).toEqual({ c55: ['체외충격파', '주사'], c54: ['도수치료'] })
    act(() => {
      unmount = mountViewer(document)
    })
    const root = document.getElementById('board-root')!
    expect(root.textContent).not.toContain(BAD_FILE)
    expect([...root.querySelectorAll('button')].filter((button) => button.textContent?.includes('묶음 고르기'))).toEqual([])
  })
})
