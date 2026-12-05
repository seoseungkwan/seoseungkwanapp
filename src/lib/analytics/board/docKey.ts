// 원장님 열쇠 하나(spec stats-board REQ-10026 AC-10026.1, 환자 자료 구역): board 합계 · slice에서 원장님으로 나눈 칸(byDoc · byDocRx 등)
// 열쇠는 모든 탭이 'd:' + 접수 원장님 코드다. 앞말이 붙어 숫자만 5자리 넘는 코드도 차트번호 모양(저장본 검사)이 아니라 빼지 않는다.
// 모델은 고른 원장님 코드를 같은 함수로 열쇠로 바꿔 읽는다

const PREFIX = 'd:'
const CHART_LIKE = /^\d{5,}$/

/** 원장님 코드 → 칸 열쇠 */
export const docKey = (code: string): string => `${PREFIX}${code}`

/** 'd:' 앞말 + 코드 한 글자 이상인 원장님 열쇠인지(저장본 검사) */
export const isDocKey = (key: string): boolean => key.startsWith(PREFIX) && key.length > PREFIX.length

/** 이름 줄에 이름 대신 코드를 쓸 때(이름 표에 없는 원장님) 숫자만 5자리 넘으면 앞말을 붙여 차트번호 모양이 아니게 한다 */
export const docLabel = (name: string): string => (CHART_LIKE.test(name) ? `원장님 ${name}` : name)
