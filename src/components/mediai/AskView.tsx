'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { look } from '@/components/library/look'
import { ds } from '@/components/ui/classes'
import { leaveQuestion, topTitles } from '@/lib/storage/mediai'
import { useRows } from './BookView'
import { PaperPane } from './Paper'
import { useSave } from './SmallDialogs'
import { AGAIN, ASK, NO_DOCS, READ_FAILED } from './texts'
import { useAsk, type Talk } from './useAsk'

// 물어보기(specs/mediai REQ-13005, design.md 7절 AskView, 시안 ?s=ask·none·off · specs/mediai-chat 시안 docs/mockups/mediai-chat ?s=talk·calc·when). 세 칸이 저마다 밀린다: 자주 묻는 것 · 대화 · 메뉴얼 원문.
// 대화 칸은 질문과 답이 차례로 쌓이고 맨 아래가 가장 새 것이다. 묻고 기다리는 일은 useAsk가 한다. 답이 오면 화면 읽기 프로그램이 읽게 대화 칸은 늘 aria-live다

const QUESTION_MAX = 300

/** 대화 칸의 답 글 */
function answerOf(talk: Talk): string {
  switch (talk.step) {
    case 'wait':
      return ASK.looking(talk.ahead)
    case 'dropped':
      return ASK.dropped
    case 'check':
      return ASK.check
    case 'none':
      return talk.text || ASK.none
    case 'off':
      return Array.isArray(talk.paper) && talk.paper.length > 0 ? ASK.offFound : ASK.offNothing
    default:
      return talk.text
  }
}

/** 알아들은 말 줄에는 끝의 물음표 · 마침표를 뗀다(‘지난달 신환 몇명’으로) */
const heardText = (heard: string) => heard.replace(/[\s?？!.~]+$/, '')

export function AskView({ isAdmin, hospitalName, onPower }: { isAdmin: boolean; hospitalName: string | null; onPower(on: boolean): void }) {
  const id = useId()
  const frame = useRef<HTMLDivElement>(null)
  const flow = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const tops = useRows(topTitles)
  const { box, setBox, isPrivate, talks, selected, select, ask, reset, readPapers } = useAsk({ isAdmin, hospitalName }, onPower)
  /** 원문 칸에서 [다시 불러오기]를 누른 차례. 그 원문이 와도 보던 자리에서 안 움직인다 */
  const stay = useRef<number | null>(null)
  const latest = talks.at(-1) ?? null
  const shown = talks.find((talk) => talk.key === selected) ?? null

  // 새 차례가 붙거나 마지막 차례의 답 · 원문(찾은 곳 · 근거 줄)이 오면 맨 아래로 내린다(AC-13901.1)
  const count = talks.length
  const step = latest?.step
  const text = latest?.text
  const paper = latest?.paper
  const key = latest?.key ?? null
  useEffect(() => {
    if (flow.current) flow.current.scrollTop = flow.current.scrollHeight
    // 1024px 미만은 세 칸이 위아래로 놓여 바깥이 밀린다: 새 답 바로 아래의 질문 칸 끝까지 내린다(phone-text AC-21704.6). PC는 바깥이 안 밀려 그대로다
    if (count > 0 && key !== stay.current && frame.current && form.current) frame.current.scrollTop += form.current.getBoundingClientRect().bottom - frame.current.getBoundingClientRect().bottom
  }, [count, key, step, text, paper])

  /** [찾은 곳]을 누르면 아래에 놓인 메뉴얼 원문이 맨 위에 오게 바깥을 민다. 칠한 문장이 그 아래에 가려 있으면 보이는 데까지 더 */
  function showPaper(key: number) {
    flushSync(() => select(key))
    const box = frame.current
    const pane = box?.querySelector('aside')
    if (!box || !pane) return
    box.scrollTop += pane.getBoundingClientRect().top - box.getBoundingClientRect().top
    const hidden = (pane.querySelector('mark')?.getBoundingClientRect().bottom ?? 0) - box.getBoundingClientRect().bottom
    if (hidden > 0) box.scrollTop += hidden + 32
  }

  function readAgain(key: number) {
    stay.current = key
    void readPapers(key)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void ask(box, null)
  }

  return (
    <div ref={frame} className="min-h-0 flex-1 overflow-x-auto not-print:max-lg:overflow-y-auto">
      <div className="grid h-full min-w-300 grid-cols-[256px_minmax(0,1fr)_376px] grid-rows-[minmax(0,1fr)] not-print:max-lg:h-auto not-print:max-lg:min-w-0 not-print:max-lg:grid-cols-1 not-print:max-lg:grid-rows-none">
        <div className="min-h-0 overflow-y-auto border-r border-line py-6 not-print:max-lg:max-h-60 not-print:max-lg:border-r-0 not-print:max-lg:border-b">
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
              const on = latest?.top === top.id
              return (
                <button
                  key={top.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => void ask(top.title, top.id)}
                  className={`${ds.listLine.row} w-full cursor-pointer px-6 text-left text-body wrap-anywhere focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${
                    on ? 'bg-accent-soft font-medium text-ink' : 'text-ink-2'
                  }`}
                >
                  {top.title}
                </button>
              )
            })}
        </div>

        <div className="flex min-h-0 flex-col">
          {talks.length > 0 && (
            <div className="flex h-12 flex-none items-center justify-end border-b border-line px-12">
              <button
                type="button"
                onClick={() => {
                  reset()
                  input.current?.focus() // 단추가 사라지며 잃은 초점은 입력칸으로
                }}
                className={look.buttonSmall}
              >
                {ASK.newTalk}
              </button>
            </div>
          )}
          <div ref={flow} aria-live="polite" className="min-h-0 flex-1 overflow-y-auto px-12 pt-2 pb-8 not-print:max-lg:px-5">
            {talks.length === 0 && tops.rows?.length === 0 && !tops.failed && (
              <p className="mt-8 text-muted">
                {NO_DOCS}
                {isAdmin && ASK.putFirst}
              </p>
            )}
            {talks.map((talk) => (
              <Turn key={talk.key} talk={talk} latest={talk === latest} pressed={talk.key === selected} onSelect={() => showPaper(talk.key)} onAsk={(word) => void ask(word, null)} />
            ))}
          </div>

          <form ref={form} onSubmit={submit} className="flex-none border-t border-line px-12 pt-5 pb-6 not-print:max-lg:px-5">
            <div className="flex gap-2">
              <input
                ref={input}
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

        <PaperPane state={shown?.paper ?? 'before'} onAgain={() => shown && readAgain(shown.key)} />
      </div>
    </div>
  )
}

/** 찾은 곳의 단추: 누르면 원문 칸이 이 차례의 근거가 된다(AC-13906.3) */
const sourceButton = `cursor-pointer font-medium text-accent hover:underline aria-pressed:underline ${ds.focusRing}`

/** 대화 한 차례: 질문 → 답 → 알아들은 말 → 찾은 곳 → 남기기 · 때 단추. 앞 차례는 글자를 조금 작고 옅게 한다 */
function Turn({ talk, latest, pressed, onSelect, onAsk }: { talk: Talk; latest: boolean; pressed: boolean; onSelect(): void; onAsk(word: string): void }) {
  const found = Array.isArray(talk.paper) ? talk.paper : []
  const quiet = talk.step === 'wait' || talk.step === 'dropped'
  const size = latest ? 'text-lead leading-7' : 'text-st-15 leading-6.5'
  const tone = quiet ? 'text-muted' : latest ? 'text-ink' : 'text-ink-2'
  const [formula, line, note] = talk.text.split('\n')
  return (
    <section className="border-b border-line py-7 last:border-b-0">
      <p className={`font-semibold text-balance wrap-anywhere ${latest ? 'text-title text-ink' : 'text-lead text-ink-2'}`}>{talk.question}</p>
      {talk.calc ? (
        <div className={`mt-3 max-w-[36em] break-keep wrap-anywhere tabular-nums ${size} ${tone}`}>
          <p className="font-semibold">{formula}</p>
          {line && <p>{line}</p>}
          {note && <p className="mt-1 text-small text-muted">{note}</p>}
        </div>
      ) : (
        <p className={`mt-3 max-w-[36em] break-keep wrap-anywhere whitespace-pre-line ${size} ${tone}`}>{answerOf(talk)}</p>
      )}
      {talk.heard && !quiet && <p className="mt-3 text-small text-muted">{ASK.heard(heardText(talk.heard))}</p>}
      {found.map(({ key, title, docName, parts }) => (
        <div key={key} className="mt-2 max-w-[46em] text-small wrap-anywhere text-muted">
          <p>
            찾은 곳{' '}
            <button type="button" aria-pressed={pressed} onClick={onSelect} className={sourceButton}>
              {docName} &gt; {title}
            </button>
          </p>
          {/* 계산 답은 메뉴얼 문장을 이미 보였다 */}
          {!talk.calc &&
            parts
              .flatMap((part) => part.quotes)
              .map((quote, i) => (
                <p key={i} className="mt-1 break-keep">
                  근거 <span className="text-ink-2">{quote}</span>
                </p>
              ))}
        </div>
      ))}
      {talk.found && (
        <p className="mt-2 text-small text-muted">
          찾은 곳{' '}
          <button type="button" aria-pressed={pressed} onClick={onSelect} className={sourceButton}>
            {talk.found}
          </button>
        </p>
      )}
      {talk.step === 'none' && talk.id && <Leave key={talk.id} id={talk.id} question={talk.heard ?? talk.question} />}
      {latest && talk.choices.length > 0 && (
        <div className="mt-3.5 flex flex-wrap gap-2">
          {talk.choices.map((word) => (
            <button
              key={word}
              type="button"
              onClick={() => onAsk(word)}
              className={`h-8 cursor-pointer rounded-full border border-line-strong bg-surface px-3.5 text-body text-ink-2 hover:border-accent hover:bg-accent-soft hover:text-ink ${ds.focusRing}`}
            >
              {word}
            </button>
          ))}
        </div>
      )}
    </section>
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
