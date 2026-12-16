/**
 * Zero-to-first-payment sandbox flow:
 * wallet login -> read merchant -> resolve verified asset -> create invoice ->
 * sign public payment intent with the payer key -> submit -> confirm.
 *
 * Run documentation: examples/README.md and docs/QUICKSTART.md
 */
import { assertExecutionAllowed, loadExampleConfig, requireEnv } from "./config";
import {
  createGateway,
  createPublicApi,
  ensureFunded,
  loginWithWallet,
  merchantSignerFromEnv,
  payerSignerFromEnv,
  payInvoice,
  requireActiveMerchant,
  resolveVerifiedAsset,
} from "./lib";

async function main(): Promise<void> {
  const env = process.env;
  const config = loadExampleConfig(env);
  assertExecutionAllowed(config, env);
  console.log(`Environment: ${config.target} (API ${config.apiPublicUrl}, network ${config.network})`);

  const merchantId = requireEnv("WPAY_MERCHANT_ID", env);
  const merchantSigner = merchantSignerFromEnv(config, env);
  const payer = payerSignerFromEnv(config, env);
  const asset = await resolveVerifiedAsset(createPublicApi(config), env.WPAY_TOKEN_CODE ?? "XLM");

  const api = createPublicApi(config);
  const session = await loginWithWallet(api, merchantSigner);
  console.log(
    `Signed in merchant wallet ${session.user.stellarAddress} with role ${session.user.role}`,
  );
  const merchant = await requireActiveMerchant(api, merchantId, merchantSigner.publicKey);
  console.log(
    `Merchant ${merchant.name} (${merchant.id}), registryId ${merchant.registryId}, fee ${merchant.feeBps} bps`,
  );

  const amount = env.WPAY_AMOUNT?.trim() ?? "10000000";
  if (!/^[1-9]\d*$/.test(amount)) {
    throw new Error("WPAY_AMOUNT must be a positive integer string of base units (stroops)");
  }

  const gateway = createGateway(config);
  await ensureFunded(config, gateway, payer.publicKey);

  const invoice = await api.invoices.create({
    merchantId: merchant.id,
    token: asset.token,
    amount,
    memo: "developer-portal quickstart",
    dueAt: new Date(Date.now() + 15 * 60_000),
  });
  console.log(`Created invoice ${invoice.number} for ${amount} base units of ${asset.code}`);
  console.log(`Checkout URL: ${config.webPublicUrl}/?invoice=${encodeURIComponent(invoice.number)}`);

  const publicApi = createPublicApi(config);
  const publicInvoice = await publicApi.invoices.public(invoice.number);
  if (!publicInvoice.asset.verified) {
    throw new Error(`invoice asset ${publicInvoice.asset.token} is not verified; refusing to pay`);
  }
  console.log(
    `Public checkout: ${publicInvoice.merchantName} | ${publicInvoice.asset.label} | ` +
      `fee ${publicInvoice.fee} | net ${publicInvoice.net} | status ${publicInvoice.status}`,
  );

  const paid = await payInvoice({ api: publicApi, config, invoice: publicInvoice, payer });
  console.log(
    `Invoice ${paid.number} is ${paid.status}${paid.txHash ? ` (tx ${paid.txHash})` : ""}`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
