import { ADDRESS, failure, limited, normAddress } from "@/lib/guard";
import { checkedApprovals } from "@/lib/radar/service";

/** Approvals a wallet gave (optionally only through one app), each confirmed live or revoked on-chain. */
export async function GET(req: Request, ctx: RouteContext<"/api/approvals/[address]">) {
  const tooMany = limited(req, "approvals", 60);
  if (tooMany) return tooMany;
  const address = normAddress((await ctx.params).address);
  if (!ADDRESS.test(address)) return Response.json({ error: "Not an EVM address" }, { status: 400 });
  const dapp = new URL(req.url).searchParams.get("dapp") ?? undefined;
  if (dapp && !/^[A-Za-z0-9._-]{1,100}$/.test(dapp)) return Response.json({ error: "Unknown app" }, { status: 400 });
  try {
    return Response.json({ approvals: await checkedApprovals(address, dapp) });
  } catch (err) {
    return failure("approvals", err);
  }
}
