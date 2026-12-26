// 체험판에서 열리는 화면 주소와 브라우저 탭 이름(specs/demo AC-14002.1, design.md 2절). 서버 페이지(탭 이름 · 없는 주소 판정)와
// 브라우저 화면 표(screens.tsx)가 함께 쓴다 → 화면 부품을 가져오지 않는 글자뿐이다.
// 진짜 페이지(app/(app)/…/page.tsx)의 metadata.title과 같다. 다르거나 빠지면 screens.test.tsx가 떨어진다

export const DEMO_TITLES = {
  '/dashboard': '대시보드',
  '/stats': '통계',
  '/stats/explain': '우리 의원 경험',
  '/claim': '청구',
  '/claim/sam': 'SAM점검',
  '/claim/audit': '실사 대비',
  '/claim/setup': '비트 PC 연결',
  '/notices': '고시·공지',
  '/notices/week': '고시·공지 주간 모음',
  '/patients': '환자',
  '/worklog': '업무일지',
  '/sunap': '수납일지',
  '/calendar': '예약',
  '/kakao': '카톡알림',
  '/schedule': '내 일정', // 앱 페이지와 같다(specs/tab-tidy AC-16903.2)
  '/mediai': 'MediAi',
  '/erp': 'ERP 마감',
  '/cashbook': '수입지출',
  '/announce': '공지사항',
  '/ai-report': 'AI 리포트',
  '/forms': '서식',
  '/staff': '직원',
  '/staff/schedule': '직원',
  '/staff/leave': '직원',
  '/staff/pay': '직원',
  '/inventory': '재고',
  '/contacts': '주소록',
  '/library': '자료실',
  '/settings': '설정',
  '/settings/first-run': '처음 질문',
  '/settings/google-calendar': '구글 캘린더',
} as const

export type DemoPath = keyof typeof DEMO_TITLES

/** 체험에서 열리는 화면인가(물려받은 이름 constructor 등은 아니다) */
export const isDemoPath = (path: string): path is DemoPath => Object.hasOwn(DEMO_TITLES, path)
