import { addDays, addMonths, diffDays, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { INVENTORY_PHOTO_BUCKET } from '@/types/inventory'
import { DEMO_HOSPITAL } from '../../mode'
import type { DemoPack, DemoWorld, Row } from '../../types'
import { rngOf, seedOf } from '../../world/rng'
import { worldMonths } from '../../world/sums'
import { at, filesOf, idOf, lastOpen, once, openDay, paper, VENDORS } from './common'
import { INVOICE_JPEG, jpegBytes } from './pictures'

// 재고: 물품 · 지난 열세 달의 입고와 세기. 앞 세기 + 들어온 것 − 쓴 것 = 다음 세기가 늘 맞게 하루씩 흘려 만든다(월별 쓴 양이 여기서 나온다).
// 저장 함수 다섯(세기 · 입고 · 차례)은 inventoryRpc.ts

type Vendor = keyof typeof VENDORS
type Item = {
  category: number
  name: string
  unit: string
  price: number
  /** 한 달에 쓰는 어림 */
  use: number
  /** 한 번에 사는 묶음 */
  pack: number
  vendor: Vendor
  code?: string
  /** 유통기한까지 남은 날 */
  days?: number
  /** 지금 모자란 물품 */
  low?: boolean
  /** 주문함 표시 */
  ordered?: boolean
  /** 명세서 사진(pictures.ts)에 적힌 물품: 달마다 이만큼 */
  photo?: number
}
const item = (category: number, vendor: Vendor, name: string, unit: string, price: number, use: number, pack: number, more: Partial<Item> = {}): Item => ({ category, vendor, name, unit, price, use, pack, ...more })

export const CATEGORIES = ['약품', '치료 소모품', '보조기·깁스', '사무·생활'] as const

/** 약품의 코드와 값은 세계 처방(world/codes.ts)과 같다. 명세서 사진의 네 물품은 그 사진의 수량 · 금액과 같다 */
export const ITEMS: readonly Item[] = [
  item(0, 'drug', '리도카인주 2%', '앰플', 480, 620, 50, { code: 'A15', days: 410 }),
  item(0, 'drug', '덱사메타손주 5mg', '앰플', 190, 230, 50, { code: 'A19', days: 25 }),
  item(0, 'drug', '트리암시놀론주 40mg', '바이알', 1_720, 96, 10, { code: 'A21', days: 300, low: true, ordered: true }),
  item(0, 'drug', '이오헥솔주(조영제)', '바이알', 8_900, 58, 10, { code: 'A41', days: 520 }),
  item(0, 'drug', '히알루론산나트륨주 20mg', '개', 14_575, 92, 10, { code: 'A49', days: 365 }),
  item(0, 'drug', '생리식염수 1L', '병', 1_100, 120, 20, { days: 610 }),
  item(0, 'drug', '포도당주사액 5%', '병', 1_250, 34, 10, { days: 12 }),
  item(0, 'drug', '소독용 에탄올 1L', '병', 2_900, 14, 6, { days: 480 }),
  item(0, 'drug', '포비돈 소독액', '병', 3_400, 9, 5, { days: 350 }),
  item(1, 'supply', '일회용 주사기 10cc', '개', 120, 98, 100, { photo: 100 }),
  item(1, 'supply', '일회용 주사기 5cc', '개', 95, 540, 100),
  item(1, 'supply', '일회용 주사기 3cc', '개', 80, 610, 100),
  item(1, 'supply', '주사침 23G', '개', 45, 700, 100),
  item(1, 'supply', '척추 바늘 22G', '개', 1_900, 210, 25, { days: 900 }),
  item(1, 'supply', '알코올 솜', '통', 1_500, 29, 10, { photo: 30 }),
  item(1, 'supply', '멸균 거즈', '통', 1_900, 20, 10, { photo: 20, days: 700 }),
  item(1, 'supply', '멸균 장갑', '켤레', 650, 410, 50, { low: true, days: 800 }),
  item(1, 'supply', '소독 세트', '개', 900, 400, 50, { days: 640 }),
  item(1, 'supply', '멸균 방수포', '장', 700, 320, 50, { days: 640 }),
  item(1, 'supply', '일회용 시트', '장', 60, 1_900, 200),
  item(1, 'supply', '전극 패드', '장', 90, 1_250, 100),
  item(1, 'supply', '체외충격파 젤', '통', 9_000, 6, 1, { photo: 6, days: 500 }),
  item(1, 'supply', '니트릴 장갑 (중)', '상자', 5_800, 16, 10),
  item(1, 'supply', '밴드 (원형)', '상자', 2_300, 8, 5),
  item(2, 'brace', '합성 캐스트 4인치', '개', 6_800, 26, 10),
  item(2, 'brace', '캐스트 솜 4인치', '개', 900, 42, 12),
  item(2, 'brace', '알루미늄 부목', '개', 2_400, 24, 10),
  item(2, 'brace', '손목 보호대', '개', 8_500, 12, 5),
  item(2, 'brace', '무릎 보조기', '개', 45_000, 5, 2),
  item(2, 'brace', '허리 보조기', '개', 62_000, 6, 2, { low: true }),
  item(2, 'brace', '발목 보조기', '개', 28_000, 8, 3),
  item(2, 'brace', '목발', '쌍', 14_000, 4, 2),
  item(2, 'brace', '팔걸이', '개', 3_200, 11, 5),
  item(3, 'office', '복사 용지', '상자', 24_000, 4, 2),
  item(3, 'office', '영수증 용지', '롤', 900, 42, 20),
  item(3, 'office', '진료 봉투', '장', 60, 380, 100),
  item(3, 'office', '프린터 토너', '개', 78_000, 1, 1),
  item(3, 'office', '손 세정제', '개', 4_200, 9, 5),
  item(3, 'office', '핸드타월', '상자', 21_000, 5, 2),
  item(3, 'office', '종이컵', '줄', 1_400, 22, 10),
  item(3, 'office', '쓰레기봉투 75L', '장', 1_900, 34, 20),
]
export const itemId = (name: string) => idOf(`item:${name}`)
const categoryId = (index: number) => idOf(`category:${CATEGORIES[index]}`)

/** 같은 거래처가 한 달에 한 번 들어온다. 사진이 있는 명세서는 늘 같은 네 줄이다 */
const ROUNDS: readonly { vendor: Vendor; day: number; photo: boolean }[] = [
  { vendor: 'drug', day: 4, photo: false },
  { vendor: 'supply', day: 10, photo: true },
  { vendor: 'supply', day: 17, photo: false },
  { vendor: 'brace', day: 20, photo: false },
  { vendor: 'office', day: 24, photo: false },
]

type Event = { day: string; stamp: string; round?: (typeof ROUNDS)[number]; count?: 'last' | 'before' }
type Book = { items: Row[]; counts: Row[]; countLines: Row[]; receipts: Row[]; receiptLines: Row[] }

const lowLine = (one: Item) => Math.max(1, Math.round(one.use * 0.5))

/** 자료가 있는 스물다섯 달을 차례로 흘린다: 입고하면 늘고, 세는 날에 그동안 쓴 만큼 준다 */
const bookOf = once((w: DemoWorld): Book => {
  const yesterday = lastOpen(w, addDays(w.today, -1))
  const months = worldMonths(w)
  const counted = months.slice(0, -1).map((month) => lastOpen(w, monthRange(month).to))
  // 이달에도 한 번 세어 둔다(지난 금요일). 월초라 지난달 세기와 겹치면 두지 않는다
  let friday = addDays(w.today, -1)
  while (weekdayOf(friday) !== 5) friday = addDays(friday, -1)
  friday = lastOpen(w, friday)
  if (friday > counted.at(-1)!) counted.push(friday)

  const events: Event[] = counted.map((day, i) => ({ day, stamp: at(day, '18:40'), count: i === counted.length - 1 ? 'last' : i === counted.length - 2 ? 'before' : undefined }))
  for (const month of months) for (const round of ROUNDS) events.push({ day: openDay(w, month, round.day), stamp: '', round })
  for (const event of events) if (event.round) event.stamp = at(event.day, event.round.photo ? '11:35' : '14:10')
  events.sort((a, b) => (a.stamp < b.stamp ? -1 : 1))

  const opening = lastOpen(w, monthRange(addMonths(months[0], -1)).to)
  const book: Book = { items: [], counts: [], countLines: [], receipts: [], receiptLines: [] }
  const stock = ITEMS.map((one, i) => Math.round(one.use * (1.3 + (i % 4) * 0.15)) + one.pack)
  const last = { day: opening, stamp: at(opening, '18:40') }
  const countAll = (day: string, stamp: string) => {
    const id = idOf(`count:${day}`)
    book.counts.push({ id, counted_on: day, created_at: stamp })
    ITEMS.forEach((one, i) => book.countLines.push({ count_id: id, item_id: itemId(one.name), qty: stock[i], saved_at: stamp }))
    Object.assign(last, { day, stamp })
  }
  countAll(opening, last.stamp)
  const beforeLast = events.filter((event) => event.count === 'before')[0]?.day ?? opening

  const rng = rngOf(seedOf('inventory'))
  for (const event of events) {
    if (event.day > yesterday) continue
    const { round, day, stamp } = event
    if (!round) {
      const part = diffDays(last.day, day) / 30
      ITEMS.forEach((one, i) => {
        const used = Math.round(one.use * part * (0.86 + rng.next() * 0.28))
        const left = Math.max(stock[i]! - used, Math.round(one.use * 0.12))
        stock[i] = event.count === 'last' && one.low ? Math.min(stock[i]!, Math.round(lowLine(one) * 0.55)) : Math.min(stock[i]!, left)
      })
      countAll(day, stamp)
      continue
    }
    const id = idOf(`receipt:${day}:${round.vendor}:${round.photo}`)
    const lines = ITEMS.flatMap((one, i) => {
      if (one.vendor !== round.vendor || (one.photo !== undefined) !== round.photo) return []
      if (one.low && day > beforeLast) return []
      const short = one.use * 2.1 - (stock[i]! - (one.use * diffDays(last.day, day)) / 30)
      const qty = one.photo ?? (short > one.use * 0.5 ? Math.ceil(short / one.pack) * one.pack : 0)
      if (qty <= 0) return []
      stock[i]! += qty
      return [{ id: idOf(`${id}:${one.name}`), receipt_id: id, item_id: itemId(one.name), qty, unit_price: one.price, amount: qty * one.price }]
    })
    if (lines.length === 0) continue
    book.receipts.push({ id, received_on: day, vendor: VENDORS[round.vendor], photo_path: round.photo ? `${DEMO_HOSPITAL.id}/${id}.jpg` : null, created_at: stamp })
    book.receiptLines.push(...lines)
  }

  const counts = new Map(book.countLines.filter((line) => line.saved_at === last.stamp).map((line) => [line.item_id, line.qty]))
  book.items = ITEMS.map((one, i) => ({
    id: itemId(one.name),
    category_id: categoryId(one.category),
    name: one.name,
    unit: one.unit,
    min_qty: lowLine(one),
    qty: stock[i],
    last_count_qty: counts.get(itemId(one.name)),
    last_counted_at: last.stamp,
    expiry: one.days === undefined ? null : addDays(w.today, one.days),
    vendor: VENDORS[one.vendor],
    unit_price: one.price,
    bit_code: one.code ?? null,
    sort_order: i,
    hidden: false,
    ordered_at: one.ordered ? at(yesterday, '16:20') : null,
    created_at: at(opening),
  }))
  return book
})

/** 명세서마다 조금씩 다르게 적히는 이름 → 물품(이미 맞춰 둔 것) */
const ALIASES: Record<string, string> = {
  '리도카인 2% 주사액': '리도카인주 2%',
  '주사기(10ml)': '일회용 주사기 10cc',
  '알콜솜': '알코올 솜',
  'a4 용지': '복사 용지',
}

export const inventoryTables: NonNullable<DemoPack['tables']> = (w) => ({
  inventory_categories: CATEGORIES.map((name, sort_order) => ({ id: categoryId(sort_order), name, sort_order })),
  get inventory_items() {
    return bookOf(w).items
  },
  get inventory_counts() {
    return bookOf(w).counts
  },
  get inventory_count_lines() {
    return bookOf(w).countLines
  },
  get inventory_receipts() {
    return bookOf(w).receipts
  },
  get inventory_receipt_lines() {
    return bookOf(w).receiptLines
  },
  inventory_aliases: Object.entries(ALIASES).map(([alias, name], i) => ({ alias, item_id: itemId(name), created_at: at(`${monthOf(w.today)}-01`, `10:0${i}`) })),
})

/** 명세서 사진: 달마다 같은 예시 그림 */
export const inventoryFiles: NonNullable<DemoPack['files']> = (w) =>
  filesOf(
    INVENTORY_PHOTO_BUCKET,
    worldMonths(w).map((month) => {
      const day = openDay(w, month, 10)
      return paper(`${DEMO_HOSPITAL.id}/${idOf(`receipt:${day}:supply:true`)}.jpg`, `거래명세서 ${day}.jpg`, 'image/jpeg', () => jpegBytes(INVOICE_JPEG))
    }),
  )
