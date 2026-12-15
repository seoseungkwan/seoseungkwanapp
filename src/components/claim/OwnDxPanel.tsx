'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { OWN_GRADE_LABEL, ownRules, type OwnRule } from '@/lib/precheck/ownDx'
import type { SamPair } from '@/types/sam'
import { OwnDxForm, type OwnDxSave, type OwnDxStart } from './rows/OwnDxForm'

// 처방별 필요 상병(specs/claim-own-dx REQ-15203): 병원이 처방마다 정한 상병 목록 · 더하기 · 고치기 · 지우기. 날짜 칸과 점검 결과 칸 위에 접어 둔다.
// 목록은 SAM점검 병원 짝(sam_check_settings.pairs)의 need 짝이다. 처방 코드 · 상병 코드 · 등급뿐이고 환자 정보는 없다. 읽기 · 저장은 ClaimScreen이 한다

const EMPTY: OwnDxStart = { code: '', dx: [], grade: '확인필요' }
const cell = 'border-b border-line px-3 py-2 align-top first:pl-5 last:pr-5 max-md:first:pl-4 max-md:last:pr-4'

export type OwnDxPanelProps = {
  /** 병원 짝. 아직 못 읽었으면 null */
  pairs: readonly SamPair[] | null
  /** 읽지 못했다 */
  failed: boolean
  /** 저장하면 다시 점검한다(점검 결과가 있다) */
  rechecks: boolean
  onPut: OwnDxSave
  onDrop: (code: string) => Promise<string | null>
  onRetry: () => void
}

export function OwnDxPanel({ pairs, failed, rechecks, onPut, onDrop, onRetry }: OwnDxPanelProps) {
  const [open, setOpen] = useState(false)
  /** 적는 칸: 새 규칙(EMPTY)이나 고치는 규칙. 누를 때마다 n이 바뀌어 칸을 새로 채운다 */
  const [form, setForm] = useState<{ start: OwnDxStart; n: number } | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [dropError, setDropError] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)
  const rules = pairs ? ownRules(pairs) : []
  const saveLabel = rechecks ? '저장하고 다시 점검' : '저장'

  const edit = (start: OwnDxStart) => {
    setForm((now) => ({ start, n: (now?.n ?? 0) + 1 }))
    setAsking(null)
    setDropError(null)
  }
  const drop = async (rule: OwnRule) => {
    if (dropping) return
    setDropping(true)
    const error = await onDrop(rule.code)
    setDropping(false)
    setDropError(error)
    if (error === null) setAsking(null)
  }

  return (
    <section aria-label="처방별 필요 상병" className={ds.panel}>
      <div className={`${ds.panelHead} pb-4 max-md:pb-3`}>
        <h2 className={ds.panelTitle}>
          처방별 필요 상병 <span className="text-small font-normal text-muted">{pairs ? `${rules.length}개` : ''}</span>
        </h2>
        <button type="button" className={ds.textButton} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '접기' : '보기 · 고치기'}
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-3 border-t border-line pt-4 pb-5 max-md:pt-3 max-md:pb-4">
          <p className={`${ds.help} px-5 max-md:px-4`}>
            처방마다 있어야 할 상병을 정해 두면, 그 처방은 정한 상병 가운데 하나만 있어도 통과해요. 정하지 않은 처방은 지금 기준으로 봐요. SAM점검의 &apos;우리 의원 짝&apos;과 같은 목록이에요.
          </p>
          {failed && (
            <div className="flex flex-wrap items-center gap-2 px-5 max-md:px-4">
              <p role="alert" className="text-small text-negative">
                처방별 필요 상병을 읽지 못했어요. 잠시 뒤 다시 해 주세요.
              </p>
              <button type="button" className={ds.button.secondarySmall} onClick={onRetry}>
                다시 읽기
              </button>
            </div>
          )}
          {pairs && !form && (
            <div className="px-5 max-md:px-4">
              <button type="button" className={ds.button.secondarySmall} onClick={() => edit(EMPTY)}>
                처방 더하기
              </button>
            </div>
          )}
          {pairs && form && (
            <div className="px-5 max-md:px-4">
              <OwnDxForm
                key={form.n}
                start={form.start}
                saveLabel={saveLabel}
                onCancel={() => setForm(null)}
                onSave={async (rule, was) => {
                  const error = await onPut(rule, was)
                  if (error === null) setForm(null)
                  return error
                }}
              />
            </div>
          )}
          {pairs && (
            <div className={ds.table.wrap}>
              <table aria-label="처방별 필요 상병 목록" className={ds.table.table}>
                <thead>
                  <tr>
                    <th className={ds.table.th}>처방 코드</th>
                    <th className={ds.table.th}>필요한 상병</th>
                    <th className={ds.table.th}>없을 때</th>
                    <th className={ds.table.th}>
                      <span className="sr-only">고치기 · 지우기</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rules.length === 0 ? (
                    <tr>
                      <td colSpan={4} className={ds.table.emptyRow}>
                        아직 정한 처방이 없어요. 경고 줄의 [필요 상병 추가]나 [처방 더하기]로 정할 수 있어요.
                      </td>
                    </tr>
                  ) : (
                    rules.map((rule) => (
                      <tr key={rule.code} className={ds.table.row}>
                        <td className={`${cell} whitespace-nowrap text-ink`}>{rule.code}</td>
                        <td className={`${cell} w-full break-all text-ink`}>{rule.dx.join(' · ')}</td>
                        <td className={`${cell} whitespace-nowrap text-ink-2`}>{OWN_GRADE_LABEL[rule.grade]}</td>
                        <td className={`${cell} whitespace-nowrap`}>
                          {asking === rule.code ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-small text-ink-2">지울까요?</span>
                              <button type="button" className={ds.button.secondarySmall} disabled={dropping} aria-label={`${rule.code} 지우기 확인`} onClick={() => void drop(rule)}>
                                {dropping ? '지우는 중…' : '지우기'}
                              </button>
                              <button type="button" className={ds.button.secondarySmall} disabled={dropping} onClick={() => setAsking(null)}>
                                취소
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <button type="button" className={ds.button.secondarySmall} aria-label={`${rule.code} 고치기`} onClick={() => edit({ code: rule.code, dx: rule.dx, grade: rule.grade, was: rule.code })}>
                                고치기
                              </button>
                              <button
                                type="button"
                                className={ds.button.secondarySmall}
                                aria-label={`${rule.code} 지우기`}
                                onClick={() => {
                                  setAsking(rule.code)
                                  setDropError(null)
                                }}
                              >
                                지우기
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
          {dropError && (
            <p role="alert" className={`${ds.fieldError} px-5 max-md:px-4`}>
              {dropError}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
