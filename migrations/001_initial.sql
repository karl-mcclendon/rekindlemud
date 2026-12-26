PRAGMA application_id = 1380795442;

CREATE TABLE accounts (
    id INTEGER PRIMARY KEY CHECK (id BETWEEN 1 AND 1152921504606846975),
    role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player','gm','admin')),
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    session BLOB UNIQUE CHECK (length(session) = 32),
    expires INTEGER NOT NULL
) STRICT;

CREATE TABLE characters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    slot INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 4),
    name TEXT NOT NULL,
    name_key TEXT UNIQUE NOT NULL,
    map TEXT NOT NULL,
    x INTEGER NOT NULL CHECK (x BETWEEN -32768 AND 32767),
    z INTEGER NOT NULL CHECK (z BETWEEN -32768 AND 32767),
    floor INTEGER NOT NULL CHECK (floor BETWEEN 0 AND 255),
    str INTEGER NOT NULL CHECK (str BETWEEN 1 AND 100),
    int INTEGER NOT NULL CHECK (int BETWEEN 1 AND 100),
    dex INTEGER NOT NULL CHECK (dex BETWEEN 1 AND 100),
    hp INTEGER NOT NULL CHECK (hp BETWEEN 0 AND 60 + 4 * str),
    stamina INTEGER NOT NULL CHECK (stamina BETWEEN 0 AND 60 + 4 * dex),
    coins INTEGER NOT NULL CHECK (coins BETWEEN 0 AND 4294967295),
    training TEXT NOT NULL DEFAULT '{}' CHECK (json_type(training) = 'object'),
    UNIQUE (owner, slot)
) STRICT;

CREATE TABLE character_appearance (
    character_id INTEGER PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
    figure INTEGER NOT NULL,
    skin INTEGER NOT NULL,
    style INTEGER NOT NULL,
    hair INTEGER NOT NULL,
    facial_hair INTEGER NOT NULL,
    glasses INTEGER NOT NULL,
    hood INTEGER NOT NULL CHECK (hood IN (0, 1)),
    shirt INTEGER NOT NULL,
    pants INTEGER NOT NULL,
    boots INTEGER NOT NULL,
    cloak INTEGER NOT NULL
) STRICT;

CREATE TABLE character_skills (
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    skill TEXT NOT NULL,
    tenths INTEGER NOT NULL CHECK (tenths BETWEEN 0 AND 1000),
    PRIMARY KEY (character_id, skill)
) STRICT, WITHOUT ROWID;

CREATE TABLE inventory (
    character_id INTEGER NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    item TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 4294967295),
    lots TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (character_id, item)
) STRICT, WITHOUT ROWID;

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

CREATE TABLE graves (
    character_id INTEGER PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
    x INTEGER NOT NULL CHECK (x BETWEEN -32768 AND 32767),
    z INTEGER NOT NULL CHECK (z BETWEEN -32768 AND 32767),
    floor INTEGER NOT NULL CHECK (floor BETWEEN 0 AND 255),
    coins INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0)
) STRICT;

CREATE TABLE grave_items (
    character_id INTEGER NOT NULL REFERENCES graves(character_id) ON DELETE CASCADE,
    item TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 4294967295),
    lots TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (character_id, item)
) STRICT, WITHOUT ROWID;

CREATE TABLE audit (
    id INTEGER PRIMARY KEY,
    time INTEGER NOT NULL DEFAULT (unixepoch()),
    actor TEXT NOT NULL,
    target TEXT NOT NULL,
    action TEXT NOT NULL,
    previous TEXT NOT NULL,
    result TEXT NOT NULL,
    outcome TEXT NOT NULL DEFAULT 'Applied',
    run TEXT UNIQUE
) STRICT;

CREATE INDEX audit_action ON audit(action, id);

CREATE TABLE banks (
    owner INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision > 0),
    coins INTEGER NOT NULL CHECK (coins BETWEEN 0 AND 4294967295)
) STRICT;

CREATE TABLE bank_slots (
    owner INTEGER NOT NULL REFERENCES banks(owner) ON DELETE CASCADE,
    slot INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 24),
    item TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 4294967295),
    lots TEXT NOT NULL CHECK (json_valid(lots)),
    PRIMARY KEY (owner, slot)
) STRICT, WITHOUT ROWID;
