import { errorInfo } from '@/lib/errors'
import type { ErrorCode } from '@/types/errors'

// 오류 카드: 무엇이 · 어떻게 고치나 · 오류 번호 (b2b-redesign REQ-217 AC-217.1, UI_GUIDE '오류 카드·확인 창').
// negative-soft 바탕·4px 모서리·테두리 없음·안쪽 12px 16px. 아이콘 16(negative) + 글 세 줄(small 600 negative · small ink-2 · caption ink-2 고정폭 — negative-soft 위 muted는 4.5:1이 안 된다, ui-90 AC-407.3).
// 안내 글은 lib/errors.ts에서만 가져온다. 받는 값은 번호와 (진단용) 정해 둔 이유 낱말뿐이라 원래 오류 내용(메시지·스택)을 그릴 길이 없다.
// detail은 부르는 쪽이 정해 둔 낱말 목록으로 거른 값만 넘긴다(환자 탭 E-PATIENTS-SOURCE, patients-source-reason). 다른 화면은 넘기지 않는다.
// fill은 무엇이 글의 {이름} 자리를 부르는 쪽이 준 글자로 바꾼다(공지 너무 큰 파일 카드의 {file}·{size}, spec announce AC-2754.2).
// 한 번에 한 번만 바꾸고(값 속 {…}·$&는 그대로) 글자 노드로만 그린다. 주지 않은 이름의 자리와 어떻게 고치나 글은 그대로다.
// 다시 시도 같은 단추는 카드 밖에 둔다
export function ErrorCard({ code, detail, fill }: { code: ErrorCode; detail?: string; fill?: Readonly<Record<string, string>> }) {
  const info = errorInfo(code)
  const what = fill === undefined ? info.what : fillText(info.what, fill)
  return (
    <div role="alert" className="flex items-start gap-2 rounded-control bg-negative-soft px-4 py-3">
      {/* 첫 줄(small 20px 줄높이) 가운데에 맞춘다: 위 2px */}
      <svg
        aria-hidden="true"
        className="mt-0.5 shrink-0 text-negative"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5.5" />
        <path d="M12 16.5h.01" />
      </svg>
      <div className="flex min-w-0 flex-col gap-0.5 not-print:max-md:wrap-anywhere">
        <p className="text-small font-semibold text-negative">{what}</p>
        <p className="text-small text-ink-2">{info.fix}</p>
        {/* 한 덩어리 글자로 둔다(오류 번호 줄을 그대로 찾고 읽게) */}
        <p className="text-caption text-ink-2 tabular-nums">{`오류 번호 ${code}${detail ? ` (${detail})` : ''}`}</p>
      </div>
    </div>
  )
}

/** 글의 {이름} 자리를 fill의 같은 이름 값으로 한 번에 바꾼다(제 이름 값만 — constructor 같은 물려받은 이름은 그대로) */
function fillText(text: string, fill: Readonly<Record<string, string>>): string {
  return text.replace(/\{([A-Za-z]+)\}/g, (slot: string, name: string) => (Object.hasOwn(fill, name) ? fill[name]! : slot))
}
