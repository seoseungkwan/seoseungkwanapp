import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { bgAnswerOf } from '@/components/forms/backgroundState'
import { tidyAnswerOf } from '@/components/forms/formsState'
import { drawingAnswerOf, guideAnswerOf } from '@/components/forms/guideState'
import { columnsAnswerOf } from '@/components/inventory/columnsClient'
import { invoiceAnswerOf } from '@/components/inventory/invoiceClient'
import { statusOf } from '@/components/staff/leave/leaveView'
import { guideProblems } from '@/lib/forms/guide'
import { LATEST_HELPER, REVISIT_EXTENSION } from '@/lib/bridge/versions'
import { latestOfKind } from '@/lib/library/files'
import { listAnnouncements, markAnnouncementRead, unreadAnnouncementIds } from '@/lib/storage/announce'
import { loadClinicProfile, saveClinicProfile } from '@/lib/storage/clinicProfile'
import { addCompany, addPerson, deleteCompany, listWarrantySoon, loadContacts } from '@/lib/storage/contacts'
import { addDeskMember, listDeskMembers, removeDeskMember } from '@/lib/storage/desk'
import { listBackgrounds, readBackgroundImage } from '@/lib/storage/formBackgrounds'
import { listGuides } from '@/lib/storage/formGuides'
import { deleteNotice, insertNotice, listNotices as listForms } from '@/lib/storage/formNotices'
import { listLibraryFiles } from '@/lib/storage/library'
import { ask, isOn, leaveQuestion, listSections, readMine, topTitles } from '@/lib/storage/mediai'
import { addKeyword, askLeft, listNotices, openNotice, readKeywords, readWeek, ruleAlerts, saveMemo, sourceStates, unreadCount } from '@/lib/storage/notices'
import { createStaffFileStore } from '@/lib/storage/staffFiles'
import { createStaffStore } from '@/lib/storage/staff'
import { openTestDemo, TEST_TODAY, type TestDemo } from '../../helper/kit.test.data'
import type { DemoWorld } from '../../types'
import { makeWorld, worldMonths } from '../../world'
import { pack } from './index'

// 사무 묶음(직원 · 주소록 · 자료실 · 공지 · 고시 · 서식 · MediAi · 설정)을 화면이 쓰는 진짜 저장 함수로 읽고 적어 본다.
// 재고는 inventory.test.ts, 화면은 screens.test.tsx

const held = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => held.client }))

let world: DemoWorld
let demo: TestDemo
let client: SupabaseClient
beforeAll(() => {
  world = makeWorld(TEST_TODAY)
  demo = openTestDemo({ world, packs: [pack] })
  client = demo.client
  held.client = client
})

const post = async (path: string, body: unknown) => {
  const answer = (await demo.answer(path, { method: 'POST', body: JSON.stringify(body) }))!
  return { status: answer.status, body: (await answer.json()) as unknown }
}
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const asked = async (text: string) => {
  const { id } = await ask(text)
  for (let i = 0; i < 40; i++) {
    const mine = await readMine(id)
    if (mine?.state === 'done') return { id, verdict: mine.verdict! }
    await wait(150)
  }
  throw new Error('답이 오지 않았다')
}

describe('AC-14004.1 직원', () => {
  it('AC-14004.1: 직원 명부 · 근무 · 휴가 · 급여가 세계의 직원들로 채워져 있다', async () => {
    const store = createStaffStore(client)
    const members = await store.listMembers()
    const names = world.staff.filter((s) => s.job !== '원장').map((s) => s.name)
    expect(members.filter((m) => m.leftOn === null).map((m) => m.name).sort()).toEqual([...names].sort())
    expect(members.every((m) => m.accountNo === null && m.phone!.startsWith('0100000'))).toBe(true)
    expect((await store.listPlans()).length).toBeGreaterThanOrEqual(names.length)
    expect((await store.listLeaves({ from: '2026-01-01', to: '2026-12-31' })).length).toBeGreaterThan(60)
    expect((await store.listLeaves({ from: TEST_TODAY, to: '2027-01-31' })).length).toBeGreaterThan(0)
    // 남은 연차가 모자란 직원이 없고 이번 주 근무표에도 쉬는 사람이 보인다
    const [leaves, settings] = [await store.listLeaves({ from: '2021-01-01', to: '2027-12-31' }), await store.loadSettings()]
    for (const member of members.filter((m) => m.leftOn === null)) {
      expect(statusOf(member, leaves.filter((leave) => leave.staffId === member.id), settings, TEST_TODAY).left, member.name).toBeGreaterThanOrEqual(0)
    }
    expect(leaves.some((leave) => leave.day >= TEST_TODAY && leave.day <= '2026-12-19')).toBe(true)
    const lines = await store.listPayLines('2025-12', '2026-11')
    expect(new Set(lines.map((line) => line.month)).size).toBe(12)
    // 수입지출 탭이 자료가 있는 달 모두의 급여를 읽는다. 원장님 급여는 그 탭의 장부에 있어 여기에는 없다
    const all = worldMonths(world).slice(0, -1)
    const paid = await store.listPayLines(all[0], all.at(-1)!)
    for (const month of all) expect(paid.filter((line) => line.month === month).length, month).toBeGreaterThan(5)
    expect((await store.listPayMonths(all[0], all.at(-1)!)).filter((m) => m.employerCost! > 0)).toHaveLength(all.length)
    const therapist = (await store.listMembers()).find((m) => m.calendarStaffId === 's8')!
    const cases = paid.filter((line) => line.staffId === therapist.id).map((line) => line.incentives.find((i) => i.name === '도수치료')!.count!)
    expect(Math.min(...cases)).toBeGreaterThan(20)
    expect(lines.filter((line) => line.month === '2026-11')).toHaveLength(names.length)
    expect(lines.some((line) => line.incentives.some((i) => (i.count ?? 0) > 50))).toBe(true)
    expect((await store.listPayMonths('2025-12', '2026-11')).every((m) => m.employerCost! > 0)).toBe(true)
  })

  it('AC-14004.1: 직원을 더하고 같은 사람을 또 넣으면 막힌다. 휴가는 예약표 휴무 줄을 함께 만들고 지운다', async () => {
    const store = createStaffStore(client)
    const { id: _id, registeredOn: _on, ...base } = (await store.listMembers()).find((m) => m.calendarStaffId === 's8')!
    const added = await store.saveMember({ ...base, name: '모○아', hiredOn: '2026-12-01', calendarStaffId: null })
    expect(added.registeredOn).toBe(TEST_TODAY)
    await expect(store.saveMember({ ...base, name: '모○아', hiredOn: '2026-12-01', calendarStaffId: null })).rejects.toMatchObject({ code: 'E-STAFF-SAVE-FAILED' })
    const therapist = (await store.listMembers()).find((m) => m.calendarStaffId === 's8')!
    const [leave] = await store.addLeaveGroup([{ staffId: therapist.id, day: '2026-12-30', kind: 'half', part: 'pm', paid: true, memo: null }])
    expect(demo.db.rows('calendar_allday')).toMatchObject([{ day: '2026-12-30', type: 'off', staff_id: 's8', staff_name: therapist.name, part: 'pm' }])
    await store.deleteLeaveGroup(leave.groupId)
    expect(demo.db.rows('calendar_allday')).toEqual([])
    // 시행자가 아닌 직원은 하루 종일 휴가만 'm-' 줄로 뜨고, 손으로 넣어 둔 휴무가 있으면 그대로 둔다
    const days = { staffId: added.id, kind: 'annual' as const, part: null, paid: true, memo: null }
    demo.db.insert('calendar_allday', [{ day: '2026-12-29', type: 'off', staff_id: 's8', staff_name: therapist.name, part: null }])
    const others = await store.addLeaveGroup([{ ...days, day: '2026-12-28' }, { ...days, day: '2026-12-29', kind: 'half', part: 'am' }])
    const [own] = await store.addLeaveGroup([{ ...days, staffId: therapist.id, day: '2026-12-29' }])
    const off = demo.db.rows('calendar_allday').filter((row) => row.type === 'off')
    expect(off.map((row) => `${row.day} ${row.staff_name}`).sort()).toEqual(['2026-12-28 모○아', `2026-12-29 ${therapist.name}`])
    expect(off.find((row) => row.day === '2026-12-28')!.staff_id).toBe(`m-${added.id.replaceAll('-', '')}`)
    await store.deleteLeaveGroup(others[0].groupId)
    await store.deleteLeaveGroup(own.groupId)
    expect(demo.db.rows('calendar_allday')).toHaveLength(1)
  })

  it('AC-14004.1: 급여 줄을 고치면 남고, 서류 파일을 올리고 받고 지운다', async () => {
    const store = createStaffStore(client)
    const line = (await store.listPayLines('2026-11', '2026-11'))[0]
    await store.savePayLine({ ...line, adjust: 50_000, adjustReason: 'other', adjustMemo: '시험' })
    expect((await store.listPayLines('2026-11', '2026-11')).find((l) => l.id === line.id)).toMatchObject({ adjust: 50_000, adjustMemo: '시험' })
    const files = createStaffFileStore(client)
    const docs = await files.listFiles('doc')
    expect(docs.length).toBeGreaterThan(1)
    for (const file of [...docs, ...(await files.listFiles('tax'))]) {
      const { data } = await client.storage.from('staff-files').download(file.path)
      expect(data!.size).toBe(file.size)
    }
    const saved = await files.uploadFile({ kind: 'doc', staffId: docs[0].staffId!, file: new File(['%PDF-1.4'], '새서류.pdf') })
    await files.deleteFile(saved)
    expect(await files.listFiles('doc')).toHaveLength(docs.length)
  })
})

describe('AC-14004.1 주소록 · 자료실 · 공지 · 설정', () => {
  it('AC-14004.1: 주소록 업체를 더하고 지우면 담당자도 함께 지워진다. 같은 이름은 못 넣는다', async () => {
    const book = await loadContacts(client)
    expect(book.companies.length).toBeGreaterThan(8)
    expect(book.repairs.length).toBeGreaterThan(2)
    expect((await listWarrantySoon(client, TEST_TODAY)).length).toBeGreaterThan(0)
    const { id: _id, ...fields } = book.companies[0]
    const company = await addCompany(client, { ...fields, name: '새로적은상사' })
    if (typeof company === 'string') throw new Error(company)
    expect(await addCompany(client, { ...fields, name: '새로적은상사' })).toBe('duplicate')
    await addPerson(client, company.id, { name: '도○연', mobile: '010-0000-9999', role: '영업' })
    expect((await loadContacts(client)).people).toHaveLength(book.people.length + 1)
    await deleteCompany(client, company.id)
    expect((await loadContacts(client)).people).toHaveLength(book.people.length)
  })

  it('AC-14004.1: 자료실 파일은 크기대로 받아지고 도우미 · 확장은 지금 판이다', async () => {
    const files = await listLibraryFiles()
    expect(files.length).toBeGreaterThan(5)
    for (const file of files) {
      const { data } = await client.storage.from('library').download(file.storagePath)
      expect(data!.size).toBe(file.size)
    }
    expect(latestOfKind(files, 'helper')!.fileName).toBe(`precheck-helper-${LATEST_HELPER}.zip`)
    expect(latestOfKind(files, 'extension')!.fileName).toBe(`precheck-extension-${REVISIT_EXTENSION}.zip`)
  })

  it('AC-14004.1: 공지는 고정 글이 먼저이고 읽으면 안 읽은 수에서 빠진다', async () => {
    const list = await listAnnouncements()
    expect(list[0].pinned).toBe(true)
    expect(list.length).toBeGreaterThan(3)
    // 처음에는 모두 읽은 것이다: 안 읽은 공지가 있으면 체험을 시작하자마자 공지 창이 대시보드를 덮는다(AC-14002.1)
    expect(await unreadAnnouncementIds()).toEqual([])
    demo.db.remove('announcement_reads', (row) => row.announcement_id === list[0].id)
    expect(await unreadAnnouncementIds()).toEqual([list[0].id])
    expect(await markAnnouncementRead(list[0].id)).toBe(true)
    expect(await unreadAnnouncementIds()).toEqual([])
    for (const file of list.flatMap((a) => a.files)) {
      const { data } = await client.storage.from('announce').download(file.path)
      expect(data!.size).toBe(file.size)
    }
  })

  it('AC-14004.1: 병원 정보는 세계의 원장님 · 직원이고 고치면 남는다. 데스크 계정은 다섯까지다', async () => {
    const profile = await loadClinicProfile(client)
    if (profile === null || profile === 'failed') throw new Error('병원 정보가 없다')
    expect(profile.staff.map((s) => s.id)).toEqual(world.staff.map((s) => s.id))
    expect(profile.staff.filter((s) => s.calendar).map((s) => `${s.id} ${s.mark} ${s.color} ${s.role}`)).toEqual([
      's1 한 blueberry doctor',
      's2 강 grape doctor',
      's3 오 basil doctor',
      's8 조 peacock staff',
      's9 유 sage staff',
      's10 권 banana staff',
      's11 남 tangerine staff',
    ])
    expect(profile.hours[0]).toEqual({ open: 540, close: 1110, lunchFrom: 780, lunchTo: 840 })
    expect(profile.hours[5]).toEqual({ open: 540, close: 780, lunchFrom: null, lunchTo: null })
    expect(profile.hours[6]).toBeNull()
    expect(await saveClinicProfile(client, { ...profile, honorific: '선생님' }, TEST_TODAY)).toMatchObject({ honorific: '선생님' })
    expect(await loadClinicProfile(client)).toMatchObject({ honorific: '선생님' })

    const desk = await listDeskMembers(client)
    expect(desk.length).toBeGreaterThan(0)
    expect(await addDeskMember(client, desk[0].email)).toBe('used')
    expect(await addDeskMember(client, 'sample@example.com')).toBe('taken')
    for (let i = desk.length; i < 5; i++) expect(await addDeskMember(client, `new${i}@example.com`)).toBe('added')
    expect(await addDeskMember(client, 'sixth@example.com')).toBe('limit')
    await removeDeskMember(client, desk[0].id)
    expect(await listDeskMembers(client)).toHaveLength(4)
  })
})

describe('AC-14004.1 고시 · 서식', () => {
  it('AC-14004.1: 고시 목록 · 찾기 · 읽음 · 메모 · 낱말이 돈다', async () => {
    const all = { related: false, sources: ['hira_notice', 'hira_crtr', 'mohw_rss'] as const, starred: false, q: '', offset: 0 }
    const page = await listNotices({ ...all, sources: [...all.sources] })
    if (page === 'failed') throw new Error('고시를 못 읽었다')
    expect(page.rows.length).toBeGreaterThan(10)
    expect(page.rows.every((row) => row.title.startsWith('(예시)') && row.summary !== null && row.posts.length > 0)).toBe(true)
    expect(page.rows.map((row) => row.postedOn)).toEqual(page.rows.map((row) => row.postedOn).sort().reverse())
    const related = await listNotices({ ...all, sources: [...all.sources], related: true })
    expect(related === 'failed' ? 0 : related.total).toBeLessThan(page.total)
    const found = await listNotices({ ...all, sources: [...all.sources], q: '관절강내주사' })
    expect(found === 'failed' ? 0 : found.total).toBeGreaterThan(0)
    expect(await unreadCount()).toBeGreaterThan(0)
    const alerts = await ruleAlerts()
    expect(alerts).not.toBe('failed')
    expect(alerts.length).toBeGreaterThan(0)
    const id = page.rows[0].id
    expect(await saveMemo(id, '회의 때 이야기하기')).toBe(true)
    expect(await openNotice(id)).toMatchObject({ mark: { memo: '회의 때 이야기하기' } })
    expect(await addKeyword('충격파')).toBe(true)
    expect(await addKeyword('충격파')).toBe(false)
    expect(await readKeywords()).toContain('충격파')
    expect(await sourceStates()).toHaveLength(3)
    const week = await readWeek('latest')
    if (week === null || week === 'failed') throw new Error('주간 모음이 없다')
    expect(week.top3).toHaveLength(3)
    expect(week.items.length).toBeGreaterThan(0)
  })

  it('AC-14004.1: 휴진 안내 · 환자 안내문 · 내 배경이 저장돼 있고 새로 넣고 지운다', async () => {
    const saved = await listForms()
    if (saved === 'failed') throw new Error('휴진 안내를 못 읽었다')
    expect(saved.length).toBeGreaterThan(1)
    const { id: _id, updatedAt: _at, ...notice } = saved[0]
    const fresh = await insertNotice(notice)
    if (fresh === 'failed') throw new Error('저장하지 못했다')
    expect(await listForms()).toHaveLength(saved.length + 1)
    await deleteNotice(fresh.id)
    expect(await listForms()).toHaveLength(saved.length)
    const guides = await listGuides()
    if (guides === 'failed') throw new Error('안내문을 못 읽었다')
    expect(guides.length).toBeGreaterThan(2)
    for (const { content } of guides) expect(guideProblems(content)).toEqual({})
    const backgrounds = await listBackgrounds()
    if (backgrounds === 'failed') throw new Error('배경을 못 읽었다')
    expect(backgrounds).toHaveLength(1)
    expect((await readBackgroundImage(backgrounds[0]))!.length).toBeGreaterThan(5000)
  })
})

describe('AC-14007.1 AI 예시 답', () => {
  const MEMOS = ['1/1 신정 휴진, 1월 2일 오전진료만', '다음 주 쉬어요', '설 연휴 2/6~2/8 쉽니다', '보험 서류는 수납할 때 말해 주세요', 'ㅋ', '가'.repeat(300)]

  it('AC-14007.1: 서식 다듬기 · 안내문은 무엇을 적어도 화면이 받는 모양이다', async () => {
    for (const text of MEMOS) {
      const tidy = await post('/api/ai/forms', { text })
      const cards = tidyAnswerOf(tidy.status, tidy.body)
      if (cards.kind !== 'ok') throw new Error(`${text}: ${cards.code}`)
      expect(cards.cards.length).toBeGreaterThan(0)
      const guide = await post('/api/ai/forms/guide', { text })
      const value = guideAnswerOf(guide.status, guide.body)
      if (value.kind !== 'ok') throw new Error(`${text}: ${value.code}`)
      expect(guideProblems(value.guide)).toEqual({})
      expect(value.guide.note).toContain('체험판 예시')
    }
    const dated = await post('/api/ai/forms', { text: MEMOS[0] })
    expect(dated.body).toMatchObject({ cards: [{ start: '2027-01-01', name: '신정', status: '휴진' }, { start: '2027-01-02', status: '오전진료' }] })
    const weekday = await post('/api/ai/forms', { text: '1월 2일 토요일 오전진료만 하고 2월 16일부터 18일까지 설날 휴진' })
    expect(weekday.body).toMatchObject({ cards: [{ start: '2027-01-02', name: '토요일', status: '오전진료' }, { start: '2027-02-16', end: '2027-02-18', name: '설날', status: '휴진' }] })
    expect(JSON.stringify((await post('/api/ai/forms', { text: 'ㅋ' })).body)).toContain('체험판 예시')
    expect((await post('/api/ai/forms', { text: '김씨 010-1234-5678 휴진' })).body).toEqual({ code: 'E-FORMS-PRIVATE' })
  })

  it('AC-14007.1: 안내문 그림 · 휴진 배경이 화면이 받는 모양이다', async () => {
    for (const text of ['주차장', '컵', '휴대폰 끄기', '아무거나']) {
      const picture = await post('/api/ai/forms/guide/picture', { text })
      expect(drawingAnswerOf(picture.status, picture.body)).toMatchObject({ kind: 'ok', drawing: { subject: text } })
    }
    const background = await post('/api/ai/forms/background', { text: '눈 내리는 숲' })
    expect(bgAnswerOf(background.status, background.body).kind).toBe('ok')
  })

  it('AC-14007.1: 거래명세서는 재고 물품과 이어지고, 엑셀 칸은 머리 줄을 보고 맞춘다', async () => {
    const invoice = await post('/api/ai/inventory/invoice', { image: '/9j/AAAA' })
    const read = invoiceAnswerOf(invoice.status, invoice.body)
    if (read.kind !== 'ok') throw new Error(read.code)
    expect(read.invoice.vendor).toContain('체험판 예시')
    expect(read.invoice.lines.filter((line) => line.itemId !== null).length).toBeGreaterThan(1)
    const header = ['구분', '품명', '규격', '현재고', '안전재고', '유효기간', '구입처', '단가', '단위']
    const columns = await post('/api/ai/inventory/columns', { header, rows: [] })
    expect(columnsAnswerOf(columns.status, columns.body, header.length)).toEqual({
      kind: 'ok',
      mapping: { category: 0, name: 1, qty: 3, minQty: 4, expiry: 5, vendor: 6, unitPrice: 7, unit: 8 },
    })
    const odd = await post('/api/ai/inventory/columns', { header: ['가', '나'], rows: [['거즈', '3']] })
    expect(columnsAnswerOf(odd.status, odd.body, 2)).toMatchObject({ kind: 'ok', mapping: { name: 0 } })
  })

  it('AC-14007.1: 고시 묻기는 그 글의 요약으로 답하고 하루 스무 번이 줄어든다', async () => {
    const page = await listNotices({ related: true, sources: ['hira_notice', 'hira_crtr', 'mohw_rss'], starred: false, q: '', offset: 0 })
    if (page === 'failed') throw new Error('고시를 못 읽었다')
    const left = (await askLeft()) as number
    const answer = await post('/api/ai/notices/ask', { noticeId: page.rows[0].id, question: '언제부터 시행해요?' })
    expect(answer).toMatchObject({ status: 200, body: { left: left - 1 } })
    expect((answer.body as { answer: string }).answer).toContain(page.rows[0].summary!.when)
    expect((answer.body as { answer: string }).answer).toContain('체험판 예시 답')
    expect(await askLeft()).toBe(left - 1)
    expect((await post('/api/ai/notices/ask', { noticeId: page.rows[0].id, question: '010-1234-5678' })).status).toBe(400)
  })
})

describe('AC-14007.2 MediAi', () => {
  it('AC-14007.2: 지어낸 메뉴얼의 맞는 줄로 잠깐 뒤 답하고 원문 줄을 가리킨다', async () => {
    expect(await isOn()).toBe(true)
    expect((await topTitles()).length).toBe(8)
    const sections = await listSections()
    const { verdict } = await asked('주차 등록은 어떻게 해요?')
    expect(verdict.kind).toBe('answer')
    expect(verdict.answer).toContain('체험판 예시 답')
    const section = sections.find((s) => s.id === verdict.cites[0].id)!
    expect(section.title).toContain('주차')
    expect(section.body).toContain(verdict.cites[0].quotes[0])
    const price = await asked('진단서 얼마예요?')
    expect(price.verdict.kind).toBe('answer')
    expect(price.verdict.answer).toMatch(/20,000원/)
  })

  it('AC-14007.2: 자주 묻는 것은 모두 답이 있고, 없는 것은 없다고 하고 담당자에게 남긴다', async () => {
    for (const { title } of await topTitles()) expect((await asked(title)).verdict.kind).toBe('answer')
    const { id, verdict } = await asked('우주여행 보내 주나요')
    expect(verdict).toEqual({ kind: 'none', answer: '', cites: [] })
    await expect(leaveQuestion(id, '우주여행 보내 주나요')).resolves.toBeUndefined()
  }, 60_000)
})

describe('공개 저장소에 둘 수 있는 값', () => {
  it('AC-14004.1: 이름 · 전화 · 메일 · 주소가 모두 지어낸 것이다', () => {
    const text = JSON.stringify(Object.entries(pack.tables!(world)).map(([name, rows]) => [name, rows]))
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '')
      .replace(/"thumb":"[^"]+"/g, '')
    const phones = text.match(/(?<!\d)0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/g) ?? []
    expect(phones.length).toBeGreaterThan(10)
    expect(phones.filter((phone) => !/^010-?0000-?\d{4}$/.test(phone))).toEqual([])
    expect((text.match(/[\w.+-]+@[\w-]+\.\w+/g) ?? []).filter((mail) => !mail.endsWith('@example.com'))).toEqual([])
    expect((text.match(/https?:\/\/[^"\s]+/g) ?? []).filter((url) => !/^https:\/\/(www\.hira\.or\.kr\/|www\.mohw\.go\.kr\/|example\.com)$/.test(url))).toEqual([])
    expect(text).not.toMatch(/(?<!\d)\d{6}[-\s]?[1-8]\d{6}(?!\d)/)
    expect(text).not.toMatch(/서울|부산|대구|인천|광주|대전|울산|세종시|경기도|강원|충청|전라|경상|제주|양지|서승관/)
  })
})
