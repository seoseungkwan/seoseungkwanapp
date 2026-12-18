// MediAi 저장 함수 (specs/mediai TASK-1, REQ-13001, design.md 2 · 6절). 실제 Supabase에 붙지 않는다.
// 가짜 클라이언트가 함수(rpc)와 표 읽기에 무엇이 나갔는지 적어 둔다. 함수 · 표 권한은 supabase/mediai.rls.test.ts가 증명한다.
// 메뉴얼 글 · 질문 · 병원 이름 · 번호 모양 글은 모두 지어낸 값이다
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Verdict } from '@/types/mediai'
import {
  MediaiError,
  ask,
  closeLeft,
  computerStore,
  dropDoc,
  dropQuestion,
  isOn,
  leaveQuestion,
  listDocs,
  listLeft,
  listNotes,
  listSections,
  putDoc,
  readMine,
  saveNote,
  topTitles,
  writeAnswer,
} from './mediai'

const { supabaseBrowser } = vi.hoisted(() => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

const SECRET = 'secret detail' // 서버 답에 섞여 온 글자. 밖으로 나가면 안 된다
const QUESTION = '수납 마감은 몇 시인가요'
const Q_ID = '6a1f0c2e-3b4d-4e5f-8a6b-7c8d9e0f1a21'
const DOC_1 = '7a1f0c2e-3b4d-4e5f-8a6b-7c8d9e0f1a01'
const DOC_2 = '7a1f0c2e-3b4d-4e5f-8a6b-7c8d9e0f1a02'
const S_1 = '8a1f0c2e-3b4d-4e5f-8a6b-7c8d9e0f1a01'
const S_2 = '8a1f0c2e-3b4d-4e5f-8a6b-7c8d9e0f1a02'
const S_3 = '8a1f0c2e-3b4d-4e5f-8a6b-7c8d9e0f1a03'
const AT = '2026-12-13T01:02:03.456789+00:00'

type Reply = { data?: unknown; error?: unknown; status?: number }
type Call = { target: string; steps: [string, ...unknown[]][] }
const METHODS = ['select', 'order', 'range', 'is', 'eq'] as const

/** 받은 부름을 적는 가짜 클라이언트. 답은 부른 곳(rpc:이름 · 표 이름)마다 차례로 하나씩, 마지막 답은 되풀이 */
function fake(replies: Record<string, Reply[] | Reply>) {
  const calls: Call[] = []
  const queues = Object.fromEntries(Object.entries(replies).map(([key, value]) => [key, Array.isArray(value) ? [...value] : [value]]))
  const start = (target: string, steps: Call['steps']) => {
    const call: Call = { target, steps }
    calls.push(call)
    const builder: Record<string, unknown> = {}
    for (const name of METHODS) {
      builder[name] = (...args: unknown[]) => {
        call.steps.push([name, ...args])
        return builder
      }
    }
    builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
      const queue = queues[target] ?? []
      const reply = (queue.length > 1 ? queue.shift() : queue[0]) ?? { data: null }
      return Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null, status: reply.status ?? (reply.error ? 400 : 200) }).then(resolve, reject)
    }
    return builder
  }
  supabaseBrowser.mockReturnValue({
    rpc: (name: string, args?: unknown) => start(`rpc:${name}`, [['rpc', args]]),
    from: (table: string) => start(table, []),
  })
  return calls
}

const failure = (code: string, status = 400): Reply => ({ error: { message: SECRET, details: SECRET, hint: SECRET, code }, status })
const argsOf = (calls: Call[], at = 0) => calls[at]?.steps[0]?.[1]
const targets = (calls: Call[]) => calls.map((call) => call.target)

async function caught(run: () => Promise<unknown>): Promise<MediaiError> {
  const thrown: unknown = await run().then(
    () => {
      throw new Error('오류가 나야 한다')
    },
    (error: unknown) => error,
  )
  expect(thrown).toBeInstanceOf(MediaiError)
  const error = thrown as MediaiError
  for (const secret of [SECRET, QUESTION]) {
    expect(`${error.message} ${String(error)} ${error.stack ?? ''} ${JSON.stringify(error)} ${String(error.cause ?? '')}`).not.toContain(secret)
  }
  return error
}
const codeOf = async (run: () => Promise<unknown>) => (await caught(run)).code

beforeEach(() => {
  supabaseBrowser.mockReset()
})

// ── 모든 함수가 같은 실패 규칙을 따른다 ──────────────────────────────────────
const VERDICT: Verdict = { kind: 'answer', answer: '저녁 7시예요.', cites: [{ id: S_1, quotes: ['수납은 저녁 7시에 마감한다.'] }] }
const SCREEN: [string, () => Promise<unknown>, string][] = [
  ['ask', () => ask(QUESTION), 'E-MEDIAI-ASK'],
  ['readMine', () => readMine(Q_ID), 'E-MEDIAI-READ'],
  ['dropQuestion', () => dropQuestion(Q_ID), 'E-MEDIAI-SAVE'],
  ['leaveQuestion', () => leaveQuestion(Q_ID, QUESTION), 'E-MEDIAI-SAVE'],
  ['isOn', () => isOn(), 'E-MEDIAI-READ'],
  ['topTitles', () => topTitles(), 'E-MEDIAI-READ'],
  ['listSections', () => listSections(), 'E-MEDIAI-READ'],
  ['listDocs', () => listDocs(), 'E-MEDIAI-READ'],
  ['putDoc', () => putDoc('가짜', [{ title: '가', body: '나' }], null), 'E-MEDIAI-SAVE'],
  ['dropDoc', () => dropDoc(DOC_1), 'E-MEDIAI-SAVE'],
  ['listLeft', () => listLeft(), 'E-MEDIAI-READ'],
  ['writeAnswer', () => writeAnswer(Q_ID, '제목', '답'), 'E-MEDIAI-SAVE'],
  ['closeLeft', () => closeLeft(Q_ID), 'E-MEDIAI-SAVE'],
  ['listNotes', () => listNotes(), 'E-MEDIAI-READ'],
  ['saveNote', () => saveNote(S_1, '답'), 'E-MEDIAI-SAVE'],
]
const COMPUTER: [string, () => Promise<unknown>, string][] = [
  ['next', () => computerStore().next(true), 'E-MEDIAI-READ'],
  ['answer', () => computerStore().answer(Q_ID, VERDICT), 'E-MEDIAI-SAVE'],
  ['index', () => computerStore().index(), 'E-MEDIAI-READ'],
  ['setVecs', () => computerStore().setVecs([{ id: S_1, vec: 'AAAA' }]), 'E-MEDIAI-SAVE'],
]

/** 어디를 부르든 같은 답을 주는 클라이언트 */
function always(reply: Reply) {
  const builder: Record<string, unknown> = {}
  for (const name of METHODS) builder[name] = () => builder
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null, status: reply.status ?? 200 }).then(resolve)
  supabaseBrowser.mockReturnValue({ rpc: () => builder, from: () => builder })
}

describe('AC-13001.2 실패는 번호 하나로만', () => {
  it.each([...SCREEN, ...COMPUTER])('AC-13001.2: %s 실패는 정해 둔 번호이고 Supabase 글 · 입력값을 옮기지 않는다', async (_name, run, code) => {
    always(failure('XX000'))
    expect(await codeOf(run)).toBe(code)
    always({ ...failure(''), status: 0 }) // 연결 실패(postgrest-js는 status 0으로 돌려준다)
    expect(await codeOf(run)).toBe(code)
    supabaseBrowser.mockReturnValue({
      rpc: () => {
        throw new Error(SECRET)
      },
      from: () => {
        throw new Error(SECRET)
      },
    })
    expect(await codeOf(run)).toBe(code)
    supabaseBrowser.mockImplementation(() => {
      throw new Error(SECRET)
    })
    expect(await codeOf(run)).toBe(code)
  })

  it.each(COMPUTER)('AC-13001.5: AI 컴퓨터 %s는 거부(42501)와 401을 E-MEDIAI-LOGIN으로 바꾼다', async (_name, run) => {
    always(failure('42501', 403))
    expect(await codeOf(run)).toBe('E-MEDIAI-LOGIN')
    always(failure('PGRST303', 401))
    expect(await codeOf(run)).toBe('E-MEDIAI-LOGIN')
  })

  it.each(SCREEN)('AC-13001.2: 탭 화면 %s의 거부는 AI 컴퓨터 글(E-MEDIAI-LOGIN)이 아니다', async (_name, run, code) => {
    always(failure('42501', 403))
    expect(await codeOf(run)).toBe(code)
  })
})

describe('AC-13001.3 ask', () => {
  it('AC-13001.3: 앞뒤 빈칸을 뺀 글만 보내고 id와 앞에 기다리는 수를 준다', async () => {
    const calls = fake({ 'rpc:mediai_ask': { data: { id: Q_ID, ahead: 2 } } })
    expect(await ask(`  ${QUESTION}\n`)).toEqual({ id: Q_ID, ahead: 2 })
    expect(targets(calls)).toEqual(['rpc:mediai_ask'])
    expect(argsOf(calls)).toEqual({ p_text: QUESTION, p_context: '' })
  })

  it('AC-13001.3: 하루 한도(P0429)는 E-MEDIAI-LIMIT이다', async () => {
    fake({ 'rpc:mediai_ask': failure('P0429', 500) })
    expect(await codeOf(() => ask(QUESTION))).toBe('E-MEDIAI-LIMIT')
  })

  it('AC-13001.3: 개인정보 모양(전화 · 주민번호 · 메일)과 2~300자 밖의 글은 보내지 않는다', async () => {
    const calls = fake({})
    for (const text of ['010-0000-1234 환자요', '900101-1234567 환자요', 'fake@fake.test로 보내요', '가', '  ', '가'.repeat(301)]) {
      expect(await codeOf(() => ask(text)), text.slice(0, 20)).toBe('E-MEDIAI-ASK')
    }
    expect(calls).toEqual([])
  })

  it('AC-13005.6: 자주 묻는 것(관리자가 넣은 제목)은 전화번호 모양이 있어도 보낸다. 길이는 그대로 본다', async () => {
    const calls = fake({ 'rpc:mediai_ask': { data: { id: Q_ID, ahead: 0 } } })
    expect(await ask('대표번호 02-000-0000 안내', true)).toEqual({ id: Q_ID, ahead: 0 })
    expect(await codeOf(() => ask('가', true))).toBe('E-MEDIAI-ASK')
    expect(calls).toHaveLength(1)
  })

  it('AC-13001.3: 답 모양이 틀리면 실패다', async () => {
    for (const data of [null, {}, { id: '', ahead: 0 }, { id: Q_ID }, { id: Q_ID, ahead: -1 }, { id: Q_ID, ahead: 1.5 }, [Q_ID]]) {
      fake({ 'rpc:mediai_ask': { data } })
      expect(await codeOf(() => ask(QUESTION)), JSON.stringify(data)).toBe('E-MEDIAI-ASK')
    }
  })
})

describe('AC-13001.4 readMine · dropQuestion · leaveQuestion · isOn', () => {
  const row = { state: 'done', kind: 'answer', answer: VERDICT.answer, cites: VERDICT.cites, ahead: 0, on: true }

  it('AC-13001.4: 기다리는 동안은 verdict가 null이고 답이 오면 답과 근거를 준다', async () => {
    const calls = fake({ 'rpc:mediai_my': [{ data: { ...row, state: 'wait', kind: null, answer: '', cites: [], ahead: 3, on: false } }, { data: row }] })
    expect(await readMine(Q_ID)).toEqual({ state: 'wait', verdict: null, ahead: 3, on: false })
    expect(await readMine(Q_ID)).toEqual({ state: 'done', verdict: VERDICT, ahead: 0, on: true })
    expect(argsOf(calls)).toEqual({ p_id: Q_ID })
  })

  it('AC-13001.4: 없는 질문은 null, 틀린 근거는 그 근거만 버리고, 상태 · 종류 · 수가 틀리면 실패다', async () => {
    fake({ 'rpc:mediai_my': { data: null } })
    expect(await readMine(Q_ID)).toBeNull()
    fake({ 'rpc:mediai_my': { data: { ...row, cites: [null, { id: 1, quotes: [] }, { id: S_1 }, { id: S_2, quotes: ['글', 3] }, VERDICT.cites[0]] } } })
    expect((await readMine(Q_ID))?.verdict?.cites).toEqual([{ id: S_2, quotes: ['글'] }, VERDICT.cites[0]])
    for (const bad of [{ state: 'etc' }, { kind: 'etc' }, { kind: null }, { answer: 1 }, { cites: {} }, { ahead: '0' }, { on: null }]) {
      fake({ 'rpc:mediai_my': { data: { ...row, ...bad } } })
      expect(await codeOf(() => readMine(Q_ID)), JSON.stringify(bad)).toBe('E-MEDIAI-READ')
    }
  })

  it('AC-13001.7: 거두기는 질문 id만, 남기기는 id와 질문 글을 보낸다', async () => {
    const calls = fake({})
    await dropQuestion(Q_ID)
    await leaveQuestion(Q_ID, QUESTION)
    expect(calls.map((call) => [call.target, call.steps[0][1]])).toEqual([
      ['rpc:mediai_drop', { p_id: Q_ID }],
      ['rpc:mediai_leave', { p_id: Q_ID, p_text: QUESTION }],
    ])
  })

  it('AC-13001.5: isOn은 참 · 거짓만 받는다', async () => {
    fake({ 'rpc:mediai_on': [{ data: true }, { data: false }, { data: 'true' }] })
    expect(await isOn()).toBe(true)
    expect(await isOn()).toBe(false)
    expect(await codeOf(() => isOn())).toBe('E-MEDIAI-READ')
  })
})

describe('AC-13001.10 topTitles', () => {
  it('AC-13001.10: id와 제목만 받은 차례로 주고 틀린 줄은 버린다', async () => {
    fake({ 'rpc:mediai_top': { data: [{ id: S_2, title: '주차 안내', text: SECRET }, { id: S_1 }, null, { id: S_1, title: '수납 마감 시간' }] } })
    expect(await topTitles()).toEqual([{ id: S_2, title: '주차 안내' }, { id: S_1, title: '수납 마감 시간' }])
    fake({ 'rpc:mediai_top': { data: {} } })
    expect(await codeOf(() => topTitles())).toBe('E-MEDIAI-READ')
  })
})

describe('AC-13001.2 listSections', () => {
  const docs = [{ id: DOC_2, name: '먼저 넣은 메뉴얼' }, { id: DOC_1, name: '나중 메뉴얼' }]
  const section = (id: string, docId: string, ord: number, title: string) => ({ id, doc_id: docId, ord, title, body: `${title} 글` })

  it('AC-13001.2: 안 빠진 꼭지를 메뉴얼 넣은 차례 · 꼭지 차례로 메뉴얼 이름을 붙여 준다. 찾기 값은 묻지 않는다', async () => {
    const calls = fake({
      mediai_docs: { data: docs },
      mediai_sections: { data: [section(S_1, DOC_1, 0, '하나'), section(S_2, DOC_2, 0, '둘'), section(S_3, DOC_2, 1, '셋')] },
    })
    expect(await listSections()).toEqual([
      { id: S_2, docId: DOC_2, docName: '먼저 넣은 메뉴얼', title: '둘', body: '둘 글' },
      { id: S_3, docId: DOC_2, docName: '먼저 넣은 메뉴얼', title: '셋', body: '셋 글' },
      { id: S_1, docId: DOC_1, docName: '나중 메뉴얼', title: '하나', body: '하나 글' },
    ])
    expect(calls).toEqual([
      { target: 'mediai_docs', steps: [['select', 'id,name'], ['is', 'gone_at', null], ['order', 'created_at'], ['order', 'id'], ['range', 0, 999]] },
      { target: 'mediai_sections', steps: [['select', 'id,doc_id,ord,title,body'], ['is', 'gone_at', null], ['order', 'doc_id'], ['order', 'ord'], ['order', 'id'], ['range', 0, 999]] },
    ])
  })

  it('AC-13001.2: 1,000줄씩 끝까지 읽고, 쪽 하나라도 실패하면 반쪽 목록 대신 실패다', async () => {
    const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => section(`${S_1.slice(0, -6)}${String(from + i).padStart(6, '0')}`, DOC_1, from + i, `꼭지 ${from + i}`))
    const calls = fake({ mediai_docs: { data: docs }, mediai_sections: [{ data: page(0, 1000) }, { data: page(1000, 1000) }, { data: page(2000, 3) }] })
    const all = await listSections()
    expect(all).toHaveLength(2003)
    expect(all[2002].title).toBe('꼭지 2002')
    expect(calls.filter((c) => c.target === 'mediai_sections').map((c) => c.steps.at(-1))).toEqual([['range', 0, 999], ['range', 1000, 1999], ['range', 2000, 2999]])
    fake({ mediai_docs: { data: docs }, mediai_sections: [{ data: page(0, 1000) }, failure('57014', 500)] })
    expect(await codeOf(() => listSections())).toBe('E-MEDIAI-READ')
  })

  it('AC-13001.2: 모양이 틀린 줄 · 메뉴얼이 없는 꼭지(읽는 사이 빠짐) · 겹친 줄은 버린다', async () => {
    fake({
      mediai_docs: { data: [...docs, { id: 3, name: '가' }] },
      mediai_sections: { data: [section(S_1, DOC_1, 0, '하나'), section(S_1, DOC_1, 0, '하나'), section(S_2, 'x', 0, '둘'), { ...section(S_3, DOC_1, 1, '셋'), body: null }, null] },
    })
    expect((await listSections()).map((s) => s.id)).toEqual([S_1])
  })

  it('AC-13001.2: 진짜 supabase-js로도 두 표를 그 칸 · 거르기 · 차례로 묻는다', async () => {
    const urls: URL[] = []
    const client = createClient('http://localhost:54321', 'fake-anon-key', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: async (input) => {
          const url = new URL(String(input))
          urls.push(url)
          const body = url.pathname.endsWith('mediai_docs') ? docs : [section(S_1, DOC_1, 0, '하나')]
          return new Response(JSON.stringify(body), { status: 200 })
        },
      },
    })
    supabaseBrowser.mockReturnValue(client)
    expect(await listSections()).toHaveLength(1)
    expect(urls.map((u) => [u.pathname, u.searchParams.get('select'), u.searchParams.get('gone_at'), u.searchParams.get('order'), u.searchParams.get('limit')])).toEqual([
      ['/rest/v1/mediai_docs', 'id,name', 'is.null', 'created_at.asc,id.asc', '1000'],
      ['/rest/v1/mediai_sections', 'id,doc_id,ord,title,body', 'is.null', 'doc_id.asc,ord.asc,id.asc', '1000'],
    ])
  })
})

describe('AC-13001.8 메뉴얼 넣기 · 빼기 · 답 적기', () => {
  it('AC-13001.8: putDoc은 이름(앞뒤 빈칸 뺌) · 꼭지의 제목과 글만 · 바꿀 id를 한 번에 보낸다', async () => {
    const calls = fake({ 'rpc:mediai_put_doc': { data: DOC_1 } })
    const sections = [{ title: '가', body: '나', extra: SECRET }]
    await putDoc(' 가짜 메뉴얼.hwp ', sections, null)
    await putDoc('가짜 메뉴얼.hwp', sections, DOC_2)
    expect(calls.map((call) => call.steps[0][1])).toEqual([
      { p_name: '가짜 메뉴얼.hwp', p_sections: [{ title: '가', body: '나' }], p_replace: null },
      { p_name: '가짜 메뉴얼.hwp', p_sections: [{ title: '가', body: '나' }], p_replace: DOC_2 },
    ])
  })

  it('AC-13001.8: 빼기 · 답 적기 · 답 없이 치우기 · 답 고치기가 정해 둔 함수와 값만 부른다', async () => {
    const calls = fake({})
    await dropDoc(DOC_1)
    await writeAnswer(Q_ID, ' 주차권 ', ' 접수대에서 받아요.\n')
    await closeLeft(Q_ID)
    await saveNote(S_1, '고친 답')
    await saveNote(S_1, ' \n')
    expect(calls.map((call) => [call.target, call.steps[0][1]])).toEqual([
      ['rpc:mediai_drop_doc', { p_id: DOC_1 }],
      ['rpc:mediai_write_answer', { p_id: Q_ID, p_title: '주차권', p_answer: '접수대에서 받아요.' }],
      ['rpc:mediai_left_close', { p_id: Q_ID }],
      ['rpc:mediai_note_save', { p_id: S_1, p_body: '고친 답' }],
      ['rpc:mediai_note_save', { p_id: S_1, p_body: '' }],
    ])
  })

  it('AC-13001.8: listDocs · listNotes는 받은 차례 그대로이고 틀린 줄은 버린다', async () => {
    const doc = { id: DOC_1, name: '가짜 메뉴얼', kind: 'file', count: 3, ready: 1, createdAt: AT }
    const note = { ...doc, id: DOC_2, name: '직접 적은 답', kind: 'note' }
    fake({
      'rpc:mediai_docs_list': { data: [doc, { ...doc, kind: 'etc' }, { ...doc, count: -1 }, { ...doc, ready: null }, { ...doc, createdAt: '어제' }, null, note] },
      'rpc:mediai_notes': { data: [{ id: S_1, title: '주차권', body: '접수대에서 받아요.' }, { id: S_2, title: 3, body: '' }] },
    })
    expect(await listDocs()).toEqual([doc, note])
    expect(await listNotes()).toEqual([{ id: S_1, title: '주차권', body: '접수대에서 받아요.' }])
  })
})

describe('AC-13001.9 listLeft', () => {
  it('AC-13001.9: 묶음마다 글 · 병원 이름들 · 횟수 · 마지막 날을 주고 틀린 줄은 버린다', async () => {
    const left = { id: Q_ID, text: '주차권은 어디서 받나요', hospitals: ['가나의원'], times: 2, lastAt: AT }
    fake({ 'rpc:mediai_left_list': { data: [left, { ...left, text: '' }, { ...left, hospitals: [1] }, { ...left, times: 0 }, { ...left, lastAt: null }, { ...left, id: DOC_1, hospitals: [] }] } })
    expect(await listLeft()).toEqual([left, { ...left, id: DOC_1, hospitals: [] }])
  })
})

describe('AC-13001.5 AC-13001.6 computerStore', () => {
  const job = { question: { id: Q_ID, text: QUESTION }, ver: 4, todo: 2, today: 7 }

  it('AC-13001.5: next는 질문 하나(또는 null)와 판 번호 · 할 것 · 오늘 답한 수를 준다', async () => {
    const calls = fake({ 'rpc:mediai_next': [{ data: job }, { data: { ...job, question: null } }] })
    const store = computerStore()
    expect(await store.next(true)).toEqual({ ...job, question: { ...job.question, context: [] } })
    expect(await store.next(false)).toEqual({ ...job, question: null })
    expect(calls.map((call) => call.steps[0][1])).toEqual([{ p_take: true }, { p_take: false }])
    for (const bad of [null, { ...job, ver: null }, { ...job, question: { id: Q_ID } }, { ...job, todo: -1 }, { ...job, today: undefined }]) {
      fake({ 'rpc:mediai_next': { data: bad } })
      expect(await codeOf(() => computerStore().next(true)), JSON.stringify(bad)).toBe('E-MEDIAI-READ')
    }
  })

  it('AC-13001.6: answer는 종류 · 답 · 근거(id와 문장만)를 보낸다', async () => {
    const calls = fake({})
    await computerStore().answer(Q_ID, { ...VERDICT, cites: [{ ...VERDICT.cites[0], extra: 1 } as Verdict['cites'][number]] })
    expect(argsOf(calls)).toEqual({ p_id: Q_ID, p_kind: 'answer', p_answer: VERDICT.answer, p_cites: VERDICT.cites, p_heard: '' })
  })

  it('AC-13004.2: 모양 문제로 거절된 답과 찾기 값(22023)은 다시 보내도 같으므로 보낸 것으로 친다. 끊긴 것은 실패다', async () => {
    const store = computerStore()
    const saves = [() => store.answer(Q_ID, VERDICT), () => store.setVecs([{ id: S_1, vec: 'AAAA' }])]
    for (const save of saves) {
      always(failure('22023', 400))
      await expect(save()).resolves.toBeUndefined()
      always({ ...failure(''), status: 0 })
      expect(await codeOf(save)).toBe('E-MEDIAI-SAVE')
    }
    always(failure('22023', 400))
    expect(await codeOf(() => store.next(true))).toBe('E-MEDIAI-READ')
    expect(await codeOf(() => store.index())).toBe('E-MEDIAI-READ')
  })

  it('AC-13001.8: index는 200개씩 끝까지 받고 찾기 값(base64)을 int8로 푼다. 없거나 못 푸는 값은 null이다', async () => {
    const vec = Int8Array.from({ length: 1024 }, (_, i) => (i % 256) - 128)
    const packed = Buffer.from(vec.buffer).toString('base64')
    const page = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `${n}-${i}`, title: '가', body: '나', vec: null }))
    const calls = fake({ 'rpc:mediai_index': [{ data: page(200) }, { data: [{ id: S_1, title: '가', body: '나', vec: packed }, { id: S_2, title: '가', body: '나', vec: '%%%' }, { id: S_3, title: '가' }] }] })
    const all = await computerStore().index()
    expect(all).toHaveLength(202)
    expect(all[200]).toEqual({ id: S_1, title: '가', body: '나', vec })
    expect(all[200].vec).toBeInstanceOf(Int8Array)
    expect(all[201].vec).toBeNull()
    expect(calls.map((call) => call.steps[0][1])).toEqual([{ p_from: 0 }, { p_from: 200 }])
  })

  it('AC-13001.8: setVecs는 id와 값만 보내고 빈 목록이면 부르지 않는다', async () => {
    const calls = fake({})
    const store = computerStore()
    await store.setVecs([])
    await store.setVecs([{ id: S_1, vec: 'AAAA', extra: 1 } as { id: string; vec: string }])
    expect(calls.map((call) => call.steps[0][1])).toEqual([{ p_rows: [{ id: S_1, vec: 'AAAA' }] }])
  })
})

// ── 대화로 묻기(specs/mediai-chat TASK-4, design.md 5-1절) ─────────────────────────────
describe('AC-13904.1 ask의 앞 대화', () => {
  const sent = (calls: Call[]) => calls.map((call) => call.steps[0][1])

  it('AC-13904.1: 앞 대화 글을 받은 차례(최근 것부터) 그대로 줄바꿈으로 이어 p_context로 보내고, 없으면 빈 글이다', async () => {
    const calls = fake({ 'rpc:mediai_ask': { data: { id: Q_ID, ahead: 0 } } })
    expect(await ask(' 소견서는? ', false, ['진단서 얼마예요', '주차는 어디에 하나요'])).toEqual({ id: Q_ID, ahead: 0 })
    await ask(QUESTION, false, [])
    await ask(QUESTION)
    expect(sent(calls)).toEqual([
      { p_text: '소견서는?', p_context: '진단서 얼마예요\n주차는 어디에 하나요' },
      { p_text: QUESTION, p_context: '' },
      { p_text: QUESTION, p_context: '' },
    ])
  })

  it('AC-13904.1: 글마다 앞뒤 빈칸을 빼고 글 안 줄바꿈은 빈칸으로 바꾸며, 빈 글 · 2~300자 밖 · 글자나 숫자가 없는 글 · 개인정보 모양은 빼고 보낸다', async () => {
    const calls = fake({ 'rpc:mediai_ask': { data: { id: Q_ID, ahead: 0 } } })
    const context = [
      '  진단서 얼마예요 ',
      '',
      ' \n ',
      '가',
      '?!',
      '가'.repeat(301),
      '010-0000-1234 환자 소견서',
      '900101-1234567 환자 진단서',
      'fake@fake.test로 보내요',
      '주차는\n어디에 하나요',
      '😀가'.repeat(150), // 300자(UTF-16으로는 450)
    ]
    await ask('소견서는?', false, context)
    expect(sent(calls)).toEqual([{ p_text: '소견서는?', p_context: `진단서 얼마예요\n주차는 어디에 하나요\n${'😀가'.repeat(150)}` }])
  })

  it('AC-13904.1: 자주 묻는 것(관리자가 넣은 제목)이어도 앞 대화의 개인정보 모양 글은 뺀다', async () => {
    const calls = fake({ 'rpc:mediai_ask': { data: { id: Q_ID, ahead: 0 } } })
    await ask('대표번호 02-000-0000 안내', true, ['대표번호 02-000-0000 안내', '주차는 어디에 하나요'])
    expect(sent(calls)).toEqual([{ p_text: '대표번호 02-000-0000 안내', p_context: '주차는 어디에 하나요' }])
  })

  it('AC-13904.1: 이은 글이 600자(글자 수)를 넘으면 오래된 글(뒤쪽)부터 빼고, 꼭 600자는 그대로 보낸다', async () => {
    const calls = fake({ 'rpc:mediai_ask': { data: { id: Q_ID, ahead: 0 } } })
    const [a, b, c] = ['가'.repeat(300), '나'.repeat(299), '다다']
    await ask('소견서는?', false, [a, b])
    await ask('소견서는?', false, [a, b, c])
    await ask('소견서는?', false, [a, '나'.repeat(300), c])
    expect(sent(calls).map((args) => (args as { p_context: string }).p_context)).toEqual([`${a}\n${b}`, `${a}\n${b}`, a])
  })

  it('AC-13904.1: 질문이 보내지 않는 글이면 앞 대화와 상관없이 보내지 않는다', async () => {
    const calls = fake({})
    for (const text of ['010-0000-1234 환자요', '가']) expect(await codeOf(() => ask(text, false, ['진단서 얼마예요']))).toBe('E-MEDIAI-ASK')
    expect(calls).toEqual([])
  })
})

describe('AC-13909.2 readMine의 route · heard', () => {
  const row = { state: 'done', kind: 'answer', answer: VERDICT.answer, cites: VERDICT.cites, ahead: 0, on: true }

  it('AC-13909.2: 답 종류 route(바꾼 질문 · 근거 없음)와 알아들은 말(heard)을 그대로 읽는다', async () => {
    fake({
      'rpc:mediai_my': [
        { data: { ...row, kind: 'route', answer: '지난달 신환 몇명', cites: [], heard: '지난달 신환 몇명' } },
        { data: { ...row, heard: '소견서 얼마' } },
        { data: { ...row, heard: '' } },
        { data: { ...row, state: 'wait', kind: null, answer: '', cites: [], heard: '' } },
      ],
    })
    expect(await readMine(Q_ID)).toEqual({ state: 'done', verdict: { kind: 'route', answer: '지난달 신환 몇명', cites: [], heard: '지난달 신환 몇명' }, ahead: 0, on: true })
    expect((await readMine(Q_ID))?.verdict).toEqual({ ...VERDICT, heard: '소견서 얼마' })
    expect((await readMine(Q_ID))?.verdict).toStrictEqual({ ...VERDICT, heard: '' })
    expect(await readMine(Q_ID)).toEqual({ state: 'wait', verdict: null, ahead: 0, on: true })
  })

  it('AC-13909.2: heard가 없는 답(옛 서버 · 체험판 팩)도 실패하지 않고 알아들은 말 없이(친 글 그대로) 읽는다', async () => {
    fake({ 'rpc:mediai_my': { data: row } })
    const verdict = (await readMine(Q_ID))?.verdict
    expect(verdict).toStrictEqual(VERDICT)
    expect(verdict?.heard ?? '').toBe('')
  })

  it('AC-13909.2: heard가 글이 아니면 실패다', async () => {
    for (const heard of [3, null, ['소견서 얼마'], {}]) {
      fake({ 'rpc:mediai_my': { data: { ...row, heard } } })
      expect(await codeOf(() => readMine(Q_ID)), JSON.stringify(heard)).toBe('E-MEDIAI-READ')
    }
  })
})

describe('AC-13904.1 AC-13909.2 computerStore의 context · heard', () => {
  const job = { question: { id: Q_ID, text: '소견서는?' }, ver: 4, todo: 2, today: 7 }

  it('AC-13904.1: next는 질문의 앞 대화(서버 글)를 줄마다 나눠 주고, 없거나 빈 글이면 빈 목록이다', async () => {
    fake({
      'rpc:mediai_next': [
        { data: { ...job, question: { ...job.question, context: '진단서 얼마예요\n주차는 어디에 하나요' } } },
        { data: { ...job, question: { ...job.question, context: '진단서 얼마예요\n\n' } } },
        { data: { ...job, question: { ...job.question, context: '' } } },
        { data: job },
      ],
    })
    const store = computerStore()
    expect(await store.next(true)).toEqual({ ...job, question: { ...job.question, context: ['진단서 얼마예요', '주차는 어디에 하나요'] } })
    expect((await store.next(true)).question?.context).toEqual(['진단서 얼마예요'])
    expect((await store.next(true)).question?.context).toEqual([])
    expect((await store.next(true)).question?.context).toEqual([])
  })

  it('AC-13904.1: 앞 대화가 글이 아니면 실패다', async () => {
    for (const context of [3, null, ['진단서 얼마예요'], {}]) {
      fake({ 'rpc:mediai_next': { data: { ...job, question: { ...job.question, context } } } })
      expect(await codeOf(() => computerStore().next(true)), JSON.stringify(context)).toBe('E-MEDIAI-READ')
    }
  })

  it('AC-13909.2: answer는 알아들은 말을 p_heard로 보내고(없으면 빈 글), route는 바꾼 질문을 근거 없이 보낸다', async () => {
    const calls = fake({})
    const store = computerStore()
    await store.answer(Q_ID, { ...VERDICT, heard: '소견서 얼마' })
    await store.answer(Q_ID, { kind: 'route', answer: '지난달 신환 몇명', cites: [], heard: '지난달 신환 몇명' })
    await store.answer(Q_ID, VERDICT)
    expect(calls.map((call) => call.steps[0][1])).toEqual([
      { p_id: Q_ID, p_kind: 'answer', p_answer: VERDICT.answer, p_cites: VERDICT.cites, p_heard: '소견서 얼마' },
      { p_id: Q_ID, p_kind: 'route', p_answer: '지난달 신환 몇명', p_cites: [], p_heard: '지난달 신환 몇명' },
      { p_id: Q_ID, p_kind: 'answer', p_answer: VERDICT.answer, p_cites: VERDICT.cites, p_heard: '' },
    ])
  })
})

describe('AC-13001.2 소스', () => {
  it('AC-13001.2: 콘솔 · 브라우저 저장소 · fetch를 쓰지 않고 표에는 쓰지 않는다(함수로만)', () => {
    const source = readFileSync(join(process.cwd(), 'src/lib/storage/mediai.ts'), 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '')
    expect(source).not.toMatch(/console\.|localStorage|sessionStorage|indexedDB|fetch\(/)
    expect(source).not.toMatch(/\.(insert|update|upsert|delete)\(/)
  })
})
