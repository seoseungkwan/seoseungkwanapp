import {
  UIS_CHIP,
  UIS_KIND_NAME,
  UIS_MISSING_DESC,
  UIS_MISSING_HEAD,
  UIS_RETRY_SAVE,
  UIS_SKIPPED_RSV,
  UIS_SKIPPED_SAME,
  UIS_UNKNOWN_KIND,
  UIS_UPLOAD_DROP,
  UIS_UPLOAD_ERP,
  UIS_UPLOAD_PICK,
  UIS_UPLOAD_PRIVACY,
  UIS_UPLOAD_TITLE,
  uisMissingColumns,
  uisResultCounts,
  uisResultHead,
  uisRowAt,
} from '@/components/uisarang/texts'
import type { FileKey } from '@/types/uisMerge'

// 통계 탭 '의사랑 엑셀 올리기' 칸 글(spec uis-merge requirements.md '화면 글자', 승인 시안 docs/mockups/uis-merge의 T · FILES · LATER · HAP — 글자 그대로).
// texts.test.ts가 시안과 한 글자씩 견준다. '지금 그대로'인 글(ERP · 끌어 놓기 · 고르기 · 개인정보 · 결과 셈 · 칩 · 건너뜀 · 아직 없는 파일 머리)은
// 지금 대시보드 칸 글(components/uisarang/texts.ts)을 그대로 가져다 쓴다. 화면 부품과 TASK-16(useUisMerge · StatsScreen)은 이 한 곳에서 가져간다

// ── 올리기 칸(펼친 모양) ──
export const UM_TITLE = UIS_UPLOAD_TITLE
export const UM_HELP = '의사랑에서 저장한 엑셀과 지난번에 받은 의사랑 합본을 모두 여기에 끌어다 놓거나 [파일 고르기]를 눌러요. 한꺼번에 넣으면 이 PC 안에서 하나로 합쳐요.'
/** 표 제목. 셋째 머리 칸은 기간 이름 그대로 */
export const umListCap = (period: string) => `넣을 파일 · ${period}에 있는지`
export const UM_COL_FILE = '파일'
export const UM_COL_WHERE = '의사랑에서 뽑는 곳'
export const UM_LATER_CAP = '다음 단계에 쓸 파일 · 지금은 넣지 않아도 돼요'
export const UM_LATER_TAG = '다음 단계'
export const UM_LATER_STATUS = '–'
export const UM_GUIDE_OPEN = '뽑는 법'
export const UM_GUIDE_CLOSE = '뽑는 법 접기'
export const umGuideHead = (uisName: string) => `의사랑에서 이렇게 뽑아요 · ${uisName}`
export const UM_STEP_MARKS = ['①', '②', '③', '④'] as const
export const UM_COPY = '처방 코드 복사'
export const UM_COPY_HINT = '처방 목록을 먼저 넣으면 눌려요.'
export const umCopyReady = (count: number) => `처방 코드 ${count}개를 복사할 수 있어요.`
// 시안에 없어 명세가 정한 글(복사 뒤 알림)
export const umCopied = (count: number) => `처방 코드 ${count}개를 복사했어요.`
export const UM_COPY_FAILED = '복사하지 못했어요. 다시 눌러 주세요.'
export const UM_ERP = UIS_UPLOAD_ERP
export const UM_DROP = UIS_UPLOAD_DROP
export const UM_DROPPING = '놓으면 이 PC 안에서 합쳐요'
export const UM_PICK = UIS_UPLOAD_PICK
export const UM_PRIVACY = UIS_UPLOAD_PRIVACY
export const umReading = (count: number) => `파일 ${count}개를 이 PC 안에서 읽고 합치는 중이에요.`

// ── 올리기 칸(접힌 모양) ──
export const UM_FOLDED = '엑셀이나 의사랑 합본을 끌어다 놓거나 [파일 고르기]를 눌러요.'
export const UM_HELP_OPEN = '넣을 파일 보기'
export const UM_HELP_CLOSE = '넣을 파일 접기'
export const umAllHave = (period: string) => `${period} · 넣을 파일이 모두 있어요`

// ── 표 상태 ──
export const UM_STATUS = {
  all: '모두 있어요',
  none: '없어요',
  part: (n: number, m: number) => `${n}일 가운데 ${m}일 있어요`,
  list: (count: number) => `있어요 · 처방 ${count}개`,
  byPaid: '환자별 수납 합으로 채워요',
} as const
export const UM_HAP_STATUS = '넣으면 그 기간 파일이 모두 채워져요'

// ── 넣을 파일(차례 고정) · 합본 줄 · 다음 단계 ──
/** 넣을 파일 한 줄: 쉬운 이름 · 아래 글(의사랑 표) · 뽑는 곳 · 꼬리표 · 뽑는 법 단계(강조는 stepParts가 나눔) */
export type UmFile = { key: FileKey; name: string; uis: string; where: string; tag: string | null; steps: readonly string[] }
export const UM_FILES: readonly UmFile[] = [
  {
    key: 'rxlog',
    name: '처방 기록',
    uis: '특정처방병명 기록',
    where: '진료실 › Ctrl+F',
    tag: null,
    steps: [
      "진료실 화면에서 Ctrl+F를 눌러 '특정처방병명 기록'을 열어요.",
      '처방 칸에 처방 코드를 붙여 넣어요. 아래 [처방 코드 복사]를 누르면 처방 목록의 코드가 모두 복사돼요.',
      "'전체 진료의'에 체크하고 기간(예: 11월 1일~30일)을 고른 뒤 조회해요.",
      "표 위에서 마우스 오른쪽 단추를 누르고 엑셀출력으로 저장해요. 사유를 묻는 창이 뜨면 '통계'처럼 적고 [확인]을 눌러요.",
    ],
  },
  {
    key: 'paid',
    name: '환자별 수납',
    uis: '일일수입통계 아래쪽 표',
    where: '통계 › 수입통계 › 일일수입통계',
    tag: null,
    steps: [
      "통계 › 수입통계 › 일일수입통계를 열고 단위를 '일'로, 기간을 그 달 1일~말일로 골라 조회해요.",
      '아래쪽 표 위에서 마우스 오른쪽 단추를 누르고 엑셀출력으로 저장해요. 사유를 묻는 창이 뜨면 적고 [확인]을 눌러요.',
    ],
  },
  {
    key: 'dayppl',
    name: '환자 목록',
    uis: '내원일별환자현황 아래쪽 표',
    where: '통계 › 인원통계 › 내원일별환자현황',
    tag: null,
    steps: [
      '통계 › 인원통계 › 내원일별환자현황을 열고 기간을 골라 조회해요.',
      "위쪽 표 맨 아래 '합계' 줄을 누르면 아래쪽 표에 그 기간 환자가 모두 나와요.",
      '아래쪽 표 위에서 마우스 오른쪽 단추를 누르고 엑셀출력으로 저장해요. 사유를 묻는 창이 뜨면 적고 [확인]을 눌러요.',
    ],
  },
  {
    key: 'codes',
    name: '처방 목록',
    uis: '기초자료 처방',
    where: '기초자료 › 출력 › 처방',
    tag: '처음 한 번',
    steps: ['기초자료 › 출력 › 처방을 열어요.', "'모두'를 고르고 엑셀출력으로 저장해요. 처방을 새로 만들었을 때만 다시 넣으면 돼요."],
  },
  {
    key: 'daysum',
    name: '날 합계',
    uis: '내원일별환자현황 위쪽 표',
    where: '통계 › 인원통계 › 내원일별환자현황',
    tag: null,
    steps: ['통계 › 인원통계 › 내원일별환자현황을 열고 기간을 골라 조회해요.', '위쪽 표 위에서 마우스 오른쪽 단추를 누르고 엑셀출력으로 저장해요.'],
  },
  {
    key: 'rxqty',
    name: '처방량',
    uis: '기간별처방통계',
    where: '통계 › 진료통계 › 기간별처방통계',
    tag: null,
    steps: [
      '통계 › 진료통계 › 기간별처방통계를 열고 조회일을 하루·한 주(월~일)·한 달(1일~말일) 가운데 하나로 골라요.',
      '위쪽 표 위에서 마우스 오른쪽 단추를 누르고 엑셀출력으로 저장해요.',
    ],
  },
  {
    key: 'paysum',
    name: '매출 합계',
    uis: '일일수입통계 위쪽 표',
    where: '통계 › 수입통계 › 일일수입통계',
    tag: '없어도 돼요',
    steps: [
      '환자별 수납이 있으면 넣지 않아도 돼요. 그 합으로 날마다 매출을 채워요.',
      '넣는다면: 조회일(하루)을 골라 조회한 뒤 위쪽 표 위에서 마우스 오른쪽 단추를 누르고 엑셀출력으로 저장해요.',
    ],
  },
]
/** 종류 열쇠 → 넣을 파일 줄 */
export const umFile = (key: FileKey): UmFile => UM_FILES.find((file) => file.key === key)!

// 뽑는 법 단계에서 시안이 강조한 글(시안 <em>): 메뉴 단축키와 의사랑 메뉴 이름
const STEP_STRONG = /(Ctrl\+F|엑셀출력)/
/** 단계 글을 강조 조각과 보통 조각으로 나눈다(이어 붙이면 원래 글) */
export function stepParts(step: string): Array<{ text: string; strong: boolean }> {
  return step
    .split(STEP_STRONG)
    .map((text, i) => ({ text, strong: i % 2 === 1 }))
    .filter((part) => part.text !== '')
}

export const UM_HAP = { name: '의사랑 합본', uis: '지난번에 받은 합본', where: '이 웹앱 [의사랑 합본 받기]' } as const
/** 다음 단계에 쓸 파일 셋: 이름 · 아래 글(쓰는 곳) · 뽑는 곳 */
export const UM_LATER: ReadonlyArray<{ name: string; use: string; where: string }> = [
  { name: '예약 목록', use: '예약 문자 명단 · 리비짓 · 다음 예약 잡고 간 신환', where: '통계 › 인원통계 › 예약환자통계 (아래쪽 표)' },
  { name: '접수 목록', use: '시간대별 접수 · 머문 시간 · 수납일지', where: '외래접수 › 접수 화면 (의사랑 PC에서 확인)' },
  { name: '청구 명세서', use: '청구 사전점검', where: '보험청구 (의사랑 PC에서 확인)' },
]

// ── 합본 단추 ──
export const UM_HAP_BUTTON = '의사랑 합본 받기'
export const UM_HAP_LINE = '합친 엑셀 하나를 이 PC에만 저장하고, 다음에는 이 파일 하나만 넣으면 돼요.'
export const UM_HAP_NONE = '엑셀을 넣어 합치면 눌려요.'
export const umHapDone = (fileName: string) => `의사랑 합본을 이 PC에 저장했어요 · ${fileName}`

// ── 결과 ──
export const umResultHead = uisResultHead
/** 셈 글: 저장 {n}개 · 받지 않음 {n}개 · 건너뜀 {n}개 — n은 모두 파일 수, 0개인 것은 뺀다 */
export const umResultCounts = uisResultCounts
export const UM_CHIP = UIS_CHIP
/** 처방 목록 줄 종류 글 */
export const umCodesCount = (count: number) => `${count}개`
/** 같은 달 하루 파일 묶음: 이름 `{첫 파일 이름} 외 {n−1}개` · 덮은 글 `{M}월 진료한 {n}일` */
export const umGroupName = (first: string, count: number) => `${first} 외 ${count - 1}개`
export const umGroupDays = (month: string, days: number) => `${month} 진료한 ${days}일`
export const UM_RSV_NAME = UIS_KIND_NAME.rsv
export const UM_UNKNOWN_KIND = UIS_UNKNOWN_KIND
export const umRefusedSpan = (range: string) => `조회일 ${range}`
export const umMissingColumns = uisMissingColumns
export const umRowAt = uisRowAt
export const UM_SKIPPED_RSV = UIS_SKIPPED_RSV
export const UM_SKIPPED_SAME = UIS_SKIPPED_SAME
export const UM_RETRY_SAVE = UIS_RETRY_SAVE
export const UM_MISSING_HEAD = UIS_MISSING_HEAD
export const UM_MISSING_DESC = UIS_MISSING_DESC
export const UM_MEMORY = '합친 자료는 이 창을 닫으면 사라져요. 다음에는 [의사랑 합본 받기]로 받은 파일 하나만 넣으면 돼요.'
