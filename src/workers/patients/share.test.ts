import { createHash } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import type { ShareHead, SharePush, ShareRow } from '@/types/claimShare'
import type { ContactStoreData, PatientsWorkerMessage } from '@/types/patients'
import { createHandler } from './handler'

// 컴퓨터끼리 연락 표시 맞추기의 Worker 쪽(specs/account-share REQ-20901, design.md 3 · 4절). 줄 열쇠 · 줄은 모두 지어낸 값이다.
// 두 컴퓨터(Worker + 저마다의 도우미 파일)를 가짜 서버 줄로 잇는다. 화면이 하는 나르기는 sync가 대신한다

const TODAY = '2026-11-03'
const MONTH = '2026-09'
const SEEDS = { version: 1, truncated: false, rows: [0, 1, 2, 3].flatMap((week) => Array.from({ length: 30 }, (_, n) => ({ v: `V${week}-${n}`, p: `P${n}`, d: `${MONTH}-${String(week * 7 + 1 + (n % 7)).padStart(2, '0')}`, m: '가짜 글' }))) }
const KEY = 'f|V0001|900101|2026-11-04'
const SMS = 's|900102|202611041030'
const SMS2 = 's|900103|202611041100'
const LONG = 'l|900108|20260915'
// 도우미의 비트 명단 답(contact.targets). 지어낸 값이다
const RESERVATIONS = { v: 1, kind: 'reservation', from: '2026-10-04', to: '2026-11-17', today: TODAY, rows: [[SMS, '가상예약01'], [SMS2, '가상예약02']].map(([key, name]) => [key.split('|')[1], name, '010-0000-0000', key.split('|')[2], 'WR', null, 0, null]) }
const LAPSED = { v: 1, kind: 'lapsed', from: '2024-11-04', to: '2026-10-03', today: TODAY, rows: [['900108', '가상미방01', '010-0000-0000', '20260915', 5, 0, []]] }
const OLD_SMS = 's|900103|202609010900'

type Contact = Partial<ContactStoreData>
type Server = { head: ShareHead | null; rows: Map<string, ShareRow> }
const newServer = (): Server => ({ head: null, rows: new Map() })
/** 서버: 올리는 PC가 본 줄이 지금 줄일 때만 바꾸고 바뀐 줄 번호를 답한다 */
function put(server: Server, rows: readonly SharePush[]) {
  const taken = rows.filter((row) => (server.rows.get(row.item)?.iv ?? null) === row.prev)
  for (const { item, date, iv, body } of taken) server.rows.set(item, { item, date, iv, body })
  return taken
}

function computer(server: Server, contact: Contact = {}) {
  const disk = { contact: { v: 1, marks: {}, recall: { from: null, readThrough: null, records: [] }, ...contact } as ContactStoreData, saves: 0, broken: false }
  const posted: PatientsWorkerMessage[] = []
  const handler = createHandler({ post: (message) => posted.push(message as PatientsWorkerMessage) })
  handler.setPort({
    postMessage(message) {
      const { ticket, payload } = message as { ticket: number; payload: string }
      if (!disk.broken) Object.assign(disk, JSON.parse(payload), { saves: disk.saves + 1 })
      queueMicrotask(() => handler.onPort({ type: 'sent', ticket, ok: !disk.broken, code: 'E-STORE-FAILED' }))
    },
  })
  let n = 0
  function deliver(value: unknown) {
    const id = `req-${++n}`
    const text = JSON.stringify(value)
    handler.onPort({ type: 'chunk', id, seq: 0, data: text })
    handler.onPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') })
    return id
  }
  async function reply<T extends PatientsWorkerMessage['type']>(type: T, message: object) {
    const before = posted.length
    handler.onScreen(message)
    return vi.waitFor(() => {
      const found = posted.slice(before).find((one) => one.type === type)
      if (!found) throw new Error(`답 없음: ${type}`)
      return found as Extract<PatientsWorkerMessage, { type: T }>
    })
  }
  const ask = <T extends 'share-key' | 'share-pull'>(type: T, message: object) => reply(type, { type, ask: ++n, ...message })
  const load = () => reply('stored', { type: 'stored', id: deliver({ contact: disk.contact }) })
  async function key() {
    let m = { head: server.head as unknown, target: MONTH, id: null as string | null, month: null as string | null }
    for (;;) {
      const answer = await ask('share-key', m)
      if (answer.ok) return
      if (answer.start) server.head ??= answer.start
      m = { ...m, head: server.head, id: answer.need ? deliver(SEEDS) : null, month: answer.need ?? null }
    }
  }
  function upload(rows: readonly SharePush[]) {
    const taken = put(server, rows)
    handler.onScreen({ type: 'share-pushed', ivs: taken.map((row) => row.iv), dropped: rows.filter((row) => !taken.includes(row)).map((row) => row.iv) })
    return taken.length
  }
  const pull = () => ask('share-pull', { rows: [...server.rows.values()], all: true })
  return {
    disk,
    posted,
    handler,
    load,
    key,
    pull,
    upload,
    /** 탭을 연다: 저장을 읽고 맞추기를 켠다 */
    async open() {
      handler.onScreen({ type: 'plan', today: TODAY })
      handler.onScreen({ type: 'share-on' })
      await load()
      await key()
    },
    async sync() {
      const answer = await pull()
      if (answer.ok) upload(answer.push)
      return answer
    },
    async mark(markKey: string, on: boolean, day = TODAY) {
      // 예약 줄은 명단이 있어야 받는다: 여기서는 저장된 표시로만 다룬다
      expect(await reply('marked', { type: 'mark', key: markKey, on, today: day })).toMatchObject({ ok: true })
    },
    /** 비트 명단(예약 · 장기 미방문)을 읽는다 */
    list: (tool: 'reservations' | 'lapsed', value: object) => reply('list-view', { type: 'list', tool, id: deliver(value), today: TODAY }),
    reply,
    /** 스스로 내놓은 올릴 줄 */
    pushed: () => posted.flatMap((message) => (message.type === 'share-push' ? message.rows : [])),
  }
}

it('AC-20901.2: 한 PC에서 표시하고 풀고 다시 표시한 것이 다른 PC에 그대로 간다. 누른 것은 1초쯤 뒤 스스로 내놓는다', async () => {
  const server = newServer()
  const [a, b] = [computer(server), computer(server)]
  await a.open()
  await b.open()
  await a.sync()
  await a.mark(KEY, true)
  await vi.waitFor(() => expect(a.pushed()).toHaveLength(1), { timeout: 5_000 })
  expect(a.upload(a.pushed())).toBe(1)
  expect(await b.sync()).toMatchObject({ ok: true, changed: 1, push: [] })
  expect(b.disk.contact.marks).toEqual({ [KEY]: TODAY })

  await b.mark(KEY, false)
  await b.sync()
  expect(await a.sync()).toMatchObject({ changed: 1 })
  expect(a.disk.contact.marks).toEqual({})
  await a.mark(KEY, true, '2026-11-04')
  await a.sync()
  await b.sync()
  expect(b.disk.contact.marks).toEqual({ [KEY]: '2026-11-04' })
  expect(server.rows.size).toBe(1)
})

it('AC-20901.3: 처음 맞추면 두 PC의 옛 표시를 합친다. 오래된 표시(120일)는 올리지 않는다', async () => {
  const server = newServer()
  const a = computer(server, { marks: { [KEY]: '2026-11-01', 'l|900109|2026-05-01': '2026-05-02' } })
  const b = computer(server, { marks: { [SMS]: '2026-11-02' } })
  await a.open()
  await b.open()
  await a.sync()
  await b.sync()
  await a.sync()
  expect(a.disk.contact.marks).toEqual({ [KEY]: '2026-11-01', [SMS]: '2026-11-02', 'l|900109|2026-05-01': '2026-05-02' })
  expect(b.disk.contact.marks).toEqual({ [KEY]: '2026-11-01', [SMS]: '2026-11-02' })
  expect(server.rows.size).toBe(2)
  // 다 맞은 뒤에는 저장도 올리기도 되풀이하지 않는다
  const saves = [a.disk.saves, b.disk.saves]
  expect([await a.sync(), await b.sync()].map((answer) => answer.ok && [answer.changed, answer.push.length])).toEqual([[0, 0], [0, 0]])
  expect([a.disk.saves, b.disk.saves]).toEqual(saves)
})

it('AC-20901.4: 같은 분을 다르게 바꾸면 나중에 바꾼 쪽이 남고, 시계가 느린 PC도 본 줄 뒤에 바꾼 것은 나중 것이다', async () => {
  const server = newServer()
  const [a, b] = [computer(server), computer(server)]
  await a.open()
  await b.open()
  const clock = vi.spyOn(Date, 'now')
  try {
    clock.mockReturnValue(Date.parse('2026-11-03T10:00:00+09:00'))
    await a.mark(KEY, true)
    clock.mockReturnValue(Date.parse('2026-11-03T09:00:00+09:00')) // B의 시계가 느리다
    await b.mark(KEY, false)
    await a.sync()
    await b.sync()
    expect(b.disk.contact.marks).toEqual({ [KEY]: TODAY })
    await b.mark(KEY, false)
    await b.sync()
    await a.sync()
    expect([a.disk.contact.marks, b.disk.contact.marks]).toEqual([{}, {}])
  } finally {
    clock.mockRestore()
  }
})

it.each([
  ['A의 표시를 받은 PC', {}],
  ['저도 같은 날 표시해 두어 받아 바꿀 것이 없던 PC', { marks: { [KEY]: TODAY } }],
])('AC-20901.4: 시계가 느린 PC(%s)가 탭을 다시 열어 처음 맞추기 전에 풀어도 나중 것이다', async (_name, contact) => {
  const server = newServer()
  const a = computer(server)
  const b = computer(server, contact)
  await a.open()
  await b.open()
  const clock = vi.spyOn(Date, 'now')
  try {
    clock.mockReturnValue(Date.parse('2026-11-03T10:00:00+09:00'))
    await a.mark(KEY, true)
    await a.sync()
    clock.mockReturnValue(Date.parse('2026-11-03T09:59:00+09:00')) // B의 시계가 1분 느리다
    await b.sync()
    const saves = b.disk.saves
    await b.sync()
    expect(b.disk.saves).toBe(saves)
    const again = computer(server, b.disk.contact)
    await again.open()
    await again.mark(KEY, false)
    await again.sync()
    await a.sync()
    expect([a.disk.contact.marks, again.disk.contact.marks]).toEqual([{}, {}])
  } finally {
    clock.mockRestore()
  }
})

it('AC-20901.1 · AC-20901.2: 여러 명을 한 번에 표시하거나 되돌린 것(예약 보냄 · 정기 주사 완료 · 리비짓에 넣음)도 다른 PC에 그대로 간다', async () => {
  const server = newServer()
  const [a, b] = [computer(server), computer(server)]
  await a.open()
  await b.open()
  await a.list('reservations', RESERVATIONS)
  a.handler.onScreen({ type: 'gcal-list', ask: 1, day: '2026-11-04', appts: [900104, 900105].map((chart, n) => ({ id: `g-${n}`, start: 600 + n * 30, len: 30, name: '가상예약자', chart: String(chart), kindName: '진료', staffMark: null, cancelled: false })) })
  const view = await vi.waitFor(() => a.posted.flatMap((m) => (m.type === 'gcal-view' && m.ok ? [m.view] : []))[0] ?? Promise.reject(new Error('줄 없음')))
  const done = ['r|cartilage|900106|2026-11-05', 'r|cartilage|900107|2026-11-06']
  const revisit = view.rows.map((row) => `v|${row.key}`)
  expect(revisit).toHaveLength(2)
  const many = async (type: 'mark-many' | 'recall-mark' | 'revisit-mark', keys: string[], on: boolean) => expect(await a.reply('marked', { type, keys, on, today: TODAY })).toMatchObject({ ok: true })
  await many('mark-many', [SMS, SMS2], true)
  await many('recall-mark', done, true)
  await many('revisit-mark', revisit, true)
  await a.sync()
  await b.sync()
  expect(b.disk.contact.marks).toEqual(Object.fromEntries([SMS, SMS2, ...done, ...revisit].map((key) => [key, TODAY])))
  await many('recall-mark', done, false)
  await many('revisit-mark', revisit, false)
  await a.sync()
  await b.sync()
  expect([a.disk.contact.marks, b.disk.contact.marks]).toEqual([{ [SMS]: TODAY, [SMS2]: TODAY }, { [SMS]: TODAY, [SMS2]: TODAY }])
})

it('AC-20901.1: F/U · 정기 주사를 못 읽은 PC도 열어 둔 예약 · 장기 미방문 명단에 다른 PC의 표시가 바로 보인다', async () => {
  const server = newServer()
  const [a, b] = [computer(server, { marks: { [SMS]: TODAY, [LONG]: TODAY } }), computer(server)]
  await a.open()
  await a.sync()
  await b.open()
  await b.list('reservations', RESERVATIONS)
  await b.list('lapsed', LAPSED)
  await b.reply('filtered', { type: 'filter', tool: 'reservations', filters: { day: '2026-11-04', withDate: true, unsentOnly: false, missedDays: 7, notYetOnly: false } })
  await b.reply('filtered', { type: 'filter', tool: 'lapsed', filters: { bucket: '1-3', rx: { kind: 'all' }, groups: [] } })
  const before = b.posted.length
  await b.sync()
  const sent = b.posted.slice(before)
  expect(sent.flatMap((m) => (m.type === 'filtered' ? [m.tool] : [])).sort()).toEqual(['lapsed', 'reservations'])
  const shown = JSON.stringify(sent.filter((m) => m.type === 'filtered'))
  expect(shown).toContain(`"key":"${SMS}"`)
  expect([shown.match(/"sent":true/g), shown.match(/"contacted":true/g)].map((found) => found?.length)).toEqual([1, 1])
  expect(sent.some((m) => m.type === 'views')).toBe(false)
})

it('AC-20901.5: 올리지 못하고 닫은 것은 도우미 파일에 남아 다음에 올라가고, 그새 더 나중 것은 덮지 않는다', async () => {
  const server = newServer()
  const a = computer(server, { marks: { [KEY]: '2026-11-01' } })
  await a.open()
  await a.sync()
  await a.mark(KEY, false)
  await a.mark(SMS.replace('s|', 'f|V9|'), true)
  expect(Object.keys(a.disk.contact.pend ?? {})).toHaveLength(2)
  // 올리기 전에 탭을 닫았다: 같은 도우미 파일로 새로 연다
  const again = computer(server, a.disk.contact)
  await again.open()
  expect(await again.sync()).toMatchObject({ changed: 0, push: [expect.anything(), expect.anything()] })
  const b = computer(server)
  await b.open()
  await b.sync()
  expect(b.disk.contact.marks).toEqual({ [SMS.replace('s|', 'f|V9|')]: TODAY })

  // 닫아 둔 사이 B가 더 나중에 바꿨다
  await again.mark(KEY, true)
  const late = JSON.parse(JSON.stringify(again.disk.contact)) as ContactStoreData
  await again.sync()
  await b.sync()
  await b.mark(KEY, false)
  await b.sync()
  const back = computer(server, late)
  await back.open()
  expect(await back.sync()).toMatchObject({ changed: 1, push: [] })
  expect(back.disk.contact.marks[KEY]).toBeUndefined()
})

it('AC-20901.5: 올라간 것은 다음 저장 때 남긴 칸에서 빠지고, 맞추기를 켜지 않으면 저장 모양이 그대로다', async () => {
  const server = newServer()
  const a = computer(server)
  await a.open()
  await a.sync()
  await a.mark(KEY, true)
  await a.sync()
  await a.mark('f|V0002|900102|2026-11-05', true)
  expect(Object.keys(a.disk.contact.pend ?? {})).toEqual(['f|V0002|900102|2026-11-05'])

  const off = computer(newServer())
  await off.load()
  await off.mark(KEY, true)
  expect(Object.keys(off.disk.contact)).toEqual(['v', 'marks', 'recall'])
  // 남긴 칸의 모양이 틀려도 표시는 버리지 않는다
  const odd = computer(newServer(), { marks: { [KEY]: TODAY }, pend: { [KEY]: { on: 3, at: 'x' } } as never })
  expect(await odd.load()).toMatchObject({ ok: true })
})

it('AC-20901.6: 정리된 표시는 풀었다고 올리지 않고, 이 PC가 두지 않을 표시를 받느라 되풀이해 저장하지 않는다', async () => {
  const server = newServer()
  const a = computer(server, { marks: { [OLD_SMS]: '2026-09-01', [KEY]: TODAY } })
  await a.open()
  await a.sync()
  expect(server.rows.size).toBe(2)
  await a.mark('f|V0003|900104|2026-11-06', true) // 이 저장이 지난 예약의 표시를 정리한다
  expect(a.disk.contact.marks[OLD_SMS]).toBeUndefined()
  await a.sync()
  const saves = a.disk.saves
  expect(await a.sync()).toMatchObject({ ok: true, push: [] })
  expect(a.disk.saves).toBe(saves)

  const b = computer(server)
  await b.open()
  await b.sync()
  expect(Object.keys(b.disk.contact.marks).sort()).toEqual([KEY, 'f|V0003|900104|2026-11-06'])
  const before = b.disk.saves
  await b.sync()
  expect(b.disk.saves).toBe(before)
})

it('AC-20901.7: 도우미 저장을 읽지 못했거나 저장하지 못하면 맞추지 못했다고 답하고, 다음에 다시 받는다', async () => {
  const server = newServer()
  const [a, b] = [computer(server), computer(server)]
  await a.open()
  await a.mark(KEY, true)
  await a.sync()
  b.handler.onScreen({ type: 'share-on' })
  await b.key()
  // 저장을 못 읽은 것은 명단이 이미 보인다. 받은 것을 저장하지 못한 것은 맞추기만 안다
  expect(await b.pull()).toEqual({ type: 'share-pull', ask: expect.any(Number), ok: false, why: 'store' })
  await b.load()
  b.disk.broken = true
  expect(await b.pull()).toMatchObject({ ok: false, why: 'save' })
  b.disk.broken = false
  expect(await b.pull()).toMatchObject({ ok: true, changed: 1 })
  expect(b.disk.contact.marks).toEqual({ [KEY]: TODAY })
  // 화면으로 간 맞추기 답에는 잠긴 글뿐이다. 아무 글자나 나오는 잠긴 칸은 빼고 본다: 짧은 번호와 우연히 같을 수 있다
  const said = [...a.posted, ...b.posted].filter((message) => message.type.startsWith('share-'))
  const rows = said.flatMap((message) => ('push' in message ? message.push : message.type === 'share-push' ? message.rows : []))
  expect(rows.length).toBeGreaterThan(0)
  for (const row of rows) expect(Object.keys(row).sort()).toEqual(['body', 'date', 'item', 'iv', 'prev'])
  expect(JSON.stringify(said, (name, value: unknown) => (['body', 'item', 'iv', 'prev'].includes(name) ? undefined : value))).not.toMatch(/9001|V000|\|/)
})
