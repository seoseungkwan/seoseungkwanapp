import type { BoardPeriod, BoardTemplate } from '@/types/statsBoard'

// 보고 탭 [HTML로 받기](spec stats-board REQ-10022, design.md §9): 저장본의 모든 기간 합계 + 보기 꾸러미를 HTML 파일 하나로 받는다.
// Phase 1 빈 자리 — 던지지 않고 아무것도 하지 않는다(null). TASK-20이 채운다.
// template = 지금 고른 틀(항목 차례는 화면에서 고친 것일 수 있다). 돌려주는 값 = 화면이 띄울 알림 글('{파일 이름} 파일을 받았어요'), 아무것도 하지 않았으면 null

export type DownloadArgs = { fileName: string; template: BoardTemplate; period: BoardPeriod }

export const downloadHtml: (args: DownloadArgs) => Promise<string | null> = () => Promise.resolve(null)
