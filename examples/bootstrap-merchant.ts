/**
 * Sandbox merchant bootstrap for a deployed, initialised contract set.
 *
 * 1. wallet-authenticate the merchant and create its PENDING API merchant row
 * 2. register the owner in MerchantRegistry (signed by the merchant)
 * 3. approve it on chain with an account holding the Operator role
 * 4. wait for the indexer to project registryId + ACTIVE into the API
 *
 * Contracts must already be deployed and initialised, and the indexer + API
 * must be running (local stack or Testnet). This does not deploy contracts.
 */
import { calls, scv } from "@wpay/sdk";
import { assertExecutionAllowed, loadExampleConfig, requireEnv } from "./config";
import {
  createGateway,
  createPublicApi,
  ensureFunded,
  invokeContract,
  loginWithWallet,
  merchantSignerFromEnv,
  signerFromSecret,
} from "./lib";

const FEE_BPS = 250;

async function main(): Promise<void> {
  const env = process.env;
  const config = loadExampleConfig(env);
  assertExecutionAllowed(config, env);

  const merchantSigner = merchantSignerFromEnv(config, env);
  const operatorSigner = signerFromSecret(requireEnv("WPAY_OPERATOR_SECRET", env), config);
  const gateway = createGateway(config);
  if (!gateway.hasContract("merchantRegistry")) {
    throw new Error("CONTRACT_MERCHANT_REGISTRY_ID must point at an initialised MerchantRegistry");
  }

  await ensureFunded(config, gateway, merchantSigner.publicKey);
  await ensureFunded(config, gateway, operatorSigner.publicKey);

  const api = createPublicApi(config);
  await loginWithWallet(api, merchantSigner);

  const settlementAddress = env.WPAY_MERCHANT_SETTLEMENT_ADDRESS?.trim() || merchantSigner.publicKey;
  const merchantName = (env.WPAY_MERCHANT_NAME?.trim() || "Sandbox Merchant").slice(0, 64);

  const ownMerchants = await api.merchants.list({ limit: 100 });
  let merchant = ownMerchants.items.find((item) => item.ownerAddress === merchantSigner.publicKey);
  if (!merchant) {
    merchant = await api.merchants.create({
      name: merchantName,
      ownerAddress: merchantSigner.publicKey,
      settlementAddress,
      feeBps: FEE_BPS,
      description: "Created by examples/bootstrap-merchant.ts",
    });
    console.log(`Created API merchant ${merchant.id} (${merchant.status})`);
  }

  let registryId = await gateway
    .read<bigint | null>({
      contract: "merchantRegistry",
      method: "merchant_of",
      args: [scv.address(merchantSigner.publicKey)],
      source: merchantSigner.publicKey,
    })
    .catch(() => null);
  if (registryId === null || registryId === undefined) {
    await invokeContract({
      gateway,
      signer: merchantSigner,
      contract: "merchantRegistry",
      method: "register",
      args: [
        scv.address(merchantSigner.publicKey),
        scv.address(settlementAddress),
        scv.string(merchantName),
        scv.u32(FEE_BPS),
      ],
    });
    registryId = await gateway.read<bigint | null>({
      contract: "merchantRegistry",
      method: "merchant_of",
      args: [scv.address(merchantSigner.publicKey)],
      source: merchantSigner.publicKey,
    });
    if (registryId === null || registryId === undefined) {
      throw new Error("merchant_registry.register succeeded but merchant_of returned no id");
    }
    console.log(`Registered merchant on chain with id ${registryId.toString()}`);
  } else {
    console.log(`Merchant already registered on chain with id ${registryId.toString()}`);
  }

  const active = await gateway.read<boolean>({
    contract: "merchantRegistry",
    method: "is_active",
    args: [scv.u64(registryId)],
    source: operatorSigner.publicKey,
  });
  if (!active) {
    const approval = calls.approveMerchant(operatorSigner.publicKey, registryId);
    try {
      await invokeContract({
        gateway,
        signer: operatorSigner,
        contract: approval.contract,
        method: approval.method,
        args: approval.args,
      });
    } catch (error) {
      throw new Error(
        `operator ${operatorSigner.publicKey} could not approve merchant ${registryId.toString()}. ` +
          `Confirm it holds the contract Operator role and is funded: ` +
          `${error instanceof Error ? error.message : String(error)}`,
      );
    }
    console.log(`Approved merchant ${registryId.toString()}`);
  }

  const waitMs = Number(env.WPAY_REGISTRY_WAIT_MS ?? "120000");
  const deadline = Date.now() + waitMs;
  let projected = false;
  while (Date.now() < deadline) {
    const current = await api.merchants.get(merchant.id);
    if (current.registryId === registryId.toString() && current.status === "ACTIVE") {
      projected = true;
      console.log("");
      console.log("Merchant is ready. Export these for the other examples:");
      console.log(`export WPAY_MERCHANT_ID=${merchant.id}`);
      console.log(`export WPAY_MERCHANT_SECRET=<the merchant secret you used>`);
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
  if (!projected) {
    throw new Error(
      `merchant ${merchant.id} was not projected as ACTIVE with registryId ${registryId.toString()} ` +
        `within ${waitMs} ms. Make sure the indexer is running and can read the merchant_registry events.`,
    );
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
