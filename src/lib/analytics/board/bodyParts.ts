// 상병 → 부위 표(spec stats-board design.md §7 · AC-10014.5, 환자 자료 구역). 주상병 KCD 코드 앞글자(대문자 · 점 뺌)로 아홉 칸에 묶는다.
// 차례는 목 → 발목·발이고 '기타'가 끝이다. 여러 앞글자가 맞으면 긴 앞글자가 이긴다. 표 밖 코드는 모두 '기타'(부위 합 = 전체)

export type BodyPartId = 'neck' | 'shoulder' | 'elbow' | 'hand' | 'back' | 'hip' | 'knee' | 'foot' | 'other'
export type BodyPart = { id: BodyPartId; name: string; prefixes: readonly string[] }

export const BODY_PARTS: readonly BodyPart[] = [
  { id: 'neck', name: '목', prefixes: ['M50', 'M542', 'M531', 'S13', 'S12'] },
  { id: 'shoulder', name: '어깨', prefixes: ['M75', 'M1901', 'M2551', 'S43', 'S42'] },
  { id: 'elbow', name: '팔꿈치', prefixes: ['M770', 'M771', 'M702', 'M2552', 'S53'] },
  { id: 'hand', name: '손목·손', prefixes: ['G560', 'M653', 'M654', 'M18', 'M700', 'S63', 'S62', 'S61'] },
  { id: 'back', name: '허리', prefixes: ['M51', 'M543', 'M544', 'M545', 'M480', 'M431', 'M533', 'S33', 'S32'] },
  { id: 'hip', name: '엉덩이', prefixes: ['M16', 'M2555', 'M706', 'M707', 'S73', 'S72'] },
  { id: 'knee', name: '무릎', prefixes: ['M17', 'M22', 'M23', 'M705', 'M765', 'M2556', 'S83', 'S82'] },
  { id: 'foot', name: '발목·발', prefixes: ['M722', 'M766', 'M773', 'M201', 'M2557', 'S93', 'S92'] },
  { id: 'other', name: '기타', prefixes: [] },
]

/** 상병 코드 글자 맞추기: 앞뒤 빈칸 · 점을 빼고 대문자로 */
export function dxCode(code: string): string {
  return code.trim().replaceAll('.', '').toUpperCase()
}

/** 표의 가장 긴 앞글자가 맞는 칸 id. 아무것도 안 맞으면 fallback */
export function partOfWith(code: string, table: readonly { id: string; prefixes: readonly string[] }[], fallback: string): string {
  const key = dxCode(code)
  let best = fallback
  let length = 0
  for (const part of table) {
    for (const prefix of part.prefixes) {
      if (prefix.length > length && key.startsWith(prefix)) {
        best = part.id
        length = prefix.length
      }
    }
  }
  return best
}

export function bodyPartOf(code: string): BodyPartId {
  return partOfWith(code, BODY_PARTS, 'other') as BodyPartId
}
