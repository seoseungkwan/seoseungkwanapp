'use client'

import type { ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { useViewing } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import type { CanCheck } from './CheckBar'
import { fullDay, monthText, NOTE } from './parts'
import type { Counted } from './useCounted'

// 비트 PC에서 세어 저장하는 보기의 틀([병마다 경과] · [신환 1년]이 함께 쓴다): 읽는 중 · 읽기 실패 · 언제 셌나와 [비트에서 세기] · 막힌 까닭

const SAY = 'py-8 text-body text-st-ink-2'

export type CountBarProps = {
  /** 지금 이 PC에서 비트를 읽을 수 있는가 */
  can: CanCheck
  /** 다른 불러오기가 도는 중 */
  busy: boolean
  onCount: () => void
}

type Props<S> = CountBarProps & {
  counted: Counted<S>
  /** 무엇을 센 숫자인지 한 줄 */
  about: (saved: S) => string
  /** 숫자를 어떻게 셌는지(저장된 것이 있을 때만) */
  how?: string
  /** 얼마나 걸리는지 */
  takes: string
  /** 더 새 달까지 셀 수 있을 때 달 이름 뒤에 붙는 말 */
  until: string
  children: (saved: S) => ReactNode
}

export function CountedPane<S extends { savedAt: string; hospitalId: string }>({ counted, can, busy, onCount, about, how, takes, until, children }: Props<S>) {
  const { state, saved, counting, step, problem, newer, retry } = counted
  const viewing = useViewing()
  if (state === 'reading')
    return (
      <p role="status" className={SAY}>
        읽는 중이에요
      </p>
    )
  if (state === 'failed')
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorCard code="E-STATS-READ-FAILED" />
        <button type="button" onClick={retry} className={ds.button.secondary}>
          다시 읽기
        </button>
      </div>
    )
  // 다른 의원을 보던 사이 보기가 끝나면 서버는 내 의원 줄을 준다. 보던 의원 이름 아래 다른 의원 숫자를 그리지 않는다(AC-21901.5)
  if (saved !== null && viewing !== null && saved.hospitalId !== viewing.hospitalId) return <p className={SAY}>보는 의원이 바뀌었어요. 화면을 새로 고쳐 주세요</p>
  const stuck = busy || counting || can !== 'yes'
  const label = counting ? `세는 중이에요${step === null ? '' : ` (${step.now}/${step.of})`}` : saved === null ? '비트에서 세기' : '다시 세기'
  return (
    <>
      <div className="rounded-st bg-surface px-6 py-5 shadow-st-card">
        {saved === null ? (
          <p className="text-body text-st-ink-2">아직 센 적이 없어요. 비트 PC에서 [비트에서 세기]를 누르면 보여요</p>
        ) : (
          <>
            <p className="text-body text-st-ink-2">
              <b className="font-semibold text-st-ink">{about(saved)}</b> {`${fullDay(todayInKorea(new Date(saved.savedAt)))}에 셌어요`}
            </p>
            {how !== undefined && <p className={`mt-1 ${NOTE}`}>{how}</p>}
          </>
        )}
        {can === 'no' ? (
          <p className={`mt-1 ${NOTE}`}>비트 PC에서 열면 셀 수 있어요</p>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" disabled={stuck && !counting} aria-busy={counting || undefined} onClick={stuck ? undefined : onCount} className={ds.button.primarySmall}>
              {label}
            </button>
            <span className={NOTE}>{can === 'wait' ? '병원 정보를 아직 읽지 못해 셀 수 없어요' : `${takes} 진료가 한가할 때 눌러 주세요`}</span>
            {newer !== null && <span className="text-small font-semibold text-st-ink">{`${monthText(newer)}${until} 셀 수 있어요`}</span>}
          </div>
        )}
        {problem !== null && (
          <div className="mt-3">
            <ErrorCard code={problem} />
          </div>
        )}
      </div>
      {saved !== null && children(saved)}
    </>
  )
}
