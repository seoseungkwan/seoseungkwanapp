import { ds } from '@/components/ui/classes'

// 예정 인원의 고르기 단추 묶음(시안 docs/mockups/plan-count .seg). 고르기 줄과 이름 명단이 같이 쓴다

// 시안 B 나눔 단추(ui-mockb AC-17208.1): 홈(well) 안 알약(ds.seg). 휴대폰도 PC 모양 그대로
const SEG_BUTTON = `${ds.seg.item.replace(' max-md:h-11', '')} whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40`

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
    <span role="group" aria-label={label} className={`${ds.seg.track} max-md:max-w-full max-md:overflow-x-auto`}>
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          disabled={off?.(option)}
          onClick={() => onPick(option)}
          className={`${SEG_BUTTON} ${option === value ? ds.seg.on : 'font-medium text-muted transition not-disabled:hover:bg-hover'}`}
        >
          {text}
        </button>
      ))}
    </span>
  )
}
