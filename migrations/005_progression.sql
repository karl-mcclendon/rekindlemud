ALTER TABLE characters ADD COLUMN training TEXT NOT NULL DEFAULT '{}' CHECK (json_type(training) = 'object');
ALTER TABLE character_skills DROP COLUMN practice;
