'use client'

import { useEffect, useState, type KeyboardEvent } from 'react'
import type { BitCatalog } from '@/components/erp/settings/useBitCatalog'
import type { FindAnswer } from '@/components/erp/settings/CodeLine'
import { ds } from '@/components/ui/classes'
import { checkInjections, INJECTION_TEXT_MAX, newInjection } from '@/lib/patients/injections'
import type { InjectionCode } from '@/types/patients'
import type { ListSource } from './useBitList'

// 비트 처방코드 찾기(specs/plan-count AC-14908.3, 승인 시안 docs/mockups/plan-count ?s=find, 그 밖의 글은 design.md '기본값').
// 치기를 멈추면 도우미에 묻는다(closing.findCodes). 물을 수 없으면 까닭을 보이고 적은 코드를 그대로 넣게 한다

/** 지난 1년에 쓴 코드와 횟수(closing.codes) */
export type UsedCode = { code: string; name: string | null; visits: number }

const ASK_DELAY_MS = 400
const ASK_MIN = 2
/** 한 번에 보이는 결과 수(도우미가 주는 한도와 같다) */
const MAX_HITS = 30

const HINT = '코드나 약 이름을 두 글자 넘게 넣으면 우리 병원 비트에서 찾아요.'
const WAITING = '찾는 중이에요'
const NONE = '비트에 없는 코드예요.'
const FAILED: Record<ListSource, string> = {
  bit: '비트에 물어보지 못했어요. 코드를 알면 그대로 넣어 주세요.',
  uis: '의사랑 처방코드를 적고 [그대로 넣기]를 눌러 주세요.',
}
const MORE = '더 있어요. 글자를 더 넣어 찾아 주세요.'
const AGAIN = '이미 넣은 코드예요.'

const same = (a: string, b: string) => a.toUpperCase() === b.toUpperCase()
const hasText = ({ code, name }: UsedCode, query: string) => `${code}\n${name ?? ''}`.toUpperCase().includes(query.toUpperCase())

export function InjectionCodeFinder({
  source = 'bit',
  find,
  waiting,
  used,
  have,
  onPick,
  onClose,
}: {
  source?: ListSource
  /** 비트에 묻기(useBitCatalog의 find). 물을 수 없으면 null */
  find: BitCatalog['find']
  /** 도우미를 찾는 중이라 아직 못 묻는다 */
  waiting: boolean
  /** 지난 1년에 쓴 코드. 아직 못 받았으면 null(횟수 없이 보인다) */
  used: readonly UsedCode[] | null
  have: readonly InjectionCode[]
  onPick(code: InjectionCode): void
  onClose(): void
}) {
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const query = text.trim()
  const answer = useAnswer(find, query)

  const asking = query.length >= ASK_MIN
  const error = answer !== null && 'error' in answer ? answer.error : null
  const failed = (find === null && !waiting) || error !== null
  const searching = asking && !failed && answer === null
  const found = answer !== null && 'codes' in answer ? answer.codes : []
  const inUsed = new Map((used ?? []).map((one) => [one.code.toUpperCase(), one]))
  // 비트 찾기는 지금 쓰는 코드만 준다. 지난 1년에 쓴 것 가운데 빠진 것을 뒤에 붙인다
  const extra = asking && !searching ? (used ?? []).filter((one) => hasText(one, query) && !found.some(({ code }) => same(code, one.code))) : []
  const all = [...found, ...extra]
  const rows = all.slice(0, MAX_HITS)
  const note = failed ? FAILED[source] : searching ? WAITING : asking && rows.length === 0 ? NONE : null

  const isIn = (code: string) => have.some((one) => same(one.code, code))
  function addTyped() {
    const code = query.toUpperCase()
    if (!code) return
    if (isIn(code)) return setProblem(AGAIN)
    // 코드 모양과 고칠 글은 [저장] 앞의 검사가 정한 것을 그대로 쓴다
    const checked = checkInjections([{ ...newInjection([]), label: code, codes: [{ code, name: '' }] }])
    if (!checked.ok) return setProblem(checked.text)
    onPick({ code, name: '' })
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    } else if (event.key === 'Enter' && failed) {
      event.preventDefault()
      addTyped()
    }
  }

  return (
    <div onKeyDown={onKeyDown}>
      <div className="mt-1.5 max-w-140 overflow-clip rounded-control border border-accent">
        <input
          type="text"
          data-spot="code"
          aria-label={source === 'bit' ? '코드나 약 이름으로 찾기' : '의사랑 처방코드'}
          autoComplete="off"
          autoFocus
          maxLength={INJECTION_TEXT_MAX}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setProblem(null)
          }}
          className="block h-8.5 w-full border-b border-line bg-surface px-3 text-small text-ink outline-hidden"
        />
        <div aria-live="polite">
          {note !== null && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-small text-ink-2">
              <p>{note}</p>
              {error !== null && <p className="text-caption">오류 번호 {error}</p>}
              {failed && (
                <button type="button" disabled={query === ''} onClick={addTyped} className={ds.button.secondarySmall}>
                  그대로 넣기
                </button>
              )}
            </div>
          )}
          {note === null && rows.length > 0 && <p className="sr-only">{rows.length}개를 찾았어요</p>}
        </div>
        {rows.length > 0 && (
          <ul className="max-h-55 list-none overflow-y-auto">
            {rows.map(({ code, name }) => {
              const visits = inUsed.get(code.toUpperCase())?.visits
              const tail = isIn(code) ? '넣었어요' : visits === undefined ? '' : `지난 1년 ${visits.toLocaleString('ko-KR')}번`
              return (
                <li key={code}>
                  <button
                    type="button"
                    disabled={isIn(code)}
                    onClick={() => onPick({ code, name: name ?? '' })}
                    className="grid w-full cursor-pointer grid-cols-[minmax(84px,max-content)_minmax(0,1fr)_auto] items-center gap-2 px-3 py-1.75 text-left text-small text-ink not-disabled:hover:bg-canvas disabled:cursor-default disabled:text-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                  >
                    <code className="font-sans font-semibold">{code}</code>
                    <span className="truncate">{name}</span>
                    <small className="text-caption text-muted">{tail}</small>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {problem !== null && (
        <p role="alert" className={`mt-1 ${ds.fieldError}`}>
          {problem}
        </p>
      )}
      {!failed && <p className="mt-1 text-caption text-muted">{all.length >= MAX_HITS ? MORE : HINT}</p>}
    </div>
  )
}

/** 답은 물은 글자와 함께 두어, 늦게 온 앞 질문의 답이 새 결과를 덮지 않는다 */
function useAnswer(find: BitCatalog['find'], text: string): FindAnswer | null {
  const [last, setLast] = useState<{ text: string; answer: FindAnswer } | null>(null)
  useEffect(() => {
    if (find === null || text.length < ASK_MIN) return
    let gone = false
    const timer = setTimeout(() => {
      void find(text).then((answer) => {
        if (!gone) setLast({ text, answer })
      })
    }, ASK_DELAY_MS)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [find, text])
  return last?.text === text ? last.answer : null
}
