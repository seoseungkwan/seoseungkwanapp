import type { NumUnit } from '@/types/statsBoard'
import { numParts } from '../format'

// 받은 파일의 움직임(spec stats-board AC-10022.6 · AC-10022.7, design.md §9 움직임 클래스, 시안 report.html '움직임').
// 카드 자리(data-anim-card)가 화면에 들어오면 in을 붙이고, CSS가 떠오름 · 막대(.gb) · 가로 막대(.gw) · 선(.gl, pathLength 1) · 칸(.gf)을 움직인다.
// 큰 숫자(.cnt)는 0.7초 동안 0부터 오른다 — React가 그린 글 마디(Text)의 값만 바꾸고, 화면이 숫자를 바꾸면(data-to가 바뀜) 바로 그친다.
// body.anim일 때만 움직인다: '애니메이션 줄이기'면 body.anim을 붙이지 않고, 인쇄 · 줄이기 CSS가 이 클래스만 끈다. 네트워크 · 저장소를 쓰지 않는다

export const ANIM_MS = { rise: 500, count: 700, bar: 600, barStep: 16, hbar: 650, line: 800, cell: 400 } as const

const EASE = 'cubic-bezier(.2, .7, .2, 1)'
const sec = (ms: number) => `${ms / 1000}s`
const CARD = 'body.anim [data-anim-card]'
const STILL = `${CARD}, ${CARD} .gb, ${CARD} .gw, ${CARD} .gf { opacity: 1 !important; transform: none !important; transition: none !important; }
  ${CARD} .gl { stroke-dashoffset: 0 !important; transition: none !important; }`

export const ANIM_CSS = `
${CARD} { opacity: 0; transform: translateY(14px); }
${CARD}.in { opacity: 1; transform: none; transition: opacity ${sec(ANIM_MS.rise)} ease, transform ${sec(ANIM_MS.rise)} ${EASE}; }
${CARD} .gb { transform: scaleY(0); transform-box: fill-box; transform-origin: 50% 100%; }
${CARD}.in .gb { transform: none; transition: transform ${sec(ANIM_MS.bar)} ${EASE} calc(var(--i, 0) * ${ANIM_MS.barStep}ms + 120ms); }
${CARD} .gw { transform: scaleX(0); transform-origin: 0 50%; }
${CARD}.in .gw { transform: none; transition: transform ${sec(ANIM_MS.hbar)} ${EASE} calc(var(--i, 0) * 40ms + 120ms); }
${CARD} .gl { stroke-dasharray: 1; stroke-dashoffset: 1; }
${CARD}.in .gl { stroke-dashoffset: 0; transition: stroke-dashoffset ${sec(ANIM_MS.line)} ease 0.15s; }
${CARD} .gf { opacity: 0; }
${CARD}.in .gf { opacity: 1; transition: opacity ${sec(ANIM_MS.cell)} ease calc(var(--i, 0) * 12ms + 0.3s); }
@media (prefers-reduced-motion: reduce) {
  ${STILL}
}
@media print {
  ${STILL}
}
`

/** 오르는 중의 숫자 글: 카드 큰 숫자(numParts)와 같은 모양 */
export function countText(value: number, digits: 0 | 1, unit: string): string {
  return numParts({ value, digits, unit: unit as NumUnit }).text
}

export type AnimEnv = { now: () => number; raf: (cb: FrameRequestCallback) => number; caf: (id: number) => void }
export type AnimHandle = {
  /** '애니메이션 줄이기'(움직이지 않음) */
  reduced: boolean
  /** 새로 생긴 카드 자리를 더 지켜본다 */
  scan: () => void
  /** in을 떼고 다시 지켜본다(화면에 보이는 카드부터 답이 온다) */
  replay: () => void
  /** 모든 카드를 끝 모양으로(인쇄 전) */
  finish: () => void
  stop: () => void
}

type Watcher = { observe: (el: Element) => void; unobserve: (el: Element) => void; disconnect: () => void }
type WatcherCtor = new (cb: (entries: { target: Element; isIntersecting: boolean }[]) => void, init?: { threshold?: number }) => Watcher
type Scope = { IntersectionObserver?: WatcherCtor; matchMedia?: (query: string) => { matches: boolean } }

const ease = (p: number) => 1 - (1 - p) ** 3

export function startAnim(root: HTMLElement, env: Partial<AnimEnv> = {}): AnimHandle {
  const doc = root.ownerDocument
  const win = doc.defaultView
  const scope = globalThis as unknown as Scope
  const now = env.now ?? (() => (win?.performance ?? performance).now())
  const frames = typeof win?.requestAnimationFrame === 'function' ? win : null
  const raf = env.raf ?? ((cb: FrameRequestCallback) => (frames !== null ? frames.requestAnimationFrame(cb) : Number(setTimeout(() => cb(now()), 16))))
  const caf = env.caf ?? ((id: number) => (frames !== null ? frames.cancelAnimationFrame(id) : clearTimeout(id)))
  const reduced = typeof scope.matchMedia === 'function' && scope.matchMedia('(prefers-reduced-motion: reduce)').matches
  const Ctor = typeof scope.IntersectionObserver === 'function' ? scope.IntersectionObserver : null
  const moving = !reduced && Ctor !== null

  const runs = new Map<Element, { id: number; final: string }>()
  let watched = new WeakSet<Element>()
  let stopped = false

  const cards = () => [...root.querySelectorAll<HTMLElement>('[data-anim-card]')]

  function endCount(el: Element, write: boolean) {
    const run = runs.get(el)
    if (run === undefined) return
    caf(run.id)
    runs.delete(el)
    const node = el.firstChild
    if (write && node !== null && node.nodeType === 3) node.nodeValue = run.final
  }

  function countUp(el: HTMLElement) {
    const node = el.firstChild
    const to = Number(el.getAttribute('data-to'))
    if (node === null || node.nodeType !== 3 || el.getAttribute('data-to') === null || !Number.isFinite(to)) return
    endCount(el, true)
    const mark = el.getAttribute('data-to')
    const digits: 0 | 1 = el.getAttribute('data-digits') === '1' ? 1 : 0
    const unit = el.getAttribute('data-unit') ?? ''
    const final = node.nodeValue ?? ''
    let start: number | null = null
    const step = () => {
      if (el.getAttribute('data-to') !== mark) {
        runs.delete(el)
        return
      }
      const t = now()
      start ??= t
      const p = Math.min(1, (t - start) / ANIM_MS.count)
      if (p >= 1) {
        runs.delete(el)
        node.nodeValue = final
        return
      }
      const raw = to * ease(p)
      node.nodeValue = countText(digits === 1 ? Math.trunc(raw * 10) / 10 : Math.trunc(raw), digits, unit)
      runs.set(el, { id: raf(step), final })
    }
    runs.set(el, { id: raf(step), final })
  }

  function reveal(card: HTMLElement) {
    card.classList.add('in')
    if (moving && !stopped) card.querySelectorAll<HTMLElement>('.cnt').forEach(countUp)
  }

  const watcher: Watcher | null = moving
    ? new Ctor!(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue
            reveal(entry.target as HTMLElement)
            watcher?.unobserve(entry.target)
          }
        },
        { threshold: 0.12 },
      )
    : null

  function scan() {
    if (stopped) return
    for (const card of cards()) {
      if (watched.has(card)) continue
      watched.add(card)
      if (watcher === null) reveal(card)
      else if (!card.classList.contains('in')) watcher.observe(card)
    }
  }

  function finish() {
    for (const el of [...runs.keys()]) endCount(el, true)
    for (const card of cards()) card.classList.add('in')
  }

  function replay() {
    if (stopped) return
    for (const el of [...runs.keys()]) endCount(el, true)
    const all = cards()
    for (const card of all) card.classList.remove('in')
    void root.offsetHeight
    watched = new WeakSet()
    watcher?.disconnect()
    scan()
  }

  const beforePrint = () => finish()
  win?.addEventListener('beforeprint', beforePrint)
  if (moving) doc.body.classList.add('anim')
  scan()

  return {
    reduced,
    scan,
    replay,
    finish,
    stop() {
      stopped = true
      watcher?.disconnect()
      win?.removeEventListener('beforeprint', beforePrint)
      for (const el of [...runs.keys()]) endCount(el, true)
      doc.body.classList.remove('anim')
    },
  }
}
