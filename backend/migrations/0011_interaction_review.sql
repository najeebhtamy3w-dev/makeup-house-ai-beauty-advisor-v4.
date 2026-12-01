ALTER TABLE ingredient_interactions ADD COLUMN reviewed_by TEXT REFERENCES staff(id);
