import type { Journey } from '@/lib/consulting/journey'
import { Panel, SubTitle } from '../parts/cards'
import { GoLink } from '../parts/GoLink'

// 확인해 볼 것 · 알아 둘 것(AC-13212.6). 치료나 재방문을 늘리라고 권하지 않는다 — 물어보고 확인할 일만 적고, 과제로 넘길 수 있게 한다

const TITLE_MAX = 80 // consulting_tasks.title

export function CheckCard({ clinicId, checks, caveats }: { clinicId: string; checks: Journey['checks']; caveats: Journey['caveats'] }) {
  return (
    <Panel title="확인해 볼 것" desc="숫자로 알 수 있는 데까지만 적었어요">
      <ul className="list-none">
        {checks.map((text) => (
          <li key={text} className="flex items-center gap-4 border-b border-st-line py-3 last:border-b-0">
            <span className="min-w-0 flex-1 text-body text-st-ink">{text}</span>
            <GoLink href="/consulting/work" clinicId={clinicId} look="button" hand={{ draft: { clinicId, title: text.slice(0, TITLE_MAX), detail: text.length > TITLE_MAX ? text : null } }}>
              과제로 적기
            </GoLink>
          </li>
        ))}
      </ul>
      <div className="mt-4 border-t border-st-line pt-4">
        <SubTitle>이 숫자를 읽을 때</SubTitle>
        <ul className="list-none mt-2 grid list-disc gap-1 pl-5 text-small text-st-ink-2">
          {caveats.map((text) => (
            <li key={text}>{text}.</li>
          ))}
        </ul>
      </div>
    </Panel>
  )
}
