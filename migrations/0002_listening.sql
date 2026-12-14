-- Single active invitation, shared by all listeners. Deleting the row also
-- invalidates all listening cookies. No invitation URL is stored in D1.
CREATE TABLE listening (
  slot INTEGER PRIMARY KEY CHECK (slot = 1),
  nonce TEXT NOT NULL
);
