import { describe, expect, it } from 'vitest'
import { readBlocks, ReadError } from './index'
import { docInfo, hwp, join, list, para, plainTable, rec, sectionBytes, sectionStart, table, textBox, u16, u32, type Control, type Node } from './samples.test.data'

// 한글 5.x(hwp) 읽기(specs/mediai REQ-13002, design 4절). 레코드를 직접 짜서 만든 지어낸 문서다.
// 넓은 제어 글자 속은 'X'로 채워 두었다: 폭을 틀리게 건너뛰면 X가 글에 섞인다

const read = async (bytes: Uint8Array) => (await readBlocks('메뉴얼.hwp', bytes)).map((b) => `${b.kind}|${b.text}`)
const problem = (bytes: Uint8Array) =>
  readBlocks('메뉴얼.hwp', bytes).then(
    () => '읽힘',
    (e: unknown) => (e instanceof ReadError ? e.problem : `다른 오류 ${String(e)}`),
  )
const TAB: Control = { code: 9 }
const note = (text: string, id = 'fn  '): Control => ({ code: 17, id, kids: [list([para([{ code: 18, id: 'atno', data: join([u32(1), u16(1), new Uint8Array(6)]) }, ` ${text}`])])] })
const edge = (id: 'head' | 'foot', paras: readonly Node[]): Control => ({ code: 16, id, kids: [list(paras)] })
const pageNumber: Control = { code: 18, id: 'atno', data: join([u32(0), u16(3), new Uint8Array(6)]) }

describe('AC-13002.1 한글(hwp 5.x) 글', () => {
  it('AC-13002.1: 제목 모양(개요 · 제목 스타일) · 번호 · 글머리표 · 문단이 차례로 나온다', async () => {
    const bytes = hwp([
      [
        para([...sectionStart(), '새봄의원 접수 메뉴얼'], { style: 3 }),
        para(['접수'], { shape: 1, style: 1 }),
        para(['신분증을 봐요.']),
        para(['초진'], { shape: 5 }),
        para([]),
        para(['수납'], { shape: 1, style: 1 }),
        para(['이름 확인'], { shape: 2 }),
        para(['생일도 봐요'], { shape: 3 }),
        para(['접수증'], { shape: 2 }),
        para(['준비물'], { shape: 4 }),
      ],
    ])
    const blocks = await readBlocks('a.hwp', bytes)
    expect(blocks.map((b) => `${b.kind}|${b.text}`)).toEqual([
      'head|새봄의원 접수 메뉴얼',
      'head|1. 접수',
      'para|신분증을 봐요.',
      'head|가. 초진',
      'head|2. 수납',
      'para|1. 이름 확인',
      'para|가. 생일도 봐요',
      'para|2. 접수증',
      'para|■ 준비물',
    ])
    expect(blocks.filter((b) => b.kind === 'head').map((b) => b.level)).toEqual([0, 1, 2, 1])
  })

  it('AC-13002.1: 제어 글자를 폭대로 건너뛴다(탭 · 필드 · 책갈피 8칸, 줄바꿈 · 묶음 빈칸 1칸)', async () => {
    const field: Control = { code: 3, id: '%clk', data: join([u32(0), new Uint8Array([0]), u16(0), u32(7)]) }
    const bytes = hwp([
      [
        para([...sectionStart(), '가', TAB, '나', { code: 30 }, '다', { code: 31 }, '라', { code: 24 }, '마']),
        para(['예약은 ', field, '원무과', { code: 4 }, '로 ', { code: 22, id: 'bokm' }, '전화해요.', { code: 8 }]),
        para(['윗줄', { code: 10 }, '아랫줄']),
      ],
    ])
    expect(await read(bytes)).toEqual(['para|가 나 다 라-마', 'para|예약은 원무과로 전화해요.', 'para|윗줄', 'para|아랫줄'])
  })

  it('AC-13002.1: 압축 안 된 문서 · 구역 열한 개(번호 차례) · 4,095바이트를 넘는 긴 문단도 읽는다', async () => {
    const long = '긴 글이에요. '.repeat(700).trim()
    expect(await read(hwp([[para([...sectionStart(), long])]], { flags: 0 }))).toEqual([`para|${long}`])
    const eleven = Array.from({ length: 11 }, (_, i) => [para([...sectionStart(), `구역 ${i}`])])
    expect(await read(hwp(eleven))).toEqual(Array.from({ length: 11 }, (_, i) => `para|구역 ${i}`))
    // 압축 뒤에 남는 바이트가 붙은 문서도 있다
    expect(await read(hwp([[para(['글'])]], { tail: new Uint8Array([9, 9, 9, 9]) }))).toEqual(['para|글'])
  })

  it('AC-13002.1: 각주 · 미주 · 글상자는 문단 바로 뒤, 머리말 · 꼬리말 · 바탕쪽은 맨 뒤에 한 번만 나온다', async () => {
    const master = list([para(['바탕쪽 글'])])
    const bytes = hwp([
      [
        para([...sectionStart([master]), edge('head', [para(['새봄의원 안에서만 봄'])]), edge('foot', [para(['- ', pageNumber, ' -'])]), '초진은 신분증을', note('모바일도 돼요.'), ' 확인해요.', note('맨 뒤 글', 'en  ')]),
        para([textBox([para(['상자 첫 줄']), para(['상자 둘째 줄'])]), '상자 옆 글']),
        para(['끝', { code: 15, id: 'tcmt', kids: [list([para(['숨은 설명'])])] }]),
      ],
      [para([...sectionStart([master]), edge('head', [para(['새봄의원 안에서만 봄'])]), '둘째 구역'])],
    ])
    expect(await read(bytes)).toEqual([
      'para|초진은 신분증을 확인해요.',
      'para|각주: 모바일도 돼요.',
      'para|각주: 맨 뒤 글',
      'para|상자 옆 글',
      'para|상자 첫 줄',
      'para|상자 둘째 줄',
      'para|끝',
      'para|둘째 구역',
      'head|머리말과 꼬리말',
      'para|바탕쪽 글',
      'para|새봄의원 안에서만 봄',
    ])
  })

  it('AC-13002.1: 글자 겹침 · 덧말 · 수식 · 글맵시 · 표 번호 속 글을 잃지 않고, 메모와 차례는 본문에 섞지 않는다', async () => {
    const worded = (s: string) => join([u16(s.length), u16(...Array.from(s, (c) => c.charCodeAt(0)))])
    const art: Control = {
      code: 11,
      id: 'gso ',
      kids: [(level) => [rec(76, level, new Uint8Array(252)), rec(90, level + 1, join([new Uint8Array(32), worded('접수 안내'), worded('HY견고딕'), worded('Regular'), new Uint8Array(20)]))]],
    }
    const memo: Node = (level) => [...para(['메모 달린 글'])(level), rec(93, level + 1, new Uint8Array(4)), ...list([para(['메모 속 글'])])(level + 1)]
    const bytes = hwp([
      [
        para(['1. 접수', TAB, '3'], { style: 2 }),
        para([...sectionStart(), art]),
        para(['가', { code: 23, id: 'tcps', data: join([worded('주'), new Uint8Array(8)]) }, '나', { code: 23, id: 'tdut', data: join([worded('본말'), worded('덧말'), new Uint8Array(8)]) }]),
        para(['넓이는 ', { code: 11, id: 'eqed', kids: [(level) => [rec(88, level, join([u32(0), worded('a over b'), new Uint8Array(12)]))]] }, '예요.']),
        para(['표 ', { code: 18, id: 'atno', data: join([u32(4), u16(2), new Uint8Array(6)]) }, '. 가격']),
        memo,
      ],
    ])
    expect(await read(bytes)).toEqual(['para|접수 안내', 'para|가주나본말(덧말)', 'para|넓이는 a over b예요.', 'para|표 2. 가격', 'para|메모 달린 글'])
  })
})

describe('AC-13002.2 한글(hwp 5.x) 표', () => {
  it('AC-13002.2: 설명 글 다음 줄마다 `머리글: 값`, 표 뒤 글은 본문으로 이어진다', async () => {
    const grid = plainTable([
      ['시술', '시간', '가격'],
      ['도수치료', '40분', '70,000원'],
      ['주사', '', '10,000원'],
    ])
    const withCaption = table([{ at: [0, 0], paras: [para(['가'])] }, { at: [0, 1], paras: [para(['나'])] }], [para(['표 설명'])])
    expect(await read(hwp([[para([...sectionStart(), '가격은 아래와 같아요.', grid]), para([withCaption]), para(['표 뒤 글'])]]))).toEqual([
      'para|가격은 아래와 같아요.',
      'row|시술: 도수치료, 시간: 40분, 가격: 70,000원',
      'row|시술: 주사, 가격: 10,000원',
      'para|표 설명',
      'row|가 / 나',
      'para|표 뒤 글',
    ])
  })

  it('AC-13002.2: 합친 칸 · 제목 칸 표시 · 바탕색 · 한 칸에 문단 여럿', async () => {
    const t = (text: string) => [para([text])]
    const merged = table([
      { at: [0, 0], paras: t('요일') },
      { at: [0, 1], paras: t('오전') },
      { at: [0, 2], paras: t('오후') },
      { at: [1, 0], span: [2, 1], paras: t('월') },
      { at: [1, 1], paras: t('김하늘') },
      { at: [1, 2], paras: t('이바다') },
      { at: [2, 1], span: [1, 2], paras: t('쉼') },
    ])
    const flagged = table([
      { at: [0, 0], paras: t('증상'), head: true },
      { at: [0, 1], paras: t('대처'), head: true },
      { at: [1, 0], paras: t('어지러움') },
      { at: [1, 1], paras: [para(['눕힌다']), para(['물을 준다'])] },
    ])
    const filled = table([
      { at: [0, 0], paras: t('물건'), fill: 2 },
      { at: [0, 1], paras: t('자리'), fill: 2 },
      { at: [1, 0], paras: t('거즈') },
      { at: [1, 1], paras: t('둘째 서랍') },
    ])
    expect(await read(hwp([[para([...sectionStart(), merged, flagged, filled])]]))).toEqual([
      'row|요일: 월, 오전: 김하늘, 오후: 이바다',
      'row|요일: 월, 오전·오후: 쉼',
      'row|증상: 어지러움, 대처: 눕힌다 물을 준다',
      'row|물건: 거즈, 자리: 둘째 서랍',
    ])
  })

  it('AC-13002.2: 표 안의 표는 그 칸 값에 괄호로, 한 칸짜리 상자 표는 속 글을 그대로 푼다', async () => {
    const inner = plainTable([['시술', '시간', '가격'], ['주사', '5분', '만 원']])
    const outer = table([
      { at: [0, 0], paras: [para(['일'])] },
      { at: [0, 1], paras: [para(['방법'])] },
      { at: [0, 2], paras: [para(['누가'])] },
      { at: [1, 0], paras: [para(['안내'])] },
      { at: [1, 1], paras: [para(['아래 표를 보여 줘요', inner]), para(['그리고 설명해요'])] },
      { at: [1, 2], paras: [para(['데스크'])] },
    ])
    const box = table([{ at: [0, 0], paras: [para(['접수'], { shape: 1 }), para(['상자 속 글.', inner])] }])
    expect(await read(hwp([[para([...sectionStart(), outer]), para([box])]]))).toEqual([
      'row|일: 안내, 방법: 아래 표를 보여 줘요 (시술: 주사, 시간: 5분, 가격: 만 원) 그리고 설명해요, 누가: 데스크',
      'head|1. 접수',
      'para|상자 속 글.',
      'row|시술: 주사, 시간: 5분, 가격: 만 원',
    ])
  })

  it('AC-13002.1: 표 칸 속 각주 · 글상자 글도 빠지지 않는다', async () => {
    const grid = table([
      { at: [0, 0], paras: [para(['가', note('칸 각주')])] },
      { at: [0, 1], paras: [para([textBox([para(['칸 상자'])])])] },
    ])
    expect(await read(hwp([[para([grid])]]))).toEqual(['row|가 각주: 칸 각주 / 칸 상자'])
  })
})

describe('AC-13002.4 읽을 수 없는 한글 문서', () => {
  const body = [para(['글'])]

  it('AC-13002.4: 암호 · 배포용 · 권한 잠금 문서 → locked', async () => {
    for (const bit of [2, 4, 16, 256, 1024]) expect(await problem(hwp([body], { flags: 1 | bit }))).toBe('locked')
  })

  it('AC-13002.4: 글자 없는 문서 → empty', async () => {
    expect(await problem(hwp([[para(sectionStart()), para([])]]))).toBe('empty')
  })

  it('AC-13002.4: 레코드가 중간에서 끊김 · 구역이 모자람 · 압축이 깨짐 → kind(읽힌 데까지만 주지 않는다)', async () => {
    const cut = (n: number): Node => () => [sectionBytes([para(['앞 글이에요.']), para(['뒤 글이에요.'])]).slice(0, -n)]
    expect(await problem(hwp([[cut(5)]], { flags: 0 }))).toBe('kind')
    expect(await problem(hwp([[cut(38)]]))).toBe('kind')
    expect(await problem(hwp([body], { info: docInfo(2) }))).toBe('kind')
    const bytes = hwp([body])
    // 묶음 파일 앞부분만 남음
    expect(await problem(bytes.subarray(0, 1024))).toBe('kind')
    // 압축했다고 적혀 있지만 압축이 아님
    const raw = hwp([[para(['글'.repeat(3000)])]], { flags: 0 })
    const at = raw.findIndex((b, i) => b === 0x48 && raw[i + 1] === 0x57 && raw[i + 2] === 0x50 && raw[i + 4] === 0x44)
    raw[at + 36] = 1
    expect(await problem(raw)).toBe('kind')
  })

  it('AC-13002.4: 제어 글자와 제어 레코드 수가 맞지 않아도 글을 잃지 않는다', async () => {
    const extra: Node = (level) => [...para(['본문'])(level), ...para([note('짝 없는 각주')])(level).filter((r) => (r[0] & 0x3f) === (71 & 0x3f) || (r[0] & 0x3f) === (72 & 0x3f))]
    expect((await read(hwp([[extra, para(['다음'])]]))).slice(0, 2)).toEqual(['para|본문', 'para|다음'])
  })
})
