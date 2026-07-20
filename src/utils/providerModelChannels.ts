export type ProviderModelWithId = {
  id: string;
};

export function normalizeModelChannelPrefixes(value: unknown) {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value
      .map((item) => String(item || "").trim())
      .filter((prefix) => prefix.length > 0 && !prefix.includes("."))
  )];
}

export function filterProviderModelsByChannelPrefix<T extends ProviderModelWithId>(
  models: T[],
  configuredPrefixes: unknown
) {
  const prefixes = normalizeModelChannelPrefixes(configuredPrefixes);
  if (prefixes.length === 0) return models;

  const allowed = new Set(prefixes);
  return models.filter((model) => {
    const separator = model.id.indexOf(".");
    return separator > 0 && allowed.has(model.id.slice(0, separator));
  });
}
