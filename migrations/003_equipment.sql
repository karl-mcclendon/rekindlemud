ALTER TABLE equipment RENAME TO previous_equipment;
CREATE TABLE equipment (
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    slot TEXT NOT NULL CHECK (slot IN (
        'weapon','shield','shirt','pants','boots','cloak',
        'head','neck','shoulders','torso','forearms','hands','thighs','shins','feet'
    )),
    item TEXT NOT NULL,
    piece TEXT,
    PRIMARY KEY (character_id, slot)
) STRICT, WITHOUT ROWID;
INSERT INTO equipment SELECT * FROM previous_equipment;
DROP TABLE previous_equipment;
