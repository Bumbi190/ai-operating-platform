import { createHash } from 'node:crypto'
import { SalesError } from '../types'
import { fields, salesId } from '../validate'
import type {
  InboxBatch,
  InboxConfigInput,
  InboxCursor,
  InboxHeader,
  InboxRecord,
  InboxRef,
} from './types'
function bad(): never {
  throw new SalesError('INVALID_BODY')
}
export function integer(v: unknown, min = 0, max = 4294967295): number {
  if (!Number.isSafeInteger(v) || Number(v) < min || Number(v) > max) bad()
  return v as number
}
export function bounded(v: unknown, max: number, empty = false): string {
  if (
    typeof v !== 'string' ||
    (!empty && !v.length) ||
    Buffer.byteLength(v) > max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)
  )
    bad()
  return v
}
export function singleLine(v: unknown, max: number, empty = false): string {
  const s = bounded(v, max, empty)
  if (/[\r\n]/.test(s)) bad()
  return s
}
export function timestamp(v: unknown): string {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    Date.parse(v) > Date.now() + 300000
  )
    bad()
  return v
}
export function digest(v: unknown): string {
  if (typeof v !== 'string' || !/^[a-f0-9]{64}$/.test(v)) bad()
  return v
}
export function validity(v: unknown): string {
  if (typeof v !== 'string' || !/^[1-9]\d{0,9}$/.test(v)) bad()
  integer(Number(v), 1)
  return v
}
export function cursor(v: unknown): InboxCursor {
  fields(v, ['uidValidity', 'scannedThroughUid', 'epoch'])
  const r = {
    uidValidity: v.uidValidity === null ? null : validity(v.uidValidity),
    scannedThroughUid: integer(v.scannedThroughUid),
    epoch: integer(v.epoch),
  }
  if (r.uidValidity === null && (r.scannedThroughUid !== 0 || r.epoch !== 0))
    bad()
  return r
}
export function ref(v: unknown): InboxRef {
  fields(v, [
    'projectId',
    'mailboxId',
    'configVersion',
    'mailboxGeneration',
    'hostGeneration',
    'claimId',
    'batchId',
  ])
  return {
    projectId: salesId(v.projectId),
    mailboxId: salesId(v.mailboxId),
    configVersion: integer(v.configVersion, 1),
    mailboxGeneration: integer(v.mailboxGeneration, 1),
    hostGeneration: integer(v.hostGeneration, 1),
    claimId: salesId(v.claimId),
    batchId: salesId(v.batchId),
  }
}
export function parseInboxConfig(v: unknown): InboxConfigInput {
  fields(v, [
    'projectId',
    'mailboxId',
    'expectedVersion',
    'folder',
    'since',
    'selectedContactIds',
  ])
  if (
    v.folder !== 'INBOX' ||
    !Array.isArray(v.selectedContactIds) ||
    v.selectedContactIds.length > 50
  )
    bad()
  const ids = v.selectedContactIds.map(salesId)
  if (new Set(ids).size !== ids.length) bad()
  return {
    projectId: salesId(v.projectId),
    mailboxId: salesId(v.mailboxId),
    expectedVersion: integer(v.expectedVersion),
    folder: 'INBOX',
    since: timestamp(v.since),
    selectedContactIds: ids,
  }
}
export function contentHash(headerSha256: string, text: string): string {
  const body = Buffer.from(text),
    length = Buffer.alloc(8)
  length.writeBigUInt64BE(BigInt(body.length))
  return createHash('sha256')
    .update('OmniraInbox/v1\n')
    .update(Buffer.from(headerSha256, 'hex'))
    .update(length)
    .update(body)
    .digest('hex')
}
function header(v: unknown): InboxHeader {
  fields(v, ['from', 'to', 'subject', 'messageId', 'inReplyTo', 'references'])
  if (
    !Array.isArray(v.references) ||
    v.references.length > 20 ||
    Buffer.byteLength(JSON.stringify(v)) > 4096
  )
    bad()
  return {
    from: singleLine(v.from, 254, true),
    to: singleLine(v.to, 254, true),
    subject: singleLine(v.subject, 512, true),
    messageId: v.messageId === null ? null : singleLine(v.messageId, 998),
    inReplyTo: v.inReplyTo === null ? null : singleLine(v.inReplyTo, 998),
    references: v.references.map((x) => singleLine(x, 998)),
  }
}
function record(v: unknown): InboxRecord {
  fields(v, [
    'uid',
    'internalDate',
    'size',
    'headerSha256',
    'header',
    'text',
    'textState',
    'contentSha256',
  ])
  const uid = integer(v.uid, 1)
  if (v.textState === 'vanished') {
    if (
      [
        'internalDate',
        'size',
        'headerSha256',
        'header',
        'text',
        'contentSha256',
      ].some((k) => v[k] !== null)
    )
      bad()
    return {
      uid,
      internalDate: null,
      size: null,
      headerSha256: null,
      header: null,
      text: null,
      textState: 'vanished',
      contentSha256: null,
    }
  }
  if (
    ![
      'not_selected',
      'complete',
      'truncated',
      'unsupported',
      'too_large',
    ].includes(String(v.textState))
  )
    bad()
  const text = v.text === null ? null : bounded(v.text, 8192, true),
    h = digest(v.headerSha256)
  if (
    v.textState === 'not_selected' &&
    (text !== null || v.contentSha256 !== null)
  )
    bad()
  if (v.textState === 'complete') {
    if (text === null || digest(v.contentSha256) !== contentHash(h, text)) bad()
  } else if (v.contentSha256 !== null) bad()
  return {
    uid,
    internalDate: timestamp(v.internalDate),
    size: integer(v.size, 0, Number.MAX_SAFE_INTEGER),
    headerSha256: h,
    header: header(v.header),
    text,
    textState: v.textState as InboxRecord['textState'],
    contentSha256: v.contentSha256 as string | null,
  }
}
export function parseInboxBatch(v: unknown): InboxBatch {
  if (Buffer.byteLength(JSON.stringify(v)) > 51200) bad()
  fields(v, [
    'ref',
    'mode',
    'expectedCursor',
    'uidValidity',
    'throughUid',
    'rangeEnd',
    'records',
  ])
  if (
    !['scan', 'selected_text'].includes(String(v.mode)) ||
    !Array.isArray(v.records) ||
    v.records.length > 20
  )
    bad()
  const r = {
    ref: ref(v.ref),
    mode: v.mode as InboxBatch['mode'],
    expectedCursor: cursor(v.expectedCursor),
    uidValidity: validity(v.uidValidity),
    throughUid: integer(v.throughUid),
    rangeEnd: integer(v.rangeEnd),
    records: (v.records as unknown[]).map(record),
  }
  if (
    new Set(r.records.map((x) => x.uid)).size !== r.records.length ||
    r.throughUid > r.rangeEnd
  )
    bad()
  if (r.mode === 'selected_text') {
    if (
      r.uidValidity !== r.expectedCursor.uidValidity ||
      r.throughUid !== r.expectedCursor.scannedThroughUid ||
      r.rangeEnd !== r.throughUid
    )
      bad()
  } else {
    const low =
      r.uidValidity === r.expectedCursor.uidValidity
        ? r.expectedCursor.scannedThroughUid
        : 0
    if (
      r.throughUid < low ||
      r.rangeEnd - low > 500 ||
      r.records.some((x) => x.uid <= low || x.uid > r.throughUid)
    )
      bad()
  }
  return r
}
export function pageCursor(v: unknown): string | null {
  if (v === undefined || v === null) return null
  return salesId(v)
}
