'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { RuleGroup } from './resultFilter'

// '상병:' · '직접:' · '추천:'으로 시작하는 내부 번호는 검색과 화면 모두에서 뺀다.
function labelOf({ ruleId, title }: RuleGroup) {
  return /^(상병|직접|추천):/.test(ruleId) ? title : `${ruleId} ${title}`
}

type Props = {
  groups: readonly RuleGroup[]
  selected: ReadonlySet<string> | null
  /** [이것만]으로 잠깐 보는 중 */
  brief: boolean
  /** 고른 규칙. null = 모두 보기 */
  onChange(next: ReadonlySet<string> | null): void
  /** 잠깐 볼 규칙. null = 원래대로 */
  onBrief(next: ReadonlySet<string> | null): void
}

export function RulePicker({ groups, selected, brief, onChange, onBrief }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    search.current?.focus({ preventScroll: true })
    const outside = (event: Event) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open])

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  function toggle(ruleId: string) {
    const next = new Set(selected ?? groups.map((g) => g.ruleId))
    if (next.has(ruleId)) next.delete(ruleId)
    else next.add(ruleId)
    onChange(next)
  }

  const word = query.trim().toLowerCase()
  const matches = open ? groups.filter((group) => labelOf(group).toLowerCase().includes(word)) : []
  const count = selected?.size ?? groups.length
  const single = count === 1 && selected ? groups.find((g) => selected.has(g.ruleId)) : undefined
  const summary = !selected ? '모든 규칙' : single ? labelOf(single) : count ? `규칙 ${count}개 선택` : '선택한 규칙 없음'

  return (
    <div className="relative min-w-0" ref={container} onKeyDown={(event) => {
      if (open && event.key === 'Escape' && !event.nativeEvent.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        close()
      }
    }}>
      <div className="flex items-center gap-2">
        <button
          ref={trigger}
          type="button"
          aria-label="규칙으로 거르기"
          aria-describedby={`${id}-summary`}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          disabled={!groups.length}
          className={`${ds.input} flex cursor-pointer items-center gap-2 text-left aria-expanded:border-accent`}
          onClick={() => {
            setQuery('')
            setOpen(!open)
          }}
        >
          <span id={`${id}-summary`} className="flex min-w-0 flex-1 items-center gap-2">
            <span className="truncate">{summary}</span>
            {selected && <span className={ds.chip.neutral}>{groups.length - count}개 숨김</span>}
          </span>
          <Icon name="chev" className={open ? 'shrink-0 rotate-180' : 'shrink-0'} />
        </button>
        {(selected || brief) && (
          <button type="button" className={`${ds.textButton} shrink-0`} onClick={() => { (brief ? onBrief : onChange)(null); close() }}>
            {brief ? '원래대로' : '모든 규칙 보기'}
          </button>
        )}
      </div>
      {open && (
        <div id={id} role="group" aria-label="표시할 규칙" className={`${ds.layer} absolute inset-x-0 top-full z-30 mt-1 overflow-clip`}>
          <div className="px-3 pt-3">
            <input ref={search} type="search" autoComplete="off" aria-label="규칙 검색" placeholder="규칙 이름이나 번호 검색"
              className={ds.input} value={query} onChange={(event) => setQuery(event.target.value)} />
            <div className="flex items-center gap-3 py-2">
              <span className="mr-auto text-small font-medium text-ink" aria-live="polite">{count} / {groups.length}개 선택</span>
              <button type="button" className={ds.textButton} onClick={() => onChange(null)}>전체 선택</button>
              <button type="button" className={ds.textButton} onClick={() => onChange(new Set())}>전체 해제</button>
            </div>
          </div>
          <div className="max-h-64 overflow-y-auto overscroll-contain border-y border-line">
            {matches.map((group) => {
              const label = labelOf(group)
              const checked = !selected || selected.has(group.ruleId)
              return (
                <div key={group.ruleId} className="flex items-center gap-2 px-3 hover:bg-canvas focus-within:bg-canvas">
                  <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 py-2 text-small text-ink">
                    <span className={ds.checkboxWrap}>
                      <input className={ds.checkbox} type="checkbox" value={group.ruleId} checked={checked} onChange={() => toggle(group.ruleId)} />
                      <Icon name="check" className={ds.checkboxMark} />
                    </span>
                    <span className="min-w-0 break-words">{label} <span className="whitespace-nowrap text-muted">({group.visitKeys.length}건)</span></span>
                  </label>
                  <button type="button" className={ds.button.ghostSmall} aria-label={`${label} 이것만 보기`}
                    onClick={() => { onBrief(new Set([group.ruleId])); close() }}>이것만</button>
                </div>
              )
            })}
            {!matches.length && <p className="px-3 py-4 text-center text-small text-muted">검색한 규칙이 없어요.</p>}
          </div>
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <span className={ds.help}>{brief ? '잠깐 보는 중이라 기억하지 않아요.' : '끈 규칙은 이 컴퓨터가 기억해요.'} 점검 결과와 엑셀은 그대로예요.</span>
            <button type="button" className={ds.button.primarySmall} onClick={close}>완료</button>
          </div>
        </div>
      )}
    </div>
  )
}
