import type { StatsChecks } from '@/types/stats'

// 보는 의원 통째 저장본 화면 글 (stats-snapshot REQ-4204·REQ-4205, 시안 docs/mockups/stats-snapshot). 화면 글자는 모두 이 파일 한 곳이다.
// 상태 한 줄 '비트 자료' 칸(AC-4204.3) · 비트 전용 칸 빈 자리 상자(AC-4204.4) · 확인 필요 경고 카드(AC-4204.5) · 보고 저장 안내 줄(AC-4205.2).
// 글은 requirements.md 글자 그대로다. 날짜·시각 글(stampOf·longDate)은 부르는 쪽이 만들어 넣는다

// 상태 한 줄 칸 갈래: ok·stale = 저장본 있음(그 열쇠의 bit 줄), none = 그 열쇠 줄 없음, custom = 직접 고른 기간·해, old = 고리보다 옛 달, fail = 읽기 실패
export type SnapshotNoteKind = 'none' | 'custom' | 'old' | 'fail'

/** ok·stale 칸의 말 '{저장 시각} 저장' */
export const savedMain = (stamp: string) => `${stamp} 저장`
/** ok·stale 칸의 뒷글 ' · {자료 끝 날}까지 숫자' */
export const savedRest = (asOfDate: string) => ` · ${asOfDate}까지 숫자`
/** 오래됨이면 뒷글 끝에 붙는 글 */
export const STALE_REST = ' · 그 병원 비트 PC가 웹앱을 열면 새로 저장돼요'

/** 저장본 없음 · 직접 고른 기간 · 옛 달 · 읽기 실패 칸의 말·뒷글(AC-4204.3) */
export const SNAP_ITEM_TEXT: Readonly<Record<SnapshotNoteKind, { main: string; rest: string }>> = {
  none: { main: '아직 저장된 숫자가 없어요', rest: ' · 그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요' },
  custom: { main: '직접 고른 기간은 저장하지 않아요', rest: ' · 빠른 단추나 달을 고르면 보여요' },
  old: { main: '이 달은 저장하지 않았어요', rest: ' · 이번 달과 앞 11달만 저장해요' },
  fail: { main: '저장된 숫자를 읽지 못했어요', rest: ' · 인터넷 연결을 확인하고 다시 열어 주세요' },
}

/** 비트 전용 칸 빈 자리 상자 글(AC-4204.4). 단추는 없다 */
export const SNAP_BOX: Readonly<Record<SnapshotNoteKind, { title: string; text: string }>> = {
  none: { title: '아직 저장된 비트 숫자가 없어요', text: '그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요.' },
  custom: {
    title: '이 기간은 비트 숫자를 저장하지 않아요',
    text: '최근 7일·30일·90일·12개월 단추나 이번 달과 앞 11달 중 한 달을 고르면 그 병원 화면과 똑같이 보여요.',
  },
  old: { title: '이 달은 비트 숫자를 저장하지 않아요', text: '이번 달과 앞 11달만 저장해요.' },
  fail: { title: '저장된 비트 숫자를 읽지 못했어요', text: '인터넷 연결을 확인하고 다시 열어 주세요. 오류 번호 E-STATS-READ-FAILED' },
}

/** 확인 필요 경고 카드 제목(AC-4204.5) */
export const CHECK_TITLE = '그 병원 비트 자료에 확인할 기록이 있어요'

/** 경고 카드 글: 0보다 큰 건수만 ' · '로 잇는다. 셋 다 0이면 null(카드 없음) */
export function checkLine({ noChart, duplicate, noFirst }: StatsChecks): string | null {
  const items = [
    noChart > 0 && `차트번호 없는 내원 ${noChart}건`,
    duplicate > 0 && `중복 내원 ${duplicate}건`,
    noFirst > 0 && `첫 내원을 못 찾은 환자 ${noFirst}명`,
  ].filter(Boolean)
  return items.length === 0 ? null : `${items.join(' · ')}이 있어요. 그 병원 비트에서 이 기록을 고치면 다음 저장부터 맞춰져요.`
}

/** 저장한 보고 아래 안내 줄(AC-4205.2) */
export const savedReportNote = (stamp: string) => `${stamp} 저장한 숫자예요. 오늘 보고는 그 병원 비트 PC에서만 볼 수 있어요.`

// ── 누가 보나(spec stats-board AC-10006.2, '시안과 다르게 정한 것' 15) ──
// 관리자 보는 중이면 위 글 그대로('그 병원 비트 PC…'), 우리 병원 원장이 비트 PC가 아닌 곳(휴대폰 · 다른 PC)에서 내 병원 저장본을 보면 내 병원 글('의원 비트 PC…')이다
export type SnapshotWho = 'admin' | 'clinic'

const forClinic = (text: string) => text.replaceAll('그 병원 비트 PC', '의원 비트 PC').replaceAll('그 병원 비트', '의원 비트').replaceAll('그 병원 화면과', '비트 PC 화면과')

/** 상태 칸 글(저장본 없음 · 직접 고른 기간 · 옛 달 · 읽기 실패) */
export function snapItemText(who: SnapshotWho, kind: SnapshotNoteKind): { main: string; rest: string } {
  const text = SNAP_ITEM_TEXT[kind]
  return who === 'admin' ? text : { main: forClinic(text.main), rest: forClinic(text.rest) }
}

/** 비트 칸 빈 자리 상자 글 */
export function snapBoxText(who: SnapshotWho, kind: SnapshotNoteKind): { title: string; text: string } {
  const box = SNAP_BOX[kind]
  return who === 'admin' ? box : { title: forClinic(box.title), text: forClinic(box.text) }
}

/** 오래된 저장본 뒷글 */
export const staleRest = (who: SnapshotWho) => (who === 'admin' ? STALE_REST : forClinic(STALE_REST))

/** 확인 필요 경고 카드 제목 */
export const checkTitle = (who: SnapshotWho) => (who === 'admin' ? CHECK_TITLE : forClinic(CHECK_TITLE))

/** 확인 필요 경고 카드 글(0보다 큰 건수가 없으면 null) */
export function checkText(who: SnapshotWho, checks: StatsChecks): string | null {
  const line = checkLine(checks)
  return line === null || who === 'admin' ? line : forClinic(line)
}
