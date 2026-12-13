import { read, utils } from 'xlsx'
import { describe, expect, it } from 'vitest'
import type { SamResult } from '@/types/sam'
import { samWorkbook } from './excel'

const result: SamResult = {
  files: [],
  kinds: [{ kind: '건강보험', claims: 2, amt: 5000 }],
  claims: { a: { key: 'a', no: '00007', kind: '건강보험', name: '=가상환자01', date: '2026-12-07', dx: [{ code: 'M170', pos: '주', name: '무릎관절증' }, { code: 'M5456', pos: '부', name: '등통증' }], items: [], memos: [] } },
  groups: [{ id: 'PH-07', title: '레이저 + TENS', grade: '확인필요', message: '고치세요', basis: [], need: { id: 'rule:PH-07', name: '', kind: '급여기준', use: '', from: '급여기준', basis: [], dx: [{ code: 'M54', name: '등통증' }, { code: 'M17', name: '무릎관절증' }] }, amt: 5000, hits: [{ claim: 'a', detail: 'MM085 + MM080', codes: ['MM085', 'MM080'], amt: 5000, grade: '확인필요' }] }],
  seen: [],
  rules: { used: 1, skipped: 0 },
  repeated: 0,
}

describe('걸린 명세서 엑셀', () => {
  it('AC-13005.6 걸린 줄마다 한 줄이고 수식으로 읽히지 않는다', () => {
    const sheet = read(samWorkbook(result), { type: 'array' })
    const rows = utils.sheet_to_json<Record<string, unknown>>(sheet.Sheets[sheet.SheetNames[0]])
    expect(rows).toEqual([{ 등급: '확인 필요', 까닭: '레이저 + TENS', 보험: '건강보험', 명세서: '00007', 이름: '=가상환자01', 진료일: '2026-12-07', 상병: 'M170 · M5456', 걸린처방: 'MM085 · MM080', 금액: 5000, 내용: 'MM085 + MM080', '있어야할상병(실제로 있을 때만)': 'M54 등통증 · M17 무릎관절증', 고치는법: '고치세요' }])
    expect(sheet.Sheets[sheet.SheetNames[0]].E2.f).toBeUndefined()
  })
})
