// 사진 훑기 틀 — 체험판이 막는 관리자 · 입지 분석 · 컨설팅 (spec ui-glow TASK-15 · AC-17119.1, design.md '결정과 트레이드오프' 사진 훑기 틀).
// src/test/shots/*.shots.test.tsx(Vitest · jsdom)가 지어낸 자료로 그린 화면 DOM을 test-results/ui-glow-shots/<이름>.html로 쓰고,
// 이 시험이 그 HTML에 빌드한 CSS(.next/static/css/*.css)를 <style>로 붙여 page.setContent로 연 뒤 1440 폭 전체 페이지 사진을 찍는다.
// 앱 길 · 로그인 · CSP · 체험판 막는 목록은 건드리지 않는다. HTML에는 스크립트가 없다(그린 뒤의 DOM 그대로)
//
// 돌리기(차례대로):
//   1) NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3199 NEXT_PUBLIC_SUPABASE_ANON_KEY=demo npm run build   (e2e/config.ts의 webServer가 next start로 같이 뜬다)
//   2) npx vitest run src/test/shots
//   3) npx playwright test e2e/uiGlowShots.spec.ts --output=test-results/pw
//      Playwright는 시작할 때 출력 폴더(기본 test-results)를 통째로 비운다 → 1)·2)가 쓴 HTML이 지워지지 않게 --output을 그 아래 다른 폴더로 준다
//   이 PC처럼 Playwright 크로뮴이 없으면 UI_GLOW_SHOTS_CHANNEL=msedge를 준다(설정 파일은 그대로, 이 시험만 엣지로 연다)
// 사진: test-results/ui-glow-shots/<이름>-1440.png, 넘침 기록: test-results/ui-glow-shots/shots-1440.json
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { expect, test } from '@playwright/test'

const ROOT = process.cwd()
const SHOT_DIR = join(ROOT, 'test-results', 'ui-glow-shots')
const CSS_DIR = join(ROOT, '.next', 'static', 'css')
const MEDIA_DIR = join(ROOT, '.next', 'static', 'media')
/** src/test/shots가 <html class>에 둔 자리 — 빌드가 정한 글꼴 변수 class로 바꾼다(src/app/layout.tsx의 pretendard.variable) */
const FONT_CLASS = '__ui_glow_font__'
/** src/test/shots가 <head>에 둔 자리 — 빌드한 CSS로 바꾼다 */
const CSS_SLOT = '<!--ui-glow-css-->'
const WIDTH = 1440
const MIME: Record<string, string> = { '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp' }

const channel = process.env.UI_GLOW_SHOTS_CHANNEL
test.use({ viewport: { width: WIDTH, height: 900 }, ...(channel ? { channel } : {}) })

const htmlNames = () => (existsSync(SHOT_DIR) ? readdirSync(SHOT_DIR).filter((name) => name.endsWith('.html')).sort() : [])

/**
 * 빌드한 CSS 전부. 차례는 앱과 같게 글꼴(next/font) → globals.css(Tailwind 층) → 나머지(CSS Modules, 이름이 묶여 서로 겹치지 않음).
 * 글꼴 파일 주소(/_next/static/media/…)는 setContent(about:blank)에서 풀리지 않는다 → 파일을 data: 주소로 바꿔 넣는다
 */
function builtCss(): { css: string; fontClass: string } {
  if (!existsSync(CSS_DIR)) throw new Error(`빌드한 CSS가 없어요(${CSS_DIR}). 먼저 파일 맨 위 1)의 npm run build를 돌려 주세요`)
  const files = readdirSync(CSS_DIR).filter((name) => name.endsWith('.css')).sort()
  const texts = files.map((name) => readFileSync(join(CSS_DIR, name), 'utf8'))
  const rank = (text: string) => (/--font-pretendard/.test(text) && /@font-face/.test(text) ? 0 : /@layer theme/.test(text) ? 1 : 2)
  const ordered = texts.map((text, at) => ({ text, at })).sort((a, b) => rank(a.text) - rank(b.text) || a.at - b.at).map(({ text }) => text)
  if (!ordered.some((text) => rank(text) === 1)) throw new Error('빌드한 CSS에 globals.css(@layer theme)가 없어요. npm run build를 다시 돌려 주세요')
  const fontClass = ordered.join('\n').match(/\.(__variable_[\w-]+)\{[^}]*--font-pretendard/)?.[1]
  if (!fontClass) throw new Error('빌드한 CSS에서 글꼴 변수 class(--font-pretendard)를 찾지 못했어요')
  const css = ordered
    .join('\n')
    .replace(/url\(\/_next\/static\/media\/([^)"']+)\)/g, (whole, file: string) => {
      const path = join(MEDIA_DIR, file)
      const mime = MIME[extname(file)]
      return existsSync(path) && mime ? `url(data:${mime};base64,${readFileSync(path).toString('base64')})` : whole
    })
  return { css, fontClass }
}

test('AC-17119.1: 체험판이 막는 관리자 · 입지 분석 · 컨설팅 화면을 1440 폭으로 찍는다(움직임 줄이기 켬)', async ({ page }) => {
  test.setTimeout(300_000)
  const names = htmlNames()
  expect(names, `찍을 HTML이 없어요(${SHOT_DIR}). 먼저 파일 맨 위 2)의 npx vitest run src/test/shots를 돌리고, 3)처럼 --output=test-results/pw를 주어 돌려 주세요`).not.toEqual([])
  const { css, fontClass } = builtCss()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 200)))
  const seen: { name: string; scrollWidth: number; overflow: boolean; height: number }[] = []
  for (const file of names) {
    const name = file.replace(/\.html$/, '')
    await test.step(name, async () => {
      const raw = readFileSync(join(SHOT_DIR, file), 'utf8')
      expect(raw, `${file}: 글꼴 · CSS 자리가 없어요(src/test/shots가 쓴 HTML인지 보세요)`).toContain(CSS_SLOT)
      const html = raw.replace(CSS_SLOT, `<style>${css}</style>`).replace(`class="${FONT_CLASS}"`, `class="${fontClass}"`)
      await page.setContent(html, { waitUntil: 'load' })
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      // jsdom은 너비를 0으로 재서 의원 비교 표(StatsTable)의 --cw가 0px로 굳어 있다 → 화면이 하던 대로 여기서 다시 잰다
      await page.evaluate(() => {
        for (const box of document.querySelectorAll<HTMLElement>('[style*="--cw"]')) box.style.setProperty('--cw', `${box.clientWidth}px`)
      })
      const size = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, fonts: [...document.fonts].filter((face) => face.status === 'loaded').length }))
      expect.soft(size.fonts, `${name}: Pretendard 글꼴이 하나도 안 읽혔어요`).toBeGreaterThan(0)
      seen.push({ name, scrollWidth: size.scrollWidth, overflow: size.scrollWidth > WIDTH, height: size.height })
      await page.screenshot({ path: join(SHOT_DIR, `${name}-${WIDTH}.png`), fullPage: true, animations: 'disabled' })
    })
  }
  writeFileSync(join(SHOT_DIR, `shots-${WIDTH}.json`), `${JSON.stringify(seen, null, 2)}\n`)
  for (const one of seen) console.log(`${one.name}: 폭 ${one.scrollWidth}px${one.overflow ? ' — 가로로 넘침' : ''} · 높이 ${one.height}px`)
  expect(errors).toEqual([])
})
