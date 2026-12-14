'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { look } from '@/components/library/look'
import { ds } from '@/components/ui/classes'
import { leaveQuestion, topTitles } from '@/lib/storage/mediai'
import { useRows } from './BookView'
import { PaperPane } from './Paper'
import { useSave } from './SmallDialogs'
import { AGAIN, ASK, NO_DOCS, READ_FAILED } from './texts'
import { useAsk, type Talk } from './useAsk'

// 물어보기(specs/mediai REQ-13005, design.md 7절 AskView, 시안 ?s=ask·none·off). 세 칸이 저마다 밀린다: 자주 묻는 것 · 질문과 답 · 메뉴얼 원문.
// 묻고 기다리는 일은 useAsk가 한다. 답이 오면 화면 읽기 프로그램이 읽게 가운데 칸은 늘 aria-live다

const QUESTION_MAX = 300

/** 가운데 칸의 답 글 */
function answerOf(talk: Talk): string {
  switch (talk.step) {
    case 'wait':
      return ASK.looking(talk.ahead)
    case 'check':
      return ASK.check
    case 'none':
      return talk.text || ASK.none
    case 'off':
      return talk.paper.length > 0 ? ASK.offFound : ASK.offNothing
    default:
      return talk.text
  }
}

export function AskView({ isAdmin, hospitalName, onPower }: { isAdmin: boolean; hospitalName: string | null; onPower(on: boolean): void }) {
  const id = useId()
  const flow = useRef<HTMLDivElement>(null)
  const tops = useRows(topTitles)
  const { box, setBox, isPrivate, talk, ask, readPapers } = useAsk({ isAdmin, hospitalName }, onPower)
  const found = talk && Array.isArray(talk.paper) ? talk.paper : []

  const question = talk?.question
  useEffect(() => {
    if (flow.current) flow.current.scrollTop = 0
  }, [question])

  function submit(event: FormEvent) {
    event.preventDefault()
    void ask(box, null)
  }

  return (
    <div className="min-h-0 flex-1 overflow-x-auto">
      <div className="grid h-full min-w-300 grid-cols-[256px_minmax(0,1fr)_376px] grid-rows-[minmax(0,1fr)]">
        <div className="min-h-0 overflow-y-auto border-r border-line py-6">
          <h2 className="px-6 pb-2 text-body font-semibold text-ink">자주 묻는 것</h2>
          {tops.failed && (
            <div className="grid justify-items-start gap-3 px-6">
              <p className="text-negative">{READ_FAILED}</p>
              <button type="button" onClick={() => void tops.read()} className={look.buttonSmall}>
                {AGAIN}
              </button>
            </div>
          )}
          {!tops.failed &&
            tops.rows?.map((top) => {
              const on = talk?.top === top.id
              return (
                <button
                  key={top.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => void ask(top.title, top.id)}
                  className={`block w-full cursor-pointer px-6 py-2.25 text-left text-body wrap-anywhere focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${
                    on ? 'bg-accent-soft font-medium text-ink' : 'text-ink-2 hover:bg-canvas'
                  }`}
                >
                  {top.title}
                </button>
              )
            })}
        </div>

        <div className="flex min-h-0 flex-col">
          <div ref={flow} aria-live="polite" className="min-h-0 flex-1 overflow-y-auto px-12 py-10">
            {talk === null && tops.rows?.length === 0 && !tops.failed && (
              <p className="text-muted">
                {NO_DOCS}
                {isAdmin && ASK.putFirst}
              </p>
            )}
            {talk && (
              <>
                <p className="text-title font-semibold text-balance wrap-anywhere text-ink">{talk.question}</p>
                <p className={`mt-4 max-w-[36em] text-lead leading-7 break-keep wrap-anywhere whitespace-pre-line ${talk.step === 'wait' ? 'text-muted' : 'text-ink'}`}>{answerOf(talk)}</p>
                {found.map(({ key, title, docName, parts }) => (
                  <div key={key} className="mt-5 max-w-[46em] text-small wrap-anywhere text-muted">
                    <p>
                      찾은 곳{' '}
                      <span className="font-medium text-accent">
                        {docName} &gt; {title}
                      </span>
                    </p>
                    {parts
                      .flatMap((part) => part.quotes)
                      .map((quote, i) => (
                        <p key={i} className="mt-1 break-keep">
                          근거 <span className="text-ink-2">{quote}</span>
                        </p>
                      ))}
                  </div>
                ))}
                {talk.found && (
                  <p className="mt-5 text-small text-muted">
                    찾은 곳 <span className="font-medium text-accent">{talk.found}</span>
                  </p>
                )}
                {talk.step === 'none' && talk.id && <Leave key={talk.id} id={talk.id} question={talk.question} />}
              </>
            )}
          </div>

          <form onSubmit={submit} className="flex-none border-t border-line px-12 pt-5 pb-6">
            <div className="flex gap-2">
              <input
                type="text"
                value={box}
                onChange={(event) => setBox(event.target.value)}
                maxLength={QUESTION_MAX}
                autoComplete="off"
                placeholder="궁금한 것을 적어 주세요"
                aria-label="질문"
                aria-invalid={isPrivate || undefined}
                aria-describedby={isPrivate ? `${id}private ${id}hint` : `${id}hint`}
                className="h-12 min-w-0 flex-1 rounded-control border border-line-strong bg-surface px-4 text-lead text-ink placeholder:text-muted hover:border-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden aria-invalid:border-negative"
              />
              <button
                type="submit"
                className={`h-12 flex-none cursor-pointer rounded-control bg-accent px-6 text-lead font-semibold whitespace-nowrap text-surface transition hover:bg-accent-strong active:translate-y-px ${ds.focusRing}`}
              >
                물어보기
              </button>
            </div>
            {isPrivate && (
              <p id={`${id}private`} role="alert" className="mt-2 text-small text-negative">
                {ASK.private}
              </p>
            )}
            <p id={`${id}hint`} className="mt-2 text-small text-muted">
              {ASK.hint(isAdmin)}
            </p>
          </form>
        </div>

        <PaperPane state={talk?.paper ?? 'before'} onAgain={() => void readPapers()} />
      </div>
    </div>
  )
}

/** '없음' 답 아래 [담당자에게 남기기]. 남긴 뒤에도 단추를 빼지 않아 자판 초점이 그대로 있다 */
function Leave({ id, question }: { id: string; question: string }) {
  const [kept, setKept] = useState(false)
  const { busy, failure, save } = useSave(() => setKept(true))
  return (
    <div className="mt-5 flex items-center gap-3">
      <button
        type="button"
        aria-disabled={kept || undefined}
        aria-busy={busy !== null || undefined}
        onClick={() => {
          if (!kept) void save('leave', () => leaveQuestion(id, question))
        }}
        className={look.button}
      >
        담당자에게 남기기
      </button>
      <span className={`text-small ${failure ? 'text-negative' : 'text-muted'}`}>{failure ?? (kept ? ASK.kept : ASK.willAnswer)}</span>
    </div>
  )
}
