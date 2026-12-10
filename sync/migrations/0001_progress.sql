CREATE TABLE sync_progress (
  account_id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  snapshot TEXT NOT NULL,
  PRIMARY KEY (account_id, package_id)
);
