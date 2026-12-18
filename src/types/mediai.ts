// MediAi 탭 모양 (specs/mediai design.md 3절, ADR-079). 메뉴얼은 모든 병원이 같이 쓰는 한 벌이고 환자 정보는 없다

/** 파일에서 나눈 꼭지 하나(저장 전) */
export type SectionDraft = { title: string; body: string }
/** 저장된 꼭지. docName은 메뉴얼 이름 */
export type Section = { id: string; docId: string; docName: string; title: string; body: string }
/** AI 컴퓨터가 쓰는 꼭지. vec은 아직 못 만들었으면 null */
export type IndexedSection = { id: string; title: string; body: string; vec: Int8Array | null }
/** 근거: 꼭지 id와 그 안에 그대로 있는 문장 */
export type Cite = { id: string; quotes: string[] }
/**
 * answer = 답함 · none = 메뉴얼에 없음 · check = 답을 믿기 어려워 원문만 보임 · ask = 어떤 항목인지 되물음
 * route = 숫자 질문으로 알아들음. answer는 바꾼 질문 글이고 화면의 읽기 코드가 다시 읽는다(specs/mediai-chat AC-13904.3)
 */
export type VerdictKind = 'answer' | 'none' | 'check' | 'ask' | 'route'
/** heard = 친 글과 다르게 알아들은 질문(없으면 친 글 그대로 알아들음, specs/mediai-chat AC-13904.4) */
export type Verdict = { kind: VerdictKind; answer: string; cites: Cite[]; heard?: string }
export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

/** 내 질문의 지금. ahead = 앞에 기다리는 수, on = AI 컴퓨터가 켜져 있음 */
export type Mine = { state: 'wait' | 'work' | 'done' | 'gone'; verdict: Verdict | null; ahead: number; on: boolean }
export type TopTitle = { id: string; title: string }

/** 메뉴얼 관리 표. count = 꼭지 수, ready = 찾기 값이 있는 꼭지 수. note = '직접 적은 답' */
export type DocRow = { id: string; name: string; kind: 'file' | 'note'; count: number; ready: number; createdAt: string }
/** 같은 글끼리 묶은 남긴 질문. id는 묶음의 마지막 질문 */
export type LeftRow = { id: string; text: string; hospitals: string[]; times: number; lastAt: string }
export type NoteRow = { id: string; title: string; body: string }

/** AI 컴퓨터가 3초마다 받는 것. ver가 바뀌면 꼭지를 다시 받고, todo = 찾기 값을 만들 꼭지 수, today = 오늘 답한 수 */
/** question.context = 앞 대화 가운데 메뉴얼 · 가격 차례의 알아들은 질문(최근 것부터, specs/mediai-chat AC-13904.1). 옛 서버 답에는 없다 */
export type NextJob = { question: { id: string; text: string; context?: string[] } | null; ver: number; todo: number; today: number }
export type ComputerStore = {
  next(take: boolean): Promise<NextJob>
  answer(id: string, verdict: Verdict): Promise<void>
  index(): Promise<IndexedSection[]>
  setVecs(rows: readonly { id: string; vec: string }[]): Promise<void>
}
/** AI 컴퓨터 창의 지금. busy = 답하거나 찾기 값을 만드는 중 */
export type EngineState = { status: 'start' | 'on' | 'no-ai' | 'no-net' | 'no-login'; today: number; busy: boolean }
