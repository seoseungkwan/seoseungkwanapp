import { describe, expect, it, vi } from 'vitest'
import type { UisCaps } from '@/types/uisMerge'
import { listUisSpans, loadUisSpans, saveUisSpans, UisStorageError, type UisSpanPart, type UisSpanRow } from './uisSpans'

const browser = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => browser.client }))

// 고른 기간 저장본(uis-helper TASK-8). 숫자와 병원은 모두 지어냈다. 가짜 표는 부탁한 칸과 조건대로만 답한다.
const ID = '10000000-0000-4000-8000-0000000000b1'
const OTHER = '10000000-0000-4000-8000-0000000000b2'
const SPAN = { from: '2023-12-01', to: '2026-11-30' } // 세 해치(긴 기간도 받는다)
const AS_OF = '2026-12-02' // 고른 기간의 끝날과 자료 끝 날은 다를 수 있다.
const SIG = 's0123456789abcdef'
const RAW = 'permission denied for table uis_spans (secret detail)'
const EARLY = '2026-12-02T10:00:00Z'
const LATE = '2026-12-02T11:00:00Z'

function bitBody(people = 5) {
  const total = people + 4
  const town = [
    { label: '가나동', kind: 'row', people, visits: people, share: people / total, previous: null },
    { label: '그 밖 2곳', kind: 'rest', people: 4, visits: 4, share: 4 / total, previous: null },
  ]
  const mix = { total: { people: total, visits: total }, compared: false, age: [], insurance: [], city: [], town }
  return {
    v: 1, mix: { all: mix, new: mix }, hours: { hours: [], rows: [], unknown: total, peak: null }, doctors: { kind: 'single' },
    sunap: null, sunapDoctors: null, period: null, checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  }
}

const caps: UisCaps = {
  time: false, dx: false, dose: false, stay: false, receivable: false, nextRsv: false,
  pay: true, rxAmount: false, payNote: '', rxMonths: ['11월'],
}
const bodies = {
  bit: bitBody(),
  split: { v: 1, split: { ...SPAN, visits: 9, patients: 9, newPatients: 9, returning: 0, lines: [], invalidCodes: 0 } },
  rx: { v: 1, doctorRx: { kind: 'one' }, lines: { fresh: [], dose: [] } },
  board: {
    v: 1,
    totals: { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null },
    uis: { caps, asOf: AS_OF, misses: ['처방 가'] },
  },
} satisfies Record<UisSpanPart, unknown>

const row = (part: keyof typeof bodies): UisSpanRow => ({ span: { ...SPAN }, part, asOf: AS_OF, sig: SIG, body: structuredClone(bodies[part]) }) as UisSpanRow
const sent = ({ span, part, asOf, sig, body }: UisSpanRow) => ({ span_from: span.from, span_to: span.to, part, as_of: asOf, sig, body })
const stored = (part: keyof typeof bodies) => ({ ...sent(row(part)), hospital_id: ID, updated_at: EARLY })

type Stored = Record<string, unknown>
type Failure = 'error' | 'throw' | 'not-a-list'
type Read = { table: string; columns: string[]; filters: [string, unknown][] }

function fakeClient(rows: Stored[] = [], fail?: Failure) {
  const reads: Read[] = []
  async function reply(data: unknown) {
    if (fail === 'throw') throw new Error(RAW)
    if (fail === 'error') return { data: null, error: { message: RAW } }
    return { data: fail === 'not-a-list' ? {} : data, error: null }
  }
  const rpc = vi.fn(() => reply(null))
  const from = (table: string) => ({
    select(columns: string) {
      const call: Read = { table, columns: columns.split(',').map((name) => name.trim()), filters: [] }
      reads.push(call)
      let picked = [...rows]
      const query = {
        eq(column: string, value: unknown) {
          call.filters.push([column, value])
          picked = picked.filter((one) => one[column] === value)
          return query
        },
        order(column: string, { ascending = true } = {}) {
          picked.sort((a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1))
          return query
        },
        range(start: number, end: number) {
          picked = picked.slice(start, end + 1)
          return query
        },
        then(ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) {
          const data = picked.map((one) => Object.fromEntries(call.columns.map((name) => [name, one[name]])))
          return reply(data).then(ok, no)
        },
      }
      return query
    },
  })
  return { client: { from, rpc } as never, reads, rpc }
}

async function expectError(work: Promise<unknown>, code: 'E-UIS-PUBLISH' | 'E-UIS-SPAN') {
  await expect(work).rejects.toBeInstanceOf(UisStorageError)
  await expect(work).rejects.toMatchObject({ code, message: code })
  await expect(work).rejects.not.toHaveProperty('cause')
}

describe('AC-18110.1 · AC-18110.2 saveUisSpans', () => {
  it('AC-18110.1 · AC-18110.2 세 해치 네 칸과 caps · 끝 날을 한 번에 보낸다. 병원과 저장 시각은 보내지 않는다', async () => {
    const { client, rpc, reads } = fakeClient()
    const rows = [row('bit'), row('split'), row('rx'), row('board')]
    const expected = structuredClone(rows.map(sent))
    await expect(saveUisSpans(rows, { client })).resolves.toBeUndefined()
    expect(rpc.mock.calls).toStrictEqual([['save_uis_spans', { p_rows: expected }]])
    expect(reads).toEqual([])
  })

  it('AC-18110.1 한 칸만 있어도 그 줄만 보낸다', async () => {
    const { client, rpc } = fakeClient()
    await saveUisSpans([row('split')], { client })
    expect(rpc.mock.calls).toStrictEqual([['save_uis_spans', { p_rows: [sent(row('split'))] }]])
  })

  it.each(['chart', 'name', 'birth'])('AC-18110.2 합계 안에 %s 칸이 섞이면 앞의 정상 줄까지 보내지 않는다', async (key) => {
    const { client, rpc } = fakeClient()
    const split = { ...bodies.split.split, [key]: '가짜' }
    await expectError(saveUisSpans([row('rx'), { ...row('split'), body: { v: 1, split } } as UisSpanRow], { client }), 'E-UIS-PUBLISH')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('AC-18110.2 잘못된 서명은 RPC를 부르기 전에 거절한다', async () => {
    const { client, rpc } = fakeClient()
    await expectError(saveUisSpans([{ ...row('split'), sig: 'bad' }], { client }), 'E-UIS-PUBLISH')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('AC-18110.2 그 밖으로 접지 않은 4명 동네는 저장하지 않는다', async () => {
    const { client, rpc } = fakeClient()
    await expectError(saveUisSpans([{ ...row('bit'), body: bitBody(4) } as UisSpanRow], { client }), 'E-UIS-PUBLISH')
    expect(rpc).not.toHaveBeenCalled()
  })

  it.each(['error', 'throw'] as const)('AC-18110.1 저장 실패(%s)는 서버 글 없이 E-UIS-PUBLISH', async (how) => {
    const { client, rpc } = fakeClient([], how)
    await expectError(saveUisSpans([row('rx')], { client }), 'E-UIS-PUBLISH')
    expect(rpc).toHaveBeenCalledOnce()
  })
})

describe('AC-11112.6 화면은 서버 클라이언트를 만지지 않는다', () => {
  it('AC-11112.6 클라이언트를 안 주면 저장 · 읽기 셋 모두 로그인한 브라우저의 것을 스스로 쓴다', async () => {
    const { client, rpc, reads } = fakeClient([stored('rx')])
    browser.client = client
    await saveUisSpans([row('rx')])
    await expect(loadUisSpans(SPAN)).resolves.toEqual([row('rx')])
    await expect(listUisSpans(ID)).resolves.toEqual([{ span: SPAN, savedAt: EARLY }])
    expect(rpc).toHaveBeenCalledOnce()
    expect(reads).toHaveLength(2)
  })
})

describe('AC-18113.1 고른 기간 읽기', () => {
  it('AC-18113.1 · AC-18110.3 보는 병원 · 시작일 · 끝날이 모두 맞는 줄만 앱 모양으로 읽는다', async () => {
    const { client, reads } = fakeClient([
      { ...stored('rx'), hospital_id: OTHER },
      { ...stored('rx'), span_from: '2025-01-01' },
      { ...stored('rx'), span_to: '2026-11-29' },
      stored('bit'), stored('split'), stored('rx'), stored('board'),
    ])
    const result = await loadUisSpans(SPAN, ID, { client })
    expect(result).toHaveLength(4)
    expect(result).toEqual(expect.arrayContaining([row('bit'), row('split'), row('rx'), row('board')]))
    expect(reads).toHaveLength(1)
    expect(reads[0].table).toBe('uis_spans')
    expect(reads[0].filters).toEqual(expect.arrayContaining([['hospital_id', ID], ['span_from', SPAN.from], ['span_to', SPAN.to]]))
  })

  it.each([
    ['판 번호', { body: { ...bodies.split, v: 2 } }],
    ['다른 기간', { body: { v: 1, split: { ...bodies.split.split, from: '2024-01-02' } } }],
    ['안쪽 차트번호', { body: { v: 1, split: { ...bodies.split.split, chart: '가짜' } } }],
    ['다른 칸의 몸', { body: bodies.rx }],
    ['모르는 칸', { part: 'wide', body: { v: 1, dropoff: null, values: null } }],
    ['잘못된 서명', { sig: 'bad' }],
    ['끝 날', { as_of: '2026-02-30' }],
  ] as const)('AC-18110.2 · AC-18113.1 병원 번호 없이 읽을 때 검사에 걸린 줄(%s)만 뺀다', async (_why, bad) => {
    const { client, reads } = fakeClient([stored('rx'), { ...stored('split'), ...bad }, stored('bit')])
    const result = await loadUisSpans(SPAN, undefined, { client })
    expect(result).toHaveLength(2)
    expect(result).toEqual(expect.arrayContaining([row('rx'), row('bit')]))
    expect(reads[0].filters.map(([name]) => name)).not.toContain('hospital_id')
  })

  it('AC-18113.1 · AC-18110.3 목록은 몸 없이 병원의 기간 쌍마다 마지막 저장 시각 하나를 최근 순으로 준다', async () => {
    const sameStart = { ...SPAN, to: '2025-12-31' }
    const sameEnd = { ...SPAN, from: '2025-01-01' }
    const middle = '2026-12-02T10:30:00Z'
    const { client, reads } = fakeClient([
      stored('bit'),
      { ...stored('rx'), span_from: sameEnd.from },
      { ...stored('rx'), updated_at: LATE },
      { ...stored('board'), updated_at: middle, span_to: sameStart.to },
      { ...stored('board'), hospital_id: OTHER, span_from: '2026-11-01' },
    ])
    await expect(listUisSpans(ID, { client })).resolves.toEqual([
      { span: SPAN, savedAt: LATE },
      { span: sameStart, savedAt: middle },
      { span: sameEnd, savedAt: EARLY },
    ])
    expect(reads).toHaveLength(1)
    expect(reads[0].table).toBe('uis_spans')
    expect(reads[0].columns.sort()).toEqual(['span_from', 'span_to', 'updated_at'])
    expect(reads[0].filters).toEqual([['hospital_id', ID]])
  })

  it('AC-18113.1 내 병원에 저장본이 없으면 두 읽기 모두 빈 목록이다', async () => {
    const { client, reads } = fakeClient()
    await expect(loadUisSpans(SPAN, undefined, { client })).resolves.toEqual([])
    await expect(listUisSpans(undefined, { client })).resolves.toEqual([])
    expect(reads[1].filters).toEqual([])
  })

  it.each(['error', 'throw', 'not-a-list'] as const)('AC-18113.1 기간 · 목록 읽기 실패(%s)는 서버 글 없이 E-UIS-SPAN', async (how) => {
    const { client } = fakeClient([], how)
    await expectError(loadUisSpans(SPAN, undefined, { client }), 'E-UIS-SPAN')
    await expectError(listUisSpans(undefined, { client }), 'E-UIS-SPAN')
  })
})
