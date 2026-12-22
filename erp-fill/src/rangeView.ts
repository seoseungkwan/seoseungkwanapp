// ERP 안내 몸통(spec erp-tab design.md 6-3 · 6-4). 글은 승인된 시안 docs/mockups/erp-tab/(fill-erp confirm · run · end)과 6-4절 표 그대로이고,
// 시안에 없는 안내(살펴보는 중 · 멈춤)는 feat-erp-pick 갈래 rangeView.ts의 글에 이름만 바꾼 것이다
// - 글은 모두 textContent로만 넣는다(쪽지의 병원 이름 · 칸 이름도 꼬리표로 읽지 않는다). 숫자·날짜·칸 이름만 보이고 환자 정보는 없다
// - 모양(class)은 dock.ts 스타일 하나에 있다
import type { Block, FailWhy, KeptCell, RangeAction, RangeView, RunSummary, ScanSummary } from './rangeTypes'

/** 날짜 목록에 보이는 가장 많은 날 수 */
export const LIST_MAX = 10
/** 멈춤 안내에 보이는 못 찾은 칸 이름 수 */
export const PLACES_MAX = 5
/** 결과 줄에 보이는 넣지 못한 칸 줄 수 */
export const KEPT_MAX = 5

const TITLE = '웹앱 숫자 채우기'

function count(n: number): string {
  return n.toLocaleString('ko-KR')
}

/** ERP 자동 마감이 넣은 쪽지일 때 병원 줄 대신 보이는 글(spec erp-auto AC-17013.7) */
export const AUTO_TEXT = 'ERP 자동 마감이 채우는 중이에요. 끝날 때까지 이 창은 그대로 두세요.'

export const RANGE_TEXT = {
  /** 머리 작은 글(.pt) */
  head: {
    login: TITLE,
    elsewhere: TITLE,
    scanning: `${TITLE} · 살펴보는 중`,
    confirm: `${TITLE} · 확인`,
    running: `${TITLE} · 저장 중`,
    stopped: `${TITLE} · 멈춤`,
    blocked: `${TITLE} · 멈춤`,
    end: `${TITLE} · 끝`,
  } satisfies Record<RangeView['kind'], string>,
  close: '닫기',
  resume: '이어서 하기',
  login: {
    lead: '로그인하면 이어 가요.',
    hospital: (name: string) => `${name} 숫자예요. ERP도 같은 병원으로 로그인해 주세요.`,
  },
  elsewhere: { lead: '마감일지 화면을 열면 이어 가요.', open: '마감일지 열기' },
  scanning: {
    lead: '기간 안 날을 살펴보는 중이에요.',
    count: (total: number, done: number) => `${count(total)}일 중 ${count(done)}일`,
    help: '아직 아무 칸도 바꾸지 않아요.',
    cancel: '그만두기',
  },
  confirm: {
    lead: (period: string, s: number) => `${period} 중 ${count(s)}일을 웹앱 숫자로 덮어쓰고 저장해요.`,
    /** 하루뿐 */
    leadOne: (period: string) => `${period}을 웹앱 숫자로 덮어쓰고 저장해요.`,
    /** 채울 날이 없음 */
    none: (period: string) => `${period}에는 채울 날이 없어요.`,
    hospital: (name: string) => `${name} 숫자예요. 이 ERP 화면이 같은 병원인지 확인해 주세요.`,
    fresh: (n: number) => `새로 채울 날 ${count(n)}일`,
    written: (m: number, a: number, b: number, list: string) =>
      `이미 적어 둔 날 ${count(m)}일 — 작성중 ${count(a)}일 · 확정 ${count(b)}일 (${list})`,
    unloaded: (u: number, list: string) => `확인하지 못한 날 ${count(u)}일 — 채울 때 다시 불러와요 (${list})`,
    zero: (z: number, list: string) => `진료 0건이라 건너뛸 날 ${count(z)}일 (${list})`,
    empty: (z: number, list: string) => `넣을 숫자가 없어 건너뛸 날 ${count(z)}일 (${list})`,
    overwrite: (m: number) => `이미 적어 둔 ${count(m)}일도 웹앱 숫자로 바뀌어요.`,
    /** 확정한 날이 있으면 overwrite 뒤에 붙는다 */
    confirmedToo: ' 확정한 날도 바뀌어요.',
    saves: "날마다 ERP의 '전체 저장'과 '일일 상세 저장'을 도우미가 눌러요. 상태(작성중 · 확정)는 그대로 둬요.",
    stay: '도는 동안 이 창을 닫거나 다른 화면으로 옮기지 마세요.',
    start: '덮어쓰고 저장 시작',
  },
  running: {
    lead: (s: number, k: number) => `${count(s)}일 중 ${count(k)}일 저장했어요.`,
    now: (day: string) => `지금: ${day} 채우는 중`,
    help: '[멈추기]를 누르면 지금 날까지 저장하고 멈춰요. 멈춘 뒤 다시 시작하면 남은 날부터 이어 가요.',
    stop: '멈추기',
    stopping: '멈추는 중…',
  },
  stopped: {
    lead: (k: number) => `멈췄어요. ${count(k)}일 저장했어요.`,
    rest: (r: number, list: string) => `남은 날 ${count(r)}일 (${list})`,
  },
  blocked: {
    done: (k: number, r: number) => `${count(k)}일 저장했어요. 남은 ${count(r)}일은 하지 않았어요.`,
    dialog: { what: 'ERP 화면에 안내 창이 떠서 멈췄어요.', how: '그 안내 창을 보고 닫은 뒤 [이어서 하기]를 눌러 주세요.' },
    noSaveBar: {
      what: '업무일지 2 저장 줄이 없어 멈췄어요.',
      how: 'ERP에 진료실이 하나 이상 있어야 업무일지 2를 저장할 수 있어요. 확인한 뒤 [이어서 하기]를 눌러 주세요.',
    },
    dateChanged: {
      what: '채우는 동안 ERP 마감 일자가 바뀌어 멈췄어요.',
      how: '그날은 저장하지 않았어요. 도는 동안에는 마감 일자를 바꾸지 말고 [이어서 하기]를 눌러 주세요.',
      /** 그날 업무일지 1을 저장한 뒤 바뀌었다 */
      howW1: '그날은 업무일지 1만 저장했어요. 도는 동안에는 마감 일자를 바꾸지 말고 [이어서 하기]를 눌러 주세요.',
    },
    readOnly: { what: '이 화면은 읽기 전용이라 저장할 수 없어요(본사 열람 등).', how: '저장할 수 있는 계정으로 로그인해 주세요.' },
    todayOnly: {
      what: '이 계정은 오늘 마감일지만 열 수 있어 채울 수 없어요.',
      how: '날짜를 고를 수 있는 계정으로 로그인해 주세요. 아무 칸도 바꾸지 않았어요.',
    },
    cellsMissing: {
      what: (n: number) => `ERP 화면에서 찾지 못한 칸이 ${count(n)}개 있어 멈췄어요.`,
      how: (names: string) => `ERP 화면이 바뀌었을 수 있어요. 그날은 아무 칸도 바꾸지 않았어요. 못 찾은 칸: ${names}`,
      more: (n: number) => ` 외 ${count(n)}개`,
    },
    noSaveButton: {
      what: 'ERP 저장 단추를 찾지 못해 멈췄어요.',
      how: "'전체 저장'과 '일일 상세 저장'이 하나씩 있어야 해요. ERP 화면이 바뀌었을 수 있어요. 그날은 아무 칸도 바꾸지 않았어요.",
    },
    unexpected: {
      what: '채우다가 뜻밖의 문제가 생겨 멈췄어요.',
      how: "이 창을 새로 고치면(F5) 처음부터 다시 살펴봐요. 저장한 날은 '이미 적어 둔 날'로 보여요.",
    },
  },
  end: {
    lead: (n: number) => `${count(n)}일을 웹앱 숫자로 저장했어요.`,
    none: '저장한 날이 없어요.',
    untouched: '직접 넣는 칸(담당자 · 지출 · 특이사항 등)은 건드리지 않았어요.',
  },
  /** 결과 줄(stopped·blocked·end 같이 씀, 0인 줄 없음) */
  result: {
    zero: (z: number, list: string) => `건너뛴 날 ${count(z)}일 — 진료 0건 (${list})`,
    empty: (z: number, list: string) => `건너뛴 날 ${count(z)}일 — 넣을 숫자 없음 (${list})`,
    draft: (d: number, list: string) => `건너뛴 날 ${count(d)}일 — 저장하지 않은 입력이 남은 날 (${list})`,
    draftHow: '이 창에서 그날을 열어 [되살린 입력 버리기]를 누른 뒤, 웹앱에서 그날만 골라 다시 채워 주세요.',
    failed: (f: number) => `저장 못 한 날 ${count(f)}일`,
    again: '웹앱에서 그날만 골라 다시 채워 주세요.',
    againDraft: '다시 채울 때 그날에 되살린 입력이 보이면 먼저 [되살린 입력 버리기]를 눌러 주세요.',
    why: {
      load: 'ERP가 그날을 불러오지 못했어요.',
      w1Error: 'ERP가 업무일지 1 저장 오류를 알렸어요.',
      w1Timeout: 'ERP가 업무일지 1을 저장했다는 답을 주지 않았어요.',
      w1Missing: 'ERP 업무일지 1 저장 단추를 누르지 못했어요.',
      w2Error: 'ERP가 업무일지 2 저장 오류를 알렸어요(업무일지 1은 저장됨).',
      w2Timeout: 'ERP가 업무일지 2를 저장했다는 답을 주지 않았어요(업무일지 1은 저장됨).',
      w2Missing: 'ERP 업무일지 2 저장 단추를 누르지 못했어요(업무일지 1은 저장됨).',
    } satisfies Record<FailWhy, string>,
    kept: (place: string, why: string, list: string) => `넣지 못한 칸 — ${place}: ${why} (${list})`,
    keptWhy: {
      therapist: '치료사별로 적는 줄이라 그대로 뒀어요',
      dept: '진료과별로 적는 줄이라 그대로 뒀어요',
      locked: '잠긴 칸이라 그대로 뒀어요',
      notFound: '화면에서 찾지 못했어요',
    } satisfies Record<KeptCell['why'], string>,
    keptMore: (n: number) => `넣지 못한 칸이 ${count(n)}가지 더 있어요.`,
    keptHow: '이 칸은 ERP에서 직접 확인해 주세요.',
  },
  /** dayList: 확정한 날 뒤에 붙는다 */
  confirmed: ' 확정',
  /** dayList: 10개를 넘을 때 끝에 붙는다 */
  more: (k: number) => ` 외 ${count(k)}일`,
}

/** 'YYYY-MM-DD' → 숫자 셋 */
function ymd(date: string): { y: number; m: number; d: number } {
  const [y, m, d] = date.split('-').map(Number)
  return { y, m, d }
}

/** '{M}월 {D}일' ('지금:' 줄) */
export function dayLabel(date: string): string {
  const { m, d } = ymd(date)
  return `${m}월 ${d}일`
}

/** 'M/D' */
function shortDay(date: string): string {
  const { m, d } = ymd(date)
  return `${m}/${d}`
}

/**
 * 날 글: 같은 날 · 같은 달 · 같은 해 · 다른 해. 앞 셋은 그 해가 today('YYYY-MM-DD')의 해가 아니면
 * 앞에 '{Y}년 '을 붙인다(연도를 잘못 친 것이 보이게). today가 없으면 붙이지 않는다
 */
export function periodLabel(from: string, to: string, today?: string): string {
  const a = ymd(from)
  const b = ymd(to)
  if (a.y !== b.y) return `${a.y}년 ${a.m}월 ${a.d}일~${b.y}년 ${b.m}월 ${b.d}일`
  const year = today !== undefined && ymd(today).y !== a.y ? `${a.y}년 ` : ''
  if (from === to) return `${year}${a.m}월 ${a.d}일`
  if (a.m === b.m) return `${year}${a.m}월 ${a.d}일~${b.d}일`
  return `${year}${a.m}월 ${a.d}일~${b.m}월 ${b.d}일`
}

/**
 * 이 PC 오늘(브라우저 지역 날짜 'YYYY-MM-DD'). 확인 안내가 올해를 알 때 쓴다.
 * 시험은 가짜 시계(vi.setSystemTime)로 정한다
 */
export function localToday(now: Date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/** 'M/D'를 ' · '로 옛날부터 잇고, 확정한 날은 뒤에 ' 확정', 10개를 넘으면 앞 10개 + ' 외 {k}일' */
export function dayList(days: readonly string[], confirmed: readonly string[] = []): string {
  const sorted = [...days].sort()
  const marked = new Set(confirmed)
  const shown = sorted
    .slice(0, LIST_MAX)
    .map((day) => shortDay(day) + (marked.has(day) ? RANGE_TEXT.confirmed : ''))
    .join(' · ')
  return sorted.length > LIST_MAX ? shown + RANGE_TEXT.more(sorted.length - LIST_MAX) : shown
}

/** 못 찾은 칸 이름: 같은 이름은 한 번만, 5개까지 쓰고 넘으면 ' 외 n개' */
function placeList(places: readonly string[]): string {
  const names = [...new Set(places)]
  const shown = names.slice(0, PLACES_MAX).join(' · ')
  return names.length > PLACES_MAX ? shown + RANGE_TEXT.blocked.cellsMissing.more(names.length - PLACES_MAX) : shown
}

/** 넣지 못한 칸: 칸 이름 · 까닭마다 한 줄(날짜는 한 번씩), 5줄까지 쓰고 넘으면 몇 가지 더 있는지 */
function keptLines(kept: RunSummary['kept']): string[] {
  const { result } = RANGE_TEXT
  const groups = new Map<string, KeptCell & { dates: Set<string> }>()
  for (const { date, place, why } of kept) {
    const key = `${why} ${place}`
    const group = groups.get(key) ?? { place, why, dates: new Set<string>() }
    group.dates.add(date)
    groups.set(key, group)
  }
  const lines = [...groups.values()].map((g) => result.kept(g.place, result.keptWhy[g.why], dayList([...g.dates])))
  return lines.length > KEPT_MAX ? [...lines.slice(0, KEPT_MAX), result.keptMore(lines.length - KEPT_MAX)] : lines
}

function blockText(block: Block): { what: string; how: string } {
  if (block.kind === 'dateChanged' && block.w1Saved) return { what: RANGE_TEXT.blocked.dateChanged.what, how: RANGE_TEXT.blocked.dateChanged.howW1 }
  if (block.kind !== 'cellsMissing') return RANGE_TEXT.blocked[block.kind]
  const { what, how } = RANGE_TEXT.blocked.cellsMissing
  return { what: what(block.places.length), how: how(placeList(block.places)) }
}

/** [이어서 하기]는 고친 뒤 그 자리에서 다시 할 수 있는 까닭만(안내 창 · 저장 줄 · 마감 일자 바뀜) */
const RESUMABLE: ReadonlySet<Block['kind']> = new Set(['dialog', 'noSaveBar', 'dateChanged'])

type Child = Node | string | null | undefined | false

/** 안내 몸통. 돌려준 요소의 자식(굵은 줄 … 단추 줄)을 dock.ts가 안내 틀(.pb)에 옮겨 넣는다. 단추는 act로 알린다 */
export function renderRange(doc: Document, view: RangeView, act: (action: RangeAction) => void): HTMLElement {
  const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Child[]) => {
    const node = doc.createElement(tag)
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value)
    for (const child of children) if (child) node.append(child)
    return node
  }
  const lead = (text: string) => h('p', { class: 'lead' }, text)
  const plain = (text: string) => h('p', {}, text)
  const small = (text: string) => h('p', { class: 'small' }, text)
  const button = (label: string, primary: boolean, onClick: () => void) => {
    const one = h('button', { type: 'button', class: primary ? 'btn btn-1' : 'btn btn-2' }, label)
    one.addEventListener('click', () => {
      if (!one.disabled) onClick()
    })
    return one
  }
  const closeButton = () => button(RANGE_TEXT.close, false, () => act({ kind: 'close' }))
  const resumeButton = () => button(RANGE_TEXT.resume, true, () => act({ kind: 'resume' }))
  const acts = (...buttons: Child[]) => h('div', { class: 'acts' }, ...buttons)
  /** 묶음 한 줄: 첫 '{N}일'만 굵게 */
  const line = (text: string) => {
    const found = /[\d,]+일/.exec(text)
    if (!found) return plain(text)
    return h('p', {}, text.slice(0, found.index), h('b', {}, found[0]), text.slice(found.index + found[0].length))
  }
  const progress = (done: number, total: number) => {
    const fill = h('i')
    fill.style.width = `${total > 0 ? Math.round((done / total) * 1000) / 10 : 0}%`
    return h(
      'div',
      { class: 'prog', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(done) },
      fill,
    )
  }

  /**
   * 결과 줄: 진료 0건 · 넣을 숫자 없음 · 저장하지 않은 입력이 남은 날(할 일) · 저장 못 한 날 · 넣지 못한 칸(할 일). 줄이 없으면 null.
   * 저장 못 한 날이 하루면 시안처럼 한 줄, 여러 날이면 날마다 까닭 한 줄과 끝에 할 일 한 번
   */
  const results = (run: RunSummary) => {
    const skipped = (why: RunSummary['skipped'][number]['why']) => run.skipped.filter((s) => s.why === why).map((s) => s.date)
    const [zero, empty, draft] = [skipped('zero'), skipped('empty'), skipped('draft')]
    const { result } = RANGE_TEXT
    const failed = [...run.failed].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    const reason = (f: RunSummary['failed'][number]) => `${shortDay(f.date)}: ${result.why[f.why]}`
    const again = `${result.again} ${result.againDraft}`
    const rows: Child[] = [
      zero.length > 0 && line(result.zero(zero.length, dayList(zero))),
      empty.length > 0 && line(result.empty(empty.length, dayList(empty))),
      ...(draft.length > 0 ? [line(result.draft(draft.length, dayList(draft))), small(result.draftHow)] : []),
    ]
    if (failed.length === 1) {
      rows.push(h('p', {}, h('span', { class: 'bad' }, result.failed(1)), ` — ${reason(failed[0])} ${again}`))
    } else if (failed.length > 1) {
      rows.push(
        h('p', { class: 'bad' }, result.failed(failed.length)),
        h('ul', { class: 'fails' }, ...failed.map((f) => h('li', {}, reason(f)))),
        small(again),
      )
    }
    if (run.kept.length > 0) rows.push(...keptLines(run.kept).map(plain), small(result.keptHow))
    return rows.some(Boolean) ? h('div', { class: 'check' }, ...rows) : null
  }

  function confirm(hospital: string, scan: ScanSummary): Child[] {
    const t = RANGE_TEXT.confirm
    const period = periodLabel(scan.from, scan.to, localToday())
    const s = scan.fill.length
    const skips: Child[] = [
      scan.zero.length > 0 && line(t.zero(scan.zero.length, dayList(scan.zero))),
      scan.empty.length > 0 && line(t.empty(scan.empty.length, dayList(scan.empty))),
    ]
    if (s === 0) return [lead(t.none(period)), skips.some(Boolean) && h('div', { class: 'check' }, ...skips), acts(closeButton())]

    const written = scan.written.map((w) => w.date)
    const confirmed = scan.written.filter((w) => w.status === 'confirmed').map((w) => w.date)
    const drafts = scan.written.filter((w) => w.status === 'draft').length
    const m = written.length
    return [
      lead(s === 1 && scan.from === scan.to ? t.leadOne(period) : t.lead(period, s)),
      small(t.hospital(hospital)),
      h(
        'div',
        { class: 'check' },
        scan.fresh.length > 0 && line(t.fresh(scan.fresh.length)),
        m > 0 && line(t.written(m, drafts, confirmed.length, dayList(written, confirmed))),
        scan.unloaded.length > 0 && line(t.unloaded(scan.unloaded.length, dayList(scan.unloaded))),
        ...skips,
      ),
      h(
        'ul',
        { class: 'warns' },
        m > 0 && h('li', {}, t.overwrite(m) + (confirmed.length > 0 ? t.confirmedToo : '')),
        h('li', {}, t.saves),
      ),
      small(t.stay),
      acts(closeButton(), button(t.start, true, () => act({ kind: 'start' }))),
    ]
  }

  function running(v: Extract<RangeView, { kind: 'running' }>): Child[] {
    const t = RANGE_TEXT.running
    const stop = button(t.stop, false, () => {
      stopping()
      act({ kind: 'stop' })
    })
    const stopping = () => {
      stop.disabled = true
      stop.textContent = t.stopping
    }
    if (v.stopping) stopping()
    return [
      lead(t.lead(v.total, v.saved)),
      v.auto && small(AUTO_TEXT),
      progress(v.saved, v.total),
      small(t.now(dayLabel(v.current))),
      small(t.help),
      acts(stop),
    ]
  }

  function parts(v: RangeView): Child[] {
    switch (v.kind) {
      case 'login':
        return [lead(RANGE_TEXT.login.lead), small(RANGE_TEXT.login.hospital(v.hospital))]
      case 'elsewhere':
        return [lead(RANGE_TEXT.elsewhere.lead), acts(button(RANGE_TEXT.elsewhere.open, true, () => act({ kind: 'open' })))]
      case 'scanning':
        return [
          lead(RANGE_TEXT.scanning.lead),
          v.auto && small(AUTO_TEXT),
          progress(v.done, v.total),
          small(RANGE_TEXT.scanning.count(v.total, v.done)),
          small(RANGE_TEXT.scanning.help),
          acts(button(RANGE_TEXT.scanning.cancel, false, () => act({ kind: 'close' }))),
        ]
      case 'confirm':
        return confirm(v.hospital, v.scan)
      case 'running':
        return running(v)
      case 'stopped':
        return [
          lead(RANGE_TEXT.stopped.lead(v.run.saved.length)),
          plain(RANGE_TEXT.stopped.rest(v.run.remaining.length, dayList(v.run.remaining))),
          results(v.run),
          acts(closeButton(), resumeButton()),
        ]
      case 'blocked': {
        const { what, how } = blockText(v.block)
        return [
          lead(what),
          small(how),
          plain(RANGE_TEXT.blocked.done(v.run.saved.length, v.run.remaining.length)),
          results(v.run),
          acts(closeButton(), RESUMABLE.has(v.block.kind) && resumeButton()),
        ]
      }
      case 'end': {
        const n = v.run.saved.length
        const days = `${count(n)}일`
        return [
          n > 0 ? h('p', { class: 'lead' }, h('span', { class: 'ok' }, days), RANGE_TEXT.end.lead(n).slice(days.length)) : lead(RANGE_TEXT.end.none),
          results(v.run),
          small(RANGE_TEXT.end.untouched),
          acts(closeButton()),
        ]
      }
    }
  }

  return h('div', { class: 'pb' }, ...parts(view))
}
