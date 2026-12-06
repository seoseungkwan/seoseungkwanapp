'use client'

import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { skipTag } from './doctorSkip'

// 원장님 체크 줄(spec stats-board REQ-10044 · AC-10044.1 · AC-10044.2, design.md §28, 시안 docs/mockups/board-doctor-check .dcbar · .dcnote).
// 통계 탭 관점 탭 줄 바로 아래(모든 탭 · 보고 탭)에 그린다: 이름표 '원장님' + 이름마다 진짜 체크 상자와 이름(이름 목록 차례).
// 체크가 하나만 남으면 그 상자는 막힌다. 뺀 이름이 있으면 마지막 이름 뒤에 꼬리표, 줄 아래 작은 글과 오른쪽 '이 브라우저에 기억해요'.
// 이름이 하나 이하면 아무것도 그리지 않는다. 상태(저장소)는 useDocSkip이 쥐고 여기는 그리기만 한다

const NOTE = '체크를 푼 원장님은 원장님별 표·그래프에서 빠져요. 병원 전체 숫자는 그대로예요.'
const MEMORY = '이 브라우저에 기억해요'
const LOCKED = '한 분은 남아야 해요'

// 줄(시안 .dcbar): 흰 카드 · 14px 모서리 · 카드 그림자, 줄이 넘치면 다음 줄로
const ROW = 'mt-4 flex flex-wrap items-center gap-x-0.5 gap-y-1 rounded-st bg-surface px-4 py-1.5 shadow-st-card'
const LABEL = 'mr-3 text-small font-semibold text-st-ink'
// 이름 칸(시안 .dck): 32px · 올림 바탕, 막히면(마지막 하나) 바꿀 수 없다는 커서
const CHECK =
  'inline-flex h-8 cursor-pointer items-center gap-2 whitespace-nowrap rounded-st-sm pr-3 pl-2 text-small font-medium select-none transition hover:bg-st-canvas has-disabled:cursor-not-allowed has-disabled:hover:bg-transparent'
// 꼬리표(시안 .dctag): 마지막 이름 바로 뒤 옅은 파랑 알약
const TAG = 'ml-3 inline-flex h-6 items-center whitespace-nowrap rounded-full bg-accent-soft px-3 text-caption font-semibold text-accent-strong'
// 작은 글(시안 .dcnote): 줄 아래, '이 브라우저에 기억해요'는 그 줄 오른쪽 끝
const NOTE_LINE = 'mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 text-caption text-st-muted'

type Props = { names: readonly string[]; skip: readonly string[]; onToggle: (name: string) => void }

export function DoctorCheckRow({ names, skip, onToggle }: Props) {
  if (names.length < 2) return null
  const off = names.filter((name) => skip.includes(name))
  const shown = names.length - off.length
  const tag = skipTag(off)
  return (
    <>
      <div role="group" aria-label="원장님 체크" className={ROW}>
        <span className={LABEL}>원장님</span>
        {names.map((name) => {
          const on = !off.includes(name)
          const lock = on && shown <= 1
          return (
            <label key={name} title={lock ? LOCKED : undefined} className={`${CHECK} ${on ? 'text-st-ink' : 'text-st-muted'}`}>
              <span className={ds.checkboxWrap}>
                <input type="checkbox" checked={on} disabled={lock} onChange={() => onToggle(name)} className={ds.checkbox} />
                <Icon name="check" className={ds.checkboxMark} />
              </span>
              <span>{name}</span>
            </label>
          )
        })}
        {tag === null ? null : <span className={TAG}>{tag}</span>}
      </div>
      <p className={NOTE_LINE}>
        <span>{NOTE}</span>
        <span className="ml-auto">{MEMORY}</span>
      </p>
    </>
  )
}
