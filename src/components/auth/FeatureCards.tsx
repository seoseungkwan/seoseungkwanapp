import type { CSSProperties } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'

export const DEMO_NOTE = '지어낸 자료로 모든 화면을 눌러 볼 수 있어요. 설치도 필요 없어요.'

const COMPACT = [
  { icon: 'doc', name: '청구메모 자동입력', desc: '내용 확인 후 차트에 입력', soon: false },
  { icon: 'talk', name: '환자 알림톡', desc: '예약 전날 내원 시간 안내', soon: true },
] as const

const FEATURES = [
  { name: '체험판 둘러보기', desc: DEMO_NOTE, tone: 'positive', icon: 'text-positive' },
  { name: '청구메모 자동입력', desc: '고칠 곳을 먼저 확인하고 확인한 메모만 차트에 입력하세요.', tone: 'negative', icon: 'text-negative' },
  { name: '환자 알림톡', desc: '예약 전날 환자에게 내원 시간을 알려드려요.', tone: 'attention', icon: 'text-warning' },
] as const

export function FeatureCards({ onDemo }: { onDemo?: () => void }) {
  if (onDemo) {
    return (
      <ul data-lift aria-label="함께 쓰는 기능" className="mt-12 grid list-none grid-cols-3 gap-5 p-0 max-lg:hidden">
        {FEATURES.map(({ name, desc, tone, icon }, index) => (
          <li
            key={name}
            data-rise={index + 2}
            data-track
            style={{ '--rise-delay': `${560 + index * 130}ms` } as CSSProperties}
            className={`relative min-w-0 rounded-card border bg-surface p-8 ${ds.edge[tone]}`}
          >
            <div className="flex items-center gap-2">
              <strong className="text-card-title font-semibold tracking-tight">
                {index === 0 ? (
                  <button type="button" onClick={onDemo} className="cursor-pointer after:absolute after:inset-0 after:rounded-card focus-visible:outline-2 focus-visible:outline-accent">
                    {name}
                  </button>
                ) : name}
              </strong>
              {tone === 'attention' && <span className={ds.chip.warning}>연동 예정</span>}
              {tone === 'attention' ? (
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={`ml-auto size-5 shrink-0 ${icon}`}>
                  <path d="M5 10a7 7 0 0 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7m5 10q2 2 4 0" />
                </svg>
              ) : <Icon name="arrow" size={21} className={`ml-auto shrink-0 -rotate-45 ${icon}`} />}
            </div>
            <p className="mt-2.5 text-lead leading-[1.55] break-keep text-ink-2">{desc}</p>
          </li>
        ))}
      </ul>
    )
  }

  // 좁은 옆 칸에 넣을 때는 체험 단추와 설명이 이미 로그인 카드에 있다.
  return (
    <ul aria-label="함께 쓰는 기능" className="m-0 grid list-none grid-cols-2 gap-3 p-0">
      {COMPACT.map((feature, index) => (
        <li key={feature.name} data-rise={index + 2} className="flex min-w-0 items-start gap-3 rounded-card border border-line bg-surface px-4 py-3">
          <Icon name={feature.icon} size={16} className="mt-0.5 shrink-0 text-accent" />
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-small font-semibold whitespace-nowrap text-ink">
              {feature.name}
              {feature.soon && <span className={ds.chip.neutral}>연동 예정</span>}
            </p>
            <p className="mt-0.5 text-small text-muted">{feature.desc}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}
