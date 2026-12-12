-- Run once per approved environment. A retry finds the same option by its new name.
BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '8s';

DO $rename$
DECLARE
  park core.branch%ROWTYPE;
  milk pos.modifier_group%ROWTYPE;
  choice pos.modifier_option%ROWTYPE;
  linked_here integer;
  linked_elsewhere integer;
BEGIN
  SELECT * INTO STRICT park FROM core.branch WHERE name = 'Oto Play Park, Central Floresta';
  SELECT * INTO STRICT milk FROM pos.modifier_group
    WHERE operator_id = park.operator_id AND product_id IS NULL
      AND name = 'Milk choice' AND archived_at IS NULL;

  SELECT count(*) FILTER (WHERE p.branch_id = park.id),
         count(*) FILTER (WHERE p.branch_id IS DISTINCT FROM park.id)
    INTO linked_here, linked_elsewhere
    FROM pos.product_modifier_group link
    JOIN pos.product p ON p.id = link.product_id
    WHERE link.modifier_group_id = milk.id AND p.archived_at IS NULL;
  IF linked_here = 0 OR linked_elsewhere <> 0 THEN
    RAISE EXCEPTION 'Milk choice must belong exclusively to the Central Floresta menu';
  END IF;

  SELECT * INTO STRICT choice FROM pos.modifier_option
    WHERE operator_id = park.operator_id AND modifier_group_id = milk.id AND archived_at IS NULL
      AND lower(name) IN ('standard milk', 'standar milk', 'regular milk')
    FOR UPDATE;
  IF choice.price_satang <> 0 OR coalesce(choice.price_weekend_satang, 0) <> 0
     OR choice.translations->'en' IS NOT NULL THEN
    RAISE EXCEPTION 'Review the milk option price or English translation before renaming';
  END IF;
  IF choice.name <> 'Regular Milk' THEN
    UPDATE pos.modifier_option SET name = 'Regular Milk', updated_at = now() WHERE id = choice.id;
  END IF;
END
$rename$;
COMMIT;
