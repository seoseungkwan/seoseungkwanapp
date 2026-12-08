// 그 의원 지난 메모 한 장(specs/memo-book design.md 1-1, REQ-10501). Worker(lib/precheck/memoBook.ts)가 만들고 화면이 서버 claim_memo_books에 올린다.
// 차트번호 · 이름 · 내원번호 · 진료 날짜는 없다. 날짜는 기간 네 값(from · to · focusFrom · focusTo)뿐이다

/** 묶음 코드 하나: c 처방 코드(대문자, 20자까지) · n 처방 목록 이름(40자까지, 없으면 '') */
export type MemoBookCode = { c: string; n: string }
/** 보이는 글 하나: t 글(1~500자) · v 진료 수 · p 환자 수(2 이상) */
export type MemoBookMemo = { t: string; v: number; p: number }
/** 처방 묶음 하나: codes 늘 함께 나온 처방(없으면 빈 열쇠 묶음) · v 진료 수 · p 환자 수 · once 한 명에게만 쓴 메모(글 수 k · 진료 수 v) · extra 싣지 못한 보이는 글 수 */
export type MemoBookGroup = { codes: MemoBookCode[]; v: number; p: number; memos: MemoBookMemo[]; once: { k: number; v: number }; extra: number }
/** 지난 메모 한 장: from~to 이력 기간 · focusFrom~focusTo 불러온 기간 · memoVisits 실은 묶음 v의 합 · extraGroups 싣지 못한 묶음 수 */
export type MemoBook = { v: 1; from: string; to: string; focusFrom: string; focusTo: string; memoVisits: number; groups: MemoBookGroup[]; extraGroups: number }

/** 한도: 묶음 120 · 묶음마다 글 30 · 전체 글 1,500 · 묶음 코드 6 · 글 500자 · 이름 40자 · jsonb 글 바이트 1,000,000 · 수 200,000 */
export const MEMO_BOOK_LIMITS = { groups: 120, memosPerGroup: 30, memos: 1500, codes: 6, text: 500, name: 40, bytes: 1_000_000, count: 200_000 } as const
