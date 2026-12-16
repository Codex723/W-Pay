export function shortAddress(address: string): string {
  return `${address.slice(0, 8)}…${address.slice(-6)}`;
}

export function assetLabel(token: string): string {
  return token === "native" ? "XLM" : shortAddress(token);
}

export function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function explorerNetwork(networkPassphrase: string | null): "public" | "testnet" | null {
  if (!networkPassphrase) return "testnet";
  if (networkPassphrase.startsWith("Public Global Stellar Network")) return "public";
  if (networkPassphrase.startsWith("Test SDF Network")) return "testnet";
  return null;
}

export function explorerUrl(hash: string, networkPassphrase: string | null): string | null {
  const network = explorerNetwork(networkPassphrase);
  return network ? `https://stellar.expert/explorer/${network}/tx/${hash}` : null;
}
