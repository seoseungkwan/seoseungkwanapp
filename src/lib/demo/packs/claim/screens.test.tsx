// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://n-medi.vercel.app/claim" }
import type { ReactNode } from 'react'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AuditScreen } from '@/components/claim/audit/AuditScreen'
import { SamScreen } from '@/components/claim/sam/SamScreen'
import { ClaimEntry } from '@/components/claim/setup/ClaimEntry'
import { DemoContext } from '@/components/demo/useDemo'
import { DxLinks } from '@/components/settings/DxLinks'
import { HospitalPhrases } from '@/components/settings/HospitalPhrases'
import { RuleSettings } from '@/components/settings/RuleSettings'
import { readDayCounts } from '@/lib/storage/claimCounts'
import { readHospitalSettings, readRuleSettings } from '@/lib/storage/claimSettings'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { openDemoPage, TEST_TODAY } from '../../helper/kit.test.data'
import { pack } from './index'

// 진짜 청구 · SAM점검 · 설정 화면을 체험 묶음으로 그려 본다(specs/demo TASK-6). 진짜 Worker가 같은 창 안에서 돈다

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/claim', useSearchParams: () => new URLSearchParams() }))
// 시험의 Worker 흉내는 Worker를 여는 동안 self를 잠깐 바꾼다. next/link의 미리 읽기가 그 사이 self를 쓰면 깨지므로 보통 링크로 그린다
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

const SLOW = { timeout: 60_000 }
const copied: string[] = []
beforeAll(async () => {
  // 화면의 '오늘'은 실제 시계다: 세계의 오늘에 맞춘다
  vi.useFakeTimers({ now: new Date(`${TEST_TODAY}T10:00:00+09:00`), toFake: ['Date'] })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } })
  await openDemoPage({ packs: [pack] })
}, 60_000)
afterAll(() => void vi.useRealTimers())
afterEach(cleanup)

const show = (node: ReactNode) => render(<DemoContext.Provider value={true}>{node}</DemoContext.Provider>)
const press = async (name: string | RegExp, root: HTMLElement = document.body) => userEvent.click(within(root).getByRole('button', { name }))
/** 오류 카드 · 빈 까닭 글이 하나도 없다 */
const noTrouble = () => expect(document.body.textContent).not.toMatch(/불러오지 못했|읽지 못했|찾지 못했|저장하지 못했|문제가 생겼|오류 번호|E-[A-Z]+-/)
const work = async () => {
  const { data } = await supabaseBrowser().from('pc_work').select('drafts, done').eq('month', TEST_TODAY.slice(0, 7)).single()
  return data as { drafts: Record<string, string>; done: Record<string, string | boolean> }
}

async function load() {
  await press('자료 불러오기')
  await screen.findByRole('button', { name: '다음: 메모 확인' }, SLOW)
}
async function openMemo() {
  await press('다음: 메모 확인')
  await screen.findByRole('region', { name: '환자 목록' }, SLOW)
}
const list = () => screen.getByRole('region', { name: '환자 목록' })
const detail = () => screen.getByRole('region', { name: '고른 환자 메모' })
const memoBox = () => within(detail()).getByRole('group', { name: '우리 메모' })

describe('AC-14005.1 청구 화면', () => {
  it('AC-14005.1·AC-14005.2: 날짜 목록에서 [자료 불러오기] 한 번으로 점검 결과가 나오고, 메모를 고치고 복사하면 남는다. [비트에 입력]은 눌리지 않는다', async () => {
    show(<ClaimEntry />)
    const dates = await screen.findByRole('table', { name: '진료한 날짜' }, SLOW)
    expect(dates.textContent).toContain('입력 전')
    expect(dates.textContent).toContain('진행중')
    expect(dates.textContent).toContain('완료로 바꿈')
    noTrouble()
    const before = await readDayCounts(supabaseBrowser(), '2026-12-11', TEST_TODAY)

    await load()
    noTrouble()
    for (const name of [/^확인 필요 \d+$/, /^알림 \d+$/, /^참고 \d+$/]) {
      const chip = screen.getByRole('button', { name })
      expect([chip.textContent, Number(/\d+/.exec(chip.textContent!)![0]) > 0]).toEqual([chip.textContent, true])
    }

    await openMemo()
    noTrouble()
    expect(list().textContent).toMatch(/확인 필요1명/)
    expect(list().textContent).toMatch(/입력할 사람\d+명/)
    expect(list().textContent).toMatch(/이미 입력됨\d+명/)
    const input = screen.getByRole('button', { name: /^비트에 입력 \(\d+명\)$/ }) as HTMLButtonElement
    expect(input.disabled).toBe(true)
    expect(screen.getByText('체험판에서는 비트에 넣지 않아요.')).toBeTruthy()

    // 오늘 온 사람 하나를 골라 글을 고치고 복사한다
    const person = within(list())
      .getAllByRole('button')
      .find((button) => /12\/14.*새 메모/.test(button.textContent!))!
    await userEvent.click(person)
    await userEvent.click(memoBox().querySelector('p')!)
    const box = within(detail()).getByRole('textbox', { name: /우리 메모 고치기$/ }) as HTMLTextAreaElement
    const text = `${box.value} 경과 설명함.`
    await userEvent.type(box, ' 경과 설명함.')
    await userEvent.click(within(detail()).getByRole('heading', { level: 3 }))
    await waitFor(async () => expect(Object.values((await work()).drafts)).toContain(text), SLOW)
    await press(/복사\(완료\)/, detail())
    await waitFor(async () => expect(Object.values((await work()).done)).toContain(text), SLOW)
    expect(copied).toEqual([text])
    noTrouble()

    // 나갔다가 다시 불러와도 고친 글과 완료가 그대로다
    cleanup()
    show(<ClaimEntry />)
    await waitFor(() => expect(screen.queryByRole('button', { name: /날짜 고르기/ })).toBeTruthy(), SLOW)
    await press(/날짜 고르기/)
    await screen.findByRole('table', { name: '진료한 날짜' }, SLOW)
    await load()
    const read = () => readDayCounts(supabaseBrowser(), '2026-12-11', TEST_TODAY)
    await waitFor(async () => expect((await read()).find((day) => day.visit_date === TEST_TODAY)?.entered).toBe(1), SLOW)
    // 묶음이 준 처음 건수는 Worker가 다시 센 것과 같다
    const days = await read()
    expect(before.length).toBe(2)
    for (const day of before) expect(days.find((now) => now.visit_date === day.visit_date)).toMatchObject({ need_memo: day.need_memo, entered: day.entered, skipped: day.skipped })
  }, 240_000)

  it('AC-14005.1: 고른 날을 완료로 저장하고 되돌린다', async () => {
    show(<ClaimEntry />)
    await screen.findByRole('button', { name: /날짜 고르기/ }, SLOW)
    await press(/날짜 고르기/)
    await screen.findByRole('table', { name: '진료한 날짜' }, SLOW)
    await press('고른 날 완료로 저장')
    await screen.findByText(/일을 완료로 바꿨어요/, undefined, SLOW)
    await press('되돌리기', screen.getByText(/일을 완료로 바꿨어요/).parentElement!)
    await screen.findByRole('button', { name: '고른 날 완료로 저장' }, SLOW)
    noTrouble()
  }, 120_000)
})

describe('AC-14005.1 SAM점검 화면', () => {
  it('AC-14005.1: 찾아 둔 청구 파일을 [고른 파일 점검하기] 한 번으로 점검하고 확인함을 표시한다', async () => {
    show(<SamScreen />)
    const go = await screen.findByRole('button', { name: '고른 파일 점검하기' }, SLOW)
    expect(screen.getByText('아직 안 보낸 파일')).toBeTruthy()
    expect(screen.getByText('보낸 파일')).toBeTruthy()
    await userEvent.click(go)
    await screen.findByRole('button', { name: '엑셀 받기' }, SLOW)
    noTrouble()
    expect(document.body.textContent).toMatch(/건강보험 1,\d{3}건/)
    const seen = screen.getAllByRole('button', { name: /확인함/ })
    expect(seen.length).toBeGreaterThan(0)
    await userEvent.click(seen[0])
    await press('처방별 상병')
    await waitFor(() => expect(document.body.textContent).toContain('MM052'), SLOW)
    noTrouble()
  }, 120_000)
})

describe('AC-15301.2 실사 대비 화면', () => {
  it('AC-15301.2 · AC-15606.4: 지어낸 여섯 달을 진짜 Worker로 살펴보고, 주사약이 나오고, 서류 체크가 남는다', async () => {
    show(<AuditScreen />)
    await press('비트에서 살펴보기')
    await screen.findByRole('button', { name: '다시 살펴보기' }, { timeout: 180_000 })
    noTrouble()
    expect(document.body.textContent).not.toMatch(/못 읽은 달|진료 없음:/)
    expect(screen.getAllByText(/^\d+건$/).length).toBeGreaterThan(0)

    // AC-15606.4: 지어낸 더한 항목이 건수와 함께 나오고, 체험판에서도 더해진다
    const mine = within(screen.getByRole('region', { name: '내가 더한 항목' }))
    for (const row of mine.getAllByRole('listitem')) expect(row.textContent).toMatch(/\d+건/)
    expect(mine.getAllByRole('listitem').length).toBeGreaterThan(0)
    await press('볼 것 더하기')
    const dialog = screen.getByRole('dialog', { name: '볼 것 더하기' })
    await userEvent.type(within(dialog).getByRole('searchbox', { name: '처방 찾기' }), '견갑상')
    await press(/LA247.*넣기/, dialog)
    await press('더하기', dialog)
    expect(mine.getByRole('button', { name: /견갑상신경차단술\(LA247\)을 청구한 날.*다시 살펴보면/ })).toBeTruthy()
    await waitFor(async () => {
      const { data } = await supabaseBrowser().from('audit_own').select('items').single()
      expect((data!.items as { codes: { code: string }[] }[]).at(-1)!.codes[0].code).toBe('LA247')
    }, SLOW)

    await press('주사약 맞추기', screen.getByRole('group', { name: '실사 대비 안 메뉴' }))
    expect(screen.getByRole('region', { name: '산 것과 청구한 것' }).textContent).toContain('리도카인')
    noTrouble()

    await press('서류 챙기기')
    const ready = async () => {
      const { data } = await supabaseBrowser().from('audit_prep').select('docs').single()
      return Object.values(data!.docs as Record<string, { ok: boolean }>).filter(({ ok }) => ok).length
    }
    const before = await ready()
    await userEvent.click(screen.getAllByRole<HTMLInputElement>('checkbox', { name: /챙김$/ }).find((box) => !box.checked)!)
    await waitFor(async () => expect(await ready()).toBe(before + 1), SLOW)
    noTrouble()
  }, 240_000)
})

describe('AC-14005.1 청구 설정 화면', () => {
  it('AC-14005.1: 점검 규칙을 끄고 저장하면 남는다', async () => {
    show(<RuleSettings />)
    await userEvent.click(await screen.findByRole('checkbox', { name: 'DX-01 켜기' }, SLOW))
    await press('저장')
    await waitFor(async () => expect((await readRuleSettings(supabaseBrowser())).off).toContain('DX-01'), SLOW)
    noTrouble()
  }, 60_000)

  it('AC-14005.1: 병원 문구의 [저절로 바뀐 것]을 되돌리고, 지난 메모를 본다', async () => {
    show(<HospitalPhrases open={{ tab: 'auto' }} />)
    const undo = await screen.findAllByRole('button', { name: '되돌리기' }, SLOW)
    expect(document.body.textContent).toContain('MM410 수압팽창술')
    await userEvent.click(undo[0])
    await waitFor(async () => {
      const phrases = (await readHospitalSettings(supabaseBrowser()))!.phrases as { CODEMAP: Record<string, { memo?: string }> }
      expect(phrases.CODEMAP.MM410.memo).toBe('수압팽창술 시행.')
    }, SLOW)
    await userEvent.click(screen.getByRole('tab', { name: /지난 메모/ }))
    await waitFor(() => expect(document.body.textContent).toContain('슬관절 강내 연골주사'), SLOW)
    noTrouble()
  }, 60_000)

  it('AC-14005.1: 상병 연결표 줄을 빼고 저장하면 남는다', async () => {
    const before = (await readHospitalSettings(supabaseBrowser()))!.dxLinks.length
    show(<DxLinks />)
    await userEvent.click(await screen.findByRole('button', { name: '1번 줄 빼기' }, SLOW))
    await press('저장')
    await waitFor(async () => expect((await readHospitalSettings(supabaseBrowser()))!.dxLinks).toHaveLength(before - 1), SLOW)
    noTrouble()
  }, 60_000)
})
