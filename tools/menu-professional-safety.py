from pathlib import Path
import re
service_path = Path(r".\app\backend\src\modules\menu\services\menu.service.ts")
controller_path = Path(r".\app\backend\src\modules\menu\controllers\menu.controller.ts")
service = service_path.read_text(encoding="utf-8", errors="replace")
controller = controller_path.read_text(encoding="utf-8", errors="replace")
def replace_method(source: str, method_name: str, replacement: str) -> str:
    match = re.search(rf"\n\s*async\s+{re.escape(method_name)}\s*\(", source)
    if not match:
        raise SystemExit(f"Could not find method: {method_name}")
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
                return source[:start] + "\n" + replacement.strip() + "\n" + source[index + 1:]
        index += 1
    raise SystemExit(f"Could not find closing brace for {method_name}")
# ------------------------------------------------------------
# 1. Ensure ConflictException import exists
# ------------------------------------------------------------
if "ConflictException" not in service:
    service = service.replace(
        "BadRequestException,",
        "BadRequestException,\n  ConflictException,",
        1,
    )
# ------------------------------------------------------------
# 2. Add reusable safety helper methods
# ------------------------------------------------------------
if "private async ensureDepartmentCanBeDeactivated" not in service:
    marker = "  private cleanText(value?: string | null) {"
    if marker not in service:
        raise SystemExit("Could not find cleanText marker.")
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
    service = service.replace(marker, helpers + marker, 1)
# ------------------------------------------------------------
# 3. Replace deleteItem with guaranteed soft trash
# ------------------------------------------------------------
delete_item_replacement = r'''
  async deleteItem(businessId: string, itemId: string) {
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
'''
service = replace_method(service, "deleteItem", delete_item_replacement)
# ------------------------------------------------------------
# 4. Replace restoreItem with parent-active validation
# ------------------------------------------------------------
restore_item_replacement = r'''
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
'''
service = replace_method(service, "restoreItem", restore_item_replacement)
# ------------------------------------------------------------
# 5. Add deactivation guards into updateType
# ------------------------------------------------------------
if "await this.ensureTypeCanBeDeactivated(businessId, typeId);" not in service:
    service = service.replace(
        "    return this.prisma.menuType.update({\n      where: {\n        id: typeId,\n      },",
        '''    if (dto.isActive === false && type.isActive === true) {
      await this.ensureTypeCanBeDeactivated(businessId, typeId);
    }
    return this.prisma.menuType.update({
      where: {
        id: typeId,
      },''',
        1,
    )
# ------------------------------------------------------------
# 6. Add deactivation guards into updateCategory
# ------------------------------------------------------------
if "await this.ensureCategoryCanBeDeactivated(businessId, categoryId);" not in service:
    service = service.replace(
        "    return this.prisma.menuCategory.update({\n      where: {\n        id: categoryId,\n      },",
        '''    if (dto.isActive === false && category.isActive === true) {
      await this.ensureCategoryCanBeDeactivated(businessId, categoryId);
    }
    return this.prisma.menuCategory.update({
      where: {
        id: categoryId,
      },''',
        1,
    )
# ------------------------------------------------------------
# 7. Add deactivation guard into updateDepartment if method exists
# ------------------------------------------------------------
if "async updateDepartment(" in service and "await this.ensureDepartmentCanBeDeactivated(businessId, departmentId);" not in service:
    service = service.replace(
        "    return this.prisma.productionDepartment.update({\n      where: {\n        id: departmentId,\n      },",
        '''    if (dto.isActive === false && department.isActive === true) {
      await this.ensureDepartmentCanBeDeactivated(businessId, departmentId);
    }
    return this.prisma.productionDepartment.update({
      where: {
        id: departmentId,
      },''',
        1,
    )
# ------------------------------------------------------------
# 8. Ensure create/update item validates parent active records
# ------------------------------------------------------------
if "await this.ensureMenuItemParentsAreActive(" not in service[service.find("async createItem"):service.find("async updateItem")]:
    service = service.replace(
        "    await this.ensureUniqueItemName(businessId, name);",
        '''    await this.ensureMenuItemParentsAreActive(
      businessId,
      dto.departmentId,
      dto.categoryId,
      dto.typeId,
    );
    await this.ensureUniqueItemName(businessId, name);''',
        1,
    )
if "await this.ensureMenuItemParentsAreActive(" not in service[service.find("async updateItem"):service.find("async deleteItem")]:
    service = service.replace(
        "    const nextName = dto.name !== undefined ? this.cleanText(dto.name) : undefined;",
        '''    if (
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
    const nextName = dto.name !== undefined ? this.cleanText(dto.name) : undefined;''',
        1,
    )
# ------------------------------------------------------------
# 9. Controller guard: no permanent delete routes for setup masters.
# If a DELETE type route exists, make it deactivate instead of hard-delete.
# ------------------------------------------------------------
if "@Delete('types/:id')" in controller and "deactivateType" not in service:
    print("WARNING: DELETE /menu/types/:id exists. Make sure it calls updateType(... isActive:false), not hard delete.")
service_path.write_text(service, encoding="utf-8")
controller_path.write_text(controller, encoding="utf-8")
print("Professional menu safety guards applied.")
