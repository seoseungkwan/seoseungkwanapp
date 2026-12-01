import type { ReactNode } from 'react'
import { Icon, type IconName } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import type { RichText } from '@/lib/revisit/text'

// 넣기 화면 조각들이 같이 쓰는 작은 것(spec revisit-sync design.md 3-8, TASK-15): 굵게 섞인 글 · 도는 그림 · 막을 수 있는 단추.
// 도는 그림은 대시보드 ReadStatus의 ReadSpin을 빌려 쓴다(.bit-read-* 클래스는 그 파일에만, AC-601.17 · Tailwind animate-* 없음)

/** 굵게 섞인 글(text.ts RichText): 홀수 자리 굵게 */
export function Rich({ parts }: { parts: RichText }) {
  return <>{parts.map((part, i) => (i % 2 === 1 ? <b key={i} className="font-semibold text-ink">{part}</b> : part))}</>
}

/** 도는 그림 + 기다리는 글 */
export function Waiting({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 text-small font-medium text-accent-strong">
      <ReadSpin />
      {children}
    </span>
  )
}

/** 단추: on이 아니면 aria-disabled이고 눌러도 부르지 않는다(초점은 그대로 받음) */
export function ActButton({ on, onPress, className, icon, label }: { on: boolean; onPress: () => void; className: string; icon?: IconName; label: string }) {
  return (
    <button type="button" className={className} aria-disabled={on ? undefined : true} onClick={on ? onPress : undefined}>
      {icon && <Icon name={icon} />}
      {label}
    </button>
  )
}
