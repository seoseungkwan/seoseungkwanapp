import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'

// 로그인 오른쪽 아래 기능 카드 둘 (login-report REQ-13105). 탭 상자 바깥이라 장이나 탭이 바뀌어도 그대로다. 소개만 하고 누르는 것이 아니다.
// 환자 알림톡은 아직 환자에게 보내지 않으므로 '연동 예정'이다. 로그인 전 글이라 특정 EMR 업체명을 쓰지 않는다

const FEATURES = [
  { icon: 'doc', name: '청구메모 자동입력', desc: '내용 확인 후 차트에 입력', soon: false },
  { icon: 'talk', name: '환자 알림톡', desc: '예약 전날 내원 시간 안내', soon: true },
] as const

export function FeatureCards() {
  return (
    <ul aria-label="함께 쓰는 기능" className="m-0 grid list-none grid-cols-2 gap-3 p-0">
      {FEATURES.map((feature, index) => (
        <li key={feature.name} data-rise={index + 2} className="flex min-w-0 items-start gap-3 rounded-card border border-line bg-surface px-4 py-3">
          <Icon name={feature.icon} size={16} className="mt-0.5 shrink-0 text-accent" />
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-small font-semibold whitespace-nowrap text-ink">
              {feature.name}
              {feature.soon && <span className={ds.chip.neutral}>연동 예정</span>}
            </p>
            <p className="mt-0.5 text-small text-muted">{feature.desc}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}
