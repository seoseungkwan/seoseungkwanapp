// 비트 표시 (spec dash-save design.md 2절): 이 PC 비트가 어느 병원 것인지 서버와 견주는 값. 요양기관번호 글자는 보내지 않고 해시만 보낸다.
// 저절로 올리기(runUpload)와 대시보드 저장(saveBitDays)이 같이 쓴다 — 값이 다르면 같은 병원이 다른 병원으로 보인다

/** 요양기관번호 → SHA-256 16진 64자. 번호가 없으면(없음 · 빈 글자) null */
export async function bitMarkFor(subtle: Pick<SubtleCrypto, 'digest'> | undefined, code: string | null | undefined): Promise<string | null> {
  if (typeof code !== 'string' || code === '') return null
  if (subtle === undefined) throw new Error('해시를 셀 수 없음')
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(code))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
