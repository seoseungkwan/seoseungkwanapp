// ERP 마감일지 화면에서 칸을 찾아 값을 넣는다(spec erp-tab AC-11417.3 · 11417.4, design.md 6-3).
// feat-erp-pick 갈래의 fill.ts에서 찾기 · 넣기만 옮겼다(되돌리기 · 빈 칸만 넣기 · 미리 세기는 옮기지 않음)
// - 칸에는 name·id가 없어 구역·묶음 제목 + 줄 이름 + 열 머리 / label 글자로 찾는다. 글자는 앞뒤 공백과 '자동'·'업로드 시 생략 가능'·
//   '치료사별 입력' · '진료과별 입력' 표시를 떼고 똑같을 때만 맞다고 본다(둘 이상 맞으면 못 찾은 것으로 본다). 넣지 못한 칸은 건너뛰고 까닭과 함께 적는다
// - 그날 ERP에 의사랑 파일을 올리면 ERP가 재진 줄 · 머리 이름을 바꿔 보인다. 그 두 이름만 재진으로 본다(RENAMED, spec erp-auto AC-17013.10)
// - ERP는 React 18 통제 칸이라 기본 value 설정 함수 + bubbles input 이벤트로 넣는다. 금액칸은 '' → 숫자 → blur
// - 탭 단추(#closing-tab-w1·처음 탭) 말고는 어떤 단추도 누르지 않고, select·textarea·잠긴 칸(fieldset[disabled] 등)은 바꾸지 않는다
import type { Where } from '../../src/lib/erp/fillJob'

/** 넣을 칸 하나: 칸 자리 + 쉼표 없는 정수 글자(쪽지에서 값이 있는 칸만) */
export type Todo = { where: Where; value: string }

/** 넣지 못한 까닭: 화면에 없음(둘 이상 맞음 포함) · 치료사별 입력 줄 · 진료과별 입력 줄 · 잠긴 칸(읽기 전용) */
export type Skip = 'notFound' | 'therapist' | 'dept' | 'locked'

/** filled = 넣은 칸 수 · skipped = 넣지 못한 칸과 까닭 */
export type FillResult = { filled: number; skipped: { where: Where; skip: Skip }[] }

/** 2 탭에서 1 탭을 누른 뒤 업무일지 1 칸이 생기길 기다리는 시간 */
export const W1_WAIT_MS = 2000
const STEP_MS = 50

const THERAPIST = '치료사별 입력'
const DEPT = '진료과별 입력'
const MARKS = ['자동', '업로드 시 생략 가능', THERAPIST, DEPT]
/** 의사랑 파일을 올린 날 ERP가 바꿔 보이는 이름 → 본디 이름 */
const RENAMED = new Map([
  ['재진(원본 합계)', '재진'],
  ['재진(90일초진 포함)', '재진'],
])
/** 업무일지 2 치료별 두 표에서 이름이 정해진 줄(건수 표 · 매출 표). 나머지는 의원이 이름을 정하는 기타 줄이다 */
const TREAT_CARDS = ['치료별 신환/90일초진/재진 건수', '치료별 매출']
const TREAT_ROWS = ['씨암(주사)', 'SONO(주사)', '씨암', 'SONO', '관절조영', '도수', '충격파', '물리치료']
export const isEtcRow = (where: Where) => 'card' in where && TREAT_CARDS.includes(where.card) && !TREAT_ROWS.includes(where.row)
const MARK_SELECTOR = '.af-badge, .cdf-fill-tag'

const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()

/** 비교용 글자: '자동'·'업로드 시 생략 가능'·'치료사별 입력'·'진료과별 입력' 표시를 떼고 빈칸을 하나로, 앞뒤 공백 없이. ERP가 바꿔 보인 이름은 본디 이름으로 */
function text(el: Element): string {
  const copy = el.cloneNode(true) as Element
  copy.querySelectorAll(MARK_SELECTOR).forEach((mark) => mark.remove())
  let s = squash(copy.textContent)
  for (let again = true; again; ) {
    again = false
    for (const mark of MARKS) {
      if (s.length > mark.length && s.endsWith(mark)) {
        s = s.slice(0, -mark.length).trim()
        again = true
      }
    }
  }
  return RENAMED.get(s) ?? s
}

/** 하나만 맞을 때 그것, 아니면 null(없거나 둘 이상이면 엉뚱한 칸에 넣지 않는다) */
function only<T>(items: T[]): T | null {
  return items.length === 1 ? items[0] : null
}

function inputIn(cells: Element[]): HTMLInputElement | null {
  for (const cell of cells) {
    const input = cell.querySelector('input')
    if (input) return input
  }
  return null
}

/** 찾은 줄의 입력칸. 줄은 있는데 입력칸이 없으면 input null과 그 줄 */
type Found = { input: HTMLInputElement | null; row: HTMLTableRowElement | null }
const NONE: Found = { input: null, row: null }

function findW1(doc: Document, box: string, row: string): Found {
  const title = only([...doc.querySelectorAll('h4.closing-panel-title')].filter((h) => text(h) === box))
  const scope = title?.closest('.closing-w1-box') ?? title?.parentElement
  if (!scope) return NONE
  const tr = only(
    [...scope.querySelectorAll<HTMLTableRowElement>('tbody tr')].filter((r) => r.cells.length > 1 && text(r.cells[0]) === row),
  )
  return tr ? { input: inputIn([...tr.cells].slice(1)), row: tr } : NONE
}

function w2Scope(doc: Document): ParentNode {
  return doc.querySelector('#closing-panel-w2') ?? doc
}

function findTable(doc: Document, card: string, row: string, col: string): Found {
  const title = only([...w2Scope(doc).querySelectorAll('h3.cdf-section-title')].filter((h) => text(h) === card))
  const table = (title?.closest('.card') ?? title?.parentElement)?.querySelector('table.cdf-table')
  if (!table) return NONE
  const heads = [...table.querySelectorAll('thead th')].map(text)
  const at = only(heads.flatMap((h, i) => (h === col ? [i] : [])))
  if (at === null) return NONE
  const tr = only(
    [...table.querySelectorAll<HTMLTableRowElement>('tbody tr')].filter((r) => {
      const label = r.cells[0]
      return label?.classList.contains('rowlabel') === true && text(label) === row
    }),
  )
  if (!tr) return NONE
  const cell = tr.cells[at]
  return { input: cell ? inputIn([cell]) : null, row: tr }
}

function findField(doc: Document, field: string): Found {
  const label = only([...w2Scope(doc).querySelectorAll('div.cdf-field > label')].filter((l) => text(l) === field))
  return { input: label?.parentElement?.querySelector('input') ?? null, row: null }
}

function find(doc: Document, where: Where): Found {
  if (where.j === 1) return findW1(doc, where.box, where.row)
  if ('field' in where) return findField(doc, where.field)
  return findTable(doc, where.card, where.row, where.col)
}

/** 칸 자리에 맞는 입력칸 하나(잠긴 칸이어도). 없으면 null */
export function findInput(doc: Document, where: Where): HTMLInputElement | null {
  return find(doc, where).input
}

/** 읽기 전용(본사 열람 등)이라 바꾸면 안 되는 칸 */
function locked(input: HTMLInputElement): boolean {
  return input.disabled || input.readOnly || input.closest('fieldset[disabled]') !== null
}

/** 칸 자리 → 넣을 입력칸, 또는 넣지 못한 까닭 */
export function locate(doc: Document, where: Where): { input: HTMLInputElement } | { skip: Skip } {
  const found = find(doc, where)
  if (found.input) return locked(found.input) ? { skip: 'locked' } : { input: found.input }
  // 줄은 찾았는데 입력칸 없이 값만 보이고 줄 이름 밑에 '치료사별 입력'(도수치료·충격파(체충)) · '진료과별 입력'이 있는 줄
  const label = squash(found.row?.cells[0]?.textContent)
  if (label.includes(THERAPIST)) return { skip: 'therapist' }
  if (label.includes(DEPT)) return { skip: 'dept' }
  return { skip: 'notFound' }
}

/** 업무일지 2 표 묶음 제목 → 짧은 이름(멈춤 안내의 못 찾은 칸) */
const SHORT_CARDS: Record<string, string> = {
  '치료별 신환/90일초진/재진 건수': '치료별 건수',
  '연령별 신환/90일초진/재진': '연령별',
}

/** 짧은 줄 이름(멈춤 안내의 못 찾은 칸): '{묶음} {줄}'. 열 이름은 쓰지 않고, 운영 지표 낱칸은 칸 이름만 */
export function shortPlace(where: Where): string {
  if (where.j === 1) return `${where.box === '진료 · 치료현황' ? '치료현황' : where.box} ${where.row}`
  if ('field' in where) return where.field
  return `${SHORT_CARDS[where.card] ?? where.card} ${where.row}`
}

/** 기본 value 설정 함수로 넣고 bubbles input 이벤트를 쏜다. 금액칸은 '' → 숫자 → blur(떠날 때 표시 정리) */
export function putValue(input: HTMLInputElement, value: string): void {
  const view = input.ownerDocument.defaultView
  const setter = Object.getOwnPropertyDescriptor((view?.HTMLInputElement ?? HTMLInputElement).prototype, 'value')?.set
  if (!setter) return
  const EventOf = view?.Event ?? Event
  const set = (v: string) => {
    setter.call(input, v)
    input.dispatchEvent(new EventOf('input', { bubbles: true }))
  }
  if (!input.classList.contains('money-input')) {
    set(value)
    return
  }
  input.focus({ preventScroll: true })
  set('')
  set(value)
  input.blur()
}

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
const w1Ready = (doc: Document) => doc.querySelector('.closing-w1-box') !== null

/** 업무일지 1 칸이 없으면 1 탭을 눌러 2초까지 기다린다. 누른 경우 돌아갈 처음 탭을 돌려준다 */
async function openW1(doc: Document): Promise<HTMLElement | null> {
  if (w1Ready(doc)) return null
  const tab = doc.querySelector<HTMLElement>('#closing-tab-w1')
  if (!tab) return null
  let back: HTMLElement | null = null
  if (tab.getAttribute('aria-selected') !== 'true') {
    back = tab.closest('[role="tablist"]')?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? null
    tab.click()
  }
  for (let waited = 0; !w1Ready(doc) && waited < W1_WAIT_MS; waited += STEP_MS) await sleep(STEP_MS)
  return back
}

/**
 * 넣을 칸을 모두 넣는다(이미 적힌 칸도 바꾼다). 업무일지 1(필요하면 탭을 바꿨다 돌아옴) → 업무일지 2(숨어 있어도) 차례.
 * 받은 칸만 건드리고 저장은 하지 않는다
 */
export async function fillAll(doc: Document, plan: readonly Todo[]): Promise<FillResult> {
  const result: FillResult = { filled: 0, skipped: [] }
  const put = ({ where, value }: Todo) => {
    const at = locate(doc, where)
    if ('skip' in at) {
      result.skipped.push({ where, skip: at.skip })
      return
    }
    putValue(at.input, value)
    result.filled += 1
  }
  const w1 = plan.filter((cell) => cell.where.j === 1)
  if (w1.length > 0) {
    const back = await openW1(doc)
    w1.forEach(put)
    back?.click()
  }
  plan.filter((cell) => cell.where.j === 2).forEach(put)
  return result
}
