const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const baseUrl = process.env.SZ_BASE_URL || "http://localhost:5000";
const email = process.env.SZ_EMAIL;
const password = process.env.SZ_PASSWORD;
let token = "";
let failed = false;
function fail(message, extra = null) {
  failed = true;
  console.error(`[FAIL] ${message}`);
  if (extra) console.error(extra);
}
function pass(message) {
  console.log(`[PASS] ${message}`);
}
async function api(method, path, body, allowFail = false) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    if (allowFail) {
      return {
        failed: true,
        status: response.status,
        data,
        text,
      };
    }
    throw new Error(`${method} ${path} failed: ${response.status} ${text}`);
  }
  return data;
}
function responseText(result) {
  return `${result?.text || ""} ${JSON.stringify(result?.data || {})}`;
}
async function main() {
  console.log("\n=== Backend Phase 1C Verification ===");
  console.log("Base URL:", baseUrl);
  console.log("Email:", email);
  if (!email || !password) {
    throw new Error("Missing SZ_EMAIL or SZ_PASSWORD.");
  }
  const login = await api("POST", "/auth/login", {
    email,
    password,
  });
  if (!login?.accessToken) {
    throw new Error("Login did not return accessToken.");
  }
  token = login.accessToken;
  pass("Login");
  const payments = await prisma.$queryRaw`
    select
      p.id as "paymentId",
      p."orderId" as "orderId",
      p."taxInvoiceId" as "invoiceId",
      p."receiptNumber" as "receiptNumber",
      p.status as "paymentStatus",
      p.amount as "amount",
      p."createdAt" as "createdAt"
    from "PaymentReceipt" p
    inner join "TaxInvoice" i on i.id = p."taxInvoiceId"
    where p."taxInvoiceId" is not null
      and p."orderId" is not null
      and p.status not in ('Voided', 'Refunded', 'Failed')
      and i.status = 'FINALIZED'
    order by p."createdAt" desc
    limit 1
  `;
  const payment = payments[0];
  if (!payment?.orderId || !payment?.invoiceId) {
    throw new Error("No finalized paid invoice found. Run backend-full-e2e-check.ps1 once to create a fresh settled invoice.");
  }
  pass("Latest FINALIZED paid invoice located");
  console.log({
    paymentId: payment.paymentId,
    orderId: payment.orderId,
    invoiceId: payment.invoiceId,
    receiptNumber: payment.receiptNumber,
    status: payment.paymentStatus,
    amount: payment.amount?.toString?.() ?? payment.amount,
    createdAt: payment.createdAt,
  });
  const legacyPay = await api(
    "POST",
    `/billing/orders/${payment.orderId}/pay`,
    {
      parts: [
        {
          method: "Cash",
          amount: 1,
        },
      ],
      note: "Phase 1C legacy pay endpoint verification",
    },
    true,
  );
  if (!legacyPay.failed) {
    fail("Legacy /pay endpoint failed as expected");
  } else {
    pass("Legacy /pay endpoint failed as expected");
  }
  const legacyPayText = responseText(legacyPay);
  if (!legacyPayText.includes("Legacy payment endpoint is disabled")) {
    fail("Legacy /pay endpoint is disabled with correct message", legacyPayText);
  } else {
    pass("Legacy /pay endpoint is disabled with correct message");
  }
  const voidAttempt = await api(
    "PATCH",
    `/billing/invoices/${payment.invoiceId}/void`,
    {
      reason: "Phase 1C should block direct void because payment exists",
    },
    true,
  );
  if (!voidAttempt.failed) {
    fail("Direct invoice void failed as expected", voidAttempt);
  } else {
    pass("Direct invoice void failed as expected");
  }
  const voidText = responseText(voidAttempt);
  if (!voidText.includes("active payment receipt")) {
    fail("Direct invoice void is blocked when active payment exists", voidText);
  } else {
    pass("Direct invoice void is blocked when active payment exists");
  }
  if (failed) {
    throw new Error("Backend Phase 1C verification failed.");
  }
  console.log("\n[PASS] Backend Phase 1C verification passed.");
}
main()
  .catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
