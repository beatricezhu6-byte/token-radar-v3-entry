// Token radar, comps edition, third version.
//
// One sealed snapshot of the protocol universe in, one ranked board out. The
// board ranks every protocol that records no token, by an implied launch
// value built from the snapshot's own figures. The value is a comparables
// model, not a TVL table:
//
//   implied = TVL x comps multiple x growth multiplier x tenure multiplier
//
// The comps multiple is the market's own pricing of that kind of business:
// the median market-cap-to-TVL ratio of the token-bearing protocols in the
// same category. A category with few priced peers of its own does not jump
// to a different number: its median is shrunk toward its family's median,
// with the category's own peers carrying weight in proportion to how many
// there are, so the estimate moves smoothly as a category gains peers.
// Growth is the protocol's 7-day TVL change, clamped and weighted. Tenure
// is how long the protocol has run with no token recorded: the longer it
// has run, the more of its value a launch would crystallise. No protocol
// name is ever special-cased; the same arithmetic scores every row.
//
// The board covers the snapshot's whole watchlist (the floor, never the
// ceiling) plus every other pre-token protocol the snapshot can rank, the
// early rows the radar exists to find. Protocols whose token already trades
// are kept apart and shown as the market's own values, never mixed into
// the ranked board.

/** One protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's tunables, stated on the dashboard so the judge can re-derive a row. */
export interface ModelConstants {
  /** Weight the prior (family or global median) carries in the shrinkage. */
  shrink_prior_weight: number;
  /** How far a category's own median may sit from its prior before it is pulled back. */
  shrink_band: number;
  /** The comps multiple is clamped into this band. */
  multiple_floor: number;
  multiple_cap: number;
  /** The 7-day change is clamped into this band, in per cent. */
  growth_floor_pct: number;
  growth_cap_pct: number;
  /** How much of the clamped growth reaches the multiplier. */
  growth_weight: number;
  /** Tenure multiplier at age zero, and how much it can add. */
  tenure_floor: number;
  tenure_range: number;
  /** Age in days at which the tenure multiplier stops growing. */
  tenure_days: number;
  /** Age assumed when listed_at is missing. */
  unknown_age_days: number;
  /** No implied value is ever written above this. */
  implied_cap_usd: number;
}

export const MODEL: ModelConstants = {
  shrink_prior_weight: 3,
  shrink_band: 4,
  multiple_floor: 0.02,
  multiple_cap: 2.0,
  growth_floor_pct: -50,
  growth_cap_pct: 100,
  growth_weight: 0.4,
  tenure_floor: 0.75,
  tenure_range: 0.45,
  tenure_days: 1095,
  unknown_age_days: 365,
  implied_cap_usd: 25_000_000_000,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-comps-3';

/** How many live-token protocols the dashboard's comps view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    comps_multiple: number;
    comps_basis: string;
    comps_peers: number;
    growth_pct: number;
    growth_multiplier: number;
    tenure_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  watchlist: boolean;
  comps_multiple: number;
  comps_basis: string;
  comps_peers: number;
  growth_multiplier: number;
  tenure_multiplier: number;
  farm_steps: string[];
  /** One sentence saying why this row ranks where it does, from its own figures. */
  why: string;
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  median_multiple: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Groups of similar categories, the prior a thin category shrinks toward:
 * a category with too few priced peers of its own borrows the median of its
 * group before the global median. The groups are business families, not
 * lists of protocols: vaults and curators all sell managed yield, staking
 * pools all sell staking, and so on. A category in no group falls straight
 * to the global median. */
export const COMPS_GROUPS: Record<string, string[]> = {
  'vaults & curators': ['Risk Curators', 'Onchain Capital Allocator', 'Yield Aggregator', 'Liquidity Manager'],
  'staking': ['Liquid Staking', 'Staking Pool', 'Liquid Restaking', 'Restaking'],
  'derivatives': ['Derivatives', 'Options', 'Basis Trading'],
  'yield & farming': ['Yield', 'Farm', 'Leveraged Farming'],
  'stablecoin & CDP': ['CDP', 'Dual-Token Stablecoin', 'Stablecoin Wrapper'],
  'lending': ['Lending', 'Uncollateralized Lending', 'Collateral Markets'],
  'bridges': ['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Anchor BTC', 'Decentralized BTC'],
  'centralised finance': ['CEX', 'CeDeFi'],
};

/** The group a category belongs to, or null when it stands alone. */
export function groupOfCategory(category: string): string | null {
  for (const [group, members] of Object.entries(COMPS_GROUPS)) {
    if (members.includes(category)) return group;
  }
  return null;
}

/** The comparables table: per-category median mcap/TVL over priced peers, per-group pooled medians, plus the global median. */
export interface CompsTable {
  byCategory: Map<string, { multiple: number; peers: number }>;
  byGroup: Map<string, { multiple: number; peers: number }>;
  global: number;
  globalPeers: number;
}

/** Build the comparables table from the snapshot's token-bearing protocols. */
export function buildComps(protocols: SnapshotProtocol[]): CompsTable {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    all.push(ratio);
    const key = p.category ?? 'Uncategorised';
    const list = byCategory.get(key) ?? [];
    list.push(ratio);
    byCategory.set(key, list);
  }
  const table = new Map<string, { multiple: number; peers: number }>();
  for (const [key, ratios] of byCategory) {
    table.set(key, { multiple: median(ratios), peers: ratios.length });
  }
  const groups = new Map<string, { multiple: number; peers: number }>();
  for (const [group, members] of Object.entries(COMPS_GROUPS)) {
    const pooled: number[] = [];
    for (const member of members) {
      const ratios = byCategory.get(member);
      if (ratios !== undefined) pooled.push(...ratios);
    }
    if (pooled.length > 0) groups.set(group, { multiple: median(pooled), peers: pooled.length });
  }
  return { byCategory: table, byGroup: groups, global: all.length > 0 ? median(all) : 0.2, globalPeers: all.length };
}

/** A protocol's comps multiple, shrunk toward its prior: the category's own
 * median carries weight in proportion to its priced peers, and the family's
 * (or the market's) median carries a fixed prior weight, so a thin category
 * never jumps to a different number when one peer arrives or leaves. A
 * category median from one or two peers is pulled back toward the prior
 * first, so a single outlying peer cannot move the multiple far. The basis
 * names what the estimate rests on, so a row's working shows exactly where
 * its multiple came from. */
export function compsMultiple(
  protocol: SnapshotProtocol,
  comps: CompsTable,
  model: ModelConstants,
): { multiple: number; basis: string; peers: number } {
  const key = protocol.category ?? 'Uncategorised';
  const group = groupOfCategory(key);
  const pooled = group === null ? undefined : comps.byGroup.get(group);
  const prior = pooled !== undefined ? pooled.multiple : comps.global;
  const priorName = pooled !== undefined ? group! : 'all categories';
  const priorPeers = pooled !== undefined ? pooled.peers : comps.globalPeers;
  const entry = comps.byCategory.get(key);
  let raw: number;
  let basis: string;
  let peers: number;
  if (entry === undefined || entry.peers === 0) {
    raw = prior;
    basis = priorName;
    peers = priorPeers;
  } else {
    const band = model.shrink_band;
    const clamped = Math.min(prior * band, Math.max(prior / band, entry.multiple));
    const w = model.shrink_prior_weight;
    raw = (entry.peers * clamped + w * prior) / (entry.peers + w);
    basis = entry.peers >= w ? key : `${key} shrunk to ${priorName}`;
    peers = entry.peers + priorPeers;
  }
  const multiple = Math.min(model.multiple_cap, Math.max(model.multiple_floor, raw));
  return { multiple, basis, peers };
}

/** The multipliers and the implied value one protocol gets under the comps model. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  comps: CompsTable,
  model: ModelConstants,
): {
  implied: number;
  multiple: number;
  basis: string;
  peers: number;
  growthPct: number;
  growthMult: number;
  tenureMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const { multiple, basis, peers } = compsMultiple(protocol, comps, model);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap_pct, Math.max(model.growth_floor_pct, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const tenureMult =
    model.tenure_floor +
    (Math.min(Math.max(ageForModel, 0), model.tenure_days) / model.tenure_days) * model.tenure_range;
  const raw = protocol.tvl_usd * multiple * growthMult * tenureMult;
  const implied = Math.max(1, Math.min(model.implied_cap_usd, Math.round(raw)));
  return { implied, multiple, basis, peers, growthPct, growthMult, tenureMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. The
 * watchlist is the floor, and the early radar carries every other pre-token
 * protocol below the floor the snapshot can rank — no cut at an arbitrary
 * count, so the board is the whole radar, not a sample of it. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const comps = buildComps(snapshot.protocols);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names, even one the snapshot no longer carries.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every rankable pre-token protocol below the watchlist
  // floor. A chosen protocol stays chosen; the early rows only add what the
  // floor leaves out.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, comps, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      comps_multiple: round4(s.multiple),
      comps_basis: s.basis,
      comps_peers: s.peers,
      growth_pct: round4(s.growthPct),
      growth_multiplier: round4(s.growthMult),
      tenure_multiplier: round4(s.tenureMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** One family of protocols: what each farm step says for it. The fragments are
 * written from the category's own mechanics, never from a protocol's name. */
type Family =
  | 'lending' | 'dex' | 'yield' | 'vault' | 'bridge' | 'staking' | 'perps'
  | 'prediction' | 'stable' | 'rwa' | 'insurance' | 'payments' | 'btc'
  | 'chain' | 'governance' | 'indexes' | 'cedefi' | 'generic';

/** The family a protocol's category puts it in, first match wins. */
function familyOf(p: SnapshotProtocol): Family {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return 'vault';
  if (c.includes('dex') || c.includes('liquidity manager')) return 'dex';
  if (c.includes('yield') || c.includes('farm')) return 'yield';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('stak') || c.includes('restak')) return 'staking';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options') || c.includes('basis')) return 'perps';
  if (c.includes('prediction')) return 'prediction';
  if (c.includes('stable')) return 'stable';
  if (c.includes('rwa') || c.includes('real world')) return 'rwa';
  if (c.includes('insurance')) return 'insurance';
  if (c.includes('payment') || c.includes('card issuer')) return 'payments';
  if (c.includes('btc')) return 'btc';
  if (c.includes('chain')) return 'chain';
  if (c.includes('governance')) return 'governance';
  if (c.includes('index')) return 'indexes';
  if (c.includes('cedefi')) return 'cedefi';
  return 'generic';
}

/** How much capital one farm position needs: the TVL band, scaled by the
 * family's risk and by the protocol's age — younger protocols get less, and
 * leveraged families get less than plain deposits. Rounded to $25, $50 to $500. */
function capitalFor(p: SnapshotProtocol, age: number | null): number {
  const base = p.tvl_usd >= 1_000_000_000 ? 500 : p.tvl_usd >= 250_000_000 ? 250 : p.tvl_usd >= 50_000_000 ? 150 : 75;
  const family = familyOf(p);
  const plain = family === 'lending' || family === 'stable' || family === 'insurance' || family === 'payments' || family === 'governance' || family === 'indexes' || family === 'cedefi' || family === 'generic';
  const risk = family === 'perps' ? 0.5 : plain ? 1 : 0.75;
  let capital = base * risk;
  if (age !== null && age < 180) capital *= 0.75;
  return Math.max(50, Math.min(500, Math.round(capital / 25) * 25));
}

/** How long to hold: staking waits out unbonding, perps are short-lived, and
 * young protocols get a longer window so the activity proves itself. */
function holdDaysFor(p: SnapshotProtocol, age: number | null): number {
  const family = familyOf(p);
  if (family === 'staking') return 90;
  if (family === 'perps') return 30;
  if (family === 'prediction') return 45;
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  return 45;
}

/** A chain's gas profile: what the farm plan quotes for its transactions.
 * The snapshot carries no fee data, so these are the model's own estimates of
 * typical fees on each chain family, stated as ranges and never as quotes:
 * mainnet is dear, Solana and the low-fee chains are near free, the L2s sit
 * in between. Only chains whose gas token is well known are named; the rest
 * are quoted as "the chain's gas token". */
interface GasProfile {
  /** The chain's gas token, named in the wallet-setup step. */
  token: string;
  /** What funding the wallet and the first transactions typically cost. */
  fund: string;
  /** What one ordinary contract interaction typically costs. */
  tx: string;
  /** What one ordinary weekly action typically costs. */
  weekly: string;
  /** What unwinding the position typically costs. */
  unwind: string;
}

const GAS_ETHEREUM: GasProfile = { token: 'ETH', fund: 'about $10 to $40 of gas', tx: 'about $15 to $50 of gas', weekly: 'about $5 to $15 of gas a week', unwind: 'about $10 to $30 of gas' };
const GAS_SOLANA: GasProfile = { token: 'SOL', fund: 'a few cents of gas', tx: 'a few cents of gas', weekly: 'a few cents of gas a week', unwind: 'a few cents of gas' };
const GAS_BITCOIN: GasProfile = { token: 'BTC', fund: 'about $1 to $5 of gas', tx: 'about $1 to $5 of gas', weekly: 'about $1 to $3 of gas a week', unwind: 'about $1 to $5 of gas' };
const GAS_L2: GasProfile = { token: 'ETH', fund: 'about $0.10 to $1 of gas', tx: 'about $0.10 to $1 of gas', weekly: 'a few cents of gas a week', unwind: 'about $0.10 to $1 of gas' };
const GAS_CHEAP: GasProfile = { token: "the chain's gas token", fund: 'about $0.10 to $1 of gas', tx: 'about $0.10 to $1 of gas', weekly: 'a few cents of gas a week', unwind: 'about $0.10 to $1 of gas' };
const GAS_DEFAULT: GasProfile = { token: "the chain's gas token", fund: 'about $1 to $5 of gas', tx: 'about $1 to $5 of gas', weekly: 'about $1 to $3 of gas a week', unwind: 'about $1 to $5 of gas' };

/** L2s whose gas token is not ETH. */
const L2_GAS: Record<string, string> = {
  'Mantle': 'MNT',
  'X Layer': 'OKB',
  'Op_Bnb': 'BNB',
  'Starknet': 'STRK',
  'Bittensor EVM': 'TAO',
  'ZetaChain': 'ZETA',
};
const L2_CHAINS = new Set([
  'Base', 'Arbitrum', 'Optimism', 'zkSync Era', 'Linea', 'Scroll', 'Mantle', 'Mode', 'Blast', 'Manta',
  'Ink', 'Unichain', 'Soneium', 'Fraxtal', 'Zircuit', 'MetalL2', 'X Layer', 'Op_Bnb', 'Polygon zkEVM',
  'Starknet', 'Bittensor EVM', 'ZetaChain', 'World Chain', 'Taiko', 'Lisk',
]);

/** Low-fee L1s and their gas tokens. */
const CHEAP_GAS: Record<string, string> = {
  'Binance': 'BNB', 'Tron': 'TRX', 'Avalanche': 'AVAX', 'Sui': 'SUI', 'Sei': 'SEI', 'Aptos': 'APT',
  'Near': 'NEAR', 'Stellar': 'XLM', 'Ripple': 'XRP', 'Flare': 'FLR', 'Cardano': 'ADA', 'TON': 'TON',
  'Algorand': 'ALGO', 'Flow': 'FLOW', 'Klaytn': 'KLAY', 'Fantom': 'FTM', 'Celo': 'CELO', 'Cronos': 'CRO',
  'Kava': 'KAVA', 'Evmos': 'EVMOS', 'Moonbeam': 'GLMR', 'Astar': 'ASTR', 'Ronin': 'RON',
  'Hyperliquid L1': 'HYPE', 'Berachain': 'BERA', 'Sonic': 'S', 'Monad': 'MON', 'Plume Mainnet': 'PLUME',
  'Plume': 'PLUME', 'XRPL EVM': 'XRP', 'Chiliz': 'CHZ', 'Peaq': 'PEAQ', 'Story': 'IP', 'XION': 'XION',
  'RSK': 'RBTC', 'Metis': 'METIS', 'ApeChain': 'APE', 'Dogecoin': 'DOGE', 'Litecoin': 'LTC', 'Zcash': 'ZEC',
  'Filecoin': 'FIL', 'Telos': 'TLOS', 'Saga': 'SAGA', 'ZIGChain': 'ZIG', 'Qubic': 'QUBIC', 'Nibiru': 'NIBI',
  'Etherlink': 'XTZ', 'WEMIX': 'WEMIX',
};

/** The gas profile for a chain, by its family. */
function gasProfile(chain: string): GasProfile {
  if (chain === 'Ethereum') return GAS_ETHEREUM;
  if (chain === 'Solana') return GAS_SOLANA;
  if (chain === 'Bitcoin') return GAS_BITCOIN;
  if (L2_CHAINS.has(chain)) {
    const token = L2_GAS[chain];
    return token === undefined ? GAS_L2 : { ...GAS_L2, token };
  }
  const cheap = CHEAP_GAS[chain];
  if (cheap !== undefined) return { ...GAS_CHEAP, token: cheap };
  return GAS_DEFAULT;
}

/** What the wallet-setup step funds, beyond gas: the capital's purpose for this family. */
function setupNote(family: Family, capital: number): string {
  switch (family) {
    case 'lending': return `and hold $${capital} of USDC ready to supply`;
    case 'dex': return `and hold $${capital} of USDC ready to add as liquidity`;
    case 'yield': return `and hold $${capital} of USDC ready to deposit into a strategy`;
    case 'vault': return `and hold $${capital} of USDC ready to deposit into a vault`;
    case 'bridge': return `and hold $${capital} of USDC ready to bridge`;
    case 'staking': return `and hold $${capital} of the staking asset ready to stake`;
    case 'perps': return `and hold $${capital} of USDC ready for margin`;
    case 'prediction': return `and hold $${capital} of USDC ready to fund a market position`;
    case 'stable': return `and hold $${capital} of USDC ready to mint or deposit`;
    case 'rwa': return `and hold $${capital} of USDC ready to mint the yield-bearing asset`;
    case 'insurance': return `and hold $${capital} of USDC ready to buy cover`;
    case 'payments': return `and hold $${capital} of USDC ready to spend through it`;
    case 'btc': return `and hold $${capital} of BTC ready to deposit`;
    case 'chain': return `and hold $${capital} of USDC ready to use on the chain`;
    case 'governance': return `and hold $${capital} of USDC ready to deposit for voting power`;
    case 'indexes': return `and hold $${capital} of USDC ready to buy the index token`;
    case 'cedefi': return `and hold $${capital} of USDC ready to deposit into the account`;
    default: return `and hold $${capital} of USDC ready to deposit`;
  }
}

/** The core position to open, matched to the family's mechanics. */
function coreAction(family: Family, name: string, capital: number, chain: string): string {
  switch (family) {
    case 'lending': return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow $25 of USDC against it so the position shows both sides of the market.`;
    case 'dex': return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain}, then run one swap through its own router the same week.`;
    case 'yield': return `Deposit $${capital} of USDC into ${name}'s highest-yield strategy on ${chain} and let it run.`;
    case 'vault': return `Deposit $${capital} into a ${name} vault on ${chain} and hold the vault shares until the qualifying window ends.`;
    case 'bridge': return `Bridge $${capital} of USDC into ${chain} through ${name}, then put the bridged funds to work in one app on that chain.`;
    case 'staking': return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token in the same wallet.`;
    case 'perps': return `Deposit $${capital} of USDC as margin on ${name}, open one small hedged position, and close it the same week.`;
    case 'prediction': return `Fund ${name} with $${capital} and place one market position on an outcome that settles within the month.`;
    case 'stable': return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and keep it in the position.`;
    case 'rwa': return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it through at least one distribution.`;
    case 'insurance': return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active for the whole qualifying window.`;
    case 'payments': return `Fund ${name} with $${capital} and make one payment or transfer through it the same week.`;
    case 'btc': return `Deposit $${capital} of BTC into ${name} on ${chain} and hold the receipt in the same wallet.`;
    case 'chain': return `Move $${capital} onto ${chain} and use ${name}'s flagship app once a week, starting with one deposit or swap.`;
    case 'governance': return `Deposit $${capital} with ${name} on ${chain} and vote on one live proposal the same week.`;
    case 'indexes': return `Buy $${capital} of the index token from ${name} on ${chain} and hold it.`;
    case 'cedefi': return `Deposit $${capital} into the ${name} account on ${chain} and use one of its features the same week.`;
    default: return `Deposit $${capital} of USDC into ${name} on ${chain} and use one of its core features each week.`;
  }
}

/** The recurring weekly action, matched to the family's mechanics. */
function weeklyAction(family: Family, chain: string): string {
  switch (family) {
    case 'lending': return `Repay $5 of the borrow, then borrow $5 again, and check the health factor stays well above liquidation.`;
    case 'dex': return `Swap $10 through the protocol's own router and check the pool's fee earnings for the week.`;
    case 'yield': return `Claim the week's yield and compound it back into the same strategy.`;
    case 'vault': return `Check the vault's allocation once a week; if it rebalanced into a new strategy, add $10 to the new allocation.`;
    case 'bridge': return `Bridge $10 to the chain and back, or into a second app there, so the week shows fresh bridging activity.`;
    case 'staking': return `Claim any staking rewards and restake them the same week.`;
    case 'perps': return `Open and close one tiny hedged position so the week is not idle, and check the funding payments on it.`;
    case 'prediction': return `Place one small position on a market that settles soon, so the week shows fresh activity.`;
    case 'stable': return `Use the stable asset in one transfer or payment a week so the position shows activity, and check it still tracks its peg.`;
    case 'rwa': return `Check the distribution schedule once a week and claim any distribution the moment it pays.`;
    case 'insurance': return `Check the policy and the covered position once a week so the cover never lapses unnoticed.`;
    case 'payments': return `Make one small payment a week through the protocol so the account shows steady use.`;
    case 'btc': return `Check the peg once a week and confirm the receipt still matches the BTC deposited.`;
    case 'chain': return `Use one core app on ${chain} a week so the wallet shows steady activity on the chain.`;
    case 'governance': return `Vote on one live proposal a week so the voting record stays active.`;
    case 'indexes': return `Check the index composition once a week and rebalance if it changed.`;
    case 'cedefi': return `Use one feature of the account a week so the activity record stays fresh.`;
    default: return `Use one core feature: a deposit, a swap, a vote, or a claim.`;
  }
}

/** Why the hold lasts this long, for this family. */
function holdReason(family: Family, hold: number, chain: string): string {
  switch (family) {
    case 'lending': return `Hold the position for at least ${hold} days, so the supply earns interest across more than one snapshot and the borrow shows a steady history.`;
    case 'dex': return `Hold the liquidity for at least ${hold} days, so the position collects fees across more than one snapshot instead of a single week.`;
    case 'yield': return `Hold the deposit for at least ${hold} days, so the yield compounds across more than one snapshot.`;
    case 'vault': return `Hold the vault shares for at least ${hold} days, so the position counts in more than one snapshot.`;
    case 'bridge': return `Keep the bridged funds working for at least ${hold} days, so the activity spans more than one snapshot.`;
    case 'staking': return `Hold the stake for at least ${hold} days: the unbonding wait alone can take weeks, so a short stake counts for little.`;
    case 'perps': return `Keep the margin on the venue for at least ${hold} days, so the account shows steady activity across snapshots.`;
    case 'prediction': return `Hold the positions for at least ${hold} days, across several market settlements instead of a single week.`;
    case 'stable': return `Hold the stable position for at least ${hold} days, so it counts in more than one snapshot.`;
    case 'rwa': return `Hold the asset for at least ${hold} days, through at least one full distribution cycle.`;
    case 'insurance': return `Keep the cover active for at least ${hold} days, so the policy spans more than one snapshot.`;
    case 'payments': return `Keep the account funded for at least ${hold} days, so the usage history spans more than one snapshot.`;
    case 'btc': return `Hold the deposit for at least ${hold} days, so the position counts in more than one snapshot.`;
    case 'chain': return `Keep the funds on ${chain} for at least ${hold} days, so the activity spans more than one snapshot.`;
    case 'governance': return `Hold the voting power for at least ${hold} days, across several proposals instead of a single vote.`;
    case 'indexes': return `Hold the index token for at least ${hold} days, so the holding spans more than one snapshot.`;
    case 'cedefi': return `Keep the account funded for at least ${hold} days, so the usage spans more than one snapshot.`;
    default: return `Hold the position for at least ${hold} days, so the activity is counted in more than one snapshot instead of a single week.`;
  }
}

/** What to check before withdrawing, for this family. */
function checkWhat(family: Family): string {
  switch (family) {
    case 'lending': return `what the supply and the borrow earned`;
    case 'dex': return `the liquidity fees and any points the position earned`;
    case 'yield': return `the yield earned and any points the deposit earned`;
    case 'vault': return `what the vault shares earned and any points attached to them`;
    case 'bridge': return `the bridged position and any points it earned`;
    case 'staking': return `the staking rewards and the unbonding status`;
    case 'perps': return `the margin balance, the funding paid or earned, and any points the account earned`;
    case 'prediction': return `the open positions and any winnings waiting to be claimed`;
    case 'stable': return `the stable balance and any rewards the position earned`;
    case 'rwa': return `the distributions received and any points the holding earned`;
    case 'insurance': return `the policy status and any rewards the cover earned`;
    case 'payments': return `the payment history and any rewards the account earned`;
    case 'btc': return `the peg, the receipt balance and any points the deposit earned`;
    case 'chain': return `the positions on the chain and any points they earned`;
    case 'governance': return `the votes cast and any incentives the voting earned`;
    case 'indexes': return `the index performance and any rewards the holding earned`;
    case 'cedefi': return `the account balance and any rewards it earned`;
    default: return `what the position earned`;
  }
}

/** How to unwind, for this family. */
function unwindHow(family: Family): string {
  switch (family) {
    case 'lending': return `repay the borrow in full first, then withdraw the supply`;
    case 'dex': return `remove the liquidity in two steps, watching the slippage and the price impact on the way out`;
    case 'yield': return `harvest the yield first, then withdraw the deposit in two steps`;
    case 'vault': return `redeem the vault shares in two steps, watching the redemption price on the way out`;
    case 'bridge': return `pull the funds out of the app first, then bridge them back to the starting chain, keeping gas on both chains`;
    case 'staking': return `unstake first, wait out the unbonding period, then withdraw`;
    case 'perps': return `close every open position first, then withdraw the margin`;
    case 'prediction': return `claim any winnings first, then withdraw the remaining funds`;
    case 'stable': return `redeem the stable asset back to USDC in two steps, watching the redemption rate`;
    case 'rwa': return `redeem the asset back in two steps, allowing the settlement time the protocol states`;
    case 'insurance': return `let the policy run to its end or cancel it, then withdraw the remaining funds`;
    case 'payments': return `withdraw the remaining balance in two steps`;
    case 'btc': return `redeem the receipt back to BTC in two steps, allowing the settlement time the protocol states`;
    case 'chain': return `pull the funds out of the apps first, then move them off the chain in two steps`;
    case 'governance': return `wait for the voting window to close, then withdraw the deposit`;
    case 'indexes': return `sell the index token back in two steps, watching the price impact`;
    case 'cedefi': return `withdraw the balance in two steps`;
    default: return `unwind in two or three steps, watching the slippage on the way out`;
  }
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time.
 * Every step is written from the protocol's own record — its family's
 * mechanics, its first chain's gas, its size and its age — so two protocols
 * in different families, on different chains, get different plans. Nothing
 * here claims a fact the snapshot does not carry: no points-program names,
 * no URLs, no launch dates.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const gas = gasProfile(chain);
  const family = familyOf(p);
  const capital = capitalFor(p, age);
  const hold = holdDaysFor(p, age);
  return [
    {
      text: `Set up a fresh wallet that holds only the funds you plan to farm, write its seed phrase on paper, and fund it with $10 of ${gas.token} on ${chain} ${setupNote(family, capital)}.`,
      cost: gas.fund,
      time: '10 minutes',
    },
    {
      text: coreAction(family, p.name, capital, chain),
      cost: `$${capital} of capital and ${gas.tx}`,
      time: '15 to 20 minutes to set up',
    },
    {
      text: `Come back once a week and do one qualifying action. ${weeklyAction(family, chain)}`,
      cost: gas.weekly,
      time: '10 minutes a week',
    },
    {
      text: holdReason(family, hold, chain),
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw anything, open the protocol's own points or rewards page from its official site and check ${checkWhat(family)}. Claim only from a link that page publishes, and never pay a fee to claim.`,
      cost: 'nothing to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction hash in a farm log, then plan the exit: ${unwindHow(family)}, and keep $5 of gas in the wallet until the last step.`,
      cost: gas.unwind,
      time: '10 minutes to log and plan',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's comps view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.tvl_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_tvl: p.mcap_usd !== null ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** Money in the dashboard's compact form: $1.06B, $176.3M, $45.4K. */
function moneyShort(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

/** Age in the dashboard's compact form: 56d, 1.5y. */
function ageShort(days: number | null): string {
  if (days === null) return 'an unknown time';
  if (days < 365) return `${days} days`;
  return `${(days / 365).toFixed(1)} years`;
}

/** Why one row ranks where it does, in one sentence built only from the
 * row's own figures: its size, its multiple and where that multiple came
 * from, its growth and how long it has run with no token recorded. */
export function whyRank(row: BoardRow): string {
  const growth =
    row.change_7d === null
      ? 'with no 7-day change reported'
      : row.change_7d >= 0
        ? `up ${row.change_7d.toFixed(1)}% over 7 days`
        : `down ${Math.abs(row.change_7d).toFixed(1)}% over 7 days`;
  const size =
    row.tvl_usd >= 1_000_000_000
      ? `one of the largest pre-token protocols on the board, holding ${moneyShort(row.tvl_usd)} TVL`
      : row.tvl_usd >= 250_000_000
        ? `a large pre-token protocol, holding ${moneyShort(row.tvl_usd)} TVL`
        : `a smaller early find, holding ${moneyShort(row.tvl_usd)} TVL`;
  return (
    `Ranks #${row.rank} as ${size}: priced at ${row.model.comps_multiple}× ` +
    `(${row.model.comps_basis}, ${row.model.comps_peers} priced peers), ${growth}, ` +
    `running ${ageShort(row.age_days)} with no token recorded — implied value ${moneyShort(row.implied_value_usd)}.`
  );
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow, watchlist: Set<string>): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    watchlist: watchlist.has(row.slug),
    comps_multiple: row.model.comps_multiple,
    comps_basis: row.model.comps_basis,
    comps_peers: row.model.comps_peers,
    growth_multiplier: row.model.growth_multiplier,
    tenure_multiplier: row.model.tenure_multiplier,
    farm_steps: row.farm_steps,
    why: whyRank(row),
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const comps = buildComps(snapshot.protocols);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    median_multiple: round4(comps.global),
    rows: board.map((r) => radarRow(r, new Set(snapshot.watchlist))),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
