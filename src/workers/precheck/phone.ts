/**
 * 폰 입력 묶음 재료(specs/phone-memo design.md 4-2 · 4-3). 순수 함수만: 묶음 · 목록을 만드는 것은 jobs.ts다.
 * 폰이 본 내용(c)과 PC가 보낼 줄은 같은 해시로 견준다(lib/phoneMemo/crypto pairOf, 도우미 ItemHash와 같다).
 */
import { isPrivateText } from '@/lib/forms/private'
import { reasonKind } from '@/lib/precheck/inputTargets'
import { personalTest } from '@/lib/precheck/memo/learn'
import { pairOf, type HashItem } from '@/lib/phoneMemo/crypto'
import type { PhoneSource } from '@/lib/phoneMemo/list'
import type { ExtraResult, InputResultLine, RxRow } from '@/types/precheck'

/** 폰에서 본 뒤 PC에서 바뀐 사람의 결과 까닭(design.md 10절) */
export const PHONE_CHANGED = '폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요'
/** 도우미 까닭 '이미 있음'(helper InputRunner.AlreadyOther)의 폰 끝 글(시안 ⑦) */
export const PHONE_ALREADY = '비트에 다른 메모가 있어 건너뜀'
/** 폰 끝 글 한 줄 까닭 한도(lib/phoneMemo/messages doneLine) */
const MAX_REASON = 500

/**
 * 그 사람 차트번호가 든 글인가(앞 0을 뗀 글도). 6자부터는 어디에 있어도, 4 · 5자는 숫자가 따로 떨어져 있을 때만 본다:
 * 더 짧은 번호 '30'이 '도수치료 30분'을 막지 않게 3자까지는 보지 않는다
 */
function chartTest(chart: string): (text: string) => boolean {
  const own = chart.trim()
  const values = [...new Set([own, own.replace(/^0+(?=\d)/, '')])]
  const long = personalTest(values.filter((value) => value.length >= 6))
  const short = values.filter((value) => /^\d{4,5}$/.test(value)).map((value) => new RegExp(`(?<!\\d)0*${value}(?!\\d)`))
  return (text) => long(text) || short.some((shape) => shape.test(text))
}

/**
 * 폰으로 보내면 안 되는 글이 든 사람(ADR-106: 차트번호 · 주민번호 · 전화는 보내지 않음). 폰에 가는 글을 모두 본다:
 * 메모 · 특정내역 · 비트에 있는 메모와 글 · 차트 줄 · 처방 이름 · 상병 이름 · 경고 글에 전화 · 주민번호 · 메일 모양(lib/forms/private · lib/precheck/memo/learn과 같은 검사)이나
 * 그 사람 차트번호가 있다. 이름은 폰에 그대로 보내므로(2차) 막지 않는다
 */
export function privateSource(source: PhoneSource, chart: string): boolean {
  const hit = chartTest(chart)
  const texts = [
    source.send.memo,
    source.send.replaces ?? source.send.appends ?? '',
    ...source.send.notes.map((note) => note.text),
    ...(source.extra?.notes ?? []).flatMap((note) => [note.name, note.text, note.inBit ?? '', note.made ?? '']),
    ...(source.extra?.picks ?? []).map((pick) => pick.name),
    ...source.chart.map((line) => line.text),
    ...source.rx.flatMap((row) => [row.name, row.short]),
    ...source.dx.map((row) => row.n),
    ...source.warns,
  ]
  return texts.some((text) => text !== '' && (isPrivateText(text) || hit(text)))
}

/**
 * 처방코드에 전화 모양이나 그 사람 차트번호가 있으면 코드만 뺀다(AC-19121.8). 코드가 우연히 걸려도
 * 그 사람을 목록에서 빼지 않게 privateSource와 따로 본다: 그 줄은 이름으로 거른다
 */
export function safeCodes(rows: readonly RxRow[], chart: string): RxRow[] {
  const hit = chartTest(chart)
  // 9자리 숫자는 약 보험코드다: 0으로 시작하면 지역 번호 모양과 겹쳐, 차트번호와 같을 때만 뺀다
  const bad = (code: string) => (/^\d{9}$/.test(code) ? Number(code) === Number(chart) : isPrivateText(code) || hit(code))
  return rows.map((row) => (bad(row.code) ? { ...row, code: '' } : row))
}

/** 특정내역 · 상병을 넣지 못한 것(PC 입력 결과 InputResultRows와 같은 말) */
const extraIssues = (extras: readonly ExtraResult[] | undefined) =>
  (extras ?? []).filter((row) => row.state === 'skip' || row.state === 'check').map(({ kind, code, state, reason }) => `${kind === 'note' ? '특정내역' : '상병'} ${code} ${state === 'skip' ? '넣지 않음' : '확인 필요'}${reason ? `: ${reason}` : ''}`)

/**
 * 폰 끝 글 한 줄의 까닭(AC-19109.6). 완료이고 특정내역 · 상병도 다 됐으면 null(폰에 줄이 없다).
 * 도우미 까닭 '이미 있음'은 시안 글로 바꾸고, 메모는 넣었어도 특정내역 · 상병을 넣지 못했으면 그 까닭을 잇는다
 */
export function phoneReason(line: Pick<InputResultLine, 'result' | 'reason' | 'extras'>): string | null {
  const issues = extraIssues(line.extras)
  if (line.result === '완료' && issues.length === 0) return null
  const base = line.result === '완료' ? '' : reasonKind(line.reason) === 'already' ? PHONE_ALREADY : line.reason
  const text = [base, ...issues].filter((part) => part !== '').join(' · ')
  return text.length > MAX_REASON ? text.slice(0, MAX_REASON) : text
}

type SendItem = { visitKey: string; memo?: string; replaces?: string; appends?: string; notes?: readonly { code: string; text: string; ifEmpty?: true }[]; dx?: readonly string[]; extraOnly?: true }

/** 해시에 드는 것. 바꾸거나 붙일 비트 글도 든다: 폰에서 본 비트 글이 아니면 넣지 않는다(AC-19109.3) */
export const hashItem = (item: SendItem): HashItem => ({ visitKey: item.visitKey, only: item.extraOnly === true, memo: item.extraOnly ? '' : (item.memo ?? ''), notes: item.notes ?? [], dx: item.dx ?? [], ...(item.replaces === undefined ? {} : { replaces: item.replaces }), ...(item.appends === undefined ? {} : { appends: item.appends }) })

/** "id:c" */
export const pairOfItem = (item: SendItem) => pairOf(hashItem(item))
