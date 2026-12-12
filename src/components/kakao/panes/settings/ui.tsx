import { useId, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { TALK_HELPER } from '@/lib/bridge/versions'
import type { SaveState } from './useSettingsSave'

// 문구 · 설정 판이 같이 쓰는 모양(시안 .panel · .inrow · .fld-k · .inp · .hint). 토큰 · ds만 쓴다

/** 한 줄에 늘어놓는 칸들(시안 .inrow) */
export const LINE = 'flex flex-wrap items-center gap-x-3 gap-y-2'
/** 칸 이름(시안 .fld-k) */
export const KEY = 'text-small font-semibold text-ink'
/** 시안 .hint */
export const HINT = 'text-caption text-muted'
/** 입력 칸(시안 .inp, 36px) */
export const INPUT = `${ds.input} h-9!`
/** 고르는 칸(입력 칸과 같은 높이 · 테두리) */
export const SELECT =
  'h-9 w-full min-w-0 cursor-pointer rounded-control border border-line-strong bg-surface px-2 text-body text-ink hover:border-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden'

/** 시험 카톡 · 채널 읽기는 이 판부터(AC-11323.5 · AC-11326.2). 판 숫자는 lib/bridge/versions의 TALK_HELPER와 같다 */
export const TALK_HELPER_NOTE = `도우미 ${TALK_HELPER} 이상이면 쓸 수 있어요`
/** 아직 이은 문구가 없을 때(시안 ?s=ka0 셋째 줄) */
export const NO_WORD_NOTE = '카카오 심사를 통과한 글을 문구 탭에서 골라요'

/** 설정 칸 하나(시안 .panel) */
export function Card({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={`${ds.panel} grid gap-3 p-5`}>
      <h2 id={id} className={ds.panelTitle}>
        {title}
      </h2>
      {children}
    </section>
  )
}

/** 체크 상자 + 글. onChange가 없으면 막힌 칸이다(바꿀 길이 없음) */
export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange?: (on: boolean) => void }) {
  return (
    <label className={`inline-flex items-center gap-2 text-small text-ink ${onChange ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
      <span className={ds.checkboxWrap}>
        <input
          type="checkbox"
          className={ds.checkbox}
          checked={checked}
          disabled={onChange === undefined}
          readOnly={onChange === undefined}
          onChange={onChange && ((event) => onChange(event.target.checked))}
        />
        <Icon name="check" className={ds.checkboxMark} />
      </span>
      {label}
    </label>
  )
}

/** 저장한 뒤 한 줄: 저장했어요 · 오류 카드 */
export function SaveNote({ state }: { state: SaveState }) {
  if (state === 'failed') return <ErrorCard code="E-KAKAO-SAVE" />
  return state === 'done' ? (
    <p role="status" className="text-small font-medium text-positive">
      저장했어요
    </p>
  ) : null
}

/** 저장하지 않은 까닭 */
export function Why({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className={ds.fieldError}>
      {children}
    </p>
  )
}
