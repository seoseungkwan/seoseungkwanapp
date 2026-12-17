import { addMonths, monthOf } from '@/lib/analytics/dates'
import type { AuditGroup, AuditMark, AuditView } from '@/types/audit'
import { monthText, periodText } from './months'

// 위험한 곳의 이름 · 요약 글과 자진신고서 채우기(specs/audit-ready REQ-15303 · REQ-15304). 여기서 만드는 글에는 환자 이름 · 차트번호 · 진료일이 없다

/** 자율점검 일곱은 규칙표의 이름이 심사 말이라 쉬운 말로 바꿔 보인다(시안) */
const PLAIN = new Map([
  ['IJ-08', '관절 주사와 관절천자를 같은 날 같은 관절에 청구'],
  ['LA-25', '상처 처치 날 리도카인만 쓰고 신경차단으로 청구'],
  ['IJ-18', '정맥주사와 수액줄 주사를 같은 날 같이 청구'],
  ['LA-21', '신경차단 부위 · 좌우 · 약이 차트에 없음'],
  ['VF-01', '진찰 없이 물리치료만 한 날 진찰료 전부 청구'],
  ['IJ-10', '약도 배액도 없는데 치료 천자로 청구'],
  ['LA-27', '목 · 가로막 · 교감신경 차단 코드를 잘못 고름'],
])
export const titleOf = (group: Pick<AuditGroup, 'ruleId' | 'title'>) => PLAIN.get(group.ruleId) ?? group.title

export type AuditSummary = {
  /** 한 달도 못 읽어 걸렸는지 모른다: 0건 · '없음'을 보이지 않는다 */
  unknown: boolean
  head: string
  /** 이달이나 지난달에도 나온 항목(없으면 null) */
  recent: string | null
  /** 못 읽은 달(없으면 null) */
  missed: string | null
  /** 자율점검 항목에 걸린 수 · 한 달 평균(버림) */
  total: number
  average: number
}

export function summaryOf(view: AuditView, today: string): AuditSummary {
  const self = view.groups.filter((group) => group.kind === 'self')
  const found = self.filter((group) => group.total > 0)
  const thisMonth = monthOf(today)
  const near = [addMonths(thisMonth, -1), thisMonth]
  const recent = found.filter((group) => near.some((month) => (group.months[month] ?? 0) > 0)).length
  const missed = view.months.filter(({ state }) => state === 'failed').map(({ month }) => month).sort()
  const total = found.reduce((sum, group) => sum + group.total, 0)
  const read = view.months.filter(({ state }) => state === 'done').length
  const unknown = read === 0 && missed.length > 0
  return {
    unknown,
    head: unknown
      ? '읽은 달이 없어 아직 알 수 없어요'
      : found.length > 0
        ? `정부 자율점검에서 걸렸던 항목 ${self.length}가지 중 ${found.length}가지가 우리 의원에도 있어요`
        : '살펴본 달에서는 자율점검 항목에 걸린 진료를 찾지 못했어요',
    recent: recent > 0 ? `이 가운데 ${recent}가지는 ${near.map((month) => `${Number(month.slice(5))}월`).join('이나 ')}에도 나왔어요. 먼저 멈추는 것이 좋아요.` : null,
    missed: missed.length > 0 ? `${missed.map(monthText).join(' · ')}은 못 읽어서 ${unknown ? '걸린 것이 있는지 몰라요' : '이 숫자에 없어요'}.` : null,
    total,
    average: read > 0 ? Math.floor((total * 10) / read) / 10 : 0,
  }
}

/** 서식 제15호의 '신고대상 요양급여비용 항목' 열넷(글 · 차례 그대로) */
export const REPORT_ITEMS = ['기본진료료', '검사료', '영상진단 및 방사선치료료', '투약 및 조제료', '주사료', '마취료', '이학요법료', '정신요법료', '처치 및 수술료 등', '약제비', '입원환자 식대', '보철료', '응급의료 수가', '기타'] as const
export type ReportItem = (typeof REPORT_ITEMS)[number]
/** 규칙 번호(앞 글자) → 신고 항목. 수가표의 장을 따른다: 신경차단 = 마취료, 유발점 주사 · 수압팽창 = 이학요법료, 관절천자 = 검사료. 사람이 고칠 수 있다 */
const ITEMS = new Map<string, ReportItem>([
  ['VF', '기본진료료'],
  ['IJ', '주사료'],
  ['IJ-10', '검사료'],
  ['HY', '주사료'],
  ['LA', '마취료'],
  ['TP', '이학요법료'],
  ['HD', '이학요법료'],
  ['PH', '이학요법료'],
  ['MN', '이학요법료'],
  ['ES', '이학요법료'],
  ['XR', '영상진단 및 방사선치료료'],
  ['AG', '영상진단 및 방사선치료료'],
  ['MR', '영상진단 및 방사선치료료'],
  ['US', '영상진단 및 방사선치료료'],
  ['BM', '검사료'],
  ['VD', '검사료'],
  ['DR', '약제비'],
  ['OP', '약제비'],
])
const itemOf = (ruleId: string) => ITEMS.get(ruleId) ?? ITEMS.get(ruleId.split('-')[0]) ?? '기타'

/** '잘못 청구'로 고른 줄 가운데 지금 보는 달의 것(세부내역 엑셀에 드는 줄과 같다). 열쇠는 `규칙|차트번호|날짜` */
export function wrongOf(view: AuditView, marks: ReadonlyMap<string, AuditMark>): { ruleId: string; month: string }[] {
  const months = new Set(view.months.filter(({ state }) => state === 'done').map(({ month }) => month))
  return [...marks]
    .filter(([, mark]) => mark === 'wrong')
    .map(([key]) => ({ ruleId: key.slice(0, key.indexOf('|')), month: monthOf(key.slice(key.lastIndexOf('|') + 1)) }))
    .filter(({ month }) => months.has(month))
}

export type ReportDraft = { count: number; items: ReportItem[]; period: string; content: string }

/** 서식 제15호의 신고 항목 · 신고 대상기간 · 부당청구 내용 */
export function reportDraft(view: AuditView, marks: ReadonlyMap<string, AuditMark>): ReportDraft {
  const wrong = wrongOf(view, marks)
  const groups = view.groups.flatMap((group) => {
    const count = wrong.filter(({ ruleId }) => ruleId === group.ruleId).length
    return count > 0 ? [{ group, count }] : []
  })
  const items = new Set(groups.map(({ group }) => itemOf(group.ruleId)))
  return {
    count: wrong.length,
    items: REPORT_ITEMS.filter((item) => items.has(item)),
    period: periodText(wrong.map(({ month }) => month)),
    content: ['스스로 점검해 아래 청구가 잘못된 것을 확인했습니다.', ...groups.map(({ group, count }) => `- ${titleOf(group)}: ${count}건`)].join('\n'),
  }
}
