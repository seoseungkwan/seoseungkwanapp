'use client'

import { useId, type ReactNode } from 'react'
import { Icon, type IconName } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'

// 의사랑 도우미가 일하는 동안 · 끝난 뒤의 알림 상자 조각(승인 시안 docs/mockups/uis-pull). 자료 불러오기와 ERP 마감 탭이 같이 쓴다

type BoxProps = { icon: ReactNode; title: string; chip?: ReactNode; actions?: ReactNode; dashed?: true; children?: ReactNode }
export function NoticeBox({ icon, title, chip, actions, dashed, children }: BoxProps) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={`${ds.panel} px-6 py-5${dashed ? ' border-dashed' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          {icon}
          <h2 id={id} className={ds.panelTitle}>
            {title}
          </h2>
          {chip}
        </div>
        {actions !== undefined && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

/** 상자 머리 아래 보조 글 */
export const LEAD = 'mt-2.5 text-small text-ink-2'
export const boxMark = (name: IconName) => <Icon name={name} size={18} className="shrink-0 text-accent" />

export function CloseButton({ onClick }: { onClick(): void }) {
  return (
    <button type="button" aria-label="닫기" className={ds.iconButton} onClick={onClick}>
      <Icon name="x" />
    </button>
  )
}

export function Progress({ label, pct }: { label: string; pct: number }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="mt-4 h-2 overflow-clip rounded-control bg-line">
      <div className="h-full rounded-control bg-accent" style={{ width: `${pct}%` }} />
    </div>
  )
}

/** 노란 안내 띠: 마우스 · 키보드를 쓰지 말 것, 오래 걸림 */
export function Caution({ icon = 'alert', children }: { icon?: IconName; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-control border border-warning-edge bg-warning-soft px-3.5 py-2.5 text-body font-medium text-warning">
      <Icon name={icon} className="shrink-0" />
      {children}
    </p>
  )
}

export type Step = { name: string; sub: string }
/** 차례 표시. at = 지금 단계 자리(0부터), started = 시작했나(아니면 aria-current 없음) */
export function Steps({ steps, at, started = true, className }: { steps: readonly Step[]; at: number; started?: boolean; className: string }) {
  return (
    <ol className={`mt-3 grid list-none gap-x-6 gap-y-3 ${className}`}>
      {steps.map(({ name, sub }, i) => {
        const now = i === at
        const look = i < at ? 'border-positive-edge bg-positive-soft text-positive' : now ? 'border-accent text-accent' : 'border-line-strong text-muted'
        return (
          <li key={name} aria-current={now && started ? 'step' : undefined} className="flex min-w-0 items-start gap-2.5 border-t border-line pt-3">
            <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full border text-caption tabular-nums ${look}`}>
              {i < at ? <Icon name="check" size={14} /> : i + 1}
            </span>
            <div className="min-w-0">
              <b className={`block text-body font-medium ${now ? 'text-accent' : 'text-ink'}`}>{name}</b>
              <span className="mt-0.5 block text-small text-ink-2 tabular-nums">{sub}</span>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** 큰 숫자 한 칸 */
export function Sum({ name, value, tone = 'text-ink' }: { name: string; value: string; tone?: string }) {
  return (
    <div className="flex flex-col-reverse rounded-tile border border-line px-4 py-3">
      <dt className="text-small text-ink-2">{name}</dt>
      <dd className={`text-subtitle font-semibold tabular-nums ${tone}`}>{value}</dd>
    </div>
  )
}

/** 새 판으로 바뀌는 중 */
export function Updating({ from, to }: { from: string | null; to: string | null }) {
  return (
    <NoticeBox
      icon={boxMark('reload')}
      title="의사랑 도우미를 새 판으로 바꾸고 있어요"
      chip={from !== null && to !== null && from !== to ? <span className={ds.chip.accent}>{`${from} → ${to}`}</span> : undefined}
      actions={<span className="text-small text-ink-2">누를 것은 없어요</span>}
    >
      <p className={LEAD}>비트 도우미처럼 저절로 받아서 바꿔요. 채우거나 불러오는 중이면 끝난 뒤에 바꿔요. 새 판이 안 켜지면 앞 판으로 저절로 돌아가요.</p>
    </NoticeBox>
  )
}
