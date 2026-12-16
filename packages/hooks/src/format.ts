/** Formats stroops for display without pulling in a formatting library. */
export function formatAmount(stroops: string, decimals = 7): string {
  try {
    const value = BigInt(stroops);
    const negative = value < 0n;
    const digits = (negative ? -value : value).toString().padStart(decimals + 1, "0");
    const whole = digits.slice(0, digits.length - decimals);
    const fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
    return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
  } catch {
    return stroops;
  }
}
