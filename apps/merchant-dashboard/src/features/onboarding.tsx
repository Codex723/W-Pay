"use client";

import { useState } from "react";
import { Alert, Button, Card, Field, Input } from "@wpay/ui";
import type { Session } from "@wpay/hooks/session";
import { WalletSignIn } from "./login";

export default function Onboarding({
  session,
  onCreated,
}: {
  session: Session;
  onCreated: () => Promise<void>;
}): React.ReactElement {
  const [name, setName] = useState("");
  const [settlement, setSettlement] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function create(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { freighterAddress, signMessageWithFreighter } = await import("@wpay/hooks/freighter");
      const address = await freighterAddress();
      const challenge = await session.api.auth.walletChallenge(address);
      const signature = await signMessageWithFreighter(challenge.message, address);
      const auth = await session.api.auth.walletVerify({
        address,
        nonce: challenge.nonce,
        signature,
      });
      session.setSession(auth);
      const merchant = await session.api.merchants.create({
        name,
        ownerAddress: address,
        settlementAddress: settlement.trim() || address,
        feeBps: 250,
        website: website.trim() || undefined,
      });
      setNotice(
        `Merchant ${merchant.name} registered with status ${merchant.status}. An operator must approve it before payments can settle.`,
      );
      await onCreated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "could not register merchant");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wp-stack">
      <Card
        title="Register a merchant"
        description="The wallet you sign with becomes the merchant owner. Registration is pending until a platform operator approves it."
      >
        <form onSubmit={create} className="wp-stack">
          <Field label="Business name">
            <Input value={name} onChange={setName} placeholder="Acme Store" required />
          </Field>
          <Field
            label="Settlement address"
            hint="Leave blank to settle to the same wallet you sign in with."
          >
            <Input
              value={settlement}
              onChange={setSettlement}
              placeholder="G… (optional)"
            />
          </Field>
          <Field label="Website" hint="Optional">
            <Input value={website} onChange={setWebsite} placeholder="https://example.com" />
          </Field>
          {error ? <Alert tone="error">{error}</Alert> : null}
          {notice ? <Alert tone="success">{notice}</Alert> : null}
          <Button type="submit" loading={busy}>
            Connect wallet and register
          </Button>
        </form>
      </Card>
      <Card title="Already registered?" description="Sign in with the wallet that owns the merchant.">
        <WalletSignIn session={session} label="Sign in with merchant wallet" />
      </Card>
    </div>
  );
}

