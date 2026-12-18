import { describe, expect, it } from 'vitest'
import { dxNameOf, findDx, loadDxNames, type DxNames } from './dxNames'

// 상병 이름으로 찾기(specs/claim-easy AC-15304.1). 표는 상병 코드와 이름뿐이다

const NAMES: DxNames = { M: '근골격', M75: '어깨병변', M750: '어깨의 유착성 관절낭염(동결견)', M751: '회전근개증후군', S460: '어깨의 회전근개의 근육 및 힘줄의 손상' }
const codes = (query: string) => findDx(NAMES, query).map(({ code }) => code)

describe('상병 이름으로 찾기', () => {
  it('AC-15304.1: 이름은 빈칸을 무시하고 앞에서 맞는 것이 먼저, 코드는 앞자리로 찾는다', () => {
    expect(codes('회전근개')).toEqual(['M751', 'S460'])
    expect(codes('유착성관절')).toEqual(['M750'])
    expect(codes('m75')).toEqual(['M75', 'M750', 'M751'])
    expect(codes('m75.1')).toEqual(['M751'])
    expect(codes('  ')).toEqual([])
    expect(codes('없는병')).toEqual([])
    expect(findDx(NAMES, '어깨', 2)).toHaveLength(2)
  })

  it('AC-15304.1: 표에 없는 코드도 모양이 맞으면 이름 없이 나오고, 여러 코드를 한 번에 적을 수 있다', () => {
    expect(findDx(NAMES, 'Z999')).toEqual([{ code: 'Z999', name: '' }])
    expect(codes('M75, s46.0 · Z99')).toEqual(['M75', 'S460', 'Z99'])
  })

  it('AC-15304.3: 이름은 같은 코드, 없으면 앞 네 자리 · 세 자리에서 찾는다', () => {
    expect(dxNameOf(NAMES, 'M751')).toBe('회전근개증후군')
    expect(dxNameOf(NAMES, 'M7519')).toBe('회전근개증후군')
    expect(dxNameOf(NAMES, 'Z99')).toBe('')
    expect(dxNameOf(null, 'M751')).toBe('')
  })

  it('AC-15304.1: 진짜 표를 불러온다', async () => {
    const names = await loadDxNames()
    expect(names.M751).toBe('회전근개증후군')
    expect(Object.keys(names).length).toBeGreaterThan(3000)
  })
})
