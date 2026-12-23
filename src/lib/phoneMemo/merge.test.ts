import { describe, expect, it } from 'vitest'
import { chunk, CHUNK, mergeEnds, STOPPED_REASON, type ChunkEnd } from './merge'

type Line = { visitKey: string; result: string; reason: string }
const end = (over: Partial<ChunkEnd<Line>>): ChunkEnd<Line> => ({ status: 'finished', code: null, reason: null, fields: [], results: [], noAsk: false, ...over })
const line = (key: string): Line => ({ visitKey: key, result: 'done', reason: '' })

describe('AC-19109.4 5명씩 자르기', () => {
  it('AC-19109.4 차례를 지키며 5명씩 자른다', () => {
    expect(CHUNK).toBe(5)
    expect(chunk([1, 2, 3, 4, 5, 6, 7])).toEqual([[1, 2, 3, 4, 5], [6, 7]])
    expect(chunk([])).toEqual([])
  })
})

describe('AC-19109.6 묶음 답 합치기', () => {
  it('AC-19109.6 다 끝나면 결과를 차례로 잇고 칸은 합집합, 묻지 않기는 마지막 답', () => {
    const merged = mergeEnds([end({ results: [line('a')], fields: ['memo'], noAsk: true }), end({ results: [line('b')], fields: ['memo', 'note'], unconfirmed: [{ visitKey: 'b', date: '2026-12-22' }], noAsk: false })], false)
    expect(merged).toEqual({ status: 'finished', code: null, reason: null, fields: ['memo', 'note'], results: [line('a'), line('b')], unconfirmed: [{ visitKey: 'b', date: '2026-12-22' }], noAsk: false })
  })

  it('AC-19111.3 도우미 창에서 멈춘 묶음이 있으면 그 답의 상태 · 번호 · 까닭을 쓴다', () => {
    const merged = mergeEnds([end({ results: [line('a')] }), end({ status: 'stopped', code: 'E-INPUT-STOPPED', reason: '멈춤', results: [line('b')] })], false)
    expect(merged).toMatchObject({ status: 'stopped', code: 'E-INPUT-STOPPED', reason: '멈춤', results: [line('a'), line('b')] })
  })

  it('AC-19111.1 폰에서 멈췄고 보내지 않은 사람이 있으면 stopped · E-PHONE-STOPPED', () => {
    const merged = mergeEnds([end({ results: [line('a')] })], true)
    expect(merged).toMatchObject({ status: 'stopped', code: 'E-PHONE-STOPPED', reason: STOPPED_REASON })
    expect(STOPPED_REASON).toBe('폰에서 [멈추기]를 눌러 멈췄어요.')
  })

  it('AC-19111.1 도우미가 먼저 멈춘 까닭은 폰 멈추기보다 앞선다', () => {
    const merged = mergeEnds([end({ status: 'cancelled', code: 'E-X', reason: 'r' })], true)
    expect(merged).toMatchObject({ status: 'cancelled', code: 'E-X', reason: 'r' })
  })

  it('AC-19109.6 답이 하나도 없으면 멈춘 빈 답이다', () => {
    expect(mergeEnds([], true)).toEqual({ status: 'stopped', code: 'E-PHONE-STOPPED', reason: STOPPED_REASON, fields: [], results: [], noAsk: false })
  })
})

// 다 끝난 묶음에 번호가 있는 답(도우미 입력 기록 저장 실패: finished + E-STORE-FAILED)은 지운 채 합치지 않는다(fix-round1 K5)
describe('AC-19109.4 다 끝났지만 번호가 있는 묶음', () => {
  it('AC-19109.4 보내지 않은 사람이 남았으면 그 번호 · 까닭으로 stopped다', () => {
    const merged = mergeEnds([end({ results: [line('a')], code: 'E-STORE-FAILED' })], false, true)
    expect(merged).toMatchObject({ status: 'stopped', code: 'E-STORE-FAILED', results: [line('a')] })
  })

  it('AC-19109.4 마지막 묶음이면 finished 그대로 번호를 지킨다', () => {
    const merged = mergeEnds([end({ results: [line('a')] }), end({ results: [line('b')], code: 'E-STORE-FAILED' })], false, false)
    expect(merged).toMatchObject({ status: 'finished', code: 'E-STORE-FAILED', results: [line('a'), line('b')] })
  })

  it('AC-19109.4 폰 멈추기보다 번호가 앞선다', () => {
    const merged = mergeEnds([end({ results: [line('a')], code: 'E-STORE-FAILED' })], true, true)
    expect(merged).toMatchObject({ status: 'stopped', code: 'E-STORE-FAILED' })
  })
})
