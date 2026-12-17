# Fault Lines

**Who on your watchlist is inside a DeFi protocol, how much of their own money that is, and who can still be drained if it breaks.**

**Live: [fault-lines-radar.vercel.app](https://fault-lines-radar.vercel.app)**

The name: a fault line is where the ground cracks first. Fault Lines maps where your watchlist's money would crack if a protocol broke, before it does.

Wallets and explorers answer "what does this wallet hold?". Fault Lines answers the inverted question across many wallets at once: pick any app and see everyone on your list who is exposed to it, ranked by how much they stand to lose, with the approvals they could still be drained through. It's built on the [Zerion API](https://developers.zerion.io).

All five phases are built: the exposure map, the what-if drill, the wallet view, hack detection with alerts, the protocol security layer with protocol leads, the BD pipeline with on-chain follow-up nudges, and the showcase (a public contagion report and a guided demo) (see [Roadmap](#roadmap)).

---

## What it does

| Screen | Question it answers |
|---|---|
| **Dashboard** (`/`, the home page) | The whole picture at a glance, on frosted-glass cards: a gauge of watched-money risk (protocol risk weighted by money held), coverage rings (wallets scanned, money rated, contracts read, exploit watch, fresh scans), a risk × exposure scatter, the largest exposures, money by chain and position type, who can upgrade the contracts, detection state, the pipeline funnel and the Zerion quota. Cached data only. |
| **Today** (`/today`) | What needs you now, from every part of the app in one ranked list: incidents on the map, hacks touching it, pipeline moments (an incident follow-up, a wallet acting on your warning, a follow-up due), single-key contracts, high-risk protocols and concentrated treasuries. Chores such as stale scans are listed apart. Cached data only, no Zerion requests. |
| **Exposure map** (`/map`) | Where does the watched money sit, app by app, and which organisation has the largest share of its own money in each? |
| **What-if drill** (`/drill/<app>`) | If this app were drained right now, who on the list is hurt, how badly, and who still has live approvals to it? Ranked, with a score breakdown and a first message for each. |
| **Alerts** (`/alerts`) | Is an app on the map being exploited right now? Price and peg checks on each app's tokens, confirmed against DefiLlama's hack list, each alert linking to an incident drill. |
| **Protocol leads** (`/protocols`) | Which protocols put other teams' money at risk (a single key that can swap the code, a fresh upgrade, no audits, past hacks), ranked by that risk weighted by the watched money inside, each with a first message to the protocol's team. |
| **Pipeline** (`/pipeline`) | Who you're reaching, by stage, with what to do next first: an incident at their app, their wallet acting after your message, a quiet thread, a follow-up date. Reach and replies per incident. |
| **Contagion report** (`/report`, published at `/r/<id>`) | A public snapshot: where treasury money sits, the apps many treasuries share, concentration, who controls the contracts, the month's incidents. Publish freezes it under a permanent link with a ready-made post. |
| **Demo** (`/demo`) | A six-step walkthrough with what to show and say on each screen. |
| **Wallet view** (`/wallet/<address>`) | One wallet: its positions inside apps, every approval it has granted (confirmed live or revoked on-chain), and a fix list. |
| **Docs** (`/docs`) | How Fault Lines works (screens, how each score is built, detection rules, data sources and cost, limits), and a directory of every protocol on the map with its website, audits, GitHub, X and DefiLlama links from DefiLlama's listing, beside our own security finding. |
| **Watchlist** (`/watchlist`) | The wallets to watch, grouped by organisation. Add them by hand or import treasury wallets from DefiLlama's open-source adapters. |

### How it works

```
Watchlist ──► Scan (cached 24h) ──► Exposure map ──► What-if drill ──► Approvals, checked live ──► Score + first message
              Zerion: portfolio       (pure, no        (pure, no          Zerion: decoded approvals
              + app positions          API calls)       API calls)        + plain positions (prices)
                                                                          Public RPC: allowance, balance
```

1. **Scan.** For each watched wallet, Zerion's portfolio endpoint gives its total, and the positions endpoint (`filter[positions]=only_complex`) gives everything it holds inside apps, each labelled with the app (`dapp`). Results are cached for a day.
2. **Map.** Positions are summed per app across the list. Loans are left out, because debt isn't money at risk.
3. **Drill.** For one app, wallets are grouped by organisation and ranked by the share of their own money inside it.
4. **Approvals.** For each exposed wallet, Zerion's decoded transaction history (`filter[operation_types]=approve`) shows every approval given through that app: token, spender, when. History says an approval was given, not whether it still stands, so each one is checked on-chain (`allowance` and `balanceOf` over a public RPC node). "Pullable" is the smaller of the allowance and the wallet's balance, priced from Zerion.
5. **Score.** 0–100 from open approvals, share of their money, dollar size, how the money is exposed, and fit with your firm. Every point is shown. Protocol security arrives in Phase 3; until then its weight is left out and the rest scale up.
6. **First message.** A template that leads with the most useful fact (a live approval they can revoke in one transaction) and offers help. You edit and send it yourself.

### Detection (Phase 2)

```
Watched tokens ──► DefiLlama 5-min prices (Zerion as fallback) ──► assess against ETH ──► suspected alert ──► DefiLlama hack list ──► confirmed
(one or two per app)   + ETH's chart, once per run      (pure, tested)        (one per token a day)   (free, cached 30 min)   or unconfirmed after 3 days
```

1. **Watch tokens.** Each app on the map can have tokens watched: its own token (alert on a drop) or the receipt token depositors hold (alert when it leaves its $1 or 1 ETH peg). **Suggest tokens from DefiLlama** reads each top app's token from its DefiLlama listing; one Zerion lookup finds the token's price id.
2. **Check.** One run reads 12 hours of 5-minute prices for ETH and every watched token from DefiLlama's free price API, in a single request. Tokens DefiLlama doesn't price fall back to Zerion's day chart, at most once per `ZERION_FALLBACK_MINUTES` (default 60). A token down 25% in an hour and at least 20 points worse than ETH is a **suspected exploit**; 12% and 10 points is **watch**. A receipt token 3% under its peg, having been within 1% earlier that day, is suspected (a depeg that has lasted all day is old news, so only **watch**). Comparing with ETH keeps market-wide selloffs out.
3. **Confirm.** Every run compares open alerts with DefiLlama's hack list (by DefiLlama protocol id, then by name). A match marks the alert **confirmed** with the amount and technique; no match after 3 days marks it **unconfirmed**. Hacks listed in the last week of apps on the map open confirmed alerts directly, even with no price signal.
4. **Act.** Each alert links to the drill in incident mode: the same ranking of who is exposed, with an incident banner and first messages written for an attack in progress. The map gets a Health column.

Runs closer together than `DETECT_INTERVAL_MINUTES` (default 5) are skipped unless forced with **Check now**. Because DefiLlama prices are free, a scheduler can call every few minutes and an exploit shows up within minutes.

### Security layer (Phase 3)

```
Contracts of an app ──► proxy? implementation? ──► who can upgrade it ──► upgrade history ──► + DefiLlama ──► risk 0–100
Zerion pool_address        RPC storage slots          ProxyAdmin → owner →     Blockscout logs      audits, age,     (shown factor
on positions, approved     + Blockscout               key / Safe / timelock /                       past hacks        by factor)
spenders, or by hand                                   governor
```

1. **Find the contracts.** Where watched money sits: Zerion gives each position's `pool_address`. Plus the spenders wallets approved through the app (from Zerion's decoded approvals), plus any added by hand on the drill. Up to 6 per app, on the 10 chains we can read.
2. **Proxy or not.** The EIP-1967 and older ZeppelinOS storage slots, and Blockscout's proxy detection, say whether the code can be swapped. Clones and contracts without a standard proxy count as not upgradeable.
3. **Who can upgrade.** The admin is followed (admin slot, beacon, Aave-style `ADDRESSES_PROVIDER()`, `owner()`, `admin()`) until it is a plain key, a Safe (threshold and owners), a timelock (its delay), a governor or Aragon DAO, or contracts that own each other (a governance loop).
4. **Upgrade history** comes from Blockscout's logs (`Upgraded` events), since public RPC nodes only keep about a day.
5. **Track record** from DefiLlama: audits listed, time since listing, and the protocol's past hacks.
6. **Risk** is 0–100: who can change the code 35, past hacks 20, recent upgrades 15, audits 15, time live 10, verified source 5. What can't be read is left out and the rest scaled up. With no contracts read, the score rests on track record alone and is marked so. The risk also fills the protocol-security part of the fit score in drills.

Checks are kept for 7 days. They cost no Zerion requests. **Check protocol security** on the map checks the top 20 apps, and each drill has a **Check now** button.

### BD pipeline (Phase 4)

```
Drill / Protocol leads ──► Add to pipeline ──► Mark as sent ──► their wallets move ──► nudge: "they acted"
                                                                 Zerion webhook (live)
                                                                 or Check activity (on demand)
```

1. **Leads** come from a drill (an exposed organisation, with its wallets and the drafted message; from an incident drill it's tied to that alert) or from Protocol leads (a protocol's own team). Adding the same open lead twice returns the first.
2. **Stages:** to contact, contacted, replied, meeting, won, lost. Each lead keeps a contact, the message, a follow-up date and a timeline of messages sent, replies, notes and on-chain activity.
3. **On-chain activity** of a lead's wallets since first contact: revoked approvals, withdrawals from the app, other moves through it, and transfers over $50K out of the wallet. Debt-token burns are ignored. It arrives two ways:
   - **Zerion webhook** (`/api/webhooks/zerion`): Zerion posts new transactions as they are mined. Every delivery's RSA-SHA256 signature is checked against Zerion's certificate (on zerion.io only), and deliveries older than 10 minutes are refused. **Sync watched wallets** points the subscription at the wallets of the most recently active contacted leads, then fills any free slots (5 on the free plan) with the largest watched treasury wallets. A delivery for a watched treasury rescans it at once (at most once per 10 minutes), so its holdings update within about a minute of a transaction instead of at the next daily sweep. Each detection run renews the subscription when it's missing or expires within a day.
   - **Check activity** on a lead: reads each wallet's transactions since first contact (`filter[min_mined_at]`), one ordinary request per wallet, up to 5.
4. **Nudges**, most urgent first: an incident at the lead's app (other than the one it came from), the lead's wallet acting after your message, a follow-up date reached, no reply after 3 days, a lead not contacted after 2 days. **Done** dismisses one.
5. **Per incident:** each alert shows how many leads it raised, how many were contacted and how many replied; the pipeline filters to one incident.

### Showcase (Phase 5)

- **Contagion report.** Built from cached data (scans up to 7 days old, alerts, security checks, DefiLlama's hack list), so it costs no Zerion requests. Treasuries are numbered by size ("Treasury 1, 2…") unless the publisher chooses to name them; the "largest single dependence" only counts treasuries with $100K+ in one app. **Publish snapshot** freezes it at `/r/<id>`, a public page with share metadata and no way into the tool; **Take down** removes it. Each comes with a short post built from its own numbers.
- **Demo.** `/demo` walks through the story in six steps (map, drill, alerts, security, leads and pipeline, report) with talking points, and a checklist for a live demo.

### Zerion endpoints used

| Endpoint | Used for |
|---|---|
| `GET /v1/wallets/{address}/portfolio` | Each wallet's total value, for share of their money |
| `GET /v1/wallets/{address}/positions/?filter[positions]=only_complex` | Positions inside apps, labelled by app: the map and the drill. Each position's `pool_address` is the contract the security layer checks |
| `GET /v1/wallets/{address}/positions/?filter[positions]=only_simple` | Token prices and balances, to value what an approval can pull |
| `GET /v1/wallets/{address}/transactions/?filter[operation_types]=approve` | Decoded approvals: token, spender, and the app they were given through |
| `GET /v1/wallets/{address}/transactions/?filter[min_mined_at]=…` | A lead's activity since first contact |
| `POST /v1/tx-subscriptions`, `DELETE /v1/tx-subscriptions/{id}` | The webhook watching leads' wallets |
| `GET /v1/fungibles/{id}/charts/day` | Five-minute prices for the last day: detection, and the sparklines on alerts |
| `GET /v1/fungibles/?filter[implementation_chain_id]&filter[implementation_address]` | Finding a watched token's Zerion id from its chain and address |

Requests go through a small queue (`ZERION_CONCURRENCY`, default 2) and retry 429 and 503 responses, waiting for `Retry-After`. Complex positions count against Zerion's smaller "advanced" quota, so scans are cached for a day and run in batches of 5 wallets.

---

## Run it

Requires Node 22 or newer.

```bash
npm install
cp .env.example .env.local   # add ZERION_API_KEY for live data
npm run dev                  # http://127.0.0.1:3000
npm test
```

**Without a Zerion key the app runs on sample data**: six invented organisations and five invented apps, with a banner on every page saying so. It's there to show the flow before a key exists.

With a key:

1. Open **Watchlist** and click **Import treasuries** (or add wallets by hand).
2. Open **Exposure map** and click **Scan watchlist**.
3. Click **What-if drill** on any app.

### Storage

With `DATABASE_URL` set (a Postgres connection string, such as Neon's free plan through Vercel's Storage tab), the watchlist, cached scans and documents live in Postgres. `node scripts/db-setup.mjs` creates the tables in [`db/schema.sql`](db/schema.sql); add `--upload` to copy a local `.data/` into the database (safe to re-run). Without `DATABASE_URL`, they're kept in `.data/` on disk, which works locally but not on Vercel.

### Deploying

Set `ZERION_API_KEY`, `DATABASE_URL` and `FAULT_LINES_TOKEN` in the host's environment settings. In production, scanning, importing and changing the watchlist require `FAULT_LINES_TOKEN` (entered once on the Watchlist page and kept in that browser). The wallet view and approval checks are open but rate limited per IP. Detection runs and token changes also need the token.

**Webhooks.** Set `PUBLIC_URL` to the deployed address (for example `https://fault-lines-radar.vercel.app`); the callback is `PUBLIC_URL/api/webhooks/zerion`. Zerion must approve that host for production keys (request it in the Zerion dashboard); test hosts such as webhook.site work without. Then use **Sync watched wallets** on the Pipeline page.

**Scheduling scans and detection.** Vercel's free plan runs scheduled jobs only once a day, so GitHub Actions does it: [`.github/workflows/schedule.yml`](.github/workflows/schedule.yml) POSTs every 15 minutes to `/api/scan` with `{"stale": true}` (scans the next 5 wallets whose scan is missing or over a day old) and to `/api/detect`. It needs the repository secret `FAULT_LINES_TOKEN`. GitHub pauses schedules after 60 days without commits; re-enable them from the Actions tab.

---

## Limits

- **EVM only.** Zerion doesn't return Solana app positions yet, and the live approval check covers 10 EVM chains (Ethereum, Base, Arbitrum, Optimism, BSC, Polygon, Avalanche, Gnosis, Linea, Scroll). Approvals elsewhere show as "unchecked".
- **Approvals cover recent history:** the latest 300 approval transactions per wallet. Older approvals may be missed.
- **Approvals are matched to an app by the transaction they were given in.** An approval given directly on a token contract, outside any app, isn't tied to an app.
- **The DefiLlama import reads the treasury wallets** listed in DefiLlama's adapters (`projects/treasury`). On 15 Dec 2026 that was 45 of 119 adapters with EVM wallets the parser can read, about 100 wallets. Adapters that build their wallet lists in code are skipped.
- **Zerion's demo key** allows 1 request a second and 300 a day, of which only **75 can be app positions**. A scan uses one of those 75 per wallet (plus one ordinary request), so a demo key scans about 75 wallets a day. Scans are cached for a day, the client spaces requests to the per-second limit Zerion reports, and when a daily cap is used up it stops at once and says when it resets. The map shows what's left. Drills and the wallet view use ordinary requests. One IP can also serve at most 3 free organisations a day, which shared hosting IPs can hit.
- **Detection is free for tokens DefiLlama prices** (all four watched today). Any others cost one Zerion request each per `ZERION_FALLBACK_MINUTES`, plus one for ETH if DefiLlama is down. The Alerts page shows the daily cost.
- **Live wallet updates cover 5 wallets on the free plan.** Zerion's free webhook allows one subscription of 5 wallets; the other treasuries refresh in the daily sweep. A paid or builder key lifts that with `ZERION_WEBHOOK_WALLETS`.
- **Detection sees price, not contracts.** A drain that doesn't move a token's price (a small theft, or an app without a liquid token) only shows up when DefiLlama lists it, usually hours later. Thresholds are in `lib/detect/assess.ts`. One token address is watched for one app at a time.
- **Contracts come from scans.** Pool addresses are kept from 15 Dec 2026, so scans made before then don't have them; apps fill in as wallets are rescanned, or by adding a contract on the drill. Until then an app's risk rests on its track record and says so.
- **Upgrade control covers the standard patterns** (EIP-1967, beacons, ZeppelinOS, UUPS and Aave-style proxies; Safe, OpenZeppelin and Compound timelocks, Governor and Aragon). Custom upgrade schemes show as "contract we couldn't identify" or "upgrader not readable", never as safe. Upgrade history needs Blockscout, which covers Ethereum, Base, Arbitrum, Optimism, Gnosis, Polygon and Scroll.
- **DefiLlama matching is by name** within a protocol family, keeping versions apart ("Aave V3" is not "Aave V4"). A protocol listed under a different name may be missed.
- **Webhooks on Zerion's free plan** cover one subscription of 5 wallets for 7 days, so the pipeline watches the 5 wallets of the most recently active contacted leads, and **Sync** has to be re-run weekly (and after contacting someone new). Others rely on **Check activity**. Delivery is best-effort; duplicates are ignored by transaction. Webhook delivery hasn't been tested end to end yet: it needs a deployed, whitelisted address.
- **Activity is a signal, not proof** that your message worked: a treasury may have moved for its own reasons. The pipeline also holds contact details, so reading it needs the access token in production.
- **The report is a snapshot of watched money only.** Treasuries hold money outside the wallets listed, so shares are of what is watched. A published report is public to anyone with the link once deployed; publishing needs the access token.
- **Data rights:** check Zerion's developer terms before showing Zerion data to people outside your team.

---

## Roadmap

- [x] **Phase 1, Zerion core:** watchlist, scan, exposure map, what-if drill, live approval checks, wallet view, scoring, first messages
- [x] **Phase 2, detection:** price and peg checks (Zerion price charts against ETH), suspected alerts, confirmation from DefiLlama's hack list, alerts page, map health column, incident drills, a GitHub Actions scheduler (SlowMist as a second confirmation source is still to do)
- [x] **Phase 3, security layer:** who can upgrade each protocol (key, multisig, timelock, governance), recent upgrades, audits and track record; a risk column on the map, a security panel in the drill, and protocol leads
- [x] **Phase 4, BD layer:** pipeline board, reply tracking per incident, follow-up nudges from Zerion webhooks and on-demand activity checks
- [x] **Phase 5, showcase:** public contagion report, guided demo, and a pitch deck for Zerion (kept outside the repo)

---

## Security

- Read-only: no transactions are ever sent; on-chain checks are `eth_call` reads.
- The Zerion key and database URL stay on the server. Only `api.zerion.io` URLs are ever followed from Zerion's responses.
- Input is validated (addresses, app ids) before any call. Errors returned to the browser are generic; details go to the server log.
- The database is reached only by the server, through `DATABASE_URL`; nothing in the browser can query it.
