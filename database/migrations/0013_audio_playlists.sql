CREATE TABLE playlists (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  owner_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 1024),
  description TEXT NOT NULL CHECK(length(description)<=4000),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('private','members')),
  created_at INTEGER NOT NULL CHECK(created_at>=0),
  updated_at INTEGER NOT NULL CHECK(updated_at>=created_at),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 999999999),
  mutation TEXT NOT NULL
) STRICT;
-- statement
CREATE INDEX playlists_by_owner ON playlists(owner_id,created_at DESC,id DESC);
-- statement
CREATE TABLE playlist_tracks (
  playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL REFERENCES audio_tracks(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 99),
  PRIMARY KEY(playlist_id,track_id),
  UNIQUE(playlist_id,position)
) STRICT;
-- statement
CREATE INDEX playlist_track_reference ON playlist_tracks(track_id);
