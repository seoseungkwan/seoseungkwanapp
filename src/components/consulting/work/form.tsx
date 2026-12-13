'use client'

import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { expectedOpen } from '@/lib/consulting/period'
import type { ClinicInput } from '@/types/consulting'
import { SelectField } from '../parts/fields'
import { useConsulting } from '../provider'

// 방문 · 과제 · 비용 창이 함께 쓰는 조각: 아래 단추 줄(오류는 늘 보이는 여기에)과 빈 칸 · 날짜 살피기

export const FIRST_DAY = '2020-01-01'
export const LAST_DAY = '2100-12-31'
/** 저장할 수 있는 날인가. 없는 날(null)은 괜찮다 */
export const dayProblem = (day: string | null): string | null => (day !== null && (day < FIRST_DAY || day > LAST_DAY) ? '2020년 뒤의 날로 적어 주세요' : null)
/** 빈 글은 '없음' */
export const blank = (text: string | null): string | null => text?.trim() || null

/** 그 의원이 쉬는 날이면 알린다(병원 정보에 시간표를 저장한 의원만) */
export function closedNote(day: string | null, input: ClinicInput | undefined): string | undefined {
  if (!day || dayProblem(day) !== null || !input?.facts?.hoursSaved) return undefined
  return expectedOpen(day, input.facts) ? undefined : '이 의원이 쉬는 날이에요'
}

/** 어느 의원의 기록인가. 한 번 저장하면 다른 의원으로 옮기지 못한다(DB가 막는다) → 그때부터는 이름만 */
export function ClinicField({ value, onChange, fixed, error }: { value: string; onChange: (clinicId: string) => void; fixed: boolean; error: string | null }) {
  const { clinics } = useConsulting()
  if (!fixed) return <SelectField label="의원" value={value} onChange={onChange} options={[...(value === '' ? [{ id: '', name: '고르기' }] : []), ...clinics]} error={error} />
  return (
    <div className={ds.field}>
      <p className={ds.label}>의원</p>
      <p className="text-body font-semibold text-ink">{clinics.find((c) => c.id === value)?.name ?? '목록에 없는 의원'}</p>
    </div>
  )
}

/** 창 아래 줄: 왼쪽 지우기, 오른쪽 취소 · 저장. 오류는 줄 위에 */
export function FormFooter({ busy, error, hint, onClose, onSave, remove }: { busy: boolean; error?: ReactNode; hint?: string | null; onClose: () => void; onSave: () => void; remove?: { name: string; run: () => void } }) {
  return (
    <>
      {error ? <div className="w-full">{error}</div> : null}
      {remove ? (
        <button type="button" disabled={busy} onClick={remove.run} className={`${ds.button.danger} mr-auto`}>
          {remove.name}
        </button>
      ) : null}
      {hint ? (
        <p role="alert" className={ds.fieldError}>
          {hint}
        </p>
      ) : null}
      <button type="button" disabled={busy} onClick={onClose} className={ds.button.secondary}>
        취소
      </button>
      <button type="button" aria-busy={busy || undefined} onClick={onSave} className={ds.button.primary}>
        저장
      </button>
    </>
  )
}
export const CHECK_FIELDS = '고칠 칸이 있어요. 빨간 글을 봐 주세요'
