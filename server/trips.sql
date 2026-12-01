CREATE TABLE IF NOT EXISTS trips (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  stops TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  meeting TEXT,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS trip_members (
  id TEXT PRIMARY KEY,
  trip TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  credential TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner','member')),
  location TEXT,
  located_at INTEGER
);
CREATE INDEX IF NOT EXISTS trip_members_trip ON trip_members(trip);
CREATE TABLE IF NOT EXISTS review_users (id TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS place_ratings (
  place TEXT NOT NULL, author TEXT NOT NULL REFERENCES review_users(id),
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  PRIMARY KEY(place,author)
);
CREATE TABLE IF NOT EXISTS place_comments (
  id INTEGER PRIMARY KEY, place TEXT NOT NULL, author TEXT NOT NULL REFERENCES review_users(id),
  comment TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS place_comments_place ON place_comments(place,id DESC);

CREATE TABLE IF NOT EXISTS place_proposals (
  id INTEGER PRIMARY KEY, author TEXT NOT NULL REFERENCES review_users(id),
  name TEXT NOT NULL, note TEXT NOT NULL, point TEXT NOT NULL, created INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
);
