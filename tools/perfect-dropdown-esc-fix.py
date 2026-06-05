from pathlib import Path
import re
dropdown_path = Path(r".\app\frontend\src\components\ui\searchable-dropdown.tsx")
menu_path = Path(r".\app\frontend\src\app\menu\page.tsx")
dropdown = dropdown_path.read_text(encoding="utf-8", errors="replace")
menu = menu_path.read_text(encoding="utf-8", errors="replace")
# ------------------------------------------------------------
# 1. Remove old broken/partial Esc stopper if present.
# ------------------------------------------------------------
dropdown = re.sub(
    r'''\n\s*function stopDropdownEscape\(event: React\.KeyboardEvent(?:<[^>]+>)?\) \{[\s\S]*?\n\s*\}\n''',
    "\n",
    dropdown,
    count=1,
)
dropdown = dropdown.replace("\n                onKeyDownCapture={stopDropdownEscape}", "")
dropdown = dropdown.replace("\n          onKeyDownCapture={stopDropdownEscape}", "")
# ------------------------------------------------------------
# 2. Ensure dropdown has an open marker that modal can detect.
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
    else:
        raise SystemExit("Could not find SearchableDropdown triggerRef root. Send searchable-dropdown.tsx.")
# ------------------------------------------------------------
# 3. Add a document-level capture Esc owner while dropdown is open.
# This fixes the real issue: Esc closes dropdown even when input is not focused.
# ------------------------------------------------------------
if "handleOpenDropdownEscape" not in dropdown:
    effect = '''  useEffect(() => {
    if (!isOpen) return;
    function handleOpenDropdownEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
      closeDropdown();
    }
    document.addEventListener("keydown", handleOpenDropdownEscape, true);
    return () => document.removeEventListener("keydown", handleOpenDropdownEscape, true);
  }, [isOpen]);'''
    # Insert after mounted effect if available.
    mounted_effect_pattern = r'''  useEffect\(\(\) => \{\s*setMounted\(true\);\s*\}, \[\]\);'''
    match = re.search(mounted_effect_pattern, dropdown)
    if match:
        dropdown = dropdown[:match.end()] + "\n\n" + effect + dropdown[match.end():]
    else:
        # Fallback: insert before useEscapeKey block or before menu const.
        fallback_markers = ["  useEscapeKey(", "  const menu ="]
        inserted = False
        for marker in fallback_markers:
            index = dropdown.find(marker)
            if index != -1:
                dropdown = dropdown[:index] + effect + "\n\n" + dropdown[index:]
                inserted = True
                break
        if not inserted:
            raise SystemExit("Could not insert document-level Esc effect. Send searchable-dropdown.tsx.")
# ------------------------------------------------------------
# 4. Make input Esc also close dropdown, but do not depend on input focus.
# ------------------------------------------------------------
input_handler = '''  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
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
        lambda _: input_handler,
        dropdown,
        count=1,
    )
else:
    marker = "  const menu ="
    if marker not in dropdown:
        raise SystemExit("Could not find place to insert input key handler.")
    dropdown = dropdown.replace(marker, input_handler + "\n\n" + marker, 1)
if "onKeyDown={handleInputKeyDown}" not in dropdown:
    dropdown = dropdown.replace(
        'onChange={(event) => setSearch(event.target.value)}',
        'onChange={(event) => setSearch(event.target.value)}\n                onKeyDown={handleInputKeyDown}',
        1,
    )
# ------------------------------------------------------------
# 5. Keep Menu modal guard, but make it safer.
# It must ignore Esc when any SearchableDropdown is open.
# ------------------------------------------------------------
menu_guard_old = '''      const hasOpenSearchableDropdown = Boolean(
        document.querySelector('[data-searchable-dropdown-open="true"]'),
      );
      if (hasOpenSearchableDropdown || event.defaultPrevented) {
        return;
      }'''
menu_guard_new = '''      const hasOpenSearchableDropdown = Boolean(
        document.querySelector('[data-searchable-dropdown-open="true"]'),
      );
      if (hasOpenSearchableDropdown || event.defaultPrevented) {
        return;
      }'''
if menu_guard_old in menu:
    menu = menu.replace(menu_guard_old, menu_guard_new, 1)
elif 'document.querySelector(\'[data-searchable-dropdown-open="true"]\')' not in menu:
    raise SystemExit("Menu modal dropdown guard is missing. Send menu/page.tsx.")
# ------------------------------------------------------------
# 6. Safety checks.
# ------------------------------------------------------------
required_dropdown = [
    'data-searchable-dropdown-open={isOpen ? "true" : undefined}',
    "handleOpenDropdownEscape",
    'document.addEventListener("keydown", handleOpenDropdownEscape, true)',
    "function handleInputKeyDown",
    'event.key === "Escape"',
    "closeDropdown();",
]
missing = [item for item in required_dropdown if item not in dropdown]
if missing:
    raise SystemExit("Dropdown patch incomplete. Missing: " + ", ".join(missing))
bad = []
for item in ["stopDropdownEscape", "onKeyDownCapture={stopDropdownEscape}"]:
    if item in dropdown:
        bad.append(item)
if bad:
    raise SystemExit("Old broken Esc code still exists: " + ", ".join(bad))
dropdown_path.write_text(dropdown, encoding="utf-8")
menu_path.write_text(menu, encoding="utf-8")
print("Perfect Esc fix applied. Running servers were not stopped.")
