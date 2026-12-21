// Both the former special-page link and the current detail route use id.
// Never resolve external addresses or follow the URLs stored in components.
export function pageTargets(value: unknown): Set<number> {
  const ids = new Set<number>();
  function add(raw: unknown) {
    if ((typeof raw === 'string' || typeof raw === 'number') && /^[1-9]\d{0,9}$/u.test(String(raw))
      && Number(raw) <= 2147483647) ids.add(Number(raw));
  }
  function visit(item: unknown) {
    if (typeof item === 'string') {
      let text = item;
      for (let pass = 0; pass < 3; pass++) {
        if (/(?:^|\/)pages\/(?:diy\/detail|annex\/special\/index)(?:[?#]|$)/iu.test(text))
          for (const match of text.matchAll(/[?&]id=([1-9]\d{0,9})(?![0-9])/giu)) add(match[1]);
        if (!text.includes('%')) break;
        text = text.replace(/%([0-9a-f]{2})/giu, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      }
      return;
    }
    if (!item || typeof item !== 'object') return;
    // A tab can retain its microPage even while a category is selected.
    if (Object.hasOwn(item, 'microPage')) {
      const target = (item as { microPage: unknown }).microPage;
      if (target && typeof target === 'object' && 'id' in target) add(target.id);
    }
    for (const child of Object.values(item)) visit(child);
  }
  visit(value);
  return ids;
}
