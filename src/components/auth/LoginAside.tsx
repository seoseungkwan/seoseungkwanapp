import { FeatureCards } from './FeatureCards'
import { LoginPreview } from './LoginPreview'

// 로그인 화면 오른쪽 칸 (b2b-redesign REQ-214 → login-numbers REQ-9801 → login-report REQ-13102·REQ-13105).
// 탭 상자([의원 통계]·[원장님 보고 예시]) → 기능 카드 둘, 사이 12px. AuthFrame이 aside(canvas 바탕)에 넣고 1024px 미만에서는 숨긴다.
// 숫자는 모두 예시이고 실제 의원 자료를 읽지 않는다. 옛 소개 문장은 왼쪽 설명(LoginCard)과 겹쳐 뺐다
export function LoginAside() {
  return (
    <div className="flex flex-col gap-3">
      <LoginPreview />
      <FeatureCards />
    </div>
  )
}
