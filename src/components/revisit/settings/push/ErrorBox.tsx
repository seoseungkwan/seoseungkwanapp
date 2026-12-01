import Link from 'next/link'
import type { ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import { REVISIT_EXTENSION, REVISIT_HELPER } from '@/lib/bridge/versions'
import { atText, dayText, hmText } from '@/lib/revisit/text'
import type { RevisitPlan } from '@/types/revisit'
import { ActButton } from './bits'
import type { OldPc } from './model'

// 멈춤 오류 상자 · 옛 판 상자(spec revisit-sync AC-9704.2 · AC-9704.3 · AC-9704.4 · 9절, 시안 errBox()).
// 그림은 앱 Icon의 alert(design.md 3-8), 번호 줄은 '번호 E-…'. 글은 명세 글자 그대로다

const BOX = 'grid gap-2 rounded-control border px-4 py-3.5 text-small text-ink-2'
const HEAD = 'flex flex-wrap items-center gap-x-2.5 gap-y-1.5'
const TITLE = 'text-body font-semibold text-ink'
const STEPS = 'grid list-decimal gap-0.5 pl-5'
const ACTS = 'flex flex-wrap items-center gap-x-3 gap-y-2'
const CODE = 'text-caption text-ink-2'

function Box(props: { tone: 'negative' | 'warning'; title: string; chip: string; children: ReactNode }) {
  const negative = props.tone === 'negative'
  return (
    <div className={`${BOX} ${negative ? 'border-negative/30 bg-negative-soft' : 'border-warning/30 bg-warning-soft'}`}>
      <div className={HEAD}>
        <Icon name="alert" size={18} className={negative ? 'text-negative' : 'text-warning'} />
        <h4 className={TITLE}>{props.title}</h4>
        <span className={negative ? ds.chip.negative : ds.chip.warning}>{props.chip}</span>
      </div>
      {props.children}
    </div>
  )
}

/** 'M월 D일(요일)' — 이어 넣는 글의 날짜는 괄호 앞을 붙인다(AC-9704.2) */
const throughText = (ymd: string) => dayText(ymd).replace(' (', '(')

/** 멈춘 때: 오늘이면 '오늘 HH:MM', 아니면 'M월 D일 HH:MM' */
function stoppedAt(at: string | null, today: string): string {
  if (at === null || !Number.isFinite(Date.parse(at))) return ''
  return todayInKorea(new Date(at)) === today ? `오늘 ${hmText(at)}` : atText(at)
}

/** 멈춤 오류 상자(넣는 PC가 아니면 단추는 aria-disabled) */
export function ErrorBox(props: { plan: RevisitPlan; actionsOn: boolean; onPing: () => void; onLink: () => void }) {
  const { plan, actionsOn } = props
  const relink = <ActButton on={actionsOn} onPress={props.onLink} className={ds.button.primarySmall} icon="key" label="열쇠 다시 넣기" />
  if (plan.stopError === 'E-REVISIT-KEY') {
    const when = stoppedAt(plan.stopAt, plan.today)
    return (
      <Box tone="negative" title="리비짓이 열쇠를 받지 않았어요" chip="넣기 멈춤">
        <p>
          {when ? `${when}에 넣으려 했는데` : '넣으려 했는데'} 리비짓이 이 열쇠를 받지 않았어요. 리비짓 원장 계정에서 열쇠를 지웠거나 새로 만들었을 때 그래요.
        </p>
        <ol className={STEPS}>
          <li>리비짓 원장 계정의 Open API 화면에서 열쇠가 있는지 봐요. 없으면 새로 만들어요.</li>
          <li>비트 PC에서 [열쇠 다시 넣기] → 뜬 창에 새 Client ID · Client Secret을 넣고 [연결 시험] → [저장].</li>
        </ol>
        {plan.throughDay && <p>{throughText(plan.throughDay)}까지 온 분은 리비짓에 그대로 있어요. 열쇠를 고치면 멈춘 날부터 이어 넣어요.</p>}
        <div className={ACTS}>
          {relink}
          <ActButton on={actionsOn} onPress={props.onPing} className={ds.button.secondarySmall} label="연결 시험" />
          <span className={CODE}>번호 E-REVISIT-KEY</span>
        </div>
      </Box>
    )
  }
  if (plan.stopError === 'E-REVISIT-IP') {
    return (
      <Box tone="negative" title="리비짓이 이 의원 인터넷 주소(IP)를 막았어요" chip="넣기 멈춤">
        <p>리비짓 열쇠에는 들어올 수 있는 인터넷 주소(허용 IP)가 정해져 있어요. 인터넷 회사가 의원 주소를 바꾸면 이럴 수 있어요.</p>
        <ol className={STEPS}>
          <li>비트 PC 인터넷 창에서 네이버에 ‘내 IP’를 찾아 나온 숫자를 적어요.</li>
          <li>리비짓 원장 계정의 Open API 화면 › 허용 IP에 그 숫자를 더해요.</li>
          <li>여기서 [연결 시험]을 눌러요. 되면 멈춘 날부터 이어 넣어요.</li>
        </ol>
        <div className={ACTS}>
          <ActButton on={actionsOn} onPress={props.onPing} className={ds.button.primarySmall} label="연결 시험" />
          <span className={CODE}>번호 E-REVISIT-IP</span>
        </div>
      </Box>
    )
  }
  if (plan.stopError === 'E-REVISIT-HOSPITAL') {
    return (
      <Box tone="negative" title="리비짓이 이 열쇠로 넣는 것을 막았어요" chip="넣기 멈춤">
        <p>열쇠에서 읽은 리비짓 병원 번호가 이 의원 리비짓과 다를 때 그래요.</p>
        <ol className={STEPS}>
          <li>[열쇠 바꾸기] → 뜬 창에서 리비짓 병원 번호를 고치고 [연결 시험] → [저장].</li>
        </ol>
        <div className={ACTS}>
          {relink}
          <ActButton on={actionsOn} onPress={props.onPing} className={ds.button.secondarySmall} label="연결 시험" />
          <span className={CODE}>번호 E-REVISIT-HOSPITAL</span>
        </div>
      </Box>
    )
  }
  return null
}

/** 옛 판 상자(AC-9704.4): 업데이트 전에는 열쇠를 넣을 수 없다 */
export function OldBox({ pc }: { pc: OldPc }) {
  return (
    <Box tone="warning" title="비트 PC 도우미가 옛 판이에요" chip="도우미 업데이트 필요">
      <p>
        리비짓 넣기는 <b className="font-semibold text-ink">{`도우미 ${REVISIT_HELPER} · 확장 ${REVISIT_EXTENSION}`}</b>부터 돼요. 이 PC는 도우미{' '}
        {pc.helperVersion ?? '—'} · 확장 {pc.extensionVersion ?? '—'}이에요. 업데이트하기 전에는 열쇠를 넣을 수 없어요.
      </p>
      <ol className={STEPS}>
        <li>[자료실 열기]에서 새 도우미와 확장 zip을 받아요.</li>
        <li>설치 안내대로 설치하고 크롬을 다시 켜요.</li>
        <li>이 화면으로 돌아와 [열쇠 넣기]를 눌러요.</li>
      </ol>
      <div className={ACTS}>
        <Link href="/library" className={ds.button.primarySmall}>
          <Icon name="box" />
          자료실 열기
        </Link>
        <ActButton on={false} onPress={() => undefined} className={ds.button.secondarySmall} icon="key" label="열쇠 넣기" />
        <span className={CODE}>번호 {pc.helper ? 'E-HELPER-OLD' : 'E-EXT-OLD'}</span>
      </div>
    </Box>
  )
}
