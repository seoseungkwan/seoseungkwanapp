import type { DemoInsurance, DemoNote, DemoOrder, DemoPay, DemoVisit } from '../types'
import { codeOn, MANUAL_COVERED_FROM } from './codes'
import type { Person, Slot } from './flow'
import { mix, rngOf, type Rng } from './rng'

// 접수 하나의 처방 · 상병 · 차트 글 · 금액 · 메모. 접수마다 씨앗이 따로라(사람 × 날) 어느 날을 먼저 봐도 값이 같다.
// 차트 글은 모두 지어낸 것이고, 청구 점검에 걸릴 예(부위 빠짐 · 상병 빠짐 · 메모 다름 …)를 일부러 조금 섞는다

type Dx = { code: string; name: string }
type Side = 'Rt' | 'Lt' | 'both'
/** 그 사람의 아픈 곳. 올 때마다 같다 */
type Body = {
  side: Side
  /** 차트에 적는 부위 말 */
  word: string
  dx: Dx
  dxText: string
  /** 처음 온 날의 호소 · 진찰 · 사진 글 */
  pain: string
  exam: string
  film: string
  shot: string
  /** 신경차단 분절: 글과 개수 */
  level: readonly [string, number]
  root: boolean
  traction: string | null
}

// 같은 상병 · 처방 줄은 하나를 돌려쓴다(24달 치를 모두 펼쳐도 메모리가 크지 않게)
const DX = {
  disc: { code: 'M5116', name: '신경뿌리병증을 동반한 요추 및 기타 추간판장애, 요추부' },
  stenosis: { code: 'M4806', name: '척추협착, 요추부' },
  back: { code: 'M5456', name: '요통, 요추부' },
  neckDisc: { code: 'M5012', name: '신경뿌리병증을 동반한 경추간판장애, 경부' },
  neck: { code: 'M5422', name: '경추통, 경부' },
  frozen: { code: 'M750', name: '어깨의 유착성 관절낭염' },
  cuff: { code: 'M751', name: '회전근개증후군' },
  calcific: { code: 'M753', name: '어깨의 석회성 힘줄염' },
  kneeBoth: { code: 'M1700', name: '양쪽 원발성 무릎관절증' },
  knee: { code: 'M1716', name: '기타 원발성 무릎관절증, 아래다리' },
  elbow: { code: 'M7712', name: '외측상과염, 위팔' },
  wrist: { code: 'M6543', name: '요골붓돌기힘줄윤활막염[드퀘르벵], 아래팔' },
  finger: { code: 'M6534', name: '방아쇠손가락, 손' },
  heel: { code: 'M7227', name: '발바닥근막염, 발목 및 발' },
  ankle: { code: 'S9340', name: '발목의 염좌 및 긴장' },
  whiplash: { code: 'S134', name: '경추의 염좌 및 긴장' },
  backSprain: { code: 'S3350', name: '요추의 염좌 및 긴장' },
  reflux: { code: 'K219', name: '식도염을 동반하지 않은 위-식도역류병' },
  gastritis: { code: 'K297', name: '상세불명의 위염' },
} satisfies Record<string, Dx>

const dxRows = new Map<string, DemoVisit['dx'][number]>()
function dxRow(dx: Dx, main: boolean) {
  const key = `${dx.code}${main}`
  const row = dxRows.get(key) ?? { ...dx, main }
  dxRows.set(key, row)
  return row
}

const orderRows = new Map<string, DemoOrder>()
function order(code: string, date: string, qty = 1, days = 1): DemoOrder {
  const item = codeOn(code, date)
  const key = `${code}|${item.price}|${qty}|${days}`
  const row = orderRows.get(key) ?? { kind: item.kind, code, name: item.name, qty, days, covered: item.covered, amount: Math.floor(item.price * qty * days) }
  orderRows.set(key, row)
  return row
}

function bodyOf(person: Person): Body {
  const rng = rngOf(mix(person.seed, 11))
  const { site, age, flow } = person
  const one = rng.chance(0.54) ? 'Rt' : 'Lt'
  const side: Side = (site === 'lumbar' || site === 'neck' || site === 'knee') && rng.chance(0.26) ? 'both' : one
  const base = { side, root: false, traction: null, level: ['', 0] as const }
  switch (site) {
    case 'lumbar': {
      const level = rng.weigh([[['L4,5', 2], 72], [['L3,4,5', 3], 28]] as const)
      const traction = rng.chance(0.4) ? 'MM052' : null
      const at = level[0] === 'L4,5' ? 'L4-5' : 'L3-4, L4-5'
      const lumbar = { ...base, word: 'L-spine', level, traction, shot: 'G4502' }
      if (person.insurance === '산재') return { ...lumbar, dx: DX.backSprain, dxText: 'L-spine sprain', pain: '작업 중 무거운 것 들다가 LBP', exam: 'paraspinal 압통 (+), SLR (-)', film: 'L-spine AP/Lat: no fracture' }
      if (age >= 62 && rng.chance(0.7)) return { ...lumbar, dx: DX.stenosis, dxText: `stenosis ${at}`, pain: 'LBP, 10분 걸으면 both leg 저림', exam: 'SLR (-), 허리 신전 시 통증 (+)', film: 'L-spine AP/Lat: degenerative change' }
      // 신경근차단(SNRB)을 받는 사람은 한쪽 한 분절이다
      if (flow === 'block' && rng.chance(0.28)) return { ...lumbar, side: one, root: true, dx: DX.disc, dxText: `HNP L5 ${one}`, pain: `LBP, ${one} leg 저림`, exam: `SLR ${one} 40도 (+), 압통 (+)`, film: 'L-spine AP/Lat: L5 foraminal narrowing' }
      if (flow === 'block' || rng.chance(0.4)) return { ...lumbar, dx: DX.disc, dxText: `HNP ${at} ${side}`, pain: `LBP, ${side} leg 저림`, exam: `SLR ${side} 60도 (+), 압통 (+)`, film: `L-spine AP/Lat: ${at} disc space narrowing` }
      return { ...lumbar, dx: DX.back, dxText: 'LBP, acute', pain: rng.pick(['LBP, 물건 들다가 삐끗', 'LBP, 아침에 뻣뻣함', 'LBP, 오래 앉으면 심함']), exam: 'paraspinal 압통 (+), SLR (-)', film: 'L-spine AP/Lat: no bony lesion' }
    }
    case 'neck': {
      const level = rng.weigh([[['4,5,6', 3], 45], [['5,6', 2], 55]] as const)
      const neck = { ...base, word: 'C-spine', level, traction: rng.chance(0.35) ? 'MM051' : null, shot: 'G4102' }
      if (flow === 'block' || rng.chance(0.3)) return { ...neck, dx: DX.neckDisc, dxText: `HNP C5-6 ${side}`, pain: `neck pain, ${side} arm 저림`, exam: `Spurling ${side} (+), 압통 (+)`, film: 'C-spine AP/Lat: C5-6 disc space narrowing' }
      return { ...neck, dx: DX.neck, dxText: 'neck pain', pain: rng.pick(['neck pain, 자고 일어나서 안 돌아감', 'neck pain, 컴퓨터 오래 하면 심함']), exam: 'trapezius 압통 (+), ROM 제한', film: 'C-spine AP/Lat: loss of lordosis' }
    }
    case 'crash':
      return { ...base, word: 'C-spine', level: ['5,6', 2], shot: 'G4102', dx: DX.whiplash, dxText: 'whiplash injury', pain: '신호 대기 중 뒤에서 받힘, neck pain + LBP', exam: 'C-spine 압통 (+), ROM 제한, SLR (-)', film: 'C-spine AP/Lat: no fracture' }
    case 'shoulder': {
      const shoulder = { ...base, word: 'shoulder', shot: 'G3302' }
      if (flow === 'eswt') return { ...shoulder, dx: DX.calcific, dxText: `calcific tendinitis ${side}`, pain: `${side} shoulder pain, 팔 들 때 심함`, exam: `${side} shoulder 압통 (+)`, film: `${side} shoulder AP/Lat: calcification (+)` }
      if (flow === 'hydro' || rng.chance(0.5)) return { ...shoulder, dx: DX.frozen, dxText: `frozen shoulder ${side}`, pain: `${side} shoulder pain, 밤에 심함, 팔이 안 올라감`, exam: 'FF 110 ABD 90 ER 20, ROM 제한', film: `${side} shoulder AP/Lat: no fracture` }
      return { ...shoulder, dx: DX.cuff, dxText: `RC syndrome ${side}`, pain: `${side} shoulder pain, 옷 입을 때 심함`, exam: `${side} Neer (+), Hawkins (+), 압통 (+)`, film: `${side} shoulder AP/Lat: subacromial spur` }
    }
    case 'knee': {
      const grade = rng.weigh([[1, 18], [2, 47], [3, 35]])
      return { ...base, word: 'knee', shot: 'G7202', dx: side === 'both' ? DX.kneeBoth : DX.knee, dxText: `OA knee ${side} (K-L grade ${grade})`, pain: `${side} knee pain, ${rng.pick(['계단 내려갈 때 심함', '오래 걸으면 붓는다', '앉았다 일어날 때 아픔'])}`, exam: 'crepitus (+), 내측 압통 (+)', film: `${side} knee AP/Lat${side === 'both' && rng.chance(0.85) ? ' 각각' : ''}: K-L grade ${grade}` }
    }
    case 'elbow':
      return { ...base, word: 'elbow', shot: 'G6202', dx: DX.elbow, dxText: `tennis elbow ${side}`, pain: `${side} elbow pain, 물건 들 때 심함`, exam: `${side} 외측 상과 압통 (+), Cozen (+)`, film: `${side} elbow AP/Lat: no bony lesion` }
    case 'hand': {
      if (rng.chance(0.55)) return { ...base, word: 'wrist', shot: 'G6402', dx: DX.wrist, dxText: `de Quervain ${side}`, pain: `${side} wrist pain, 엄지 움직일 때 심함`, exam: 'Finkelstein (+), 압통 (+)', film: `${side} wrist AP/Lat: no fracture` }
      const finger = rng.pick(['thumb', '3rd finger', '4th finger'])
      return { ...base, word: finger, shot: 'G6402', dx: DX.finger, dxText: `trigger finger ${side} ${finger}`, pain: `${side} ${finger} 걸림, 아침에 심함`, exam: 'A1 pulley 압통 (+), locking (+)', film: `${side} hand AP/Lat: no fracture` }
    }
    case 'heel':
      return { ...base, word: 'foot', shot: 'G7502', dx: DX.heel, dxText: `plantar fasciitis ${side}`, pain: `${side} heel pain, 아침 첫발 디딜 때 심함`, exam: `${side} 발뒤꿈치 압통 (+)`, film: `${side} foot AP/Lat: calcaneal spur` }
    case 'ankle':
      return { ...base, word: 'ankle', shot: 'G7402', dx: DX.ankle, dxText: `ankle sprain ${side}`, pain: `${side} ankle 접질림, 부종`, exam: `${side} ATFL 압통 (+), swelling (+)`, film: `${side} ankle AP/Lat: no fracture` }
  }
}

/** 한 일: 처방 · 차트 한 줄 · 비트에 넣는 메모(웹앱이 만드는 글과 같은 모양) */
type Done = { codes: [string, number?, number?][]; line: string; memo: string | null; /** C-arm으로 본 방향 */ views?: string }

/** 분절 수와 좌우 → 청구 횟수 */
const LEVEL_QTY = { one: [1, 1, 1.5, 2], both: [1, 1.5, 2.5, 3] }

function doneOf(slot: Slot, body: Body, rng: Rng): Done {
  const { act, round, person } = slot
  const { side, word } = body
  const one = side === 'both' ? 'Rt' : side
  switch (act) {
    case 'block': {
      // 2차까지 트리암, 3차는 덱사메타손
      const drugs: Done['codes'] = [['A15'], [round === 3 ? 'A19' : 'A21']]
      if (person.site === 'shoulder') {
        const line = `${one} shoulder SSNB ${round}차 (sono guide)`
        return { codes: [['LA247'], ...drugs, ['sono1']], line, memo: `◈${line}` }
      }
      if (person.site === 'knee') {
        const line = `${one} knee FNB ${round}차 (sono guide)`
        return { codes: [['LA274'], ...drugs, ['sono1']], line, memo: `◈${line}` }
      }
      // 투시 기록이 빠진 차트가 가끔 있다(점검에 걸릴 예)
      const guide = rng.chance(0.03) ? '' : ' (C-arm guide)'
      if (body.root) return { codes: [['LA354'], ['A41'], ...drugs, ['carm1']], line: `SNRB L5 ${one}${guide && ' (C-arm guide, 조영제 사용, 영상 저장)'} ${round}차`, memo: '◈SNRB(root)' }
      const [level, count] = body.level
      const right = LEVEL_QTY[side === 'both' ? 'both' : 'one'][count]!
      const qty = rng.chance(0.03) ? right + 0.5 : right // 횟수가 차트와 다른 예
      const neck = person.site !== 'lumbar'
      const tail = `${side}${guide} ${round}차`
      return { codes: [['LA358', qty], ...drugs, ['carm1']], views: guide && (neck ? 'AP/Lat' : 'Obl/AP'), line: `${neck ? 'C-MBB ' : 'MBB '}${level} ${tail}`, memo: `◈MBB ${neck ? 'C ' : ''}${level} ${tail}` }
    }
    case 'ha': {
      const n = side === 'both' ? 2 : 1
      return { codes: [['KK090', n], ['A49', n]], line: `${side} knee IA 아라간 ${round}차`, memo: `◈${side === 'both' ? '양측' : side === 'Rt' ? '우측' : '좌측'} 슬관절 강내 연골주사 ${round}회차` }
    }
    case 'once': {
      const drugs: Done['codes'] = [['A21'], ['A15']]
      if (person.site === 'elbow' || person.site === 'heel') return { codes: [['KK061'], ...drugs, ['sono1']], line: `${one} ${word} 신경간내주사`, memo: '◈신경간내주사' }
      if (person.site === 'hand') return { codes: [['KK062'], ...drugs], line: `${one} ${word} TS 주사`, memo: `◈${word} 건초내주사 시행(triam)` }
      return { codes: [['KK090'], ...drugs, ['sono1']], line: `${one} ${word} IA 주사 (sono guide)`, memo: `◈IA injection of - ${word}(triam)` }
    }
    case 'hydro':
      return { codes: [['MM410'], ['A41'], ['A15'], ['A21'], ['carm1']], line: `${one} shoulder 수압팽창술 (C-arm guide, 조영제 사용, 영상 저장)`, memo: '◈어깨 통증 및 관절운동 제한 지속되어 수압팽창술 시행.' }
    case 'manual':
      return { codes: [['도수']], line: rng.chance(0.04) ? '도수' : `도수치료 ${round}회차 (${word} 부위, 30분 일대일)`, memo: null }
    case 'eswt':
      return { codes: [['ESWT']], line: `ESWT ${round}회차 ${side} ${word}`, memo: null }
    case 'pt':
    case 'ptonly':
      return { codes: therapy(body, rng), line: '물리치료', memo: null }
    default: {
      const pills = rng.chance(0.8)
      const warm = !pills || rng.chance(0.5)
      return { codes: warm ? therapy(body, rng) : [], line: [pills && '약 처방', warm && '물리치료'].filter(Boolean).join(', '), memo: null }
    }
  }
}

function therapy(body: Body, rng: Rng): Done['codes'] {
  // 표층열은 심층열과 함께면 MM015로 낸다. 가끔 MM010으로 낸 것이 점검에 걸린다
  return [['MM020'], [rng.chance(0.015) ? 'MM010' : 'MM015'], ['MM080'], ...(body.traction ? [[body.traction] as [string]] : []), ...(body.word === 'shoulder' && rng.chance(0.3) ? [['MM101'] as [string]] : [])]
}

/** 먹는 약(원외처방, 0원). 위장약이 있으면 위장 상병을 함께 준다 */
function medicine(body: Body, rng: Rng): { codes: Done['codes']; stomach: Dx | null } {
  const days = rng.weigh([[3, 15], [5, 20], [7, 45], [14, 20]])
  const nerve = body.dx === DX.disc || body.dx === DX.stenosis || body.dx === DX.neckDisc
  const codes: Done['codes'] = [[rng.chance(0.6) ? 'ACEC100' : 'CELE200', 2, days], ['EPER50', 3, days]]
  if (nerve && rng.chance(0.4)) codes.push(['PREG75', 2, days])
  else if (rng.chance(0.15)) codes.push(['TRAAP', 2, days])
  const reflux = rng.chance(0.3)
  codes.push([reflux ? 'ESOM20' : 'REBA100', reflux ? 1 : 3, days])
  return { codes, stomach: rng.chance(0.96) ? (reflux ? DX.reflux : DX.gastritis) : null }
}

const cut100 = (won: number) => Math.floor(won / 100) * 100

/** 본인부담. 급여는 보험별 규칙, 비급여는 모두 본인 */
function ownPay(insurance: DemoInsurance, age: number, orders: readonly DemoOrder[], date: string): number {
  let covered = 0
  let own = 0
  for (const item of orders) {
    if (!item.covered) own += item.amount
    else if (item.code === '도수' && date >= MANUAL_COVERED_FROM && insurance !== '자동차보험' && insurance !== '산재') own += cut100(item.amount * 0.95)
    else covered += item.amount
  }
  if (insurance === '자동차보험' || insurance === '산재') return 0
  if (insurance === '일반') return orders.reduce((sum, item) => sum + item.amount, 0)
  if (insurance !== '건강보험') return own + Math.min(covered, 1_000)
  if (age < 65 || covered > 25_000) return own + cut100(covered * 0.3)
  return own + (covered <= 15_000 ? Math.min(covered, 1_500) : cut100(covered * (covered <= 20_000 ? 0.1 : 0.2)))
}

function payOf(own: number, age: number, rng: Rng): DemoPay {
  const pay: DemoPay = { cash: 0, card: 0, transfer: 0, unpaid: 0 }
  if (own === 0) return pay
  const way = rng.weigh<keyof DemoPay>([['card', age >= 70 ? 62 : 80], ['cash', age >= 70 ? 27 : 9], ['transfer', 8], ['unpaid', 1]])
  // 큰 금액은 가끔 현금과 카드로 나눠 낸다
  if (way === 'card' && own >= 30_000 && rng.chance(0.06)) pay.cash = 10_000
  pay[way] += own - pay.cash
  return pay
}

/** 며칠 뒤 → 차트에 적는 말 */
const whenText = (gap: number) => (gap % 7 === 0 || gap > 13 ? `${Math.round(gap / 7)}주 뒤` : `${gap}일 뒤`)

function nextText(slot: Slot, rng: Rng): string | null {
  const book = slot.next
  if (!book) return rng.chance(0.2) ? `${rng.int(1, 2)}주 뒤 재내원` : null
  const when = whenText(book.day - slot.day)
  if (book.kind === '주사') return book.act === 'hydro' ? `${when} 수압팽창술` : `${when} ${book.round}차 주사`
  return `${when} ${book.kind === '진료' ? 'f/u' : book.kind === '도수' ? '도수치료' : 'ESWT'}`
}

/** 오늘에서 며칠 지났나에 따라 메모를 이미 넣은 몫 */
const ENTERED = [0, 0.45, 0.75, 0.9]

export type Base = Pick<DemoVisit, 'key' | 'date' | 'time' | 'chart' | 'doctor' | 'next'>

/** ago = 오늘에서 며칠 전인가(0 = 오늘) */
export function visitOf(slot: Slot, base: Base, ago: number): DemoVisit {
  const { person, act, round, start, shoot, kind } = slot
  const rng = rngOf(mix(person.seed, 1_000 + slot.day))
  const body = bodyOf(person)
  const { date } = base
  const done = doneOf(slot, body, rng)
  const needle = act === 'block' || act === 'ha' || act === 'once' || act === 'hydro'
  const codes: Done['codes'] = []

  // 진찰료: 새로 왔거나 90일이 지났으면 초진, 원장님을 안 봤으면 AA222. 도수 · 충격파만 받은 날은 없을 때가 많다
  const machineOnly = (act === 'manual' || act === 'eswt') && !start && rng.chance(0.8)
  if (!machineOnly) codes.push([kind !== 'return' ? 'AA154' : act === 'ptonly' ? 'AA222' : 'AA254'])
  if (shoot) codes.push([body.shot])
  codes.push(...done.codes)
  if (needle && rng.chance(0.02)) codes.push(['MM080']) // 주사와 물리치료를 같은 날 낸 예
  const drugs = act === 'exam' || act === 'fu' ? done.line.startsWith('약') : needle && act !== 'ha' ? rng.chance(0.35) : start
  const med = drugs ? medicine(body, rng) : null
  if (med) codes.push(...med.codes)
  const orders = codes.map(([code, qty, days]) => order(code, date, qty, days))

  const dx = [dxRow(body.dx, true)]
  if (person.site === 'crash') dx.push(dxRow(DX.backSprain, false))
  if (med?.stomach) dx.push(dxRow(med.stomach, false))

  // 차트. 주사 부위를 안 적은 사람이 가끔 있다(메모에 빈칸이 나는 예)
  const blank = act === 'once' && (person.site === 'hand' || person.site === 'knee') && rng.chance(0.12)
  const worst = 5 + (person.seed % 4)
  const notes: DemoNote[] = []
  if (start) {
    notes.push({ kind: 'subj', text: blank ? `통증 호소, VAS ${worst}` : `${body.pain}, VAS ${worst}` }, { kind: 'exam', text: body.exam })
  } else if (act !== 'ptonly' && !machineOnly) {
    const now = Math.max(1, worst - 1 - Math.min(3, round) - rng.int(0, 1))
    notes.push({ kind: 'subj', text: `${rng.chance(0.06) ? '많이 나아짐' : rng.pick(['치료 후 호전 중, 아직 통증 호소', '조금 나아짐, 밤에 통증 호소', `${rng.int(3, 8)}0% 호전, 움직일 때 통증 호소`])}, VAS ${worst}→${now}` })
    if (act === 'fu' || needle) notes.push({ kind: 'exam', text: person.site === 'shoulder' ? 'FF 130 ABD 110 ER 35, 압통 (+)' : '압통 (+), 이전보다 감소' })
  }
  if (shoot) notes.push({ kind: 'img', text: rng.chance(0.02) ? body.film.replace('AP/Lat', 'AP') : body.film }) // 매수가 차트와 다른 예
  if (done.views && rng.chance(0.93)) notes.push({ kind: 'img', text: `C-arm ${done.views} 영상 저장` })
  if (start || needle) notes.push({ kind: 'dx', text: blank ? 'r/o 염증' : body.dxText })
  notes.push({ kind: 'plan', text: blank ? (person.site === 'hand' ? 'TS 주사' : 'IA 주사') : done.line })
  const after = act === 'ptonly' ? null : nextText(slot, rng)
  if (after) notes.push({ kind: 'plan', text: after })

  const total = orders.reduce((sum, item) => sum + item.amount, 0)
  const patientPay = ownPay(person.insurance, person.age, orders, date)
  return {
    ...base,
    kind,
    orders,
    dx,
    notes,
    memo: memoOf(done.memo, round, ago, rng),
    total,
    patientPay,
    claim: total - patientPay,
    pay: payOf(patientPay, person.age, rng),
  }
}

/** 비트에 든 메모. 오늘 것은 아직 없고, 지난 것은 거의 다 있다. 스물에 하나는 사람이 다르게 적었다 */
function memoOf(memo: string | null, round: number, ago: number, rng: Rng): string | null {
  const late = rng.next()
  const odd = rng.next()
  if (memo === null || late >= (ENTERED[ago] ?? 0.985)) return null
  if (odd < 0.02) return memo.replace(/ \((?:C-arm|sono) guide\)/, '')
  if (odd < 0.035 && round > 1) return memo.replace(`${round}차`, `${round - 1}차`).replace(`${round}회차`, `${round - 1}회차`)
  if (odd < 0.045) return memo.replace('Rt', 'Lt').replace('우측', '좌측')
  return memo
}
