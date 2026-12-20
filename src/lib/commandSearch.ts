export function normalizeSearch(input: string) {
  return input.toLocaleLowerCase("tr-TR").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").trim();
}

export function commandQuery(input: string) {
  const text = normalizeSearch(input);
  const match = text.match(/(?:^|\s)(\d+(?:[.,]\d+)?)\s*(kb|mb|gb|tb)(?=\s|$)/);
  const minSize = match
    ? Number(match[1].replace(",", ".")) * 1024 ** (["kb", "mb", "gb", "tb"].indexOf(match[2]) + 1)
    : 0;
  const words = (match ? text.replace(match[0], " ") : text).split(/\s+/).filter(Boolean);
  return (label: string, size?: number) => {
    if (match && (size == null || size < minSize)) return false;
    const target = normalizeSearch(label);
    return words.every((word) => target.includes(word));
  };
}
