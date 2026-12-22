-- Web Push subscriptions and per-item reminder log
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subs(user_id);
CREATE TABLE IF NOT EXISTS push_sent (
  item_id TEXT PRIMARY KEY,
  sent_at INTEGER NOT NULL
);
