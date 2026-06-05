const fs = require("fs");
const path = require("path");
const schemaFile = path.resolve("./prisma/schema.prisma");
const controllerFile = path.resolve("./src/modules/orders/controllers/orders.controller.ts");
const serviceFile = path.resolve("./src/modules/orders/services/orders.service.ts");
for (const file of [schemaFile, controllerFile, serviceFile]) {
  if (!fs.existsSync(file)) {
    throw new Error("Missing file: " + file);
  }
}
fs.copyFileSync(schemaFile, path.resolve("./prisma/schema.backup-before-pos-order-control.prisma"));
fs.copyFileSync(controllerFile, path.resolve("./src/modules/orders/controllers/orders.controller.backup-before-pos-order-control.ts"));
fs.copyFileSync(serviceFile, path.resolve("./src/modules/orders/services/orders.service.backup-before-pos-order-control.ts"));
let schema = fs.readFileSync(schemaFile, "utf8");
let controller = fs.readFileSync(controllerFile, "utf8");
let service = fs.readFileSync(serviceFile, "utf8");
/* =========================================================
   1) Prisma schema: Business relation
========================================================= */
if (!schema.includes("posOrderControlSetting")) {
  schema = schema.replace(
    "  users                       User[]",
    "  users                       User[]\n  posOrderControlSetting      PosOrderControlSetting?"
  );
}
/* =========================================================
   2) Prisma schema: add PosOrderControlSetting model
========================================================= */
if (!schema.includes("model PosOrderControlSetting")) {
  const modelBlock = `
model PosOrderControlSetting {
  id                       String   @id @default(cuid())
  businessId               String   @unique
  voidTimeLimitMinutes     Int      @default(60)
  voidAllowedRoles         String[] @default(["OWNER", "MANAGER"])
  voidAllowedUserIds       String[] @default([])
  transferAllowedRoles     String[] @default(["OWNER", "MANAGER", "CASHIER", "WAITER"])
  mergeAllowedRoles        String[] @default(["OWNER", "MANAGER", "CASHIER"])
  createdAt                DateTime @default(now())
  updatedAt                DateTime @updatedAt
  business                 Business @relation(fields: [businessId], references: [id])
  @@index([businessId])
}
`;
  const marker = "\nmodel User {";
  if (!schema.includes(marker)) {
    throw new Error("Could not find model User marker in schema.");
  }
  schema = schema.replace(marker, "\n" + modelBlock + "model User {");
}
/* =========================================================
   3) Orders controller: add control settings endpoints
========================================================= */
if (!controller.includes("getOrderControlSettings(")) {
  const insertAfter = "  constructor(private readonly ordersService: OrdersService) {}\n";
  const endpoints = `
  @Get('control-settings')
  @Roles('OWNER', 'MANAGER')
  getOrderControlSettings(@Req() req: AuthRequest) {
    return this.ordersService.getOrderControlSettings(req.user.businessId);
  }
  @Patch('control-settings')
  @Roles('OWNER', 'MANAGER')
  updateOrderControlSettings(
    @Req() req: AuthRequest,
    @Body() dto: Record<string, unknown>,
  ) {
    return this.ordersService.updateOrderControlSettings(
      req.user.businessId,
      dto,
    );
  }
`;
  if (!controller.includes(insertAfter)) {
    throw new Error("Could not find controller constructor marker.");
  }
  controller = controller.replace(insertAfter, insertAfter + endpoints);
}
/* =========================================================
   4) Orders controller: pass userId and role to void service
========================================================= */
controller = controller.replace(
`    return this.ordersService.voidPlacedOrderItem(
      req.user.businessId,
      id,
      itemId,
      reason,
      note,
    );`,
`    return this.ordersService.voidPlacedOrderItem(
      req.user.businessId,
      id,
      itemId,
      req.user.userId,
      req.user.role,
      reason,
      note,
    );`
);
/* =========================================================
   5) Orders service: import ForbiddenException
========================================================= */
service = service.replace(
`  BadRequestException,
  Injectable,`,
`  BadRequestException,
  ForbiddenException,
  Injectable,`
);
/* =========================================================
   6) Orders service: add settings helpers after constructor
========================================================= */
if (!service.includes("async getOrderControlSettings(")) {
  const constructorMarker = "  constructor(private readonly prisma: PrismaService) {}\n";
  const helperBlock = `
  private readonly allowedUserRoles = [
    'OWNER',
    'MANAGER',
    'CASHIER',
    'WAITER',
    'KITCHEN',
    'BAR',
    'ACCOUNTANT',
  ];
  private cleanRoleList(value: unknown, fallback: string[]) {
    if (!Array.isArray(value)) return fallback;
    const cleaned = value
      .map((role) => String(role || '').trim().toUpperCase())
      .filter((role) => this.allowedUserRoles.includes(role));
    return cleaned.length > 0 ? Array.from(new Set(cleaned)) : fallback;
  }
  private cleanUserIdList(value: unknown) {
    if (!Array.isArray(value)) return [];
    return Array.from(
      new Set(
        value
          .map((item) => String(item || '').trim())
          .filter((item) => item.length > 0),
      ),
    );
  }
  async getOrderControlSettings(businessId: string) {
    return this.prisma.posOrderControlSetting.upsert({
      where: { businessId },
      update: {},
      create: {
        businessId,
        voidTimeLimitMinutes: 60,
        voidAllowedRoles: ['OWNER', 'MANAGER'],
        voidAllowedUserIds: [],
        transferAllowedRoles: ['OWNER', 'MANAGER', 'CASHIER', 'WAITER'],
        mergeAllowedRoles: ['OWNER', 'MANAGER', 'CASHIER'],
      },
    });
  }
  async updateOrderControlSettings(
    businessId: string,
    dto: Record<string, unknown>,
  ) {
    const existing = await this.getOrderControlSettings(businessId);
    const rawLimit = Number(dto.voidTimeLimitMinutes);
    const voidTimeLimitMinutes =
      Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= 1440
        ? rawLimit
        : existing.voidTimeLimitMinutes;
    return this.prisma.posOrderControlSetting.update({
      where: { businessId },
      data: {
        voidTimeLimitMinutes,
        voidAllowedRoles: this.cleanRoleList(
          dto.voidAllowedRoles,
          existing.voidAllowedRoles,
        ),
        voidAllowedUserIds: this.cleanUserIdList(dto.voidAllowedUserIds),
        transferAllowedRoles: this.cleanRoleList(
          dto.transferAllowedRoles,
          existing.transferAllowedRoles,
        ),
        mergeAllowedRoles: this.cleanRoleList(
          dto.mergeAllowedRoles,
          existing.mergeAllowedRoles,
        ),
      },
    });
  }
`;
  if (!service.includes(constructorMarker)) {
    throw new Error("Could not find service constructor marker.");
  }
  service = service.replace(constructorMarker, constructorMarker + helperBlock);
}
/* =========================================================
   7) Orders service: replace voidPlacedOrderItem with timed permission version
========================================================= */
const voidStart = service.indexOf("  async voidPlacedOrderItem(");
const voidEndMarker = "  private toNumber(value: unknown)";
const voidEnd = service.indexOf(voidEndMarker, voidStart);
if (voidStart < 0 || voidEnd < 0 || voidEnd <= voidStart) {
  throw new Error("Could not locate voidPlacedOrderItem function.");
}
const newVoidFunction = `  async voidPlacedOrderItem(
    businessId: string,
    orderId: string,
    orderItemId: string,
    userId: string,
    userRole: string,
    reason: unknown,
    note?: unknown,
  ) {
    const cleanReason = String(reason || '').trim();
    const cleanNote = String(note || '').trim();
    if (cleanReason.length < 2) {
      throw new BadRequestException('Void reason is required');
    }
    const settings = await this.getOrderControlSettings(businessId);
    const normalizedRole = String(userRole || '').trim().toUpperCase();
    const isRoleAllowed = settings.voidAllowedRoles.includes(normalizedRole);
    const isUserAllowed = settings.voidAllowedUserIds.includes(userId);
    if (!isRoleAllowed && !isUserAllowed) {
      throw new ForbiddenException(
        'You are not allowed to void placed items. Ask manager/owner for permission.',
      );
    }
    const orderItem = await this.prisma.orderItem.findFirst({
      where: {
        id: orderItemId,
        orderId,
        businessId,
      },
      include: {
        order: true,
        menuItem: true,
      },
    });
    if (!orderItem) {
      throw new NotFoundException('Order item not found');
    }
    if (
      orderItem.order.status === OrderStatus.COMPLETED ||
      orderItem.order.status === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException('Cannot void item in closed order');
    }
    if (orderItem.status === OrderItemStatus.PENDING) {
      throw new BadRequestException('Pending items should be removed, not voided');
    }
    if (orderItem.status === OrderItemStatus.CANCELLED) {
      throw new BadRequestException('This item is already cancelled');
    }
    const placedAt = orderItem.updatedAt || orderItem.createdAt;
    const ageMinutes = Math.floor(
      (Date.now() - new Date(placedAt).getTime()) / 60000,
    );
    if (ageMinutes > settings.voidTimeLimitMinutes) {
      throw new ForbiddenException(
        \`Void time limit expired. Items can only be voided within \${settings.voidTimeLimitMinutes} minute(s) after sending.\`,
      );
    }
    await this.prisma.orderItem.update({
      where: {
        id: orderItem.id,
      },
      data: {
        status: OrderItemStatus.CANCELLED,
        note: cleanNote
          ? \`VOID REASON: \${cleanReason} | NOTE: \${cleanNote} | VOIDED BY: \${userId} | ROLE: \${normalizedRole} | AGE_MIN: \${ageMinutes}\`
          : \`VOID REASON: \${cleanReason} | VOIDED BY: \${userId} | ROLE: \${normalizedRole} | AGE_MIN: \${ageMinutes}\`,
      },
    });
    return this.getOrderById(businessId, orderId);
  }
`;
service = service.slice(0, voidStart) + newVoidFunction + service.slice(voidEnd);
/* =========================================================
   8) Save
========================================================= */
fs.writeFileSync(schemaFile, schema, "utf8");
fs.writeFileSync(controllerFile, controller, "utf8");
fs.writeFileSync(serviceFile, service, "utf8");
console.log("POS order control settings + void time-limit enforcement patched.");
console.log("Backups created.");
