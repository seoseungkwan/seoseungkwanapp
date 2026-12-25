import { describe, expect, it } from 'vitest'
import { loadStore } from './jobs'
import { DAY, fakeClock, FakePc, P, pair, settings } from './share.test.data'

// 청구에서 고른 것이 남는다(specs/account-share REQ-20904): 비트에 다른 메모가 있는 사람의 [바꾸지 않기] · [뒤에 붙이기] · [이 메모로 바꾸기]. 자료는 모두 지어낸 것이다

fakeClock()

const CELL = ` pick:${P}`
const OTHER = '비트에 있던 가짜 메모'
const setup = () => {
  const made = pair()
  made.a.bit[P] = OTHER // 비트는 두 PC가 같은 것을 본다
  return made
}
/** true [이 메모로 바꾸기] · false [바꾸지 않기] · 'append' [뒤에 붙이기] */
async function pick(pc: FakePc, approved: boolean | 'append') {
  await pc.screen({ type: 'memoApprove', visitKey: P, approved })
  await pc.settle()
}
const where = async (pc: FakePc) => (await pc.at(P)).where
const batchRow = async (pc: FakePc) => (await pc.view()).targets.batch.find((row) => row.key === P)
/** 새로 고침: 메모리는 비고 도우미 파일만 남는다 */
function fresh(pc: FakePc): FakePc {
  const next = new FakePc(pc.server, pc.bit)
  next.file = pc.file
  return next
}

describe('이 컴퓨터에서', () => {
  it('AC-20904.1: [바꾸지 않기]는 다시 불러오거나 새로 고쳐도 그대로이고, [이 메모로 바꾸기]를 누르면 없어진다', async () => {
    const { a } = setup()
    await a.open({ share: false })
    expect(await where(a)).toBe('입력할 사람')
    await pick(a, false)
    expect(await where(a)).toBe('diff')
    expect(a.file.drafts[CELL]).toBe('keep')
    await a.open({ share: false })
    expect(await where(a)).toBe('diff')
    const again = fresh(a)
    await again.open({ share: false })
    expect(await where(again)).toBe('diff')
    await pick(again, true)
    expect(again.file.drafts).not.toHaveProperty([CELL])
    await again.open({ share: false })
    expect(await batchRow(again)).toMatchObject({ replaces: OTHER })
  })

  it('AC-20904.2: [뒤에 붙이기]는 비트 메모가 고를 때 본 글일 때만 남고, 바뀌었으면 [바꾸지 않기]다. 다시 읽어 안 것은 글이 돌아와도 [바꾸지 않기]다', async () => {
    const { a } = setup()
    await a.open({ share: false })
    await pick(a, 'append')
    expect(a.file.drafts[CELL]).toBe(`append\n${OTHER}`)
    const again = fresh(a)
    await again.open({ share: false })
    expect(await batchRow(again)).toMatchObject({ appended: OTHER })
    expect(await batchRow(again)).not.toHaveProperty('replaces')
    again.bit[P] = '그새 바뀐 가짜 메모'
    await again.open({ share: false })
    expect(await where(again)).toBe('diff')
    again.bit[P] = OTHER
    await again.open({ share: false })
    expect(await batchRow(again)).toMatchObject({ appended: OTHER })
    // 보던 화면에서 비트 메모만 다시 읽어도 같고, 그때는 [바꾸지 않기]로 적어 둔다
    again.bit[P] = '그새 바뀐 가짜 메모'
    await again.readBit(true)
    await again.settle()
    expect(await where(again)).toBe('diff')
    expect(again.file.drafts[CELL]).toBe('keep')
  })

  it('AC-20904.4: 뒤에 붙여 넣은 사람은 고른 것이 남지 않는다. 붙임 기록은 지금처럼 남아 완료로 보인다', async () => {
    const { a, b } = setup()
    await a.open()
    await pick(a, 'append')
    await b.open()
    expect(await batchRow(b)).toMatchObject({ appended: OTHER })
    expect(await a.enter(P)).toMatchObject({ appends: OTHER })
    expect(a.file.drafts).not.toHaveProperty([CELL])
    expect(a.file.done[P]).toBeTruthy()
    await a.open()
    expect(await where(a)).not.toBe('입력할 사람')
    await b.open()
    expect(b.file.drafts).not.toHaveProperty([CELL])
    expect(await b.at(P)).toEqual(await a.at(P))
  })

  it('AC-20904.1: [직접 확인했어요]로 보낸 사람도 [바꾸지 않기]로 남는다', async () => {
    const { a } = setup()
    a.file.journal[P] = 'writing'
    await a.open({ share: false })
    await a.screen({ type: 'buildInputBatch', run: 1, what: 'byHand', selection: { mode: 'date', from: DAY.from, to: DAY.to, typed: '', chip: '', kind: 'range', day: DAY.from, rangeFrom: DAY.from, rangeTo: DAY.to } })
    const call = a.sent.find((m) => m.cmd === 'bit.input')!
    expect(JSON.parse(call.payload).items).toEqual([expect.objectContaining({ visitKey: P, checkedByHand: true })])
    await a.answer(call.ticket, [{ visitKey: P, result: '건너뜀', reason: '이미 있음' }])
    expect(a.file.drafts[CELL]).toBe('keep')
    a.file.journal[P] = 'skippedByHand'
    await a.open({ share: false })
    expect(await where(a)).toBe('diff')
  })

  it('AC-20904.5: 고른 것 자체는 고친 메모나 완료가 아니다: 우리 메모 글 · 날짜별 건수가 그대로다', async () => {
    const { a } = setup()
    await a.open({ share: false })
    const seen = async (check: number) => {
      await a.screen({ type: 'check', check, load: a.load, visible: DAY, settings: settings() })
      return { text: (await a.at(P)).text, counts: a.last('dayCounts').rows }
    }
    const before = await seen(50)
    expect(before.counts).toHaveLength(1)
    await pick(a, false)
    expect(await seen(51)).toEqual(before)
    const loaded = loadStore(JSON.stringify({ months: { '2026-10': a.file } }))
    expect(loaded.ok && [loaded.value.work?.saved.size, loaded.value.work?.done.size, loaded.value.work?.byHand.size]).toEqual([0, 0, 0])
  })

  it('AC-20904.6: 아직 저장하지 못한 고른 것은 저장된 작업을 다시 읽어도 · 다시 불러와도 남고, 다음에 저장된다', async () => {
    const { a } = setup()
    await a.open({ share: false })
    await pick(a, 'append')
    a.busy = true
    await a.screen({ type: 'memoApprove', visitKey: P, approved: false })
    await a.readStore()
    expect(await where(a)).toBe('diff')
    await a.open({ share: false, keepEdits: true })
    expect(await where(a)).toBe('diff')
    expect(a.file.drafts[CELL]).toBe(`append\n${OTHER}`)
    a.busy = false
    await a.settle()
    expect(a.file.drafts[CELL]).toBe('keep')
    // 지운 것도 같다: 옛 [바꾸지 않기]가 되살아나지 않는다
    a.busy = true
    await a.screen({ type: 'memoApprove', visitKey: P, approved: true })
    await a.readStore()
    expect(await where(a)).toBe('입력할 사람')
    a.busy = false
    await a.settle()
    expect(a.file.drafts).not.toHaveProperty([CELL])
  })
})

describe('다른 컴퓨터와', () => {
  it('AC-20904.3: A에서 고른 것이 B에도 보이고, [이 메모로 바꾸기]를 누르면 두 PC 모두 없어진다', async () => {
    const { a, b } = setup()
    await a.open()
    await b.open()
    await pick(a, false)
    await b.pull(false)
    expect(await where(b)).toBe('diff')
    await pick(b, 'append')
    await a.pull(false)
    expect(await batchRow(a)).toMatchObject({ appended: OTHER })
    await pick(a, true)
    await b.pull(false)
    for (const pc of [a, b]) {
      expect(await batchRow(pc)).toMatchObject({ replaces: OTHER })
      expect(pc.file.drafts).not.toHaveProperty([CELL])
    }
  })

  it('AC-20904.3: A가 메모를 고치는 사이 B가 고른 것은 둘 다 두 PC에 남는다', async () => {
    const { a, b } = setup()
    await a.open()
    await b.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await pick(b, false)
    await b.pull(false)
    await a.pull(false)
    for (const pc of [a, b]) expect(await pc.at(P)).toEqual({ where: 'diff', text: '◈A에서 고친 가짜 글' })
  })

  it('AC-20904.6: 아직 저장하지 못한 고른 것은 다른 컴퓨터의 것이 덮지 않는다', async () => {
    const { a, b } = setup()
    await a.open()
    await b.open()
    await pick(a, 'append')
    b.busy = true
    await b.screen({ type: 'memoApprove', visitKey: P, approved: false })
    await b.pull(false)
    expect(await where(b)).toBe('diff')
    b.busy = false
    await b.settle()
    await a.pull(false)
    expect(await where(a)).toBe('diff')
  })
})
