// 바로 잇기 도우미 창구 주소는 이 상수 하나뿐이다(commands.json directUrl → 여기, ADR-072·AC-10805.3).
// 확장이 없을 때 통로(client.ts)는 이 값으로만 웹소켓을 연다. 창구 번호를 바꾸면 commands.json directUrl만 바꾼다
import commands from './commands.json'

export const HELPER_URL: string = commands.directUrl
