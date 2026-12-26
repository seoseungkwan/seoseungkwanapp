'use client'

import { useMemo } from 'react'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import type { DeepDay } from '@/lib/revenue/deep/days'
import { talkOf } from '@/lib/revenue/deep/talk'
import { copyText } from '../uismerge/useUisMerge'
import { DeepCard, fullDay } from './parts'

// 원장님께 보고할 내용(spec stats-deep REQ-20909 · stats-deep-rx REQ-21108): 다른 칸과 같은 셈으로 만든 사실 문장. 합계만 있고 환자 이름은 없다

type Shared = { end: string; hospitalName: string; onToast: (text: string) => void }

export function TalkCard({ days, gaps, ...shared }: Shared & { days: readonly DeepDay[]; gaps: boolean }) {
  const { end } = shared
  const lines = useMemo(() => talkOf({ days, end, gaps, won: formatWon }), [days, end, gaps])
  return <TalkLines lines={lines} {...shared} />
}

/** 문장 목록 칸(처방 · 환자 보기도 함께 쓴다). none = 문장이 없을 때 글 */
export function TalkLines({ lines, none = '숫자가 더 모이면 보여요', end, hospitalName, onToast }: Shared & { lines: readonly string[]; none?: string }) {
  const copy = async () => {
    try {
      await copyText([`${hospitalName} · ${fullDay(end)}까지`, ...lines.map((line) => `· ${line}`)].join('\n'))
      onToast('글을 복사했어요')
    } catch {
      onToast('복사하지 못했어요. 다시 눌러 주세요')
    }
  }
  return (
    <DeepCard
      title="원장님께 보고할 내용"
      desc="아래 칸 숫자로 만든 글"
      action={
        lines.length > 0 && (
          <button type="button" onClick={copy} className={ds.button.compact}>
            글 복사
          </button>
        )
      }
    >
      {lines.length === 0 ? (
        <p className="text-body text-st-ink-2">{none}</p>
      ) : (
        <ul className="flex list-none flex-col gap-2.5">
          {lines.map((line) => (
            <li key={line} className="border-l-2 border-accent-rim pl-3 text-body break-keep text-st-ink">
              {line}
            </li>
          ))}
        </ul>
      )}
    </DeepCard>
  )
}
