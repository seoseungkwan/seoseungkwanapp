import { describe, expect, it } from 'vitest'
import { deriveShare, makeShareKey, openHead, readHead, readSeedRows, slotSeeds, wrapHead } from './keys'

// 병원 PC끼리만 아는 열쇠(specs/claim-share REQ-20601). 자료는 모두 지어낸 값이다

type Row = { v: string; p: string; d: string; m: string }
/** 한 주에 perWeek줄씩 네 주 */
function rowsOf(month: string, perWeek: number, memo = '가짜 메모'): Row[] {
  const rows: Row[] = []
  for (let week = 0; week < 4; week++)
    for (let n = 0; n < perWeek; n++) rows.push({ v: `V${week}${String(n).padStart(4, '0')}`, p: `A${1000 + n * 7 + week}`, d: `${month}-${String(week * 7 + 1 + (n % 7)).padStart(2, '0')}`, m: `${memo} ${n}` })
  return rows
}
const payload = (rows: Row[], extra: object = {}) => ({ version: 1, truncated: false, invalidRows: 0, period: { from: '2026-10-01', to: '2026-10-28' }, rows, ...extra })
const seedsOf = async (rows: Row[]) => slotSeeds('2026-10', readSeedRows(payload(rows))!)
const textOf = (seeds: Awaited<ReturnType<typeof slotSeeds>>) => new Map([...seeds].map(([slot, bytes]) => [slot, [...bytes].join(',')]))

describe('병원 열쇠 (REQ-20601)', () => {
  it('AC-20601.1: 줄 차례 · 메모 글 · 앞뒤 빈칸이 달라도 자리 열쇠가 같고, 번호 하나만 달라도 그 주만 다르다', async () => {
    const mine = textOf(await seedsOf(rowsOf('2026-10', 30)))
    const other = textOf(await seedsOf(rowsOf('2026-10', 30, '다른 글').reverse().map((row) => ({ ...row, v: `${row.v}  ` }))))
    expect([...mine.keys()]).toEqual(['2026-10/1', '2026-10/2', '2026-10/3', '2026-10/4'])
    expect(other).toEqual(mine)
    for (const change of [{ v: 'V9' }, { p: 'A9' }, { d: '2026-10-02' }]) {
      const rows = rowsOf('2026-10', 30)
      rows[0] = { ...rows[0], ...change }
      const changed = textOf(await seedsOf(rows))
      expect(changed.get('2026-10/1')).not.toBe(mine.get('2026-10/1'))
      expect(changed.get('2026-10/2')).toBe(mine.get('2026-10/2'))
    }
  })

  it('AC-20601.2: 30줄보다 적은 주 · 29일 뒤 · 다른 달 줄은 자리 열쇠로 쓰지 않는다', async () => {
    expect((await seedsOf(rowsOf('2026-10', 29))).size).toBe(0)
    const some = [...rowsOf('2026-10', 30).filter((row) => row.v.startsWith('V1')), ...rowsOf('2026-09', 40), { v: 'V7', p: 'A7', d: '2026-10-29', m: '' }]
    expect([...(await seedsOf(some)).keys()]).toEqual(['2026-10/2'])
    // 같은 줄이 되풀이된 것은 하나로 센다
    expect((await seedsOf(Array.from({ length: 60 }, () => rowsOf('2026-10', 1)[0]))).size).toBe(0)
  })

  it('AC-20601.2: 잘렸거나 못 읽은 줄이 있거나 모양이 틀린 답으로는 만들지 않는다', () => {
    const rows = rowsOf('2026-10', 30)
    expect(readSeedRows(payload(rows, { truncated: true }))).toBeNull()
    // 못 읽은 줄(너무 긴 메모 하나 등)은 빼고 쓴다: 그 줄이 든 주만 달라질 수 있고 다른 주로 연다. 한 줄 때문에 그 병원이 아예 못 맞추지 않게
    expect(readSeedRows(payload(rows, { invalidRows: 1 }))).toHaveLength(rows.length)
    expect(readSeedRows(payload([...rows, { ...rows[0], p: 3 as never }]))).toHaveLength(rows.length)
    expect(readSeedRows(null)).toBeNull()
  })

  it('AC-20601.4: 네 주 가운데 하나만 맞아도 열리고, 하나도 안 맞으면 열리지 않는다', async () => {
    const seeds = await seedsOf(rowsOf('2026-10', 30))
    const made = makeShareKey()
    const head = { kid: made.kid, wraps: await wrapHead(made, seeds) }
    expect(Object.keys(head.wraps)).toEqual([...seeds.keys()])
    // 세 주에 지난 메모가 하나씩 더해진 PC
    const late = await seedsOf([...rowsOf('2026-10', 30), ...[1, 8, 15].map((day) => ({ v: `L${day}`, p: 'A1', d: `2026-10-${String(day).padStart(2, '0')}`, m: '늦은 메모' }))])
    expect((await openHead(head, late))?.raw).toEqual(made.raw)
    const strange = await seedsOf(rowsOf('2026-10', 31))
    expect(await openHead(head, strange)).toBeNull()
    expect(await openHead({ ...head, kid: makeShareKey().kid }, seeds)).toBeNull()
  })

  it('AC-20601.4: 서버에서 읽은 머리는 모양을 믿지 않는다', async () => {
    const made = makeShareKey()
    const wraps = await wrapHead(made, await seedsOf(rowsOf('2026-10', 30)))
    expect(readHead({ kid: made.kid, wraps })).toEqual({ kid: made.kid, wraps })
    expect(readHead({ kid: 'x', wraps })).toBeNull()
    expect(readHead({ kid: made.kid, wraps: [] })).toBeNull()
    expect(readHead({ kid: made.kid, wraps: { ...wraps, '../x': wraps['2026-10/1'], '2026-09/1': { iv: 1, body: '' } } })).toEqual({ kid: made.kid, wraps })
  })

  it('AC-20602.1: 진료 번호는 병원 열쇠마다 다르고 같은 열쇠면 어느 PC에서나 같다', async () => {
    const made = makeShareKey()
    const [a, b, other] = await Promise.all([deriveShare(made), deriveShare(made), deriveShare(makeShareKey())])
    const id = await a.itemOf('V0001')
    expect(id).toMatch(/^[0-9a-f]{64}$/)
    expect(await b.itemOf('V0001')).toBe(id)
    expect(await other.itemOf('V0001')).not.toBe(id)
  })
})
