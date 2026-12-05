// 보고 탭 [PDF로 받기](spec stats-board REQ-10023 AC-10023.1, design.md §10, 요구사항 '시안과 다르게 정한 것' 1).
// 브라우저는 PDF 파일을 바로 만들 수 없어 인쇄 창을 연다(지금 월간 보고서 [인쇄]와 같은 길). 인쇄 창을 여는 동안만
// 문서 제목 = 파일 이름('PDF로 저장'의 파일 이름 칸에 들어감)이고 body에 board-print가 붙어 globals.css 인쇄 규칙
// (쪽 board = A4 세로 · 미리 보기 [data-board-preview]만 · 단추 숨김 · 카드 안 잘림)이 걸린다.
// window.print()는 인쇄 창이 닫힐 때까지 돌아오지 않으므로(크롬) 돌아오면 바로 되돌린다(던져도 finally).
// 돌려주는 값 = 화면이 띄울 알림 글. 고른 카드가 없으면 인쇄 창을 열지 않고 null

export type PrintArgs = { fileName: string; count: number }

const PRINT_CLASS = 'board-print'

export const printReport = ({ fileName, count }: PrintArgs): string | null => {
  if (count < 1) return null
  // 받는 이름 규칙(fileName.ts)이 확장자를 붙여 와도 '….html.pdf'가 되지 않게 이름만 쓴다
  const name = fileName.replace(/\.(html|pdf)$/i, '')
  const title = document.title
  document.title = name
  document.body.classList.add(PRINT_CLASS)
  try {
    window.print()
  } finally {
    document.title = title
    document.body.classList.remove(PRINT_CLASS)
  }
  return `인쇄 창에서 대상을 'PDF로 저장'으로 고르면 ${name}.pdf로 저장돼요 · 고른 ${count}개 카드만 A4에 담겨요`
}
