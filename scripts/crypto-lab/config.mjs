// OMNIRA CRYPTO LAB — paper-only. No exchange credentials or order endpoints.
import os from 'node:os'
import path from 'node:path'

export const POLICY = Object.freeze({
  mode: 'PAPER_ONLY',
  currency: 'USD',
  initialCash: 10_000,
  symbols: Object.freeze([
    Object.freeze({ symbol: 'BTC/USD', krakenPair: 'XBTUSD' }),
    Object.freeze({ symbol: 'ETH/USD', krakenPair: 'ETHUSD' }),
  ]),
  intervalMinutes: 60,
  // Conservative assumptions for forward paper execution, not exchange quotes.
  feeRate: 0.0025,
  slippageRate: 0.001,
  maxSpreadRate: 0.0075,
  riskPerTrade: 0.005,
  maxCapitalPerTrade: 0.15,
  maxOpenPositions: 2,
  dailyLossLimit: 0.02,
  maxTotalDrawdown: 0.10,
  minCandles: 45,
  maxCandleAgeMs: 150 * 60_000,
  minOrderUsd: 20,
  minStopFraction: 0.006,
  maxStopFraction: 0.06,
  rewardMultiple: 2,
})
export const STATE_DIR = process.env.OMNIRA_CRYPTO_LAB_DIR
  ? path.resolve(process.env.OMNIRA_CRYPTO_LAB_DIR)
  : path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'Omnira', 'CryptoLab')
export const STATE_PATH = path.join(STATE_DIR, 'paper-state-v1.json')
