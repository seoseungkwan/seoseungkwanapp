import { addDays } from '@/lib/analytics/dates'
import { asksPrice } from '@/lib/mediai/item'
import { priceAnswer } from '@/lib/mediai/price'
import { wordRank } from '@/lib/mediai/rank'
import { grams, sentences } from '@/lib/mediai/text'
import type { IndexedSection, Verdict } from '@/types/mediai'
import { DEMO_USER_ID } from '../../mode'
import { DemoError } from '../../store'
import type { DemoDb, DemoPack, Row } from '../../types'
import { at, idOf } from './common'
import { MANUAL } from './manual'

// MediAi: 지어낸 메뉴얼과 묻기. 진짜는 AI 컴퓨터가 답을 적어 주지만, 체험은 같은 창 안에서 낱말이 겹치는 꼭지를 찾아
// 그 꼭지의 문장을 그대로 옮긴다(바깥 AI를 부르지 않음). 금액은 진짜와 같은 가격 읽기(lib/mediai/price.ts)로 답한다

const SAMPLE = '(체험판 예시 답이에요. 로그인하면 우리 병원 메뉴얼로 답해요.)'
/** 낱말 겹침이 이보다 적으면 메뉴얼에 없는 것으로 본다 */
const FLOOR = 0.22
/** 뜻으로 찾는 일은 진짜 AI 컴퓨터의 몫이라, 자주 쓰는 다른 말만 메뉴얼의 말로 덧붙인다 */
const SAME: readonly [RegExp, string][] = [
  [/연차|월차|반차/, '휴가 쓰는 방법'],
  [/초진|신환/, '처음 오신 환자'],
  [/(?:^|\s)차(?:는|를|가|\s).*(?:대|세우)/, '주차 등록'],
  [/어지러/, '환자가 어지럽다고'],
  [/바늘|폐기물|주사기/, '주사실 폐기물 버리는'],
  [/핫팩|뜨거/, '찜질 화상 핫팩'],
  [/노쇼|미루|당겨/, '예약 시간을 바꾸거나 취소'],
  [/병가|몸살/, '아파서 못 나올 때'],
]
const LINES = 3
const DAY_MAX = 200
/** 물은 뒤 이만큼 지나면 '답하는 중', 또 이만큼이면 답이 온다 */
const WORK_MS = 700
const DONE_MS = 2200
const NONE: Verdict = { kind: 'none', answer: '', cites: [] }

const sectionId = (title: string) => idOf(`mediai:${title}`)
const ASKED = new Map(MANUAL.flatMap((doc) => doc.sections.map((one) => [sectionId(one.title), one.asked ?? 0] as const)))

/** 질문마다 물은 때(이 창의 시계). 새로 고쳐 모르는 질문은 이미 답이 온 것으로 친다 */
const askedAt = new Map<string, number>()

function indexed(db: DemoDb): IndexedSection[] {
  const gone = new Set(db.rows('mediai_docs').filter((doc) => doc.gone_at != null).map((doc) => doc.id))
  return db
    .rows('mediai_sections')
    .filter((row) => row.gone_at == null && !gone.has(row.doc_id))
    .map((row) => ({ id: String(row.id), title: String(row.title), body: String(row.body), vec: null }))
}

/** 질문과 많이 겹치는 문장 세 줄까지. 원문 차례대로 */
function linesFor(question: string, body: string): string[] {
  const words = grams(question)
  const all = sentences(body)
  const share = all.map((line) => [...grams(line).keys()].filter((gram) => words.has(gram)).length)
  const best = [...all.keys()].sort((a, b) => share[b]! - share[a]! || a - b).slice(0, LINES)
  return best.sort((a, b) => a - b).map((i) => all[i]!)
}

/** 문장들 → 답. 표 줄('항목: 진단서, 금액: 20,000원')은 읽기 쉽게 '진단서 20,000원'으로. 근거 줄은 원문 그대로다 */
const told = (section: IndexedSection, quotes: string[]): Verdict => ({
  kind: 'answer',
  answer: [...quotes.map((line) => line.replace(/^항목: (.+), 금액: (.+)$/, '$1 $2')), SAMPLE].join('\n'),
  cites: [{ id: section.id, quotes }],
})

export function answerOf(question: string, sections: readonly IndexedSection[]): Verdict {
  // 자주 묻는 것(꼭지 제목)을 누르면 그 꼭지 글 전부
  const titled = sections.find((one) => one.title === question)
  if (titled) return told(titled, sentences(titled.body))
  if (asksPrice(question)) {
    const told = priceAnswer(question, sections)
    if (told && told.kind !== 'none') return { ...told, answer: `${told.answer}\n${SAMPLE}` }
  }
  const meant = [question, ...SAME.filter(([word]) => word.test(question)).map(([, same]) => same)].join(' ')
  const [top] = wordRank(meant, sections)
  const section = top && top.score >= FLOOR ? sections.find((one) => one.id === top.id) : undefined
  if (!section) return NONE
  return told(section, linesFor(meant, section.body))
}

const mine = (db: DemoDb, id: unknown): Row | undefined => db.rows('mediai_questions').find((row) => row.id === id)

export const mediaiPack: DemoPack = {
  tables: (w) => ({
    mediai_docs: MANUAL.map((doc, i) => ({ id: idOf(`mediai-doc:${doc.name}`), name: doc.name, kind: 'file', created_at: at(addDays(w.today, -70 + i), '14:00'), gone_at: null })),
    mediai_sections: MANUAL.flatMap((doc) =>
      doc.sections.map((one, ord) => ({ id: sectionId(one.title), doc_id: idOf(`mediai-doc:${doc.name}`), ord, title: one.title, body: one.body.join('\n'), gone_at: null, created_at: at(addDays(w.today, -70), '14:00') })),
    ),
    mediai_questions: [],
  }),
  rpc: {
    mediai_ask(args, db, w) {
      const text = String(args.p_text ?? '').trim()
      if ([...text].length < 2 || [...text].length > 300) throw new DemoError('22023', 'bad question')
      const before = db.rows('mediai_questions')
      if (before.filter((row) => row.day === w.today).length >= DAY_MAX) throw new DemoError('P0429', 'too many questions')
      db.update('mediai_questions', (row) => row.state === 'wait', { state: 'gone', text: '' })
      const verdict = answerOf(text, indexed(db))
      const [row] = db.insert('mediai_questions', [{ user_id: DEMO_USER_ID, day: w.today, text: '', state: 'wait', ...verdict, left_at: null }])
      askedAt.set(String(row!.id), performance.now())
      return { id: row!.id, ahead: 0 }
    },
    mediai_my(args, db) {
      const row = mine(db, args.p_id)
      if (!row) return null
      const waited = performance.now() - (askedAt.get(String(row.id)) ?? -DONE_MS)
      const state = row.state === 'gone' ? 'gone' : waited < WORK_MS ? 'wait' : waited < DONE_MS ? 'work' : 'done'
      if (state === 'done' && row.state !== 'done') db.update('mediai_questions', (one) => one.id === row.id, { state })
      const done = state === 'done'
      return { state, kind: done ? row.kind : null, answer: done ? row.answer : '', cites: done ? row.cites : [], ahead: 0, on: true }
    },
    mediai_drop(args, db) {
      db.update('mediai_questions', (row) => row.id === args.p_id && row.state === 'wait', { state: 'gone' })
    },
    mediai_leave(args, db) {
      const text = String(args.p_text ?? '').trim()
      const left = db.update('mediai_questions', (row) => row.id === args.p_id && row.state === 'done' && row.kind === 'none', { text, left_at: new Date().toISOString() })
      if (left.length === 0) throw new DemoError('22023', 'cannot leave')
    },
    mediai_on: () => true,
    mediai_top: (_args, db) =>
      indexed(db)
        .map((section, i) => ({ id: section.id, title: section.title, i, n: ASKED.get(section.id) ?? 0 }))
        .sort((a, b) => b.n - a.n || a.i - b.i)
        .slice(0, 8)
        .map(({ id, title }) => ({ id, title })),
  },
}
