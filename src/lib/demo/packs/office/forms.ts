import { addDays, addMonths, monthOf, weekdayOf } from '@/lib/analytics/dates'
import { BLANK_GUIDE } from '@/lib/forms/guide'
import { themeOf } from '@/lib/forms/themes'
import type { GuideContent } from '@/types/formGuide'
import type { NoticeCard, ThemePick } from '@/types/forms'
import { DEMO_HOSPITAL } from '../../mode'
import type { DemoPack, DemoWorld } from '../../types'
import { at, filesOf, idOf, paper } from './common'
import { BACKGROUND_JPEG, BACKGROUND_THUMB_JPEG, jpegBytes } from './pictures'

// 서식: 저장해 둔 휴진 안내 · 환자 안내문 · AI로 만들어 둔 배경 하나

const BACKGROUND = idOf('form-background:snow')
const BACKGROUND_PATH = `${DEMO_HOSPITAL.id}/${BACKGROUND}.jpg`

type Closure = { theme: ThemePick | null; ago: number; year: number; month: number; cards: NoticeCard[] }

const card = (start: string, name: string, status = '휴진', end: string | null = null): NoticeCard => ({ start, end, name, status })

/** 그 달(1일)부터 앞으로 처음 만나는, 세계가 쉬는 평일 하루(없으면 null). 안내문이 예약표 · 접수와 같은 날 쉰다 */
function closedIn(w: DemoWorld, month: string): string[] {
  const days: string[] = []
  for (let day = `${month}-01`; monthOf(day) === month; day = addDays(day, 1)) if (weekdayOf(day) !== 7 && !w.isOpen(day)) days.push(day)
  return days
}

/** 이 달 · 다음 달의 진짜 쉬는 날로 만든 안내문과, 지나간 안내문 하나 */
function closures(w: DemoWorld): Closure[] {
  const here = monthOf(w.today)
  const list: Closure[] = []
  for (const [i, month] of [here, addMonths(here, 1), addMonths(here, -2)].entries()) {
    const [year, m] = month.split('-').map(Number) as [number, number]
    const closed = closedIn(w, month).slice(0, 3)
    const cards = closed.map((day) => card(day, nameOf(day)))
    // 쉬는 날이 없는 달은 토요일 하나를 '오전진료' 안내로
    if (cards.length === 0) cards.push(card(firstSaturday(month), '토요일', '오전진료'))
    list.push({ theme: i === 1 ? `bg-${BACKGROUND}` : null, ago: [2, 1, 58][i]!, year, month: m, cards })
  }
  return list
}
const firstSaturday = (month: string): string => {
  let day = `${month}-01`
  while (weekdayOf(day) !== 6) day = addDays(day, 1)
  return day
}
const FIXED: Readonly<Record<string, string>> = {
  '01-01': '신정',
  '03-01': '삼일절',
  '05-05': '어린이날',
  '06-06': '현충일',
  '08-15': '광복절',
  '10-03': '개천절',
  '10-09': '한글날',
  '12-25': '성탄절',
}
export const nameOf = (day: string): string => FIXED[day.slice(5)] ?? '병원 휴무'

const line = (text: string, em = '') => ({ text, em })
export const GUIDES: readonly { key: string; ago: number; content: GuideContent }[] = [
  {
    key: 'papers',
    ago: 4,
    content: {
      ...BLANK_GUIDE,
      tag: '서류 안내',
      subtitle: '보험 서류가 필요하면',
      big1: '수납할 때',
      big2: '말해 주세요',
      boxTop: '서류 이름을',
      boxBottom: '알려 주세요',
      picture: 'document',
      bandTitle: '이렇게 해 드려요',
      mark: 'check',
      lines: [line('진단서는 원장님이 쓰세요', '진단서'), line('영수증과 내역서는 바로 드려요', '바로'), line('영상 CD는 10분쯤 걸려요', '10분')],
      note: '신분증을 꼭 보여 주세요',
    },
  },
  {
    key: 'manual',
    ago: 11,
    content: {
      ...BLANK_GUIDE,
      tag: '치료 안내',
      subtitle: '도수치료 받으시는 날',
      big1: '예약 시간',
      big2: '10분 전',
      boxTop: '치료실은',
      boxBottom: '2층이에요',
      picture: 'clock',
      bandTitle: '미리 준비해 주세요',
      mark: 'number',
      lines: [line('접수에서 이름 말하기'), line('편한 옷으로 갈아입기', '편한 옷'), line('못 오면 하루 전에 전화', '하루 전')],
      note: '',
    },
  },
  {
    key: 'injection',
    ago: 26,
    content: {
      ...BLANK_GUIDE,
      tag: '주사 안내',
      subtitle: '주사 맞은 날에는',
      big1: '물에 담그지',
      big2: '마세요',
      boxTop: '가벼운 샤워는',
      boxBottom: '괜찮아요',
      picture: 'syringe',
      bandTitle: '오늘 하루 지켜 주세요',
      mark: 'check',
      lines: [line('목욕탕 · 수영은 내일부터', '내일부터'), line('술은 드시지 마세요', '술'), line('부으면 얼음찜질을 해 주세요', '얼음찜질')],
      note: '열이 나면 바로 전화해 주세요',
    },
  },
]

const background = paper(BACKGROUND_PATH, '눈 내린 마을.jpg', 'image/jpeg', () => jpegBytes(BACKGROUND_JPEG))

export const formsPack: DemoPack = {
  tables: (w) => ({
    form_notices: closures(w).map((one, i) => {
      const when = at(addDays(w.today, -one.ago), '11:20')
      return {
        id: idOf(`form-notice:${i}`),
        kind: 'closure',
        year: one.year,
        month: one.month,
        cards: one.cards,
        theme: one.theme,
        accent: null,
        title_scale: null,
        body_scale: null,
        logo_scale: null,
        title_color: null,
        body_color: null,
        logo_color: null,
        created_at: when,
        updated_at: when,
      }
    }),
    form_guides: GUIDES.map(({ key, ago, content }) => {
      const when = at(addDays(w.today, -ago), '16:10')
      return { id: idOf(`form-guide:${key}`), content, created_at: when, updated_at: when }
    }),
    form_backgrounds: [
      { id: BACKGROUND, words: '눈 내린 마을', accent: themeOf('m01').accent, thumb: BACKGROUND_THUMB_JPEG, path: BACKGROUND_PATH, created_at: at(addDays(w.today, -1), '11:05') },
    ],
  }),
  rules: {
    form_notices: {
      defaults: () => ({ kind: 'closure', theme: null, accent: null, title_scale: null, body_scale: null, logo_scale: null, title_color: null, body_color: null, logo_color: null }),
      touch: ['updated_at'],
    },
    form_guides: { touch: ['updated_at'] },
    // path는 DB가 채우는 칸이다(generated)
    form_backgrounds: { before: (row) => ({ ...row, path: `${DEMO_HOSPITAL.id}/${String(row.id)}.jpg` }) },
  },
  files: () => filesOf('form-backgrounds', [background]),
}
