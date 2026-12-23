'use client'

import Link from 'next/link'
import { useEffect, useState, type ReactNode } from 'react'
import { TodoRow } from '@/components/dashboard/phone/Todo'
import { RISE, riseAt } from '@/components/dashboard/summary/rise'
import { useDesk } from '@/components/shell/role'
import { ds } from '@/components/ui/classes'
import { QBand } from '@/components/ui/QBand'
import { changeBandText, humanBandText } from '@/lib/notices/ruleView'
import { NOTICES_CHANGED, ruleAlerts } from '@/lib/storage/notices'
import { ruleChangeAlerts } from '@/lib/storage/ruleChanges'
import type { RuleAlert as RuleAlertRow } from '@/types/notices'
import type { RuleChangeAlert } from '@/types/ruleAuto'
import { ArrowIcon, WarnIcon } from './icons'

// 대시보드 맨 위 띠 둘(specs/rule-auto REQ-7816 · 기본값 9·10, 시안 docs/mockups/rule-auto ?v=dashboard .bands). LiveDashboard가 맨 위에 놓는다.
// 사람이 봐야 함 띠 = 사람이 봐야 함이 남고 내가 확인하지 않은 글(ruleAlerts) · 파랑 '점검 규칙이 바뀌었어요' = 내가 안 본, 되돌리지 않은 바뀐 판이 있는 글(ruleChangeAlerts).
// 사람이 봐야 함 띠는 Q 띠다(ui-glow AC-17112.4, 시안 docs/mockups/ui-glow/b ?p=1): 질문 '어떤 점검 규칙이 바뀌었나요?' · 칩 '직접 확인 필요'(경고 아이콘) · 본문 humanBandText 그대로 · [글 보기] 주소 그대로.
// 파랑 띠는 글 · 링크 그대로이고 모양만 토큰(어두운 색)이다. 사람이 봐야 함 먼저, 파랑 다음. 띠마다 따로: 읽는 중·0개·읽기 실패인 띠만 없고, 둘 다 없으면 아무것도 그리지 않는다.
// 그릴 때 한 번, notices:changed(글 화면에서 [확인했어요]·바뀐 내용을 봄·되돌리기 등)마다 둘 다 다시 읽는다. 늦게 온 앞 읽기의 답과 떠난 뒤의 답은 버린다.
// 데스크 계정(useDesk)에게는 그리지 않고 읽지도 않는다(화면 숨김일 뿐 — 자료는 RLS가 막는다). 글은 ruleView가 만든 글자이고 글자 노드로만 그린다
// 자리(ui-mockb AC-17204.1, design.md §5 5): 숫자가 있는 대시보드는 숫자 카드 아래('below', 위 21px · 540ms에 떠오름), 숫자가 없는 화면은 지금처럼 맨 위('top')다.
// 자리는 BitDashboard가 정하고 LiveDashboard가 그리는 함수로 넘긴다

const LIST_HREF = '/notices'

const noticeHref = (id: string) => `/notices?id=${encodeURIComponent(id)}`

/** 시안 I.spark 그대로(18px). 늘 꾸밈이다(aria-hidden), 색은 글자색 */
function SparkIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} width="18" height="18" viewBox="0 0 16 16" fill="currentColor">
      <path d="M8 1.5 9.3 6.7 14.5 8 9.3 9.3 8 14.5 6.7 9.3 1.5 8l5.2-1.3z" />
    </svg>
  )
}

// 띠 색: 파랑(accent). 시안 .dwarn.dchg — 노랑(사람이 봐야 함)은 Q 띠로 옮겼다(ui-glow AC-17112.4)
const TONES = {
  accent: { box: 'border-accent/20 bg-accent-soft', title: 'text-accent-strong' },
} as const

type BandProps = { tone: keyof typeof TONES; icon: ReactNode; title: string; body: string; link: string; href: string }

function Band({ tone, icon, title, body, link, href }: BandProps) {
  const t = TONES[tone]
  return (
    <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control border px-4 py-2 text-body text-ink-2 ${t.box}`}>
      {icon}
      <span className="min-w-0 flex-1">
        <b className={`font-semibold ${t.title}`}>{title}</b> · {body}
      </span>
      {/* 글자 단추 모양 + no-underline: 앱에는 a 밑줄을 지우는 바탕 규칙이 없다(밑줄은 올림 반응뿐) */}
      <Link href={href} prefetch={false} className={`${ds.textButton} no-underline`}>
        {link}
        <ArrowIcon />
      </Link>
    </div>
  )
}

/**
 * 띠 묶음 자리: 'top' = 대시보드 맨 위(아래 12px, 지금 그대로), 'below' = 숫자 카드 아래(위 21px, 시안 .q-band 540ms),
 * 'todo' = 폰 대시보드 '챙길 것'의 줄(specs/phone-app AC-19307.1, 띠 대신 한 줄씩 · 같은 주소)
 */
export type RulePlace = 'top' | 'below' | 'todo'

const total = (counts: readonly number[]) => counts.reduce((sum, n) => sum + n, 0)
// 고시 번호가 없는 글 하나는 '새 글'이다(띠 글 ruleView와 같다)
const nounOf = (alerts: readonly { noticeNo: string | null }[]) => (alerts.length > 1 ? `새 고시 ${alerts.length}개` : alerts[0]?.noticeNo ? '새 고시' : '새 글')

export function RuleAlert({ place = 'top' }: { place?: RulePlace }) {
  const desk = useDesk()
  // null = 읽는 중이거나 읽지 못함(그 띠를 그리지 않는다)
  const [human, setHuman] = useState<RuleAlertRow[] | null>(null)
  const [changes, setChanges] = useState<RuleChangeAlert[] | null>(null)

  useEffect(() => {
    if (desk) return
    let live = true
    let seq = 0
    const read = () => {
      const mine = ++seq
      const fresh = () => live && mine === seq
      void ruleAlerts().then((result) => {
        if (fresh()) setHuman(result === 'failed' ? null : result)
      })
      void ruleChangeAlerts().then((result) => {
        if (fresh()) setChanges(result === 'failed' ? null : result)
      })
    }
    read()
    window.addEventListener(NOTICES_CHANGED, read)
    return () => {
      live = false
      window.removeEventListener(NOTICES_CHANGED, read)
    }
  }, [desk])

  if (desk) return null
  const showHuman = human !== null && human.length > 0
  const showChange = changes !== null && changes.length > 0
  if (!showHuman && !showChange) return null
  const humanHref = showHuman && human.length === 1 ? noticeHref(human[0].id) : LIST_HREF
  if (place === 'todo') {
    return (
      <>
        {showHuman && (
          <TodoRow
            href={humanHref}
            prefetch={false}
            icon={<WarnIcon className="size-4 shrink-0" />}
            tone="warning"
            title="점검 규칙 직접 확인"
            desc={`${nounOf(human)}${nounOf(human).endsWith('글') ? '이' : '가'} 규칙 ${total(human.map((row) => row.ruleCount))}개를 바꿨어요`}
          />
        )}
        {showChange && (
          <TodoRow
            href={noticeHref(changes[0].id)}
            prefetch={false}
            icon={<SparkIcon className="shrink-0" />}
            title="점검 규칙이 바뀌었어요"
            desc={`${nounOf(changes)}로 규칙 ${total(changes.map((row) => row.changeCount))}개가 저절로 바뀌었어요`}
          />
        )}
      </>
    )
  }
  return (
    <div className={place === 'below' ? 'mt-5.25 grid gap-2' : 'mb-3 grid gap-2'} {...riseAt(place === 'below' ? RISE.qBand : undefined)}>
      {showHuman && (
        <QBand
          question="어떤 점검 규칙이 바뀌었나요?"
          role="status"
          chip={
            <span className={ds.chip.warning}>
              <WarnIcon className="size-3.5 shrink-0" />
              직접 확인 필요
            </span>
          }
          action={
            // 하나면 그 글, 둘 이상이면 목록(기본값 10). 글자 단추 모양 + Q 띠 링크 색(text-q-link) + no-underline
            <Link href={humanHref} prefetch={false} className={`${ds.textButton.replace('text-accent', 'text-q-link')} no-underline`}>
              글 보기
              <ArrowIcon />
            </Link>
          }
        >
          {humanBandText(human)}
        </QBand>
      )}
      {showChange && (
        <Band
          tone="accent"
          icon={<SparkIcon className="shrink-0 text-accent" />}
          title="점검 규칙이 바뀌었어요"
          body={changeBandText(changes)}
          link="바뀐 내용 보기"
          // 목록의 첫 글 = 가장 최근 글(기본값 9)
          href={noticeHref(changes[0].id)}
        />
      )}
    </div>
  )
}
