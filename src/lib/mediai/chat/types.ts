// MediAi 대화 모양 (specs/mediai-chat design.md 3절). 대화는 화면 메모리에만 있다

/** 다음 질문을 이을 때 쓰는 앞 질문의 뼈대. 글은 모두 '알아들은 온전한 질문'이다 */
export type Frame =
  | { kind: 'numbers' | 'stats'; text: string }
  | { kind: 'dx'; word: string }
  /** 가격 질문. item은 질문 글에서 가격 말 앞의 말 */
  | { kind: 'price'; item: string; text: string }
  | { kind: 'manual'; text: string }
  /** 화면 코드가 되물은 숫자 질문 */
  | { kind: 'pending'; why: 'when' | 'which'; text: string }

/** 대화 한 차례. heard = 친 글과 다르게 알아들은 질문 */
export type Turn = { said: string; heard: string | null; frame: Frame | null }

/** 다음 질문의 앞 대화로 쓰는 최근 차례 수(AC-13901.2) */
export const KEEP_TURNS = 6
/** 서버로 보내는 앞 대화 글의 길이. 줄바꿈으로 이은 글 전체로 센다(DB 제약 char_length(context) <= 600) */
export const CONTEXT_MAX = 600
/** 서버로 보내는 앞 대화 차례 수(AC-13904.1) */
export const CONTEXT_TURNS = 3
/** 서버로 보내도 되는 앞 대화: 메뉴얼 · 가격 차례의 글만(requirements 이미 정한 것 5) */
export const SENDABLE: ReadonlySet<Frame['kind']> = new Set(['manual', 'price'])
