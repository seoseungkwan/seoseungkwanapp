import { isErrorCode } from '@/lib/errors'
import type { ErrorCode } from '@/types/errors'

/**
 * 의사랑 도우미의 번호를 웹이 아는 번호로 줄인다(spec uis-helper design.md 4절): 그대로 알면 그대로, 더 긴 번호(…-SCREEN-MENU)는 뒤를
 * 하나씩 떼어 아는 앞 번호로, 그래도 모르면 E-UIS-PULL
 */
export function uisErrorOf(code: string): ErrorCode {
  for (let at = code; /^E-[A-Z0-9-]+$/.test(at) && at.lastIndexOf('-') > 1; at = at.slice(0, at.lastIndexOf('-'))) {
    if (isErrorCode(at)) return at
  }
  return 'E-UIS-PULL'
}
