const mojibakeFragments = [
  "閫",
  "氱",
  "璧",
  "鍒",
  "绠",
  "鎵",
  "瀵",
  "妯",
  "渚",
  "鐢",
  "鏂",
  "鍙",
  "鏈",
  "浠",
  "搴",
  "犳",
  "勬",
  "瀹",
  "鍔",
  "堕",
  "枃",
  "缃",
  "儴",
  "悗",
  "傛",
  "濂",
  "屾",
  "惰",
  "熻"
];

export function looksBrokenText(value: unknown) {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text) return false;
  if (text.includes("\uFFFD")) return true;
  if (/^\?{2,}$/.test(text) || /\?{3,}/.test(text)) return true;
  if (/(Ã.|Â.|â€™|â€œ|â€|鈥)/.test(text)) return true;
  const fragmentHits = mojibakeFragments.reduce((count, fragment) => (
    text.includes(fragment) ? count + 1 : count
  ), 0);
  return fragmentHits >= 2;
}

export function sanitizeAdminText(value: unknown, fallback = "-") {
  if (value === null || value === undefined) return fallback;
  const text = String(value);
  if (!text.trim()) return fallback;
  return looksBrokenText(text) ? "内容编码异常" : text;
}

export function sanitizeAdminValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[层级过深]";
  if (typeof value === "string") return sanitizeAdminText(value);
  if (value === null || value === undefined || typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => sanitizeAdminValue(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      sanitizeAdminText(key, key),
      sanitizeAdminValue(item, depth + 1)
    ])
  );
}

export function stringifyAdminValue(value: unknown) {
  try {
    return JSON.stringify(sanitizeAdminValue(value), null, 2);
  } catch {
    return sanitizeAdminText(value);
  }
}
