import { weekdayOf } from '@/lib/analytics/dates'
import type { ErpWhy } from '@/types/erp'

// ERP 마감 목록에 함께 쓰는 글(specs/erp-tab design.md 5절): 빈 칸 까닭 다섯 · 날짜 글 · 짧은 묶음 이름. 까닭 글은 승인 시안 글자 그대로다

export type WhyTone = 'warning' | 'neutral' | 'accent'

/** 빈 칸 까닭 상자 · 엑셀 끝 열에 적는 차례 */
export const WHY_ORDER: readonly ErpWhy[] = ['unpicked', 'unknown', 'missing', 'none', 'direct']

/** tag = 줄 꼬리표 · 엑셀, cell = 칸 글, help = 빈 칸 까닭 상자 */
export const WHY_TEXT: Readonly<Record<ErpWhy, { tag: string; cell: string; tone: WhyTone; help: string }>> = {
  unpicked: {
    tag: '코드를 고르지 않음',
    cell: '코드 안 고름',
    tone: 'warning',
    help: '코드 설정에서 코드를 고르지 않은 줄이라 비워 두었어요. 직접 넣거나 [코드 설정]에서 코드를 고른 뒤 목록을 다시 만들어 주세요.',
  },
  unknown: { tag: '비트로 셀 수 없음', cell: '셀 수 없음', tone: 'neutral', help: '비트로 셀 수 없어 비워 두었어요. 직접 넣어 주세요.' },
  missing: { tag: '못 읽음', cell: '못 읽음', tone: 'warning', help: '그날 엑셀이 없어 비워 두었어요. 그 엑셀을 더 넣거나 직접 넣어 주세요.' },
  none: {
    tag: '의사랑에 없음',
    cell: '의사랑에 없음',
    tone: 'neutral',
    help: '의사랑 통계 합계로는 셀 수 없는 칸이라 비워 두었어요. 직접 넣어 주세요. 계좌이체는 현금수납액에 들어 있고, 내원하지 않은 환자의 미수 · 환불은 일일수입통계에 빠져요.',
  },
  direct: {
    tag: '직접 입력',
    cell: '직접 입력',
    tone: 'accent',
    help: 'ERP에서 손으로 적는 칸이에요. 비트 · 의사랑 숫자로는 채우지 않아 자리만 보여 줘요.',
  },
}

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']

/** '2026-11-02' → '11/2' */
export function shortDay(ymd: string): string {
  const [, m, d] = ymd.split('-').map(Number)
  return `${m}/${d}`
}

/** '2026-11-02' → '11/2 (월)' */
export const dayHead = (ymd: string): string => `${shortDay(ymd)} (${WEEKDAYS[weekdayOf(ymd) - 1]})`

export const isSunday = (ymd: string): boolean => weekdayOf(ymd) === 7

const SHORT_SECTIONS: Readonly<Record<string, string>> = {
  '진료 · 치료현황': '치료현황',
  '치료별 신환/90일초진/재진 건수': '치료별 건수',
  '연령별 신환/90일초진/재진': '연령별',
}

/** 복사 줄 · 칸 이름에 붙이는 짧은 묶음 이름 */
export const shortSection = (text: string): string => SHORT_SECTIONS[text] ?? text

/** 한 줄 글로: 제어 글자(줄 바꿈 · 탭 포함)를 빈칸으로, 빈칸은 하나로, max 글자까지(그림 글자를 반으로 자르지 않는다) */
export function oneLine(text: string, max: number): string {
  const tidy = text.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim()
  return tidy.slice(0, max).replace(/[\ud800-\udbff]$/, '').trim()
}
