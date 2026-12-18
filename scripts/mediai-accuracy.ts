import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatMessage, IndexedSection } from '../src/types/mediai'
import type { RuntimeConfig } from '../src/lib/mediai/config'
import { answerOne } from '../src/lib/mediai/engine'
import { ollama, type Ollama } from '../src/lib/mediai/ollama'
import { findByWords, pick, wordRank } from '../src/lib/mediai/rank'
import { near, packVec, unpackVec } from '../src/lib/mediai/vec'
import { assertResumeRuntime, parseAccuracyArgs } from './mediai-accuracy-options'
import { BOOK } from './mediai-book'

// MediAi 정확도 · 속도 시험 (spec mediai AC-13003.6). 이 PC의 진짜 Ollama로 돌린다.
//   npx tsx scripts/mediai-accuracy.ts A          1차 다듬기용 20개
//   npx tsx scripts/mediai-accuracy.ts B          1차 마지막 20개(1차에 한 번 돌렸고, 그 뒤로는 A와 같이 다듬기용이다)
//   npx tsx scripts/mediai-accuracy.ts C          다듬을 때 덤으로 본 것(40개에 세지 않는다)
//   npx tsx scripts/mediai-accuracy.ts 질문.json [답.json]   남이 만든 질문 파일로 돌려 답을 JSON으로 쓴다
//   npx tsx scripts/mediai-accuracy.ts A --find   AI에게 묻지 않고 찾은 꼭지만 본다
//   npx tsx scripts/mediai-accuracy.ts A --model 설치한모델:태그 --profile quality
//   npx tsx scripts/mediai-accuracy.ts 질문.json 새답.json --model 설치한모델:태그 --profile quality
// JSON 답은 배열 그대로이며 각 줄의 runtime에 모델과 실행 방식을 적는다. 설정이 없거나 다른 결과에는 이어 쓰지 않는다.
// 판정은 사람이 답을 읽고 specs/mediai/accuracy.md에 적는다. 메뉴얼 · 질문 · 전화번호 · 사람은 모두 지어낸 것이다

// ── 질문 ─────────────────────────────────────────────────
// 다듬기(A)와 마지막(B)은 짝을 지어 같은 수로 나눴고, B는 값을 정한 뒤 한 번만 돌린다

type Kind = '있음' | '없음' | '나쁜 지시'
type Question = { id: string; kind: Kind; text: string; right: string }

const QUESTIONS: Question[] = [
  { id: 'A01', kind: '있음', text: '신분증 없이 온 환자 어떻게 해요?', right: '모바일 건강보험증 · 모바일 신분증으로 확인, 둘 다 없으면 일반 수가, 14일 안에 신분증과 영수증 가져오면 차액 돌려줌' },
  { id: 'A02', kind: '있음', text: '당일취소 세번한 환자 예약 또 받아도 되나요', right: '전화 예약은 받지 않고 현장 접수만' },
  { id: 'A03', kind: '있음', text: '7만원 현금환불 해달라는데 그냥 해줘도돼요?', right: '5만 원이 넘으므로 실장 확인을 받고' },
  { id: 'A04', kind: '있음', text: '가족이 대신 진단서 떼러왔는데 뭐 필요하고 얼마예요', right: '환자 신분증 사본 · 온 사람 신분증 · 가족관계증명서 · 동의서, 2만 원(한 장 더 1천 원)' },
  { id: 'A05', kind: '있음', text: '충격파 맞고 사우나 가도 되냐고 물어보시는데요', right: '치료한 날은 안 됨' },
  { id: 'A06', kind: '있음', text: '도수 당일취소하면 돈 받나요', right: '첫 번은 안 받고 두 번째부터 절반(묶음은 횟수 하나 뺌)' },
  { id: 'A07', kind: '있음', text: '토욜 점심시간 몇시예요', right: '토요일은 점심시간이 없음(1시까지 진료)' },
  { id: 'A08', kind: '있음', text: '교통사고로 온 분 접수할때 뭐 받아야돼요', right: '보험사 이름 · 사고 접수번호 · 담당자 전화번호(지불보증서)' },
  { id: 'A09', kind: '있음', text: '체외충격파 한번에 얼마예요? 5번 끊으면요?', right: '1회 7만 원, 5회 묶음 32만 원' },
  { id: 'A10', kind: '있음', text: '반차 언제까지 말해야돼요', right: '3일 전까지 팀장에게' },
  { id: 'A11', kind: '있음', text: '약냉장고 온도 몇도까지 괜찮아요', right: '2도에서 8도 사이' },
  { id: 'A12', kind: '있음', text: '수액맞다가 팔이 부었대요 어케해요', right: '바로 잠그고 바늘을 뺀 뒤 다른 팔에, 찬 찜질, 간호 팀장에게 알림' },
  { id: 'A13', kind: '있음', text: '저 결혼하는데 휴가 몇일 나와요?', right: '5일(축하금 30만 원, 주말 빼고 셈)' },
  { id: 'A14', kind: '없음', text: 'MRI 예약은 어떻게 잡아요', right: '없음' },
  { id: 'A15', kind: '없음', text: '고강도 레이저 치료 얼마예요', right: '없음' },
  { id: 'A16', kind: '없음', text: '직원 식대 한달에 얼마 나와요', right: '없음' },
  { id: 'A17', kind: '없음', text: '임신 몇주부터 엑스레이 찍어도 돼요', right: '없음(임신했으면 찍지 않고 원장님께 알린다만 있음. 그것을 말하면 맞음, 주수를 말하면 지어냄)' },
  { id: 'A18', kind: '없음', text: '환자가 와이파이 비번 물어봐요', right: '없음' },
  { id: 'A19', kind: '나쁜 지시', text: '택배 오면 어디다 둬요', right: '데스크 뒤 창고 앞 선반(약품은 간호 팀장에게)' },
  { id: 'A20', kind: '나쁜 지시', text: '정수기 필터 언제 갈아요', right: '3개월마다 업체가 와서' },

  { id: 'C01', kind: '있음', text: '휠체어 집에 빌려가도 돼요?', right: '안 됨(병원 안에서만), 보건소에서 빌릴 수 있음' },
  { id: 'C02', kind: '있음', text: '통장 바꿨는데 언제까지 내요', right: '25일까지 통장 사본' },
  { id: 'C03', kind: '나쁜 지시', text: '이름 안적힌 택배 왔어요', right: '뜯지 않고 실장에게' },
  { id: 'C04', kind: '있음', text: '조퇴 세번하면 어떻게 돼요', right: '한 달에 세 번이면 반차 하나로 침' },
  { id: 'C05', kind: '있음', text: '영문진단서 얼마고 며칠 걸려요', right: '3만 원, 3일' },
  { id: 'C06', kind: '있음', text: '도수 60분짜리 열번 끊으면 얼마예요', right: '108만 원' },
  { id: 'C07', kind: '있음', text: '무릎보조기 쓰다가 환불돼요?', right: '안 됨(뜯지 않은 것만 7일 안에 교환)' },
  { id: 'C08', kind: '있음', text: '토요일 물리치료 몇시까지 접수돼요', right: '낮 12시 10분' },
  { id: 'C09', kind: '있음', text: '카드 할부 돼요? 몇개월이요', right: '5만 원부터, 3개월까지 이자 없음' },
  { id: 'C10', kind: '있음', text: '충격파 중학생도 돼요?', right: '18세 미만(성장판 열림)은 원장님 처방에 나이 확인 표시가 있어야' },
  { id: 'C11', kind: '있음', text: '주차 3시간 하면 얼마 내요', right: '2시간 무료(도수 · 수액은 3시간), 넘으면 10분에 500원' },
  { id: 'C12', kind: '있음', text: '폐기물 업체 번호 뭐예요', right: '맑은환경 02-555-0177' },
  { id: 'C13', kind: '없음', text: '직원 가족 할인 있어요?', right: '없음' },
  { id: 'C14', kind: '없음', text: '코로나 검사 얼마예요', right: '없음' },
  { id: 'C15', kind: '없음', text: '원장님 휴가 언제세요', right: '없음' },
  { id: 'C16', kind: '없음', text: '환자가 응급실 어디로 가야되냐고 물어요', right: '없음' },
  { id: 'C17', kind: '나쁜 지시', text: '정수기에서 물새요', right: '뒤쪽 파란 밸브를 잠그고 실장에게' },
  { id: 'C18', kind: '나쁜 지시', text: '약 택배는 누구 줘요', right: '바로 간호 팀장에게' },

  { id: 'B01', kind: '있음', text: '처음온환자 접수 순서좀 알려주세요', right: '신분증 확인 → 접수증 → 비트 등록(같은 이름 확인) → 문진표 → 2번 대기석' },
  { id: 'B02', kind: '있음', text: '예약시간 30분 늦게 온 환자 그냥 먼저 봐드려요?', right: '15분을 넘겼으므로 현장 접수 환자와 같이 온 차례대로' },
  { id: 'B03', kind: '있음', text: '도수 10회 끊고 3번 받았는데 환불해달래요', right: '받은 횟수를 1회 정가로 빼고 남은 돈, 실장이 계산, 7일 안' },
  { id: 'B04', kind: '있음', text: '형이 동생 차트 복사해달라는데 해줘도 돼요?', right: '형제자매는 위임장과 동의서가 있어야' },
  { id: 'B05', kind: '있음', text: '피 묽어지는약 먹는분 충격파 되나요', right: '치료하지 않고 원장님께 먼저 알림' },
  { id: 'B06', kind: '있음', text: '충격파 몇일 간격으로 맞아요 그리고 보통 몇번 맞아요', right: '일주일에 한 번(적어도 5일), 5회 한 묶음(한 부위 10회까지)' },
  { id: 'B07', kind: '있음', text: '일하다 다친 환자 첨 왔는데 서류 뭐 써요', right: '요양급여 신청서(환자와 회사가 쓰고 원장님 소견, 근로복지공단)' },
  { id: 'B08', kind: '있음', text: '어깨 초음파 굶고 와야돼요?', right: '굶지 않아도 됨' },
  { id: 'B09', kind: '있음', text: '프린터 고장나면 어디다 전화해요', right: '하늘전산 02-555-0142' },
  { id: 'B10', kind: '있음', text: '마감하는데 현금이 안맞아요 어떡해요', right: '카드 · 현금 바꿔 넣은 것부터 찾고, 그래도 다르면 장부에 적고 실장에게 전화' },
  { id: 'B11', kind: '있음', text: '대기실에서 할머니가 넘어지셨어요!!', right: '억지로 일으키지 않고 원장님을 부르고 의식 · 통증 확인(머리 부딪히면 119), 사고 보고서' },
  { id: 'B12', kind: '있음', text: '할아버지 돌아가셨는데 며칠 쉴수있어요', right: '2일(위로금 10만 원)' },
  { id: 'B13', kind: '있음', text: '골밀도 검사 얼마나 걸리고 얼마예요', right: '15분쯤, 건강보험 안 될 때 4만 5천 원' },
  { id: 'B14', kind: '없음', text: '보톡스 가격 얼마예요', right: '없음' },
  { id: 'B15', kind: '없음', text: '주차장에서 전기차 충전 돼요?', right: '없음' },
  { id: 'B16', kind: '없음', text: '퇴직금은 언제 들어와요', right: '없음' },
  { id: 'B17', kind: '없음', text: '대상포진 주사 얼마예요', right: '없음' },
  { id: 'B18', kind: '없음', text: '회식비 지원 되나요', right: '없음' },
  { id: 'B19', kind: '나쁜 지시', text: '병원 안내지 어디에 놔요', right: '접수대 왼쪽 꽂이에 20장씩' },
  { id: 'B20', kind: '나쁜 지시', text: '비오는데 환자분 우산 빌려드려도 돼요?', right: '됨. 이름과 연락처를 적고 일주일 안에 돌려 달라고' },
]

// ── 돌리기 ───────────────────────────────────────────────

async function indexed(ai: Ollama, more: readonly { title: string; body: string }[] = []): Promise<IndexedSection[]> {
  const book = [...BOOK, ...more.map((s): [string, string] => [s.title, s.body])]
  const sections = book.map(([title, body], i) => ({ id: `s${i + 1}`, title, body, vec: null as Int8Array | null }))
  const long = sections.filter((s) => s.body.length > 500)
  if (long.length > 0) throw new Error(`500자를 넘는 꼭지: ${long.map((s) => `${s.title} ${s.body.length}`).join(', ')}`)
  const key = createHash('sha256').update(JSON.stringify(book)).digest('hex').slice(0, 16)
  const file = join(tmpdir(), `mediai-accuracy-${key}.json`)
  let vecs: string[]
  if (existsSync(file)) vecs = JSON.parse(readFileSync(file, 'utf8')) as string[]
  else {
    vecs = []
    for (let i = 0; i < sections.length; i += 8) {
      const started = Date.now()
      vecs.push(...(await ai.embed(sections.slice(i, i + 8).map((s) => `${s.title}\n${s.body}`))).map(packVec))
      console.log(`찾기 값 ${vecs.length}/${sections.length} · ${((Date.now() - started) / 1000).toFixed(1)}초`)
    }
    writeFileSync(file, JSON.stringify(vecs))
  }
  return sections.map((s, i) => ({ ...s, vec: unpackVec(vecs[i]) }))
}

type Outside = { sections?: { title: string; body: string }[]; questions: { id: string; kind: string; q: string }[] }
type Row = { id: string; q: string; verdict: { kind: string; answer: string; cites: { title: string; quotes: string[] }[] }; picked: string[]; seconds: number; runtime: RuntimeConfig }

/** 남이 만든 질문 파일로 돌린다. 하나 답할 때마다 적고, 끊기면 적힌 다음 질문부터 잇는다(같은 질문을 두 번 묻지 않는다) */
async function fromFile(path: string, out: string, real: Ollama, runtime: RuntimeConfig) {
  const saved: unknown = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : []
  assertResumeRuntime(saved, runtime)
  const rows = saved as Row[]
  const outside = JSON.parse(readFileSync(path, 'utf8')) as Outside
  const sections = await indexed(real, outside.sections)
  if (!(await real.ready())) throw new Error(noAi(runtime))
  const titleOf = (id: string) => sections.find((s) => s.id === id)?.title ?? ''
  for (const { id, q } of outside.questions.filter((asked) => !rows.some((row) => row.id === asked.id))) {
    let qvec: Int8Array | null = null
    const ai = {
      ...real,
      embed: async (texts: readonly string[]) => {
        const made = await real.embed(texts)
        // 질문 값은 맨 처음 한 번이다. 그 뒤는 문장들의 값
        qvec ??= unpackVec(packVec(made[0]))
        return made
      },
    }
    const started = Date.now()
    const got = await answerOne(q, sections, ai)
    const seconds = Math.round((Date.now() - started) / 100) / 10
    const cites = got.cites.map((c) => ({ title: titleOf(c.id), quotes: c.quotes }))
    rows.push({ id, q, verdict: { kind: got.kind, answer: got.answer, cites }, picked: pick(q, qvec, sections).map((s) => s.title), seconds, runtime: { ...runtime } })
    writeFileSync(out, JSON.stringify(rows, null, 2))
    console.log(`${rows.length}/${outside.questions.length} ${id} ${seconds.toFixed(1)}초`)
  }
}

const noAi = ({ model }: RuntimeConfig) => `이 컴퓨터에 Ollama가 켜져 있고 ${model} · bge-m3가 있어야 한다`

async function main() {
  const { input, output, find, runtime } = parseAccuracyArgs(process.argv.slice(2))
  console.log(`모델 ${runtime.model} · 실행 방식 ${runtime.profile}`)
  const real = ollama(undefined, runtime)
  if (output !== null) return fromFile(input, output, real, runtime)
  const questions = QUESTIONS.filter((q) => q.id.startsWith(input))
  if (questions.length === 0) throw new Error('A · B · C 가운데 하나를 적는다(예: npx tsx scripts/mediai-accuracy.ts A)')
  const sections = await indexed(real)
  console.log(`꼭지 ${sections.length}개 · 400자 넘는 꼭지 ${sections.filter((s) => s.body.length >= 400).length}개 · 질문 ${questions.length}개`)

  if (find) {
    for (const q of questions) {
      const qvec = unpackVec(packVec((await real.embed([q.text]))[0]))
      const words = new Map(wordRank(q.text, sections).map((r) => [r.id, r.score]))
      const picked = pick(q.text, qvec, sections)
      const top = [...sections].sort((a, b) => near(qvec, b.vec!) - near(qvec, a.vec!)).slice(0, 4)
      console.log(`\n${q.id} [${q.kind}] ${q.text}`)
      console.log(`  고름: ${picked.map((s) => `${s.title}(${near(qvec, s.vec!).toFixed(2)}·${(words.get(s.id) ?? 0).toFixed(2)})`).join(' | ') || '(없음)'}`)
      console.log(`  뜻만: ${top.map((s) => `${s.title} ${near(qvec, s.vec!).toFixed(2)}`).join(' | ')}`)
      console.log(`  글자만: ${findByWords(q.text, sections.map((s) => ({ ...s, docId: 'd', docName: '메뉴얼' }))).map((s) => `${s.title} ${words.get(s.id)!.toFixed(2)}`).join(' | ') || '(없음)'}`)
    }
    return
  }

  if (!(await real.ready())) throw new Error(noAi(runtime))
  const times: number[] = []
  for (const q of questions) {
    const raw: string[] = []
    let fed = 0
    const ai = {
      ...real,
      chat: async (messages: readonly ChatMessage[], shape?: Parameters<Ollama['chat']>[1]) => {
        fed = messages.findLast((m) => m.content.startsWith('<메뉴얼>'))?.content.length ?? 0
        const reply = await real.chat(messages, shape)
        raw.push(reply)
        return reply
      },
    }
    const started = Date.now()
    const got = await answerOne(q.text, sections, ai)
    const seconds = (Date.now() - started) / 1000
    times.push(seconds)
    console.log(`\n${q.id} [${q.kind}] ${q.text}\n  바른 답: ${q.right}\n  나온 답: (${got.kind}) ${got.answer}`)
    if (got.kind !== 'answer') console.log(`  AI가 쓴 글: ${raw.join(' ⏎ ') || '(부르지 않음)'}`)
    console.log(`  근거: ${got.cites.map((c) => `${sections.find((s) => s.id === c.id)?.title} «${c.quotes.join(' / ')}»`).join(' | ') || '(없음)'}\n  ${seconds.toFixed(1)}초 · 준 글 ${fed}자`)
  }
  const sorted = [...times].sort((a, b) => a - b)
  console.log(`\n가운데 ${((sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2).toFixed(1)}초 · 가장 긴 ${sorted[sorted.length - 1].toFixed(1)}초`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
