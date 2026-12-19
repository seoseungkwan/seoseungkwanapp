import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { tally, type Count, type EvalSet, type Row, type Tally } from './mediai-chat-grade'

// MediAi 대화 2차 측정 기록(specs/mediai-chat-2 REQ-16705, TASK-5).
// 날 답 네 파일을 같은 판정 함수로 다시 세어 accuracy.md의 표 · 숫자와 맞는지 본다. 로컬 AI는 부르지 않는다

const DIR = 'specs/mediai-chat-2'
const json = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T
type Raw = { model: string; profile: string; embed: string; ollama: string; machine: string; rows: (Row & { path: string })[] }
const raw = (name: string) => json<Raw>(`${DIR}/${name}.json`)
const SET_1 = json<EvalSet>('specs/mediai-chat/eval-set.json')
const SET_2 = json<EvalSet>(`${DIR}/eval-set.json`)
const KINDS = ['numbers', 'stats', 'dx', 'manual', 'calc', 'none', 'ask']
/** 시험지마다 구현 전 · 뒤 날 답 */
const PAIRS = [
  { part: 1, set: SET_1, before: 'before-1', after: 'after-1' },
  { part: 2, set: SET_2, before: 'before-2', after: 'after-2' },
] as const

/** accuracy.md의 n절(`## n.`부터 다음 `## ` 앞까지) */
function partOf(n: number): string {
  const text = readFileSync(`${DIR}/accuracy.md`, 'utf8')
  const from = text.indexOf(`\n## ${n}.`)
  if (from < 0) throw new Error(`accuracy.md에 ${n}절이 없어요`)
  const to = text.indexOf('\n## ', from + 1)
  return text.slice(from, to < 0 ? undefined : to)
}

type Side = { counts: Record<string, number[]>; wrongAmounts: string[]; denied: string[]; time: number[] }
const ROW = /^\| (한 질문|대화 전체|그 가운데 이어 묻기) \| (\d+) \| (\d+) · (\d+) · (\d+) \| (\d+) · (\d+) · (\d+) \|$/gm
const LISTED = '(\\d+)(?:\\(([^)]*)\\))?'
const idsIn = (n: string, list: string | undefined) => {
  const ids = (list ?? '').split(',').map((id) => id.trim()).filter(Boolean)
  if (ids.length !== Number(n)) throw new Error(`accuracy.md에 적은 수(${n})와 문항 번호(${ids.join(', ')})가 달라요`)
  return ids.sort()
}

/** accuracy.md 한 절에 적은 구현 전 · 뒤 숫자 */
function toldIn(part: string): { before: Side; after: Side } {
  const rows = [...part.matchAll(ROW)]
  const pair = (label: string) => {
    const m = new RegExp(`^- ${label}: 구현 전 ${LISTED} · 구현 뒤 ${LISTED}$`, 'm').exec(part)
    if (m === null) throw new Error(`accuracy.md에 '${label}' 줄이 없어요`)
    return [idsIn(m[1]!, m[2]), idsIn(m[3]!, m[4])] as const
  }
  const time = /^- 시간\(AI 컴퓨터로 간 차례 수 · 가운데 · 가장 긴 것\): 구현 전 (\d+)차례 · ([\d.]+)초 · ([\d.]+)초 \/ 구현 뒤 (\d+)차례 · ([\d.]+)초 · ([\d.]+)초$/m.exec(part)
  if (time === null) throw new Error("accuracy.md에 '시간' 줄이 없어요")
  const [amountsBefore, amountsAfter] = pair('틀린 금액')
  const [deniedBefore, deniedAfter] = pair('있는데 없다고 한 것')
  const side = (at: number, wrongAmounts: string[], denied: string[]): Side => ({
    counts: Object.fromEntries(rows.map((m) => [m[1]!, [Number(m[2]), ...m.slice(at, at + 3).map(Number)]])),
    wrongAmounts,
    denied,
    time: time.slice(at === 3 ? 1 : 4, at === 3 ? 4 : 7).map(Number),
  })
  return { before: side(3, amountsBefore, deniedBefore), after: side(6, amountsAfter, deniedAfter) }
}

/** 날 답을 판정 함수로 센 숫자(accuracy.md에 적는 모양) */
function counted(t: Tally): Side {
  const row = (c: Count) => [c.n, c.right, c.wrong, c.held]
  return {
    counts: { '한 질문': row(t.singles), '대화 전체': row(t.talks), '그 가운데 이어 묻기': row(t.follows) },
    wrongAmounts: [...t.wrongAmounts].sort(),
    denied: [...t.denied].sort(),
    time: [t.ai.n, t.ai.median, t.ai.max],
  }
}

describe('MediAi 대화 2차 시험지 (REQ-16705)', () => {
  it('AC-16705.1: 2차 시험지는 1차에 없는 문항 번호로 한 질문 14개 · 대화 4개 9차례이고 문항마다 정답이 있다', () => {
    const ids = (set: EvalSet) => [...set.singles.map((s) => s.id), ...set.talks.map((t) => t.id)]
    const first = new Set(ids(SET_1))
    expect(ids(SET_2).filter((id) => first.has(id))).toEqual([])
    expect(new Set(ids(SET_2)).size).toBe(ids(SET_2).length)
    expect(SET_2.singles).toHaveLength(14)
    expect(SET_2.talks).toHaveLength(4)
    const turns = SET_2.talks.flatMap((t) => t.turns)
    expect(turns).toHaveLength(9)
    for (const item of [...SET_2.singles, ...turns]) {
      expect(item.say.trim(), JSON.stringify(item)).not.toBe('')
      expect(Object.keys(item.expect ?? {}).filter((k) => KINDS.includes(k)), item.say).toHaveLength(1)
    }
  })
})

describe('MediAi 대화 2차 날 답과 정확도 기록 (REQ-16705)', () => {
  it('AC-16705.2: 구현 전 · 뒤 날 답은 같은 모델 · 같은 실행 방식 · 같은 기계에서 쟀다', () => {
    const made = ({ model, profile, embed, ollama, machine }: Raw) => ({ model, profile, embed, ollama, machine })
    const want = { ...made(raw('before-1')), model: 'qwen3.5:4b', profile: 'standard' }
    for (const name of ['before-1', 'before-2', 'after-1', 'after-2']) expect(made(raw(name)), name).toEqual(want)
  })

  it('AC-16705.2: 날 답 네 파일을 같은 판정 함수로 센 정답 · 오답 · 보류 · 틀린 금액 · 있는데 없다고 한 것 · 시간이 accuracy.md 1 · 2절과 같다', () => {
    for (const { part, set, before, after } of PAIRS) {
      const told = toldIn(partOf(part))
      expect(told.before, `${part}절 구현 전`).toEqual(counted(tally(set, raw(before).rows)))
      expect(told.after, `${part}절 구현 뒤`).toEqual(counted(tally(set, raw(after).rows)))
    }
  })

  it('AC-16705.2: 네 파일 어디에도 로컬 AI 실패(답하지 않음 · 답할 시간을 넘김)로 채워진 차례가 없다', () => {
    for (const name of ['before-1', 'before-2', 'after-1', 'after-2']) {
      const failed = raw(name).rows.filter((r) => r.got.route === 'ai' && (r.got.kind === 'late' || r.got.kind === 'fail' || r.seconds > 90))
      expect(failed.map((r) => r.id), name).toEqual([])
    }
  })

  it('AC-16705.3: 구현 뒤 틀린 금액은 accuracy.md에 적은 수와 같고, 0이 아니면 그 문항이 적혀 있다', () => {
    const text = readFileSync(`${DIR}/accuracy.md`, 'utf8')
    for (const { part, set, after } of PAIRS) {
      const wrong = tally(set, raw(after).rows).wrongAmounts
      expect(toldIn(partOf(part)).after.wrongAmounts, `${part}절`).toEqual([...wrong].sort())
      for (const id of wrong) expect(text.split(id).length, id).toBeGreaterThan(2)
    }
  })

  it('AC-16705.3: 실제 AI 결과(1 · 2절)와 코드 시험 결과(3절)를 나눠 적는다', () => {
    expect(partOf(1)).toContain('after-1.json')
    expect(partOf(2)).toContain('after-2.json')
    expect(partOf(3)).toMatch(/코드 시험/)
    expect(partOf(3)).not.toMatch(/after-\d\.json/)
  })

  it('AC-13909.1: 구현 전에 화면 코드가 읽어 AI 컴퓨터로 보내지 않은 차례는 구현 뒤에도 보내지 않는다', () => {
    for (const { before, after } of PAIRS) {
      const kept = new Set(raw(after).rows.filter((r) => r.path === 'here' || r.path === 'calc' || r.path === 'private').map((r) => r.id))
      const here = raw(before).rows.filter((r) => r.path === 'here' || r.path === 'calc' || r.path === 'private').map((r) => r.id)
      expect(here.filter((id) => !kept.has(id)), after).toEqual([])
    }
  })
})
