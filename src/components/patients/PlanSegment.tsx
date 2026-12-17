// 예정 인원의 고르기 단추 묶음(시안 docs/mockups/plan-count .seg). 고르기 줄과 이름 명단이 같이 쓴다

const SEG_BUTTON =
  'h-7.5 cursor-pointer whitespace-nowrap border-l border-line-strong px-3 text-small first:border-l-0 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'

type SegmentProps<T extends string> = {
  label: string
  options: readonly (readonly [T, string])[]
  value: T | null
  /** 누를 수 없는 것(한도 밖) */
  off?(option: T): boolean
  onPick(option: T): void
}
export function Segment<T extends string>({ label, options, value, off, onPick }: SegmentProps<T>) {
  return (
    <span role="group" aria-label={label} className="inline-flex shrink-0 overflow-clip rounded-control border border-line-strong bg-surface">
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          disabled={off?.(option)}
          onClick={() => onPick(option)}
          className={`${SEG_BUTTON} ${option === value ? 'bg-accent-soft font-semibold text-accent-strong' : 'font-medium text-ink-2 not-disabled:hover:bg-canvas'}`}
        >
          {text}
        </button>
      ))}
    </span>
  )
}
