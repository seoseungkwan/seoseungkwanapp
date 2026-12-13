import { describe, expect, it } from 'vitest'
import type { SamClaimView, SamFound, SamGroup, SamResult } from '@/types/sam'
import { ALL, folderGroups, madeAt, monthName, readPair, shownGroups, summaryOf } from './view'

const claim = (key: string, name: string, kind: SamClaimView['kind']): SamClaimView => ({
  key,
  no: key,
  kind,
  name,
  date: '2026-12-07',
  dx: [{ code: 'M170', pos: '주', name: '' }],
  items: [
    { code: 'MM085', name: '', qty: 1, amt: 5000, full: false, out: false },
    { code: 'MM080', name: '', qty: 1, amt: 4000, full: false, out: false },
  ],
  memos: [],
})
const group = (id: string, grade: SamGroup['grade'], hits: SamGroup['hits']): SamGroup => ({ id, title: id, grade, message: '', basis: [], amt: hits.reduce((sum, hit) => sum + hit.amt, 0), hits })
const RESULT: SamResult = {
  files: [],
  kinds: [
    { kind: '건강보험', claims: 10, amt: 0 },
    { kind: '자동차보험', claims: 3, amt: 0 },
  ],
  claims: { a: claim('a', '가상환자01', '건강보험'), b: claim('b', '가상환자02', '자동차보험') },
  groups: [
    group('X', '확인필요', [
      { claim: 'a', detail: '', codes: ['MM085'], amt: 5000, grade: '확인필요' },
      { claim: 'b', detail: '', codes: ['MM085'], amt: 5000, grade: '알림' },
    ]),
    group('Y', '알림', [{ claim: 'a', detail: '', codes: ['MM085', 'MM080'], amt: 9000, grade: '알림' }]),
  ],
  seen: [],
  rules: { used: 1, skipped: 0 },
  repeated: 0,
}

describe('SAM점검 보기 셈', () => {
  it('AC-13005.3: 명세서는 가장 높은 등급으로 한 번만 세고, 같은 처방 줄이 두 까닭에 걸려도 금액은 한 번만 센다', () => {
    expect(summaryOf(RESULT, ALL)).toEqual({ claims: 13, check: 1, note: 1, amt: 14000 })
  })

  it('AC-13005.5: 보험 종류 · 이름으로 거르면 묶음의 수 · 금액 · 등급 차례가 따라 바뀐다', () => {
    const car = { kind: '자동차보험' as const, name: '' }
    expect(shownGroups(RESULT, car)).toMatchObject([{ id: 'X', grade: '알림', amt: 5000, hits: [{ claim: 'b' }] }])
    expect(summaryOf(RESULT, car)).toEqual({ claims: 3, check: 0, note: 1, amt: 5000 })
    expect(shownGroups(RESULT, { kind: null, name: ' 환자01 ' }).map(({ id, hits }) => [id, hits.length])).toEqual([['X', 1], ['Y', 1]])
    expect(shownGroups(RESULT, { kind: null, name: '없는이름' })).toEqual([])
  })

  it('AC-13005.8: 더할 짝은 처방 코드 · 상병 코드 모양만 받고 점 · 빈칸 · 작은 글자를 고쳐 준다', () => {
    expect(readPair(' t6154 ', 's82.0, S93 s93', 'need')).toEqual({ code: 'T6154', dx: ['S820', 'S93'], mode: 'need' })
    expect(readPair('653500010', 'M17', 'ok')).toEqual({ code: '653500010', dx: ['M17'], mode: 'ok' })
    expect(readPair('부목', 'S82', 'need')).toBe('code')
    expect(readPair('T6154', '', 'need')).toBe('dx')
    expect(readPair('T6154', 'S82 골절', 'need')).toBe('dx')
  })

  it('AC-13007.6: 찾은 파일을 안 보낸 것 → 보낸 것 → 보관된 것으로 묶고, 잠긴 파일은 보낸 것 사이에 때 차례로 낀다', () => {
    const file = (id: string, place: SamFound['place'], at: string): SamFound => ({ id, place, kind: '건강보험', month: '202612', claims: 1, at })
    const files = [file('n', 'new', '2026-12-12T09:41'), file('s1', 'sent', '2026-12-02T09:52'), file('k', 'kept', '2026-12-01T09:00'), file('s2', 'sent', '2026-11-02T09:52')]
    expect(folderGroups({ found: true, files, locked: ['2026-12-01T10:00'] }).map(({ title, status, rows }) => [title, status, rows.map((row) => row.file?.id ?? '잠김')])).toEqual([
      ['아직 안 보낸 파일', '보내기 전', ['n']],
      ['보낸 파일', '보냄', ['s1', '잠김', 's2']],
      ['보관된 파일', '보관됨', ['k']],
    ])
    expect(folderGroups({ found: true, files: [], locked: [] })).toEqual([])
  })

  it('AC-13007.6: 만든 때는 오늘 · 올해 · 지난해를 다르게, 진료한 달은 모르면 -로 적는다', () => {
    expect(madeAt('2026-12-12T09:41', '2026-12-12')).toBe('오늘 09:41')
    expect(madeAt('2026-12-02T09:05', '2026-12-12')).toBe('12월 2일 09:05')
    expect(madeAt('2025-12-02T09:05', '2026-12-12')).toBe('2025년 12월 2일 09:05')
    expect([monthName('202601'), monthName(null)]).toEqual(['2026년 1월', '-'])
  })
})
