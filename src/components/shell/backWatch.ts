// 안드로이드 뒤로 가기를 '열린 창 닫기'로 바꾼다 (specs/phone-app REQ-19304, design.md 4절).
// 크롬의 CloseWatcher(126부터): 살아 있는 지킴이가 있으면 뒤로 가기가 앞 화면으로 가지 않고 지킴이의 close로 온다. 주소 기록은 건드리지 않아 화면 이동과 부딪히지 않는다.
// 창이 하나라도 보이면 지킴이 하나를 두고, 없으면 거둔다. close가 오면 맨 위 창에 Esc 신호를 보낸다 → 창마다 이미 있는 규칙(저장 중이면 안 닫힘 · 적던 것 묻기)이 그대로다.
// 창에 data-back-close 단추가 있으면 Esc 대신 그 단추를 누른다(Esc를 일부러 듣지 않는 창). React를 쓰지 않는다

type Watcher = { onclose: (() => void) | null; destroy: () => void }
type WatcherClass = new () => Watcher

/** 진짜 Esc 글쇠를 누르면 창도, 크롬의 지킴이도 함께 받는다. 이 시간 안의 close는 같은 누름이라 버린다 */
const SAME_PRESS_MS = 50

/** 이 기기에서 쓸 지킴이. 마우스를 쓰는 기기이거나 이 기능이 없으면 null(아무것도 하지 않는다) */
export function watcherClass(): WatcherClass | null {
  const made = (globalThis as { CloseWatcher?: WatcherClass }).CloseWatcher
  if (typeof made !== 'function' || typeof window.matchMedia !== 'function') return null
  return window.matchMedia('(pointer: coarse)').matches ? made : null
}

const visible = (el: HTMLElement) => (typeof el.checkVisibility === 'function' ? el.checkVisibility() : el.closest('[hidden]') === null)

/** 창 가운데를 짚었을 때 그 창이 나오는가(다른 창에 덮이지 않았는가) */
function onTop(el: HTMLElement): boolean {
  if (typeof document.elementFromPoint !== 'function') return true
  const box = el.getBoundingClientRect()
  const x = Math.min(Math.max(box.left + box.width / 2, 0), window.innerWidth - 1)
  const y = Math.min(Math.max(box.top + box.height / 2, 0), window.innerHeight - 1)
  return el.contains(document.elementFromPoint(x, y))
}

/** 맨 위 창: 뒤에 그려진 것부터 보아 덮이지 않은 첫 창. 가릴 수 없으면 맨 뒤 것 */
export function topDialog(): HTMLElement | null {
  const open = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]')).filter(visible).reverse()
  return open.find(onTop) ?? open[0] ?? null
}

/** 맨 위 창을 닫아 달라고 한다 */
export function askToClose(dialog: HTMLElement): void {
  const button = dialog.querySelector<HTMLButtonElement>('[data-back-close]')
  const active = document.activeElement
  const inside = active !== null && dialog.contains(active) ? active : null
  if (button !== null) {
    // 손가락으로 [닫기]를 누르면 적던 칸이 먼저 초점을 잃고, 초점을 잃을 때 저장하는 칸(급여 조정 금액 · 까닭)이 있다 → 같은 차례로 한다
    if (inside instanceof HTMLElement) inside.blur()
    button.click() // 막힌(disabled) 단추는 click()해도 눌리지 않는다
    return
  }
  const target = inside ?? dialog
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
}

/** 창을 지켜보기 시작한다. 돌려주는 함수로 멈춘다 */
export function watchBack(Made: WatcherClass): () => void {
  let watcher: Watcher | null = null
  let frame = 0
  let realEscAt = -Infinity

  const arm = () => {
    const next = new Made()
    next.onclose = () => {
      watcher = null
      // 먼저 다시 지킨다: 닫히지 않는 창(저장 중)에서 바로 또 눌러도 앞 화면으로 넘어가지 않게. 창이 다 닫히면 sync가 거둔다
      const top = topDialog()
      if (top !== null) {
        arm()
        if (performance.now() - realEscAt > SAME_PRESS_MS) askToClose(top)
      }
      later()
    }
    watcher = next
  }
  const sync = () => {
    frame = 0
    const open = topDialog() !== null
    if (open && watcher === null) arm()
    else if (!open && watcher !== null) {
      watcher.onclose = null
      watcher.destroy()
      watcher = null
    }
  }
  const later = () => {
    if (frame === 0) frame = requestAnimationFrame(sync)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.isTrusted && event.key === 'Escape') realEscAt = performance.now()
  }

  const seen = new MutationObserver(later)
  seen.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'role'] })
  document.addEventListener('keydown', onKey, true)
  later()
  return () => {
    seen.disconnect()
    document.removeEventListener('keydown', onKey, true)
    cancelAnimationFrame(frame)
    if (watcher !== null) {
      watcher.onclose = null
      watcher.destroy()
    }
  }
}
