'use client'

import { ds } from '@/components/ui/classes'

// 붙은 단추(specs/cashbook design.md §6, 시안 .segg): 안쪽 메뉴 · 장부 거르기 · 나간 돈/들어온 돈 고르기가 같이 쓴다.
// 모양은 ds.segment에서 폰 칸 나눔만 뺀 것이다 — 폰에서도 PC 모양 그대로다(직원 탭 SEG_GROUP과 같다)

const GROUP = 'inline-flex shrink-0 overflow-clip rounded-control border border-line-strong bg-surface'
const BUTTON =
  'h-7.5 cursor-pointer border-l border-line-strong px-3 text-small whitespace-nowrap first:border-l-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'

type SegmentProps<T extends string> = {
  /** 묶음 이름(화면 읽기) */
  label: string
  options: readonly { value: T; name: string }[]
  value: T
  onChange(value: T): void
}

export function Segment<T extends string>({ label, options, value, onChange }: SegmentProps<T>) {
  return (
    <div role="group" aria-label={label} className={GROUP}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`${BUTTON} ${option.value === value ? ds.segment.on : ds.segment.off}`}
        >
          {option.name}
        </button>
      ))}
    </div>
  )
}
