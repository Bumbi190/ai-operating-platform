# Omnira Crypto Lab — paper-only phased delivery (2026-11-13)

## Explicit scope
- Separate from Axel / futures / Rithmic / other trading branches and positions.
- No exchange account, real asset, leverage, credential, paid data plan, subscription, trade submission or live execution.
- Baseline is the snapshot of `origin/main` at `d485a76` on isolated branch `codex/crypto-lab-paper-20261113`.
- New path: `scripts/crypto-lab/`; Omnira read-only route `/crypto-lab`. No 3D changes before month-long forward test.
- All analytics agents are deterministic signal evaluators, not LLMs. Risk Desk and execution authority are non-AI, deterministic, independent.
- Not part of the established canonical futures/Axel execution path. No import or reuse of order authority.

## Gates / definition of done

| Etapp | Definition of done (must be observed, not claimed) | State 2026-11-13 |
|---|---|---|
| 1. Separation | Clean worktree, pinned base and no edits to Axel/main/existing working trees; mode PAPER_ONLY | Passed local |
| 2. Feed | BTC/USD and ETH/USD 60-min closed Kraken candles + live bid/ask; reject stale, gaps, upside-down spread and unfinished bars | Passed local / Kraken live smoke |
| 3. Analysis | Explainable trend, 20-bar breakout, RSI/volume momentum, ATR volatility and independent Risk Desk; record signals and versions | Passed local unit tests, NOT an LLM deployment |
| 4. Risk | <=0.5% modeled risk/trade, <=15% equity allocation per trade, <=2 positions, <=2% daily loss, <=10% peak DD, fee/slippage, no leverage, stop/target, hard halt | Passed local unit tests; not a substitute for exchange stops |
| 5. Paper runner | Virtual $10,000 USD, persistent paper ledger, no duplicate candle entries, atomic writes, hashed journal, fail-closed feed, hourly Windows task, multi-run verification | Passed local: manual scheduler invocation returned 0; Windows task hourly from 18:05 on 2026-11-13 for 35 days |
| 6. Omnira UI | Authorized Omnira user can access /crypto-lab in verified local Next server; status, agents, positions, PnL, journal; never fake cloud data | Source, TypeScript check and isolated server-component HTML render smoke passed; authenticated browser smoke and cloud persistence still pending |
| 7. Forward test | 30 days paper runtime, uptime and quality audit, no changes to strategy during measured baseline; real costs modeled; report drawdown, net PnL, no-trade windows, signal distribution | Not started as a completed measurement |
| 8. Office & comparison | Add separate Crypto Lab wing next to Axel room, compare returns on capital, drawdown, Sharpe-like metrics and observation windows, highlight incomparable instruments/time horizons | Deferred |
| 9. Any real money | New explicit written approval after 30-day assessment + legal/security/exchange review; broker credential compartment, small-size live gate | PROHIBITED under this authorization |

## Paper policy v1
- Market: Kraken public read-only REST OHLC + ticker; BTC/USD + ETH/USD.
- Cycle: 1-hour latest *closed* candle, one paper entry evaluation per candle per asset. Current observed ticker ask/bid for entry/exits. No historical replay disguised as forward trading.
- Entry requires trend up, momentum or breakout confirmation, volatility within bounds.
- No short selling, futures, margin or leverage.
- Conservative assumed fee 0.25% each side, 0.10% slippage each side, max spread 0.75%.
- Risk per trade <= 0.5% of modeled equity including modeled fees and slippage; gross cost <=15% of equity.
- Stop 2*ATR clamped 0.6–6%, target twice initial risk distance. If a completed later candle touched stop, use conservative stop-priced exit even if quote recovered; for target require a current bid above target.
- Kill switch applies to opening positions. Existing open paper positions still get reviewed for exits. Manual halt is persistent, and automatic risk halts require separate review (resume command rejects them).
- Local file in `%LOCALAPPDATA%\Omnira\CryptoLab\paper-state-v1.json`; task log `runner-log.jsonl`; an append-style chained event array is stored inside each atomic ledger snapshot. This is not a broker-grade audit system and not disaster-recoverable storage.

## Running locally (Windows Node 22+)
From repo root:
```powershell
node --test scripts/crypto-lab/crypto-lab.test.mjs
node scripts/crypto-lab/cli.mjs status
node scripts/crypto-lab/cli.mjs tick
node scripts/crypto-lab/cli.mjs verify
node scripts/crypto-lab/cli.mjs report
node scripts/crypto-lab/cli.mjs halt
node scripts/crypto-lab/cli.mjs resume
```
- `status` and `report` are read-only, `tick` fetches public market data and simulates paper decisions.
- `halt` turns off future paper entries. It does NOT send an order or close a broker position.
- Scheduler: Windows Task Scheduler `OmniraCryptoLabPaper` invokes `node scripts/crypto-lab/scheduled.mjs` hourly (35-day repetition window).
- The task can only run when the user's Windows session/device is available under the chosen settings. A sleeping/offline computer leads to missed cycles. The dashboard must flag stale data.
- Never switch from `PAPER_ONLY` or add private Kraken/broker endpoints under this roadmap.
- Deleting/resetting the local ledger discards forward-test evidence. Never reset it during the 30-day baseline.
- Before production/cloud deployment: design private Supabase tables, RLS and owner access; verify migrations against current database; do not store or expose local ledger over public APIs.

## Verification and caveats
- Tests are deterministic and run without credentials or network.
- Live market smoke uses unauthenticated REST; a successful smoke is not a reliability SLA.
- 1-hour sampling is not a real exchange stop order. Gap losses can exceed the modeled risk.
- Synthetic backtest results and the 30-day paper sample cannot establish profitability.
- Initial run recorded WAIT for both BTC and ETH; correct behavior is to not trade when consensus fails.
- Costs: no new subscriptions, external trading/API purchases, billing configuration or production deployment.
