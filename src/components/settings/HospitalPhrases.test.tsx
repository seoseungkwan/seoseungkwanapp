// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { addDays, todayInKorea } from '@/lib/analytics/dates'
import { neutralPhrases, ourClinicPhrases, type LearnRule, type LearnWait } from '@/lib/precheck/memo'
import type { Change, MemoAutoState } from '@/types/memoAuto'
import type { MemoBook } from '@/types/memoBook'
import type { DayPayload } from '@/types/payload'
import { HospitalPhrases } from './HospitalPhrases'

// 설정의 '병원 문구' 칸(AC-018.7·AC-018.18, memo-settings REQ-3007, clinic-profile REQ-6607·6608·6612·6613). 실제 DB에 붙지 않는다

type Row = { phrases: unknown; dx_links: unknown[] }
const db = vi.hoisted(() => ({
  row: null as Row | null,
  failRead: false,
  failWrite: false,
  upserts: [] as unknown[],
  inserts: [] as unknown[],
  updates: [] as unknown[],
  /** 넣으려는 순간 다른 창이 먼저 만든 줄(있으면 넣기는 23505로 답한다) */
  raceRow: null as Row | null,
}))
// 줄을 읽으면 병원 id도 온다(startHospitalSettings가 'hospital_id'로 내 줄을 고른다). 넣기·바꾸기는 db.row를 바꾼다
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    from: () => ({
      select: () => ({ maybeSingle: () => Promise.resolve(db.failRead ? { data: null, error: { message: 'x' } } : { data: db.row && { hospital_id: 'h1', ...db.row }, error: null }) }),
      upsert: (value: unknown) => {
        if (db.failWrite) return Promise.resolve({ data: null, error: { message: 'x' } })
        db.upserts.push(value)
        return Promise.resolve({ data: null, error: null })
      },
      insert: (value: { phrases: unknown }) => {
        if (db.failWrite) return Promise.resolve({ data: null, error: { code: 'x', message: 'x' } })
        if (db.raceRow) {
          db.row = db.raceRow
          return Promise.resolve({ data: null, error: { code: '23505', message: 'x' } })
        }
        db.inserts.push(value)
        db.row = { phrases: value.phrases, dx_links: [] }
        return Promise.resolve({ data: null, error: null })
      },
      update: (value: { phrases: unknown }) => ({
        eq: (column: string, id: string) => {
          if (db.failWrite) return Promise.resolve({ data: null, error: { message: 'x' } })
          db.updates.push({ value, column, id })
          if (db.row) db.row = { ...db.row, ...value }
          return Promise.resolve({ data: null, error: null })
        },
      }),
    }),
  }),
}))

// 검사가 저절로 학습 칸(memoRules.autoLearn)을 틀렸다고 답하는 때(claim-memo-tune AC-9415.2). 화면은 그 칸에 참거짓만 넣으므로 이 시험에서만 검사 답을 바꾼다.
// badAutoLearn이 꺼져 있으면 검사 그대로다. badTsEach(claim-memo-tune AC-9420.13)도 같다: 켜면 TPL.tsEach가 참인 값을 그 칸 오류로 답한다
// badLineGap(memo-blank-choice AC-18804.4)도 같다: 켜면 TPL.lineGap 'none'을 그 칸 오류로 답한다
const memoCheck = vi.hoisted(() => ({ badAutoLearn: false, badTsEach: false, badLineGap: false }))
vi.mock('@/lib/precheck/memo', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/precheck/memo')>()
  return {
    ...real,
    validatePhrases: (value: unknown) => {
      const result = real.validatePhrases(value)
      if (memoCheck.badAutoLearn && result.ok && result.value.memoRules?.autoLearn === false) return { ok: false as const, errors: [{ path: 'memoRules.autoLearn', message: '켜기·끄기 값을 확인해 주세요.' }] }
      if (memoCheck.badLineGap && result.ok && result.value.TPL.lineGap === 'none') return { ok: false as const, errors: [{ path: 'TPL.lineGap', message: '빈 줄은 네 가지 가운데에서 고르세요.' }] }
      if (memoCheck.badTsEach && result.ok && result.value.TPL.tsEach === true) return { ok: false as const, errors: [{ path: 'TPL.tsEach', message: '켜기·끄기 값을 확인해 주세요.' }] }
      return result
    },
  }
})

// 지난 메모 읽기(memo-book AC-10504) · 보는 중 관리자 병원 문구 저장(AC-10505.2) 흉내. 자기 의원 저장(writeHospitalSettings)은 위 db 흉내 그대로다
const memoBook = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('@/lib/storage/memoBook', () => ({ readMemoBook: memoBook.read }))
const admin = vi.hoisted(() => ({ save: vi.fn() }))
vi.mock('@/lib/storage/claimSettings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/claimSettings')>()),
  adminSavePhrases: admin.save,
}))

// 메모 설정 저절로 맞추기 저장소 흉내(memo-auto AC-10713): 읽기 · 깨진 줄 다시 쓰기 · 되돌리기 · 물음 답 · 켜고 끄기 · 본 것 적기 · 사람이 정한 칸 적기.
// claimSettings의 writeHospitalSettings가 부르는 noteHandSave도 이 흉내다(AC-10713.8)
const auto = vi.hoisted(() => ({ read: vi.fn(), reset: vi.fn(), revert: vi.fn(), answer: vi.fn(), setOn: vi.fn(), seen: vi.fn(), noteHand: vi.fn() }))
vi.mock('@/lib/storage/memoAuto', () => ({
  readMemoAuto: auto.read,
  resetMemoAuto: auto.reset,
  revertMemoAuto: auto.revert,
  answerMemoAsk: auto.answer,
  setMemoAutoOn: auto.setOn,
  markMemoAutoSeen: auto.seen,
  noteHandSave: auto.noteHand,
}))

// 처방코드 묶음이 읽는 통계 날별 처방(memo-settings design.md §3). 집계뿐이고 코드·이름은 가짜다
const stats = vi.hoisted(() => ({ fail: false, rows: [] as unknown[], calls: 0 }))
vi.mock('@/lib/storage/stats', () => ({
  readDays: () => {
    stats.calls += 1
    return stats.fail ? Promise.reject(new Error('x')) : Promise.resolve({ rows: stats.rows, dropped: 0, latest: null, fromFile: false })
  },
}))
function statsDay(date: string, rx: [code: string, name: string, type: string][]): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: date,
    partial: false,
    totals: {} as DayPayload['totals'],
    rx: rx.map(([code, name, type]) => ({ code, name, type, patients: 1, newPatients: 0, returning: 1 })),
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
  }
}

beforeEach(() => {
  db.row = { phrases: ourClinicPhrases(), dx_links: [] }
  db.failRead = false
  db.failWrite = false
  db.upserts = []
  db.inserts = []
  db.updates = []
  db.raceRow = null
  memoCheck.badAutoLearn = false
  memoCheck.badTsEach = false
  memoCheck.badLineGap = false
  stats.fail = false
  stats.rows = []
  stats.calls = 0
  memoBook.read.mockReset()
  memoBook.read.mockResolvedValue(null)
  admin.save.mockReset()
  admin.save.mockResolvedValue(undefined)
  for (const fn of Object.values(auto)) fn.mockReset()
  auto.read.mockResolvedValue(null)
  auto.noteHand.mockResolvedValue(undefined)
})
afterEach(cleanup)

type User = ReturnType<typeof userEvent.setup>
const TABS = ['기본', '시술별 문구와 약', '처방코드', '표기 규칙', '사유 문장', '차트 줄임말', '예시로 만들기', '메모 시험', '학습', '지난 메모', '저절로 바뀐 것']
/** '예시로 만들기' 안내 글(memo-examples AC-16503.1) */
const EXAMPLES_GUIDE = '설정을 몰라도 돼요. 차트 글과 처방, 그때 비트에 넣고 싶은 메모를 예시로 적고 [예시로 설정 만들기]를 누르면, 그 메모가 나오게 설정을 맞춰요. 차트 칸에는 환자 이름 없이 시술 줄만 적으세요. 예시는 저장하지 않아요.'
/** 잠금 칸 글(AC-6607.1) */
const BLOCKED_TEXT = '아직 병원 문구가 없어요. 처음 질문으로 우리 병원 메모 모양을 맞추거나, 기본 문구로 바로 시작할 수 있어요.'
/** 학습 탭 '학습 없음' 글(claim-learn notes) */
const NO_LEARN_TEXT = '아직 학습이 없어요. 청구 메모를 고쳐 저장하면 저절로 학습해요. 청구 화면에서 [처음 학습]을 해 보세요.'
const openTab = (user: User, name: string) => user.click(screen.getByRole('tab', { name }))
/** [저장] → 바뀐 부분 표 → [이대로 저장] */
async function saveAndConfirm(user: User, button = '저장') {
  await user.click(screen.getByRole('button', { name: button }))
  await user.click(await screen.findByRole('button', { name: '이대로 저장' }))
}
const savedPhrases = () => (db.upserts[0] as { phrases: ReturnType<typeof ourClinicPhrases> }).phrases

describe('AC-3007.1 묶음 단추', () => {
  it("AC-3007.1·AC-6612.1·AC-9304.1·AC-10504.1·AC-10713.1·AC-16503.1: 묶음 단추 열한 개('차트 줄임말' 다음 '예시로 만들기', 그 뒤 '메모 시험' · '학습' · '지난 메모', 마지막 '저절로 바뀐 것')로 나뉘고 저장 단추는 묶음과 상관없이 아래에 하나다('저절로 바뀐 것'은 저장 줄이 없다)", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    const tablist = await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    expect(within(tablist).getAllByRole('tab').map((t) => t.textContent)).toEqual(TABS)
    expect(screen.getByRole('tab', { name: '기본' }).getAttribute('aria-selected')).toBe('true')
    const shown: Record<string, () => unknown> = {
      기본: () => screen.getByLabelText('줄 앞 기호'),
      '시술별 문구와 약': () => screen.getByLabelText('고칠 시술'),
      처방코드: () => screen.getByRole('tabpanel', { name: '처방코드' }),
      '표기 규칙': () => screen.getByLabelText('좌우 기본 표기'),
      '사유 문장': () => screen.getByLabelText('주사 간격 일수'),
      '차트 줄임말': () => screen.getByRole('table', { name: '차트 줄임말' }),
      '예시로 만들기': () => screen.getByText(EXAMPLES_GUIDE),
      '메모 시험': () => screen.getByRole('button', { name: '메모 만들기' }),
      학습: () => screen.getByText(NO_LEARN_TEXT),
      '지난 메모': () => screen.getByText('아직 올라온 메모가 없어요.'),
      '저절로 바뀐 것': () => screen.getByRole('switch', { name: '메모 설정 저절로 맞추기' }),
    }
    for (const name of TABS) {
      await openTab(user, name)
      expect(screen.getByRole('tab', { name }).getAttribute('aria-selected')).toBe('true')
      expect(await waitFor(() => shown[name]())).toBeTruthy()
      expect(screen.queryAllByRole('button', { name: '저장' })).toHaveLength(name === '저절로 바뀐 것' ? 0 : 1)
    }
    expect(screen.queryByText('변경 기록')).toBeNull()
    expect(screen.queryByText('가입 보기 글')).toBeNull()
  })

  it('AC-3007.1·AC-9304.1·AC-10504.1·AC-10713.1·AC-16503.1: 화살표 글쇠로 묶음을 옮긴다(처음에서 왼쪽은 마지막 묶음 저절로 바뀐 것, 그 앞은 지난 메모 · 학습, 차트 줄임말 다음은 예시로 만들기 · 메모 시험)', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    screen.getByRole('tab', { name: '기본' }).focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: '시술별 문구와 약' }).getAttribute('aria-selected')).toBe('true')
    await user.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(screen.getByRole('tab', { name: '저절로 바뀐 것' }).getAttribute('aria-selected')).toBe('true')
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: /^지난 메모/ }).getAttribute('aria-selected')).toBe('true')
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: '학습' }).getAttribute('aria-selected')).toBe('true')
    await user.click(screen.getByRole('tab', { name: '차트 줄임말' }))
    screen.getByRole('tab', { name: '차트 줄임말' }).focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: '예시로 만들기' }).getAttribute('aria-selected')).toBe('true')
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: '메모 시험' }).getAttribute('aria-selected')).toBe('true')
  })
})

describe('memo-examples REQ-16503 예시로 만들기 묶음', { timeout: 30_000 }, () => {
  // 지어낸 예시(가짜 글)
  const SHOULDER = { chart: '가짜차트글 Lt shoulder pain\nLt shoulder SSNB 시행\nSNB 시행', rx: 'LA247 1\nLA272 1', memo: 'sono 가이드하에 Lt shoulder SSNB, SNB 시행함' }
  const DONE = '예시 1개 가운데 1개가 원하는 메모와 같아요. 아래 칸이 바뀌었어요. [저장]을 눌러야 실제 메모가 바뀌어요.'
  async function fillExample(user: User) {
    const card = screen.getByRole('region', { name: '예시 1' })
    for (const [label, text] of [
      ['차트 글', SHOULDER.chart],
      ['처방', SHOULDER.rx],
      ['원하는 메모', SHOULDER.memo],
    ] as const) {
      await user.click(within(card).getByLabelText(label))
      await user.paste(text)
    }
  }
  const chartValue = () => (within(screen.getByRole('region', { name: '예시 1' })).getByLabelText('차트 글') as HTMLTextAreaElement).value

  it('AC-16503.4: 예시 글은 다른 묶음에 갔다 와도 남고 화면을 닫으면 없어진다', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '예시로 만들기')
    await fillExample(user)
    await openTab(user, '기본')
    await openTab(user, '예시로 만들기')
    expect(chartValue()).toBe(SHOULDER.chart)
    unmount()
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '예시로 만들기')
    expect(chartValue()).toBe('')
  })

  it('AC-16503.2·AC-16503.3·AC-16503.4: 만든 고침은 초안에만 들어가고 [저장] → 바뀐 부분 표 → [이대로 저장]으로 저장되며, 예시 글은 저장되지 않는다', async () => {
    db.row = { phrases: neutralPhrases(), dx_links: [] }
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '예시로 만들기')
    await fillExample(user)
    await user.click(screen.getByRole('button', { name: '예시로 설정 만들기' }))
    expect(await screen.findByText(DONE, {}, { timeout: 8000 })).toBeTruthy()
    expect(db.upserts).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(within(diff).getByRole('row', { name: 'Peripheral 시술 문구 {시술} sono 가이드하에 {시술} 시행함' })).toBeTruthy()
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().TPL.mainPeripheral).toBe('sono 가이드하에 {시술} 시행함')
    expect(savedPhrases().TPL.joinSameFrame).toBe(true)
    expect(JSON.stringify(db.upserts)).not.toContain('가짜차트글')
  })

  it('AC-16503.3: [되돌리기]는 만들기 전 초안으로 돌려 [저장]해도 바뀐 것이 없다', async () => {
    db.row = { phrases: neutralPhrases(), dx_links: [] }
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '예시로 만들기')
    await fillExample(user)
    await user.click(screen.getByRole('button', { name: '예시로 설정 만들기' }))
    await screen.findByText(DONE, {}, { timeout: 8000 })
    await user.click(screen.getByRole('button', { name: '되돌리기' }))
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText('바뀐 것이 없어요')).toBeTruthy()
    expect(db.upserts).toHaveLength(0)
  })
})

describe('AC-3007.5 저장 전 비교', () => {
  it('AC-3007.5: [저장]은 바로 쓰지 않고 바뀐 칸의 이름·전·후 표를 보이고, [이대로 저장]을 눌러야 저장한다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    const mark = await screen.findByLabelText('줄 앞 기호')
    await user.clear(mark)
    await user.type(mark, '★')
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(within(diff).getByText('바뀐 부분을 확인해 주세요')).toBeTruthy()
    const rows = within(within(diff).getByRole('table')).getAllByRole('row')
    expect(rows.map((r) => within(r).queryAllByRole('cell').map((c) => c.textContent))).toEqual([[], ['줄머리 기호', '◈', '★']])
    expect(db.upserts).toEqual([])
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().TPL.mark).toBe('★')
    expect(screen.queryByRole('region', { name: '바뀐 부분' })).toBeNull()
    expect(screen.getByText('저장했어요. 다음에 만드는 메모부터 바뀌어요.')).toBeTruthy()
  })

  it('AC-3007.5: [더 고치기]는 표를 닫고 저장하지 않는다. 표가 열린 뒤 더 고치면 표가 닫힌다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    const mark = await screen.findByLabelText('줄 앞 기호')
    await user.type(mark, '★')
    await user.click(screen.getByRole('button', { name: '저장' }))
    await user.click(await screen.findByRole('button', { name: '더 고치기' }))
    expect(screen.queryByRole('region', { name: '바뀐 부분' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByRole('region', { name: '바뀐 부분' })
    await user.type(mark, '★')
    expect(screen.queryByRole('region', { name: '바뀐 부분' })).toBeNull()
    expect(db.upserts).toEqual([])
  })

  it("AC-3007.5: 바뀐 칸이 없으면 '바뀐 것이 없어요'이고 쓰지 않는다", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText('바뀐 것이 없어요')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '바뀐 부분' })).toBeNull()
    expect(db.upserts).toEqual([])
  })

  it('AC-3007.5: 새 켜기 칸을 고치면 쉬운 이름표로 보인다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '표기 규칙')
    await user.click(screen.getByRole('checkbox', { name: 'IA·건초내주사 줄에 좌우 넣기' }))
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(within(diff).getByRole('row', { name: 'IA·건초내주사 줄에 좌우 넣기 끔 켬' })).toBeTruthy()
  })
})

describe('AC-018.7 병원 문구', () => {
  it('AC-018.7: 고치고 저장하면 값의 모양 그대로 저장한다(상병 연결표는 그대로)', async () => {
    const user = userEvent.setup()
    db.row = { phrases: ourClinicPhrases(), dx_links: [['LA358', 'M751', '가상 상병', 0, 's']] }
    render(<HospitalPhrases />)
    const mark = await screen.findByLabelText('줄 앞 기호')
    await user.clear(mark)
    await user.type(mark, '★')
    await saveAndConfirm(user)
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    const saved = db.upserts[0] as { phrases: { TPL: { mark: string }; CODEMAP: unknown; procedureDrugs: unknown }; dx_links: unknown }
    expect(saved.phrases.TPL.mark).toBe('★')
    expect(saved.phrases.CODEMAP).toEqual(ourClinicPhrases().CODEMAP)
    expect(saved.phrases.procedureDrugs).toEqual(ourClinicPhrases().procedureDrugs)
    expect(saved.dx_links).toEqual([['LA358', 'M751', '가상 상병', 0, 's']])
  })

  it('AC-018.7: [저장] 전에 validatePhrases로 검사해 틀린 칸을 보이고 저장하지 않는다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '사유 문장')
    const interval = screen.getByLabelText('주사 간격 일수')
    await user.clear(interval)
    await user.type(interval, '0')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(db.upserts).toEqual([])
    expect(screen.queryByRole('region', { name: '바뀐 부분' })).toBeNull()
    expect((await screen.findByLabelText('주사 간격 일수')).getAttribute('aria-invalid')).toBe('true')
  })

  it('AC-3007.1: 틀린 칸이 다른 묶음에 있으면 그 묶음을 열어 보인다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '시술별 문구와 약')
    const ia = screen.getByLabelText('일반 IA')
    await user.type(ia, '{{없는말}')
    await openTab(user, '기본')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.getByRole('tab', { name: '시술별 문구와 약' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByLabelText('일반 IA').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('틀린 칸이 1개 있어요. 칸 아래 글을 보고 고쳐 주세요.')).toBeTruthy()
  })

  it('AC-018.7: 저장 실패면 값을 그대로 두고 오류와 [다시 저장]이다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    const mark = (await screen.findByLabelText('줄 앞 기호')) as HTMLInputElement
    await user.clear(mark)
    await user.type(mark, '★')
    db.failWrite = true
    await saveAndConfirm(user)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(mark.value).toBe('★')
    db.failWrite = false
    await saveAndConfirm(user, '다시 저장')
    await waitFor(() => expect(db.upserts).toHaveLength(1))
  })

  describe('그사이 다른 PC가 고쳤을 때', () => {
    /** 다른 PC가 저장한 값: 문구 칸 하나, 코드 사전, 다른 시술의 약, 줄 순서 */
    const otherPc = () => {
      const phrases = ourClinicPhrases()
      phrases.TPL.drugUnit = '다른 PC 단위'
      phrases.CODEMAP = { ...phrases.CODEMAP, LZ999: { n: '다른 PC 시술', k: 'proc', rg: null } }
      phrases.procedureDrugs = { ...phrases.procedureDrugs, LA251: { ...phrases.procedureDrugs.LA251, 리도카인: { use: 'include', place: 'ownLine' } } }
      phrases.memoRules = { order: { LA358: 2 } }
      return phrases
    }

    it('AC-018.7: 저장은 고친 칸만 그때 읽은 값에 얹어 그사이 다른 PC가 고친 문구 칸이 남고, 그 값을 새로 보여 준다', async () => {
      const user = userEvent.setup()
      render(<HospitalPhrases />)
      const mark = await screen.findByLabelText('줄 앞 기호')
      db.row = { phrases: otherPc(), dx_links: [['LA358', 'M751', '가상 상병', 0, 's']] }
      await user.clear(mark)
      await user.type(mark, '★')
      await saveAndConfirm(user)
      await waitFor(() => expect(db.upserts).toHaveLength(1))
      const saved = savedPhrases()
      expect(saved.TPL.mark).toBe('★')
      expect(saved.TPL.drugUnit).toBe('다른 PC 단위')
      expect(saved.CODEMAP.LZ999).toEqual({ n: '다른 PC 시술', k: 'proc', rg: null })
      expect(saved.procedureDrugs).toEqual(otherPc().procedureDrugs)
      expect((db.upserts[0] as { dx_links: unknown }).dx_links).toEqual([['LA358', 'M751', '가상 상병', 0, 's']])
      await waitFor(() => expect((screen.getByLabelText('약 양 단위') as HTMLInputElement).value).toBe('다른 PC 단위'))
      expect((screen.getByLabelText('줄 앞 기호') as HTMLInputElement).value).toBe('★')
    })

    it('AC-018.7: 시술별 약은 고친 시술만 얹는다: 다른 시술은 다른 PC 값이 남는다', async () => {
      const user = userEvent.setup()
      render(<HospitalPhrases />)
      await screen.findByLabelText('줄 앞 기호')
      db.row = { phrases: otherPc(), dx_links: [] }
      await openTab(user, '시술별 문구와 약')
      await user.selectOptions(screen.getByLabelText('고칠 시술'), 'LA247')
      await user.click(screen.getByRole('radio', { name: '덱사 넣기' }))
      await saveAndConfirm(user)
      await waitFor(() => expect(db.upserts).toHaveLength(1))
      const saved = savedPhrases()
      expect(saved.procedureDrugs.LA247.덱사.use).toBe('include')
      expect(saved.procedureDrugs.LA251.리도카인).toEqual({ use: 'include', place: 'ownLine' })
    })

    it('AC-3007.6: 메모 규칙은 고친 칸만 얹는다: 다른 PC가 정한 줄 순서와 코드가 남는다', async () => {
      const user = userEvent.setup()
      render(<HospitalPhrases />)
      await screen.findByLabelText('줄 앞 기호')
      db.row = { phrases: otherPc(), dx_links: [] }
      await openTab(user, '표기 규칙')
      await user.click(screen.getByRole('checkbox', { name: 'IA·건초내주사 줄에 좌우 넣기' }))
      await openTab(user, '시술별 문구와 약')
      await user.click(screen.getByRole('checkbox', { name: "시술이 2개 이상인 날, '넣기'인 시술이 하나뿐이면 그 시술 줄에 자동으로 넣기" }))
      await saveAndConfirm(user)
      await waitFor(() => expect(db.upserts).toHaveLength(1))
      const saved = savedPhrases()
      expect(saved.memoRules).toEqual({ order: { LA358: 2 }, iaSide: true, singleOwnerDrug: false })
      expect(saved.CODEMAP.LZ999).toEqual({ n: '다른 PC 시술', k: 'proc', rg: null })
      expect(saved.TPL.drugUnit).toBe('다른 PC 단위')
    })

    it('AC-018.7: 고치지 않은 칸은 저장해도 다른 PC 값을 덮지 않고, 두 번째 저장도 그 값 위에 얹는다', async () => {
      const user = userEvent.setup()
      render(<HospitalPhrases />)
      const mark = await screen.findByLabelText('줄 앞 기호')
      await user.clear(mark)
      await user.type(mark, '★')
      await saveAndConfirm(user)
      await waitFor(() => expect(db.upserts).toHaveLength(1))
      db.row = { phrases: { ...otherPc(), TPL: { ...otherPc().TPL, mark: '다른 PC 기호' } }, dx_links: [] }
      db.upserts = []
      const unit = screen.getByLabelText('약 양 단위')
      await user.clear(unit)
      await user.type(unit, '내 단위')
      await saveAndConfirm(user)
      await waitFor(() => expect(db.upserts).toHaveLength(1))
      const saved = savedPhrases()
      expect(saved.TPL.drugUnit).toBe('내 단위')
      expect(saved.TPL.mark).toBe('다른 PC 기호') // 지난 저장의 내 값이 이번에 되살아나지 않는다
    })

    it('AC-018.18·AC-6607.1: 그사이 병원 설정 줄이 없어졌으면 쓰지 않고 잠금 칸(두 단추)으로 돌아간다', async () => {
      const user = userEvent.setup()
      render(<HospitalPhrases />)
      const mark = await screen.findByLabelText('줄 앞 기호')
      db.row = null
      await user.clear(mark)
      await user.type(mark, '★')
      await saveAndConfirm(user)
      expect((await screen.findByRole('status', { name: '처음 질문' })).textContent).toBe(BLOCKED_TEXT)
      expect(screen.getByRole('button', { name: '기본 문구로 바로 시작' })).toBeTruthy()
      expect(db.upserts).toEqual([])
    })

    it('AC-6612.1: 줄임말을 고치지 않았으면 다른 PC가 적은 줄임말이 남고, 고쳤으면 내 표가 들어간다', async () => {
      const user = userEvent.setup()
      render(<HospitalPhrases />)
      const mark = await screen.findByLabelText('줄 앞 기호')
      db.row = { phrases: { ...ourClinicPhrases(), chartWords: [{ term: '묵', target: 'MBB' }] }, dx_links: [] }
      await user.type(mark, '★')
      await saveAndConfirm(user)
      await waitFor(() => expect(db.upserts).toHaveLength(1))
      expect(savedPhrases().chartWords).toEqual([{ term: '묵', target: 'MBB' }])
      db.upserts = []
      await openTab(user, '차트 줄임말')
      await waitFor(() => expect((screen.getByLabelText('1번 줄 차트에 이렇게 적으면') as HTMLInputElement).value).toBe('묵'))
      await user.click(screen.getByRole('button', { name: '+ 줄 더하기' }))
      await user.type(screen.getByLabelText('2번 줄 차트에 이렇게 적으면'), '무주')
      await user.type(screen.getByLabelText('2번 줄 이렇게 읽어요'), 'IA')
      await saveAndConfirm(user)
      await waitFor(() => expect(db.upserts).toHaveLength(1))
      expect(savedPhrases().chartWords).toEqual([
        { term: '묵', target: 'MBB' },
        { term: '무주', target: 'IA' },
      ])
    })
  })

  it('AC-018.7: 메모 시험 묶음은 가짜 진료 한 건으로 문장을 보여 준다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '메모 시험')
    await user.click(screen.getByRole('button', { name: '메모 만들기' }))
    const preview = await screen.findByRole('region', { name: '시험한 메모' })
    expect(preview.textContent).toContain('MBB')
  })
})

describe('AC-3004 처방코드 묶음', () => {
  it('AC-3004.5: 통계를 못 읽으면 사전 코드와 안내·[다시 읽기]이고, 다시 읽으면 처방된 코드가 나온다', async () => {
    const user = userEvent.setup()
    stats.fail = true
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '처방코드')
    expect(await screen.findByText('통계를 읽지 못했어요')).toBeTruthy()
    expect(screen.queryByLabelText('AA254 구분')).toBeNull()
    stats.fail = false
    stats.rows = [statsDay(addDays(todayInKorea(), -1), [['AA254', '재진진찰료', '진찰']])]
    await user.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(await screen.findByLabelText('AA254 구분')).toBeTruthy()
    expect(screen.queryByText('통계를 읽지 못했어요')).toBeNull()
    expect(stats.calls).toBe(2)
  })

  it('AC-3004.3: 묶음 단추에 정하지 않은 새 코드 수가 보이고, 코드를 고쳐 저장하면 CODEMAP[코드]와 memoRules.order에 들어간다', async () => {
    const user = userEvent.setup()
    stats.rows = [statsDay(addDays(todayInKorea(), -1), [['AA254', '재진진찰료', '진찰'], ['KK090', '관절강내주사', '처치']])]
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await user.click(await screen.findByRole('tab', { name: '처방코드 새 코드 1개' }))
    await user.selectOptions(screen.getByLabelText('AA254 구분'), 'proc')
    expect(screen.getByRole('tab', { name: '처방코드' })).toBeTruthy()
    await user.type(screen.getByLabelText('KK090 줄 순서'), '1')
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(within(diff).getByRole('row', { name: 'AA254 · 구분 (없음) 시술' })).toBeTruthy()
    expect(within(diff).getByRole('row', { name: 'KK090 · 줄 순서 (없음) 1' })).toBeTruthy()
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().CODEMAP.AA254).toEqual({ n: '재진진찰료', k: 'proc', rg: null })
    expect(savedPhrases().memoRules).toEqual({ order: { KK090: 1 } })
  })
})

describe('AC-3007.4 메모 시험 묶음', () => {
  it('AC-3007.4: 차트 글·처방을 바꿔 메모를 만들고, 그 글은 묶음을 옮겨도 남지만 저장하지 않는다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '메모 시험')
    const chart = screen.getByLabelText(/차트 글/)
    await user.clear(chart)
    await user.type(chart, 'Rt knee IA triam')
    await user.clear(screen.getByLabelText(/처방/))
    await user.type(screen.getByLabelText(/처방/), 'KK090 1')
    await user.click(screen.getByRole('button', { name: '메모 만들기' }))
    expect((await screen.findByRole('region', { name: '시험한 메모' })).textContent).toContain('IA injection of')
    await openTab(user, '기본')
    await openTab(user, '메모 시험')
    expect((screen.getByLabelText(/차트 글/) as HTMLTextAreaElement).value).toBe('Rt knee IA triam')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText('바뀐 것이 없어요')).toBeTruthy()
    expect(db.upserts).toEqual([])
  })
})

describe('AC-6608.5 약 역할', () => {
  it('AC-6608.5: 처방코드 묶음에서 약 역할을 고르면 바뀐 부분 표에 "코드 · 역할" 줄이 보이고 CODEMAP 줄 깃발로 저장된다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '처방코드')
    const role = (await screen.findByLabelText('A15 역할')) as HTMLSelectElement
    expect(role.value).toBe('auto')
    await user.selectOptions(role, 'steroid')
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(within(diff).getByRole('row', { name: 'A15 · 역할 자동 스테로이드' })).toBeTruthy()
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().CODEMAP.A15).toEqual({ ...ourClinicPhrases().CODEMAP.A15, steroid: true })
  })
})

describe('AC-6612.1 차트 줄임말 묶음', () => {
  it("AC-6612.1·AC-6613.3: 줄을 더해 저장하면 바뀐 부분 표에 '차트 줄임말' 줄이 보이고 chartWords로 저장된다", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '차트 줄임말')
    await user.click(screen.getByRole('button', { name: '+ 줄 더하기' }))
    await user.type(screen.getByLabelText('1번 줄 차트에 이렇게 적으면'), '무주')
    await user.type(screen.getByLabelText('1번 줄 이렇게 읽어요'), 'IA')
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(within(diff).getByRole('row', { name: '차트 줄임말 (없음) 무주 = IA' })).toBeTruthy()
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().chartWords).toEqual([{ term: '무주', target: 'IA' }])
  })

  it('AC-6612.1·AC-6613.3: 같은 적으면 칸이 두 번이면 저장하지 않고 차트 줄임말 묶음을 열어 그 칸 아래에 까닭을 보인다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '차트 줄임말')
    for (const [n, term, target] of [
      ['1', 'ab', 'X'],
      ['2', 'AB', 'Y'],
    ]) {
      await user.click(screen.getByRole('button', { name: '+ 줄 더하기' }))
      await user.type(screen.getByLabelText(`${n}번 줄 차트에 이렇게 적으면`), term)
      await user.type(screen.getByLabelText(`${n}번 줄 이렇게 읽어요`), target)
    }
    await openTab(user, '기본')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.getByRole('tab', { name: '차트 줄임말' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByLabelText('2번 줄 차트에 이렇게 적으면').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('같은 줄임말이 이미 있습니다: AB')).toBeTruthy()
    expect(db.upserts).toEqual([])
  })
})

describe('AC-6613 숨은 칸', () => {
  it('AC-6613.1·AC-6613.3: 사유 문장의 주사 간격을 볼 처방코드를 고치면 바뀐 부분 표를 거쳐 저장된다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '사유 문장')
    const codes = screen.getByLabelText('주사 간격을 볼 처방코드')
    await user.clear(codes)
    await user.type(codes, 'LA358')
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(within(diff).getByRole('row', { name: '주사 간격을 볼 처방코드 LA358, KK090 LA358' })).toBeTruthy()
    expect(db.upserts).toEqual([])
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().TPL.intervalCodes).toBe('LA358')
  })

  it.each([
    ['사유 문장', '주사 간격을 볼 처방코드'],
    ['사유 문장', '2부위로 보는 처방'],
    ['시술별 문구와 약', 'Central 시술 처방코드'],
  ])('AC-6613.3: %s 묶음의 %s 칸이 틀리면 저장하지 않고 그 묶음을 열어 칸 아래에 까닭을 보인다', async (tab, label) => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, tab)
    await user.type(screen.getByLabelText(label), ' @@')
    await openTab(user, '기본')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.getByRole('tab', { name: tab }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByLabelText(label).getAttribute('aria-invalid')).toBe('true')
    // 까닭 글(칸 아래 p)에 틀린 코드가 보인다. 여러 줄 칸은 글 칸 자체도 그 글자를 담는다
    expect(screen.getAllByText(/@@/).filter((element) => element.tagName === 'P')).toHaveLength(1)
    expect(db.upserts).toEqual([])
  })
})

describe('AC-6607 잠금 풀기', () => {
  it.each([
    ['줄 없음', null],
    ['빈 {}', { phrases: {}, dx_links: [] }],
  ])('AC-018.18·AC-6607.1: %s면 파란 안내 글과 [처음 질문 하기]·[기본 문구로 바로 시작]뿐이고 저장 단추가 없고 쓰지 않는다', async (_, row) => {
    db.row = row
    render(<HospitalPhrases />)
    const info = await screen.findByRole('status', { name: '처음 질문' })
    expect(info.textContent).toBe(BLOCKED_TEXT)
    expect(info.getAttribute('class')).toContain('bg-accent-soft')
    expect(info.textContent).not.toContain('오류 번호')
    expect(screen.getByRole('link', { name: '처음 질문 하기' }).getAttribute('href')).toBe('/settings/first-run')
    // 단추 모양 링크라 밑줄이 없다(다른 단추 모양 링크와 같다)
    expect(screen.getByRole('link', { name: '처음 질문 하기' }).className).toContain('no-underline')
    expect(screen.getByRole('button', { name: '기본 문구로 바로 시작' })).toBeTruthy()
    expect(screen.queryByText('처음 질문을 먼저 해 주세요')).toBeNull()
    expect(screen.queryByRole('link', { name: '처음 질문 다시 하기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect([db.upserts, db.inserts, db.updates]).toEqual([[], [], []])
  })

  it('AC-6607.1: 준비된 화면 위에 [처음 질문 다시 하기] 링크가 있다', async () => {
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    expect(screen.getByRole('link', { name: '처음 질문 다시 하기' }).getAttribute('href')).toBe('/settings/first-run')
    expect(screen.queryByRole('button', { name: '기본 문구로 바로 시작' })).toBeNull()
  })

  it('AC-6607.2: 줄이 없으면 [기본 문구로 바로 시작]이 중립 기본 문구로 줄을 넣고 병원 문구 기본 탭이 열린다', async () => {
    const user = userEvent.setup()
    db.row = null
    render(<HospitalPhrases />)
    await user.click(await screen.findByRole('button', { name: '기본 문구로 바로 시작' }))
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    expect(db.inserts).toEqual([{ phrases: neutralPhrases() }])
    expect([db.upserts, db.updates]).toEqual([[], []])
    expect(screen.getByRole('tab', { name: '기본' }).getAttribute('aria-selected')).toBe('true')
    expect((screen.getByLabelText('줄 앞 기호') as HTMLInputElement).value).toBe(neutralPhrases().TPL.mark)
    expect(screen.queryByRole('status', { name: '처음 질문' })).toBeNull()
  })

  it('AC-6607.2: 문구가 틀린 줄이 있으면 문구만 바꾸고 상병 연결표는 그대로다', async () => {
    const user = userEvent.setup()
    db.row = { phrases: {}, dx_links: [['LA358', 'M751', '가상 상병', 0, 's']] }
    render(<HospitalPhrases />)
    await user.click(await screen.findByRole('button', { name: '기본 문구로 바로 시작' }))
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    expect(db.updates).toEqual([{ value: { phrases: neutralPhrases() }, column: 'hospital_id', id: 'h1' }])
    expect([db.upserts, db.inserts]).toEqual([[], []])
    expect(db.row?.dx_links).toEqual([['LA358', 'M751', '가상 상병', 0, 's']])
  })

  it('AC-6607.2: 다른 창이 먼저 줄을 만들었으면 다시 읽어 그 줄을 쓴다', async () => {
    const user = userEvent.setup()
    db.row = null
    const other = ourClinicPhrases()
    other.TPL.mark = '다른 창'
    db.raceRow = { phrases: other, dx_links: [] }
    render(<HospitalPhrases />)
    await user.click(await screen.findByRole('button', { name: '기본 문구로 바로 시작' }))
    await waitFor(() => expect((screen.getByLabelText('줄 앞 기호') as HTMLInputElement).value).toBe('다른 창'))
    expect([db.upserts, db.inserts, db.updates]).toEqual([[], [], []])
  })

  it('AC-6607.2: 시작하지 못하면 잠금 칸에 오류가 보이고 두 단추가 그대로다', async () => {
    const user = userEvent.setup()
    db.row = null
    db.failWrite = true
    render(<HospitalPhrases />)
    await user.click(await screen.findByRole('button', { name: '기본 문구로 바로 시작' }))
    expect(within(await screen.findByRole('alert')).getByText(/오류 번호 E-SETTINGS-FAILED/)).toBeTruthy()
    expect(screen.getByRole('status', { name: '처음 질문' }).textContent).toBe(BLOCKED_TEXT)
    expect(screen.getByRole('link', { name: '처음 질문 하기' })).toBeTruthy()
    expect(screen.queryByRole('tablist')).toBeNull()
    db.failWrite = false
    await user.click(screen.getByRole('button', { name: '기본 문구로 바로 시작' }))
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-018.18·AC-6607.1: 읽지 못하면 잠금 칸이 아니라 오류와 [다시 불러오기]다', async () => {
    db.failRead = true
    render(<HospitalPhrases />)
    expect(within(await screen.findByRole('alert')).getByText(/오류 번호 E-SETTINGS-FAILED/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '기본 문구로 바로 시작' })).toBeNull()
  })
})

// ── claim-learn: 학습 탭(AC-9304)·주소로 탭과 칸 열기(AC-9306.2). 학습 값은 지어낸 값이다 ─────────────
const RULE: LearnRule = {
  id: 'l0000abcd',
  name: 'LA358 · 허리',
  kind: 'replace',
  from: '{좌우} {레벨} MBB 시행 (C-arm guide 하에)',
  to: '{좌우} {레벨} 내측지 신경차단술(MBB) 시행',
  after: '',
  when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] },
  on: true,
  left: 2,
  // 90일 쉼(claim-memo-tune AC-9406.4)을 셈하므로 만든 날은 오늘에 맞춘다(시험을 돌리는 날과 상관없이 쉬지 않는다)
  made: addDays(todayInKorea(), -1),
}
const ADDED: LearnRule = { ...RULE, id: 'l0000abce', kind: 'add', from: '', to: '시술 후 30분 관찰함', after: '{좌우} {레벨} MBB 시행 (C-arm guide 하에)', left: 0 }
/** 그사이 다른 PC가 더한 학습 */
const FROM_OTHER: LearnRule = { ...RULE, id: 'l0000abcf', name: 'KK090 · 무릎', to: '{좌우} knee IA 시행', when: { ...RULE.when, codes: ['KK090'], regions: ['knee'] }, made: '2026-11-29' }
const withLearned = (learned: LearnRule[]) => ({ ...ourClinicPhrases(), learned })

describe('AC-9304 학습 탭', () => {
  it("AC-9304.1·AC-9304.2: 학습 탭에서 끄고 [저장]하면 바뀐 부분 표에 '학습: {이름}' 줄이 보이고, 그사이 다른 PC가 센 남은 확인과 더한 학습은 남는다", async () => {
    const user = userEvent.setup()
    db.row = { phrases: withLearned([RULE, ADDED]), dx_links: [] }
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    expect(screen.getAllByText('LA358 · 허리')).toHaveLength(2)
    await user.click(screen.getByRole('switch', { name: '학습 1 켜기' }))
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    const rows = within(within(diff).getByRole('table')).getAllByRole('row')
    expect(rows.map((r) => within(r).queryAllByRole('cell').map((c) => c.textContent))).toEqual([
      [],
      ['학습: LA358 · 허리', '줄 바꿈 · 처방 LA358 · 부위 허리 · {좌우} {레벨} 내측지 신경차단술(MBB) 시행 · 켜짐', '줄 바꿈 · 처방 LA358 · 부위 허리 · {좌우} {레벨} 내측지 신경차단술(MBB) 시행 · 꺼짐'],
    ])
    db.row = { phrases: withLearned([{ ...RULE, left: 1 }, ADDED, FROM_OTHER]), dx_links: [] }
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().learned).toEqual([{ ...RULE, on: false, left: 1 }, ADDED, FROM_OTHER])
    await waitFor(() => expect(screen.getAllByText('KK090 · 무릎')).toHaveLength(1))
  })

  it('AC-9304.2: [지우기]로 지운 학습은 저장하면 빠지고, 고치지 않은 학습은 다른 PC 값 그대로다', async () => {
    const user = userEvent.setup()
    db.row = { phrases: withLearned([RULE, ADDED]), dx_links: [] }
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    await user.click(screen.getByRole('button', { name: '학습 2 지우기' }))
    await user.click(screen.getByRole('button', { name: '지우기' }))
    db.row = { phrases: withLearned([{ ...RULE, to: '다른 PC 문장' }, ADDED]), dx_links: [] }
    await saveAndConfirm(user)
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().learned).toEqual([{ ...RULE, to: '다른 PC 문장' }])
  })

  it('AC-9304.2: 학습 칸이 틀리면 저장하지 않고 학습 탭을 열어 그 학습 줄에 까닭을 보인다', async () => {
    const user = userEvent.setup()
    db.row = { phrases: withLearned([RULE]), dx_links: [] }
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    await user.click(screen.getByRole('button', { name: '학습 1 고치기' }))
    await user.click(screen.getByRole('checkbox', { name: '처방 코드' }))
    await user.click(screen.getByRole('checkbox', { name: '부위' }))
    expect(screen.getByText('조건을 하나 이상 골라 주세요.')).toBeTruthy()
    await openTab(user, '기본')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.getByRole('tab', { name: '학습' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText('학습 조건을 하나 이상 골라 주세요.')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '바뀐 부분' })).toBeNull()
    expect(db.upserts).toEqual([])
  })

  /** E-LEARN-PERSONAL 오류 카드(글은 notes '화면 글' 그대로) */
  const personalCard = () => screen.queryAllByRole('alert').find((card) => within(card).queryByText('오류 번호 E-LEARN-PERSONAL')) ?? null

  it('AC-9301.5·AC-9304.2: 학습 이름에 전화번호 같은 글을 넣고 [저장]하면 바뀐 부분 표로 가지 않고 학습 탭의 그 줄을 강조하며 E-LEARN-PERSONAL 오류 카드다. 지우면 저장된다', async () => {
    const user = userEvent.setup()
    db.row = { phrases: withLearned([RULE, ADDED]), dx_links: [] }
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    await user.click(screen.getByRole('button', { name: '학습 2 고치기' }))
    await user.type(screen.getByRole('textbox', { name: '이름' }), ' 010-1234-5678')
    await openTab(user, '기본')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.getByRole('tab', { name: '학습' }).getAttribute('aria-selected')).toBe('true')
    const card = personalCard()
    expect(card).toBeTruthy()
    expect(within(card!).getByText('학습 문장이나 차트 말에 전화번호·주민번호·메일 같은 글이 있어요')).toBeTruthy()
    expect(within(card!).getByText('그 글을 지우고 다시 저장해 주세요.')).toBeTruthy()
    const row = within(screen.getByRole('table', { name: '학습 목록' })).getAllByRole('row')[2]
    await waitFor(() => expect(row.classList.contains('bg-accent-soft')).toBe(true))
    expect(screen.queryByRole('region', { name: '바뀐 부분' })).toBeNull()
    expect(db.upserts).toEqual([])

    await user.click(screen.getByRole('button', { name: '학습 2 고치기' }))
    const name = screen.getByRole('textbox', { name: '이름' })
    await user.clear(name)
    await user.type(name, '허리 관찰')
    expect(personalCard()).toBeNull()
    await saveAndConfirm(user)
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().learned).toEqual([RULE, { ...ADDED, name: '허리 관찰' }])
  })

  it.each([
    ['이름', { ...ADDED, name: 'LA358 · 홍 010-1234-5678' }],
    ['줄 틀(from)', { ...RULE, id: ADDED.id, from: '{좌우} {레벨} MBB 시행 a@b.co' }],
    ['새 문장(to)', { ...ADDED, to: '{좌우} {레벨} MBB 시행 900101-1234567' }],
    ['앞 줄 틀(after)', { ...ADDED, after: '연락 02-123-4567' }],
    ['차트에 쓴 말', { ...ADDED, when: { ...RULE.when, chartWords: ['C-arm', '010-9876-5432'] } }],
  ] as [string, LearnRule][])('AC-9301.5·AC-9304.2: 학습의 %s에 개인정보 모양이 있으면 [저장]해도 저장·비교 표로 가지 않고 학습 탭의 그 줄과 E-LEARN-PERSONAL 오류 카드다', async (_label, second) => {
    const user = userEvent.setup()
    db.row = { phrases: withLearned([RULE, second]), dx_links: [] }
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.getByRole('tab', { name: '학습' }).getAttribute('aria-selected')).toBe('true')
    expect(personalCard()).toBeTruthy()
    const row = within(screen.getByRole('table', { name: '학습 목록' })).getAllByRole('row')[2]
    await waitFor(() => expect(row.classList.contains('bg-accent-soft')).toBe(true))
    expect(screen.queryByRole('region', { name: '바뀐 부분' })).toBeNull()
    expect(screen.queryByText('바뀐 것이 없어요')).toBeNull()
    expect(db.upserts).toEqual([])
  })
})

describe('AC-9306.2 주소로 탭·칸 열기', () => {
  const scrolled = vi.fn()
  beforeEach(() => {
    scrolled.mockClear()
    Element.prototype.scrollIntoView = scrolled
  })
  const selected = (name: string) => screen.getByRole('tab', { name }).getAttribute('aria-selected') === 'true'

  it("AC-9306.2: 시술별 문구와 약 › '건초내주사' 칸이면 그 탭을 열고 그 칸으로 내려가 2초 강조한다", async () => {
    render(<HospitalPhrases open={{ tab: 'proc', field: 'ts' }} />)
    await waitFor(() => expect(selected('시술별 문구와 약')).toBe(true))
    const spot = screen.getByLabelText('건초내주사').parentElement!
    await waitFor(() => expect(spot.classList.contains('bg-accent-soft')).toBe(true))
    expect(scrolled.mock.contexts).toContain(spot)
    await waitFor(() => expect(spot.classList.contains('bg-accent-soft')).toBe(false), { timeout: 3000 })
  })

  it("AC-9306.2: 칸은 출처 표(FIELD_PLACE)의 칸 이름으로 찾는다 — 사유 문장 › '주사 간격 사유'", async () => {
    render(<HospitalPhrases open={{ tab: 'reason', field: 'itv' }} />)
    await waitFor(() => expect(selected('사유 문장')).toBe(true))
    const spot = screen.getByLabelText('주사 간격 사유').parentElement!
    await waitFor(() => expect(spot.classList.contains('bg-accent-soft')).toBe(true))
    expect(scrolled.mock.contexts).toContain(spot)
  })

  it('AC-9306.2: 학습 출처면 학습 탭의 그 학습 줄로 내려가 강조한다', async () => {
    db.row = { phrases: withLearned([RULE, ADDED]), dx_links: [] }
    render(<HospitalPhrases open={{ tab: 'learn', learn: 'l0000abce' }} />)
    await waitFor(() => expect(selected('학습')).toBe(true))
    const row = within(screen.getByRole('table', { name: '학습 목록' })).getAllByRole('row')[2]
    await waitFor(() => expect(row.classList.contains('bg-accent-soft')).toBe(true))
    expect(scrolled.mock.contexts).toContain(row)
  })

  it('AC-9306.2: 칸 없이 탭만이면 그 탭을 열고 묶음으로 내려간다(칸 강조 없음)', async () => {
    render(<HospitalPhrases open={{ tab: 'codes' }} />)
    await waitFor(() => expect(selected('처방코드')).toBe(true))
    await waitFor(() => expect(scrolled.mock.contexts).toContain(screen.getByRole('tabpanel')))
    expect(document.querySelector('.bg-accent-soft.outline-accent')).toBeNull()
  })

  it('AC-9306.2: 주소가 없으면 기본 묶음 그대로이고 내려가지 않는다', async () => {
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    expect(selected('기본')).toBe(true)
    expect(scrolled).not.toHaveBeenCalled()
  })
})

// ── claim-memo-tune TASK-6: 학습 탭 다시 켜기·후보 묶음·레벨 글자 붙여 쓰기 칸 저장(design.md 7-2절, 시안 ?s=learn·rules). 값은 지어낸 값이다 ─────────────
describe('claim-memo-tune 학습 탭 저장', () => {
  const TODAY = todayInKorea()
  const LINE = (codes: string[], regions: string[]) => ({ codes, regions, chartWords: [], withCodes: [], doctors: [], line: true as const })
  /** 두 번 잇달아 고쳐져 꺼진 학습 */
  const OFF: LearnRule = { ...RULE, id: 'l0000aaa2', name: 'KK062 · 손목', to: '{좌우} {부위} 건초내주사 시행 (US guide)', when: LINE(['KK062'], ['wrist']), on: false, off: 'edited', left: 0, made: addDays(TODAY, -40), used: addDays(TODAY, -9) }
  /** 켜져 있고 잇달아 고침 1인 학습 */
  const ON: LearnRule = { ...RULE, id: 'l0000aaa1', when: LINE(['LA358'], ['lumbar']), left: 2, made: addDays(TODAY, -17), used: addDays(TODAY, -2), miss: 1 }
  /** 마지막 쓴 날이 100일 전이라 쉬는 학습(저장된 켜짐은 참) */
  const RESTING: LearnRule = { ...RULE, id: 'l0000aaa3', name: 'LA247 · 어깨', kind: 'add', from: '', to: '시술 후 20분 관찰함', after: '{좌우} shoulder SSNB', when: LINE(['LA247'], ['shoulder']), left: 0, made: addDays(TODAY, -120), used: addDays(TODAY, -100) }
  const WAIT_A: LearnWait = { id: 'w0000aaa1', name: 'KK090 · 어깨', kind: 'replace', from: 'IA inject of joint- {좌우} {부위}', to: 'IA inject of joint - {좌우} {부위} (US guide)', after: '', when: LINE(['KK090'], ['shoulder']), made: addDays(TODAY, -3) }
  const WAIT_B: LearnWait = { id: 'w0000aaa2', name: 'LA358 · 목', kind: 'add', from: '', to: '시술 후 30분 관찰함', after: 'MBB {레벨} {좌우}', when: LINE(['LA358'], ['cervical']), made: addDays(TODAY, -5) }
  /** 그사이 다른 PC가 더한 후보 */
  const WAIT_OTHER: LearnWait = { ...WAIT_A, id: 'w0000aaa3', name: 'KK062 · 손', when: LINE(['KK062'], ['hand']), made: TODAY }
  const phrasesWith = (learned: LearnRule[], learnWait?: LearnWait[]) => ({ ...withLearned(learned), ...(learnWait ? { learnWait } : {}) })
  const diffCells = (diff: HTMLElement) => within(within(diff).getByRole('table')).getAllByRole('row').map((r) => within(r).queryAllByRole('cell').map((c) => c.textContent))
  const savedLearned = () => savedPhrases().learned ?? []

  it('AC-9406.5: 꺼진 학습을 [꺼짐]으로 켜고 [저장]하면 꺼짐 → 켜짐 줄이 보이고, 꺼진 까닭·잇달아 고침을 지우고 마지막 쓴 날이 오늘로 저장된다(남은 확인은 그때 서버 값)', async () => {
    const user = userEvent.setup()
    db.row = { phrases: phrasesWith([OFF, ON]), dx_links: [] }
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    expect(screen.getByText('두 번 잇달아 고쳐져 꺼졌어요')).toBeTruthy()
    await user.click(screen.getByRole('switch', { name: '학습 1 켜기' }))
    expect(screen.queryByText('두 번 잇달아 고쳐져 꺼졌어요')).toBeNull()
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(diffCells(diff)).toEqual([
      [],
      ['학습: KK062 · 손목', '줄 바꿈 · 처방 KK062 · 부위 손목 · {좌우} {부위} 건초내주사 시행 (US guide) · 꺼짐', '줄 바꿈 · 처방 KK062 · 부위 손목 · {좌우} {부위} 건초내주사 시행 (US guide) · 켜짐'],
    ])
    db.row = { phrases: phrasesWith([{ ...OFF, left: 1 }, ON]), dx_links: [] }
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    const [saved, kept] = savedLearned()
    const expected: LearnRule = { ...OFF, on: true, used: TODAY, left: 1 }
    delete expected.off
    expect(saved).toEqual(expected)
    expect(Object.hasOwn(saved, 'off')).toBe(false)
    expect(Object.hasOwn(saved, 'miss')).toBe(false)
    expect(kept).toEqual(ON)
  })

  it('AC-9406.4·AC-9406.5: 90일 쉰 학습은 꺼짐과 90일 까닭이 보이고, [꺼짐]으로 켜고 [저장]하면 바뀐 것으로 보여 마지막 쓴 날 오늘로 저장된다', async () => {
    const user = userEvent.setup()
    db.row = { phrases: phrasesWith([RESTING]), dx_links: [] }
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    const toggle = screen.getByRole('switch', { name: '학습 1 켜기' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('90일 동안 쓰이지 않아 꺼졌어요')).toBeTruthy()
    await user.click(toggle)
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(diffCells(diff)[1]).toEqual(['학습: LA247 · 어깨', '줄 더함 · 처방 LA247 · 부위 어깨 · 시술 후 20분 관찰함 · 꺼짐', '줄 더함 · 처방 LA247 · 부위 어깨 · 시술 후 20분 관찰함 · 켜짐'])
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedLearned()).toEqual([{ ...RESTING, used: TODAY }])
  })

  it('design 7-2: 켜진 학습을 끄거나 고쳐 저장해도 남은 확인·마지막 쓴 날·잇달아 고침은 그때 서버 값(청구 화면이 셈)이다', async () => {
    const user = userEvent.setup()
    db.row = { phrases: phrasesWith([ON]), dx_links: [] }
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    await user.click(screen.getByRole('switch', { name: '학습 1 켜기' }))
    const server: LearnRule = { ...ON, left: 1, used: TODAY }
    delete server.miss
    db.row = { phrases: phrasesWith([server]), dx_links: [] }
    await saveAndConfirm(user)
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    const [saved] = savedLearned()
    expect(saved).toEqual({ ...server, on: false })
    expect(Object.hasOwn(saved, 'miss')).toBe(false)
  })

  it("AC-9403.8: 후보 [지우기] 뒤 [저장]하면 '후보: {이름}' 줄이 보이고 그 후보만 지워진다(그사이 다른 PC가 더한 후보는 남는다)", async () => {
    const user = userEvent.setup()
    db.row = { phrases: phrasesWith([ON], [WAIT_A, WAIT_B]), dx_links: [] }
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    expect(screen.getByRole('heading', { name: '한 번 더 보면 학습할 고침 (2)' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '후보 2 지우기' }))
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(diffCells(diff)).toEqual([[], ['후보: LA358 · 목', '줄 더함 · 처방 LA358 · 부위 목 · 시술 후 30분 관찰함', '(없음)']])
    db.row = { phrases: phrasesWith([ON], [WAIT_A, WAIT_B, WAIT_OTHER]), dx_links: [] }
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().learnWait).toEqual([WAIT_A, WAIT_OTHER])
    expect(savedLearned()).toEqual([ON])
    await waitFor(() => expect(screen.getByRole('heading', { name: '한 번 더 보면 학습할 고침 (2)' })).toBeTruthy())
    expect(screen.getByText('KK062 · 손')).toBeTruthy()
  })

  it('AC-9403.8: 후보를 고치지 않고 다른 칸만 저장하면 그사이 다른 PC가 더하거나 지운 후보가 그대로 남는다', async () => {
    const user = userEvent.setup()
    db.row = { phrases: phrasesWith([ON], [WAIT_A, WAIT_B]), dx_links: [] }
    render(<HospitalPhrases />)
    const mark = await screen.findByLabelText('줄 앞 기호')
    db.row = { phrases: phrasesWith([ON], [WAIT_B, WAIT_OTHER]), dx_links: [] }
    await user.clear(mark)
    await user.type(mark, '★')
    await saveAndConfirm(user)
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().learnWait).toEqual([WAIT_B, WAIT_OTHER])
  })

  it("AC-9402.5: 표기 규칙에서 '레벨 글자를 숫자에 붙여 쓰기'를 켜고 [저장]하면 바뀐 부분 표에 '레벨 글자 붙여 쓰기 끔 켬' 줄이 보이고 TPL.levelTight로 저장된다", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '표기 규칙')
    await user.click(screen.getByRole('checkbox', { name: '레벨 글자를 숫자에 붙여 쓰기 (L 4,5 → L4,5)' }))
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(within(diff).getByRole('row', { name: '레벨 글자 붙여 쓰기 끔 켬' })).toBeTruthy()
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().TPL.levelTight).toBe(true)
  })

  it("AC-9402.5: 켰다가 다시 끄면(칸 없음 = 끔) '바뀐 것이 없어요'이고 쓰지 않는다", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '표기 규칙')
    const box = screen.getByRole('checkbox', { name: '레벨 글자를 숫자에 붙여 쓰기 (L 4,5 → L4,5)' })
    await user.click(box)
    await user.click(box)
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText('바뀐 것이 없어요')).toBeTruthy()
    expect(db.upserts).toEqual([])
  })
})

// ── claim-memo-tune TASK-13: 학습 탭 '고친 메모를 저절로 학습하기' 칸 저장·되돌림 꺼진 까닭(design.md 11-6절, 시안 ?s=learntab2). 값은 지어낸 값이다 ─────────────
describe('claim-memo-tune 저절로 학습 칸', () => {
  const TODAY = todayInKorea()
  const AUTO = '고친 메모를 저절로 학습하기'
  const autoBox = () => screen.getByRole('checkbox', { name: AUTO }) as HTMLInputElement
  const diffCells = (diff: HTMLElement) => within(within(diff).getByRole('table')).getAllByRole('row').map((r) => within(r).queryAllByRole('cell').map((c) => c.textContent))
  /** 원래 글로 되돌려 꺼진 학습(AC-9416.3) */
  const REVERTED: LearnRule = {
    ...RULE,
    id: 'l0000aaa5',
    name: 'KK090 · 무릎',
    to: 'IA inject of joint - {좌우} {부위}',
    when: { codes: ['KK090'], regions: ['knee'], chartWords: [], withCodes: [], doctors: [], line: true },
    on: false,
    off: 'reverted',
    left: 0,
    made: addDays(TODAY, -58),
    used: addDays(TODAY, -8),
  }

  it("AC-9415.2: 학습 탭 맨 위 칸을 끄고 [저장]하면 바뀐 부분 표에 '저절로 학습 켬 끔' 줄이 보이고, memoRules.autoLearn: false만 바뀌어 저장된다", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    expect(autoBox().checked).toBe(true)
    await user.click(autoBox())
    expect(autoBox().checked).toBe(false)
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(diffCells(diff)).toEqual([[], ['저절로 학습', '켬', '끔']])
    expect(db.upserts).toEqual([])
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases()).toEqual({ ...ourClinicPhrases(), memoRules: { autoLearn: false } })
    expect(autoBox().checked).toBe(false)
  })

  it('AC-9415.2: 끈 병원에서 다시 켜고 [저장]하면 끔 → 켬 줄이고 memoRules.autoLearn: true로 저장된다. 그사이 다른 PC가 정한 memoRules 칸은 남는다', async () => {
    const user = userEvent.setup()
    db.row = { phrases: { ...ourClinicPhrases(), memoRules: { autoLearn: false } }, dx_links: [] }
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    expect(autoBox().checked).toBe(false)
    await user.click(autoBox())
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(diffCells(diff)).toEqual([[], ['저절로 학습', '끔', '켬']])
    db.row = { phrases: { ...ourClinicPhrases(), memoRules: { autoLearn: false, iaSide: true, order: { LA358: 2 } } }, dx_links: [] }
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().memoRules).toEqual({ autoLearn: true, iaSide: true, order: { LA358: 2 } })
  })

  it("AC-9415.2: 끄고 다시 켜면(칸 없음 = 켬) '바뀐 것이 없어요'이고 쓰지 않는다", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    await user.click(autoBox())
    await user.click(autoBox())
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText('바뀐 것이 없어요')).toBeTruthy()
    expect(db.upserts).toEqual([])
  })

  it('AC-9415.2: 그 칸의 틀린 값 오류는 학습 탭을 열어 그 칸 아래에 보인다(표기 규칙 탭이 아니다)', async () => {
    const user = userEvent.setup()
    memoCheck.badAutoLearn = true
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    await user.click(autoBox())
    await openTab(user, '기본')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.getByRole('tab', { name: '학습' }).getAttribute('aria-selected')).toBe('true')
    expect(autoBox().getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('켜기·끄기 값을 확인해 주세요.')).toBeTruthy()
    expect(screen.getByText('틀린 칸이 1개 있어요. 칸 아래 글을 보고 고쳐 주세요.')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '바뀐 부분' })).toBeNull()
    expect(db.upserts).toEqual([])
  })

  it("AC-9416.5: 되돌림으로 꺼진 학습은 학습 탭에 '원래 글로 되돌려 꺼졌어요'가 보이고, [꺼짐]으로 켜고 [저장]하면 꺼진 까닭이 지워져 저장된다", async () => {
    const user = userEvent.setup()
    db.row = { phrases: withLearned([REVERTED]), dx_links: [] }
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await openTab(user, '학습')
    expect(screen.getByText('원래 글로 되돌려 꺼졌어요')).toBeTruthy()
    await user.click(screen.getByRole('switch', { name: '학습 1 켜기' }))
    expect(screen.queryByText('원래 글로 되돌려 꺼졌어요')).toBeNull()
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(diffCells(diff)).toEqual([
      [],
      ['학습: KK090 · 무릎', '줄 바꿈 · 처방 KK090 · 부위 무릎 · IA inject of joint - {좌우} {부위} · 꺼짐', '줄 바꿈 · 처방 KK090 · 부위 무릎 · IA inject of joint - {좌우} {부위} · 켜짐'],
    ])
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    const [saved] = savedPhrases().learned ?? []
    const expected: LearnRule = { ...REVERTED, on: true, used: TODAY }
    delete expected.off
    expect(saved).toEqual(expected)
    expect(Object.hasOwn(saved, 'off')).toBe(false)
  })
})

// ── claim-memo-tune TASK-17: 표기 규칙 '부위로 알아볼 차트 말'·'건초내주사 부위마다 한 줄로 쓰기' 저장(design.md 14-6, 시안 ?s=sitewords). 처방코드·차트 말은 지어낸 값이다 ─────────────
describe('claim-memo-tune 부위로 알아볼 차트 말 저장', () => {
  const TS_EACH = '건초내주사 부위마다 한 줄로 쓰기'
  const diffCells = (diff: HTMLElement) => within(within(diff).getByRole('table')).getAllByRole('row').map((r) => within(r).queryAllByRole('cell').map((c) => c.textContent))
  /** 표 끝에 줄 하나를 더해 칸을 채운다(빈 칸은 건너뛴다) */
  async function addRow(user: User, n: number, row: { codes?: string; word?: string; site?: string; text?: string }) {
    await user.click(screen.getByRole('button', { name: '+ 줄 더하기' }))
    if (row.codes) await user.type(screen.getByLabelText(`${n}번째 줄 처방코드`), row.codes)
    if (row.word) await user.type(screen.getByLabelText(`${n}번째 줄 차트 말`), row.word)
    if (row.site) await user.selectOptions(screen.getByLabelText(`${n}번째 줄 부위`), row.site)
    if (row.text) await user.type(screen.getByLabelText(`${n}번째 줄 메모에 쓸 글`), row.text)
  }

  it("AC-9420.13: 처방코드가 빈 줄로 [저장]하면 저장하지 않고 표기 규칙 탭이 열려 그 칸 아래 '처방코드를 적어 주세요.'이고 칸은 aria-invalid다", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '표기 규칙')
    await addRow(user, 1, { word: 'ACB', site: 'knee' })
    await openTab(user, '기본')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.getByRole('tab', { name: '표기 규칙' }).getAttribute('aria-selected')).toBe('true')
    const codes = screen.getByLabelText('1번째 줄 처방코드')
    expect(codes.getAttribute('aria-invalid')).toBe('true')
    expect(within(codes.closest('td') as HTMLElement).getByText('처방코드를 적어 주세요.')).toBeTruthy()
    expect(screen.getByText('틀린 칸이 1개 있어요. 칸 아래 글을 보고 고쳐 주세요.')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '바뀐 부분' })).toBeNull()
    expect(db.upserts).toEqual([])
  })

  it('AC-9420.13: 같은 처방코드에 같은 차트 말이면 저장하지 않고 뒤 줄 차트 말 칸 아래에 까닭을 보인다', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '표기 규칙')
    await addRow(user, 1, { codes: 'KK062', word: 'FNB', site: 'knee' })
    await addRow(user, 2, { codes: 'KK062, KK090', word: 'fnb', site: 'knee' })
    await user.click(screen.getByRole('button', { name: '저장' }))
    const word = screen.getByLabelText('2번째 줄 차트 말')
    expect(word.getAttribute('aria-invalid')).toBe('true')
    expect(within(word.closest('td') as HTMLElement).getByText('같은 처방코드에 같은 차트 말이 이미 있어요: KK062 · fnb')).toBeTruthy()
    expect(db.upserts).toEqual([])
  })

  it('AC-9420.13: TPL.tsEach 오류도 표기 규칙 탭을 열어 그 칸 아래에 보인다', async () => {
    const user = userEvent.setup()
    memoCheck.badTsEach = true
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '표기 규칙')
    await user.click(screen.getByRole('checkbox', { name: TS_EACH }))
    await openTab(user, '기본')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.getByRole('tab', { name: '표기 규칙' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('checkbox', { name: TS_EACH }).getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('켜기·끄기 값을 확인해 주세요.')).toBeTruthy()
    expect(db.upserts).toEqual([])
  })

  it("AC-9420.14: 줄 두 개를 더하고 tsEach를 켜고 [저장]하면 바뀐 부분 두 줄이 보이고, [이대로 저장] 뒤 TPL.siteWords·TPL.tsEach가 저장된다", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '표기 규칙')
    await user.click(screen.getByRole('checkbox', { name: TS_EACH }))
    await addRow(user, 1, { codes: 'kk062', word: 'FNB', site: 'knee' })
    await addRow(user, 2, { codes: 'KK062', word: 'SNB', site: 'knee', text: '무릎' })
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(diffCells(diff)).toEqual([[], ['부위로 알아볼 차트 말', '(없음)', 'KK062 · FNB → 무릎 / KK062 · SNB → 무릎 (무릎)'], ['건초내주사 부위마다 한 줄', '끔', '켬']])
    expect(db.upserts).toEqual([])
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().TPL.siteWords).toEqual([
      { codes: ['KK062'], word: 'FNB', site: 'knee' },
      { codes: ['KK062'], word: 'SNB', site: 'knee', text: '무릎' },
    ])
    expect(savedPhrases().TPL.tsEach).toBe(true)
    expect(savedPhrases()).toEqual({ ...ourClinicPhrases(), TPL: { ...ourClinicPhrases().TPL, siteWords: savedPhrases().TPL.siteWords, tsEach: true } })
  })

  it("AC-9420.14: 줄을 더했다가 지우고 tsEach를 켰다 끄면(칸 없음 ↔ 끔) '바뀐 것이 없어요'이고 쓰지 않는다", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '표기 규칙')
    const box = screen.getByRole('checkbox', { name: TS_EACH })
    await user.click(box)
    await user.click(box)
    await addRow(user, 1, { codes: 'KK062', word: 'FNB', site: 'knee' })
    await user.click(screen.getByRole('button', { name: '1번째 줄 지우기' }))
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText('바뀐 것이 없어요')).toBeTruthy()
    expect(db.upserts).toEqual([])
  })
})

// ── memo-book TASK-5: [지난 메모] 묶음(REQ-10504) · 보는 중 관리자 병원 문구 저장(REQ-10505). 의원 이름 · 코드 · 메모 글은 지어낸 것이다 ─────────────
describe('memo-book [지난 메모] 묶음', () => {
  const VIEW: Viewing = { hospitalId: '33333333-3333-4333-8333-333333333333', name: '가짜튼튼의원' }
  const BOOK: MemoBook = {
    v: 1,
    from: '2025-12-08',
    to: '2026-12-07',
    focusFrom: '2026-11-01',
    focusTo: '2026-11-30',
    memoVisits: 53,
    groups: [
      { codes: [{ c: 'LA358', n: '요추 내측지 차단(가짜)' }], v: 41, p: 38, memos: [{ t: '◈Rt MBB L4,5', v: 12, p: 12 }], once: { k: 5, v: 6 }, extra: 0 },
      { codes: [], v: 12, p: 11, memos: [{ t: '진료의뢰서 발급', v: 6, p: 6 }], once: { k: 0, v: 0 }, extra: 0 },
    ],
    extraGroups: 0,
  }
  const STORED = { book: BOOK, updatedAt: '2026-12-08T08:42:00.000Z' }
  const bookTab = () => screen.getByRole('tab', { name: /^지난 메모/ })
  const inView = () => render(<ViewingProvider viewing={VIEW}>{<HospitalPhrases />}</ViewingProvider>)

  it.each([
    ['자기 의원', false],
    ['보는 중', true],
  ])("AC-10504.1: %s — 장이 있으면 '지난 메모' 뒤에 실은 묶음 수 칩(neutral, 화면 읽기 '처방 묶음 {n}개')이 붙는다", async (_, viewing) => {
    memoBook.read.mockResolvedValue(STORED)
    if (viewing) inView()
    else render(<HospitalPhrases />)
    const tab = await screen.findByRole('tab', { name: '지난 메모 처방 묶음 2개' })
    const tabs = within(screen.getByRole('tablist', { name: '병원 문구 묶음' })).getAllByRole('tab')
    expect(tabs.at(-2)).toBe(tab)
    const chip = within(tab).getByText('2')
    expect(chip.getAttribute('aria-hidden')).toBe('true')
    expect(chip.className).toContain('bg-tag')
    expect(chip.className).toContain('text-ink-2')
    expect(within(tab).getByText('처방 묶음 2개').className).toContain('sr-only')
    expect(memoBook.read).toHaveBeenCalledOnce()
  })

  it("AC-10504.1·AC-10504.6: 장이 없으면 칩이 없고, [지난 메모]를 열면 '아직 올라온 메모가 없어요.'(자기 의원 안내)", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await waitFor(() => expect(memoBook.read).toHaveBeenCalledOnce())
    expect(bookTab().textContent).toBe('지난 메모')
    await user.click(bookTab())
    expect(await screen.findByText('아직 올라온 메모가 없어요.')).toBeTruthy()
    expect(screen.getByText('청구 탭에서 [자료 불러오기]를 하면 지난 12개월 메모가 올라와요.')).toBeTruthy()
  })

  it("AC-10504.2: 읽는 중에는 '지난 메모를 읽는 중이에요…'이고, 읽히면 보는 의원 이름의 설명 글과 묶음이 보인다", async () => {
    const user = userEvent.setup()
    let done: (value: unknown) => void = () => {}
    memoBook.read.mockReturnValue(new Promise((resolve) => (done = resolve)))
    inView()
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await user.click(bookTab())
    expect(screen.getByText('지난 메모를 읽는 중이에요…')).toBeTruthy()
    done(STORED)
    expect(await screen.findByText('가짜튼튼의원이 비트에 써 온 청구 메모예요. 이름·차트번호·날짜는 없고, 환자 2명 이상에게 쓴 글만 보여요.')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'LA358' })).toBeTruthy()
    expect(screen.getByRole('region', { name: '늘 함께 나온 처방이 없는 메모' })).toBeTruthy()
  })

  it('AC-10504.6: 읽기 실패면 E-MEMO-BOOK-FAILED 오류 카드와 [다시 불러오기], 누르면 다시 읽어 묶음이 보인다', async () => {
    const user = userEvent.setup()
    memoBook.read.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(STORED)
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await user.click(bookTab())
    expect(await screen.findByText('오류 번호 E-MEMO-BOOK-FAILED')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(await screen.findByRole('region', { name: 'LA358' })).toBeTruthy()
    expect(memoBook.read).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('오류 번호 E-MEMO-BOOK-FAILED')).toBeNull()
  })

  it("AC-10504.5: [이 코드 문구 고치기]는 '처방코드' 묶음을 열고 첫 코드로 찾기 칸을 채워 '전체'로 넓힌다. 다른 묶음에 갔다 다시 열면 찾기 칸은 비어 있다", async () => {
    const user = userEvent.setup()
    memoBook.read.mockResolvedValue(STORED)
    render(<HospitalPhrases />)
    await screen.findByRole('tab', { name: '지난 메모 처방 묶음 2개' })
    await user.click(bookTab())
    await user.click(within(await screen.findByRole('region', { name: 'LA358' })).getByRole('button', { name: '이 코드 문구 고치기' }))
    expect(screen.getByRole('tab', { name: '처방코드' }).getAttribute('aria-selected')).toBe('true')
    expect((screen.getByRole('textbox', { name: '코드나 이름으로 찾기' }) as HTMLInputElement).value).toBe('LA358')
    expect(screen.getByRole('button', { name: '최근 3개월만' })).toBeTruthy()
    await openTab(user, '기본')
    await openTab(user, '처방코드')
    expect((screen.getByRole('textbox', { name: '코드나 이름으로 찾기' }) as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('button', { name: '전체 보기' })).toBeTruthy()
  })
})

describe('memo-book 보는 중 관리자 병원 문구 저장', () => {
  const VIEW: Viewing = { hospitalId: '33333333-3333-4333-8333-333333333333', name: '가짜튼튼의원' }
  const NOTICE = '가짜튼튼의원 · 관리자로 이 의원 병원 문구를 고치고 있어요. 저장하면 이 의원이 다음에 만드는 메모부터 바뀌어요.'
  const inView = () => render(<ViewingProvider viewing={VIEW}>{<HospitalPhrases />}</ViewingProvider>)
  const noticeBox = () => screen.queryAllByText((_, element) => element?.textContent === NOTICE && element.tagName === 'DIV')
  const isOff = (el: Element) => el.matches(':disabled') || (el as HTMLInputElement).readOnly === true

  it("AC-10505.1: 보는 중이면 묶음 위에 안내 칸, 병원 문구 칸은 막히지 않고(처방코드 · 학습 포함) [저장]과 '{의원 이름} 설정으로 저장돼요.'가 보이며 '처음 질문 다시 하기'는 숨긴 채다", async () => {
    const user = userEvent.setup()
    inView()
    const tablist = await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    const [notice] = noticeBox()
    expect(notice).toBeTruthy()
    expect(notice.className).toContain('bg-accent-soft')
    expect(notice.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('link', { name: '처음 질문 다시 하기' })).toBeNull()
    expect(document.querySelector('fieldset[disabled]')).toBeNull()
    expect((screen.getByLabelText('줄 앞 기호') as HTMLInputElement).matches(':disabled')).toBe(false)
    expect(screen.getByRole('button', { name: '저장' }).matches(':disabled')).toBe(false)
    expect(screen.getByText('가짜튼튼의원 설정으로 저장돼요.').className).toContain('text-muted')
    for (const name of ['처방코드', '학습', '사유 문장']) {
      await openTab(user, name)
      const panel = screen.getByRole('tabpanel')
      expect(panel.querySelector('fieldset[disabled]'), name).toBeNull()
      const fields = Array.from(panel.querySelectorAll('input, select, textarea'))
      expect(fields.length, name).toBeGreaterThan(0)
      expect(fields.filter(isOff), name).toEqual([])
    }
  })

  it("AC-10505.2: 보는 중 [저장]은 '{의원 이름} 병원 문구에 저장할까요?' 표(칸 · 단추 그대로)이고, [이대로 저장]은 다시 읽어 고친 칸만 얹은 뒤 adminSavePhrases로 phrases만 쓴다", async () => {
    const user = userEvent.setup()
    inView()
    const mark = await screen.findByLabelText('줄 앞 기호')
    // 그사이 그 의원 PC가 고친 칸은 남는다(다시 읽기 · 고친 칸만 얹기)
    const other = ourClinicPhrases()
    other.TPL.drugUnit = '그 의원 단위'
    db.row = { phrases: other, dx_links: [['LA358', 'M751', '가상 상병', 0, 's']] }
    await user.clear(mark)
    await user.type(mark, '★')
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(within(diff).getByRole('heading', { name: '가짜튼튼의원 병원 문구에 저장할까요?' })).toBeTruthy()
    expect(within(diff).queryByText('바뀐 부분을 확인해 주세요')).toBeNull()
    expect(within(diff).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['칸', '전', '후'])
    expect(within(diff).getAllByRole('button').map((b) => b.textContent)).toEqual(['이대로 저장', '더 고치기'])
    expect(admin.save).not.toHaveBeenCalled()
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(admin.save).toHaveBeenCalledOnce())
    const sent = admin.save.mock.calls[0][1] as ReturnType<typeof ourClinicPhrases>
    expect(sent.TPL.mark).toBe('★')
    expect(sent.TPL.drugUnit).toBe('그 의원 단위')
    expect(sent).not.toHaveProperty('dx_links')
    expect([db.upserts, db.inserts, db.updates]).toEqual([[], [], []])
    expect(await screen.findByText('저장했어요. 가짜튼튼의원이 다음에 만드는 메모부터 바뀌어요.')).toBeTruthy()
    expect(screen.queryByText('저장했어요. 다음에 만드는 메모부터 바뀌어요.')).toBeNull()
  })

  it("AC-10505.2: 성공 글의 의원 이름 뒤 조사는 받침에 따라 — 받침 없이 끝나는 이름은 '가'", async () => {
    const user = userEvent.setup()
    render(<ViewingProvider viewing={{ ...VIEW, name: '가짜정형외과' }}>{<HospitalPhrases />}</ViewingProvider>)
    const mark = await screen.findByLabelText('줄 앞 기호')
    await user.type(mark, '★')
    await saveAndConfirm(user)
    await waitFor(() => expect(admin.save).toHaveBeenCalledOnce())
    expect(await screen.findByText('저장했어요. 가짜정형외과가 다음에 만드는 메모부터 바뀌어요.')).toBeTruthy()
    expect(screen.queryByText(/가짜정형외과이 /)).toBeNull()
  })

  it('AC-10505.2: 보는 중에도 저장 전 검사는 그대로 — 틀린 칸이면 바뀐 부분 표 없이 adminSavePhrases를 부르지 않는다', async () => {
    const user = userEvent.setup()
    inView()
    await screen.findByLabelText('줄 앞 기호')
    await openTab(user, '사유 문장')
    const interval = screen.getByLabelText('주사 간격 일수')
    await user.clear(interval)
    await user.type(interval, '0')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.queryByRole('region', { name: '바뀐 부분' })).toBeNull()
    expect((await screen.findByLabelText('주사 간격 일수')).getAttribute('aria-invalid')).toBe('true')
    expect(admin.save).not.toHaveBeenCalled()
  })

  it('AC-10505.2: 보는 중 저장이 실패하면 지금처럼 E-SETTINGS-FAILED와 [다시 저장]', async () => {
    const user = userEvent.setup()
    admin.save.mockRejectedValueOnce(new Error('x'))
    inView()
    const mark = await screen.findByLabelText('줄 앞 기호')
    await user.type(mark, '★')
    await saveAndConfirm(user)
    expect(await screen.findByText('오류 번호 E-SETTINGS-FAILED')).toBeTruthy()
    await saveAndConfirm(user, '다시 저장')
    await waitFor(() => expect(admin.save).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('저장했어요. 가짜튼튼의원이 다음에 만드는 메모부터 바뀌어요.')).toBeTruthy()
    expect(db.upserts).toEqual([])
  })

  it("AC-10505.3: 보지 않는 자기 의원은 지금과 똑같다 — 안내 칸 · '설정으로 저장돼요' 없음, 제목 '바뀐 부분을 확인해 주세요', writeHospitalSettings, 지금 성공 글", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    const mark = await screen.findByLabelText('줄 앞 기호')
    expect(noticeBox()).toEqual([])
    expect(screen.queryByText(/설정으로 저장돼요\.$/)).toBeNull()
    await user.type(mark, '★')
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(within(diff).getByRole('heading', { name: '바뀐 부분을 확인해 주세요' })).toBeTruthy()
    await user.click(within(diff).getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(admin.save).not.toHaveBeenCalled()
    expect(screen.getByText('저장했어요. 다음에 만드는 메모부터 바뀌어요.')).toBeTruthy()
  })
})

// ── memo-auto: [저절로 바뀐 것] 묶음(REQ-10713, design.md 11-4). 저장소는 위 auto 흉내, 자료는 지어낸 값(틀 글 · 숫자만)
describe('memo-auto [저절로 바뀐 것] 묶음', () => {
  const VIEW: Viewing = { hospitalId: '44444444-4444-4444-8444-444444444444', name: '가짜튼튼의원' }
  const inView = () => render(<ViewingProvider viewing={VIEW}>{<HospitalPhrases />}</ViewingProvider>)
  const autoTab = () => screen.getByRole('tab', { name: /^저절로 바뀐 것/ })
  const change = (id: string, over: Partial<Change> = {}): Change => ({
    id,
    at: '2026-12-09',
    who: 'auto',
    kind: 'line',
    label: '처방 문구',
    what: `${id} 문구`,
    before: '{부위} 시행',
    after: '{좌우} {부위} 시행',
    n: 6,
    of: 8,
    p: 5,
    edits: [{ path: '/TPL/drugUnit', before: 'mg', after: 'cc' }],
    ...over,
  })
  const autoState = (over: Partial<MemoAutoState> = {}): MemoAutoState => ({
    on: true,
    origin: {},
    changes: [change('c1'), change('c2'), change('c3', { seen: true }), change('h1', { who: 'hand', via: 'settings' }), change('r1', { kind: 'reset', label: '기록', what: '기록을 새로 시작함', edits: [], fixed: true })],
    blocked: [],
    pending: [],
    asks: [],
    lastEval: null,
    months: {},
    updatedAt: '2026-12-09T08:00:00.000Z',
    ...over,
  })
  const seenAll = (state: MemoAutoState): MemoAutoState => ({ ...state, changes: state.changes.map((c) => ({ ...c, seen: true as const })) })

  it("AC-10713.1: 안 본 저절로 바뀜(사람 줄 · 기록 줄 · 본 줄 빼고)이 있으면 '저절로 바뀐 것' 뒤에 주황 칩 '새 {n}'(화면 읽기 '안 본 바뀜 {n}개')", async () => {
    auto.read.mockResolvedValue(autoState())
    render(<HospitalPhrases />)
    const tab = await screen.findByRole('tab', { name: '저절로 바뀐 것 안 본 바뀜 2개' })
    const tabs = within(screen.getByRole('tablist', { name: '병원 문구 묶음' })).getAllByRole('tab')
    expect(tabs.at(-1)).toBe(tab)
    const chip = within(tab).getByText('새 2')
    expect(chip.getAttribute('aria-hidden')).toBe('true')
    expect(chip.className).toContain('bg-warning-soft')
    expect(within(tab).getByText('안 본 바뀜 2개').className).toContain('sr-only')
    expect(auto.read).toHaveBeenCalledOnce()
    expect(auto.seen).not.toHaveBeenCalled()
  })

  it('AC-10713.1: 안 본 바뀜이 없으면 칩이 없다', async () => {
    auto.read.mockResolvedValue(seenAll(autoState()))
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await waitFor(() => expect(auto.read).toHaveBeenCalledOnce())
    expect(autoTab().textContent).toBe('저절로 바뀐 것')
  })

  it('AC-10713.1: /settings?ptab=auto(open auto)면 읽기가 끝난 뒤 저절로 바뀐 것 묶음을 연다', async () => {
    auto.read.mockResolvedValue(seenAll(autoState()))
    render(<HospitalPhrases open={{ tab: 'auto' }} />)
    await waitFor(() => expect(autoTab().getAttribute('aria-selected')).toBe('true'))
    expect(await screen.findByRole('switch', { name: '메모 설정 저절로 맞추기' })).toBeTruthy()
  })

  it('AC-10713.7: 자기 의원이 묶음을 열면 안 본 바뀜 번호로 markMemoAutoSeen → 받은 기록으로 칩이 사라진다', async () => {
    const user = userEvent.setup()
    const state = autoState()
    auto.read.mockResolvedValue(state)
    auto.seen.mockResolvedValue({ phrases: ourClinicPhrases(), state: seenAll(state) })
    render(<HospitalPhrases />)
    await user.click(await screen.findByRole('tab', { name: '저절로 바뀐 것 안 본 바뀜 2개' }))
    await waitFor(() => expect(auto.seen).toHaveBeenCalledOnce())
    expect(auto.seen.mock.calls[0][1]).toEqual(['c1', 'c2'])
    await waitFor(() => expect(autoTab().textContent).toBe('저절로 바뀐 것'))
    // 다른 묶음에 갔다 와도 다시 적지 않는다(안 본 것이 없다)
    await openTab(user, '기본')
    await user.click(autoTab())
    expect(auto.seen).toHaveBeenCalledOnce()
  })

  it("AC-10713.7: 본 것 적기가 'done'이거나 실패해도 조용히 그대로(오류 카드 없음)", async () => {
    const user = userEvent.setup()
    auto.read.mockResolvedValue(autoState())
    auto.seen.mockRejectedValue(new Error('x'))
    render(<HospitalPhrases />)
    await user.click(await screen.findByRole('tab', { name: '저절로 바뀐 것 안 본 바뀜 2개' }))
    await waitFor(() => expect(auto.seen).toHaveBeenCalledOnce())
    expect(screen.queryByText('오류 번호 E-MEMO-AUTO-FAILED')).toBeNull()
    expect(screen.getByRole('switch', { name: '메모 설정 저절로 맞추기' })).toBeTruthy()
  })

  it('AC-10713.7: 관리자가 보는 중이면 본 것으로 적지 않고(칩 그대로), 스위치 · [되돌리기]가 보이고 막히지 않는다 — 맨 위 안내는 memo-book 안내 그대로', async () => {
    const user = userEvent.setup()
    auto.read.mockResolvedValue(autoState())
    inView()
    await user.click(await screen.findByRole('tab', { name: '저절로 바뀐 것 안 본 바뀜 2개' }))
    const sw = await screen.findByRole('switch', { name: '메모 설정 저절로 맞추기' })
    expect((sw as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getAllByRole('button', { name: '되돌리기' }).every((b) => !(b as HTMLButtonElement).disabled)).toBe(true)
    expect(screen.getByText('가짜튼튼의원')).toBeTruthy()
    expect(auto.seen).not.toHaveBeenCalled()
    expect(autoTab().textContent).toContain('새 2')
  })

  it("AC-10713.7: 자기 의원 줄 모양이 틀리면('broken') resetMemoAuto(오늘)로 다시 쓴 줄을 보인다", async () => {
    const user = userEvent.setup()
    auto.read.mockResolvedValue('broken')
    auto.reset.mockResolvedValue({ ...autoState({ changes: [change('r9', { kind: 'reset', label: '기록', what: '기록을 새로 시작함', edits: [], fixed: true, seen: true })] }), on: false })
    render(<HospitalPhrases />)
    await screen.findByRole('tablist', { name: '병원 문구 묶음' })
    await waitFor(() => expect(auto.reset).toHaveBeenCalledOnce())
    expect(auto.reset.mock.calls[0][1]).toBe(todayInKorea())
    await user.click(autoTab())
    expect((await screen.findByRole('switch', { name: '메모 설정 저절로 맞추기' })).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('기록을 새로 시작함')).toBeTruthy()
  })

  it.each([
    ['읽기 실패', () => auto.read.mockRejectedValueOnce(new Error('x')), false],
    ['보는 중 broken', () => auto.read.mockResolvedValueOnce('broken'), true],
  ])('AC-10713.7: %s면 E-MEMO-AUTO-FAILED 오류 카드와 [다시 불러오기] → 다시 읽으면 보인다(보는 중엔 다시 쓰지 않는다)', async (_label, fail, viewing) => {
    const user = userEvent.setup()
    auto.read.mockResolvedValue(seenAll(autoState()))
    fail()
    if (viewing) inView()
    else render(<HospitalPhrases />)
    await user.click(await screen.findByRole('tab', { name: /^저절로 바뀐 것/ }))
    expect(await screen.findByText('오류 번호 E-MEMO-AUTO-FAILED')).toBeTruthy()
    expect(auto.reset).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(await screen.findByRole('switch', { name: '메모 설정 저절로 맞추기' })).toBeTruthy()
    expect(auto.read).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('오류 번호 E-MEMO-AUTO-FAILED')).toBeNull()
  })

  it('AC-10713.2: 스위치는 바로 setMemoAutoOn(끔) → 받은 기록으로 꺼짐', async () => {
    const user = userEvent.setup()
    const state = seenAll(autoState())
    auto.read.mockResolvedValue(state)
    auto.setOn.mockResolvedValue({ phrases: ourClinicPhrases(), state: { ...state, on: false } })
    render(<HospitalPhrases open={{ tab: 'auto' }} />)
    const sw = await screen.findByRole('switch', { name: '메모 설정 저절로 맞추기' })
    await user.click(sw)
    await waitFor(() => expect(sw.getAttribute('aria-checked')).toBe('false'))
    expect(auto.setOn).toHaveBeenCalledOnce()
    expect(auto.setOn.mock.calls[0][1]).toBe(false)
    expect([db.upserts, admin.save.mock.calls]).toEqual([[], []])
  })

  it('AC-10713.6: [되돌리기]는 [저장] 없이 바로 revertMemoAuto → 받은 병원 문구로 칸 값을 바꾸되, 아직 저장 안 한 다른 칸 고침은 남는다', async () => {
    const user = userEvent.setup()
    const state = seenAll(autoState())
    auto.read.mockResolvedValue(state)
    const reverted = ourClinicPhrases()
    reverted.TPL.drugUnit = '되돌린 단위'
    auto.revert.mockResolvedValue({ phrases: reverted, state: { ...state, changes: state.changes.map((c) => (c.id === 'c1' ? { ...c, undone: todayInKorea() } : c)) } })
    render(<HospitalPhrases />)
    // 기본 묶음에서 줄 앞 기호를 고쳐 두고(저장 안 함) 저절로 바뀐 것에서 되돌린다
    const mark = await screen.findByLabelText('줄 앞 기호')
    await user.clear(mark)
    await user.type(mark, '★')
    await user.click(autoTab())
    const row = (await screen.findByText('c1 문구')).closest('tr') as HTMLElement
    await user.click(within(row).getByRole('button', { name: '되돌리기' }))
    await waitFor(() => expect(auto.revert).toHaveBeenCalledOnce())
    expect(auto.revert.mock.calls[0][1]).toBe('c1')
    await waitFor(() => expect(within(row).getAllByRole('cell')[6].textContent).toContain('되돌림'))
    expect(db.upserts).toEqual([])
    await openTab(user, '기본')
    expect((screen.getByLabelText('줄 앞 기호') as HTMLInputElement).value).toBe('★')
    expect((screen.getByLabelText('약 양 단위') as HTMLInputElement).value).toBe('되돌린 단위')
    // 되돌린 값은 이미 저장된 값이다: [저장]의 바뀐 부분은 내가 고친 칸 하나뿐
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    const rows = within(within(diff).getByRole('table')).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['줄머리 기호'])
  })

  it("AC-10713.6: 물음 단추는 바로 answerMemoAsk(번호, 고른 쪽) → 받은 병원 문구로 칸 값을 바꾸고 '정했어요'", async () => {
    const user = userEvent.setup()
    const ask = {
      id: 'a1',
      at: '2026-12-09',
      kind: 'split' as const,
      key: 'k1',
      label: '처방 문구',
      what: 'KK090 관절강내주사',
      a: { text: 'Rt knee', n: 12, edits: [] },
      b: { text: '우측 무릎', n: 9, edits: [] },
      of: 21,
    }
    const state = seenAll(autoState({ asks: [ask] }))
    auto.read.mockResolvedValue(state)
    const answered = ourClinicPhrases()
    answered.TPL.drugUnit = '답한 단위'
    auto.answer.mockResolvedValue({ phrases: answered, state: { ...state, asks: [{ ...ask, answer: 'b', answered: todayInKorea() }] } })
    render(<HospitalPhrases open={{ tab: 'auto' }} />)
    await user.click(await screen.findByRole('button', { name: '우측 무릎으로' }))
    await waitFor(() => expect(auto.answer).toHaveBeenCalledOnce())
    expect(auto.answer.mock.calls[0].slice(1)).toEqual(['a1', 'b'])
    expect(await screen.findByText('‘우측 무릎’으로 써요. 다음 환자 메모부터 이렇게 나와요.', { exact: false })).toBeTruthy()
    await openTab(user, '기본')
    expect((screen.getByLabelText('약 양 단위') as HTMLInputElement).value).toBe('답한 단위')
  })

  it("AC-10713.4: 경고 줄 [시술별 문구와 약에서 고치기]는 '시술별 문구와 약' 묶음을 연다", async () => {
    const user = userEvent.setup()
    const warn = { ruleId: 'HY-11', title: 'K-L 4등급 기록·무릎 X선 근거', target: '연골주사', need: 'K-L 등급', code: 'KK090', n: 214, k: 0 }
    auto.read.mockResolvedValue(seenAll(autoState({ lastEval: { at: '2026-12-09', from: '2026-11-10', to: '2026-12-09', visits: 40, same: 30, first: null, warns: [warn] } })))
    render(<HospitalPhrases open={{ tab: 'auto' }} />)
    await user.click(await screen.findByRole('button', { name: '시술별 문구와 약에서 고치기' }))
    expect(screen.getByRole('tab', { name: '시술별 문구와 약' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByLabelText('고칠 시술')).toBeTruthy()
  })

  it('AC-10713.8: 자기 의원 [저장]이 되면 저장 전 설정(그때 다시 읽은 값)을 before로 넘겨 사람이 정한 칸을 적는다 — 화면 글 · 순서는 그대로', async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    const mark = await screen.findByLabelText('줄 앞 기호')
    const other = ourClinicPhrases()
    other.TPL.drugUnit = '그사이 단위'
    db.row = { phrases: other, dx_links: [] }
    await user.clear(mark)
    await user.type(mark, '★')
    await saveAndConfirm(user)
    await waitFor(() => expect(auto.noteHand).toHaveBeenCalledOnce())
    const [, before, after, via] = auto.noteHand.mock.calls[0]
    expect(via).toBe('settings')
    expect((before as ReturnType<typeof ourClinicPhrases>).TPL).toMatchObject({ mark: ourClinicPhrases().TPL.mark, drugUnit: '그사이 단위' })
    expect((after as ReturnType<typeof ourClinicPhrases>).TPL).toMatchObject({ mark: '★', drugUnit: '그사이 단위' })
    expect(after).toEqual(savedPhrases())
    expect(screen.getByText('저장했어요. 다음에 만드는 메모부터 바뀌어요.')).toBeTruthy()
  })

  it('AC-10713.8: 보는 중 [저장]은 adminSavePhrases에 { before: 저장 전 그 의원 설정 }을 넘긴다', async () => {
    const user = userEvent.setup()
    inView()
    const mark = await screen.findByLabelText('줄 앞 기호')
    await user.clear(mark)
    await user.type(mark, '★')
    await saveAndConfirm(user)
    await waitFor(() => expect(admin.save).toHaveBeenCalledOnce())
    const [, sent, note] = admin.save.mock.calls[0] as [unknown, ReturnType<typeof ourClinicPhrases>, { before: ReturnType<typeof ourClinicPhrases> }]
    expect(sent.TPL.mark).toBe('★')
    expect(note.before.TPL.mark).toBe(ourClinicPhrases().TPL.mark)
    expect(note.before).toEqual({ ...sent, TPL: { ...sent.TPL, mark: ourClinicPhrases().TPL.mark } })
  })
})

describe('REQ-18804 빈 줄 고르기 저장', () => {
  it("AC-18804.2: 고르고 [저장]하면 바뀐 부분에 '빈 줄' 줄이 보이고 TPL.lineGap이 저장된다", async () => {
    const user = userEvent.setup()
    render(<HospitalPhrases />)
    await user.selectOptions(await screen.findByLabelText('빈 줄'), '모두 붙여 쓰기')
    await user.click(screen.getByRole('button', { name: '저장' }))
    const diff = await screen.findByRole('region', { name: '바뀐 부분' })
    expect(within(diff).getByRole('row', { name: '빈 줄 부위가 바뀔 때만 띄우기 (기본) 모두 붙여 쓰기' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '이대로 저장' }))
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(savedPhrases().TPL.lineGap).toBe('none')
  })

  it('AC-18804.2: 첫째로 되돌려 저장하면 lineGap 칸이 없어진다', async () => {
    const user = userEvent.setup()
    const phrases = ourClinicPhrases()
    phrases.TPL.lineGap = 'all'
    db.row = { phrases, dx_links: [] }
    render(<HospitalPhrases />)
    const pick = (await screen.findByLabelText('빈 줄')) as HTMLSelectElement
    expect(pick.value).toBe('all')
    await user.selectOptions(pick, '부위가 바뀔 때만 띄우기 (기본)')
    await saveAndConfirm(user)
    await waitFor(() => expect(db.upserts).toHaveLength(1))
    expect(Object.hasOwn(savedPhrases().TPL, 'lineGap')).toBe(false)
  })

  it('AC-18804.4: TPL.lineGap 오류면 저장하지 않고 기본 탭을 열어 그 칸 아래에 보인다', async () => {
    const user = userEvent.setup()
    memoCheck.badLineGap = true
    render(<HospitalPhrases />)
    await user.selectOptions(await screen.findByLabelText('빈 줄'), '모두 붙여 쓰기')
    await openTab(user, '표기 규칙')
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(screen.getByRole('tab', { name: '기본' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByLabelText('빈 줄').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('빈 줄은 네 가지 가운데에서 고르세요.')).toBeTruthy()
    expect(db.upserts).toEqual([])
  })
})
