import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AskHospital } from '../src/lib/mediai/numbers/types'
import { planRoute, planTurn, type HereRead, type Plan, type TurnKnown } from '../src/lib/mediai/chat/turn'
import { priceItem } from '../src/lib/mediai/chat/follow'
import type { Frame, Turn } from '../src/lib/mediai/chat/types'
import { answerJob } from '../src/lib/mediai/engine'
import { ollama, type Ollama } from '../src/lib/mediai/ollama'
import { packVec, unpackVec } from '../src/lib/mediai/vec'
import type { IndexedSection } from '../src/types/mediai'
import { parseAccuracyArgs } from './mediai-accuracy-options'
import { BOOK } from './mediai-book'
import { tally, type EvalSet, type Got, type Row } from './mediai-chat-grade'

// MediAi 대화 시험 (specs/mediai-chat REQ-13908 AC-13908.1, design.md 7절).
// 시험지(eval-set.json)의 한 질문 · 대화를 화면과 같은 코드(planTurn → 화면 읽기 코드 · AI 컴퓨터의 answerJob)로 차례마다 묻고,
// 날 답과 판정을 결과 파일에 쓴다. DB · 서버 대신 메모리이고 관리자로 묻는다. 숫자는 읽은 것(지표 · 기간 · 병원)만 견주고 집계를 읽지 않는다.
//   npx tsx scripts/mediai-chat-eval.ts --model qwen3.5:4b --profile standard
//   npx tsx scripts/mediai-chat-eval.ts specs/mediai-chat/eval-set.json 결과.json --model 설치한모델:태그 --profile quality
// 결과 파일이 이미 있고 모델 · 실행 방식이 같으면 다 끝난 한 질문 · 대화는 건너뛰고 이어 쓴다. 메뉴얼 · 병원 · 질문은 모두 지어낸 것이다

const SET_FILE = 'specs/mediai-chat/eval-set.json'
/** 화면이 AI 컴퓨터 답을 기다리는 시간(useAsk WAIT_MS). 넘으면 화면은 거두고 글자로 찾은 원문만 보인다 */
const WAIT_SECONDS = 90

type Unit = { id: string; turns: { id: string; say: string }[] }
type Out = { note: string; model: string; profile: string; embed: string; ollama: string; machine: string; role: 'admin'; date: string; commit: string; rows: (Row & { path: string; heard: string | null })[] }

const given = process.argv.slice(2)
const positional = given.filter((arg, i) => !arg.startsWith('-') && given[i - 1] !== '--model' && given[i - 1] !== '--profile')
const args = parseAccuracyArgs(positional.length > 0 ? given : [SET_FILE, ...given])
const output = positional.length > 0 && args.output ? args.output : `specs/mediai-chat/after-${args.runtime.model.replace(/[^A-Za-z0-9.]+/g, '-')}-${args.runtime.profile}.json`
const set = JSON.parse(readFileSync(args.input, 'utf8')) as EvalSet & { today: string; hospitals: AskHospital[] }
const known: TurnKnown = { today: set.today, hospitals: set.hospitals, isAdmin: true, dxHidden: false }

/** 시험지 병원 이름 → id(읽은 병원을 시험지 칸으로 바꾼다) */
const idOf = (h: AskHospital) => h.id ?? set.hospitals.find((one) => one.name === h.name)?.id ?? h.name

/** 화면 코드가 읽은 것을 시험지 칸으로 */
function gotOf(read: HereRead): Got {
  if (read.kind === 'hello') return { route: 'ask', text: '인사' }
  if (read.kind === 'say') return { route: 'ask', text: read.text }
  if (read.kind === 'dx') return { route: 'read', dx: read.word }
  if (read.kind === 'numbers') {
    const { metrics, range, hospitals } = read.ask
    return { route: 'read', numbers: { metrics: [...metrics].sort(), from: range.from, to: range.to, hospitals: hospitals.map(idOf) } }
  }
  const { card, days, hospitals, words } = read.ask
  return { route: 'read', stats: { card, from: days?.from ?? null, to: days?.to ?? null, hospitals: hospitals.map(idOf), words } }
}

/** AI 컴퓨터로 보낸 질문의 뼈대(useAsk frameOf와 같다) */
function frameOf(question: string): Frame {
  const item = priceItem(question)
  return item === null ? { kind: 'manual', text: question } : { kind: 'price', item, text: question }
}

async function indexed(ai: Ollama): Promise<IndexedSection[]> {
  // scripts/mediai-accuracy.ts와 같은 캐시 파일을 쓴다(같은 메뉴얼이면 같은 찾기 값)
  const sections = BOOK.map(([title, body], i) => ({ id: `s${i + 1}`, title, body, vec: null as Int8Array | null }))
  const key = createHash('sha256').update(JSON.stringify(BOOK)).digest('hex').slice(0, 16)
  const file = join(tmpdir(), `mediai-accuracy-${key}.json`)
  let vecs: string[]
  if (existsSync(file)) vecs = JSON.parse(readFileSync(file, 'utf8')) as string[]
  else {
    vecs = []
    for (let i = 0; i < sections.length; i += 8) vecs.push(...(await ai.embed(sections.slice(i, i + 8).map((s) => `${s.title}\n${s.body}`))).map(packVec))
    writeFileSync(file, JSON.stringify(vecs))
  }
  return sections.map((s, i) => ({ ...s, vec: unpackVec(vecs[i]!) }))
}

/** 한 차례: 화면 useAsk.ask와 같은 차례로 길을 고르고, 다음 차례가 이을 대화 기억을 돌려준다 */
async function turnOf(said: string, turns: readonly Turn[], sections: readonly IndexedSection[], ai: Ollama): Promise<{ got: Got; path: string; heard: string | null; turn: Turn | null; seconds: number }> {
  const started = Date.now()
  const seconds = () => Math.round((Date.now() - started) / 100) / 10
  const plan: Plan = planTurn(said, turns, known)
  if (plan.go === 'private') return { got: { route: 'ask', text: '개인정보 모양' }, path: 'private', heard: null, turn: null, seconds: 0 }
  if (plan.go === 'calc') return { got: { route: 'calc', answer: plan.text }, path: 'calc', heard: null, turn: { said, heard: null, frame: null }, seconds: seconds() }
  if (plan.go === 'here') return { got: gotOf(plan.read), path: 'here', heard: plan.heard, turn: { said, heard: plan.heard, frame: plan.frame }, seconds: seconds() }
  const codeHeard = plan.heard
  let verdict
  try {
    verdict = await answerJob({ text: plan.text, context: plan.context }, sections, ai, set.today)
  } catch (error) {
    return { got: { route: 'ai', kind: 'fail', answer: String(error), cites: [] }, path: 'server', heard: codeHeard, turn: { said, heard: codeHeard, frame: plan.frame }, seconds: seconds() }
  }
  const took = seconds()
  // 화면은 이 시간을 넘기면 답을 받지 않는다
  if (took > WAIT_SECONDS) return { got: { route: 'ai', kind: 'late', answer: '', cites: [] }, path: 'server', heard: codeHeard, turn: { said, heard: codeHeard, frame: plan.frame }, seconds: took }
  if (verdict.kind === 'route') {
    const routed = planRoute(verdict.answer, known)
    if (routed.go !== 'here') throw new Error('planRoute는 늘 화면 코드로 간다')
    return { got: gotOf(routed.read), path: 'route', heard: routed.heard, turn: { said, heard: routed.heard, frame: routed.frame }, seconds: took }
  }
  const heard = codeHeard ?? (verdict.heard ? verdict.heard : null)
  const turn: Turn = heard !== codeHeard ? { said, heard, frame: frameOf(heard ?? said) } : { said, heard: codeHeard, frame: plan.frame }
  const cites = verdict.cites.map((c) => sections.find((s) => s.id === c.id)?.title ?? c.id)
  return { got: { route: 'ai', kind: verdict.kind, answer: verdict.answer, cites }, path: 'server', heard, turn, seconds: took }
}

async function main() {
  const ai = ollama(undefined, args.runtime)
  if (!(await ai.ready())) throw new Error('이 컴퓨터의 Ollama가 켜져 있지 않거나 모델이 없어요')
  const version = await fetch('http://127.0.0.1:11434/api/version').then((r) => r.json() as Promise<{ version?: string }>).then((v) => v.version ?? '모름', () => '모름')
  const commit = (() => {
    try {
      return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    } catch {
      return '모름'
    }
  })()
  const sections = await indexed(ai)
  const units: Unit[] = [
    ...set.singles.map((s) => ({ id: s.id, turns: [{ id: s.id, say: s.say }] })),
    ...set.talks.map((t) => ({ id: t.id, turns: t.turns.map((u, i) => ({ id: `${t.id}.${i + 1}`, say: u.say })) })),
  ]
  const before = existsSync(output) ? (JSON.parse(readFileSync(output, 'utf8')) as Out) : null
  if (before && (before.model !== args.runtime.model || before.profile !== args.runtime.profile)) throw new Error('결과 파일의 모델 · 실행 방식이 이번과 달라 이어 쓸 수 없어요. 새 결과 파일 경로를 적어 주세요.')
  const out: Out = {
    note: 'MediAi 대화(specs/mediai-chat)에 eval-set.json을 넣은 날 답. 화면과 같은 코드로 차례마다 묻고 대화 기억을 이었다. 판정은 scripts/mediai-chat-grade.ts.',
    model: args.runtime.model,
    profile: args.runtime.profile,
    embed: 'bge-m3',
    ollama: version,
    machine: `CPU ${cpus().length}코어`,
    role: 'admin',
    date: set.today,
    commit,
    rows: [],
  }
  for (const unit of units) {
    // 다 끝난 묶음만 다시 쓴다(대화 기억은 첫 차례부터 다시 쌓아야 하므로 반쯤 한 대화는 처음부터)
    const done = unit.turns.map((t) => before?.rows.find((r) => r.id === t.id))
    if (done.every((r) => r !== undefined)) {
      out.rows.push(...(done as Out['rows']))
      continue
    }
    const turns: Turn[] = []
    for (const { id, say } of unit.turns) {
      const one = await turnOf(say, turns, sections, ai)
      if (one.turn) turns.push(one.turn)
      out.rows.push({ id, say, seconds: one.seconds, got: one.got, path: one.path, heard: one.heard })
      writeFileSync(output, `${JSON.stringify({ ...out, rows: [...out.rows, ...(before?.rows ?? []).filter((r) => !out.rows.some((o) => o.id === r.id))] }, null, 1)}\n`)
      const shown = one.got.route === 'read' ? JSON.stringify(one.got).slice(16, 110) : one.got.route === 'ask' ? `되물음: ${one.got.text.slice(0, 40)}` : one.got.route === 'calc' ? one.got.answer : `(${one.got.kind}) ${one.got.answer.slice(0, 70).replace(/\n/g, ' / ')}`
      console.log(`${id.padEnd(6)} ${String(one.seconds).padStart(5)}초 [${one.path}] ${say} → ${shown}${one.heard ? ` (알아들은 말: ${one.heard})` : ''}`)
    }
  }
  writeFileSync(output, `${JSON.stringify(out, null, 1)}\n`)
  const result = tally(set, out.rows)
  const line = (label: string, c: { n: number; right: number; wrong: number; held: number }) => console.log(`${label} ${c.n}: 정답 ${c.right} · 오답 ${c.wrong} · 보류 ${c.held}`)
  console.log(`\n${out.model} · ${out.profile} · Ollama ${out.ollama} → ${output}`)
  line('한 질문', result.singles)
  line('대화 전체', result.talks)
  line('대화 첫 차례를 뺀 이어 묻기', result.follows)
  console.log(`AI 컴퓨터로 간 ${result.ai.n}차례 · 가운데 ${result.ai.median}초 · 가장 긴 ${result.ai.max}초`)
  console.log(`오답: ${result.wrong.join(', ') || '없음'}\n틀린 금액: ${result.wrongAmounts.join(', ') || '없음'}\n있는데 없다고 한 것: ${result.denied.join(', ') || '없음'}`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
