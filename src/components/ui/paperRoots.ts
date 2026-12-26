// ui-glow 설계 §2. file은 저장소 기준 경로, root는 해당 파일에서 data-paper를 단 JSX다.
// 위쪽 띠 로고 · 설정 로고 미리 보기는 울타리가 아니다 — 어두운 작은 판 규칙(LogoPlate · lib/forms/logoTone, ui-mockb AC-17202.3)
export const PAPER_ROOTS: readonly { file: string; root: string }[] = [
  { file: 'src/components/claim/audit/ReportDialog.tsx', root: 'Paper div[data-print-audit-report]' },
  { file: 'src/components/forms/Poster.tsx', root: 'Poster svg[aria-label={label}]' },
  { file: 'src/components/forms/PreviewPanel.tsx', root: 'PreviewPanel div (posterRef를 감싼 A4 칸)' },
  { file: 'src/components/forms/FormsScreen.tsx', root: 'FormsScreen div[data-print-copy]' },
  { file: 'src/components/forms/GuideWorkspace.tsx', root: 'GuideWorkspace div[data-print-copy]' },
  { file: 'src/components/inventory/CountSheet.tsx', root: 'article[aria-label="세기 종이"]' },
  { file: 'src/components/location/report/OnePageReport.tsx', root: 'OnePageReport article, BasisPaper article' },
  { file: 'src/components/location/map/KakaoMap.tsx', root: 'KakaoMap div[aria-label={label}]' },
  { file: 'src/components/notices/week/WeekScreen.tsx', root: 'WeekSheet article' },
  { file: 'src/components/staff/pay/PaySlip.tsx', root: 'PaySlip svg[role="img"]' },
  { file: 'src/components/staff/pay/SlipPart.tsx', root: 'SlipPart div (slipOf 미리보기와 인쇄 사본)' },
  { file: 'src/components/stats/report/InjWeekPaper.tsx', root: 'InjWeekPaper, InjComparePaper, InjRatePaper article[data-print-inj]' },
  { file: 'src/components/stats/report/InjWeekSection.tsx', root: 'InjWeekSection div[ref={papersBox}]' },
  { file: 'src/components/stats/report/MonthlyReport.tsx', root: 'MonthlyReport article[data-print-report]' },
  { file: 'src/components/stats/sections/ReportSection.tsx', root: 'ReportText div[id={boxId}]' },
  { file: 'src/components/consulting/report/ReportPaper.tsx', root: 'ReportPaper div[data-board-preview]' },
  { file: 'src/components/consulting/report/AllReports.tsx', root: 'AllReports div[ref={swatches}] (보이지 않는 칸 — 종이 색을 읽어 PDF에 옮김)' },
  { file: 'src/components/consulting/work/BriefView.tsx', root: 'Sheet div (Panel)' },
  { file: 'src/components/consulting/meeting/Slide.tsx', root: 'Slide section[data-board-card]' },
  { file: 'src/components/consulting/meeting/slides.tsx', root: 'section[aria-label="표지"]' },
  { file: 'src/components/worklog/WorklogScreen.tsx', root: 'WorklogScreen div[ref={sheetArea}] (양식 칸만 — 설명 줄 · 시재는 밖, AC-17102.9)' },
  { file: 'src/components/erp/list/ErpTable.tsx', root: 'ErpTable table' },
  { file: 'src/components/kakao/TalkBubble.tsx', root: 'TalkBubble div (말풍선 바탕 칸)' },
  { file: 'src/components/gcalSettings/colors/ColorPalette.tsx', root: 'GoogleChip span[data-chip] (구글 미리 보기 칩)' },
]

// 항상 울타리 안에서만 쓰는 부품. WorklogSheet는 밖에서도 쓴다. 수납일지 부품은 울타리 밖 어두운 앱 모양이다(사용자 2026-12-20, AC-17102.8).
// GuidePoster는 승인 시안과 SVG 속성까지 같아야 해서(옛 AC-4504.1) 표시를 달지 않고, GuideWorkspace · PreviewPanel 울타리 안에서만 그려진다.
export const PAPER_PARTS: readonly string[] = [
  'src/components/forms/guidePictures.tsx',
  'src/components/forms/GuidePoster.tsx',
]
