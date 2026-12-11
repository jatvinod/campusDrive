export function splitEvenly(ids, parts) {
  const count = Number(parts);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error('Add at least one moderator');
  }
  const base = Math.floor(ids.length / count);
  let extra = ids.length % count;
  const buckets = [];
  let cursor = 0;
  for (let index = 0; index < count; index += 1) {
    const size = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
    buckets.push(ids.slice(cursor, cursor + size));
    cursor += size;
  }
  return buckets;
}

export function parseNames(input) {
  const source = Array.isArray(input) ? input : String(input || '').split('\n');
  const names = [];
  for (const raw of source) {
    const name = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!name) continue;
    if (name.length < 2) throw new Error('Enter each person’s name');
    if (name.length > 80) throw new Error('A name is too long');
    if (names.some((existing) => existing.toLowerCase() === name.toLowerCase())) continue;
    names.push(name);
  }
  if (names.length > 100) throw new Error('Add up to 100 names');
  return names;
}
