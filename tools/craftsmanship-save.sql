CREATE TEMP TABLE check_save (
    version INTEGER CHECK(version = 3),
    game INTEGER CHECK(game = 1380795442)
);
INSERT INTO check_save SELECT user_version, application_id FROM pragma_user_version, pragma_application_id;

CREATE TEMP TABLE scored_materials AS
WITH saved(place, owner, item, lots) AS (
    SELECT 'pack', character_id, item, lots FROM inventory
    UNION ALL
    SELECT 'grave', character_id, item, lots FROM grave_items
), pieces AS (
    SELECT place, owner, item, j.key AS position, j.value AS piece,
        json_type(j.value, '$.material') = 'object'
        AND json_type(j.value, '$.material.quality_thirds') IS NULL AS missing
    FROM saved, json_each(lots) j
)
SELECT place, owner, item, json_group_array(json(CASE
    WHEN missing AND item IN ('hide', 'leather', 'hardened_leather') THEN
        json_set(piece, '$.material.quality_thirds', 300, '$.key', json_extract(piece, '$.key') || '-300')
    WHEN missing THEN json_set(piece, '$.material.quality_thirds', 300)
    ELSE piece
END)) AS lots
FROM (SELECT * FROM pieces ORDER BY place, owner, item, position)
GROUP BY place, owner, item HAVING max(missing);

UPDATE inventory SET lots=s.lots FROM scored_materials s
WHERE s.place='pack' AND s.owner=inventory.character_id AND s.item=inventory.item;
UPDATE grave_items SET lots=s.lots FROM scored_materials s
WHERE s.place='grave' AND s.owner=grave_items.character_id AND s.item=grave_items.item;
UPDATE equipment SET piece=json_set(piece, '$.material.quality_thirds', 300)
WHERE json_type(piece, '$.material') = 'object' AND json_type(piece, '$.material.quality_thirds') IS NULL;
DROP TABLE scored_materials;
DROP TABLE check_save;
