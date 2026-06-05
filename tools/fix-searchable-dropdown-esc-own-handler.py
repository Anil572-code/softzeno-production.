from pathlib import Path
import re
dropdown_path = Path(r".\app\frontend\src\components\ui\searchable-dropdown.tsx")
menu_path = Path(r".\app\frontend\src\app\menu\page.tsx")
dropdown = dropdown_path.read_text(encoding="utf-8", errors="replace")
menu = menu_path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Remove the over-aggressive capture stopper.
# It was stopping modal Esc, but also preventing dropdown's own Esc logic.
# ------------------------------------------------------------
dropdown = re.sub(
    r'''\n\s*function stopDropdownEscape\(event: React\.KeyboardEvent\) \{[\s\S]*?\n\s*\}\n''',
    "\n",
    dropdown,
    count=1,
)
dropdown = dropdown.replace(
    "\n                onKeyDownCapture={stopDropdownEscape}",
    "",
)
dropdown = dropdown.replace(
    "\n          onKeyDownCapture={stopDropdownEscape}",
    "",
)
# ------------------------------------------------------------
# 2. Ensure the dropdown has a reliable open marker.
# Menu modal uses this to ignore Esc while dropdown is open.
# ------------------------------------------------------------
if 'data-searchable-dropdown-open={isOpen ? "true" : undefined}' not in dropdown:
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
# ------------------------------------------------------------
# 3. Replace handleInputKeyDown with a clean version.
# Esc closes dropdown and stops the event AFTER closing.
# ------------------------------------------------------------
new_handler = '''  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.nativeEvent.stopImmediatePropagation === "function") {
        event.nativeEvent.stopImmediatePropagation();
      }
      closeDropdown();
      return;
    }
    if (!isOpen) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((current) =>
        filteredOptions.length === 0
          ? 0
          : Math.min(current + 1, filteredOptions.length - 1),
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const option = filteredOptions[highlightedIndex];
      if (option && !option.disabled) {
        selectOption(option.value);
      }
    }
  }'''
if "function handleInputKeyDown" in dropdown:
    dropdown = re.sub(
        r'''  function handleInputKeyDown\(event: React\.KeyboardEvent<HTMLInputElement>\) \{[\s\S]*?\n  \}''',
        new_handler,
        dropdown,
        count=1,
    )
else:
    marker = "const menu ="
    if marker not in dropdown:
        raise SystemExit("Could not find place to insert handleInputKeyDown.")
    dropdown = dropdown.replace(marker, new_handler + "\n\n  " + marker, 1)
# ------------------------------------------------------------
# 4. Ensure input uses the clean handler.
# ------------------------------------------------------------
if "onKeyDown={handleInputKeyDown}" not in dropdown:
    dropdown = dropdown.replace(
        'onChange={(event) => setSearch(event.target.value)}',
        'onChange={(event) => setSearch(event.target.value)}\n                onKeyDown={handleInputKeyDown}',
        1,
    )
# ------------------------------------------------------------
# 5. Ensure Menu modal still has the correct guard.
# ------------------------------------------------------------
if 'document.querySelector(\'[data-searchable-dropdown-open="true"]\')' not in menu:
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
    if old in menu:
        menu = menu.replace(old, new, 1)
# ------------------------------------------------------------
# 6. Safety checks.
# ------------------------------------------------------------
bad = []
for marker in [
    "stopDropdownEscape",
    "onKeyDownCapture={stopDropdownEscape}",
]:
    if marker in dropdown:
        bad.append(marker)
required = [
    "function handleInputKeyDown",
    'event.key === "Escape"',
    "closeDropdown();",
    'data-searchable-dropdown-open={isOpen ? "true" : undefined}',
]
missing = [marker for marker in required if marker not in dropdown]
if bad:
    raise SystemExit("Over-blocking dropdown Esc code still exists: " + ", ".join(bad))
if missing:
    raise SystemExit("Dropdown Esc patch incomplete. Missing: " + ", ".join(missing))
dropdown_path.write_text(dropdown, encoding="utf-8")
menu_path.write_text(menu, encoding="utf-8")
print("SearchableDropdown Esc fixed: dropdown closes first, modal stays open.")
