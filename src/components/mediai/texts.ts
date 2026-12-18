import { errorInfo } from '@/lib/errors'
import type { ReadProblem } from '@/lib/mediai/read/types'
import { MediaiError, type MediaiErrorCode } from '@/lib/storage/mediai'
import type { ErrorCode } from '@/types/errors'

// MediAi 탭의 화면 글 한 곳(specs/mediai · specs/mediai-numbers · specs/mediai-stats · specs/mediai-dx requirements.md '화면 글자'). 글을 바꾸려면 명세부터 바꾼다.
// 저장 · 묻기 실패 글은 lib/errors.ts의 '무엇이 · 어떻게'를 한 줄로 이은 것이다

/** 답이 나오기까지 걸리는 시간(초). 정확도 시험(design.md 8절)에서 잰 값으로 바꾼다 */
export const ANSWER_SECONDS = 20

/** '로' · '으로'. 받침이 없거나 ㄹ 받침이면 '로'(지난달 신환 몇명으로 · 소견서 얼마로) */
const toward = (word: string) => {
  const at = word.charCodeAt(word.length - 1) - 0xac00
  // 받침 없음 · ㄹ 받침 · 한글이 아닌 끝 글자(CT · x2)는 '로'(시안과 같다)
  const last = at >= 0 && at < 11172 ? at % 28 : 0
  return last === 0 || last === 8 ? '로' : '으로'
}

const line = (code: ErrorCode) => {
  const { what, fix } = errorInfo(code)
  return `${what}. ${fix}`
}
/** 저장 함수가 던진 오류 → 화면 글. 모르는 오류는 기본 번호의 글 */
export const errorLine = (error: unknown, fallback: MediaiErrorCode) => line(error instanceof MediaiError ? error.code : fallback)

/** 병원 숫자를 못 읽음 */
export const NUMBERS_FAILED = line('E-MEDIAI-NUMBERS')
/** SAM점검의 처방별 상병 표를 못 부름 */
export const DX_FAILED = '처방별 상병 표를 불러오지 못했어요. 잠시 뒤 다시 물어봐 주세요.'
export const READ_FAILED = `${errorInfo('E-MEDIAI-READ').what}.`
export const AGAIN = '다시 불러오기'
export const READING = '읽는 중이에요'
export const NO_DOCS = '아직 넣은 메뉴얼이 없어요.'

export const ASK = {
  hint: (isAdmin: boolean) =>
    `병원 숫자는 ‘어제 신환 몇 명’${isAdmin ? ', ‘지난달 요일별 매출’처럼' : '처럼 날짜와 함께'} 물어보세요. 답이 나오기까지 ${ANSWER_SECONDS}초쯤 걸려요. 이어서 물어봐도 돼요(예: 그럼 지난달은?). 환자 이름이나 주민번호는 적지 마세요.`,
  /** 인사만 적었을 때 */
  hello: (isAdmin: boolean) =>
    ['안녕하세요. 이렇게 물어보세요.', '어제 신환 몇 명', ...(isAdmin ? ['지난달 요일별 매출', '지난달 도수 몇 건'] : ['지난달 매출 얼마']), '독감 주사 얼마'].join('\n· '),
  looking: (ahead: number) => (ahead > 0 ? `답을 찾고 있어요. 앞에 ${ahead}명이 기다리고 있어요.` : '답을 찾고 있어요.'),
  none: '메뉴얼에 없어요. 담당자에게 확인해 주세요.',
  willAnswer: '답이 적히면 다음부터 AI가 답해요.',
  kept: '남겼어요.',
  check: 'AI가 쓴 답이 메뉴얼과 맞는지 확신하지 못했어요. 오른쪽 원문을 확인해 주세요.',
  offFound: '지금은 AI가 답할 수 없어요. 대신 맞는 메뉴얼 원문을 찾았어요. 오른쪽에서 확인해 주세요.',
  offNothing: '지금은 AI가 답할 수 없어요. 맞는 메뉴얼 원문도 찾지 못했어요.',
  private: '전화번호나 주민번호가 들어 있어요. 지우고 다시 물어봐 주세요.',
  stopped: '다른 곳에서 새로 물어서 이 질문은 멈췄어요. 다시 물어봐 주세요.',
  paperBefore: '물어보면 여기에 메뉴얼 원문이 보여요.',
  paperNone: '맞는 내용을 찾지 못했어요.',
  numbersFrom: '통계에 저장된 숫자',
  dxFrom: 'SAM점검 ‘처방별 상병’',
  numbersHidden: '병원 숫자는 관리자만 물어볼 수 있어요.',
  putFirst: ' 메뉴얼 관리에서 넣어 주세요.',
  // 대화(specs/mediai-chat requirements.md '화면 글자')
  newTalk: '새 대화',
  /** 친 글과 다르게 알아들었을 때 답 아래 줄 */
  heard: (text: string) => `‘${text}’${toward(text)} 보고 답했어요.`,
  /** 언제 되묻기 아래 단추 */
  when: ['오늘', '어제', '이번 주', '지난주', '이번 달', '지난달'],
  /** 답을 기다리다 새로 물어 거둔 차례 */
  dropped: '답을 받지 않았어요',
  /** AI 컴퓨터가 답할 수 없는데 이어 묻기를 코드가 잇지 못했을 때 */
  lost: '앞 질문에 이어서 물으신 말을 알아듣지 못했어요. 한 문장으로 다시 적어 주세요.',
  /** 계산 답의 셋째 줄. AI 컴퓨터의 엔진(src/lib/mediai/engine.ts CALC_NOTE)이 같은 글로 답한다 */
  calcNote: '계산은 메뉴얼 금액으로 한 거예요. 할인 · 감면은 넣지 않았어요.',
  calcLine: '메뉴얼 문장: “',
} as const

/** 파일을 읽지 못한 까닭(AC-13006.2) */
export const READ_PROBLEM: Record<ReadProblem, string> = {
  kind: '이 파일은 읽을 수 없어요. 한글, 워드, PDF, 엑셀, 글 파일을 넣어 주세요.',
  locked: '파일에 암호가 걸려 있어요. 암호를 풀어 저장한 뒤 넣어 주세요.',
  picture: '사진으로 된 PDF라 글자가 없어요. 한글이나 워드 파일로 넣어 주세요.',
  font: '이 PDF는 글자를 읽을 수 없어요. 한글이나 워드 파일로 넣어 주세요.',
  empty: '파일에 글자가 없어요.',
  big: '파일이 너무 커요. 20MB까지 넣을 수 있어요.',
  long: '내용이 너무 많아요. 파일을 나눠 넣어 주세요.',
}
