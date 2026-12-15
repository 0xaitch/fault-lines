"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function WalletLookup() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  function go(e: React.FormEvent) {
    e.preventDefault();
    const a = value.match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/)?.[0];
    if (!a) return setError("Paste an EVM address (0x followed by 40 characters), or an explorer link containing one.");
    router.push(`/wallet/${a.toLowerCase()}`);
  }

  return (
    <main>
      <h1>Wallet view</h1>
      <p className="lede">Everything one wallet has inside apps, every approval it has granted (confirmed live or revoked on-chain), and what to fix. Usually you&apos;ll land here from the map or a drill.</p>
      <form className="panel" onSubmit={go} style={{ maxWidth: 640 }}>
        <div className="field">
          <label htmlFor="addr">Wallet address</label>
          <input id="addr" value={value} onChange={(e) => { setValue(e.target.value); setError(""); }} placeholder="0x…" autoComplete="off" spellCheck={false} />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn" type="submit">Check wallet</button>
      </form>
    </main>
  );
}
