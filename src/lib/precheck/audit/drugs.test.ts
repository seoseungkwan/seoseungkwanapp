import { beforeAll, describe, expect, it } from 'vitest'
import { shapeClaimMonth } from '@/lib/precheck/shape'
import type { Tables } from '@/types/precheck'
import { loadTables } from '@/workers/precheck/tables'
import { drugClass, drugUses, productKey } from './drugs'
import { fakeMonth, type FakeRx, type FakeVisit } from './fakeMonth.test.data'

let tables: Tables
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error(loaded.code)
  tables = loaded.value
}, 60_000)

const day = (id: string, date: string, rx: FakeRx[], text = 'S) pain'): FakeVisit => ({ id, chart: 1, date, text, rx })
const uses = (visits: FakeVisit[]) => drugUses(shapeClaimMonth(fakeMonth(visits)), { from: '2026-10-01', to: '2026-10-31' }, tables)

describe('청구한 주사약 더하기', () => {
  it('AC-15305.1: 같은 날 내원번호가 둘이어도 한 번만 더하고, 차트 글이 없는 날도 더한다. 고른 날짜 밖은 뺀다', () => {
    const list = uses([
      day('v1', '2026-10-05', [['L1', '가상마취주', '0.1']]),
      day('v2', '2026-10-05', [['L1', '가상마취주', '0.2']]),
      day('v3', '2026-10-06', [['L1', '가상마취주', '2']], ''),
      day('v4', '2026-09-30', [['L1', '가상마취주', '50']]),
    ])
    expect(list).toEqual([{ key: '62530003', names: ['가상마취주'], cls: 'local_anesthetic', qty: 2.3, unread: 0 }])
  })

  it('AC-15305.1: 급여 줄만 더하고, 수량을 못 읽은 줄은 더하지 않고 센다', () => {
    const list = uses([day('v1', '2026-10-05', [['T1', '가상호르몬주', '3'], ['T1', '가상호르몬주', '7', '비급여'], ['T1', '가상호르몬주', '한병']])])
    expect(list).toMatchObject([{ cls: 'steroid_injection', qty: 3, unread: 1 }])
  })

  it('AC-15305.1: 약 표의 분류로 갈래를 정한다. 이름에 조영제가 없어도 잡고, 245의 에피네프린은 뺀다', () => {
    const list = uses([day('v1', '2026-10-05', [['C1', '가상영상주'], ['P1', '가상승압주'], ['T1', '가상호르몬주']])])
    expect(list.map((use) => use.cls).sort()).toEqual(['contrast', 'steroid_injection'])
    expect(drugClass('625300030', '', tables)).toBe('local_anesthetic') // 에피네프린이 섞인 리도카인(121)은 국소마취제다
    expect(drugClass('645100741', '덱사메타손주', tables)).toBeNull() // 표에 있으면 이름은 보지 않는다
  })

  it('AC-15305.1: 표에 없는 약은 이름으로 정한다. 먹는 약 · 바르는 약과 조영 시술은 주사약이 아니다', () => {
    const list = uses([day('v1', '2026-10-05', [['N1', '리도카인 가상주'], ['N2', '덱사메타손 가상정'], ['HA1', '관절조영술'], ['KK090', '관절강내주사']])])
    expect(list).toEqual([{ key: 'name:리도카인가상주', names: ['리도카인 가상주'], cls: 'local_anesthetic', qty: 1, unread: 0 }])
    for (const name of ['리도카인 크림', '리도카인 겔', '리도카인 연고', '리도카인 패취', '리도카인 패치', '덱사메타손 캡슐', '덱사메타손정(가상)']) expect(drugClass('', name, tables), name).toBeNull()
  })

  it('AC-15305.3: 13자리 표준코드와 9자리 보험코드를 한 약으로 합치고, 포장 자리만 다르면 성분 · 용량이 같을 때만 합친다', () => {
    const list = uses([day('v1', '2026-10-05', [['C1', '가상영상주', '1'], ['C2', '가상영상주 큰병', '2'], ['D1', '가상조영 30', '3'], ['D2', '가상조영 60', '4']])])
    expect(list.map(({ key, names, qty }) => [key, names, qty])).toEqual([
      ['64510295', ['가상영상주', '가상영상주 큰병'], 3],
      ['621400091', ['가상조영 30'], 3],
      ['621400092', ['가상조영 60'], 4],
    ])
    expect(productKey('8806451029588', tables)).toBe('64510295')
    expect(productKey('645102951', tables)).toBe('64510295') // 표에 없는 포장이라도 같은 묶음의 성분이 모두 같다
    expect(productKey('621400099', tables)).toBe('621400099')
    expect(productKey('LA358', tables)).toBe('')
  })
})
