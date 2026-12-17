// 점검 결과에서 끈 규칙 기억(사용자 2026-12-17 "안보고싶은것들도 계속나와"). 끈 규칙의 번호 목록만 이 브라우저 저장소 한 열쇠에 둔다(환자 값 없음, 서버에 보내지 않음).
// 켠 것이 아니라 끈 것을 적는다: 다음 점검에서 처음 나온 규칙은 늘 보인다. 읽기 · 쓰기가 막히거나 글이 깨졌으면 끈 것이 없는 것으로 본다(stats/board/doctorSkip.ts와 같은 방식)

export const RULE_HIDE_KEY = 'ssk-claim-rule-hide'

export function readHiddenRules(): string[] {
  try {
    const list: unknown = JSON.parse(globalThis.localStorage?.getItem(RULE_HIDE_KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function writeHiddenRules(ids: readonly string[]): void {
  try {
    globalThis.localStorage?.setItem(RULE_HIDE_KEY, JSON.stringify(ids))
  } catch {
    // 저장소가 막히면 이 화면에서만 끈다
  }
}
