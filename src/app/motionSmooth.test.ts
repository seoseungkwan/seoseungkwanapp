import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import postcss, { type AtRule, type Container, type Rule } from 'postcss'
import { describe, expect, it } from 'vitest'

// 움직임 끊김 줄이기 (motion-smooth REQ-17401 · REQ-17402, design.md §1 · §2, notes/measure.md).
// globals.css 글을 postcss로 읽어 규칙이 놓인 자리(맨 위 · 움직임을 켠 기기 블록 · 키프레임)와 선언을 본다
const css = postcss.parse(readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8'))
const NO_PREF = 'prefers-reduced-motion: no-preference'

/** 규칙이 든 바깥 at-rule 머리들(바깥부터) */
function parents(rule: Rule): string[] {
  const out: string[] = []
  for (let node = rule.parent as Container | undefined; node && node.type !== 'root'; node = node.parent as Container | undefined) {
    if (node.type === 'atrule') out.unshift(`@${(node as AtRule).name} ${(node as AtRule).params}`.trim())
  }
  return out
}
const norm = (s: string) => s.replace(/\s+/g, ' ').trim()

/** 선택자가 같은 규칙들: [바깥 머리, { 속성: 값 }] */
function rulesOf(selector: string): Array<[string[], Record<string, string>]> {
  const found: Array<[string[], Record<string, string>]> = []
  css.walkRules((rule) => {
    if (norm(rule.selector) !== selector) return
    const decls: Record<string, string> = {}
    rule.walkDecls((d) => void (decls[d.prop] = norm(d.value)))
    found.push([parents(rule), decls])
  })
  return found
}
const inMotion = (at: string[]) => at.length === 1 && at[0] === `@media (${NO_PREF})`

/** 움직임을 켠 기기 블록 안 키프레임의 단계: { '0%': { opacity: '0' } } */
function keyframes(name: string): Record<string, Record<string, string>> {
  const steps: Record<string, Record<string, string>> = {}
  let count = 0
  css.walkAtRules('keyframes', (at) => {
    if (at.params !== name) return
    count++
    expect(parents(at as unknown as Rule), name).toEqual([`@media (${NO_PREF})`])
    at.walkRules((step) => {
      const decls: Record<string, string> = {}
      step.walkDecls((d) => void (decls[d.prop] = norm(d.value)))
      steps[norm(step.selector)] = decls
    })
  })
  expect(count, name).toBe(1)
  return steps
}

describe('REQ-17401 들어가는 장면 이어 그리기', () => {
  it('AC-17401.1: 가림막은 14%에 다 덮은 뒤 끝까지 덮고(ui-cross 끝도 1) forwards로 그대로 남으며, 덮는 동안 누름을 받는다', () => {
    expect(keyframes('ui-cross')).toEqual({ '0%': { opacity: '0' }, '14%, 100%': { opacity: '1' } })
    expect(rulesOf('[data-veil][data-on]')).toEqual([[[`@media (${NO_PREF})`], { animation: 'ui-cross 680ms ease-in-out forwards', 'pointer-events': 'auto' }]])
  })

  it('AC-17401.1: 가운데 로고(ui-mark-in, 끝 opacity 0)도 forwards로 끝 모습을 지켜 가림막이 남은 동안 다시 보이지 않는다', () => {
    const steps = keyframes('ui-mark-in')
    expect(steps['100%']?.opacity).toBe('0')
    expect(rulesOf('[data-veil][data-on] [data-mark]')).toEqual([[[`@media (${NO_PREF})`], { animation: 'ui-mark-in 680ms cubic-bezier(.19, .8, .22, 1) forwards' }]])
  })

  it('AC-17401.3: [data-arrival]은 맨 위 규칙 하나로 평소 안 보이고(opacity 0 · pointer-events none) 바탕은 판과 같은 그라데이션이다', () => {
    const rules = rulesOf('[data-arrival]')
    const top = rules.filter(([at]) => at.length === 0)
    expect(top).toEqual([[[], {
      opacity: '0',
      'pointer-events': 'none',
      background: 'radial-gradient(ellipse at center, var(--accent-soft), var(--surface) 72%)',
    }]])
    // 판(data-expand)의 바탕과 같은 글이다 — 두 페이지 사이에서 바뀌는 것이 보이지 않게
    expect(rulesOf('[data-expand]').find(([at]) => at.length === 0)?.[1].background).toBe(top[0]![1].background)
  })

  it('AC-17401.3: 움직임을 켠 기기 블록 안에서만 막 들어온 화면([data-arriving] — <html>에 단다)이 덮개를 1로 덮고 누름을 받으며(아래 링크가 눌리지 않음), 뗄 때 240ms에 걷힌다', () => {
    expect(rulesOf('[data-arriving] [data-arrival]')).toEqual([[[`@media (${NO_PREF})`], { opacity: '1', 'pointer-events': 'auto' }]])
    const moving = rulesOf('[data-arrival]').filter(([at]) => at.length > 0)
    expect(moving).toEqual([[[`@media (${NO_PREF})`], { transition: 'opacity 240ms ease-out' }]])
    expect(moving.every(([at]) => inMotion(at))).toBe(true)
  })
})

describe('REQ-17402 누른 직후 멈추지 않게', () => {
  it('AC-17402.1: ui-dissolve 끝은 사라짐 · 1.16 커짐뿐(흐림 없음), ui-lift 끝은 사라짐 · 위로 12px뿐(커짐 없음)이다', () => {
    expect(keyframes('ui-dissolve')).toEqual({ to: { opacity: '0', transform: 'scale(1.16)' } })
    expect(keyframes('ui-lift')).toEqual({ to: { opacity: '0', transform: 'translateY(-12px)' } })
  })

  it('AC-17402.1: 트는 선택자 · 시간 · 늦춤은 그대로다', () => {
    expect(rulesOf('[data-leaving] [data-dissolve]')).toEqual([[[`@media (${NO_PREF})`], { animation: 'ui-dissolve 400ms ease-in both' }]])
    expect(rulesOf('[data-leaving] [data-lift]')).toEqual([[[`@media (${NO_PREF})`], { animation: 'ui-lift 440ms ease-in both' }]])
  })
})

describe('REQ-17404 뼈대가 번쩍이지 않는다', () => {
  it('AC-17404.1: 뼈대는 움직임을 켠 기기 블록 안에서만 200ms 늦게 240ms에 나타나고(ui-fade, 새 키프레임 없음), 맨 위 규칙이 없어 움직임 줄이기면 곧바로 보인다', () => {
    expect(rulesOf('[data-skeleton]')).toEqual([[[`@media (${NO_PREF})`], { animation: 'ui-fade 240ms ease-out 200ms backwards' }]])
    expect(keyframes('ui-fade')).toEqual({ from: { opacity: '0' } })
  })
})
