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
  console.log("\n=== Phase 1D-B Credit Note Verification ===");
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
        ti.quantity - coalesce(sum(cni.quantity), 0)
      )::int as "remainingQuantity",
      p.id as "paymentReceiptId",
      p."accountId" as "accountId"
    from "TaxInvoice" i
    inner join "TaxInvoiceItem" ti on ti."taxInvoiceId" = i.id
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
    left join "CreditNote" cn
      on cn."taxInvoiceId" = i.id
      and cn.status = 'ISSUED'
    left join "CreditNoteItem" cni
      on cni."creditNoteId" = cn.id
      and cni."taxInvoiceItemId" = ti.id
    where i.status = 'FINALIZED'
    group by
      i.id,
      i."invoiceCode",
      i."orderId",
      ti.id,
      ti."itemName",
      ti.quantity,
      p.id,
      p."accountId"
    having (
      ti.quantity - coalesce(sum(cni.quantity), 0)
    ) > 0
    order by
      case when p."accountId" is not null then 0 else 1 end,
      i."createdAt" desc
    limit 1
  `;
  const candidate = candidates[0];
  if (!candidate) {
    fail("No finalized invoice item with remaining creditable quantity found. Run backend-full-e2e-check.ps1 once, then rerun this verifier.");
  }
  pass("Finalized invoice item with remaining quantity located");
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
    `/billing/invoices/${candidate.invoiceId}/credit-note`,
    {
      reason: "Phase 1D-B verifier credit note test",
      note: "Created by automated backend verifier",
      items: [
        {
          taxInvoiceItemId: candidate.taxInvoiceItemId,
          quantity: 1,
          reason: "Phase 1D-B item-level credit note verification",
        },
      ],
    },
  );
  if (!createResult?.creditNote?.id) {
    fail("Credit note creation did not return creditNote.id", createResult);
  }
  if (!createResult?.document?.id) {
    fail("Credit note creation did not return PrintableDocument", createResult);
  }
  pass("Credit note created with PrintableDocument archive");
  const creditNoteId = createResult.creditNote.id;
  const detail = await api("GET", `/billing/credit-notes/${creditNoteId}`);
  if (!detail?.id || detail.id !== creditNoteId) {
    fail("Credit note detail endpoint failed", detail);
  }
  pass("Credit note detail loaded");
  const invoiceCreditNotes = await api(
    "GET",
    `/billing/invoices/${candidate.invoiceId}/credit-notes`,
  );
  if (!Array.isArray(invoiceCreditNotes) || invoiceCreditNotes.length === 0) {
    fail("Invoice credit note list endpoint failed", invoiceCreditNotes);
  }
  pass("Invoice credit note list loaded");
  const printResult = await api(
    "POST",
    `/billing/credit-notes/${creditNoteId}/print`,
  );
  if (!printResult?.document?.id) {
    fail("Credit note print did not return PrintableDocument", printResult);
  }
  pass("Credit note print archived");
  const documents = await prisma.printableDocument.findMany({
    where: {
      creditNoteId,
      documentType: "CREDIT_NOTE",
    },
    orderBy: {
      printNumber: "asc",
    },
  });
  if (documents.length < 2) {
    fail("Expected at least two CREDIT_NOTE PrintableDocument rows after create + print.", documents);
  }
  pass("Credit note PrintableDocument rows verified");
  if (candidate.accountId) {
    const ledgerEntry = await prisma.ledgerEntry.findFirst({
      where: {
        sourceId: creditNoteId,
        sourceType: "CreditNote",
        kind: "CreditNote",
      },
      orderBy: {
        createdAt: "desc",
      },
    });
    if (!ledgerEntry) {
      fail("Expected CreditNote LedgerEntry because source invoice payment has accountId.");
    }
    pass("Credit note ledger reversal entry created");
  } else {
    console.log("[WARN] Source invoice had no credit account, ledger reversal was not expected.");
  }
  console.log("\n[PASS] Phase 1D-B Credit Note API verification passed.");
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
