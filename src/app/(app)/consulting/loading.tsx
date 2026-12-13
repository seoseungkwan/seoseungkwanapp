// 컨설팅 화면을 옮기는 동안의 본문 (specs/consulting REQ-13201). 왼쪽 메뉴·제목(ConsultingFrame)은 그대로 있고 본문만 이것으로 바뀌어,
// 메뉴를 누르자마자 누른 칸과 제목이 바뀐다. 없으면 서버 답이 올 때까지 앞 화면이 남는다. 제목(h1)은 틀에 있어 여기 두지 않는다

export default function ConsultingLoading() {
  return (
    <p aria-busy="true" className="text-body text-muted">
      불러오는 중이에요
    </p>
  )
}
