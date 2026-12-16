/**
 * Payment-link sandbox flow:
 * create a reusable link -> inspect its public view -> redeem it for a fresh
 * invoice -> pay that invoice with the payer key.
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

  const merchantId = requireEnv("WPAY_MERCHANT_ID", env);
  const merchantSigner = merchantSignerFromEnv(config, env);
  const payer = payerSignerFromEnv(config, env);

  const merchantApi = createPublicApi(config);
  await loginWithWallet(merchantApi, merchantSigner);
  const merchant = await requireActiveMerchant(merchantApi, merchantId, merchantSigner.publicKey);
  const asset = await resolveVerifiedAsset(merchantApi, env.WPAY_TOKEN_CODE ?? "XLM");
  const amount = env.WPAY_AMOUNT?.trim() ?? "10000000";
  if (!/^[1-9]\d*$/.test(amount)) {
    throw new Error("WPAY_AMOUNT must be a positive integer string of base units (stroops)");
  }

  const link = await merchantApi.paymentLinks.create({
    merchantId: merchant.id,
    token: asset.token,
    amount,
    description: "W-Pay developer portal payment link example",
    maxUses: 1,
    expiresAt: new Date(Date.now() + 60 * 60_000),
  });
  console.log(`Payment link created: ${link.slug}`);
  console.log(`Share this checkout URL: ${config.webPublicUrl}/?link=${encodeURIComponent(link.slug)}`);

  const publicApi = createPublicApi(config);
  const preview = await publicApi.paymentLinks.public(link.slug);
  console.log(
    `Public link view: ${preview.merchantName} | ${preview.asset.label} | ` +
      `verified ${preview.asset.verified} | redeemable ${preview.redeemable}`,
  );

  const gateway = createGateway(config);
  await ensureFunded(config, gateway, payer.publicKey);

  const invoice = await publicApi.paymentLinks.redeem(link.slug);
  console.log(`Redeemed link into invoice ${invoice.number} (status ${invoice.status})`);

  const paid = await payInvoice({ api: publicApi, config, invoice, payer });
  console.log(
    `Invoice ${paid.number} is ${paid.status}${paid.txHash ? ` (tx ${paid.txHash})` : ""}`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
