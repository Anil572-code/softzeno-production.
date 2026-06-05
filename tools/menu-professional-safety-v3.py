from pathlib import Path
import re
service_path = Path(r".\app\backend\src\modules\menu\services\menu.service.ts")
controller_path = Path(r".\app\backend\src\modules\menu\controllers\menu.controller.ts")
service = service_path.read_text(encoding="utf-8", errors="replace")
controller = controller_path.read_text(encoding="utf-8", errors="replace")
def method_bounds(source: str, method_name: str):
    match = re.search(rf"\n\s*async\s+{re.escape(method_name)}\s*\(", source)
    if not match:
        return None
    start = match.start()
    brace_start = source.find("{", match.end())
    if brace_start == -1:
        raise SystemExit(f"Could not find opening brace for {method_name}")
    depth = 0
    index = brace_start
    in_string = None
    escaped = False
    in_line_comment = False
    in_block_comment = False
    while index < len(source):
        char = source[index]
        nxt = source[index + 1] if index + 1 < len(source) else ""
        if in_line_comment:
            if char == "\n":
                in_line_comment = False
            index += 1
            continue
        if in_block_comment:
            if char == "*" and nxt == "/":
                in_block_comment = False
                index += 2
                continue
            index += 1
            continue
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == in_string:
                in_string = None
            index += 1
            continue
        if char == "/" and nxt == "/":
            in_line_comment = True
            index += 2
            continue
        if char == "/" and nxt == "*":
            in_block_comment = True
            index += 2
            continue
        if char in ("'", '"', "`"):
            in_string = char
            index += 1
            continue
        if char == "{":
            depth += 1
        if char == "}":
            depth -= 1
            if depth == 0:
                return start, index + 1
        index += 1
    raise SystemExit(f"Could not find closing brace for {method_name}")
def replace_method(source: str, method_name: str, replacement: str) -> str:
    bounds = method_bounds(source, method_name)
    if not bounds:
        raise SystemExit(f"Could not find method: {method_name}")
    start, end = bounds
    return source[:start] + "\n" + replacement.strip() + "\n" + source[end:]
def patch_method_body(source: str, method_name: str, patcher):
    bounds = method_bounds(source, method_name)
    if not bounds:
        print(f"Skipped missing method: {method_name}")
        return source
    start, end = bounds
    block = source[start:end]
    next_block = patcher(block)
    return source[:start] + next_block + source[end:]
# ------------------------------------------------------------
# 1. Import ConflictException if missing
# ------------------------------------------------------------
if "ConflictException" not in service:
    service = service.replace(
        "BadRequestException,",
        "BadRequestException,\n  ConflictException,",
        1,
    )
# ------------------------------------------------------------
# 2. Insert professional safety helpers
# ------------------------------------------------------------
if "private async ensureDepartmentCanBeDeactivated" not in service:
    helpers = r'''
  private async ensureDepartmentCanBeDeactivated(
    businessId: string,
    departmentId: string,
  ) {
    const activeItemCount = await this.prisma.menuItem.count({
      where: {
        businessId,
        departmentId,
        isDeleted: false,
      },
    });
    if (activeItemCount > 0) {
      throw new ConflictException(
        'This department has menu items. Move or trash those items before deactivating it.',
      );
    }
  }
  private async ensureCategoryCanBeDeactivated(
    businessId: string,
    categoryId: string,
  ) {
    const activeItemCount = await this.prisma.menuItem.count({
      where: {
        businessId,
        categoryId,
        isDeleted: false,
      },
    });
    if (activeItemCount > 0) {
      throw new ConflictException(
        'This category has menu items. Move or trash those items before deactivating it.',
      );
    }
    const activeTypeCount = await this.prisma.menuType.count({
      where: {
        businessId,
        categoryId,
        isActive: true,
      },
    });
    if (activeTypeCount > 0) {
      throw new ConflictException(
        'This category has active types. Deactivate those types first.',
      );
    }
  }
  private async ensureTypeCanBeDeactivated(
    businessId: string,
    typeId: string,
  ) {
    const activeItemCount = await this.prisma.menuItem.count({
      where: {
        businessId,
        typeId,
        isDeleted: false,
      },
    });
    if (activeItemCount > 0) {
      throw new ConflictException(
        'This type has menu items. Move or trash those items before deactivating it.',
      );
    }
  }
  private async ensureMenuItemParentsAreActive(
    businessId: string,
    departmentId: string,
    categoryId: string,
    typeId?: string | null,
  ) {
    const department = await this.prisma.productionDepartment.findFirst({
      where: {
        id: departmentId,
        businessId,
        isActive: true,
      },
    });
    if (!department) {
      throw new NotFoundException('Active production department not found');
    }
    const category = await this.prisma.menuCategory.findFirst({
      where: {
        id: categoryId,
        businessId,
        isActive: true,
      },
    });
    if (!category) {
      throw new NotFoundException('Active menu category not found');
    }
    if (typeId) {
      const type = await this.prisma.menuType.findFirst({
        where: {
          id: typeId,
          businessId,
          categoryId,
          isActive: true,
        },
      });
      if (!type) {
        throw new NotFoundException('Active menu type not found for selected category');
      }
    }
  }
'''
    anchor = "  private cleanText(value: unknown) {"
    if anchor not in service:
        anchor = "  private async ensureUniqueTypeName("
    if anchor not in service:
        anchor = "  private async ensureUniqueItemName("
    if anchor not in service:
        raise SystemExit("Could not find safe anchor for helper insertion.")
    service = service.replace(anchor, helpers + anchor, 1)
# ------------------------------------------------------------
# 3. Replace softDeleteItem, not deleteItem
# ------------------------------------------------------------
service = replace_method(service, "softDeleteItem", r'''
  async softDeleteItem(businessId: string, itemId: string) {
    const item = await this.prisma.menuItem.findFirst({
      where: {
        id: itemId,
        businessId,
        isDeleted: false,
      },
    });
    if (!item) {
      throw new NotFoundException('Menu item not found');
    }
    return this.prisma.menuItem.update({
      where: {
        id: itemId,
      },
      data: {
        isDeleted: true,
        isAvailable: false,
        showInPOS: false,
      },
      include: {
        category: true,
        department: true,
        type: true,
      },
    });
  }
''')
# ------------------------------------------------------------
# 4. Replace restoreItem with parent active validation
# ------------------------------------------------------------
service = replace_method(service, "restoreItem", r'''
  async restoreItem(businessId: string, itemId: string) {
    const item = await this.prisma.menuItem.findFirst({
      where: {
        id: itemId,
        businessId,
        isDeleted: true,
      },
    });
    if (!item) {
      throw new NotFoundException('Trashed menu item not found');
    }
    await this.ensureMenuItemParentsAreActive(
      businessId,
      item.departmentId,
      item.categoryId,
      item.typeId,
    );
    return this.prisma.menuItem.update({
      where: {
        id: itemId,
      },
      data: {
        isDeleted: false,
        isAvailable: true,
        showInPOS: false,
      },
      include: {
        category: true,
        department: true,
        type: true,
      },
    });
  }
''')
# ------------------------------------------------------------
# 5. Add type/category/department deactivation guards
# ------------------------------------------------------------
def add_type_guard(block: str) -> str:
    if "ensureTypeCanBeDeactivated" in block:
        return block
    return block.replace(
        "    return this.prisma.menuType.update({",
        """    if (dto.isActive === false && type.isActive === true) {
      await this.ensureTypeCanBeDeactivated(businessId, typeId);
    }
    return this.prisma.menuType.update({""",
        1,
    )
def add_category_guard(block: str) -> str:
    if "ensureCategoryCanBeDeactivated" in block:
        return block
    return block.replace(
        "    return this.prisma.menuCategory.update({",
        """    if (dto.isActive === false && category.isActive === true) {
      await this.ensureCategoryCanBeDeactivated(businessId, categoryId);
    }
    return this.prisma.menuCategory.update({""",
        1,
    )
def add_department_guard(block: str) -> str:
    if "ensureDepartmentCanBeDeactivated" in block:
        return block
    return block.replace(
        "    return this.prisma.productionDepartment.update({",
        """    if (dto.isActive === false && department.isActive === true) {
      await this.ensureDepartmentCanBeDeactivated(businessId, departmentId);
    }
    return this.prisma.productionDepartment.update({""",
        1,
    )
service = patch_method_body(service, "updateType", add_type_guard)
service = patch_method_body(service, "updateCategory", add_category_guard)
service = patch_method_body(service, "updateDepartment", add_department_guard)
# ------------------------------------------------------------
# 6. Validate active parents in createItem and updateItem
# ------------------------------------------------------------
def add_create_item_parent_guard(block: str) -> str:
    if "ensureMenuItemParentsAreActive" in block:
        return block
    return block.replace(
        "    await this.ensureUniqueItemName(businessId, name);",
        """    await this.ensureMenuItemParentsAreActive(
      businessId,
      dto.departmentId,
      dto.categoryId,
      dto.typeId,
    );
    await this.ensureUniqueItemName(businessId, name);""",
        1,
    )
def add_update_item_parent_guard(block: str) -> str:
    if "ensureMenuItemParentsAreActive" in block:
        return block
    return block.replace(
        "    const nextName = dto.name !== undefined ? this.cleanText(dto.name) : undefined;",
        """    if (
      dto.departmentId !== undefined ||
      dto.categoryId !== undefined ||
      dto.typeId !== undefined
    ) {
      await this.ensureMenuItemParentsAreActive(
        businessId,
        dto.departmentId ?? item.departmentId,
        dto.categoryId ?? item.categoryId,
        dto.typeId !== undefined ? dto.typeId : item.typeId,
      );
    }
    const nextName = dto.name !== undefined ? this.cleanText(dto.name) : undefined;""",
        1,
    )
service = patch_method_body(service, "createItem", add_create_item_parent_guard)
service = patch_method_body(service, "updateItem", add_update_item_parent_guard)
# ------------------------------------------------------------
# 7. Safety check controller
# ------------------------------------------------------------
if "this.menuService.softDeleteItem" not in controller:
    raise SystemExit("Controller is not using softDeleteItem for item delete.")
if "@Delete('types/:id')" in controller or "@Delete('categories/:id')" in controller or "@Delete('departments/:id')" in controller:
    raise SystemExit("Hard delete setup route detected. Remove setup DELETE routes before continuing.")
service_path.write_text(service, encoding="utf-8")
controller_path.write_text(controller, encoding="utf-8")
print("Professional menu safety guards applied. Targeted softDeleteItem correctly.")
