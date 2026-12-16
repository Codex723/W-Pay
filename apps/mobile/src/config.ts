export interface ResolvedCheckoutUrl {
  url: string;
  error: string | null;
}

const CONFIGURATION_REQUIRED_URL = "https://configuration-required.invalid";

function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/**
 * Validates the checkout origin used when copying payment links. Unlike a
 * silent fallback, a missing or malformed VITE_CHECKOUT_URL in a deployed build
 * returns a visible error so the PWA never points customers at an unrelated
 * origin.
 */
export function resolveCheckoutBaseUrl(
  explicit?: string,
  variableName = "VITE_CHECKOUT_URL",
  hostname?: string,
): ResolvedCheckoutUrl {
  const configured = explicit?.trim();
  if (configured) {
    let parsed: URL;
    try {
      parsed = new URL(configured);
    } catch {
      return {
        url: CONFIGURATION_REQUIRED_URL,
        error: `${variableName} must be an absolute http(s) URL. Got "${configured}".`,
      };
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return {
        url: CONFIGURATION_REQUIRED_URL,
        error: `${variableName} must use http or https. Got "${parsed.protocol}".`,
      };
    }
    if (parsed.username || parsed.password) {
      return {
        url: CONFIGURATION_REQUIRED_URL,
        error: `${variableName} must not include credentials.`,
      };
    }
    if (parsed.search || parsed.hash || (parsed.pathname !== "/" && parsed.pathname !== "")) {
      return {
        url: CONFIGURATION_REQUIRED_URL,
        error: `${variableName} must be an origin without a path, query or hash (for example https://pay.example.com).`,
      };
    }
    if (parsed.protocol === "http:" && !isLoopback(parsed.hostname)) {
      return {
        url: CONFIGURATION_REQUIRED_URL,
        error: `${variableName} must use https. Plain http is only allowed for localhost development.`,
      };
    }
    return { url: parsed.origin, error: null };
  }

  const currentHostname =
    hostname ?? (typeof window !== "undefined" ? window.location.hostname : "localhost");
  if (isLoopback(currentHostname)) {
    return { url: "http://localhost:3000", error: null };
  }
  return {
    url: CONFIGURATION_REQUIRED_URL,
    error: `${variableName} is not configured for this deployment. Set it to the public checkout origin and rebuild.`,
  };
}
