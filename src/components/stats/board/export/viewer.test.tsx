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
  return { v: 1, template: { id: MONTHLY.id, name: MONTHLY.name, items: [...MONTHLY.items] }, start: 'q30d', periods: [data], codeNames: {}, keep: null }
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
