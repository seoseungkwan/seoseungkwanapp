// 카톡알림 모양(spec kakao-alimtalk design.md 3-1 · 3-5, ADR-075). 서버 표 kakao_settings · kakao_templates · kakao_msgs의 줄과 도우미 묻기 · 답.
// 이름 · 차트번호만 서버에 있고(예약 탭 예외 ADR-030 범위) 전화번호 칸은 없다 — 가린 번호(mask)는 비트 PC 도우미 답에만 있다.

/** 보내기 방식: 기록만 남기기 · 내 번호로만 보내기. '환자에게 보내기'는 시험판에 없다(DB도 둘만 받는다) */
export type KakaoMode = 'rec' | 'me'
/** 확정 안내 · 전날 안내 · 당일 안내 · 환자 탭에서 만든 예정일 안내 · 시험 문자 */
export type KakaoStage = 'ok' | 'pre' | 'day' | 'one' | 'late' | 'test'
export type KakaoState = 'wait' | 'going' | 'rec' | 'sent' | 'arrived' | 'fail' | 'unsure' | 'late' | 'held' | 'cancel' | 'skip'
export type KakaoSmsType = 'SMS' | 'LMS'

/** 보낼 줄 하나(kakao_msgs). day = 오실 날 YYYY-MM-DD, start = 그날 0시부터 분, dueAt · doneAt = DB 시각 글 그대로 */
export type KakaoMsg = {
  id: string
  /** 사람 열쇠 'c:{차트번호}' | 'n:{이름}' | 't:{시험 문자}' */
  person: string
  chart: string | null
  /** 예약에서 온 이름만. 환자 탭에서 만든 줄(one)은 null */
  name: string | null
  day: string
  stage: KakaoStage
  start: number | null
  /** 종류 이름(여럿이면 쉼표) */
  kinds: string | null
  /** 문구 id */
  template: string
  dueAt: string
  state: KakaoState
  why: string | null
  type: KakaoSmsType | null
  code: string | null
  doneAt: string | null
  apptId: string | null
}

export type KakaoTemplate = { id: string; name: string; body: string; solapiId: string | null; builtin: boolean; sort: number }

/** 종류마다 보낼 문구 id. null = 보내지 않음. 종류 칸이 없으면 전날 안내 'pre' · 당일 안내 'day' */
export type KakaoKindMap = Record<string, { pre: string | null; day: string | null }>

/** 그 병원 설정 한 줄(kakao_settings). preAt · dayAt = 'HH:MM', pausedDay · resumedDay = YYYY-MM-DD */
export type KakaoSettings = {
  enabled: boolean
  mode: KakaoMode
  preAt: string
  dayAt: string
  confirmDefault: boolean
  dayLimit: number
  kindMap: KakaoKindMap
  pcTag: string | null
  seenAt: string | null
  pausedDay: string | null
  resumedDay: string | null
}

// ── 도우미(contact.targets kind 'kakao', 선택 칸 ask) ─────────────

/** 비트에서 찾은 한 분. mask = 가린 번호('n'이면 빈 글), kind = 휴대폰 m · 휴대폰 아님 t · 번호 없음 n */
export type KakaoPerson = { chart: string; name: string; mask: string; kind: 'm' | 't' | 'n' }
/** 신환 예약에 이 PC가 넣어 둔 번호(가린 글) */
export type KakaoKept = { apptId: string; mask: string }

/** 도우미에 묻는 것. send에는 받는 번호 칸이 없다(도우미가 자기에게 저장된 시험 번호로만 보낸다) */
export type KakaoAsk =
  | { do: 'status' }
  | { do: 'link' }
  | { do: 'ping' }
  | { do: 'people'; charts: string[]; appts: string[] }
  | { do: 'keep'; appt: string; phone: string | null }
  | { do: 'send'; id: string; text: string; name?: string; chart?: string }
export type KakaoDo = KakaoAsk['do']
/** 한 번에 물을 수 있는 차트번호 · 예약 수(도우미와 같은 한도) */
export const KAKAO_ASK_MAX = 100

/** 이 PC 열쇠 상태. sender · test = 가린 보내는 번호 · 시험 번호 */
export type KakaoLinkState = { linked: boolean; pcTag: string | null; sender: string | null; test: string | null; sentToday: number }
/** 검사를 지난 도우미 답(lib/kakao/reply.ts). 거절(열쇠 · 돈 · 한도)은 code로 온다 */
export type KakaoReply =
  | ({ do: 'status' } & KakaoLinkState)
  | ({ do: 'link'; saved: boolean } & KakaoLinkState)
  | { do: 'ping'; ok: boolean; code: string | null }
  | { do: 'people'; people: KakaoPerson[]; kept: KakaoKept[] }
  | { do: 'keep'; ok: boolean }
  | { do: 'send'; sent: boolean; arrived: boolean; type: KakaoSmsType | null; code: string | null }
export type KakaoReplyOf<D extends KakaoDo> = Extract<KakaoReply, { do: D }>
