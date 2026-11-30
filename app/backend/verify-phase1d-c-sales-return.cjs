const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const baseUrl = process.env.SZ_BASE_URL || "http://localhost:5000";
const email = process.env.SZ_EMAIL;
const password = process.env.SZ_PASSWORD;
let token = "";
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
        text,
        data,
      };
    }
    throw new Error(`${method} ${path} failed: ${response.status} ${text}`);
  }
  return data;
}
function pass(message) {
  console.log(`[PASS] ${message}`);
}
function fail(message, extra = null) {
  console.error(`[FAIL] ${message}`);
  if (extra) console.error(extra);
  process.exit(1);
}
async function main() {
  console.log("\n=== Phase 1D-C Sales Return Verification ===");
  if (!email || !password) {
    fail("Missing SZ_EMAIL or SZ_PASSWORD.");
  }
  const login = await api("POST", "/auth/login", {
    email,
    password,
  });
  if (!login?.accessToken) {
    fail("Login failed.");
  }
  token = login.accessToken;
  pass("Login");
  const candidates = await prisma.$queryRaw`
    select
      i.id as "invoiceId",
      i."invoiceCode" as "invoiceCode",
      i."orderId" as "orderId",
      ti.id as "taxInvoiceItemId",
      ti."itemName" as "itemName",
      ti.quantity as "invoiceQuantity",
      (
        ti.quantity
        - coalesce(cn_qty."creditedQuantity", 0)
        - coalesce(sr_qty."returnedQuantity", 0)
      )::int as "remainingQuantity",
      p.id as "paymentReceiptId",
      p."accountId" as "accountId"
    from "TaxInvoice" i
    inner join "TaxInvoiceItem" ti on ti."taxInvoiceId" = i.id
    left join lateral (
      select
        coalesce(sum(cni.quantity), 0)::int as "creditedQuantity"
      from "CreditNoteItem" cni
      inner join "CreditNote" cn on cn.id = cni."creditNoteId"
      where cn."taxInvoiceId" = i.id
        and cn.status = 'ISSUED'
        and cni."taxInvoiceItemId" = ti.id
    ) cn_qty on true
    left join lateral (
      select
        coalesce(sum(sri.quantity), 0)::int as "returnedQuantity"
      from "SalesReturnItem" sri
      inner join "SalesReturn" sr on sr.id = sri."salesReturnId"
      where sr."taxInvoiceId" = i.id
        and sr.status = 'ISSUED'
        and sri."taxInvoiceItemId" = ti.id
    ) sr_qty on true
    left join lateral (
      select
        p2.id,
        p2."accountId"
      from "PaymentReceipt" p2
      where p2."taxInvoiceId" = i.id
        and p2.status not in ('Voided', 'Refunded', 'Failed')
      order by p2."createdAt" desc
      limit 1
    ) p on true
    where i.status = 'FINALIZED'
      and (
        ti.quantity
        - coalesce(cn_qty."creditedQuantity", 0)
        - coalesce(sr_qty."returnedQuantity", 0)
      ) = 1
    order by
      case when p."accountId" is not null then 0 else 1 end,
      i."createdAt" desc
    limit 1
  `;
  const candidate = candidates[0];
  if (!candidate) {
    fail("No finalized invoice item with exactly 1 remaining returnable quantity found. Run backend-full-e2e-check.ps1 once, then rerun this verifier.");
  }
  pass("Finalized invoice item with remaining returnable quantity located");
  console.log({
    invoiceId: candidate.invoiceId,
    invoiceCode: candidate.invoiceCode,
    taxInvoiceItemId: candidate.taxInvoiceItemId,
    itemName: candidate.itemName,
    remainingQuantity: candidate.remainingQuantity,
    paymentReceiptId: candidate.paymentReceiptId,
    accountId: candidate.accountId,
  });
  const createResult = await api(
    "POST",
    `/billing/invoices/${candidate.invoiceId}/sales-return`,
    {
      reason: "Phase 1D-C verifier sales return test",
      note: "Created by automated backend verifier",
      items: [
        {
          taxInvoiceItemId: candidate.taxInvoiceItemId,
          quantity: 1,
          returnToStock: false,
          reason: "Phase 1D-C item-level sales return verification",
        },
      ],
    },
  );
  if (!createResult?.salesReturn?.id) {
    fail("Sales return creation did not return salesReturn.id", createResult);
  }
  if (!createResult?.document?.id) {
    fail("Sales return creation did not return PrintableDocument", createResult);
  }
  pass("Sales return created with PrintableDocument archive");
  const salesReturnId = createResult.salesReturn.id;
  const duplicateReturn = await api(
    "POST",
    `/billing/invoices/${candidate.invoiceId}/sales-return`,
    {
      reason: "Phase 1D-C duplicate over-return protection test",
      items: [
        {
          taxInvoiceItemId: candidate.taxInvoiceItemId,
          quantity: 1,
          returnToStock: false,
          reason: "This duplicate return should be blocked",
        },
      ],
    },
    true,
  );
  if (!duplicateReturn.failed) {
    fail("Over-return protection failed. Duplicate sales return was allowed.");
  }
  pass("Over-return protection blocked duplicate sales return");
  const detail = await api("GET", `/billing/sales-returns/${salesReturnId}`);
  if (!detail?.id || detail.id !== salesReturnId) {
    fail("Sales return detail endpoint failed", detail);
  }
  pass("Sales return detail loaded");
  const invoiceSalesReturns = await api(
    "GET",
    `/billing/invoices/${candidate.invoiceId}/sales-returns`,
  );
  if (!Array.isArray(invoiceSalesReturns) || invoiceSalesReturns.length === 0) {
    fail("Invoice sales return list endpoint failed", invoiceSalesReturns);
  }
  pass("Invoice sales return list loaded");
  const printResult = await api(
    "POST",
    `/billing/sales-returns/${salesReturnId}/print`,
  );
  if (!printResult?.document?.id) {
    fail("Sales return print did not return PrintableDocument", printResult);
  }
  pass("Sales return print archived");
  const documents = await prisma.printableDocument.findMany({
    where: {
      salesReturnId,
      documentType: "SALES_RETURN",
    },
    orderBy: {
      printNumber: "asc",
    },
  });
  if (documents.length < 2) {
    fail("Expected at least two SALES_RETURN PrintableDocument rows after create + print.", documents);
  }
  pass("Sales return PrintableDocument rows verified");
  if (candidate.accountId) {
    const ledgerEntry = await prisma.ledgerEntry.findFirst({
      where: {
        sourceId: salesReturnId,
        sourceType: "SalesReturn",
        kind: "SalesReturn",
      },
      orderBy: {
        createdAt: "desc",
      },
    });
    if (!ledgerEntry) {
      fail("Expected SalesReturn LedgerEntry because source invoice payment has accountId.");
    }
    pass("Sales return ledger reversal entry created");
  } else {
    console.log("[WARN] Source invoice had no credit account, ledger reversal was not expected.");
  }
  console.log("\n[PASS] Phase 1D-C Sales Return API verification passed.");
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
