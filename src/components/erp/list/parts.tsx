import { useId, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'

// 비트 · 의사랑 목록이 같이 쓰는 띠와 발 글(시안 .band · .foot)

/** 노란 띠: 무엇을 알리나 + 오른쪽 단추 */
export function WarnBand({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control bg-warning-soft px-4 py-3 text-body text-ink">
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <Icon name="alert" className="mt-0.5 shrink-0 text-warning" />
        <div className="min-w-0">{children}</div>
      </div>
      {action}
    </div>
  )
}

/** 코드를 한 번도 저장하지 않은 병원(AC-11410.1) */
export function FirstTimeBand({ onOpenSettings }: { onOpenSettings(): void }) {
  return (
    <WarnBand
      action={
        <button type="button" className={ds.button.secondarySmall} onClick={onOpenSettings}>
          코드 설정 열기
        </button>
      }
    >
      <p className="font-semibold">처음 한 번 코드를 골라 주세요</p>
      <p className="mt-0.5 text-small text-ink-2">처방 코드는 병원마다 달라서 처음에는 비어 있어요. 고르지 않으면 치료별 줄이 비어 나와요.</p>
    </WarnBand>
  )
}

export function FootNote() {
  return <p className="text-caption text-muted">비어 있는 칸과 직접 입력 줄(담당자 · 지출 · 특이사항 등)은 ERP에 채우지 않아요. 적어 둔 것이 그대로 남아요.</p>
}

/** 파란 안내(시안 .info → 시안 B 생각 상자 ds.insight, ui-mockb AC-17208.1): 굵은 첫 줄 → 작은 글 → 단추 */
export function InfoCard({ icon, title, children, action }: { icon: 'info' | 'monitor'; title: string; children: ReactNode; action?: ReactNode }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className={`flex max-w-180 gap-2 ${ds.insight}`}>
      <Icon name={icon} className="mt-0.5 shrink-0 text-accent-strong" />
      <div className="min-w-0">
        <p id={titleId} className="text-body font-semibold">
          {title}
        </p>
        {children}
        {action !== undefined && <div className="mt-3 flex flex-wrap gap-2">{action}</div>}
      </div>
    </section>
  )
}
export const INFO_LINE = 'mt-0.5 text-small text-ink-2'
