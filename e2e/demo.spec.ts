// 체험판을 진짜 브라우저로 걷는다(specs/demo TASK-10). 로그인 계정이 필요 없다 — 로그인 화면의 단추만 누른다.
// 돌리기: NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3199 NEXT_PUBLIC_SUPABASE_ANON_KEY=demo 를 준 채로 next build 뒤 npx playwright test e2e/demo.spec.ts
// 체험 틀은 보일 탭 목록(demo_tabs)을 서버에서 읽는다(AC-14009.5). 저장소 주소는 빌드할 때 박히므로 이 주소로 빌드한 때만 돈다 — 아래 작은 가짜 저장소가 그 표 하나만 답한다.
// 진짜 저장소로 빌드한 npm run e2e에서는 건너뛴다: 주 관리자가 탭을 하나만 꺼도 '모든 화면이 열린다'가 떨어진다
import { spawn, type ChildProcess } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { DEMO_TITLES } from '../src/components/demo/paths'
import { DEMO_TAB_MENU } from '../src/components/shell/demoTabs'

// 이 시험만 localhost로 띄운 서버를 쓴다: Next가 127.0.0.1을 localhost로 바꿔 적어, 127.0.0.1로 띄우면 middleware의 주소 바꿔 주기(rewrite)가 같은 주소로 되돌리기를 되풀이한다
const PORT = 3101
const APP_ORIGIN = `http://localhost:${PORT}`
test.use({ baseURL: APP_ORIGIN })
const FAKE_PORT = 3199
const FAKE_STORE = `http://127.0.0.1:${FAKE_PORT}`
test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== FAKE_STORE, `체험판 시험은 저장소 주소를 ${FAKE_STORE}로 빌드한 때만 돈다(파일 맨 위)`)

let server: ChildProcess
let store: Server
/** 주 관리자가 꺼 둔 탭. null이면 저장소가 고장 났다 */
let off: string[] | null = []
/** 체험 틀이 저장소에 물은 것 */
const asked: string[] = []
test.beforeEach(() => {
  off = []
})
test.beforeAll(async () => {
  store = createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`)
    response.writeHead(off === null ? 500 : 200, { 'content-type': 'application/json' })
    response.end(JSON.stringify(off === null ? { message: 'down' } : DEMO_TAB_MENU.map(({ path }) => ({ path, shown: !off?.includes(path) }))))
  })
  await new Promise<void>((done) => store.listen(FAKE_PORT, '127.0.0.1', done))
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', 'localhost', '-p', String(PORT)], { stdio: 'ignore' })
  await expect.poll(() => fetch(`${APP_ORIGIN}/login`).then(({ ok }) => ok, () => false), { timeout: 60_000 }).toBe(true)
})
test.afterAll(() => {
  server?.kill()
  store?.close()
})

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

test('AC-14005.1: 통계 보고서를 HTML로 받으면 열어 볼 수 있는 한 장이 나온다', async ({ page }) => {
  await start(page)
  test.setTimeout(120_000)
  await page.goto('/stats')
  await settle(page)
  await page.getByRole('tab', { name: /^보고/ }).click()
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: 'HTML로 받기' }).first().click()])
  const html = await readFile(await file.path(), 'utf8')
  expect(file.suggestedFilename()).toMatch(/\.html$/)
  // 보는 프로그램(board-viewer.js)이 통째로 들어 있다. 없는 화면의 HTML이 끼어들면 <html>이 둘이 된다
  expect(html.match(/<html/g)).toHaveLength(1)
  expect(html.length).toBeGreaterThan(400_000)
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
  // 이 창은 로그인 화면 문서 그대로인데, 다른 창에서 체험을 시작한 것과 같다
  await page.evaluate(() => Object.assign(window, { before: true }))
  await context.addCookies([{ name: 'ssk_demo', value: '1', url: APP_ORIGIN, secure: true, sameSite: 'Lax' }])
  // 주소를 새로 여는 것이 아니라 Next의 화면 안 이동이다(앱의 <Link>와 같은 길)
  await page.evaluate(() => (window as unknown as { next: { router: { push(path: string): void } } }).next.router.push('/dashboard'))
  // 위 띠의 병원 이름을 본다. 화면 전체에서 찾으면 새로 열리기 직전의 옛 문서에서 Next의 화면 읽기용 알림(next-route-announcer)이 읽는 탭 이름에 걸린다
  await expect(page.getByRole('banner').getByText('샘플정형외과의원 · 체험판').first()).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/dashboard')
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

test('AC-14009.5: 주 관리자가 끈 탭은 메뉴 · 목차에 없고 주소로 들어와도 대시보드로 간다. 켜면 다음에 여는 때부터 다시 보인다', async ({ page }) => {
  const link = (name: string) => page.getByRole('navigation', { name: '메뉴' }).getByRole('link', { name, exact: true })
  off = ['/stats', '/announce', '/library']
  await start(page)
  await settle(page)
  await expect(link('청구')).toHaveCount(1)
  await expect(link('통계')).toHaveCount(0)
  // 공지사항은 탭 띠의 공지 자리 안에 있다(tab-tidy AC-16902.1) — 끄면 공지 자리는 고시·공지(/notices)로만 가고 /announce 링크가 없다
  await expect(page.getByRole('navigation', { name: '메뉴' }).locator('a:has(> span[data-label="공지"])')).toHaveAttribute('href', '/notices')
  await expect(page.getByRole('navigation', { name: '메뉴' }).locator('a[href="/announce"]')).toHaveCount(0)
  await expect(page.getByRole('list', { name: '기능', exact: true }).locator('a[href="/stats"]')).toHaveCount(0)
  await page.getByRole('button', { name: /^더보기/ }).click()
  await expect(link('서식')).toHaveCount(1)
  await expect(link('자료실')).toHaveCount(0)
  for (const path of off) {
    await page.goto(path)
    await page.waitForURL('**/dashboard')
  }
  off = []
  await page.goto('/stats')
  await settle(page)
  expect(new URL(page.url()).pathname).toBe('/stats')
  await expect(link('통계')).toHaveCount(1)
  // 체험 틀이 저장소에 묻는 것은 이 표의 두 칸뿐이다(AC-14001.3)
  expect([...new Set(asked)]).toEqual(['GET /rest/v1/demo_tabs?select=path%2Cshown'])
})

test('AC-14009.6: 목록을 못 읽으면 탭을 모두 보이는 대신 오류 화면이다', async ({ page }) => {
  off = null
  await page.goto('/login')
  await page.getByRole('button', { name: '로그인 없이 체험해 보기' }).click()
  await expect(page.getByText('E-PAGE-FAILED')).toBeVisible()
  await expect(page.getByRole('navigation', { name: '메뉴' })).toHaveCount(0)
})
