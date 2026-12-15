# Fault Lines

**Who on your watchlist is inside a DeFi protocol, how much of their own money that is, and who can still be drained if it breaks.**

The name: a fault line is where the ground cracks first. Fault Lines maps where your watchlist's money would crack if a protocol broke, before it does.

Wallets and explorers answer "what does this wallet hold?". Fault Lines answers the inverted question across many wallets at once: pick any app and see everyone on your list who is exposed to it, ranked by how much they stand to lose, with the approvals they could still be drained through. It's built on the [Zerion API](https://developers.zerion.io).

This is Phase 1: the exposure map, the what-if drill and the wallet view. Hack detection, the protocol security layer and the BD pipeline come in later phases (see [Roadmap](#roadmap)).

---

## What it does

| Screen | Question it answers |
|---|---|
| **Exposure map** (`/`) | Where does the watched money sit, app by app, and which organisation has the largest share of its own money in each? |
| **What-if drill** (`/drill/<app>`) | If this app were drained right now, who on the list is hurt, how badly, and who still has live approvals to it? Ranked, with a score breakdown and a first message for each. |
| **Wallet view** (`/wallet/<address>`) | One wallet: its positions inside apps, every approval it has granted (confirmed live or revoked on-chain), and a fix list. |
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

### Zerion endpoints used

| Endpoint | Used for |
|---|---|
| `GET /v1/wallets/{address}/portfolio` | Each wallet's total value, for share of their money |
| `GET /v1/wallets/{address}/positions/?filter[positions]=only_complex` | Positions inside apps, labelled by app: the map and the drill |
| `GET /v1/wallets/{address}/positions/?filter[positions]=only_simple` | Token prices and balances, to value what an approval can pull |
| `GET /v1/wallets/{address}/transactions/?filter[operation_types]=approve` | Decoded approvals: token, spender, and the app they were given through |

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

With `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set, the watchlist and cached scans live in Supabase. Run [`supabase/migrations/0001_fault_lines.sql`](supabase/migrations/0001_fault_lines.sql) once in the SQL editor. Without them, they're kept in `.data/` on disk, which works locally but not on Vercel.

### Deploying

Set `ZERION_API_KEY`, the two Supabase variables and `FAULT_LINES_TOKEN` in the host's environment settings. In production, scanning, importing and changing the watchlist require `FAULT_LINES_TOKEN` (entered once on the Watchlist page and kept in that browser). The wallet view and approval checks are open but rate limited per IP.

---

## Limits

- **EVM only.** Zerion doesn't return Solana app positions yet, and the live approval check covers 10 EVM chains (Ethereum, Base, Arbitrum, Optimism, BSC, Polygon, Avalanche, Gnosis, Linea, Scroll). Approvals elsewhere show as "unchecked".
- **Approvals cover recent history:** the latest 300 approval transactions per wallet. Older approvals may be missed.
- **Approvals are matched to an app by the transaction they were given in.** An approval given directly on a token contract, outside any app, isn't tied to an app.
- **The DefiLlama import reads the treasury wallets** listed in DefiLlama's adapters (`projects/treasury`). On 15 Dec 2026 that was 45 of 119 adapters with EVM wallets the parser can read, about 100 wallets. Adapters that build their wallet lists in code are skipped.
- **Zerion's demo key** allows 1 request a second and 300 a day, of which only **75 can be app positions**. A scan uses one of those 75 per wallet (plus one ordinary request), so a demo key scans about 75 wallets a day. Scans are cached for a day, the client spaces requests to the per-second limit Zerion reports, and when a daily cap is used up it stops at once and says when it resets. The map shows what's left. Drills and the wallet view use ordinary requests. One IP can also serve at most 3 free organisations a day, which shared hosting IPs can hit.
- **Data rights:** check Zerion's developer terms before showing Zerion data to people outside your team.

---

## Roadmap

- [x] **Phase 1, Zerion core:** watchlist, scan, exposure map, what-if drill, live approval checks, wallet view, scoring, first messages
- [ ] **Phase 2, detection:** price and peg checks every 15 minutes (Zerion price charts against ETH), "suspected" alerts, confirmation from DefiLlama and SlowMist
- [ ] **Phase 3, security layer:** who can upgrade each protocol (key, multisig, timelock), recent upgrades, audits and track record; a risk column on the map and protocol leads
- [ ] **Phase 4, BD layer:** pipeline board, reply tracking per incident, Zerion webhooks for follow-up nudges
- [ ] **Phase 5, showcase:** public contagion report, demo, Zerion pitch

---

## Security

- Read-only: no transactions are ever sent; on-chain checks are `eth_call` reads.
- The Zerion key and Supabase service key stay on the server. Only `api.zerion.io` URLs are ever followed from Zerion's responses.
- Input is validated (addresses, app ids) before any call. Errors returned to the browser are generic; details go to the server log.
- Supabase tables have row-level security on with no policies, so only the server's service key can read them.
