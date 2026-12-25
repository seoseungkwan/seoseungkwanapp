import { describe, expect, it } from 'vitest'
import { deriveShare, makeShareKey } from './keys'
import { isShareMark, mergeShare, openRow, ownerOf, pastOf, printOf, putState, sealRow, stateOf, statesOf, syncKey, wasKey, type ShareCells, type SharePast, type ShareState } from './state'

// 한 진료의 것 잠그기 · 합치기(specs/claim-share REQ-20602 · REQ-20603). 자료는 모두 지어낸 값이다

const V = '0000000101'
const cells = (drafts: Record<string, string> = {}, done: Record<string, string | boolean> = {}): ShareCells => ({ drafts: new Map(Object.entries(drafts)), done: new Map(Object.entries(done)) })
const FULL = () =>
  cells(
    { [V]: '고친 가짜 글', [` hand:${V}`]: '1', [` note:${V}|EB422`]: '가짜 특정내역', [` dx:${V}`]: 'M170', [syncKey(V)]: 'zz', [wasKey(V)]: '진 글', '0000000102': '다른 사람 글' },
    { [V]: '고친 가짜 글', [` appendedFrom:${V}`]: '앞 글', [` dx:${V}`]: 'M170', '0000000102': true },
  )
const state = (d: Record<string, string> = {}, x: Record<string, string | boolean> = {}): ShareState => ({ d, x })

describe('한 진료의 것 (REQ-20602)', () => {
  it('AC-20602.1: 그 진료에 딸린 칸만 모으고 맞춘 표시 · 진 글은 뺀다', () => {
    expect(['0000000101', ` hand:${V}`, ` note:${V}|A|B`, ` sync:${V}`].map(ownerOf)).toEqual([V, V, `${V}|A`, V])
    expect(stateOf(FULL(), V, false)).toEqual(state({ [V]: '고친 가짜 글', [` hand:${V}`]: '1', [` note:${V}|EB422`]: '가짜 특정내역', [` dx:${V}`]: 'M170' }, { [V]: '고친 가짜 글', [` appendedFrom:${V}`]: '앞 글', [` dx:${V}`]: 'M170' }))
    expect([syncKey(V), wasKey(V), V, ` hand:${V}`].map(isShareMark)).toEqual([true, true, false, false])
  })

  it('AC-20602.1: 여러 진료를 한 번에 모은 것이 하나씩 모은 것과 같다', () => {
    const all = statesOf(FULL(), (key) => key === V)
    expect(all.get(V)).toEqual(stateOf(FULL(), V, true))
    expect(all.get('0000000102')).toEqual(stateOf(FULL(), '0000000102', false))
  })

  it('AC-20602.3: 도우미 기록에만 완료가 남은 사람은 완료로 담고, 완료를 푼 사람은 풀림으로 담는다', () => {
    expect(stateOf(cells(), V, true)).toEqual(state({}, { [V]: true }))
    expect(stateOf(cells({ [V]: '글' }, { [V]: false }), V, true)).toEqual(state({ [V]: '글' }, { [V]: false }))
    expect(stateOf(cells({}, { [V]: '넣은 글' }), V, true)).toEqual(state({}, { [V]: '넣은 글' }))
  })

  it('AC-20602.1: 잠근 줄에는 번호 해시 · 진료일 · 잠긴 글뿐이고 내원번호 · 글이 없다. 같은 열쇠의 다른 PC가 연다', async () => {
    const made = makeShareKey()
    const [mine, theirs] = [await deriveShare(made), await deriveShare(made)]
    const row = await sealRow(mine, V, '2026-12-22', stateOf(FULL(), V, false))
    expect(Object.keys(row).sort()).toEqual(['body', 'date', 'item', 'iv'])
    expect(JSON.stringify(row)).not.toMatch(/0000000101|가짜|M170/)
    expect(await openRow(theirs, row)).toEqual({ key: V, date: '2026-12-22', state: stateOf(FULL(), V, false), past: {} })
    const past = pastOf({}, state({ [V]: '앞 글' }), state({ [V]: '글' }))
    expect((await openRow(theirs, await sealRow(mine, V, '2026-12-22', state({ [V]: '글' }), past)))?.past).toEqual(past)
    // 잠글 때마다 다른 글이다
    expect((await sealRow(mine, V, '2026-12-22', stateOf(FULL(), V, false))).body).not.toBe(row.body)
  })

  it('AC-20602.2: 다른 열쇠 · 바꿔 끼운 번호나 날짜 · 고친 글 · 모양이 틀린 줄은 열리지 않는다', async () => {
    const key = await deriveShare(makeShareKey())
    const row = await sealRow(key, V, '2026-12-22', state({ [V]: '글' }))
    const other = await sealRow(key, '0000000102', '2026-12-22', state({ '0000000102': '글' }))
    expect(await openRow(await deriveShare(makeShareKey()), row)).toBeNull()
    expect(await openRow(key, { ...row, item: other.item })).toBeNull()
    expect(await openRow(key, { ...row, date: '2026-12-23' })).toBeNull()
    expect(await openRow(key, { ...row, body: (row.body[0] === 'A' ? 'B' : 'A') + row.body.slice(1) })).toBeNull()
    for (const bad of [null, {}, { ...row, iv: 3 }, { ...row, body: '***' }]) expect(await openRow(key, bad)).toBeNull()
    // 남의 진료 칸을 실은 줄도 버린다
    expect(await openRow(key, await sealRow(key, V, '2026-12-22', state({ '0000000102': '글' })))).toBeNull()
  })
})

describe('합치기 (REQ-20603)', () => {
  const NOTE = ` note:${V}|EB422`
  const DX = ` dx:${V}`
  const A = state({ [V]: 'A 글' })
  const B = state({ [V]: 'B 글' })
  const DONE = state({ [V]: 'B 글' }, { [V]: 'B 글' })
  const EMPTY = state()
  /** 짧게: 할 일만 */
  const act = (...args: Parameters<typeof mergeShare>) => {
    const { take, push, lost, state: merged } = mergeShare(...args)
    return { ...(take ? { take: merged } : {}), ...(push ? { push: merged } : {}), ...(lost === undefined ? {} : { lost }) }
  }

  it('AC-20603.1: 이 PC가 그대로면 서버 것을 받는다(완료 풀림 · 고친 글 지움도)', () => {
    expect(act(V, A, printOf(A), state({ [V]: 'A 글' }, { [V]: true }))).toEqual({ take: state({ [V]: 'A 글' }, { [V]: true }) })
    expect(act(V, DONE, printOf(DONE), state({ [V]: 'B 글' }, { [V]: false }))).toEqual({ take: state({ [V]: 'B 글' }, { [V]: false }) })
    // 받아 사라지는 이 PC의 글은 남긴다(AC-20603.4)
    expect(act(V, A, printOf(A), B)).toEqual({ take: B, lost: 'A 글' })
    expect(act(V, A, printOf(A), EMPTY)).toEqual({ take: EMPTY, lost: 'A 글' })
  })

  it('AC-20603.2: 이 PC만 바뀌었으면 올린다. 지운 것도 올린다', () => {
    expect(act(V, A, printOf(B), B)).toEqual({ push: A })
    expect(act(V, A, undefined, undefined)).toEqual({ push: A })
    expect(act(V, EMPTY, printOf(B), B)).toEqual({ push: EMPTY })
    // 서버에 줄이 없으면(다시 시작한 열쇠) 맞췄던 것도 다시 올린다
    expect(act(V, A, printOf(A), undefined)).toEqual({ push: A })
  })

  it('AC-20603.3: 둘 다 바뀌었으면 이 PC 것이 남는다. 다른 PC가 같은 글을 이미 넣었으면 그 완료를 받는다', () => {
    const base = printOf(state({ [V]: '처음 글' }))
    expect(act(V, A, base, B)).toEqual({ push: A })
    expect(act(V, state({ [V]: 'B 글' }), base, DONE)).toEqual({ take: DONE })
    // 완료한 사람을 두 PC가 같은 글로 고치면 두 쪽 모두 '풀림'이 남는다: 그래도 넣은 쪽 완료를 받는다
    expect(act(V, state({ [V]: 'B 글' }, { [V]: false }), printOf(state({}, { [V]: '처음 글' })), DONE)).toEqual({ take: DONE })
  })

  it('AC-20603.3: 청구메모 · 특정내역마다 · 상병은 따로 맞춘다: 두 PC가 다른 칸을 고쳤으면 둘 다 남는다', () => {
    const base = printOf(state({ [V]: '처음 글', [NOTE]: '처음 내역' }))
    const mine = state({ [V]: '처음 글', [NOTE]: 'A가 고친 내역' })
    const theirs = state({ [V]: '처음 글', [NOTE]: '처음 내역', [DX]: 'M170' }, { [V]: '처음 글' })
    const both = state({ [V]: '처음 글', [NOTE]: 'A가 고친 내역', [DX]: 'M170' }, { [V]: '처음 글' })
    expect(act(V, mine, base, theirs)).toEqual({ take: both, push: both })
    // 그 뒤 올리지 못해도 다시 합치면 같은 것이다
    expect(act(V, both, mergeShare(V, mine, base, theirs).mark!, theirs)).toEqual({ push: both })
    // 처음 맞출 때도 칸마다다
    expect(act(V, state({ [NOTE]: 'A 내역' }), undefined, state({ [V]: 'B 글' }))).toEqual({ take: state({ [NOTE]: 'A 내역', [V]: 'B 글' }), push: state({ [NOTE]: 'A 내역', [V]: 'B 글' }) })
  })

  it('AC-20603.7: 한쪽은 비트에 넣고 한쪽은 다른 글로 고쳤으면 고친 글이 남고 완료가 풀린다: 어느 PC에서 합쳐도 같다', () => {
    const base = printOf(state({ [V]: '처음 글' }))
    const entered = state({ [V]: '처음 글' }, { [V]: '처음 글', [` appendedFrom:${V}`]: '비트에 있던 글' })
    const edited = state({ [V]: '새 글' })
    const both = state({ [V]: '새 글' }, { [V]: false, [` appendedFrom:${V}`]: '비트에 있던 글' })
    expect(act(V, edited, base, entered)).toEqual({ take: both, push: both })
    expect(act(V, entered, base, edited)).toEqual({ take: both, push: both, lost: '처음 글' })
    // 넣은 글을 몰라도(도우미 기록에만 남은 완료) 고친 글을 완료로 보이지 않는다
    expect(act(V, edited, base, state({}, { [V]: true }))).toEqual({ take: state({ [V]: '새 글' }, { [V]: false }), push: state({ [V]: '새 글' }, { [V]: false }) })
    // 이 화면이 모르는 새 완료였는지 알린다: 비트 글을 다시 읽어야 한다
    expect([mergeShare(V, edited, base, entered).news, mergeShare(V, entered, base, edited).news, mergeShare(V, A, printOf(A), DONE).news, mergeShare(V, A, printOf(A), B).news]).toEqual([true, false, true, false])
  })

  it('AC-20603.7: 글은 그대로 두고 완료만 푼(넣은) PC가, 다른 PC가 새로 고친 글을 옛 글로 덮지 않는다: 새 글에 풀림이 얹힌다', () => {
    // 완료한 사람을 한쪽은 새 글로 고치고, 한쪽은 [완료 풀기]만 눌렀다
    const done = printOf(state({ [V]: '처음 글' }, { [V]: '처음 글' }))
    const edited = state({ [V]: '새 글' }, { [V]: false })
    const released = state({ [V]: '처음 글' }, { [V]: false })
    expect(act(V, released, done, edited)).toEqual({ take: edited, lost: '처음 글' })
    expect(act(V, edited, done, released)).toEqual({ push: edited })
    // 고친 글이 없던 완료(자동 메모)를 한쪽은 고쳐 넣고, 한쪽은 풀기만 했다
    const auto = printOf(state({}, { [V]: true }))
    const entered = state({ [V]: '새 글' }, { [V]: '새 글', [` appendedFrom:${V}`]: '비트에 있던 글' })
    const both = state({ [V]: '새 글' }, { [V]: false, [` appendedFrom:${V}`]: '비트에 있던 글' })
    expect(act(V, state({}, { [V]: false }), auto, entered)).toEqual({ take: both, push: both })
    expect(act(V, entered, auto, state({}, { [V]: false }))).toEqual({ take: both, push: both })
    // 둘 다 넣었으면 글을 고친 쪽이다
    const same = state({ [V]: '처음 글' }, { [V]: '처음 글' })
    const base = printOf(state({ [V]: '처음 글' }))
    expect(act(V, same, base, entered)).toEqual({ take: entered, lost: '처음 글' })
    expect(act(V, entered, base, same)).toEqual({ push: entered })
  })

  it('AC-20603.8: 올렸는데 답을 못 받은 PC의 옛 글은, 다른 PC가 그 위에 고친 것을 덮지 않는다. 일부러 앞 글로 되돌린 것은 남는다', () => {
    const [one, two, three] = ['글 1', '글 2', '글 3'].map((text) => state({ [V]: text }))
    const past = pastOf(pastOf({}, one, two), two, three)
    // 이 PC는 1을 맞춘 뒤 2를 올렸고(답 없음) 다른 PC가 2를 3으로 고쳤다
    expect(act(V, two, printOf(one), three, false, past)).toEqual({ take: three, lost: '글 2' })
    // 맞춘 표시가 아예 없어도 같다
    expect(act(V, one, undefined, three, false, past)).toEqual({ take: three, lost: '글 1' })
    // 2를 맞춘 뒤 1로 되돌린 것은 새 고침이다
    expect(act(V, one, printOf(two), three, false, past)).toEqual({ push: one })
    // 자국은 칸마다 여덟 개까지다
    let long: SharePast = {}
    for (let n = 0; n < 20; n++) long = pastOf(long, state({ [V]: `글 ${n}` }), state({ [V]: `글 ${n + 1}` }))
    expect(Object.values(long).map((prints) => prints.length)).toEqual([8])
  })

  it('AC-20603.1: 이 PC 도우미가 넣은 기록이 있는데 받은 글이 완료가 아니면 풀림으로 둔다: 넣지 않은 새 글이 완료로 되살아나지 않게', () => {
    const entered = state({ [V]: 'A 글' }, { [V]: 'A 글' })
    const fixed = state({ [V]: 'B 글' }, { [V]: false })
    expect(act(V, entered, printOf(entered), B, true)).toEqual({ take: fixed, push: fixed, lost: 'A 글' })
    expect(act(V, entered, printOf(entered), EMPTY, true)).toEqual({ take: state({}, { [V]: false }), push: state({}, { [V]: false }), lost: 'A 글' })
    expect(act(V, A, printOf(A), DONE, true)).toEqual({ take: DONE, lost: 'A 글' })
  })

  it('AC-20603.4: 처음 맞추면 완료가 있는 쪽, 같으면 서버 것이 이기고 진 글을 남긴다', () => {
    expect(act(V, DONE, undefined, A)).toEqual({ push: DONE })
    expect(act(V, A, undefined, DONE)).toEqual({ take: DONE, lost: 'A 글' })
    expect(act(V, A, undefined, B)).toEqual({ take: B, lost: 'A 글' })
    expect(act(V, EMPTY, undefined, B)).toEqual({ take: B })
    // 다른 PC가 비운 것이 이 PC의 글을 지우지 않는다
    expect(act(V, A, undefined, EMPTY)).toEqual({ push: A })
    // 푼 것은 완료가 아니다
    expect(act(V, state({ [V]: 'A 글' }, { [V]: false }), undefined, DONE)).toEqual({ take: DONE, lost: 'A 글' })
  })

  it('AC-20603.5: 같은 것이면 맞춘 표시만, 아무것도 없으면 아무 일도 하지 않는다', () => {
    const quiet = (...args: Parameters<typeof mergeShare>) => {
      expect(act(...args)).toEqual({})
      return mergeShare(...args).mark
    }
    expect(quiet(V, A, undefined, state({ [V]: 'A 글' }))).toBe(printOf(A))
    expect(quiet(V, A, printOf(A), state({ [V]: 'A 글' }))).toBeNull()
    expect(quiet(V, EMPTY, undefined, undefined)).toBeNull()
    expect(quiet(V, EMPTY, undefined, EMPTY)).toBeNull()
    expect(quiet(V, EMPTY, printOf(EMPTY), undefined)).toBeNull()
  })

  it('AC-20603.5: 지문은 칸 차례와 상관없고 참 · 거짓 · 글 "true"를 가르며, 고친 글이 그대로 들어 있지 않다', () => {
    expect(printOf(state({ [V]: '1', [NOTE]: '2' }))).toBe(printOf(state({ [NOTE]: '2', [V]: '1' })))
    expect(new Set([printOf(EMPTY), printOf(state({}, { [V]: true })), printOf(state({}, { [V]: false })), printOf(state({}, { [V]: 'true' })), printOf(state({ [V]: 'true' }))]).size).toBe(5)
    expect(printOf(A)).not.toContain('A 글')
  })

  it('AC-20603.1: 받은 것은 그 진료 칸만 통째로 바꾼다', () => {
    const file = { drafts: FULL().drafts as Map<string, string>, done: FULL().done as Map<string, string | boolean> }
    putState(file, V, DONE)
    expect(stateOf(file, V, false)).toEqual(DONE)
    expect(file.drafts.get('0000000102')).toBe('다른 사람 글')
    expect(file.done.get('0000000102')).toBe(true)
    expect(file.drafts.get(wasKey(V))).toBe('진 글')
  })
})
