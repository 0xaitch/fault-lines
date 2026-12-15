import Link from "next/link";
import { Icon, PageHead } from "../_ui/kit";

/**
 * A guided walkthrough for showing Fault Lines to someone (a demo call, a recording, a pitch).
 * Each step opens the real screen; the notes say what to point at and what to say.
 */
const STEPS: { title: string; href: string; open: string; show: string[]; say: string }[] = [
  {
    title: "Where the money sits",
    href: "/map",
    open: "Exposure map",
    show: ["The totals: treasury money watched, and how much of it sits inside DeFi apps.", "The top apps, how many treasuries are in each, and who has the largest share of its own money there.", "The Health and Protocol risk columns."],
    say: "Explorers and wallets answer “what does this wallet hold?”. This turns it around: pick any app and see every treasury exposed to it at once. Every position, and the app it sits in, comes from Zerion.",
  },
  {
    title: "If it broke right now",
    href: "/drill/morpho",
    open: "A what-if drill",
    show: ["Each organisation's exposure and the share of its own money it represents.", "Approvals checked live on-chain: who could still be drained, and for how much.", "The score breakdown and the first message, ready to send."],
    say: "Zerion's decoded history says which approvals were given through this app; a live on-chain check says which still stand. That's the difference between “you use Morpho” and “this approval can still pull $2M”.",
  },
  {
    title: "Catching an exploit early",
    href: "/alerts",
    open: "Alerts",
    show: ["Watched tokens per app, with their 6-hour price against ETH.", "How a suspected exploit is raised (a drop ETH doesn't share, or a receipt token off its peg) and confirmed from DefiLlama's hack list.", "Recent hacks, flagged when they hit an app on the map."],
    say: "Zerion's price charts are the trigger. Minutes after a drain, the alert links straight to the incident drill: who is exposed, who can still be drained, with messages written for an attack in progress.",
  },
  {
    title: "Is the protocol itself safe?",
    href: "/drill/aave-v3#security",
    open: "A protocol security check",
    show: ["The contracts, found from Zerion's pool addresses and approved spenders.", "Who can swap their code: a key, a multisig, a timelock or a vote, followed on-chain.", "Upgrade history, audits, past hacks, and the risk score built from them."],
    say: "Before an incident, the question is how likely one is. A single key that can upgrade the contract holding $20M is a finding, and a reason to talk to that protocol's team.",
  },
  {
    title: "Turning it into conversations",
    href: "/protocols",
    open: "Protocol leads, then the Pipeline",
    show: ["Protocols ranked by risk weighted by the treasury money inside them.", "Add to pipeline from here or from any drill.", "On the Pipeline: what to do next, including “their wallet just revoked the approval you flagged”."],
    say: "Zerion's webhooks watch the wallets of the people you've contacted. When they act on your warning, you hear about it within minutes, which is the best moment to follow up.",
  },
  {
    title: "The public report",
    href: "/report",
    open: "Contagion report",
    show: ["The fault lines: apps many treasuries depend on at once.", "Concentration, who controls the code, the month's incidents.", "Publish a frozen snapshot with a share post."],
    say: "One report a month is the content that earns the right to reach out. Every number in it is built on the Zerion API.",
  },
];

export default function DemoPage() {
  return (
    <main>
      <PageHead eyebrow="Share" title="Demo script" sub="Six steps, about five minutes. Each opens the real screen in a new tab; keep this one as your script." />
      <ol className="demo">
        {STEPS.map((s, i) => (
          <li key={s.title} className="panel">
            <span className="step-n" aria-hidden>{i + 1}</span>
            <div>
              <div className="row" style={{ alignItems: "center" }}>
                <h2 className="grow" style={{ margin: 0, fontSize: 17 }}><span className="sr">Step {i + 1}: </span>{s.title}</h2>
                <Link className="btn small ghost" href={s.href} target="_blank" aria-label={`Open ${s.open} in a new tab`}>Open <Icon name="external" size={13} /></Link>
              </div>
              <ul>
                {s.show.map((x) => <li key={x}>{x}</li>)}
              </ul>
              <div className="draft"><span className="small muted" style={{ display: "block", marginBottom: 4, fontWeight: 550 }}>Say</span>{s.say}</div>
            </div>
          </li>
        ))}
      </ol>
      <div className="panel">
        <h2>Before a live demo</h2>
        <ul className="small muted" style={{ paddingLeft: 18, margin: 0 }}>
          <li>Scan the watchlist the day before: scans are cached for a day, and the demo key allows 75 new wallets a day.</li>
          <li>Run <b>Check protocol security</b> on the map and a detection check on Alerts, so every column has data.</li>
          <li>Pick a drill with live approvals to show: the “with live approvals” number on the drill says which.</li>
          <li>No key? The app runs on clearly labelled sample data, including a staged exploit, so the whole story can still be shown.</li>
        </ul>
      </div>
    </main>
  );
}
