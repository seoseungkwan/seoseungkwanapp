'use client'

import { Icon } from '@/components/common/Icon'
import { Dialog } from '@/components/consulting/parts/Dialog'
import { ds } from '@/components/ui/classes'
import { UIS_HELPER_ZIP } from '@/lib/bridge/uisVersions'

// 의사랑 도우미가 무엇인지 · 처음 한 번 받기(spec uis-helper, 승인 시안 helperDialog). 대시보드 · 통계 · ERP 마감이 같이 쓴다

const LINES: readonly (readonly [string, string])[] = [
  ['대시보드 · 통계', '의사랑에서 불러와 새 엑셀로'],
  ['환자 명단 · 재고', '이 PC에서만 바로'],
  ['ERP 마감일지', '채우고 저장까지'],
  ['새 판', '저절로 받아서 바뀜'],
]

export function HelperDialog({ linked, onConnect, onClose }: { linked: boolean; onConnect(): void; onClose(): void }) {
  return (
    <Dialog
      title="의사랑 도우미"
      onClose={onClose}
      footer={
        linked ? (
          <button type="button" className={ds.button.primary} onClick={onClose}>
            닫기
          </button>
        ) : (
          <>
            <button
              type="button"
              className={ds.button.secondary}
              onClick={() => {
                onConnect()
                onClose()
              }}
            >
              이 PC에서 찾기
            </button>
            <a href={UIS_HELPER_ZIP} className={`${ds.button.primary} no-underline`}>
              <Icon name="download" className="shrink-0" />
              의사랑 도우미 받기
            </a>
          </>
        )
      }
    >
      <p className="text-body text-ink-2">의사랑을 쓰는 병원의 도우미예요. 비트 도우미와는 따로예요. 의사랑 PC 한 대에만 깔면 돼요.</p>
      <dl className="grid">
        {LINES.map(([name, text]) => (
          <div key={name} className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-b-0">
            <dt className="text-body font-semibold text-ink">{name}</dt>
            <dd className="text-small text-ink-2">{text}</dd>
          </div>
        ))}
      </dl>
      <p className={ds.insight}>
        지금 쓰는 &apos;ERP 자동 마감&apos; 프로그램이 의사랑 도우미로 바뀌어요. 골라 둔 코드와 시각은 그대로 남아요. 처음 한 번만 직접 깔고, 그다음부터는 저절로 바뀌어요.
      </p>
    </Dialog>
  )
}
