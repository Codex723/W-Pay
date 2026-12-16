#!/usr/bin/env node
/**
 * Removes rows created by `loadtest/seed.cjs` and the k6 scenarios for one
 * K6_RUN. Safe to call repeatedly; stops quietly when the run is already gone.
 *
 * Usage:
 *   DATABASE_URL=... K6_RUN=... node loadtest/cleanup.cjs
 */
"use strict";

const { PrismaClient } = require("@wpay/database");

const prisma = new PrismaClient();
const run = process.env.K6_RUN;
if (!run) {
  console.error("K6_RUN is required");
  process.exit(1);
}

(async () => {
  const emails = [`load-${run}@wpay.test`, `load-admin-${run}@wpay.test`];
  const users = await prisma.user.findMany({
    where: { email: { in: emails } },
    select: { id: true },
  });
  const userIds = users.map((user) => user.id);

  const merchants = await prisma.merchant.findMany({
    where: {
      OR: [
        { name: `Load-${run}` },
        ...(userIds.length > 0 ? [{ ownerUserId: { in: userIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const merchantIds = merchants.map((merchant) => merchant.id);

  const links = await prisma.paymentLink.findMany({
    where: {
      OR: [
        { slug: { startsWith: `load-${run}` } },
        ...(merchantIds.length > 0 ? [{ merchantId: { in: merchantIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const linkIds = links.map((link) => link.id);

  const invoices = await prisma.invoice.findMany({
    where: {
      OR: [
        ...(merchantIds.length > 0 ? [{ merchantId: { in: merchantIds } }] : []),
        ...(linkIds.length > 0 ? [{ paymentLinkId: { in: linkIds } }] : []),
      ],
    },
    select: { id: true, paymentId: true },
  });
  const invoiceIds = invoices.map((invoice) => invoice.id);
  const invoicePaymentIds = invoices
    .map((invoice) => invoice.paymentId)
    .filter((id) => Boolean(id));

  const payments = await prisma.payment.findMany({
    where: {
      OR: [
        ...(merchantIds.length > 0 ? [{ merchantId: { in: merchantIds } }] : []),
        ...(invoicePaymentIds.length > 0 ? [{ id: { in: invoicePaymentIds } }] : []),
      ],
    },
    select: { id: true },
  });
  const paymentIds = payments.map((payment) => payment.id);

  const endpoints = await prisma.webhookEndpoint.findMany({
    where: merchantIds.length > 0 ? { merchantId: { in: merchantIds } } : { id: { in: [] } },
    select: { id: true },
  });
  const endpointIds = endpoints.map((endpoint) => endpoint.id);

  const windows = await prisma.settlementWindow.findMany({
    where: {
      OR: [
        ...(merchantIds.length > 0 ? [{ merchantId: { in: merchantIds } }] : []),
        ...(userIds.length > 0 ? [{ batchKey: { contains: run } }] : []),
      ],
    },
    select: { id: true },
  });
  const windowIds = windows.map((window) => window.id);

  const entityIds = [
    ...merchantIds,
    ...linkIds,
    ...invoiceIds,
    ...paymentIds,
    ...endpointIds,
    ...windowIds,
  ];
  const auditConditions = [];
  if (userIds.length > 0) auditConditions.push({ actorId: { in: userIds } });
  if (entityIds.length > 0) auditConditions.push({ entityId: { in: entityIds } });

  const operations = [];
  if (auditConditions.length > 0) {
    operations.push(prisma.auditLog.deleteMany({ where: { OR: auditConditions } }));
  }
  if (paymentIds.length > 0 || merchantIds.length > 0) {
    operations.push(
      prisma.refund.deleteMany({
        where: {
          OR: [
            ...(paymentIds.length > 0 ? [{ paymentId: { in: paymentIds } }] : []),
            ...(merchantIds.length > 0 ? [{ merchantId: { in: merchantIds } }] : []),
          ],
        },
      }),
    );
  }
  if (endpointIds.length > 0) {
    operations.push(prisma.webhookDelivery.deleteMany({ where: { endpointId: { in: endpointIds } } }));
  }
  if (merchantIds.length > 0) {
    operations.push(prisma.webhookEndpoint.deleteMany({ where: { merchantId: { in: merchantIds } } }));
  }
  if (invoiceIds.length > 0) {
    operations.push(prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } }));
  }
  if (paymentIds.length > 0) {
    operations.push(prisma.payment.deleteMany({ where: { id: { in: paymentIds } } }));
  }
  if (linkIds.length > 0) {
    operations.push(prisma.paymentLink.deleteMany({ where: { id: { in: linkIds } } }));
  }
  if (windowIds.length > 0) {
    operations.push(prisma.settlementEntry.deleteMany({ where: { settlementWindowId: { in: windowIds } } }));
    operations.push(prisma.settlementWindow.deleteMany({ where: { id: { in: windowIds } } }));
  }
  if (userIds.length > 0) {
    operations.push(prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } }));
    operations.push(prisma.notification.deleteMany({ where: { userId: { in: userIds } } }));
    operations.push(prisma.apiKey.deleteMany({ where: { userId: { in: userIds } } }));
  }
  if (merchantIds.length > 0) {
    operations.push(prisma.notification.deleteMany({ where: { merchantId: { in: merchantIds } } }));
    operations.push(prisma.apiKey.deleteMany({ where: { merchantId: { in: merchantIds } } }));
  }
  if (userIds.length > 0 || run) {
    const idempotencyConditions = [{ key: { startsWith: `load-${run}` } }];
    for (const id of userIds) idempotencyConditions.push({ scope: { contains: id } });
    operations.push(prisma.idempotencyKey.deleteMany({ where: { OR: idempotencyConditions } }));
  }
  if (merchantIds.length > 0) {
    operations.push(prisma.merchant.deleteMany({ where: { id: { in: merchantIds } } }));
  }
  if (userIds.length > 0) {
    operations.push(prisma.user.deleteMany({ where: { id: { in: userIds } } }));
  }

  if (operations.length > 0) await prisma.$transaction(operations);
  console.log(
    JSON.stringify({
      run,
      deleted: {
        users: userIds.length,
        merchants: merchantIds.length,
        invoices: invoiceIds.length,
        payments: paymentIds.length,
        links: linkIds.length,
        endpoints: endpointIds.length,
        windows: windowIds.length,
      },
    }),
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
