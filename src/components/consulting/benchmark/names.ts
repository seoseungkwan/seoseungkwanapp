import type { TaskCategory } from '@/types/consulting'

/** 과제 분류의 화면 이름(업무관리와 같은 낱말) */
export const CATEGORY_NAMES: Record<TaskCategory, string> = {
  revenue: '매출', fresh: '신환', revisit: '재방문', booking: '예약', desk: '접수 · 응대', hours: '진료 시간', labor: '인력 · 인건비', stock: '재고 · 재료',
  wait: '대기', equipment: '장비 · 시설', marketing: '홍보', other: '그 밖',
}
/** '2026-12-20' → '12월 20일' */
export const dayText = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`
