import { deriveKey, isNonce, isPublicKey, makeEcdh, makeSigner, publicOf, toB64 } from '@/lib/phoneMemo/crypto'
import { isLinkId, PhoneLinkError } from './errors'

// 폰 짝 열쇠 보관(specs/phone-memo REQ-19103, design.md 2-1 · 2-2 · 4-5 · 5-2). 이 브라우저 IndexedDB에만 둔다.
// 비밀 열쇠(ECDH · ECDSA)와 잠금 열쇠(AES-GCM)는 꺼낼 수 없는 CryptoKey 그대로 넣는다(structured clone). 글자로 꺼내지 않는다(AC-19103.1).
// 밖(서버)으로 줄 수 있는 것은 공개 열쇠 글자와, 기다리는 PC의 한 번 값(폰이 열쇠를 넣은 뒤 드러냄)뿐이다. 폰 쪽은 짝 하나(폰 하나에 PC 하나, AC-19103.3), PC 쪽은 이은 기기마다 하나씩 둔다(AC-19118.1).
// 저장소를 못 쓰면(체험판 · IndexedDB 없음) 읽기는 없음(null), 저장 · 지우기는 E-PHONE-LINK로 거절한다.

export type KeyRole = 'pc' | 'phone'

/**
 * PC가 [폰 연결하기]로 연 짝을 기다리는 중: 내 ECDH 비밀 열쇠 · 공개 열쇠 · 한 번 값(무작위 16바이트 base64 24자).
 * 서버에는 처음에 둘의 잠금 값만 넣고, 폰이 열쇠를 넣으면 둘을 드러낸다(design.md 2-2). 짝이 되면 한 번 값은 버린다
 */
export type PcWait = { role: 'pc'; stage: 'wait'; link: string; ecdh: CryptoKey; pcKey: string; pcNonce: string }
/**
 * PC 짝: 폰 공개 열쇠 둘 · 이름 · 짝지은 때 · 잠금 열쇠. read = 마지막으로 처리한 폰 글 번호(숫자만, 없으면 아직 없음):
 * 청구 탭을 다시 열면 그 뒤 글부터 받아 지난 한 시간의 고치기 · 넣기를 다시 처리하지 않는다(fix-round1 U1)
 */
export type PcOn = { role: 'pc'; stage: 'on'; link: string; ecdh: CryptoKey; pcKey: string; phoneKey: string; signKey: string; label: string; pairedAt: string; key: CryptoKey; read?: number }
/** 폰 짝: 내 ECDH · 서명 비밀 열쇠, 세 공개 열쇠, 잠금 열쇠. auto = 자동 승인을 켠 때의 마지막 글 번호(꺼져 있으면 없음, AC-19116.1): 폰 화면이 닫힌 사이 멈춘 넣기가 켠 뒤의 것인지 가린다(AC-19116.5) */
export type PhoneOn = { role: 'phone'; stage: 'on'; link: string; ecdh: CryptoKey; sign: CryptoKey; pcKey: string; phoneKey: string; signKey: string; key: CryptoKey; auto?: number }
export type KeyRecord = PcWait | PcOn | PhoneOn
export type RecordOf<R extends KeyRole> = Extract<KeyRecord, { role: R }>

/** 아직 짝 id가 없는 PC 열쇠와 한 번 값(화면 메모리에만) */
export type PcDraft = { ecdh: CryptoKey; pcKey: string; pcNonce: string }
/** PC가 [연결]하기 전 폰 열쇠(화면 메모리에만). PC가 짝을 켜면 finishPhone으로 둔다 */
export type PhoneDraft = { ecdh: CryptoKey; sign: CryptoKey; phoneKey: string; signKey: string }
/** 짝이 된 폰의 공개 쪽(서버 phone_links 줄) */
export type PhoneSideOf = { phoneKey: string; signKey: string; label: string; pairedAt?: string }

/**
 * 기록 상자. 줄 이름은 줄의 role 칸이다: 폰 쪽은 'phone', PC 쪽은 첫 짝이 'pc' · 더 이은 짝이 'pc:<짝 id>'.
 * 앞 판(짝 하나)이 만든 상자를 그대로 쓰고, 앞 판으로 되돌려도 열리게 상자 판을 올리지 않는다(design.md 4차). 진짜는 IndexedDB, 시험은 메모리
 */
export type KeyBox = {
  get(slot: string): Promise<unknown>
  all(): Promise<unknown[]>
  put(row: { role: string }): Promise<void>
  del(slot: string): Promise<void>
}

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null
const LABEL_MAX = 20

/** 꺼낼 수 없는 그 종류의 CryptoKey인가 */
function isKey(x: unknown, type: KeyType, name: string): x is CryptoKey {
  return typeof CryptoKey !== 'undefined' && x instanceof CryptoKey && x.type === type && !x.extractable && x.algorithm.name === name
}
const isLabel = (x: unknown): x is string => typeof x === 'string' && [...x].length >= 1 && [...x].length <= LABEL_MAX
const isRead = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) > 0

const PC_SLOT = 'pc'
const morePc = (link: string) => `${PC_SLOT}:${link}`

/** 상자에서 꺼낸 값을 그 쪽 기록 모양으로. 하나라도 틀리면 null(지어내지 않는다) */
function readRecord(role: KeyRole, x: unknown): KeyRecord | null {
  if (!isObj(x) || !isLinkId(x.link) || (x.role !== role && !(role === 'pc' && x.role === morePc(x.link))) || typeof x.pcKey !== 'string' || !isPublicKey(x.pcKey) || !isKey(x.ecdh, 'private', 'ECDH')) return null
  const { link, ecdh, pcKey } = x
  if (role === 'pc' && x.stage === 'wait') return typeof x.pcNonce === 'string' && isNonce(x.pcNonce) ? { role, stage: 'wait', link, ecdh, pcKey, pcNonce: x.pcNonce } : null
  if (x.stage !== 'on' || typeof x.phoneKey !== 'string' || !isPublicKey(x.phoneKey) || typeof x.signKey !== 'string' || !isPublicKey(x.signKey) || !isKey(x.key, 'secret', 'AES-GCM')) return null
  const { phoneKey, signKey, key } = x
  if (role === 'pc') {
    if (!isLabel(x.label) || typeof x.pairedAt !== 'string') return null
    return { role, stage: 'on', link, ecdh, pcKey, phoneKey, signKey, label: x.label, pairedAt: x.pairedAt, key, ...(isRead(x.read) ? { read: x.read } : {}) }
  }
  return isKey(x.sign, 'private', 'ECDSA') ? { role, stage: 'on', link, ecdh, sign: x.sign, pcKey, phoneKey, signKey, key, ...(isRead(x.auto) ? { auto: x.auto } : {}) } : null
}

export function createPhoneKeys(box: KeyBox = indexedDbBox(), now: () => number = Date.now) {
  /** PC 쪽 짝마다 줄 이름과 기록. 모양이 틀린 줄은 없는 것으로 본다 */
  async function pcRows(): Promise<{ slot: string; record: PcWait | PcOn }[]> {
    const rows = await box.all()
    return rows.flatMap((row) => {
      const record = readRecord('pc', row) as PcWait | PcOn | null
      return record ? [{ slot: (row as { role: string }).role, record }] : []
    })
  }
  function load(role: 'phone'): Promise<PhoneOn | null>
  function load(role: 'pc', link: string): Promise<PcWait | PcOn | null>
  async function load(role: KeyRole, link?: string): Promise<KeyRecord | null> {
    try {
      if (role === 'phone') return readRecord('phone', await box.get('phone'))
      return (await pcRows()).find(({ record }) => record.link === link)?.record ?? null
    } catch {
      return null
    }
  }
  /** 이 PC 브라우저의 짝 모두(기다리는 짝 포함) */
  async function pcs(): Promise<(PcWait | PcOn)[]> {
    try {
      return (await pcRows()).map(({ record }) => record)
    } catch {
      return []
    }
  }
  /** 그 짝의 줄에 둔다. PC의 새 짝은 첫 줄이 비어 있으면 거기에, 아니면 제 줄을 만든다(앞 짝을 덮지 않는다, AC-19118.1) */
  async function keep<T extends KeyRecord>(record: T): Promise<T> {
    try {
      if (record.role === 'phone') await box.put(record)
      else {
        const rows = await pcRows()
        const own = rows.find((row) => row.record.link === record.link)?.slot
        await box.put({ ...record, role: own ?? (rows.some((row) => row.slot === PC_SLOT) ? morePc(record.link) : PC_SLOT) })
      }
    } catch {
      throw new PhoneLinkError('E-PHONE-LINK')
    }
    return record
  }
  function drop(role: 'phone'): Promise<void>
  function drop(role: 'pc', link: string): Promise<void>
  async function drop(role: KeyRole, link?: string): Promise<void> {
    try {
      if (role === 'phone') return await box.del('phone')
      const slot = (await pcRows()).find(({ record }) => record.link === link)?.slot
      if (slot) await box.del(slot)
    } catch {
      throw new PhoneLinkError('E-PHONE-LINK')
    }
  }
  /** 내 ECDH 비밀 열쇠 + 상대 공개 열쇠 → 잠금 열쇠. 상대 열쇠가 틀리면 E-PHONE-BAD */
  async function lockOf(ecdh: CryptoKey, other: string, link: string): Promise<CryptoKey> {
    if (!isLinkId(link)) throw new PhoneLinkError('E-PHONE-LINK')
    try {
      return await deriveKey(ecdh, other, link)
    } catch {
      throw new PhoneLinkError('E-PHONE-BAD')
    }
  }

  return {
    load,
    pcs,
    drop,
    /** PC [폰 연결하기]: 새 ECDH 한 쌍과 한 번 값(무작위 16바이트). 서버에는 처음에 둘의 잠금 값(pcCommit)만 보낸다 */
    async makePc(): Promise<PcDraft> {
      const pair = await makeEcdh()
      return { ecdh: pair.privateKey, pcKey: await publicOf(pair.publicKey), pcNonce: toB64(crypto.getRandomValues(new Uint8Array(16))) }
    },
    /** 서버가 준 짝 id로 기다리는 열쇠 · 한 번 값을 둔다(이어진 다른 기기의 짝은 그대로다) */
    async waitPc(draft: PcDraft, link: string): Promise<PcWait> {
      if (!isLinkId(link) || !isPublicKey(draft.pcKey) || !isNonce(draft.pcNonce)) throw new PhoneLinkError('E-PHONE-LINK')
      return keep({ role: 'pc', stage: 'wait', link, ecdh: draft.ecdh, pcKey: draft.pcKey, pcNonce: draft.pcNonce })
    },
    /** 도우미 창 [연결] · phone_link_on 뒤: 잠금 열쇠를 만들어 PC 짝으로 둔다(한 번 값은 두지 않는다) */
    async finishPc(wait: PcWait, phone: PhoneSideOf): Promise<PcOn> {
      if (!isPublicKey(phone.phoneKey) || !isPublicKey(phone.signKey)) throw new PhoneLinkError('E-PHONE-BAD')
      if (!isLabel(phone.label)) throw new PhoneLinkError('E-PHONE-LINK')
      const key = await lockOf(wait.ecdh, phone.phoneKey, wait.link)
      const pairedAt = phone.pairedAt ?? new Date(now()).toISOString()
      return keep({ role: 'pc', stage: 'on', link: wait.link, ecdh: wait.ecdh, pcKey: wait.pcKey, phoneKey: phone.phoneKey, signKey: phone.signKey, label: phone.label, pairedAt, key })
    },
    /**
     * PC가 그 짝의 폰 글 id를 처리하기 전에 남긴다(fix-round1 U1). 그 짝이 이 브라우저의 켜진 PC 짝이 아니면 거짓(남기지 않음).
     * 번호는 줄지 않는다. 저장이 안 되면 E-PHONE-LINK
     */
    async markRead(link: string, id: number): Promise<boolean> {
      const record = await load('pc', link)
      if (!record || record.stage !== 'on' || !isRead(id)) return false
      if ((record.read ?? 0) >= id) return true
      await keep({ ...record, read: id })
      return true
    },
    /** 폰 자동 승인 켜기(그때의 글 번호) · 끄기(null)(AC-19116.1). 그 짝이 이 폰의 짝이 아니면 거짓(남기지 않음). 저장이 안 되면 E-PHONE-LINK */
    async setAuto(link: string, from: number | null): Promise<boolean> {
      const record = await load('phone')
      if (!record || record.link !== link) return false
      const next: PhoneOn = { ...record }
      if (from === null) delete next.auto
      else next.auto = from
      await keep(next)
      return true
    },
    /** 폰 [이 폰 연결]: 앞 짝 열쇠를 지우고(그 짝 id를 돌려주면 화면이 서버에서도 끊는다) 새 ECDH · 서명 한 쌍을 만든다 */
    async makePhone(): Promise<{ draft: PhoneDraft; dropped: string | null }> {
      const old = await load('phone')
      if (old) await drop('phone')
      const [ecdh, sign] = await Promise.all([makeEcdh(), makeSigner()])
      const [phoneKey, signKey] = await Promise.all([publicOf(ecdh.publicKey), publicOf(sign.publicKey)])
      return { draft: { ecdh: ecdh.privateKey, sign: sign.privateKey, phoneKey, signKey }, dropped: old?.link ?? null }
    },
    /** 서버 짝이 on이 되면: 잠금 열쇠를 만들어 폰 짝으로 둔다 */
    async finishPhone(draft: PhoneDraft, link: string, pcKey: string): Promise<PhoneOn> {
      if (!isPublicKey(pcKey)) throw new PhoneLinkError('E-PHONE-BAD')
      const key = await lockOf(draft.ecdh, pcKey, link)
      return keep({ role: 'phone', stage: 'on', link, ecdh: draft.ecdh, sign: draft.sign, pcKey, phoneKey: draft.phoneKey, signKey: draft.signKey, key })
    },
  }
}
export type PhoneKeys = ReturnType<typeof createPhoneKeys>

// ── IndexedDB 상자(얇게: 열기 · 한 줄 읽기 · 넣기 · 지우기) ──

const DB_NAME = 'ssk-phone-link'
const STORE = 'keys'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    // IndexedDB가 없으면(ReferenceError) · 체험판이면(바꿔 끼운 open이 던짐) 여기서 거절된다
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'role' })
    }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('blocked'))
  })
}

export function indexedDbBox(): KeyBox {
  let opening: Promise<IDBDatabase> | null = null
  const db = () => (opening ??= openDb())
  async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    try {
      const open = await db()
      return await new Promise<T>((resolve, reject) => {
        const tx = open.transaction(STORE, mode)
        const request = work(tx.objectStore(STORE))
        tx.oncomplete = () => resolve(request.result)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      })
    } catch (error) {
      opening = null // 닫힌 연결 · 실패한 열기는 다음에 다시 연다
      throw error
    }
  }
  return {
    get: (slot) => run('readonly', (store) => store.get(slot)),
    all: () => run('readonly', (store) => store.getAll()),
    put: async (row) => {
      await run('readwrite', (store) => store.put(row))
    },
    del: async (slot) => {
      await run('readwrite', (store) => store.delete(slot))
    },
  }
}
