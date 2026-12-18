/**
 * Custom CSS for public status pages. Customers write plain CSS; we refuse
 * anything that could load scripts, pull in other sheets or break out of the
 * <style> tag, and only allow https: images.
 */
export const MAX_CUSTOM_CSS = 20_000;

/** Stable class names customers can target (also shown in the dashboard). */
export const CSS_HOOKS = [
  [".sv-page", "the whole page"],
  [".sv-header", "logo, title and Subscribe button"],
  [".sv-subscribe", "the Subscribe button"],
  [".sv-main", "everything between header and footer"],
  [".sv-footer", "footer links"],
] as const;

export function cssProblem(css: string): string | null {
  if (css.length > MAX_CUSTOM_CSS) return `Keep custom CSS under ${MAX_CUSTOM_CSS.toLocaleString("en-US")} characters`;
  // Decode CSS escapes (\69 = "i") so they can't hide a keyword.
  const lower = css
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h: string) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff) || 0xfffd))
    .replace(/\\(.)/g, "$1")
    .toLowerCase();
  if (lower.includes("<")) return "Custom CSS can't contain \"<\"";
  if (/@import/.test(lower)) return "@import isn't allowed; paste the CSS itself";
  if (/expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding/.test(lower)) return "That CSS includes a script feature, which isn't allowed";
  for (const m of lower.matchAll(/url\(\s*(['"]?)([^'")]*)\1\s*\)/g)) {
    const u = m[2]!.trim();
    if (!(u.startsWith("https://") || u.startsWith("data:image/") || u.startsWith("#"))) return `Only https:// images can be used in url() (found "${u.slice(0, 40)}")`;
  }
  if (/url\(/.test(lower) && !/url\(\s*(['"]?)[^'")]*\1\s*\)/.test(lower)) return "Check the url() values";
  let depth = 0;
  for (const ch of css) {
    if (ch === "{") depth++;
    else if (ch === "}" && --depth < 0) return "Unbalanced braces: a } has no matching {";
  }
  if (depth !== 0) return "Unbalanced braces: a { is never closed";
  return null;
}
