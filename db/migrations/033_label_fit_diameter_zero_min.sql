-- Allow 0 in minimum fit diameter for wrap and wraptor labels (e.g. 0-0.16 in).
ALTER TABLE labels DROP CONSTRAINT IF EXISTS labels_fit_diameter_min_in_check;
ALTER TABLE labels ADD CONSTRAINT labels_fit_diameter_min_in_check CHECK (fit_diameter_min_in >= 0);
