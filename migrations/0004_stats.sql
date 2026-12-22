-- Aggregate site counters (no personal data): one row per UTC day and event key
CREATE TABLE IF NOT EXISTS daily_stats (
  day TEXT NOT NULL,
  key TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, key)
);
