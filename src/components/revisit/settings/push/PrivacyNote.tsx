import { Icon } from '@/components/common/Icon'

// 보내는 칸 알림 줄(spec revisit-sync AC-9702.2, 시안 privacy()). 칸 이름 목록은 굵게

export function PrivacyNote() {
  return (
    <div data-privacy className="flex items-start gap-2 rounded-control border border-warning/30 bg-warning-soft px-3 py-2.5 text-small text-ink">
      <Icon name="lock" className="mt-0.5 shrink-0 text-warning" />
      <span>
        환자 <b className="font-semibold">이름 · 휴대폰 번호 · 주민번호 앞 7자리(예: 900101-1******) · 성별 · 생일 · 차트번호 · 마지막 내원일 · 보험 종류 · 꼬리표</b>가 이 병원
        리비짓으로 가요. 주민번호 뒤 6자리 · 주소 · 집 전화 · 차트 메모는 보내지 않아요. 리비짓 원장 계정 비밀번호를 잘 지켜 주세요.
      </span>
    </div>
  )
}
