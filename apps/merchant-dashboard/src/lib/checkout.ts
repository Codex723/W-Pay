export function checkoutBase(): string {
  const configured = process.env.NEXT_PUBLIC_CHECKOUT_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  if (
    typeof window !== "undefined" &&
    ["localhost", "127.0.0.1"].includes(window.location.hostname)
  ) {
    return "http://localhost:3000";
  }
  return "https://wpay-web.vercel.app";
}
