import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()
const GLOBALS = join(ROOT, 'src/app/globals.css')
const LANDING = join(ROOT, 'src/components/landing')

const read = (path: string) => readFileSync(path, 'utf8')
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

// 랜딩 CSS 전부: globals.css + 섹션 CSS Module
const landingCss = () => [
  GLOBALS,
  ...readdirSync(LANDING)
    .filter((name) => name.endsWith('.module.css'))
    .map((name) => join(LANDING, name)),
]

describe('AC-004.3: 모션 줄이기', () => {
  it('AC-004.3: prefers-reduced-motion: reduce 안에서 모든 요소의 animation·transition을 끈다', () => {
    const css = withoutComments(read(GLOBALS))
    const block = css.match(/@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{([\s\S]*?\})\s*\}/)
    expect(block, 'reduced-motion 블록이 없다').not.toBeNull()
    const body = block![1]
    expect(body).toMatch(/\*\s*,\s*\*::before\s*,\s*\*::after\s*\{/)
    expect(body).toMatch(/animation:\s*none\s*!important/)
    expect(body).toMatch(/transition:\s*none\s*!important/)
  })
})

const css = () => withoutComments(read(GLOBALS))
const motionBlock = () => css().match(/@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{([\s\S]*?\})\s*\}/)![1]
// 선택자 하나의 선언('속성' → '값'). 같은 선택자가 둘이면 글에서 먼저 나온 것
const declsOf = (text: string, selector: string): Record<string, string> => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const body = text.match(new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^{}]*)\\}`))?.[1]
  expect(body, `${selector} 규칙이 없다`).toBeDefined()
  return Object.fromEntries(
    body!
      .split(';')
      .map((decl) => decl.trim())
      .filter(Boolean)
      .map((decl) => {
        const colon = decl.indexOf(':')
        return [decl.slice(0, colon).trim(), decl.slice(colon + 1).trim().replace(/\s+/g, ' ')]
      }),
  )
}

// 비트 읽는 표시 둘 (bit-dashboard AC-601.17, design.md '결정'): 사용자 결정으로 이 둘만 @keyframes를 쓴다. 값은 시안 docs/mockups/bit-dashboard/css_extra.css.
// first90(design.md 5-3, AC-4417.1·AC-4417.3)이 통계 화면 움직임 키프레임 셋(st-donut·st-rise·st-in)을 더했다.
// login-numbers(design.md '움직임', AC-9805.3)가 로그인 숫자 슬라이드쇼 끝 점 깜빡임(ln-pulse) 하나를 더했다.
// ui-glow(design.md §4, AC-17104.1)가 ADR-093의 허용 움직임 여섯(ui-rise · ui-draw · ui-reveal · ui-drift · ui-breathe · ui-leave)을 더했다. 그 밖의 키프레임은 없다
const UI_GLOW_KEYFRAMES = ['ui-rise', 'ui-draw', 'ui-reveal', 'ui-drift', 'ui-breathe', 'ui-leave']
// ui-glow 움직임 규칙(design.md §4, AC-17104.3): [선택자, animation 값]. 모두 움직임을 켠 기기(no-preference) 블록 안이다
const UI_EASE = 'cubic-bezier(.19, .8, .22, 1)'
const REVEAL_EASE = 'cubic-bezier(.18, .78, .2, 1)'
const UI_GLOW_ANIMATIONS: Array<[string, string]> = [
  // 등장: 590ms, 아래 32px · 98.4%에서. data-rise="1"~"5"는 60ms씩 늦게("0"과 값 없음은 바로)
  // 시안 B(ui-mockb)부터 화면이 --rise-delay(ms)로 늦출 수 있다 — 단계 값은 그 기본값이다
  ['[data-rise]', `ui-rise 590ms ${UI_EASE} var(--rise-delay, 0ms) backwards`],
  ...[1, 2, 3, 4, 5].map((n): [string, string] => [`[data-rise="${n}"]`, `ui-rise 590ms ${UI_EASE} var(--rise-delay, ${n * 60}ms) backwards`]),
  // 선 긋기: 680ms 한 번(되풀이 없음), 시작 전에도 첫 모습(backwards). 시작은 --draw-at(기본 380ms, ui-mockb)
  ['[data-draw]', `ui-draw 680ms ${UI_EASE} var(--draw-at, 380ms) backwards`],
  // 로그인 머리말: 가림 칸마다 안쪽 줄이 아래에서 올라온다. 둘째 줄은 180ms 늦게
  ['[data-reveal] > *', `ui-reveal 670ms ${REVEAL_EASE} backwards`],
  ['[data-reveal] + [data-reveal] > *', `ui-reveal 670ms ${REVEAL_EASE} 180ms backwards`],
  // 로그인 입자: 6~12초 천천히 떠오른다(점마다 길이 · 시작을 다르게)
  ['[data-drift]', 'ui-drift 9s ease-in-out infinite'],
  ['[data-drift]:nth-child(2n)', 'ui-drift 12s ease-in-out -4s infinite'],
  ['[data-drift]:nth-child(3n)', 'ui-drift 6s ease-in-out -2s infinite'],
  // 로그인 바탕 빛: 8초 커졌다 작아짐
  ['[data-login-glow]', 'ui-breathe 8s ease-in-out infinite alternate'],
  // 로그인 나가기: 380ms 왼쪽으로 빠지며 사라지고 그대로 남는다(forwards)
  ['[data-login-root][data-leaving]', 'ui-leave 380ms ease-in forwards'],
]
// 탭 밑줄 미끄러짐(AC-17104.3): transform · width 250ms. 처음 그릴 때 · 창 크기가 바뀔 때(data-still)는 미끄러지지 않는다
const UI_GLOW_TRANSITIONS: Array<[string, string]> = [
  ['[data-tab-runner]', `transform 250ms ${UI_EASE}, width 250ms ${UI_EASE}`],
  ['[data-tab-runner][data-still]', 'none'],
]
// 밝은 울타리 · 인쇄 움직임 끄기(ui-mockb '지키는 것' · AC-17210.2): 움직임 블록 안 탭 밑줄 다음, 키프레임 앞. 값은 paperFence.test.tsx가 본다
// 들어온 뒤 덮개(motion-smooth AC-17401.3): 막 들어온 화면에서 덮고(opacity 1) 뗄 때 240ms 전환 — 탭 밑줄 전환 바로 뒤
const ARRIVAL_RULES = ['[data-arriving] [data-arrival]', '[data-arrival]']
const PAPER_MOTION_OFF = ['[data-paper], [data-paper] *, [data-paper] *::before, [data-paper] *::after', '[data-paper] [data-pulse]::after, [data-paper] [data-breath]::after', '@media print']
// 시안 B 움직임(ui-mockb design.md §2, ADR-094): 새 키프레임 40개와 그 규칙 [선택자, animation 값](no-preference 블록 안 글 차례).
// 표시 · 키프레임 표는 mockbBase.test.ts가 박고, 여기서는 전체 움직임 목록 · 차례를 지금 글과 맞춘다
const MOCKB_KEYFRAMES = [
  'ui-fade', 'ui-grow', 'ui-pop', 'ui-slide', 'ui-glint', 'ui-lift', 'ui-cross', 'ui-pulse', 'ui-stretch', 'ui-gather',
  'ui-progress', 'ui-trail', 'ui-roam', 'ui-word-light', 'ui-type', 'ui-caret', 'ui-depart', 'ui-arrive', 'ui-drop', 'ui-nav-in',
  'ui-tab-in', 'ui-run-in', 'ui-expand', 'ui-dissolve', 'ui-mark-in', 'ui-sheen', 'ui-breath', 'ui-fill', 'ui-trace', 'ui-tip',
  'ui-slot', 'ui-ring-fill', 'ui-fold', 'ui-flip', 'ui-verify', 'ui-checked', 'ui-ring-wave', 'ui-bloom', 'ui-halo', 'ui-toast',
]
const MOCKB_ANIMATIONS: Array<[string, string]> = [
  ['[role="dialog"][aria-modal="true"]', `ui-rise 260ms ${UI_EASE}`],
  ['[data-fade]', 'ui-fade 480ms ease-out backwards'],
  ['[data-skeleton]', 'ui-fade 240ms ease-out 200ms backwards'],
  ['[data-track]:hover::before, [data-track]:hover::after', 'ui-fade 180ms both'],
  ['[data-grow]', `ui-grow 540ms ${UI_EASE} calc(150ms + var(--i, 0) * 80ms) backwards`],
  ['[data-pop]', `ui-pop 420ms ${UI_EASE} 80ms backwards`],
  ['[data-toast] [data-pop]', `ui-pop 320ms ${UI_EASE} 160ms backwards`],
  ['[data-slide]', `ui-slide 450ms ${UI_EASE} backwards`],
  ['[data-glint]::after', 'ui-glint 660ms linear infinite'],
  ['[data-leaving] [data-lift]', 'ui-lift 440ms ease-in both'],
  ['[data-leaving] [data-dissolve]', 'ui-dissolve 400ms ease-in both'],
  ['[data-veil][data-on]', 'ui-cross 680ms ease-in-out forwards'],
  ['[data-veil][data-on] [data-ray]', `ui-gather 570ms ${UI_EASE} both`],
  ['[data-veil][data-on] [data-expand]', 'ui-expand 550ms cubic-bezier(.54, .04, .19, 1) both'],
  ['[data-veil][data-on] [data-mark]', `ui-mark-in 680ms ${UI_EASE} forwards`],
  ['[data-pulse]::after', 'ui-pulse 2.6s infinite'],
  ['[data-stretch]', `ui-stretch 560ms ${UI_EASE} calc(180ms + var(--i, 0) * 90ms) backwards`],
  ['[data-progress]', `ui-progress 690ms ${UI_EASE} backwards`],
  ['[data-progress][data-loading]::after', 'ui-trail 690ms linear infinite'],
  ['[data-roam]', 'ui-roam 11s ease-in-out infinite alternate'],
  ['[data-roam]:nth-child(2n)', 'ui-roam 11s ease-in-out -6s infinite alternate-reverse'],
  ['[data-word-light]::after', 'ui-word-light 700ms ease-in-out 820ms'],
  ['[data-type]', 'ui-type 580ms steps(var(--chars, 10), end) 100ms backwards'],
  ['[data-type]::after', 'ui-caret 650ms step-end 100ms'],
  ['[data-settled] [data-type]', 'none'],
  ['[data-settled] [data-type]::after', 'none'],
  ['[data-depart]', 'ui-depart 160ms ease-in both'],
  ['[data-arrive]', `ui-arrive 490ms ${UI_EASE} backwards`],
  // 폰 아래 메뉴가 있으면 움직이지 않는다(phone-app — 그 안에 고정된 메뉴의 기준이 바뀌지 않게)
  ['[data-enter] [data-app-header]:not(:has([data-phone-bar]))', `ui-drop 480ms ${UI_EASE} 80ms backwards`],
  ['[data-enter] [data-tabbar]', `ui-nav-in 620ms ${UI_EASE} 90ms backwards`],
  ['[data-enter] [data-tab]', `ui-tab-in 470ms ${UI_EASE} calc(80ms + var(--i, 0) * 37ms) backwards`],
  ['[data-enter] [data-runner]', `ui-run-in 520ms ${UI_EASE} 320ms backwards`],
  ['[data-sheen]:hover::after', 'ui-sheen 580ms ease-out'],
  ['[data-sheen]:focus-visible::after', 'ui-sheen 580ms ease-out'],
  ['[data-breath]::after', 'ui-breath 2.1s ease-out infinite'],
  ['[data-fill]', `ui-fill 660ms ${UI_EASE} calc(var(--draw-at, 380ms) + 210ms) backwards`],
  ['[data-trace]', `ui-trace 680ms ${UI_EASE} var(--draw-at, 380ms)`],
  ['[data-tip]', `ui-tip 180ms ${UI_EASE}`],
  ['[data-slot]', 'ui-slot 530ms cubic-bezier(.16, .76, .3, 1) calc(160ms + var(--col, 0) * 84ms + min(var(--row, 0), 20) * 11ms) backwards'],
  ['[data-ring]', `ui-ring-fill 700ms ${UI_EASE} 220ms backwards`],
  ['[data-done] [data-ring]', `ui-ring-fill 460ms ${UI_EASE} backwards, ui-ring-wave 690ms ease-out`],
  ['[data-done]::before', 'ui-bloom 700ms ease-out both'],
  ['[data-done]::after', 'ui-halo 700ms ease-out'],
  ['[data-fold]', 'ui-fold 180ms ease-in both'],
  ['[data-flip]', `ui-flip 430ms ${UI_EASE} backwards`],
  ['[data-verify]', `ui-verify 550ms ${UI_EASE} 160ms backwards`],
  ['[data-checked] > *', 'ui-checked 680ms ease-out'],
  ['[data-toast]', `ui-toast 440ms ${UI_EASE}`],
]
describe('AC-601.17·AC-4417.1·AC-9805.3·AC-17104.1: 움직이는 것은 비트 읽는 표시 둘과 통계 화면 움직임, 로그인 숫자 슬라이드쇼와 빛결 나이트 움직임뿐이다', () => {
  it('AC-601.17·AC-4417.1·AC-4417.3·AC-9805.3·AC-17104.1·AC-17201.1: @keyframes는 정확히 bit-read-bar·bit-read-spin과 통계 화면 셋(st-donut·st-rise·st-in), 끝 점 깜빡임(ln-pulse)과 ui-* 여섯, 시안 B 40개, 모두 52개다', () => {
    const names = [...css().matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1])
    expect(names).toEqual(['bit-read-bar', 'bit-read-spin', 'st-donut', 'st-rise', 'st-in', 'ln-pulse', ...UI_GLOW_KEYFRAMES, ...MOCKB_KEYFRAMES])
    expect(new Set(names).size).toBe(52)
  })

  // animation 선언 찾기: (속성, 값). 접두사 붙은 것도 같은 선언이다(landing/rules.test.ts의 BANNED_PROP과 같다)
  const ANIMATION_DECL = /(?:^|[;{\s])((?:-webkit-)?animation(?:-[\w-]+)?)\s*:\s*([^;}]+)/g

  it('AC-601.17: animation 선언 찾기 규칙이 접두사 붙은 선언까지 잡는다', () => {
    const props = (text: string) => [...text.matchAll(ANIMATION_DECL)].map((m) => m[1])
    expect(props('.a { animation: x 1s; }')).toEqual(['animation'])
    expect(props('.a { animation-name: x; }')).toEqual(['animation-name'])
    expect(props('.a { -webkit-animation: x 1s; }')).toEqual(['-webkit-animation'])
    expect(props('.a { -webkit-animation-name: x; }')).toEqual(['-webkit-animation-name'])
    expect(props('.a { color: var(--ink); }')).toEqual([])
  })

  it('AC-601.17·AC-4417.1·AC-4417.3·AC-9805.3·AC-17104.3: animation 선언은 두 표시의 것과 통계 화면 셋(도넛·빗금 막대·꼬리표), 끝 점 깜빡임, 빛결 나이트 움직임(UI_GLOW_ANIMATIONS)과 모션 줄이기 전체 끄기뿐이고, animation-* 낱개 선언이 없다', () => {
    const found = [...css().matchAll(ANIMATION_DECL)].map((m) => `${m[1]}: ${m[2].trim().replace(/\s+/g, ' ')}`)
    expect(found).toEqual([
      'animation: bit-read-bar 1.6s ease-in-out infinite',
      'animation: bit-read-spin 800ms linear infinite',
      'animation: st-donut var(--st-t-first) ease-out',
      'animation: st-rise var(--st-t-toggle) ease-out',
      'animation: st-in var(--st-t-toggle) ease-out',
      'animation: ln-pulse 1.4s ease-out 1.3s infinite',
      ...UI_GLOW_ANIMATIONS.map(([, value]) => `animation: ${value}`),
      ...MOCKB_ANIMATIONS.map(([, value]) => `animation: ${value}`),
      // 밝은 울타리 · 인쇄 움직임 끄기(AC-17210.2): 종이 안 · 인쇄 둘, 그 뒤 모션 줄이기 전역 끄기
      'animation: none !important',
      'animation: none !important',
      'animation: none !important',
    ])
  })

  it('AC-601.17: 막대는 시안 값대로 4px 띠 안에서 32% 조각이 왼쪽 밖에서 오른쪽 끝까지 흐른다(1.6초, 왕복 없음)', () => {
    expect(declsOf(css(), '.bit-read-bar')).toEqual({
      position: 'relative',
      height: '4px',
      overflow: 'clip',
      background: 'var(--line)',
      'border-radius': '2px',
    })
    expect(declsOf(css(), '.bit-read-bar::after')).toEqual({
      content: "''",
      position: 'absolute',
      top: '0',
      bottom: '0',
      width: '32%',
      background: 'var(--accent)',
      'border-radius': '2px',
      animation: 'bit-read-bar 1.6s ease-in-out infinite',
    })
    const flat = css().replace(/\s+/g, ' ')
    expect(flat).toContain('@keyframes bit-read-bar { 0% { left: -32%; } 100% { left: 100%; } }')
  })

  it('AC-601.17: 도는 표시는 시안 값대로 12px 고리가 800ms에 한 바퀴 돈다', () => {
    expect(declsOf(css(), '.bit-read-spin')).toEqual({
      width: '12px',
      height: '12px',
      border: '2px solid var(--line-strong)',
      'border-top-color': 'var(--accent)',
      'border-radius': '50%',
      animation: 'bit-read-spin 800ms linear infinite',
    })
    expect(css().replace(/\s+/g, ' ')).toContain('@keyframes bit-read-spin { to { transform: rotate(360deg); } }')
  })

  it('AC-601.17: 모션 줄이기 기기에서는 전역 규칙이 두 표시도 멈춘다 — 두 표시는 !important를 쓰지 않아 전역 끄기를 이기지 못한다', () => {
    expect(motionBlock()).toMatch(/\*\s*,\s*\*::before\s*,\s*\*::after\s*\{\s*animation:\s*none\s*!important/)
    for (const selector of ['.bit-read-bar', '.bit-read-bar::after', '.bit-read-spin']) {
      for (const [prop, value] of Object.entries(declsOf(css(), selector))) expect(value, `${selector} ${prop}`).not.toContain('!important')
    }
  })

  it('AC-601.17: 멈춘 막대는 진행률로 읽히지 않게 전체 폭 옅은 띠로 선다(시안 값)', () => {
    expect(declsOf(motionBlock(), '.bit-read-bar::after')).toEqual({ left: '0', width: '100%', opacity: '.4' })
  })
})

// ── 통계 화면 움직임 (first90 REQ-4417, design.md 5-3·5-2, UI_GUIDE '통계 화면(first90)'). 움직임은 CSS만 한다 — 차트 부품은 이 이름을 붙이기만 한다.
// 시간은 :root 토큰(--st-t-toggle 200ms · --st-t-period 300ms · --st-t-first 450ms, theme.test.ts가 값을 본다)을 가리킨다
const ST_MOTION_RULES = ['.st-donut .seg', '.st-move-period', '.st-move-heat', '.st-move-toggle', '.st-rise', '.st-tag-in']
// 블록 안의 바로 아래 규칙들: [머리(선택자·@규칙), 몸통]. 중괄호 짝을 맞춘다(@keyframes처럼 안에 블록이 있어도 하나로 센다)
const topRules = (body: string): Array<[string, string]> => {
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
// 바탕 강조(.st-flash)와 로그인 숫자 슬라이드쇼의 끝 점 깜빡임(ln-pulse, AC-9805.3)은 움직임을 켠 기기에서만 있다
const NO_PREFERENCE = '@media (prefers-reduced-motion: no-preference)'
const noPreferenceBlocks = () => topRules(css()).filter(([head]) => head === NO_PREFERENCE).map(([, body]) => body)

describe('AC-4417.1·AC-4417.2·AC-4417.3·AC-4417.4: 통계 화면 움직임 이름(st-*)은 globals.css의 CSS만으로 움직인다', () => {
  it('AC-4417.1: 도넛 조각(.st-donut .seg)은 붙을 때 한 번 450ms 그려진다 — stroke-dasharray 0 → 제 길이(둘레 100), 되풀이·채움(fill-mode) 없음', () => {
    expect(declsOf(css(), '.st-donut .seg')).toEqual({ animation: 'st-donut var(--st-t-first) ease-out' })
    expect(css().replace(/\s+/g, ' ')).toContain('@keyframes st-donut { from { stroke-dasharray: 0 100; } }')
    // 끝 값(to)은 조각 제 값이다 — 끝나면 그 값 그대로라 다시 그려도(값만 바뀜) 되풀이하지 않는다
    expect(css().replace(/\s+/g, ' ')).not.toMatch(/@keyframes st-donut \{[^}]*\} to\b/)
  })

  it('AC-4417.2: 기간을 바꾸면 막대 높이·가로 막대 폭·횟수 막대(flex-basis)·도넛 조각이 300ms ease-out, 시간대 칸 색이 200ms 바뀐다', () => {
    expect(declsOf(css(), '.st-move-period')).toEqual({
      'transition-property': 'height, width, flex-basis, stroke-dasharray, stroke-dashoffset',
      'transition-duration': 'var(--st-t-period)',
      'transition-timing-function': 'ease-out',
    })
    expect(declsOf(css(), '.st-move-heat')).toEqual({
      'transition-property': 'background-color, color',
      'transition-duration': 'var(--st-t-toggle)',
    })
  })

  it('AC-4417.3: 스위치 손잡이는 옮김 200ms, 빗금 막대는 아래 기준으로 솟음 200ms, "참고 포함" 꼬리표는 투명도 200ms다', () => {
    // Tailwind v4의 translate-x-*는 transform이 아니라 translate 속성을 쓴다 → 둘 다 옮긴다
    expect(declsOf(css(), '.st-move-toggle')).toEqual({
      'transition-property': 'transform, translate',
      'transition-duration': 'var(--st-t-toggle)',
      'transition-timing-function': 'ease-out',
    })
    expect(declsOf(css(), '.st-rise')).toEqual({ 'transform-origin': 'bottom', animation: 'st-rise var(--st-t-toggle) ease-out' })
    expect(css().replace(/\s+/g, ' ')).toContain('@keyframes st-rise { from { transform: scaleY(0); } to { transform: scaleY(1); } }')
    expect(declsOf(css(), '.st-tag-in')).toEqual({ animation: 'st-in var(--st-t-toggle) ease-out' })
    expect(css().replace(/\s+/g, ' ')).toContain('@keyframes st-in { from { opacity: 0; } to { opacity: 1; } }')
  })

  it('AC-4417.3·AC-4417.4·AC-9805.3·AC-17104.2: 매출 요약 칸 바탕 강조(.st-flash)는 옅은 파랑(--accent-soft)이고, 움직임을 켠 기기(no-preference) 블록 하나 안에만 있다', () => {
    const blocks = noPreferenceBlocks()
    expect(blocks).toHaveLength(1)
    expect(declsOf(blocks[0]!, '.st-flash')).toEqual({ 'background-color': 'var(--accent-soft)' })
    // 블록 안에는 .st-flash와 로그인 숫자 슬라이드쇼 끝 점 깜빡임 둘(규칙·@keyframes, AC-9805.3), 빛결 나이트 움직임(규칙 · 탭 밑줄 전환 · @keyframes ui-*, AC-17104.2)뿐이고, 블록 밖에는 .st-flash 규칙이 없다
    expect(topRules(blocks[0]!).map(([head]) => head)).toEqual([
      '.st-flash',
      '.ln-go .ln-dot::after',
      '@keyframes ln-pulse',
      ...UI_GLOW_ANIMATIONS.map(([selector]) => selector),
      ...MOCKB_ANIMATIONS.map(([selector]) => selector),
      ...UI_GLOW_TRANSITIONS.map(([selector]) => selector),
      ...ARRIVAL_RULES,
      ...PAPER_MOTION_OFF,
      ...UI_GLOW_KEYFRAMES.map((name) => `@keyframes ${name}`),
      ...MOCKB_KEYFRAMES.map((name) => `@keyframes ${name}`),
    ])
    const outside = topRules(css())
      .filter(([head]) => head !== NO_PREFERENCE)
      .map(([head, body]) => `${head}{${body}}`)
      .join('\n')
    expect(outside).not.toContain('.st-flash')
  })

  it('AC-4417.4: 모션 줄이기 기기에서는 전역 끄기가 통계 화면 움직임도 모두 끈다 — st-* 규칙은 !important를 쓰지 않아 전역 끄기를 이기지 못한다', () => {
    expect(motionBlock()).toMatch(/\*\s*,\s*\*::before\s*,\s*\*::after\s*\{\s*animation:\s*none\s*!important;\s*transition:\s*none\s*!important/)
    for (const selector of ST_MOTION_RULES) {
      const decls = declsOf(css(), selector)
      expect(Object.keys(decls).length, selector).toBeGreaterThan(0)
      for (const [prop, value] of Object.entries(decls)) expect(value, `${selector} ${prop}`).not.toContain('!important')
      // 움직임은 animation·transition 선언으로만 한다(끄기가 닿는 속성)
      expect(Object.keys(decls).filter((prop) => !/^(?:animation|transition-(?:property|duration|timing-function)|transform-origin)$/.test(prop)), selector).toEqual([])
    }
    expect(css()).not.toMatch(/st-[\w-]+[^{}]*\{[^}]*!important/)
  })

  it('AC-4417.4: 통계 화면 움직임 이름은 정한 일곱(st-move-period·st-move-heat·st-move-toggle·st-donut·st-rise·st-tag-in·st-flash)뿐이다', () => {
    const names = new Set([...css().matchAll(/\.(st-[\w-]+)/g)].map((m) => m[1]))
    expect([...names].sort()).toEqual(['st-donut', 'st-flash', 'st-move-heat', 'st-move-period', 'st-move-toggle', 'st-rise', 'st-tag-in'])
  })
})

// ── 로그인 숫자 슬라이드쇼 움직임 (login-numbers REQ-9805 AC-9805.3, design.md '움직임'). 값은 승인 시안 docs/mockups/login-numbers/index.html 그대로다.
// 부품은 ln-* 이름과 값(--h·--w·--p·--a·--d)만 붙이고 움직임은 이 CSS가 한다. 지금 장(ln-on)에 ln-go가 붙으면 그래프가 끝 모습으로 간다.
// 자리: layer 밖 선택자 목록과 'layer 안에는 @keyframes·animation 없음'(theme.test AC-202.4)을 그대로 두려고,
// transition 규칙은 @layer components 한 블록에, 끝 점 깜빡임(animation·@keyframes ln-pulse)은 움직임을 켠 기기(no-preference) 블록에 둔다
// 2판(AC-9805.4): 시간은 약 0.6배, 부품이 주는 지연 --d도 CSS에서 0.6배로 줄인다
const BEZIER = 'cubic-bezier(.2, .7, .2, 1)'
const LN_RULES: Array<[string, Record<string, string>]> = [
  // 장이 바뀔 때: 오른쪽 28px·투명 → 제자리(ln-on), 나가는 장은 왼쪽 28px(ln-out). 숨김(visibility)은 나가는 움직임이 끝난 뒤
  ['.ln-slide', { opacity: '0', translate: '28px 0', visibility: 'hidden', transition: `opacity 300ms ease, translate 400ms ${BEZIER}, visibility 0s linear 400ms` }],
  ['.ln-slide.ln-on', { opacity: '1', translate: '0', visibility: 'visible', transition: `opacity 300ms ease 60ms, translate 400ms ${BEZIER} 60ms, visibility 0s` }],
  ['.ln-slide.ln-out', { translate: '-28px 0' }],
  // 1장 선 그래프: 왼쪽부터 펼치기(clip-path) .9s, 지연 .15s → 끝 점(1s 뒤)·글(1.15s 뒤)
  ['.ln-line', { 'clip-path': 'inset(0 100% 0 0)', transition: 'clip-path .9s cubic-bezier(.45, .05, .25, 1) .15s' }],
  ['.ln-go .ln-line', { 'clip-path': 'inset(0 -2% 0 0)' }],
  ['.ln-dot', { opacity: '0', scale: '.4', transition: 'opacity 250ms cubic-bezier(.3, 1.6, .5, 1) 1s, scale 250ms cubic-bezier(.3, 1.6, .5, 1) 1s' }],
  ['.ln-go .ln-dot', { opacity: '1', scale: '1' }],
  ['.ln-dot::after', { content: "''", position: 'absolute', inset: '-6px', border: '2px solid var(--accent)', 'border-radius': '50%', opacity: '0' }],
  ['.ln-tip', { opacity: '0', transition: 'opacity 200ms 1.15s' }],
  ['.ln-go .ln-tip', { opacity: '1' }],
  // 2·3장 막대 높이(--h)와 위 값 글, 3·6장 비율 띠·가로 막대 폭(--w), 4장 도넛 조각(--p), 5장 칸 켜짐(--a), 범례 줄·평균선 나타남. 지연은 --d
  ['.ln-bar', { height: '0', transition: `height 500ms ${BEZIER} calc(var(--d) * .6)` }],
  ['.ln-go .ln-bar', { height: 'var(--h)' }],
  ['.ln-val', { opacity: '0', transition: 'opacity 200ms calc(var(--d) * .6 + .35s)' }],
  ['.ln-go .ln-val', { opacity: '1' }],
  ['.ln-fill', { width: '0', transition: `width 500ms ${BEZIER} calc(var(--d) * .6)` }],
  ['.ln-go .ln-fill', { width: 'var(--w)' }],
  ['.ln-seg', { 'stroke-dasharray': '0 100', transition: 'stroke-dasharray 450ms cubic-bezier(.3, .6, .3, 1) calc(var(--d) * .6)' }],
  ['.ln-go .ln-seg', { 'stroke-dasharray': 'var(--p) 100' }],
  ['.ln-cell', { opacity: '0', scale: '.6', transition: 'opacity 250ms calc(var(--d) * .6), scale 250ms calc(var(--d) * .6)' }],
  ['.ln-go .ln-cell', { opacity: 'var(--a)', scale: '1' }],
  ['.ln-fade', { opacity: '0', transition: 'opacity 250ms calc(var(--d) * .6)' }],
  ['.ln-go .ln-fade', { opacity: '1' }],
]
const LN_PULSE_RULE = '.ln-go .ln-dot::after'
const LN_PULSE = 'ln-pulse 1.4s ease-out 1.3s infinite'
// 2판 큰 화면 키우기(AC-9801.3): @layer components 안 폭·높이 @media 다섯, 그 안 .ln-zoom 하나씩
const LN_ZOOM: Array<[string, number, number, string]> = [
  ['@media (min-width: 1280px) and (min-height: 700px)', 1280, 700, '1.05'],
  ['@media (min-width: 1440px) and (min-height: 760px)', 1440, 760, '1.2'],
  ['@media (min-width: 1600px) and (min-height: 820px)', 1600, 820, '1.3'],
  ['@media (min-width: 1800px) and (min-height: 900px)', 1800, 900, '1.5'],
  ['@media (min-width: 2200px) and (min-height: 1100px)', 2200, 1100, '1.8'],
]
// 선언 '속성: 값'(값의 공백은 하나로)
const declsIn = (body: string): Record<string, string> =>
  Object.fromEntries(
    body
      .split(';')
      .map((decl) => decl.trim())
      .filter(Boolean)
      .map((decl) => {
        const colon = decl.indexOf(':')
        return [decl.slice(0, colon).trim(), decl.slice(colon + 1).trim().replace(/\s+/g, ' ')]
      }),
  )
// 파일 안 모든 규칙(블록 안 블록까지)과 그 규칙을 감싼 @머리들
type Placed = { head: string; body: string; at: string[] }
const allRules = (body: string, at: string[] = []): Placed[] =>
  topRules(body).flatMap(([head, inner]) => (head.startsWith('@') ? [{ head, body: inner, at }, ...allRules(inner, [...at, head])] : [{ head, body: inner, at }]))
const lnRules = () => allRules(css()).filter((r) => /\.ln-/.test(r.head) && r.head !== '.ln-zoom')
const zoomRules = () => allRules(css()).filter((r) => r.head === '.ln-zoom')

describe('AC-9805.3: 로그인 숫자 슬라이드쇼 움직임(ln-*)은 globals.css의 CSS만으로 움직인다', () => {
  it('AC-9805.3·AC-9805.4: ln-* 움직임 규칙은 들어오기·선 펼치기·끝 점·막대 높이·가로 막대 폭·도넛 조각·칸 켜짐·나타남의 transition과 끝 점 깜빡임뿐이고, 값은 2판 빠르기다', () => {
    expect(lnRules().map((r) => r.head)).toEqual([...LN_RULES.map(([selector]) => selector), LN_PULSE_RULE])
    for (const [selector, decls] of LN_RULES) {
      const found = lnRules().filter((r) => r.head === selector)
      expect(found, selector).toHaveLength(1)
      expect(declsIn(found[0]!.body), selector).toEqual(decls)
    }
  })

  it('AC-9805.3·AC-9805.4: 끝 점 깜빡임은 @keyframes ln-pulse 하나(0% 60%·0.6배 → 100% 0·1.8배)이고, 지금 장(ln-go)의 끝 점에만 1.3s 뒤부터 1.4s마다 되풀이한다', () => {
    expect(css().replace(/\s+/g, ' ')).toContain('@keyframes ln-pulse { 0% { opacity: .6; transform: scale(.6); } 100% { opacity: 0; transform: scale(1.8); } }')
    const pulse = lnRules().filter((r) => r.head === LN_PULSE_RULE)
    expect(pulse).toHaveLength(1)
    expect(declsIn(pulse[0]!.body)).toEqual({ animation: LN_PULSE })
  })

  it('AC-9805.3: transition 규칙은 @layer components 한 블록 안에, 끝 점 깜빡임(규칙·@keyframes)은 움직임을 켠 기기(no-preference) 블록 안에 있다', () => {
    const transitions = lnRules().filter((r) => r.head !== LN_PULSE_RULE)
    expect(new Set(transitions.map((r) => r.at.join(' > ')))).toEqual(new Set(['@layer components']))
    expect(topRules(css()).filter(([head]) => head === '@layer components')).toHaveLength(1)
    expect(lnRules().find((r) => r.head === LN_PULSE_RULE)?.at).toEqual([NO_PREFERENCE])
    expect(allRules(css()).find((r) => r.head === '@keyframes ln-pulse')?.at).toEqual([NO_PREFERENCE])
    // components 블록에는 ln-* 규칙과 2판 큰 화면 키우기 @media 다섯(AC-9801.3)만 있다
    const components = topRules(css()).find(([head]) => head === '@layer components')?.[1] ?? ''
    expect(topRules(components).map(([head]) => head)).toEqual([...LN_RULES.map(([selector]) => selector), ...LN_ZOOM.map(([media]) => media)])
  })

  it('AC-9805.3: ln-* 규칙에 !important가 없어 모션 줄이기 전역 끄기(animation·transition: none !important)가 모두 멈춘다', () => {
    expect(motionBlock()).toMatch(/\*\s*,\s*\*::before\s*,\s*\*::after\s*\{\s*animation:\s*none\s*!important;\s*transition:\s*none\s*!important/)
    expect(lnRules().length).toBeGreaterThan(0)
    for (const rule of [...lnRules(), ...zoomRules()]) expect(rule.body, rule.head).not.toContain('!important')
    const keyframes = allRules(css()).find((r) => r.head === '@keyframes ln-pulse')
    expect(keyframes?.body).not.toContain('!important')
  })

  it('AC-9805.3·AC-9801.3: ln-* 이름은 정한 열셋(장 넷·그래프 아홉)과 2판 큰 화면 키우기(ln-zoom)뿐이고, 값은 --h·--w·--p·--a·--d만 받는다', () => {
    const names = new Set([...css().matchAll(/\.(ln-[\w-]+)/g)].map((m) => m[1]))
    expect([...names].sort()).toEqual(
      ['ln-slide', 'ln-on', 'ln-out', 'ln-go', 'ln-line', 'ln-dot', 'ln-tip', 'ln-bar', 'ln-val', 'ln-fill', 'ln-seg', 'ln-cell', 'ln-fade', 'ln-zoom'].sort(),
    )
    const vars = new Set(lnRules().flatMap((r) => [...r.body.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1])))
    expect([...vars].sort()).toEqual(['--a', '--accent', '--d', '--h', '--p', '--w'])
  })
})

describe('AC-9801.3: (2판) 큰 화면에서 로그인 오른쪽 칸 내용을 통째로 키운다(.ln-zoom)', () => {
  it('AC-9801.3: .ln-zoom은 @layer components 안 폭·높이 @media 다섯에만 있고, 차례로 zoom 1.05·1.2·1.3·1.5·1.8뿐이다', () => {
    expect(zoomRules().map((r) => [r.at, declsIn(r.body)])).toEqual(LN_ZOOM.map(([media, , , zoom]) => [['@layer components', media], { zoom }]))
  })

  it('AC-9801.3: 어느 단계에서도 넘치지 않는다 — 560px 칸 × 배율이 오른쪽 칸 폭(화면 절반 − 좌우 48px) 안, 내용 높이 약 546px(login-report 탭 상자 466 + 12 + 카드 68) × 배율 + 위아래 64px이 화면 높이 안', () => {
    for (const [media, width, height, zoom] of LN_ZOOM) {
      const z = Number(zoom)
      expect(560 * z, media).toBeLessThanOrEqual(width / 2 - 48)
      expect(546 * z + 64, media).toBeLessThanOrEqual(height)
    }
    // 배율은 화면이 클수록 커진다
    const zs = LN_ZOOM.map(([, , , zoom]) => Number(zoom))
    expect([...zs].sort((a, b) => a - b)).toEqual(zs)
  })
})

// 통계 화면 바탕 (first90 AC-4411.1, design.md 5-5 '화면 바탕'): StatsScreen 맨 바깥의 data-st-canvas 표시를 보고 앱 본문 main#main을 회색으로 칠한다.
// main의 bg-surface는 Tailwind utilities layer에 있다 → 같은 @layer utilities 안에서 id 선택자(#main)가 클래스(.bg-surface)를 이긴다.
// layer 밖 선택자 목록(theme.test AC-202.4)은 늘리지 않는다. 화면(screen)에서만 칠해 인쇄는 main의 흰 바탕 그대로다
const CANVAS_RULE = '#main:has([data-st-canvas])'
// 이름 붙은 @layer 블록 몸통 전부(괄호 짝 맞춤, 파일 순서대로)
const layerBlocks = (text: string, name: string): string[] => {
  const out: string[] = []
  for (const m of text.matchAll(new RegExp(`@layer\\s+${name}\\s*\\{`, 'g'))) {
    const open = m.index + m[0].length - 1
    let depth = 0
    for (let i = open; i < text.length; i++) {
      if (text[i] === '{') depth++
      if (text[i] === '}' && --depth === 0) {
        out.push(text.slice(open + 1, i))
        break
      }
    }
  }
  return out
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

describe('AC-4411.1: 통계 화면 바탕(#main:has([data-st-canvas]))', () => {
  it('AC-4411.1: @layer utilities 안 @media screen 규칙 하나가 #main:has([data-st-canvas]) 바탕을 var(--st-canvas)로 칠하고, 다른 곳(layer 밖·인쇄)에는 이 규칙이 없다', () => {
    const text = css()
    expect(text.split(CANVAS_RULE).length - 1, '규칙은 한 번만 있다').toBe(1)
    const inUtilities = layerBlocks(text, 'utilities').filter((body) => body.includes(CANVAS_RULE))
    expect(inUtilities, '@layer utilities 안에 있다').toHaveLength(1)
    const screenBody = inUtilities[0]!.match(new RegExp(`@media\\s+screen\\s*\\{\\s*${escapeRe(CANVAS_RULE)}\\s*\\{([^{}]*)\\}\\s*\\}`))?.[1]
    expect(screenBody, '@media screen 안에 있다(인쇄는 흰 바탕)').toBeDefined()
    expect(declsOf(`${CANVAS_RULE} {${screenBody}}`, CANVAS_RULE)).toEqual({ 'background-color': 'var(--st-canvas)' })
    // 인쇄 블록은 ui-glow 밝은 토큰 블록 하나(AC-17102.2: :root · body)뿐이고 이 규칙은 거기에 없다
    const prints = topRules(text).filter(([head]) => /^@media print\b/.test(head))
    expect(prints).toHaveLength(1)
    expect(topRules(prints[0]![1]).map(([head]) => head)).toEqual([':root', 'body'])
    expect(prints[0]![1]).not.toContain(CANVAS_RULE)
  })

  it('AC-4411.1: 실제 Tailwind로 돌린 CSS에서도 그 규칙이 main의 .bg-surface와 같은 utilities layer에 남는다(id 선택자라 클래스를 이긴다)', async () => {
    const { default: postcss } = await import('postcss')
    const { default: tailwind } = await import('@tailwindcss/postcss')
    const out = (await postcss([tailwind({ base: ROOT, optimize: false })]).process(read(GLOBALS), { from: GLOBALS })).css
    const utilities = layerBlocks(out, 'utilities').join('\n')
    expect(utilities).toContain('.bg-surface {')
    expect(utilities).toMatch(new RegExp(`@media screen\\s*\\{\\s*${escapeRe(CANVAS_RULE)}\\s*\\{\\s*background-color:\\s*var\\(--st-canvas\\);?\\s*\\}`))
    expect(out.split(CANVAS_RULE).length - 1, 'Tailwind가 규칙을 옮기거나 겹쳐 만들지 않는다').toBe(1)
  }, 30_000)
})

describe('AC-005.3: 금지한 장식', () => {
  it('AC-005.3: 랜딩 CSS에 그라데이션 글자(background-clip: text)가 없다 — globals.css는 시안 B 강조 낱말 흰 빛([data-word-light]::after, ADR-094) 한 규칙만', () => {
    for (const path of landingCss()) {
      const text = withoutComments(read(path))
      const rest = path === GLOBALS ? text.replace(/\[data-word-light\]::after\s*\{[^{}]*\}/, '') : text
      expect(rest, path).not.toMatch(/background-clip:\s*text/)
    }
  })
})

// ── 빛결 나이트 움직임 (ui-glow REQ-17104 AC-17104.2 · AC-17104.3, design.md §4, ADR-093). 움직임은 CSS만 하고 화면은 data-* 표시만 단다.
// 실제 Tailwind로 돌려 모션 줄이기에서 꺼지는지는 motionCss.test.ts(AC-17104.4)가 본다
describe('AC-17104.2·AC-17104.3: 빛결 나이트 움직임은 움직임을 켠 기기 블록 안의 정한 값뿐이다', () => {
  const noPref = () => noPreferenceBlocks()[0] ?? ''
  const at = (selector: string) => allRules(css()).filter((r) => r.head === selector)

  it('AC-17104.2: 새 이름(ui-*)을 쓰는 animation 선언과 탭 밑줄 transition은 모두 no-preference 블록 안에만 있다', () => {
    const uses = allRules(css()).filter((r) => !r.head.startsWith('@') && /\b(?:animation|transition)\s*:/.test(r.body) && (/\bui-[\w-]+/.test(r.body) || /data-tab-runner/.test(r.head)))
    expect(uses.map((r) => r.head)).toEqual(
      [...UI_GLOW_ANIMATIONS, ...MOCKB_ANIMATIONS.filter(([, value]) => value !== 'none'), ...UI_GLOW_TRANSITIONS].map(([selector]) => selector),
    )
    for (const rule of uses) expect(rule.at, rule.head).toEqual([NO_PREFERENCE])
    for (const name of [...UI_GLOW_KEYFRAMES, ...MOCKB_KEYFRAMES]) expect(at(`@keyframes ${name}`).map((r) => r.at), name).toEqual([[NO_PREFERENCE]])
    // 모션 줄이기 전역 규칙은 그대로다(전체 끄기 + 멈춘 막대)
    expect(topRules(motionBlock()).map(([head]) => head)).toEqual(['*, *::before, *::after', '.bit-read-bar::after'])
  })

  it('AC-17104.3: 등장 590ms(0~300ms 늦게) · 선 긋기 680ms backwards 한 번 · 머리말 670ms(둘째 줄 +180ms) · 입자 6~12초 · 바탕 빛 8초 · 나가기 380ms forwards다', () => {
    for (const [selector, animation] of UI_GLOW_ANIMATIONS) expect(declsOf(noPref(), selector), selector).toEqual({ animation })
    const RISE = /^ui-rise 590ms cubic-bezier\(\.19, \.8, \.22, 1\) var\(--rise-delay, (\d+)ms\) backwards$/
    const delays = UI_GLOW_ANIMATIONS.filter(([selector]) => selector.startsWith('[data-rise')).map(([, value]) => RISE.exec(value)?.[1] ?? (RISE.test(value) ? '0' : 'x'))
    expect(delays).toEqual(['0', '60', '120', '180', '240', '300'])
    expect(at('[data-rise="0"]'), '"0"은 따로 적지 않아도 바로 시작한다').toEqual([])
    // 움직임 선언에는 !important가 없어 모션 줄이기 전역 끄기가 이긴다
    for (const [selector] of [...UI_GLOW_ANIMATIONS, ...UI_GLOW_TRANSITIONS]) expect(declsOf(noPref(), selector)[selector.includes('tab-runner') ? 'transition' : 'animation'], selector).not.toContain('!important')
  })

  it('AC-17104.3: keyframes 값 — 등장은 투명 · 아래 32px · 98.4%에서, 선 긋기는 대시 1을 keyframes 안에서만(끝나면 실선), 머리말은 115% 아래에서, 나가기는 왼쪽 38px · 투명으로', () => {
    const flat = noPref().replace(/\s+/g, ' ')
    expect(flat).toContain('@keyframes ui-rise { from { opacity: 0; transform: translateY(32px) scale(.984); } }')
    expect(flat).toContain('@keyframes ui-draw { from { stroke-dasharray: 1; stroke-dashoffset: 1; } to { stroke-dasharray: 1; stroke-dashoffset: 0; } }')
    expect(flat).toContain('@keyframes ui-reveal { from { transform: translateY(115%); } }')
    expect(flat).toContain('@keyframes ui-leave { to { opacity: 0; transform: translateX(-38px); } }')
    for (const name of ['ui-drift', 'ui-breathe']) expect(at(`@keyframes ${name}`)[0]?.body ?? '', name).toMatch(/transform:/)
    // stroke-dasharray는 ui-draw keyframes 안에만 있다(규칙 선언 자리에는 없다 — 통계 · 로그인 움직임 값은 그대로)
    const dashOutside = allRules(css())
      .filter((r) => !r.head.startsWith('@') && /stroke-dasharray\s*:/.test(r.body))
      .filter((r) => !r.at.some((head) => head.startsWith('@keyframes')))
      .map((r) => r.head)
    expect(dashOutside).toEqual(['.ln-seg', '.ln-go .ln-seg'])
    expect(allRules(css()).filter((r) => !r.head.startsWith('@') && /stroke-dasharray\s*:\s*1\b/.test(r.body)).map((r) => r.at[r.at.length - 1])).toEqual(['@keyframes ui-draw', '@keyframes ui-draw'])
  })

  it('AC-17201.1: 시안 B 움직임 규칙은 표의 animation 값 그대로이고 !important가 없다', () => {
    const rules = new Map(topRules(noPref()))
    for (const [selector, animation] of MOCKB_ANIMATIONS) {
      const body = rules.get(selector)
      expect(body, `${selector} 규칙이 없다`).toBeDefined()
      const found = /(?:^|[;{\s])animation\s*:\s*([^;}]+)/.exec(body!)?.[1]?.trim().replace(/\s+/g, ' ')
      expect(found, selector).toBe(animation)
      expect(body, selector).not.toContain('!important')
    }
  })

  it('AC-17104.3: 탭 밑줄은 transform · width 250ms로 미끄러지고, data-still이면 전환이 없다', () => {
    for (const [selector, transition] of UI_GLOW_TRANSITIONS) expect(declsOf(noPref(), selector), selector).toEqual({ transition })
  })
})
