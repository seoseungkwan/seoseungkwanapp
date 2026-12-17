'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { RuleGroup } from './resultFilter'

// 안 보는 규칙 띠(specs/claim-easy AC-15302.2, 시안 1 '.hid'): 이번 결과에 걸렸는데 감춘 규칙만 보인다. 끈 것을 잊고 '경고가 없다'고 읽지 않게 늘 펴 둔다

const FIRST = 6
const link = `cursor-pointer rounded-control font-medium text-accent underline-offset-3 hover:underline ${ds.focusRing}`

export function HiddenRules({ groups, onShow }: { groups: readonly RuleGroup[]; onShow(ruleIds: readonly string[]): void }) {
  const [all, setAll] = useState(false)
  if (!groups.length) return null
  const shown = all ? groups : groups.slice(0, FIRST)
  return (
    <section aria-label="안 보는 규칙" className="flex flex-wrap items-center gap-2 rounded-control bg-canvas px-3 py-2 text-small text-ink-2">
      <b className="font-semibold text-ink">안 보는 규칙 {groups.length}개</b>
      <ul className="contents">
        {shown.map(({ ruleId, title, visitKeys }) => (
          <li key={ruleId} className="rounded-control border border-line bg-surface px-2 py-1">
            {title} <span className="text-muted">{visitKeys.length}건</span>{' '}
            <button type="button" className={link} aria-label={`${title} 다시 보기`} onClick={() => onShow([ruleId])}>
              다시 보기
            </button>
          </li>
        ))}
      </ul>
      {shown.length < groups.length && (
        <button type="button" className={link} onClick={() => setAll(true)}>
          외 {groups.length - shown.length}개
        </button>
      )}
      <button type="button" className={`${link} ml-auto`} onClick={() => onShow(groups.map(({ ruleId }) => ruleId))}>
        모두 다시 보기
      </button>
    </section>
  )
}
