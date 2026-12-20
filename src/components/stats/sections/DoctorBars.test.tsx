// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BRIGHT_FILLS, classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { BarList, BarRow, CAT_FILL, catOf, HEAT_TONE, HeatTable, LineName } from './DoctorBars'

// 원장님별 막대 · 열지도 색 짝 (ui-glow REQ-17109 AC-17109.2, design.md '대비 짝' · §6 밝은 채움 목록, ADR-093).
// 칸마다 글자 토큰과 바탕 토큰 짝이 '대비 짝' 표나 밝은 채움 목록(BRIGHT_FILLS, 그 위 글자는 text-surface)에 있고, 어두운 값으로 셈해 4.5:1 이상이다.
// text-surface(어두운 화면에서는 거의 검정)는 밝은 바탕(st-h4 · st-h5) 위에만 쓴다. 대비는 globals.css :root(어두운 값)를 그대로 읽어 셈한다.
// 원장님 이름 · 숫자는 모두 지어낸 것이다

afterEach(cleanup)

const CSS = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
// layer 밖 맨 앞 :root 블록(어두운 값)
const ROOT_VARS = (() => {
  const start = CSS.search(/^:root\s*\{/m)
  const body = CSS.slice(CSS.indexOf('{', start) + 1, CSS.indexOf('\n}', start))
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]))
})()
const hexOf = (token: string) => {
  const value = ROOT_VARS[token]
  expect(value, `${token}는 :root에 16진수 값으로 있다`).toMatch(/^#[0-9A-Fa-f]{6}$/)
  return value!
}
const luminance = (hex: string) => {
  const lin = (at: number) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5)
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
// class 이름 → 토큰 이름(bg-st-h3 → --st-h3)
const tokenOf = (cls: string) => `--${cls.replace(/^(?:bg|text)-/, '')}`

// design.md '대비 짝'의 열지도 줄(어두운 값 셈, 가장 낮은 대비 st-ink / st-h3 5.88)
const PAIR_TABLE: ReadonlyArray<readonly [text: string, back: string]> = [
  ['text-st-muted', 'bg-st-h0'],
  ['text-st-ink', 'bg-st-h1'],
  ['text-st-ink', 'bg-st-h2'],
  ['text-st-ink', 'bg-st-h3'],
]
const listed = (text: string, back: string) => PAIR_TABLE.some(([t, b]) => t === text && b === back) || (text === 'text-surface' && BRIGHT_FILLS.includes(back))
const pairOf = (tone: string) => {
  const words = tone.split(/\s+/)
  const backs = words.filter((w) => /^bg-/.test(w))
  const texts = words.filter((w) => /^text-/.test(w))
  expect(backs, tone).toHaveLength(1)
  expect(texts, tone).toHaveLength(1)
  return { back: backs[0]!, text: texts[0]! }
}

describe('AC-17109.2: 열지도 칸(HEAT_TONE) 글자 · 바탕 짝', () => {
  it('AC-17109.2: 여섯 단계마다 짝이 대비 짝 표나 밝은 채움 목록에 있다', () => {
    expect(HEAT_TONE).toHaveLength(6)
    const off = HEAT_TONE.map(pairOf).filter(({ text, back }) => !listed(text, back))
    expect(off).toEqual([])
  })

  it('AC-17109.2: 어두운 값으로 셈해 여섯 단계 모두 4.5:1 이상이다', () => {
    const low = HEAT_TONE.map(pairOf)
      .map(({ text, back }) => ({ tone: `${text} / ${back}`, ratio: contrast(hexOf(tokenOf(text)), hexOf(tokenOf(back))) }))
      .filter(({ ratio }) => ratio < 4.5)
      .map(({ tone, ratio }) => `${tone}: ${ratio.toFixed(2)}`)
    expect(low).toEqual([])
  })

  it('AC-17109.2: text-surface는 밝은 바탕(st-h4 · st-h5) 칸에만 쓴다', () => {
    const withSurface = HEAT_TONE.flatMap((tone, level) => (tone.split(/\s+/).includes('text-surface') ? [level] : []))
    expect(withSurface).toEqual([4, 5])
    expect(withSurface.map((level) => pairOf(HEAT_TONE[level]!).back)).toEqual(['bg-st-h4', 'bg-st-h5'])
  })

  it('AC-17109.2: 그린 표의 칸마다 단계 class를 받고, 칸 숫자 · 덧글이 그대로 보인다', () => {
    const { container } = render(
      <HeatTable
        label="도수치료"
        sub="1건당"
        columns={['월', '화', '수', '목', '금', '토']}
        rows={[{ who: '김하늘', cells: [0, 1, 2, 3, 4, 5].map((level) => ({ main: `${level * 10}%`, sub: `${level}건`, level })) }]}
      />,
    )
    const cells = [...container.querySelectorAll('td')]
    expect(cells).toHaveLength(6)
    cells.forEach((cell, level) => {
      for (const word of HEAT_TONE[level]!.split(' ')) expect(cell.classList.contains(word), `${level}: ${word}`).toBe(true)
      expect(cell.textContent).toBe(`${level * 10}%${level}건`)
    })
    expect(within(container).getByText('김하늘')).toBeTruthy()
  })
})

describe('AC-17109.2: 원장님 막대 색(CAT_FILL)', () => {
  it('AC-17109.2: 다섯 색이 모두 밝은 채움 목록에 있다(그 위 글자를 쓴다면 text-surface뿐)', () => {
    expect(CAT_FILL).toHaveLength(5)
    expect(CAT_FILL.filter((fill) => !BRIGHT_FILLS.includes(fill))).toEqual([])
  })

  it('AC-17109.2: 막대 채움은 바탕 칸(bg-canvas) 위에서 어두운 값으로 3:1 이상 보인다(꾸밈 아닌 그림 대비)', () => {
    const low = CAT_FILL.map((fill) => ({ fill, ratio: contrast(hexOf(tokenOf(fill)), hexOf('--canvas')) })).filter(({ ratio }) => ratio < 3)
    expect(low).toEqual([])
  })

  it('AC-17109.2: 그린 막대 채움 칸에는 글자가 없고, 이름 · 값 글은 채움 밖에서 보인다', () => {
    const { container } = render(
      <BarList>
        <BarRow
          head={<LineName label="도수치료" sub="처방 비율" />}
          bars={[
            { who: '김하늘', tone: catOf(0), width: 60, value: '33.1%' },
            { who: '이바다', tone: catOf(6), width: 20, value: '9.8%', faint: true },
          ]}
          diff={233}
        />
      </BarList>,
    )
    const fills = [...container.querySelectorAll('[data-fill]')]
    expect(fills.map((fill) => fill.textContent)).toEqual(['', ''])
    expect(fills[0]!.classList.contains('bg-cat-1')).toBe(true)
    expect(fills[1]!.classList.contains('bg-cat-2')).toBe(true)
    for (const text of ['도수치료', '처방 비율', '김하늘', '이바다', '33.1%', '9.8%', '23.3%p']) expect(within(container).getByText(text)).toBeTruthy()
  })
})

describe('AC-17109.2 · AC-17118.1: DoctorBars 소스 뒤집힘 규칙', () => {
  it('AC-17109.2: DoctorBars.tsx의 class 글에 뒤집힘 규칙(bg-ink · 채움 없는 text-surface · 채움 위 밝은 글자 · 진한 예약 색 위 글자)이 걸리지 않는다', () => {
    const file = 'src/components/stats/sections/DoctorBars.tsx'
    const texts = classTextsOf(readFileSync(join(process.cwd(), file), 'utf8'), file)
    expect(texts.length).toBeGreaterThan(10)
    expect(texts.flatMap((text) => darkBreaks(text).map((why) => `${text} → ${why}`))).toEqual([])
  })
})
