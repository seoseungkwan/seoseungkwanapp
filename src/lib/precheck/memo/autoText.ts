import { josa } from '@/lib/calendar/josa'
import type { Ask, Change, FirstEval, HandVia, LastEval, ValueKind } from '@/types/memoAuto'

// 화면 둘(청구 탭 띠 · 설정 [저절로 바뀐 것])이 함께 쓰는 글 만들기(specs/memo-auto requirements AC-10703.7 · AC-10711.4~.8 · AC-10712.4 · AC-10713.3 · .5 · AC-10714.1 · .2,
// design.md 13절). 순수 함수만 있다 [환자 자료 구역]. 숫자는 세 자리마다 쉼표, %는 버림

/** % 숫자(버림). 진료가 없으면 0 */
export function floorPct(n: number, d: number): number {
  return d > 0 ? Math.floor((n * 100) / d) : 0
}

/** 세 자리마다 쉼표('1,240') */
export function num(n: number): string {
  return n.toLocaleString('ko-KR')
}

const ro = (text: string) => `${text}${josa(text, '로/으로')}`

/** 물음 글과 작은 글(AC-10711.7) */
export function askQuestion(ask: Ask): { text: string; note: string } {
  if (ask.kind === 'split') {
    return {
      text: `직원마다 다르게 써요: ‘${ask.a.text}’ ${num(ask.a.n)}번 / ‘${ask.b.text}’ ${num(ask.b.n)}번 — 하나로 정해 주세요`,
      note: '정하기 전엔 많이 쓴 쪽으로 써요.',
    }
  }
  return {
    text: `설정은 ‘${ask.a.text}’인데 직원은 ‘${ask.b.text}’${josa(ask.b.text, '로/으로')} 고쳐요(진료 ${num(ask.of)}번 중 ${num(ask.b.n)}번)`,
    note: '원장님이 직접 정한 문구라 저절로 바꾸지 않았어요.',
  }
}

/** 물음 단추 둘: split은 [a로/으로] [b로/으로], hand는 [고친 대로 바꾸기] [그대로] */
export function askButtons(ask: Ask): [string, string] {
  return ask.kind === 'split' ? [ro(ask.a.text), ro(ask.b.text)] : ['고친 대로 바꾸기', '그대로']
}

/** 답한 물음 글. 아직 답하지 않았으면 null */
export function askAnswered(ask: Ask): { head: string; text: string } | null {
  if (!ask.answer) return null
  const choice =
    ask.kind === 'split' ? `‘${ask[ask.answer].text}’${josa(ask[ask.answer].text, '로/으로')} 써요` : ask.answer === 'b' ? `‘${ask.b.text}’${josa(ask.b.text, '로/으로')} 바꿨어요` : '지금 설정 그대로 둬요'
  return { head: '정했어요', text: `${choice}. 다음 환자 메모부터 이렇게 나와요.` }
}

const VIA_TEXT: Readonly<Record<HandVia, string>> = {
  learn: '고친 자리에서 [앞으로도 이렇게]',
  ask: '청구 탭 물음에 답함',
  settings: '설정 화면에서 [저장]',
  admin: '관리자가 [저장]',
  'first-run': '처음 질문',
  'first-learn': '처음 학습 [고치기]',
  style: '[모든 메모에]',
  drug: '약 [앞으로도]',
  'revert-learn': '학습 되돌림',
}

/** 사람 바뀜의 근거 글(design.md 13절 — 환자 · 진료 날짜는 쓰지 않는다) */
export function viaText(via: HandVia): string {
  return VIA_TEXT[via]
}

/** 바뀜 근거 글과 작은 글(AC-10711.4 · .6 · AC-10713.5). 기록 다시 시작 줄은 빈칸, 사람 줄은 via 글뿐 */
export function whyText(change: Change): { text: string; sub: string } {
  if (change.kind === 'reset') return { text: '', sub: '' }
  if (change.who === 'hand') return { text: change.via ? viaText(change.via) : '', sub: '' }
  const { n, of, p, k } = change
  const sub = p === undefined ? '' : k === undefined ? `환자 ${num(p)}명` : `환자 ${num(p)}명 · 처방 ${num(k)}가지`
  if (n === undefined || of === undefined) return { text: '', sub }
  if (change.kind === 'word') return { text: `진료 ${num(of)}번 중 ${num(n)}번이 짝`, sub }
  if (change.group === 'first') {
    return { text: change.kind === 'shape' ? `지난 메모 ${num(of)}건 중 ${num(n)}건이 이렇게 씀` : `진료 ${num(of)}번 중 ${num(n)}번이 이렇게 씀`, sub }
  }
  return { text: `진료 ${num(of)}번 중 ${num(n)}번 이렇게 고침`, sub }
}

/** 값만 고친 줄 글(AC-10712.4): 종류는 '·'로 잇고 마지막 낱말 받침으로 라/이라. 종류가 없으면 빈 글 */
export function valueOnlyText(kinds: readonly ValueKind[]): string {
  if (!kinds.length) return ''
  const words = kinds.join('·')
  return `이 환자만 다른 ${words}${josa(words, '이/가') === '이' ? '이라' : '라'} 배우지 않아요.`
}

/** 처음 만듦 띠 글(AC-10711.4) */
export function firstLine(first: FirstEval): string {
  return `지난 메모 ${num(first.memos)}건으로 이 병원 메모 설정을 만들었어요. 이번 기간 메모의 ${floorPct(first.after, first.visits)}%가 그대로 나와요(전에는 ${floorPct(first.before, first.visits)}%).`
}

/** 마지막으로 잰 것 한 줄(AC-10713.3): '{M월 D일} 불러오기: 진료 {visits}번 중 {same}번({pct}%) 그대로 나옴' */
export function lastLine(last: LastEval): string {
  const [, month, day] = last.at.split('-').map(Number)
  return `${month}월 ${day}일 불러오기: 진료 ${num(last.visits)}번 중 ${num(last.same)}번(${floorPct(last.same, last.visits)}%) 그대로 나옴`
}

/** 되돌릴 수 없는 바뀜의 작은 글(AC-10703.7) */
export const fixedText = '값이 커서 여기서는 되돌릴 수 없어요. 설정에서 손으로 고쳐 주세요.'

/** 기록을 다시 쓴 줄(AC-10708.9): 설정 목록 '모두'에만 보인다 */
export const resetRow = { label: '기록', what: '기록을 새로 시작함', who: '—' } as const
