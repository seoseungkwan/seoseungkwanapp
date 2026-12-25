// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ds } from '@/components/ui/classes'
import type { HelperSeen } from '@/lib/autoUpload/helperSeen'
import { LATEST_UIS_HELPER } from '@/lib/bridge/uisVersions'
import { LATEST_HELPER } from '@/lib/bridge/versions'
import type { EmrKind } from '@/types/clinicProfile'
import { HelperNote, HelperState } from './HelperCells'

// '도우미' 칸과 안내 줄 (specs/helper-status REQ-18404, 시안 docs/mockups/helper-status · 의사랑은 specs/uis-helper-status REQ-20503). 글자는 명세 '화면 글자' 그대로, 판 · 때는 지어낸 값이다
const TODAY = '2026-12-22'
const seen = (version: string, at = '2026-12-22T13:58:00+09:00'): HelperSeen => ({ version, seenAt: at })
type List = ReadonlyMap<string, HelperSeen> | null
type Emrs = ReadonlyMap<string, EmrKind> | null
const draw = (emr: EmrKind, lists: { bit: List; uisarang: List }, emrs: Emrs = null) => render(<HelperState id="h1" emr={emr} lists={{ ...lists, emrs }} today={TODAY} />).container.firstElementChild as HTMLElement
/** 비트 목록만 있는 칸 */
const cell = (emr: EmrKind, bit: List) => draw(emr, { bit, uisarang: new Map() })
const tokens = (el: Element) => [...el.classList]

afterEach(cleanup)

describe('HelperState', () => {
  it.each([
    [LATEST_HELPER, '새 판', ds.chip.positive, '가장 새 도우미예요.'],
    ['0.28.0', '옛 판', ds.chip.warning, '저절로 새 판으로 바뀌어요. 하루가 지나도 그대로면 그 PC에서 웹앱을 모두 닫고 PC를 켠 채 15분쯤 두세요.'],
    ['0.18.2', '손으로 설치', ds.chip.negative, '이 판은 저절로 안 바뀌어요. 자료실의 새 도우미를 그 PC에 한 번 설치해 주세요.'],
  ])('AC-18404.2: 판 %s은 첫 줄에 판 번호와 "%s" 칩, 둘째 줄에 마지막 연결, 마우스 글은 칩마다 정한 글', (version, chip, chipClass, tip) => {
    const el = cell('bit', new Map([['h1', seen(version)]]))
    expect(el.getAttribute('title')).toBe(tip)
    const [first, second] = [...el.children]
    expect([...first!.children].map((part) => part.textContent)).toEqual([version, chip])
    expect(first!.lastElementChild!.className).toBe(chipClass)
    expect(second!.textContent).toBe('오늘 오후 1:58 연결')
    expect(tokens(second!)).toEqual(expect.arrayContaining(['text-caption', 'text-muted']))
    expect(tokens(second!)).not.toContain('text-warning')
  })

  it('AC-18403.3 · AC-18404.2: 사흘 넘게 연결이 없으면 둘째 줄이 노란 글(500)이다', () => {
    const second = cell('bit', new Map([['h1', seen(LATEST_HELPER, '2026-12-17T09:00:00+09:00')]])).lastElementChild!
    expect(second.textContent).toBe('5일째 연결 없음')
    expect(tokens(second)).toEqual(expect.arrayContaining(['text-caption', 'font-medium', 'text-warning']))
    expect(tokens(second)).not.toContain('text-muted')
  })

  it('AC-18404.2 · AC-20503.3: 비트 의원인데 적힌 줄이 없으면 "기록 없음", 비트도 의사랑도 쓰지 않는 의원은 줄이 있어도 "–"이다', () => {
    const none = cell('bit', new Map([['h2', seen(LATEST_HELPER)]]))
    expect([none.textContent, none.getAttribute('title')]).toEqual(['기록 없음', '아직 이 의원 비트 PC가 연결된 적이 없어요. 그 PC에서 웹앱을 한 번 열면 나와요.'])
    for (const emr of ['egis', 'other'] as const) {
      const el = cell(emr, new Map([['h1', seen(LATEST_HELPER)]]))
      expect([el.textContent, el.getAttribute('title')]).toEqual(['–', '비트나 의사랑을 쓰는 의원만 보여요.'])
    }
  })

  it('AC-18404.4: 목록을 읽지 못했으면(null) 비트 의원은 "—"이고 기록 없음이라고 하지 않는다. 비트를 쓰지 않는 의원은 그대로 "–"', () => {
    const el = cell('bit', null)
    expect([el.textContent, el.getAttribute('title')]).toEqual(['—', null])
    expect(cell('egis', null).textContent).toBe('–')
  })

  it.each([
    [LATEST_UIS_HELPER, '새 판', ds.chip.positive, '가장 새 도우미예요.'],
    ['1.1.0', '옛 판', ds.chip.warning, '저절로 새 판으로 바뀌어요. 하루가 지나도 그대로면 그 PC를 켠 채 15분쯤 쓰지 말고 두세요.'],
  ])('AC-20503.3: 의사랑 의원은 의사랑 목록의 판 %s을 비트와 같은 모양의 "%s" 칩으로 보인다', (version, chip, chipClass, tip) => {
    const el = draw('uisarang', { bit: new Map([['h1', seen(LATEST_HELPER, '2026-11-01T09:00:00+09:00')]]), uisarang: new Map([['h1', seen(version)]]) })
    expect([el.getAttribute('title'), el.lastElementChild!.textContent]).toEqual([tip, '오늘 오후 1:58 연결'])
    expect([...el.firstElementChild!.children].map((part) => part.textContent)).toEqual([version, chip])
    expect(el.firstElementChild!.lastElementChild!.className).toBe(chipClass)
  })

  it('AC-20503.3: 의사랑 의원은 비트 목록에만 줄이 있으면(전에 비트를 씀) "기록 없음"이고, 사흘 넘으면 노란 글이다', () => {
    const none = draw('uisarang', { bit: new Map([['h1', seen(LATEST_HELPER)]]), uisarang: new Map() })
    expect([none.textContent, none.getAttribute('title')]).toEqual(['기록 없음', '아직 이 의원 의사랑 PC가 연결된 적이 없어요. 그 PC에서 웹앱을 한 번 열면 나와요.'])
    const late = draw('uisarang', { bit: null, uisarang: new Map([['h1', seen('1.2.0', '2026-12-17T09:00:00+09:00')]]) }).lastElementChild!
    expect(late.textContent).toBe('5일째 연결 없음')
    expect(tokens(late)).toContain('text-warning')
  })

  it('AC-20503.3: 가입은 비트로 하고 병원 정보에서 의사랑으로 바꾼 의원은 의사랑으로, 거꾸로 바꾼 의원은 비트로 보인다', () => {
    const lists = { bit: new Map([['h1', seen('0.28.0')]]), uisarang: new Map([['h1', seen(LATEST_UIS_HELPER)]]) }
    expect(draw('bit', lists, new Map([['h1', 'uisarang']])).textContent).toContain(`${LATEST_UIS_HELPER}새 판`)
    expect(draw('uisarang', lists, new Map([['h1', 'bit']])).textContent).toContain('0.28.0옛 판')
    expect(draw('bit', lists, new Map([['h1', 'egis']])).textContent).toBe('–')
    // 목록에 없는 병원은 가입 때 값
    expect(draw('bit', lists, new Map([['h2', 'uisarang']])).textContent).toContain('0.28.0')
  })

  it('AC-20503.5: 한 목록만 못 읽으면 그 프로그램을 쓰는 의원의 칸만 "—"이다', () => {
    const list = new Map([['h1', seen('1.2.0')]])
    expect(draw('uisarang', { bit: list, uisarang: null }).textContent).toBe('—')
    expect(draw('bit', { bit: list, uisarang: null }).textContent).toContain('1.2.0')
    expect(draw('uisarang', { bit: null, uisarang: list }).textContent).toContain('1.2.0')
  })
})

describe('HelperNote', () => {
  const BIT = new Map([['h1', seen(LATEST_HELPER)], ['h2', seen('0.28.0')], ['h3', seen('0.18.2')]])
  const UIS = new Map([['h5', seen(LATEST_UIS_HELPER)], ['h6', seen('1.1.0')]])
  const BIT_LINE = `비트를 쓰는 의원 4곳 가운데 새 판(${LATEST_HELPER}) 1곳 · 옛 판 2곳 · 기록 없음 1곳. `
  const UIS_LINE = `의사랑을 쓰는 의원 3곳 가운데 새 판(${LATEST_UIS_HELPER}) 1곳 · 옛 판 1곳 · 기록 없음 1곳. `
  const TAIL = '그 의원 PC가 사이트에 마지막으로 연결됐을 때의 판과 때예요. PC가 여러 대면 가장 최근에 연결된 PC 것이에요.'
  const rowsOf = (...emrs: EmrKind[]) => emrs.map((emr, i) => ({ id: `h${i + 1}`, emr }))
  const BOTH = rowsOf('bit', 'bit', 'bit', 'bit', 'uisarang', 'uisarang', 'uisarang', 'egis')

  it('AC-18404.3 · AC-20503.4: 의사랑 의원이 없으면 비트 곳 수와 설명만 보인다', () => {
    render(<HelperNote rows={rowsOf('bit', 'bit', 'bit', 'bit', 'egis')} lists={{ bit: BIT, uisarang: new Map(), emrs: null }} />)
    const bold = screen.getByText('도우미')
    expect(bold.tagName).toBe('B')
    const note = bold.closest('p')!
    expect(note.textContent).toBe(`도우미 · ${BIT_LINE}${TAIL}`)
    expect(note.firstElementChild!.tagName).toBe('svg')
  })

  it('AC-20503.4: 의사랑 의원이 있으면 비트 곳 수 다음에 의사랑 곳 수가 나온다', () => {
    expect(render(<HelperNote rows={BOTH} lists={{ bit: BIT, uisarang: UIS, emrs: null }} />).container.textContent).toBe(`도우미 · ${BIT_LINE}${UIS_LINE}${TAIL}`)
  })

  it('AC-20503.4: 곳 수는 지금 쓰는 프로그램으로 센다(가입은 모두 비트)', () => {
    const now = new Map(BOTH.map(({ id, emr }) => [id, emr] as const))
    const rows = BOTH.map(({ id }) => ({ id, emr: 'bit' as const }))
    expect(render(<HelperNote rows={rows} lists={{ bit: BIT, uisarang: UIS, emrs: now }} />).container.textContent).toBe(`도우미 · ${BIT_LINE}${UIS_LINE}${TAIL}`)
  })

  it('AC-20503.5: 읽은 쪽만 나오고, 둘 다 못 읽으면 줄이 없다', () => {
    const text = (bit: List, uisarang: List) => render(<HelperNote rows={BOTH} lists={{ bit, uisarang, emrs: null }} />).container.textContent
    expect(text(BIT, null)).toBe(`도우미 · ${BIT_LINE}${TAIL}`)
    expect(text(null, UIS)).toBe(`도우미 · ${UIS_LINE}${TAIL}`)
    expect(text(null, null)).toBe('')
    expect(render(<HelperNote rows={rowsOf('bit')} lists={{ bit: null, uisarang: UIS, emrs: null }} />).container.textContent).toBe('')
  })
})
