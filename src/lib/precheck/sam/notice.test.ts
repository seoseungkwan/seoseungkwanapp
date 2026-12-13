import { utils, write } from 'xlsx'
import { describe, expect, it } from 'vitest'
import { euckr, fakeSam } from '../../../../fixtures/precheck/make-fake-sam'
import type { NoticeResult } from '@/types/sam'
import { readNotice } from './notice'
import { toCuts } from './pairs'
import { parseSam } from './parse'

type Cell = string | number
function book(rows: Cell[][], more: Cell[][][] = []): Uint8Array {
  const out = utils.book_new()
  for (const [i, sheet] of [...more, rows].entries()) utils.book_append_sheet(out, utils.aoa_to_sheet(sheet), `시트${i}`)
  return new Uint8Array(write(out, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
}
const HEAD = ['명세서 일련번호', '수진자 성명', '상병코드', '진료코드', '청구금액', '조정금액', '조정사유']
const ROWS: Cell[][] = [
  ['심사 결과 통보서'],
  [],
  HEAD,
  ['00001', '가상환자01', 'M17.0', 'MM085', 5000, 5000, 'C 요양급여기준 범위 초과'],
  ['00002', '가상환자02', 'M170', 'MM085', 5000, '5,000', 'C 요양급여기준 범위 초과'],
  ['00003', '가상환자03', 'S934', 'T6154030', 30000, -30000, 'A 산정착오'],
  ['00004', '가상환자04', 'S934', 'AA254', 13000, 0, ''],
  ['합계', '', '', '', 53000, 40000, ''],
]
const ok = (result: NoticeResult | null) => {
  if (result?.state !== 'ok') throw new Error('칸을 못 찾았다')
  return result
}

describe('통보서 읽기', () => {
  it('AC-13003.1 머리글에서 칸을 찾아 깎인 줄만 낸다(0원 · 합계 줄은 뺀다)', () => {
    const result = ok(readNotice(book(ROWS), null, []))
    expect(result).toMatchObject({ lines: 3, amt: 40000 })
  })

  it('AC-13003.1 자료가 둘째 시트에 있어도 찾고, EUC-KR CSV도 읽는다', () => {
    expect(ok(readNotice(book(ROWS, [[['안내문']]]), null, [])).lines).toBe(3)
    const csv = [HEAD.join(','), '00001,가상환자01,M170,MM085,5000,"5,000",기준 초과', '00002,가상환자02,M170,645903001,900,900,기준 초과'].join('\r\n')
    const result = ok(readNotice(new Uint8Array(euckr(csv)), null, []))
    expect(result.rows.map((row) => row.code)).toEqual(['MM085', '645903001'])
    expect(ok(readNotice(new TextEncoder().encode(csv), null, [])).lines).toBe(2)
  })

  it('AC-13003.1 이름 · 번호가 첫 줄에만 적힌 묶음은 아래 줄로 이어 본다', () => {
    const rows: Cell[][] = [HEAD, ['00001', '가상환자01', 'M170', 'MM085', 5000, 5000, '기준 초과'], ['', '', '', 'MM080', 4000, 4000, '기준 초과']]
    const result = ok(readNotice(book(rows), null, []))
    expect(result.rows.find((row) => row.code === 'MM080')).toMatchObject({ dx3: 'M17', who: [{ no: '00001', name: '가상환자01' }] })
  })

  it('AC-13003.2 코드나 깎인 금액 칸을 못 찾으면 칸 이름을 내고, 고른 칸으로 다시 읽는다', () => {
    const rows: Cell[][] = [['순번', '항목', '줄인 돈', '비고'], [1, 'MM085', 5000, '기준 초과'], [2, 'MM080', 4000, '기준 초과']]
    const first = readNotice(book(rows), null, [])
    expect(first).toEqual({ state: 'pick', sheet: 0, header: 0, heads: ['순번', '항목', '줄인 돈', '비고'], found: {} })
    const again = ok(readNotice(book(rows), { sheet: 0, header: 0, cols: { code: 1, amt: 2, reason: 3 } }, []))
    expect(again).toMatchObject({ lines: 2, amt: 9000 })
    expect(again.rows[0]).toMatchObject({ code: 'MM085', reason: '기준 초과' })
  })

  it('AC-13003.2 읽을 수 없는 파일이나 빈 표는 null이다', () => {
    expect(readNotice(new Uint8Array(), null, [])).toBeNull()
    expect(readNotice(book([]), null, [])).toBeNull()
  })

  it('AC-13003.3 통보서에 상병이 없으면 점검한 청구 파일의 같은 번호 · 같은 이름에서 주상병을 가져온다', () => {
    const { claims } = parseSam(fakeSam([
      { name: '가상환자01', date: '20261207', dx: [['M170', '1']], items: [{ code: 'MM085' }] },
      { name: '가상환자02', date: '20261207', dx: [['M750', '1']], items: [{ code: 'MM085' }] },
    ]))!
    const rows: Cell[][] = [['명일련', '성명', '코드', '조정액'], ['1', '가상환자01', 'MM085', 5000], ['2', '가상환자99', 'MM085', 3000]]
    expect(ok(readNotice(book(rows), null, claims)).rows.map((row) => row.dx3)).toEqual(['M17', ''])
  })

  it('AC-13003.4 처방 · 까닭 · 주상병 앞 세 자리로 모아 금액이 큰 차례로 낸다', () => {
    const { rows } = ok(readNotice(book(ROWS), null, []))
    expect(rows).toMatchObject([
      { code: 'T6154', reason: 'A 산정착오', dx3: 'S93', n: 1, amt: 30000 },
      { code: 'MM085', reason: 'C 요양급여기준 범위 초과', dx3: 'M17', n: 2, amt: 10000 },
    ])
  })

  it('AC-13003.5 저장할 것에는 이름 · 번호가 없고, 개인정보 모양이나 이름 같은 까닭은 비운다', () => {
    const rows: Cell[][] = [
      HEAD,
      ['00001', '가상환자01', 'M170', 'MM085', 1, 5000, '기준 초과'],
      ['00002', '가상환자02', 'M170', 'MM080', 1, 4000, '010-0000-1234 문의'],
      ['00003', '가상환자03', 'M170', 'MM070', 1, 3000, '900101-1000001'],
      ['00004', '가상환자04', 'M170', 'MM010', 1, 2000, '가상환자04'],
      ['00005', '가상환자05', 'M170', 'MM020', 1, 1000, '홍길동'],
    ]
    const cuts = toCuts(ok(readNotice(book(rows), null, [])).rows, '2026-12-13')
    expect(cuts).toEqual([
      { code: 'MM085', reason: '기준 초과', dx3: 'M17', n: 1, amt: 5000, day: '2026-12-13' },
      ...[['MM080', 4000], ['MM070', 3000], ['MM010', 2000], ['MM020', 1000]].map(([code, amt]) => ({ code, reason: '', dx3: 'M17', n: 1, amt, day: '2026-12-13' })),
    ])
    expect(JSON.stringify(cuts)).not.toMatch(/가상환자|00001|who/)
  })
})
