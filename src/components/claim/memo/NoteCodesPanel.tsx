'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { insertToken, pieces } from '@/components/settings/phrases/tokenPieces'
import { ds } from '@/components/ui/classes'
import { EXTRA_HELPER, MADE_NOTE_HELPER } from '@/lib/bridge/versions'
import { cleanNote, MAX_NOTE_NAME, NOTE_TOKENS, noteCodeProblem } from '@/lib/precheck/extras'
import type { NoteCode, NoteSuggest } from '@/types/precheck'
import { NOTE_CODE_PROBLEM } from './useNoteCodes'

// 처방별 특정내역(specs/dx-input REQ-18501): 특정내역을 넣을 처방코드 목록 · 더하기 · 고치기 · 지우기. 메모 칸 도구 줄 아래에 접어 둔다.
// 코드 · 이름 · 문구 틀뿐이고 환자 정보는 없다. 읽기 · 저장은 useNoteCodes가 한다. 환자마다의 글은 환자 상세의 '특정내역 메모' 칸에서 보고 고친다.
// 보기 한 줄(AC-18511.6)만 고른 환자 값으로 채운 글이다: Worker가 준 글을 그리기만 하고 어디에도 두지 않는다

const cell = 'border-b border-line px-3 py-2 align-top first:pl-5 last:pr-5'
const tokenButton = `inline-flex h-6 cursor-pointer items-center rounded-control border border-accent-soft bg-accent-soft px-2 text-caption font-medium text-accent-strong hover:border-accent ${ds.focusRing}`
/** 글을 멈춘 뒤 보기를 물을 때까지(ms) */
const PREVIEW_WAIT = 300

/** 고치는 중인 문구를 채운 글(AC-18511.6). who = 고른 환자 · 그 처방을 한 다른 환자 · 아무도 없음 */
export type NotePreview = { who: 'this' | 'other' | 'none'; text: string }
const PREVIEW_OF: Record<NotePreview['who'], string> = { this: '지금 고른 환자로 보기', other: '이 처방을 한 다른 환자로 보기', none: '불러온 기간에 이 처방을 한 환자가 없어요.' }

export type NoteCodesPanelProps = {
  /** 정한 처방. 아직 못 읽었으면 null */
  codes: readonly NoteCode[] | null
  failed: boolean
  /** 비트에 특정내역이 있는데 목록에 없는 처방(AC-18501.4). 많은 차례다 */
  suggest: readonly NoteSuggest[]
  /** 도우미가 특정내역을 모르는 옛 판이다(AC-18504.2) */
  oldHelper: boolean
  /** 칸은 되지만 문구로 글을 만들지는 못하는 판 */
  oldForMade?: boolean
  /** 저장되면 null, 아니면 보일 글 */
  onPut(next: NoteCode, was?: string): Promise<string | null>
  onDrop(code: string): Promise<string | null>
  onRetry(): void
  /** 고치는 중인 문구를 채워 본다. 없으면(옛 도우미) 보기 줄이 없다. 답을 못 받으면 null */
  onPreview?(row: NoteCode & { tpl: string }): Promise<NotePreview | null>
  /** 지금 고른 진료. 바뀌면 보기를 다시 채운다 */
  previewFor?: string | null
}

/** 문구 칸(REQ-18511): 글 칸 + 자동 채움 단추 + 보기 한 줄 */
function TemplateBox({ value, onChange, preview }: { value: string; onChange(next: string): void; preview: NotePreview | null }) {
  const id = useId()
  const field = useRef<HTMLTextAreaElement>(null)
  /** 넣은 뒤 글쓰기 표시를 둘 자리(다음 그리기 뒤) */
  const caretAfter = useRef<number | null>(null)
  /** 글쓰기 표시를 둔 적이 없으면 단추는 글 끝에 넣는다 */
  const placed = useRef(false)
  useLayoutEffect(() => {
    if (caretAfter.current === null || !field.current) return
    field.current.setSelectionRange(caretAfter.current, caretAfter.current)
    caretAfter.current = null
  })
  const insert = (token: string) => {
    const at = placed.current ? (field.current?.selectionEnd ?? value.length) : value.length
    caretAfter.current = at + token.length + 2
    placed.current = true
    onChange(insertToken(value, at, at, token))
    field.current?.focus()
  }
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-small text-ink-2">
        문구 (비우면 환자마다 직접 적어요)
      </label>
      <textarea
        id={id}
        ref={field}
        aria-label="문구"
        rows={2}
        className={`${ds.input} h-auto resize-y py-2`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => (placed.current = true)}
        onSelect={() => (placed.current = true)}
      />
      <div role="group" aria-label="자동 채움 넣기" className="flex flex-wrap items-center gap-1">
        <span aria-hidden="true" className="mr-1 text-caption text-muted">
          자동 채움 넣기
        </span>
        {NOTE_TOKENS.map((token) => (
          <button key={token} type="button" className={tokenButton} onMouseDown={(event) => event.preventDefault()} onClick={() => insert(token)}>
            {`{${token}}`}
          </button>
        ))}
      </div>
      {preview && (
        <p className="text-caption text-ink-2">
          {preview.who === 'none' ? (
            PREVIEW_OF.none
          ) : (
            <>
              {PREVIEW_OF[preview.who]}: <span className="font-medium whitespace-pre-wrap text-ink">{preview.text}</span>
            </>
          )}
        </p>
      )}
    </div>
  )
}

function CodeForm({ start, codes, onSave, onCancel, onPreview, previewFor }: { start: NoteCode | null; codes: readonly NoteCode[]; onSave(next: NoteCode): Promise<string | null>; onCancel(): void } & Pick<NoteCodesPanelProps, 'onPreview' | 'previewFor'>) {
  const [code, setCode] = useState(start?.code ?? '')
  const [name, setName] = useState(start?.name ?? '')
  const [tpl, setTpl] = useState(start?.tpl ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  /** 보낼 값: 문구가 비었으면 칸을 싣지 않는다 */
  const words = cleanNote(tpl)
  const next: NoteCode = { code: code.trim(), name: name.trim(), ...(words ? { tpl: words } : {}) }

  const [preview, setPreview] = useState<(NotePreview & { visit: string | null | undefined }) | null>(null)
  const ask = useRef(onPreview)
  ask.current = onPreview
  // 그대로 저장할 수 있는 문구만 묻는다. 늦게 온 앞 답은 버린다
  const asked = next.tpl && noteCodeProblem(codes, next, start?.code) === null ? JSON.stringify([next.code, next.name, next.tpl]) : null
  useEffect(() => {
    if (asked === null) return setPreview(null)
    let live = true
    const timer = setTimeout(async () => {
      const [askCode, askName, askTpl] = JSON.parse(asked) as [string, string, string]
      const answer = (await ask.current?.({ code: askCode, name: askName, tpl: askTpl })) ?? null
      if (live) setPreview(answer && { ...answer, visit: previewFor })
    }, PREVIEW_WAIT)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [asked, previewFor])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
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
      </div>
      {/* 앞 환자의 글이 '지금 고른 환자'로 남지 않게, 그 진료로 채운 답만 보인다 */}
      <TemplateBox value={tpl} onChange={setTpl} preview={preview?.visit === previewFor ? preview : null} />
      {error && (
        <p role="alert" className={ds.fieldError}>
          {error}
        </p>
      )}
      <div className="flex items-center gap-2 pt-1">
        <button type="submit" className={ds.button.primarySmall} disabled={saving} aria-busy={saving || undefined}>
          {saving ? '저장하는 중…' : '저장'}
        </button>
        <button type="button" className={ds.button.secondarySmall} disabled={saving} onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  )
}

export function NoteCodesPanel({ codes, failed, suggest, oldHelper, oldForMade, onPut, onDrop, onRetry, onPreview, previewFor }: NoteCodesPanelProps) {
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
            문구를 정해 두면 이 처방을 한 환자마다 특정내역 글이 저절로 만들어져요. 청구메모처럼 확인하고 [비트에 입력]을 누르면 함께 들어가요.
          </p>
          {oldHelper && <p className="px-5 text-small text-warning">도우미가 새 판({EXTRA_HELPER})으로 바뀌면 환자 칸에 특정내역 메모가 나와요. 새 판은 저절로 받아요.</p>}
          {oldForMade && <p className="px-5 text-small text-warning">도우미가 새 판({MADE_NOTE_HELPER})으로 바뀌면 문구로 글이 만들어져요. 새 판은 저절로 받아요.</p>}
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
                  onPreview={onPreview}
                  previewFor={previewFor}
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
                    <th className={ds.table.th}>문구</th>
                    <th className={ds.table.th}>
                      <span className="sr-only">고치기 · 지우기</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {codes.length === 0 && (
                    <tr>
                      <td colSpan={4} className={ds.table.emptyRow}>
                        아직 정한 처방이 없어요. [처방 더하기]로 특정내역을 넣을 처방을 정해 주세요.
                      </td>
                    </tr>
                  )}
                  {codes.map((row) => (
                    <tr key={row.code} className={ds.table.row}>
                      <td className={`${cell} min-w-32 font-semibold text-ink`}>{row.code}</td>
                      <td className={`${cell} min-w-32 text-ink`}>{row.name}</td>
                      <td className={`${cell} w-full min-w-64 whitespace-pre-wrap text-ink`}>
                        {row.tpl ? (
                          pieces(row.tpl).map((piece, index) =>
                            piece.kind === 'token' ? (
                              <span key={index} className="font-medium text-accent-strong">
                                {piece.text}
                              </span>
                            ) : (
                              piece.text
                            ),
                          )
                        ) : (
                          <span className="text-muted">문구 없음 · 환자마다 직접 적어요</span>
                        )}
                      </td>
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
