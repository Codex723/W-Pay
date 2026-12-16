/**
 * Host permission helpers. The caller passes the exact validated API origin
 * from an explicit lookup action; no other origin is ever requested.
 */

/**
 * @typedef {{
 *   contains: (permissions: { origins: string[] }) => Promise<boolean>;
 *   request: (permissions: { origins: string[] }) => Promise<boolean>;
 * }} PermissionsApi
 */

/**
 * @param {string} origin
 */
export function hostOriginPattern(origin) {
  return `${origin}/*`;
}

/**
 * Ensures the extension may call the configured API origin. If permission was
 * previously granted no prompt is shown; otherwise the browser prompts for the
 * exact origin pattern. Denial throws an actionable error.
 *
 * @param {string} apiOrigin
 * @param {PermissionsApi} permissionsApi
 * @returns {Promise<{ granted: true }>}
 */
export async function ensureHostPermission(apiOrigin, permissionsApi) {
  if (!/^https?:\/\/[^/]+$/.test(apiOrigin)) {
    throw new Error("Configure a valid API origin before requesting host access.");
  }
  const origins = [hostOriginPattern(apiOrigin)];
  let alreadyGranted = false;
  try {
    alreadyGranted = await permissionsApi.contains({ origins });
  } catch {
    alreadyGranted = false;
  }
  if (alreadyGranted) return { granted: true };

  let granted = false;
  try {
    granted = await permissionsApi.request({ origins });
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `Could not request host access to ${apiOrigin}: ${detail}. Check the extension's site access settings and try again.`,
    );
  }
  if (!granted) {
    throw new Error(
      `Host access to ${apiOrigin} was denied. Allow this site in the extension's Site access settings (chrome://extensions) and try again.`,
    );
  }
  return { granted: true };
}
