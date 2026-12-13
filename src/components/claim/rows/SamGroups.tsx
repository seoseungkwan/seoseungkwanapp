import { ds } from '@/components/ui/classes'
import type { SamGroup } from '@/types/sam'
import { GRADE_LABEL, gradeChip } from './grade'

// SAM점검 까닭 묶음 목록(specs/sam-check AC-13005.3). 줄은 props로만 받는다

/** [확인함] 표시의 열쇠: 묶음 × 명세서 */
export const doneKey = (group: string, claim: string) => `${group}|${claim}`
export const leftOf = (group: SamGroup, done: ReadonlySet<string>) => group.hits.filter((hit) => !done.has(doneKey(group.id, hit.claim))).length

function leftText(group: SamGroup, done: ReadonlySet<string>) {
  const left = leftOf(group, done)
  const all = group.hits.length
  if (left === all) return `${all}건`
  return left > 0 ? `${left}건 남음 · 모두 ${all}건` : `${all}건 모두 확인함`
}

type Props = { groups: readonly SamGroup[]; picked: string; done: ReadonlySet<string>; onPick(id: string): void }

export function SamGroups({ groups, picked, done, onPick }: Props) {
  return (
    <section aria-label="걸린 까닭" className={ds.panel}>
      <div className={ds.panelHead}>
        <h2 className={ds.panelTitle}>걸린 까닭</h2>
        <span className={ds.count}>{groups.length}가지</span>
      </div>
      <ul className="list-none mt-3 flex flex-col">
        {groups.map((group) => {
          const on = group.id === picked
          return (
            <li key={group.id} className="border-t border-line">
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onPick(group.id)}
                className={`flex w-full cursor-pointer flex-col gap-1 px-5 py-3 text-left transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${on ? 'bg-accent-soft' : 'hover:bg-canvas'}`}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className={gradeChip(group.grade)}>{GRADE_LABEL[group.grade]}</span>
                  <span className="text-small text-ink-2 tabular-nums">{group.amt > 0 ? `${group.amt.toLocaleString('ko-KR')}원` : '금액 없음'}</span>
                </span>
                <span className={`text-body text-ink ${on ? 'font-semibold' : 'font-medium'}`}>{group.title}</span>
                <span className="text-small text-muted tabular-nums">{leftText(group, done)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
