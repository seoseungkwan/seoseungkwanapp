import { describe, expect, it } from 'vitest'
import { deriveShare, makeShareKey } from './keys'
import { isShareMark, mergeShare, openRow, ownerOf, printOf, putState, sealRow, stateOf, statesOf, syncKey, wasKey, type ShareCells, type ShareState } from './state'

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
    expect(await openRow(theirs, row)).toEqual({ key: V, date: '2026-12-22', state: stateOf(FULL(), V, false) })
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
  const A = state({ [V]: 'A 글' })
  const B = state({ [V]: 'B 글' })
  const DONE = state({ [V]: 'B 글' }, { [V]: 'B 글' })
  const EMPTY = state()

  it('AC-20603.1: 이 PC가 그대로면 서버 것을 받는다(완료 풀림 · 고친 글 지움도)', () => {
    expect(mergeShare(A, printOf(A), state({ [V]: 'A 글' }, { [V]: true }))).toEqual({ act: 'take' })
    expect(mergeShare(DONE, printOf(DONE), state({ [V]: 'B 글' }, { [V]: false }))).toEqual({ act: 'take' })
    // 받아 사라지는 이 PC의 글은 남긴다(AC-20603.4)
    expect(mergeShare(A, printOf(A), B)).toEqual({ act: 'take', lost: 'A 글' })
    expect(mergeShare(A, printOf(A), EMPTY)).toEqual({ act: 'take', lost: 'A 글' })
  })

  it('AC-20603.2: 이 PC만 바뀌었으면 올린다. 지운 것도 올린다', () => {
    expect(mergeShare(A, printOf(B), B)).toEqual({ act: 'push' })
    expect(mergeShare(A, undefined, undefined)).toEqual({ act: 'push' })
    expect(mergeShare(EMPTY, printOf(B), B)).toEqual({ act: 'push' })
    // 서버에 줄이 없으면(다시 시작한 열쇠) 맞췄던 것도 다시 올린다
    expect(mergeShare(A, printOf(A), undefined)).toEqual({ act: 'push' })
  })

  it('AC-20603.3: 둘 다 바뀌었으면 이 PC 것이 남는다. 다른 PC가 같은 글을 이미 넣었으면 그 완료를 받는다', () => {
    const base = printOf(state({ [V]: '처음 글' }))
    expect(mergeShare(A, base, B)).toEqual({ act: 'push' })
    expect(mergeShare(A, base, DONE)).toEqual({ act: 'push' })
    expect(mergeShare(state({ [V]: 'B 글' }), base, DONE)).toEqual({ act: 'take' })
  })

  it('AC-20603.4: 처음 맞추면 완료가 있는 쪽, 같으면 서버 것이 이기고 진 글을 남긴다', () => {
    expect(mergeShare(DONE, undefined, A)).toEqual({ act: 'push' })
    expect(mergeShare(A, undefined, DONE)).toEqual({ act: 'take', lost: 'A 글' })
    expect(mergeShare(A, undefined, B)).toEqual({ act: 'take', lost: 'A 글' })
    expect(mergeShare(EMPTY, undefined, B)).toEqual({ act: 'take' })
    // 다른 PC가 비운 것이 이 PC의 글을 지우지 않는다
    expect(mergeShare(A, undefined, EMPTY)).toEqual({ act: 'push' })
    // 푼 것은 완료가 아니다
    expect(mergeShare(state({ [V]: 'A 글' }, { [V]: false }), undefined, DONE)).toEqual({ act: 'take', lost: 'A 글' })
  })

  it('AC-20603.5: 같은 것이면 맞춘 표시만, 아무것도 없으면 아무 일도 하지 않는다', () => {
    expect(mergeShare(A, undefined, state({ [V]: 'A 글' }))).toEqual({ act: 'mark' })
    expect(mergeShare(A, printOf(A), state({ [V]: 'A 글' }))).toEqual({ act: 'none' })
    expect(mergeShare(EMPTY, undefined, undefined)).toEqual({ act: 'none' })
    expect(mergeShare(EMPTY, undefined, EMPTY)).toEqual({ act: 'none' })
    expect(mergeShare(EMPTY, printOf(EMPTY), undefined)).toEqual({ act: 'none' })
  })

  it('AC-20603.5: 지문은 칸 차례와 상관없고 참 · 거짓 · 글 "true"를 가른다', () => {
    expect(printOf(state({ a: '1', b: '2' }))).toBe(printOf(state({ b: '2', a: '1' })))
    expect(new Set([printOf(EMPTY), printOf(state({}, { [V]: true })), printOf(state({}, { [V]: false })), printOf(state({}, { [V]: 'true' })), printOf(state({ [V]: 'true' }))]).size).toBe(5)
    expect(printOf(A)).toMatch(/^[0-9a-z]{16,32}$/)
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
