import type { UisDoor } from '@/lib/bridge/uisDoor'
import { hashUploadKey, issueUploadKey, newUploadKey, uploadKeyAlive } from '@/lib/storage/uploadKey'

// 올리기 열쇠를 의사랑 도우미에 맡기기(spec uis-helper AC-18118.7, ADR-100). 로그인한 웹앱에서 불러오기와 올리기를 끝낸 뒤 부른다.
// 원문은 이 함수의 메모리와 도우미에만 있다. 서버에는 SHA-256만 보내고, 누가 만들 수 있나(관리자 · 보는 중 거절)는 서버 함수가 본다

/** 던지지 않는다. 못 했으면 다음 불러오기 뒤에 다시 한다 */
export async function leaveUploadKey(door: UisDoor): Promise<void> {
  try {
    const { key: held } = await door.call('uis.key', { key: 'state' })
    if (held !== '' && (await uploadKeyAlive('uis', held))) return
    const key = newUploadKey()
    if (await issueUploadKey('uis', await hashUploadKey(key), null)) await door.call('uis.key', { key })
  } catch {
    // 조용히 둔다
  }
}
