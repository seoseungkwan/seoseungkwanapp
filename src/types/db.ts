// Supabase 표 줄 모양(손으로 씀, supabase CLI 타입 생성은 쓰지 않는다).
// 기준은 supabase/migrations/20261028000000_auth.sql, 청구 설정 표는 20261030000000_precheck_settings.sql
import type { EmrKind } from '@/types/clinicProfile'
import type { DxLink, Grade } from '@/types/precheck'

export type HospitalStatus = 'pending' | 'approved' | 'rejected'

export type HospitalRow = {
  id: string
  owner_id: string
  name: string // 병원 이름 1~50자, 앞뒤 공백 없음
  applicant_name: string // 신청자 이름 1~30자, 앞뒤 공백 없음
  phone: string | null // 숫자 9~11자리
  email: string // 로그인 토큰의 이메일(DB 기본값)
  status: HospitalStatus // 관리자가 set_hospital_status로만 바꾼다
  agreed_at: string
  reviewed_at: string | null
  created_at: string
  emr: EmrKind // 가입 신청 때 고른 쓰는 EMR(기본 'bit', migration 20261119400000_hospital_emr.sql)
}

export type AdminRow = {
  user_id: string
  created_at: string
}

// 통계 숫자 저장 표. 기준은 supabase/migrations/20261101000200_stats.sql(출처 uisarang은 20261127000000_uisarang_upload.sql — stats_days·stats_coverage만, stats_months는 bit·file)
export type StatsSourceColumn = 'bit' | 'file' | 'uisarang'

export type StatsMonthRow = {
  hospital_id: string
  month: string // 'YYYY-MM'
  partial: boolean
  source: StatsSourceColumn
  payload: unknown // 읽은 뒤 validateMonthPayload로 검사한다
  updated_at: string
}

export type StatsDayRow = {
  hospital_id: string
  day: string // 'YYYY-MM-DD'
  partial: boolean
  source: StatsSourceColumn
  payload: unknown // 읽은 뒤 validateDayPayload로 검사한다
  updated_at: string
}

export type StatsCoverageRow = {
  hospital_id: string
  from_day: string // 'YYYY-MM-DD'
  to_day: string // 'YYYY-MM-DD'
  source: StatsSourceColumn
  created_at: string
}

// 통계 탭에서 고른 처방. 기준은 supabase/migrations/20261103000000_rx_picks.sql
export type StatsRxPickRow = {
  hospital_id: string
  code: string // 1~100자, 제어 문자 없음. 한 병원 안에서 대소문자를 가리지 않고 하나다
  name: string // 0~100자, 제어 문자 없음
  pick_order: number // DB가 매기는 고른 차례
}

// 통계 '원장님별 진료' 만든 줄(spec room-rx REQ-9904). 기준은 supabase/migrations/20261202100000_stats_doctor_lines.sql
export type StatsDoctorLineRow = {
  hospital_id: string
  id: string // uuid, DB가 정한다
  kind: 'fresh' | 'dose' // fresh = 신환 재방문 줄, dose = 총투여량 줄
  name: string // 1~40자, 제어 문자 없음
  codes: string[] // 1~30개, 빈 글자·null·제어 문자 없음. 코드마다 100자·대문자로 한 번은 앱 검사(validateDoctorLine)
  line_order: number // DB가 매기는 만든 차례
  created_at: string
}

/** 읽은 만든 줄(lib/storage/doctorLines.ts readDoctorLines). 빼기는 id로 한다 */
export type SavedDoctorLine = { id: string; kind: 'fresh' | 'dose'; name: string; codes: string[] }

/** 더할 만든 줄(addDoctorLine·validateDoctorLine). id·차례는 DB가 정한다 */
export type NewDoctorLine = Omit<SavedDoctorLine, 'id'>

// 통계 '환자가 머문 시간' 고른 처방 코드(spec new-stay REQ-10904). 기준은 supabase/migrations/20261210100000_stats_stay_codes.sql.
// 기본 열쇠 (hospital_id, code) — 한 코드는 한쪽에만 있다. 한 병원 한 종류 30개까지(넘게 넣으면 DB 54000)
export type StayCodeKind = 'view' | 'skip' // view = 볼 처방 코드, skip = 뺄 처방 코드

export type StatsStayCodeRow = {
  hospital_id: string
  kind: StayCodeKind
  code: string // 1~40자, 제어 문자 없음. 앞뒤 빈칸 없앰·대문자·연락처 모양 거부는 앱 검사(validateStayCode)
  created_at: string // 넣은 시각 = 고른 차례
}

/** 읽은 고른 코드(lib/storage/stayCodes.ts readStayCodes, 만든 차례). 넣는 줄도 이 두 칸뿐이다(AC-10908.3) */
export type SavedStayCode = Pick<StatsStayCodeRow, 'kind' | 'code'>

// 주사치료 현황 저장본(spec inj-save REQ-8201). 기준은 supabase/migrations/20261203100000_stats_inj_weeks.sql
export type StatsInjWeekRow = { hospital_id: string; month: string; grp: string; loaded_to: string; page: unknown; updated_at: string }

// 비트 PC에서 한 번 센 합계 저장본(병원마다 한 줄, lib/storage/counted.ts). 기준은 supabase/migrations/20261226230000_stats_courses.sql(우리 의원 경험) ·
// 20261227030000_stats_fresh_years.sql(신환 1년). body는 읽은 뒤 표마다의 검사(courseBodyOf · yearBodyOf)를 지난다
export type StatsCountedRow = { hospital_id: string; body: unknown; updated_at: string }

// 통계 통째 저장본(spec stats-snapshot REQ-4201). 기준은 supabase/migrations/20261204000000_stats_snapshots.sql.
// 열쇠 = (hospital_id, period_key, part). body는 읽은 뒤 validateSnapshotRow로 검사한다
export type StatsSnapshotRow = {
  hospital_id: string
  period_key: string // q7d·q30d·q90d·q12m·m01~m12·all
  part: string // bit·split·rx(q*·m*) · wide·report(all)
  as_of: string // 자료 끝 날 YYYY-MM-DD
  span: { from: string; to: string; prevFrom: string | null; prevTo: string | null }
  sig: string // s + 16진 16자
  body: Record<string, unknown>
  updated_at: string
}

// 의사랑 고른 기간 저장본(spec uis-helper REQ-18110). 기준은 supabase/migrations/20261222120000_uis_helper.sql.
// 열쇠 = (hospital_id, span_from, span_to, part). body는 읽은 뒤 validateUisSpanRow로 검사한다
export type UisSpanStoredRow = {
  hospital_id: string
  span_from: string // YYYY-MM-DD
  span_to: string
  part: string // bit·split·rx·board
  as_of: string
  sig: string
  body: Record<string, unknown>
  updated_at: string
}

// 청구 설정 표(precheck design.md 8-1). hospital_id·updated_at·id는 DB가 정한다(읽기만, 보내지 않는다)
export type ClaimRuleSettingRow = {
  hospital_id: string
  rule_id: string // ^[A-Z]{2}-[0-9]{2,3}[a-z]?$
  enabled: boolean
  grade: Grade | null // null = 규칙표 기본 등급
  updated_at: string
}

export type ClaimHospitalSettingsRow = {
  hospital_id: string
  phrases: object // 원본 병원 문구 설정 모양, 256KB 미만
  dx_links: DxLink[] // 256KB 미만
  updated_at: string
}

/** 날짜별 건수(design.md 8-2, 표는 TASK-19 마이그레이션). 글자 칸이 없다 */
export type ClaimDayCountRow = {
  hospital_id: string
  visit_date: string // YYYY-MM-DD
  visits: number // 그 줄을 올릴 때 claim.dates가 준 진료 수(AC-019.3)
  need_memo: number
  entered: number
  needs_check: number
  skipped: number
  updated_at: string
}

/** 월말 마감 남은 일(design.md 8-2, TASK-22가 쓴다). 글자 칸이 없다 */
export type ClaimMonthCountRow = {
  hospital_id: string
  claim_month: string // 그 달 1일 YYYY-MM-01
  incomplete: number
  missing: number
  flagged: number
  updated_at: string
}

/** 날짜별 완료 표시(spec claim-day-done, 20261108000000_claim_day_closes.sql). 넣기는 visit_date만, hospital_id·closed_at은 DB가 정한다. 글자 칸이 없다 */
export type ClaimDayCloseRow = {
  hospital_id: string
  visit_date: string // YYYY-MM-DD
  closed_at: string // 처음 완료로 바꾼 시각
}

/** 연락 남은 건수(design.md 8-2, TASK-26이 쓴다). 병원마다 한 줄, 글자 칸이 없다 */
export type ContactCountRow = {
  hospital_id: string
  followup_left: number
  injection_left: number
  updated_at: string
}

export type MessageTemplateRow = {
  id: string
  hospital_id: string
  kind: 'injection' | 'followup' | 'reservation' // 예약 안내는 20261108000000_message_templates_reservation.sql부터
  name: string // 1~30자
  body: string // 1~2000자
  sort_order: number // 0~99
  updated_at: string
}
