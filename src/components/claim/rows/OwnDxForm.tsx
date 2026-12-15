'use client'

import { useId, useState, type FormEvent } from 'react'
import { ds } from '@/components/ui/classes'
import { cleanDx, OWN_GRADE_LABEL, OWN_GRADES, readOwnRule, type OwnRule } from '@/lib/precheck/ownDx'
import type { OwnGrade } from '@/types/sam'

// 처방별 필요 상병 적는 칸(specs/claim-own-dx REQ-15201 · REQ-15204): 처방 코드 · 상병 코드 · 없을 때 보일 자리. 받은 값과 콜백만 쓴다(저장은 부르는 쪽이 한다).
// 이 진료의 지금 상병은 눌러 더하는 단추로만 보인다(상병 코드뿐이고 이름 · 번호는 받지 않는다)

/** 처음 값. was = 고치는 규칙의 처방 코드(코드를 바꿔 저장하면 옛 규칙을 바꾼다) */
export type OwnDxStart = { code: string; dx: readonly string[]; grade: OwnGrade; was?: string }
/** 저장: 잘 되면 null, 아니면 보일 글 */
export type OwnDxSave = (rule: OwnRule, was?: string) => Promise<string | null>

const splitDx = (text: string) => text.split(/[\s,·]+/).map(cleanDx).filter(Boolean)

export function OwnDxForm({ start, picks = [], saveLabel = '저장', onSave, onCancel }: { start: OwnDxStart; picks?: readonly string[]; saveLabel?: string; onSave: OwnDxSave; onCancel: () => void }) {
  const [code, setCode] = useState(start.code)
  const [dx, setDx] = useState(start.dx.join(', '))
  const [grade, setGrade] = useState<OwnGrade>(start.grade)
  const [wrong, setWrong] = useState<'code' | 'dx' | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const id = useId()
  const have = new Set(splitDx(dx))
  const more = [...new Set(picks.map(cleanDx))].filter((item) => item && !have.has(item))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    const rule = readOwnRule(code, dx, grade)
    setWrong(typeof rule === 'string' ? rule : null)
    setFailed(null)
    if (typeof rule === 'string') return
    setSaving(true)
    const error = await onSave(rule, start.was)
    setSaving(false)
    setFailed(error)
  }

  return (
    <form aria-label="처방별 필요 상병" onSubmit={(event) => void submit(event)} className="flex flex-col gap-3 rounded-control border border-line bg-canvas px-3 py-3">
      <label className={ds.field}>
        <span className={ds.label}>처방 코드</span>
        <input type="text" className={ds.input} value={code} placeholder="보험코드나 비트 처방 코드" autoComplete="off" aria-invalid={wrong === 'code'} onChange={(event) => setCode(event.target.value)} />
        {wrong === 'code' && <span className={ds.fieldError}>처방 코드를 확인해 주세요.</span>}
      </label>
      <div className={ds.field}>
        <label htmlFor={`${id}-dx`} className={ds.label}>
          필요한 상병
          <span className={ds.labelHint}>여러 개면 쉼표로 나눠요</span>
        </label>
        <input id={`${id}-dx`} type="text" className={ds.input} value={dx} placeholder="M17, M75.1" autoComplete="off" aria-invalid={wrong === 'dx'} onChange={(event) => setDx(event.target.value)} />
        {wrong === 'dx' && <span className={ds.fieldError}>상병 코드를 확인해 주세요. 예: M17, M75.1</span>}
        {more.length > 0 && (
          <div role="group" aria-label="이 진료의 상병 더하기" className="flex flex-wrap items-center gap-2">
            <span className={ds.help}>이 진료의 상병:</span>
            {more.map((item) => (
              <button key={item} type="button" className={ds.button.secondarySmall} onClick={() => setDx((now) => (now.trim() ? `${now.trim().replace(/,$/, '')}, ${item}` : item))}>
                + {item}
              </button>
            ))}
          </div>
        )}
        <p className={ds.help}>적은 상병 가운데 하나만 있으면 이 처방은 통과해요. 앞자리만 적어도 돼요(M17이면 M170 · M171도 맞아요). 환자에게 실제로 있는 상병일 때만 넣으세요.</p>
      </div>
      <label className={ds.field}>
        <span className={ds.label}>상병이 없을 때</span>
        <select className={ds.input} value={grade} onChange={(event) => setGrade(event.target.value as OwnGrade)}>
          {OWN_GRADES.map((item) => (
            <option key={item} value={item}>
              {OWN_GRADE_LABEL[item]}
            </option>
          ))}
        </select>
        {grade === '추천' && <span className={ds.help}>경고 대신 &apos;추천 상병 확인&apos; 칸에 &apos;상병 없음&apos;으로 보여요.</span>}
      </label>
      {failed && (
        <p role="alert" className={ds.fieldError}>
          {failed}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={ds.button.primarySmall} disabled={saving} aria-busy={saving || undefined}>
          {saving ? '저장하는 중…' : saveLabel}
        </button>
        <button type="button" className={ds.button.secondarySmall} disabled={saving} onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  )
}
