import { FIELDS, sheetProblem, type Field } from '@/lib/inventory/ai'
import { checkQuestion } from '@/lib/notices/askCheck'
import type { NoticeSummary } from '@/types/notices'
import type { AiRequest, DemoDb, DemoPack, DemoWorld, Row } from '../../types'
import { refuse, textOf } from './aiForms'
import { lastOpen, VENDORS } from './common'
import { asksLeft, countAsk } from './notices'

// 재고(거래명세서 읽기 · 엑셀 칸 맞추기)와 고시 묻기의 예시 답. 바깥 AI를 부르지 않는다

// ── 거래명세서 ──────────────────────────────────────────────────
/** 들어온 기록에 붙여 둔 명세서 사진(pictures.ts INVOICE_JPEG)과 같은 네 줄 */
const LINES = [
  { name: '일회용 주사기 10cc', qty: 100, unitPrice: 120 },
  { name: '알코올 솜', qty: 30, unitPrice: 1_500 },
  { name: '멸균 거즈', qty: 20, unitPrice: 1_900 },
  { name: '체외충격파 젤', qty: 6, unitPrice: 9_000 },
] as const

/** 어떤 사진을 올려도 같은 예시 명세서다. 지금 재고의 물품과 이름이 같으면 잇고, 지웠으면 새 물품으로 남는다 */
function invoice(_req: AiRequest, db: DemoDb, w: DemoWorld): Response {
  const items = db.rows('inventory_items').filter((item) => item.archived !== true)
  return Response.json({
    date: lastOpen(w, w.today),
    vendor: `${VENDORS.supply} (체험판 예시)`,
    lines: LINES.map(({ name, qty, unitPrice }) => {
      const item = items.find((one) => one.name === name)
      return { name, qty, unitPrice, amount: qty * unitPrice, itemId: item ? item.id : null, unsure: false }
    }),
  })
}

// ── 엑셀 칸 ─────────────────────────────────────────────────────
const HEADS: Readonly<Record<Field, RegExp>> = {
  name: /품명|물품|제품|상품|이름|품목명?$/,
  category: /구분|분류|종류|카테고리/,
  unit: /^단위$|세는\s?단위|포장/,
  minQty: /안전|최소|적정|기준/,
  qty: /현\s?재고|지금|재고량|남은|잔량|수량|^재고$/,
  expiry: /유효|유통|사용\s?기한|만료/,
  vendor: /구입처|거래처|공급|업체|판매처/,
  unitPrice: /단가|가격|금액|매입가/,
}
/** 좁은 뜻부터 본다('안전재고'가 '재고'보다 먼저) */
const ORDER: readonly Field[] = ['minQty', 'unitPrice', 'expiry', 'vendor', 'category', 'unit', 'qty', 'name']

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.map((one) => String(one ?? '').trim()) : [])

function columns(req: AiRequest): Response {
  const { header: head, rows: list } = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as Row
  const header = texts(head)
  const rows = Array.isArray(list) ? list.map(texts) : []
  if (header.length === 0) return new Response(null, { status: 400 })
  if (sheetProblem(header, rows)) return refuse('E-INV-PRIVATE', 422)
  const mapping = Object.fromEntries(FIELDS.map((field) => [field, null])) as Record<Field, number | null>
  const taken = new Set<number>()
  for (const field of ORDER) {
    const column = header.findIndex((text, i) => !taken.has(i) && HEADS[field].test(text))
    if (column < 0) continue
    mapping[field] = column
    taken.add(column)
  }
  // 머리 줄로 이름 칸을 못 찾으면 글이 든 첫 칸을 이름으로 본다
  if (mapping.name === null) {
    const worded = header.findIndex((_text, i) => !taken.has(i) && rows.some((row) => /[가-힣a-z]/i.test(row[i] ?? '')))
    mapping.name = worded >= 0 ? worded : header.findIndex((_text, i) => !taken.has(i))
  }
  if (mapping.name < 0) return refuse('E-INV-NO-NAME', 422)
  return Response.json({ mapping })
}

// ── 고시 묻기 ───────────────────────────────────────────────────
const SAMPLE = '(체험판 예시 답이에요. 로그인하면 글 본문과 붙임 파일을 읽고 답해요.)'

function told(question: string, summary: NoticeSummary): string {
  const lines: string[] = []
  if (/언제|시행|날짜|기한|까지|부터|적용/.test(question)) lines.push(`때는 ${summary.when}예요.`)
  if (/누구|대상|우리|해당|어디/.test(question)) lines.push(`대상은 ${summary.who}예요.`)
  if (/어떻게|해야|준비|할 일|우리|바꿔|필요/.test(question)) lines.push(summary.forUs)
  return [...(lines.length > 0 ? lines : [summary.what, summary.forUs]), SAMPLE].join('\n\n')
}

function askNotice(req: AiRequest, db: DemoDb, w: DemoWorld): Response {
  const question = textOf(req, 'question', 300)
  if (question === null) return new Response(null, { status: 400 })
  const check = checkQuestion(question)
  if (typeof check === 'object') return refuse('E-NOTICE-PRIVATE', 400, { kinds: check.private })
  if (check !== 'ok') return new Response(null, { status: 400 })
  const notice = db.rows('notices').find((row) => row.id === (req.body as Row).noticeId)
  if (!notice) return refuse('E-NOTICE-READ', 404)
  if (asksLeft(db, w) === 0) return refuse('E-NOTICE-ASK-LIMIT', 429)
  countAsk(db, w)
  return Response.json({ answer: told(question, notice.summary as NoticeSummary), left: asksLeft(db, w) })
}

export const deskAi: NonNullable<DemoPack['ai']> = {
  '/api/ai/inventory/invoice': invoice,
  '/api/ai/inventory/columns': columns,
  '/api/ai/notices/ask': askNotice,
}
