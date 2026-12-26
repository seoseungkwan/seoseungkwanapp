import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { ChartLine, ChartLineKind, DrugHoleUse, HoleChoice, HoleDrug, MemoTableRow, RxRow, TargetRow, VisitDxLine } from '@/types/precheck'
import { dayLabel } from '../dateList'
import { dxRole } from './dxRole'
import { LEFT_GROUPS } from './leftGroups'
import { RowTags, type ListGroup } from './MemoList'

// 오른쪽 고른 환자 상세(memo-split REQ-3105, 승인 시안 4의 .detail). 머리 → 단추 줄(초록 복사·상태 줄) → 우리 메모 | 비트 메모 두 칸 → 증상·처방 표.
// 줄은 props로만 받는다. 어느 상태 줄인지(CopyStatus)·단추를 막을지는 화면(MemoPanel·memoSplit)이 정하고 여기는 그대로 그린다.
// 알림은 떠 사라지는 알림 대신 단추 줄 맨 아래 상태 줄 한 곳이다. 기호는 글자와 같이 쓰고, 완료·복사 실패의 기호는 공용 Icon(check·x)이다(ui-90 AC-408.2)
// claim-learn(시안 ?s=memo·why): 우리 메모의 빈칸([… 확인]) 자리에 후보 단추(AC-9307.2·AC-9307.3) · 머리 [왜 이렇게?](출처 표는 화면이 그려 넘기고 증상·처방 칸 자리에 선다, AC-9306.1) ·
// 메모 칸 아래 저절로 학습 띠(화면이 그려 넘김, AC-9301.1)·학습 노란 줄(AC-9302.6)·하루 두 번 빨간 줄(AC-9309.1) · 설정 바뀜 상태 줄(AC-9314.1)
// claim-memo-tune(시안 ?s=holes·drug): 빈칸 단추 안 꼬리표(hints) · [회차 확인]·[레벨 확인]에도 [직접 쓰기] · [약 확인: 이름]의 [넣기]·[{시술}에 넣기]·[빼기](누르면 위로 알리기만 한다)
// claim-memo-tune 11-29 저녁(시안 ?s=directedit·directedit-open·copiednext, design.md 12절): 고치는 칸을 여는 단추는 없고 우리 메모 칸을 누르면(Enter도) 누른 글자 자리에서 연다 ·
// Esc는 반영하고 닫은 뒤 칸에 초점 · 고치는 중 초록 단추는 고친 글로 onCopy(text) · 복사가 되어 옮겨 온 사람의 '앞 사람 복사함' 상태 줄(copiedNext)

/** 상태 줄 하나(AC-3103.2~AC-3103.8·AC-3104.6, claim-memo-tune AC-9418.3). 고르는 차례는 memoSplit.copyStatus가 정한다 */
export type CopyStatus = 'editing' | 'failed' | 'failedAgain' | 'reopened' | 'mark' | 'none' | 'locked' | 'stuck' | 'stale' | 'copiedNext' | 'copied' | 'done' | 'ready'

type Line = { tone: string; sign?: 'check' | 'x' | '!'; lead?: string; text: string; role?: 'alert' | 'status' }
/**
 * 기본(ready)은 상태 줄이 없다(claim-memo-fit AC-4804.1). 다른 상태의 글·색·기호는 그대로(AC-4804.2).
 * 앞 사람 복사함(copiedNext)만 복사한 사람 이름을 받는 줄이다(claim-memo-tune AC-9418.3, copied와 같은 모양)
 */
const STATUS: Record<Exclude<CopyStatus, 'ready' | 'copiedNext'>, Line> & { copiedNext(name: string): Line } = {
  editing: { tone: 'text-muted', text: '우리 메모를 고치는 중이에요. 칸 밖을 누르면 반영돼요.' },
  locked: { tone: 'text-muted', text: '입력 중에는 복사할 수 없어요.' },
  stuck: { tone: 'text-muted', text: '저장이 막혀 있는 동안에는 복사할 수 없어요.' },
  // 설정 바뀜 띠가 떠 있다: [비트에 입력] 옆 글과 같다(claim-learn AC-9314.1)
  stale: { tone: 'text-muted', text: '[다시 점검]을 누른 뒤에 눌러 주세요.' },
  failed: { tone: 'text-negative', sign: 'x', lead: '복사하지 못했어요.', text: '완료로 바뀌지 않았어요. 다시 눌러 주세요.', role: 'alert' },
  failedAgain: { tone: 'text-negative', sign: 'x', lead: '다시 복사하지 못했어요.', text: '완료는 그대로예요. 다시 눌러 주세요.', role: 'alert' },
  reopened: { tone: 'text-warning', sign: '!', lead: '메모를 고쳐서 완료가 풀렸어요.', text: '고친 메모를 다시 복사(완료)해 주세요.' },
  mark: { tone: 'text-warning', sign: '!', lead: '확인 표시가 남아 있어 복사할 수 없어요.', text: '우리 메모를 눌러 표시를 지운 뒤 눌러 주세요.' },
  none: { tone: 'text-muted', text: '우리 메모가 없어 복사할 게 없어요.' },
  copiedNext: (name) => ({ tone: 'text-positive', sign: 'check', lead: `${name} 메모를 복사했고 완료했어요.`, text: '비트 메모 칸에 붙여 넣으세요.', role: 'status' }),
  copied: { tone: 'text-positive', sign: 'check', lead: '복사했고 완료했어요.', text: '비트 메모 칸에 붙여 넣으세요.', role: 'status' },
  done: { tone: 'text-positive', sign: 'check', lead: '완료한 환자예요.', text: '다시 복사해도 완료는 그대로예요.' },
}

/** 입력 기록의 마지막 상태(AC-3105.3, 메모 표 AC-018.1의 글 그대로). 완료는 머리의 상태 표가 말한다 */
const JOURNAL_TEXT: Record<string, string> = { check: '확인 필요', skipped: '건너뜀', skippedByHand: '직접 확인', writing: '쓰다 멈춤', writeUnconfirmed: '쓰다 멈춤' }
/** 증상 줄 이름표(메모 분석의 줄 종류, AC-2602.1)와 처방 종류 이름(AC-2602.2). 표에는 바탕색이 없다(AC-3105.5) */
const LINE_LABEL: Record<ChartLineKind, string> = { subj: '호소', exam: '검사', dx: '진단', img: '영상', proc: '시술', rx: '처치', plan: '계획' }
const RX_LABEL: Record<RxRow['kind'], string> = { proc: '시술', drug: '약제', other: '기타' }

const kbd = 'inline-block min-w-4.5 rounded-control border border-b-2 px-1 text-center font-sans text-caption font-semibold'
const kbdPlain = `${kbd} border-line-strong bg-surface text-ink-2`
const kbdOnGreen = `${kbd} border-surface/55 bg-surface/20`
// 초록 복사 단추(시안 .btn.go): ds 단추와 같은 틀에 positive 바탕·흰 글자
const copyButton = `inline-flex h-9 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-control border border-positive bg-positive px-4 text-body font-semibold text-surface transition not-disabled:active:translate-y-px disabled:cursor-not-allowed disabled:opacity-40 max-md:h-11 ${ds.focusRing}`
// 단추 상자의 그 밖의 단추: lg 이상은 복사 단추 아래 줄에 나란히 나눠 선다(AC-4803.4)
const sideButton = `${ds.button.secondarySmall} lg:flex-1`
/** 증상 · 상병 · 처방 표의 모양. 태블릿(PhoneDesk)의 처방 표가 같이 쓴다 */
export const secTitle = 'text-small font-semibold text-ink'
export const secCount = 'text-caption font-normal text-muted'
// lg 이상은 표가 칸 안에서 따로 스크롤된다: 테두리는 감싸개가 갖고(표는 lg:border-0) 처방 표 머리는 위에 붙는다(AC-4803.5·AC-4803.6)
export const table = 'w-full table-fixed border-collapse border border-line text-small lg:border-0'
export const tableBox = 'lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:border lg:border-line'
export const th = 'whitespace-nowrap border-b border-line bg-canvas px-2 py-1 text-left text-caption font-medium text-muted lg:sticky lg:top-0 lg:z-1'
export const td = 'border-t border-line px-2 py-1 align-top'
const kindCell = (proc: boolean) => `${td} whitespace-nowrap text-caption ${proc ? 'font-semibold text-ink' : 'text-muted'}`
export const note = 'text-caption text-muted'
/** 빈칸 표시(시안 .hole): 점선 노란 테두리 · 노란 바탕 · 굵은 작은 글. 후보 단추는 그 안에 */
const hole = 'mx-0.5 inline-flex flex-wrap items-center gap-1 rounded-control border border-dashed border-warning bg-warning-soft px-1 align-middle text-caption font-semibold text-warning'
const holeButton = `inline-flex h-5 cursor-pointer items-center gap-1 rounded-control border border-line-strong bg-surface px-1.5 text-caption font-semibold text-ink-2 hover:bg-canvas ${ds.focusRing}`
/** 단추 안 작은 꼬리표(시안 .hb .hint): 파란 바탕·진한 파란 글 */
const holeHint = 'whitespace-nowrap rounded-control bg-accent-soft px-1 text-caption font-semibold text-accent-strong'
/**
 * 메모 글의 빈칸: '[… 확인]'과 '[약 확인: 이름]'. lib/precheck/memo/learn.ts HOLE(Worker holeChoices의 차례)과 글자까지 같다(claim-memo-tune design.md 4-1).
 * NARROW는 claim-learn 모양('확인]'으로 끝남)이다: [약 확인: 이름]은 후보 목록에 없어도 된다(그 자리는 표시만)
 */
const HOLES = /\[[^\]]*확인\]|\[약 확인: [^\]\n]+\]/g
const NARROW = /^\[[^\]]*확인\]$/
/** [직접 쓰기]가 있는 빈칸(AC-9307.2·AC-9412.1·AC-9412.2) */
const TYPE_HOLES: ReadonlySet<string> = new Set(['[부위 확인]', '[회차 확인]', '[레벨 확인]'])
/** [회차 확인] 단추 글이 단위를 단 모양({n}회차)인지 · 빈칸 바로 뒤에 남은 단위(사람이 고친 글, claim-memo-tune AC-9419.2) */
const ROUND_CHOICE = /^\d+회차$/
const ROUND_TAIL = /^[ \t]*회차/
/** 빈칸 정리에서 지우는 빈칸 한 글자(띄어쓰기·탭, AC-9419.3) */
const isGap = (char: string | undefined) => char === ' ' || char === '\t'
/** 우리 메모 칸 아래 줄(학습 노란 줄·하루 두 번 빨간 줄) */
const band = 'rounded-control px-3 py-1.5 text-small'

/** [약 확인: 이름]의 단추가 위로 알리는 것: 약 이름 · 넣기/빼기 · 시술 키(넣기는 그 시술 하나, 빼기는 빈 목록 = 그날 모든 시술) */
export type DrugPick = { drug: string; use: DrugHoleUse; procs: string[] }

/**
 * 글의 빈칸마다 그 후보(차례대로). 후보가 지금 글의 빈칸과 차례·글이 맞을 때만 단추가 있다(AC-9307.2).
 * 넓은 모양에만 맞는 빈칸([약 확인: 이름])은 후보 목록에 없으면 그 자리만 null이다. 그 밖에 하나라도 맞지 않거나 남는 후보가 있으면 null(단추 없음)
 */
function alignHoles(found: readonly string[], choices: readonly HoleChoice[]): (HoleChoice | null)[] | null {
  const out: (HoleChoice | null)[] = []
  let next = 0
  for (const word of found) {
    if (choices[next]?.hole === word) out.push(choices[next++])
    else if (NARROW.test(word)) return null
    else out.push(null)
  }
  return next === choices.length ? out : null
}

/** 후보 단추·[빼기]가 바꾸는 자리 [start, end)(claim-memo-tune design.md 13-2). start는 빈칸 글 자리(HOLES 찾기 그대로) */
type Span = { start: number; end: number }

/**
 * 빈칸 자리(AC-9419.2): 빈칸 글 한 곳. [회차 확인]이고 단추 글이 모두 {n}회차이며 빈칸 바로 뒤(빈칸 0칸 이상 사이)에 '회차'가 남아 있으면 그 '회차'까지다.
 * 엔진 글은 틀의 단위가 빈칸 안에 접혀 있어 늘지 않는다(후보 단추 글이 지금과 같다). 늘어나는 것은 사람이 고친 글뿐이다(정한 기본값 31)
 */
function holeSpan(text: string, start: number, word: string, choices: readonly string[]): Span {
  const end = start + word.length
  if (word !== '[회차 확인]' || choices.length === 0 || !choices.every((choice) => ROUND_CHOICE.test(choice))) return { start, end }
  const tail = ROUND_TAIL.exec(text.slice(end))
  return { start, end: tail ? end + tail[0].length : end }
}

/**
 * [빼기] 뒤 글(AC-9419.3, design.md 13-3): 빈칸 자리를 지우고 그 옆 빈칸 하나만 더 지운다 — 양옆이 빈칸이면 뒤 하나 · 줄 끝이면 앞 하나 · 줄 맨 앞(줄머리 기호 바로 뒤 포함)이면 뒤 하나.
 * 그 뒤 그 줄이 비었거나 줄머리 기호와 빈칸뿐이면 그 줄과 줄바꿈 하나(뒤, 마지막 줄이면 앞)를 지운다. 다른 줄·다른 빈칸은 그대로다
 */
function withoutHole(text: string, { start, end }: Span, mark: string): string {
  const sign = mark.trim()
  const from = text.lastIndexOf('\n', start - 1) + 1
  const newline = text.indexOf('\n', end)
  const to = newline === -1 ? text.length : newline
  let left = text.slice(from, start)
  let right = text.slice(end, to)
  const lead = left.trim() === '' || (sign !== '' && left.trim() === sign)
  if (isGap(left.at(-1)) && isGap(right[0])) right = right.slice(1)
  else if (right === '' && isGap(left.at(-1))) left = left.slice(0, -1)
  else if (lead && isGap(right[0])) right = right.slice(1)
  const line = left + right
  const bare = line.trim() === '' || (sign !== '' && line.trim() === sign)
  if (!bare) return text.slice(0, from) + line + text.slice(to)
  if (newline !== -1) return text.slice(0, from) + text.slice(newline + 1)
  return from > 0 ? text.slice(0, from - 1) : ''
}

/**
 * [약 확인: 이름]의 단추(AC-9413.1): 시술 하나면 [넣기], 둘 이상이면 시술마다 [{시술 이름}에 넣기], 끝에 [빼기]. 그날 시술이 없으면 단추가 없다.
 * 넣기는 그 시술 키 하나, 빼기는 빈 목록이다(Worker가 그날 모든 시술에서 뺀다, TASK-5 drugHole)
 */
function DrugButtons({ drug, onDrug }: { drug: HoleDrug; onDrug(pick: DrugPick): void }) {
  if (drug.procs.length === 0) return null
  const adds = drug.procs.length === 1 ? [{ label: '넣기', key: drug.procs[0].key }] : drug.procs.map((proc) => ({ label: `${proc.name}에 넣기`, key: proc.key }))
  return (
    <>
      {adds.map(({ label, key }) => (
        <button key={`${label}-${key}`} type="button" className={holeButton} onClick={() => onDrug({ drug: drug.name, use: 'include', procs: [key] })}>
          {label}
        </button>
      ))}
      <button type="button" className={holeButton} onClick={() => onDrug({ drug: drug.name, use: 'exclude', procs: [] })}>
        빼기
      </button>
    </>
  )
}

/**
 * 우리 메모 글(AC-3105.3). 빈칸([… 확인]·[약 확인: 이름]) 자리는 '빈칸 {i} {글}' 묶음이고, 고칠 수 있고 후보가 지금 글의 빈칸과 차례·글이 맞으면 후보 단추가 있다(AC-9307.2).
 * 단추를 누르면 그 빈칸 한 곳만 그 글로 바꾼 메모를 알린다(AC-9307.3·AC-9412.3). 꼬리표가 있으면 단추 안 작은 글이고 화면 읽기 이름은 '{글} ({꼬리표})'다(AC-9411.2).
 * [부위 확인]·[회차 확인]·[레벨 확인]은 [직접 쓰기]로 그 빈칸 바로 앞에서 고치는 칸을 연다(claim-memo-tune AC-9417.3). [약 확인: 이름]은 약 재료가 있을 때만 [넣기]·[빼기]를 위로 알린다(AC-9413.1). 입력 중(locked)에는 단추가 없다.
 * 빈칸 단추(후보 또는 [직접 쓰기])가 있는 묶음은 맨 끝에 [빼기]: 후보 단추와 같은 자리를 지우고 정리한 글을 같은 onFill로 알린다(AC-9419.1·AC-9419.2). 줄머리 기호는 mark다.
 * 메모 글 조각마다 data-start(그 조각이 메모 글에서 시작하는 자리)를 단다: 누른 곳을 글자 자리로 바꾸는 데 쓴다(design.md 12-2). 단추 글에는 없다
 */
function MemoText({ row, canFill, mark, onFill, onType, onDrug }: { row: TargetRow; canFill: boolean; mark: string; onFill?(text: string): void; onType(at: number): void; onDrug?(pick: DrugPick): void }) {
  const text = row.text
  const found = [...text.matchAll(HOLES)]
  if (found.length === 0)
    return (
      <p data-start={0} className="whitespace-pre-wrap break-words text-body text-ink">
        {text}
      </p>
    )
  const aligned = canFill ? alignHoles(found.map((match) => match[0]), row.holeChoices ?? []) : null
  const parts: ReactNode[] = []
  let at = 0
  found.forEach((match, index) => {
    const start = match.index
    const word = match[0]
    const entry = aligned?.[index] ?? null
    const span = entry ? holeSpan(text, start, word, entry.choices) : null
    // [약 확인: 이름]은 지금 [넣기]·[빼기] 그대로이고, 후보도 [직접 쓰기]도 없는 빈칸에는 [빼기]도 없다(AC-9419.1)
    const removable = entry !== null && !entry.drug && (entry.choices.length > 0 || TYPE_HOLES.has(word))
    if (start > at)
      parts.push(
        <span key={`piece${at}`} data-start={at}>
          {text.slice(at, start)}
        </span>,
      )
    parts.push(
      <span key={index} role="group" aria-label={`빈칸 ${index + 1} ${word}`} className={hole}>
        <span data-start={start}>{word}</span>
        {entry &&
          span &&
          entry.choices.map((choice, place) => {
            const hint = entry.hints?.[place] ?? null
            return (
              <button key={choice} type="button" className={holeButton} aria-label={hint ? `${choice} (${hint})` : undefined} onClick={() => onFill?.(text.slice(0, span.start) + choice + text.slice(span.end))}>
                {choice}
                {hint && <span className={holeHint}>{hint}</span>}
              </button>
            )
          })}
        {entry && TYPE_HOLES.has(word) && (
          <button type="button" className={holeButton} onClick={() => onType(start)}>
            직접 쓰기
          </button>
        )}
        {entry?.drug && onDrug && <DrugButtons drug={entry.drug} onDrug={onDrug} />}
        {removable && span && (
          <button type="button" className={holeButton} onClick={() => onFill?.(withoutHole(text, span, mark))}>
            빼기
          </button>
        )}
      </span>,
    )
    at = start + word.length
  })
  if (at < text.length)
    parts.push(
      <span key={`piece${at}`} data-start={at}>
        {text.slice(at)}
      </span>,
    )
  return <p className="whitespace-pre-wrap break-words text-body text-ink">{parts}</p>
}

/** 브라우저의 글자 자리 함수(Chromium은 caretRangeFromPoint, 128부터 caretPositionFromPoint도). 없는 브라우저도 있어 둘 다 없을 수 있다고 본다 */
type CaretDocument = Partial<Pick<Document, 'caretPositionFromPoint' | 'caretRangeFromPoint'>>

/**
 * 누른 곳(x, y)의 글자 자리(claim-memo-tune AC-9417.1, design.md 12-2): 그 글 마디의 부모가 칸 안의 [data-start]면 data-start + 마디 안 자리(0 ~ 글 길이).
 * 칸 머리·글 없는 빈 곳·브라우저가 자리를 알려 주지 않으면 null(글 끝)이다
 */
function caretAt(box: HTMLElement, x: number, y: number, length: number): number | null {
  const caret = document as CaretDocument
  let node: Node | null = null
  let offset = 0
  const position = caret.caretPositionFromPoint?.(x, y)
  if (position) {
    node = position.offsetNode
    offset = position.offset
  } else {
    const range = caret.caretRangeFromPoint?.(x, y)
    if (range) {
      node = range.startContainer
      offset = range.startOffset
    }
  }
  if (node === null || node.nodeType !== Node.TEXT_NODE) return null
  const holder = node.parentElement
  if (holder === null || !box.contains(holder) || !holder.hasAttribute('data-start')) return null
  const at = Number(holder.getAttribute('data-start')) + offset
  return Number.isFinite(at) ? Math.min(Math.max(at, 0), length) : null
}

/** 단추 줄 맨 아래 상태 줄: 앞 기호(Icon x · ! · Icon check)와 첫 문장은 굵게(시안 .status). 앞 사람 복사함은 복사한 사람 이름을 받는다 */
function StatusLine({ status, name }: { status: CopyStatus; name: string }) {
  if (status === 'ready') return null
  const { tone, sign, lead, text, role } = status === 'copiedNext' ? STATUS.copiedNext(name) : STATUS[status]
  return (
    <p role={role} className={`flex basis-full items-baseline gap-1.5 text-small ${tone}`}>
      {sign && <span className="inline-flex shrink-0 self-center font-semibold">{sign === '!' ? '!' : <Icon name={sign} size={14} />}</span>}
      {lead ? (
        <span>
          <b className="font-semibold">{lead}</b> {text}
        </span>
      ) : (
        text
      )}
    </p>
  )
}

/**
 * 우리 메모를 그 자리에서 고치는 칸(AC-3105.4). 입력 중(locked)에는 읽기 전용이고 칸 밖을 눌러도·Esc를 눌러도 알리지 않는다(AC-2203.3 그대로).
 * 처음 그릴 때 한 번 글자 자리(caret, 없으면 글 끝)에 둔 뒤 초점을 준다. 높이는 글 줄 수만큼(적어도 3줄). Esc는 칸 밖을 누른 것과 같이 알린다(claim-memo-tune AC-9417.1·AC-9417.4).
 * 닫힘은 한 번만 알리는 것을 부르는 쪽(onDone)이 지킨다
 */
function Editor({ row, locked, caret, box, onDone, onEscape }: { row: TargetRow; locked: boolean; caret: RefObject<number | null>; box: RefObject<HTMLTextAreaElement | null>; onDone(text: string): void; onEscape(text: string): void }) {
  useEffect(() => {
    const element = box.current
    if (element === null) return
    const at = caret.current ?? element.value.length
    caret.current = null
    element.setSelectionRange(at, at)
    element.focus()
    // caret·box는 그대로인 ref라 처음 그릴 때 한 번만 돈다(design.md 12-3)
  }, [box, caret])
  return (
    <textarea
      ref={box}
      aria-label={`${row.name} 우리 메모 고치기`}
      defaultValue={row.text}
      rows={Math.max(3, row.text.split('\n').length)}
      maxLength={32000}
      readOnly={locked}
      className={`min-h-19 w-full min-w-0 resize-y rounded-control border px-2 py-1.5 text-body focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-accent ${locked ? 'border-line bg-canvas text-ink-2' : 'border-accent bg-surface text-ink'}`}
      onBlur={(event) => {
        if (!locked) onDone(event.target.value)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || locked) return
        event.preventDefault()
        onEscape(event.currentTarget.value)
      }}
    />
  )
}

/** 증상 · 차트 원문 표: 이름표 | 원문. 시술 줄의 이름표는 굵다. 종류가 없는 줄은 글만(AC-3105.5) */
export function ChartLines({ lines }: { lines: readonly ChartLine[] }) {
  return (
    <section aria-label="증상 · 차트 원문" className="flex min-w-0 flex-col gap-1.5 lg:min-h-0">
      <h4 className={secTitle}>
        증상 · 차트 원문 <span className={secCount}>{lines.length}줄</span>
      </h4>
      {lines.length > 0 && (
        <div className={tableBox}>
          <table className={table}>
            <colgroup>
              <col className="w-11" />
              <col />
            </colgroup>
            <tbody>
              {lines.map((line, index) => (
                <tr key={index}>
                  <td className={kindCell(line.kind === 'proc')}>{line.kind ? LINE_LABEL[line.kind] : ''}</td>
                  <td className={`${td} whitespace-pre-wrap break-words text-ink`}>{line.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/** 그 진료의 상병 표: 구분 | 코드 | 상병명(specs/dx-input AC-18510.2). 차트 원문이 길어도 늘 보이게 줄지 않고, 칸의 60%를 넘으면 안에서 스크롤된다 */
export function DxLines({ lines }: { lines: readonly VisitDxLine[] | undefined }) {
  return (
    <section aria-label="상병" className="flex min-w-0 flex-col gap-1.5 lg:max-h-3/5 lg:shrink-0">
      <h4 className={secTitle}>상병{lines && <span className={secCount}> {lines.length}개</span>}</h4>
      {!lines?.length ? (
        <p className={note}>{lines ? '이 진료에 상병이 없어요.' : '불러온 자료에 상병이 없어요.'}</p>
      ) : (
        <div className={tableBox}>
          <table className={table}>
            <colgroup>
              <col className="w-16" />
              <col className="w-18" />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th className={th}>구분</th>
                <th className={th}>코드</th>
                <th className={th}>상병명</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.c}>
                  <td className={kindCell(line.m === true)}>{dxRole(line)}</td>
                  <td className={`${td} break-all font-semibold text-ink`}>{line.c}</td>
                  <td className={`${td} break-words text-ink`}>{line.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/** 처방내역 표: 종류 · 코드 · 처방명(짧은 이름) · 총투여량 ×n(못 읽으면 ×?) · 급여/비급여. 차례는 Worker가 정했다(시술 → 약제 → 기타) */
function RxRows({ rows }: { rows: readonly RxRow[] }) {
  const procs = rows.filter((row) => row.kind === 'proc').length
  return (
    <section aria-label="처방내역" className="flex min-w-0 flex-col gap-1.5 lg:min-h-0">
      <h4 className={secTitle}>
        처방내역{' '}
        <span className={secCount}>
          {rows.length}줄 · 시술 {procs}
        </span>
      </h4>
      {rows.length === 0 ? (
        <p className={note}>처방내역이 없어요.</p>
      ) : (
        <div className={tableBox}>
          {/* 좁은 lg(1024px 근처)는 처방 칸이 고정 칸 합(약 228px)보다 좁다: 표를 20rem 아래로 줄이지 않고 칸 안에서 옆으로 스크롤한다 */}
          <table className={`${table} lg:min-w-80`}>
            <colgroup>
              <col className="w-11" />
              <col className="w-16" />
              <col />
              <col className="w-16" />
              <col className="w-14" />
            </colgroup>
            <thead>
              <tr>
                <th className={th}>종류</th>
                <th className={th}>코드</th>
                <th className={th}>처방명</th>
                <th className={`${th} text-right`}>총투여량</th>
                <th className={`${th} text-center`}>급여</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                // 짧은 이름이 처방명과 같으면(앞뒤 빈칸 빼고) 한 번만 쓴다(AC-4805.1)
                const short = row.short.trim() !== '' && row.short.trim() !== row.name.trim() ? row.short : ''
                return (
                  <tr key={index}>
                    <td className={kindCell(row.kind === 'proc')}>{RX_LABEL[row.kind]}</td>
                    <td className={`${td} break-all font-semibold text-ink`}>{row.code}</td>
                    <td className={`${td} break-words text-ink lg:overflow-hidden`}>
                      {/* lg 이상은 처방명 한 줄, 길면 끝을 …로 자르고 title에 전체 이름. 짧은 이름은 잘리지 않는다(AC-4803.6) */}
                      <span className="lg:flex lg:min-w-0 lg:items-baseline lg:gap-1">
                        <span title={row.name} className="lg:min-w-0 lg:truncate">
                          {row.name}
                        </span>
                        {short && (
                          <>
                            {' '}
                            <span className="text-caption text-muted lg:shrink-0 lg:whitespace-nowrap">{short}</span>
                          </>
                        )}
                      </span>
                    </td>
                    <td className={`${td} whitespace-nowrap text-right tabular-nums ${row.qty === null ? 'text-warning' : 'text-ink-2'}`}>×{row.qty === null ? '?' : row.qty}</td>
                    <td className={`${td} whitespace-nowrap text-center text-ink-2`}>{row.benefit ? '급여' : '비급여'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export function MemoDetail(props: {
  row: TargetRow
  group: ListGroup['id']
  groupName: string
  /** 보이는 목록에서 그 묶음 안의 자리. index는 1부터 */
  position: { index: number; total: number }
  tableRow: MemoTableRow | undefined
  canPrev: boolean
  canNext: boolean
  onPrev(): void
  onNext(): void
  status: CopyStatus
  copying: boolean
  failed: boolean
  /** 초록 단추를 막는다: 입력 중·저장 막힘·확인 표시·빈 메모·복사 중(화면이 정한다). 고치는 중에는 고친 글로 보므로 확인 표시·빈 메모로는 막지 않는다(claim-memo-tune AC-9417.5) */
  copyDisabled: boolean
  /** [완료 풀기]를 막는다: 입력 중·저장 막힘(화면이 정한다) */
  undoDisabled: boolean
  editing: boolean
  locked: boolean
  reading: boolean
  startBlocked: boolean
  showUnsaved: boolean
  heldCount: number
  /** 오른쪽 비트 메모 칸(BitMemoCard). 화면이 그려 넘긴다 */
  card: ReactNode
  /** 연결된 도우미가 뒤에 붙이기를 안다(APPEND_HELPER 이상, clinic-profile AC-6611.1). 화면이 정한다. 없으면 거짓 */
  canAppend?: boolean
  /** 초록 단추·C. 고치는 칸이 열린 채 누르면 고친 글을 싣는다(claim-memo-tune AC-9417.5). 고치는 중이 아니면 글 없이 부른다 */
  onCopy(text?: string): void
  onUndone(): void
  /** 우리 메모 칸을 눌렀다(Enter도): 고치는 칸을 연다(claim-memo-tune AC-9417.1) */
  onEdit(): void
  /** 고치는 칸 밖을 눌렀다·Esc를 눌렀다(AC-9417.4). 한 번 열린 칸에 한 번만 온다 */
  onEditDone(text: string): void
  /** 앞 사람 복사함(copiedNext) 상태 줄의 복사한 사람 이름(claim-memo-tune AC-9418.3) */
  copiedName?: string
  /** true [이 메모로 바꾸기] · false [바꾸지 않기](붙이기도 푼다) · 'append' [뒤에 붙이기](AC-6611.1) */
  onApprove(approved: boolean | 'append'): void
  onHeldRetry(): void
  /** 빈칸 후보 단추로 채운 글(claim-learn AC-9307.3)·빈칸 [빼기]로 지운 글(claim-memo-tune AC-9419.2). 화면이 고치는 칸 저장과 같은 길로 보낸다. 없으면 단추가 없다 */
  onFill?(text: string): void
  /** 줄머리 기호(병원 문구 TPL.mark, 화면이 정한다). [빼기] 뒤 기호뿐인 줄을 지울 때 본다(AC-9419.3). 없으면 ◈ */
  mark?: string
  /** [약 확인: 이름]의 [넣기]·[빼기](claim-memo-tune AC-9413.2·AC-9413.3). 화면이 Worker에 다시 만들게 한다. 없으면 약 단추가 없다 */
  onDrug?(pick: DrugPick): void
  /** [왜 이렇게?](AC-9306.1). 없으면 단추가 없다 */
  onWhy?(): void
  /** 열린 출처 표(WhyTable). 있으면 증상·처방 칸 자리에 선다 */
  why?: ReactNode
  /** 저절로 학습 띠(AC-9301.1). 화면이 그 진료일 때만 그려 넘긴다 */
  learnBand?: ReactNode
  /** 특정내역 메모 · 넣을 상병 칸(ExtraBoxes, specs/dx-input). 보일 것이 있을 때만 화면이 그려 넘긴다 */
  extras?: ReactNode
}) {
  const { row, group, groupName, position, tableRow, canPrev, canNext, onPrev, onNext, status, copying, failed, copyDisabled, undoDisabled } = props
  const { editing, locked, reading, startBlocked, showUnsaved, heldCount, card, canAppend = false, onCopy, onUndone, onEdit, onEditDone, onApprove, onHeldRetry } = props
  const { onFill, onDrug, onWhy, why, learnBand, extras, copiedName = '', mark = '◈' } = props
  // 우리 메모 칸을 눌러(Enter도) 열 수 있다: 입력 중이 아니고 고치는 중이 아닐 때(claim-memo-tune AC-9417.1·AC-9417.6·AC-9417.7).
  // 우리 메모가 없는 사람('메모 없음')도 직접 쓴다(memo-write-own AC-19201.1). 복사는 화면이 빈 글이면 막는다(canCopy)
  const canOpen = !locked && !editing
  /** 고치는 칸을 열 글자 자리. null이면 글 끝. 고치는 칸이 처음 그릴 때 한 번 쓰고 비운다(design.md 12-3) */
  const caret = useRef<number | null>(null)
  const editor = useRef<HTMLTextAreaElement | null>(null)
  const memoBox = useRef<HTMLDivElement | null>(null)
  /** ① 칸과 그 안의 특정내역 · 상병 자리: 낮은 화면에서는 아래로 가려져 위쪽 단추로 간다(dx-input AC-18503.5) */
  const column = useRef<HTMLDivElement | null>(null)
  const extrasBox = useRef<HTMLDivElement | null>(null)
  const goExtras = () => {
    const box = extrasBox.current
    if (!box || !column.current) return
    const inner = column.current.scrollHeight > column.current.clientHeight
    if (inner) column.current.scrollTop += box.getBoundingClientRect().top - column.current.getBoundingClientRect().top
    // 화면을 내리지 않고 눌렀으면 칸이 화면 아래에 걸려 있다
    ;(inner ? column.current : box).scrollIntoView?.({ block: 'nearest' })
    // 바로 치게 상병 코드 칸(보호환자는 특정내역 글 칸)에 초점을 둔다. 칸 밖이면 친 C가 [복사(완료)]를 누른다
    const code = box.querySelector<HTMLElement>('input[type="text"]:not(:disabled)') ?? box.querySelector<HTMLElement>('textarea:not(:disabled)')
    ;(code ?? box).focus({ preventScroll: true })
  }
  /** 열린 고치는 칸의 닫힘을 이미 알렸다(칸 밖 누름·Esc·고치는 중 복사 중 한 번만) */
  const closed = useRef(false)
  /** Esc로 닫았다: 닫힌 뒤 초점을 우리 메모 칸으로 돌린다(AC-9417.4) */
  const refocus = useRef(false)
  /**
   * 이 칸 안 누름이 고치는 중에 시작됐다(칸 머리·빈 곳·고치는 칸): 그 mousedown의 blur가 반영하고 닫으므로, 이어 오는 click 한 번은 칸을 다시 열지 않는다(AC-9417.4).
   * mousedown마다 새로 정하고 click이 한 번 쓰고 비운다
   */
  const pressedWhileEditing = useRef(false)
  useEffect(() => {
    if (editing) {
      closed.current = false
      return
    }
    if (!refocus.current) return
    refocus.current = false
    memoBox.current?.focus()
  }, [editing])
  const finish = (text: string) => {
    if (closed.current) return
    closed.current = true
    onEditDone(text)
  }
  const openAt = (at: number | null) => {
    caret.current = at
    onEdit()
  }
  /** 우리 메모 칸 누름(design.md 12-2): 칸 안 단추·끌어 고른 글이면 열지 않는다. 고치는 중에 시작한 누름이면 열지 않는다. 누른 곳의 글자 자리에서 연다 */
  const openFromClick = (event: MouseEvent<HTMLDivElement>) => {
    const fromEditing = pressedWhileEditing.current
    pressedWhileEditing.current = false
    if (fromEditing || !canOpen) return
    const box = event.currentTarget
    const pressed = event.target instanceof Element ? event.target.closest('button') : null
    if (pressed !== null && box.contains(pressed)) return
    const chosen = window.getSelection()
    if (chosen !== null && !chosen.isCollapsed && chosen.rangeCount > 0 && box.contains(chosen.getRangeAt(0).commonAncestorContainer)) return
    openAt(caretAt(box, event.clientX, event.clientY, row.text.length))
  }
  /** 우리 메모 칸에 초점이 있을 때 Enter: 글 끝에서 연다. 그 Enter는 막아 새 줄이 들어가지 않는다(AC-9417.7) */
  const openFromKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' || event.target !== event.currentTarget || event.nativeEvent.isComposing || !canOpen) return
    event.preventDefault()
    openAt(null)
  }
  /**
   * 고치는 중 초록 단추: 고친 글로 복사한다. 칸 밖 누름(onEditDone)은 따로 알리지 않는다(AC-9417.5).
   * 닫힘 표시는 고친 글이 나가는 그 부름 동안만 둔다: 부르는 쪽이 반영하는 사이 초점이 옮겨 가도(복사 예비 방법) 그 blur는 같은 글을 또 보내지 않는다.
   * 반영했으면 칸이 닫히며 지워지고(React는 그리는 동안 blur를 부르지 않는다), 반영하지 않고 돌아왔으면 칸이 열린 채라 다음 칸 밖 누름이 반영한다(고친 글을 잃지 않는다)
   */
  const copyNow = () => {
    const box = editor.current
    if (editing && !locked && box !== null) {
      if (closed.current) return
      closed.current = true
      try {
        onCopy(box.value)
      } finally {
        closed.current = false
      }
      return
    }
    onCopy()
  }
  const label = copying ? '복사 중…' : row.done ? '다시 복사' : '복사(완료)'
  const journal = !row.done && tableRow?.lastJournal !== undefined ? JOURNAL_TEXT[tableRow.lastJournal] : undefined
  const hasText = row.text.trim() !== ''
  /** 남은 확인이 있는 학습(AC-9302.6): 노란 줄의 남은 확인 수는 가장 많은 것 */
  const checking = (row.learned ?? []).filter((tag) => tag.left > 0)
  const leftMost = Math.max(0, ...checking.map((tag) => tag.left))
  const twice = row.sameDay > 1
  const bands = Boolean(learnBand) || checking.length > 0 || twice
  /** 메모 두 칸 아래에 띠나 특정내역 · 상병 칸이 있다: 두 칸이 높이를 반씩 쓰지 않고 내용대로 쌓인다 */
  const stacked = bands || Boolean(extras)

  // lg(1024px) 이상은 머리 한 줄 + 아래 세 칸(① 단추 상자·메모 ② 증상 ③ 처방, claim-memo-fit AC-4803.1~AC-4803.6).
  // DOM 차례는 그대로 두고 lg: class(contents·order·grid)로만 모양을 바꾼다. lg 미만은 지금 모양 그대로다
  return (
    <div className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:gap-2">
      <div className="flex items-start justify-between gap-3 max-md:flex-col lg:flex-wrap lg:items-center lg:justify-start lg:gap-x-2 lg:gap-y-1">
        <div className="flex min-w-0 flex-col gap-0.5 lg:contents">
          <p className="text-caption font-semibold text-accent-strong lg:order-2 lg:ml-auto">
            {groupName} {position.index} / {position.total}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-title font-semibold text-ink">{row.name}</h3>
            {/* 붙이는 사람의 '메모 뒤에 붙임'도 RowTags가 목록 줄과 같은 조건으로 그린다(AC-6611.1) */}
            <RowTags row={row} group={group} failed={failed} />
          </div>
          <p className="text-body text-ink-2">
            <span className="text-muted">진료일</span> {dayLabel(row.date)} <span className="text-line-strong">|</span> <span className="text-muted">차트</span> {row.chart}
          </p>
          {(group !== 'batch' || row.warned) && (
            <div className="flex flex-col gap-0.5 text-small text-ink-2 lg:flex-row lg:flex-wrap lg:gap-x-2">
              {group !== 'batch' && <p>{LEFT_GROUPS[group].why}</p>}
              {group === 'manual' && <p className="text-muted">{row.foundByPc ? '지난 입력 때 PC가 찾아냈어요.' : `같은 날 진료 ${row.sameDay}건`}</p>}
              {row.warned && <p className="text-muted">점검 경고 있음 · 입력은 돼요</p>}
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 lg:order-3 lg:flex-row lg:items-center">
          <div className="flex not-print:max-md:flex-wrap not-print:max-md:justify-end gap-1.5">
            {onWhy && (
              <button type="button" className={ds.button.secondarySmall} aria-pressed={why !== undefined} onClick={onWhy}>
                왜 이렇게?
              </button>
            )}
            {extras && (!row.extra?.medicaid || row.extra.notes.length > 0) && (
              <button type="button" className={ds.button.secondarySmall} onClick={goExtras}>
                상병 · 특정내역
              </button>
            )}
            <button type="button" className={ds.button.secondarySmall} disabled={!canPrev} onClick={onPrev}>
              ↑ 앞 사람
            </button>
            <button type="button" className={ds.button.secondarySmall} disabled={!canNext} onClick={onNext}>
              ↓ 다음 사람
            </button>
          </div>
          <span className="text-caption text-muted">
            키보드 <kbd className={kbdPlain}>↑</kbd> <kbd className={kbdPlain}>↓</kbd>
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[clamp(13.75rem,30%,18.75rem)_minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
        {/* ① 칸: 단추 상자 + 메모. lg 이상은 이 칸만 따로 스크롤된다 */}
        <div ref={column} className="flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto lg:gap-2">
          <div className="flex flex-wrap items-center gap-2 rounded-control border border-line bg-canvas px-3 py-2 lg:gap-1.5">
            {/* 고치는 중에는 누를 때 고치는 칸 초점을 지킨다(칸 밖 누름으로 먼저 닫히지 않게, AC-9417.5) */}
            <button
              type="button"
              aria-label={copying ? label : `C ${label}`}
              className={`${copyButton} lg:basis-full`}
              disabled={copyDisabled}
              onMouseDown={editing ? (event) => event.preventDefault() : undefined}
              onClick={copyNow}
            >
              <kbd className={kbdOnGreen}>C</kbd>
              {label}
            </button>
            {/* 비트 메모와 같아서 완료인 사람은 풀어도 다시 완료라 [완료 풀기]가 없다(AC-3104.3) */}
            {row.done && row.compare !== '같음' && (
              <button type="button" className={sideButton} disabled={undoDisabled} onClick={onUndone}>
                완료 풀기
              </button>
            )}
            <span className="flex-1 lg:hidden" />
            {group === 'batch' && row.chip === '메모 바꿈' && (
              <button type="button" className={sideButton} disabled={locked} onClick={() => onApprove(false)}>
                바꾸지 않기
              </button>
            )}
            {group === 'diff' && (
              <button type="button" className={sideButton} disabled={locked || reading} onClick={() => onApprove(true)}>
                이 메모로 바꾸기
              </button>
            )}
            {/* 비트 메모를 그대로 두고 그 뒤에 줄을 바꿔 우리 메모를 붙인다(AC-6611.1). 0.12.0보다 옛 도우미는 appends를 몰라 묶음 전체를 거절하므로 화면이 canAppend를 끈다 */}
            {group === 'diff' && canAppend && (
              <button type="button" className={sideButton} disabled={locked || reading} onClick={() => onApprove('append')}>
                뒤에 붙이기
              </button>
            )}
            {group === 'held' && (
              <button type="button" className={sideButton} disabled={locked || startBlocked} onClick={onHeldRetry}>
                다시 하기 ({heldCount}명)
              </button>
            )}
            <StatusLine status={status} name={copiedName} />
          </div>

          {/* 같은 크기 두 칸: 한 줄에 우리 메모 | 비트 메모 카드, 그 아래 줄에 우리 메모 칸의 알림 글(AC-3105.3).
              lg 이상은 세로로 우리 메모 → 알림 글 → 비트 메모 카드(order)이고 두 칸이 남은 높이를 반씩 쓴다(AC-4803.3).
              아래에 띠가 있으면 반씩 나누지 않고 내용 높이대로 한 줄씩 쌓는다(lg:grid-cols-1): 띠가 두 칸을 덮지 않고 글도 칸 안에서 잘리지 않으며, 넘치면 ① 칸이 세로로 스크롤된다(claim-learn AC-9301.1) */}
          <div className={stacked ? 'grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-3 gap-y-1 lg:grid-cols-1 lg:gap-2' : 'grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-3 gap-y-1 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:gap-2'}>
            {/* 고치는 칸을 여는 단추는 없다: 이 칸을 누르면(Enter도) 그 자리에서 연다(claim-memo-tune AC-9417.1·AC-9417.3). 열 수 있을 때만 글 커서·옅은 올림 테두리·Tab 초점이 있다 */}
            <div
              ref={memoBox}
              role="group"
              aria-label="우리 메모"
              tabIndex={canOpen ? 0 : undefined}
              className={`flex min-h-28 min-w-0 flex-col gap-1 rounded-control border border-line bg-canvas px-3 py-2 lg:-order-2 lg:min-h-24 lg:flex-1 lg:overflow-y-auto${canOpen ? ` cursor-text hover:border-line-strong ${ds.focusRing}` : ''}`}
              onMouseDown={() => {
                pressedWhileEditing.current = editing
              }}
              onClick={openFromClick}
              onKeyDown={openFromKey}
            >
              <b className="text-small font-semibold text-ink">우리 메모</b>
              {editing ? (
                <Editor
                  row={row}
                  locked={locked}
                  caret={caret}
                  box={editor}
                  onDone={finish}
                  onEscape={(text) => {
                    refocus.current = true
                    finish(text)
                  }}
                />
              ) : hasText ? (
                <MemoText row={row} canFill={!locked} mark={mark} onFill={onFill} onType={openAt} onDrug={onDrug} />
              ) : (
                <>
                  <p className="text-small text-muted">우리 메모가 없어요.</p>
                  {canOpen && <p className="text-caption text-muted">눌러서 직접 쓸 수 있어요.</p>}
                </>
              )}
            </div>
            {card}
            {tableRow !== undefined && (tableRow.missing.length > 0 || (tableRow.unsaved && showUnsaved) || journal) && (
              <div className="col-start-1 flex flex-col gap-0.5 lg:-order-1">
                {tableRow.missing.length > 0 && <p className={note}>빠진 문장: {tableRow.missing.join(' · ')}</p>}
                {tableRow.unsaved && showUnsaved && <p className="text-caption font-medium text-negative">저장 안 됨</p>}
                {journal && <p className={note}>지난 입력: {journal}</p>}
              </div>
            )}
          </div>
          {extras && (
            <div ref={extrasBox} tabIndex={-1} className="shrink-0 outline-none">
              {extras}
            </div>
          )}
          {/* 띠는 흐름 안에서 차례로 쌓이고 줄지 않는다(shrink-0). 넘치면 ① 칸이 스크롤된다 */}
          {bands && (
            <div className="flex shrink-0 flex-col gap-2">
              {learnBand}
              {checking.length > 0 && <p className={`${band} bg-warning-soft text-warning`}>{`새 학습이 쓰인 메모예요. 맞으면 그대로 복사·입력하세요. (남은 확인 ${leftMost}번)`}</p>}
              {twice && <p className={`${band} bg-negative-soft text-negative`}>이 환자는 이날 두 번 진료했어요. 그날 처방이 두 메모에 똑같이 들어가니 맞는지 봐 주세요.</p>}
            </div>
          )}
        </div>

        {/* lg 미만은 2 : 3 두 칸, lg 이상은 상자가 없어져(lg:contents) 증상 ②·처방 ③이 바깥 격자의 칸이 된다 */}
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] not-print:max-md:grid-cols-1 gap-3 lg:contents">
          {why ?? (
            <>
              <div className="flex min-w-0 flex-col gap-3 lg:min-h-0">
                <ChartLines lines={row.chartLines} />
                <DxLines lines={row.dxLines} />
              </div>
              <RxRows rows={row.rxRows} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}
