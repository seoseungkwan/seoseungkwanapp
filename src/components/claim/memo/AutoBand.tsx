'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { josa } from '@/lib/calendar/josa'
import { askAnswered, askButtons, askQuestion, firstLine, fixedText, num, whyText } from '@/lib/precheck/memo/autoText'
import type { Ask, Change, FirstEval, MemoWarn } from '@/types/memoAuto'

// 청구 탭 메모 확인 단계의 메모 설정 띠(specs/memo-auto REQ-10711 AC-10711.4~.9, design.md 11-2 · 13절, 시안 docs/mockups/memo-auto ?s=first·few·changed·ask·warn).
// 띠 상태와 단추 콜백만 받는 그리기 부품이다: 읽기 · 저장 · 다시 점검은 부르는 쪽(useMemoAuto, TASK-8)이 한다. 글은 lib/precheck/memo/autoText 순수 함수로 만든다.
// 자리는 메모 칸 맨 위(단계 표시 아래 · 도구 줄 위, MemoPanel autoBand). 차례는 물음 → 경고 → 바뀐 것 → 처음 만듦(적음 띠는 그 자리).
// 색: 알림 · 물음 = 파랑(accent-soft), 경고만 주황(warning-soft) + ! 기호. 빨강은 띠에 쓰지 않는다(저장 실패 오류 카드만). PC 화면만 그린다

/** 되돌리기 결과(lib/storage/memoAuto revertMemoAuto, AC-10708.5): 됨 · 그 뒤 사람이 고침 · 이미 되돌림 · 값이 커서 못 되돌림 · 저장 실패(E-MEMO-AUTO-FAILED) */
export type RevertOutcome = 'ok' | 'changed' | 'done' | 'fixed' | 'failed'
/** 물음 답 결과(answerMemoAsk): 됨 · 이미 답함 · 저장 실패 */
export type AnswerOutcome = 'ok' | 'done' | 'failed'

/**
 * 띠 상태(design.md 11-1 `bands`). 만들기는 useMemoAuto가 한다.
 * asks = 띠에 둘 물음(답 안 한 것, 이번 화면에서 답한 것은 answer가 있다) · warns = 청구 기준 경고(last_eval.warns) ·
 * changed = 아직 안 본 저절로 바뀜(처음 만든 묶음 밖, 되돌렸으면 undone) · first = 아직 안 본 처음 만든 묶음과 그 숫자 · few = 지난 메모가 적어 만들지 못한 때의 메모 수
 */
export type AutoBandState = {
  asks: Ask[]
  warns: MemoWarn[]
  changed: Change[]
  first: { eval: FirstEval; changes: Change[] } | null
  few: number | null
}

/** 적음 띠가 있으면 지금의 기본 문구 띠를 숨긴다(AC-10711.5, MemoPanel hideDefaultBand) */
export function hidesDefaultBand(state: AutoBandState | null): boolean {
  return state !== null && state.few !== null && state.first === null
}

/** 펼친 띠의 줄은 4줄까지(design.md 11-2) */
const SHOWN = 4
const SETTINGS_HREF = '/settings?ptab=auto'
const SETTINGS_NAME = '설정 › 병원 문구 › 저절로 바뀐 것'
const NOT_REVERTED = '그 뒤에 이 칸을 고쳐서 되돌리지 않았어요.'

// 띠 모양(시안 .mband · .mb-head · .row4 · .row3 · .mb-foot을 토큰으로)
const BAND = 'min-w-0 rounded-control border border-line bg-surface'
const HEAD = 'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control px-4 py-2 text-small text-ink'
const HEAD_BLUE = `${HEAD} bg-accent-soft`
const HEAD_WARN = `${HEAD} bg-warning-soft`
const HEAD_TEXT = 'min-w-0 flex-1 basis-96'
const SUB = 'block text-caption text-ink-2'
const ROW4 = 'grid grid-cols-[210px_minmax(0,1fr)_200px_168px] items-start gap-x-4 gap-y-1 border-b border-line px-4 py-3 text-small last:border-b-0'
const ROW3 = 'grid grid-cols-[210px_minmax(0,1fr)_260px] items-start gap-x-4 gap-y-1 border-b border-line px-4 py-3 text-small last:border-b-0'
const FOOT = 'border-t border-line bg-canvas px-4 py-2 text-caption text-muted'
const LINK = 'font-medium text-accent-strong underline-offset-3 hover:underline'
const DONE = 'text-right text-caption text-ink-2'

/** 띠 기호(시안 I.tune · I.help · I.warn · I.info 그대로, 24 칸). 늘 꾸밈이고 색은 놓는 자리가 정한다 */
const GLYPHS = {
  tune: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.2a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.6" />
      <path d="M12 17h.01" />
    </>
  ),
  warn: (
    <>
      <path d="M12 3.5 2.5 20h19L12 3.5z" />
      <path d="M12 10v4.5M12 17.2h.01" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.8h.01" />
    </>
  ),
} as const
function Glyph({ name, className }: { name: keyof typeof GLYPHS; className: string }) {
  return (
    <svg
      aria-hidden="true"
      data-icon={name}
      className={`shrink-0 ${className}`}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {GLYPHS[name]}
    </svg>
  )
}

const SettingsLink = () => (
  <Link href={SETTINGS_HREF} className={LINK}>
    {SETTINGS_NAME}
  </Link>
)

/** 틀 글의 {…} 칸은 파란 글자(AC-10711.6, design.md 11-2) */
function Template({ text }: { text: string }) {
  return text.split(/(\{[^{}]+\})/).map((part, index) =>
    /^\{[^{}]+\}$/.test(part) ? (
      <span key={index} className="font-semibold text-accent">
        {part}
      </span>
    ) : (
      part
    ),
  )
}

/** 첫 문장만 굵게(시안 .mb-head .t b). 글 전체는 그대로다 */
function Lead({ text }: { text: string }) {
  const cut = text.indexOf('. ') + 1
  if (cut <= 0) return <b className="font-semibold">{text}</b>
  return (
    <>
      <b className="font-semibold">{text.slice(0, cut)}</b>
      {text.slice(cut)}
    </>
  )
}

type RowState = 'busy' | 'ok' | 'changed' | 'fixed' | 'failed'
type AskState = { busy: true } | { pick: 'a' | 'b' } | { failed: true }

/** 바뀜 한 줄(무엇 · 전 → 뒤 · 근거 · [되돌리기], 시안 changeRow) */
function ChangeRow({ change, state, onRevert }: { change: Change; state: RowState | undefined; onRevert(): void }) {
  const reverted = change.undone !== undefined || state === 'ok'
  const why = whyText(change)
  let act: ReactNode
  if (reverted) {
    act = (
      <p role="status" className={DONE}>
        <b className="block font-semibold text-ink">되돌렸어요</b>다시 배우지 않아요
      </p>
    )
  } else if (state === 'changed') {
    act = <p className={DONE}>{NOT_REVERTED}</p>
  } else if (change.fixed || state === 'fixed') {
    act = <p className={DONE}>{fixedText}</p>
  } else {
    const busy = state === 'busy'
    act = (
      <button type="button" className={ds.button.secondarySmall} aria-busy={busy || undefined} onClick={() => !busy && onRevert()}>
        되돌리기
      </button>
    )
  }
  return (
    <li className="flex flex-col">
      <div className={ROW4}>
        <div className="min-w-0">
          <span className="block text-caption text-muted">{change.label}</span>
          <b className={`font-semibold wrap-anywhere ${reverted ? 'text-muted' : 'text-ink'}`}>{change.what}</b>
        </div>
        <div className="grid min-w-0 grid-cols-[22px_minmax(0,1fr)] gap-x-1.5 gap-y-0.5">
          <span className="text-caption text-muted">전</span>
          <span data-part="before" className="wrap-anywhere text-ink-2">
            <Template text={change.before} />
          </span>
          <span className="text-caption text-muted">뒤</span>
          <span data-part="after" className={`wrap-anywhere ${reverted ? 'text-muted line-through' : 'text-ink'}`}>
            <Template text={change.after} />
          </span>
          {change.ex && <span className="col-start-2 text-caption text-muted">{change.ex}</span>}
        </div>
        <div className={reverted ? 'text-muted' : 'text-ink-2'}>
          {why.text && <span className="block">{why.text}</span>}
          {why.sub && <span className="block text-caption text-muted">{why.sub}</span>}
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">{act}</div>
      </div>
      {state === 'failed' && !reverted && (
        <div className="px-4 pb-3">
          <ErrorCard code="E-MEMO-AUTO-FAILED" />
        </div>
      )}
    </li>
  )
}

/** 물음 한 줄(종류 · 이름 · 물음 글 · 단추 둘, 시안 askRow). 단추는 둘 다 보조 단추다 */
function AskRow({ ask, state, onAnswer }: { ask: Ask; state: AskState | undefined; onAnswer(pick: 'a' | 'b'): void }) {
  const picked = ask.answer ?? (state && 'pick' in state ? state.pick : undefined)
  const answered = picked ? askAnswered({ ...ask, answer: picked }) : null
  const question = askQuestion(ask)
  const [a, b] = askButtons(ask)
  const busy = state !== undefined && 'busy' in state
  // hand 물음: [고친 대로 바꾸기] = b(직원 고침) · [그대로] = a(지금 설정)
  const picks: ['a' | 'b', string][] = ask.kind === 'hand' ? [['b', a], ['a', b]] : [['a', a], ['b', b]]
  return (
    <li className="flex flex-col">
      <div className={ROW3}>
        <div className="min-w-0">
          <span className="block text-caption text-muted">{ask.label}</span>
          <b className="font-semibold wrap-anywhere text-ink">{ask.what}</b>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="wrap-anywhere text-ink">{question.text}</p>
          <p className="text-caption text-muted">{question.note}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">
          {answered ? (
            <p role="status" className="text-right text-caption text-positive">
              <b className="block font-semibold">{answered.head}</b>
              {answered.text}
            </p>
          ) : (
            picks.map(([pick, label]) => (
              <button key={pick} type="button" className={ds.button.secondarySmall} aria-busy={busy || undefined} onClick={() => !busy && onAnswer(pick)}>
                {label}
              </button>
            ))
          )}
        </div>
      </div>
      {state !== undefined && 'failed' in state && (
        <div className="px-4 pb-3">
          <ErrorCard code="E-MEMO-AUTO-FAILED" />
        </div>
      )}
    </li>
  )
}

/** '이 병원 {target} 메모엔 {need}이/가 없어요. …'(AC-10711.8) */
function warnLine(warn: MemoWarn): string {
  return `이 병원 ${warn.target} 메모엔 ${warn.need}${josa(warn.need, '이/가')} 없어요. 심사 때 물을 수 있어요. 메모는 병원에서 써 온 대로 둬요.`
}

export function AutoBand({
  state,
  onRevert,
  onAnswer,
  onClose,
}: {
  state: AutoBandState
  /** [되돌리기](AC-10711.4 · .6): 그 바뀜 번호. 되면 부르는 쪽이 다시 점검한다 */
  onRevert(id: string): Promise<RevertOutcome>
  /** 물음 답(AC-10711.7): split은 고른 쪽, hand는 [고친 대로 바꾸기] = 'b' · [그대로] = 'a' */
  onAnswer(id: string, pick: 'a' | 'b'): Promise<AnswerOutcome>
  /** [닫기](AC-10711.4 · .6): 그 띠의 바뀜 번호를 본 것으로 적는다 */
  onClose(ids: string[]): void
}) {
  const [open, setOpen] = useState<{ first: boolean; changed: boolean }>({ first: false, changed: false })
  const [closed, setClosed] = useState<{ first: boolean; changed: boolean }>({ first: false, changed: false })
  const [rows, setRows] = useState<Readonly<Record<string, RowState>>>({})
  const [asks, setAsks] = useState<Readonly<Record<string, AskState>>>({})

  const revert = async (id: string) => {
    if (rows[id] === 'busy') return
    setRows((now) => ({ ...now, [id]: 'busy' }))
    let outcome: RevertOutcome
    try {
      outcome = await onRevert(id)
    } catch {
      outcome = 'failed'
    }
    setRows((now) => ({ ...now, [id]: outcome === 'done' ? 'ok' : outcome }))
  }
  const answer = async (id: string, pick: 'a' | 'b') => {
    const now = asks[id]
    if (now && 'busy' in now) return
    setAsks((all) => ({ ...all, [id]: { busy: true } }))
    let outcome: AnswerOutcome
    try {
      outcome = await onAnswer(id, pick)
    } catch {
      outcome = 'failed'
    }
    setAsks((all) => ({ ...all, [id]: outcome === 'failed' ? { failed: true } : { pick } }))
  }
  const close = (which: 'first' | 'changed', changes: readonly Change[]) => {
    onClose(changes.map((item) => item.id))
    setClosed((now) => ({ ...now, [which]: true }))
  }

  const changed = state.changed.filter((item) => item.kind !== 'reset')
  const bands: ReactNode[] = []
  let toastShown = false
  const toast = () => {
    if (toastShown) return
    toastShown = true
    bands.push(
      <p key="closed" role="status" className="rounded-control border border-line bg-canvas px-3 py-1.5 text-small text-ink-2">
        띠를 닫았어요. 바뀐 것은 <SettingsLink />
        에서 다시 볼 수 있어요.
      </p>,
    )
  }

  // 물음(AC-10711.7): 닫기 없이 늘 펼쳐 둔다
  if (state.asks.length > 0) {
    const left = state.asks.filter((ask) => !ask.answer && !(asks[ask.id] && 'pick' in asks[ask.id]!)).length
    bands.push(
      <section key="asks" aria-label="메모 설정 물음" className={BAND}>
        <div className={`${HEAD_BLUE} rounded-b-none`}>
          <Glyph name="help" className="text-accent-strong" />
          <p className={HEAD_TEXT}>
            <b className="font-semibold">{`메모 설정을 정해 주세요 · ${left > 0 ? `물음 ${left}개` : '다 정했어요'}`}</b>
            <span className={SUB}>답하기 전에도 메모는 만들어져요. 이 띠는 정할 때까지 남아요.</span>
          </p>
        </div>
        <ul className="border-t border-line">
          {state.asks.map((ask) => (
            <AskRow key={ask.id} ask={ask} state={asks[ask.id]} onAnswer={(pick) => void answer(ask.id, pick)} />
          ))}
        </ul>
      </section>,
    )
  }

  // 청구 기준 경고(AC-10711.8): 경고마다 주황 띠
  state.warns.forEach((warn, index) => {
    bands.push(
      <section key={`warn-${index}`} aria-label="청구 기준 경고" className={BAND}>
        <div className={HEAD_WARN}>
          <Glyph name="warn" className="text-warning" />
          <p className={HEAD_TEXT}>
            <Lead text={warnLine(warn)} />
            <span className={SUB}>{`근거: 점검 규칙 ‘${warn.title}’ · 지난 ${warn.code} 메모 ${num(warn.n)}건 중 ${num(warn.k)}건에 있어요.`}</span>
          </p>
          <Link href={SETTINGS_HREF} className={ds.button.secondarySmall}>
            설정 열기
          </Link>
        </div>
      </section>,
    )
  })

  // 바뀐 것(AC-10711.6)
  if (changed.length > 0) {
    if (closed.changed) toast()
    else {
      const isOpen = open.changed
      bands.push(
        <section key="changed" aria-label="바뀐 메모 설정" className={BAND}>
          <div className={`${HEAD_BLUE} ${isOpen ? 'rounded-b-none' : ''}`}>
            <Glyph name="tune" className="text-accent-strong" />
            <p className={HEAD_TEXT}>
              <Lead text={`이번 불러오기부터 메모 설정 ${num(changed.length)}개가 바뀌었어요. 직원이 여러 번 똑같이 고친 것을 넣었어요. 넣어서 그대로 나오는 메모가 줄지 않을 때만 넣어요.`} />
            </p>
            <span className="flex gap-1.5">
              <button type="button" className={ds.button.secondarySmall} aria-expanded={isOpen} onClick={() => setOpen((now) => ({ ...now, changed: !now.changed }))}>
                {isOpen ? '접기' : '바뀐 것 보기'}
              </button>
              <button type="button" className={ds.button.secondarySmall} onClick={() => close('changed', changed)}>
                닫기
              </button>
            </span>
          </div>
          {isOpen && (
            <>
              <ul className="border-t border-line">
                {changed.slice(0, SHOWN).map((item) => (
                  <ChangeRow key={item.id} change={item} state={rows[item.id]} onRevert={() => void revert(item.id)} />
                ))}
              </ul>
              <p className={FOOT}>
                되돌리면 바로 전 글로 돌아가고, 그 고침은 다시 배우지 않아요. 지난 기록은 <SettingsLink />에 있어요.
              </p>
            </>
          )}
        </section>,
      )
    }
  }

  // 처음 만듦(AC-10711.4) · 적음(AC-10711.5): 같은 자리
  if (state.first && state.first.changes.length > 0) {
    const first = state.first
    if (closed.first) toast()
    else {
      const isOpen = open.first
      const more = first.changes.length - SHOWN
      bands.push(
        <section key="first" aria-label="처음 만든 메모 설정" className={BAND}>
          <div className={`${HEAD_BLUE} ${isOpen ? 'rounded-b-none' : ''}`}>
            <Glyph name="tune" className="text-accent-strong" />
            <p className={HEAD_TEXT}>
              <Lead text={firstLine(first.eval)} />
            </p>
            <span className="flex gap-1.5">
              <button type="button" className={ds.button.secondarySmall} aria-expanded={isOpen} onClick={() => setOpen((now) => ({ ...now, first: !now.first }))}>
                {isOpen ? '접기' : '바뀐 것 보기'}
              </button>
              <button type="button" className={ds.button.secondarySmall} onClick={() => close('first', first.changes)}>
                닫기
              </button>
            </span>
          </div>
          {isOpen && (
            <>
              <ul className="border-t border-line">
                {first.changes.slice(0, SHOWN).map((item) => (
                  <ChangeRow key={item.id} change={item} state={rows[item.id]} onRevert={() => void revert(item.id)} />
                ))}
              </ul>
              <p className={FOOT}>
                {more > 0 ? `그 밖에 ${num(more)}개를 더 만들었어요. ` : ''}모두 보기: <SettingsLink /> · 되돌리면 기본 문구로 돌아가고, 다시 배우지 않아요.
              </p>
            </>
          )}
        </section>,
      )
    }
  } else if (state.few !== null) {
    bands.push(
      <section key="few" aria-label="메모 설정 알림" className={BAND}>
        <div className={HEAD_BLUE}>
          <Glyph name="info" className="text-accent-strong" />
          <p className={HEAD_TEXT}>
            <Lead text={`지난 메모가 적어(${num(state.few)}건) 설정을 만들지 못했어요. 처음 질문으로 맞춰 주세요.`} />
            <span className={SUB}>지금 메모는 기본 문구로 만들었어요. 메모 든 진료가 30건 넘게 모이면 다음 불러오기 때 다시 만들어 봐요.</span>
          </p>
          <Link href="/settings/first-run" className={ds.button.primarySmall}>
            처음 질문 하기
          </Link>
        </div>
      </section>,
    )
  }

  if (bands.length === 0) return null
  return <div className="flex min-w-0 flex-col gap-2">{bands}</div>
}
