'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useReadOnly } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import type { MemoCode, PhraseDiffRow, Phrases } from '@/lib/precheck/memo'
import { checkExamples, codeNotes, learnFromExamples, readRx, rxShown, type AddedCode, type Example, type ExampleResult } from '@/lib/precheck/memo/examples'
import { REGIONS } from './constants'
import { saveDiffRows } from './saveDiffRows'

// '예시로 만들기' 묶음(memo-examples REQ-16503, 시안 docs/mockups/memo-periph ?s=examples · ?s=made): 차트 글 · 처방 · 원하는 메모를 예시로 적고
// [예시로 설정 만들기]를 누르면 그 메모가 나오게 초안을 고친다(셈은 lib/precheck/memo/examples.ts 하나, 바탕화면 청구메모 설정 HTML도 같은 셈).
// 예시 글은 부르는 쪽(HospitalPhrases) 화면 메모리에만 있다 — 서버 · 도우미 · 브라우저 저장소 · 파일에 보내거나 남기지 않는다(AC-16503.4).
// 고친 초안은 다른 묶음 고침과 같이 아래 [저장]으로만 저장한다(AC-16503.3). 읽기만인 화면이면 [예시로 설정 만들기] · [되돌리기] · [더하기]가 막힌다(AC-16503.5).
// 만든 뒤 결과 · 맞은 수는 지금 초안 · 지금 예시로 다시 견주되, 예시 글을 고치는 동안은 멈춘 뒤 한 번(AC-16503.6). 안내 글 자리(role=status)는 늘 있고 끝나면 초점이 간다(AC-16503.7)

/** 예시 하나(화면 메모리): 차트 글 · 처방 · 원하는 메모 + 화면 키 */
export type ExampleDraft = Example & { id: number }
/**
 * 마지막 [예시로 설정 만들기]: 되돌릴 초안 · 바뀐 칸(저장 전 바뀜 목록과 같은 이름) · 그때 맞은 수 · 더한 코드 · 예시(키)마다 어긋남 글 ·
 * 그때 예시 목록(이 목록에서 예시를 고치면 어긋남 글을 지운다)
 */
export type ExampleRun = { before: Phrases; rows: PhraseDiffRow[]; same: number; total: number; added: AddedCode[]; conflicts: Record<number, string[]>; examples: readonly ExampleDraft[] }

/** 예시는 30개까지 */
export const EXAMPLES_MAX = 30
/** 예시 칸 글은 3000자까지(AC-16503.7) */
const TEXT_MAX = 3000
/** 예시 글을 고치는 동안 다시 견주기를 늦춘다: 고치기를 멈추고 이만큼 지나면 한 번(AC-16503.6) */
const RECHECK_MS = 400
const emptyExample = (id: number): ExampleDraft => ({ id, chart: '', rx: '', memo: '' })
/** 처음에는 빈 예시 하나(AC-16503.1) */
export const firstExamples = (): ExampleDraft[] => [emptyExample(1)]

/** 처음 보는 코드 줄의 구분: 시술 · 문구(design.md 기본값) */
const NEW_KINDS: readonly { value: 'proc' | 'note'; label: string }[] = [
  { value: 'proc', label: '시술' },
  { value: 'note', label: '문구' },
]
/** 메모에 쓸 이름은 120자까지(검사 CODEMAP n과 같다) */
const NAME_MAX = 120
/** 처음 보는 코드를 사전에 더한 초안. 전에 지운 코드 목록에 있으면 거기서 뺀다 */
export function withNewCode(draft: Phrases, input: { code: string; n: string; k: 'proc' | 'note'; rg: string | null }): Phrases {
  const row: MemoCode = { n: input.n.trim(), k: input.k, rg: input.rg }
  const up = input.code.toUpperCase()
  return { ...draft, CODEMAP: { ...draft.CODEMAP, [input.code]: row }, CODEMAP_DEL: (draft.CODEMAP_DEL ?? []).filter((gone) => gone.toUpperCase() !== up) }
}

const area = `${ds.input} h-auto py-2`
const box = 'flex min-w-0 flex-col gap-0.5 whitespace-pre-wrap break-words rounded-control bg-canvas px-3 py-2 text-body text-ink'
const boxLabel = 'flex items-center gap-1.5 text-caption font-semibold text-muted'
const th = 'h-10 border-b border-line px-2 text-left font-medium text-muted first:pl-0 last:pr-0'
const td = 'border-b border-line px-2 py-2 align-top break-words whitespace-pre-wrap first:pl-0 last:pr-0'

/** 처방 칸 밑 한 줄(AC-16501.1): 읽은 코드 · 수량, 코드가 없으면 알림 */
function RxNote({ rx, draft }: { rx: string; draft: Phrases }) {
  const rows = useMemo(() => readRx(rx, [...Object.keys(draft.CODEMAP ?? {}), ...(draft.CODEMAP_DEL ?? [])]), [rx, draft.CODEMAP, draft.CODEMAP_DEL])
  if (!rx.trim()) return null
  if (!rows.length) return <p className="text-caption font-medium text-warning">처방 코드를 같이 붙여야 정확해요.</p>
  return <p className={ds.help}>{`읽은 코드: ${rxShown(rows)}`}</p>
}

/** 처음 보는 코드 한 줄(AC-16502.3): 이름 · 구분 · 부위를 적어 [더하기]로 사전에 넣고 다시 만든다 */
function UnknownCode({ code, locked, onAdd }: { code: string; locked: boolean; onAdd(input: { code: string; n: string; k: 'proc' | 'note'; rg: string | null }): void }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<'proc' | 'note'>('proc')
  const [region, setRegion] = useState('')
  const ids = { name: useId(), kind: useId(), region: useId() }
  const title = `처음 보는 코드 ${code} — 메모에 쓸 이름을 적어 주세요`
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-2 rounded-control border border-warning-soft bg-warning-soft px-3 py-2">
      <p className="text-small font-semibold text-ink">{title}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className={`${ds.field} w-48`}>
          <label className={ds.label} htmlFor={ids.name}>
            이름
          </label>
          <input id={ids.name} className={ds.input} autoComplete="off" maxLength={NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} />
        </div>
        <div className={`${ds.field} w-28`}>
          <label className={ds.label} htmlFor={ids.kind}>
            구분
          </label>
          <select id={ids.kind} className={ds.input} value={kind} onChange={(event) => setKind(event.target.value === 'note' ? 'note' : 'proc')}>
            {NEW_KINDS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className={`${ds.field} w-36`}>
          <label className={ds.label} htmlFor={ids.region}>
            부위
          </label>
          <select id={ids.region} className={ds.input} value={region} onChange={(event) => setRegion(event.target.value)}>
            <option value="">비움</option>
            {REGIONS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.ko}
              </option>
            ))}
          </select>
        </div>
        <button type="button" className={ds.button.secondary} aria-label={`${code} 더하기`} disabled={locked || !name.trim()} onClick={() => onAdd({ code, n: name, k: kind, rg: region || null })}>
          더하기
        </button>
      </div>
    </div>
  )
}

function ExampleCard({
  n,
  example,
  draft,
  unknown,
  got,
  conflicts,
  locked,
  onChange,
  onRemove,
  onAddCode,
}: {
  n: number
  example: ExampleDraft
  draft: Phrases
  /** 사전에 없는 코드(늘 본다) */
  unknown: readonly string[]
  /** 만든 뒤 지금 설정으로 만든 메모(만들기 전이면 undefined, 틀린 설정이면 null) */
  got: ExampleResult | null | undefined
  conflicts: readonly string[]
  locked: boolean
  onChange(next: ExampleDraft): void
  onRemove(): void
  onAddCode(input: { code: string; n: string; k: 'proc' | 'note'; rg: string | null }): void
}) {
  const title = `예시 ${n}`
  const ids = { chart: useId(), rx: useId(), memo: useId() }
  const field = (key: 'chart' | 'rx' | 'memo', label: string) => (
    <div className={ds.field}>
      <label className={ds.label} htmlFor={ids[key]}>
        {label}
      </label>
      <textarea id={ids[key]} rows={4} className={area} maxLength={TEXT_MAX} value={example[key]} onChange={(event) => onChange({ ...example, [key]: event.target.value })} />
      {key === 'rx' && <RxNote rx={example.rx} draft={draft} />}
    </div>
  )
  const hasMemo = example.memo.trim() !== ''
  // 셈 알림 글(새 코드 더함 · 지운 코드 · 다르게 바람)은 그 예시 결과 밑에 작은 글로(design.md 기본값). 처음 보는 코드는 위 줄이 묻는다
  const notes = [...(got ? got.notes.filter((text) => !got.unknown.some((code) => text.startsWith(`처음 보는 코드 ${code}`))) : []), ...conflicts]
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-control border border-line px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-small font-semibold text-ink-2">{title}</span>
        <button type="button" className={ds.button.ghostSmall} aria-label={`${title} 지우기`} onClick={onRemove}>
          지우기
        </button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_160px_minmax(0,1.2fr)] items-start gap-3">
        {field('chart', '차트 글')}
        {field('rx', '처방')}
        {field('memo', '원하는 메모')}
      </div>
      {unknown.map((code) => (
        <UnknownCode key={code} code={code} locked={locked} onAdd={onAddCode} />
      ))}
      {got !== undefined && hasMemo && (
        <div role="group" aria-label={`${title} 결과`} className="grid grid-cols-2 gap-2">
          <div className={box}>
            <span className={boxLabel}>원하는 메모</span>
            <span>{example.memo.trim()}</span>
          </div>
          <div className={box}>
            <span className={boxLabel}>
              지금 설정 메모 {got && <span className={got.same ? ds.chip.positive : ds.chip.negative}>{got.same ? '같아요' : '달라요'}</span>}
            </span>
            {got ? <span>{got.got}</span> : <span className="text-small font-medium text-negative">틀린 칸이 있어 메모를 만들 수 없어요.</span>}
          </div>
        </div>
      )}
      {got !== undefined && notes.length > 0 && (
        <ul className="flex list-none flex-col gap-0.5 text-caption text-ink-2">
          {notes.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function ExamplesTab({
  draft,
  today,
  examples,
  onExamples,
  run,
  onRun,
  onUndo,
}: {
  draft: Phrases
  /** 오늘(한국 날짜): 학습 줄의 만든 날 · 바뀐 칸 표 */
  today: string
  examples: readonly ExampleDraft[]
  onExamples(next: ExampleDraft[]): void
  run: ExampleRun | null
  /** 만든 초안과 그 결과(부르는 쪽이 초안에 넣는다) */
  onRun(next: Phrases, run: ExampleRun): void
  /** [되돌리기]: 만들기 전 초안으로 */
  onUndo(): void
}) {
  const locked = useReadOnly()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  // 견줄 예시: 예시 글을 고치면 고치기를 멈춘 뒤(RECHECK_MS) 지금 예시로 바꾼다. [예시로 설정 만들기]는 그 자리에서 바꾼다
  const [checked, setChecked] = useState<readonly ExampleDraft[]>(examples)
  useEffect(() => {
    if (checked === examples) return
    const timer = window.setTimeout(() => setChecked(examples), RECHECK_MS)
    return () => window.clearTimeout(timer)
  }, [examples, checked])
  // 만든 뒤에는 지금 초안으로 예시마다 메모를 다시 만들어 견준다(다른 묶음에서 고치면 바로, 예시 글은 멈춘 뒤). 틀린 초안이면 null
  const results = useMemo(() => (run ? checkExamples(draft, checked, run.added) : null), [run, draft, checked])
  const resultOf = (id: number): ExampleResult | null | undefined => {
    if (!run) return undefined
    if (!results) return null
    const at = checked.findIndex((example) => example.id === id)
    return at < 0 ? undefined : results[at]
  }
  // 안내 글의 맞은 수도 지금 견준 값으로(AC-16503.6)
  const counted = checked.flatMap((example, i) => (example.memo.trim() ? [results?.[i]] : []))
  const sameNow = counted.filter((row) => row?.same).length
  const withMemo = examples.filter((example) => example.memo.trim()).length
  // 끝나면 초점을 안내 글(못 만들었으면 알림 글)로: 단추가 막히며 잃은 초점을 돌려준다(AC-16503.7)
  const summaryRef = useRef<HTMLParagraphElement>(null)
  const problemRef = useRef<HTMLParagraphElement>(null)
  const focusNext = useRef<'summary' | 'problem' | null>(null)
  useEffect(() => {
    const target = focusNext.current === 'summary' ? summaryRef.current : focusNext.current === 'problem' ? problemRef.current : null
    if (!target) return
    focusNext.current = null
    target.focus()
  }, [run, problem])

  const change = (i: number, next: ExampleDraft) => onExamples(examples.map((example, j) => (j === i ? next : example)))
  const add = () => {
    if (examples.length < EXAMPLES_MAX) onExamples([...examples, emptyExample(Math.max(0, ...examples.map((example) => example.id)) + 1)])
  }
  const remove = (i: number) => {
    const rest = examples.filter((_, j) => j !== i)
    onExamples(rest.length ? rest : firstExamples())
  }
  /** 예시로 맞추기. from = 시작 초안(처음 보는 코드를 막 더했으면 그 초안), 되돌리기는 늘 누르기 전 초안으로. 단추 글이 먼저 바뀌게 다음 틀에서 셈한다 */
  function make(from: Phrases = draft) {
    if (locked || busy) return
    setBusy(true)
    setProblem('')
    const before = draft
    const list = examples
    window.setTimeout(() => {
      try {
        const out = learnFromExamples(from, list, { today })
        const used = out.results.filter((row) => row.wanted.trim())
        const conflicts = Object.fromEntries(list.map((example, i) => [example.id, out.results[i]?.conflicts.length ? out.results[i].notes.filter((text) => text.endsWith('다르게 바라요')) : []]))
        setChecked(list)
        focusNext.current = 'summary'
        onRun(out.phrases, { before, rows: saveDiffRows(before, out.phrases, today), same: used.filter((row) => row.same).length, total: used.length, added: out.added, conflicts, examples: list })
      } catch (error) {
        focusNext.current = 'problem'
        setProblem(error instanceof Error ? error.message : '예시로 설정을 만들지 못했어요.')
      } finally {
        setBusy(false)
      }
    }, 30)
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-small text-muted">
        설정을 몰라도 돼요. 차트 글과 처방, 그때 비트에 넣고 싶은 메모를 예시로 적고 [예시로 설정 만들기]를 누르면, 그 메모가 나오게 설정을 맞춰요. 차트 칸에는 환자 이름 없이 시술 줄만 적으세요. 예시는 저장하지 않아요.
      </p>
      {examples.map((example, i) => (
        <ExampleCard
          key={example.id}
          n={i + 1}
          example={example}
          draft={draft}
          unknown={codeNotes(draft, example).unknown}
          got={resultOf(example.id)}
          conflicts={run && run.examples === examples ? (run.conflicts[example.id] ?? []) : []}
          locked={locked || busy}
          onChange={(next) => change(i, next)}
          onRemove={() => remove(i)}
          onAddCode={(input) => make(withNewCode(draft, input))}
        />
      ))}
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={ds.button.secondary} onClick={add} disabled={examples.length >= EXAMPLES_MAX}>
          + 예시 더하기
        </button>
        <div className="flex gap-2">
          {run && (
            <button type="button" className={ds.button.ghost} onClick={onUndo} disabled={locked || busy}>
              되돌리기
            </button>
          )}
          <button type="button" className={ds.button.primary} aria-busy={busy || undefined} onClick={() => make()} disabled={locked || busy || withMemo === 0}>
            {busy ? '만드는 중…' : '예시로 설정 만들기'}
          </button>
        </div>
      </div>
      {problem && (
        <p ref={problemRef} role="alert" tabIndex={-1} className={`${ds.fieldError} outline-none`}>
          {problem}
        </p>
      )}
      {/* 비어 있을 때는 줄 사이 틈을 만들지 않게 화면 밖에 둔다(읽기 도구는 늘 찾는다) */}
      <div role="status" className={run ? undefined : 'sr-only'}>
        {run && (
          <p ref={summaryRef} tabIndex={-1} className="rounded-control bg-canvas px-3 py-2 text-small text-ink-2 outline-none">
            {`예시 ${counted.length}개 가운데 ${sameNow}개가 원하는 메모와 같아요. 아래 칸이 바뀌었어요. [저장]을 눌러야 실제 메모가 바뀌어요.`}
          </p>
        )}
      </div>
      {run && (
        <div className="flex flex-col gap-2">
          {run.rows.length ? (
            <div className={ds.table.wrap}>
              <table aria-label="예시로 바뀐 칸" className={`${ds.table.table} table-fixed`}>
                <thead>
                  <tr>
                    <th className={`${th} w-[34%]`}>바뀐 칸</th>
                    <th className={`${th} w-[30%]`}>전</th>
                    <th className={th}>뒤</th>
                  </tr>
                </thead>
                <tbody>
                  {run.rows.map((row) => (
                    <tr key={row.path}>
                      <td className={`${td} text-ink`}>{row.label}</td>
                      <td className={`${td} text-ink-2`}>{row.before}</td>
                      <td className={`${td} font-semibold text-ink`}>{row.after}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-small text-ink-2">바뀐 칸이 없어요.</p>
          )}
        </div>
      )}
    </div>
  )
}
