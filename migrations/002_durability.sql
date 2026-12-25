ALTER TABLE inventory ADD COLUMN lots TEXT NOT NULL DEFAULT '[]';
ALTER TABLE grave_items ADD COLUMN lots TEXT NOT NULL DEFAULT '[]';
ALTER TABLE equipment ADD COLUMN piece TEXT;

CREATE TEMP TABLE converted AS
WITH RECURSIVE
saved(place, owner, item, quantity) AS (
    SELECT 'pack', character_id, item, quantity FROM inventory
    UNION ALL SELECT 'grave', character_id, item, quantity FROM grave_items
    UNION ALL SELECT 'worn', character_id, item, 1 FROM equipment
),
pieces(place, owner, item, quantity, durability) AS (
    SELECT place, owner, item, quantity, CASE
        WHEN item IN ('spear','shield') THEN 20
        WHEN item = 'armor' THEN 35
        ELSE 40 END
    FROM saved WHERE item IN ('axes','knife','shears','pickaxe','sword','spear','shield','armor')
    UNION ALL SELECT place, owner, item, quantity-1, durability FROM pieces WHERE quantity>1
),
deer(material) AS (
    SELECT json_object('species','deer','original',35,'units',218750000,'hardened',json('false'))
)
SELECT place, owner, item, json_group_array(json_object(
    'key',item || '#' || lower(hex(randomblob(16))), 'count',1,
    'condition',json_object('current',durability,'max',durability),
    'material',json(CASE WHEN item='armor' THEN material END)
)) AS lots FROM pieces CROSS JOIN deer GROUP BY place, owner, item
UNION ALL
SELECT place, owner, item, json_array(json_object(
    'key',item || '#deer-35-218750000-0','count',quantity,'material',json(material)
)) FROM saved CROSS JOIN deer WHERE item IN ('hide','leather');

UPDATE inventory SET lots=c.lots FROM converted c
WHERE c.place='pack' AND c.owner=inventory.character_id AND c.item=inventory.item;
UPDATE grave_items SET lots=c.lots FROM converted c
WHERE c.place='grave' AND c.owner=grave_items.character_id AND c.item=grave_items.item;
UPDATE equipment SET piece=json_extract(c.lots,'$[0]') FROM converted c
WHERE c.place='worn' AND c.owner=equipment.character_id AND c.item=equipment.item;
DROP TABLE converted;
