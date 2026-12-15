import { ADDRESS, failure, limited, normAddress } from "@/lib/guard";
import { walletView } from "@/lib/radar/service";

/** Wallet view: total, apps, checked approvals and risk flags for one wallet. */
export async function GET(req: Request, ctx: RouteContext<"/api/wallet/[address]">) {
  const tooMany = limited(req, "wallet", 20);
  if (tooMany) return tooMany;
  const address = normAddress((await ctx.params).address);
  if (!ADDRESS.test(address)) return Response.json({ error: "Not an EVM address" }, { status: 400 });
  try {
    return Response.json(await walletView(address));
  } catch (err) {
    return failure("wallet", err);
  }
}
