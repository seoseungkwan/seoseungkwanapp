'use client'

import type { ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import type { ClinicInput } from '@/types/consulting'
import { useConsulting } from '../provider'
import { Panel } from './cards'

// 읽는 중 · 못 읽음 · SQL 전 · 의원 없음을 서로 다른 글로(spec consulting AC-13209.2). 읽는 중에 '없음'이라 하지 않고,
// 일부 의원만 못 읽었으면 위에 한 줄로 말하고 나머지는 그대로 보인다

export const Loading = ({ text = '불러오는 중이에요' }: { text?: string }) => (
  <p aria-busy="true" className="py-2 text-body text-muted">
    {text}
  </p>
)

export function Retry({ onRetry, children }: { onRetry: () => void; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3">
      {children ?? <ErrorCard code="E-CONSULT-READ" />}
      <button type="button" onClick={onRetry} className={ds.button.secondary}>
        다시 불러오기
      </button>
    </div>
  )
}

/** 첫 숫자가 올 때까지 막고, 온 뒤에는 children + 못 읽은 것 안내 */
export function LoadState({ children }: { children: ReactNode }) {
  const { status, clinics, failed, monthsFailed, notesFailed, reading, retry } = useConsulting()
  if (status === 'loading') return <Loading text="의원 숫자를 불러오는 중이에요" />
  if (status === 'missing')
    return (
      <Panel title="컨설팅 저장 자리가 아직 준비되지 않았어요">
        <p className="text-body text-st-ink-2">서버에 컨설팅용 표와 읽기 함수를 넣으면 바로 열려요. 숫자가 없어진 것은 아니에요.</p>
      </Panel>
    )
  if (status === 'failed') return <Retry onRetry={retry} />
  if (clinics.length === 0)
    return (
      <Panel title="승인된 의원이 없어요">
        <p className="text-body text-st-ink-2">관리자 탭에서 가입 신청을 승인하면 여기에 나와요.</p>
      </Panel>
    )
  const names = (ids: readonly string[]) => clinics.filter((c) => ids.includes(c.id)).map((c) => c.name).join(' · ')
  const lines = [
    failed.length > 0 ? `${names(failed)} 숫자를 읽지 못했어요. 나머지 의원만 보여요.` : null,
    monthsFailed.length > 0 ? `${names(monthsFailed)} 달마다 저장한 통계를 읽지 못해 원장님별 · 치료별 신호가 빠져 있어요.` : null,
    notesFailed ? '적어 둔 기록(방문 · 과제 · 비용)을 읽지 못했어요. 지금 보이는 목록은 비어 있는 것이 아니라 못 읽은 것이에요.' : null,
  ].filter((line) => line !== null)
  return (
    <>
      {lines.length > 0 ? (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-st bg-warning-soft px-6 py-3 text-small text-st-ink">
          <div className="min-w-0 flex-1">
            {lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          <button type="button" onClick={retry} className={ds.button.secondarySmall}>
            다시 불러오기
          </button>
        </div>
      ) : null}
      {reading.months && monthsFailed.length === 0 ? (
        <p aria-busy="true" className="text-small text-st-muted">
          달마다 저장한 통계를 이어서 읽는 중이에요. 다 읽으면 원장님별 · 치료별 신호가 더 나올 수 있어요
        </p>
      ) : null}
      {children}
    </>
  )
}

/** 고른 의원의 자료가 있을 때만 그린다 */
export function ClinicGate({ children }: { children: (input: ClinicInput) => ReactNode }) {
  const { picked, inputs, status, reading, retry } = useConsulting()
  if (status !== 'ready') return <LoadState>{null}</LoadState>
  if (picked === null) return <LoadState>{null}</LoadState>
  const input = inputs[picked.id]
  if (input !== undefined) return <>{children(input)}</>
  if (reading.numbers) return <Loading />
  return (
    <Panel title={`${picked.name} 숫자를 읽지 못했어요`}>
      <Retry onRetry={retry} />
    </Panel>
  )
}
