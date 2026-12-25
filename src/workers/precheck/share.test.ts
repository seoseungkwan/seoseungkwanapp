import { describe, expect, it } from 'vitest'
import { loadStore } from './jobs'
import { DAY, fakeClock, FakePc, FakeServer, NONE, P, pair, rest, seedLines, SELECT, settings, TARGET, type SeedLine } from './share.test.data'

// 두 컴퓨터에서 같은 목록(specs/claim-share REQ-20601 · REQ-20603 · REQ-20604). 틀은 share.test.data.ts다

fakeClock()

describe('병원 열쇠 (REQ-20601)', () => {
  it('AC-20601.3: 첫 PC가 열쇠를 만들고 다른 PC는 같은 비트 자료로 푼다. 한 탭에서는 한 번만 읽는다', async () => {
    const { server, a, b } = pair()
    expect(await a.key()).toMatchObject({ ok: true, kid: server.head!.kid })
    expect(await b.key()).toMatchObject({ ok: true, kid: server.head!.kid })
    expect([a.memoReads, b.memoReads]).toEqual([[TARGET], [TARGET]])
    await a.key()
    expect(a.memoReads).toHaveLength(1)
  })

  it('AC-20601.3: 함께 시작해 진 PC는 이긴 열쇠를 풀어 쓴다', async () => {
    const { server, a, b } = pair()
    await a.key()
    const won = server.head
    // b가 머리를 읽었을 때는 아직 없었고, 올리려는 사이 a의 것이 먼저 올라갔다
    server.head = null
    const start = server.start.bind(server)
    server.start = (head) => {
      server.head = won
      return start(head)
    }
    expect(await b.key()).toMatchObject({ ok: true, kid: won!.kid })
  })

  it('AC-20601.5: 이번 자리 달이 서버에 없으면 옛 달로 열고 새 달 자리를 더한다', async () => {
    const { server, a } = pair()
    await a.key()
    const { iv, body } = server.head!.wraps[`${TARGET}/1`]
    // 새 달로 넘어간 뒤: 서버에는 TARGET만 있고 오늘의 자리 달은 다음 달이다
    const b = new FakePc(server, {})
    b.key = async function (this: FakePc) {
      const months: Record<string, SeedLine[]> = { [TARGET]: seedLines(), '2026-10': seedLines().map((row) => ({ ...row, v: `N${row.v}`, d: row.d.replace(TARGET, '2026-10') })) }
      let id: string | null = null
      let month: string | null = null
      for (;;) {
        await this.screen({ type: 'shareKey', ask: 1, head: server.head, target: '2026-10', id, month })
        const reply = this.last('shareKey')
        id = null
        if (!reply.need) return reply
        month = reply.need
        this.memoReads.push(month)
        id = await (this as unknown as { stream(text: string): Promise<string> }).stream(JSON.stringify({ version: 1, period: { from: `${month}-01`, to: `${month}-28` }, truncated: false, invalidRows: 0, rows: months[month] }))
      }
    }
    const reply = await b.key()
    expect(reply).toMatchObject({ ok: true, kid: server.head!.kid })
    expect(b.memoReads).toEqual([TARGET, '2026-10'])
    expect(Object.keys(reply.add!.wraps)).toEqual([1, 2, 3, 4].map((n) => `${TARGET}/${n}`).concat([1, 2, 3, 4].map((n) => `2026-10/${n}`)))
    expect(reply.add!.wraps[`${TARGET}/1`]).toEqual({ iv, body })
  })

  it('AC-20601.6: 맞는 자리가 없으면 key, 쓸 수 있는 주가 없으면 few로 답하고 새 열쇠를 만들지 않는다', async () => {
    const { server, a } = pair()
    await a.key()
    const other = new FakePc(server, {}, seedLines(31))
    expect(await other.key()).toMatchObject({ ok: false, why: 'key' })
    const quiet = new FakePc(new FakeServer(), {}, seedLines(5))
    expect(await quiet.key()).toMatchObject({ ok: false, why: 'few' })
    expect(quiet.server.head).toBeNull()
    await quiet.open({ share: false })
    expect(await quiet.pull()).toMatchObject({ ok: false })
  })
})

describe('두 컴퓨터에서 같은 목록 (REQ-20604)', () => {
  it('AC-20604.1 · AC-20604.7: A가 고친 글을 넣으면 B에서도 완료이고, 메모 필요 수 · 입력 수가 같다', async () => {
    const { server, a, b } = pair()
    await a.open()
    await b.open()
    expect((await b.at(P)).where).toBe('입력할 사람')
    await a.edit(P, '◈A에서 고친 가짜 글')
    expect((await a.enter(P))?.memo).toBe('◈A에서 고친 가짜 글')
    // B가 새로 불러온다
    await b.open()
    expect(await b.at(P)).toEqual(await a.at(P))
    expect((await b.at(P)).where).not.toBe('입력할 사람')
    expect(b.file.done[P]).toBe('◈A에서 고친 가짜 글')
    await a.open()
    const counts = (pc: FakePc) => pc.last('dayCounts')?.rows
    for (const pc of [a, b]) await pc.screen({ type: 'check', check: 90, load: pc.load, visible: DAY, settings: settings() })
    expect(counts(b)).toEqual(counts(a))
    // 서버로 간 것에는 알아볼 것이 없다: 풀린 글도, 글자만 바꾼 글(base64)도 아니다
    const plain = server.seen + [...server.items.values()].map(({ body }) => Buffer.from(body, 'base64').toString()).join()
    expect(plain).not.toMatch(/가짜|◈|"m41"/)
    expect([...server.items.values()].every(({ item }) => /^[0-9a-f]{64}$/.test(item))).toBe(true)
  })

  it('AC-20604.2: A가 고치기만 했으면 B의 우리 메모가 그 글이고 B가 넣으면 그 글이 들어간다', async () => {
    const { a, b } = pair()
    await a.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await b.open()
    expect(await b.at(P)).toEqual({ where: '입력할 사람', text: '◈A에서 고친 가짜 글' })
    expect((await b.enter(P))?.memo).toBe('◈A에서 고친 가짜 글')
    await a.pull(false)
    expect((await a.at(P)).where).not.toBe('입력할 사람')
  })

  it('AC-20604.3: 복사로 완료 · 완료 풀기 · 메모 없음에 직접 쓴 글도 B가 같게 본다', async () => {
    const { a, b } = pair()
    await a.open()
    await a.screen({ type: 'memoCopied', visitKey: P, text: (await a.at(P)).text })
    await a.edit(NONE, '직접 쓴 가짜 글')
    await b.open()
    expect((await b.at(P)).where).not.toBe('입력할 사람')
    expect(await b.at(NONE)).toEqual({ where: '입력할 사람', text: '직접 쓴 가짜 글' })
    await a.screen({ type: 'memoUndone', visitKey: P })
    await a.edit(NONE, '')
    await b.pull(false)
    expect((await b.at(P)).where).toBe('입력할 사람')
    expect((await b.at(NONE)).where).toBe((await a.at(NONE)).where)
    expect((await b.at(NONE)).where).not.toBe('입력할 사람')
  })

  it('AC-20604.3: 특정내역 · 고른 상병도 B의 작업 파일에 그대로 온다', async () => {
    const { a, b } = pair()
    a.file = { drafts: { [` note:${P}|EB422`]: '가짜 특정내역', [` dx:${P}`]: 'M170' }, done: { [` note:${P}|EB422`]: '넣은 가짜 특정내역' }, journal: {} }
    await a.open()
    await b.open()
    expect(b.file.drafts).toMatchObject(a.file.drafts)
    expect(b.file.done).toMatchObject(a.file.done)
  })

  it('AC-20604.4 · AC-20603.3: B가 고친 사람은 B의 글이 남고 A가 그 글을 받는다. 다른 사람은 A 것을 받는다', async () => {
    const { a, b } = pair()
    await a.open()
    await b.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await a.edit(NONE, 'A가 직접 쓴 가짜 글')
    await b.screen({ type: 'editMemo', visitKey: P, text: '◈B에서 고치는 가짜 글' })
    expect(await b.pull(false)).toMatchObject({ ok: true, changed: 1 })
    expect((await b.at(P)).text).toBe('◈B에서 고치는 가짜 글')
    expect((await b.at(NONE)).text).toBe('A가 직접 쓴 가짜 글')
    await b.settle()
    await a.pull(false)
    expect((await a.at(P)).text).toBe('◈B에서 고치는 가짜 글')
  })

  it('AC-20604.5: 보던 글이 다른 PC에서 바뀌었으면 아무도 넣지 않고 E-PHONE-CHANGED다', async () => {
    const { a, b } = pair()
    await a.open()
    await b.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await b.screen({ type: 'inputPlan', what: 'selection', selection: SELECT })
    await b.readStore()
    await b.pull(false)
    b.sent = []
    await b.screen({ type: 'buildInputBatch', run: 77, what: 'selection', selection: SELECT, planned: true })
    expect(b.last('inputStart')).toMatchObject({ run: 77, ok: false, code: 'E-PHONE-CHANGED' })
    expect(b.sent.filter((m) => m.cmd === 'bit.input')).toEqual([])
  })

  it('AC-20604.4: B가 지금 고치고 있는 사람(hold)은 받지 않고 미뤘다고 답한다. 손을 떼면 받는다', async () => {
    const { server, a, b } = pair()
    await a.open()
    await b.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    const ask = (hold?: string) => b.screen({ type: 'sharePull', ask: 900, load: b.load, range: DAY, rows: server.after(b.since, DAY), all: false, ...(hold ? { hold } : {}) })
    await ask(P)
    expect(b.last('sharePull')).toMatchObject({ ok: true, changed: 0, held: true, push: [] })
    expect((await b.at(P)).text).not.toBe('◈A에서 고친 가짜 글')
    await ask()
    expect(b.last('sharePull')).toMatchObject({ ok: true, changed: 1 })
    // 이미 받은 줄이면 고치는 중이어도 미룬 것이 아니다: 모든 줄을 되풀이해 읽지 않게
    await b.screen({ type: 'sharePull', ask: 901, load: b.load, range: DAY, rows: [...server.items.values()], all: true, hold: P })
    expect(b.last('sharePull')).toMatchObject({ ok: true, changed: 0 })
    expect(b.last('sharePull')).not.toHaveProperty('held')
    expect((await b.at(P)).text).toBe('◈A에서 고친 가짜 글')
  })

  it('AC-20604.4: 보고 있는 사이 A가 넣은 사람을 B가 고치면, 비트를 다시 읽을 때까지 조회 못함이다', async () => {
    const { a, b } = pair()
    await a.open()
    await b.open()
    await a.enter(P)
    await b.pull(false)
    expect((await b.at(P)).where).not.toBe('입력할 사람')
    await b.edit(P, '◈B에서 다시 고친 가짜 글')
    expect((await b.at(P)).where).toBe('unread')
    await b.readBit(true)
    expect(await b.at(P)).toEqual({ where: '입력할 사람', text: '◈B에서 다시 고친 가짜 글' })
  })
})

describe('합쳐서 두기 (REQ-20603)', () => {
  it('AC-20603.5: 같은 것을 다시 맞추면 올리지도 저장하지도 않는다', async () => {
    const { server, a, b } = pair()
    await a.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await b.open()
    await a.open()
    const size = server.seen.length
    for (const pc of [a, b]) {
      pc.sent = []
      expect(await pc.pull()).toMatchObject({ ok: true, changed: 0, push: [] })
      await pc.settle()
      expect(pc.sent).toEqual([])
    }
    expect(server.seen.length).toBe(size)
  })

  it('AC-20603.4: 처음 맞출 때 완료한 PC가 이기고, 진 PC의 글은 그 PC 작업 파일에 남는다', async () => {
    const { a, b } = pair()
    a.file = { drafts: { [P]: 'A가 고쳐 넣은 가짜 글' }, done: { [P]: 'A가 고쳐 넣은 가짜 글' }, journal: { [P]: 'done' } }
    b.file = { drafts: { [P]: 'B가 고치던 가짜 글' }, done: {}, journal: {} }
    await b.open()
    await a.open()
    await b.open()
    expect(b.file.done[P]).toBe('A가 고쳐 넣은 가짜 글')
    expect(b.file.drafts[` was:${P}`]).toBe('B가 고치던 가짜 글')
    expect((await b.at(P)).where).not.toBe('입력할 사람')
  })

  it('AC-20603.6: 받은 것은 도우미에 남아 서버가 끊겨도 보이고, 맞춘 표시가 고친 메모 · 완료로 읽히지 않는다', async () => {
    const { a, b } = pair()
    await a.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await b.open()
    const again = new FakePc(new FakeServer(), b.bit)
    again.file = b.file
    await again.open({ share: false })
    expect((await again.at(P)).text).toBe('◈A에서 고친 가짜 글')
    const read = loadStore(JSON.stringify({ months: { '2026-10': b.file } }))
    if (!read.ok || !read.value.work) throw new Error('읽지 못함')
    expect(Object.keys(b.file.drafts)).toContain(` sync:${P}`)
    expect([...read.value.work.saved.keys(), ...read.value.work.done].filter((key) => key.startsWith(' '))).toEqual([])
  })

  it('AC-20605.2 · AC-20603.2: 올리지 못한 바뀜은 다음 맞추기에 다시 올린다', async () => {
    const { server, a } = pair()
    await a.open()
    await a.screen({ type: 'editMemo', visitKey: P, text: '◈A에서 고친 가짜 글' })
    await rest()
    a.posts = [] // 스스로 올린 것은 서버에 닿지 않았다
    expect(server.items.size).toBe(0)
    const reply = await a.pull(false)
    expect(reply.ok && reply.push).toHaveLength(1)
    expect(server.items.size).toBe(1)
  })

  it('AC-20603.3 · AC-20603.9: A가 고친 메모를 아직 못 받은 B가 같은 사람의 상병을 골라도 둘 다 두 PC에 남는다', async () => {
    const { a, b } = pair()
    await a.open()
    await b.open()
    for (const pc of [a, b]) await pc.screen({ type: 'noteCodes', on: true, codes: [], hide: [] })
    await a.edit(P, '◈A에서 고친 가짜 글')
    await b.screen({ type: 'dxPick', visitKey: P, code: 'M170', on: true })
    await b.settle()
    await a.pull(false)
    await a.settle()
    for (const pc of [a, b]) {
      expect((await pc.at(P)).text).toBe('◈A에서 고친 가짜 글')
      expect(pc.file.drafts[` dx:${P}`]).toBe('M170')
    }
  })

  it('AC-20603.2: 두 PC에 아무것도 없던 줄 위에 처음 고친 글도 스스로 올린다', async () => {
    const { server, a, b } = pair()
    await a.open()
    await a.edit(NONE, '직접 쓴 가짜 글')
    await a.edit(NONE, '')
    await b.open()
    const size = server.clock
    await b.edit(NONE, 'B가 직접 쓴 가짜 글')
    expect(server.clock).toBeGreaterThan(size)
    await a.pull(false)
    expect((await a.at(NONE)).text).toBe('B가 직접 쓴 가짜 글')
  })

  it('AC-20603.7: B가 넣는 동안 A가 다른 글로 고쳤으면 고친 글이 남아 두 PC 모두 다시 넣을 사람이다', async () => {
    const { a, b } = pair()
    await a.open()
    await b.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    const auto = (await b.enter(P))?.memo
    await a.pull(false)
    await a.settle()
    await b.pull(false)
    expect(await b.at(P)).toEqual({ where: '입력할 사람', text: '◈A에서 고친 가짜 글' })
    // A는 비트에 새로 든 글을 아직 읽지 않았다
    expect(await a.at(P)).toEqual({ where: 'unread', text: '◈A에서 고친 가짜 글' })
    await a.readBit(true)
    expect((await a.at(P)).where).toBe('입력할 사람')
    expect(auto).not.toBe('◈A에서 고친 가짜 글')
    for (const pc of [a, b]) {
      await pc.open()
      expect(await pc.at(P)).toEqual({ where: '입력할 사람', text: '◈A에서 고친 가짜 글' })
    }
  })

  it('AC-20603.7: 한 PC가 새로 고친 사람을 다른 PC가 못 받은 채 [완료 풀기]만 눌러도 새 글이 두 PC에 남는다', async () => {
    const { a, b } = pair()
    await a.open()
    await a.screen({ type: 'memoCopied', visitKey: P, text: (await a.at(P)).text })
    await a.settle()
    await b.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await b.screen({ type: 'memoUndone', visitKey: P })
    await b.settle()
    for (const pc of [a, b]) {
      await pc.pull(false)
      await pc.settle()
      expect((await pc.at(P)).text).toBe('◈A에서 고친 가짜 글')
      expect(pc.file.drafts[P]).toBe('◈A에서 고친 가짜 글')
      expect(pc.file.done[P]).toBe(false)
    }
  })

  it('AC-20603.7: B가 고쳐 넣은 사람을 A가 못 받은 채 [완료 풀기]만 눌러도 B의 글이 남는다', async () => {
    const { a, b } = pair()
    await a.open()
    await a.screen({ type: 'memoCopied', visitKey: P, text: (await a.at(P)).text })
    await a.settle()
    await b.open()
    await b.edit(P, '◈B에서 고친 가짜 글')
    await b.enter(P)
    await a.screen({ type: 'memoUndone', visitKey: P })
    await a.settle()
    await b.pull(false)
    await b.settle()
    for (const pc of [a, b]) {
      await pc.readBit(true)
      expect(pc.file.drafts[P]).toBe('◈B에서 고친 가짜 글')
      expect((await pc.at(P)).text).toBe('◈B에서 고친 가짜 글')
    }
  })

  it.each([
    ['넣는 사이 탭을 닫은 A가 다시 열어도, 그새 B가 고친 글이', false],
    ['고친 글을 못 올리고 닫은 B가 다시 열어도, 그새 A가 넣은 것에 B의 글이', true],
  ])('AC-20603.7: %s 지워지지 않고 다시 넣을 사람이다', async (_name, editedFirst) => {
    const { server, a, b } = pair()
    await a.open()
    await b.open()
    if (editedFirst) {
      await b.screen({ type: 'editMemo', visitKey: P, text: '◈B에서 고친 가짜 글' })
      await rest() // 도우미에는 저장됐다. 내놓은 줄은 올라가지 않았다
      await a.enter(P)
    } else {
      await a.enter(P, true)
      await b.edit(P, '◈B에서 고친 가짜 글')
    }
    const closed = editedFirst ? b : a
    const again = new FakePc(server, a.bit)
    again.file = closed.file
    await again.open()
    const other = editedFirst ? a : b
    await other.pull(false)
    await other.settle()
    for (const pc of [again, other]) {
      await pc.readBit(true)
      expect(await pc.at(P)).toEqual({ where: '입력할 사람', text: '◈B에서 고친 가짜 글' })
    }
  })

  it('AC-20603.9: 비트에서 진료일이 바뀐 진료도, 앞 것을 가진 PC가 그새 고쳐 넣은 것을 덮지 않는다', async () => {
    const { a, b } = pair()
    await a.open()
    await a.edit(P, '◈처음 가짜 글')
    await b.open()
    await a.edit(P, '◈A가 더 고친 가짜 글')
    await a.enter(P)
    const next = { from: '2026-10-13', to: '2026-10-13' }
    for (const pc of [b, a, b]) {
      pc.moved = { [P]: next.from }
      pc.day = next
      await pc.open()
      expect(await pc.at(P)).toEqual({ where: 'done', text: '◈A가 더 고친 가짜 글' })
    }
    // 그 뒤에 고친 것은 새 날짜로 올라가 저절로 맞춘다
    await b.edit(P, '◈B가 또 고친 가짜 글')
    await a.pull(false)
    expect((await a.at(P)).text).toBe('◈B가 또 고친 가짜 글')
  })

  it('AC-20603.6: 올리는 사이 도우미 파일을 다시 읽어 받은 것이 없어졌으면, 올라갔다는 답에 맞춘 표시를 두지 않는다: 옛 것이 새 것을 덮지 않게', async () => {
    const { server, a, b } = pair()
    await a.open()
    await b.open()
    for (const pc of [a, b]) await pc.screen({ type: 'noteCodes', on: true, codes: [], hide: [] })
    await a.edit(P, '◈A에서 고친 가짜 글')
    b.busy = true
    await b.screen({ type: 'dxPick', visitKey: P, code: 'M170', on: true })
    await b.screen({ type: 'sharePull', ask: 900, load: b.load, range: DAY, rows: server.after(0, DAY), all: true })
    const pulled = b.last('sharePull')
    const push = pulled.ok ? pulled.push : []
    expect(push).toHaveLength(1)
    await b.readStore()
    b.busy = false
    await b.push(push)
    await b.pull(false)
    await b.settle()
    await a.pull(false)
    await a.settle()
    for (const pc of [a, b]) expect([pc.file.drafts[P], pc.file.drafts[` dx:${P}`]]).toEqual(['◈A에서 고친 가짜 글', 'M170'])
  })

  it('AC-20603.7: B가 넣은 것을 모르는 A가 고치면, B의 도우미 기록이 그 새 글을 완료로 만들지 않는다', async () => {
    const { a, b } = pair()
    await a.open()
    await b.open()
    await b.enter(P)
    await a.edit(P, '◈A에서 고친 가짜 글')
    for (const pc of [b, a, b]) {
      await pc.pull(false)
      await pc.settle()
    }
    expect((await b.at(P)).where).toBe('입력할 사람')
    for (const pc of [a, b]) {
      await pc.open()
      expect(await pc.at(P)).toEqual({ where: '입력할 사람', text: '◈A에서 고친 가짜 글' })
    }
  })

  it('AC-20603.6: 받은 것을 도우미에 두기 전에 도우미 파일을 다시 읽어도 잃지 않는다(서버가 다시 보내지 않는 줄이다)', async () => {
    const { a, b } = pair()
    await a.open()
    await b.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    b.busy = true
    expect(await b.pull(false)).toMatchObject({ ok: true, changed: 1 })
    await b.readStore()
    b.busy = false
    expect(await b.pull(false)).toMatchObject({ ok: true, changed: 1 })
    await b.settle()
    expect((await b.at(P)).text).toBe('◈A에서 고친 가짜 글')
    expect(b.file.drafts[P]).toBe('◈A에서 고친 가짜 글')
  })

  it('AC-20603.8: 올렸는데 답을 못 받고 닫힌 A의 옛 글이, 그 위에 고쳐 넣은 B의 것을 덮지 않는다', async () => {
    const { server, a, b } = pair()
    await a.open()
    await b.open()
    await a.edit(P, '◈A 가짜 글 하나')
    await b.pull(false)
    await b.settle()
    await a.screen({ type: 'editMemo', visitKey: P, text: '◈A 가짜 글 둘' })
    await rest()
    for (const m of a.posts.splice(0)) if (m.type === 'sharePush') expect(server.put(m.rows)).toHaveLength(1)
    await b.pull(false)
    await b.settle()
    await b.edit(P, '◈B가 더 고친 가짜 글')
    await b.enter(P)
    const again = new FakePc(server, a.bit)
    again.file = a.file
    await again.open()
    for (const pc of [again, b]) {
      await pc.pull(false)
      expect(await pc.at(P)).toEqual({ where: 'done', text: '◈B가 더 고친 가짜 글' })
    }
  })

  it('AC-20605.2: 저장한 바로 뒤 [자료 불러오기]를 해도 올리려던 바뀜을 내놓고, 못 올렸다는 줄은 다음 맞추기가 다시 올린다', async () => {
    const { server, a } = pair()
    await a.open()
    await a.screen({ type: 'editMemo', visitKey: P, text: '◈A에서 고친 가짜 글' })
    for (let n = 0; n < 5; n++) await new Promise((resolve) => setImmediate(resolve))
    a.load++
    await a.screen({ type: 'loadStart', load: a.load })
    await rest()
    const rows = a.posts.splice(0).flatMap((m) => (m.type === 'sharePush' ? m.rows : []))
    expect(rows).toHaveLength(1)
    await a.screen({ type: 'sharePushed', ivs: [], dropped: rows.map((row) => row.iv) })
    a.load--
    await a.open()
    expect(server.items.size).toBe(1)
  })

  it('AC-20604.8: 다른 PC가 넣은 사람은 [다시 하기]에서 빠지고 남은 수도 준다. 모두 넣었으면 새로 불러왔다고 답한다', { timeout: 30_000 }, async () => {
    const { a, b } = pair()
    await a.open()
    await b.open()
    const others = (await b.view()).targets.batch.map((row) => row.key).filter((key) => key !== P)
    expect(others.length).toBeGreaterThan(0)
    await b.enter(P) // 나머지는 건너뛰어 [다시 하기]에 남는다
    expect((await b.view()).retry).toBe(others.length)
    const again = async () => {
      b.sent = []
      await b.screen({ type: 'inputPlan', what: 'retry', selection: SELECT })
      await b.screen({ type: 'buildInputBatch', run: 990, what: 'retry', selection: SELECT, planned: true })
      return b.sent.filter((m) => m.cmd === 'bit.input').flatMap((m) => (JSON.parse(m.payload) as { items: { visitKey: string }[] }).items.map((item) => item.visitKey))
    }
    await a.pull(false)
    for (const key of others) await a.screen({ type: 'memoCopied', visitKey: key, text: (await a.at(key)).text })
    await a.settle()
    await b.pull(false)
    expect((await b.view()).retry).toBe(0)
    expect(await again()).toEqual([])
    expect(b.last('inputStart')).toMatchObject({ run: 990, ok: false, code: 'E-PHONE-CHANGED' })
  })

  it('AC-20603.1: 옛 불러오기의 답 · 입력 중에는 합치지 않는다', async () => {
    const { a } = pair()
    await a.open()
    await a.screen({ type: 'sharePull', ask: 500, load: a.load - 1, range: DAY, rows: [], all: true })
    expect(a.last('sharePull')).toMatchObject({ ask: 500, ok: false })
    await a.screen({ type: 'buildInputBatch', run: 88, what: 'selection', selection: SELECT })
    await a.screen({ type: 'sharePull', ask: 501, load: a.load, range: DAY, rows: [], all: true })
    expect(a.last('sharePull')).toMatchObject({ ask: 501, ok: false })
  })
})
