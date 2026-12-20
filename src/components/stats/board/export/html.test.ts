// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { BoardData } from '../collect'
import type { RxSavedCode } from '../collect/rx'
import { rxData } from '../fixtures/rx'
import { buildHtml, byteLength, jsonForScript, MAX_BYTES, packPayload, trimCodes, unpackPayload, type ExportPayload } from './html'

// 받는 HTML 한 장(spec stats-board AC-10022.1 · AC-10022.2, design.md §9 받기 (4) · 위험 7).
// <!doctype html> 한 장에 <style> · <script type="application/json" id="board-data"> · <div id="board-root"> · <script>보기 꾸러미를 넣는다.
// 자료 글 안의 '</'는 '<\/'로 바꿔 script를 벗어나지 못한다. 5MB를 넘으면 코드 나눔을 상위 30코드로 줄인다(trimCodes). 숫자 · 이름은 지어낸 시험 자료다

function payload(periods: BoardData[] = [rxData()]): ExportPayload {
  return { v: 1, template: { id: 'monthly', name: '월말 원장님 보고', items: ['c1', 'c42'] }, start: periods[0]!.period.key, periods, codeNames: {}, keep: null, skip: [] }
}
function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html')
}

describe('AC-10022.1: 파일 한 장', () => {
  it('AC-10022.1: doctype · lang ko · utf-8 · 제목 · style 하나 · 자료 script · 그릴 자리 · 꾸러미 script 하나이고 바깥 주소가 없다', () => {
    const html = buildHtml({ title: '샘플정형외과의원 월말 원장님 보고', css: '.x { color: var(--ink); }', script: 'window.__ok = 1', payload: payload(), rootClass: 'font-x' })
    expect(html.startsWith('<!doctype html>')).toBe(true)
    const doc = parse(html)
    expect(doc.documentElement.getAttribute('lang')).toBe('ko')
    expect(doc.documentElement.className).toBe('font-x')
    expect(doc.querySelector('meta[charset]')?.getAttribute('charset')?.toLowerCase()).toBe('utf-8')
    expect(doc.title).toBe('샘플정형외과의원 월말 원장님 보고')
    expect(doc.querySelectorAll('style')).toHaveLength(1)
    expect(doc.querySelectorAll('script')).toHaveLength(2)
    expect(doc.querySelector('script#board-data')?.getAttribute('type')).toBe('application/json')
    expect(doc.querySelector('#board-root')?.classList.contains('app-ui')).toBe(true)
    expect(doc.querySelector('[src], link, [href]')).toBeNull()
    expect(html).toContain('window.__ok = 1')
  })

  it("AC-10022.1: 이름 · CSS · 꾸러미 안의 '</script' · '</style' · '<!--'은 태그를 벗어나지 못하고, 자료는 그대로 읽힌다", () => {
    const data = rxData()
    const evil = '</script><script>window.__bad = 1</script><!-- x'
    const p = payload([{ ...data, clinic: { ...data.clinic, name: evil } }])
    const html = buildHtml({ title: `${evil} 보고`, css: '.x::after { content: "</style><b>"; }', script: 'var s = "</script>"; var c = "<!--"', payload: p })
    const doc = parse(html)
    expect(doc.querySelectorAll('script')).toHaveLength(2)
    expect(doc.querySelectorAll('style')).toHaveLength(1)
    expect(doc.querySelector('b')).toBeNull()
    expect(doc.querySelector('#board-root')).not.toBeNull()
    const read = JSON.parse(doc.querySelector('script#board-data')!.textContent!) as ExportPayload
    expect(read.periods[0]!.clinic.name).toBe(evil)
    expect(doc.title).toBe(`${evil} 보고`)
  })

  // ui-glow AC-17102.6: 받은 파일도 앱처럼 어두운 모양(사용자 2026-12-20 "받은파일도 테마 맞추고") — <html>에 울타리 표시가 없어 앱 CSS의 :root 값이 걸린다
  it('AC-17102.6: buildHtml의 <html>에는 data-paper가 없다 — lang ko · 화면 class는 그대로다', () => {
    const doc = parse(buildHtml({ title: 't', css: '', script: '', payload: payload(), rootClass: 'font-x' }))
    expect(doc.documentElement.hasAttribute('data-paper')).toBe(false)
    expect(doc.documentElement.getAttribute('lang')).toBe('ko')
    expect(doc.documentElement.className).toBe('font-x')
    const plain = buildHtml({ title: 't', css: '', script: '', payload: payload() })
    expect(plain.split('\n')[1]).toBe('<html lang="ko">')
    expect(parse(plain).documentElement.hasAttribute('class')).toBe(false)
    expect(parse(plain).querySelector('[data-paper]')).toBeNull()
    expect(parse(plain).querySelector('#board-root')).not.toBeNull()
  })

  it('AC-17102.6: 받은 CSS는 더하거나 빼지 않고 그대로 담는다(어두운 모양은 앱 CSS의 :root가 준다)', () => {
    const appCss = '[data-paper] { --surface: #FFFFFF; }\nbody.anim [data-anim-card] .gl { stroke-dasharray: 1; }'
    expect(parse(buildHtml({ title: 't', css: appCss, script: '', payload: payload() })).querySelector('style')!.textContent).toBe(appCss)
  })

  it("AC-10022.1: jsonForScript는 '<'를 모두 \\u003c로 바꿔도 JSON.parse로 같은 값이다", () => {
    const value = { a: '</script>', b: '<!--', c: 'a\u2028b' }
    const text = jsonForScript(value)
    expect(text).not.toContain('<')
    expect(text).not.toContain('\u2028')
    expect(JSON.parse(text)).toEqual(value)
  })
})

describe('AC-10022.2 · AC-10024.1: 파일 안 코드 모양', () => {
  it("AC-10022.2: 처방 코드 · 원장님 코드 · 코드 이름 열쇠 · 남긴 코드는 'code:' · 'd:'를 붙여 담고(숫자만인 코드도 차트번호 모양이 아님), 읽을 때 떼면 원래와 같다", () => {
    const data = rxData()
    const odd = { ...data, clinic: { ...data.clinic, doctors: [{ code: '123456', name: '원장 A' }], groups: [{ key: 't1', name: '약', codes: ['641900010', 'DS060'] }] } }
    const p: ExportPayload = { ...payload([odd]), codeNames: { '641900010': '약 이름' }, keep: ['641900010'] }
    const packed = packPayload(p)
    const text = JSON.stringify([packed.periods[0]!.clinic, packed.codeNames, packed.keep])
    expect(text).not.toMatch(/"\d{5,}"/)
    expect(packed.periods[0]!.clinic.doctors[0]!.code).toBe('d:123456')
    expect(packed.periods[0]!.clinic.groups[0]!.codes).toEqual(['code:641900010', 'code:DS060'])
    expect(unpackPayload(packed)).toEqual(p)
    const html = buildHtml({ title: 't', css: '', script: '', payload: p })
    expect(html).not.toContain('"641900010"')
  })
})

describe('AC-10022.2: 크기 · 코드 줄이기', () => {
  it('AC-10022.2: 상한은 5MB이고 크기는 UTF-8 바이트로 잰다', () => {
    expect(MAX_BYTES).toBe(5 * 1024 * 1024)
    expect(byteLength('가')).toBe(3)
    expect(byteLength('a')).toBe(1)
  })

  /** 처방 시험 자료에 코드 40개(건수 · 금액 · 이름)를 넣는다: CODE01이 가장 크고 CODE40이 가장 작다 */
  function manyCodes(): BoardData {
    const data = structuredClone(rxData())
    const saved = data.slices.rx.saved!
    const codes: RxSavedCode[] = Array.from({ length: 40 }, (_, i) => {
      const code = `CODE${String(i + 1).padStart(2, '0')}`
      return { key: `code:${code}`, name: `코드 ${i + 1}`, count: 1000 - i * 10, newCount: 1, returningCount: 2, prev: null, yoy: null }
    })
    saved.codes = codes
    data.slices.rx.amounts = Object.fromEntries(codes.map((one, i) => [one.key, (40 - i) * 1000]))
    data.slices.rx.names = Object.fromEntries(codes.map((one) => [one.key, one.name]))
    return data
  }

  it('AC-10022.2: trimCodes는 코드 나눔을 큰 차례 상위 30코드만 남기고, 묶음 · 합계는 그대로 둔다', () => {
    const data = manyCodes()
    const groupsBefore = structuredClone(data.slices.rx.saved!.groups)
    const out = trimCodes([data, data], 30)
    expect(out.trimmed).toBe(true)
    expect(out.keep).toHaveLength(30)
    expect(out.keep).toContain('CODE01')
    expect(out.keep).not.toContain('CODE40')
    // 큰 차례: 남은 CODEnn은 모두 빠진 CODEnn보다 앞 번호다
    const kept = data.slices.rx.saved!.codes.map((code) => code.key.slice(5)).filter((code) => out.keep!.includes(code))
    const dropped = data.slices.rx.saved!.codes.map((code) => code.key.slice(5)).filter((code) => !out.keep!.includes(code))
    expect(kept.length).toBeGreaterThan(0)
    expect(dropped.length).toBeGreaterThanOrEqual(10)
    expect(kept.at(-1)! < dropped[0]!).toBe(true)
    for (const one of out.periods) {
      expect(one.slices.rx.saved!.codes.map((code) => code.key)).toEqual(kept.map((code) => `code:${code}`))
      expect(Object.keys(one.slices.rx.amounts!).filter((key) => key.startsWith('code:CODE'))).toHaveLength(kept.length)
      expect(one.slices.rx.names['code:CODE40']).toBeUndefined()
      expect(JSON.stringify(one)).not.toContain('CODE40')
      expect(one.slices.rx.saved!.groups).toEqual(groupsBefore)
      expect(one.clinic.groups).toEqual(data.clinic.groups)
    }
    expect(data.slices.rx.saved!.codes).toHaveLength(40)
  })

  it('AC-10022.2: 코드가 30개 이하면 줄이지 않는다', () => {
    const data = rxData()
    const out = trimCodes([data], 30)
    expect(out.trimmed).toBe(false)
    expect(out.periods[0]).toEqual(data)
  })
})

// 원장님 체크 칸(spec stats-board AC-10044.7, design.md §28 화면 잇기): 받은 때의 뺀 목록을 ExportPayload.skip(이름 배열)에 싣는다
describe('AC-10044.7: 파일 안 뺀 원장님 목록', () => {
  it('AC-10044.7: buildHtml은 payload.skip(이름 글자 그대로)을 자료 script에 싣고, 꾸러미가 읽는 모양(unpackPayload)도 그대로다', () => {
    const p: ExportPayload = { ...payload(), skip: ['원장 B', '원장 <C>'] }
    const html = buildHtml({ title: 't', css: '', script: '', payload: p })
    const read = JSON.parse(parse(html).querySelector('script#board-data')!.textContent!) as ExportPayload
    expect(read.skip).toEqual(['원장 B', '원장 <C>'])
    expect(packPayload(p).skip).toEqual(['원장 B', '원장 <C>'])
    expect(unpackPayload(read).skip).toEqual(['원장 B', '원장 <C>'])
    const plain = JSON.parse(parse(buildHtml({ title: 't', css: '', script: '', payload: payload() })).querySelector('script#board-data')!.textContent!) as ExportPayload
    expect(plain.skip).toEqual([])
  })
})

// 원장님 탭 묶음 고르기(spec stats-board AC-10053.15, design.md §33 '보고 · 받은 HTML'): 받은 때의 고른 묶음을 ExportPayload.picks(카드 id → 이름 배열)에 싣는다.
// 묶음 이름은 코드가 아니라 꼬리('code:')를 붙이지 않는다 — 숫자만인 이름도 그대로
describe('AC-10053.15: 파일 안 묶음 고르기', () => {
  it('AC-10053.15: buildHtml은 payload.picks를 자료 script에 그대로 싣고, packPayload · unpackPayload도 picks를 그대로 둔다', () => {
    const picks = { c55: ['주사', '도수 <1>'], c54: ['641900010'] }
    const p: ExportPayload = { ...payload(), picks }
    const html = buildHtml({ title: 't', css: '', script: '', payload: p })
    const read = JSON.parse(parse(html).querySelector('script#board-data')!.textContent!) as ExportPayload
    expect(read.picks).toEqual({ c55: ['주사', '도수 <1>'], c54: ['641900010'] })
    expect(packPayload(p).picks).toEqual({ c55: ['주사', '도수 <1>'], c54: ['641900010'] })
    expect(unpackPayload(read).picks).toEqual({ c55: ['주사', '도수 <1>'], c54: ['641900010'] })
    // 칸이 없는 자료는 칸 없이 그대로
    const plain = JSON.parse(parse(buildHtml({ title: 't', css: '', script: '', payload: payload() })).querySelector('script#board-data')!.textContent!) as ExportPayload
    expect('picks' in plain).toBe(false)
    expect('picks' in unpackPayload(plain)).toBe(false)
  })
})
