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
  'src/lib/storage/consulting',
  'src/lib/storage/location',
  // 서버만 부르는 것: 문지기 · AI 경로 안쪽(체험은 주소 하나로 답한다) · 고시 모으기(Vercel Cron)
  'src/app/api/ai/notices/collect/',
  'src/lib/auth/',
  'src/middleware.ts',
]

/** 체험에서 부르지 않거나 빈 것이 맞는 표 · 함수와 그 까닭 */
export const DEMO_NAMES_OFF: Readonly<Record<string, string>> = {
  admins: '관리자만: 탭 켜기/끄기 설정',
  tab_access: '관리자만: 탭 켜기/끄기 설정(체험은 모든 탭을 보인다)',
  set_tab_access: '관리자만',
  admin_save_hospital_phrases: '관리자가 다른 의원을 볼 때만',
  admin_save_memo_auto: '관리자가 다른 의원을 볼 때만',
  admin_memo_auto_list: '관리자만',
  admin_uis_rows: '관리자만',
  announce_save: '관리자만: 공지 쓰기',
  announce_delete: '관리자만: 공지 지우기',
  announce_read_clinics: '관리자만: 읽은 의원',
  desk_upload_plan: '데스크 계정만(체험은 원장)',
  desk_claim_upload: '데스크 계정만',
  desk_report_upload: '데스크 계정만',
  desk_sales_marks: '데스크 계정만',
  desk_stats_day_marks: '데스크 계정만',
  desk_stats_month_marks: '데스크 계정만',
  desk_stats_coverage: '데스크 계정만',
  desk_upsert_inj_weeks: '데스크 계정만',
  desk_inj_week_marks: '데스크 계정만',
  desk_upsert_snapshots: '데스크 계정만',
  desk_snapshot_marks: '데스크 계정만',
  gcal_set_off_color: '구글 캘린더를 이은 뒤에만(체험은 연결 전, AC-14005.4)',
  uis_periods: '의사랑 의원만(체험은 비트)',
  claim_month_counts: '빈 표로 시작: 비트 PC 밖에서 보는 건수라 체험(비트 PC)에는 없다',
}
