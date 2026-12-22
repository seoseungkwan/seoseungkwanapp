'use client'

import { useState, type FormEvent } from 'react'
import { ds } from '@/components/ui/classes'
import { EXTRA_HELPER } from '@/lib/bridge/versions'
import { MAX_NOTE_NAME, noteCodeProblem } from '@/lib/precheck/extras'
import type { NoteCode, NoteSuggest } from '@/types/precheck'
import { NOTE_CODE_PROBLEM } from './useNoteCodes'

// 처방별 특정내역(specs/dx-input REQ-18501): 특정내역을 넣을 처방코드 목록 · 더하기 · 고치기 · 지우기. 메모 칸 도구 줄 아래에 접어 둔다.
// 코드와 이름뿐이고 환자 정보는 없다. 읽기 · 저장은 useNoteCodes가 한다. 환자마다의 글은 환자 상세의 '특정내역 메모' 칸에서 쓴다

const cell = 'border-b border-line px-3 py-2 align-top first:pl-5 last:pr-5'

export type NoteCodesPanelProps = {
  /** 정한 처방. 아직 못 읽었으면 null */
  codes: readonly NoteCode[] | null
  failed: boolean
  /** 비트에 특정내역이 있는데 목록에 없는 처방(AC-18501.4). 많은 차례다 */
  suggest: readonly NoteSuggest[]
  /** 도우미가 특정내역을 모르는 옛 판이다(AC-18504.2) */
  oldHelper: boolean
  /** 저장되면 null, 아니면 보일 글 */
  onPut(next: NoteCode, was?: string): Promise<string | null>
  onDrop(code: string): Promise<string | null>
  onRetry(): void
}

function CodeForm({ start, codes, onSave, onCancel }: { start: NoteCode | null; codes: readonly NoteCode[]; onSave(next: NoteCode): Promise<string | null>; onCancel(): void }) {
  const [code, setCode] = useState(start?.code ?? '')
  const [name, setName] = useState(start?.name ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    const next = { code: code.trim(), name: name.trim() }
    const problem = noteCodeProblem(codes, next, start?.code)
    setError(problem && NOTE_CODE_PROBLEM[problem])
    if (problem) return
    setSaving(true)
    const failed = await onSave(next)
    setSaving(false)
    setError(failed)
  }
  return (
    <form aria-label="특정내역을 넣을 처방" onSubmit={(event) => void submit(event)} className="flex flex-col gap-2 rounded-control border border-line bg-canvas px-3 py-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex w-40 flex-col gap-1 text-small text-ink-2">
          처방코드
          <input type="text" className={ds.input} autoComplete="off" autoFocus value={code} onChange={(event) => setCode(event.target.value)} />
        </label>
        <label className="flex w-72 max-w-full flex-col gap-1 text-small text-ink-2">
          <span>
            이름 <span aria-hidden="true">(안 적어도 돼요)</span>
          </span>
          <input type="text" aria-label="이름" className={ds.input} autoComplete="off" maxLength={MAX_NOTE_NAME} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="submit" className={ds.button.primarySmall} disabled={saving} aria-busy={saving || undefined}>
          {saving ? '저장하는 중…' : '저장'}
        </button>
        <button type="button" className={ds.button.secondarySmall} disabled={saving} onClick={onCancel}>
          취소
        </button>
      </div>
      {error && (
        <p role="alert" className={ds.fieldError}>
          {error}
        </p>
      )}
    </form>
  )
}

export function NoteCodesPanel({ codes, failed, suggest, oldHelper, onPut, onDrop, onRetry }: NoteCodesPanelProps) {
  const [open, setOpen] = useState(false)
  /** 적는 칸: 새 처방(start 없음)이나 고치는 처방. 누를 때마다 n이 바뀌어 칸을 새로 채운다 */
  const [form, setForm] = useState<{ start: NoteCode | null; n: number } | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const edit = (start: NoteCode | null) => {
    setForm((now) => ({ start, n: (now?.n ?? 0) + 1 }))
    setAsking(null)
    setError(null)
  }
  /** 지우기 · [추가]: 한 번에 하나 */
  const run = async (work: () => Promise<string | null>) => {
    if (busy) return
    setBusy(true)
    const why = await work()
    setBusy(false)
    setError(why)
    if (why === null) setAsking(null)
  }

  return (
    <section aria-label="처방별 특정내역" className={ds.panel}>
      <div className={`${ds.panelHead} pb-4`}>
        <h3 className={ds.panelTitle}>
          처방별 특정내역 <span className="text-small font-normal text-muted">{codes ? `${codes.length}개` : ''}</span>
        </h3>
        <button type="button" className={ds.textButton} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '접기' : '보기 · 고치기'}
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-3 border-t border-line pt-4 pb-5">
          <p className={`${ds.help} px-5`}>
            여기에 정한 처방을 한 환자를 고르면 우리 메모 아래에 &apos;특정내역 메모&apos; 칸이 나와요. 거기 쓴 글이 [비트에 입력] 때 그 처방의 특정내역으로 들어가요.
          </p>
          {oldHelper && <p className="px-5 text-small text-warning">도우미가 새 판({EXTRA_HELPER})으로 바뀌면 환자 칸에 특정내역 메모가 나와요. 새 판은 저절로 받아요.</p>}
          {failed && (
            <div className="flex flex-wrap items-center gap-2 px-5">
              <p role="alert" className="text-small text-negative">
                정한 처방을 읽지 못했어요. 잠시 뒤 다시 해 주세요.
              </p>
              <button type="button" className={ds.button.secondarySmall} onClick={onRetry}>
                다시 읽기
              </button>
            </div>
          )}
          {codes && (
            <div className="px-5">
              {form ? (
                <CodeForm
                  key={form.n}
                  start={form.start}
                  codes={codes}
                  onCancel={() => setForm(null)}
                  onSave={async (next) => {
                    const why = await onPut(next, form.start?.code)
                    if (why === null) setForm(null)
                    return why
                  }}
                />
              ) : (
                <button type="button" className={ds.button.secondarySmall} onClick={() => edit(null)}>
                  처방 더하기
                </button>
              )}
            </div>
          )}
          {codes && (
            <div className={ds.table.wrap}>
              <table aria-label="특정내역을 넣을 처방" className={ds.table.table}>
                <thead>
                  <tr>
                    <th className={ds.table.th}>처방코드</th>
                    <th className={ds.table.th}>이름</th>
                    <th className={ds.table.th}>
                      <span className="sr-only">고치기 · 지우기</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {codes.length === 0 && (
                    <tr>
                      <td colSpan={3} className={ds.table.emptyRow}>
                        아직 정한 처방이 없어요. [처방 더하기]로 특정내역을 넣을 처방을 정해 주세요.
                      </td>
                    </tr>
                  )}
                  {codes.map((row) => (
                    <tr key={row.code} className={ds.table.row}>
                      <td className={`${cell} min-w-32 font-semibold text-ink`}>{row.code}</td>
                      <td className={`${cell} w-full text-ink`}>{row.name}</td>
                      <td className={`${cell} whitespace-nowrap`}>
                        {asking === row.code ? (
                          <div className="flex items-center gap-2">
                            <span className="text-small text-ink-2">지울까요?</span>
                            <button type="button" className={ds.button.secondarySmall} disabled={busy} aria-label={`${row.code} 지우기 확인`} onClick={() => void run(() => onDrop(row.code))}>
                              {busy ? '지우는 중…' : '지우기'}
                            </button>
                            <button type="button" className={ds.button.secondarySmall} disabled={busy} onClick={() => setAsking(null)}>
                              취소
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button type="button" className={ds.button.secondarySmall} aria-label={`${row.code} 고치기`} onClick={() => edit(row)}>
                              고치기
                            </button>
                            <button
                              type="button"
                              className={ds.button.secondarySmall}
                              aria-label={`${row.code} 지우기`}
                              onClick={() => {
                                setAsking(row.code)
                                setError(null)
                              }}
                            >
                              지우기
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {error && (
            <p role="alert" className={`${ds.fieldError} px-5`}>
              {error}
            </p>
          )}
          {codes && suggest.length > 0 && (
            <div role="group" aria-label="비트에 특정내역이 있는 처방" className="flex flex-col gap-2 px-5">
              <h4 className="text-small font-semibold text-ink">비트에 특정내역이 있는 처방</h4>
              <ul className="flex list-none flex-wrap gap-2">
                {suggest.map((row) => (
                  <li key={row.code} className="flex items-center gap-2 rounded-control border border-line bg-canvas px-3 py-1.5 text-small text-ink">
                    <b className="font-semibold">{row.code}</b>
                    {row.name && <span>{row.name}</span>}
                    <span className="text-ink-2 tabular-nums">{row.count}건</span>
                    <button
                      type="button"
                      className={ds.button.secondarySmall}
                      disabled={busy}
                      aria-label={`${row.code} 추가`}
                      onClick={() => void run(() => onPut({ code: row.code, name: row.name.trim().slice(0, MAX_NOTE_NAME) }, undefined))}
                    >
                      추가
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
