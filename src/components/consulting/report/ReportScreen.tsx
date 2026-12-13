'use client'

import { useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { ErrorCard } from '@/components/common/ErrorCard'
import { printReport } from '@/components/stats/board/report/print'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { compareRangeOf } from '@/lib/consulting/period'
import { buildReport } from '@/lib/consulting/report'
import type { ClinicInput, ReportAudience, ReportBody, SavedReport } from '@/types/consulting'
import { Panel, Segment } from '../parts/cards'
import { useSave } from '../parts/fields'
import { ClinicGate, Loading, LoadState, Retry } from '../parts/LoadState'
import { ClinicPicker, PickSelect } from '../parts/pickers'
import { useAsked, useConsulting, useKept, useLong, useNotesState } from '../provider'
import { ReportPaper, type EditItem } from './ReportPaper'
import { SavedReports } from './SavedReports'
import { usePolish, type PolishNote } from './usePolish'

// 컨설팅 › AI 보고서(specs/consulting REQ-13219, design.md §14). 의원과 달을 고르면 규칙이 바로 다 채운 보고서가 나온다(AI 없이).
// 고치던 글은 의원 · 달 · 종류마다 컨설팅 탭이 떠 있는 동안 남고, [저장]을 눌러야 서버에 그때 숫자 그대로 남는다.
// [AI로 다듬기](REQ-13220)는 글만 바꿔 끼우고, 안 되어도 규칙이 쓴 보고서는 그대로 쓸 수 있다

const MONTHS_BACK = 12
const AUDIENCES = [{ id: 'internal', name: '부장용' }, { id: 'owner', name: '원장님용' }] as const

export function ReportScreen({ today }: { /** 오늘(한국 날짜 YYYY-MM-DD) */ today: string }) {
  const [month, setMonth] = useState(() => addMonths(monthOf(today), -1))
  const [audience, setAudience] = useState<ReportAudience>('internal')
  const months = useMemo(() => Array.from({ length: MONTHS_BACK + 1 }, (_, i) => addMonths(monthOf(today), -i)), [today])
  return (
    <LoadState>
      <div className="flex flex-wrap items-center gap-3">
        <ClinicPicker />
        <PickSelect label="보고서 달" value={month} options={months.map((m, i) => ({ id: m, name: `${m.slice(0, 4)}년 ${Number(m.slice(5))}월${i === 0 ? '(어제까지)' : ''}` }))} onPick={setMonth} />
        <Segment label="누구에게" options={AUDIENCES} value={audience} onPick={setAudience} />
      </div>
      <ClinicGate>{(input) => <Reports key={input.clinic.id} input={input} month={month} audience={audience} />}</ClinicGate>
    </LoadState>
  )
}

function Reports({ input, month, audience }: { input: ClinicInput; month: string; audience: ReportAudience }) {
  const { clinics, inputs, notes, store, save } = useConsulting()
  const book = useNotesState()
  const { busy, error, save: run, clear } = useSave()
  const [edited, setEdited] = useKept<Record<string, ReportBody>>(`report|${input.clinic.id}`, () => ({}))
  const [editing, setEditing] = useState(false)
  const [opened, setOpened] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null) // 저장한 달 · 종류
  // 작년 같은 달까지 견주려면 처음 읽은 430일보다 길어야 할 때가 있다
  const yoy = compareRangeOf(monthRange(month), { kind: 'yoy' }, input.today)
  const long = useLong(yoy.from < input.series.from ? input.clinic.id : null)
  const made = useMemo(() => buildReport({ input, others: Object.values(inputs), tasks: notes.tasks, month, audience, clinics }), [input, inputs, notes.tasks, month, audience, clinics])
  const key = `${month}|${audience}`
  const draft = edited[key] ?? made
  const old = useAsked<SavedReport>(opened === null ? null : `report|${opened}`, () => store.report(opened!))
  const shown = opened === null ? draft : old.value?.body ?? null

  const change = (next: ReportBody) => {
    setEdited((all) => ({ ...all, [key]: next }))
    setSaved(null)
    clear()
  }
  const edit: EditItem = (sectionId, itemId, patch) =>
    change({
      ...draft,
      sections: draft.sections
        .map((s) => (s.id !== sectionId ? s : { ...s, items: patch === null ? s.items.filter((i) => i.id !== itemId) : s.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) }))
        .filter((s) => s.items.length > 0),
    })
  const ai = usePolish({
    key, made, edited,
    onApply: (at, next) => {
      setEdited((all) => ({ ...all, [at]: next }))
      setSaved(null)
    },
  })
  const keep = async () => {
    const ok = await run(() => save.report({ clinicId: input.clinic.id, month, audience, title: draft.title, ai: draft.ai, body: draft }))
    setSaved(ok ? key : null)
  }
  const print = () => {
    if (shown === null) return
    flushSync(() => setEditing(false))
    printReport({ fileName: shown.title, count: 1 })
  }
  const reset = () => {
    setEdited((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)))
    setSaved(null)
    ai.forget()
  }
  return (
    <div className="grid grid-cols-4 items-start gap-4">
      <div className="col-span-3 flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {opened === null ? (
            <>
              <button type="button" aria-pressed={editing} onClick={() => setEditing((now) => !now)} className={ds.button.secondary}>
                {editing ? '다 고쳤어요' : '글 고치기'}
              </button>
              <button type="button" aria-busy={ai.running !== null || undefined} onClick={() => void ai.start({ hospitalId: input.clinic.id, month, audience })} className={ds.button.secondary}>
                {ai.running === null ? 'AI로 다듬기' : '다듬는 중이에요'}
              </button>
              {edited[key] ? (
                <button type="button" onClick={reset} className={ds.button.ghost}>
                  처음 글로
                </button>
              ) : null}
              <button type="button" aria-busy={busy || undefined} disabled={book !== 'ready'} onClick={() => void keep()} className={`${ds.button.secondary} ml-auto`}>
                저장
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setOpened(null)} className={ds.button.secondary}>
              새로 만든 것 보기
            </button>
          )}
          <button type="button" disabled={shown === null} onClick={print} className={`${ds.button.primary} ${opened === null ? '' : 'ml-auto'}`}>
            PDF로 저장
          </button>
        </div>
        {opened === null ? <AiStatus running={ai.running} note={ai.note} /> : null}
        {book !== 'ready' && opened === null ? (
          <p role="status" className="text-small text-st-ink-2">
            {book === 'loading' ? '적어 둔 과제를 불러오는 중이에요. 다 읽으면 보고서에 들어가고 저장할 수 있어요.' : '적어 둔 과제를 읽지 못해 보고서에 빠져 있어요. 다시 불러온 뒤에 저장할 수 있어요.'}
          </p>
        ) : null}
        {saved === key && opened === null ? (
          <p role="status" className="text-small text-st-ink-2">
            저장했어요
          </p>
        ) : null}
        {error}
        {long === 'failed' && yoy.from < input.series.from ? <p className="text-small text-st-ink-2">오래된 날짜를 읽지 못해 작년과 견주지 못했어요.</p> : null}
        {opened !== null && old.state === 'loading' ? <Loading text="저장한 보고서를 여는 중이에요" /> : null}
        {opened !== null && old.state === 'failed' ? <Retry onRetry={old.retry} /> : null}
        {shown === null ? null : <ReportPaper report={shown} editing={editing && opened === null} onEdit={edit} />}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        {opened === null && ai.note !== null && ai.note.questions.length > 0 ? (
          <Panel title="여쭤볼 만한 것" desc="AI가 적었고 보고서에는 들어가지 않아요">
            <ul className="grid list-disc gap-2 pl-5 text-small text-st-ink-2">
              {ai.note.questions.map((question) => (
                <li key={question}>{question}</li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <SavedReports clinicId={input.clinic.id} opened={opened} onOpen={setOpened} />
        <Panel title="읽는 법">
          <ul className="grid list-disc gap-2 pl-5 text-small text-st-ink-2">
            <li>글 아래 ‘근거’ 번호를 보고서 끝의 표에서 찾을 수 있어요.</li>
            <li>원장님용에는 다른 의원 이름과 문제마다 적은 금액 추정, 예상 질문이 들어가지 않아요. 매출이 달라진 까닭의 금액은 추정이라고 적혀 들어가요.</li>
            <li>[AI로 다듬기]는 글만 매끄럽게 바꿔요. 숫자와 직접 고친 글은 그대로 두고, [처음 글로]를 누르면 되돌아가요.</li>
            <li>[PDF로 저장]을 누르면 인쇄 창이 열려요. 대상을 ‘PDF로 저장’으로 골라 주세요.</li>
          </ul>
        </Panel>
      </div>
    </div>
  )
}

/** 다듬기가 무엇을 보내는지 · 도는 중 · 끝난 결과 · 안 된 까닭 */
function AiStatus({ running, note }: { running: string | null; note: PolishNote | null }) {
  if (running !== null)
    return (
      <p role="status" className="text-small text-st-ink-2">
        {Number(running.slice(5, 7))}월 보고서의 글을 다듬고 있어요. 1분쯤 걸려요. 그동안 고치거나 저장해도 돼요.
      </p>
    )
  if (note !== null && note.code !== null)
    return <ErrorCard code={note.code === 'E-AI-FAILED' || note.code === 'E-AI-BUSY' ? 'E-CONSULT-AI' : note.code} />
  if (note !== null)
    return (
      <p role="status" className="text-small text-st-ink-2">
        {note.changed > 0 ? `${note.changed}줄을 다듬었어요. 읽어 보고 괜찮으면 [저장]을 눌러 주세요.` : '바꿀 글이 없어 그대로 뒀어요.'}
        {note.kept > 0 ? ` 직접 고친 ${note.kept}줄은 그대로 뒀어요.` : ''}
      </p>
    )
  return <p className="text-small text-st-muted">AI로 다듬을 때 의원 이름 · 원장님 이름 · 적은 메모는 보내지 않아요. 규칙이 쓴 글과 합계 숫자만 보내요.</p>
}
