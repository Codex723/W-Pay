import type { TransactionIntent } from "@wpay/types";

export interface AdminMerchant {
  id: string;
  name: string;
  ownerAddress: string;
  settlementAddress: string;
  status: string;
  feeBps: number;
  registryId: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  actorAddress: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  metadata: unknown;
  ip: string | null;
  createdAt: string;
}

export interface IndexerStatus {
  unresolvedFailures: number;
  checkpoints: Array<{ contractId: string; lastLedger: number; updatedAt: string }>;
  recent: Array<{
    id: string;
    contractId: string;
    txHash: string;
    ledger: number;
    kind: string;
    reason: string;
    attempts: number;
    createdAt: string;
  }>;
}

export interface IndexerFailure {
  id: string;
  contractId: string;
  eventIndex: number;
  txHash: string;
  ledger: number;
  kind: string;
  reason: string;
  attempts: number;
  createdAt: string;
}

export interface TreasuryOverview {
  feeRevenue: string;
  grossVolume: string;
  refundedVolume: string;
  paymentCount: number;
  vaultConfigured: boolean;
}

export interface SettlementRow {
  id: string;
  token: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  total: string;
}

export interface PendingIntent {
  intent: TransactionIntent;
  description: string;
  after?: () => void | Promise<void>;
}
