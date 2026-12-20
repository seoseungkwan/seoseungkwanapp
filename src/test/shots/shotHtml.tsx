import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const HTML_DIR = join(process.cwd(), 'e2e', '.ui-glow-shots')
/** 앱 뿌리(src/app/layout.tsx)의 <html lang="ko" class={글꼴 변수}>. 글꼴 변수 class 이름은 빌드가 정하므로 e2e가 빌드한 CSS에서 찾아 바꾼다 */
export const FONT_CLASS = '__ui_glow_font__'
/** e2e가 빌드한 CSS(<style>)로 바꾸는 자리 */
export const CSS_SLOT = '<!--ui-glow-css-->'
/** React가 속성이 아니라 DOM 값으로만 쥔 입력 상태(고른 칸 · 체크 · 적은 글)를 속성으로 옮긴다 — innerHTML에 남게 */
function freezeForms() {
  for (const option of document.querySelectorAll('option')) option.toggleAttribute('selected', option.selected)
  for (const input of document.querySelectorAll('input')) {
    if (input.type === 'checkbox' || input.type === 'radio') input.toggleAttribute('checked', input.checked)
    else if (input.type !== 'file') input.setAttribute('value', input.value)
  }
  for (const area of document.querySelectorAll('textarea')) area.textContent = area.value
}
export function writeShot(name: string) {
  freezeForms()
  mkdirSync(HTML_DIR, { recursive: true })
  const html = `<!doctype html><html lang="ko" class="${FONT_CLASS}"><head><meta charset="utf-8"><title>${name}</title>${CSS_SLOT}</head><body>${document.body.innerHTML}</body></html>`
  writeFileSync(join(HTML_DIR, `${name}.html`), html)
}
