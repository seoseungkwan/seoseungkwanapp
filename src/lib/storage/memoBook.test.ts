import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { jsonbBytes } from '@/lib/payload/jsonbText'
import { MEMO_BOOK_LIMITS, type MemoBook, type MemoBookGroup } from '@/types/memoBook'
import { MemoBookError, checkMemoBook, readMemoBook, saveMemoBook } from './memoBook'

// 지난 메모 올리기 · 읽기(specs/memo-book design.md 3절, AC-10502.2 · AC-10504.6). 실제 Supabase에 붙지 않는다 — 가짜 클라이언트가
// 어느 표에 어떤 칸 · 몸통이 나갔는지 적어 두고 정해 둔 답을 준다. 권한 · 제약은 supabase/memoBook.rls.test.ts가 진짜 Postgres로 본다.
// 코드 · 처방 이름 · 메모 글 · 수는 모두 지어낸 값이다

const TABLE = 'claim_memo_books'
const RAW = 'permission denied for table claim_memo_books (secret detail)' // 서버 답에 섞여 온 글자. 옮겨지면 안 된다
const DAY_MS = 86_400_000

// ── 가짜 장 ──
function fakeBook(): MemoBook {
  return {
    v: 1,
    from: '2025-12-01',
    to: '2026-11-30',
    focusFrom: '2026-11-01',
    focusTo: '2026-11-30',
    memoVisits: 14,
    groups: [
      {
        codes: [
          { c: 'ZZ101', n: '가짜 시술' },
          { c: 'QX-2.5', n: '' },
        ],
        v: 9,
        p: 4,
        memos: [
          { t: '가짜 메모 글\n둘째 줄 {날짜}', v: 5, p: 3 },
          { t: '다른 가짜 글', v: 3, p: 2 },
        ],
        once: { k: 1, v: 1 },
        extra: 0,
      },
      { codes: [], v: 5, p: 3, memos: [{ t: '코드 없는 가짜 글', v: 4, p: 2 }], once: { k: 1, v: 1 }, extra: 2 },
    ],
    extraGroups: 0,
  }
}

type Loose = Record<string, unknown>
const loose = (value: unknown) => value as Loose
/** 가짜 장을 하나 고쳐서 돌려준다 */
function edited(edit: (book: MemoBook) => void): unknown {
  const book = fakeBook()
  edit(book)
  return book
}

/** n바이트 글: '가'(3바이트)와 'a'(1바이트)로. 1,490바이트까지 넣어도 500자를 넘지 않는다 */
const textOfBytes = (n: number) => '가'.repeat(Math.floor(n / 3)) + 'a'.repeat(n % 3)

/** jsonbBytes가 꼭 target인 장(다른 한도는 모두 안). 글을 채워 가까이 간 뒤 마지막 글 둘의 길이로 맞춘다 */
function bookOfBytes(target: number): MemoBook {
  const book: MemoBook = { ...fakeBook(), groups: [] }
  const push = (t: string) => {
    let last = book.groups.at(-1)
    if (!last || last.memos.length === MEMO_BOOK_LIMITS.memosPerGroup) {
      last = { codes: [{ c: `ZZ${100 + book.groups.length}`, n: '' }], v: 0, p: 2, memos: [], once: { k: 0, v: 0 }, extra: 0 }
      book.groups.push(last)
    }
    last.memos.push({ t, v: 2, p: 2 })
  }
  for (;;) {
    const left = target - jsonbBytes(book) - 3000
    if (left <= 0) break
    for (let i = 0; i < Math.max(1, Math.floor(left / 1600)); i += 1) push(textOfBytes(1490))
  }
  push('a')
  push('a')
  const more = target - jsonbBytes(book)
  const memos = book.groups.flatMap((group) => group.memos)
  memos[memos.length - 2].t = textOfBytes(1 + Math.floor(more / 2))
  memos[memos.length - 1].t = textOfBytes(1 + more - Math.floor(more / 2))
  return book
}

// ── 가짜 Supabase ──
type Answer = { data?: unknown; error?: unknown } | 'throw'
type Call = { op: 'select'; table: string; columns: string } | { op: 'upsert'; table: string; body: unknown; options: unknown }

function fakeSb(answers: { select?: Answer; upsert?: Answer } = {}) {
  const calls: Call[] = []
  const reply = (answer: Answer | undefined) => {
    if (answer === 'throw') return Promise.reject(new Error(RAW))
    return Promise.resolve({ data: answer?.data ?? null, error: answer?.error ?? null })
  }
  const sb = {
    from: (table: string) => ({
      select: (columns: string) => {
        calls.push({ op: 'select', table, columns })
        return { maybeSingle: () => reply(answers.select) }
      },
      upsert: (body: unknown, options: unknown) => {
        calls.push({ op: 'upsert', table, body, options })
        return reply(answers.upsert)
      },
    }),
  }
  return { sb: sb as unknown as SupabaseClient, calls }
}

async function failure(work: Promise<unknown>) {
  try {
    await work
  } catch (error) {
    return error
  }
  throw new Error('던지지 않았다')
}

function expectMemoBookFailed(error: unknown) {
  expect(error).toBeInstanceOf(MemoBookError)
  expect((error as MemoBookError).code).toBe('E-MEMO-BOOK-FAILED')
  // 원래 오류 글을 밖으로 내지 않는다
  expect((error as MemoBookError).message).toBe('E-MEMO-BOOK-FAILED')
  expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('secret detail')
}

const ago = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString()

describe('AC-10502.2 checkMemoBook: 정해 둔 모양만 지난다', () => {
  it('AC-10502.2: 맞는 장은 같은 모양의 새 객체로 돌려준다(안쪽 묶음 · 글 · 코드도 새 객체)', () => {
    const book = fakeBook()
    const checked = checkMemoBook(book)
    expect(checked).toEqual(book)
    expect(checked).not.toBe(book)
    expect(checked?.groups[0]).not.toBe(book.groups[0])
    expect(checked?.groups[0].memos[0]).not.toBe(book.groups[0].memos[0])
    expect(checked?.groups[0].codes[0]).not.toBe(book.groups[0].codes[0])
    expect(checked?.groups[0].once).not.toBe(book.groups[0].once)
  })

  it('AC-10502.2: 묶음이 비어도 · 이름이 빈 글이어도 · 글이 500자 · 수가 0과 200000이어도 지난다', () => {
    expect(checkMemoBook({ ...fakeBook(), groups: [], memoVisits: 0 })).not.toBeNull()
    const edge = edited((book) => {
      book.memoVisits = MEMO_BOOK_LIMITS.count
      book.extraGroups = 0
      book.groups[0].codes[0].n = '이'.repeat(MEMO_BOOK_LIMITS.name)
      book.groups[0].memos[0] = { t: '가'.repeat(MEMO_BOOK_LIMITS.text), v: MEMO_BOOK_LIMITS.count, p: 2 }
      book.groups[0].once = { k: 0, v: 0 }
      book.groups[0].codes = Array.from({ length: MEMO_BOOK_LIMITS.codes }, (_, i) => ({ c: `ZZ${i}`, n: '' }))
      book.groups[0].codes[1].c = '9Z.-A0123456789ABCDE' // 20자, 숫자로 시작 · 점 · 줄표
    })
    expect(checkMemoBook(edge)).toEqual(edge)
  })

  it.each([
    ['null', null],
    ['배열', []],
    ['글자', 'book'],
    ['숫자', 1],
    ['undefined', undefined],
  ] as const)('AC-10502.2: 객체가 아니면(%s) null', (_name, value) => {
    expect(checkMemoBook(value)).toBeNull()
  })

  it.each([
    ['장에 더한 열쇠(차트)', (b: MemoBook) => void (loose(b).chart = '00012345')],
    ['장에 빠진 열쇠', (b: MemoBook) => void delete loose(b).extraGroups],
    ['묶음에 더한 열쇠(이름)', (b: MemoBook) => void (loose(b.groups[0]).name = '가짜')],
    ['묶음에 빠진 열쇠', (b: MemoBook) => void delete loose(b.groups[0]).once],
    ['글에 더한 열쇠(날짜)', (b: MemoBook) => void (loose(b.groups[0].memos[0]).date = '2026-11-03')],
    ['글에 빠진 열쇠', (b: MemoBook) => void delete loose(b.groups[0].memos[0]).p],
    ['코드에 더한 열쇠', (b: MemoBook) => void (loose(b.groups[0].codes[0]).kind = 'procedure')],
    ['코드에 빠진 열쇠', (b: MemoBook) => void delete loose(b.groups[0].codes[0]).n],
    ['once에 더한 열쇠', (b: MemoBook) => void (loose(b.groups[0].once).charts = 3)],
    ['once에 빠진 열쇠', (b: MemoBook) => void delete loose(b.groups[0].once).k],
  ])('AC-10502.2: 정해 둔 열쇠가 아니면(%s) null', (_name, edit) => {
    expect(checkMemoBook(edited(edit))).toBeNull()
  })

  it.each([
    ['판이 1이 아님', (b: MemoBook) => void (loose(b).v = 2)],
    ['판이 글자', (b: MemoBook) => void (loose(b).v = '1')],
    ['날짜 모양이 아님', (b: MemoBook) => void (b.from = '2025/12/01')],
    ['없는 날짜', (b: MemoBook) => void (b.to = '2026-02-30')],
    ['날짜가 글자가 아님', (b: MemoBook) => void (loose(b).focusFrom = 20261101)],
    ['시각이 붙은 날짜', (b: MemoBook) => void (b.focusTo = '2026-11-30T00:00:00Z')],
    ['from > to', (b: MemoBook) => void ((b.from = '2026-12-01'), (b.to = '2026-11-30'))],
    ['focusFrom > focusTo', (b: MemoBook) => void ((b.focusFrom = '2026-11-30'), (b.focusTo = '2026-11-01'))],
  ])('AC-10502.2: 판 · 날짜가 틀리면(%s) null', (_name, edit) => {
    expect(checkMemoBook(edited(edit))).toBeNull()
  })

  it.each([
    ['memoVisits 음수', (b: MemoBook) => void (b.memoVisits = -1)],
    ['memoVisits 소수', (b: MemoBook) => void (b.memoVisits = 1.5)],
    ['memoVisits 200000 넘음', (b: MemoBook) => void (b.memoVisits = MEMO_BOOK_LIMITS.count + 1)],
    ['memoVisits 글자', (b: MemoBook) => void (loose(b).memoVisits = '14')],
    ['extraGroups NaN', (b: MemoBook) => void (b.extraGroups = Number.NaN)],
    ['묶음 v 무한', (b: MemoBook) => void (b.groups[0].v = Number.POSITIVE_INFINITY)],
    ['묶음 p 0', (b: MemoBook) => void (b.groups[0].p = 0)],
    ['묶음 extra 음수', (b: MemoBook) => void (b.groups[1].extra = -2)],
    ['once.k 소수', (b: MemoBook) => void (b.groups[0].once.k = 0.5)],
    ['once.v 200000 넘음', (b: MemoBook) => void (b.groups[0].once.v = MEMO_BOOK_LIMITS.count + 1)],
    ['글 v 음수', (b: MemoBook) => void (b.groups[0].memos[0].v = -5)],
    ['글 p 1(한 명 글)', (b: MemoBook) => void (b.groups[0].memos[1].p = 1)],
    ['글 p 글자', (b: MemoBook) => void (loose(b.groups[0].memos[1]).p = '2')],
  ])('AC-10502.2: 수가 0~200000 정수가 아니면(%s) null — 글 p는 2 이상, 묶음 p는 1 이상', (_name, edit) => {
    expect(checkMemoBook(edited(edit))).toBeNull()
  })

  it.each([
    ['빈 글', (b: MemoBook) => void (b.groups[0].memos[0].t = '')],
    ['501자', (b: MemoBook) => void (b.groups[0].memos[0].t = '가'.repeat(MEMO_BOOK_LIMITS.text + 1))],
    ['글자가 아님', (b: MemoBook) => void (loose(b.groups[0].memos[0]).t = 12)],
    ['전화 모양', (b: MemoBook) => void (b.groups[0].memos[0].t = '가짜 보호자 010-0000-1111 연락')],
    ['주민번호 모양', (b: MemoBook) => void (b.groups[1].memos[0].t = '가짜 991231-1000000 확인')],
    ['메일 모양', (b: MemoBook) => void (b.groups[0].memos[1].t = '가짜 fake@example.invalid 보냄')],
  ])('AC-10502.2: 보이는 글이 1~500자가 아니거나 개인정보 모양이면(%s) null', (_name, edit) => {
    expect(checkMemoBook(edited(edit))).toBeNull()
  })

  it.each([
    ['소문자 코드', (b: MemoBook) => void (b.groups[0].codes[0].c = 'zz101')],
    ['빈 코드', (b: MemoBook) => void (b.groups[0].codes[0].c = '')],
    ['21자 코드', (b: MemoBook) => void (b.groups[0].codes[0].c = 'Z'.repeat(21))],
    ['점으로 시작', (b: MemoBook) => void (b.groups[0].codes[0].c = '.ZZ101')],
    ['빈칸 든 코드', (b: MemoBook) => void (b.groups[0].codes[0].c = 'ZZ 101')],
    ['코드가 글자가 아님', (b: MemoBook) => void (loose(b.groups[0].codes[0]).c = 101)],
    ['41자 이름', (b: MemoBook) => void (b.groups[0].codes[0].n = '이'.repeat(MEMO_BOOK_LIMITS.name + 1))],
    ['이름이 글자가 아님', (b: MemoBook) => void (loose(b.groups[0].codes[0]).n = null)],
  ])('AC-10502.2: 코드 모양(MEMO_BOOK_CODE) · 이름 0~40자가 아니면(%s) null', (_name, edit) => {
    expect(checkMemoBook(edited(edit))).toBeNull()
  })

  it.each([
    ['groups가 배열이 아님', (b: MemoBook) => void (loose(b).groups = { 0: b.groups[0] })],
    ['memos가 배열이 아님', (b: MemoBook) => void (loose(b.groups[0]).memos = 'x')],
    ['codes가 배열이 아님', (b: MemoBook) => void (loose(b.groups[0]).codes = null)],
    ['once가 객체가 아님', (b: MemoBook) => void (loose(b.groups[0]).once = [1, 1])],
    ['묶음이 객체가 아님', (b: MemoBook) => void (loose(b.groups)[1] = 'group')],
    ['글이 객체가 아님', (b: MemoBook) => void (loose(b.groups[0].memos)[0] = null)],
    ['코드가 객체가 아님', (b: MemoBook) => void (loose(b.groups[0].codes)[0] = 'ZZ101')],
  ])('AC-10502.2: 칸 모양이 틀리면(%s) null', (_name, edit) => {
    expect(checkMemoBook(edited(edit))).toBeNull()
  })

  it('AC-10502.2: 한도(묶음 120 · 묶음마다 글 30 · 모든 글 1,500 · 묶음 코드 6)를 넘으면 null', () => {
    const group = (memos: number, codes = 1): MemoBookGroup => ({
      codes: Array.from({ length: codes }, (_, i) => ({ c: `ZZ${i}`, n: '' })),
      v: 2 * memos,
      p: 2,
      memos: Array.from({ length: memos }, (_, i) => ({ t: `가짜 글 ${i}`, v: 2, p: 2 })),
      once: { k: 0, v: 0 },
      extra: 0,
    })
    const withGroups = (groups: MemoBookGroup[]) => ({ ...fakeBook(), groups })
    expect(checkMemoBook(withGroups(Array.from({ length: MEMO_BOOK_LIMITS.groups }, () => group(1))))).not.toBeNull()
    expect(checkMemoBook(withGroups(Array.from({ length: MEMO_BOOK_LIMITS.groups + 1 }, () => group(1))))).toBeNull()
    expect(checkMemoBook(withGroups([group(MEMO_BOOK_LIMITS.memosPerGroup)]))).not.toBeNull()
    expect(checkMemoBook(withGroups([group(MEMO_BOOK_LIMITS.memosPerGroup + 1)]))).toBeNull()
    // 묶음 50개 × 30글 = 1,500 → 지남, 글 하나 더 → 넘음
    const full = Array.from({ length: 50 }, () => group(MEMO_BOOK_LIMITS.memosPerGroup))
    expect(checkMemoBook(withGroups(full))).not.toBeNull()
    expect(checkMemoBook(withGroups([...full, group(1)]))).toBeNull()
    expect(checkMemoBook(withGroups([group(1, MEMO_BOOK_LIMITS.codes)]))).not.toBeNull()
    expect(checkMemoBook(withGroups([group(1, MEMO_BOOK_LIMITS.codes + 1)]))).toBeNull()
  })

  it('AC-10502.2: 장의 jsonb 글 바이트(jsonbBytes)가 1,000,000이면 지나고 넘으면 null', () => {
    const atLimit = bookOfBytes(MEMO_BOOK_LIMITS.bytes)
    expect(jsonbBytes(atLimit)).toBe(MEMO_BOOK_LIMITS.bytes)
    expect(checkMemoBook(atLimit)).not.toBeNull()
    const over = bookOfBytes(MEMO_BOOK_LIMITS.bytes + 1)
    expect(jsonbBytes(over)).toBe(MEMO_BOOK_LIMITS.bytes + 1)
    expect(checkMemoBook(over)).toBeNull()
  })
})

describe('AC-10502.2 saveMemoBook: 큰 장이 이기고 네 칸만 보낸다', () => {
  it('AC-10502.2: 서버에 줄이 없으면 { book, memo_visits, period_from, period_to }만 upsert한다(hospital_id는 DB 기본값, onConflict hospital_id)', async () => {
    const book = fakeBook()
    const { sb, calls } = fakeSb({ select: { data: null } })
    await saveMemoBook(sb, book)
    expect(calls).toEqual([
      { op: 'select', table: TABLE, columns: 'memo_visits, updated_at' },
      { op: 'upsert', table: TABLE, body: { book, memo_visits: 14, period_from: '2025-12-01', period_to: '2026-11-30' }, options: { onConflict: 'hospital_id' } },
    ])
    const body = (calls[1] as { body: Loose }).body
    expect(Object.keys(body).sort()).toEqual(['book', 'memo_visits', 'period_from', 'period_to'])
    expect(body.book).not.toBe(book) // 검사한 새 객체를 보낸다
  })

  it('AC-10502.2: 서버 장의 memo_visits가 더 크고 30일 안에 올라왔으면 쓰지 않는다', async () => {
    const { sb, calls } = fakeSb({ select: { data: { memo_visits: 15, updated_at: ago(29) } } })
    await saveMemoBook(sb, fakeBook())
    expect(calls.map((call) => call.op)).toEqual(['select'])
  })

  it.each([
    ['서버 장이 더 크지만 30일 넘게 지남', { memo_visits: 15, updated_at: ago(31) }],
    ['서버 장과 같은 수', { memo_visits: 14, updated_at: ago(1) }],
    ['서버 장이 더 작음', { memo_visits: 3, updated_at: ago(1) }],
  ])('AC-10502.2: %s이면 새 장으로 고친다', async (_name, row) => {
    const { sb, calls } = fakeSb({ select: { data: row } })
    await saveMemoBook(sb, fakeBook())
    expect(calls.map((call) => call.op)).toEqual(['select', 'upsert'])
  })

  it('AC-10502.2: 모양 검사를 못 지나는 장은 읽지도 보내지도 않고 E-MEMO-BOOK-FAILED로 던진다', async () => {
    const { sb, calls } = fakeSb({ select: { data: null } })
    const bad = edited((book) => void (book.groups[0].memos[0].t = '가짜 010-0000-1111'))
    expectMemoBookFailed(await failure(saveMemoBook(sb, bad as MemoBook)))
    expect(calls).toEqual([])
  })

  it.each([
    ['읽기 오류', { select: { error: { message: RAW } } }, ['select']],
    ['읽기 네트워크 실패', { select: 'throw' }, ['select']],
    ['쓰기 오류', { select: { data: null }, upsert: { error: { message: RAW } } }, ['select', 'upsert']],
    ['쓰기 네트워크 실패', { select: { data: null }, upsert: 'throw' }, ['select', 'upsert']],
  ] as const)('AC-10502.2: %s면 E-MEMO-BOOK-FAILED로 던진다(읽기가 실패하면 쓰지 않는다, 원래 오류 글은 옮기지 않는다)', async (_name, answers, ops) => {
    const { sb, calls } = fakeSb(answers)
    expectMemoBookFailed(await failure(saveMemoBook(sb, fakeBook())))
    expect(calls.map((call) => call.op)).toEqual(ops)
  })
})

describe('AC-10504.6 readMemoBook: 한 줄 읽기 · 틀린 장은 없는 것과 같다', () => {
  it('AC-10504.6: 한 줄(book, updated_at)을 읽어 검사한 장과 올라온 때를 준다', async () => {
    const updatedAt = '2026-12-08T01:23:45.678+00:00'
    const { sb, calls } = fakeSb({ select: { data: { book: fakeBook(), updated_at: updatedAt } } })
    expect(await readMemoBook(sb)).toEqual({ book: fakeBook(), updatedAt })
    expect(calls).toEqual([{ op: 'select', table: TABLE, columns: 'book, updated_at' }])
  })

  it('AC-10504.6: 줄이 없으면 null', async () => {
    expect(await readMemoBook(fakeSb({ select: { data: null } }).sb)).toBeNull()
  })

  it.each([
    ['장 모양이 틀림', { book: edited((book) => void (loose(book).chart = '00012345')), updated_at: '2026-12-08T01:23:45Z' }],
    ['장이 객체가 아님', { book: '[]', updated_at: '2026-12-08T01:23:45Z' }],
    ['올라온 때가 글자가 아님', { book: fakeBook(), updated_at: null }],
  ])('AC-10504.6: %s이면 없는 것과 같다(null)', async (_name, row) => {
    expect(await readMemoBook(fakeSb({ select: { data: row } }).sb)).toBeNull()
  })

  it.each([
    ['DB가 오류로 답함', { error: { message: RAW } }],
    ['네트워크 실패', 'throw'],
  ] as const)('AC-10504.6: 읽기 실패(%s)는 E-MEMO-BOOK-FAILED로 던진다', async (_name, answer) => {
    expectMemoBookFailed(await failure(readMemoBook(fakeSb({ select: answer }).sb)))
  })
})
