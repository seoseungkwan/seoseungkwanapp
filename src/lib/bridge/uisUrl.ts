// 의사랑 도우미 창구 주소는 이 상수 하나뿐이다(uisCommands.json directUrl → 여기, ADR-096 · spec uis-helper AC-18107.1).
// 비트 도우미(helperUrl.ts)와 다른 프로그램 · 다른 번호다. 통로(uisClient.ts)는 이 값으로만 웹소켓을 연다
import commands from './uisCommands.json'

export const UIS_HELPER_URL: string = commands.directUrl
