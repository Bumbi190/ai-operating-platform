# Agent Studio — initial native overview (2026-12-31)

The authenticated route `/organisation/agent-studio` reuses the platform layout, real OmniraMark and existing display tokens. Entry is from the existing Organisation page; the Organisation model and Office remain unchanged.

## Read-only evidence boundary

- Session identity comes from `auth.getUser()`, not URL or request data.
- The owner allowlist from `getAllowedProjectIds` is compared with a direct, paginated owner-filtered projects read. The canonical project lifecycle helper is used (missing relation follows the existing active default); invalid lifecycle or conflicting scope fails closed. After all aggregate reads, the full owner allowlist and paginated ownership/lifecycle registry are independently read again. An added, removed, transferred or lifecycle-changed project invalidates the entire result before serialization. This recheck is not a transactional snapshot; it detects observed drift, but cannot eliminate every TOCTOU scenario. Stronger transactional/RLS guarantees are a separate step.
- Registry queries cover only the verified active project IDs. Active workflow membership requires workflows.active=true and is a real `workflows.steps[].agent_id` link within that project. Running assignments require a real running run, its same-project workflow record and a valid immutable `steps_snapshot` naming the registered agent. This verifies a run connection, not presence, current step or actual execution of an agent.
- No active run link on complete evidence is "Ingen verifierad pågående körning" for an agent with an active workflow, or "Inget verifierat uppdrag" for an agent without one; incomplete, malformed or failed evidence is "Aktivitet okänd". A marketing run without a workflow is not agent evidence. Unknown counts are not converted to zero. The visible source line contains the request check timestamp (Swedish Stockholm time), not a claim of continuous sync. No model calls, writes, new grants, browser persistence, or migrations.
- Avatar identity is a deterministic original SVG-style visual derived solely from the immutable registry ID, not model, task, project label, or inferred skill. Version 1 is visual only, not a durable authorization or character asset assignment.

## Next phase: not part of this candidate

The existing Unreal Office `lib/atlas/campus/verified-agent-binding.ts` currently returns the hardcoded Pling character with approved voice and no public 3D binding, execution status unverified. Do not reinterpret it as a generic character registry or change it in this read-only release. An Office phase requires a reviewed/versioned per-agent identity mapping and asset/voice approval, a same-owner/same-project binding, explicit runtime readiness/source provenance and authorized review. Keep private registry IDs and data out of the public Unreal scene. Visual identity must remain stable through renames and project-list changes.

A separate proposal feed should read verified Dot/Atlas review records, not generate a sample proposal or ask André to fill an agent form. Creation, permissions, model selection, budget and execution remain under existing governed approvals. No new approval actions exist in this candidate.

Testing is local. The offline render fixture uses visibly synthetic data and real component markup/CSS; it is not an authenticated production-data proof. A deployment review should verify the actual authenticated entry, ownership, live registry visibility, app layout, Office and existing navigation without running jobs.
