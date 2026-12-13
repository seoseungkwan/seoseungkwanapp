// @vitest-environment jsdom
// SAM점검 화면(specs/sam-check REQ-13005). Worker 자리에는 같은 일(samJobs)을 바로 부르는 가짜를, Supabase 자리에는 가짜 저장을 둔다
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { utils, write } from 'xlsx'
import { fakeSam, type FakeClaim } from '../../../../fixtures/precheck/make-fake-sam'
import type { SamReply, SamRequest, SamSettings } from '@/types/sam'

const store = vi.hoisted(() => ({
  sam: { pairs: [], cuts: [] } as SamSettings,
  samFail: false,
  rulesFail: false,
  saved: [] as SamSettings[],
  files: [] as { name: string; size: number }[],
}))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/claimSettings', () => ({
  readRuleSettings: async () => {
    if (store.rulesFail) throw new Error('x')
    return { schema: 1, off: [], on: [], grade: [] }
  },
}))
vi.mock('@/lib/storage/ruleChanges', () => ({ readRuleUpdates: async () => [] }))
vi.mock('@/lib/storage/samSettings', async (original) => {
  const real = await original<typeof import('@/lib/storage/samSettings')>()
  return {
    ...real,
    readSamSettings: async () => {
      if (store.samFail) throw new real.SamSettingsError()
      return store.sam
    },
    saveSamSettings: async (_: unknown, change: (now: SamSettings) => SamSettings) => {
      if (store.samFail) throw new real.SamSettingsError()
      store.sam = change(store.sam)
      store.saved.push(store.sam)
      return store.sam
    },
  }
})
vi.mock('@/components/patients/saveFile', () => ({ saveFile: (bytes: ArrayBuffer, name: string) => store.files.push({ name, size: bytes.byteLength }) }))

import { createSamJobs } from '@/workers/samJobs'
import { SamScreen } from './SamScreen'

// 규칙표와 약 상병표를 진짜로 불러 점검한다. 컴퓨터가 바쁠 때 시간 한도에 걸리지 않게 넉넉히 기다린다
vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 20_000 })

class DirectWorker {
  onmessage: ((event: { data: SamReply }) => void) | null = null
  onerror = null
  onmessageerror = null
  jobs = createSamJobs()
  postMessage(request: SamRequest) {
    void this.jobs(request).then((data) => this.onmessage?.({ data }))
  }
  terminate() {}
}

const claim = (name: string, code = 'MM085'): FakeClaim => ({ name, rrn: '9001011000001', date: '20261207', dx: [['M170', '1']], items: [{ code, price: 5000 }, { code: 'MM080', price: 4000 }] })
const asFile = (bytes: Uint8Array | ArrayBuffer, name: string) => new File([bytes as BlobPart], name)
const samFile = () => asFile(fakeSam([claim('가상환자01'), { ...claim('가상환자02'), rrn: '9001012000002' }]), 'H010.GHP')
const carFile = () => asFile(fakeSam([claim('가상환자03')], 'C010'), 'C010.CAR')
const drop = (name: string, files: File[]) => fireEvent.drop(screen.getByRole('region', { name }), { dataTransfer: { files } })
const check = async (files = [samFile()]) => {
  render(<SamScreen />)
  drop('청구 파일 넣기', files)
  await screen.findByRole('region', { name: '걸린 까닭' })
}
const groups = () => within(screen.getByRole('region', { name: '걸린 까닭' })).getAllByRole('button')

beforeEach(() => {
  vi.stubGlobal('Worker', DirectWorker)
  Object.assign(store, { sam: { pairs: [], cuts: [] }, samFail: false, rulesFail: false, saved: [], files: [] })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('SAM점검 화면', () => {
  it('AC-13005.2: 처음에는 파일 놓는 자리 · [청구 파일 고르기] · 차례 세 줄 · 이 컴퓨터 안에서만 읽는다는 안내가 보인다', () => {
    render(<SamScreen />)
    expect(screen.getByRole('heading', { level: 1, name: '청구' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'SAM점검' }).getAttribute('aria-current')).toBe('page')
    const zone = within(screen.getByRole('region', { name: '청구 파일 넣기' }))
    expect(zone.getByRole('button', { name: '청구 파일 고르기' })).toBeTruthy()
    expect(zone.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByText(/파일은 이 컴퓨터 안에서만 읽어요/)).toBeTruthy()
  })

  it('AC-13005.3: 점검이 끝나면 숫자 넷과 까닭 묶음이 보이고 첫 묶음의 명세서가 오른쪽에 나온다', async () => {
    await check()
    const numbers = within(screen.getByRole('region', { name: '점검 결과 숫자' }))
    expect(numbers.getAllByRole('term').map((term) => term.textContent)).toEqual(['명세서', '확인 필요', '알림', '걸린 금액'])
    expect(numbers.getAllByRole('definition')[0].textContent).toBe('2건')
    expect(groups().length).toBeGreaterThan(0)
    expect(groups()[0].getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '가상환자01 명세서 펼치기' })).toBeTruthy()
  })

  it('AC-13001.3: 청구 파일이 아닌 것은 이름을 알리고 나머지를 점검한다. 하나도 없으면 오류 카드다', async () => {
    await check([asFile(new Uint8Array([1, 2]), '메모.txt'), samFile()])
    expect(screen.getByText(/메모\.txt/)).toBeTruthy()
    cleanup()
    render(<SamScreen />)
    drop('청구 파일 넣기', [asFile(new Uint8Array([1]), 'a.txt')])
    expect((await screen.findByRole('alert')).textContent).toContain('E-SAM-NOT-CLAIM')
  })

  it('AC-13001.6: 파일에 적힌 명세서 수보다 적게 읽혔으면 두 수를 알린다', async () => {
    await check([asFile(fakeSam([claim('가상환자01')], 'H010', { said: 1550 }), 'H010.GHP')])
    expect(screen.getByText(/1,550건이라고 적혀 있는데 1건만 읽었어요/)).toBeTruthy()
  })

  it('AC-13005.4: [확인함]을 누르면 그 묶음의 남은 수가 준다', async () => {
    const user = userEvent.setup()
    await check()
    const before = groups()[0].textContent
    await user.click(screen.getAllByRole('button', { name: '확인함' })[0])
    expect(groups()[0].textContent).not.toBe(before)
    expect(screen.getByRole('button', { name: '되돌리기' })).toBeTruthy()
  })

  it('AC-13005.5: 보험 종류와 이름으로 거른다', async () => {
    const user = userEvent.setup()
    await check([samFile(), carFile()])
    await user.click(screen.getByRole('button', { name: '자동차보험' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: '가상환자01 명세서 펼치기' })).toBeNull())
    await user.click(screen.getByRole('button', { name: '전체' }))
    await user.type(screen.getByRole('searchbox', { name: '이름 찾기' }), '환자02')
    expect(screen.queryByRole('button', { name: '가상환자01 명세서 펼치기' })).toBeNull()
    expect(screen.getByRole('button', { name: '가상환자02 명세서 펼치기' })).toBeTruthy()
  })

  it('AC-13005.6: [엑셀 받기]는 이 PC에 파일로 내려받는다', async () => {
    const user = userEvent.setup()
    await check()
    await user.click(screen.getByRole('button', { name: '엑셀 받기' }))
    await waitFor(() => expect(store.files).toHaveLength(1))
    expect(store.files[0].name).toMatch(/^SAM점검-\d{4}-\d\d-\d\d\.xlsx$/)
  })

  it('AC-13005.7 · AC-13005.8: 처방별 상병에서 짝을 더하면 저장하고 다시 점검한다. 돌아오면 결과가 남아 있다', async () => {
    const user = userEvent.setup()
    await check()
    await user.click(screen.getByRole('button', { name: '처방별 상병' }))
    await user.type(await screen.findByRole('textbox', { name: '처방 코드나 이름' }), 't6154')
    await user.click(screen.getByRole('button', { name: '찾기' }))
    expect(await screen.findByText('단하지 부목 · 석고붕대')).toBeTruthy()
    await user.type(screen.getByRole('textbox', { name: '처방 코드' }), 'mm085')
    await user.click(screen.getByRole('button', { name: '더하기' }))
    expect(screen.getByText(/상병 코드를 적어 주세요/)).toBeTruthy()
    await user.type(screen.getByRole('textbox', { name: /상병 코드/ }), 'M75')
    await user.click(screen.getByRole('button', { name: '더하기' }))
    await waitFor(() => expect(store.sam.pairs).toEqual([{ code: 'MM085', dx: ['M75'], mode: 'need' }]))
    await user.click(screen.getByRole('button', { name: '청구 파일' }))
    await waitFor(() => expect(groups().some((item) => item.textContent?.includes('MM085'))).toBe(true))
    await user.click(screen.getByRole('button', { name: '처방별 상병' }))
    await user.click(screen.getByRole('button', { name: 'MM085 짝 지우기' }))
    await waitFor(() => expect(store.sam.pairs).toEqual([]))
  })

  it('AC-13003.2 · AC-13003.5: 통보서를 읽어 [다음 점검에 넣기]로 이름 없이 저장한다. 칸을 못 찾으면 사람이 고른다', async () => {
    const user = userEvent.setup()
    const sheet = (rows: unknown[][]) => {
      const book = utils.book_new()
      utils.book_append_sheet(book, utils.aoa_to_sheet(rows), '자료')
      return asFile(write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer, '통보서.xlsx')
    }
    await check()
    await user.click(screen.getByRole('button', { name: '통보서' }))
    drop('통보서 넣기', [sheet([['가', '나', '성명'], ['MM085', 5000, '가상환자01']])])
    await user.selectOptions(await screen.findByRole('combobox', { name: '처방 코드 칸' }), '가')
    await user.selectOptions(screen.getByRole('combobox', { name: '깎인 금액 칸' }), '나')
    await user.click(screen.getByRole('button', { name: '이 칸으로 읽기' }))
    expect(await screen.findByText('MM085')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '다음 점검에 넣기' }))
    await waitFor(() => expect(store.saved).toHaveLength(1))
    expect(store.sam.cuts).toMatchObject([{ code: 'MM085', n: 1, amt: 5000 }])
    expect(JSON.stringify(store.saved)).not.toContain('가상환자')
    expect(await screen.findByText(/다음 점검부터/)).toBeTruthy()
  })

  it('AC-13004.3: 설정을 못 읽어도 점검은 되고, 기본 규칙으로 봤다고 알린다. 저장은 막는다', async () => {
    const user = userEvent.setup()
    store.samFail = true
    store.rulesFail = true
    await check()
    expect(screen.getByText(/기본 규칙으로 점검했어요/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '처방별 상병' }))
    expect(screen.getByRole('alert').textContent).toContain('E-SAM-SETTINGS')
    expect((screen.getByRole('button', { name: '더하기' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('AC-13005.9: 주소 · 브라우저 저장소에 아무것도 남기지 않고 저장한 것에 이름이 없다', async () => {
    const href = window.location.href
    const kept = vi.spyOn(Storage.prototype, 'setItem')
    await check()
    expect(window.location.href).toBe(href)
    expect(kept).not.toHaveBeenCalled()
    kept.mockRestore()
    expect(store.saved).toEqual([])
    expect(document.body.textContent).not.toContain('9001011')
  })
})
