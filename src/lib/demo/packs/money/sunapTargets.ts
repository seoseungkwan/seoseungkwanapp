import { addDays, isYmd } from '@/lib/analytics/dates'
import type { SunapReply, SunapReplyRowV3, VisitKind } from '@/types/sunap'
import type { BitAnswer, DemoDb, DemoNextKind, DemoVisit, DemoWorld, Row } from '../../types'
import { rngOf, seedOf } from '../../world/rng'

// 수납일지 하루의 비트 원본 답(contact.targets kind 'sunap', 도우미 SunapTargets.cs의 v3 모양). 화면의 Worker가 이것을 읽어 장부를 만든다.
// 명령 자체는 환자 묶음이 등록하고 kind 'sunap'이면 sunapTargets를 부른다(한 명령을 두 묶음이 등록할 수 없다)

/** 도우미는 오늘부터 62일 전까지만 답한다 */
export const SUNAP_DAYS = 62

const KIND: Record<DemoVisit['kind'], VisitKind> = { new: 'new', first90: 'd90', return: 're' }

/** 비트 예약 메모. 설정의 종류 말(groups.ts RSV_KINDS)이 들어 있다 */
const MEMOS: Record<DemoNextKind, readonly string[]> = {
  주사: ['주사', '주사 2차', '블록 2차', '주사 후 경과 확인', '주사치료 3주 뒤', '무릎 주사'],
  진료: ['경과', '경과 관찰', '진료', '검사 결과 진료', '약 다 드시고 진료', '경과 보고 결정'],
  도수: ['도수', '도수 50분', '도수 2회차', '도수 4회차', '도수 패키지'],
  체외충격파: ['충격파', '충격파 2회차', '충격파 3회차', 'ESWT', 'ESWT 5회 중 3회'],
}
/** 종류를 알 수 없는 메모: 장부에 '종류 모름'으로 떠서 직접 고르게 된다 */
const VAGUE = ['보호자와 함께', '오후로 변경 요청', '전화 주시기로 함', '가족분이랑 같이']
/** 예약 있는 사람 이만큼마다 한 명이 모르는 메모다 */
const VAGUE_EVERY = 40

function memoOf(visit: DemoVisit, order: number): string {
  const rng = rngOf(seedOf(`rsv:${visit.key}`))
  return rng.pick(order % VAGUE_EVERY === 7 ? VAGUE : MEMOS[visit.next!.kind])
}

/** 그날 접수 한 줄이 장부 한 줄(이 의원은 하루에 한 사람이 한 번 온다). 접수는 이미 시각 → 차트번호 차례다 */
export function sunapReply(w: DemoWorld, day: string): Extract<SunapReply, { v: 3 }> {
  const visits = w.visitsOn(day)
  let booked = 0
  const rows = visits.map((visit): SunapReplyRowV3 => {
    const { pay, next } = visit
    return [
      visit.chart,
      w.patient(visit.chart)!.name,
      visit.time,
      KIND[visit.kind],
      pay.cash,
      pay.card,
      pay.transfer,
      pay.unpaid,
      [...new Set(visit.orders.map((item) => item.code.toUpperCase()))].sort(),
      next ? [`${next.date}${next.time}`.replace(/\D/g, ''), memoOf(visit, booked++)] : null,
      visit.doctor,
      0,
    ]
  })
  const seen = new Set(visits.map((visit) => visit.doctor))
  return { v: 3, day, unsure: false, rows, paid: [], doctors: w.doctors.filter(({ id }) => seen.has(id)).map(({ id, name }) => [id, name]) }
}

/** contact.targets의 kind 'sunap' 답. 하루씩, 오늘부터 62일 전까지만(그 밖은 도우미처럼 거절) */
export function sunapTargets({ from, to }: Row, _db: DemoDb, w: DemoWorld): BitAnswer {
  if (typeof from !== 'string' || from !== to || !isYmd(from) || from > w.today || from < addDays(w.today, -SUNAP_DAYS)) return { error: 'E-HELPER-BAD-MESSAGE' }
  return { text: JSON.stringify(sunapReply(w, from)) }
}
