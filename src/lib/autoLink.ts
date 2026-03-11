// src/lib/autoLink.ts
type AutoLinkItem = { text: string; href: string };

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Links the FIRST match only
export function autoLinkFirst(text: string, item: AutoLinkItem) {
  const re = new RegExp(`\\b${escapeRegExp(item.text)}\\b`);
  if (!re.test(text)) return text;
  return text.replace(re, `<a href="${item.href}">${item.text}</a>`);
}
