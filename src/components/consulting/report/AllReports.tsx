'use client'

import { zipSync } from 'fflate'
import { useEffect, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { shortValue } from '@/components/stats/board/viz/Charts'
import { ds } from '@/components/ui/classes'
import { monthRange } from '@/lib/analytics/dates'
import { compareRangeOf, cutRange, sumOf } from '@/lib/consulting/period'
import { buildReport } from '@/lib/consulting/report'
import { fileNames, pdfFile, zipName, type PageImage } from '@/lib/consulting/reportFile'
import { reportPages, TooTall } from '@/lib/consulting/reportPages'
import type { Clinic, ReportBody } from '@/types/consulting'
import { Dialog } from '../parts/Dialog'
import { useConsulting, useNotesState, type Consulting } from '../provider'
import { openPaper, saveFile, SWATCHES, type Paper } from './drawReport'

// 의원 보고서 한꺼번에 받기(spec consult-report-all): 고른 의원마다 화면과 같은 보고서를 A4 PDF로 만들어 압축 파일 하나로 받는다.
// 숫자는 틀(useConsulting)이 이미 읽어 둔 것이고, 만드는 일은 모두 이 컴퓨터 안에서 한다(서버로 보내지 않는다)

const man = (n: number) => shortValue(n, '만원')
/** 화면이 멈춰 보이지 않게 숨 쉴 틈을 준다 */
const breathe = (ms = 0) => new Promise<void>((done) => setTimeout(done, ms))
const WAIT_MS = 50
const MAKING = '보고서를 만드는'

export function AllReports({ month }: { /** YYYY-MM */ month: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${ds.button.secondary} ml-auto`}>
        의원마다 한꺼번에
      </button>
      {open ? <AllReportsDialog month={month} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

type Step = { at: number; all: number; name: string; doing: string }
/** 끝난 결과. file null = 받지 못함(멈췄거나 실패) · failed = 못 만든 의원과 까닭 */
type Done = { file: string | null; stopped: boolean; failed: string[]; unpaired: string[] }

/** 의원 → 목록에 적는 이름. 이름이 같은 의원은 ' (2)'로 가른다(파일 이름에도 같은 번호가 붙는다) */
function labelsOf(clinics: readonly Clinic[]): Map<string, { label: string; tail: string }> {
  const seen = new Map<string, number>()
  return new Map(
    clinics.map(({ id, name }) => {
      const nth = (seen.get(name) ?? 0) + 1
      seen.set(name, nth)
      const tail = nth === 1 ? '' : ` (${nth})`
      return [id, { label: `${name}${tail}`, tail }]
    }),
  )
}

function AllReportsDialog({ month, onClose }: { month: string; onClose: () => void }) {
  const consulting = useConsulting()
  const { clinics, reading, retry, kept } = consulting
  const book = useNotesState()
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const [step, setStep] = useState<Step | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const swatches = useRef<HTMLDivElement>(null)
  const latest = useRef(consulting) // 긴 기간을 읽는 사이 바뀐 숫자를 본다
  useEffect(() => {
    latest.current = consulting
  })
  const stop = useRef(false)
  const labels = labelsOf(clinics)
  useEffect(() => {
    stop.current = false
    return () => {
      stop.current = true
    }
  }, [])

  const monthName = `${Number(month.slice(5))}월`
  const edited = (id: string) => (kept.values.get(`report|${id}`) as Record<string, ReportBody> | undefined)?.[month]
  const rows = clinics.map((clinic) => ({ clinic, ...stateOf(clinic) }))
  const able = rows.filter((row) => row.why === null)
  const picked = able.filter((row) => !off.has(row.clinic.id)).map((row) => row.clinic)
  const lock =
    book === 'loading' ? '적어 둔 과제를 불러오는 중이에요. 다 읽으면 받을 수 있어요.'
    : book === 'failed' ? '적어 둔 과제를 읽지 못했어요. 과제가 빠진 보고서가 나오지 않게 잠가 두었어요.'
    : reading.numbers ? '의원 숫자를 불러오는 중이에요. 다 읽으면 받을 수 있어요.'
    : reading.months ? '달마다 저장한 통계를 불러오는 중이에요. 다 읽으면 받을 수 있어요.'
    : null

  /** 고를 수 있는지(why = 못 고르는 까닭)와 알려 줄 것 */
  function stateOf({ id }: Clinic): { why: string | null; notes: string[] } {
    const input = consulting.inputs[id]
    if (input === undefined) return { why: reading.numbers ? '숫자를 불러오는 중이에요' : '숫자를 읽지 못했어요', notes: [] }
    // 보고서처럼 어제까지만 본다
    const sum = sumOf(input.series, cutRange(monthRange(month), input.today), input.facts, input.today)
    if (sum.revenue === null) return { why: `${monthName} 매출 숫자가 없어요`, notes: [] }
    return {
      why: null,
      notes: [
        ...(sum.missing > 0 ? [`숫자가 안 들어온 날 ${sum.missing}일`] : []),
        ...(consulting.monthsFailed.includes(id) ? ['달마다 저장한 통계를 못 읽어 원장님별 · 치료별 내용이 빠져요'] : []),
        ...(edited(id) !== undefined ? ['고치거나 다듬은 글로 만들어요']
          : consulting.notes.reports.some((one) => one.clinicId === id && one.month === month) ? ['저장해 둔 글이 아니라 지금 숫자로 새로 만들어요']
          : []),
      ],
    }
  }

  /** 작년 같은 달까지 이미 읽어 두었는가 */
  const hasYear = (id: string) => {
    const { series, today } = latest.current.inputs[id]!
    return compareRangeOf(monthRange(month), { kind: 'yoy' }, today).from >= series.from
  }
  /** 작년 같은 달까지 읽는다. 못 읽으면 false */
  async function readYear(id: string): Promise<boolean> {
    let read: boolean | null = null
    void latest.current.needLong(id).then((ok) => (read = ok))
    // 멈추기를 누르면 읽기가 끝나기를 기다리지 않는다. 읽은 숫자는 다음 그림에서 inputs에 들어온다
    while (!stop.current && (read === null || (read && latest.current.long[id] !== 'ready'))) await breathe(WAIT_MS)
    return read === true
  }

  async function makeOne(now: Consulting, id: string, paper: Paper): Promise<{ title: string; file: Uint8Array } | null> {
    const body = edited(id) ?? buildReport({ input: now.inputs[id]!, others: Object.values(now.inputs), tasks: now.notes.tasks, month, audience: 'internal', clinics: now.clinics })
    const images: PageImage[] = []
    for (const marks of reportPages(body, paper.measure, man)) {
      await breathe()
      if (stop.current) return null
      images.push(paper.paint(marks))
    }
    return { title: `${body.title}${labels.get(id)!.tail}`, file: pdfFile({ title: body.title, pages: images }) }
  }

  async function make() {
    stop.current = false
    setDone(null)
    const result: Done = { file: null, stopped: false, failed: [], unpaired: [] }
    const files: { title: string; file: Uint8Array }[] = []
    try {
      const say = (at: number, id: string, doing: string) => setStep({ at: at + 1, all: picked.length, name: labels.get(id)!.label, doing })
      say(0, picked[0]!.id, MAKING)
      const paper = await openPaper(swatches.current!)
      // 작년 숫자를 모두 먼저 읽는다. 하나씩 읽고 바로 만들면 앞 차례 의원은 짧게 읽은 의원들과 견주게 된다
      for (const [i, { id }] of picked.entries()) {
        if (stop.current || hasYear(id)) continue
        say(i, id, '작년 숫자를 읽는')
        if (!(await readYear(id))) result.unpaired.push(labels.get(id)!.label)
      }
      const now = latest.current
      for (const [i, { id }] of picked.entries()) {
        if (stop.current) break
        say(i, id, MAKING)
        try {
          const one = await makeOne(now, id, paper)
          if (one !== null) files.push(one)
        } catch (error) {
          result.failed.push(`${labels.get(id)!.label}(${error instanceof TooTall ? '한 줄에 적은 글이 종이 한 쪽보다 길어요' : '그림으로 바꾸다가 막혔어요'})`)
        }
      }
      if (stop.current) result.stopped = true
      else if (files.length > 0) {
        const names = fileNames(files.map((one) => one.title))
        const [name, bytes] = files.length === 1 ? [names[0]!, files[0]!.file] : [zipName(month, files.length), zipSync(Object.fromEntries(files.map((one, i) => [names[i]!, one.file])), { level: 0 })]
        saveFile(bytes, name, files.length === 1 ? 'application/pdf' : 'application/zip')
        result.file = name
      }
    } catch {
      result.file = null // 그림판을 못 열었거나 받기가 막혔다
    }
    setStep(null)
    setDone(result)
  }

  const running = step !== null
  return (
    <Dialog
      title="의원 보고서 한꺼번에 받기"
      onClose={onClose}
      busy={running}
      footer={
        // 의원이 많으면 목록이 길어진다. 까닭 · 진행 · 결과는 목록과 함께 밀리지 않게 단추 줄에 둔다
        <>
          <div className="min-w-0 flex-1 wrap-anywhere">
            {lock !== null ? (
              <div role="status" className="flex flex-wrap items-center gap-3 text-small text-ink-2">
                <p>{lock}</p>
                {book === 'failed' ? (
                  <button type="button" onClick={retry} className={ds.button.secondarySmall}>
                    다시 불러오기
                  </button>
                ) : null}
              </div>
            ) : null}
            {step !== null ? (
              <p role="status" className="text-small font-medium text-ink">
                {`${step.at} / ${step.all} · ${step.name} ${step.doing} 중이에요`}
              </p>
            ) : null}
            {done !== null ? <Result done={done} /> : null}
          </div>
          {/* 받기와 다른 자리에 둔다: 같은 자리에서 바뀌면 두 번 누를 때 바로 멈춘다 */}
          {running ? (
            <button key="stop" type="button" onClick={() => (stop.current = true)} className={ds.button.secondary}>
              멈추기
            </button>
          ) : null}
          <button key="make" type="button" disabled={running || lock !== null || picked.length === 0} onClick={() => void make()} className={ds.button.primary}>
            PDF로 받기
          </button>
        </>
      }
    >
      <div ref={swatches} data-paper="" hidden>
        {Object.entries(SWATCHES).map(([tone, { className }]) => (
          <span key={tone} data-tone={tone} className={className} />
        ))}
      </div>
      <p className="text-body text-ink">
        {month.slice(0, 4)}년 {monthName} 보고서를 의원마다 PDF 한 파일씩 만들어요. 두 곳부터는 압축 파일 하나로 받아요.
      </p>
      <p className="text-small text-ink-2">
        다른 의원 이름과 어림한 금액, 예상 질문과 답도 들어 있어요. 원장님께 드릴 때 빼고 싶은 줄은 먼저 그 의원 보고서의 [글 고치기]에서 [빼기]를 눌러 주세요.
      </p>
      <fieldset disabled={running} className="min-w-0">
        <legend className="sr-only">받을 의원</legend>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 border-b border-line text-body font-semibold text-ink">
          <input
            type="checkbox"
            checked={able.length > 0 && picked.length === able.length}
            disabled={able.length === 0}
            onChange={() => setOff(new Set(picked.length === able.length ? able.map((row) => row.clinic.id) : []))}
            className={`size-4 accent-accent ${ds.focusRing}`}
          />
          모두 고르기
        </label>
        <ul className="list-none">
          {rows.map(({ clinic, why, notes }) => (
            <li key={clinic.id} className="flex flex-wrap items-center justify-between gap-x-4 border-b border-line py-1 last:border-b-0">
              <label className={`flex min-h-9 items-center gap-2 text-body ${why === null ? 'cursor-pointer text-ink' : 'text-muted'}`}>
                <input
                  type="checkbox"
                  checked={why === null && !off.has(clinic.id)}
                  disabled={why !== null}
                  onChange={() => setOff((now) => new Set(now.has(clinic.id) ? [...now].filter((id) => id !== clinic.id) : [...now, clinic.id]))}
                  className={`size-4 accent-accent ${ds.focusRing}`}
                />
                {labels.get(clinic.id)!.label}
              </label>
              {why !== null || notes.length > 0 ? <span className="text-small text-muted">{why ?? notes.join(' · ')}</span> : null}
            </li>
          ))}
        </ul>
      </fieldset>
    </Dialog>
  )
}

function Result({ done: { file, stopped, failed, unpaired } }: { done: Done }) {
  if (stopped)
    return (
      <p role="status" className="text-small text-ink-2">
        멈췄어요. 파일은 받지 않았어요.
      </p>
    )
  if (file === null) return <ErrorCard code="E-CONSULT-DOWNLOAD" />
  return (
    <div role="status" className="grid gap-1 text-small text-ink-2">
      <p className="font-medium text-ink">{file} 파일을 받았어요.</p>
      {unpaired.length > 0 ? <p>작년 같은 달 숫자를 읽지 못해 견주지 못한 의원: {unpaired.join(' · ')}</p> : null}
      {failed.length > 0 ? <p>만들지 못한 의원: {failed.join(' · ')}. 그 의원을 골라 [PDF로 저장]으로 받아 주세요.</p> : null}
    </div>
  )
}
