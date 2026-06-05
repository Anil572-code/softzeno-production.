from pathlib import Path
menu_path = Path(r".\app\frontend\src\app\menu\page.tsx")
dropdown_path = Path(r".\app\frontend\src\components\ui\searchable-dropdown.tsx")
menu = menu_path.read_text(encoding="utf-8", errors="replace")
dropdown = dropdown_path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Add open marker to SearchableDropdown trigger/root.
#    This gives modals a reliable way to know dropdown is open.
# ------------------------------------------------------------
if 'data-searchable-dropdown-open={isOpen ? "true" : undefined}' not in dropdown:
    # Prefer adding to the main wrapper div if it has className merge/cn.
    if '<div ref={triggerRef}' in dropdown:
        dropdown = dropdown.replace(
            '<div ref={triggerRef}',
            '<div ref={triggerRef}\n      data-searchable-dropdown-open={isOpen ? "true" : undefined}',
            1,
        )
    elif '<button\n        ref={triggerRef}' in dropdown:
        dropdown = dropdown.replace(
            '<button\n        ref={triggerRef}',
            '<button\n        ref={triggerRef}\n        data-searchable-dropdown-open={isOpen ? "true" : undefined}',
            1,
        )
    elif '<button ref={triggerRef}' in dropdown:
        dropdown = dropdown.replace(
            '<button ref={triggerRef}',
            '<button ref={triggerRef} data-searchable-dropdown-open={isOpen ? "true" : undefined}',
            1,
        )
    else:
        print("WARNING: Could not find triggerRef element. Will still patch menu guard.")
# ------------------------------------------------------------
# 2. Make dropdown input Esc stop immediately at React level too.
# ------------------------------------------------------------
if "function stopDropdownEscape" not in dropdown:
    marker = "function handleInputKeyDown"
    helper = '''function stopDropdownEscape(event: React.KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.nativeEvent.stopImmediatePropagation === "function") {
      event.nativeEvent.stopImmediatePropagation();
    }
  }
  '''
    if marker in dropdown:
        dropdown = dropdown.replace(marker, helper + marker, 1)
# If input already has onKeyDown={handleInputKeyDown}, handleInputKeyDown must stop Esc.
if 'if (event.key === "Escape")' not in dropdown and "function handleInputKeyDown" in dropdown:
    dropdown = dropdown.replace(
        '''  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen) return;''',
        '''  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.nativeEvent.stopImmediatePropagation === "function") {
        event.nativeEvent.stopImmediatePropagation();
      }
      if (search) {
        setSearch("");
        return;
      }
      closeDropdown();
      return;
    }
    if (!isOpen) return;''',
        1,
    )
# Add onKeyDownCapture to input if possible.
if "onKeyDownCapture={stopDropdownEscape}" not in dropdown:
    dropdown = dropdown.replace(
        'onKeyDown={handleInputKeyDown}',
        'onKeyDownCapture={stopDropdownEscape}\n                onKeyDown={handleInputKeyDown}',
        1,
    )
# Add capture handler to portal menu container too if className fixed menu exists.
if "onKeyDownCapture={stopDropdownEscape}" not in dropdown[dropdown.find("createPortal"):] and "createPortal" in dropdown:
    dropdown = dropdown.replace(
        '<div\n          className=',
        '<div\n          onKeyDownCapture={stopDropdownEscape}\n          className=',
        1,
    )
# ------------------------------------------------------------
# 3. Patch Menu item modal Esc handler to ignore Esc while dropdown is open.
# ------------------------------------------------------------
old = '''    function handleItemEditorEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (isItemCloseConfirmOpen) {
        setIsItemCloseConfirmOpen(false);
        return;
      }
      requestCloseItemEditor();
    }'''
new = '''    function handleItemEditorEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const hasOpenSearchableDropdown = Boolean(
        document.querySelector('[data-searchable-dropdown-open="true"]'),
      );
      if (hasOpenSearchableDropdown || event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
      if (isItemCloseConfirmOpen) {
        setIsItemCloseConfirmOpen(false);
        return;
      }
      requestCloseItemEditor();
    }'''
if old not in menu:
    raise SystemExit("Could not find item modal Escape handler in menu/page.tsx.")
menu = menu.replace(old, new, 1)
# ------------------------------------------------------------
# 4. Also protect setup/trash modal in future by making ModalShell overlay not react to Esc.
#    No code needed there currently, but the guard above fixes item modal issue.
# ------------------------------------------------------------
menu_path.write_text(menu, encoding="utf-8")
dropdown_path.write_text(dropdown, encoding="utf-8")
print("Dropdown Esc now closes dropdown first and will not trigger item modal close.")
