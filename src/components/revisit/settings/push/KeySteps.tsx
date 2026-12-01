import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { ActButton, Waiting } from './bits'

// 열쇠 아직 — 차례 넷(spec revisit-sync AC-9703.1 · AC-9703.2 · AC-9703.4, 시안 nokeyView()).
// 1은 늘 지금 차례(파란 번호), 2는 도우미 창을 기다리는 동안 지금 차례다. 글은 명세 글자 그대로다

export const LINK_WAIT = '비트 PC 화면에 도우미 창을 띄웠어요. 창에서 열쇠를 넣고 [저장]을 눌러 주세요.'

const STEP = 'grid grid-cols-[28px_minmax(0,1fr)] gap-3.5 border-t border-line pt-4'
const NO = 'grid size-6.5 place-items-center rounded-full border text-small font-semibold'
const NO_ON = `${NO} border-transparent bg-accent text-surface`
const NO_OFF = `${NO} border-line-strong bg-canvas text-ink-2`
const TITLE = 'text-body font-semibold text-ink'
const LEAD = 'text-small text-muted'
const B = 'font-semibold text-ink-2'
// kbd는 브라우저 기본이 고정폭 글꼴이라 한글이 띄엄띄엄 보인다 — 앱 글꼴(font-sans)로 그린다
const KBD = 'inline-block whitespace-nowrap rounded-control border border-b-2 border-line-strong bg-surface px-1 font-sans text-caption text-ink'

function Step({ no, current, title, children }: { no: number; current: boolean; title: string; children: ReactNode }) {
  return (
    <div className={STEP}>
      <span aria-hidden="true" className={current ? NO_ON : NO_OFF}>
        {no}
      </span>
      <div className="grid min-w-0 gap-2">
        <h4 className={TITLE}>{title}</h4>
        {children}
      </div>
    </div>
  )
}

/** canLink = 이 PC 도우미 · 확장이 새 판이고 보는 중 · 다른 일 중이 아님. notice = 열쇠 넣기가 안 됐을 때 그 아래 오류 카드 */
export function KeySteps({ canLink, waiting, onLink, notice }: { canLink: boolean; waiting: boolean; onLink: () => void; notice?: ReactNode }) {
  return (
    <>
      <Step no={1} current title="리비짓에서 열쇠 만들기">
        <ol className="grid list-decimal gap-1 pl-5 text-small text-ink-2">
          <li>
            리비짓에 <b className="font-semibold text-ink">원장 계정</b>으로 로그인해 <b className="font-semibold text-ink">Open API</b> 화면을 열어요.
          </li>
          <li>
            <kbd className={KBD}>열쇠 만들기</kbd>를 누르면 <b className="font-semibold text-ink">Client ID</b>와 <b className="font-semibold text-ink">Client Secret</b> 두 개가
            나와요. Client Secret은 한 번만 보이니 창을 닫지 말고 2번으로 가요.
          </li>
          <li>
            <b className="font-semibold text-ink">허용 IP</b>에 이 의원 인터넷 주소를 넣어요. 주소는 비트 PC 인터넷 창에서 네이버에 ‘내 IP’를 찾으면 나와요.
          </li>
        </ol>
      </Step>
      <Step no={2} current={waiting} title="비트 PC에 열쇠 넣기">
        <p className={LEAD}>
          [열쇠 넣기]를 누르면 <b className={B}>비트 PC 화면에 도우미 창</b>이 떠요. 두 개를 붙여 넣고 [연결 시험] → [저장]을 눌러요. 열쇠는 그 PC에만 잠가 두고 웹앱 ·
          서버로는 보내지 않아요.
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {waiting ? (
            <>
              <ActButton on={false} onPress={onLink} className={ds.button.secondary} icon="key" label="열쇠 넣기" />
              <Waiting>{LINK_WAIT}</Waiting>
            </>
          ) : (
            <>
              <ActButton on={canLink} onPress={onLink} className={ds.button.primary} icon="key" label="열쇠 넣기" />
              <span className="text-caption text-muted">비트 도우미가 있는 이 PC에서만 할 수 있어요</span>
            </>
          )}
        </div>
        {notice}
      </Step>
      <Step no={3} current={false} title="꼬리표 보기">
        <p className={LEAD}>
          처음 꼬리표 3개(<b className={B}>F/U · 정기주사 · 장기미방문</b>)가 있어요. 위 [꼬리표]에서 더하고 고치고 지울 수 있어요.
        </p>
      </Step>
      <Step no={4} current={false} title="처음 1년 넣기">
        <p className={LEAD}>
          열쇠를 저장하면 처음 1년 넣기가 바로 시작돼요. 지난 1년 동안 온 분을 500명씩 나눠 넣어요(20분쯤). 그 뒤로는 날마다 그날 온 분만 넣어요.
        </p>
      </Step>
    </>
  )
}
