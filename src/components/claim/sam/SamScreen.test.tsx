// @vitest-environment jsdom
// SAM점검 화면(specs/sam-check REQ-13005). Worker 자리에는 같은 일(samJobs)을 바로 부르는 가짜를, Supabase 자리에는 가짜 저장을 둔다
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { utils, write } from 'xlsx'
import { fakeSam, type FakeClaim } from '../../../../fixtures/precheck/make-fake-sam'
import type { SamPair, SamReply, SamRequest, SamSettings } from '@/types/sam'

const store = vi.hoisted(() => ({
  sam: { pairs: [], cuts: [] } as SamSettings,
  samFail: false,
  rulesFail: false,
  saved: [] as SamSettings[],
  /** 있으면 병원 설정 읽기가 이것을 기다린다 */
  hold: null as Promise<void> | null,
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
      await store.hold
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
// 도우미 자리: 보통은 도우미 없는 PC다. folder를 주면 그 목록으로, pick을 주면 그 파일로 답한다(번호가 곧 답의 열쇠)
const helper = vi.hoisted(() => ({ why: 'none' as string | null, replies: {} as Record<string, unknown>, asked: [] as (string | undefined)[], fail: null as string | null, signal: null as AbortSignal | null }))
vi.mock('./samLane', async (original) => {
  const real = await original<typeof import('./samLane')>()
  return {
    ...real,
    askHelper: async (_worker: Worker, signal: AbortSignal, job: (stream: (pick?: string) => Promise<string>) => Promise<unknown>) => {
      helper.signal = signal
      if (helper.why) throw new real.LaneMiss(helper.why as 'none')
      return job(async (pick) => {
        helper.asked.push(pick)
        if (pick && helper.fail) throw new BridgeError(helper.fail)
        return pick ?? 'list'
      })
    },
  }
})
const viewing = vi.hoisted(() => ({ on: false }))
vi.mock('@/components/shell/viewing', () => ({ useReadOnly: () => viewing.on }))
vi.mock('@/components/patients/saveFile', () => ({ saveFile: (bytes: ArrayBuffer, name: string) => store.files.push({ name, size: bytes.byteLength }) }))

import { BridgeError } from '@/lib/bridge/protocol'
import { createSamJobs } from '@/workers/samJobs'
import { SamScreen } from './SamScreen'

// 규칙표와 약 상병표를 진짜로 불러 점검한다. 컴퓨터가 바쁠 때 시간 한도에 걸리지 않게 넉넉히 기다린다
vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 20_000 })

class DirectWorker {
  static made = 0
  constructor() {
    DirectWorker.made++
  }
  onmessage: ((event: { data: SamReply }) => void) | null = null
  onerror = null
  onmessageerror = null
  jobs = createSamJobs(undefined, async (ids) => ids.map((id) => helper.replies[id]))
  postMessage(request: SamRequest) {
    void this.jobs(request).then((data) => this.onmessage?.({ data }))
  }
  terminate() {
    this.onmessage = null
  }
}

const claim = (name: string, code = 'MM085'): FakeClaim => ({ name, rrn: '9001011000001', date: '20261207', dx: [['M170', '1']], items: [{ code, price: 5000 }, { code: 'MM080', price: 4000 }] })
const asFile = (bytes: Uint8Array | ArrayBuffer, name: string) => new File([bytes as BlobPart], name)
const samFile = () => asFile(fakeSam([claim('가상환자01'), { ...claim('가상환자02'), rrn: '9001012000002' }]), 'H010.GHP')
const carFile = () => asFile(fakeSam([claim('가상환자03')], 'C010'), 'C010.CAR')
const drop = async (name: string, files: File[]) => fireEvent.drop(await screen.findByRole('region', { name }), { dataTransfer: { files } })
const check = async (files = [samFile()]) => {
  render(<SamScreen />)
  await drop('청구 파일 넣기', files)
  await screen.findByRole('region', { name: '걸린 까닭' })
}
const groups = () => within(screen.getByRole('region', { name: '걸린 까닭' })).getAllByRole('button')

beforeEach(() => {
  vi.stubGlobal('Worker', DirectWorker)
  Object.assign(helper, { why: 'none', replies: {}, asked: [], fail: null, signal: null })
  DirectWorker.made = 0
  viewing.on = false
  Object.assign(store, { sam: { pairs: [], cuts: [] }, samFail: false, rulesFail: false, saved: [], files: [], hold: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('SAM점검 화면', () => {
  it('AC-13005.2: 처음에는 파일 놓는 자리 · [청구 파일 고르기] · 차례 세 줄 · 이 컴퓨터 안에서만 읽는다는 안내가 보인다', async () => {
    render(<SamScreen />)
    expect(screen.getByRole('heading', { level: 1, name: '청구' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'SAM점검' }).getAttribute('aria-current')).toBe('page')
    const zone = within(await screen.findByRole('region', { name: '청구 파일 넣기' }))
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
    await drop('청구 파일 넣기', [asFile(new Uint8Array([1]), 'a.txt')])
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

  it.each([
    [60, true],
    [-40, true],
    [200, false],
  ])('AC-17202.1: 묶음을 누를 때 오른쪽 칸 머리가 화면 위 %ipx면(붙은 앱 머리 117px 밑이면 가려짐) 끌어올림은 %s다', async (top, lifts) => {
    await check()
    const right = screen.getByRole('button', { name: '가상환자01 명세서 펼치기' }).closest('[class*="scroll-mt-"]') as HTMLElement
    const lift = vi.fn()
    right.scrollIntoView = lift
    right.getBoundingClientRect = () => ({ top, bottom: top + 400, left: 0, right: 800, width: 800, height: 400, x: 0, y: top, toJSON: () => ({}) })
    fireEvent.click(groups()[0]!)
    expect(lift).toHaveBeenCalledTimes(lifts ? 1 : 0)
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

  it('AC-15303.3: 여기서 같은 처방 · 상병의 ok 짝을 지워도 청구 점검에서 한 번 눌러 더한 짝은 남는다', async () => {
    const mine: SamPair = { code: 'MM085', dx: ['M75'], mode: 'ok', plus: true }
    store.sam = { pairs: [{ code: 'MM085', dx: ['M75'], mode: 'ok' }, mine], cuts: [] }
    const user = userEvent.setup()
    await check()
    await user.click(screen.getByRole('button', { name: '처방별 상병' }))
    await user.click((await screen.findAllByRole('button', { name: 'MM085 짝 지우기' }))[0])
    await waitFor(() => expect(store.sam.pairs).toEqual([mine]))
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
    await drop('통보서 넣기', [sheet([['가', '나', '성명'], ['MM085', 5000, '가상환자01']])])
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

// ── 도우미가 찾은 파일(REQ-13007) ─────────────
const NEW = 'a'.repeat(16)
const CAR = 'b'.repeat(16)
const SENT = 'c'.repeat(16)
const found = (id: string, change: object = {}) => ({ id, place: 'new', form: 'H010', month: '202612', claims: 2, at: '2026-12-12T09:41', ...change })
const bytesOf = (bytes: Uint8Array) => ({ v: 1, data: Buffer.from(bytes).toString('base64') })
const withFolder = (files: object[] = [found(NEW), found(CAR, { form: 'C010', claims: 1 }), found(SENT, { place: 'sent', month: '202611', at: '2026-12-02T09:52' })], locked: string[] = ['2026-12-02T09:53']) => {
  helper.why = null
  helper.replies = {
    list: { v: 1, found: true, files, locked },
    [NEW]: bytesOf(fakeSam([claim('가상환자01')])),
    [CAR]: bytesOf(fakeSam([claim('가상환자03')], 'C010')),
    [SENT]: bytesOf(fakeSam([claim('가상환자02')])),
  }
}
const checkButton = () => screen.findByRole('button', { name: '고른 파일 점검하기' }) as Promise<HTMLButtonElement>

describe('SAM점검 — 이 컴퓨터의 청구 파일', () => {
  it('AC-13007.6: 안 보낸 것 → 보낸 것 차례로 보이고 안 보낸 것은 미리 체크, 잠긴 것은 못 고르고 까닭이 보인다', async () => {
    withFolder()
    render(<SamScreen />)
    await checkButton()
    const panel = within(screen.getByRole('region', { name: '이 컴퓨터의 청구 파일' }))
    expect(panel.getAllByRole('checkbox').map((box) => [(box as HTMLInputElement).checked, (box as HTMLInputElement).disabled])).toEqual([[true, false], [true, false], [false, true], [false, false]])
    expect(panel.getAllByRole('row').map((row) => row.textContent).filter((text) => text?.includes('파일') && !text.includes('잠긴'))).toEqual(['아직 안 보낸 파일', '보낸 파일'])
    expect(panel.getByText('잠긴 파일이에요. 심평원 송신 프로그램의 관리 → 청구파일암호화관리에서 202612 폴더를 고르고, 검색 → 파일 체크 → 복호화를 누르면 풀려요(인증서 필요). 그다음 [다시 찾기]를 누르면 푼 파일이 새 줄로 나와요. 이 줄은 남아 있을 수 있어요.')).toBeTruthy()
    expect(panel.queryByText(/다시 만들어/)).toBeNull()
    expect(panel.getByText('2개 골랐어요')).toBeTruthy()
    expect(panel.getByRole('button', { name: '목록에 없으면 파일 직접 고르기' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: '청구 파일 넣기' })).toBeNull()
  })

  it('AC-13007.5 · AC-13007.8: 고른 파일만 읽어 점검하고, [다른 파일 고르기]를 누르면 새로 찾은 목록으로 돌아간다', async () => {
    const user = userEvent.setup()
    withFolder()
    render(<SamScreen />)
    await checkButton()
    await user.click(screen.getByRole('checkbox', { name: /자동차보험/ }))
    await user.click(screen.getByRole('checkbox', { name: /건강보험 2026년 11월/ }))
    await user.click(await checkButton())
    await screen.findByRole('region', { name: '걸린 까닭' })
    expect(helper.asked).toEqual([undefined, NEW, SENT])
    expect(screen.queryByRole('button', { name: '자동차보험' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '다른 파일 고르기' }))
    await checkButton()
    expect(helper.asked).toEqual([undefined, NEW, SENT, undefined])
  })

  it('AC-13007.6: 하나도 안 고르면 점검하지 못한다. 보낸 파일이 많으면 12개만 보이고 [더 보기]로 편다', async () => {
    const user = userEvent.setup()
    withFolder(Array.from({ length: 15 }, (_, i) => found(i.toString(16).padStart(16, '0'), { place: 'sent', at: `2026-11-${String(28 - i).padStart(2, '0')}T09:00` })), [])
    render(<SamScreen />)
    expect((await checkButton()).disabled).toBe(true)
    expect(screen.getAllByRole('checkbox')).toHaveLength(12)
    await user.click(screen.getByRole('button', { name: '3개 더 보기' }))
    expect(screen.getAllByRole('checkbox')).toHaveLength(15)
  })

  it('AC-13007.3: 고른 파일이 사라졌으면 번호로 알리고 목록은 그대로다. [다시 찾기]로 새로 찾는다', async () => {
    const user = userEvent.setup()
    withFolder()
    helper.fail = 'E-SAM-GONE'
    render(<SamScreen />)
    await user.click(await checkButton())
    expect((await screen.findByRole('alert')).textContent).toContain('E-SAM-GONE')
    await user.click(screen.getByRole('button', { name: '다시 찾기' }))
    await checkButton()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-13001.3: 12개를 넘게 고르면 도우미에 묻지 않고 알린다', async () => {
    const user = userEvent.setup()
    withFolder(Array.from({ length: 13 }, (_, i) => found(i.toString(16).padStart(16, '0'))), [])
    render(<SamScreen />)
    const button = await checkButton()
    const boxes = screen.getAllByRole('checkbox') as HTMLInputElement[]
    expect(boxes.filter((box) => box.checked)).toHaveLength(12)
    await user.click(boxes[12])
    await user.click(button)
    expect((await screen.findByRole('alert')).textContent).toContain('E-SAM-TOO-BIG')
    expect(helper.asked).toEqual([undefined])
  })

  it.each([
    ['none', /도우미에 닿지 않아요/],
    ['old', /새 판으로 바뀌면/],
    ['busy', /다른 창에서 청구 도우미를 쓰고 있어/],
  ])('AC-13007.7: 도우미가 %s이면 파일 놓는 자리와 까닭 한 줄을 보인다', async (why, text) => {
    const user = userEvent.setup()
    withFolder()
    helper.why = why
    render(<SamScreen />)
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.getByRole('region', { name: '청구 파일 넣기' })).toBeTruthy()
    helper.why = null
    await user.click(screen.getByRole('button', { name: '다시 찾기' }))
    await checkButton()
  })

  it('AC-13007.7: 폴더가 없거나 비었거나 답이 이상해도 파일 놓는 자리가 있다', async () => {
    for (const [list, text] of [
      [{ v: 1, found: false, files: [], locked: [] }, /송신 프로그램 폴더가 없어요/],
      [{ v: 1, found: true, files: [], locked: [] }, /청구 파일이 아직 없어요/],
      [{ v: 9 }, /찾다가 멈췄어요/],
    ] as const) {
      withFolder()
      helper.replies.list = list
      render(<SamScreen />)
      expect(await screen.findByText(text)).toBeTruthy()
      expect(screen.getByRole('region', { name: '청구 파일 넣기' })).toBeTruthy()
      cleanup()
    }
  })

  it('AC-13007.7: 다른 의원을 보는 중에는 도우미에 묻지 않는다', async () => {
    withFolder()
    viewing.on = true
    render(<SamScreen />)
    expect(await screen.findByRole('region', { name: '청구 파일 넣기' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '다시 찾기' })).toBeNull()
    expect(helper.asked).toEqual([])
  })

  it('AC-13007.8 · AC-13005.9: 화면을 떠나면 묻던 것을 멈추고, 설정을 읽는 사이에 떠났어도 도우미를 부르거나 Worker를 새로 만들지 않는다', async () => {
    const user = userEvent.setup()
    withFolder()
    let release = () => undefined as void
    store.hold = new Promise((resolve) => (release = resolve))
    const { unmount } = render(<SamScreen />)
    await user.click(await checkButton())
    expect(helper.signal?.aborted).toBe(false)
    unmount()
    expect(helper.signal?.aborted).toBe(true)
    release()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(helper.asked).toEqual([undefined])
    expect(DirectWorker.made).toBe(1)
  })

  it('AC-13007.7: 점검하려는데 도우미가 사라지면 파일 놓는 자리로 바뀐다', async () => {
    const user = userEvent.setup()
    withFolder()
    render(<SamScreen />)
    const button = await checkButton()
    helper.why = 'none'
    await user.click(button)
    expect(await screen.findByText(/도우미에 닿지 않아요/)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
