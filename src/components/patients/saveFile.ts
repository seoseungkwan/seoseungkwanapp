// 환자 탭 엑셀 파일을 그 PC에 내려받는다(spec patients-excel design.md 3-5, 청구 ClaimScreen.saveFile과 같은 길).
// 바이트는 Worker가 만든 것이고 여기서는 Blob 주소로 한 번 내려받기만 한다. 서버·브라우저 저장소로 보내지 않는다.
// 받은 바이트를 써 버리지 않으므로 같은 바이트로 다시 불러 같은 파일을 또 받을 수 있다([방금 받은 파일 다시 받기])

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
// 내려받기가 시작된 뒤 Blob 주소를 거둔다(바로 거두면 받기 전에 사라질 수 있다)
const REVOKE_AFTER_MS = 1_000

export function saveFile(bytes: ArrayBuffer, name: string): void {
  const url = URL.createObjectURL(new Blob([bytes], { type: XLSX_TYPE }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS)
}
