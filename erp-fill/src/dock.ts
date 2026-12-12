// ERP 화면 오른쪽 아래 안내 틀(spec erp-tab design.md 6-3). 몸통은 rangeView.ts가 그린다
// - 닫힌 그림자 뿌리라 ERP 화면 쪽 프로그램이 안내 속(단추 · 글)에 닿지 못하고, ERP 모양과 서로 섞이지 않는다
// - 모양은 feat-erp-pick 갈래 panel.ts의 안내 모양 중 쓰는 것만(토큰 값은 docs/UI_GUIDE.md). PC 화면만 만든다
import type { RangeAction, RangeView } from './rangeTypes'
import { RANGE_TEXT, renderRange } from './rangeView'

export const HOST_ID = 'erp-fill-host'

// z-index는 ERP 화면 위에 보이도록 높게 둔다
const CSS = `
:host{all:initial}
*{box-sizing:border-box;margin:0;padding:0}
[hidden]{display:none !important}
ul{list-style:none}
.dock{--surface:#FFFFFF;--canvas:#F7F8FA;--line:#E5E7EB;--line-strong:#D1D5DB;--muted:#6B7280;--ink-2:#374151;--ink:#111827;
--accent:#2563EB;--accent-strong:#1D4ED8;--negative:#C2410C;--warning:#B45309;--warning-soft:#FDF4E3;--ok:#15803D;--r-control:4px;--r-float:8px;
--shadow-float:0 8px 24px rgba(17,24,39,.14),0 1px 3px rgba(17,24,39,.08);
position:fixed;right:24px;bottom:24px;z-index:2147483000;max-width:calc(100vw - 48px);
font-family:'Pretendard','Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif;color:var(--ink);font-size:14px;line-height:22px;font-variant-numeric:tabular-nums;text-align:left}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.panel{width:440px;max-width:100%;max-height:calc(100vh - 48px);overflow-x:hidden;overflow-y:auto;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-float);box-shadow:var(--shadow-float);color:var(--ink-2);word-break:keep-all;overflow-wrap:anywhere}
.panel::-webkit-scrollbar{width:10px}
.panel::-webkit-scrollbar-track{background:transparent}
.panel::-webkit-scrollbar-thumb{background:#C4C9D2;border-radius:5px;border:2px solid #FFFFFF}
.panel::-webkit-scrollbar-thumb:hover{background:#9CA3AF}
.ph{display:flex;justify-content:space-between;align-items:center;min-height:42px;padding:10px 12px 0 18px}
.pt{font-size:12px;font-weight:500;color:var(--muted)}
.x{width:32px;height:32px;border-radius:var(--r-control);color:var(--muted);font-size:18px}
.x:hover{background:var(--canvas)}
.pb{padding:4px 18px 16px;display:flex;flex-direction:column;gap:12px}
.lead{font-size:15px;line-height:23px;font-weight:600;color:var(--ink)}
.small{font-size:13px;line-height:20px;color:var(--muted)}
.check{display:flex;flex-direction:column;gap:2px;background:var(--canvas);border:1px solid var(--line);border-radius:var(--r-control);padding:10px 12px}
.check b{color:var(--ink);font-weight:600}
.check .small{margin-top:2px}
.warns{display:flex;flex-direction:column;gap:8px;background:var(--warning-soft);border-radius:var(--r-control);padding:10px 12px}
.warns li{display:flex;gap:8px;align-items:flex-start}
.warns li::before{content:'!';flex:none;display:inline-flex;justify-content:center;align-items:center;width:18px;height:18px;margin-top:2px;border-radius:50%;background:var(--warning);color:#fff;font-size:12px;font-weight:600}
.prog{height:10px;background:var(--line);border-radius:5px;overflow:hidden}
.prog i{display:block;height:100%;background:var(--accent)}
.ok{color:var(--ok);font-weight:600}
.bad{color:var(--negative);font-weight:600}
.fails{display:flex;flex-direction:column;gap:2px;padding-left:12px}
.acts{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;position:sticky;bottom:0;z-index:1;background:var(--surface);border-top:1px solid var(--line);margin:0 -18px -16px;padding:10px 18px 16px}
.btn{display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 14px;border-radius:var(--r-control);font-weight:500;white-space:nowrap}
.btn-2{border:1px solid var(--line-strong);background:var(--surface);color:var(--ink)}
.btn-2:hover{background:var(--canvas)}
.btn-2:disabled{color:var(--muted);cursor:default}
.btn-1{background:var(--accent);color:var(--surface);font-weight:600}
.btn-1:hover{background:var(--accent-strong)}
`

/** ×가 없는 안내: 살펴보는 중([그만두기]로) · 채우는 중([멈추기]로) */
const NO_CROSS: ReadonlySet<RangeView['kind']> = new Set(['scanning', 'running'])

/**
 * Esc로 닫아도 되는 안내인가. 로그인 · 다른 화면에서 사람이 ERP에 누른 Esc나, 떠 있는 ERP 안내 창을 닫으려는 Esc로
 * 쪽지까지 버리지 않게 그때는 ×로만 닫는다
 */
function escapable(view: RangeView): boolean {
  if (view.kind === 'blocked') return view.block.kind !== 'dialog'
  return view.kind === 'confirm' || view.kind === 'stopped' || view.kind === 'end'
}

export type Dock = {
  /** 안내를 바꿔 보인다 */
  show(view: RangeView): void
  hide(): void
  /** ERP 화면에 붙인다(이미 붙어 있으면 그대로). ERP가 화면을 다시 그리며 떼었으면 다시 붙는다 */
  attach(): void
  /** 떼고 키 듣기도 끝낸다 */
  remove(): void
}

export function createDock(doc: Document, onAction: (action: RangeAction) => void): Dock {
  const make = (tag: string, name = '') => {
    const node = doc.createElement(tag)
    if (name) node.className = name
    return node
  }
  const host = make('div')
  host.id = HOST_ID
  const root = host.attachShadow({ mode: 'closed' })
  const style = make('style')
  style.textContent = CSS
  const title = make('span', 'pt')
  const cross = make('button', 'x')
  cross.setAttribute('type', 'button')
  cross.setAttribute('aria-label', RANGE_TEXT.close)
  cross.textContent = '×'
  const head = make('div', 'ph')
  head.append(title, cross)
  const body = make('div', 'pb')
  const panel = make('div', 'panel')
  panel.setAttribute('role', 'status')
  panel.append(head, body)
  panel.hidden = true
  const dock = make('div', 'dock')
  dock.append(panel)
  root.append(style, dock)

  /** 지금 보이는 안내(없으면 null) */
  let shown: RangeView | null = null
  cross.addEventListener('click', () => {
    if (shown && !NO_CROSS.has(shown.kind)) onAction({ kind: 'close' })
  })
  // ERP 쪽 키 처리는 그대로 받게 preventDefault·stopPropagation 하지 않는다
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && shown && escapable(shown)) onAction({ kind: 'close' })
  }
  doc.addEventListener('keydown', onKey)

  return {
    show(view) {
      shown = view
      title.textContent = RANGE_TEXT.head[view.kind]
      cross.hidden = NO_CROSS.has(view.kind)
      // 몸통 자식(굵은 줄 … 단추 줄)을 안내 틀(.pb)로 옮긴다: 간격 · 스크롤 · 늘 보이는 단추 줄 규칙이 그대로 선다
      body.replaceChildren(...renderRange(doc, view, onAction).childNodes)
      panel.hidden = false
    },
    hide() {
      shown = null
      panel.hidden = true
    },
    attach() {
      if (!host.isConnected) doc.body.append(host)
    },
    remove() {
      shown = null
      doc.removeEventListener('keydown', onKey)
      host.remove()
    },
  }
}
