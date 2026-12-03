import type { ReactNode } from 'react'
import type { ShareStatus } from './useSunapShare'

// 수납일지 알림 줄 꼴(Banner·Problem)과 함께 보기 조각(spec sunap-share REQ-1106, design.md 2·9절, 시안 docs/mockups/sunap-share).
// 환자 값(이름·차트번호·금액)을 받지 않아 rows 울타리 밖이다. 글은 시안·requirements 그대로다

type Tone = 'ok' | 'warn' | 'info'
const BANNER: Record<Tone, string> = {
  ok: 'border-positive bg-positive-soft',
  warn: 'border-warning bg-warning-soft',
  info: 'border-accent bg-accent-soft',
}

/** 왼쪽 4px 줄이 있는 알림 띠(마감 안내·예약 종류 모름·다른 PC 알림) */
export function Banner({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <p className={`rounded-control border-l-4 px-4 py-3 text-small text-ink-2 ${BANNER[tone]}`}>{children}</p>
}

/** 빨강 바탕 문제 상자(role=alert). 앞 문장은 부르는 쪽이 빨강 진한 글자로 */
export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-control bg-negative-soft px-4 py-3 text-small text-ink-2">
      {children}
    </p>
  )
}

/** 날짜 줄 [저장] 앞 상태 글(AC-1106.1). idle이면 그리지 않는다(design.md 2절 기본값 1) */
export function ShareStatusText({ status, savedAt }: { status: ShareStatus; savedAt: string | null }) {
  if (status === 'failed') {
    return (
      <span role="status" className="text-small font-semibold text-negative">
        서버에 저장 못 함
      </span>
    )
  }
  if (status === 'saving') {
    return (
      <span role="status" className="text-small text-muted">
        저장 중…
      </span>
    )
  }
  if (status === 'saved' && savedAt !== null) {
    return (
      <span role="status" className="text-small text-muted tabular-nums">
        {`고친 칸 저장됨 · ${savedAt}`}
      </span>
    )
  }
  return null
}

/** 고친 칸을 서버에 저장하지 못했을 때 자물쇠 줄 바로 아래 상자(AC-1106.4) */
export function ShareFailed() {
  return (
    <Problem>
      <b className="font-semibold text-negative">고친 칸을 서버에 저장하지 못했어요.</b> 이 PC에는 저장돼 있어요. 인터넷 연결을 확인하고 [저장]을 눌러 주세요.
    </Problem>
  )
}

/** 다른 PC에서 고친 칸을 함께 불러왔다는 알림 줄(AC-1106.5) */
export function ShareOthers({ count }: { count: number }) {
  return (
    <Banner tone="info">
      <b className="font-semibold text-ink">{`다른 PC에서 고친 칸 ${count}개를 함께 불러왔어요.`}</b> 노란 칸이 고친 칸이에요. 여기서 고쳐도 다른 PC에 그대로 보여요.
    </Banner>
  )
}
