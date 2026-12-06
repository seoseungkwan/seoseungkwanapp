import { ANIM_CSS } from './anim'

// 받은 파일의 스타일(spec stats-board AC-10022.1 · AC-10022.3 · AC-10022.7, design.md §9 받기 (3), 시안 report.html).
// (1) 지금 문서의 같은 출처 스타일 규칙 글을 모은다(앱 Tailwind · :root 토큰 · next/font 글꼴). body 안 <style>(월간 보고서 · 주차별 인쇄 규칙 등 그 화면 전용)은 담지 않는다.
// (2) 같은 출처 @font-face 주소는 글 안 data: 주소로 바꾸고, 못 읽거나 다른 출처면 그 @font-face를 뺀다. 그 밖의 바깥 url()은 none, @import는 지운다 → 열 때 요청 0.
// (3) 받은 화면 꾸밈(VIEWER_CSS, 색은 토큰 var()만)과 움직임(ANIM_CSS)을 뒤에 붙인다. 인쇄는 보이는 카드만 · 단추와 거르기 줄 없이 · 카드가 쪽 사이에서 안 잘림

export type FontLoader = (url: string) => Promise<string | null>
export type SheetText = { base: string; text: string }

type SheetLike = { href: string | null; ownerNode: unknown; cssRules: ArrayLike<{ cssText: string }> }
type NodeLike = { tagName?: string; parentElement?: NodeLike | null } | null

const URL_RE = /url\(\s*(['"]?)(.*?)\1\s*\)/g
const FONT_FACE_RE = /@font-face\s*\{[^}]*\}/g
const isInline = (url: string) => url.startsWith('data:') || url.startsWith('#')

function insideHead(node: NodeLike): boolean {
  for (let at = node; at; at = at.parentElement ?? null) if (String(at.tagName ?? '').toUpperCase() === 'HEAD') return true
  return false
}

/** 같은 출처 시트의 규칙 글(시트 주소 = 상대 url 기준). head 밖 <style> · 다른 출처 · 규칙을 못 읽는 시트는 건너뛴다 */
export function readSheets(doc: Document): SheetText[] {
  const page = doc.location.href
  const origin = doc.location.origin
  const out: SheetText[] = []
  for (const sheet of Array.from(doc.styleSheets as unknown as ArrayLike<SheetLike>)) {
    const node = sheet.ownerNode as NodeLike
    if (String(node?.tagName ?? '').toUpperCase() === 'STYLE' && !insideHead(node)) continue
    let base = page
    if (sheet.href) {
      try {
        const url = new URL(sheet.href, page)
        if (url.origin !== origin) continue
        base = url.href
      } catch {
        continue
      }
    }
    // <style>은 쓴 글 그대로(규칙 글로 다시 쓰면 빠지는 칸이 있다), 넣기만 한 <style>과 <link> 시트는 규칙 글
    const own = String(node?.tagName ?? '').toUpperCase() === 'STYLE' ? ((node as { textContent?: string | null }).textContent ?? '').trim() : ''
    let text = own
    if (text === '') {
      try {
        text = Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n')
      } catch {
        continue
      }
    }
    if (text !== '') out.push({ base, text })
  }
  return out
}

function resolve(url: string, base: string): URL | null {
  try {
    return new URL(url, base)
  } catch {
    return null
  }
}

/** @font-face 글꼴 주소를 data: 주소로. 다른 출처 · 못 읽은 글꼴의 @font-face는 뺀다 */
export async function inlineFonts(css: string, base: string, load: FontLoader, origin: string): Promise<string> {
  const blocks = [...new Set(css.match(FONT_FACE_RE) ?? [])]
  const done = new Map<string, string>()
  await Promise.all(
    blocks.map(async (block) => {
      const urls = [...block.matchAll(URL_RE)].map((hit) => hit[2]!).filter((url) => !isInline(url))
      const targets = urls.map((url) => resolve(url, base))
      if (targets.some((target) => target === null || target.origin !== origin)) {
        done.set(block, '')
        return
      }
      const datas = await Promise.all(targets.map((target) => load(target!.href).catch(() => null)))
      if (datas.some((data) => data === null || !data.startsWith('data:'))) {
        done.set(block, '')
        return
      }
      let i = 0
      done.set(
        block,
        block.replace(URL_RE, (whole, _quote: string, url: string) => (isInline(url) ? whole : `url("${datas[i++]}")`)),
      )
    }),
  )
  return css.replace(FONT_FACE_RE, (block) => done.get(block) ?? '')
}

/** @import를 지우고, data: 아닌 주소가 남은 @font-face는 빼고, 그 밖의 바깥 url()은 none */
export function cleanCss(css: string): string {
  return css
    .replace(/@import[^;]*;/g, '')
    .replace(FONT_FACE_RE, (block) => ([...block.matchAll(URL_RE)].some((hit) => !isInline(hit[2]!)) ? '' : block))
    .replace(URL_RE, (whole, _quote: string, url: string) => (isInline(url) ? whole : 'none'))
}

// 받은 화면 꾸밈(시안 report.html의 cover · ctl · rbody · rfoot · 칩 · 카드 고르기 · 알림). 색은 globals.css 토큰 var()만
export const VIEWER_CSS = `
:where(:root) { --font-pretendard: 'Pretendard'; }
body { margin: 0; background: var(--st-canvas); color: var(--ink); }
#board-root { min-height: 100vh; background: var(--st-canvas); font-family: var(--font-ui, system-ui, sans-serif); font-size: 14px; line-height: 22px; word-break: keep-all; font-variant-numeric: tabular-nums; }
#board-root [hidden] { display: none !important; }
.bv-cover { background: var(--surface); border-bottom: 1px solid var(--st-line); }
.bv-cover-in { max-width: 1280px; margin: 0 auto; padding: 28px 24px 22px; display: grid; grid-template-columns: minmax(0, 1fr) 460px; gap: 16px 40px; align-items: end; }
.bv-clinic { margin: 0; font-size: 14px; font-weight: 600; color: var(--st-ink-2); }
.bv-cover h1 { margin: 6px 0 0; font-size: 30px; line-height: 40px; font-weight: 700; color: var(--st-ink); letter-spacing: -0.01em; }
.bv-meta { margin: 8px 0 0; display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13.5px; color: var(--st-ink-2); }
.bv-meta b { font-weight: 600; color: var(--st-ink); }
.bv-saved { display: inline-flex; align-items: center; gap: 4px; padding: 0 9px; border-radius: 999px; background: var(--positive-soft); color: var(--positive); font-size: 12.5px; font-weight: 600; }
.bv-tag { display: inline-flex; align-items: center; padding: 0 10px; border-radius: 999px; background: var(--accent-soft); color: var(--accent-strong); font-size: 12.5px; font-weight: 600; white-space: nowrap; }
.bv-key { padding: 14px 18px; border-radius: var(--st-r); background: var(--surface); box-shadow: var(--st-card-shadow); border: 1px solid var(--st-line); }
.bv-key h2 { margin: 0 0 6px; font-size: 12.5px; font-weight: 600; color: var(--st-muted); }
.bv-key ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; }
.bv-key li { display: flex; gap: 8px; font-size: 14px; line-height: 22px; color: var(--st-ink-2); }
.bv-key li::before { content: ""; flex: none; width: 5px; height: 5px; margin-top: 9px; border-radius: 50%; background: var(--accent); }
.bv-key b { font-weight: 600; color: var(--st-ink); }
.bv-filt { color: var(--accent-strong); }
.bv-good { color: var(--positive); font-weight: 600; }
.bv-bad { color: var(--negative); font-weight: 600; }
.bv-flat { color: var(--st-ink-2); font-weight: 600; }
.bv-ctl { position: sticky; top: 0; z-index: 20; background: var(--st-canvas); border-bottom: 1px solid var(--st-line); }
.bv-ctl-in { max-width: 1280px; margin: 0 auto; padding: 10px 24px; display: grid; gap: 8px; }
.bv-ctl-1, .bv-ctl-2 { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.bv-lab { font-size: 12.5px; font-weight: 600; color: var(--st-muted); }
.bv-sep { width: 1px; height: 22px; margin: 0 2px; background: var(--st-line-2); }
.bv-sp { flex: 1; }
.bv-sel { height: 32px; padding: 0 8px; border: 1px solid var(--line-strong); border-radius: var(--radius-control, 4px); background: var(--surface); color: var(--ink-2); font: inherit; font-size: 13px; font-weight: 500; }
.bv-sel.bv-on { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
.bv-seg { display: inline-flex; flex: none; overflow: clip; border: 1px solid var(--line-strong); border-radius: 4px; background: var(--surface); }
.bv-seg button { height: 30px; padding: 0 12px; border: 0; border-left: 1px solid var(--line-strong); background: none; color: var(--ink-2); font: inherit; font-size: 13px; font-weight: 500; white-space: nowrap; cursor: pointer; }
.bv-seg button:first-child { border-left: 0; }
.bv-seg button:hover { background: var(--canvas); }
.bv-seg button[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
.bv-codeq { display: inline-flex; align-items: center; gap: 6px; height: 32px; width: 170px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 4px; background: var(--surface); color: var(--muted); }
.bv-codeq input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; color: var(--ink); font: inherit; font-size: 12.5px; }
.bv-btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: 4px; background: var(--surface); color: var(--ink); font: inherit; font-size: 13px; font-weight: 500; white-space: nowrap; cursor: pointer; }
.bv-btn:hover { background: var(--canvas); }
.bv-tbtn { height: 32px; padding: 0 4px; border: 0; background: none; color: var(--accent); font: inherit; font-size: 13px; font-weight: 500; cursor: pointer; }
.bv-tbtn:hover { text-decoration: underline; text-underline-offset: 3px; }
.bv-chip { height: 28px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 999px; background: var(--surface); color: var(--st-ink-2); font: inherit; font-size: 12.5px; font-weight: 500; white-space: nowrap; cursor: pointer; }
.bv-chip span { margin-left: 4px; font-size: 11.5px; color: var(--st-muted); }
.bv-chip:hover { border-color: var(--st-ink-2); }
.bv-chip[aria-pressed="true"] { border-color: var(--st-ink); background: var(--st-ink); color: var(--surface); }
.bv-chip[aria-pressed="true"] span { color: var(--st-line-2); }
.bv-chip.bv-tpl { border-style: dashed; }
.bv-chip.bv-tpl[aria-pressed="true"] { border-style: solid; }
.bv-counter b { margin: 0 1px 0 3px; font-weight: 600; color: var(--st-ink); }
.bv-pop-wrap { position: relative; }
.bv-pop { position: absolute; top: calc(100% + 6px); right: 0; z-index: 30; width: 360px; max-height: 60vh; overflow-y: auto; padding: 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); box-shadow: var(--shadow-float, var(--st-card-shadow)); }
.bv-pop h4 { margin: 0; padding: 8px 8px 4px; font-size: 12px; font-weight: 600; color: var(--st-muted); }
.bv-pop label { display: flex; align-items: center; gap: 8px; min-height: 28px; padding: 0 8px; border-radius: 6px; font-size: 13px; color: var(--st-ink-2); cursor: pointer; }
.bv-pop label:hover { background: var(--st-canvas); }
.bv-pop input { accent-color: var(--accent); }
.bv-body { max-width: 1280px; margin: 0 auto; padding: 8px 24px 48px; }
.bv-tab { margin-top: 28px; }
.bv-tab-h { display: flex; align-items: baseline; gap: 10px; padding-bottom: 8px; border-bottom: 2px solid var(--st-ink); }
.bv-tab-h h2 { margin: 0; font-size: 20px; line-height: 28px; font-weight: 700; color: var(--st-ink); }
.bv-tab-h span { font-size: 12.5px; color: var(--st-muted); }
.bv-grp { margin-top: 18px; }
.bv-grp-h { margin: 0 0 10px; font-size: 14.5px; line-height: 22px; font-weight: 600; color: var(--st-ink-2); }
.bv-row { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
.bv-row.bv-row2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.bv-row + .bv-row { margin-top: 16px; }
[data-anim-card] { min-width: 0; }
.bv-empty { margin-top: 32px; padding: 48px; border: 1px dashed var(--st-line-2); border-radius: var(--st-r); text-align: center; color: var(--st-muted); }
.bv-foot { max-width: 1280px; margin: 0 auto; padding: 0 24px 40px; font-size: 12.5px; line-height: 20px; color: var(--st-muted); }
.bv-foot p { margin: 0; }
.bv-foot p + p { margin-top: 2px; }
.bv-toast { position: fixed; left: 50%; bottom: 28px; z-index: 50; transform: translateX(-50%); max-width: 640px; padding: 10px 16px; border-radius: 8px; background: var(--st-ink); color: var(--surface); font-size: 13.5px; line-height: 20px; box-shadow: var(--st-card-shadow); }
.bv-bad-file { max-width: 640px; margin: 64px auto; padding: 24px; border: 1px dashed var(--st-line-2); border-radius: var(--st-r); color: var(--st-ink-2); text-align: center; }
@media print {
  @page { size: A4 portrait; margin: 12mm 10mm; }
  body, #board-root { background: var(--surface); }
  .bv-ctl, .acts, .bv-noprint, .bv-toast, .bv-pop { display: none !important; }
  .bv-cover { border-bottom: 2px solid var(--st-ink); }
  .bv-cover-in { padding: 0 0 12px; grid-template-columns: 1fr; gap: 10px; }
  .bv-cover h1 { font-size: 24px; line-height: 32px; }
  .bv-key { box-shadow: none; }
  .bv-body, .bv-foot { max-width: none; padding-left: 0; padding-right: 0; }
  .bv-tab { margin-top: 18px; }
  .bv-tab-h, .bv-grp-h { break-after: avoid; }
  .bv-row { gap: 10px; }
  .bv-row + .bv-row { margin-top: 10px; }
  [data-anim-card] { break-inside: avoid; }
  [data-anim-card] article { box-shadow: none; border: 1px solid var(--st-line-2); }
}
`

/** 앱 규칙 + 받은 화면 꾸밈 + 움직임 */
export function boardCss(appCss: string): string {
  return `${appCss}\n${VIEWER_CSS}\n${ANIM_CSS}`
}

/** 지금 문서의 같은 출처 규칙(글꼴은 data:, fonts false면 글꼴 규칙 없이) + 받은 화면 꾸밈 + 움직임 */
export async function exportCss(doc: Document, load: FontLoader, opts: { fonts?: boolean } = {}): Promise<string> {
  const fonts = opts.fonts !== false
  const origin = doc.location.origin
  const parts = await Promise.all(readSheets(doc).map((sheet) => (fonts ? inlineFonts(sheet.text, sheet.base, load, origin) : Promise.resolve(sheet.text))))
  return boardCss(cleanCss(parts.join('\n')))
}
