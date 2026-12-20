'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { oneText, wonShort } from '@/lib/consulting/metrics'
import type { BoardCtx } from '@/types/statsBoard'

// 정밀분석 칸들이 함께 쓰는 작은 부품

/** 그림(Viz)의 거르기 자리. 이 화면 그림은 거르지 않는다 */
export const PLAIN: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
export const MAN = 10_000
export const toMan = (won: number | null) => (won === null ? null : won / MAN)

const plus = (n: number, text: string) => (n > 0 && !/^0\D*$/.test(text) ? `+${text}` : text)
/** '+1,000만 원' · '−940만 원' · '0원' */
export const gapWon = (won: number) => plus(won, wonShort(won))
export const gapPeople = (n: number) => plus(n, `${oneText(n)}명`)

/** 만 원 아래도 다 적는 돈(1회 진료비 · 신환 1명당 진료비) */
export const fullWon = (won: number) => `${Math.trunc(won).toLocaleString('ko-KR')}원`

/** 카드 안 글 목록. 앱 초기화가 안쪽 여백을 0으로 하므로 점이 들어갈 자리를 준다 */
export const LIST = 'grid list-disc gap-1 pl-5'

/** 바로가기가 멈추는 자리(위에 붙은 앱 머리 묶음 117px(shell/headerSize) + 26px = 143px만큼 띄움) */
export const Anchor = ({ id, children }: { id: string; children: ReactNode }) => (
  <div id={id} className="min-w-0 scroll-mt-35.75">
    {children}
  </div>
)

export const Notes = ({ lines }: { lines: readonly (string | null | false)[] }) => {
  const shown = lines.filter((line): line is string => typeof line === 'string' && line !== '')
  if (shown.length === 0) return null
  return (
    <ul className="mt-3 grid list-none gap-0.5 text-caption text-st-muted">
      {shown.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  )
}

/** 날 수나 사람 수가 적어 참고로만 볼 값 */
export const OnlyHint = () => <span className={ds.chip.neutral}>참고만</span>

/** 무거운 자료를 처음 볼 때만 읽게 하는 스위치: ref를 단 자리가 화면에 들어오거나 show를 부르면 켜지고 다시 꺼지지 않는다 */
export function useSeen() {
  const [seen, setSeen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (seen || ref.current === null || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true)
    })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [seen])
  return { seen, show: () => setSeen(true), ref }
}

/** 아직 안 본 자리: 단추로도 열 수 있다 */
export function Later({ label, text, children }: { label: string; text: string; children: () => ReactNode }) {
  const { seen, show, ref } = useSeen()
  if (seen) return <>{children()}</>
  return (
    <div ref={ref}>
      <LaterButton label={label} text={text} onShow={show} />
    </div>
  )
}
export const LaterButton = ({ label, text, onShow }: { label: string; text: string; onShow: () => void }) => (
  <div className="flex flex-wrap items-center gap-3">
    <button type="button" onClick={onShow} className={ds.button.secondarySmall}>
      {label}
    </button>
    <p className="text-small text-st-muted">{text}</p>
  </div>
)
