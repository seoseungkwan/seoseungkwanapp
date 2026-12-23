'use client'

import { useState, type CSSProperties } from 'react'

// 메모 확인 진행 고리(시안 B .ring, ui-mockb AC-17207.4): 53px 강조 고리 안에 '완료 수/전체'(13px 600, 안 동그라미 43px).
// 수가 길면(다섯 글자 넘음, 712/1484) 한 줄로는 고리 밖으로 나와 옆 글과 겹치므로 위아래 두 줄 12px로 나눈다(memo-write-own AC-19204.1).
// 화면은 data-ring과 숫자 변수 --from(앞 값) · --to(지금 값, 0~1)만 주고, 채우는 움직임 · 모양은 globals.css가 돌린다(타이머 없음).
// 값이 바뀌면 새로 그려(key) 앞 값에서 새 값으로 다시 채운다. 수는 목록 머리 나눔 단추에도 있어 읽는 프로그램에는 숨긴다
const ROUND = { borderRadius: '50%' } as const
/** 안 동그라미 43px에 13px로 한 줄에 들어가는 글자 수 */
const ONE_LINE = 5

export function ProgressRing({ done, all }: { done: number; all: number }) {
  const to = all > 0 ? done / all : 0
  const [step, setStep] = useState({ from: 0, to })
  // 값이 바뀐 그 그림에서 앞 값을 적어 둔다(React가 바로 다시 그린다)
  if (step.to !== to) setStep({ from: step.to, to })
  return (
    <div key={to} data-ring="" aria-hidden="true" style={{ '--from': String(step.from), '--to': String(to) } as CSSProperties} className="grid size-13.25 shrink-0 place-items-center self-center">
      {`${done}/${all}`.length <= ONE_LINE ? (
        <b style={ROUND} className="grid size-10.75 place-items-center bg-surface text-small font-semibold text-ink tabular-nums">
          {done}/{all}
        </b>
      ) : (
        <b style={ROUND} className="flex size-10.75 flex-col items-center justify-center gap-0.5 bg-surface text-caption leading-none font-semibold text-ink tabular-nums">
          <span>{done}</span>
          <span className="border-t border-line-strong pt-0.5">{all}</span>
        </b>
      )}
    </div>
  )
}
