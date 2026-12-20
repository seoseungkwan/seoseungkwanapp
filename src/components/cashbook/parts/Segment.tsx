'use client'

import { ds } from '@/components/ui/classes'

// 붙은 단추(specs/cashbook design.md §6, 시안 .segg): 안쪽 메뉴 · 장부 거르기 · 나간 돈/들어온 돈 고르기가 같이 쓴다.
// 모양은 시안 B 나눔 단추(ds.seg — 홈 안 알약)에서 폰 높이만 뺀 것이다 — 폰에서도 PC 모양 그대로다(ui-mockb AC-17208.1)

const GROUP = ds.seg.track
// 폰 앞말이 붙은 class는 뺀다(부품 파일에는 폰 전용 모양을 두지 않는다)
const BUTTON = `${ds.seg.item
  .split(' ')
  .filter((name) => !name.startsWith('max-'))
  .join(' ')} whitespace-nowrap`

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
          className={`${BUTTON} ${option.value === value ? ds.seg.on : ds.seg.off}`}
        >
          {option.name}
        </button>
      ))}
    </div>
  )
}
