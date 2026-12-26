import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, expectTypeOf, it } from 'vitest'
import type { ErrorCode } from '@/types/errors'
import type { UisRefuseCode } from '@/types/uisarang'
import { STAFF_ERROR_CODES } from '@/types/staff'
import { ERRORS, errorInfo, isErrorCode } from './errors'

// 의사랑 자료 불러오기(specs/uis-helper): 웹이 정하는 E-UIS- 일곱 + 의사랑 도우미가 주는 E-AUTO- 열셋. 끝 마침표 없음
const UIS_PULL = {
  'E-UIS-OTHER-CLINIC': {
    what: '이 PC의 의사랑 도우미는 다른 의원 것이에요',
    fix: '처음 연결한 의원 계정으로 로그인해 주세요. 의원이 바뀌었으면 오류 번호와 함께 문의해 주세요',
  },
  'E-UIS-NOT-PAIRED': {
    what: '의사랑 도우미와 연결이 끝나지 않았어요',
    fix: '화면을 새로 고쳐 주세요. 그래도 같으면 의사랑 도우미를 껐다 켜 주세요',
  },
  'E-UIS-STORE': {
    what: '이 PC에 둔 의사랑 자료를 읽지 못했어요',
    fix: '[자료 불러오기]를 다시 눌러 주세요. 윈도우 사용자가 바뀌었으면 처음부터 다시 불러와야 해요',
  },
  'E-UIS-PULL': {
    what: '의사랑 자료를 불러오지 못했어요',
    fix: '의사랑 통계가 켜져 있는지 보고 [자료 불러오기]를 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요',
  },
  'E-UIS-PUBLISH': {
    what: '불러온 숫자를 서버에 올리지 못했어요',
    fix: '인터넷 연결을 확인하고 [다시 올리기]를 눌러 주세요. 불러온 자료는 이 PC에 남아 있어요',
  },
  'E-UIS-SPAN': {
    what: '저장된 의사랑 통계를 읽지 못했어요',
    fix: '인터넷 연결을 확인하고 화면을 새로 고쳐 주세요',
  },
  'E-UIS-BOOK': {
    what: '새 엑셀을 만들거나 받지 못했어요',
    fix: '인터넷 연결을 확인하고 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요',
  },
  'E-AUTO-UIS-LOGIN': {
    what: '의사랑 통계에 로그인이 안 돼 있어요',
    fix: '의사랑에서 통계를 열어 로그인한 뒤 [자료 불러오기]를 다시 눌러 주세요',
  },
  'E-AUTO-UIS-SCREEN': {
    what: '의사랑 통계 화면이 달라 누르지 않았어요',
    fix: '의사랑 통계를 껐다 켠 뒤 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요',
  },
  'E-AUTO-UIS-BACKUP': {
    what: '의사랑이 백업 중이라 기다리다 멈췄어요',
    fix: '백업이 끝난 뒤 다시 눌러 주세요. 받은 데까지는 남아 있어요',
  },
  'E-AUTO-UIS-WINDOW': {
    what: '의사랑 통계에 모르는 창이 떠서 멈췄어요',
    fix: '그 창을 읽고 닫은 뒤 다시 눌러 주세요. 받은 데까지는 남아 있어요',
  },
  'E-AUTO-UIS-DATE-SET': {
    what: '의사랑 통계에 날짜를 넣지 못했어요',
    fix: '의사랑 통계를 껐다 켠 뒤 다시 눌러 주세요',
  },
  'E-AUTO-UIS-SAVE': {
    what: '의사랑 엑셀을 저장하지 못했어요',
    fix: '다운로드 폴더에 남은 의사랑 엑셀이 있으면 지우고 다시 눌러 주세요',
  },
  'E-AUTO-UIS-READ': {
    what: '받은 의사랑 엑셀을 읽지 못했어요',
    fix: '한셀 · 엑셀을 모두 닫고 다시 눌러 주세요',
  },
  'E-AUTO-UIS-LEFT': {
    what: '받은 의사랑 엑셀을 지우지 못했어요',
    fix: '한셀 · 엑셀을 모두 닫고 다시 눌러 주세요. 환자 정보가 남지 않게 다음에 저절로 다시 지워요',
  },
  'E-AUTO-UIS-SLOW': {
    what: '의사랑 통계가 응답하지 않아요',
    fix: '의사랑 통계를 껐다 켠 뒤 다시 눌러 주세요. 받은 데까지는 남아 있어요',
  },
  'E-AUTO-BUSY': {
    what: '의사랑 도우미가 다른 일을 하는 중이에요',
    fix: 'ERP 채우기가 끝난 뒤 다시 눌러 주세요',
  },
  'E-AUTO-FIRST': {
    what: '아직 저절로 채우기를 켤 수 없어요',
    fix: '먼저 하루를 채워 ERP 숫자가 맞는지 확인한 뒤 켜 주세요',
  },
  'E-AUTO-LOCKED': {
    what: 'PC가 잠겨 있어 멈췄어요',
    fix: 'PC 잠금을 풀고 다시 눌러 주세요. 받은 데까지는 남아 있어요',
  },
  'E-AUTO-NOT-IDLE': {
    what: 'PC를 쓰는 중이라 멈췄어요',
    fix: 'PC를 안 쓸 때 저절로 이어서 해요',
  },
  'E-AUTO-AGENT': {
    what: '의사랑을 누르는 도우미를 켜지 못했어요',
    fix: '의사랑 도우미를 껐다 켜 주세요. 그래도 같으면 의사랑 도우미를 다시 깔아 주세요',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

// ErrorCode에 번호를 더하거나 빼면 이 목록도 같이 고쳐야 타입 검사가 통과한다
const ALL_CODES = [
  'E-PARSE-COLUMN',
  'E-PARSE-ROW',
  'E-PARSE-EMPTY',
  'E-PARSE-TOO-BIG',
  'E-PARSE-RRN',
  'E-PARSE-UNREADABLE',
  'E-ANALYZE-TIMEOUT',
  'E-ANALYZE-FAILED',
  'E-AUTH-CALLBACK',
  'E-AUTH-START',
  'E-SIGNUP-FAILED',
  'E-ADMIN-FAILED',
  'E-ADMIN-ROLE',
  'E-ADMIN-HIDE',
  'E-ADMIN-DELETE',
  'E-ADMIN-FILES',
  'E-PAGE-FAILED',
  'E-EXT-MISSING',
  'E-HELPER-MISSING',
  'E-HELPER-OLD',
  'E-EXT-OLD',
  'E-BRIDGE-BUSY',
  'E-BRIDGE-DISCONNECTED',
  'E-BRIDGE-REJECTED',
  'E-BRIDGE-BAD-REPLY',
  'E-HELPER-BAD-MESSAGE',
  'E-HELPER-UNKNOWN-COMMAND',
  'E-BIT-NOT-FOUND',
  'E-BIT-DB-FAILED',
  'E-BIT-READ-FAILED',
  'E-BIT-NOT-REGISTERED',
  'E-BIT-HOSPITAL-MISMATCH',
  'E-BIT-REG-NONE',
  'E-BIT-REG-MANY',
  'E-BIT-REG-PLACE',
  'E-STORE-FAILED',
  'E-STORE-BROKEN',
  'E-HELPER-STOPPED',
  'E-LEARN-PERSONAL',
  'E-LEARN-SAVE',
  'E-REVENUE-SAVE-FAILED',
  'E-REVENUE-GROUP-SAVE-FAILED',
  'E-REVENUE-GROUP-LOAD-FAILED',
  'E-STATS-HISTORY',
  'E-STATS-TOO-BIG',
  'E-BIT-DATA-UNSURE',
  'E-BIT-IN-USE',
  'E-STATS-CHANGED',
  'E-STATS-SAVE-FAILED',
  'E-STATS-READ-FAILED',
  'E-STATS-PICK-READ-FAILED',
  'E-STATS-PICK-SAVE-FAILED',
  'E-STATS-GROUP-READ-FAILED',
  'E-STATS-GROUP-SAVE-FAILED',
  'E-STATS-GOAL-SAVE-FAILED',
  'E-STATS-LINE-READ-FAILED',
  'E-STATS-LINE-SAVE-FAILED',
  'E-STATS-STAY-READ-FAILED',
  'E-STATS-STAY-SAVE-FAILED',
  'E-COURSE-NO-DX',
  'E-COURSE-NO-GROUPS',
  'E-COURSE-TOO-BIG',
  'E-COURSE-SAVE-FAILED',
  'E-LIFE-NO-PAYS',
  'E-INJ-GROUP-SAVE-FAILED',
  'E-RULES-LOAD-FAILED',
  'E-SETTINGS-FAILED',
  'E-MEMO-NO-SETTINGS',
  'E-CLAIM-PARTIAL',
  'E-BIT-EXPORT-FAILED',
  'E-INPUT-STOPPED',
  'E-BIT-UNSAVED-RX',
  'E-BIT-UI-CHANGED',
  'E-AI-BUSY',
  'E-AI-LIMIT',
  'E-AI-FAILED',
  'E-AI-NO-DATA',
  'E-AI-READ',
  'E-WORKLOG-SAVE-FAILED',
  'E-WORKLOG-LOAD-FAILED',
  'E-WORKLOG-NOTE-PRIVATE',
  'E-COUNTS-FAILED',
  'E-DAYCLOSE-FAILED',
  'E-PATIENTS-TEMPLATES-READ',
  'E-PATIENTS-TEMPLATES-SAVE',
  'E-PATIENTS-COUNTS-READ',
  'E-PATIENTS-COUNTS-SAVE',
  'E-PATIENTS-SOURCE',
  'E-PATIENTS-SETTINGS-READ',
  'E-PATIENTS-SETTINGS-SAVE',
  'E-PATIENTS-EXCEL',
  'E-FORMS-PRIVATE',
  'E-FORMS-NO-DATE',
  'E-FORMS-SAVE-FAILED',
  'E-FORMS-READ-FAILED',
  'E-FORMS-IMAGE-FAILED',
  'E-FORMS-BG-LIMIT',
  'E-FORMS-BG-QUOTA',
  'E-FORMS-BG-FAILED',
  'E-FORMS-BG-STORE-FAILED',
  'E-INSTALL-READ-FAILED',
  'E-INSTALL-DOWNLOAD-FAILED',
  'E-DESK-READ-FAILED',
  'E-DESK-SAVE-FAILED',
  'E-DESK-EMAIL-BAD',
  'E-DESK-EMAIL-TAKEN',
  'E-DESK-EMAIL-USED',
  'E-DESK-LIMIT',
  'E-CLINIC-READ-FAILED',
  'E-CLINIC-SAVE-FAILED',
  'E-CLINIC-LOGO-FAILED',
  'E-FIRST-RUN-SAVE-FAILED',
  'E-STAFF-READ-FAILED',
  'E-STAFF-SAVE-FAILED',
  'E-STAFF-FILE-FAILED',
  'E-STAFF-EXCEL-FAILED',
  'E-STAFF-IMAGE-FAILED',
  'E-NOTICE-READ',
  'E-NOTICE-SAVE',
  'E-NOTICE-WORDS',
  'E-RULE-AUTO-SAVE',
  'E-INV-READ-FAILED',
  'E-INV-SAVE-FAILED',
  'E-INV-DUPLICATE',
  'E-INV-IN-USE',
  'E-INV-COUNT-DATE',
  'E-INV-PHOTO',
  'E-INV-NO-LINES',
  'E-INV-PRIVATE',
  'E-INV-NO-NAME',
  'E-INV-EXCEL',
  'E-INV-DELETE-FAILED',
  'E-CONTACTS-READ-FAILED',
  'E-CONTACTS-SAVE-FAILED',
  'E-CONTACTS-IMPORT-FAILED',
  'E-CONTACTS-FILE-FORM',
  'E-CONTACTS-FILE-NOT-XLSX',
  'E-CONTACTS-FILE-LOCKED',
  'E-CONTACTS-FILE-EMPTY',
  'E-CONTACTS-FILE-BIG',
  'E-LOC-READ-FAILED',
  'E-LOC-SAVE-FAILED',
  'E-LOC-SOURCE',
  'E-LOC-MAP',
  'E-LOC-PHOTO',
  'E-VIEW-START',
  'E-VIEW-LOG',
  'E-REGION-SAVE',
  'E-COMPARE-READ',
  'E-VIEW-READONLY',
  'E-AUTO-MONTHS',
  'E-AUTO-UPLOAD',
  'E-AUTO-OTHER-BIT',
  'E-LIBRARY-READ-FAILED',
  'E-LIBRARY-FILE-SIZE',
  'E-LIBRARY-FILE-NAME',
  'E-LIBRARY-FILE-EXISTS',
  'E-LIBRARY-UPLOAD-FAILED',
  'E-LIBRARY-DOWNLOAD-FAILED',
  'E-LIBRARY-DELETE-FAILED',
  'E-GCAL-REACH',
  'E-GCAL-KEY',
  'E-GCAL-GONE',
  'E-GCAL-LIMIT',
  'E-GCAL-LOGIN',
  'E-GCAL-OLD',
  'E-GCAL-SERVICE',
  'E-GCAL-URL',
  'E-GCAL-NOKEY',
  'E-GSHEET-NET',
  'E-GSHEET-TIMEOUT',
  'E-GSHEET-CUT',
  'E-GSHEET-DENIED',
  'E-GSHEET-URL',
  'E-GSHEET-SERVER',
  'E-GSHEET-LOGIN',
  'E-GSHEET-NOKEY',
  'E-GSHEET-KEY',
  'E-GSHEET-BUSY',
  'E-GSHEET-TEMPLATE',
  'E-GSHEET-FOLDER',
  'E-GSHEET-DAY',
  'E-GSHEET-LAYOUT',
  'E-GSHEET-SHAPE',
  'E-GSHEET-EXT',
  'E-GSHEET-DECLINED',
  'E-GSHEET-SECRET',
  'E-GSHEET-NOURL',
  'E-GSHEET-NOTEMPLATE',
  'E-GSHEET-OLD',
  'E-GSHEET-FAILED',
  'E-UIS-KIND',
  'E-UIS-PERIOD',
  'E-UIS-ONE-DAY',
  'E-UIS-DATE',
  'E-UIS-FUTURE',
  'E-UIS-FILTER',
  'E-UIS-COLUMN',
  'E-UIS-ROW',
  'E-UIS-TOTAL',
  'E-UIS-TWICE',
  'E-UIS-TOO-MANY',
  'E-UIS-TOO-BIG',
  'E-UIS-UNREADABLE',
  'E-UIS-SAVE-FAILED',
  'E-UIS-READ-FAILED',
  'E-UIS-HAP-VERSION',
  'E-UIS-HAP-SHEET',
  'E-UIS-REPLACED',
  'E-UIS-RXLOG-SHAPE',
  'E-UIS-MERGE-BIG',
  'E-UIS-OTHER-CLINIC',
  'E-UIS-NOT-PAIRED',
  'E-UIS-STORE',
  'E-UIS-PULL',
  'E-UIS-PUBLISH',
  'E-UIS-SPAN',
  'E-UIS-BOOK',
  'E-AUTO-UIS-LOGIN',
  'E-AUTO-UIS-SCREEN',
  'E-AUTO-UIS-BACKUP',
  'E-AUTO-UIS-WINDOW',
  'E-AUTO-UIS-DATE-SET',
  'E-AUTO-UIS-SAVE',
  'E-AUTO-UIS-READ',
  'E-AUTO-UIS-LEFT',
  'E-AUTO-UIS-SLOW',
  'E-AUTO-BUSY',
  'E-AUTO-FIRST',
  'E-AUTO-LOCKED',
  'E-AUTO-NOT-IDLE',
  'E-AUTO-AGENT',
  'E-REVISIT-KEY',
  'E-REVISIT-IP',
  'E-REVISIT-HOSPITAL',
  'E-REVISIT-BUSY',
  'E-REVISIT-NET',
  'E-REVISIT-TIMEOUT',
  'E-REVISIT-FAILED',
  'E-REVISIT-NOKEY',
  'E-REVISIT-READ',
  'E-REVISIT-SAVE',
  'E-REVISIT-TAGS',
  'E-ANNOUNCE-READ-FAILED',
  'E-ANNOUNCE-FILE-SIZE',
  'E-ANNOUNCE-FILE-COUNT',
  'E-ANNOUNCE-SAVE-FAILED',
  'E-ANNOUNCE-DOWNLOAD-FAILED',
  'E-ANNOUNCE-DELETE-FAILED',
  'E-MEMO-BOOK-FAILED',
  'E-MEMO-AUTO-FAILED',
  'E-SAM-NOT-CLAIM',
  'E-SAM-TOO-BIG',
  'E-SAM-FAILED',
  'E-SAM-GONE',
  'E-SAM-NOTICE',
  'E-SAM-SETTINGS',
  'E-AUDIT-FILE',
  'E-AUDIT-FAILED',
  'E-AUDIT-PREP',
  'E-AUDIT-OWN',
  'E-PHONE-LINK',
  'E-PHONE-NO-PC',
  'E-PHONE-BUSY',
  'E-PHONE-NEED-PC',
  'E-PHONE-SIGN',
  'E-PHONE-NOT-PAIRED',
  'E-PHONE-STOPPED',
  'E-PHONE-TOO-BIG',
  'E-PHONE-BAD',
  'E-PHONE-CHANGED',
  'E-PHONE-AWAY',
  'E-PHONE-RECHECK',
  'E-PHONE-GONE',
  'E-PHONE-ERP-SETUP',
  'E-PHONE-ERP-NAME',
  'E-PHONE-ERP-HELPER',
  'E-PHONE-ERP-OLD',
  'E-PHONE-ERP-BUSY',
  'E-PHONE-ERP-OPEN',
  'E-PHONE-ERP-CHANGED',
  'E-PHONE-ERP-SIGN',
  'E-PHONE-ERP-LOST',
  'E-PHONE-UIS',
  'E-PHONE-UIS-BUSY',
  'E-PHONE-UIS-LOCKED',
  'E-PHONE-UIS-IDLE',
  'E-PHONE-UIS-NO-PC',
  'E-PHONE-UIS-OLD',
  'E-PHONE-UIS-LOST',
  'E-PHONE-UIS-OPEN',
  'E-PHONE-UIS-BAD',
  'E-PHONE-UIS-NONE',
  'E-PHONE-UIS-STOPPED',
  'E-PHONE-UIS-PULL',
  'E-PHONE-UIS-BACKUP',
  'E-PHONE-UIS-WINDOW',
  'E-PHONE-UIS-SLOW',
  'E-ERP-WINDOW',
  'E-BIT-LIST-WINDOW',
  'E-BIT-OPEN',
  'E-PHONE-HOST',
  'E-KAKAO-NOKEY',
  'E-KAKAO-KEY',
  'E-KAKAO-MONEY',
  'E-KAKAO-SENDER',
  'E-KAKAO-NET',
  'E-KAKAO-FAILED',
  'E-KAKAO-LIMIT',
  'E-KAKAO-AGAIN',
  'E-KAKAO-READ',
  'E-KAKAO-SAVE',
  'E-KAKAO-TALK',
  'E-KAKAO-TEMPLATE',
  'E-KAKAO-NIGHT',
  'E-KAKAO-NOTALK',
  'E-KAKAO-PHONE',
  'E-KAKAO-DAYMAX',
  'E-ERP-SETTINGS-READ',
  'E-ERP-SETTINGS-SAVE',
  'E-ERP-NO-BROWSER',
  'E-ERP-BUSY',
  'E-ERP-OPEN',
  'E-ERP-JOB',
  'E-CLOSING-FUTURE-DATE',
  'E-MEDIAI-ASK',
  'E-MEDIAI-LIMIT',
  'E-MEDIAI-READ',
  'E-MEDIAI-SAVE',
  'E-MEDIAI-LOGIN',
  'E-MEDIAI-NUMBERS',
  'E-CONSULT-READ',
  'E-CONSULT-SAVE',
  'E-CONSULT-DELETE',
  'E-CONSULT-PRIVACY',
  'E-CONSULT-FILE-SIZE',
  'E-CONSULT-FILE',
  'E-CONSULT-DOWNLOAD',
  'E-CONSULT-AI',
  'E-CASH-READ',
  'E-CASH-SAVE',
] as const satisfies readonly ErrorCode[]

// '병원' 낱말 예외(AC-409.1): 명세가 글자를 정한 번호만. 데스크 메일 둘은 '병원 계정'·'다른 병원'이라고 말해야 뜻이 산다(desk-feedback design.md 표, AC-6304.3).
// 메모 잠금 글은 설정 칸 이름 '병원 문구'를 가리켜야 갈 곳이 보인다(clinic-profile AC-6607.4가 글자를 정함)
const HOSPITAL_WORD_OK: ReadonlySet<ErrorCode> = new Set(['E-DESK-EMAIL-TAKEN', 'E-DESK-EMAIL-USED', 'E-MEMO-NO-SETTINGS'])

// 청구 사전점검 연결 번호(design.md 4-5 중 확장·도우미·통로 것). 비트 접속 번호는 TASK-6이 더한다
const BRIDGE_CODES = [
  'E-EXT-MISSING',
  'E-HELPER-MISSING',
  'E-HELPER-OLD',
  'E-EXT-OLD',
  'E-BRIDGE-BUSY',
  'E-BRIDGE-DISCONNECTED',
  'E-BRIDGE-REJECTED',
  'E-BRIDGE-BAD-REPLY',
  'E-HELPER-BAD-MESSAGE',
  'E-HELPER-UNKNOWN-COMMAND',
] as const satisfies readonly ErrorCode[]

const AUTH_CODES = [
  'E-AUTH-CALLBACK',
  'E-AUTH-START',
  'E-SIGNUP-FAILED',
  'E-ADMIN-FAILED',
  'E-ADMIN-ROLE',
  'E-PAGE-FAILED',
] as const satisfies readonly ErrorCode[]

describe('AC-003.4 ERRORS', () => {
  // 직원 탭 번호(E-STAFF-*, spec staff AC-7610.1)도 번호 타입 ErrorCode에 들어 있다(ErrorCard가 받게)
  it('ErrorCode의 모든 번호가 빠짐없이, 그 밖의 번호 없이 있다 (AC-7610.1 E-STAFF 포함)', () => {
    expectTypeOf<(typeof ALL_CODES)[number]>().toEqualTypeOf<ErrorCode>()
    expect(Object.keys(ERRORS).sort()).toEqual([...ALL_CODES].sort())
  })

  it.each(ALL_CODES)('%s: 무엇이·어떻게 고치나가 비어 있지 않다', (code) => {
    const info = errorInfo(code)
    expect(info.what.trim()).not.toBe('')
    expect(info.fix.trim()).not.toBe('')
  })

  it('E-PARSE-UNREADABLE은 세 가지 확인 사항을 안내한다', () => {
    expect(errorInfo('E-PARSE-UNREADABLE').fix).toBe(
      '① 환자별 소모 통계가 맞나요 ② 보안 프로그램·암호로 잠긴 파일인가요 ③ CSV로 다시 뽑아 보세요',
    )
  })

  it('E-ANALYZE-TIMEOUT은 다시 시도·기간 줄이기를 안내한다', () => {
    expect(errorInfo('E-ANALYZE-TIMEOUT').fix).toBe('다시 시도하거나 기간을 줄여 보세요')
  })
})

describe('AC-9315.1 도우미가 일하는 중에 멈춤', () => {
  it('AC-9315.1: E-HELPER-STOPPED는 시안 notes 글 그대로이고 문구가 있는 번호다', () => {
    expect(errorInfo('E-HELPER-STOPPED')).toEqual({
      what: '도우미가 일하는 중에 멈췄어요',
      fix: '[다시 불러오기]를 눌러 주세요. 또 멈추면 이 번호를 알려 주세요.',
    })
    expect(isErrorCode('E-HELPER-STOPPED')).toBe(true)
    expect(Object.keys(ERRORS)).toContain('E-HELPER-STOPPED')
  })

  it('AC-9315.1: 글은 다른 번호와 같은 말 규칙이다("니다."로 끝나지 않고 "병원"이 없다)', () => {
    const { what, fix } = errorInfo('E-HELPER-STOPPED')
    expect(`${what} ${fix}`).not.toMatch(/니다\./)
    expect(`${what} ${fix}`).not.toContain('병원')
  })
})

describe('AC-012.1 인증 오류 문구', () => {
  it.each(AUTH_CODES)('AC-012.1: %s는 lib/errors.ts에 무엇이·어떻게 고치나가 있다', (code) => {
    expect(Object.keys(ERRORS)).toContain(code)
    const info = errorInfo(code)
    expect(info.what.trim()).not.toBe('')
    expect(info.fix.trim()).not.toBe('')
  })

  it('AC-012.1: E-AUTH-CALLBACK은 목업 로그인 실패 카드 문구 그대로다', () => {
    expect(errorInfo('E-AUTH-CALLBACK')).toEqual({
      what: '구글 로그인을 마치지 못했어요',
      fix: '다시 시도해 보세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })

  it('AC-012.1: E-AUTH-START는 E-AUTH-CALLBACK과 같은 카드 문구다(번호만 다르다)', () => {
    expect(errorInfo('E-AUTH-START')).toEqual(errorInfo('E-AUTH-CALLBACK'))
  })

  it('AC-012.1: E-SIGNUP-FAILED는 가입 신청을 보내지 못했다고 알리고 다시 누르라고 한다', () => {
    const info = errorInfo('E-SIGNUP-FAILED')
    expect(info.what).toBe('가입 신청을 보내지 못했어요')
    expect(info.fix).toContain('다시 눌러 주세요')
  })

  it('AC-012.1: E-ADMIN-FAILED는 신청 상태를 바꾸지 못했다고 알린다', () => {
    const info = errorInfo('E-ADMIN-FAILED')
    expect(info.what).toBe('신청 상태를 바꾸지 못했어요')
    expect(info.fix).toContain('다시 눌러 주세요')
  })

  it('AC-13601.3 · AC-13604.3 · AC-13604.4: 의원 숨기기 · 삭제 · 남은 파일 글(spec clinic-remove 화면 글자 그대로)', () => {
    expect(errorInfo('E-ADMIN-HIDE')).toEqual({
      what: '목록에서 숨기거나 다시 보이게 하지 못했어요',
      fix: '인터넷 연결을 확인하고 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
    expect(errorInfo('E-ADMIN-DELETE')).toEqual({
      what: '의원을 삭제하지 못했어요',
      fix: '인터넷 연결을 확인하고 [삭제]를 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
    expect(errorInfo('E-ADMIN-FILES')).toEqual({
      what: '계정과 자료는 지웠지만 사진 · 서류 파일이 조금 남았어요',
      fix: '[남은 파일 지우기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })

  it('AC-7702.3: E-ADMIN-ROLE은 관리자를 정하거나 빼지 못했다고 알린다(시안 notes.md 글 그대로)', () => {
    expect(errorInfo('E-ADMIN-ROLE')).toEqual({
      what: '관리자를 정하거나 빼지 못했어요',
      fix: '인터넷 연결을 확인하고 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })

  it('AC-012.1: E-PAGE-FAILED는 화면을 열지 못했다고 알리고 [다시 시도]를 안내한다', () => {
    const info = errorInfo('E-PAGE-FAILED')
    expect(info.what).toBe('화면을 열지 못했어요')
    expect(info.fix).toContain('[다시 시도]')
  })

  // ui-90 AC-409.1: E-PAGE-FAILED는 오류 화면이 관리자 메일을 함께 보여서 "관리자에게 메일로"로 바뀌었다
  it.each(AUTH_CODES.filter((code) => code !== 'E-PAGE-FAILED'))(
    'AC-012.1·AC-409.1: %s 문구는 오류 번호와 함께 문의하라고 한다',
    (code) => {
      expect(errorInfo(code).fix).toContain('오류 번호와 함께 문의해 주세요')
    },
  )

  it('AC-012.1·AC-409.1: E-PAGE-FAILED 문구는 오류 번호를 관리자에게 메일로 알리라고 한다', () => {
    expect(errorInfo('E-PAGE-FAILED').fix).toContain('오류 번호를 관리자에게 메일로 알려 주세요')
  })
})

// ui-90 REQ-409: 시안(docs/mockups/ui-90) 문구로 바꾼 네 항목과 모든 문구의 말끝·낱말
describe('AC-409.1 공용 오류 문구', () => {
  it('AC-409.1: E-PAGE-FAILED.fix는 [다시 시도] 뒤 오류 번호를 관리자에게 메일로 알리라고 한다', () => {
    expect(errorInfo('E-PAGE-FAILED')).toEqual({
      what: '화면을 열지 못했어요',
      fix: '잠시 뒤 [다시 시도]를 눌러 주세요. 계속되면 아래 오류 번호를 관리자에게 메일로 알려 주세요.',
    })
  })

  it('AC-409.1: E-BIT-NOT-REGISTERED.what은 "이 PC에 등록한 의원이 없어요"다', () => {
    expect(errorInfo('E-BIT-NOT-REGISTERED').what).toBe('이 PC에 등록한 의원이 없어요')
  })

  it('AC-409.1: E-BIT-HOSPITAL-MISMATCH는 시안의 의원 다름 상자 문구 그대로다', () => {
    expect(errorInfo('E-BIT-HOSPITAL-MISMATCH')).toEqual({
      what: '이 PC의 비트가 등록한 의원과 달라요',
      fix: '우리 의원 비트가 맞으면 [다시 등록]을 눌러요. 이 PC에 뜨는 확인 창에서 전에 등록한 값과 새 값을 보고 [확인]을 눌러요.',
    })
  })

  it('AC-409.1: E-BRIDGE-REJECTED.fix는 비트 PC 연결 화면의 [다시 확인]을 가리킨다', () => {
    expect(errorInfo('E-BRIDGE-REJECTED').fix).toBe(
      '비트 PC 연결 화면에서 [다시 확인]을 누른 뒤 다시 해 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    )
  })

  it.each(ALL_CODES)('AC-409.1: %s의 what·fix에 "병원"(AC-6304.3 예외 둘 빼고)·"설치·연결 확인"이 없고 "니다."로 끝나는 문장이 없다', (code) => {
    const info = errorInfo(code)
    for (const [part, text] of [
      ['what', info.what],
      ['fix', info.fix],
    ] as const) {
      if (!HOSPITAL_WORD_OK.has(code)) expect(text, `${code}.${part}`).not.toContain('병원')
      expect(text, `${code}.${part}`).not.toContain('설치·연결 확인')
      expect(text, `${code}.${part}`).not.toMatch(/니다\./)
    }
  })
})

describe('AC-004.3·AC-004.6·AC-004.7·AC-004.9 연결 오류 번호 문구', () => {
  it.each(BRIDGE_CODES)('%s: lib/errors.ts에 무엇이·어떻게 고치나가 있다', (code) => {
    expect(Object.keys(ERRORS)).toContain(code)
    const info = errorInfo(code)
    expect(info.what.trim()).not.toBe('')
    expect(info.fix.trim()).not.toBe('')
  })

  it.each(BRIDGE_CODES)('%s: 번호는 도우미·확장과 같은 E-… 모양이다', (code) => {
    expect(code).toMatch(/^E-[A-Z0-9]+(?:-[A-Z0-9]+)*$/)
  })

  it('E-EXT-MISSING은 확장 설치를, E-HELPER-MISSING은 도우미 설치를 안내한다', () => {
    expect(errorInfo('E-EXT-MISSING').fix).toContain('확장')
    expect(errorInfo('E-EXT-MISSING').fix).toContain('설치')
    expect(errorInfo('E-HELPER-MISSING').fix).toContain('도우미')
    expect(errorInfo('E-HELPER-MISSING').fix).toContain('설치')
  })

  it('E-HELPER-OLD·E-EXT-OLD는 무엇을 업데이트할지 말한다', () => {
    expect(errorInfo('E-HELPER-OLD').fix).toContain('도우미')
    expect(errorInfo('E-EXT-OLD').fix).toContain('확장')
  })

  // ui-90 TASK-19: 확장 업데이트 안내는 화면에 없는 "1번" 단계를 가리키지 않고, 아래 단추로 새 확장을 받으라고 한다
  it('AC-006.6·ui-90 TASK-19: E-EXT-OLD.fix는 새 확장 안내 문구 그대로다 — "1번"을 가리키지 않는다', () => {
    const fix = errorInfo('E-EXT-OLD').fix
    expect(fix).toBe('이 PC의 확장이 예전 버전이라 청구 화면을 쓸 수 없어요. 아래 단추로 새 확장을 받아 바꾼 뒤 [다시 확인]을 누르세요.')
    expect(fix).not.toContain('1번')
  })

  it('E-BRIDGE-BUSY는 다른 창에서 쓰고 있다고 알린다', () => {
    expect(errorInfo('E-BRIDGE-BUSY').what).toContain('다른 창')
  })
})

// 비트 PC 연결 화면(precheck TASK-6)이 더한 번호: bit.check 단계(find·db·registration)와 등록 단계가 줄 수 있는 것
const BIT_CODES = [
  'E-BIT-NOT-FOUND',
  'E-BIT-DB-FAILED',
  'E-BIT-READ-FAILED',
  'E-BIT-NOT-REGISTERED',
  'E-BIT-HOSPITAL-MISMATCH',
  'E-STORE-FAILED',
  'E-STORE-BROKEN',
  'E-BIT-REG-NONE',
  'E-BIT-REG-MANY',
  'E-BIT-REG-PLACE',
] as const satisfies readonly ErrorCode[]

// 처음 등록이 막힌 곳 번호의 글(precheck design.md 4-5 표 그대로, AC-005.14)
const REG_TEXT = {
  'E-BIT-REG-NONE': {
    what: '이 비트에서 의원 정보를 찾지 못했어요',
    fix: '비트에 의원 정보가 들어 있는지 비트 업체에 물어봐 주세요. 고친 뒤 등록을 다시 해 주세요.',
  },
  'E-BIT-REG-MANY': {
    what: '이 비트에 의원이 둘 이상 들어 있어요',
    fix: '다른 의원 자료가 섞이지 않게 여기서 멈췄어요. 오류 번호와 함께 문의해 주세요.',
  },
  'E-BIT-REG-PLACE': {
    what: '비트 설치 위치나 자료 연결 정보를 알아보지 못했어요',
    fix: '비트를 켜서 로그인되는지 확인한 뒤 등록을 다시 해 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-005.14 처음 등록이 막힌 곳 글(TASK-43)', () => {
  it.each(Object.entries(REG_TEXT))('AC-005.14: %s는 design.md 4-5 표 글 그대로다', (code, text) => {
    expect(errorInfo(code as keyof typeof REG_TEXT)).toEqual(text)
    expect(isErrorCode(code)).toBe(true)
  })

  it('AC-005.14: 세 번호 모두 [다시 등록]·[처음 등록] 단추 이름을 가리키지 않는다, 요양기관번호로 막던 E-BIT-REG-CODE는 없다', () => {
    for (const code of Object.keys(REG_TEXT) as (keyof typeof REG_TEXT)[]) {
      const { what, fix } = errorInfo(code)
      expect(`${what} ${fix}`).not.toContain('[다시 등록]')
      expect(`${what} ${fix}`).not.toContain('[처음 등록]')
    }
    expect(Object.keys(REG_TEXT)).toHaveLength(3)
    expect(isErrorCode('E-BIT-REG-CODE')).toBe(false)
  })
})

describe('AC-006.6 비트 접속·등록 오류 번호 문구', () => {
  it.each(BIT_CODES)('AC-006.6: %s는 lib/errors.ts에 무엇이·어떻게 고치나가 있다', (code) => {
    expect(Object.keys(ERRORS)).toContain(code)
    const info = errorInfo(code)
    expect(info.what.trim()).not.toBe('')
    expect(info.fix.trim()).not.toBe('')
  })

  it('AC-006.6: 등록이 없거나(E-BIT-NOT-REGISTERED) 등록 파일이 깨지면(E-STORE-BROKEN) [처음 등록]을, 병원이 다르면 [다시 등록]을 안내한다', () => {
    expect(errorInfo('E-BIT-NOT-REGISTERED').fix).toContain('[처음 등록]')
    expect(errorInfo('E-STORE-BROKEN').fix).toContain('[처음 등록]')
    expect(errorInfo('E-BIT-HOSPITAL-MISMATCH').fix).toContain('[다시 등록]')
  })

  it('AC-006.1·AC-006.6·AC-009.6: 상태 안내는 승인받은 문구다 — 확장 없음·도우미 없음·도우미 업데이트·확장 업데이트·다른 창', () => {
    expect(errorInfo('E-EXT-MISSING')).toEqual({
      what: '크롬 확장 프로그램이 없어요',
      fix: '아래 1번에서 확장을 설치한 뒤 [다시 확인]을 누르세요.',
    })
    expect(errorInfo('E-HELPER-MISSING')).toEqual({
      what: '도우미가 없어요',
      fix: '아래 2번에서 도우미를 내려받아 설치한 뒤 [다시 확인]을 누르세요.',
    })
    expect(errorInfo('E-HELPER-OLD')).toEqual({
      what: '도우미를 업데이트하세요',
      fix: '이 PC의 도우미가 예전 버전이라 대시보드 숫자와 청구 화면을 쓸 수 없어요. 고치던 메모는 이 PC에 그대로 있어요.',
    })
    expect(errorInfo('E-EXT-OLD').what).toBe('확장을 업데이트하세요')
    expect(errorInfo('E-BRIDGE-BUSY')).toEqual({
      what: '비트 연결을 다른 창에서 쓰고 있어요',
      fix: '비트 연결은 한 창에서만 쓸 수 있어요. 비트 연결을 쓰는 다른 창을 닫고 [다시 확인]을 눌러 주세요.',
    })
  })

  it('AC-006.6: 화면에 없는 [연결 확인] 단추를 가리키지 않는다(설치 화면 단추는 [다시 확인]·[연결 다시 확인])', () => {
    for (const code of ALL_CODES) expect(errorInfo(code).fix, code).not.toContain('[연결 확인]')
  })

  it('AC-006.6: isErrorCode는 lib/errors.ts에 문구가 있는 번호만 참이다(도우미가 준 모르는 번호는 거짓)', () => {
    for (const code of ALL_CODES) expect(isErrorCode(code), code).toBe(true)
    expect(isErrorCode('E-SOMETHING-NEW')).toBe(false)
    expect(isErrorCode('toString')).toBe(false)
    expect(isErrorCode('__proto__')).toBe(false)
  })
})

// 환자 탭(spec patients REQ-609)이 더한 번호
const PATIENTS_CODES = [
  'E-PATIENTS-TEMPLATES-READ',
  'E-PATIENTS-TEMPLATES-SAVE',
  'E-PATIENTS-COUNTS-READ',
  'E-PATIENTS-COUNTS-SAVE',
  'E-PATIENTS-SOURCE',
] as const satisfies readonly ErrorCode[]

describe('AC-609.5 환자 탭 오류 번호 문구', () => {
  it.each(PATIENTS_CODES)('AC-609.5: %s는 lib/errors.ts에 무엇이·어떻게 고치나가 있다', (code) => {
    expect(Object.keys(ERRORS)).toContain(code)
    const info = errorInfo(code)
    expect(info.what.trim()).not.toBe('')
    expect(info.fix.trim()).not.toBe('')
  })

  it('AC-609.5: E-PATIENTS-TEMPLATES-READ는 [다시 불러오기]와 문의를 안내한다', () => {
    expect(errorInfo('E-PATIENTS-TEMPLATES-READ')).toEqual({
      what: '문자 문구를 불러오지 못했어요',
      fix: '인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })

  it('AC-609.5: E-PATIENTS-TEMPLATES-SAVE는 고친 글이 그대로 있고 [다시 저장]을 누르라고 한다', () => {
    expect(errorInfo('E-PATIENTS-TEMPLATES-SAVE')).toEqual({
      what: '문자 문구를 저장하지 못했어요',
      fix: '고친 글은 그대로 있어요. 인터넷 연결을 확인하고 [다시 저장]을 눌러 주세요.',
    })
  })

  it('AC-609.5: E-PATIENTS-COUNTS-READ는 [다시 불러오기]를 안내한다', () => {
    expect(errorInfo('E-PATIENTS-COUNTS-READ')).toEqual({
      what: '남은 건수를 불러오지 못했어요',
      fix: '인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })

  it('AC-609.5: E-PATIENTS-COUNTS-SAVE는 명단을 그대로 쓸 수 있고 [다시 올리기]를 누르라고 한다', () => {
    expect(errorInfo('E-PATIENTS-COUNTS-SAVE')).toEqual({
      what: '남은 건수를 올리지 못했어요',
      fix: '명단은 그대로 쓸 수 있어요. [다시 올리기]를 눌러 주세요.',
    })
  })

  it('AC-609.5: E-PATIENTS-SOURCE는 비트 칸 설정 확인과 [다시 불러오기]·문의를 안내한다', () => {
    expect(errorInfo('E-PATIENTS-SOURCE')).toEqual({
      what: '비트에서 읽은 명단 자료에 맞지 않는 줄이 있어요',
      fix: '비트 통계 화면의 칸 설정을 확인하고 [다시 불러오기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })

  // patients-excel이 더한 셋(PATIENTS_EXCEL)은 아래에서 따로 본다(E-FORMS-BG-를 뺀 AC-3507.5와 같은 방법)
  it('AC-609.5: 이 명세가 더하는 E-PATIENTS- 번호는 이 다섯뿐이다(규칙 C3)', () => {
    const added = Object.keys(ERRORS).filter((code) => code.startsWith('E-PATIENTS-') && !Object.hasOwn(PATIENTS_EXCEL, code))
    expect(added.sort()).toEqual([...PATIENTS_CODES].sort())
  })

  it.each(['E-SETTINGS-FAILED', 'E-COUNTS-FAILED', 'E-BIT-EXPORT-FAILED'])(
    'AC-609.5: %s는 precheck 명세가 더한 번호로 b2bc3cf를 합쳐 들어와 있다',
    (code) => {
      expect(isErrorCode(code)).toBe(true)
    },
  )
})

// 환자 탭 엑셀로 받기 · 리비짓 캘린더용 엑셀(specs/patients-excel design.md 3-4)이 더한 번호. 글은 표 그대로다
const PATIENTS_EXCEL = {
  'E-PATIENTS-SETTINGS-READ': {
    what: '리비짓 설정을 불러오지 못했어요',
    fix: '인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
  },
  'E-PATIENTS-SETTINGS-SAVE': {
    what: '리비짓 설정을 저장하지 못했어요',
    fix: '인터넷 연결을 확인하고 다시 해 주세요.',
  },
  'E-PATIENTS-EXCEL': {
    what: '엑셀 파일을 만들지 못했어요',
    fix: '다시 눌러 주세요. 계속되면 [다시 불러오기]로 명단을 다시 읽어 주세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-9601.4·AC-9603.7·AC-9607.3 환자 탭 엑셀·리비짓 설정 오류 번호 셋', () => {
  it.each(Object.keys(PATIENTS_EXCEL) as Array<keyof typeof PATIENTS_EXCEL>)(
    'AC-9601.4·AC-9603.7·AC-9607.3: %s는 번호가 있고 무엇이·어떻게 고치나가 design.md 3-4 글 그대로다',
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(PATIENTS_EXCEL[code])
    },
  )

  it('AC-9601.4: E-PATIENTS-EXCEL은 엑셀 파일을 만들지 못했다고 알리고 다시 누르라고 한다', () => {
    expect(errorInfo('E-PATIENTS-EXCEL')).toEqual({
      what: '엑셀 파일을 만들지 못했어요',
      fix: '다시 눌러 주세요. 계속되면 [다시 불러오기]로 명단을 다시 읽어 주세요.',
    })
  })

  it('AC-9603.7: E-PATIENTS-SETTINGS-READ는 [다시 불러오기]와 문의를 안내한다', () => {
    expect(errorInfo('E-PATIENTS-SETTINGS-READ')).toEqual({
      what: '리비짓 설정을 불러오지 못했어요',
      fix: '인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })

  it('AC-9607.3·AC-9603.4: E-PATIENTS-SETTINGS-SAVE는 다시 하라고만 한다(체크 상자는 되돌리고 처음 넣는 값은 남으므로 "고친 값은 그대로" 말이 없다)', () => {
    expect(errorInfo('E-PATIENTS-SETTINGS-SAVE')).toEqual({
      what: '리비짓 설정을 저장하지 못했어요',
      fix: '인터넷 연결을 확인하고 다시 해 주세요.',
    })
    expect(errorInfo('E-PATIENTS-SETTINGS-SAVE').fix).not.toContain('그대로')
  })

  it('AC-9601.4·AC-9603.7·AC-9607.3: 세 글에 "병원" 낱말이 없고 "니다."로 끝나는 문장이 없다', () => {
    for (const code of Object.keys(PATIENTS_EXCEL) as Array<keyof typeof PATIENTS_EXCEL>) {
      const { what, fix } = errorInfo(code)
      expect(`${what} ${fix}`, code).not.toContain('병원')
      expect(`${what} ${fix}`, code).not.toMatch(/니다\./)
    }
  })

  it('AC-9601.4·AC-9603.7·AC-9607.3: 이 명세가 더하는 번호는 이 셋뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-PATIENTS-')).sort()).toEqual(
      [...PATIENTS_CODES, ...Object.keys(PATIENTS_EXCEL)].sort(),
    )
    expect(Object.keys(PATIENTS_EXCEL)).toHaveLength(3)
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-9601.4·AC-9603.7·AC-9607.3: 세 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(PATIENTS_EXCEL)) expect(union).toContain(`'${code}'`)
  })
})

// 비트 PC 연결 화면과 환자 탭에 함께 뜨는 번호. 두 화면의 단추가 달라([다시 확인]·[다시 불러오기]) 단추 이름을 말하지 않는다
describe('AC-609.6 두 화면에 함께 뜨는 오류 문구', () => {
  it('AC-609.6: E-BIT-READ-FAILED는 정해 둔 글 그대로이고 단추 이름을 말하지 않는다', () => {
    const info = errorInfo('E-BIT-READ-FAILED')
    expect(info).toEqual({
      what: '비트 자료를 읽지 못했어요',
      fix: '잠시 뒤 다시 해 주세요. 계속되면 비트가 업데이트됐을 수 있으니 오류 번호와 함께 문의해 주세요.',
    })
    expect(info.fix).not.toContain('[')
  })

  it('AC-609.6: E-STORE-FAILED는 정해 둔 글 그대로이고 단추 이름을 말하지 않는다', () => {
    const info = errorInfo('E-STORE-FAILED')
    expect(info).toEqual({
      what: '이 PC의 도우미 저장 폴더를 읽거나 쓰지 못했어요',
      fix: '크롬을 모두 닫았다가 다시 연 뒤 다시 해 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
    expect(info.fix).not.toContain('[')
  })

  it('AC-609.6: E-STORE-BROKEN은 정해 둔 글 그대로다', () => {
    expect(errorInfo('E-STORE-BROKEN')).toEqual({
      what: '이 PC에 저장해 둔 파일이 깨져서 읽지 못했어요',
      fix: '연락 표시 파일이 깨졌다면 다시 불러올 때 빈 상태로 시작해요. 정기 주사 기록은 비트에서 다시 읽고, 연락 표시는 다시 눌러 주세요. 같은 오류가 또 나오면 비트 PC 연결 화면을 열어 [처음 등록]이 보일 때 눌러 주세요. 비트에 이미 넣은 메모는 비트와 비교해 다시 넣지 않아요. 깨진 파일은 지우지 않고 남겨 둬요. 그래도 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })

  it('AC-609.6: E-STORE-BROKEN은 빈 상태로 시작 → [처음 등록] → 문의 차례로 말한다', () => {
    const { fix } = errorInfo('E-STORE-BROKEN')
    const blank = fix.indexOf('다시 불러올 때 빈 상태로 시작해요')
    const register = fix.indexOf('[처음 등록]')
    const contact = fix.indexOf('그래도 계속되면 오류 번호와 함께 문의해 주세요')
    expect(blank).toBeGreaterThanOrEqual(0)
    expect(register).toBeGreaterThan(blank)
    expect(contact).toBeGreaterThan(register)
  })
})

// 비트 PC 연결 화면·청구·통계·매출·대시보드·환자 탭에 함께 뜨는 비트 접속·등록 번호. 곁의 단추가 화면마다 달라
// NOT-FOUND·DB-FAILED는 단추 이름을 말하지 않고, NOT-REGISTERED는 [처음 등록]이 있는 화면 이름을 함께 말한다
describe('AC-609.7 여러 화면에 함께 뜨는 비트 접속·등록 오류 문구', () => {
  it('AC-609.7: E-BIT-NOT-FOUND는 무엇이는 그대로, 어떻게 고치나는 정해 둔 글이고 단추 이름을 말하지 않는다', () => {
    const info = errorInfo('E-BIT-NOT-FOUND')
    expect(info).toEqual({
      what: '이 PC에서 비트를 찾지 못했어요',
      fix: '비트가 설치된 PC(C:\\DrBIT50)에서 이 화면을 열었는지 확인한 뒤 다시 해 주세요.',
    })
    expect(info.fix).not.toContain('[')
  })

  it('AC-609.7: E-BIT-DB-FAILED는 무엇이는 그대로, 어떻게 고치나는 정해 둔 글이고 단추 이름을 말하지 않는다', () => {
    const info = errorInfo('E-BIT-DB-FAILED')
    expect(info).toEqual({
      what: '비트 자료(DB)에 연결하지 못했어요',
      fix: '비트를 켜서 로그인되는지 먼저 확인한 뒤 다시 해 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
    expect(info.fix).not.toContain('[')
  })

  it('AC-609.7: E-BIT-NOT-REGISTERED는 무엇이는 그대로, 어떻게 고치나는 [처음 등록]이 있는 비트 PC 연결 화면을 함께 말한다', () => {
    const info = errorInfo('E-BIT-NOT-REGISTERED')
    expect(info).toEqual({
      what: '이 PC에 등록한 의원이 없어요',
      fix: '비트 PC 연결 화면에서 [처음 등록]을 눌러 비트에 로그인하고, 이 PC에 뜨는 확인 창에서 [확인]을 눌러 주세요.',
    })
    expect(info.fix).toContain('비트 PC 연결 화면에서 [처음 등록]')
  })
})

// spec revenue REQ-007
describe('AC-007.5 매출 저장 실패 문구', () => {
  it('AC-007.5: E-REVENUE-SAVE-FAILED는 lib/errors.ts에 무엇이·어떻게 고치나가 있다(design.md 8절 문구 그대로)', () => {
    expect(ERRORS['E-REVENUE-SAVE-FAILED']).toEqual({
      what: '매출 숫자를 저장하지 못했어요',
      fix: '인터넷 연결을 확인하고 [다시 저장]을 눌러 주세요',
    })
  })
})

// spec revenue REQ-013
describe('AC-013.3 치료 묶음 저장·읽기 실패 문구', () => {
  it('AC-013.3: E-REVENUE-GROUP-SAVE-FAILED는 무엇이·어떻게 고치나가 명세 문구 그대로다', () => {
    expect(ERRORS['E-REVENUE-GROUP-SAVE-FAILED']).toEqual({
      what: '치료 묶음을 저장하지 못했어요',
      fix: '인터넷 연결과 이름이 겹치지 않는지 보고 [다시 저장]을 눌러 주세요',
    })
  })

  it('AC-013.3: E-REVENUE-GROUP-LOAD-FAILED는 무엇이·어떻게 고치나가 명세 문구 그대로다', () => {
    expect(ERRORS['E-REVENUE-GROUP-LOAD-FAILED']).toEqual({
      what: '치료 묶음을 불러오지 못했어요',
      fix: '[다시 불러오기]를 눌러 주세요',
    })
  })
})

describe('REQ-601·REQ-604 비트 대시보드 오류 문구', () => {
  it('AC-601.12: E-BIT-DATA-UNSURE는 신환을 확정할 수 없다고 알리고 확인할 것을 안내한다', () => {
    expect(errorInfo('E-BIT-DATA-UNSURE')).toEqual({
      what: '비트 자료로 신환을 확정할 수 없어요',
      fix: '비트에 차트번호 없는 접수나 중복 접수가 있는지 확인하고, 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })

  it('AC-601.7: E-BIT-IN-USE는 다른 창이 쓰는 중이라고 알리고 [다시 확인]으로 안내한다', () => {
    expect(errorInfo('E-BIT-IN-USE')).toEqual({
      what: '다른 창이 비트 자료를 쓰고 있어요',
      fix: '한 번에 한 창만 비트를 읽을 수 있어요. 그 창의 일이 끝나거나 창을 닫은 뒤 [다시 확인]을 눌러 주세요.',
    })
  })

  it('AC-601.7: 청구 화면의 E-BRIDGE-BUSY 문구는 그대로다', () => {
    // 대시보드가 이 번호를 바꾸지 않는다는 뜻이다. 글자는 사용자가 OK한 새 글자다(2026-11-02 "연결문구 바꿔", specs/revenue TASK-15)
    expect(errorInfo('E-BRIDGE-BUSY').what).toContain('비트 연결을 다른 창에서 쓰고 있어요')
  })

  it('AC-604.3: E-HELPER-OLD는 대시보드 숫자와 청구 화면을 쓸 수 없다고 말한다', () => {
    expect(errorInfo('E-HELPER-OLD').fix).toBe(
      '이 PC의 도우미가 예전 버전이라 대시보드 숫자와 청구 화면을 쓸 수 없어요. 고치던 메모는 이 PC에 그대로 있어요.',
    )
  })
})

describe('REQ-505 통계 오류 번호(도우미가 stats.rows를 거절할 때)', () => {
  it('E-STATS-HISTORY는 신환을 정할 수 없다고 알리고 파일 올리기로 안내한다', () => {
    expect(errorInfo('E-STATS-HISTORY')).toEqual({
      what: '비트에 옛 자료가 따로 있어 신환을 정할 수 없어요',
      fix: '파일 올리기로 통계를 넣어 주세요',
    })
  })

  it('E-STATS-TOO-BIG은 기간을 줄여 다시 불러오라고 안내한다', () => {
    expect(errorInfo('E-STATS-TOO-BIG')).toEqual({
      what: '고른 기간의 진료 기록이 너무 많아요',
      fix: '기간을 줄여 다시 불러오세요',
    })
  })

  it('AC-505.2: E-STATS-CHANGED는 불러오는 사이에 접수가 바뀌었다고 알리고 다시 시도하라고 안내한다', () => {
    expect(errorInfo('E-STATS-CHANGED')).toEqual({
      what: '불러오는 사이에 접수가 바뀌었어요',
      fix: '다시 시도해 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })
})

describe('AC-6102.5 이번 달 목표 저장 실패 번호(stats-insights, 2026-11-18 검토 고침)', () => {
  it("AC-6102.5: E-STATS-GOAL-SAVE-FAILED는 무엇이 '이번 달 목표를 저장하지 못했어요', 어떻게 고치나 '인터넷 연결을 확인하고 [저장]을 다시 눌러 주세요.'다", () => {
    expect(isErrorCode('E-STATS-GOAL-SAVE-FAILED')).toBe(true)
    expect(errorInfo('E-STATS-GOAL-SAVE-FAILED')).toEqual({
      what: '이번 달 목표를 저장하지 못했어요',
      fix: '인터넷 연결을 확인하고 [저장]을 다시 눌러 주세요.',
    })
  })

  it('AC-6102.5: 목표 칸 단추는 [저장]이라 통계 저장 문구의 [다시 저장]을 가리키지 않는다', () => {
    expect(errorInfo('E-STATS-GOAL-SAVE-FAILED').fix).not.toContain('[다시 저장]')
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-6304.3과 같은 방법)
  it('AC-6102.5: 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    expect(union).toContain("'E-STATS-GOAL-SAVE-FAILED'")
  })
})

describe('AC-507.1·AC-507.2 통계 저장·읽기 오류 번호', () => {
  it('AC-507.1: E-STATS-SAVE-FAILED는 저장하지 못했다고 알리고 [다시 저장]을 안내한다', () => {
    expect(errorInfo('E-STATS-SAVE-FAILED')).toEqual({
      what: '통계 숫자를 저장하지 못했어요',
      fix: '인터넷 연결을 확인하고 [다시 저장]을 눌러 주세요',
    })
  })

  it('AC-507.2: E-STATS-READ-FAILED는 읽지 못했다고 알리고 [다시 읽기]를 안내한다', () => {
    expect(errorInfo('E-STATS-READ-FAILED')).toEqual({
      what: '저장된 통계를 읽지 못했어요',
      fix: '잠시 뒤 [다시 읽기]를 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요.',
    })
  })

  it('AC-507.4: E-STATS-READ-FAILED의 fix는 계속되면 오류 번호를 알리라고 하고 what은 그대로다', () => {
    expect(errorInfo('E-STATS-READ-FAILED').what).toBe('저장된 통계를 읽지 못했어요')
    expect(errorInfo('E-STATS-READ-FAILED').fix).toBe(
      '잠시 뒤 [다시 읽기]를 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요.',
    )
  })

  it('AC-507.4: E-ANALYZE-TIMEOUT의 what에는 시간을 적지 않고 fix는 그대로다', () => {
    expect(errorInfo('E-ANALYZE-TIMEOUT').what).toBe('계산이 너무 오래 걸려 멈췄어요')
    expect(errorInfo('E-ANALYZE-TIMEOUT').fix).toBe('다시 시도하거나 기간을 줄여 보세요')
  })
})

// 점검 표 불러오기(precheck TASK-7): Worker가 표 네 개를 import()로 불러오다 실패하거나 모양이 틀리면 점검을 시작하지 않는다
describe('AC-007.5 점검 표 불러오기 오류 문구', () => {
  it('AC-007.5: E-RULES-LOAD-FAILED는 lib/errors.ts에 무엇이·어떻게 고치나가 있다', () => {
    expect(Object.keys(ERRORS)).toContain('E-RULES-LOAD-FAILED')
    expect(isErrorCode('E-RULES-LOAD-FAILED')).toBe(true)
  })

  it('AC-007.5: 점검 규칙표를 불러오지 못해 점검을 시작하지 않았다고 알리고, 오류 카드의 [다시 불러오기]를 안내한다', () => {
    const info = errorInfo('E-RULES-LOAD-FAILED')
    expect(info.what).toContain('규칙표')
    expect(info.what).toContain('점검을 시작하지 않았어요')
    expect(info.fix).toContain('[다시 불러오기]')
    expect(info.fix).toContain('오류 번호와 함께 문의해 주세요')
  })
})

// 청구메모(precheck TASK-14): 병원 설정이 없거나 틀린 병원은 메모를 만들지 않는다
// 잠금 글은 clinic-profile AC-6607.4가 precheck AC-014.8·AC-018.18의 '처음 질문을 먼저' 글을 대신한다(번호는 그대로)
describe('AC-014.8·AC-6607.4 메모 설정 없음 오류 문구', () => {
  it('AC-014.8·AC-6607.4: E-MEMO-NO-SETTINGS는 병원 문구가 아직 없다고 알리고, 설정 → 병원 문구에서 처음 질문이나 기본 문구로 시작하라고 한다', () => {
    expect(isErrorCode('E-MEMO-NO-SETTINGS')).toBe(true)
    expect(errorInfo('E-MEMO-NO-SETTINGS')).toEqual({
      what: '병원 문구가 아직 없어요',
      fix: '설정 → 병원 문구에서 처음 질문을 하거나 기본 문구로 바로 시작해 주세요.',
    })
  })
})

// 규칙 설정(precheck TASK-12): 서버 설정 표를 읽거나 쓰지 못함. 저장 실패는 값을 그대로 두고 [다시 저장], 불러오기 실패는 표 없이 [다시 불러오기]
describe('AC-012.5 설정 저장 오류 문구', () => {
  it('AC-012.5: E-SETTINGS-FAILED는 무엇이·어떻게 고치나가 있고, 저장하던 중일 때만 고친 값이 그대로 있다고 알린다(불러오기 실패에는 고친 값도 표도 없다)', () => {
    expect(isErrorCode('E-SETTINGS-FAILED')).toBe(true)
    const info = errorInfo('E-SETTINGS-FAILED')
    expect(info.what).toContain('설정')
    expect(info.fix).toContain('저장하던 중이었다면 고친 값은 화면에 그대로 있어요')
    expect(info.fix).toContain('다시 눌러')
    expect(info.fix).toContain('오류 번호와 함께 문의해 주세요')
  })
})

// 한 달 자료(precheck TASK-9): 조각이 다 오지 않았거나 모양이 틀리면 Worker가 점검을 돌리지 않고 이 번호만 화면에 알린다
describe('AC-009.2·AC-008.4 한 달 자료 멈춤 오류 문구', () => {
  it('AC-009.2: E-CLAIM-PARTIAL은 자료가 다 오지 않아 점검을 멈췄다고 알리고 [다시 불러오기]로 다시 불러오라고 한다', () => {
    expect(isErrorCode('E-CLAIM-PARTIAL')).toBe(true)
    const info = errorInfo('E-CLAIM-PARTIAL')
    expect(info.what).toBe('자료가 다 오지 않아 점검을 멈췄어요')
    expect(info.fix).toContain('[다시 불러오기]')
    expect(info.fix).toContain('다시 불러오세요')
  })

  it('AC-009.2: E-CLAIM-PARTIAL은 Worker가 죽어 다시 불러와도 안 될 때 화면을 새로 고치라고 안내한다', () => {
    const info = errorInfo('E-CLAIM-PARTIAL')
    expect(info.fix).toContain('새로 고친')
  })

  it('AC-008.4: E-BIT-EXPORT-FAILED(도우미가 비트 통계 화면 표를 꺼내지 못함, design.md 4-5)는 무엇이·어떻게 고치나가 있다', () => {
    expect(isErrorCode('E-BIT-EXPORT-FAILED')).toBe(true)
    const info = errorInfo('E-BIT-EXPORT-FAILED')
    expect(info.what).toContain('비트 통계 화면')
    expect(info.fix).toContain('[다시 불러오기]')
    expect(info.fix).toContain('오류 번호와 함께 문의해 주세요')
  })
})

// AI 리포트(spec ai-report design.md '오류 문구')
const AI_CODES = ['E-AI-BUSY', 'E-AI-LIMIT', 'E-AI-FAILED', 'E-AI-NO-DATA'] as const

describe('AC-502.1·AC-502.2 AI 오류 번호 문구', () => {
  it('AC-502.1 AI 오류 넷은 what·fix가 있고 "병원"·"니다."가 없다', () => {
    for (const code of AI_CODES) {
      const info = errorInfo(code)
      expect(info, code).toBeDefined()
      expect(info.what.trim(), code).not.toBe('')
      expect(info.fix.trim(), code).not.toBe('')
      for (const text of [info.what, info.fix]) {
        expect(text, code).not.toContain('병원')
        expect(text, code).not.toMatch(/니다\.(\s|$)/)
      }
    }
  })

  it('AC-502.2 BUSY는 잠시 뒤 다시, LIMIT는 이번 달 AI 한도, FAILED는 [다시 분석], NO-DATA는 그 달 통계를 먼저 넣으라고 한다', () => {
    expect(errorInfo('E-AI-BUSY').fix).toContain('뒤')
    expect(errorInfo('E-AI-BUSY').fix).toContain('[다시 분석]')
    expect(errorInfo('E-AI-LIMIT').what).toContain('이번 달')
    expect(errorInfo('E-AI-LIMIT').what).toContain('한도')
    expect(errorInfo('E-AI-FAILED').fix).toContain('[다시 분석]')
    expect(errorInfo('E-AI-NO-DATA').fix).toContain('통계')
    expect(errorInfo('E-AI-NO-DATA').fix).toContain('먼저')
  })
})

// AI 리포트 탭 화면(spec ai-report-screen REQ-701). POST가 쓰지 않아 AiErrorCode에는 없고 ErrorCode에만 있다
describe('AC-701.1 저장한 리포트 읽기 오류 문구', () => {
  it('AC-701.1: E-AI-READ는 명세의 글자 그대로다', () => {
    expect(errorInfo('E-AI-READ')).toEqual({
      what: '저장한 AI 리포트를 읽지 못했어요',
      fix: '[다시 읽기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })

  it('AC-701.1: E-AI-READ 문구에 "병원"이 없고 "니다."로 끝나는 문장이 없다', () => {
    const info = errorInfo('E-AI-READ')
    for (const text of [info.what, info.fix]) {
      expect(text).not.toContain('병원')
      expect(text).not.toMatch(/니다\./)
    }
  })
})

// 업무일지(specs/worklog) 오류 번호 셋. 문구는 design.md 11-2절 표 그대로
describe('AC-009.3 업무일지 오류 번호 문구', () => {
  const WORKLOG = {
    'E-WORKLOG-SAVE-FAILED': {
      what: '업무일지를 저장하지 못했어요',
      fix: '적은 값은 화면에 그대로 있어요. [다시 저장]을 눌러 주세요. 계속되면 오류 번호와 함께 관리자에게 알려 주세요.',
    },
    'E-WORKLOG-LOAD-FAILED': {
      what: '이 날 업무일지를 불러오지 못했어요',
      fix: '인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요. 불러오기 전에는 칸을 고칠 수 없어요.',
    },
    'E-WORKLOG-NOTE-PRIVATE': {
      what: '전화번호나 주민번호 같은 글자가 있어 그 칸은 저장하지 않았어요',
      fix: '빨갛게 표시된 칸에서 그 글자를 지우면 바로 저장돼요. 다른 칸은 그대로 저장돼요. 환자 정보는 업무일지에 적지 말아 주세요.',
    },
  } as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

  it.each(Object.entries(WORKLOG) as [keyof typeof WORKLOG, (typeof WORKLOG)[keyof typeof WORKLOG]][])(
    'AC-009.3: %s 문구는 표 그대로이고 말끝이 "~요"다',
    (code, words) => {
      const info = errorInfo(code)
      expect(info).toEqual(words)
      expect(info.what).toMatch(/요$/)
      expect(info.fix).toMatch(/요\.$/)
    },
  )

  it('AC-009.3: E-WORKLOG-NOTE-PRIVATE는 비고뿐 아니라 막힌 칸 전체를 말한다("비고"가 없다)', () => {
    const { what, fix } = errorInfo('E-WORKLOG-NOTE-PRIVATE')
    expect(`${what} ${fix}`).not.toContain('비고')
  })
})

// 메모 화면(precheck TASK-18): 입력 멈춤 번호의 글과 처음 질문의 갈 곳
describe('AC-018.21·AC-018.18 입력 쪽 오류 글', () => {
  it.each([
    ['E-INPUT-STOPPED', '비트 입력을 끝까지 하지 못했어요', '비트 화면을 확인한 뒤 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.'],
    ['E-BIT-UNSAVED-RX', '비트에 저장하지 않은 처방 창이 떠 있어요', '그 창을 마무리한 뒤 다시 눌러 주세요.'],
    ['E-BIT-UI-CHANGED', '비트 화면이 달라져 입력을 멈췄어요', '비트가 업데이트됐을 수 있어요. 아래 칸 이름과 오류 번호를 함께 문의해 주세요.'],
  ])('AC-018.21: %s의 번호와 글', (code, what, fix) => {
    expect(isErrorCode(code)).toBe(true)
    expect(errorInfo(code as ErrorCode)).toEqual({ what, fix })
  })

  it("AC-018.18·AC-6607.4: E-MEMO-NO-SETTINGS의 fix는 갈 곳(설정 → 병원 문구)을 말하고 '준비 중'·'개발자'가 없다", () => {
    const { what, fix } = errorInfo('E-MEMO-NO-SETTINGS')
    expect(`${what}. ${fix}`).toBe('병원 문구가 아직 없어요. 설정 → 병원 문구에서 처음 질문을 하거나 기본 문구로 바로 시작해 주세요.')
    expect(fix).not.toContain('준비 중')
    expect(fix).not.toContain('개발자')
  })
})

describe('AC-019.4 건수 오류 문구', () => {
  it('AC-019.4: E-COUNTS-FAILED는 무엇이·어떻게 고치나가 있고 환자 메모에 영향이 없다고 알린다. 다시 시도하는 때를 말한다', () => {
    expect(isErrorCode('E-COUNTS-FAILED')).toBe(true)
    const info = errorInfo('E-COUNTS-FAILED')
    expect(info.what).toContain('건수')
    expect(info.fix).toContain('다시')
    expect(info.fix).toContain('영향이 없어요')
  })
})

describe('AC-811.5 고른 처방 오류 번호', () => {
  it('AC-811.5: E-STATS-PICK-READ-FAILED는 읽지 못했다고 알리고 [다시 읽기]와 오류 번호 알리기를 안내한다', () => {
    expect(isErrorCode('E-STATS-PICK-READ-FAILED')).toBe(true)
    const info = errorInfo('E-STATS-PICK-READ-FAILED')
    expect(info.what).toBe('고른 처방을 읽지 못했어요')
    expect(info.fix).toContain('[다시 읽기]')
    expect(info.fix).toMatch(/계속되면 오류 번호를 .*알려 주세요\.$/)
  })

  it('AC-811.5: E-STATS-PICK-SAVE-FAILED는 저장하지 못했다고 알리고 [다시 저장]과 오류 번호 알리기를 안내한다', () => {
    expect(isErrorCode('E-STATS-PICK-SAVE-FAILED')).toBe(true)
    const info = errorInfo('E-STATS-PICK-SAVE-FAILED')
    expect(info.what).toBe('고른 처방을 저장하지 못했어요')
    expect(info.fix).toContain('[다시 저장]')
    expect(info.fix).toMatch(/계속되면 오류 번호를 .*알려 주세요\.$/)
  })
})

// spec treatment-trend REQ-1203: 통계 처방별 추세 묶음 읽기·저장(lib/storage/statsRxGroups.ts)의 번호 둘
describe('AC-1203.4 처방별 추세 묶음 오류 번호', () => {
  it('AC-1203.4: 두 번호는 lib/errors.ts에 문구가 있는 번호다(번호 목록 ALL_CODES에 든다)', () => {
    expect(isErrorCode('E-STATS-GROUP-READ-FAILED')).toBe(true)
    expect(isErrorCode('E-STATS-GROUP-SAVE-FAILED')).toBe(true)
    expect(ALL_CODES).toContain('E-STATS-GROUP-READ-FAILED')
    expect(ALL_CODES).toContain('E-STATS-GROUP-SAVE-FAILED')
  })

  it('AC-1203.4: E-STATS-GROUP-READ-FAILED는 명세 글자 그대로다', () => {
    expect(errorInfo('E-STATS-GROUP-READ-FAILED')).toEqual({
      what: '처방별 추세 묶음을 읽지 못했어요',
      fix: '[다시 읽기]를 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요.',
    })
  })

  it('AC-1203.4: E-STATS-GROUP-SAVE-FAILED는 명세 글자 그대로다', () => {
    expect(errorInfo('E-STATS-GROUP-SAVE-FAILED')).toEqual({
      what: '처방별 추세 묶음을 저장하지 못했어요',
      fix: '인터넷 연결을 확인하고 [저장]을 다시 눌러 주세요. 계속되면 화면을 새로 열어 주세요.',
    })
  })
})

describe('AC-2801.5 완료 표시 저장·되돌리기 실패 문구(spec claim-day-done)', () => {
  it('AC-2801.5: E-DAYCLOSE-FAILED는 명세 글자 그대로다(무엇이·어떻게 고치나·번호)', () => {
    expect(isErrorCode('E-DAYCLOSE-FAILED')).toBe(true)
    expect(errorInfo('E-DAYCLOSE-FAILED')).toEqual({
      what: '완료 표시를 저장하지 못했어요',
      fix: '고른 날짜는 그대로 있어요. 인터넷 연결을 확인하고 다시 눌러 주세요. 처음 쓰는 거라면 서버 준비(마이그레이션)가 끝났는지 확인해 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })
})

// 서식 탭 휴진 안내(specs/forms design.md 11절 표). 문구는 표의 글자 그대로(끝 마침표 없음)
const FORMS = {
  'E-FORMS-PRIVATE': {
    what: '적은 글에 전화번호·주민번호·메일 주소 모양이 있어 보내지 않았어요',
    fix: '그 부분을 지우고 다시 [정리하기]를 눌러 주세요',
  },
  'E-FORMS-NO-DATE': {
    what: '적은 글에서 날짜를 찾지 못했어요',
    fix: "'5월 5일 어린이날 휴진'처럼 날짜를 넣어 다시 적어 주세요",
  },
  'E-FORMS-SAVE-FAILED': {
    what: '안내문을 저장하지 못했어요',
    fix: '적은 내용은 그대로예요. 인터넷 연결을 확인하고 [다시 저장]을 눌러 주세요',
  },
  'E-FORMS-READ-FAILED': {
    what: '저장한 안내문 목록을 읽지 못했어요',
    fix: '인터넷 연결을 확인하고 [다시 읽기]를 눌러 주세요',
  },
  'E-FORMS-IMAGE-FAILED': {
    what: '그림 파일을 만들지 못했어요',
    fix: '다시 눌러 보고, 계속 안 되면 [인쇄·PDF]로 PDF를 저장해 주세요',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

// 같은 모양 검사(무엇이·어떻게 고치나가 있고 "병원"·"설치·연결 확인"·"니다."가 없다)
function expectFormsShape(code: keyof typeof FORMS) {
  expect(isErrorCode(code), code).toBe(true)
  expect(ALL_CODES, code).toContain(code)
  const info = errorInfo(code)
  expect(info.what.trim(), `${code}.what`).not.toBe('')
  expect(info.fix.trim(), `${code}.fix`).not.toBe('')
  for (const text of [info.what, info.fix]) {
    expect(text, code).not.toContain('병원')
    expect(text, code).not.toContain('설치·연결 확인')
    expect(text, code).not.toMatch(/니다\./)
  }
}

describe('AC-3502.3 서식 메모 개인정보 모양 오류 문구', () => {
  it('AC-3502.3: E-FORMS-PRIVATE는 번호가 있고 무엇이·어떻게 고치나가 표 글자 그대로다', () => {
    expectFormsShape('E-FORMS-PRIVATE')
    expect(errorInfo('E-FORMS-PRIVATE')).toEqual(FORMS['E-FORMS-PRIVATE'])
  })

  it('AC-3502.3: E-FORMS-PRIVATE는 보내지 않았다고 알리고 [정리하기]를 다시 누르라고 한다', () => {
    const info = errorInfo('E-FORMS-PRIVATE')
    expect(info.what).toContain('보내지 않았어요')
    expect(info.fix).toContain('[정리하기]')
  })
})

describe('AC-3502.5 서식 날짜 없음 오류 문구', () => {
  it('AC-3502.5: E-FORMS-NO-DATE는 번호가 있고 무엇이·어떻게 고치나가 표 글자 그대로다', () => {
    expectFormsShape('E-FORMS-NO-DATE')
    expect(errorInfo('E-FORMS-NO-DATE')).toEqual(FORMS['E-FORMS-NO-DATE'])
  })

  it('AC-3502.5: 함께 뜨는 AI 오류 셋(E-AI-BUSY·E-AI-LIMIT·E-AI-FAILED)의 지금 문구는 그대로다', () => {
    expect(errorInfo('E-AI-BUSY')).toEqual({ what: 'AI가 지금 바빠서 답하지 못했어요', fix: '1~2분 뒤 [다시 분석]을 눌러 주세요.' })
    expect(errorInfo('E-AI-LIMIT')).toEqual({
      what: '이번 달 AI 사용 한도에 닿았어요',
      fix: 'Anthropic 콘솔에서 한 달 한도를 늘리거나 다음 달에 다시 해 주세요.',
    })
    expect(errorInfo('E-AI-FAILED')).toEqual({
      what: 'AI 리포트를 만들지 못했어요',
      fix: '[다시 분석]을 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })
})

describe('AC-3507.5 서식 저장·목록 읽기 오류 문구', () => {
  it.each(['E-FORMS-SAVE-FAILED', 'E-FORMS-READ-FAILED'] as const)(
    'AC-3507.5: %s는 번호가 있고 무엇이·어떻게 고치나가 표 글자 그대로다',
    (code) => {
      expectFormsShape(code)
      expect(errorInfo(code)).toEqual(FORMS[code])
    },
  )

  it('AC-3507.5: 저장 실패는 적은 내용이 그대로라고 알리고 [다시 저장]을, 목록 실패는 [다시 읽기]를 안내한다', () => {
    expect(errorInfo('E-FORMS-SAVE-FAILED').fix).toContain('적은 내용은 그대로예요')
    expect(errorInfo('E-FORMS-SAVE-FAILED').fix).toContain('[다시 저장]')
    expect(errorInfo('E-FORMS-READ-FAILED').fix).toContain('[다시 읽기]')
  })
})

describe('AC-3506.3 서식 그림 파일 오류 문구', () => {
  it('AC-3506.3: E-FORMS-IMAGE-FAILED는 번호가 있고 무엇이·어떻게 고치나가 표 글자 그대로다', () => {
    expectFormsShape('E-FORMS-IMAGE-FAILED')
    expect(errorInfo('E-FORMS-IMAGE-FAILED')).toEqual(FORMS['E-FORMS-IMAGE-FAILED'])
  })

  it('AC-3506.3: 계속 안 되면 [인쇄·PDF]로 PDF를 저장하라고 한다', () => {
    expect(errorInfo('E-FORMS-IMAGE-FAILED').fix).toContain('[인쇄·PDF]')
  })
})

describe('AC-3502.3·AC-3502.5·AC-3506.3·AC-3507.5 서식 명세가 더하는 번호', () => {
  it('AC-3507.5: 이 명세가 더하는 E-FORMS- 번호는 표의 다섯뿐이다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-FORMS-') && !code.startsWith('E-FORMS-BG-')).sort()).toEqual(Object.keys(FORMS).sort())
  })

  // vitest는 타입을 보지 않는다. 번호 타입(ErrorCode)에 없으면 tsc·npm run build가 실패하므로 타입 파일 글자로 본다
  it('AC-3507.5: 다섯 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(FORMS)) expect(union).toContain(`'${code}'`)
  })
})

// 휴진 안내 AI 배경(specs/forms-themes design.md 12절 표). 문구는 표의 글자 그대로(끝 마침표 없음)
const FORMS_BG = {
  'E-FORMS-BG-LIMIT': {
    what: '오늘 만들 수 있는 AI 배경을 다 만들었어요',
    fix: '하루 20장까지예요. 저장한 내 배경을 고르거나 내일 다시 만들어 주세요',
  },
  'E-FORMS-BG-QUOTA': {
    what: 'OpenAI 그림 사용 한도에 닿았어요',
    fix: 'OpenAI 관리 화면에서 결제 한도를 늘리거나 다음 달에 다시 해 주세요',
  },
  'E-FORMS-BG-FAILED': {
    what: 'AI 배경을 만들지 못했어요',
    fix: '적은 말을 바꾸거나 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요',
  },
  'E-FORMS-BG-STORE-FAILED': {
    what: '내 배경을 저장하거나 읽지 못했어요',
    fix: '인터넷 연결을 확인하고 다시 눌러 주세요. 만든 배경은 그대로 남아 있어요',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-4613.4 휴진 안내 AI 배경 오류 번호', () => {
  it.each(Object.keys(FORMS_BG) as Array<keyof typeof FORMS_BG>)('AC-4613.4: %s는 번호가 있고 무엇이·어떻게 고치나가 표 글자 그대로다', (code) => {
    expect(isErrorCode(code), code).toBe(true)
    expect(ALL_CODES, code).toContain(code)
    expect(errorInfo(code)).toEqual(FORMS_BG[code])
  })

  it('AC-4613.4: 이 명세가 더하는 E-FORMS-BG- 번호는 표의 넷뿐이다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-FORMS-BG-')).sort()).toEqual(Object.keys(FORMS_BG).sort())
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-4613.4: 네 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(FORMS_BG)) expect(union).toContain(`'${code}'`)
  })

  it('AC-4613.4: 함께 쓰는 E-FORMS-PRIVATE·E-AI-BUSY는 지금 문구 그대로다', () => {
    expect(errorInfo('E-FORMS-PRIVATE')).toEqual(FORMS['E-FORMS-PRIVATE'])
    expect(errorInfo('E-AI-BUSY')).toEqual({ what: 'AI가 지금 바빠서 답하지 못했어요', fix: '1~2분 뒤 [다시 분석]을 눌러 주세요.' })
  })
})

// 도우미·확장 설치 파일 받기(specs/helper-download design.md '오류' 표). 문구는 표의 글자 그대로(끝 마침표 있음).
// 받기 단추가 자료실을 쓰게 되며(specs/library AC-8109.4) 관리자 올리기만 쓰던 번호 넷(FILE-NAME·FILE-SIZE·FILE-EXISTS·UPLOAD-FAILED)은 없어졌다
const INSTALL = {
  'E-INSTALL-READ-FAILED': {
    what: '설치 파일 목록을 읽지 못했어요.',
    fix: '인터넷 연결을 확인하고 새로 고침 하세요.',
  },
  'E-INSTALL-DOWNLOAD-FAILED': {
    what: '파일을 받지 못했어요.',
    fix: '인터넷 연결을 확인하고 다시 눌러 보세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>
const INSTALL_GONE = ['E-INSTALL-FILE-NAME', 'E-INSTALL-FILE-SIZE', 'E-INSTALL-FILE-EXISTS', 'E-INSTALL-UPLOAD-FAILED']

describe('AC-5102.2·AC-5102.3·AC-8109.4 설치 파일 오류 번호', () => {
  it.each(Object.keys(INSTALL) as Array<keyof typeof INSTALL>)('AC-5102.2·AC-5102.3·AC-8109.4: %s는 번호가 있고 무엇이·어떻게 고치나가 표 글자 그대로다(글 그대로 남는다)', (code) => {
    expect(isErrorCode(code), code).toBe(true)
    expect(ALL_CODES, code).toContain(code)
    expect(errorInfo(code)).toEqual(INSTALL[code])
  })

  it('AC-8109.4: E-INSTALL- 번호는 받기 쪽 둘(READ-FAILED·DOWNLOAD-FAILED)뿐이고, 옛 올리기 번호 넷은 없다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-INSTALL-')).sort()).toEqual(Object.keys(INSTALL).sort())
    for (const code of INSTALL_GONE) {
      expect(isErrorCode(code), code).toBe(false)
      expect(Object.keys(ERRORS), code).not.toContain(code)
    }
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-8109.4: 남은 두 번호는 번호 타입 ErrorCode(src/types/errors.ts)에 있고, 옛 올리기 번호 넷은 타입 파일에 없다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(INSTALL)) expect(union).toContain(`'${code}'`)
    for (const code of INSTALL_GONE) expect(types, code).not.toContain(code)
  })
})

// 데스크 계정 칸(specs/desk-feedback design.md '③ 설정 데스크 계정 칸' 표). 문구는 표의 글자 그대로
const DESK = {
  'E-DESK-READ-FAILED': {
    what: '데스크 계정 목록을 불러오지 못했어요',
    fix: '인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요.',
  },
  'E-DESK-SAVE-FAILED': {
    what: '데스크 계정을 바꾸지 못했어요',
    fix: '인터넷 연결을 확인하고 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
  },
  'E-DESK-EMAIL-BAD': {
    what: '메일 주소 모양이 아니에요',
    fix: '데스크가 로그인할 구글 메일 주소를 그대로 적어 주세요.',
  },
  'E-DESK-EMAIL-TAKEN': {
    what: '이미 병원 계정으로 가입된 메일이에요',
    fix: '병원 계정은 데스크가 될 수 없어요. 데스크용 다른 구글 메일을 적어 주세요.',
  },
  'E-DESK-EMAIL-USED': {
    what: '이미 데스크 계정으로 더한 메일이에요',
    fix: '목록을 확인해 주세요. 다른 병원의 데스크 메일이면 그 병원에서 먼저 빼야 해요.',
  },
  'E-DESK-LIMIT': {
    what: '데스크 계정은 5개까지예요',
    fix: '쓰지 않는 계정을 [빼기]한 뒤 더해 주세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-6304.3 데스크 계정 오류 번호', () => {
  it.each(Object.keys(DESK) as Array<keyof typeof DESK>)('AC-6304.3: %s는 번호가 있고 무엇이·어떻게 고치나가 표 글자 그대로다', (code) => {
    expect(isErrorCode(code), code).toBe(true)
    expect(ALL_CODES, code).toContain(code)
    expect(errorInfo(code)).toEqual(DESK[code])
  })

  // 코드 속 메일 모양 글자는 관리자 연락처 하나뿐이다(ui-90 AC-409.3) → 오류 글에 메일 예시를 넣지 않는다(2026-11-18 검토 고침)
  it('AC-6304.3·AC-409.3: 데스크 오류 글에는 메일 모양 글자(@)가 없다', () => {
    for (const code of Object.keys(DESK) as Array<keyof typeof DESK>) {
      const { what, fix } = errorInfo(code)
      expect(`${what} ${fix}`, code).not.toContain('@')
    }
  })

  it("AC-6304.3: E-DESK-EMAIL-TAKEN의 '무엇이' 글은 '이미 병원 계정으로 가입된 메일이에요'다", () => {
    expect(errorInfo('E-DESK-EMAIL-TAKEN').what).toBe('이미 병원 계정으로 가입된 메일이에요')
  })

  it('AC-6304.3: 이 명세가 더하는 E-DESK- 번호는 표의 여섯뿐이다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-DESK-')).sort()).toEqual(Object.keys(DESK).sort())
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-6304.3: 여섯 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(DESK)) expect(union).toContain(`'${code}'`)
  })

  it("AC-409.1·AC-6304.3·AC-6607.4: '병원' 낱말 예외는 E-DESK-EMAIL-TAKEN·E-DESK-EMAIL-USED·E-MEMO-NO-SETTINGS 셋뿐이다(다른 번호는 그대로 잡는다)", () => {
    expect([...HOSPITAL_WORD_OK].sort()).toEqual(['E-DESK-EMAIL-TAKEN', 'E-DESK-EMAIL-USED', 'E-MEMO-NO-SETTINGS'])
    const withWord = ALL_CODES.filter((code) => `${errorInfo(code).what} ${errorInfo(code).fix}`.includes('병원'))
    expect(withWord.sort()).toEqual(['E-DESK-EMAIL-TAKEN', 'E-DESK-EMAIL-USED', 'E-MEMO-NO-SETTINGS'])
  })
})

// 병원 정보 칸·처음 질문 저장(spec clinic-profile design.md 2절·3절·16절, TASK-2). 읽기 실패는 [다시 불러오기], 저장·로고 실패는 [다시 저장](AC-6602.7·AC-6614.8)
const CLINIC = {
  'E-CLINIC-READ-FAILED': '[다시 불러오기]',
  'E-CLINIC-SAVE-FAILED': '[다시 저장]',
  'E-CLINIC-LOGO-FAILED': '[다시 저장]',
  'E-FIRST-RUN-SAVE-FAILED': '[다시 저장]',
} as const satisfies Partial<Record<ErrorCode, string>>

describe('AC-6602.7·AC-6614.8 병원 정보·처음 질문 오류 번호', () => {
  it.each(Object.keys(CLINIC) as Array<keyof typeof CLINIC>)('AC-6602.7·AC-6614.8: %s는 번호가 있고 무엇이·어떻게 고치나가 있으며 곁의 단추를 말한다', (code) => {
    expect(isErrorCode(code), code).toBe(true)
    expect(ALL_CODES, code).toContain(code)
    const { what, fix } = errorInfo(code)
    expect(what.trim(), code).not.toBe('')
    expect(fix, code).toContain(CLINIC[code])
    expect(`${what} ${fix}`, code).not.toContain('병원')
    expect(`${what} ${fix}`, code).not.toMatch(/니다\./)
  })

  it('AC-6602.7: 저장 실패 둘은 적은 값이 화면에 그대로 있다고 알리고, 로고 실패는 로고를 말한다', () => {
    expect(errorInfo('E-CLINIC-SAVE-FAILED').fix).toContain('그대로')
    expect(errorInfo('E-CLINIC-LOGO-FAILED').what).toContain('로고')
    expect(errorInfo('E-CLINIC-LOGO-FAILED').fix).toContain('그대로')
  })

  it('AC-6614.8: 처음 질문 저장 실패는 고른 답이 그대로 있다고 알린다', () => {
    expect(errorInfo('E-FIRST-RUN-SAVE-FAILED').fix).toContain('고른 답은 그대로')
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-6602.7·AC-6614.8: 네 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(CLINIC)) expect(union).toContain(`'${code}'`)
  })
})

// 직원 탭(spec staff AC-7610.1, design.md 5절). 문구는 E-CLINIC-* 말투('무엇이 · 어떻게 고치나'), 곁의 단추나 할 일을 말한다
const STAFF = {
  'E-STAFF-READ-FAILED': '[다시 불러오기]',
  'E-STAFF-SAVE-FAILED': '그대로',
  'E-STAFF-FILE-FAILED': '10MB',
  'E-STAFF-EXCEL-FAILED': '[엑셀 양식 받기]',
  'E-STAFF-IMAGE-FAILED': '[인쇄·PDF]',
} as const

describe('AC-7610.1 직원 탭 오류 번호', () => {
  it('AC-7610.1: 직원 탭 번호는 정확히 다섯이고 번호 목록(STAFF_ERROR_CODES)과 같다', () => {
    expect([...STAFF_ERROR_CODES].sort()).toEqual(Object.keys(STAFF).sort())
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-STAFF-')).sort()).toEqual(Object.keys(STAFF).sort())
  })

  it.each(STAFF_ERROR_CODES)('AC-7610.1: %s는 무엇이·어떻게 고치나가 있고 곁의 단추·할 일을 말한다', (code) => {
    expect(isErrorCode(code), code).toBe(true)
    const { what, fix } = errorInfo(code)
    expect(what.trim(), code).not.toBe('')
    expect(fix.trim(), code).not.toBe('')
    expect(fix, code).toContain(STAFF[code])
    // '병원' 낱말 규칙(AC-409.1)·말끝 규칙 그대로. 비트 PC 연결 단추를 말하지 않는다(청구 화면 링크 규칙, AC-013.5)
    expect(`${what} ${fix}`, code).not.toContain('병원')
    expect(`${what} ${fix}`, code).not.toMatch(/니다\./)
    expect(fix, code).not.toMatch(/\[(다시 확인|처음 등록|다시 등록)\]/)
  })

  it('AC-7610.1: 저장 실패는 적은 값이 화면에 그대로 있다고, 파일 실패는 받는 종류·크기·개수를, 그림 실패는 그림 파일이라고 알린다', () => {
    expect(errorInfo('E-STAFF-SAVE-FAILED').fix).toContain('적은 값은 화면에 그대로 있어요')
    expect(errorInfo('E-STAFF-FILE-FAILED').fix).toContain('PDF·JPG·PNG')
    expect(errorInfo('E-STAFF-FILE-FAILED').fix).toContain('20개')
    expect(errorInfo('E-STAFF-IMAGE-FAILED').what).toContain('그림 파일')
  })

  it('AC-7610.1: E-STAFF-EXCEL-FAILED는 올린 엑셀을 못 읽음·세무사 엑셀을 못 만듦 둘 다를 말한다(문구는 명세 글 그대로)', () => {
    expect(errorInfo('E-STAFF-EXCEL-FAILED')).toEqual({
      what: '엑셀 파일을 읽거나 만들지 못했어요',
      fix: '올린 파일이면 [엑셀 양식 받기]로 받은 파일에 적었는지, 암호로 잠긴 파일이 아닌지 확인하고 다시 올려 주세요. [엑셀 받기]가 안 됐으면 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })
})

// 고시·공지 탭(specs/notices requirements 기본값 12). 목록·글 읽기 실패는 [다시 읽기], 별표·메모·규칙 확인 저장 실패는 적은 메모가 그대로
const NOTICE = {
  'E-NOTICE-READ': {
    what: '고시·공지를 읽지 못했어요',
    fix: '인터넷 연결을 확인하고 [다시 읽기]를 눌러 주세요',
  },
  'E-NOTICE-SAVE': {
    what: '저장하지 못했어요',
    fix: '잠시 뒤 다시 눌러 주세요. 적은 메모는 그대로 있어요',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

// 내 낱말 저장 실패(specs/notices requirements 기본값 20). 고른 낱말이 화면에 그대로 있다
const NOTICE_WORDS = {
  'E-NOTICE-WORDS': {
    what: '낱말을 저장하지 못했어요',
    fix: '잠시 뒤 다시 눌러 주세요. 고른 낱말은 그대로 있어요',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-7401.1 고시·공지 오류 번호', () => {
  it.each(Object.keys(NOTICE) as Array<keyof typeof NOTICE>)('AC-7401.1: errorInfo(%s)는 기본값 12의 무엇이·어떻게 글 그대로다', (code) => {
    expect(isErrorCode(code), code).toBe(true)
    expect(ALL_CODES, code).toContain(code)
    expect(errorInfo(code)).toEqual(NOTICE[code])
  })

  // 내 낱말(REQ-7424)이 E-NOTICE-WORDS를 더해 셋이 됐다(design 15절)
  it('AC-7401.1·AC-7424.2: 이 명세가 더하는 번호는 E-NOTICE-READ·E-NOTICE-SAVE·E-NOTICE-WORDS 셋뿐이다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-NOTICE-')).sort()).toEqual(
      [...Object.keys(NOTICE), ...Object.keys(NOTICE_WORDS)].sort(),
    )
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-7401.1: 두 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(NOTICE)) expect(union).toContain(`'${code}'`)
  })
})

describe('AC-7424.2 내 낱말 오류 번호', () => {
  it('AC-7424.2: errorInfo(E-NOTICE-WORDS)는 기본값 20의 무엇이·어떻게 글 그대로다', () => {
    expect(isErrorCode('E-NOTICE-WORDS')).toBe(true)
    expect(ALL_CODES).toContain('E-NOTICE-WORDS')
    expect(errorInfo('E-NOTICE-WORDS')).toEqual(NOTICE_WORDS['E-NOTICE-WORDS'])
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-7424.2: E-NOTICE-WORDS가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    expect(union).toContain(`'E-NOTICE-WORDS'`)
  })
})

// 점검 규칙 저절로 바꾸기(specs/rule-auto requirements 기본값 13, 시안 notes.md '저장 실패(카드 안)' 글자 그대로).
// [되돌리기]·[다시 적용] 저장 실패는 카드 안 오류 상자이고, 규칙 상자 읽기 실패는 지금 E-NOTICE-READ를 그대로 쓴다
const RULE_AUTO = {
  'E-RULE-AUTO-SAVE': {
    what: '점검 규칙을 바꾸지 못했어요',
    fix: '잠시 뒤 다시 눌러 주세요. 지금은 누르기 전 규칙 그대로 점검해요',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-7801.1 점검 규칙 저절로 바꾸기 오류 번호', () => {
  it('AC-7801.1: errorInfo(E-RULE-AUTO-SAVE)는 기본값 13의 무엇이·어떻게 글 그대로다', () => {
    expect(isErrorCode('E-RULE-AUTO-SAVE')).toBe(true)
    expect(ALL_CODES).toContain('E-RULE-AUTO-SAVE')
    expect(errorInfo('E-RULE-AUTO-SAVE')).toEqual(RULE_AUTO['E-RULE-AUTO-SAVE'])
  })

  it('AC-7801.1: 이 명세가 더하는 E-RULE-AUTO- 번호는 E-RULE-AUTO-SAVE 하나뿐이다(모으기 기록 번호 E-RULE-AUTO·-CHECK·-CLEAN은 화면 글이 없다)', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-RULE-AUTO')).sort()).toEqual(Object.keys(RULE_AUTO).sort())
  })

  it('AC-7801.1: 그 밖 번호의 글은 그대로다 — 규칙 상자가 함께 쓰는 E-NOTICE-READ·E-NOTICE-SAVE와 점검 표 번호 E-RULES-LOAD-FAILED', () => {
    expect(errorInfo('E-NOTICE-READ')).toEqual(NOTICE['E-NOTICE-READ'])
    expect(errorInfo('E-NOTICE-SAVE')).toEqual(NOTICE['E-NOTICE-SAVE'])
    expect(errorInfo('E-RULES-LOAD-FAILED').what.trim()).not.toBe('')
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-7801.1: E-RULE-AUTO-SAVE가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    expect(union).toContain(`'E-RULE-AUTO-SAVE'`)
  })
})

// 주소록(specs/contacts design.md '오류 번호' 표, TASK-2). 글은 그 표 글자 그대로다.
// 읽기·저장·넣기 실패 셋은 오류 카드(AC-6505.9·AC-6505.4·AC-6506.4), 파일 다섯은 확인 창(제목 = what, 본문 = fix, AC-6506.2)
const CONTACTS = {
  'E-CONTACTS-READ-FAILED': { what: '주소록을 읽지 못했어요', fix: '인터넷 연결을 확인하고 [다시 읽기]를 눌러 주세요' },
  'E-CONTACTS-SAVE-FAILED': { what: '주소록을 바꾸지 못했어요', fix: '적은 값은 그대로예요. 인터넷 연결을 확인하고 다시 눌러 주세요' },
  'E-CONTACTS-IMPORT-FAILED': { what: '엑셀에서 넣지 못했어요. 주소록은 그대로예요', fix: '인터넷 연결을 확인하고 [넣기]를 다시 눌러 주세요' },
  'E-CONTACTS-FILE-FORM': {
    what: '주소록 양식이 아니에요',
    fix: '이 엑셀에서 주소록 양식의 시트와 칸 이름을 찾지 못했어요. [양식 받기]로 받은 엑셀에 적어서 올려 주세요.',
  },
  'E-CONTACTS-FILE-NOT-XLSX': { what: '엑셀 파일만 올릴 수 있어요', fix: '.xlsx 파일을 골라 주세요. [양식 받기]로 받은 파일에 적으면 돼요.' },
  'E-CONTACTS-FILE-LOCKED': { what: '비밀번호가 걸린 엑셀이에요', fix: '엑셀에서 비밀번호를 푼 뒤 다시 올려 주세요.' },
  'E-CONTACTS-FILE-EMPTY': { what: '엑셀에 적힌 업체가 없어요', fix: "'연락처' 시트에 사람마다 한 줄씩 적은 뒤 올려 주세요." },
  'E-CONTACTS-FILE-BIG': { what: '엑셀 파일이 너무 커요', fix: '5MB, 연락처 2,000줄, 장비 1,000줄까지 올릴 수 있어요. 나눠서 올려 주세요.' },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>
const CONTACTS_AC = {
  'E-CONTACTS-READ-FAILED': 'AC-6505.9',
  'E-CONTACTS-SAVE-FAILED': 'AC-6505.4',
  'E-CONTACTS-IMPORT-FAILED': 'AC-6506.4',
  'E-CONTACTS-FILE-FORM': 'AC-6506.2',
  'E-CONTACTS-FILE-NOT-XLSX': 'AC-6506.2',
  'E-CONTACTS-FILE-LOCKED': 'AC-6506.2',
  'E-CONTACTS-FILE-EMPTY': 'AC-6506.2',
  'E-CONTACTS-FILE-BIG': 'AC-6506.2',
} as const satisfies Record<keyof typeof CONTACTS, string>

describe('주소록 오류 번호 여덟(specs/contacts design.md 오류 번호, AC-6505.4·AC-6505.9·AC-6506.2·AC-6506.4의 글)', () => {
  it.each((Object.keys(CONTACTS) as Array<keyof typeof CONTACTS>).map((code) => [CONTACTS_AC[code], code] as const))(
    '%s: %s는 번호가 있고 무엇이·어떻게 고치나가 design.md 표 글자 그대로다',
    (_ac, code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(CONTACTS[code])
    },
  )

  it('AC-6506.2·AC-6505.9: 이 명세가 더하는 E-CONTACTS- 번호는 표의 여덟뿐이다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-CONTACTS-')).sort()).toEqual(Object.keys(CONTACTS).sort())
  })

  it('AC-6505.4: 저장 실패는 적은 값이 그대로라고, 넣기 실패는 주소록이 그대로라고 알린다', () => {
    expect(errorInfo('E-CONTACTS-SAVE-FAILED').fix).toContain('적은 값은 그대로')
    expect(errorInfo('E-CONTACTS-IMPORT-FAILED').what).toContain('주소록은 그대로')
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-6506.2: 여덟 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(CONTACTS)) expect(union).toContain(`'${code}'`)
  })
})

// 재고 탭(specs/inventory design.md 4절 '오류 번호'). E-AI-*는 지금 문구를 그대로 쓴다
// 번호마다 '무엇이 · 어떻게 고치나'에 꼭 들어갈 말(design.md 글의 뜻·곁의 단추)
const INVENTORY = {
  'E-INV-READ-FAILED': { what: ['재고', '읽지 못했어요'], fix: ['[다시 읽기]'] },
  'E-INV-SAVE-FAILED': { what: ['저장하지 못했어요'], fix: ['적은 값은 그대로', '잠시 뒤 다시 해 주세요'] }, // [다시 저장] 단추가 없는 화면(주문함·순서·다시 쓰기)에도 뜬다
  'E-INV-DUPLICATE': { what: ['같은 이름이 이미 있어요'], fix: ['다른 이름', '안 쓰는 물품'] },
  'E-INV-IN-USE': { what: ['물품이 있는 분류는 지울 수 없어요'], fix: ['다른 분류로 옮긴 뒤'] },
  'E-INV-COUNT-DATE': { what: ['세기'], fix: ['마지막 세기 날짜', '오늘'] },
  'E-INV-PHOTO': { what: ['사진을 읽지 못했거나 너무 커요'], fix: ['다른 사진', '[사진 없이 적기]'] },
  'E-INV-NO-LINES': { what: ['사진에서 물품 줄을 찾지 못했어요'], fix: ['다시 찍', '[사진 없이 적기]'] },
  'E-INV-PRIVATE': { what: ['엑셀 앞 줄에 전화번호·주민번호·메일 주소 모양이 있어 보내지 않았어요'], fix: ['그 칸을 지우', '[양식 받기]'] },
  'E-INV-NO-NAME': { what: ['물품 이름 칸을 찾지 못했어요'], fix: ['[양식 받기]', '옮겨 적'] },
  'E-INV-EXCEL': { what: ['엑셀 파일을 읽지 못했어요'], fix: ['.xlsx'] },
  // inv-item-delete AC-18403.3
  'E-INV-DELETE-FAILED': { what: ['물품을 지우지 못했어요'], fix: ['인터넷 연결을 확인', '다시 해 주세요'] },
} as const satisfies Partial<Record<ErrorCode, { what: readonly string[]; fix: readonly string[] }>>

describe('AC-7503.6 재고 오류 번호', () => {
  it.each(Object.keys(INVENTORY) as Array<keyof typeof INVENTORY>)('AC-7503.6: %s는 번호가 있고 무엇이·어떻게 고치나 글이 있다', (code) => {
    expect(isErrorCode(code), code).toBe(true)
    expect(ALL_CODES, code).toContain(code)
    const { what, fix } = errorInfo(code)
    expect(what.trim(), code).not.toBe('')
    expect(fix.trim(), code).not.toBe('')
    for (const word of INVENTORY[code].what) expect(what, code).toContain(word)
    for (const word of INVENTORY[code].fix) expect(fix, code).toContain(word)
  })

  it("AC-7503.6: 재고 오류 글에는 '병원'·'니다.'·메일 모양 글자(@)가 없다", () => {
    for (const code of Object.keys(INVENTORY) as Array<keyof typeof INVENTORY>) {
      const text = `${errorInfo(code).what} ${errorInfo(code).fix}`
      expect(text, code).not.toContain('병원')
      expect(text, code).not.toMatch(/니다\./)
      expect(text, code).not.toContain('@')
    }
  })

  it('AC-7503.6·AC-7512.3: E-INV-SAVE-FAILED 글은 [다시 저장] 단추를 말하지 않는다 — 그 단추가 없는 재고 화면([주문함]·[다 됐어요]·[다시 쓰기])에도 뜬다', () => {
    const { what, fix } = errorInfo('E-INV-SAVE-FAILED')
    expect(`${what} ${fix}`).not.toMatch(/\[다시 저장\]|\[[^\]]+\]/)
  })

  it('AC-7503.6: 이 명세가 더하는 E-INV- 번호는 design.md 4절의 열뿐이다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-INV-')).sort()).toEqual(Object.keys(INVENTORY).sort())
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-7503.6: 열 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(INVENTORY)) expect(union).toContain(`'${code}'`)
  })

  it('AC-7503.6: 함께 쓰는 E-AI-BUSY·E-AI-LIMIT·E-AI-FAILED는 지금 문구 그대로다', () => {
    expect(errorInfo('E-AI-BUSY')).toEqual({ what: 'AI가 지금 바빠서 답하지 못했어요', fix: '1~2분 뒤 [다시 분석]을 눌러 주세요.' })
    expect(errorInfo('E-AI-LIMIT').what).toBe('이번 달 AI 사용 한도에 닿았어요')
    expect(errorInfo('E-AI-FAILED').what).toBe('AI 리포트를 만들지 못했어요')
  })
})

// 입지 분석(specs/location design.md 15절 표, TASK-3). 글은 그 표 글자 그대로다.
// 읽기·저장 실패는 오류 카드, 바깥 자료·지도·사진 실패는 그 칸 자리에 뜬다(AC-7917.2)
const LOCATION = {
  'E-LOC-READ-FAILED': {
    what: '입지 분석 자료를 읽지 못했어요',
    fix: '인터넷 연결을 확인하고 [다시 읽기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
  },
  'E-LOC-SAVE-FAILED': { what: '저장하지 못했어요', fix: '적은 값은 그대로 있어요. 인터넷 연결을 확인하고 잠시 뒤 다시 해 주세요.' },
  'E-LOC-SOURCE': {
    what: '바깥 자료를 받지 못했어요',
    fix: '잠시 뒤 [다시 받기]를 눌러 주세요. 저장한 후보는 지난 값을 그대로 보여 줘요.',
  },
  'E-LOC-MAP': {
    what: '지도를 불러오지 못했어요',
    fix: '카카오 개발자 화면에 이 사이트 주소가 등록됐는지, 지도 열쇠가 맞는지 확인해 주세요. 숫자는 지도 없이도 볼 수 있어요.',
  },
  'E-LOC-PHOTO': { what: '사진을 올리지 못했어요', fix: '사진 파일만, 후보마다 30장까지 올릴 수 있어요. 잠시 뒤 다시 올려 주세요.' },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-7917.3 입지 분석 오류 번호 다섯', () => {
  it.each(Object.keys(LOCATION) as Array<keyof typeof LOCATION>)(
    'AC-7917.3: %s는 번호가 있고 무엇이·어떻게 고치나가 design.md 15절 글자 그대로다',
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(LOCATION[code])
    },
  )

  it('AC-7917.3: 이 명세가 더하는 E-LOC- 번호는 design.md 15절의 다섯뿐이다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-LOC-')).sort()).toEqual(Object.keys(LOCATION).sort())
  })

  it('AC-7917.3: 바깥 자료 실패 글은 저장한 후보가 지난 값을 보인다고, 지도 실패 글은 숫자는 지도 없이도 보인다고 알린다', () => {
    expect(errorInfo('E-LOC-SOURCE').fix).toContain('지난 값을 그대로')
    expect(errorInfo('E-LOC-MAP').fix).toContain('숫자는 지도 없이도')
    expect(errorInfo('E-LOC-PHOTO').fix).toContain('30장까지')
  })

  it('AC-7917.1·AC-7917.3: E-LOC- 다섯 글(무엇이·어떻게 고치나)에 영어 낱말이 없다(사진 글은 파일 형식 이름 대신 사진 파일만)', () => {
    for (const code of Object.keys(LOCATION) as Array<keyof typeof LOCATION>) {
      const { what, fix } = errorInfo(code)
      expect(`${what} ${fix}`.match(/[A-Za-z]+/g), code).toBeNull()
    }
    expect(errorInfo('E-LOC-PHOTO').fix.startsWith('사진 파일만,')).toBe(true)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-7917.3: 다섯 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(LOCATION)) expect(union).toContain(`'${code}'`)
  })
})

// 다른 의원 보기·의원 비교(specs/admin-view design.md '화면 글자' 오류 표, TASK-3). 글은 그 표 글자 그대로다
const ADMIN_VIEW = {
  'E-VIEW-START': {
    what: '다른 의원 화면을 열지 못했어요',
    fix: '인터넷 연결을 확인하고 다시 골라 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
  },
  'E-VIEW-LOG': { what: '본 기록을 불러오지 못했어요', fix: '[다시 불러오기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.' },
  'E-REGION-SAVE': {
    what: '지역을 바꾸지 못했어요',
    fix: '인터넷 연결을 확인하고 다시 골라 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
  },
  'E-COMPARE-READ': { what: '이 의원 숫자를 불러오지 못했어요', fix: '[다시 불러오기]를 눌러 주세요. 다른 의원 칸은 그대로 볼 수 있어요.' },
  'E-VIEW-READONLY': {
    what: '보는 중에는 저장할 수 없어요',
    fix: '다른 의원 화면은 읽기만 해요. 고치려면 [내 의원으로]를 누른 뒤 해 주세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-8005.3 다른 의원 보기·의원 비교 오류 번호 다섯', () => {
  it.each(Object.keys(ADMIN_VIEW) as Array<keyof typeof ADMIN_VIEW>)(
    "AC-8005.3: %s는 번호가 있고 무엇이·어떻게 고치나가 design.md '화면 글자' 표 글자 그대로다",
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(ADMIN_VIEW[code])
    },
  )

  it('AC-8005.3: 이 명세가 더하는 E-VIEW-·E-REGION-·E-COMPARE- 번호는 표의 다섯뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => /^E-(VIEW|REGION|COMPARE)-/.test(code)).sort()).toEqual(Object.keys(ADMIN_VIEW).sort())
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  it('AC-8005.3: 다른 번호의 글은 그대로다 — 관리자 화면이 함께 쓰는 E-ADMIN-FAILED·E-ADMIN-ROLE', () => {
    expect(errorInfo('E-ADMIN-FAILED').what).toBe('신청 상태를 바꾸지 못했어요')
    expect(errorInfo('E-ADMIN-ROLE')).toEqual({
      what: '관리자를 정하거나 빼지 못했어요',
      fix: '인터넷 연결을 확인하고 다시 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
    })
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-8005.3: 다섯 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(ADMIN_VIEW)) expect(union).toContain(`'${code}'`)
  })
})

// 저절로 올리기(specs/admin-view design.md '화면 글자' 2차 오류 셋, TASK-17). 글은 그 표 글자 그대로다
const AUTO_UPLOAD = {
  'E-AUTO-MONTHS': {
    what: '채울 기간을 바꾸지 못했어요',
    fix: '인터넷 연결을 확인하고 다시 골라 주세요. 계속되면 오류 번호와 함께 문의해 주세요.',
  },
  'E-AUTO-UPLOAD': {
    what: '비트 숫자를 올리지 못했어요',
    fix: '그 의원 PC에서 앱을 다시 열면 이어서 해요. 계속되면 오류 번호와 함께 문의해 주세요.',
  },
  'E-AUTO-OTHER-BIT': {
    what: '다른 의원 비트 PC예요',
    fix: '이 PC의 비트는 처음 올린 의원과 달라 올리지 않았어요. 그 의원 계정으로 열어 주세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-8020.4 저절로 올리기 오류 번호 셋', () => {
  it.each(Object.keys(AUTO_UPLOAD) as Array<keyof typeof AUTO_UPLOAD>)(
    "AC-8020.4: %s는 번호가 있고 무엇이·어떻게 고치나가 design.md '화면 글자' 2차 오류 표 글자 그대로다",
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(AUTO_UPLOAD[code])
    },
  )

  it('AC-8020.4: 이 명세가 더하는 E-AUTO- 번호는 표의 셋뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => /^E-AUTO-/.test(code)).sort()).toEqual([...Object.keys(AUTO_UPLOAD), ...Object.keys(UIS_PULL).filter((code) => code.startsWith('E-AUTO-'))].sort())
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  it('AC-8020.4: 저절로 올림 칸이 첫 줄로 쓰는 다른 번호의 글은 그대로다 — E-HELPER-OLD·E-STATS-SAVE-FAILED', () => {
    expect(errorInfo('E-HELPER-OLD').what).toBe('도우미를 업데이트하세요')
    expect(errorInfo('E-STATS-SAVE-FAILED').what).toBe('통계 숫자를 저장하지 못했어요')
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-8020.4: 세 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(AUTO_UPLOAD)) expect(union).toContain(`'${code}'`)
  })
})

// 자료실(specs/library requirements.md '시안에 없어 이 명세가 정한 글' 표, TASK-2). 글은 그 표 글자 그대로다(끝 마침표 있음)
const LIBRARY = {
  'E-LIBRARY-READ-FAILED': {
    what: '자료실 목록을 읽지 못했어요.',
    fix: '인터넷 연결을 확인하고 [다시 읽기]를 눌러 보세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
  'E-LIBRARY-FILE-SIZE': {
    what: '파일이 너무 커요.',
    fix: '한 파일에 50MB까지 올릴 수 있어요. 나눠서 압축하거나 더 작은 파일을 고르세요.',
  },
  'E-LIBRARY-FILE-NAME': {
    what: '파일 이름이 너무 길어요.',
    fix: '컴퓨터에서 파일 이름을 200자 안으로 줄인 뒤 다시 골라 주세요.',
  },
  'E-LIBRARY-FILE-EXISTS': {
    what: '같은 이름의 파일이 이미 있어요.',
    fix: '컴퓨터에서 파일 이름을 바꾸거나, 자료실의 같은 이름 파일을 지운 뒤 올려 주세요.',
  },
  'E-LIBRARY-UPLOAD-FAILED': {
    what: '파일을 올리지 못했어요.',
    fix: '인터넷 연결을 확인하고 [올리기]를 다시 눌러 보세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
  'E-LIBRARY-DOWNLOAD-FAILED': {
    what: '파일을 받지 못했어요.',
    fix: '인터넷 연결을 확인하고 [받기]를 다시 눌러 보세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
  'E-LIBRARY-DELETE-FAILED': {
    what: '파일을 지우지 못했어요.',
    fix: '인터넷 연결을 확인하고 [지우기]를 다시 눌러 보세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-8104.1 자료실 오류 번호 일곱', () => {
  it.each(Object.keys(LIBRARY) as Array<keyof typeof LIBRARY>)(
    "AC-8104.1: %s는 번호가 있고 무엇이·어떻게 고치나가 requirements.md '시안에 없어 이 명세가 정한 글' 표 글자 그대로다",
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(LIBRARY[code])
    },
  )

  it('AC-8104.1: 이 명세가 더하는 E-LIBRARY- 번호는 표의 일곱뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-LIBRARY-')).sort()).toEqual(Object.keys(LIBRARY).sort())
    expect(Object.keys(LIBRARY)).toHaveLength(7)
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-8104.1: 일곱 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(LIBRARY)) expect(union).toContain(`'${code}'`)
  })
})

// 예약 구글 오류 번호(specs/google-link design.md 14절 표, TASK-4). 글은 그 표 글자 그대로다(끝 마침표 있음).
// 시안 notes-calendar `err` 오류 상자의 E-GCAL-REACH 글과 '그 밖의 오류 번호' 셋도 같은 글이다
const GCAL = {
  'E-GCAL-REACH': {
    what: '구글 캘린더에 닿지 못했어요.',
    fix: '인터넷이 되는지 확인해 주세요. 계속되면 설정 › 구글 캘린더에서 [연결 시험]을 눌러 보세요.',
  },
  'E-GCAL-KEY': {
    what: '비밀 글자가 맞지 않아요.',
    fix: '설정에서 코드를 다시 복사해 붙여 주세요.',
  },
  'E-GCAL-GONE': {
    what: '고른 캘린더를 찾을 수 없거나 고칠 권한이 없어요.',
    fix: '설정 › 구글 캘린더에서 캘린더를 다시 골라 주세요.',
  },
  'E-GCAL-LIMIT': {
    what: '구글이 오늘 부를 수 있는 횟수를 넘었어요.',
    fix: '내일 저절로 다시 맞춰요(받아 오는 간격을 5분으로 늘려 주세요).',
  },
  'E-GCAL-LOGIN': {
    what: '구글이 코드 대신 로그인 화면을 보냈어요.',
    fix: '배포할 때 액세스 권한을 [모든 사용자]로 했는지, 주소가 /exec로 끝나는지 확인해 주세요.',
  },
  'E-GCAL-OLD': {
    what: '구글 코드가 옛 판이에요.',
    fix: '설정 › 구글 캘린더 › 잇기에서 [구글 코드 복사]로 새로 붙이고 새 버전으로 배포해 주세요.',
  },
  'E-GCAL-SERVICE': {
    what: '구글 코드에서 캘린더 서비스가 켜져 있지 않아요.',
    fix: "구글 코드 편집기 왼쪽 [서비스] 옆 [+]에서 'Google Calendar API'를 추가하고 새 버전으로 배포해 주세요.",
  },
  'E-GCAL-URL': {
    what: '코드 주소 모양이 맞지 않아요.',
    fix: "구글이 준 '웹 앱 주소'(https://script.google.com/macros/s/…/exec)를 붙여 넣어 주세요.",
  },
  'E-GCAL-NOKEY': {
    what: '구글 코드에 비밀 글자가 들어가지 않았어요.',
    fix: '[구글 코드 복사]로 다시 복사해 붙여 주세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-8524.2 예약 구글 오류 번호 아홉', () => {
  it.each(Object.keys(GCAL) as Array<keyof typeof GCAL>)(
    "AC-8524.2: %s는 번호가 있고 무엇이·어떻게 고치나가 design.md '예약 오류 번호' 표 글자 그대로다",
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(GCAL[code])
    },
  )

  it('AC-8524.2: 이 명세가 더하는 E-GCAL- 번호는 표의 아홉뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-GCAL-')).sort()).toEqual(Object.keys(GCAL).sort())
    expect(Object.keys(GCAL)).toHaveLength(9)
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-8524.2: 아홉 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(GCAL)) expect(union).toContain(`'${code}'`)
  })
})

// 수납 구글 오류 번호(specs/google-link design.md 9-3 표, TASK-4). 무엇이는 모두 같은 글, 어떻게 고치나는 표의 까닭 글 그대로다
// (notes-sunap `err-google` 까닭 글 + 시안과 다른 곳 2·17의 EXT·DECLINED). 통로는 이 파일에 있는 번호의 오류 답만 받는다(isErrorCode)
const GSHEET_WHAT = '구글 시트에 넣지 못했어요'
const GSHEET_FIX = {
  'E-GSHEET-NET': '구글 연결 안 됨: 인터넷 연결을 확인해 주세요.',
  'E-GSHEET-TIMEOUT': '구글이 제때 답하지 않았어요. 잠시 뒤 다시 해 보세요.',
  'E-GSHEET-CUT': '구글과 연결이 중간에 끊겼어요. 잠시 뒤 다시 해 보세요.',
  'E-GSHEET-DENIED': "구글 웹 앱에 들어갈 수 없어요. 배포할 때 '액세스 권한: 모든 사용자'로 했는지 확인해 주세요.",
  'E-GSHEET-URL': '구글에서 받은 주소가 맞지 않아요. 주소를 다시 붙여 넣어 주세요.',
  'E-GSHEET-SERVER': '구글 쪽에서 잠시 문제가 생겼어요. 조금 뒤 다시 해 보세요.',
  'E-GSHEET-LOGIN':
    "구글이 웹 앱 대신 로그인·안내 화면을 보냈어요. 안내문대로 '액세스 권한: 모든 사용자'로 배포하고 권한 허용까지 했는지, 주소가 /exec 로 끝나는지 확인해 주세요.",
  'E-GSHEET-NOKEY': '구글 코드에 비밀 글자가 아직 들어가지 않았어요. [구글에 붙일 코드 복사]로 다시 붙이고 새 버전으로 배포해 주세요.',
  'E-GSHEET-KEY': '비밀 글자가 맞지 않아요. [구글에 붙일 코드 복사]로 다시 붙이고 새 버전으로 배포해 주세요.',
  'E-GSHEET-BUSY': '구글이 다른 넣기를 하는 중이에요. 잠시 뒤 다시 해 보세요.',
  'E-GSHEET-TEMPLATE': '원본 시트를 열 수 없어요. 설정의 원본 시트 주소를 확인해 주세요.',
  'E-GSHEET-FOLDER': '넣을 폴더를 열 수 없어요. 설정의 폴더 주소를 확인해 주세요.',
  'E-GSHEET-DAY': '그날 시트를 찾지 못했어요. 원본에 1~31 시트가 있는지 확인해 주세요.',
  'E-GSHEET-LAYOUT': '시트 칸 설정이 맞지 않아요. 설정 › 시트를 확인해 주세요.',
  'E-GSHEET-SHAPE': '보낸 내용 모양이 맞지 않아요. 웹앱과 구글 코드가 같은 판인지 확인해 주세요.',
  'E-GSHEET-EXT': '이 PC의 크롬 확장이 옛 판이라 넣지 못해요. 비트 PC 연결 화면에서 새 확장을 받아 바꾼 뒤 웹앱을 새로 고쳐 주세요.',
  'E-GSHEET-DECLINED': '이 PC의 확인 창에서 주소를 바꾸지 않았어요. 넣기는 전에 쓰던 주소로 해요.',
  'E-GSHEET-SECRET':
    '이 PC에서 비밀 글자를 읽지 못했어요. 설정 › 구글 연결 › [구글에 붙일 코드 복사]로 비밀 글자를 새로 만들어 구글에 다시 붙여 주세요.',
  'E-GSHEET-NOURL': "설정 › 구글 연결에서 '구글에서 받은 주소'를 넣어 주세요.",
  'E-GSHEET-NOTEMPLATE': "설정 › 시트에서 '원본 시트 주소'를 넣어 주세요.",
  'E-GSHEET-OLD': '구글 코드가 옛 판이에요 — [설정] › 구글 연결에서 코드를 새로 붙여 주세요',
  'E-GSHEET-FAILED': '구글 쪽에서 일을 마치지 못했어요.',
} as const satisfies Partial<Record<ErrorCode, string>>

describe('AC-8515.5 수납 구글 오류 번호 스물둘', () => {
  it.each(Object.keys(GSHEET_FIX) as Array<keyof typeof GSHEET_FIX>)(
    "AC-8515.5: %s는 번호가 있고 무엇이는 '구글 시트에 넣지 못했어요', 어떻게 고치나는 design.md '수납 오류 번호' 표의 까닭 글 그대로다",
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual({ what: GSHEET_WHAT, fix: GSHEET_FIX[code] })
    },
  )

  it('AC-8515.5: 이 명세가 더하는 E-GSHEET- 번호는 표의 스물둘뿐이고(EXT·DECLINED 포함), 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-GSHEET-')).sort()).toEqual(Object.keys(GSHEET_FIX).sort())
    expect(Object.keys(GSHEET_FIX)).toHaveLength(22)
    expect(Object.keys(GSHEET_FIX)).toEqual(expect.arrayContaining(['E-GSHEET-EXT', 'E-GSHEET-DECLINED']))
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  it('AC-8515.5: 까닭 글은 notes-sunap 시안 글이라 같은 뜻의 예약 글(E-GCAL-KEY)과 섞이지 않는다', () => {
    expect(errorInfo('E-GSHEET-KEY').fix).not.toBe(errorInfo('E-GCAL-KEY').fix)
    expect(errorInfo('E-GSHEET-NOKEY').fix).toContain('[구글에 붙일 코드 복사]')
    expect(errorInfo('E-GCAL-NOKEY').fix).toContain('[구글 코드 복사]')
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-8515.5: 스물둘 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(GSHEET_FIX)) expect(union).toContain(`'${code}'`)
  })
})

// 의사랑 엑셀 올리기 오류 번호(specs/uisarang-upload requirements.md '오류 번호' 표, TASK-2). 글은 그 표 글자 그대로다(끝 마침표 없음 — E-PARSE- 글과 같게)
const UIS = {
  'E-UIS-KIND': {
    what: '의사랑 통계 엑셀이 아니라 받지 않았어요',
    fix: '수입통계 › 일일수입통계, 진료통계 › 기간별처방통계, 인원통계 › 내원일별환자현황에서 저장한 엑셀인지 확인해 주세요',
  },
  'E-UIS-PERIOD': {
    what: '조회일이 하루·한 주·한 달이 아니라 받지 않았어요',
    fix: '조회일을 하루치, 한 주치(월요일~일요일), 한 달치(1일~말일) 가운데 하나로 바꿔 다시 엑셀로 저장해 주세요',
  },
  'E-UIS-ONE-DAY': {
    what: '이 엑셀은 하루치만 받아요',
    fix: '일일수입통계와 내원일별환자현황 아래쪽 표는 조회일을 하루로 해서 다시 저장해 주세요',
  },
  'E-UIS-DATE': {
    what: '조회일을 읽지 못했거나 2020년보다 앞이에요',
    fix: '엑셀 위쪽의 [조 회 일] 줄을 지우지 말고, 2020년 1월 1일부터의 날로 다시 저장해 주세요',
  },
  'E-UIS-FUTURE': {
    what: '조회일에 오늘보다 뒤의 날이 있어요',
    fix: '오늘까지만 들어가게 조회일을 바꿔 다시 저장해 주세요',
  },
  'E-UIS-FILTER': {
    what: "조건이 '전체'가 아닌 엑셀이에요",
    fix: "외/입 구분 같은 조건을 모두 '전체'로 두고 다시 저장해 주세요",
  },
  'E-UIS-COLUMN': {
    what: '꼭 있어야 하는 칸이 엑셀에 없어요',
    fix: '의사랑에서 칸을 숨기지 말고 다시 저장해 주세요',
  },
  'E-UIS-ROW': {
    what: '읽지 못한 줄이 있어 이 엑셀은 받지 않았어요',
    fix: '엑셀을 고치지 말고 의사랑에서 다시 저장해 주세요',
  },
  'E-UIS-TOTAL': {
    what: '합계 줄이 없거나 줄의 합과 맞지 않아요',
    fix: '엑셀을 고치지 말고 의사랑에서 다시 저장해 주세요',
  },
  'E-UIS-TWICE': {
    what: '같은 날 같은 종류 엑셀이 둘 들어왔는데 숫자가 달라요',
    fix: '맞는 엑셀 하나만 다시 넣어 주세요',
  },
  'E-UIS-TOO-MANY': {
    what: '한 번에 넣은 파일이 100개를 넘어요',
    fix: '100개씩 나눠 넣어 주세요',
  },
  'E-UIS-TOO-BIG': {
    what: '파일이 너무 커요(50MB 또는 100만 줄 넘음)',
    fix: '조회일을 줄여 다시 저장해 주세요',
  },
  'E-UIS-UNREADABLE': {
    what: '파일을 읽지 못했어요',
    fix: '암호가 걸렸거나 깨진 파일인지 확인하고 의사랑에서 다시 저장해 주세요',
  },
  'E-UIS-SAVE-FAILED': {
    what: '숫자를 저장하지 못했어요',
    fix: '인터넷 연결을 확인하고 [다시 저장]을 눌러 주세요. 그래도 안 되면 잠시 뒤 파일을 다시 넣어 주세요',
  },
  'E-UIS-READ-FAILED': {
    what: '저장된 의사랑 숫자를 읽지 못했어요',
    fix: '인터넷 연결을 확인하고 화면을 새로 고쳐 주세요',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

// Worker가 파일마다 주는 받지 않음 번호(design.md §5 UisRefuseCode)는 ErrorCode의 부분 집합이다 — satisfies가 tsc에서 본다
const UIS_REFUSE = [
  'E-UIS-KIND',
  'E-UIS-PERIOD',
  'E-UIS-ONE-DAY',
  'E-UIS-DATE',
  'E-UIS-FUTURE',
  'E-UIS-FILTER',
  'E-UIS-COLUMN',
  'E-UIS-ROW',
  'E-UIS-TOTAL',
  'E-UIS-TWICE',
  'E-UIS-TOO-BIG',
  'E-UIS-UNREADABLE',
] as const satisfies readonly ErrorCode[]

describe('AC-8814.1 의사랑 엑셀 오류 번호 열다섯', () => {
  it.each(Object.keys(UIS) as Array<keyof typeof UIS>)(
    "AC-8814.1: %s는 번호가 있고 무엇이·어떻게 고치나가 requirements.md '오류 번호' 표 글자 그대로다(끝 마침표 없음)",
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(UIS[code])
      expect(errorInfo(code).what.endsWith('.'), code).toBe(false)
      expect(errorInfo(code).fix.endsWith('.'), code).toBe(false)
    },
  )

  // uis-merge(specs/uis-merge requirements.md '오류 번호')가 다섯을 더해 E-UIS- 번호는 스물이 됐다 — 이 명세의 열다섯은 그대로다
  it('AC-8814.1: 이 명세가 더하는 E-UIS- 번호는 표의 열다섯뿐이고(uis-merge 다섯 빼고), 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-UIS-')).sort()).toEqual(
      [...Object.keys(UIS), ...Object.keys(UIS_MERGE), ...Object.keys(UIS_PULL).filter((code) => code.startsWith('E-UIS-'))].sort(),
    )
    expect(Object.keys(UIS)).toHaveLength(15)
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  it('AC-8814.1: 다른 번호의 글은 그대로다 — 의사랑 읽기가 함께 쓰는 E-ANALYZE-TIMEOUT·E-ANALYZE-FAILED와 비트 파일 길 E-PARSE-TOO-BIG', () => {
    expect(errorInfo('E-ANALYZE-TIMEOUT')).toEqual({ what: '계산이 너무 오래 걸려 멈췄어요', fix: '다시 시도하거나 기간을 줄여 보세요' })
    expect(errorInfo('E-ANALYZE-FAILED')).toEqual({ what: '계산하다가 문제가 생겼어요', fix: '다시 시도해 보세요. 계속되면 오류 번호와 함께 문의해 주세요' })
    expect(errorInfo('E-PARSE-TOO-BIG')).toEqual({ what: '파일이 너무 커요(50MB 또는 100만 줄 넘음)', fix: '기간을 줄여서 다시 뽑아 주세요' })
  })

  // uis-merge가 받지 않음 번호 셋(UIS_MERGE_REFUSE)을 더했다 — 이 명세의 열둘은 그대로다
  it('AC-8814.1: Worker의 받지 않음 번호(UisRefuseCode) 열둘은 모두 E-UIS- 오류 번호이고 문구가 있다', () => {
    expectTypeOf<(typeof UIS_REFUSE)[number] | (typeof UIS_MERGE_REFUSE)[number]>().toEqualTypeOf<UisRefuseCode>()
    for (const code of UIS_REFUSE) expect(Object.keys(UIS), code).toContain(code)
    expect(UIS_REFUSE).toHaveLength(12)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-8814.1: 열다섯 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(UIS)) expect(union).toContain(`'${code}'`)
  })
})

// 의사랑 엑셀 합쳐 보기 오류 번호(specs/uis-merge requirements.md '오류 번호' 표, TASK-1). 글은 그 표 글자 그대로다(끝 마침표 없음 — E-UIS- 글과 같게)
const UIS_MERGE = {
  'E-UIS-HAP-VERSION': {
    what: '이 웹앱이 모르는 판의 의사랑 합본이에요',
    fix: '화면을 새로 고친 뒤 다시 넣어 주세요. 그래도 같으면 그 기간 의사랑 엑셀을 다시 뽑아 넣어 주세요',
  },
  'E-UIS-HAP-SHEET': {
    what: '의사랑 합본의 장이나 칸이 바뀌어 읽지 못했어요',
    fix: '합본을 엑셀에서 고치지 말고 [의사랑 합본 받기]로 다시 받아 넣어 주세요',
  },
  'E-UIS-REPLACED': {
    what: '같은 날 숫자가 다른 파일이 있어 한쪽으로 맞췄어요',
    fix: '원본 엑셀을 합본보다, 나중에 넣은 것을 먼저 넣은 것보다 따라요. 틀렸다면 그 날을 의사랑에서 다시 뽑아 넣어 주세요',
  },
  'E-UIS-RXLOG-SHAPE': {
    what: '처방 기록 엑셀의 칸 모양을 알아보지 못했어요',
    fix: "진료실 Ctrl+F '특정처방병명 기록'에서 칸을 바꾸지 않고 다시 엑셀출력해 주세요",
  },
  'E-UIS-MERGE-BIG': {
    what: '합친 진료 기록이 너무 많아요(70만 줄 넘음)',
    fix: '창을 새로 열고 기간을 나눠 넣어 주세요',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

// 파일 하나를 받지 않는 번호 셋(design.md §11). E-UIS-REPLACED는 알림(받음 + 덧붙임), E-UIS-MERGE-BIG은 번 전체 오류라 여기 없다
const UIS_MERGE_REFUSE = ['E-UIS-HAP-VERSION', 'E-UIS-HAP-SHEET', 'E-UIS-RXLOG-SHAPE'] as const satisfies readonly ErrorCode[]

/** requirements.md '오류 번호' 표의 `| E-UIS-… | 무엇이 | 어떻게 고치나 |` 줄 */
function specErrorRows(): Record<string, { what: string; fix: string }> {
  const text = readFileSync(join(process.cwd(), 'specs/uis-merge/requirements.md'), 'utf8')
  const rows: Record<string, { what: string; fix: string }> = {}
  for (const line of text.split(/\r?\n/)) {
    const m = /^\|\s*(E-UIS-[A-Z-]+)\s*\|(.*)\|(.*)\|\s*$/.exec(line)
    if (m) rows[m[1]] = { what: m[2].trim(), fix: m[3].trim() }
  }
  return rows
}

describe('AC-11103.4·AC-11107.2·AC-11108.10·AC-11114.2 의사랑 합쳐 보기 오류 번호 다섯', () => {
  it.each(Object.keys(UIS_MERGE) as Array<keyof typeof UIS_MERGE>)(
    "AC-11103.4·AC-11107.2·AC-11108.10·AC-11114.2: %s는 번호가 있고 무엇이·어떻게 고치나가 requirements.md '오류 번호' 표 글자 그대로다(끝 마침표 없음)",
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(UIS_MERGE[code])
      expect(errorInfo(code).what.endsWith('.'), code).toBe(false)
      expect(errorInfo(code).fix.endsWith('.'), code).toBe(false)
    },
  )

  it("AC-11103.4·AC-11107.2·AC-11108.10·AC-11114.2: 명세 표(specs/uis-merge requirements.md)를 읽어 견줘도 다섯 줄 모두 한 글자도 같다", () => {
    expect(specErrorRows()).toStrictEqual(UIS_MERGE)
  })

  it('AC-11114.2: 합본 판 · 합본 장 번호는 서로 다른 글이다', () => {
    expect(errorInfo('E-UIS-HAP-VERSION')).not.toEqual(errorInfo('E-UIS-HAP-SHEET'))
    expect(errorInfo('E-UIS-HAP-SHEET').fix).toContain('[의사랑 합본 받기]')
  })

  it('AC-11107.2: 바꿈 알림은 원본 > 합본 · 나중 > 먼저 규칙을 말한다', () => {
    expect(errorInfo('E-UIS-REPLACED').fix).toContain('원본 엑셀을 합본보다')
    expect(errorInfo('E-UIS-REPLACED').fix).toContain('나중에 넣은 것을 먼저 넣은 것보다')
  })

  it('AC-11108.10: 70만 줄 한도를 글에 밝힌다', () => {
    expect(errorInfo('E-UIS-MERGE-BIG').what).toContain('70만 줄')
  })

  it('AC-11103.4·AC-11107.2·AC-11108.10·AC-11114.2: 글은 다른 번호와 같은 말 규칙이다("니다."로 끝나지 않고 "병원"이 없다)', () => {
    for (const code of Object.keys(UIS_MERGE) as Array<keyof typeof UIS_MERGE>) {
      const { what, fix } = errorInfo(code)
      expect(`${what} ${fix}`, code).not.toMatch(/니다\./)
      expect(`${what} ${fix}`, code).not.toContain('병원')
    }
  })

  it('AC-11103.4·AC-11114.2: 받지 않음 번호 셋은 UisRefuseCode(src/types/uisarang.ts)에 있고, 바꿈·한도 번호는 없다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/uisarang.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type UisRefuseCode ='), types.indexOf('export type UisFileResult'))
    for (const code of UIS_MERGE_REFUSE) expect(union, code).toContain(`'${code}'`)
    expect(union).not.toContain("'E-UIS-REPLACED'")
    expect(union).not.toContain("'E-UIS-MERGE-BIG'")
    for (const code of UIS_MERGE_REFUSE) expect(Object.keys(UIS_MERGE), code).toContain(code)
  })

  it('AC-11103.4·AC-11107.2·AC-11108.10·AC-11114.2: 지금 E-UIS- 열다섯의 글은 그대로다(uisarang-upload 표)', () => {
    for (const code of Object.keys(UIS) as Array<keyof typeof UIS>) expect(errorInfo(code), code).toEqual(UIS[code])
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-11103.4·AC-11107.2·AC-11108.10·AC-11114.2: 다섯 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(UIS_MERGE)) expect(union).toContain(`'${code}'`)
  })
})

// ── 청구 메모 학습·도우미 멈춤(specs/claim-learn design.md 14절). 글은 시안 notes.md '오류·알림' 그대로다 ──────────
describe('AC-9301.5·AC-9301.6·AC-9315.1 청구 메모 학습·도우미 멈춤 오류 번호 셋', () => {
  it('AC-9301.5: E-LEARN-PERSONAL은 notes 글 그대로다', () => {
    expect(errorInfo('E-LEARN-PERSONAL')).toEqual({ what: '학습 문장이나 차트 말에 전화번호·주민번호·메일 같은 글이 있어요', fix: '그 글을 지우고 다시 저장해 주세요.' })
  })

  it('AC-9301.6: E-LEARN-SAVE는 notes 글 그대로다', () => {
    expect(errorInfo('E-LEARN-SAVE')).toEqual({ what: '학습을 저장하지 못했어요', fix: '잠시 뒤 다시 저장해 주세요.' })
  })

  it('AC-9315.1: E-HELPER-STOPPED는 notes 글 그대로다', () => {
    expect(errorInfo('E-HELPER-STOPPED')).toEqual({ what: '도우미가 일하는 중에 멈췄어요', fix: '[다시 불러오기]를 눌러 주세요. 또 멈추면 이 번호를 알려 주세요.' })
  })

  it('AC-9301.5·AC-9301.6·AC-9315.1: 세 번호가 번호 타입 ErrorCode(src/types/errors.ts)에 있고 isErrorCode가 안다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of ['E-LEARN-PERSONAL', 'E-LEARN-SAVE', 'E-HELPER-STOPPED']) {
      expect(union).toContain(`'${code}'`)
      expect(isErrorCode(code), code).toBe(true)
    }
  })
})

// 리비짓 넣기 오류 번호(specs/revisit-sync design.md 3-11 표, TASK-6). 글은 그 표 글자 그대로다(무엇이는 끝 마침표 없음, 어떻게 고치나는 있음)
const REVISIT = {
  'E-REVISIT-KEY': {
    what: '리비짓이 열쇠를 받지 않았어요',
    fix: '리비짓 원장 계정의 Open API 화면에서 열쇠가 있는지 보고, 비트 PC에서 [열쇠 다시 넣기]로 새 열쇠를 넣어 주세요.',
  },
  'E-REVISIT-IP': {
    what: '리비짓이 이 의원 인터넷 주소(IP)를 막았어요',
    fix: '리비짓 원장 계정의 Open API 화면 › 허용 IP에 이 의원 인터넷 주소를 더한 뒤 [연결 시험]을 눌러 주세요.',
  },
  'E-REVISIT-HOSPITAL': {
    what: '리비짓이 이 열쇠로 넣는 것을 막았어요',
    fix: '열쇠에서 읽은 리비짓 번호가 이 의원 것인지 보고 [열쇠 바꾸기]에서 번호를 고친 뒤 [연결 시험]을 눌러 주세요.',
  },
  'E-REVISIT-BUSY': {
    what: '리비짓이 지금 바빠요',
    fix: '잠시 뒤 다시 넣어 주세요. 저절로 넣기는 다음 차례에 이어서 해요.',
  },
  'E-REVISIT-NET': {
    what: '리비짓에 닿지 못했어요',
    fix: '비트 PC의 인터넷 연결을 보고 잠시 뒤 다시 넣어 주세요. 멈춘 날부터 이어 넣어요.',
  },
  'E-REVISIT-TIMEOUT': {
    what: '리비짓이 답을 늦게 줬어요',
    fix: '넣은 분은 리비짓이 마저 처리해요. 다음 넣기 때 빠진 분을 다시 넣어요.',
  },
  'E-REVISIT-FAILED': {
    what: '리비짓이 넣기를 끝내지 못했어요',
    fix: '잠시 뒤 다시 넣어 주세요. 되풀이되면 리비짓에 이 번호를 알려 주세요.',
  },
  'E-REVISIT-NOKEY': {
    what: '이 PC에 리비짓 열쇠가 없어요',
    fix: '설정 → 리비짓 → 리비짓 넣기에서 [열쇠 넣기]를 눌러 이 PC에 열쇠를 넣어 주세요.',
  },
  'E-REVISIT-READ': {
    what: '리비짓 넣기 설정을 읽지 못했어요',
    fix: '인터넷 연결을 보고 [다시 불러오기]를 눌러 주세요.',
  },
  'E-REVISIT-SAVE': {
    what: '리비짓 넣기 설정을 저장하지 못했어요',
    fix: '바꾼 값은 화면에 남아 있어요. 잠시 뒤 다시 저장해 주세요.',
  },
  'E-REVISIT-TAGS': {
    what: '비트에서 꼬리표 조건을 보지 못했어요',
    fix: '비트가 켜져 있는지 보고 다시 넣어 주세요. 이번에는 아무도 넣지 않았어요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-9717.1 리비짓 넣기 오류 번호 열하나', () => {
  it.each(Object.keys(REVISIT) as Array<keyof typeof REVISIT>)(
    'AC-9717.1: %s는 번호가 있고 무엇이·어떻게 고치나가 design.md 3-11 표 글자 그대로다',
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(REVISIT[code])
    },
  )

  it('AC-9717.1: 열하나 글에 "병원" 낱말이 없고 "니다."로 끝나는 문장이 없다', () => {
    for (const code of Object.keys(REVISIT) as Array<keyof typeof REVISIT>) {
      const { what, fix } = errorInfo(code)
      expect(`${what} ${fix}`, code).not.toContain('병원')
      expect(`${what} ${fix}`, code).not.toMatch(/니다\./)
    }
  })

  it('AC-9717.1: 이 명세가 더하는 E-REVISIT- 번호는 표의 열하나뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-REVISIT-')).sort()).toEqual(Object.keys(REVISIT).sort())
    expect(Object.keys(REVISIT)).toHaveLength(11)
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  it('AC-9717.1: patients-excel이 더한 E-PATIENTS- 번호와 글은 그대로다(리비짓 설정 읽기·저장 번호를 바꾸지 않는다)', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-PATIENTS-')).sort()).toEqual(
      [...PATIENTS_CODES, ...Object.keys(PATIENTS_EXCEL)].sort(),
    )
    for (const code of Object.keys(PATIENTS_EXCEL) as Array<keyof typeof PATIENTS_EXCEL>) {
      expect(errorInfo(code), code).toEqual(PATIENTS_EXCEL[code])
    }
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-9717.1: 열하나 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(REVISIT)) expect(union).toContain(`'${code}'`)
  })
})

// spec room-rx REQ-9904: 통계 '원장님별 진료' 만든 줄 읽기·저장(lib/storage/doctorLines.ts)의 번호 둘
const DOCTOR_LINES = {
  'E-STATS-LINE-READ-FAILED': {
    what: '만든 줄을 읽지 못했어요',
    fix: '[다시 읽기]를 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요.',
  },
  'E-STATS-LINE-SAVE-FAILED': {
    what: '만든 줄을 저장하지 못했어요',
    fix: '다시 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-9904.4 만든 줄 오류 번호 둘', () => {
  it.each(Object.keys(DOCTOR_LINES) as Array<keyof typeof DOCTOR_LINES>)(
    'AC-9904.4: %s는 번호가 있고 무엇이·어떻게 고치나가 명세 글자 그대로다',
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(DOCTOR_LINES[code])
    },
  )

  it('AC-9904.4: 이 명세가 더하는 E-STATS-LINE- 번호는 이 둘뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-STATS-LINE-')).sort()).toEqual(Object.keys(DOCTOR_LINES).sort())
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-9904.4: 두 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(DOCTOR_LINES)) expect(union).toContain(`'${code}'`)
  })
})

// spec inj-group REQ-8302: 관리자 보는 의원 카드에서 저장할 주사 묶음 바꾸기(lib/storage/injGroup.ts saveInjGroupChoice)의 번호 하나
const INJ_GROUP = {
  'E-INJ-GROUP-SAVE-FAILED': { what: '저장할 주사 묶음을 바꾸지 못했어요', fix: '인터넷 연결을 확인하고 다시 골라 주세요' },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-8302.5 저장할 주사 묶음 바꾸기 오류 번호', () => {
  it('AC-8302.5: E-INJ-GROUP-SAVE-FAILED는 번호가 있고 무엇이·어떻게 고치나가 명세 글자 그대로다', () => {
    expect(isErrorCode('E-INJ-GROUP-SAVE-FAILED')).toBe(true)
    expect(ALL_CODES).toContain('E-INJ-GROUP-SAVE-FAILED')
    expect(errorInfo('E-INJ-GROUP-SAVE-FAILED')).toEqual(INJ_GROUP['E-INJ-GROUP-SAVE-FAILED'])
  })

  it('AC-8302.5: 이 명세가 더하는 E-INJ- 번호는 이것 하나뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-INJ-'))).toEqual(['E-INJ-GROUP-SAVE-FAILED'])
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-8302.5: 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    expect(union).toContain("'E-INJ-GROUP-SAVE-FAILED'")
  })
})

// 공지사항(specs/announce requirements.md '화면 글자'·기본값 9, TASK-2). 글은 시안·그 표 글자 그대로다(끝 마침표 있음).
// FILE-SIZE의 무엇이에 있는 {file}·{size}는 오류 카드 fill이 글자로 채운다(AC-2754.2, TASK-3)
const ANNOUNCE = {
  'E-ANNOUNCE-READ-FAILED': {
    what: '공지사항 목록을 읽지 못했어요.',
    fix: '인터넷 연결을 확인하고 [다시 읽기]를 눌러 보세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
  'E-ANNOUNCE-FILE-SIZE': {
    what: '{file} 파일이 너무 커요({size}). 붙이지 않았어요.',
    fix: '한 파일에 50MB까지 붙일 수 있어요. 나눠서 압축하거나 더 작은 파일을 골라 주세요.',
  },
  'E-ANNOUNCE-FILE-COUNT': {
    what: '파일은 5개까지 붙일 수 있어요.',
    fix: '붙인 파일을 하나 뺀 뒤 다시 골라 주세요.',
  },
  'E-ANNOUNCE-SAVE-FAILED': {
    what: '공지를 저장하지 못했어요.',
    fix: '인터넷 연결을 확인하고 [올리기]·[저장]을 다시 눌러 보세요. 적은 글은 그대로 있어요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
  'E-ANNOUNCE-DOWNLOAD-FAILED': {
    what: '파일을 받지 못했어요.',
    fix: '인터넷 연결을 확인하고 [받기]를 다시 눌러 보세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
  'E-ANNOUNCE-DELETE-FAILED': {
    what: '공지를 지우지 못했어요.',
    fix: '인터넷 연결을 확인하고 [지우기]를 다시 눌러 보세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-2754.1 공지사항 오류 번호 여섯', () => {
  it.each(Object.keys(ANNOUNCE) as Array<keyof typeof ANNOUNCE>)(
    "AC-2754.1: %s는 번호가 있고 무엇이·어떻게 고치나가 requirements.md '화면 글자'·기본값 9 글자 그대로다",
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(ANNOUNCE[code])
    },
  )

  it('AC-2754.1: E-ANNOUNCE- 번호는 이 여섯뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-ANNOUNCE-')).sort()).toEqual(Object.keys(ANNOUNCE).sort())
    expect(Object.keys(ANNOUNCE)).toHaveLength(6)
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  it('AC-2754.1: 채울 자리({file}·{size})는 FILE-SIZE의 무엇이에만 있다', () => {
    const holes = Object.entries(ERRORS).flatMap(([code, info]) => (/\{(file|size)\}/.test(`${info.what}${info.fix}`) ? [code] : []))
    expect(holes).toEqual(['E-ANNOUNCE-FILE-SIZE'])
    expect(errorInfo('E-ANNOUNCE-FILE-SIZE').fix).not.toMatch(/[{}]/)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-2754.1: 여섯 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(ANNOUNCE)) expect(union).toContain(`'${code}'`)
  })
})

// 그 의원 지난 메모 읽기 실패(specs/memo-book design.md 6-5). 설정 → 병원 문구 [지난 메모]의 오류 카드와 [다시 불러오기](AC-10504.6)
const MEMO_BOOK = {
  'E-MEMO-BOOK-FAILED': { what: '지난 메모를 불러오지 못했어요', fix: '[다시 불러오기]를 눌러 주세요. 계속되면 오류 번호와 함께 문의해 주세요.' },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-10504.6 지난 메모 읽기 오류 번호', () => {
  it('AC-10504.6: E-MEMO-BOOK-FAILED는 번호가 있고 무엇이·어떻게 고치나가 design.md 6-5 글자 그대로다', () => {
    expect(isErrorCode('E-MEMO-BOOK-FAILED')).toBe(true)
    expect(ALL_CODES).toContain('E-MEMO-BOOK-FAILED')
    expect(errorInfo('E-MEMO-BOOK-FAILED')).toEqual(MEMO_BOOK['E-MEMO-BOOK-FAILED'])
  })

  // memo-auto(specs/memo-auto design.md 11-6)가 E-MEMO-AUTO-FAILED 하나를 더해 E-MEMO- 번호는 셋이 됐다
  it('AC-10504.6: 이 명세가 더하는 번호는 이것 하나뿐이다(E-MEMO- 번호는 E-MEMO-NO-SETTINGS · 이것 · memo-auto의 E-MEMO-AUTO-FAILED), 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-MEMO-')).sort()).toEqual(['E-MEMO-AUTO-FAILED', 'E-MEMO-BOOK-FAILED', 'E-MEMO-NO-SETTINGS'])
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-10504.6: 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    expect(union).toContain("'E-MEMO-BOOK-FAILED'")
  })
})

// 메모 설정 저절로 맞추기 기록 읽기 · 저장 실패(specs/memo-auto design.md 11-6). 청구 탭 띠 · 설정 [저절로 바뀐 것]의 오류 카드
const MEMO_AUTO = {
  'E-MEMO-AUTO-FAILED': { what: '메모 설정 저절로 맞추기 기록을 읽거나 저장하지 못했어요', fix: '잠시 뒤 다시 해 주세요. 계속되면 오류 번호와 함께 문의해 주세요.' },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-10708.5 메모 설정 저절로 맞추기 오류 번호', () => {
  it('AC-10708.5: E-MEMO-AUTO-FAILED는 번호가 있고 무엇이 · 어떻게 고치나가 design.md 11-6 글자 그대로다', () => {
    expect(isErrorCode('E-MEMO-AUTO-FAILED')).toBe(true)
    expect(ALL_CODES).toContain('E-MEMO-AUTO-FAILED')
    expect(errorInfo('E-MEMO-AUTO-FAILED')).toEqual(MEMO_AUTO['E-MEMO-AUTO-FAILED'])
  })

  it('AC-10708.5: 이 기능의 새 오류 번호는 이것 하나뿐이다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-MEMO-AUTO'))).toEqual(['E-MEMO-AUTO-FAILED'])
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-10708.5: 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    expect(union).toContain("'E-MEMO-AUTO-FAILED'")
  })
})

// spec new-stay REQ-10904: 통계 '환자가 머문 시간' 고른 처방 코드 읽기·저장(lib/storage/stayCodes.ts)의 번호 둘. 글은 design.md '설정 표' 그대로
const STAY_CODES = {
  'E-STATS-STAY-READ-FAILED': {
    what: '고른 코드를 읽지 못했어요',
    fix: '[다시 읽기]를 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요.',
  },
  'E-STATS-STAY-SAVE-FAILED': {
    what: '고른 코드를 저장하지 못했어요',
    fix: '다시 눌러 주세요. 계속되면 오류 번호를 관리자에게 알려 주세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-10904.4 고른 코드 오류 번호 둘', () => {
  it.each(Object.keys(STAY_CODES) as Array<keyof typeof STAY_CODES>)(
    "AC-10904.4: %s는 번호가 있고 무엇이·어떻게 고치나가 design.md '설정 표' 글자 그대로다",
    (code) => {
      expect(isErrorCode(code), code).toBe(true)
      expect(ALL_CODES, code).toContain(code)
      expect(errorInfo(code)).toEqual(STAY_CODES[code])
    },
  )

  it('AC-10904.4: 이 명세가 더하는 E-STATS-STAY- 번호는 이 둘뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-STATS-STAY-')).sort()).toEqual(Object.keys(STAY_CODES).sort())
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-10904.4: 두 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(STAY_CODES)) expect(union).toContain(`'${code}'`)
  })
})

// 카톡알림 오류 번호 열(specs/kakao-alimtalk design.md 7절 표). 글은 표에서 그대로 읽어 견준다(옮겨 적기 실수를 잡으려고)
const KAKAO_ROWS = [
  ...readFileSync(join(process.cwd(), 'specs/kakao-alimtalk/design.md'), 'utf8')
    .replace(/\r\n/g, '\n')
    .matchAll(/^\| (E-KAKAO-[A-Z]+) \| ([^|]+) \| ([^|]+) \|$/gm),
].map((m) => [m[1]!, { what: m[2]!, fix: m[3]! }] as const)

describe('AC-11320.2 카톡알림 오류 번호 열', () => {
  it('AC-11320.2: design.md 7절 표에서 번호 열을 찾는다', () => {
    expect(KAKAO_ROWS.map(([code]) => code)).toEqual([
      'E-KAKAO-NOKEY',
      'E-KAKAO-KEY',
      'E-KAKAO-MONEY',
      'E-KAKAO-SENDER',
      'E-KAKAO-NET',
      'E-KAKAO-FAILED',
      'E-KAKAO-LIMIT',
      'E-KAKAO-AGAIN',
      'E-KAKAO-READ',
      'E-KAKAO-SAVE',
      'E-KAKAO-TALK',
      'E-KAKAO-TEMPLATE',
    ])
  })

  it.each(KAKAO_ROWS)('AC-11320.2: %s는 번호가 있고 무엇이·어떻게가 design.md 7절 글자 그대로다', (code, info) => {
    expect(isErrorCode(code), code).toBe(true)
    expect(ALL_CODES, code).toContain(code)
    expect(errorInfo(code as ErrorCode)).toEqual(info)
  })

  // 환자에게 보내기의 번호 넷(spec kakao-fu-send design.md 5절 표, 글자 그대로)
  const SEND_ROWS = [...readFileSync(join(process.cwd(), 'specs/kakao-fu-send/design.md'), 'utf8').matchAll(/^\| (E-KAKAO-[A-Z]+) \| (.+?) \| (.+?) \|\r?$/gm)].map(
    ([, code, what, fix]) => [code!, { what: what!, fix: fix! }] as const,
  )
  it('AC-15006.2: 환자에게 보내기 오류 번호 넷은 kakao-fu-send design.md 5절 표 글자 그대로다', () => {
    expect(SEND_ROWS.map(([code]) => code)).toEqual(['E-KAKAO-NIGHT', 'E-KAKAO-NOTALK', 'E-KAKAO-PHONE', 'E-KAKAO-DAYMAX'])
    for (const [code, info] of SEND_ROWS) expect(errorInfo(code as ErrorCode), code).toEqual(info)
  })

  it('AC-11320.2 · AC-15006.2: E-KAKAO- 번호는 이 열과 환자에게 보내기 넷뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-KAKAO-')).sort()).toEqual([...KAKAO_ROWS, ...SEND_ROWS].map(([code]) => code).sort())
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-11320.2: 열이 모두 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const [code] of KAKAO_ROWS) expect(union).toContain(`'${code}'`)
  })
})

// spec erp-tab(ERP 마감 탭) 오류 번호 일곱. 글은 design.md 8절 표 그대로.
// 설정 읽기 · 저장(lib/storage/erpSettings.ts, AC-11403.5), 도우미 erp.open 번호 넷(AC-11414.3 · AC-11415.3 · AC-11416.2 · AC-11416.5), closing.day 오늘 뒤 날짜(AC-11401.2)
const ERP = {
  'E-ERP-SETTINGS-READ': { what: 'ERP 코드 설정을 읽지 못했어요', fix: '인터넷 연결을 확인하고 다시 시도해 주세요.' },
  'E-ERP-SETTINGS-SAVE': { what: 'ERP 코드 설정을 저장하지 못했어요', fix: '인터넷 연결을 확인하고 [저장]을 다시 눌러 주세요.' },
  'E-ERP-NO-BROWSER': { what: 'ERP 창을 열 크롬이나 엣지를 찾지 못했어요', fix: '이 PC에 크롬을 깐 뒤 [ERP 열기]를 다시 눌러 주세요.' },
  'E-ERP-BUSY': { what: '지금 ERP 창에서 채우는 중이에요', fix: '열려 있는 ERP 창에서 끝나거나 멈춘 뒤 다시 눌러 주세요.' },
  'E-ERP-OPEN': { what: 'ERP 창을 열지 못했어요', fix: '열려 있는 ERP 창이 있으면 닫고 [ERP 열기]를 다시 눌러 주세요.' },
  'E-ERP-JOB': { what: '채울 숫자를 도우미가 받지 못했어요', fix: '이 화면을 새로 고친(F5) 뒤 목록을 다시 만들어 주세요.' },
  'E-CLOSING-FUTURE-DATE': { what: '오늘 뒤 날짜는 셀 수 없어요', fix: '이 PC 날짜가 맞는지 확인하고 오늘까지만 골라 주세요.' },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-11403.5 ERP 마감 탭 오류 번호 일곱', () => {
  it.each(Object.keys(ERP) as Array<keyof typeof ERP>)('AC-11403.5: %s는 번호가 있고 무엇이 · 어떻게 고치나가 design.md 8절 글자 그대로다', (code) => {
    expect(isErrorCode(code), code).toBe(true)
    expect(ALL_CODES, code).toContain(code)
    expect(errorInfo(code)).toEqual(ERP[code])
  })

  it('AC-11403.5: 이 명세가 더하는 번호는 이 일곱뿐이고(E-ERP- 여섯 · E-CLOSING- 하나), 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => /^E-(ERP|CLOSING)-/.test(code) && code !== 'E-ERP-WINDOW' /* specs/phone-erp */).sort()).toEqual(Object.keys(ERP).sort())
    expect(Object.keys(ERP)).toHaveLength(7)
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-11403.5: 일곱 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(ERP)) expect(union).toContain(`'${code}'`)
  })
})

// MediAi 오류 번호 여섯(specs/mediai 다섯 · specs/mediai-numbers 하나). 글은 requirements.md '화면 글자' 그대로다
const MEDIAI = {
  'E-MEDIAI-ASK': { what: '물어보지 못했어요', fix: '인터넷 연결을 확인하고 다시 눌러 주세요.' },
  'E-MEDIAI-LIMIT': { what: '오늘은 더 물어볼 수 없어요', fix: '내일 다시 물어봐 주세요.' },
  'E-MEDIAI-READ': { what: '불러오지 못했어요', fix: '[다시 불러오기]를 눌러 주세요.' },
  'E-MEDIAI-SAVE': { what: '저장하지 못했어요', fix: '잠시 뒤 다시 눌러 주세요.' },
  'E-MEDIAI-LOGIN': { what: '로그인이 풀렸어요', fix: '바탕화면의 MediAi 켜기를 눌러 다시 로그인해 주세요. 로그인한 뒤 한 번 더 누르면 이어져요.' },
  'E-MEDIAI-NUMBERS': { what: '숫자를 불러오지 못했어요', fix: '잠시 뒤 다시 물어봐 주세요.' },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-13001.3 · AC-13404.3 MediAi 오류 번호 여섯', () => {
  it.each(Object.keys(MEDIAI) as Array<keyof typeof MEDIAI>)('AC-13001.3: %s는 번호가 있고 글이 정해 둔 그대로다', (code) => {
    expect(isErrorCode(code), code).toBe(true)
    expect(ALL_CODES, code).toContain(code)
    expect(errorInfo(code)).toEqual(MEDIAI[code])
  })

  it("AC-13001.3: 글이 requirements.md '화면 글자'에 있는 글이다(옮겨 적기 실수 잡기)", () => {
    const spec = readFileSync(join(process.cwd(), 'specs/mediai/requirements.md'), 'utf8')
    for (const code of ['E-MEDIAI-ASK', 'E-MEDIAI-LIMIT', 'E-MEDIAI-SAVE'] as const) expect(spec).toContain(`${MEDIAI[code].what}. ${MEDIAI[code].fix}`)
    for (const text of [`${MEDIAI['E-MEDIAI-READ'].what}.`, MEDIAI['E-MEDIAI-LOGIN'].what, MEDIAI['E-MEDIAI-LOGIN'].fix]) expect(spec).toContain(text)
    const { what, fix } = MEDIAI['E-MEDIAI-NUMBERS']
    expect(readFileSync(join(process.cwd(), 'specs/mediai-numbers/requirements.md'), 'utf8')).toContain(`${what}. ${fix}`)
  })

  it('AC-13001.3: E-MEDIAI- 번호는 이 여섯뿐이고 번호 타입 ErrorCode에도 있다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-MEDIAI-')).sort()).toEqual(Object.keys(MEDIAI).sort())
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(MEDIAI)) expect(union).toContain(`'${code}'`)
  })
})

describe('SAM점검 오류 번호(specs/sam-check)', () => {
  it('AC-13001.3 · AC-13004.3 · AC-13007.3: E-SAM- 번호는 이 여섯이고 무엇이 · 어떻게 고치나가 있다', () => {
    const codes = ['E-SAM-FAILED', 'E-SAM-GONE', 'E-SAM-NOT-CLAIM', 'E-SAM-NOTICE', 'E-SAM-SETTINGS', 'E-SAM-TOO-BIG']
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-SAM-')).sort()).toEqual(codes)
    for (const code of codes) expect(isErrorCode(code) && errorInfo(code).what && errorInfo(code).fix).toBeTruthy()
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })
})

describe('실사 대비 오류 번호(specs/audit-ready)', () => {
  it('AC-15302.3 · AC-15305.2 · AC-15306.2 · AC-15606.3: E-AUDIT- 번호는 이 넷이고 무엇이 · 어떻게 고치나가 있으며 번호 타입에도 있다', () => {
    const codes = ['E-AUDIT-FAILED', 'E-AUDIT-FILE', 'E-AUDIT-OWN', 'E-AUDIT-PREP']
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-AUDIT-')).sort()).toEqual(codes)
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    for (const code of codes) {
      expect(isErrorCode(code) && errorInfo(code).what && errorInfo(code).fix).toBeTruthy()
      expect(types).toContain(`'${code}'`)
    }
  })
})

// 컨설팅 탭(specs/consulting REQ-13204, design.md §4). 읽기 lib/storage/consulting.ts · 기록 consultingNotes.ts · 파일 consultingFiles.ts가 이 번호만 준다
const CONSULT = {
  'E-CONSULT-READ': {
    what: '컨설팅 자료를 읽지 못했어요',
    fix: '인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
  'E-CONSULT-SAVE': {
    what: '저장하지 못했어요',
    fix: '적은 글은 그대로 있어요. 인터넷 연결을 확인하고 [저장]을 다시 눌러 주세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
  'E-CONSULT-DELETE': {
    what: '지우지 못했어요',
    fix: '화면을 새로 고쳐(F5) 아직 남아 있는지 본 뒤 [지우기]를 다시 눌러 주세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
  'E-CONSULT-PRIVACY': {
    what: '환자 이름이나 전화번호 같은 개인정보는 적지 않아요',
    fix: '전화번호 · 주민번호 · 메일 주소를 지우고 다시 저장해 주세요. 적은 글은 그대로 있어요.',
  },
  'E-CONSULT-FILE-SIZE': {
    what: '파일이 너무 커요',
    fix: '한 파일에 20MB까지 붙일 수 있어요. 나눠서 압축하거나 더 작은 파일을 골라 주세요.',
  },
  'E-CONSULT-FILE': {
    what: '파일을 붙이지 못했어요',
    fix: '인터넷 연결을 확인하고 파일을 다시 골라 주세요. 빈 파일은 붙일 수 없어요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
  'E-CONSULT-AI': {
    what: 'AI가 글을 다듬지 못했어요',
    fix: '보고서는 그대로라 지금 글로도 저장하고 PDF로 낼 수 있어요. 1~2분 뒤 [AI로 다듬기]를 다시 눌러 주세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
  'E-CONSULT-DOWNLOAD': {
    what: '파일을 열거나 받지 못했어요',
    fix: '인터넷 연결을 확인하고 다시 눌러 주세요. 계속되면 오류 번호와 함께 알려 주세요.',
  },
} as const satisfies Partial<Record<ErrorCode, { what: string; fix: string }>>

describe('AC-13204.1 · AC-13204.3 · AC-13204.4 · AC-13204.5 컨설팅 탭 오류 번호 여덟', () => {
  it.each(Object.keys(CONSULT) as Array<keyof typeof CONSULT>)('AC-13204.3: %s는 번호가 있고 무엇이 · 어떻게 고치나가 정한 글 그대로다', (code) => {
    expect(isErrorCode(code), code).toBe(true)
    expect(ALL_CODES, code).toContain(code)
    expect(errorInfo(code)).toEqual(CONSULT[code])
  })

  it('AC-13204.3: E-CONSULT- 번호는 이 여덟뿐이고, 그 밖 번호 수는 그대로다', () => {
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-CONSULT-')).sort()).toEqual(Object.keys(CONSULT).sort())
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
  })

  // vitest는 타입을 보지 않는다 → 타입 파일 글자로 본다(AC-3507.5와 같은 방법)
  it('AC-13204.3: 여덟 번호가 번호 타입 ErrorCode(src/types/errors.ts)에도 있다', () => {
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of Object.keys(CONSULT)) expect(union).toContain(`'${code}'`)
  })
})

// 수입지출 탭(specs/cashbook REQ-13503, design.md 4절). 글 그대로인지는 lib/storage/cashbook.test.ts가 본다
describe('수입지출 오류 번호(specs/cashbook)', () => {
  it('AC-13503.3: E-CASH- 번호는 이 둘이고 번호 타입 ErrorCode에도 있다', () => {
    const codes = ['E-CASH-READ', 'E-CASH-SAVE']
    expect(Object.keys(ERRORS).filter((code) => code.startsWith('E-CASH-')).sort()).toEqual(codes)
    expect(Object.keys(ERRORS)).toHaveLength(ALL_CODES.length)
    const types = readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')
    const union = types.slice(types.indexOf('export type ErrorCode ='), types.indexOf('export type ErrorInfo'))
    for (const code of codes) expect(union).toContain(`'${code}'`)
  })
})

describe('AC-18107.1 의사랑 자료 불러오기 오류 번호', () => {
  it.each(Object.keys(UIS_PULL) as Array<keyof typeof UIS_PULL>)('AC-18107.1: %s는 번호가 있고 무엇이·어떻게 고치나가 정한 글 그대로다(끝 마침표 없음)', (code) => {
    expect(isErrorCode(code), code).toBe(true)
    expect(ALL_CODES, code).toContain(code)
    expect(errorInfo(code)).toEqual(UIS_PULL[code])
    expect(errorInfo(code).fix.endsWith('.'), code).toBe(false)
  })
})

describe('폰으로 청구메모 넣기 오류 번호(specs/phone-memo design.md 9절)', () => {
  const TEXTS: Record<string, { what: string; fix: string }> = {
    'E-PHONE-LINK': { what: '폰 연결 자료를 읽거나 저장하지 못했어요', fix: '잠시 뒤 다시 해 주세요. 계속되면 오류 번호와 함께 문의해 주세요.' },
    'E-PHONE-NO-PC': { what: '연결을 기다리는 PC가 없어요', fix: '비트 PC 청구 탭에서 [폰 연결하기]를 먼저 누르고 10분 안에 [이 폰 연결]을 눌러 주세요.' },
    'E-PHONE-BUSY': { what: 'PC를 쓰는 중이에요', fix: 'PC에서 하던 일이 끝나면 다시 해 주세요.' },
    'E-PHONE-NEED-PC': { what: 'PC에서 먼저 확인할 것이 있어 폰에서는 넣지 않았어요', fix: '비트 PC 청구 탭에서 넣어 주세요.' },
    'E-PHONE-SIGN': { what: '폰에서 누른 것을 도우미가 확인하지 못해 넣지 않았어요', fix: '폰에서 다시 불러와 [넣기]를 눌러 주세요. 계속되면 폰 연결을 끊고 다시 지어 주세요.' },
    'E-PHONE-NOT-PAIRED': { what: '이 PC 도우미에 폰 연결이 없어요', fix: '폰 연결을 끊고 PC 옆에서 다시 지어 주세요.' },
    'E-PHONE-STOPPED': { what: '폰에서 [멈추기]를 눌러 멈췄어요', fix: '남은 사람은 다시 [넣기]를 누르거나 PC 청구 탭에서 [이어서 하기]를 눌러 주세요.' },
    'E-PHONE-TOO-BIG': { what: '메모가 너무 많아 폰으로 보내지 못했어요', fix: '날짜를 줄이거나 PC 청구 탭에서 넣어 주세요.' },
    'E-PHONE-BAD': { what: 'PC와 주고받은 글을 풀지 못했어요', fix: '폰 화면과 PC 청구 탭을 새로 열어 주세요. 그래도 안 되면 폰 연결을 끊고 PC 옆에서 다시 지어 주세요.' },
    'E-PHONE-CHANGED': { what: '폰에서 본 뒤 PC에서 메모가 바뀌어 넣지 않았어요', fix: '폰에서 다시 불러와 확인한 뒤 [넣기]를 눌러 주세요.' },
    'E-PHONE-AWAY': { what: 'PC가 답이 없어요', fix: '고친 글은 이 화면에 그대로 있어요. PC의 청구 탭이 열려 있는지 보고 [저장]을 눌러 주세요. 앞서 누른 [저장]은 됐을 수도 있어요.' },
    'E-PHONE-RECHECK': { what: '자동 승인을 껐어요', fix: '앞서 고친 글이 PC에 저장됐는지 알 수 없어요. 그날 메모를 다시 불러와 확인한 뒤 자동 승인을 켜 주세요.' },
    // 폰 고치기의 대상이 PC 목록에 없다(fix-round1 K8): 그새 PC에서 다시 불러왔거나 완료돼 목록에서 빠졌다
    'E-PHONE-GONE': { what: '고칠 사람을 PC 청구 탭에서 찾지 못했어요', fix: '고친 글을 복사해 두고 [취소]나 [되돌리기]를 누른 뒤, 그날 메모를 다시 불러와 고쳐 주세요.' },
    'E-BIT-LIST-WINDOW': { what: '비트 내원내역 창을 찾지 못했어요', fix: '비트에서 외래진료실 내원내역 창을 띄워 주세요.' },
  }
  it.each(Object.entries(TEXTS))('AC-19109.7 · AC-19110.1 · AC-19111.1: %s는 명세 9절 글 그대로이고 번호 타입에도 있다', (code, text) => {
    expect(isErrorCode(code)).toBe(true)
    expect(errorInfo(code as ErrorCode)).toEqual(text)
    expect(readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')).toContain(`'${code}'`)
  })
})

describe('비트 저절로 열기(specs/bit-open)', () => {
  it('AC-19604.3: 저절로 열지 못하면 명세 글 그대로이고 번호 타입에도 있다', () => {
    expect(isErrorCode('E-BIT-OPEN')).toBe(true)
    expect(errorInfo('E-BIT-OPEN' as ErrorCode)).toEqual({
      what: '비트 내원내역을 저절로 열지 못했어요',
      fix: '비트 PC에서 외래진료실을 켜고 [외래환자]를 누른 뒤 다시 넣어 주세요.',
    })
  })
})

describe('폰으로 ERP 마감일지 채우기 오류 번호(specs/phone-erp design.md 8절)', () => {
  const TEXTS: Record<string, { what: string; fix: string }> = {
    'E-PHONE-ERP-NAME': { what: '의원 이름을 읽지 못해 숫자를 보내지 않았어요', fix: '인터넷 연결을 확인하고 다시 불러와 주세요. 계속되면 컴퓨터의 설정에서 의원 이름을 적어 주세요.' },
    'E-PHONE-ERP-SETUP': { what: 'ERP 마감 코드 설정이 아직 없어요', fix: '컴퓨터에서 ERP 마감 › 코드 설정을 먼저 저장해 주세요. 그 뒤 폰에서 다시 불러올 수 있어요.' },
    'E-PHONE-ERP-HELPER': { what: '비트 PC 도우미가 아직 옛 판이에요', fix: '비트 PC를 켜 두면 도우미가 저절로 새 판으로 바뀌어요. 10분쯤 뒤 PC 청구 탭을 새로 고친(F5) 다음 다시 해 주세요.' },
    'E-PHONE-ERP-OLD': { what: '비트 PC가 이 일에 답하지 않아요', fix: '비트 PC 청구 탭을 새로 고친(F5) 뒤 다시 해 주세요. 웹앱이 새 판으로 바뀌기 전에 열어 둔 화면은 답하지 못해요.' },
    'E-PHONE-ERP-BUSY': { what: '비트 PC가 이미 ERP를 채우고 있어요', fix: 'PC의 ERP 창에서 끝나거나 멈춘 뒤 다시 해 주세요.' },
    'E-PHONE-ERP-OPEN': { what: '비트 PC에서 ERP 창을 열지 못했어요', fix: '그 PC에 열려 있는 ERP 창을 닫고 다시 해 주세요. 계속되면 그 PC에 크롬이나 엣지가 깔려 있는지 확인해 주세요.' },
    'E-PHONE-ERP-CHANGED': { what: '숫자를 본 지 오래됐거나 PC가 새로 열려 채우지 않았어요', fix: '숫자를 다시 불러와 확인한 뒤 [채우고 저장]을 눌러 주세요.' },
    'E-PHONE-ERP-SIGN': { what: '폰에서 누른 것을 도우미가 확인하지 못해 채우지 않았어요', fix: '폰과 PC의 시계가 맞는지 보고 숫자를 다시 불러와 눌러 주세요. 계속되면 폰 연결을 끊고 다시 지어 주세요.' },
    'E-PHONE-ERP-LOST': { what: '끝까지 채웠는지 확인하지 못했어요', fix: '비트 PC의 ERP 창이 닫혔거나 답이 없어요. ERP에서 그날 마감일지를 열어 저장됐는지 확인해 주세요.' },
    'E-ERP-WINDOW': { what: '도우미가 새 판으로 바뀌기 전에 연 ERP 창이 있어요', fix: '그 ERP 창을 닫고 다시 해 주세요.' },
  }
  it.each(Object.entries(TEXTS))('AC-19401.6 · AC-19402.5 · AC-19403.3 · AC-19404.7 · AC-19405.5 · AC-19406.1: %s는 번호 타입에 있고 글이 정한 그대로다', (code, text) => {
    expect(isErrorCode(code)).toBe(true)
    expect(errorInfo(code as ErrorCode)).toEqual(text)
    expect(readFileSync(join(process.cwd(), 'src/types/errors.ts'), 'utf8')).toContain(`'${code}'`)
  })
})

describe('폰 · 태블릿 늘 연결(specs/phone-always)', () => {
  it('AC-19703.8: 켜지 못하면 명세 글 그대로이고 번호 타입에도 있다', () => {
    expect(isErrorCode('E-PHONE-HOST')).toBe(true)
    expect(errorInfo('E-PHONE-HOST' as ErrorCode)).toEqual({ what: '이 PC에서 늘 연결을 켜지 못했어요', fix: '크롬이 깔려 있는지 보고 다시 눌러 주세요.' })
  })
})
