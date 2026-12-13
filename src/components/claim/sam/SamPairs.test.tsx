// @vitest-environment jsdom
// '처방별 상병' 칸(specs/sam-check REQ-13006). 환자 값이 없는 표와 찾기
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SamNeed, SamResult } from '@/types/sam'
import { SamPairs } from './SamPairs'
import type { Sam } from './useSam'

afterEach(cleanup)

const need = (over: Partial<SamNeed>): SamNeed => ({
  id: 'site:xr-knee',
  name: '무릎 엑스레이',
  kind: '부위',
  use: '무릎 부위의 상병이 있어야 해요',
  dx: [{ code: 'M17', name: '무릎관절증' }],
  from: '부위',
  basis: [{ doc: '처방 이름으로 맞춘 표', number: '' }],
  ...over,
})
const PPI = need({ id: 'drug:rabeprazole', name: '라베프라졸', kind: '위장약', use: '위궤양 · 역류', dx: [{ code: 'K21', name: '위-식도역류병' }], from: '허가사항', basis: [{ doc: '라베프라졸정', number: '식약처 허가사항', url: 'https://nedrug.mfds.go.kr/x' }] })
const SEEN: SamResult['seen'] = [
  { code: 'G7204', name: '슬관절 4매', n: 12, needs: [need({})] },
  { code: 'D0113004Z', name: 'C-반응성단백(정량)', n: 7, needs: [] },
  { code: '669502030', name: 'rabeprazole sodium 10mg', n: 3, needs: [PPI] },
]
const make = (over: Partial<Sam> = {}): Sam =>
  ({ own: { pairs: [], cuts: [] }, ownCode: null, saving: false, save: vi.fn(async () => true), reload: vi.fn(), result: null, needs: null, needsCode: null, findNeeds: vi.fn(), ...over }) as unknown as Sam
const region = (name: string) => within(screen.getByRole('region', { name }))

describe('처방별 상병', () => {
  it('AC-13006.6: 열면 표를 불러오고, 처방 코드나 이름으로 찾은 것의 있어야 할 상병 · 쓰임 · 근거를 보인다', async () => {
    const user = userEvent.setup()
    const findNeeds = vi.fn()
    const { rerender } = render(<SamPairs sam={make({ findNeeds })} />)
    expect(findNeeds).toHaveBeenCalledWith('')
    await user.type(screen.getByLabelText(/처방 코드나 이름/), '669502030')
    await user.click(screen.getByRole('button', { name: '찾기' }))
    expect(findNeeds).toHaveBeenLastCalledWith('669502030')
    rerender(<SamPairs sam={make({ findNeeds, needs: { query: '669502030', list: [PPI] } })} />)
    const found = region('처방별 상병 찾기')
    expect(found.getByText('라베프라졸')).toBeTruthy()
    expect(found.getByText(/K21/)).toBeTruthy()
    expect(found.getByText('위-식도역류병')).toBeTruthy()
    expect(found.getByRole('link', { name: '라베프라졸정 원문 열기' }).getAttribute('href')).toBe('https://nedrug.mfds.go.kr/x')
  })

  it('AC-13006.6: 찾은 것이 없으면 우리 의원 짝으로 더하라고 알린다. 못 불러오면 오류 번호를 보인다', () => {
    const { rerender } = render(<SamPairs sam={make({ needs: { query: '없는것', list: [] } })} />)
    expect(region('처방별 상병 찾기').getByText(/정해진 상병이 없어요/)).toBeTruthy()
    rerender(<SamPairs sam={make({ needsCode: 'E-SAM-FAILED' })} />)
    expect(screen.getByText(/E-SAM-FAILED/)).toBeTruthy()
  })

  it('AC-13006.7: 올린 파일의 처방을 많이 나온 차례로 보이고, 상병이 정해진 수와 아직 안 정해진 처방을 가려 보인다', async () => {
    const user = userEvent.setup()
    render(<SamPairs sam={make({ result: { seen: SEEN } as unknown as SamResult })} />)
    const file = region('올린 파일에 나온 처방')
    expect(file.getByText(/3가지 가운데 2가지/)).toBeTruthy()
    expect(file.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent)).toEqual(['G7204', 'D0113004Z', '669502030'])
    await user.click(file.getByRole('button', { name: '아직 안 정해진 처방' }))
    expect(file.getAllByRole('row').slice(1)).toHaveLength(1)
    await user.click(file.getByRole('button', { name: 'D0113004Z 짝 더하기' }))
    expect((screen.getByLabelText('처방 코드') as HTMLInputElement).value).toBe('D0113004Z')
  })

  it("AC-13006.11: 상병을 보지 않는 검사는 까닭을 보이고 '아직 안 정해진 처방'과 정해진 수에 넣지 않는다", async () => {
    const user = userEvent.setup()
    const general = need({ id: 'kind:lab-general', name: '일반혈액 검사', kind: '검사', use: '여러 병에 두루 쓰는 검사라 상병을 보지 않아요', dx: [], from: '갈래' })
    const seen = [...SEEN, { code: 'D0002014Z', name: '일반혈액 검사', n: 1, needs: [general] }]
    render(<SamPairs sam={make({ result: { seen } as unknown as SamResult, needs: { query: '', list: [general] } })} />)
    const file = region('올린 파일에 나온 처방')
    expect(file.getByText(/4가지 가운데 2가지/)).toBeTruthy()
    expect(file.getByText(/1가지는 상병을 보지 않는 처방/)).toBeTruthy()
    expect(file.getByText(general.use)).toBeTruthy()
    await user.click(file.getByRole('button', { name: '아직 안 정해진 처방' }))
    expect(file.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent)).toEqual(['D0113004Z'])
    const found = region('처방별 상병 찾기')
    expect(found.getByText('상병을 보지 않아요')).toBeTruthy()
    expect(found.queryByText('시술한 부위와 같은 부위의 상병')).toBeNull()
  })

  it('AC-13006.7: 파일을 올리기 전에는 올린 파일 칸이 없다', () => {
    render(<SamPairs sam={make()} />)
    expect(screen.queryByRole('region', { name: '올린 파일에 나온 처방' })).toBeNull()
  })
})
