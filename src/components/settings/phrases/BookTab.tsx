'use client'

import { Fragment, useId, useMemo, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { josa } from '@/lib/calendar/josa'
import { MEMO_BOOK_LIMITS, type MemoBook, type MemoBookGroup } from '@/types/memoBook'

// 설정 › 병원 문구 › [지난 메모](memo-book REQ-10504, design.md 6-3, 시안 docs/mockups/memo-book). 그 의원이 비트에 써 온 청구 메모(같은 글 2명 이상 · 누구 · 언제 없이)를
// 처방 묶음마다 보인다. 서버 · Worker를 부르지 않는다(읽기는 HospitalPhrases가 readMemoBook으로 하고 상태만 받는다).
// 메모 글은 React 글자로만 그린다(HTML 아님, 줄바꿈 그대로). 찾기 · 차례 · 더 보기는 이 화면 상태뿐이다.
// [이 코드 문구 고치기]는 묶음의 첫 코드로 처방코드 묶음을 열게 부르는 쪽에 알린다(AC-10504.5)

/** 지난 메모 읽기 상태: 읽는 중 · 실패 · 올라온 장 없음(장 모양이 틀린 것도) · 읽음 */
export type BookState = { kind: 'loading' } | { kind: 'failed' } | { kind: 'none' } | { kind: 'ready'; book: MemoBook; updatedAt: string }

/** 처음에 보이는 묶음 수 · 묶음마다 보이는 글 수 */
const GROUPS_FIRST = 10
const MEMOS_FIRST = 6
const NO_CODE = '늘 함께 나온 처방이 없는 메모'
const SORTS = [
  { key: 'used', label: '많이 쓴 차례' },
  { key: 'code', label: '코드 차례' },
] as const
type Sort = (typeof SORTS)[number]['key']

const count = (value: number) => value.toLocaleString('ko-KR')

// 올라온 때: 한국 시각 M월 D일 HH:mm(h23: 자정은 00시)
const UPLOADED_AT = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
function uploadedText(updatedAt: string): string | null {
  const at = new Date(updatedAt)
  if (Number.isNaN(at.getTime())) return null
  const parts = Object.fromEntries(UPLOADED_AT.formatToParts(at).map((part) => [part.type, part.value]))
  const two = (value: string | undefined) => String(Number(value ?? 0)).padStart(2, '0')
  return `${Number(parts.month)}월 ${Number(parts.day)}일 ${two(parts.hour)}:${two(parts.minute)}`
}

/** 묶음 이름(화면 읽기 · 카드 이름): 코드 사이 ' + ', 빈 열쇠면 '늘 함께 나온 처방이 없는 메모' */
const groupName = (group: MemoBookGroup) => (group.codes.length === 0 ? NO_CODE : group.codes.map((code) => code.c).join(' + '))
const groupKey = (group: MemoBookGroup) => group.codes.map((code) => code.c).join('+')
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
/** 코드 차례: 첫 코드 차례, 같으면 열쇠 차례. 빈 열쇠 묶음은 맨 뒤 */
function byCode(a: MemoBookGroup, b: MemoBookGroup): number {
  if (a.codes.length === 0 || b.codes.length === 0) return (a.codes.length === 0 ? 1 : 0) - (b.codes.length === 0 ? 1 : 0)
  return order(a.codes[0].c, b.codes[0].c) || order(groupKey(a), groupKey(b))
}
/** 찾기: 코드 · 이름 · 메모 글에 그 글(대소문자 무시)이 든 묶음 */
const matches = (group: MemoBookGroup, words: string) => [...group.codes.flatMap((code) => [code.c, code.n]), ...group.memos.map((memo) => memo.t)].some((text) => text.toLowerCase().includes(words))

const th = 'h-10 whitespace-nowrap border-b border-line px-4 text-left font-medium text-muted'
const thNum = 'h-10 w-22 whitespace-nowrap border-b border-line px-4 text-right font-medium text-muted'
const td = 'border-b border-line px-4 py-2 align-top'
const tdNum = 'w-22 border-b border-line px-4 py-2 text-right align-top tabular-nums text-ink'

function GroupCard({ group, onOpenCode }: { group: MemoBookGroup; onOpenCode(code: string): void }) {
  const [allMemos, setAllMemos] = useState(false)
  const memos = allMemos ? group.memos : group.memos.slice(0, MEMOS_FIRST)
  const hidden = group.memos.length - memos.length
  return (
    <section aria-label={groupName(group)} className="overflow-clip rounded-control border border-line">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-canvas px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {group.codes.length === 0 ? (
            <span className="font-semibold text-ink">{NO_CODE}</span>
          ) : (
            group.codes.map((code, index) => (
              <Fragment key={code.c}>
                {index > 0 && <span className="text-muted">+</span>}
                <span className="font-semibold tabular-nums text-ink">{code.c}</span>
                {code.n && <span className="text-caption text-muted">{code.n}</span>}
              </Fragment>
            ))
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="whitespace-nowrap text-small text-ink-2">
            메모 있는 진료 <b className="font-semibold text-ink">{count(group.v)}</b>번 · 환자 {count(group.p)}명
          </span>
          {group.codes.length > 0 && (
            <button type="button" className={ds.button.secondarySmall} onClick={() => onOpenCode(group.codes[0].c)}>
              이 코드 문구 고치기
            </button>
          )}
        </div>
      </div>
      <div className={ds.table.wrap}>
        <table className={ds.table.table}>
          <thead>
            <tr>
              <th className={th}>메모 글</th>
              <th className={thNum}>진료</th>
              <th className={thNum}>환자</th>
            </tr>
          </thead>
          <tbody>
            {memos.map((memo) => (
              <tr key={memo.t} className="last:*:border-b-0">
                <td className={td}>
                  <div className="whitespace-pre-wrap break-words font-mono text-small text-ink">{memo.t}</div>
                </td>
                <td className={tdNum}>{count(memo.v)}</td>
                <td className={tdNum}>{count(memo.p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hidden > 0 && (
        <div className="border-t border-line px-4 py-2">
          <button type="button" className={ds.button.secondarySmall} onClick={() => setAllMemos(true)}>
            {`${count(hidden)}개 더 보기`}
          </button>
        </div>
      )}
      {group.extra > 0 && <p className="border-t border-line px-4 py-2 text-caption text-muted">{`많이 쓴 글만 보여요 · 나머지 ${count(group.extra)}개`}</p>}
      {group.once.k > 0 && (
        <p className="border-t border-dashed border-line px-4 py-2 text-caption text-muted">{`한 명에게만 쓴 메모 ${count(group.once.k)}개 · 진료 ${count(group.once.v)}번 (글은 보이지 않아요)`}</p>
      )}
    </section>
  )
}

function BookView({ book, updatedAt, viewingName, onOpenCode }: { book: MemoBook; updatedAt: string; viewingName: string | null; onOpenCode(code: string): void }) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('used')
  const [allGroups, setAllGroups] = useState(false)
  const searchId = useId()
  const words = query.trim().toLowerCase()
  const groups = useMemo(() => {
    const found = words ? book.groups.filter((group) => matches(group, words)) : book.groups
    return sort === 'code' ? [...found].sort(byCode) : found
  }, [book.groups, words, sort])
  const shown = allGroups ? groups : groups.slice(0, GROUPS_FIRST)
  const uploaded = uploadedText(updatedAt)

  return (
    <div className="flex flex-col gap-3">
      <p className="text-small text-ink-2">
        {viewingName
          ? `${viewingName}${josa(viewingName, '이/가')} 비트에 써 온 청구 메모예요. 이름·차트번호·날짜는 없고, 환자 2명 이상에게 쓴 글만 보여요.`
          : '우리 의원이 비트에 써 온 청구 메모예요. 이름·차트번호·날짜는 없고, 환자 2명 이상에게 쓴 글만 보여요.'}
      </p>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-small text-ink-2">
        <span>
          진료 기간{' '}
          <b className="font-semibold text-ink">
            {book.from} ~ {book.to}
          </b>
        </span>
        <span>
          메모 있는 진료 <b className="font-semibold text-ink">{count(book.memoVisits)}</b>번 · 처방 묶음 <b className="font-semibold text-ink">{book.groups.length}</b>개
        </span>
        <span>{`${book.focusFrom} ~ ${book.focusTo}에 온 환자`}</span>
        {uploaded && <span className="text-caption text-muted">{`${uploaded}에 올라옴`}</span>}
      </div>
      {book.extraGroups > 0 && <p className="text-small text-muted">{`많이 쓴 ${MEMO_BOOK_LIMITS.groups}묶음만 보여요 · 나머지 ${count(book.extraGroups)}묶음`}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={searchId} className="sr-only">
          코드나 메모 글로 찾기
        </label>
        <input id={searchId} className={`${ds.input} max-w-80`} autoComplete="off" placeholder="코드나 메모 글로 찾기" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div role="group" aria-label="차례" className={ds.segment.group}>
          {SORTS.map((item) => {
            const on = item.key === sort
            return (
              <button key={item.key} type="button" aria-pressed={on} className={`${ds.segment.button} ${on ? ds.segment.on : ds.segment.off}`} onClick={() => setSort(item.key)}>
                {item.label}
              </button>
            )
          })}
        </div>
      </div>
      {shown.map((group) => (
        <GroupCard key={groupKey(group) || NO_CODE} group={group} onOpenCode={onOpenCode} />
      ))}
      {groups.length > shown.length && (
        <div>
          <button type="button" className={ds.button.secondary} onClick={() => setAllGroups(true)}>
            {`처방 묶음 ${count(groups.length - shown.length)}개 더 보기`}
          </button>
        </div>
      )}
    </div>
  )
}

export function BookTab({ state, viewingName, onRetry, onOpenCode }: { state: BookState; viewingName: string | null; onRetry(): void; onOpenCode(code: string): void }) {
  if (state.kind === 'loading') return <p className="text-small text-muted">지난 메모를 읽는 중이에요…</p>
  if (state.kind === 'failed') {
    return (
      <div className="flex flex-col items-start gap-2">
        <ErrorCard code="E-MEMO-BOOK-FAILED" />
        <button type="button" className={ds.button.secondarySmall} onClick={onRetry}>
          다시 불러오기
        </button>
      </div>
    )
  }
  if (state.kind === 'none') {
    return (
      <div className="flex flex-col items-center gap-1.5 rounded-control border border-dashed border-line-strong px-6 py-8 text-center">
        <p className="text-body font-semibold text-ink">아직 올라온 메모가 없어요.</p>
        <p className="text-small text-ink-2">{viewingName ? '이 의원 PC에서 청구 탭 [자료 불러오기]를 하면 지난 12개월 메모가 올라와요.' : '청구 탭에서 [자료 불러오기]를 하면 지난 12개월 메모가 올라와요.'}</p>
      </div>
    )
  }
  return <BookView book={state.book} updatedAt={state.updatedAt} viewingName={viewingName} onOpenCode={onOpenCode} />
}
