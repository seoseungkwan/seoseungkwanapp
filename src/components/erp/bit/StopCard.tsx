import type { ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { errorInfo, isErrorCode } from '@/lib/errors'
import { dayHead } from '@/lib/erp/text'

/**
 * 세다 멈춤(specs/erp-tab AC-11410.5, 시안 error): 무엇이 → 어떻게 → 멈춘 날 → 번호 → 단추. 문구가 없는 번호면 멈춘 날과 번호만 보인다.
 * done = 앞에서 센 날 수(그 날들 목록은 이 아래에 있다)
 */
export function StopCard({ code, stoppedAt, done, action }: { code: string; stoppedAt: string; done: number; action: ReactNode }) {
  const info = isErrorCode(code) ? errorInfo(code) : null
  return (
    <div role="alert" className="flex max-w-180 items-start gap-2 rounded-control bg-negative-soft px-4 py-3">
      <Icon name="stop" className="mt-0.5 shrink-0 text-negative" />
      <div className="min-w-0">
        {info !== null && <p className="text-body font-semibold text-negative">{info.what}</p>}
        {info !== null && <p className="mt-0.5 text-body text-ink-2">{info.fix}</p>}
        <p className="mt-0.5 text-small text-ink-2">
          {`${dayHead(stoppedAt)}를 세다 멈췄어요. ${done === 0 ? '목록은 만들지 않았어요.' : `앞에서 센 ${done}일은 아래 목록에 있어요.`}`}
        </p>
        <p className="mt-1 text-caption text-ink-2">{`오류 번호 ${code}`}</p>
        {action !== null && <div className="mt-3 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  )
}
