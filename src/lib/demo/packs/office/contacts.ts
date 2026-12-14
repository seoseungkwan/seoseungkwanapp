import { addDays, addMonthsToDay } from '@/lib/analytics/dates'
import { DemoError } from '../../store'
import type { DemoDb, DemoPack, Row } from '../../types'
import { at, idOf, VENDORS } from './common'

// 주소록: 지어낸 거래처 · 수리 · 기관과 담당자 · 장비 · 수리 기록. 엑셀로 한 번에 넣는 함수(contacts_import)도 흉내 낸다

type Person = [name: string, role: string]
type Gear = { name: string; serial: string; bought: number; warranty: number; repairs?: readonly (readonly [daysAgo: number, content: string, cost: number])[] }
type Company = { category: 'supplier' | 'repair' | 'agency' | 'other'; name: string; work: string; town: string; site?: boolean; memo?: string; people: Person[]; gear?: Gear[] }

const COMPANIES: readonly Company[] = [
  { category: 'supplier', name: VENDORS.drug, work: '주사약 · 수액 · 소독약', town: '한울시 물결동', site: true, memo: '오전 11시 전에 주문하면 다음 날 와요.', people: [['마○준', '영업 담당'], ['천○희', '반품 · 계산서']] },
  { category: 'supplier', name: VENDORS.supply, work: '주사기 · 거즈 · 장갑 · 시트', town: '한울시 노을동', site: true, memo: '달마다 10일쯤 정기 주문이 들어와요. 명세서는 사진으로 찍어 재고에 넣어요.', people: [['방○석', '영업 담당']] },
  { category: 'supplier', name: VENDORS.brace, work: '보조기 · 깁스 재료 · 목발', town: '나래시 무지개동', people: [['공○라', '치수 상담'], ['함○우', '배송']] },
  { category: 'supplier', name: VENDORS.office, work: '복사 용지 · 토너 · 생활용품', town: '한울시 꽃담동', people: [['설○주', '주문 받는 곳']] },
  {
    category: 'repair',
    name: '새온영상기기',
    work: '엑스레이 · C-arm 점검과 수리',
    town: '나래시 바람개비동',
    memo: '급하면 담당자 휴대폰으로 먼저 전화해요.',
    people: [['탁○민', '기사'], ['여○진', '견적 · 계약']],
    gear: [
      { name: '디지털 엑스레이', serial: 'SAMPLE-XR-0417', bought: -52, warranty: -16, repairs: [[338, '촬영 테이블 높낮이 모터 교체', 385_000], [121, '정기 점검, 이상 없음', 0]] },
      { name: 'C-arm 투시 장비', serial: 'SAMPLE-CA-0092', bought: -23, warranty: 13, repairs: [[64, '발판 스위치 접촉 불량 수리(무상)', 0]] },
    ],
  },
  {
    category: 'repair',
    name: '하람의료기',
    work: '물리치료 · 체외충격파 장비',
    town: '한울시 별마루동',
    people: [['옥○현', '기사']],
    gear: [
      { name: '체외충격파 치료기', serial: 'SAMPLE-SW-3305', bought: -24, warranty: 0, repairs: [[203, '핸드피스 소모품 교체', 620_000], [47, '소리가 커져 점검, 헤드 청소', 55_000]] },
      { name: '간섭파 치료기 4대', serial: 'SAMPLE-IC-1180', bought: -40, warranty: -4, repairs: [[92, '2번 기계 전극 선 교체', 48_000]] },
      { name: '초음파 진단기', serial: 'SAMPLE-US-0751', bought: -15, warranty: 21 },
    ],
  },
  { category: 'repair', name: '누리전산', work: '컴퓨터 · 프린터 · 인터넷', town: '한울시 하늘빛동', people: [['편○수', '출장 기사']], gear: [{ name: '접수 레이저 프린터', serial: 'SAMPLE-PR-2209', bought: -11, warranty: 1 }] },
  { category: 'repair', name: '푸른냉난방', work: '에어컨 · 난방 · 환기', town: '한울시 솔바람동', memo: '여름 오기 전 5월에 청소 예약', people: [['금○혁', '기사']], gear: [{ name: '천장 냉난방기 6대', serial: 'SAMPLE-AC-0606', bought: -62, warranty: -26, repairs: [[214, '필터 청소와 가스 보충', 240_000]] }] },
  { category: 'agency', name: '가온세무회계', work: '급여 신고 · 부가세 · 종합소득세', town: '한울시 하늘빛동', people: [['국○연', '담당 세무사'], ['표○나', '급여 자료']], memo: '급여대장은 다음 달 5일까지 보내요.' },
  { category: 'agency', name: '새길의료폐기물', work: '의료폐기물 수거(화 · 금)', town: '달보드레군 솔뫼꽃면', people: [['명○태', '수거 기사']] },
  { category: 'agency', name: '든든화재 보상팀', work: '자동차보험 진료비 문의', town: '나래시 무지개동', people: [['석○아', '보상 담당']] },
  { category: 'other', name: '맑은세탁', work: '가운 · 시트 세탁(월 · 목)', town: '한울시 은하수동', people: [['도○선', '배송']] },
  { category: 'other', name: '늘봄방역', work: '정기 소독(두 달에 한 번)', town: '한울시 솔바람동', people: [['단○철', '소독 기사']] },
]

const companyId = (name: string) => idOf(`company:${name}`)
const phoneOf = (n: number) => `010-0000-${String(2031 + n * 137).padStart(4, '0')}`

export const contactsTables: NonNullable<DemoPack['tables']> = (w) => {
  const made = (i: number) => at(addMonthsToDay(w.today, -18), `10:${String(i).padStart(2, '0')}`)
  return {
    contacts_companies: COMPANIES.map((one, i) => ({
      id: companyId(one.name),
      category: one.category,
      name: one.name,
      phone: phoneOf(i),
      work: one.work,
      address: one.town,
      homepage: one.site ? 'https://example.com' : '',
      biz_no: '',
      account: '',
      site_id: one.site ? 'sample-order' : '',
      site_pw: '',
      memo: one.memo ?? '',
      created_at: made(i),
    })),
    contacts_people: COMPANIES.flatMap((one, i) => one.people.map(([name, role], k) => ({ id: idOf(`person:${one.name}:${name}`), company_id: companyId(one.name), name, mobile: phoneOf(20 + i * 2 + k), role, created_at: made(i) }))),
    contacts_equipment: COMPANIES.flatMap((one, i) =>
      (one.gear ?? []).map((gear, k) => ({
        id: idOf(`gear:${gear.serial}`),
        company_id: companyId(one.name),
        name: gear.name,
        serial: gear.serial,
        bought_on: addMonthsToDay(w.today, gear.bought),
        // 곧 끝나는 두 대(0 · 1달)는 대시보드 알림(30일 안)에 뜨게 날짜로 적는다
        warranty_until: gear.warranty === 0 ? addDays(w.today, 9) : gear.warranty === 1 ? addDays(w.today, 24) : addMonthsToDay(w.today, gear.warranty),
        created_at: made(i * 4 + k),
      })),
    ),
    contacts_repairs: COMPANIES.flatMap((one) => one.gear ?? []).flatMap((gear) =>
      (gear.repairs ?? []).map(([ago, content, cost]) => {
        const day = addDays(w.today, -ago)
        return { id: idOf(`repair:${gear.serial}:${ago}`), equipment_id: idOf(`gear:${gear.serial}`), day, content, cost, created_at: at(day, '17:10') }
      }),
    ),
  }
}

export const contactsRules: NonNullable<DemoPack['rules']> = {
  contacts_companies: {
    unique: [['name']],
    defaults: () => ({ phone: '', work: '', address: '', homepage: '', biz_no: '', account: '', site_id: '', site_pw: '', memo: '' }),
    cascade: [
      { table: 'contacts_people', column: 'company_id' },
      { table: 'contacts_equipment', column: 'company_id' },
    ],
  },
  contacts_people: { unique: [['company_id', 'name']], defaults: () => ({ mobile: '', role: '' }) },
  contacts_equipment: { defaults: () => ({ serial: '', bought_on: null, warranty_until: null }), cascade: [{ table: 'contacts_repairs', column: 'equipment_id' }] },
  contacts_repairs: { defaults: () => ({ cost: null }) },
}

const COMPANY_KEYS = ['category', 'phone', 'work', 'address', 'homepage', 'biz_no', 'account', 'site_id', 'site_pw', 'memo']
const GEAR_KEYS = ['serial', 'bought_on', 'warranty_until']
const given = (row: Row, keys: readonly string[]): Row => Object.fromEntries(keys.filter((key) => key in row).map((key) => [key, row[key]]))
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''

/** 엑셀로 넣기: 업체는 이름으로, 담당자는 업체 + 이름으로 찾아 준 칸만 고치고 없으면 새로 넣는다. 하나라도 틀리면 아무것도 넣지 않는다 */
function importAll(args: Row, db: DemoDb) {
  const body = args.p
  const stop = (what: string, code = '22023'): never => {
    throw new DemoError(code, `contacts_import: ${what}`)
  }
  if (!isRow(body)) return stop('bad body')
  const listOf = (key: string, max: number, ok: (row: Row) => boolean): Row[] => {
    const list = body[key] ?? []
    if (!Array.isArray(list) || list.length > max || !list.every((row) => isRow(row) && ok(row))) return stop('bad body')
    return list as Row[]
  }
  const companies = listOf('companies', 2000, (row) => text(row.name))
  const people = listOf('people', 2000, (row) => text(row.company) && text(row.name))
  const gear = listOf('equipment', 1000, (row) => text(row.company) && text(row.name))
  const names = new Set([...db.rows('contacts_companies'), ...companies].map((row) => row.name))
  const owned = new Map(db.rows('contacts_equipment').map((row) => [row.id, row.company_id]))
  const idBy = (name: unknown) => db.rows('contacts_companies').find((row) => row.name === name)?.id
  if ([...people, ...gear].some((row) => !names.has(row.company))) return stop('unknown company', 'P0002')
  if (gear.some((row) => 'id' in row && (owned.get(row.id) === undefined || owned.get(row.id) !== idBy(row.company)))) return stop('unknown equipment', 'P0002')

  const put = (table: string, match: (row: Row) => boolean, patch: Row, fresh: Row) => {
    if (db.rows(table).some(match)) db.update(table, match, patch)
    else db.insert(table, [{ ...fresh, ...patch }])
  }
  for (const row of companies) put('contacts_companies', (one) => one.name === row.name, given(row, COMPANY_KEYS), { name: row.name })
  for (const row of people) {
    const company = idBy(row.company)
    put('contacts_people', (one) => one.company_id === company && one.name === row.name, given(row, ['mobile', 'role']), { company_id: company, name: row.name })
  }
  for (const row of gear) put('contacts_equipment', (one) => one.id === row.id, given(row, GEAR_KEYS), { company_id: idBy(row.company), name: row.name })
}

export const contactsRpc: NonNullable<DemoPack['rpc']> = { contacts_import: (args, db) => importAll(args, db) }
