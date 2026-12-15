import { z } from "zod";
import { failure, needsToken } from "@/lib/guard";
import { currentReport, listReports, publishReport, summaryPost, unpublishReport } from "@/lib/showcase/report";

const publicUrl = (id: string) => (process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL.replace(/\/$/, "")}/r/${id}` : null);

/** Preview of today's report (no Zerion requests), and the snapshots already published. Publisher only. */
export async function GET(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  const anonymise = new URL(req.url).searchParams.get("names") !== "1";
  try {
    const [report, published] = await Promise.all([currentReport(anonymise), listReports()]);
    return Response.json({
      report, post: summaryPost(report, null),
      published: published.map((r) => ({ id: r.id, title: r.title, createdAt: r.createdAt, anonymised: r.anonymised, url: publicUrl(r.id), post: summaryPost(r, publicUrl(r.id)) })),
    });
  } catch (err) {
    return failure("report", err);
  }
}

const Body = z.object({ anonymise: z.boolean().default(true), title: z.string().trim().min(3).max(140).optional() });

/** Freezes today's report under a permanent public link (/r/<id>). */
export async function POST(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "Check the title" }, { status: 400 });
  try {
    const r = await currentReport(parsed.data.anonymise);
    if (parsed.data.title) r.title = parsed.data.title;
    if (!r.totals.scanned) return Response.json({ error: "Nothing scanned yet: scan the watchlist first" }, { status: 400 });
    await publishReport(r);
    return Response.json({ id: r.id, path: `/r/${r.id}`, url: publicUrl(r.id), post: summaryPost(r, publicUrl(r.id)) });
  } catch (err) {
    return failure("report", err);
  }
}

export async function DELETE(req: Request) {
  const denied = needsToken(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "Unknown report" }, { status: 400 });
  try {
    await unpublishReport(id);
    return Response.json({ ok: true });
  } catch (err) {
    return failure("report", err);
  }
}
