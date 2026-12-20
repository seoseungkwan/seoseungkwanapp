import { todayInKorea, weekdayOf } from '@/lib/analytics/dates'

// 한국 시각 글: '2026년 10월 29일 (목) 09:42 (KST)' (AC-008.6), 위쪽 띠 시계는 kstClock.
// 날짜는 dates.ts 한 곳(todayInKorea·weekdayOf), 시각은 Asia/Seoul로 읽는다 → 서버·PC 시간대와 상관없다
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'] // weekdayOf: 1=월 … 7=일

// h23: 자정을 '24:00'이 아니라 '00:00'으로
const KOREA_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** 날짜 '2026년 10월 29일 (목)'와 시각 '09:42' */
function koreaParts(now: Date): { date: string; time: string } {
  const ymd = todayInKorea(now)
  const [year, month, day] = ymd.split('-').map(Number)
  const parts = Object.fromEntries(KOREA_TIME.formatToParts(now).map((p) => [p.type, p.value]))
  return { date: `${year}년 ${month}월 ${day}일 (${WEEKDAYS[weekdayOf(ymd) - 1]})`, time: `${parts.hour}:${parts.minute}` }
}

// 다른 화면(비트 PC 연결 확인 시각 · 환자 수)이 쓰는 옛 글. 끝 ' (KST)'를 떼어 쓰므로 그대로 둔다
export function kstNow(now: Date): string {
  const { date, time } = koreaParts(now)
  return `${date} ${time} (KST)`
}

// 위쪽 띠 시계 글(ui-mockb AC-17202.4, design.md §7): '2026년 12월 18일 (금)　19:12 (한국 시간)' — 날짜와 시각 사이는 전각 빈칸(U+3000, 시안 그대로)
export function kstClock(now: Date): string {
  const { date, time } = koreaParts(now)
  return `${date}\u3000${time} (한국 시간)`
}
