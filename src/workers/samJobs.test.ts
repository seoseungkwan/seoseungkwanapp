import { utils, write } from 'xlsx'
import { describe, expect, it } from 'vitest'
import { fakeSam, type FakeClaim } from '../../fixtures/precheck/make-fake-sam'
import { NO_SETTINGS } from '@/lib/precheck/rules/engine'
import type { SamChecked, SamOptions } from '@/types/sam'
import { createSamJobs } from './samJobs'

const OPTIONS: SamOptions = { settings: NO_SETTINGS, updates: [], sam: { pairs: [], cuts: [] } }
const claim: FakeClaim = { name: '가상환자01', rrn: '9001011000001', date: '20261207', dx: [['M170', '1']], items: [{ code: 'MM085', price: 5000 }, { code: 'MM080', price: 4000 }] }
const buffer = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer
const notice = () => {
  const book = utils.book_new()
  utils.book_append_sheet(book, utils.aoa_to_sheet([['명일련', '성명', '코드', '조정액'], ['1', '가상환자01', 'MM085', 5000]]), '자료')
  return write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}

describe('SAM점검 Worker가 하는 일', () => {
  it('AC-13001.3: 청구 파일이 아닌 파일만 빼고 나머지를 점검한다. 하나도 없으면 번호로 답한다', async () => {
    const jobs = createSamJobs()
    const reply = await jobs({ id: 1, kind: 'check', files: [buffer(new TextEncoder().encode('아무 글')), buffer(fakeSam([claim]))], options: OPTIONS })
    expect(reply).toMatchObject({ id: 1, ok: true, value: { bad: [0] } })
    expect(await jobs({ id: 2, kind: 'check', files: [new ArrayBuffer(0)], options: OPTIONS })).toEqual({ id: 2, ok: false, code: 'E-SAM-NOT-CLAIM' })
  })

  it('AC-13007.5: 도우미가 찾은 목록을 검사해 낸다. 모양이 틀리거나 다 오지 않으면 번호만 낸다', async () => {
    const answers: Record<string, unknown> = { list: { v: 1, found: true, files: [], locked: [] }, bad: { v: 1 } }
    const jobs = createSamJobs(undefined, async (ids) => (ids.every((id) => id in answers) ? ids.map((id) => answers[id]) : null))
    expect(await jobs({ id: 1, kind: 'folder', stream: 'list' })).toEqual({ id: 1, ok: true, value: { found: true, files: [], locked: [] } })
    expect(await jobs({ id: 2, kind: 'folder', stream: 'bad' })).toEqual({ id: 2, ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(await jobs({ id: 3, kind: 'folder', stream: 'lost' })).toEqual({ id: 3, ok: false, code: 'E-BRIDGE-BAD-REPLY' })
  })

  it('AC-13007.5: 목록에서 고른 파일은 올린 파일과 똑같이 점검한다', async () => {
    const asReply = (bytes: Uint8Array) => ({ v: 1, data: Buffer.from(bytes).toString('base64') })
    const answers: Record<string, unknown> = { a: asReply(new TextEncoder().encode('아무 글')), b: asReply(fakeSam([claim])), bad: { v: 1 } }
    const jobs = createSamJobs(undefined, async (ids) => ids.map((id) => answers[id]))
    const uploaded = await createSamJobs()({ id: 1, kind: 'check', files: [buffer(new TextEncoder().encode('아무 글')), buffer(fakeSam([claim]))], options: OPTIONS })
    expect(await jobs({ id: 1, kind: 'found', streams: ['a', 'b'], options: OPTIONS })).toEqual(uploaded)
    expect(await jobs({ id: 2, kind: 'found', streams: ['a'], options: OPTIONS })).toEqual({ id: 2, ok: false, code: 'E-SAM-NOT-CLAIM' })
    expect(await jobs({ id: 3, kind: 'found', streams: ['b', 'bad'], options: OPTIONS })).toEqual({ id: 3, ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(await jobs({ id: 4, kind: 'excel' })).toMatchObject({ ok: true })
  })

  it('AC-13005.8: 짝을 바꾸면 파일을 다시 올리지 않고 다시 점검한다. 잘못 올린 파일 때문에 앞 결과가 사라지지 않는다', async () => {
    const jobs = createSamJobs()
    await jobs({ id: 1, kind: 'check', files: [buffer(fakeSam([claim]))], options: OPTIONS })
    await jobs({ id: 2, kind: 'check', files: [new ArrayBuffer(3)], options: OPTIONS })
    const reply = await jobs({ id: 3, kind: 'recheck', options: { ...OPTIONS, sam: { pairs: [{ code: 'MM085', dx: ['M75'], mode: 'need' }], cuts: [] } } })
    expect(reply.ok && (reply.value as SamChecked).result.groups.map((group) => group.id)).toEqual(expect.arrayContaining(['NEED:MM085', 'PH-07']))
  })

  it('AC-13003.3: 통보서를 읽을 때 올려 둔 청구 파일의 상병을 쓰고, 고른 칸으로 다시 읽을 때 파일을 다시 받지 않는다', async () => {
    const jobs = createSamJobs()
    await jobs({ id: 1, kind: 'check', files: [buffer(fakeSam([claim]))], options: OPTIONS })
    expect(await jobs({ id: 2, kind: 'notice', file: notice(), pick: null })).toMatchObject({ ok: true, value: { state: 'ok', rows: [{ code: 'MM085', dx3: 'M17' }] } })
    expect(await jobs({ id: 3, kind: 'notice', file: null, pick: { sheet: 0, header: 0, cols: { code: 2, amt: 3 } } })).toMatchObject({ ok: true, value: { state: 'ok', lines: 1 } })
    expect(await jobs({ id: 4, kind: 'notice', file: new ArrayBuffer(0), pick: null })).toEqual({ id: 4, ok: false, code: 'E-SAM-NOTICE' })
  })

  it('AC-13006.6: 처방별 상병 찾기는 파일을 올리지 않아도 된다', async () => {
    const jobs = createSamJobs()
    expect(await jobs({ id: 1, kind: 'needs', query: 'T6154' })).toMatchObject({ id: 1, ok: true, value: [{ id: 'site:splint-shank' }] })
  })

  it('AC-13005.6: 점검한 것이 있을 때만 엑셀을 만든다. 비우면 메모리에서 사라진다', async () => {
    const jobs = createSamJobs()
    expect(await jobs({ id: 1, kind: 'excel' })).toEqual({ id: 1, ok: false, code: 'E-SAM-FAILED' })
    await jobs({ id: 2, kind: 'check', files: [buffer(fakeSam([claim]))], options: OPTIONS })
    const reply = await jobs({ id: 3, kind: 'excel' })
    expect(reply.ok && (reply.value as ArrayBuffer).byteLength).toBeGreaterThan(1000)
    expect(await jobs({ id: 4, kind: 'clear' })).toEqual({ id: 4, ok: true, value: null })
    expect(await jobs({ id: 5, kind: 'recheck', options: OPTIONS })).toEqual({ id: 5, ok: false, code: 'E-SAM-FAILED' })
  })

  it('AC-13005.9: 답에 주민번호가 없고, 실패해도 번호만 낸다', async () => {
    const jobs = createSamJobs()
    const reply = await jobs({ id: 1, kind: 'check', files: [buffer(fakeSam([claim]))], options: OPTIONS })
    expect(JSON.stringify(reply)).not.toContain('9001011000001')
    const broken = createSamJobs(() => Promise.reject(new Error('가상환자01')))
    expect(await broken({ id: 2, kind: 'check', files: [buffer(fakeSam([claim]))], options: OPTIONS })).toEqual({ id: 2, ok: false, code: 'E-SAM-FAILED' })
    const noTables = createSamJobs(async () => ({ ok: false, code: 'E-RULES-LOAD-FAILED' }))
    expect(await noTables({ id: 3, kind: 'check', files: [buffer(fakeSam([claim]))], options: OPTIONS })).toEqual({ id: 3, ok: false, code: 'E-RULES-LOAD-FAILED' })
  })
})
