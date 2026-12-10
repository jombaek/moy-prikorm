CREATE TABLE IF NOT EXISTS family (
  id INTEGER PRIMARY KEY CHECK (id=1),
  owner TEXT NOT NULL,
  seed TEXT NOT NULL,
  member TEXT,
  invite_target TEXT,
  invite_hash TEXT,
  invite_until INTEGER
);
CREATE TABLE IF NOT EXISTS items (
  kind TEXT NOT NULL,
  item_key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY(kind,item_key)
);
