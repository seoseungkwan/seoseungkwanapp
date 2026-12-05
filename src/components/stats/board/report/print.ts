// 보고 탭 [PDF로 받기](spec stats-board REQ-10023, design.md §10): 문서 제목을 파일 이름으로 잠깐 바꾸고 인쇄 창을 연다.
// Phase 1 빈 자리 — 던지지 않고 아무것도 하지 않는다(null). TASK-10이 채운다.
// 돌려주는 값 = 화면이 띄울 알림 글(시안과 다른 것 1의 글), 아무것도 하지 않았으면 null

export type PrintArgs = { fileName: string; count: number }

export const printReport: (args: PrintArgs) => string | null = () => null
