import { addMonths, isMonth, isYmd, monthOf } from '@/lib/analytics/dates'
import { hasPrivateShape } from '@/lib/payload/validate'
import type { AuditPrep, DocCheck, NoticeField, NoticeSelf } from '@/types/auditPrep'

// 실사 대비의 서류 · 통보 칸에 나오는 글과 저장하는 값 고르기(specs/audit-ready design.md 4절). id는 표 audit_prep에 저장되므로 바꾸지 않는다

export const DOC_GROUPS = [
  { id: 'must', name: '꼭 내야 하는 서류' },
  { id: 'same', name: '신고한 것과 실제가 같은지' },
] as const
export type PrepDoc = { id: string; group: (typeof DOC_GROUPS)[number]['id']; name: string; when: string }
const PERIOD = '조사 기간'
const BEFORE = '조사 기간 + 그 앞 6달'
/** 앞의 다섯은 현지조사 지침 서식 제4호(서류 제출요구서) */
export const DOCS: readonly PrepDoc[] = [
  { id: 'chart', group: 'must', name: '진료기록부 · 엑스레이 사진 · 처방전', when: PERIOD },
  { id: 'receipt', group: 'must', name: '본인부담금 수납대장 · 접수대장', when: PERIOD },
  { id: 'nonpay', group: 'must', name: '비급여 항목 · 비급여 받은 기록', when: PERIOD },
  { id: 'purchase', group: 'must', name: '약 · 재료 산 서류 (거래명세서, 구입 목록)', when: BEFORE },
  { id: 'status', group: 'must', name: '병원 현황 · 직원 현황', when: BEFORE },
  { id: 'staff', group: 'same', name: '직원 입사 · 퇴사 · 근무 시간', when: '지금' },
  { id: 'device', group: 'same', name: '물리치료 · 충격파 · 엑스레이 장비', when: '지금' },
]

/** to: 실사 대비의 안쪽 칸, contacts는 주소록 탭 */
export type StepGo = { name: string; to: 'risk' | 'drug' | 'docs' | 'contacts' }
export type PrepStep = { id: string; when: string; title: string; text: string; go?: StepGo }
const EVE = '조사 전날까지'
const DAY = '조사하는 날 (의원은 보통 1주 안에 끝나요)'
/** 현지조사 통보를 받았을 때 */
export const FIELD_STEPS: readonly PrepStep[] = [
  { id: 'letter', when: '오늘', title: '팩스로 온 통지서 읽기', text: '조사 시작일, 뽑힌 까닭, 낼 서류를 확인해요.' },
  { id: 'lawyer', when: '오늘', title: '의료 변호사와 의사협회에 연락하기', text: '주소록에 적어 둔 곳으로 먼저 전화하세요.', go: { name: '주소록 열기', to: 'contacts' } },
  { id: 'scan', when: '오늘', title: '조사하는 기간만 다시 살펴보기', text: '무엇이 걸릴지 미리 알고 설명을 준비해요. 차트는 고치지 않아요.', go: { name: '그 기간 살펴보기', to: 'risk' } },
  { id: 'papers', when: EVE, title: '서류 다섯 가지 모으기', text: '약 산 서류와 직원 현황은 조사 기간보다 6달 앞 것까지 필요해요.', go: { name: '서류 챙기기', to: 'docs' } },
  { id: 'person', when: EVE, title: '답할 사람 한 명 정하기', text: '원장님이 못 하시면 대리자를 정할 수 있어요.' },
  { id: 'badge', when: DAY, title: '신분증과 조사명령서 확인하기', text: '조사 기간과 범위가 통지서와 같은지 봐요.' },
  { id: 'copy', when: DAY, title: '낸 서류를 목록으로 적고 사본 남기기', text: '무엇을 냈는지 우리도 알고 있어야 해요.' },
  { id: 'sign', when: DAY, title: '확인서는 끝까지 읽고 서명하기', text: '사실과 다르면 고쳐 달라고 하고, 마지막 확인서는 한 부 받아 두세요.' },
  { id: 'opinion', when: '조사가 끝난 뒤', title: '처분 예고가 오면 기한 안에 의견 내기', text: '기한은 온 문서에 적혀 있어요. 이의신청과 소송은 변호사와 정하세요.' },
]
/** 자율점검 통보를 받았을 때 */
export const SELF_STEPS: readonly PrepStep[] = [
  { id: 'letter', when: '이번 주', title: '통보서에서 항목과 기간 확인하기', text: '어떤 청구를 언제 것까지 보라는지 적혀 있어요.' },
  { id: 'scan', when: '이번 주', title: '그 항목만 살펴보기', text: '통보서의 환자 명단과 우리 결과를 맞춰 봐요.', go: { name: '주사약 맞추기', to: 'drug' } },
  { id: 'proof', when: '내기 전까지', title: '맞게 청구한 것은 증거 서류 모으기', text: '진료기록부, 수납대장, 약 산 서류가 필요해요.', go: { name: '서류 챙기기', to: 'docs' } },
  { id: 'sum', when: '내기 전까지', title: '잘못 청구한 것은 건수와 금액 정리하기', text: '돌려주는 데 동의한다는 서류를 같이 내요.' },
  { id: 'report', when: '내기 전까지', title: '심평원 업무포털로 결과 내기', text: '날짜를 못 맞추면 30일 안에서 늦춰 달라고 할 수 있어요.' },
  { id: 'more', when: '낸 뒤', title: '더 내라는 자료가 오면 10일 안에 보내기', text: '답하지 않으면 실사로 이어질 수 있어요.' },
]

export const DONTS = [
  { title: '차트나 장부를 고치거나 지우기', text: '잘못 청구한 것보다 더 크게 문제가 돼요.' },
  { title: '조사를 막거나 자리를 피하기', text: '업무정지 1년 이내, 1천만 원 이하 벌금을 받을 수 있어요.' },
  { title: '읽지 않고 확인서에 서명하기', text: '나중에 처분의 근거가 돼요.' },
] as const
export const KNOWS: readonly { title: string; text?: string }[] = [
  { title: '입원, 해외 출국, 가족 사망이면 조사를 미뤄 달라고 신청할 수 있어요.' },
  { title: '조사 과정을 녹음할 수 있어요.', text: '복지부에 미리 알리고, 조사 나온 분과 범위를 정해야 해요.' },
  { title: '조사 중에 거짓 청구가 나오면 최대 3년 치까지 늘어날 수 있어요.' },
]
export const BASIS: Record<AuditPrep['notice']['kind'], string> = {
  field: '근거: 보건복지부 요양기관 현지조사 지침(2026년 10월)',
  self: '근거: 자율점검제 운영 기준(보건복지부 고시), 현지조사 지침(2026년 10월) 붙임',
}
export const LAWYER = '여기 적힌 것은 준비를 돕는 안내예요. 실제 대응은 변호사와 정하세요.'

// ── 저장하는 값 ──

export const MAX_TEXT = 100
export const NO_DOC: DocCheck = { ok: false, place: '', day: '' }
export const EMPTY_PREP: AuditPrep = {
  docs: {},
  notice: { kind: 'field', field: { got: '', start: '', from: '', to: '', done: [] }, self: { got: '', item: '', done: [] } },
}

export const PRIVATE_TEXT = '전화번호 · 주민번호 · 메일은 적을 수 없어요. 빼면 저장돼요.'
/** 적으면 안 되는 글이면 그 까닭, 괜찮으면 null */
export const prepProblem = (text: string): string | null => (hasPrivateShape(text) ? PRIVATE_TEXT : null)

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const recordOf = (value: unknown) => (isRecord(value) ? value : {})
const cleanText = (value: unknown) => (typeof value === 'string' && prepProblem(value) === null ? value.slice(0, MAX_TEXT) : '')
// 2000년대만 받는다: 해를 잘못 적은 값('0026')이 남은 날 셈에 들지 않게
const cleanDay = (value: unknown) => (typeof value === 'string' && value.startsWith('20') && isYmd(value) ? value : '')
const cleanMonth = (value: unknown) => (typeof value === 'string' && value.startsWith('20') && isMonth(value) ? value : '')
const cleanDone = (value: unknown, steps: readonly PrepStep[]) => (Array.isArray(value) ? steps.filter((step) => value.includes(step.id)).map((step) => step.id) : [])

/** 읽은 값과 보낼 값에서 아는 번호 · 글자 수 · 날짜 모양만 남긴다(AC-15309.3) */
export function cleanPrep(value: unknown): AuditPrep {
  const raw = recordOf(value)
  const rawDocs = recordOf(raw.docs)
  const docs: AuditPrep['docs'] = {}
  for (const { id } of DOCS) {
    const doc = rawDocs[id]
    if (isRecord(doc)) docs[id] = { ok: doc.ok === true, place: cleanText(doc.place), day: cleanDay(doc.day) }
  }
  const notice = recordOf(raw.notice)
  const rawField = recordOf(notice.field)
  const rawSelf = recordOf(notice.self)
  const field: NoticeField = { got: cleanDay(rawField.got), start: cleanDay(rawField.start), from: cleanMonth(rawField.from), to: cleanMonth(rawField.to), done: cleanDone(rawField.done, FIELD_STEPS) }
  const self: NoticeSelf = { got: cleanDay(rawSelf.got), item: cleanText(rawSelf.item), done: cleanDone(rawSelf.done, SELF_STEPS) }
  return { docs, notice: { kind: notice.kind === 'self' ? 'self' : 'field', field, self } }
}

/** 조사하는 진료 기간으로 살펴볼 수 없으면 그 까닭(AC-15307.3, 36달까지) */
export function periodProblem(from: string, to: string, today: string): string | null {
  if (!from || !to) return '조사하는 진료 기간을 먼저 적어 주세요.'
  if (from > to) return '첫 달이 끝 달보다 늦어요. 다시 적어 주세요.'
  if (to > monthOf(today)) return '이번 달까지만 적을 수 있어요.'
  return addMonths(from, 35) < to ? '한 번에 36달까지 살펴볼 수 있어요.' : null
}
