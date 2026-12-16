import { networkConfig, type StellarNetwork } from "@wpay/config";

export type WPayTarget = "local" | "testnet" | "production";

export interface ExampleConfig {
  target: WPayTarget;
  /** API origin (no trailing /v1); pass this to `new WPayApi({ baseUrl })`. */
  apiPublicUrl: string;
  /** REST base for raw HTTP calls, e.g. `${apiPublicUrl}/v1`. */
  apiV1Url: string;
  /** Checkout app origin used to display payment-link URLs. */
  webPublicUrl: string;
  network: StellarNetwork;
  networkPassphrase: string;
  rpcUrl: string;
  friendbotUrl: string | null;
  explorerUrl: string;
}

export function requireEnv(name: string, env: NodeJS.ProcessEnv = process.env): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

function parseTarget(value: string | undefined): WPayTarget {
  const target = (value ?? "local").trim().toLowerCase();
  if (target !== "local" && target !== "testnet" && target !== "production") {
    throw new Error(`WPAY_ENV must be local, testnet or production (received "${value}")`);
  }
  return target;
}

function originUrl(name: string, raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} must be an absolute URL (received "${raw}")`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${name} must use http or https`);
  }
  if (url.pathname !== "/" && url.pathname !== "") {
    throw new Error(
      `${name} must be the origin without a path (for the SDK use the API origin, not ${url.pathname})`,
    );
  }
  return url;
}

/**
 * Reads the example environment and normalises base URLs.
 *
 * - local: defaults to http://localhost:4000 and http://localhost:3000, testnet passphrase
 * - testnet: API_PUBLIC_URL and WEB_PUBLIC_URL are required, testnet passphrase
 * - production: API_PUBLIC_URL and WEB_PUBLIC_URL are required, HTTPS only, mainnet passphrase
 */
export function loadExampleConfig(env: NodeJS.ProcessEnv = process.env): ExampleConfig {
  const target = parseTarget(env.WPAY_ENV);
  const networkName: StellarNetwork =
    target === "local"
      ? ((env.STELLAR_NETWORK ?? "testnet") as StellarNetwork)
      : target === "testnet"
        ? "testnet"
        : "mainnet";
  if (target === "testnet" && env.STELLAR_NETWORK && env.STELLAR_NETWORK !== "testnet") {
    throw new Error(`WPAY_ENV=testnet requires STELLAR_NETWORK=testnet`);
  }
  if (target === "production" && env.STELLAR_NETWORK && env.STELLAR_NETWORK !== "mainnet") {
    throw new Error(`WPAY_ENV=production requires STELLAR_NETWORK=mainnet`);
  }
  const network = networkConfig(networkName);

  const apiRaw =
    target === "local"
      ? (env.API_PUBLIC_URL ?? "http://localhost:4000")
      : requireEnv("API_PUBLIC_URL", env);
  const webRaw =
    target === "local"
      ? (env.WEB_PUBLIC_URL ?? "http://localhost:3000")
      : requireEnv("WEB_PUBLIC_URL", env);
  const apiUrl = originUrl("API_PUBLIC_URL", apiRaw);
  const webUrl = originUrl("WEB_PUBLIC_URL", webRaw);
  if (target === "production" && apiUrl.protocol !== "https:") {
    throw new Error("API_PUBLIC_URL must use https when WPAY_ENV=production");
  }
  if (target === "production" && webUrl.protocol !== "https:") {
    throw new Error("WEB_PUBLIC_URL must use https when WPAY_ENV=production");
  }

  return {
    target,
    apiPublicUrl: apiUrl.origin,
    apiV1Url: `${apiUrl.origin}/v1`,
    webPublicUrl: webUrl.origin,
    network: network.name,
    networkPassphrase: network.networkPassphrase,
    rpcUrl: env.STELLAR_RPC_URL?.trim() || network.rpcUrl,
    friendbotUrl: network.friendbotUrl,
    explorerUrl: network.explorerUrl,
  };
}

/** Production/mainnet examples require an explicit opt-in; no such deployment is audited yet. */
export function assertExecutionAllowed(config: ExampleConfig, env: NodeJS.ProcessEnv = process.env): void {
  if ((config.target === "production" || config.network === "mainnet") && env.WPAY_ALLOW_MAINNET !== "1") {
    throw new Error(
      "Refusing to run against mainnet/production without WPAY_ALLOW_MAINNET=1. " +
        "W-Pay has no audited mainnet deployment; use WPAY_ENV=testnet for the sandbox.",
    );
  }
}
