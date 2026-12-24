import { errorInfo } from '@/lib/errors'
import type { ErrorCode } from '@/types/errors'

export type PhoneEmr = 'bit' | 'uisarang'

const uisCodes: Partial<Record<ErrorCode, ErrorCode>> = {
  'E-PHONE-NO-PC': 'E-PHONE-UIS-NO-PC',
  'E-PHONE-ERP-OLD': 'E-PHONE-UIS-OLD',
  'E-PHONE-ERP-LOST': 'E-PHONE-UIS-LOST',
  'E-PHONE-ERP-OPEN': 'E-PHONE-UIS-OPEN',
  'E-PHONE-BAD': 'E-PHONE-UIS-BAD',
}

export const phoneCode = (emr: PhoneEmr, code: ErrorCode): ErrorCode => emr === 'uisarang' ? uisCodes[code] ?? code : code

const left = '담당자 · 지출 · 특이사항처럼 직접 적는 칸은 건드리지 않았어요.'
export const words = {
  bit: {
    pc: '병원 PC',
    many: '한 번에 31일까지 고를 수 있어요.',
    login: null,
    loginTitle: '병원 PC에서 ERP 로그인이 필요해요',
    loading: '병원 PC가 비트에서 숫자를 세고 있어요. 하루에 2초쯤 걸려요.',
    away: '병원 PC가 꺼졌거나 잠자기에 들어갔을 수 있어요. PC를 켜면 저절로 이어져요. 늘 연결을 켜지 않은 PC라면 청구 탭도 열어 주세요.',
    blank: `비워 둔 칸은 코드 설정에서 고르지 않은 줄이에요. ${left}`,
  },
  uisarang: {
    pc: '의사랑 PC',
    many: '한 번에 31일까지 고를 수 있어요. 날이 많으면 그만큼 오래 걸려요.',
    login: '의사랑 PC에서 의사랑 통계와 ERP가 로그인돼 있어야 해요.',
    loginTitle: '의사랑 PC에서 로그인이 필요해요',
    loading: '의사랑에서 숫자를 받고 있어요',
    away: errorInfo('E-PHONE-UIS-OLD').fix,
    blank: `비워 둔 칸은 의사랑에 없거나 코드 설정에서 고르지 않은 줄이에요. ${left}`,
  },
} as const

export const uisWords = {
  pair: '폰으로 채우기',
  pairNote: '폰을 한 번 연결해 두면, 밖에서도 숫자를 보고 마감일지를 채울 수 있어요.',
  pairAt: '의사랑 PC의 ERP 마감 › 마감하기에서',
  wait: '직원이 의사랑 PC를 쓰고 있어요',
  idle: '마우스와 키보드를 2분 동안 안 쓰면 저절로 시작해요.',
  waiting: ['PC가 쉬기를 기다리는 중', '의사랑에서 숫자 받기', '숫자 보여 주기'],
  waitNote: '도우미가 의사랑 통계 화면을 대신 누르기 때문에, 직원이 쓰는 동안에는 건드리지 않아요. 폰은 꺼도 돼요.',
  steps: { income: '매출', rx: '치료 · 처방', visits: '환자 수', rsv: '예약' },
  pullNote: '몇 분 걸릴 수 있어요. 폰은 꺼도 돼요. 이 화면을 다시 열면 받은 숫자가 보여요.',
  privacy: '받은 의사랑 엑셀은 숫자를 센 뒤 그 PC에서 바로 지워요. 환자 이름은 폰으로 오지 않아요.',
  cancel: '그만두기',
  statistics: '의사랑 통계',
  required: '로그인 필요',
  signedIn: '로그인됨',
  later: '채울 때 확인해요',
  loginNote: '의사랑 PC에서 의사랑 통계에 로그인한 뒤 [다시 하기]를 눌러 주세요. 비밀번호는 저장하지 않아요.',
  blank: "'의사랑에 없음'은 의사랑 통계에 없는 칸이라 비워 둬요. ERP에서 직접 적어 주세요.",
  received: (time: string) => `${time}에 받은 숫자예요.`,
} as const
