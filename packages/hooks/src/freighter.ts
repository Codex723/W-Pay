"use client";

import { useCallback, useState } from "react";
import type { WalletSigner } from "@wpay/sdk/wallet";

/** Wallet connection state kept in localStorage; signing is delegated to the wallet. */
export interface WalletState {
  address: string | null;
  signer: WalletSigner | null;
  connect: (address: string, signer: WalletSigner) => void;
  disconnect: () => void;
}

/** Minimal surface of the injected Freighter extension. */
export interface FreighterLike {
  getPublicKey?: () => Promise<string>;
  getAddress?: () => Promise<{ address: string } | string>;
  getNetwork?: () => Promise<
    string | { network?: string; networkPassphrase?: string }
  >;
  signTransaction: (
    xdr: string,
    options: { networkPassphrase: string; address?: string },
  ) => Promise<{ signedTxXdr: string }>;
  signMessage?: (
    message: string,
    options?: { address?: string },
  ) => Promise<{ signedMessage: string; signerAddress: string }>;
}

/** Returns a legacy injected Freighter API, if a page or test provides one. */
export function freighterApi(): FreighterLike | null {
  if (typeof window === "undefined") return null;
  const candidate = (window as unknown as Record<string, unknown>).freighterApi ??
    (window as unknown as Record<string, unknown>).freighter;
  return (candidate as FreighterLike) ?? null;
}

/** The subset of `@stellar/freighter-api` used by this adapter. */
export interface FreighterSdk {
  isConnected: () => Promise<{ isConnected: boolean; error?: { message: string } }>;
  requestAccess: () => Promise<{ address: string; error?: { message: string } }>;
  getAddress: () => Promise<{ address: string; error?: { message: string } }>;
  getNetwork: () => Promise<{
    network: string;
    networkPassphrase: string;
    error?: { message: string };
  }>;
  signTransaction: (
    xdr: string,
    options?: { networkPassphrase?: string; address?: string },
  ) => Promise<{ signedTxXdr: string; error?: { message: string } }>;
  signMessage?: (
    message: string,
    options?: { address?: string },
  ) => Promise<{
    signedMessage: string | { toString: (encoding?: string) => string } | null;
    signerAddress: string;
    error?: { message: string };
  }>;
}

function walletError(error: { message: string } | undefined, fallback: string): Error {
  return new Error(error?.message || fallback);
}

function base64(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "toString" in value) {
    const text = (value as { toString: (encoding?: string) => string }).toString("base64");
    if (typeof text === "string" && text !== "[object Object]") return text;
  }
  return "";
}

/**
 * Adapts the official Freighter SDK to the structural wallet interface used by
 * the apps. Freighter 5+ no longer injects `window.freighterApi`; dapps must use
 * the extension messaging API, which is what `@stellar/freighter-api` wraps.
 */
export function freighterSdkAdapter(sdk: FreighterSdk): FreighterLike {
  return {
    getAddress: async () => {
      const result = await sdk.getAddress();
      if (result.error) throw walletError(result.error, "wallet did not return an address");
      return { address: result.address };
    },
    getNetwork: async () => {
      const result = await sdk.getNetwork();
      if (result.error) throw walletError(result.error, "wallet did not return a network");
      return { network: result.network, networkPassphrase: result.networkPassphrase };
    },
    signTransaction: async (xdr, options) => {
      const result = await sdk.signTransaction(xdr, options);
      if (result.error) throw walletError(result.error, "transaction signing was rejected");
      return { signedTxXdr: result.signedTxXdr };
    },
    ...(sdk.signMessage
      ? {
          signMessage: async (message: string, options?: { address?: string }) => {
            const result = await sdk.signMessage!(message, options);
            if (result.error) throw walletError(result.error, "message signing was rejected");
            return {
              signedMessage: base64(result.signedMessage),
              signerAddress: result.signerAddress,
            };
          },
        }
      : {}),
  };
}

async function loadFreighterSdk(): Promise<FreighterSdk> {
  // The package ships as UMD; bundlers expose the exports either directly or
  // under `default` depending on interop, so accept both shapes.
  const loaded = (await import("@stellar/freighter-api")) as unknown as FreighterSdk & {
    default?: FreighterSdk;
  };
  return loaded.default?.isConnected ? loaded.default : loaded;
}

/**
 * Returns a wallet provider. Legacy injected APIs win so existing deployments
 * and browser tests keep working; otherwise the official SDK is required and
 * `requestAccess` is only called for an explicit connect action so passive
 * network checks never open a popup.
 */
export async function freighterProvider(options: { requestAccess?: boolean } = {}): Promise<FreighterLike> {
  const legacy = freighterApi();
  if (legacy) return legacy;
  const sdk = await loadFreighterSdk();
  let status: { isConnected: boolean; error?: { message: string } };
  try {
    status = await sdk.isConnected();
  } catch {
    throw new Error("No Stellar wallet detected. Install Freighter to sign transactions.");
  }
  if (status.error || !status.isConnected) {
    throw new Error("No Stellar wallet detected. Install Freighter to sign transactions.");
  }
  if (options.requestAccess) {
    const access = await sdk.requestAccess();
    if (access.error) throw walletError(access.error, "wallet access was rejected");
    if (!access.address) throw new Error("wallet did not return an address");
  }
  return freighterSdkAdapter(sdk);
}

/** Reads the active account from either a legacy provider or the SDK. */
async function readAddress(wallet: FreighterLike): Promise<string> {
  const value = wallet.getAddress
    ? await wallet.getAddress().then((result) => (typeof result === "string" ? result : result.address))
    : await wallet.getPublicKey?.();
  if (!value) throw new Error("wallet did not return an address");
  return value;
}

/**
 * Connects a wallet for checkout or dashboard sign-in. With the real extension
 * this opens Freighter's grant-access popup once; the returned provider keeps
 * signing in the same session.
 */
export async function connectFreighter(): Promise<{ address: string; wallet: FreighterLike }> {
  const wallet = await freighterProvider({ requestAccess: true });
  return { address: await readAddress(wallet), wallet };
}

/** Asks Freighter for the active account address. */
export async function freighterAddress(): Promise<string> {
  return (await connectFreighter()).address;
}

/**
 * Refuses to sign when the extension reports a network other than the one the
 * intent targets. Older extensions lack `getNetwork`, so this can only add a
 * check, never remove the wallet's own network guard.
 */
export async function assertFreighterNetwork(
  networkPassphrase: string,
  wallet: FreighterLike | null = freighterApi(),
): Promise<void> {
  if (!wallet?.getNetwork) return;
  let reported: string;
  try {
    const network = await wallet.getNetwork();
    reported =
      typeof network === "string"
        ? network
        : (network.networkPassphrase ?? network.network ?? "");
  } catch {
    // A wallet that cannot report its network is left to enforce it itself.
    return;
  }
  if (!reported) return;

  // Exact aliases only: substring matching would accept Futurenet for Testnet
  // because its passphrase also starts with "Test".
  const aliases: Record<string, string[]> = {
    "Test SDF Network ; September 2015": ["TESTNET"],
    "Public Global Stellar Network ; September 2015": ["PUBLIC", "MAINNET"],
    "Test SDF Future Network ; October 2022": ["FUTURENET"],
  };
  const labels: Record<string, string> = {
    "Test SDF Network ; September 2015": "Testnet",
    "Public Global Stellar Network ; September 2015": "Mainnet",
    "Test SDF Future Network ; October 2022": "Futurenet",
  };
  const normalized = reported.trim().toUpperCase();
  const matches =
    reported === networkPassphrase || (aliases[networkPassphrase] ?? []).includes(normalized);
  if (!matches) {
    const expected = labels[networkPassphrase] ?? networkPassphrase;
    throw new Error(
      `Wallet is on ${reported}, but this transaction targets ${expected}. Switch networks in Freighter and retry.`,
    );
  }
}

/** Signs an unsigned XDR with Freighter and returns the signed envelope. */
export async function signWithFreighter(
  xdr: string,
  networkPassphrase: string,
  address?: string,
): Promise<string> {
  const wallet = await freighterProvider();
  await assertFreighterNetwork(networkPassphrase, wallet);
  const signed = await wallet.signTransaction(xdr, { networkPassphrase, address });
  return signed.signedTxXdr;
}

/** Signs a plain-text challenge (SEP-53) with the connected wallet. */
export async function signMessageWithFreighter(
  message: string,
  address?: string,
): Promise<string> {
  const wallet = await freighterProvider();
  if (!wallet.signMessage) {
    throw new Error("This wallet cannot sign messages. Use Freighter or sign in with email.");
  }
  const signed = await wallet.signMessage(message, { address });
  return signed.signedMessage;
}

export function useWallet(): WalletState {
  const [address, setAddress] = useState<string | null>(null);
  const [signer, setSigner] = useState<WalletSigner | null>(null);

  const connect = useCallback((nextAddress: string, nextSigner: WalletSigner) => {
    setAddress(nextAddress);
    setSigner(nextSigner);
    if (typeof window !== "undefined") window.localStorage.setItem("wpay.wallet", nextAddress);
  }, []);

  const disconnect = useCallback(() => {
    setAddress(null);
    setSigner(null);
    if (typeof window !== "undefined") window.localStorage.removeItem("wpay.wallet");
  }, []);

  return { address, signer, connect, disconnect };
}
