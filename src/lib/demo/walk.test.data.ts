// 체험판에서 열리지 않거나 서버에서만 도는 코드(specs/demo AC-14001.3). 이 길의 표 · 함수는 체험 묶음에 없어도 된다
export const DEMO_PATHS_OFF: readonly string[] = [
  // 관리자 화면: 주소를 쳐도 /dashboard로 간다
  'src/app/(app)/admin/',
  'src/app/(app)/consulting/',
  'src/app/(app)/location/',
  'src/app/api/ai/consulting/',
  'src/app/api/ai/location/',
  'src/components/admin/',
  'src/components/consulting/',
  'src/components/location/',
  'src/lib/consulting/',
  'src/lib/location/',
  // 서버만 부르는 것: 문지기 · AI 경로 안쪽 · 고시 모으기(Vercel Cron)
  'src/app/api/ai/notices/collect/',
  'src/app/api/ai/store.ts',
  'src/lib/auth/',
  'src/middleware.ts',
]
