'use client'

import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { GroupPick, OnGroupPick } from '@/types/statsBoard'

// 원장님 탭 묶음 고르기 부품(stats-board REQ-10053 · AC-10053.5~9, design.md §33 '고르기 부품', 시안 docs/mockups/board-group-pick .gp · .gp-btn · .gp-pop).
// 카드 안 탭 줄 맨 오른쪽 글 단추 `묶음 고르기` → 뜬 창: 머리 글 → 묶음마다 체크 줄(pick.items 차례) → 맨 아래 `이 브라우저에 기억해요`.
// 체크를 바꾸면 onPick(카드, 새 고른 이름, 고를 수 있는 이름)만 부르고 창은 열린 채다. 기억(저장소)은 부르는 쪽이 쥔다 —
// 이 파일은 받은 HTML 꾸러미에도 들어가므로 저장소 · 네트워크 · 기억 모듈을 쓰지 않는다

const HEAD = '보여 줄 묶음'
const MEMORY = '이 브라우저에 기억해요'
const NONE = '이 기간 없음'
const NONE_TIP = '이 기간 이 묶음을 받은 분이 없어요'
const LOCKED = '한 개는 남아야 해요'

// 단추(시안 .gp-btn): 보고 탭 글 단추와 같은 accent 글 단추, 30px · 좌우 6px · 올리면 밑줄
const BUTTON = `inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-control px-1.5 text-small font-medium whitespace-nowrap text-accent underline-offset-3 hover:underline ${ds.focusRing}`
// 뜬 창(시안 .gp-pop): 떠 있는 층 · 단추 바로 아래 오른쪽 끝 맞춤 · 248px
const POP = `${ds.layer} absolute top-full right-0 z-30 mt-1 w-62 p-2`
const POP_HEAD = 'px-2 pt-0.5 pb-1.5 text-caption text-st-muted'
// 줄: 원장님 체크 칸(DoctorCheckRow CHECK)과 같은 꼴, 막히면 흐린 글 · 바꿀 수 없다는 커서
const ROW =
  'flex h-8 w-full cursor-pointer items-center gap-2 rounded-st-sm px-2 text-small font-medium text-st-ink select-none transition hover:bg-st-canvas has-disabled:cursor-not-allowed has-disabled:text-st-muted has-disabled:hover:bg-transparent'
const NONE_TAG = 'ml-auto text-caption text-st-muted'
// 맨 아래(시안 .gp-f): 가는 선 위 작은 흐린 글만(그림 없음 — 원장님 체크 칸의 같은 글과 같은 모양)
const FOOT = 'mt-1.5 border-t border-st-line px-2 pt-2 pb-0.5 text-caption text-st-muted'

export function GroupPicker({ pick, onPick }: { pick: GroupPick; onPick: OnGroupPick }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLSpanElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (event: Event) => {
      if (!(event.target instanceof Node) || !rootRef.current?.contains(event.target)) setOpen(false)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  const chosen = new Set(pick.chosen)
  const lockLast = pick.chosen.length === 1

  function toggle(name: string, none: boolean) {
    if (none || (lockLast && chosen.has(name))) return
    const next = pick.items.map((item) => item.name).filter((one) => (one === name ? !chosen.has(one) : chosen.has(one)))
    onPick(
      pick.card,
      next,
      pick.items.filter((item) => !item.none).map((item) => item.name),
    )
  }

  return (
    <span ref={rootRef} className="relative ml-auto">
      <button ref={buttonRef} type="button" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((now) => !now)} className={BUTTON}>
        묶음 고르기
        <Icon name="chev" size={14} className={open ? 'rotate-180' : undefined} />
      </button>
      {open ? (
        <div role="group" aria-label={HEAD} className={POP}>
          <div className={POP_HEAD}>{HEAD}</div>
          {pick.items.map((item) => {
            const on = !item.none && chosen.has(item.name)
            const lock = item.none || (on && lockLast)
            const tip = item.none ? NONE_TIP : lock ? LOCKED : undefined
            return (
              <label key={item.name} title={tip} className={ROW}>
                <span className={ds.checkboxWrap}>
                  <input type="checkbox" checked={on} disabled={lock} onChange={() => toggle(item.name, item.none)} className={ds.checkbox} />
                  <Icon name="check" className={ds.checkboxMark} />
                </span>
                <span>{item.name}</span>
                {item.none ? <span className={NONE_TAG}>{NONE}</span> : null}
              </label>
            )
          })}
          <div className={FOOT}>{MEMORY}</div>
        </div>
      ) : null}
    </span>
  )
}
