import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getReport, summaryPost } from "@/lib/showcase/report";
import { ReportView } from "../../_ui/report-view";

/** A published contagion report: public, frozen, no access token needed. */
export const dynamic = "force-dynamic";

const valid = (id: string) => /^[0-9a-f-]{36}$/.test(id);

export async function generateMetadata(props: PageProps<"/r/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const r = valid(id) ? await getReport(id) : null;
  if (!r) return { title: "Report not found · Fault Lines" };
  const description = summaryPost(r, null).split("\n\n").slice(0, 2).join(" ");
  return { title: `${r.title} · Fault Lines`, description, openGraph: { title: r.title, description, type: "article" } };
}

export default async function PublicReport(props: PageProps<"/r/[id]">) {
  const { id } = await props.params;
  const r = valid(id) ? await getReport(id) : null;
  if (!r) notFound();
  const url = process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL.replace(/\/$/, "")}/r/${id}` : null;
  return <main><ReportView r={r} url={url} /></main>;
}
