import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ChildNode, Container, Rule } from 'postcss'
import { describe, expect, it } from 'vitest'

// 움직임 줄이기에서 새 움직임이 하나도 살아 있지 않다 (ui-glow REQ-17104 AC-17104.4, design.md §4).
// 실제 Tailwind(postcss)와 globals.css를 같이 돌린 CSS를 읽고, 미디어 조건을 그 기기처럼 맞춰 본 뒤 남는 규칙의 움직임 선언을 센다
const ROOT = process.cwd()
const GLOBALS = join(ROOT, 'src/app/globals.css')

// 새 움직임을 다는 표시(design.md §4) — 이 표시가 든 선택자는 모두 본다
const GLOW_MARKS = ['[data-rise', '[data-draw', '[data-reveal', '[data-drift', '[data-login-glow', '[data-leaving', '[data-tab-runner']
// ui-mockb(design.md §2 움직임 표, ADR-094): 시안 B 움직임 40개를 트는 표시(과 창 열기). 모두 움직임을 켠 기기 블록 안에만 움직임이 있다
const MOCKB_MARKS = [
  '[role="dialog"]', '[data-fade', '[data-track', '[data-grow', '[data-pop', '[data-toast', '[data-slide', '[data-glint', '[data-lift', '[data-dissolve',
  '[data-veil', '[data-ray', '[data-expand', '[data-mark', '[data-pulse', '[data-stretch', '[data-progress', '[data-roam', '[data-word-light', '[data-type',
  '[data-depart', '[data-arrive', '[data-enter', '[data-sheen', '[data-breath', '[data-fill', '[data-trace', '[data-tip', '[data-slot', '[data-ring',
  '[data-done', '[data-fold', '[data-flip', '[data-verify', '[data-checked',
]
// motion-smooth(AC-17401.3 · AC-17404.1): 들어온 뒤 덮개([data-arrival] — '[data-arrive'가 잡음)와 대시보드 뼈대 늦게 나타나기
const SMOOTH_MARKS = ['[data-skeleton']
const NEW_MARKS = [...GLOW_MARKS, ...MOCKB_MARKS, ...SMOOTH_MARKS]
// 움직임 선언: animation · transition과 그 낱개(접두사 포함)
const MOTION_PROP = /^(?:-webkit-)?(?:animation|transition)(?:-|$)/

type Device = 'reduce' | 'no-preference'

// 기기 조건에 맞는가: 움직임 조건은 그 기기 값으로, 인쇄는 화면이 아니므로 거짓, 그 밖(화면 폭 · screen)은 참으로 본다
function mediaMatches(params: string, device: Device): boolean {
  const p = params.replace(/\s+/g, ' ').trim()
  if (/prefers-reduced-motion:\s*no-preference/.test(p)) return device === 'no-preference'
  if (/prefers-reduced-motion:\s*reduce/.test(p)) return device === 'reduce'
  if (/^print\b/.test(p)) return false
  return true
}
function alive(rule: Rule, device: Device): boolean {
  for (let node: Container | undefined = rule.parent as Container | undefined; node; node = node.parent as Container | undefined) {
    if (node.type === 'atrule') {
      const at = node as unknown as { name: string; params: string }
      if (at.name === 'media' && !mediaMatches(at.params, device)) return false
      if (at.name === 'keyframes') return false
    }
  }
  return true
}

async function builtCss(): Promise<string> {
  const { default: postcss } = await import('postcss')
  const { default: tailwind } = await import('@tailwindcss/postcss')
  return (await postcss([tailwind({ base: ROOT, optimize: false })]).process(readFileSync(GLOBALS, 'utf8'), { from: GLOBALS })).css
}

/** 그 기기에서 살아 있는 새 표시 선택자의 움직임 선언: '선택자 { 속성: 값 }' */
async function motionsFor(device: Device): Promise<string[]> {
  const { default: postcss } = await import('postcss')
  const root = postcss.parse(await builtCss())
  const found: string[] = []
  root.walkRules((rule) => {
    if (!NEW_MARKS.some((mark) => rule.selector.includes(mark)) || !alive(rule, device)) return
    rule.each((node: ChildNode) => {
      if (node.type === 'decl' && MOTION_PROP.test(node.prop)) found.push(`${rule.selector.replace(/\s+/g, ' ')} { ${node.prop}: ${node.value.replace(/\s+/g, ' ')} }`)
    })
  })
  return found
}

describe('AC-17104.4: 움직임 줄이기 미디어를 켜면 새 선택자의 움직임 선언이 하나도 살아 있지 않다', () => {
  it('AC-17104.4: 기기 조건 맞추기 자체가 맞다(빈 검사가 아니다)', () => {
    expect(mediaMatches('(prefers-reduced-motion: no-preference)', 'reduce')).toBe(false)
    expect(mediaMatches('(prefers-reduced-motion: no-preference)', 'no-preference')).toBe(true)
    expect(mediaMatches('(prefers-reduced-motion: reduce)', 'reduce')).toBe(true)
    expect(mediaMatches('print', 'no-preference')).toBe(false)
    expect(mediaMatches('(max-width: 767.98px)', 'reduce')).toBe(true)
  })

  it('AC-17104.4·AC-17201.1: 움직임을 켠 기기에서는 일곱 표시(등장 · 선 긋기 · 머리말 · 입자 · 바탕 빛 · 나가기 · 탭 밑줄)와 시안 B 표시가 모두 움직임 선언을 가진다', async () => {
    const motions = await motionsFor('no-preference')
    for (const mark of NEW_MARKS) expect(motions.filter((line) => line.includes(mark)).length, mark).toBeGreaterThan(0)
    expect(motions.some((line) => /\[data-rise\] \{ animation: ui-rise /.test(line))).toBe(true)
    expect(motions.some((line) => /\[data-tab-runner\] \{ transition: /.test(line))).toBe(true)
  }, 30_000)

  it('AC-17104.4: 움직임 줄이기 기기에서는 새 표시 선택자의 animation · transition 선언이 하나도 남지 않고, 전역 끄기 규칙은 그대로 있다', async () => {
    expect(await motionsFor('reduce')).toEqual([])
    const { default: postcss } = await import('postcss')
    const root = postcss.parse(await builtCss())
    const offs: string[] = []
    root.walkRules((rule) => {
      if (rule.selector.replace(/\s+/g, ' ') !== '*, *::before, *::after' || !alive(rule, 'reduce')) return
      rule.walkDecls((decl) => {
        offs.push(`${decl.prop}: ${decl.value}${decl.important ? ' !important' : ''}`)
      })
    })
    expect(offs).toEqual(['animation: none !important', 'transition: none !important'])
  }, 30_000)
})
