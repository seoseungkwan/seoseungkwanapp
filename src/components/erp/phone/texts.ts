import { monthDay } from '@/components/claim/phone/mobile/phoneUi'
import { weekdayOf } from '@/lib/analytics/dates'
import type { ErpEnd, ErpReport } from '@/types/phoneMemo'
import { words, type PhoneEmr } from './words'

// 폰 ERP 화면의 글(specs/phone-erp, 승인 시안 docs/mockups/phone-erp). 끝 화면은 저장한 날 수로만 말한다:
// 모두 저장한 때만 '저장했어요'이고, 일부 · 멈춤 · 막힘 · 저장 못 함은 나눠 적는다(AC-19405.4)

const WEEKDAYS = '월화수목금토일'
/** '2026-12-23' → '12월 23일 (수)' */
export const dayName = (ymd: string): string => `${monthDay(ymd)} (${WEEKDAYS[weekdayOf(ymd) - 1]})`

export type EndView = { tone: 'ok' | 'part'; title: string; rows: [string, string][]; notes: string[] }

const count = (n: number) => n.toLocaleString('ko-KR')
const NOT_CONFIRMED = '확정은 하지 않았어요. ERP에서 보고 직접 해 주세요.'

/** 멈추거나 저장하지 못한 까닭. ERP 창 안내(erp-fill rangeView)와 같은 말이고, 할 일만 폰에서 읽는 말로 */
const reasons = (pc: string): Readonly<Record<ErpReport['why'], string | null>> => ({
  dialog: `ERP 화면에 안내 창이 떠서 멈췄어요. ${pc}에서 그 안내 창을 닫은 뒤 다시 해 주세요.`,
  todayOnly: `이 ERP 계정은 오늘 마감일지만 열 수 있어 채울 수 없어요. ${pc}에서 날짜를 고를 수 있는 계정으로 로그인해 주세요.`,
  noSaveBar: '업무일지 2 저장 줄이 없어 멈췄어요. ERP에 진료실이 하나 이상 있어야 해요.',
  readOnly: `이 ERP 계정은 읽기 전용이라 저장할 수 없어요. ${pc}에서 저장할 수 있는 계정으로 로그인해 주세요.`,
  noSaveButton: 'ERP 저장 단추를 찾지 못해 멈췄어요. ERP 화면이 바뀌었을 수 있어요.',
  dateChanged: '채우는 동안 ERP 마감 일자가 바뀌어 멈췄어요. 그 날은 다시 채워 주세요.',
  cellsMissing: 'ERP 화면에서 찾지 못한 칸이 있어 멈췄어요. ERP 화면이 바뀌었을 수 있어요.',
  unexpected: '채우다가 뜻밖의 문제가 생겨 멈췄어요. 잠시 뒤 다시 해 주세요.',
  draft: 'ERP에 저장하지 않은 입력이 남은 날이라 건드리지 않았어요. ERP에서 그 날을 열어 [되살린 입력 버리기]를 누른 뒤 다시 해 주세요.',
  load: 'ERP가 그날을 불러오지 못했어요.',
  w1: 'ERP가 업무일지 1을 저장하지 못했어요.',
  w2: 'ERP가 업무일지 2를 저장하지 못했어요(업무일지 1은 저장됨).',
  none: null,
})

/** 한 날도 저장하지 못한 제목 */
function noneTitle({ s, skipped }: ErpReport): string {
  if (s === 'stopped') return '채우지 않고 멈췄어요'
  if (s === 'failed') return '저장하지 못했어요'
  if (s === 'done') return skipped > 0 ? '이미 확정한 날이라 채우지 않았어요' : '저장한 날이 없어요'
  return '채우지 못하고 멈췄어요'
}

/** 끝 화면. 결과 모름(report null)과 로그인 필요(login)는 저마다의 화면이 있다 */
export function endOf(end: ErpEnd & { report: ErpReport }, emr: PhoneEmr = 'bit'): EndView {
  const { report, from, to, days, blank } = end
  const { s, days: saved, cells, skipped, failed, missed, why } = report
  const all = saved > 0 && saved >= days
  const rows: [string, string][] = all ? [['채운 칸', `${count(cells)}칸`], ['비워 둔 칸', `${count(blank)}칸`]] : [['저장한 날', `${count(saved)}일`]]
  if (skipped > 0) rows.push(['건너뛴 날', `${count(skipped)}일`])
  if (failed > 0) rows.push(['저장 못 한 날', `${count(failed)}일`])
  if (missed > 0) rows.push(['못 넣은 칸', `${count(missed)}칸`])
  if (all) {
    const title = from === to ? `${monthDay(from)} 마감일지를 저장했어요` : `${days > 1 ? `${count(days)}일` : '하루치'} 마감일지를 저장했어요`
    return { tone: 'ok', title, rows, notes: [words[emr].blank, NOT_CONFIRMED] }
  }
  const reason = s === 'stopped' ? '[멈추기]를 눌러 멈췄어요. 남은 날은 다시 채워 주세요.' : s === 'elsewhere' || s === 'hospital' ? 'ERP 창이 다른 화면으로 바뀌어 멈췄어요. 채우는 동안에는 그 창을 그대로 두어 주세요.' : reasons(words[emr].pc)[why]
  const notes = [
    ...(reason === null ? [] : [reason]),
    ...(skipped > 0 ? ['건너뛴 날은 ERP에서 확정했거나 저장하지 않은 입력이 남은 날이에요.'] : []),
    ...(saved > 0 ? [NOT_CONFIRMED] : []),
  ]
  return { tone: 'part', title: saved > 0 ? `${count(days)}일 중 ${count(saved)}일을 저장했어요` : noneTitle(report), rows, notes }
}
