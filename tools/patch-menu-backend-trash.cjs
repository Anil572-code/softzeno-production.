const fs = require("fs");
const path = require("path");
const serviceFile = path.join(
  process.cwd(),
  "app",
  "backend",
  "src",
  "modules",
  "menu",
  "services",
  "menu.service.ts"
);
const controllerFile = path.join(
  process.cwd(),
  "app",
  "backend",
  "src",
  "modules",
  "menu",
  "controllers",
  "menu.controller.ts"
);
for (const file of [serviceFile, controllerFile]) {
  if (!fs.existsSync(file)) throw new Error("Missing file: " + file);
  fs.copyFileSync(
    file,
    `${file}.bak-menu-trash-${new Date().toISOString().replace(/[:.]/g, "-")}`
  );
}
let service = fs.readFileSync(serviceFile, "utf8");
let controller = fs.readFileSync(controllerFile, "utf8");
if (!service.includes("async findTrashedItems")) {
  const marker = "  async findItems(businessId: string) {";
  const method = `  async findTrashedItems(businessId: string) {
    return this.prisma.menuItem.findMany({
      where: {
        businessId,
        isDeleted: true,
      },
      include: {
        category: true,
        department: true,
      },
      orderBy: [
        { updatedAt: 'desc' },
        { name: 'asc' },
      ],
    });
  }
`;
  if (!service.includes(marker)) {
    throw new Error("Could not find findItems marker in menu.service.ts");
  }
  service = service.replace(marker, method + marker);
}
if (!controller.includes("@Get('items/trash')")) {
  const marker = "  @Get('items')";
  const route = `  @Get('items/trash')
  findTrashedItems(@Req() req: Request) {
    const user = req.user as any;
    return this.menuService.findTrashedItems(user.businessId);
  }
`;
  if (!controller.includes(marker)) {
    throw new Error("Could not find @Get('items') marker in menu.controller.ts");
  }
  controller = controller.replace(marker, route + marker);
}
fs.writeFileSync(serviceFile, service, "utf8");
fs.writeFileSync(controllerFile, controller, "utf8");
console.log("Menu backend trash list endpoint patched safely.");
