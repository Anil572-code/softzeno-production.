const { PrismaClient, ProductionTicketStatus } = require("@prisma/client");
const prisma = new PrismaClient();
const BASE_URL = "http://localhost:5000";
function toNumber(value) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}
function decodeJwt(token) {
  const payload = token.split(".")[1];
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}
async function api(path, options = {}, token = null) {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(`${options.method || "GET"} ${path} failed: ${response.status} ${JSON.stringify(data)}`);
  }
  return data;
}
async function main() {
  const login = await api("/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: "admin@cassi.com",
      password: "Cassi@12345",
    }),
  });
  const token = login.accessToken;
  const payload = decodeJwt(token);
  const businessId = payload.businessId;
  if (!businessId) {
    throw new Error("Could not read businessId from JWT token.");
  }
  const recipes = await prisma.inventoryRecipeIngredient.findMany({
    where: {
      businessId,
      isActive: true,
      menuItem: {
        isDeleted: false,
        isAvailable: true,
        showInPOS: true,
      },
      inventoryItem: {
        isActive: true,
        isTrashed: false,
      },
    },
    include: {
      menuItem: {
        include: {
          department: true,
        },
      },
      inventoryItem: true,
    },
    orderBy: { createdAt: "asc" },
  });
  if (recipes.length === 0) {
    throw new Error("No active recipe mapping found for a POS-visible menu item with department.");
  }
  const groups = new Map();
  for (const recipe of recipes) {
    const rows = groups.get(recipe.menuItemId) || [];
    rows.push(recipe);
    groups.set(recipe.menuItemId, rows);
  }
  let selectedGroup = null;
  for (const rows of groups.values()) {
    const enoughStock = rows.every((recipe) => {
      const required = toNumber(recipe.quantity) * (1 + toNumber(recipe.wastePercent) / 100);
      return toNumber(recipe.inventoryItem.currentStock) >= required;
    });
    if (enoughStock) {
      selectedGroup = rows;
      break;
    }
  }
  if (!selectedGroup) {
    throw new Error("Recipe mappings exist, but no mapped menu item has enough stock. Add stock first.");
  }
  const menuItem = selectedGroup[0].menuItem;
  console.log("Selected Menu:", menuItem.name, menuItem.id);
  console.log("Selected Department:", menuItem.department?.name);
  const beforeItems = await prisma.inventoryItem.findMany({
    where: {
      id: { in: selectedGroup.map((recipe) => recipe.inventoryItemId) },
    },
    orderBy: { name: "asc" },
  });
  console.log("Before stock:");
  console.table(
    beforeItems.map((item) => ({
      id: item.id,
      name: item.name,
      currentStock: String(item.currentStock),
    }))
  );
  const order = await api("/orders", {
    method: "POST",
    body: JSON.stringify({
      customerName: "Recipe Flow Test",
      note: "Testing POS recipe reservation and deduction",
    }),
  }, token);
  console.log("Created order:", order.id);
  const orderItem = await api(`/orders/${order.id}/items`, {
    method: "POST",
    body: JSON.stringify({
      menuItemId: menuItem.id,
      quantity: 1,
      note: "Recipe stock test",
    }),
  }, token);
  console.log("Added order item:", orderItem.id);
  await api(`/orders/${order.id}/send-to-production`, {
    method: "POST",
  }, token);
  console.log("Sent to production.");
  const reservationsAfterSend = await prisma.inventoryStockReservation.findMany({
    where: { orderId: order.id },
    orderBy: { createdAt: "asc" },
  });
  console.log("Reservations after send:");
  console.table(
    reservationsAfterSend.map((row) => ({
      id: row.id,
      inventoryItemId: row.inventoryItemId,
      quantity: String(row.quantity),
      status: row.status,
    }))
  );
  if (reservationsAfterSend.length === 0) {
    throw new Error("No reservations created. Check whether reserveInventoryForOrderItems is injected into sendOrderToProduction().");
  }
  const afterReservationItems = await prisma.inventoryItem.findMany({
    where: {
      id: { in: selectedGroup.map((recipe) => recipe.inventoryItemId) },
    },
    orderBy: { name: "asc" },
  });
  console.log("After reservation stock, should be same as before:");
  console.table(
    afterReservationItems.map((item) => ({
      id: item.id,
      name: item.name,
      currentStock: String(item.currentStock),
    }))
  );
  const ticketResult = await prisma.productionTicket.updateMany({
    where: { orderId: order.id },
    data: {
      status: ProductionTicketStatus.COMPLETED,
      completedAt: new Date(),
    },
  });
  console.log("Production tickets completed:", ticketResult.count);
  const completedOrder = await api(`/orders/${order.id}/complete`, {
    method: "PATCH",
  }, token);
  console.log("Completed order status:", completedOrder.status);
  const reservationsAfterComplete = await prisma.inventoryStockReservation.findMany({
    where: { orderId: order.id },
    orderBy: { createdAt: "asc" },
  });
  console.log("Reservations after complete:");
  console.table(
    reservationsAfterComplete.map((row) => ({
      id: row.id,
      inventoryItemId: row.inventoryItemId,
      quantity: String(row.quantity),
      status: row.status,
      consumedMovementId: row.consumedMovementId,
    }))
  );
  const afterCompleteItems = await prisma.inventoryItem.findMany({
    where: {
      id: { in: selectedGroup.map((recipe) => recipe.inventoryItemId) },
    },
    orderBy: { name: "asc" },
  });
  console.log("After complete stock, should be reduced:");
  console.table(
    afterCompleteItems.map((item) => ({
      id: item.id,
      name: item.name,
      currentStock: String(item.currentStock),
    }))
  );
  const movements = await prisma.inventoryStockMovement.findMany({
    where: {
      businessId,
      referenceType: "POS_ORDER_RECIPE_CONSUMPTION",
      referenceId: order.id,
    },
    orderBy: { createdAt: "asc" },
  });
  console.log("Recipe deduction movements:");
  console.table(
    movements.map((movement) => ({
      id: movement.id,
      itemId: movement.itemId,
      actionType: movement.actionType,
      quantity: String(movement.quantity),
      stockBefore: String(movement.stockBefore),
      stockAfter: String(movement.stockAfter),
      referenceType: movement.referenceType,
    }))
  );
  if (movements.length === 0) {
    throw new Error("No POS_ORDER_RECIPE_CONSUMPTION movement created.");
  }
  console.log("POS recipe reservation and final deduction test PASSED.");
}
main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

