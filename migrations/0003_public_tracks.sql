-- Only explicitly published tracks have a public address. Never reuse
-- that address when a Drive file changes or is replaced during sync.
ALTER TABLE tracks ADD COLUMN public_id TEXT;
CREATE UNIQUE INDEX tracks_public_id ON tracks(public_id) WHERE public_id IS NOT NULL;
CREATE TRIGGER unpublish_changed_track AFTER UPDATE OF version ON tracks
WHEN NEW.version <> OLD.version
BEGIN
  UPDATE tracks SET public_id = NULL WHERE id = NEW.id;
END;
