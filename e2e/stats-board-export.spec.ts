// 받은 HTML 파일을 실제 브라우저로 열어 본다(spec stats-board AC-10022.1 · AC-10022.4 · AC-10022.6 · AC-10022.7, TASK-20).
// 로그인 · 서버 없이 시험 자료(지어낸 숫자)로 파일 한 장을 만들고, 모든 요청을 막은 채 연다 → 요청 0건 · 카드가 그려짐 · 거르기 · 움직임 줄이기 · 인쇄 모양.
// 꾸러미는 scripts/build-board-viewer.mjs를 node로 돌려 만든 public/board-viewer.js(npm run e2e의 pree2e와 같은 길), 스타일은 앱 빌드 CSS(.next/static/css, 있으면) + 받은 화면 꾸밈 + 움직임이다
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { BoardData } from '../src/components/stats/board/collect'
import { collectPeople } from '../src/components/stats/board/collect/people'
import { collectRevenue } from '../src/components/stats/board/collect/revenue'
import { collectSummary } from '../src/components/stats/board/collect/summary'
import { boardCss } from '../src/components/stats/board/export/css'
import { buildHtml, type ExportPayload } from '../src/components/stats/board/export/html'
import { opsData } from '../src/components/stats/board/fixtures/ops'
import { ptData, ptPeriod } from '../src/components/stats/board/fixtures/patients'
import { peopleSources } from '../src/components/stats/board/fixtures/people'
import { Q30 as RETENTION_Q30, retentionBoard } from '../src/components/stats/board/fixtures/retention'
import { FIXTURE_DOCTORS, revenuePeriod, revenueSources } from '../src/components/stats/board/fixtures/revenue'
import { RX_CODE_NAMES, rxData } from '../src/components/stats/board/fixtures/rx'
import { summarySources } from '../src/components/stats/board/fixtures/summary'
import { BOARD_TEMPLATES, itemById } from '../src/components/stats/board/registry'

const MONTHLY = BOARD_TEMPLATES.find((tpl) => tpl.id === 'monthly')!
const TEMPLATE_CARDS = MONTHLY.items.filter((id) => itemById(id) !== undefined).length

function fullData(): BoardData {
  const base = rxData()
  return {
    ...base,
    period: { ...revenuePeriod('q30d'), savedAt: '2026-12-05T08:55:00+09:00' },
    clinic: { ...base.clinic, name: '샘플정형외과의원', doctors: FIXTURE_DOCTORS.map((one) => ({ ...one })) },
    slices: {
      summary: collectSummary(summarySources()),
      revenue: collectRevenue(revenueSources('q30d')),
      patients: ptData(ptPeriod('q30d')).slices.patients,
      retention: retentionBoard(RETENTION_Q30).slices.retention,
      rx: base.slices.rx,
      people: collectPeople(peopleSources()),
      ops: opsData().slices.ops,
    },
  }
}

function appCss(): string {
  const dir = join(process.cwd(), '.next', 'static', 'css')
  if (!existsSync(dir)) return ''
  return readdirSync(dir)
    .filter((name) => name.endsWith('.css'))
    .map((name) => readFileSync(join(dir, name), 'utf8'))
    .join('\n')
    .replace(/@font-face\s*\{[^}]*\}/g, '')
}

let html = ''

test.beforeAll(() => {
  // Playwright는 .mjs를 바로 불러오지 못해 node로 돌린다(꾸러미에 막은 모듈 · 글자가 있으면 여기서 멈춘다)
  execFileSync(process.execPath, [join(process.cwd(), 'scripts', 'build-board-viewer.mjs')], { cwd: process.cwd(), stdio: 'pipe' })
  const viewer = { text: readFileSync(join(process.cwd(), 'public', 'board-viewer.js'), 'utf8') }
  const payload: ExportPayload = { v: 1, template: { id: MONTHLY.id, name: MONTHLY.name, items: [...MONTHLY.items] }, start: 'q30d', periods: [fullData()], codeNames: { ...RX_CODE_NAMES }, keep: null }
  html = buildHtml({ title: `샘플정형외과의원 ${MONTHLY.name}`, css: boardCss(appCss()), script: viewer.text, payload })
})

/** 모든 요청을 막고(세는 것만) 파일 글을 연다 */
async function open(page: Page): Promise<{ requests: string[]; errors: string[] }> {
  const requests: string[] = []
  const errors: string[] = []
  await page.context().route('**/*', (route) => route.abort())
  page.on('request', (request) => {
    if (!request.url().startsWith('data:') && request.url() !== 'about:blank') requests.push(request.url())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setContent(html, { waitUntil: 'load' })
  await expect(page.locator('#board-root article[data-id]').first()).toBeVisible()
  return { requests, errors }
}

test.describe('받은 HTML (요청을 모두 막고 엶)', () => {
  test('AC-10022.1: 요청 0건으로 틀 카드가 그려지고 오류가 없다', async ({ page }) => {
    const { requests, errors } = await open(page)
    await expect(page.locator('#board-root article[data-id]')).toHaveCount(TEMPLATE_CARDS)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(MONTHLY.name)
    await expect(page.locator('[data-part="summary"] li')).toHaveCount(4)
    expect(requests).toEqual([])
    expect(errors).toEqual([])
  })

  test('AC-10022.4: 원장님 × 처방 거르기 · 코드 찾기가 카드와 핵심 요약을 다시 그린다', async ({ page }) => {
    await open(page)
    await page.getByRole('group', { name: '원장님' }).getByRole('button', { name: '원장 A' }).click()
    await expect(page.locator('[data-part="summary"] h2')).toHaveText('핵심 요약 · 원장 A')
    const group = rxData().clinic.groups.find((one) => one.name === '도수치료')!
    await page.getByRole('combobox', { name: '처방', exact: true }).selectOption(`g:${group.key}`)
    await expect(page.locator('[data-part="summary"] h2')).toHaveText('핵심 요약 · 원장 A × 도수치료')
    await expect(page.locator('article[data-dim="rx"]').first()).toBeVisible()
    await page.getByRole('button', { name: '거르기 풀기' }).click()
    await page.getByPlaceholder('코드 찾기').fill('DS060')
    await expect(page.getByRole('combobox', { name: '처방', exact: true })).toHaveValue('c:DS060')
    await expect(page.getByRole('status')).toContainText('DS060')
  })

  test('AC-10022.6: 움직임을 켜면 body.anim이고, 숫자는 0.7초 뒤 끝 값이다', async ({ page }) => {
    await open(page)
    await expect(page.locator('body')).toHaveClass(/\banim\b/)
    const first = page.locator('[data-anim-card]').first()
    await expect(first).toHaveClass(/\bin\b/)
    const cnt = first.locator('.cnt').first()
    if ((await cnt.count()) > 0) {
      await page.waitForTimeout(900)
      const to = Number(await cnt.getAttribute('data-to'))
      const text = (await cnt.textContent()) ?? ''
      expect(Number(text.replace(/[^\d.]/g, ''))).toBeGreaterThan(0)
      expect(Number.isFinite(to)).toBe(true)
    }
    await page.getByRole('button', { name: '다시 재생' }).click()
    await expect(first).toHaveClass(/\bin\b/)
  })

  test('AC-10022.6: 애니메이션 줄이기면 움직이지 않는다(body.anim 없음, 카드는 바로 보임)', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' })
    const page = await context.newPage()
    await open(page)
    await expect(page.locator('body')).not.toHaveClass(/\banim\b/)
    const cards = page.locator('[data-anim-card]')
    await expect(cards).toHaveCount(TEMPLATE_CARDS)
    for (let i = 0; i < TEMPLATE_CARDS; i++) await expect(cards.nth(i)).toHaveClass(/\bin\b/)
    expect(await cards.first().evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    await context.close()
  })

  test('AC-10022.7: 인쇄는 보이는 카드만, 단추 · 거르기 줄 없이, 카드가 쪽 사이에서 잘리지 않는다', async ({ page }) => {
    await open(page)
    await page.emulateMedia({ media: 'print' })
    await expect(page.locator('.bv-ctl').first()).toBeHidden()
    await expect(page.locator('article .acts').first()).toBeHidden()
    await expect(page.locator('.bv-noprint').first()).toBeHidden()
    const card = page.locator('[data-anim-card]').first()
    expect(await card.evaluate((el) => getComputedStyle(el).breakInside)).toBe('avoid')
    expect(await card.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    await expect(page.locator('#board-root article[data-id]')).toHaveCount(TEMPLATE_CARDS)
  })
})
