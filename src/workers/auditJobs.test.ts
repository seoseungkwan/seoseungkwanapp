import { describe, expect, it } from 'vitest'
import { fakeMonth, knee, PURCHASE_HEAD, sheetBytes } from '@/lib/precheck/audit/fakeMonth.test.data'
import { NO_SETTINGS } from '@/lib/precheck/rules/engine'
import { NEW_ITEM } from '@/lib/audit/own'
import type { OwnItem } from '@/types/auditOwn'
import type { AuditAnswers, AuditAsk, AuditReply, AuditView } from '@/types/audit'
import { createAuditJobs } from './auditJobs'

const OCT = { from: '2026-10-01', to: '2026-10-31' }
const month = (stream: string, name = '2026-10', visible = OCT, own: OwnItem[] = []): AuditAsk => ({ kind: 'month', month: name, visible, stream, options: { settings: NO_SETTINGS, updates: [], own } })
const buffer = (rows: (string | number)[][]) => sheetBytes(rows).buffer as ArrayBuffer
const purchase = (bytes: ArrayBuffer, pick: Extract<AuditAsk, { kind: 'purchase' }>['pick'] = null): AuditAsk => ({ kind: 'purchase', name: '입고.xlsx', bytes, pick })

const good = fakeMonth([knee('v1', 1, '2026-09-28'), { ...knee('v2', 2, '2026-10-05'), text: 'S) 가상원문낱말 Rt knee pain' }])
const answers: Record<string, unknown> = { good, bad: { ...good, counts: { ...good.counts, s47: 99 } } }
function start(load?: Parameters<typeof createAuditJobs>[0]) {
  const jobs = createAuditJobs(load, async (ids) => (ids.every((id) => id in answers) ? ids.map((id) => answers[id]) : null))
  let id = 0
  const ask = (request: AuditAsk): Promise<AuditReply> => jobs({ ...request, id: ++id })
  async function value<K extends AuditAsk['kind']>(request: Extract<AuditAsk, { kind: K }>) {
    const reply = await ask(request)
    if (!reply.ok) throw new Error(reply.code)
    return reply.value as AuditAnswers[K]
  }
  return { ask, names: () => value<'names'>({ kind: 'names' }), view: (months = ['2026-10'], own: OwnItem[] = []): Promise<AuditView> => value<'view'>({ kind: 'view', months, own }) }
}

describe('실사 대비 Worker가 하는 일', () => {
  it('AC-15302.5 · AC-15305.1: 통로로 온 달을 살펴 결과를 낸다. 앞쪽 날은 세지 않는다', async () => {
    const { ask, view } = start()
    expect(await ask(month('good'))).toEqual({ id: 1, ok: true, value: { visits: 1 } })
    const result = await view()
    expect(result.groups[0]).toMatchObject({ ruleId: 'IJ-08', total: 1, rows: [{ chart: '900002', date: '2026-10-05' }] })
    expect(result.drugs).toMatchObject([{ name: '가상호르몬주', claimed: { '2026-10': 1 } }])
    expect(await ask(month('good'))).toMatchObject({ ok: true }) // 같은 달을 다시 읽어도 두 번 세지 않는다
    expect((await view()).groups[0].total).toBe(1)
  })

  it('AC-15302.3: 한 달이 틀려도 읽은 달은 남고, 못 읽음 · 진료 없음을 적어 둔다', async () => {
    const { ask, view } = start()
    await ask(month('good'))
    expect(await ask(month('bad', '2026-09', { from: '2026-09-01', to: '2026-09-30' }))).toEqual({ id: 2, ok: false, code: 'E-CLAIM-PARTIAL' })
    expect(await ask(month('lost', '2026-08'))).toEqual({ id: 3, ok: false, code: 'E-AUDIT-FAILED' })
    expect(await ask({ kind: 'mark', month: '2026-09', state: 'failed' })).toEqual({ id: 4, ok: true, value: null })
    await ask({ kind: 'mark', month: '2026-07', state: 'empty' })
    expect((await view(['2026-10', '2026-09', '2026-08', '2026-07'])).months).toEqual([
      { month: '2026-10', state: 'done', visits: 1 },
      { month: '2026-09', state: 'failed', visits: 0 },
      { month: '2026-07', state: 'empty', visits: 0 },
    ])
  })

  it('AC-15309.1: 화면으로 보내는 값에 차트 글과 처방 줄이 없고, 실패해도 번호만 낸다', async () => {
    const { ask, view } = start()
    await ask(month('good'))
    const text = JSON.stringify(await view())
    expect(text).toContain('가상환자2')
    expect(text).not.toMatch(/가상원문낱말|knee pain|가상 상병/)
    const broken = start(() => Promise.reject(new Error('가상환자2')))
    expect(await broken.ask(month('good'))).toEqual({ id: 1, ok: false, code: 'E-AUDIT-FAILED' })
  })

  it('AC-15305.2 · AC-15305.5: 산 약 엑셀을 얹고, 못 여는 파일이나 가를 수 없는 파일이면 앞서 올린 것이 남는다', async () => {
    const { ask, view } = start()
    await ask(month('good'))
    const rows = [PURCHASE_HEAD, ['2026-10-02', '642306741', '가상호르몬주', '', 5, 0], ['2026-10-31', '642306741', '가상호르몬주', '', 5, 0]]
    expect(await ask(purchase(buffer(rows)))).toMatchObject({ value: { state: 'ok', lines: 2, unread: 0, from: '2026-10-02', to: '2026-10-31', overlap: false } })
    expect(await ask(purchase(new ArrayBuffer(0)))).toMatchObject({ ok: false, code: 'E-AUDIT-FILE' })
    const picked = { sheet: 0, header: 0, cols: { code: 0, qty: 1 }, month: '2026-10' }
    const bare = buffer([['제품코드', '들어온 수'], ['642306741', 30]])
    expect(await ask(purchase(bare))).toMatchObject({ value: { state: 'pick', heads: ['제품코드', '들어온 수'], found: { code: 0 } } })
    expect((await view()).drugs[0].bought).toEqual({ '2026-10': 10 })
    expect(await ask(purchase(bare, picked))).toMatchObject({ value: { state: 'ok', overlap: true } })
    expect((await view()).drugs[0].bought).toEqual({ '2026-10': 30 })
    expect(await ask(purchase(buffer(rows)))).toMatchObject({ value: { state: 'clash', from: '2026-10-01', to: '2026-10-31' } })
    expect((await view()).purchase.files).toEqual([{ name: '입고.xlsx', from: '2026-10-01', to: '2026-10-31' }])
    await ask({ kind: 'purchaseClear' })
    expect((await view()).purchase).toEqual({ files: [], months: [], loose: 0 })
    expect((await view()).groups[0].total).toBe(1)
  })

  it('AC-15602.1 · AC-15601.2: 더한 항목도 함께 찾고, 처방 이름은 살펴본 뒤에 나온다', async () => {
    const { ask, names, view } = start()
    expect(await names()).toEqual({})
    const own: OwnItem[] = [{ ...NEW_ITEM, id: 'own-a1', name: '가상 이름', kind: 'word', codes: [{ code: 'KK090', name: '' }], words: ['초음파'] }]
    await ask(month('good', '2026-10', OCT, own))
    expect((await view(['2026-10'], own)).groups[0]).toMatchObject({ ruleId: 'own-a1', kind: 'own', title: '가상 이름', total: 1, unseen: [], rows: [{ chart: '900002', detail: "KK090 · 차트에 '초음파' 없음" }] })
    expect((await view()).groups.some(({ kind }) => kind === 'own')).toBe(false)
    expect(await names()).toMatchObject({ '642306741': '가상호르몬주' })
    await ask({ kind: 'clear' })
    expect(await names()).toEqual({})
  })

  it('AC-15303.4 · AC-15304.3: 다시 읽은 달에 이제 안 걸리는 표시를 골라낸다. 남은 표시는 세부내역 엑셀의 줄과 같다', async () => {
    const { ask, view } = start()
    await ask(month('good'))
    const { key } = (await view()).groups[0].rows[0]
    const stale = key.replace('900002', '900009')
    expect(await ask({ kind: 'gone', month: '2026-10', keys: [key, stale] })).toMatchObject({ value: [stale] })
    await ask({ kind: 'mark', month: '2026-10', state: 'empty' })
    expect(await ask({ kind: 'gone', month: '2026-10', keys: [key] })).toMatchObject({ value: [key] })
  })

  it('AC-15303.5 · AC-15304.3 · AC-15305.6: 엑셀 셋을 만들고, 비우면 메모리에서 사라진다', async () => {
    const { ask, view } = start()
    await ask(month('good'))
    for (const what of ['risk', 'wrong'] as const) {
      const reply = await ask({ kind: 'excel', what, months: ['2026-10'], marks: [], own: [] })
      expect(reply.ok && (reply.value as ArrayBuffer).byteLength).toBeGreaterThan(1000)
    }
    const reply = await ask({ kind: 'excel', what: 'drug', months: ['2026-10'], inputs: [] })
    expect(reply.ok && (reply.value as ArrayBuffer).byteLength).toBeGreaterThan(1000)
    expect(await ask({ kind: 'clear' })).toMatchObject({ ok: true, value: null })
    expect(await view()).toMatchObject({ months: [], ran: [], drugs: [] })
  })
})
