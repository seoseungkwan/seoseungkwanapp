'use client'

import { memo, useCallback, useEffect, useRef, useState, type FocusEvent } from 'react'
import { LogoMark } from '@/components/common/LogoMark'
import { ds } from '@/components/ui/classes'
import { COUNT_MS, OUT_MS, SLIDE_MS, SLIDE_NAMES, fmt } from './data'
import { Slides } from './Slides'

// 로그인 오른쪽 '숫자로 보는 우리 의원' 슬라이드쇼 (login-numbers REQ-9802·REQ-9804·REQ-9805, design.md '상태와 시간').
// 짜임은 승인 시안 docs/mockups/login-numbers/index.html: 상자(surface·1px line·4px) 안에 머리 줄(로고 18 · 이름 · "예시 숫자" 칩) →
// 진행 칸 여섯 → 장(376px) → 아래 줄("n / 6 이름" · [앞 장] [멈추기] [다음 장]). 숫자는 모두 예시이고 실제 자료를 읽지 않는다.
// 서버 그림은 1장 끝 모습이다(Slides). 브라우저에서 모션 줄이기가 아니면 첫 프레임에 1장을 다시 들여 움직이고, 6.5초마다 다음 장으로 간다.
// 흐른 시간은 requestAnimationFrame으로 더한다 — [멈추기]·마우스 올림·상자 안 키보드 초점·가려진 탭이면 더하지 않는다(벗어나면 남은 시간부터).
// 장 바꾸기(go)는 장 묶음의 이름(ln-on·ln-go·ln-out)·inert·큰 숫자 글을 직접 바꾼다. 장 묶음은 처음 한 번만 그려 React가 되돌리지 않는다.
// 움직임은 globals.css의 ln-* 규칙이 하고, 모션 줄이기면 저절로 넘어가지 않고 [멈추기]가 없으며 숫자는 처음부터 끝 값이다

const N = SLIDE_NAMES.length
const REDUCE = '(prefers-reduced-motion: reduce)'
const StillSlides = memo(Slides)

// 단추 아이콘(16px 선, 시안 그대로)
const PREV = 'M15 18l-6-6 6-6'
const NEXT = 'M9 18l6-6-6-6'
const PAUSE = 'M9 6v12M15 6v12'
const PLAY = 'M8 5l11 7-11 7z'
const NAV_BUTTON =
  'inline-flex size-8 cursor-pointer items-center justify-center rounded-control text-ink-2 hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'

// matchMedia가 없으면(시험 환경 등) 움직임을 켠 기기로 본다
const lessMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(REDUCE).matches

// 키보드 초점(:focus-visible)일 때만 멈춘다 — 마우스로 누른 단추에 남은 초점은 멈추지 않는다. 이 선택자를 모르는 브라우저는 초점이면 멈춘다
function keyboardFocus(el: Element) {
  try {
    return el.matches(':focus-visible')
  } catch {
    return true
  }
}

function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

// 장 안 큰 숫자 칸(data-to)을 끝 값으로
function showEnds(slide: HTMLElement) {
  for (const el of slide.querySelectorAll<HTMLElement>('[data-to]')) el.textContent = fmt(Number(el.dataset.to))
}

// 남은 움직임(나가던 길 등)을 끝내 장이 처음 자리(오른쪽·투명, 그래프 0)에서 다시 들어오게 한다. Web Animations가 없으면 그냥 둔다
function settle(slide: HTMLElement) {
  if (typeof slide.getAnimations !== 'function') return
  void getComputedStyle(slide).opacity // 뗀 이름을 지금 적용한다
  for (const animation of slide.getAnimations({ subtree: true })) {
    try {
      animation.finish()
    } catch {
      // 끝이 없는 움직임(되풀이)은 끝낼 수 없다 — 그대로 둔다
    }
  }
}

type Run = {
  cur: number
  elapsed: number
  last: number | null
  paused: boolean
  hover: boolean
  touch: boolean // 마지막 누름이 손가락 → 뒤따르는 mouseenter는 마우스가 아니다
  focus: boolean
  reduce: boolean
  frame: number // ln-go를 붙일 다음 프레임
  count: number // 숫자 올리기 프레임
  out: ReturnType<typeof setTimeout> | undefined
}

export function NumbersShow() {
  const [cur, setCur] = useState(0)
  const [paused, setPaused] = useState(false)
  const [reduce, setReduce] = useState(false)
  const view = useRef<HTMLDivElement>(null)
  const fills = useRef<Array<HTMLSpanElement | null>>([])
  const run = useRef<Run>({ cur: 0, elapsed: 0, last: null, paused: false, hover: false, touch: false, focus: false, reduce: false, frame: 0, count: 0, out: undefined })

  const countUp = useCallback((slide: HTMLElement) => {
    const r = run.current
    const cells = [...slide.querySelectorAll<HTMLElement>('[data-to]')]
    if (cells.length === 0) return
    const ends = cells.map((el) => Number(el.dataset.to))
    for (const el of cells) el.textContent = '0'
    const start = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - start) / COUNT_MS))
      const eased = 1 - (1 - k) ** 3 // ease-out cubic
      cells.forEach((el, j) => {
        el.textContent = fmt(k < 1 ? Math.round(ends[j]! * eased) : ends[j]!)
      })
      if (k < 1) r.count = requestAnimationFrame(step)
    }
    r.count = requestAnimationFrame(step)
  }, [])

  const go = useCallback(
    (next: number) => {
      const r = run.current
      const slides = view.current ? ([...view.current.children] as HTMLElement[]) : []
      if (slides.length !== N) return
      const i = (next + N) % N
      cancelAnimationFrame(r.frame)
      cancelAnimationFrame(r.count)
      if (r.cur !== i) {
        const old = slides[r.cur]!
        old.classList.remove('ln-on', 'ln-go')
        old.classList.add('ln-out')
        old.setAttribute('inert', '')
        showEnds(old)
      }
      const slide = slides[i]!
      slide.classList.remove('ln-on', 'ln-go', 'ln-out')
      slide.removeAttribute('inert')
      if (r.reduce) {
        slide.classList.add('ln-on', 'ln-go')
        showEnds(slide)
      } else {
        settle(slide)
        slide.classList.add('ln-on')
        r.frame = requestAnimationFrame(() => slide.classList.add('ln-go'))
        countUp(slide)
      }
      r.cur = i
      r.elapsed = 0
      for (const fill of fills.current) if (fill) fill.style.width = ''
      clearTimeout(r.out)
      r.out = setTimeout(() => slides.forEach((s, k) => k !== run.current.cur && s.classList.remove('ln-out')), OUT_MS)
      setCur(i)
    },
    [countUp],
  )

  // 처음 그린 뒤 모션 줄이기를 읽는다. 아니면 1장(서버 그림의 끝 모습)을 다시 들여 움직인다
  useEffect(() => {
    const r = run.current
    r.reduce = lessMotion()
    setReduce(r.reduce)
    if (!r.reduce) go(0)
    return () => {
      cancelAnimationFrame(r.frame)
      cancelAnimationFrame(r.count)
      clearTimeout(r.out)
    }
  }, [go])

  // 흐른 시간: 멈춤·올림·초점·가려진 탭이 아니면 프레임 사이 시간을 더하고 지금 진행 칸을 채운다
  useEffect(() => {
    if (reduce) return
    const r = run.current
    r.last = null
    let id = 0
    const frame = (now: number) => {
      const dt = r.last === null ? 0 : Math.max(0, now - r.last)
      r.last = now
      if (!r.paused && !r.hover && !r.focus && !document.hidden) {
        r.elapsed += dt
        const fill = fills.current[r.cur]
        if (fill) fill.style.width = `${Math.min(100, (r.elapsed / SLIDE_MS) * 100)}%`
        if (r.elapsed >= SLIDE_MS) go(r.cur + 1)
      }
      id = requestAnimationFrame(frame)
    }
    id = requestAnimationFrame(frame)
    // 탭이 가려진 동안은 프레임이 오지 않는다 → 돌아온 첫 프레임은 0부터 센다
    const onVisibility = () => {
      r.last = null
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelAnimationFrame(id)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [reduce, go])

  const togglePause = () => {
    const r = run.current
    r.paused = !r.paused
    setPaused(r.paused)
  }
  // 키보드로 들어온 초점이면 멈추고, 초점이 상자 밖으로 나가거나 마우스로 누르면 푼다
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    if (keyboardFocus(e.target)) run.current.focus = true
  }
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) run.current.focus = false
  }

  return (
    <div
      role="region"
      aria-roledescription="슬라이드쇼"
      aria-label="숫자로 보는 우리 의원"
      className="min-w-0 overflow-clip rounded-control border border-line bg-surface"
      onMouseEnter={() => {
        if (!run.current.touch) run.current.hover = true
      }}
      onMouseLeave={() => {
        run.current.hover = false
      }}
      onPointerDown={(e) => {
        run.current.focus = false
        run.current.touch = e.pointerType === 'touch'
      }}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <div className="flex h-11 items-center justify-between gap-3 border-b border-line px-4">
        <span className="flex min-w-0 items-center gap-2 whitespace-nowrap text-small font-semibold text-ink">
          <LogoMark size={18} className="shrink-0" />
          숫자로 보는 우리 의원
        </span>
        <span className={ds.chip.accent}>예시 숫자</span>
      </div>

      <div className="flex h-6 items-end gap-1 px-4">
        {SLIDE_NAMES.map((name, i) => (
          <button
            key={name}
            type="button"
            aria-label={`${i + 1}장: ${name}`}
            aria-current={i === cur ? 'true' : undefined}
            onClick={() => go(i)}
            className="flex h-3.5 min-w-0 flex-1 cursor-pointer items-center rounded-control focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          >
            <span className="relative block h-0.75 w-full overflow-clip rounded-control bg-line">
              <span
                ref={(el) => {
                  fills.current[i] = el
                }}
                className={`absolute inset-y-0 left-0 rounded-control ${i < cur ? 'w-full bg-chart-3' : 'w-0 bg-accent'}`}
              />
            </span>
          </button>
        ))}
      </div>

      <div ref={view} aria-live="off" className="relative h-94">
        <StillSlides />
      </div>

      <div className="flex h-11 items-center justify-between gap-3 border-t border-line pr-2 pl-4">
        <span className="text-caption text-muted">
          {cur + 1} / {N}
          <span className="ml-1.5 font-semibold text-ink">{SLIDE_NAMES[cur]}</span>
        </span>
        <span className="flex gap-0.5">
          <button type="button" aria-label="앞 장" onClick={() => go(run.current.cur - 1)} className={NAV_BUTTON}>
            <Icon d={PREV} />
          </button>
          {!reduce && (
            <button type="button" aria-label={paused ? '다시 재생' : '멈추기'} onClick={togglePause} className={NAV_BUTTON}>
              <Icon d={paused ? PLAY : PAUSE} />
            </button>
          )}
          <button type="button" aria-label="다음 장" onClick={() => go(run.current.cur + 1)} className={NAV_BUTTON}>
            <Icon d={NEXT} />
          </button>
        </span>
      </div>
    </div>
  )
}
