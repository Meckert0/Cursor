ALTER TABLE contacts ADD COLUMN IF NOT EXISTS contact_code TEXT
  CHECK (contact_code ~ '^[0-9]{3}$');
CREATE UNIQUE INDEX IF NOT EXISTS contacts_contact_code_uidx
  ON contacts (contact_code) WHERE contact_code IS NOT NULL;
