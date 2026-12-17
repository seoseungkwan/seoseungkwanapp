// 카톡알림 모양(spec kakao-alimtalk design.md 3-1 · 3-5 · 3-8, ADR-075 · ADR-080). 서버 표 kakao_settings · kakao_templates · kakao_msgs의 줄과 도우미 묻기 · 답.
// 환자에게 보내기(방식 'live' · 단계 'send')는 spec kakao-fu-send design.md 4절(ADR-089).
// 이름 · 차트번호만 서버에 있고(예약 탭 예외 ADR-030 범위) 전화번호 칸은 없다 — 가린 번호(mask)는 비트 PC 도우미 답에만 있다.

/** 보내기 방식: 기록만 남기기 · 내 번호로만 보내기 · 환자에게 보내기(환자 탭 명단에서 체크한 분에게만, 켜는 조건은 DB가 본다) */
export type KakaoMode = 'rec' | 'me' | 'live'
/** 확정 안내 · 전날 안내 · 당일 안내 · 환자 탭에서 만든 예정일 안내 · 시험 문자 · 명단에서 환자에게 보낸 줄 */
export type KakaoStage = 'ok' | 'pre' | 'day' | 'one' | 'late' | 'test' | 'send'
/** 보낸 줄이 온 명단: F/U · 예약 문자 · 구글 예약 · 정기 주사 */
export type KakaoSrc = 'fu' | 'res' | 'gcal' | 'recall'
/** 한 분을 못 차지한 까닭: 방식이 다르거나 다른 PC · 밤 · 그날 예약 있음 · 이미 보낸 분 · 하루 한도 */
export type KakaoSendWhy = 'off' | 'night' | 'appt' | 'again' | 'limit'
export type KakaoState = 'wait' | 'going' | 'rec' | 'sent' | 'arrived' | 'fail' | 'unsure' | 'late' | 'held' | 'cancel' | 'skip'
/** 나간 종류: 짧은 문자 · 긴 문자 · 카톡(알림톡) */
export type KakaoSmsType = 'SMS' | 'LMS' | 'ATA'
/** 문구에 넣을 수 있는 우리 칸 다섯 */
export type KakaoSlot = '환자명' | '병원명' | '예약일시' | '진료항목' | '병원전화'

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

/** 명단에서 이미 보낸 줄 하나(누구에게 · 어느 날 · 어떻게 됐나). 이름은 없다 */
export type KakaoSendLine = Pick<KakaoMsg, 'day' | 'state' | 'code' | 'doneAt'> & { chart: string; src: KakaoSrc | null }

/**
 * 통과한 솔라피 문구와 이음(kakao_templates.talk). vars = 솔라피 빈칸 이름('#{ }' 뺀 글) → 우리 칸, 빈칸 없는 글이면 빈 묶음.
 * title · sub = 솔라피 강조 제목 · 작은 제목 글 그대로('#{빈칸}'이 있을 수 있다 — 그릴 때 lib/kakao/talk의 toBody로 바꾼다)
 */
export type KakaoTalkLink = { channelId: string; vars: Record<string, KakaoSlot>; title: string | null; sub: string | null }

/** 문구 하나. solapiId와 talk는 함께 있거나 함께 null이다(DB 검사). 이은 문구의 body = 솔라피 글의 빈칸을 우리 칸으로 바꾼 글 */
export type KakaoTemplate = { id: string; name: string; body: string; solapiId: string | null; talk: KakaoTalkLink | null; builtin: boolean; sort: number }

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
  /** '환자에게 보내기'를 처음 켠 한국 날짜(DB가 한 번만 적는다). 안 켜 봤으면 null */
  liveDay: string | null
  /** 고른 카톡 채널(솔라피 번호 · 이름). 아직 안 골랐으면 둘 다 null */
  channelId: string | null
  channelName: string | null
}

// ── 도우미(contact.targets kind 'kakao', 선택 칸 ask) ─────────────

/** 비트에서 찾은 한 분. mask = 가린 번호('n'이면 빈 글), kind = 휴대폰 m · 휴대폰 아님 t · 번호 없음 n */
export type KakaoPerson = { chart: string; name: string; mask: string; kind: 'm' | 't' | 'n' }
/** 신환 예약에 이 PC가 넣어 둔 번호(가린 글) */
export type KakaoKept = { apptId: string; mask: string }

/** 솔라피에 이어 둔 카톡 채널 */
export type SolapiChannel = { id: string; name: string; searchId: string }
/** 솔라피에 올린 문구. state: 통과 · 심사 중 · 반려 · 쓸 수 없음 */
export type SolapiTemplate = { id: string; channelId: string; name: string; state: 'ok' | 'wait' | 'reject' | 'off'; content: string; title: string | null; sub: string | null }

/**
 * 도우미에 묻는 것. send · talk에는 받는 번호 칸이 없다(도우미가 자기에게 저장된 시험 번호로만 보낸다).
 * patient = 환자에게 알림톡 한 통. 이름 · 번호 칸이 없다(도우미가 차트번호로 비트에서 읽는다)
 * talks = 솔라피 채널 · 문구 읽기, talk = 시험 카톡 한 통. talk의 vars = [솔라피 빈칸 이름, 값]이고 값의 {환자명}은 도우미가 가린 이름으로 채운다
 */
export type KakaoAsk =
  | { do: 'status' }
  | { do: 'link' }
  | { do: 'ping' }
  | { do: 'lookup'; q: string }
  | { do: 'token'; phone: string }
  | { do: 'direct'; id: string; name: string; phone: string; channel: string; template: string; vars: [string, string][] }
  | { do: 'people'; charts: string[]; appts: string[] }
  | { do: 'keep'; appt: string; phone: string | null }
  | { do: 'send'; id: string; text: string; name?: string; chart?: string }
  | { do: 'talks' }
  | { do: 'talk'; id: string; channel: string; template: string; vars: [string, string][]; name?: string; chart?: string }
  | { do: 'patient'; id: string; chart: string; channel: string; template: string; vars: [string, string][] }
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
  | { do: 'lookup'; people: KakaoPerson[]; kept: KakaoKept[] }
  | { do: 'token'; token: string }
  | { do: 'direct'; sent: boolean; arrived: boolean; type: KakaoSmsType | null; code: string | null }
  | { do: 'people'; people: KakaoPerson[]; kept: KakaoKept[] }
  | { do: 'keep'; ok: boolean }
  | { do: 'send'; sent: boolean; arrived: boolean; type: KakaoSmsType | null; code: string | null }
  | { do: 'talks'; code: string | null; channels: SolapiChannel[]; templates: SolapiTemplate[] }
  | { do: 'talk'; sent: boolean; arrived: boolean; type: KakaoSmsType | null; code: string | null }
  | { do: 'patient'; sent: boolean; arrived: boolean; type: KakaoSmsType | null; code: string | null }
export type KakaoReplyOf<D extends KakaoDo> = Extract<KakaoReply, { do: D }>
