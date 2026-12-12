import Link from 'next/link'
import type { ReactNode } from 'react'
import { SetupAlert } from '@/components/claim/setup/SetupAlert'
import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ds } from '@/components/ui/classes'
import type { HelperGate } from '@/types/erp'
import { INFO_LINE, InfoCard, WarnBand } from '../list/parts'

// 이 PC 도우미를 쓸 수 없을 때 안내(specs/erp-tab design.md 7절 관문 표, 시안 bit-no-helper). 글은 표 · 시안 그대로다

const SETUP_LINK = (
  <Link href="/claim/setup" className={`${ds.button.secondary} no-underline`}>
    <Icon name="monitor" className="shrink-0" />
    비트 PC 연결
  </Link>
)

function Finding({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 text-body text-ink-2">
      <ReadSpin />
      {children}
    </p>
  )
}

/** [다시 확인]이 이 안내 안에 있는 관문 */
export const gateHasRecheck = (gate: HelperGate): boolean => gate === 'error' || gate === 'blocked' || gate === 'busy'

/** code = 관문이 'error'일 때 인사(hello)의 오류 번호 */
export function GateCard({ gate, code, onRecheck }: { gate: Exclude<HelperGate, 'ready'>; code: string | null; onRecheck(): void }) {
  const recheck = (
    <button type="button" className={ds.button.secondary} onClick={onRecheck}>
      다시 확인
    </button>
  )
  switch (gate) {
    case 'old':
      return (
        <InfoCard icon="monitor" title="도우미를 업데이트하면 보여요" action={SETUP_LINK}>
          <p className={INFO_LINE}>새 도우미가 비트에서 ERP 마감 숫자를 세어 와요. 비트 PC 연결 화면에서 업데이트할 수 있어요.</p>
        </InfoCard>
      )
    case 'missing':
      return (
        <InfoCard icon="monitor" title="비트 PC 연결을 마치면 숫자를 세어 와요" action={SETUP_LINK}>
          <p className={INFO_LINE}>ERP 마감 목록은 도우미가 깔린 비트 PC에서 만들 수 있어요. 코드 설정은 어느 PC에서나 할 수 있어요.</p>
        </InfoCard>
      )
    case 'error':
      return <SetupAlert code={code ?? 'E-BRIDGE-REJECTED'} actions={recheck} />
    case 'wait':
      return <Finding>도우미를 찾는 중이에요.</Finding>
    case 'ask':
      return <Finding>크롬이 물으면 [허용]을 눌러 주세요.</Finding>
    case 'blocked':
      return (
        <WarnBand action={recheck}>
          <p>크롬이 이 PC 도우미와 잇는 것을 막고 있어요. 주소 칸 왼쪽 단추에서 허용으로 바꿔 주세요.</p>
        </WarnBand>
      )
    case 'busy':
      return (
        <WarnBand action={recheck}>
          <p>다른 창이 도우미를 쓰는 중이에요. 그 창을 닫고 [다시 확인]을 눌러 주세요.</p>
        </WarnBand>
      )
  }
}
