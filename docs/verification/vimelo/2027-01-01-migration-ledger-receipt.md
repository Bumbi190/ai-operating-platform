# VIMELO collaboration production migration receipt — 2027-01-01

Following explicit owner approval, the parent operator independently reviewed the exact SQL and applied the three migrations in order with all feature flags off. This commit performs source-only canonical reconciliation, not database replay.

| Actual ledger version | Name | LF SHA-256 |
| --- | --- | --- |
| 20270101093124 | vimelo_weekly_leads | 6a79bc22550f36b3bd29c6104ee4029d4cd0cf8a230d0aa2928d0dd6a3632d0d |
| 20270101093133 | vimelo_scoped_access | 0283101a84b108f559594e7f41cbae111cc805aa4335c580cb372c767a01c2d5 |
| 20270101093141 | vimelo_scoped_weekly_integration | 62ab4bd0f2c55088f0c1387e4f94904e403b36e899a57a011101451fcc73a12c |

Canonical files are apps/web/supabase/migrations/<version>_<name>.sql. The local SHA-256 values were checked against the reviewed LF SQL before registration. The parent operator's read-only verification confirmed all six new tables have RLS and FORCE RLS, anon/authenticated have no table read/insert, service_role has no DELETE, all 29 inspected functions are SECURITY INVOKER, anon/authenticated have no EXECUTE, and service_role can execute all 29. No lead or guest rows existed at that verification. No new accounts, invites, recipients, or real lead data were created.

Guard counts: canonical 193→196, enforced 179→182; frozen grandfathered 14 and legacy-only 30 remain unchanged. No override or grandfathering. Registration did not apply or repair any migration, mutate the ledger, change a flag, deploy, or grant access. Application deployment, flag enablement, and actual invite delivery follow the independently approved staged release plan.
