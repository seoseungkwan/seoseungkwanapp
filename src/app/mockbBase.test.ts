import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ds } from '@/components/ui/classes'

// 시안 B 바탕 (ui-mockb REQ-17201, design.md §1 · §2 · §3, ADR-094). 표는 이 시험이 정한다(구현에서 읽지 않는다).
// 움직임 · 장식은 globals.css 글로, 모양 이름은 classes.ts 값으로, 결정 기록은 docs/ADR.md 글로 본다
const ROOT = process.cwd()
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
// 따옴표 안의 "/*"(예: @source not "../**/*.test.ts")는 주석이 아니다
const withoutComments = (css: string) => css.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\/\*[\s\S]*?\*\//g, (match, quoted: string | undefined) => quoted ?? '')
const css = () => withoutComments(read('src/app/globals.css'))
const flat = (text: string) => text.replace(/\s+/g, ' ').trim()
const NO_PREFERENCE = '@media (prefers-reduced-motion: no-preference)'

// 바로 아래 규칙들: [머리, 몸통]
function rulesOf(body: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  let depth = 0
  let start = 0
  let head = ''
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch === '{') {
      if (depth === 0) {
        head = flat(body.slice(start, i))
        start = i + 1
      }
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) {
        out.push([head, body.slice(start, i)])
        start = i + 1
      }
    } else if (ch === ';' && depth === 0) start = i + 1
  }
  return out
}
type Found = { at: string[]; head: string; body: string }
// 모든 규칙(중첩 포함). at = 바깥 머리들. @keyframes 안 단계(from · 50%)도 든다
function allRules(text: string, at: string[] = []): Found[] {
  return rulesOf(text).flatMap(([head, body]): Found[] => (/[{}]/.test(body) ? allRules(body, [...at, head]) : [{ at, head, body }]))
}
const declsOf = (body: string) =>
  body
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d): [string, string] => [d.slice(0, d.indexOf(':')).trim(), flat(d.slice(d.indexOf(':') + 1))])
const noPrefBody = () => rulesOf(css()).filter(([head]) => head === NO_PREFERENCE)[0]?.[1] ?? ''
const topBody = (head: string) => rulesOf(css()).find(([h]) => h === head)?.[1] ?? ''
const varsOf = (body: string) => Object.fromEntries(declsOf(body).filter(([name]) => name.startsWith('--')))

// ── §2 움직임 표: 새 @keyframes 40개와 트는 선택자(움직임을 켠 기기 블록 안)
const MOCKB_MOTIONS: Array<[string, string]> = [
  ['ui-fade', '[data-fade]'],
  ['ui-grow', '[data-grow]'],
  ['ui-pop', '[data-pop]'],
  ['ui-slide', '[data-slide]'],
  ['ui-glint', '[data-glint]::after'],
  ['ui-lift', '[data-leaving] [data-lift]'],
  ['ui-cross', '[data-veil][data-on]'],
  ['ui-pulse', '[data-pulse]::after'],
  ['ui-stretch', '[data-stretch]'],
  ['ui-gather', '[data-veil][data-on] [data-ray]'],
  ['ui-progress', '[data-progress]'],
  ['ui-trail', '[data-progress][data-loading]::after'],
  ['ui-roam', '[data-roam]'],
  ['ui-word-light', '[data-word-light]::after'],
  ['ui-type', '[data-type]'],
  ['ui-caret', '[data-type]::after'],
  ['ui-depart', '[data-depart]'],
  ['ui-arrive', '[data-arrive]'],
  ['ui-drop', '[data-enter] [data-app-header]:not(:has([data-phone-bar]))'],
  ['ui-nav-in', '[data-enter] [data-tabbar]'],
  ['ui-tab-in', '[data-enter] [data-tab]'],
  ['ui-run-in', '[data-enter] [data-runner]'],
  ['ui-expand', '[data-veil][data-on] [data-expand]'],
  ['ui-dissolve', '[data-leaving] [data-dissolve]'],
  ['ui-mark-in', '[data-veil][data-on] [data-mark]'],
  ['ui-sheen', '[data-sheen]:hover::after'],
  ['ui-breath', '[data-breath]::after'],
  ['ui-fill', '[data-fill]'],
  ['ui-trace', '[data-trace]'],
  ['ui-tip', '[data-tip]'],
  ['ui-slot', '[data-slot]'],
  ['ui-ring-fill', '[data-ring]'],
  ['ui-fold', '[data-fold]'],
  ['ui-flip', '[data-flip]'],
  ['ui-verify', '[data-verify]'],
  ['ui-checked', '[data-checked] > *'],
  ['ui-ring-wave', '[data-done] [data-ring]'],
  ['ui-bloom', '[data-done]::before'],
  ['ui-halo', '[data-done]::after'],
  ['ui-toast', '[data-toast]'],
]
const MOCKB_KEYFRAMES = MOCKB_MOTIONS.map(([name]) => name)
// 지금 있던 열둘(globals.test.ts가 값을 본다)
const OLD_KEYFRAMES = ['bit-read-bar', 'bit-read-spin', 'st-donut', 'st-rise', 'st-in', 'ln-pulse', 'ui-rise', 'ui-draw', 'ui-reveal', 'ui-drift', 'ui-breathe', 'ui-leave']
// 시안 도구 · 새 기능이라 만들지 않는 것(design.md §2 끝)
const NOT_BUILT = ['rewind', 'press', 'tap', 'place']

// ── §2 장식 선택자 목록: 그라데이션 · 흐림 · 빛 그림자 · text-shadow를 쓰는 규칙의 뿌리 표시.
// ui-glow 여섯 가운데 로그인 입자([data-drift])는 토큰 색 점이라(그라데이션 · 빛 없음) 이 셈에 들지 않는다
const GLOW_DECORATIONS = ['[data-loadbar]', '[data-qband]', '[data-login-glow]', '[data-tab-runner]', '[data-app-header]']
const MOCKB_DECORATIONS = [
  '[data-progress]',
  '[data-current]',
  '[data-sheen]',
  '[data-track]',
  '[data-featured]',
  '[data-scrim]',
  '[data-roam]',
  '[data-veil]',
  '[data-expand]',
  '[data-arrival]',
  '[data-ray]',
  '[data-word-light]',
  '[data-line-grad]',
  '[data-glint]',
  '[data-done]',
  '[data-ring]',
  '[data-toast]',
  '[data-tip]',
]
// ── §2 인라인 CSS 변수(화면이 style로 줄 수 있는 것, 값은 숫자 · px · ms · % · vw · vh)
const INLINE_VARS = ['--i', '--col', '--row', '--chars', '--rise-delay', '--draw-at', '--shift', '--from', '--to', '--mx', '--my', '--vx', '--vy', '--sx', '--sy', '--dx', '--dy']

// 장식 선언인가: 그라데이션 · 흐림 · 그림자(빛) · text-shadow · drop-shadow
const isDecoration = ([prop, value]: [string, string]) =>
  !prop.startsWith('--') &&
  (/gradient\(/.test(value) || /^(?:-webkit-)?backdrop-filter$/.test(prop) || /blur\(|drop-shadow\(/.test(value) || /^(?:box|text)-shadow$/.test(prop))
// 규칙 머리의 뿌리 표시(첫 [data-…])
const rootMark = (head: string) => /^\[data-[\w-]+\]/.exec(head)?.[0] ?? head

describe('AC-17201.1: §2 움직임 표의 키프레임 40개는 움직임을 켠 기기 블록 안에만 있다', () => {
  it('AC-17201.1: 표는 40줄이고 이름이 겹치지 않는다(지금 12개 + 40 = 52)', () => {
    expect(MOCKB_KEYFRAMES).toHaveLength(40)
    expect(new Set(MOCKB_KEYFRAMES).size).toBe(40)
    expect(new Set([...OLD_KEYFRAMES, ...MOCKB_KEYFRAMES]).size).toBe(52)
  })

  it('AC-17201.1: globals.css의 @keyframes는 지금 12개 + 표 40개 = 52개이고 하나씩이다', () => {
    const names = [...css().matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]!)
    expect(names).toHaveLength(52)
    expect([...names].sort()).toEqual([...OLD_KEYFRAMES, ...MOCKB_KEYFRAMES].sort())
    for (const name of NOT_BUILT) expect(names.some((n) => n.includes(name)), name).toBe(false)
  })

  it('AC-17201.1: 새 키프레임 40개는 모두 no-preference 블록 안에 있다', () => {
    const inside = [...noPrefBody().matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]!)
    for (const name of MOCKB_KEYFRAMES) expect(inside, name).toContain(name)
    // 블록 밖에는 ui-* 키프레임이 없다
    const outside = rulesOf(css())
      .filter(([head]) => head !== NO_PREFERENCE)
      .map(([head, body]) => `${head}{${body}}`)
      .join('\n')
    expect(outside).not.toMatch(/@keyframes\s+ui-/)
  })

  it.each(MOCKB_MOTIONS)('AC-17201.1: %s는 %s 규칙이 no-preference 블록 안에서 튼다(!important 없음)', (name, selector) => {
    const found = allRules(css()).filter((rule) => rule.head === selector && new RegExp(`\\b${name}\\b`).test(rule.body))
    expect(found.length, `${selector} { animation: ${name} … }`).toBeGreaterThan(0)
    for (const rule of found) {
      expect(rule.at, selector).toEqual([NO_PREFERENCE])
      expect(rule.body, selector).not.toContain('!important')
      expect(rule.body, selector).toMatch(/(?:^|[;\s])animation\s*:/)
    }
  })

  it('AC-17201.1: 새 이름(ui-*)을 쓰는 animation · transition 선언은 모두 no-preference 블록 안이다', () => {
    const uses = allRules(css()).filter((rule) => !rule.at.some((h) => h.startsWith('@keyframes')) && /\b(?:animation|transition)\s*:[^;]*\bui-[\w-]+/.test(rule.body))
    expect(uses.length).toBeGreaterThan(40)
    for (const rule of uses) expect(rule.at, rule.head).toEqual([NO_PREFERENCE])
  })

  it('AC-17201.1: 등장(ui-rise)은 지연을 --rise-delay로도 받고(단계 값이 기본), 창(role=dialog · aria-modal)은 열 때 ui-rise 260ms를 받는다', () => {
    const body = noPrefBody()
    const rise = allRules(body).filter((rule) => /^\[data-rise(?:="\d"\])?\]?$/.test(rule.head) || rule.head === '[data-rise]')
    expect(rise.map((rule) => rule.head)).toEqual(['[data-rise]', '[data-rise="1"]', '[data-rise="2"]', '[data-rise="3"]', '[data-rise="4"]', '[data-rise="5"]'])
    const delays = rise.map((rule) => /var\(--rise-delay, (\d+)ms\)/.exec(rule.body)?.[1])
    expect(delays).toEqual(['0', '60', '120', '180', '240', '300'])
    const dialog = allRules(body).find((rule) => rule.head === '[role="dialog"][aria-modal="true"]')
    expect(dialog?.body ?? '').toMatch(/animation:\s*ui-rise 260ms/)
  })

  it('AC-17201.1: 선 긋기(ui-draw)는 시작을 --draw-at(기본 380ms)으로 받고, 면 채움 · 흰 빛은 같은 시각을 따른다', () => {
    const body = noPrefBody()
    const at = (head: string) => allRules(body).find((rule) => rule.head === head)?.body ?? ''
    expect(at('[data-draw]')).toMatch(/ui-draw 680ms [^;]*var\(--draw-at, 380ms\)/)
    expect(at('[data-fill]')).toMatch(/ui-fill 660ms [^;]*calc\(var\(--draw-at, 380ms\) \+ 210ms\)/)
    expect(at('[data-trace]')).toMatch(/ui-trace 680ms [^;]*var\(--draw-at, 380ms\)/)
  })

  it('AC-17201.1: 윗글 타자(ui-type)는 --chars 단계로 치고 커서(ui-caret)가 따라간다. 다시 그릴 때(data-settled)는 멈춘다', () => {
    const body = noPrefBody()
    const at = (head: string) => allRules(body).find((rule) => rule.head === head)?.body ?? ''
    expect(at('[data-type]')).toMatch(/ui-type 580ms steps\(var\(--chars, 10\), end\)/)
    expect(at('[data-type]')).toContain('clip-path')
    expect(at('[data-type]::after')).toMatch(/ui-caret 650ms step-end/)
    expect(flat(at('[data-settled] [data-type]'))).toContain('animation: none')
    // 타자 칸을 가리는 clip-path는 no-preference 안에만 있다(움직임 줄이기면 글이 다 보인다)
    const clips = allRules(css()).filter((rule) => rule.head.includes('[data-type]') && /clip-path\s*:/.test(rule.body))
    expect(clips.length).toBeGreaterThan(0)
    for (const rule of clips) expect(rule.at, rule.head).toEqual([NO_PREFERENCE])
  })

  it('AC-17201.1: 키프레임 값은 시안 그대로다(대표 몇 개)', () => {
    const body = flat(noPrefBody())
    expect(body).toContain('@keyframes ui-fade { from { opacity: 0; } }')
    expect(body).toContain('@keyframes ui-grow { from { transform: scaleY(0); } }')
    expect(body).toContain('@keyframes ui-pop { from { opacity: 0; transform: scale(.65); } 65% { transform: scale(1.07); } }')
    expect(body).toContain('@keyframes ui-stretch { from { transform: scaleX(0); } }')
    expect(body).toContain('@keyframes ui-progress { from { transform: scaleX(0); } }')
    expect(body).toContain('@keyframes ui-depart { to { transform: translateX(calc(-.7 * var(--shift, 90px))); opacity: 0; } }')
    expect(body).toContain('@keyframes ui-arrive { from { transform: translateX(var(--shift, 90px)); opacity: 0; } }')
    expect(body).toContain('@keyframes ui-tab-in { from { opacity: 0; transform: translateX(-18px) translateY(10px); } }')
    expect(body).toContain('@keyframes ui-run-in { from { scale: 0 1; } }')
    expect(body).toContain('@keyframes ui-ring-fill { from { --charge: var(--from, 0); } to { --charge: var(--to, 0); } }')
    expect(body).toContain('@keyframes ui-fold { to { transform: perspective(860px) rotateX(-87deg); opacity: .4; } }')
  })

  it('AC-17201.1: 고리 채움 · 타자는 숫자 변수(@property --charge · --typed)로 사이 값을 셈한다', () => {
    const text = flat(css())
    expect(text).toContain('@property --charge { syntax: "<number>"; inherits: false; initial-value: 0; }')
    expect(text).toContain('@property --typed { syntax: "<percentage>"; inherits: true; initial-value: 100%; }')
  })
})

// 예약 칸 떨어짐(ui-mockb AC-17206.4): 칸은 지연(160ms + 열 · 시각 차례, 900ms 가까이) 동안 backwards 채움으로 from 자리(위로 39px)에 서 있다.
// 그때 투명하기만 하면 보이지 않는 칸이 두 칸(20px씩) 아래로 갈 누름을 가로채고, 예약표(TimeGrid)는 누른 요소의 data-block으로 '예약 열기'를 고른다.
// 그래서 from 단계는 보이지도 눌리지도 않는다(visibility: hidden). visibility는 사이 값이 visible이라 움직이기 시작하면 곧바로 보이고 눌린다
describe('AC-17206.4: 예약 칸은 떨어지기 전(기다리는 동안)에는 눌리지 않는다', () => {
  const steps = () => allRules(noPrefBody()).filter((rule) => rule.at.includes('@keyframes ui-slot'))

  it('AC-17206.4: ui-slot의 from 단계는 투명 · 위로 39px에 더해 visibility: hidden이고, 다른 단계에는 visibility가 없다(움직이는 동안은 보이고 눌린다)', () => {
    const all = steps()
    const from = all.find((rule) => rule.head === 'from' || rule.head === '0%')
    expect(from, '@keyframes ui-slot from').toBeDefined()
    expect(Object.fromEntries(declsOf(from!.body))).toEqual({ opacity: '0', transform: 'translateY(-39px) scale(.95)', visibility: 'hidden' })
    for (const rule of all.filter((one) => one !== from)) expect(declsOf(rule.body).map(([prop]) => prop), rule.head).not.toContain('visibility')
  })

  it('AC-17206.4: 기다리는 동안 from 값을 쓰는 것은 [data-slot]의 backwards 채움이다(지연 · 채움 그대로) — pointer-events로 막지 않는다(끊어지는 값이라 반에서야 풀린다)', () => {
    const rule = allRules(noPrefBody()).find((one) => one.head === '[data-slot]')
    expect(flat(rule?.body ?? '')).toBe('animation: ui-slot 530ms cubic-bezier(.16, .76, .3, 1) calc(160ms + var(--col, 0) * 84ms + min(var(--row, 0), 20) * 11ms) backwards;')
    for (const one of steps()) expect(one.body, one.head).not.toContain('pointer-events')
  })
})

describe('AC-17201.2: 장식은 §2 장식 선택자 목록에만', () => {
  it('AC-17201.2: 그라데이션 · 흐림 · 빛 그림자 · text-shadow를 쓰는 규칙의 뿌리 표시는 ui-glow 다섯(입자 점 빼고) + 목록 열일곱과 꼭 같다', () => {
    const decorated = allRules(css()).filter((rule) => !rule.at.some((h) => h.startsWith('@keyframes')) && declsOf(rule.body).some(isDecoration))
    const roots = [...new Set(decorated.map((rule) => rootMark(rule.head)))].sort()
    expect(roots).toEqual([...GLOW_DECORATIONS, ...MOCKB_DECORATIONS].sort())
    // 로그인 입자는 여전히 토큰 색 점이다
    const drift = allRules(css()).find((rule) => rule.head === '[data-drift]' && rule.at.length === 0)?.body ?? ''
    expect(drift).toMatch(/background:\s*var\(--accent\)/)
  })

  it('AC-17201.2: 새 장식 규칙은 layer 밖 맨 위(또는 움직임 블록)에 있고 색은 var(토큰)뿐이다(16진수 · rgb( · color-mix( 없음)', () => {
    const decorated = allRules(css()).filter((rule) => MOCKB_DECORATIONS.includes(rootMark(rule.head)) && declsOf(rule.body).some(isDecoration))
    expect(decorated.length).toBeGreaterThanOrEqual(MOCKB_DECORATIONS.length)
    for (const rule of decorated) {
      expect(rule.at.filter((h) => h !== NO_PREFERENCE), rule.head).toEqual([])
      expect(rule.body, rule.head).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|color-mix)\(/i)
    }
  })

  it('AC-17201.2: ds 값(class 글)에는 장식 class(그라데이션 · 흐림 · 그림자 임의 값 · drop-shadow · text-shadow · animate-*)가 없다', () => {
    const leaves = (value: unknown): string[] => (typeof value === 'string' ? [value] : Object.values(value as Record<string, unknown>).flatMap(leaves))
    const bad = /(?:^|:)(?:bg-(?:linear|radial|conic|gradient)|from-|via-|to-|backdrop-|blur|drop-shadow|text-shadow|shadow-\[|animate-)/
    const found = leaves(ds).flatMap((value) => value.split(/\s+/).filter((t) => bad.test(t)))
    expect(found).toEqual([])
  })

  it('AC-17201.2: 인라인 CSS 변수 열일곱은 모두 globals.css가 var()로 읽는다(쓰지 않는 이름이 없다)', () => {
    expect(INLINE_VARS).toHaveLength(17)
    const text = css()
    for (const name of INLINE_VARS) expect(text, name).toMatch(new RegExp(`var\\(${name}[,)]`))
  })
})

describe('AC-17201.3: §1 바뀌는 토큰 표의 값이 :root(어두운 값)에 있고, 밝은 울타리는 이 명세 전 값 그대로다', () => {
  const ROOT_VALUES: Record<string, string> = {
    '--ls-body': '-0.018em',
    '--ls-title': '-0.035em',
    '--ls-heading': '-0.035em',
    '--ls-display': '-0.035em',
    '--fs-headline': 'clamp(40px, 3.46vw, 62px)',
    '--lh-headline': '1.23',
    '--fs-headline-page': '32px',
    '--fs-login': 'clamp(58px, 5.08vw, 87px)',
    '--fs-metric': 'clamp(34px, 2.65vw, 45px)',
    '--lh-metric': '1.3',
    '--field': '#1C1C21',
    '--hover': '#222229',
    '--well': '#0F0F13',
    '--tag': '#25252D',
    '--tag-ink': '#CCCCD9',
    '--toast-bg': '#27272E',
    '--toast-edge': '#47474E',
    '--tip-bg': '#24242C',
    '--alert': '#C32E40',
  }
  // 밝은 울타리(업무일지 양식 · 서식 · 인쇄)는 그대로다: 바뀐 옛 토큰은 옛 값, 새 자간은 normal
  const PAPER_VALUES: Record<string, string> = {
    '--ls-body': 'normal',
    '--ls-title': 'normal',
    '--ls-heading': '-0.01em',
    '--ls-display': '-0.02em',
    '--fs-metric': '28px',
    '--lh-metric': '36px',
  }
  const upper = (value: string) => value.replace(/#[0-9a-f]{3,8}\b/gi, (hex) => hex.toUpperCase())

  it('AC-17201.3: layer 밖 :root에 표의 이름 · 값이 그대로 있다', () => {
    const root = varsOf(topBody(':root'))
    for (const [name, value] of Object.entries(ROOT_VALUES)) expect(upper(root[name] ?? ''), name).toBe(value)
  })

  it('AC-17201.3: [data-paper]와 인쇄 :root는 이 명세 전 값으로 다시 적는다', () => {
    const paper = varsOf(topBody('[data-paper]'))
    const print = varsOf(rulesOf(topBody('@media print')).find(([head]) => head === ':root')?.[1] ?? '')
    for (const [name, value] of Object.entries(PAPER_VALUES)) {
      expect(paper[name], `[data-paper] ${name}`).toBe(value)
      expect(print[name], `print ${name}`).toBe(value)
    }
  })

  it('AC-17201.3: @theme inline이 머리말 · 로그인 · 숫자 크기와 새 색을 Tailwind 이름으로 가리킨다', () => {
    const theme = Object.fromEntries(declsOf(topBody('@theme inline')))
    expect(theme['--text-headline']).toBe('var(--fs-headline)')
    expect(theme['--text-headline--line-height']).toBe('var(--lh-headline)')
    expect(theme['--text-headline-page']).toBe('var(--fs-headline-page)')
    expect(theme['--text-login']).toBe('var(--fs-login)')
    expect(theme['--text-metric']).toBe('var(--fs-metric)')
    expect(theme['--text-title--letter-spacing']).toBe('var(--ls-title)')
    expect(theme['--text-subtitle--letter-spacing']).toBe('var(--ls-title)')
    expect(theme['--text-display--letter-spacing']).toBe('var(--ls-display)')
    for (const name of ['field', 'hover', 'well', 'tag', 'tag-ink', 'toast-bg', 'toast-edge', 'tip-bg', 'alert']) expect(theme[`--color-${name}`], name).toBe(`var(--${name})`)
  })

  it('AC-17201.3: 본문 자간은 앱 뿌리(.app-ui)에, 제목 자간은 h1~h3에 있다(@layer base — 화면 class가 이긴다). 울타리 안은 normal로 돌아간다', () => {
    const base = allRules(css()).filter((rule) => rule.at.includes('@layer base'))
    const of = (head: string) =>
      base
        .filter((rule) => rule.head === head)
        .map((rule) => rule.body)
        .join('\n')
    expect(of('.app-ui')).toMatch(/letter-spacing:\s*var\(--ls-body\)/)
    expect(of('.app-ui :where(h1, h2, h3)')).toMatch(/letter-spacing:\s*var\(--ls-title\)/)
    expect(of('.app-ui :where([data-paper])')).toMatch(/letter-spacing:\s*var\(--ls-body\)/)
  })

  it('AC-17201.3: 입력 높이는 35px(min-h-[35px]), 단추는 36px(h-9)', () => {
    expect(ds.input.split(' ')).toContain('min-h-[35px]')
    expect(ds.button.primary.split(' ')).toContain('h-9')
    expect(ds.button.secondary.split(' ')).toContain('h-9')
  })
})

describe('AC-17201.4: §3 ds 모양 표의 이름 · 값', () => {
  const words = (value: string) => value.split(/\s+/).filter(Boolean)
  const has = (value: string, ...wanted: string[]) => {
    for (const w of wanted) expect(words(value), `${w} in "${value}"`).toContain(w)
  }

  it('AC-17201.4: 단추는 13px 600(text-small font-semibold) · 좌우 14px · field 바탕 · line-strong 테두리, 올리면 hover 바탕 · accent-rim 테두리 · 강조 글자, 누르면 96.8%', () => {
    for (const key of ['secondary', 'danger'] as const) {
      has(ds.button[key], 'h-9', 'px-3.5', 'text-small', 'font-semibold', 'rounded-control', 'border-line-strong', 'bg-field')
      has(ds.button[key], 'not-disabled:not-aria-disabled:hover:bg-hover', 'not-disabled:not-aria-disabled:hover:border-accent-rim')
    }
    has(ds.button.secondary, 'not-disabled:not-aria-disabled:hover:text-accent')
    for (const value of Object.values(ds.button)) has(value, 'not-disabled:not-aria-disabled:not-aria-busy:active:scale-[.968]')
  })

  it('AC-17201.4: 주 단추는 action 바탕 · 흰 글자, 올리면 action-hover · 1px 위로(빛줄기는 data-sheen)', () => {
    has(ds.button.primary, 'h-9', 'px-3.5', 'text-small', 'font-semibold', 'bg-action', 'text-on-action')
    has(ds.button.primary, 'not-disabled:not-aria-disabled:hover:bg-action-hover', 'not-disabled:not-aria-disabled:hover:-translate-y-px')
  })

  it('AC-17201.4: 작은 단추 compact는 30px · 좌우 10px, 그림 단추 iconButton은 33×33 투명 → 올리면 hover 바탕 · 강조 글자', () => {
    has(ds.button.compact, 'h-7.5', 'px-2.5', 'text-small', 'font-semibold')
    has(ds.iconButton, 'size-8.25', 'border-transparent', 'not-disabled:not-aria-disabled:hover:bg-hover', 'not-disabled:not-aria-disabled:hover:text-accent')
    expect(words(ds.iconButton).filter((t) => /^bg-/.test(t))).toEqual([])
  })

  it('AC-17201.4: 글 링크 link는 강조 13px 600 · 5px 3px · 올리면 밑줄(4px 띄움)', () => {
    has(ds.link, 'text-accent', 'text-small', 'font-semibold', 'px-0.75', 'py-1.25', 'underline-offset-4', 'not-disabled:not-aria-disabled:hover:underline')
    expect(words(ds.textButton)).toContain('underline-offset-4')
  })

  it('AC-17201.4: 꼬리표 chip.*은 테두리 없이 12px 500 · 4px 8px · 모서리 5px, 보통은 tag 바탕', () => {
    for (const value of Object.values(ds.chip)) {
      has(value, 'rounded-tag', 'px-2', 'py-1', 'text-caption', 'font-medium')
      expect(words(value).filter((t) => /^border/.test(t)), value).toEqual([])
    }
    has(ds.chip.neutral, 'bg-tag')
    has(ds.chip.accent, 'bg-accent-soft', 'text-accent')
    has(ds.chip.positive, 'bg-positive-soft', 'text-positive')
    has(ds.chip.warning, 'bg-warning-soft', 'text-warning')
    has(ds.chip.negative, 'bg-negative-soft', 'text-negative')
  })

  it('AC-17201.4: 나눔 단추 seg는 홈(well · 1px line · 모서리 8px · 안 3px · 사이 2px) 안 알약(28px · 모서리 5px · 13px muted), 눌린 것 accent-soft · 강조 600', () => {
    has(ds.seg.track, 'inline-flex', 'bg-well', 'border', 'border-line', 'rounded-seg', 'p-0.75', 'gap-0.5')
    has(ds.seg.item, 'h-7', 'rounded-tag', 'px-3.25', 'text-small')
    has(ds.seg.on, 'bg-accent-soft', 'text-accent', 'font-semibold')
    has(ds.seg.off, 'text-muted')
    // 앱의 기간 단추 묶음(segment)도 같은 알약 모양이 된다
    has(ds.segment.group, 'bg-well', 'rounded-seg', 'p-0.75', 'gap-0.5')
    has(ds.segment.button, 'h-7', 'rounded-tag')
    has(ds.segment.on, 'bg-accent-soft', 'text-accent')
  })

  it('AC-17201.4: 작은 탭 tabs.pill은 34px · 모서리 10px · 옆 작은 수 muted 12px, 눌린 것 accent-soft + 강조, 줄 아래 line-strong', () => {
    has(ds.tabs.pill.row, 'border-b', 'border-line-strong')
    has(ds.tabs.pill.item, 'h-8.5', 'rounded-tile')
    has(ds.tabs.pill.on, 'bg-accent-soft', 'text-accent')
    has(ds.tabs.pill.count, 'text-caption')
  })

  it('AC-17201.4: 입력은 field 바탕 · line-strong · 모서리 6px · 7px 10px · 최소 35px, 초점은 2px 강조 테두리 3px 띄움', () => {
    has(ds.input, 'min-h-[35px]', 'bg-field', 'border-line-strong', 'rounded-input', 'px-2.5', 'py-1.75')
    has(ds.input, 'focus-visible:outline-2', 'focus-visible:outline-offset-3', 'focus-visible:outline-accent')
  })

  it('AC-17201.4: 표 머리 칸은 field 바탕을 칠하고 ink-2 13px 500, 칸 좌우 14px, 줄 올림 hover · 마지막 줄 선 없음', () => {
    has(ds.table.th, 'bg-field', 'text-ink-2', 'font-medium', 'px-3.5')
    for (const key of ['td', 'tdSub', 'tdNum'] as const) has(ds.table[key], 'px-3.5', 'border-b', 'border-line')
    has(ds.table.row, 'hover:bg-hover', 'last:*:border-b-0')
  })

  it('AC-17201.4: 카드 여백은 22px 24px, 제목 줄 최소 30px · 아래 17px · 제목 19px 600', () => {
    has(ds.panel, 'bg-surface', 'border', 'border-line', 'rounded-card')
    has(ds.panelHead, 'min-h-7.5', 'px-6', 'pt-5.5')
    has(ds.panelBody, 'px-6', 'pt-4.25', 'pb-5.5')
    has(ds.panelTitle, 'text-card-title', 'font-semibold')
  })

  it('AC-17201.4: 좋음/나쁨/주의 테두리 edge.*, 숫자 카드 metric, 목록 줄 listLine, 생각 상자 insight', () => {
    expect(ds.edge).toEqual({ positive: 'border-positive-edge', negative: 'border-negative-edge', attention: 'border-warning-edge' })
    has(ds.metric.card, 'relative', 'rounded-tile', 'border', 'py-5', 'px-[clamp(14px,1.4vw,25px)]')
    has(ds.metric.number, 'text-metric', 'font-semibold')
    has(ds.metric.featured, 'border-accent-rim')
    has(ds.metric.numberFeatured, 'text-accent')
    has(ds.listLine.row, 'py-2.5', 'border-b', 'border-line', 'hover:bg-hover', 'last:border-b-0')
    has(ds.listLine.name, 'font-semibold')
    has(ds.listLine.value, 'text-muted')
    has(ds.insight, 'bg-q-bg', 'border', 'border-q-edge', 'rounded-card')
  })

  it('AC-17201.4: 창 layer는 모서리 14px(rounded-float) · line-strong · surface · shadow-float, 가림막 scrim은 canvas 60%(흐림은 data-scrim)', () => {
    expect(ds.layer).toBe('rounded-float border border-line-strong bg-surface shadow-float')
    expect(ds.tone.scrim).toBe('bg-canvas/60')
    expect(varsOf(topBody(':root'))['--r-float']).toBe('14px')
  })
})

describe('AC-17201.9: docs/ADR.md의 ADR-094', () => {
  const doc = () => read('docs/ADR.md')
  const adr094 = () => {
    const text = doc()
    const start = text.indexOf('\n### ADR-094')
    if (start < 0) return ''
    const end = text.indexOf('\n### ADR-', start + 1)
    return text.slice(start + 1, end < 0 ? undefined : end)
  }

  it('AC-17201.9: ADR-094는 하나이고 ADR-093 다음에 결정 · 이유 · 트레이드오프로 적혀 있다', () => {
    const text = doc()
    expect(text.split('\n').filter((line) => line.startsWith('### ADR-094'))).toHaveLength(1)
    expect(text.indexOf('### ADR-094')).toBeGreaterThan(text.indexOf('### ADR-093'))
    for (const word of ['**결정**', '**이유**', '**트레이드오프**']) expect(adr094(), word).toContain(word)
  })

  it("AC-17201.9: ui-glow '시안과 다른 곳'의 움직임 · 배치 결정을 이 명세(specs/ui-mockb)로 바꾼다고 적고, 남는 다른 곳(새 기능 둘 · 시안 도구)을 적는다", () => {
    const text = adr094()
    for (const word of ['ADR-093', '시안과 다른 곳', 'specs/ui-mockb', '움직임', '배치', 'prefers-reduced-motion', '@keyframes', '52']) expect(text, word).toContain(word)
    for (const word of ['예약 시행자 줄', '끌어 옮기기', '시안 도구', '[다시 보기]']) expect(text, word).toContain(word)
    for (const name of ['[data-track]', '[data-sheen]', '[data-progress]', '[data-type]']) expect(text, name).toContain(name)
  })

  it("AC-17201.9: ADR-093의 장식 · 움직임 줄에 'ADR-094로 바뀜'이 달려 있다", () => {
    const text = doc()
    const start = text.indexOf('### ADR-093')
    const end = text.indexOf('### ADR-094')
    expect(text.slice(start, end)).toContain('ADR-094로 바뀜')
  })
})
