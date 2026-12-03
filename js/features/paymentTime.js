export function moscowDay(now = new Date()) {
  const iso = new Date(now.getTime() + 3 * 3600000).toISOString().slice(0, 10);
  return new Date(`${iso}T00:00:00`);
}

export function paymentCountdown(date, now = Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || !Number.isFinite(now)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  const target = Date.parse(`${date}T13:00:00+03:00`);
  const seconds = Math.max(0, Math.ceil((target - now) / 1000));
  const days = Math.floor(seconds / 86400);
  const two = value => String(value).padStart(2, "0");
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60].map(two).join(":");
  return { text: `(${days ? days + " д " : ""}${clock})`, target, elapsed: now >= target };
}
