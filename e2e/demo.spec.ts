// 체험판을 진짜 브라우저로 걷는다(specs/demo TASK-10). 로그인 계정이 필요 없다 — 로그인 화면의 단추만 누른다.
// 혼자 돌리기: NEXT_PUBLIC_SUPABASE_URL=https://demo.invalid NEXT_PUBLIC_SUPABASE_ANON_KEY=demo 로 next build 뒤 npx playwright test e2e/demo.spec.ts
import { spawn, type ChildProcess } from 'node:child_process'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { DEMO_TITLES } from '../src/components/demo/paths'

// 이 시험만 localhost로 띄운 서버를 쓴다: Next가 127.0.0.1을 localhost로 바꿔 적어, 127.0.0.1로 띄우면 middleware의 주소 바꿔 주기(rewrite)가 같은 주소로 되돌리기를 되풀이한다
const PORT = 3101
const APP_ORIGIN = `http://localhost:${PORT}`
test.use({ baseURL: APP_ORIGIN })
let server: ChildProcess
test.beforeAll(async () => {
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', 'localhost', '-p', String(PORT)], { stdio: 'ignore' })
  await expect.poll(() => fetch(`${APP_ORIGIN}/login`).then(({ ok }) => ok, () => false), { timeout: 60_000 }).toBe(true)
})
test.afterAll(() => void server.kill())

const PATHS = Object.keys(DEMO_TITLES)
/** 다른 화면 안으로 옮겨 가는 주소 */
const MOVED: Record<string, string> = { '/kakao': '/patients' }
/** 화면이 자료를 못 읽었을 때 쓰는 말(lib/errors.ts의 카드는 모두 '오류 번호'를 보인다) */
const BROKEN = /오류 번호|불러오지 못했|읽지 못했|찾지 못했어요/

type Seen = { out: string[]; errors: string[] }

/** 바깥 · /api/로 나간 요청과 콘솔 오류를 모은다 */
function watch(context: BrowserContext): Seen {
  const seen: Seen = { out: [], errors: [] }
  context.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol === 'data:' || url.protocol === 'blob:') return
    if (url.origin !== APP_ORIGIN || url.pathname.startsWith('/api/')) seen.out.push(`${request.method()} ${url.origin}${url.pathname}`)
  })
  context.on('console', (message) => {
    if (message.type() === 'error') seen.errors.push(message.text().slice(0, 200))
  })
  context.on('weberror', (error) => seen.errors.push(String(error.error()).slice(0, 200)))
  return seen
}

async function start(page: Page): Promise<void> {
  await page.goto('/login')
  await page.getByRole('button', { name: '로그인 없이 체험해 보기' }).click()
  await page.waitForURL('**/dashboard')
  await expect(page.getByText('샘플정형외과의원 · 체험판').first()).toBeVisible()
}

/** 읽는 중 표시가 모두 사라질 때까지 */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle')
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('main [aria-busy="true"], main [role="progressbar"]').length), { timeout: 60_000 }).toBe(0)
}

test('AC-14001.2: 로그인 화면의 단추 하나로 바로 대시보드가 열린다', async ({ page, context }) => {
  const seen = watch(context)
  await start(page)
  await settle(page)
  expect(new URL(page.url()).pathname).toBe('/dashboard')
  await expect(page.locator('body')).not.toContainText(BROKEN)
  expect(seen).toEqual({ out: [], errors: [] })
})

test('AC-14008.1 · AC-14003.2: 모든 화면이 오류 없이 열리고 바깥으로 아무것도 나가지 않는다', async ({ page, context }) => {
  test.setTimeout(600_000)
  const seen = watch(context)
  await start(page)
  for (const path of PATHS) {
    await test.step(path, async () => {
      await page.goto(path)
      await settle(page)
      expect.soft(new URL(page.url()).pathname, path).toBe(MOVED[path] ?? path)
      expect.soft(await page.locator('main').innerText(), path).not.toMatch(BROKEN)
    })
  }
  expect(seen).toEqual({ out: [], errors: [] })
})

test('AC-14003.7: 다른 창에서 로그인해 체험 쿠키가 없어지면, 체험 창은 다음 이동 때 새로 열린다', async ({ page, context }) => {
  await start(page)
  await settle(page)
  await context.clearCookies({ name: 'ssk_demo' })
  await page.getByRole('link', { name: '통계', exact: true }).first().click()
  await page.waitForURL('**/login')
  await expect(page.getByRole('button', { name: '로그인 없이 체험해 보기' })).toBeVisible()
})

test('AC-14003.8: 로그인 화면에서 화면 안 이동으로 넘어온 문서에는 체험을 얹지 않고 새로 연다', async ({ page, context }) => {
  await page.goto('/login')
  await page.evaluate(() => Object.assign(window, { before: true }))
  await context.addCookies([{ name: 'ssk_demo', value: '1', url: APP_ORIGIN, secure: true, sameSite: 'Lax' }])
  await page.goto('/dashboard')
  await expect(page.getByText('샘플정형외과의원 · 체험판').first()).toBeVisible()
  expect(await page.evaluate(() => 'before' in window)).toBe(false)
})

test('AC-14001.5: 로그아웃하면 체험이 끝나고 적은 것도 지워진다', async ({ page }) => {
  await start(page)
  await settle(page)
  await page.evaluate(() => sessionStorage.setItem('ssk-demo:probe', '1'))
  await page.getByRole('button', { name: /계정|sample@example\.com/ }).first().click()
  await page.getByRole('menuitem', { name: '로그아웃' }).or(page.getByRole('button', { name: '로그아웃' })).first().click()
  await page.waitForURL('**/login')
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('ssk-demo:')))).toEqual([])
  expect(await page.evaluate(() => document.cookie)).not.toContain('ssk_demo=1')
})
