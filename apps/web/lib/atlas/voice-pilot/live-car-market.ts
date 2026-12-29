import 'server-only'
import { readRealDealerMetricsV3 } from '../project-analytics/handlarborsen-real-dealer-v3'
import {
  HANDLARBORSEN_METRICS_URL,
  isEligibleHandlarborsenProject,
  parseMarketplaceMetrics,
  resolveMetricsCredential,
} from '../collectors/handlarborsen-marketplace'

const maxBytes = 16_384

// One-shot reads only. The scheduled collector, its schema selection and stored
// snapshots are independent. There is deliberately no unversioned fallback.
async function readInventory(token: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(HANDLARBORSEN_METRICS_URL + '?schema_version=2', {
    method: 'GET',
    headers: { authorization: 'Bearer ' + token, accept: 'application/json' },
    redirect: 'error',
    cache: 'no-store',
    signal,
  })
  const stream = response.body
  if (!stream) return null
  if (
    response.status !== 200 ||
    signal.aborted ||
    Number(response.headers.get('content-length')) > maxBytes
  ) {
    void stream.cancel().catch(() => {})
    return null
  }
  const reader = stream.getReader()
  const bytes = new Uint8Array(maxBytes)
  let length = 0
  try {
    while (!signal.aborted) {
      const chunk = await reader.read()
      if (chunk.done)
        return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)))
      if (chunk.value.byteLength > maxBytes - length) return null
      bytes.set(chunk.value, length)
      length += chunk.value.byteLength
    }
    return null
  } finally {
    void reader.cancel().catch(() => {})
  }
}

function inventoryFromV2(raw: unknown) {
  const snapshot = parseMarketplaceMetrics(raw)
  if (
    snapshot.schemaVersion !== 2 ||
    snapshot.dataScope !== 'production_excluding_quarantined_test' ||
    Date.parse(snapshot.observedAt) > Date.now() + 60_000
  )
    return null
  // Excluding quarantined tests does not establish a population of real dealers.
  // Never send the two company counts from v2 to the model.
  const m = snapshot.metrics
  const values = {
    activeVehicles: m.vehicles_published_active,
    reservedVehicles: m.vehicles_reserved,
    newVehicles24h: m.vehicles_published_last_24h,
    bidsTotal: m.bids_total,
    bids24h: m.bids_last_24h,
    interests24h: m.interests_last_24h,
    offers24h: m.offers_last_24h,
    dealsTotal: m.deals_completed_total,
    deals24h: m.deals_completed_last_24h,
  }
  if (Object.values(values).every((value) => value === null)) return null
  return { scope: 'excludes_only_quarantined_tests' as const, observedAt: snapshot.observedAt, ...values }
}

async function readDealers(projectId: string, signal: AbortSignal) {
  const report = await readRealDealerMetricsV3([projectId], new Date(), signal)
  if (signal.aborted || report.status !== 'available') return null
  return {
    scope: 'classified_real_external_dealers' as const,
    observedAt: new Date(report.observedAt).toISOString(),
    registered: report.registered,
    verified: report.verified,
    unclassified: report.unclassifiedOrganisations,
  }
}

// The caller checks active owner scope before and after the read.
export async function readCarMarket(
  project: { id: string; slug: string; mode: string | null },
  signal: AbortSignal,
) {
  if (
    signal.aborted ||
    !project ||
    !isEligibleHandlarborsenProject({
      id: project.id,
      slug: project.slug,
      atlas_mode: project.mode,
    })
  )
    return null
  const credential = resolveMetricsCredential()
  if (!credential.ok) return null
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(4500)])
  const expired = new Promise<null>((resolve) =>
    deadline.addEventListener('abort', () => resolve(null), { once: true }),
  )
  const [inventory, dealers] = await Promise.all([
    Promise.race([
      expired,
      readInventory(credential.token, deadline)
        .then(inventoryFromV2)
        .catch(() => null),
    ]),
    Promise.race([expired, readDealers(project.id, deadline).catch(() => null)]),
  ])
  if (signal.aborted || (!inventory && !dealers)) return null
  return {
    source: 'Handlarbörsen',
    inventory,
    dealers,
    partial: !inventory || !dealers || Object.values(inventory).includes(null),
  }
}
