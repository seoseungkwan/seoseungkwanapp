'use client'

import { useLayoutEffect, useRef, useState, type ChangeEvent, type ComponentPropsWithoutRef } from 'react'
import { CASH_AMOUNT_MAX } from '@/types/cashbook'

// 금액 칸(specs/cashbook design.md §6, 시안 .inp.num): 숫자만 받고 천 단위 쉼표로 보인다. 위로는 쉼표 없는 정수(빈 칸은 null)만 올린다.
// 글자 · 빼기 · 소수점이 섞이거나 max를 넘으면 그 고침을 받지 않는다(숫자만 골라 담으면 '3.5'가 35가 된다). 쉼표 · 빈칸 · 끝의 '원'은 떼고 읽는다

type WonInputProps = Omit<ComponentPropsWithoutRef<'input'>, 'value' | 'defaultValue' | 'onChange' | 'type' | 'inputMode' | 'max'> & {
  value: number | null
  onChange(value: number | null): void
  /** 가장 큰 금액. 없으면 한 줄 한도(100억) */
  max?: number
}

const INPUT =
  'min-w-0 rounded-control border border-line-strong bg-surface px-3 text-right text-body tabular-nums text-ink placeholder:text-muted not-disabled:hover:border-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden aria-invalid:border-negative disabled:cursor-not-allowed disabled:opacity-40'

/** className은 높이 · 폭만 준다(안 주면 36px · 전체 폭). 표 안 작은 칸은 'h-8 w-24'처럼 */
export function WonInput({ value, onChange, max = CASH_AMOUNT_MAX, className = 'h-9 w-full', ...rest }: WonInputProps) {
  const box = useRef<HTMLInputElement>(null)
  // 고친 뒤 커서 오른쪽에 남아야 할 숫자 수. 쉼표가 새로 생기면 칸 글이 바뀌어 커서가 끝으로 튀므로 되돌린다
  const [caret, setCaret] = useState<{ right: number } | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    if (caret === null || el === null) return
    let at = el.value.length
    for (let left = caret.right; at > 0 && left > 0; at--) if (el.value[at - 1] !== ',') left--
    el.setSelectionRange(at, at)
  }, [caret])

  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const text = event.target.value
    setCaret({ right: text.slice(event.target.selectionEnd ?? text.length).replace(/\D/g, '').length })
    const digits = text.replace(/[,\s]/g, '').replace(/원$/, '')
    if (!/^\d*$/.test(digits)) return
    const next = digits === '' ? null : Number(digits)
    if (next !== value && (next === null || next <= max)) onChange(next)
  }

  return (
    <input
      autoComplete="off"
      {...rest}
      ref={box}
      type="text"
      inputMode="numeric"
      value={value === null ? '' : value.toLocaleString('ko-KR')}
      onChange={change}
      className={`${INPUT} ${className}`}
    />
  )
}
