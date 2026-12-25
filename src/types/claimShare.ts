/**
 * 컴퓨터끼리 고친 청구메모 · 완료 표시 맞추기(specs/claim-share design.md 2 · 3절, ADR-111)에서 서버를 지나는 모양.
 * 모두 잠긴 글이거나 알아볼 수 없는 번호다: 이름 · 차트번호 · 내원번호 · 메모 글이 들 칸이 없다. 푼 글의 모양은 lib/precheck/share에만 있다
 */

/** 잠긴 글 하나: IV(base64) · 잠긴 글(base64) */
export type ShareSealed = { iv: string; body: string }
/** 잠긴 줄: 진료 번호 해시(hex 64자) · 진료일(YYYY-MM-DD) · 잠긴 글 */
export type ShareRow = ShareSealed & { item: string; date: string }
/** 자리('2026-10/1' = 그 달 첫 주)마다 잠근 병원 열쇠 */
export type ShareWraps = Record<string, ShareSealed>
/** 병원 열쇠의 번호와 자리들 */
export type ShareHead = { kid: string; wraps: ShareWraps }
