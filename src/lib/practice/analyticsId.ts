// UUIDv8 with a UTC day and 90 random bits. A retry carries the original
// day so the database can reject it after deleting the individual record.
export function analyticsId() {
  const random = crypto.randomUUID();
  const day = Math.floor(Date.now() / 86400000).toString(16).padStart(8, '0');
  return day + random.slice(8, 14) + '8' + random.slice(15);
}
