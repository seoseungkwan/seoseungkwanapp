import type { RxPick } from '@/types/statsBoard'
import { ds } from '@/components/ui/classes'
import type { BoardRxGroup } from './collect'
import { josa } from './periods'

// 처방 띠(spec stats-board AC-10005.2, 시안 index.html .rxban · notes.md 결정 5 · '알림').
// 처방별 한눈에 표 줄을 누르면 처방으로 나눌 수 있는 모든 카드가 그 처방으로 바뀌고 이 띠가 탭 위 4칸 아래에 뜬다.
// 고른 처방 상태는 StatsBoard가 가진다. 이 파일은 띠 모양과 글 · 표 줄 열쇠(TASK-15: `group:<열쇠>` · `code:<코드>`) 읽기만 한다

const ALL_NAME = '처방 전체'

/** 표 줄 열쇠 → 처방 고르기. 모양이 아니면 null */
export function rxPickOfRow(rowKey: string): RxPick | null {
  const at = rowKey.indexOf(':')
  if (at < 0) return null
  const kind = rowKey.slice(0, at)
  const value = rowKey.slice(at + 1)
  if (value === '') return null
  if (kind === 'group') return { kind: 'group', key: value }
  if (kind === 'code') return { kind: 'code', code: value }
  return null
}

/** 처방 이름: 묶음이면 묶음 이름(모르는 열쇠면 열쇠), 코드면 코드 */
export function rxName(pick: RxPick, groups: readonly BoardRxGroup[]): string {
  if (pick.kind === 'all') return ALL_NAME
  if (pick.kind === 'code') return pick.code
  return groups.find((group) => group.key === pick.key)?.name ?? pick.key
}

export function sameRx(a: RxPick, b: RxPick): boolean {
  if (a.kind === 'group' && b.kind === 'group') return a.key === b.key
  if (a.kind === 'code' && b.kind === 'code') return a.code === b.code
  return a.kind === 'all' && b.kind === 'all'
}

/** 처방을 고른 뒤 잠깐 뜨는 알림 글 */
export function rxNotice(name: string): string {
  return `처방 ${name}${josa(name, '으로')} 봐요 · 처방으로 나눌 수 있는 카드가 모두 바뀌었어요`
}

export function RxBanner({ name, onClear }: { name: string; onClear: () => void }) {
  return (
    <div role="status" className="mt-4 flex items-center gap-2.5 rounded-st-sm bg-accent-soft px-4 py-2.5 text-small text-accent-strong">
      <span>
        처방 <b className="font-semibold">{name}</b>
        {josa(name, '으로')} 보는 중이에요 · 처방으로 나눌 수 있는 카드만 바뀌어요
      </span>
      <button type="button" className={`ml-auto ${ds.textButton}`} onClick={onClear}>
        처방 전체로
      </button>
    </div>
  )
}
