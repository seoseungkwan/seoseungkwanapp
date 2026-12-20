import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BRIGHT_FILLS } from '@/components/ui/darkRules'

// 글자 대비 셈 (ui-glow REQ-17105 AC-17105.1~.5, design.md '대비 짝', WCAG 2 대비 = (밝은 L + 0.05) / (어두운 L + 0.05)).
// globals.css의 토큰 값을 그대로 읽어 셈한다 — 값을 고치면 이 시험이 바로 다시 셈한다
const ROOT = process.cwd()
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const CSS = withoutComments(readFileSync(join(ROOT, 'src/app/globals.css'), 'utf8'))

// 맨 위(어느 블록에도 들지 않은) 규칙들: [머리, 몸통]
function topRules(body: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  let depth = 0
  let start = 0
  let head = ''
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '{') {
      if (depth === 0) {
        head = body.slice(start, i).trim().replace(/\s+/g, ' ')
        start = i + 1
      }
      depth++
    } else if (body[i] === '}') {
      depth--
      if (depth === 0) {
        out.push([head, body.slice(start, i)])
        start = i + 1
      }
    } else if (body[i] === ';' && depth === 0) start = i + 1
  }
  return out
}
const varsOf = (body: string): Record<string, string> =>
  Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim().replace(/\s+/g, ' ')]))
const blockVars = (head: string) => {
  const found = topRules(CSS).filter(([h]) => h === head)
  expect(found, `${head} 블록은 layer 밖에 하나다`).toHaveLength(1)
  return varsOf(found[0]![1])
}

type Rgba = { r: number; g: number; b: number; a: number }
type Scope = ReadonlyArray<Record<string, string>>

// 괄호 밖 쉼표로 나눈다
function splitTop(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const ch of text) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      parts.push(current.trim())
      current = ''
    } else current += ch
  }
  parts.push(current.trim())
  return parts
}

function hslToRgb(h: number, s: number, l: number): Rgba {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255, a: 1 }
}

/** 토큰 값 하나를 색으로: 16진수 · hsl() · transparent · var(--이름) · color-mix(in srgb, A p%, B) */
function colorOf(value: string, scope: Scope): Rgba {
  const v = value.trim()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v)
  if (hex) {
    const digits = hex[1]!.length === 3 ? [...hex[1]!].map((d) => d + d).join('') : hex[1]!
    return { r: parseInt(digits.slice(0, 2), 16), g: parseInt(digits.slice(2, 4), 16), b: parseInt(digits.slice(4, 6), 16), a: 1 }
  }
  if (v === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  const hsl = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/.exec(v)
  if (hsl) return hslToRgb(Number(hsl[1]), Number(hsl[2]) / 100, Number(hsl[3]) / 100)
  const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(v)
  if (ref) {
    const found = scope.find((vars) => ref[1]! in vars)
    if (!found) throw new Error(`토큰 ${ref[1]}가 없다`)
    return colorOf(found[ref[1]!]!, scope)
  }
  const mix = /^color-mix\(\s*in srgb\s*,(.*)\)$/.exec(v)
  if (mix) {
    const [first, second] = splitTop(mix[1]!)
    const part = (text: string) => {
      const m = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(text.trim())!
      return { color: colorOf(m[1]!, scope), share: m[2] === undefined ? null : Number(m[2]) / 100 }
    }
    const a = part(first!)
    const b = part(second!)
    const p = a.share ?? (b.share === null ? 0.5 : 1 - b.share)
    const q = b.share ?? 1 - p
    const alpha = a.color.a * p + b.color.a * q
    // 투명도가 있으면 미리 곱한 값으로 섞는다(CSS Color 5)
    const channel = (key: 'r' | 'g' | 'b') => (alpha === 0 ? 0 : (a.color[key] * a.color.a * p + b.color[key] * b.color.a * q) / alpha)
    return { r: channel('r'), g: channel('g'), b: channel('b'), a: alpha }
  }
  throw new Error(`읽지 못한 색 값: ${v}`)
}

const luminance = ({ r, g, b }: Rgba) => {
  const lin = (c: number) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}
/** 두 색의 대비(늘 1 이상, 차례 상관없음) */
function contrast(one: Rgba, two: Rgba): number {
  expect(one.a, '글자 색은 불투명해야 셈한다').toBe(1)
  expect(two.a, '바탕 색은 불투명해야 셈한다').toBe(1)
  const [hi, lo] = [luminance(one), luminance(two)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

const dark = (): Scope => [blockVars(':root')]
// 울타리 안: 다시 적은 값이 먼저, 없으면 :root 값(물려받음)
const paper = (): Scope => [blockVars('[data-paper]'), blockVars(':root')]
const tokenColor = (name: string, scope: Scope) => colorOf(`var(${name})`, scope)
const ratio = (text: string, back: string, scope: Scope) => contrast(tokenColor(text, scope), tokenColor(back, scope))
const at = (scope: Scope) => (text: string, back: string) => `${text} / ${back}: ${ratio(text, back, scope).toFixed(2)}`

const CAL_COLORS = ['lavender', 'sage', 'grape', 'flamingo', 'banana', 'tangerine', 'peacock', 'graphite', 'blueberry', 'basil', 'tomato', 'default']
const LEAVES = ['annual', 'half', 'family', 'sick', 'maternity', 'unpaid']

describe('AC-17105.5: 대비 셈 함수', () => {
  it('AC-17105.5: 알려진 짝을 맞게 낸다 — 흰/검정 21:1, 같은 색 1:1, #767676/흰 4.54:1, 차례가 바뀌어도 같다', () => {
    const white = colorOf('#FFFFFF', [])
    const black = colorOf('#000', [])
    expect(contrast(white, black)).toBeCloseTo(21, 5)
    expect(contrast(black, white)).toBeCloseTo(21, 5)
    expect(contrast(white, white)).toBeCloseTo(1, 10)
    expect(contrast(colorOf('#767676', []), white)).toBeCloseTo(4.54, 2)
    expect(contrast(colorOf('#2563EB', []), white)).toBeCloseTo(5.17, 2)
  })

  it('AC-17105.5: color-mix(in srgb, …)는 섞은 뒤 색으로 셈하고, var(--…)는 그 자리의 값을 따라간다', () => {
    expect(colorOf('color-mix(in srgb, #FFFFFF 50%, #000000)', [])).toEqual({ r: 127.5, g: 127.5, b: 127.5, a: 1 })
    const scope: Scope = [{ '--a': '#FFFFFF', '--b': '#000000', '--m': 'color-mix(in srgb, var(--a) 24%, var(--b))' }]
    const mixed = tokenColor('--m', scope)
    expect(mixed.r).toBeCloseTo(61.2, 6)
    expect(mixed.a).toBe(1)
    // 바깥 값을 덮으면(울타리) 섞은 값도 다시 셈한다
    const fenced = tokenColor('--m', [{ '--b': '#FFFFFF' }, ...scope])
    expect(fenced).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    // 투명과 섞으면 투명도가 남는다(글자 셈에는 쓰지 않는다)
    expect(colorOf('color-mix(in srgb, #2563EB 17%, transparent)', []).a).toBeCloseTo(0.17, 6)
  })

  it('AC-17105.5: 캘린더 기본 색 hsl(217.4157 89% 60.7843%)은 구글 파랑(66·133·244)이다', () => {
    const color = colorOf('hsl(217.4157 89% 60.7843%)', [])
    expect(color.r).toBeCloseTo(66, 0)
    expect(color.g).toBeCloseTo(133, 0)
    expect(color.b).toBeCloseTo(244, 0)
  })
})

describe('AC-17105.1: 어두운 바탕 위 글자 토큰은 4.5:1 이상', () => {
  const TEXT = [
    '--ink',
    '--ink-2',
    '--muted',
    '--accent',
    '--accent-strong',
    '--positive',
    '--negative',
    '--warning',
    '--st-ink',
    '--st-ink-2',
    '--st-muted',
    '--st-warn-ink',
    '--st-f90',
    '--st-ret',
    '--st-ref',
    '--st-up',
    ...[1, 2, 3, 4, 5].map((n) => `--cat-${n}`),
    ...Array.from({ length: 12 }, (_, k) => `--st-doc-${k + 1}`),
    '--q-ink',
    '--q-mark',
    '--q-link',
  ]
  it.each(['--canvas', '--surface', '--raised'])('AC-17105.1: %s 위에서 글자 토큰 서른여섯이 모두 4.5:1 이상이다', (back) => {
    expect(TEXT).toHaveLength(36)
    const low = TEXT.filter((text) => ratio(text, back, dark()) < 4.5).map((text) => at(dark())(text, back))
    expect(low).toEqual([])
  })
})

describe('AC-17105.2: 짝 바탕 위 글자는 4.5:1 이상(design.md 대비 짝 표)', () => {
  const PAIRS: Array<[string, string]> = [
    ['--on-action', '--action'],
    ['--on-action', '--action-hover'],
    ['--accent-strong', '--accent-soft'],
    ['--accent', '--accent-soft'],
    ['--positive', '--positive-soft'],
    ['--negative', '--negative-soft'],
    ['--warning', '--warning-soft'],
    ...CAL_COLORS.flatMap((color): Array<[string, string]> => [
      [`--cal-${color}-on`, `--cal-${color}-soft`],
      ['--muted', `--cal-${color}-soft`],
    ]),
    ...LEAVES.map((kind): [string, string] => [`--leave-${kind}`, `--leave-${kind}-soft`]),
    ...['--q-ink', '--q-mark', '--q-link'].flatMap((text): Array<[string, string]> => [
      [text, '--q-bg'],
      [text, '--q-bg-2'],
    ]),
    ['--st-muted', '--st-h0'],
    ['--st-ink', '--st-h1'],
    ['--st-ink', '--st-h2'],
    ['--st-ink', '--st-h3'],
    ['--st-warn-ink', '--st-ref-2'],
    ['--st-ink', '--st-ref-2'],
  ]

  it('AC-17105.2: 칩 넷 · 기본 단추 · 예약 옅은 칸 · 휴가 칩 · Q 띠 · 열지도 · 참고 칸의 짝이 모두 4.5:1 이상이다', () => {
    expect(PAIRS.length).toBe(7 + 24 + 6 + 6 + 6)
    const low = PAIRS.filter(([text, back]) => ratio(text, back, dark()) < 4.5).map(([text, back]) => at(dark())(text, back))
    expect(low).toEqual([])
  })

  it('AC-17105.2: 예약 글자색(-on)은 열둘 모두 var(--ink)라 옅은 칸 위 대비가 --ink와 같다', () => {
    for (const color of CAL_COLORS) expect(ratio(`--cal-${color}-on`, `--cal-${color}-soft`, dark()), color).toBeCloseTo(ratio('--ink', `--cal-${color}-soft`, dark()), 10)
  })

  it('AC-17105.2: 짝이 아닌 것은 정말 4.5:1이 안 된다 — 기본 단추 위 --surface 글자, 어두운 바탕 위 진한 구글 색 글자(흑연)', () => {
    expect(ratio('--surface', '--action', dark())).toBeLessThan(4.5)
    expect(ratio('--cal-graphite', '--surface', dark())).toBeLessThan(4.5)
  })
})

describe('AC-17105.3: 밝은 채움 목록(BRIGHT_FILLS)의 색 하나하나 위 --surface 글자는 4.5:1 이상', () => {
  it('AC-17105.3: 목록을 뒤집힘 규칙에서 그대로 가져와 색마다 셈한다(목록과 시험이 따로 놀지 않는다)', () => {
    expect(BRIGHT_FILLS.length).toBeGreaterThan(30)
    expect(BRIGHT_FILLS).toContain('bg-accent')
    const low = BRIGHT_FILLS.filter((fill) => ratio('--surface', `--${fill.replace(/^bg-/, '')}`, dark()) < 4.5).map((fill) => at(dark())('--surface', `--${fill.replace(/^bg-/, '')}`))
    expect(low).toEqual([])
  })

  it('AC-17105.3: 4.5 미만인 색(--action · 진한 구글 색)은 목록 밖이다', () => {
    for (const fill of ['bg-action', 'bg-action-hover', ...CAL_COLORS.map((color) => `bg-cal-${color}`)]) expect(BRIGHT_FILLS, fill).not.toContain(fill)
    expect(ratio('--surface', '--action', dark())).toBeLessThan(4.5)
  })
})

describe('AC-17105.4: 밝은 울타리([data-paper]) 안 글자는 지금처럼 4.5:1 이상', () => {
  it.each(['--canvas', '--surface'])('AC-17105.4: 밝은 값 %s 위 --ink · --ink-2 · --muted · --accent가 4.5:1 이상이다', (back) => {
    const low = ['--ink', '--ink-2', '--muted', '--accent'].filter((text) => ratio(text, back, paper()) < 4.5).map((text) => at(paper())(text, back))
    expect(low).toEqual([])
    // 울타리 값은 정말 밝다(어두운 :root 값을 셈한 것이 아니다)
    expect(luminance(tokenColor(back, paper()))).toBeGreaterThan(0.9)
  })
})
