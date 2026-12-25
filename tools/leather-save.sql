CREATE TEMP TABLE check_save (
    version INTEGER CHECK(version = 2),
    game INTEGER CHECK(game = 1380795442)
);
INSERT INTO check_save SELECT user_version, application_id FROM pragma_user_version, pragma_application_id;

CREATE TEMP TABLE saved_leather AS
WITH saved(place, owner, item, lots) AS (
    SELECT 'pack', character_id, item, lots FROM inventory WHERE item IN ('leather', 'armor')
    UNION ALL
    SELECT 'grave', character_id, item, lots FROM grave_items WHERE item IN ('leather', 'armor')
    UNION ALL
    SELECT 'worn', character_id, item, json_array(json(piece)) FROM equipment WHERE slot = 'armor'
), pieces AS (
    SELECT place, owner, j.key AS position, j.value AS piece,
        CASE WHEN item = 'armor' THEN
            CASE WHEN json_extract(j.value, '$.material.hardened') THEN 'hardened_cuirass' ELSE 'leather_cuirass' END
        ELSE
            CASE WHEN json_extract(j.value, '$.material.hardened') THEN 'hardened_leather' ELSE 'leather' END
        END AS target
    FROM saved, json_each(lots) j
)
SELECT place, owner, position, target,
    json_set(piece, '$.key', target || substr(json_extract(piece, '$.key'), instr(json_extract(piece, '$.key'), '#'))) AS lot
FROM pieces;

DELETE FROM inventory WHERE item IN ('leather', 'armor');
DELETE FROM grave_items WHERE item IN ('leather', 'armor');
DELETE FROM equipment WHERE slot = 'armor';
INSERT INTO inventory (character_id, item, quantity, lots)
SELECT owner, target, sum(json_extract(lot, '$.count')), json_group_array(json(lot))
FROM (SELECT * FROM saved_leather WHERE place = 'pack' ORDER BY position) GROUP BY owner, target;
INSERT INTO grave_items (character_id, item, quantity, lots)
SELECT owner, target, sum(json_extract(lot, '$.count')), json_group_array(json(lot))
FROM (SELECT * FROM saved_leather WHERE place = 'grave' ORDER BY position) GROUP BY owner, target;
CREATE TEMP TABLE previous_vests AS SELECT owner, 'torso' AS slot, target, lot FROM saved_leather WHERE place = 'worn';
DROP TABLE saved_leather;
DROP TABLE check_save;
