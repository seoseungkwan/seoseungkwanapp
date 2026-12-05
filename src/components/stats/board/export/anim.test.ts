// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANIM_CSS, ANIM_MS, countText, startAnim } from './anim'

// 받은 파일의 움직임(spec stats-board AC-10022.6, design.md §9 움직임 클래스, 시안 report.html '움직임').
// 카드 자리(data-anim-card)가 화면에 들어오면 in이 붙고 CSS가 떠오름 0.5초 · 막대(.gb) 0.6초(막대마다 0.016초 늦게) · 가로 막대(.gw) 0.65초 · 선(.gl) 0.8초 · 칸(.gf) 0.4초를 하고,
// 큰 숫자(.cnt)는 0.7초 동안 0부터 오른다. body.anim일 때만 움직이고, '애니메이션 줄이기'와 인쇄는 움직이지 않는다

type Fire = (targets: Element[], on?: boolean) => void
let observed: Element[]
let fire: Fire
let reduced: boolean

beforeEach(() => {
  observed = []
  reduced = false
  let callback: IntersectionObserverCallback | null = null
  class FakeObserver {
    constructor(cb: IntersectionObserverCallback) {
      callback = cb
    }
    observe(el: Element) {
      observed.push(el)
    }
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  vi.stubGlobal('IntersectionObserver', FakeObserver)
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduced && query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }))
  fire = (targets, on = true) => callback?.(targets.map((target) => ({ target, isIntersecting: on }) as unknown as IntersectionObserverEntry), {} as IntersectionObserver)
  document.body.className = ''
  document.body.innerHTML = ''
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.className = ''
})

/** 카드 둘: 첫 카드에 큰 숫자 1,234명 */
function mount(): { root: HTMLElement; cards: HTMLElement[]; cnt: HTMLElement } {
  document.body.innerHTML = `<main id="r">
    <div data-anim-card><article><span class="cnt" data-to="1234" data-digits="0" data-unit="명">1,234</span><svg><rect class="gb" style="--i:3"></rect></svg></article></div>
    <div data-anim-card><article><p>글</p></article></div>
  </main>`
  const root = document.getElementById('r')!
  return { root, cards: [...root.querySelectorAll<HTMLElement>('[data-anim-card]')], cnt: root.querySelector<HTMLElement>('.cnt')! }
}

/** 손으로 돌리는 시계(requestAnimationFrame 대신) */
function clock() {
  let now = 0
  let queue: FrameRequestCallback[] = []
  return {
    now: () => now,
    raf: (cb: FrameRequestCallback) => {
      queue.push(cb)
      return queue.length
    },
    caf: () => {},
    tick(ms: number) {
      now += ms
      const run = queue
      queue = []
      for (const cb of run) cb(now)
    },
  }
}

describe('AC-10022.6: 움직임 CSS', () => {
  it('AC-10022.6: 시간은 떠오름 0.5초 · 숫자 0.7초 · 막대 0.6초(+16ms씩) · 가로 막대 0.65초 · 선 0.8초 · 칸 0.4초', () => {
    expect(ANIM_MS).toEqual({ rise: 500, count: 700, bar: 600, barStep: 16, hbar: 650, line: 800, cell: 400 })
    const css = ANIM_CSS.replace(/\s+/g, ' ')
    expect(css).toMatch(/body\.anim \[data-anim-card\]\.in \{[^}]*transition: opacity 0?\.5s[^}]*transform 0?\.5s/)
    expect(css).toMatch(/\.in \.gb \{[^}]*transform 0?\.6s[^}]*calc\(var\(--i, ?0\) \* 16ms/)
    expect(css).toMatch(/\.in \.gw \{[^}]*transform 0?\.65s/)
    expect(css).toMatch(/\.in \.gl \{[^}]*stroke-dashoffset 0?\.8s/)
    expect(css).toMatch(/\.in \.gf \{[^}]*opacity 0?\.4s/)
    expect(css).toContain('transform-box: fill-box')
  })

  it('AC-10022.6: 움직임 규칙은 모두 body.anim 아래이고, 애니메이션 줄이기 · 인쇄에서는 끈다', () => {
    const rules = ANIM_CSS.split('}')
      .map((one) => one.trim())
      .filter((one) => one.includes('{') && !one.startsWith('@'))
    for (const rule of rules) {
      const selector = rule.slice(0, rule.indexOf('{')).replace(/^@media[^{]*\{/, '').trim()
      if (selector === '') continue
      for (const one of selector.split(',')) expect(one.trim(), one).toMatch(/^body\.anim /)
    }
    expect(ANIM_CSS).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*transition: none !important/)
    expect(ANIM_CSS).toMatch(/@media print \{[^@]*transition: none !important/)
  })

  it('AC-10022.6: 움직임 CSS에 색 값을 쓰지 않는다', () => {
    expect(ANIM_CSS).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i)
  })
})

describe('AC-10022.6: 숫자 오름 · 화면에 들어오면 in · 다시 재생 · 인쇄', () => {
  it('AC-10022.6: countText는 카드 큰 숫자와 같은 모양으로 쓴다', () => {
    expect(countText(1234, 0, '명')).toBe('1,234')
    expect(countText(48.3, 1, '%')).toBe('48.3')
    expect(countText(0, 0, '명')).toBe('0')
  })

  it('AC-10022.6: 움직임을 켜면 body.anim이 붙고, 카드가 화면에 들어오면 in이 붙고 숫자가 0.7초 동안 0부터 오른다', () => {
    const { root, cards, cnt } = mount()
    const c = clock()
    startAnim(root, { now: c.now, raf: c.raf, caf: c.caf })
    expect(document.body.classList.contains('anim')).toBe(true)
    expect(observed).toEqual(cards)
    fire([cards[0]!])
    expect(cards[0]!.classList.contains('in')).toBe(true)
    expect(cards[1]!.classList.contains('in')).toBe(false)
    c.tick(0)
    expect(cnt.textContent).toBe('0')
    c.tick(350)
    const mid = Number(cnt.textContent!.replace(/,/g, ''))
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(1234)
    c.tick(400)
    expect(cnt.textContent).toBe('1,234')
  })

  it('AC-10022.6: 숫자가 오르는 중에 화면이 숫자를 바꾸면(거르기) 오르기를 멈추고 새 숫자를 둔다', () => {
    const { root, cards, cnt } = mount()
    const c = clock()
    startAnim(root, { now: c.now, raf: c.raf, caf: c.caf })
    fire([cards[0]!])
    c.tick(0)
    c.tick(200)
    cnt.setAttribute('data-to', '50')
    cnt.firstChild!.nodeValue = '50'
    c.tick(200)
    c.tick(600)
    expect(cnt.textContent).toBe('50')
  })

  it('AC-10022.6: 애니메이션 줄이기면 body.anim을 붙이지 않고 카드는 바로 in, 숫자는 그대로다', () => {
    reduced = true
    const { root, cards, cnt } = mount()
    const handle = startAnim(root)
    expect(handle.reduced).toBe(true)
    expect(document.body.classList.contains('anim')).toBe(false)
    expect(cards.every((el) => el.classList.contains('in'))).toBe(true)
    expect(cnt.textContent).toBe('1,234')
  })

  it('AC-10022.6: IntersectionObserver가 없는 브라우저는 모두 바로 보인다', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    const { root, cards } = mount()
    startAnim(root)
    expect(cards.every((el) => el.classList.contains('in'))).toBe(true)
  })

  it('AC-10022.6: [다시 재생]은 in을 떼고 다시 지켜본다(화면에 보이는 카드부터 지켜보기 답이 온다)', () => {
    const { root, cards } = mount()
    const handle = startAnim(root)
    fire(cards)
    expect(cards.every((el) => el.classList.contains('in'))).toBe(true)
    observed.length = 0
    handle.replay()
    expect(cards.every((el) => !el.classList.contains('in'))).toBe(true)
    expect(observed).toEqual(cards)
    fire([cards[1]!])
    expect(cards[1]!.classList.contains('in')).toBe(true)
  })

  it('AC-10022.6: scan은 새로 생긴 카드만 더 지켜본다', () => {
    const { root, cards } = mount()
    const handle = startAnim(root)
    const extra = document.createElement('div')
    extra.setAttribute('data-anim-card', '')
    root.append(extra)
    observed.length = 0
    handle.scan()
    expect(observed).toEqual([extra])
    expect(cards.length).toBe(2)
  })

  it('AC-10022.7: 인쇄하기 전(beforeprint)에는 모든 카드를 in으로, 숫자는 끝 값으로 둔다', () => {
    const { root, cards, cnt } = mount()
    const c = clock()
    startAnim(root, { now: c.now, raf: c.raf, caf: c.caf })
    fire([cards[0]!])
    c.tick(0)
    c.tick(100)
    window.dispatchEvent(new Event('beforeprint'))
    expect(cards.every((el) => el.classList.contains('in'))).toBe(true)
    expect(cnt.textContent).toBe('1,234')
  })

  it('AC-10022.6: stop은 지켜보기와 인쇄 듣기를 그친다', () => {
    const { root, cards } = mount()
    const handle = startAnim(root)
    handle.stop()
    window.dispatchEvent(new Event('beforeprint'))
    expect(cards.every((el) => !el.classList.contains('in'))).toBe(true)
    expect(document.body.classList.contains('anim')).toBe(false)
  })
})
