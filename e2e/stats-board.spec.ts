// 통계 새 탭 틀 E2E(spec stats-board REQ-10025 AC-10025.1 · REQ-10023 AC-10023.2): 실제 Supabase 시험 계정으로 /stats를 연다.
// 일곱 탭 + 보고가 보이고 탭마다 카드가 '준비 중' 없이 그려지는지, 보고 탭 미리 보기가 있고 [PDF로 받기]가 쓰는 인쇄 규칙(body.board-print)으로
// A4 PDF를 만들면 5쪽 안인지 본다. 탭 · 카드 수는 registry에서 읽는다(숫자를 박지 않는다).
// 돌리는 법: `npm run e2e -- e2e/stats-board.spec.ts` (next build가 먼저 돈다: 다른 일이 없을 때). PDF는 크로미움만 만든다
// CRITICAL: 요청 머리 · 응답 내용 · 화면 숫자는 찍지 않는다. 실패 글에는 탭 이름 · 쪽 수만 싣는다
import type { Page } from '@playwright/test'
import { BOARD_TABS, itemsOf } from '../src/components/stats/board/registry'
import { expect, test } from './support'

test.use({ trace: 'off', video: 'off', screenshot: 'off' })

const SLOW = { timeout: 30_000 }
const MAX_PAGES = 5
const PRINT_CLASS = 'board-print' // report/print.ts가 인쇄 창을 여는 동안 붙이는 표시

const tabBar = (page: Page) => page.getByRole('tablist', { name: '통계 탭' })
const tabOf = (page: Page, name: string) => tabBar(page).getByRole('tab', { name: new RegExp(`^${name} \\d+$`) })

// PDF 쪽 수: 쪽 객체(/Type /Page, /Pages 아님)를 센다. 내용은 읽지 않는다
function pageCount(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length
}

test.describe('통계 새 탭 틀(실제 Supabase)', () => {
  test.describe.configure({ timeout: 120_000 })

  test('AC-10025.1 · AC-20901.1: 일곱 탭 + 깊이 보기 + 보고이고 탭마다 그 탭 카드가 준비 중 없이 그려진다', async ({ page, context, accounts }) => {
    await accounts.signIn(context, 'approved')
    await page.goto('/stats')
    await expect(page.getByRole('heading', { name: /^(?:통계|내원은 총 \d{1,3}(?:,\d{3})*건이에요\.)$/, level: 1 })).toBeVisible(SLOW)
    await expect(page.getByRole('combobox', { name: '보는 기간' })).toBeVisible(SLOW)
    await expect(tabBar(page).getByRole('tab')).toHaveCount(BOARD_TABS.length + 2, SLOW)
    for (const tab of BOARD_TABS) {
      const button = tabOf(page, tab.name)
      await expect(button, tab.name).toHaveText(`${tab.name} ${itemsOf(tab.id).length}`)
      await button.click()
      await expect(button, tab.name).toHaveAttribute('aria-selected', 'true')
      // 그 탭 카드가 다 그려진다(항목 자리 board-card-{항목})
      for (const item of itemsOf(tab.id)) await expect(page.locator(`#board-card-${item.id}`), `${tab.name} ${item.id}`).toHaveCount(1)
      await expect(page.getByText('준비 중', { exact: true }), tab.name).toHaveCount(0)
    }
  })

  test('AC-10025.1·AC-10023.2: 보고 탭은 미리 보기이고 [PDF로 받기] 인쇄 규칙으로 만든 A4 PDF가 5쪽 안이다', async ({ page, context, accounts, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf는 크로미움만 된다')
    await accounts.signIn(context, 'approved')
    await page.goto('/stats')
    await tabOf(page, '보고').click()
    const preview = page.locator('[data-board-preview]')
    await expect(preview).toBeVisible(SLOW)
    await expect(preview.locator('[id^="preview-"]').first()).toBeVisible(SLOW)
    await expect(page.getByRole('button', { name: 'PDF로 받기' })).toBeVisible(SLOW)
    // 인쇄 창은 시험이 닫을 수 없어 [PDF로 받기]가 붙이는 표시를 그대로 붙이고 인쇄 모양으로 PDF를 만든다(월간 보고서 인쇄 규칙은 비킨다, AC-10023.2)
    await page.evaluate((name) => document.body.classList.add(name), PRINT_CLASS)
    await page.emulateMedia({ media: 'print' })
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true })
    await page.emulateMedia({ media: 'screen' })
    await page.evaluate((name) => document.body.classList.remove(name), PRINT_CLASS)
    const pages = pageCount(pdf)
    expect(pages, 'PDF 쪽 수').toBeGreaterThan(0)
    expect(pages, 'PDF 쪽 수').toBeLessThanOrEqual(MAX_PAGES)
  })
})
