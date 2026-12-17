// A malformed scheduled time must never fall back to an earlier production date.
export function publishTime(item) {
  const legacy = !Object.hasOwn(item, 'publishAt')
  const raw = legacy ? item.day : item.publishAt
  if (typeof raw !== 'string') return NaN
  if (legacy ? !/^\d{4}-\d{2}-\d{2}$/.test(raw)
             : !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(raw)) return NaN
  const day = raw.slice(0,10)
  const test = new Date(day+'T00:00:00Z')
  if (!Number.isFinite(test.getTime()) || test.toISOString().slice(0,10)!==day) return NaN
  return Date.parse(legacy ? day+'T00:00:00+09:00' : raw)
}
export function visible(videos, now = Date.now()) {
  const rows = []
  for (const item of videos) {
    if (!item || typeof item.name !== 'string' || !item.name.trim() ||
        typeof item.link !== 'string' || !item.link.startsWith('https://link.coupang.com/')) continue
    const stamp=publishTime(item)
    if (Number.isFinite(stamp) && stamp <= now) rows.push({item,stamp})
  }
  return rows.sort((a,b)=>b.stamp-a.stamp).map(row=>row.item)
}
