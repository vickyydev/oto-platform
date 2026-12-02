-- SCRUM-1097 (BEO redesign story E, E2; BUILD_PLAN.md 1.1 M7, 2.4, 3.1; D6, D36, R7): the POS's
-- view of a party publishes two things more, and nothing it published before moves (every other
-- column and key is 0060's, line for line):
--   kitchen_plan.adults_mode  the adults' food as the BEO reads it (shared/kitchenAdults.ts
--                             adultsModeOf): 'own', 'same', 'none' or 'unset' ("not chosen yet").
--                             A plan written since app migration 0064 stores the mode beside the
--                             switch; one from before reads as it always has (their own list, or the
--                             switch saved on, is 'own'; else 'same'), and only a party made since
--                             the release whose steps are not finished reads 'unset' (never one
--                             whose kitchen plan says no food: the record asks nothing then);
--   programme                 the party's programme rows the POS's party page shows in place of the
--                             Activities box: each activity with its time, its name and whether an
--                             outside company runs it, in time order; one hidden from the timeline
--                             is left out.
-- A platform reading a view without these keys reads the party as before, so this view goes out
-- before the platform's readers. Expand only: CREATE OR REPLACE keeps the view, its owner and its
-- grants, and the new column is the last.
CREATE OR REPLACE VIEW otoapp_v.event_packages AS
SELECT
  e.id::varchar AS event_id,
  ev.branch_id AS core_branch_id,
  CASE WHEN pg_input_is_valid(e.event_date, 'date') THEN e.event_date::date END AS party_date,
  CASE WHEN pg_input_is_valid(e.start_time, 'time') THEN e.start_time::time END AS start_time,
  CASE WHEN pg_input_is_valid(e.end_time, 'time') THEN e.end_time::time END AS end_time,
  jsonb_build_object(
    'template_id', s.template_id,
    'name', s.package_name,
    'hours', s.hours,
    'kids_included', s.kids_included,
    'adults_included', s.adults_included,
    'socks_included', s.socks_included,
    'price_weekday_satang', COALESCE(s.price_weekday, s.base_price),
    'price_weekend_satang', COALESCE(s.price_weekend, s.price_weekday, s.base_price),
    'extra_child_weekday_satang', s.extra_child_weekday,
    'extra_child_weekend_satang', s.extra_child_weekend,
    'extra_adult_weekday_satang', s.extra_adult_weekday,
    'extra_adult_weekend_satang', s.extra_adult_weekend,
    'included_lines', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('label', i.label) ORDER BY i.sort_order, i.created_at, i.id)
      FROM beo_package_snapshot_items i
      WHERE i.snapshot_id = s.id AND i.included
    ), '[]'::jsonb)
  ) AS package,
  jsonb_build_object(
    'kids_expected', e.num_children,
    'adults_expected', e.num_adults
  ) AS counts,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'template_id', i.source_template_line_item_id,
      'name', i.label,
      'qty', i.qty,
      'unit_price_satang', i.unit_price,
      'fnb_credit_satang', t.fnb_credit,
      'prints_voucher', COALESCE(t.prints_voucher, false)
    ) ORDER BY i.sort_order, i.created_at, i.id)
    FROM beo_package_snapshot_items i
    LEFT JOIN package_line_item_templates t ON t.id = i.source_template_line_item_id
    WHERE i.snapshot_id = s.id AND NOT i.included AND i.billable AND i.qty > 0
  ), '[]'::jsonb) AS add_ons,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'template_id', es.template_id,
      'name', es.name,
      'category', et.category,
      'duration_minutes', es.duration_minutes,
      'age_range', et.age_range,
      'max_kids', et.max_kids,
      'price_satang', CASE WHEN es.billable THEN es.price ELSE 0 END,
      'extra_children', CASE
        WHEN es.billable AND et.max_kids IS NOT NULL AND e.num_children IS NOT NULL
          THEN GREATEST(e.num_children - et.max_kids, 0)
        ELSE 0
      END,
      'extra_child_price_satang', et.extra_child_price
    ) ORDER BY es.sort_order, es.created_at, es.id)
    FROM beo_entertainment_selections es
    LEFT JOIN entertainment_package_templates et ON et.id = es.template_id AND et.tenant_id = e.tenant_id
    WHERE es.event_id = e.id
  ), '[]'::jsonb) AS entertainment,
  COALESCE((
    SELECT jsonb_agg(line.item ORDER BY line.part, line.ord, line.sub)
    FROM (
      -- The set menu's own lines, as 0042 and 0045 read them; SCRUM-829 marks
      -- one "kids" when the adults' own list has no line of its name while
      -- the kids' list holds one, and carries the adults' note when their
      -- list holds the kids' dish of that name with another note.
      SELECT
        0 AS part,
        it.ord,
        o.sub,
        jsonb_build_object(
          'product_code', COALESCE(
            NULLIF(btrim(it.item -> 'optionProductCodes' ->> o.opt), ''),
            NULLIF(btrim(it.item ->> 'productCode'), '')
          ),
          'name', it.item ->> 'label',
          'qty', CASE
            WHEN cardinality(c.chosen) > 1 THEN NULL
            WHEN it.item ->> 'qty' ~ '^[1-9][0-9]{0,5}$' THEN (it.item ->> 'qty')::integer
          END,
          'choice_group', CASE WHEN it.item ->> 'type' = 'choice_group' THEN it.item ->> 'label' END,
          'chosen_option', o.opt,
          'note', NULLIF(btrim(it.item ->> 'note'), '')
        ) || CASE
          WHEN an.note IS NOT NULL THEN jsonb_build_object('adults_note', an.note)
          WHEN ad.differ
            AND EXISTS (
              SELECT 1 FROM jsonb_array_elements(ad.kids) AS kk(item)
              WHERE jsonb_typeof(kk.item) = 'object'
                AND lower(regexp_replace(btrim(COALESCE(kk.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                  = lower(regexp_replace(btrim(COALESCE(o.opt, it.item ->> 'label', '')), '\s+', ' ', 'g'))
            )
            AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(ad.adults) AS aa(item)
              WHERE jsonb_typeof(aa.item) = 'object'
                AND lower(regexp_replace(btrim(COALESCE(aa.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                  = lower(regexp_replace(btrim(COALESCE(o.opt, it.item ->> 'label', '')), '\s+', ' ', 'g'))
            )
          THEN jsonb_build_object('audience', 'kids')
          ELSE '{}'::jsonb
        END AS item
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(m.items) = 'array' THEN m.items ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS it(item, ord)
      CROSS JOIN LATERAL (
        SELECT COALESCE(array_agg(ch.opt ORDER BY sl.n, ch.n), '{}'::text[]) AS chosen
        FROM jsonb_array_elements(
          CASE
            WHEN it.item ->> 'type' = 'choice_group' AND jsonb_typeof(sel.selections) = 'array'
              THEN sel.selections
            ELSE '[]'::jsonb
          END
        ) WITH ORDINALITY AS sl(entry, n)
        CROSS JOIN LATERAL jsonb_array_elements_text(
          CASE
            WHEN sl.entry ->> 'groupId' = it.item ->> 'id' AND jsonb_typeof(sl.entry -> 'chosenOptions') = 'array'
              THEN sl.entry -> 'chosenOptions'
            ELSE '[]'::jsonb
          END
        ) WITH ORDINALITY AS ch(opt, n)
      ) c
      CROSS JOIN LATERAL unnest(
        CASE WHEN cardinality(c.chosen) = 0 THEN ARRAY[NULL::text] ELSE c.chosen END
      ) WITH ORDINALITY AS o(opt, sub)
      -- The adults' note on the kids' dish of this line's name: the first
      -- adults' line that is the same dish as a kids' line of that name (the
      -- same count and till code) with another note; "" for a cleared note.
      LEFT JOIN LATERAL (
        SELECT btrim(COALESCE(aa.item ->> 'notes', '')) AS note
        FROM jsonb_array_elements(ad.kids) AS kk(item)
        JOIN jsonb_array_elements(ad.adults) AS aa(item)
          ON jsonb_typeof(aa.item) = 'object'
          AND lower(regexp_replace(btrim(COALESCE(aa.item ->> 'itemName', '')), '\s+', ' ', 'g'))
            = lower(regexp_replace(btrim(COALESCE(kk.item ->> 'itemName', '')), '\s+', ' ', 'g'))
          AND (CASE WHEN aa.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (aa.item ->> 'quantity')::integer ELSE 1 END)
            = (CASE WHEN kk.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (kk.item ->> 'quantity')::integer ELSE 1 END)
          AND btrim(COALESCE(aa.item ->> 'productCode', '')) = btrim(COALESCE(kk.item ->> 'productCode', ''))
          AND btrim(COALESCE(aa.item ->> 'notes', '')) <> btrim(COALESCE(kk.item ->> 'notes', ''))
        WHERE ad.differ
          AND jsonb_typeof(kk.item) = 'object'
          AND lower(regexp_replace(btrim(COALESCE(kk.item ->> 'itemName', '')), '\s+', ' ', 'g'))
            = lower(regexp_replace(btrim(COALESCE(o.opt, it.item ->> 'label', '')), '\s+', ' ', 'g'))
        LIMIT 1
      ) an ON true
      WHERE it.item ->> 'type' IN ('always_included', 'choice_group')
      UNION ALL
      -- SCRUM-828: the kids' list's lines the BEO gave a till product code;
      -- SCRUM-829 marks one "kids" when the adults' own list has no line of
      -- its name, carries the adults' note when their list holds the same
      -- dish with another note, and emits a line with no code too when the
      -- adults' list holds one of its name in another count or code.
      SELECT
        1 AS part,
        kl.ord,
        1::bigint AS sub,
        jsonb_build_object(
          'product_code', NULLIF(btrim(kl.item ->> 'productCode'), ''),
          'name', kl.item ->> 'itemName',
          'qty', CASE WHEN kl.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (kl.item ->> 'quantity')::integer ELSE 1 END,
          'choice_group', NULL::text,
          'chosen_option', NULL::text,
          'note', NULLIF(btrim(kl.item ->> 'notes'), '')
        ) || CASE
          WHEN an.note IS NOT NULL THEN jsonb_build_object('adults_note', an.note)
          WHEN ad.differ AND NOT ka.named THEN jsonb_build_object('audience', 'kids')
          ELSE '{}'::jsonb
        END AS item
      FROM jsonb_array_elements(ad.kids) WITH ORDINALITY AS kl(item, ord)
      -- Whether the adults' list names this dish, and whether it holds it as the same dish.
      CROSS JOIN LATERAL (
        SELECT
          EXISTS (
            SELECT 1 FROM jsonb_array_elements(ad.adults) AS aa(item)
            WHERE jsonb_typeof(aa.item) = 'object'
              AND lower(regexp_replace(btrim(COALESCE(aa.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                = lower(regexp_replace(btrim(COALESCE(kl.item ->> 'itemName', '')), '\s+', ' ', 'g'))
          ) AS named,
          EXISTS (
            SELECT 1 FROM jsonb_array_elements(ad.adults) AS aa(item)
            WHERE jsonb_typeof(aa.item) = 'object'
              AND lower(regexp_replace(btrim(COALESCE(aa.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                = lower(regexp_replace(btrim(COALESCE(kl.item ->> 'itemName', '')), '\s+', ' ', 'g'))
              AND (CASE WHEN aa.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (aa.item ->> 'quantity')::integer ELSE 1 END)
                = (CASE WHEN kl.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (kl.item ->> 'quantity')::integer ELSE 1 END)
              AND btrim(COALESCE(aa.item ->> 'productCode', '')) = btrim(COALESCE(kl.item ->> 'productCode', ''))
          ) AS same_dish
      ) ka
      LEFT JOIN LATERAL (
        SELECT btrim(COALESCE(aa.item ->> 'notes', '')) AS note
        FROM jsonb_array_elements(ad.adults) AS aa(item)
        WHERE ad.differ
          AND jsonb_typeof(aa.item) = 'object'
          AND lower(regexp_replace(btrim(COALESCE(aa.item ->> 'itemName', '')), '\s+', ' ', 'g'))
            = lower(regexp_replace(btrim(COALESCE(kl.item ->> 'itemName', '')), '\s+', ' ', 'g'))
          AND (CASE WHEN aa.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (aa.item ->> 'quantity')::integer ELSE 1 END)
            = (CASE WHEN kl.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (kl.item ->> 'quantity')::integer ELSE 1 END)
          AND btrim(COALESCE(aa.item ->> 'productCode', '')) = btrim(COALESCE(kl.item ->> 'productCode', ''))
          AND btrim(COALESCE(aa.item ->> 'notes', '')) <> btrim(COALESCE(kl.item ->> 'notes', ''))
        LIMIT 1
      ) an ON true
      WHERE jsonb_typeof(kl.item) = 'object'
        AND (
          (jsonb_typeof(kl.item -> 'productCode') = 'string' AND btrim(kl.item ->> 'productCode') <> '')
          OR (
            ad.differ AND btrim(COALESCE(kl.item ->> 'itemName', '')) <> '' AND ka.named AND NOT ka.same_dish
            -- A dish the set menu's template names is the set menu's own line above, never a second one.
            AND NOT EXISTS (
              SELECT 1
              FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m.items) = 'array' THEN m.items ELSE '[]'::jsonb END) AS ti(item)
              WHERE ti.item ->> 'type' IN ('always_included', 'choice_group')
                AND (
                  lower(regexp_replace(btrim(COALESCE(ti.item ->> 'label', '')), '\s+', ' ', 'g'))
                    = lower(regexp_replace(btrim(COALESCE(kl.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                  OR EXISTS (
                    SELECT 1
                    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(ti.item -> 'options') = 'array' THEN ti.item -> 'options' ELSE '[]'::jsonb END) AS op(opt)
                    WHERE lower(regexp_replace(btrim(op.opt), '\s+', ' ', 'g'))
                      = lower(regexp_replace(btrim(COALESCE(kl.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                  )
                )
            )
          )
        )
      UNION ALL
      -- The adults' list. With the switch off (0047): its coded lines, as the
      -- kids'. With it on (SCRUM-829): every line of the adults' own list that
      -- is not the same dish as a kids' line, marked "adults".
      SELECT
        2 AS part,
        al.ord,
        1::bigint AS sub,
        jsonb_build_object(
          'product_code', NULLIF(btrim(al.item ->> 'productCode'), ''),
          'name', al.item ->> 'itemName',
          'qty', CASE WHEN al.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (al.item ->> 'quantity')::integer ELSE 1 END,
          'choice_group', NULL::text,
          'chosen_option', NULL::text,
          'note', NULLIF(btrim(al.item ->> 'notes'), '')
        ) || CASE WHEN ad.differ THEN jsonb_build_object('audience', 'adults') ELSE '{}'::jsonb END AS item
      FROM jsonb_array_elements(ad.adults) WITH ORDINALITY AS al(item, ord)
      WHERE jsonb_typeof(al.item) = 'object'
        AND CASE
          WHEN ad.differ THEN
            btrim(COALESCE(al.item ->> 'itemName', '')) <> ''
            AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(ad.kids) AS kk(item)
              WHERE jsonb_typeof(kk.item) = 'object'
                AND lower(regexp_replace(btrim(COALESCE(kk.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                  = lower(regexp_replace(btrim(COALESCE(al.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                AND (CASE WHEN kk.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (kk.item ->> 'quantity')::integer ELSE 1 END)
                  = (CASE WHEN al.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (al.item ->> 'quantity')::integer ELSE 1 END)
                AND btrim(COALESCE(kk.item ->> 'productCode', '')) = btrim(COALESCE(al.item ->> 'productCode', ''))
            )
          ELSE
            jsonb_typeof(al.item -> 'productCode') = 'string'
            AND btrim(al.item ->> 'productCode') <> ''
        END
    ) line
  ), '[]'::jsonb) AS set_menu,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'product_code', NULL::text,
      'name', b.item ->> 'itemName',
      'qty', CASE WHEN b.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (b.item ->> 'quantity')::integer ELSE 1 END
    ) ORDER BY b.ord)
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(bp.items) = 'array' THEN bp.items ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS b(item, ord)
    WHERE NULLIF(btrim(b.item ->> 'itemName'), '') IS NOT NULL
  ), '[]'::jsonb) AS bar_items,
  jsonb_build_object(
    'kids_food_time', CASE WHEN jsonb_typeof(kp.menus) = 'object' THEN NULLIF(btrim(kp.menus ->> 'kidsFoodTime'), '') END,
    'adults_food_time', CASE WHEN jsonb_typeof(kp.menus) = 'object' THEN NULLIF(btrim(kp.menus ->> 'adultsFoodTime'), '') END,
    'ready_offset_minutes', COALESCE(kp.kitchen_ready_offset_minutes, 20),
    'slips_time', to_char(COALESCE(s.slips_time, time '11:00'), 'HH24:MI')
  ) AS kitchen,
  jsonb_build_object(
    -- The party's one deposit, as otoapp_v.events reads it (0045).
    'deposit_satang', ev.deposit_satang,
    'pos_sale_id', NULLIF(btrim(bl.pos_order_ref), '')
  ) AS settlement
  ,
  -- SCRUM-906: the whole kitchen plan, as the header says.
  jsonb_build_object(
    'version', 1,
    'lines', COALESCE((
      SELECT jsonb_agg(
        -- SCRUM-1051: the line's own serving time and group ride on it, when it has them.
        line.item || line.serving || COALESCE(adult_service.extra, '{}'::jsonb) || CASE
          -- Known SET marks use this item's members; unbadged legacy keeps its old rule.
          WHEN line.part = 0 THEN CASE
            WHEN an0.note IS NOT NULL THEN jsonb_build_object('adults_note', an0.note)
            WHEN ad.differ
              AND EXISTS (
                SELECT 1 FROM jsonb_array_elements(sa.kids) AS kk(item)
                WHERE jsonb_typeof(kk.item) = 'object'
                  AND lower(regexp_replace(btrim(COALESCE(kk.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                    = lower(regexp_replace(btrim(COALESCE(line.dish, '')), '\s+', ' ', 'g'))
              )
              AND NOT EXISTS (
                SELECT 1 FROM jsonb_array_elements(sa.adults) AS aa(item)
                WHERE jsonb_typeof(aa.item) = 'object'
                  AND lower(regexp_replace(btrim(COALESCE(aa.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                    = lower(regexp_replace(btrim(COALESCE(line.dish, '')), '\s+', ' ', 'g'))
              )
            THEN jsonb_build_object('audience', 'kids')
            ELSE '{}'::jsonb
          END
          -- The kids' list: marked as 0048 marks a kids' line.
          WHEN line.part = 1 THEN CASE
            WHEN an1.note IS NOT NULL THEN jsonb_build_object('adults_note', an1.note)
            WHEN ad.differ AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(ad.adults) AS aa(item)
              WHERE jsonb_typeof(aa.item) = 'object'
                AND lower(regexp_replace(btrim(COALESCE(aa.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                  = lower(regexp_replace(btrim(COALESCE(line.dish, '')), '\s+', ' ', 'g'))
            ) THEN jsonb_build_object('audience', 'kids')
            ELSE '{}'::jsonb
          END
          -- The adults' own list.
          WHEN ad.differ THEN jsonb_build_object('audience', 'adults')
          ELSE '{}'::jsonb
        END
        ORDER BY line.part, line.ord, line.sub
      )
      FROM (
        -- (0a) A set-menu item the BEO's own lines answer: those lines.
        SELECT
          0 AS part,
          it.ord,
          ml.n AS sub,
          ml.item AS basis,
          CASE WHEN it.item ->> 'type' = 'choice_group' THEN ml.item ->> 'itemName'
               ELSE COALESCE(NULLIF(btrim(ml.item ->> 'itemName'), ''), it.item ->> 'label') END AS dish,
          NULL::jsonb AS kl,
          it.item AS set_item,
          sv.serving,
          jsonb_build_object(
            'line_id', NULLIF(btrim(COALESCE(ml.item ->> 'id', '')), ''),
            'source', 'set_menu',
            'product_code', COALESCE(
              NULLIF(btrim(ml.item ->> 'productCode'), ''),
              CASE WHEN it.item ->> 'type' = 'choice_group' AND jsonb_typeof(it.item -> 'optionProductCodes') = 'object'
                THEN NULLIF(btrim(it.item -> 'optionProductCodes' ->> (ml.item ->> 'itemName')), '') END,
              NULLIF(btrim(it.item ->> 'productCode'), '')
            ),
            'name', CASE WHEN it.item ->> 'type' = 'choice_group' THEN it.item ->> 'label'
                         ELSE COALESCE(NULLIF(btrim(ml.item ->> 'itemName'), ''), it.item ->> 'label') END,
            'qty', CASE
              WHEN it.item ->> 'type' = 'choice_group' AND ml.cnt > 1 THEN NULL
              WHEN ml.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (ml.item ->> 'quantity')::integer
              WHEN it.item ->> 'qty' ~ '^[1-9][0-9]{0,5}$' THEN (it.item ->> 'qty')::integer
            END,
            'choice_group', CASE WHEN it.item ->> 'type' = 'choice_group' THEN it.item ->> 'label' END,
            'chosen_option', CASE WHEN it.item ->> 'type' = 'choice_group' THEN ml.item ->> 'itemName' END,
            -- The note "(<group>)" is the line's mark of its group, not a note: the template's note stands.
            'note', CASE
              WHEN btrim(COALESCE(ml.item ->> 'notes', '')) IN ('', '(' || COALESCE(it.item ->> 'label', '') || ')')
                THEN NULLIF(btrim(it.item ->> 'note'), '')
              ELSE btrim(ml.item ->> 'notes')
            END,
            'unit_price_satang', CASE
              WHEN jsonb_typeof(ml.item -> 'price') = 'number' AND (ml.item ->> 'price')::numeric > 0
                THEN round((ml.item ->> 'price')::numeric * 100)::bigint
            END
          ) AS item
        FROM jsonb_array_elements(
          CASE WHEN m.id IS NOT NULL AND jsonb_typeof(m.items) = 'array' THEN m.items ELSE '[]'::jsonb END
        ) WITH ORDINALITY AS it(item, ord)
        CROSS JOIN LATERAL (
          SELECT l.item, l.n, count(*) OVER () AS cnt
          FROM jsonb_array_elements(CASE WHEN sm.bucket = 'kids' THEN ad.kids ELSE ad.adults END) WITH ORDINALITY AS l(item, n)
          WHERE jsonb_typeof(l.item) = 'object'
            AND l.item ->> 'source' = 'set_menu'
            AND (
              NULLIF(btrim(COALESCE(l.item ->> 'groupId', '')), '') = it.item ->> 'id'
              OR (
                NULLIF(btrim(COALESCE(l.item ->> 'groupId', '')), '') IS NULL
                AND (
                  (it.item ->> 'type' = 'always_included' AND l.item ->> 'itemName' = it.item ->> 'label'
                    AND btrim(COALESCE(l.item ->> 'notes', '')) = '')
                  OR (it.item ->> 'type' = 'choice_group'
                    AND btrim(COALESCE(l.item ->> 'notes', '')) = '(' || COALESCE(it.item ->> 'label', '') || ')')
                )
              )
            )
            -- A fixed item takes the first line that answers it, as the BEO's block shows it.
            AND (
              it.item ->> 'type' = 'choice_group'
              OR NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements(CASE WHEN sm.bucket = 'kids' THEN ad.kids ELSE ad.adults END) WITH ORDINALITY AS l2(item, n)
                WHERE l2.n < l.n
                  AND jsonb_typeof(l2.item) = 'object'
                  AND l2.item ->> 'source' = 'set_menu'
                  AND (
                    NULLIF(btrim(COALESCE(l2.item ->> 'groupId', '')), '') = it.item ->> 'id'
                    OR (
                      NULLIF(btrim(COALESCE(l2.item ->> 'groupId', '')), '') IS NULL
                      AND l2.item ->> 'itemName' = it.item ->> 'label'
                      AND btrim(COALESCE(l2.item ->> 'notes', '')) = ''
                    )
                  )
              )
            )
        ) ml
        -- SCRUM-1051: the BEO line's own serving time and group, only when it stores a clock time.
        CROSS JOIN LATERAL (
          SELECT CASE
            WHEN t.clock IS NULL THEN '{}'::jsonb
            WHEN t.grp = '' THEN jsonb_build_object('service_time', t.clock)
            ELSE jsonb_build_object('service_time', t.clock, 'service_group', t.grp)
          END AS serving
          FROM (
            SELECT
              CASE
                WHEN jsonb_typeof(ml.item -> 'serviceTime') = 'string'
                  AND btrim(ml.item ->> 'serviceTime') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
                THEN lpad(split_part(btrim(ml.item ->> 'serviceTime'), ':', 1), 2, '0') || ':' || split_part(btrim(ml.item ->> 'serviceTime'), ':', 2)
              END AS clock,
              CASE
                WHEN jsonb_typeof(ml.item -> 'serviceGroup') = 'string'
                THEN left(regexp_replace(btrim(ml.item ->> 'serviceGroup'), '\s+', ' ', 'g'), 60)
                ELSE ''
              END AS grp
          ) t
        ) sv
        WHERE it.item ->> 'type' IN ('always_included', 'choice_group')
        UNION ALL
        -- (0b) A set-menu item no BEO line answers: the template's own line, as 0048 gives it.
        SELECT
          0 AS part,
          it.ord,
          1::bigint AS sub,
          NULL::jsonb AS basis,
          it.item ->> 'label' AS dish,
          NULL::jsonb AS kl,
          it.item AS set_item,
          '{}'::jsonb AS serving,
          jsonb_build_object(
            'line_id', NULL::text,
            'source', 'set_menu',
            'product_code', NULLIF(btrim(it.item ->> 'productCode'), ''),
            'name', it.item ->> 'label',
            'qty', CASE WHEN it.item ->> 'qty' ~ '^[1-9][0-9]{0,5}$' THEN (it.item ->> 'qty')::integer END,
            'choice_group', CASE WHEN it.item ->> 'type' = 'choice_group' THEN it.item ->> 'label' END,
            'chosen_option', NULL::text,
            'note', NULLIF(btrim(it.item ->> 'note'), ''),
            'unit_price_satang', NULL::bigint
          ) AS item
        FROM jsonb_array_elements(
          CASE WHEN m.id IS NOT NULL AND jsonb_typeof(m.items) = 'array' THEN m.items ELSE '[]'::jsonb END
        ) WITH ORDINALITY AS it(item, ord)
        WHERE it.item ->> 'type' IN ('always_included', 'choice_group')
          AND NOT EXISTS (
            SELECT 1
            FROM jsonb_array_elements(CASE WHEN sm.bucket = 'kids' THEN ad.kids ELSE ad.adults END) AS l(item)
            WHERE jsonb_typeof(l.item) = 'object'
              AND l.item ->> 'source' = 'set_menu'
              AND (
                NULLIF(btrim(COALESCE(l.item ->> 'groupId', '')), '') = it.item ->> 'id'
                OR (
                  NULLIF(btrim(COALESCE(l.item ->> 'groupId', '')), '') IS NULL
                  AND (
                    (it.item ->> 'type' = 'always_included' AND l.item ->> 'itemName' = it.item ->> 'label'
                      AND btrim(COALESCE(l.item ->> 'notes', '')) = '')
                    OR (it.item ->> 'type' = 'choice_group'
                      AND btrim(COALESCE(l.item ->> 'notes', '')) = '(' || COALESCE(it.item ->> 'label', '') || ')')
                  )
                )
              )
          )
        UNION ALL
        -- (1) The kids' list, every named line the set menu did not take; (2) the adults', as 0048 reads it.
        SELECT
          CASE WHEN li.list = 'kids' THEN 1 ELSE 2 END AS part,
          li.ord,
          1::bigint AS sub,
          li.item AS basis,
          li.item ->> 'itemName' AS dish,
          li.item AS kl,
          NULL::jsonb AS set_item,
          sv.serving,
          jsonb_build_object(
            'line_id', NULLIF(btrim(COALESCE(li.item ->> 'id', '')), ''),
            'source', CASE WHEN li.item ->> 'source' = 'set_menu' THEN 'set_menu' ELSE 'extra' END,
            'product_code', NULLIF(btrim(li.item ->> 'productCode'), ''),
            'name', li.item ->> 'itemName',
            'qty', CASE WHEN li.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (li.item ->> 'quantity')::integer ELSE 1 END,
            'choice_group', NULL::text,
            'chosen_option', NULL::text,
            'note', NULLIF(btrim(li.item ->> 'notes'), ''),
            'unit_price_satang', CASE
              WHEN jsonb_typeof(li.item -> 'price') = 'number' AND (li.item ->> 'price')::numeric > 0
                THEN round((li.item ->> 'price')::numeric * 100)::bigint
            END
          ) AS item
        FROM (
          SELECT 'kids' AS list, k.item, k.ord FROM jsonb_array_elements(ad.kids) WITH ORDINALITY AS k(item, ord)
          UNION ALL
          SELECT 'adults', a.item, a.ord FROM jsonb_array_elements(ad.adults) WITH ORDINALITY AS a(item, ord)
        ) li
        -- SCRUM-1051: the line's own serving time and group, only when it stores a clock time.
        CROSS JOIN LATERAL (
          SELECT CASE
            WHEN t.clock IS NULL THEN '{}'::jsonb
            WHEN t.grp = '' THEN jsonb_build_object('service_time', t.clock)
            ELSE jsonb_build_object('service_time', t.clock, 'service_group', t.grp)
          END AS serving
          FROM (
            SELECT
              CASE
                WHEN jsonb_typeof(li.item -> 'serviceTime') = 'string'
                  AND btrim(li.item ->> 'serviceTime') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
                THEN lpad(split_part(btrim(li.item ->> 'serviceTime'), ':', 1), 2, '0') || ':' || split_part(btrim(li.item ->> 'serviceTime'), ':', 2)
              END AS clock,
              CASE
                WHEN jsonb_typeof(li.item -> 'serviceGroup') = 'string'
                THEN left(regexp_replace(btrim(li.item ->> 'serviceGroup'), '\s+', ' ', 'g'), 60)
                ELSE ''
              END AS grp
          ) t
        ) sv
        WHERE jsonb_typeof(li.item) = 'object'
          AND btrim(COALESCE(li.item ->> 'itemName', '')) <> ''
          -- The adults' list: with the switch on, a line that is not the same dish as a kids' line (0048).
          AND (
            li.list = 'kids'
            OR NOT ad.differ
            OR NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(ad.kids) AS kk(item)
              WHERE jsonb_typeof(kk.item) = 'object'
                AND lower(regexp_replace(btrim(COALESCE(kk.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                  = lower(regexp_replace(btrim(COALESCE(li.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                AND (CASE WHEN kk.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (kk.item ->> 'quantity')::integer ELSE 1 END)
                  = (CASE WHEN li.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (li.item ->> 'quantity')::integer ELSE 1 END)
                AND btrim(COALESCE(kk.item ->> 'productCode', '')) = btrim(COALESCE(li.item ->> 'productCode', ''))
            )
          )
          -- A line the set menu took above is not a second line.
          AND NOT (
            m.id IS NOT NULL
            AND jsonb_typeof(m.items) = 'array'
            AND li.list = sm.bucket
            AND li.item ->> 'source' = 'set_menu'
            AND EXISTS (
              SELECT 1
              FROM jsonb_array_elements(m.items) AS ti(item)
              WHERE ti.item ->> 'type' IN ('always_included', 'choice_group')
                AND (
                  NULLIF(btrim(COALESCE(li.item ->> 'groupId', '')), '') = ti.item ->> 'id'
                  OR (
                    NULLIF(btrim(COALESCE(li.item ->> 'groupId', '')), '') IS NULL
                    AND (
                      (ti.item ->> 'type' = 'always_included' AND li.item ->> 'itemName' = ti.item ->> 'label'
                        AND btrim(COALESCE(li.item ->> 'notes', '')) = '')
                      OR (ti.item ->> 'type' = 'choice_group'
                        AND btrim(COALESCE(li.item ->> 'notes', '')) = '(' || COALESCE(ti.item ->> 'label', '') || ')')
                    )
                  )
                )
                -- A fixed item's second line is not the item's: it stays a line of its own.
                AND (
                  ti.item ->> 'type' = 'choice_group'
                  OR NOT EXISTS (
                    SELECT 1
                    FROM jsonb_array_elements(CASE WHEN sm.bucket = 'kids' THEN ad.kids ELSE ad.adults END) WITH ORDINALITY AS l2(item, n)
                    WHERE l2.n < li.ord
                      AND jsonb_typeof(l2.item) = 'object'
                      AND l2.item ->> 'source' = 'set_menu'
                      AND (
                        NULLIF(btrim(COALESCE(l2.item ->> 'groupId', '')), '') = ti.item ->> 'id'
                        OR (
                          NULLIF(btrim(COALESCE(l2.item ->> 'groupId', '')), '') IS NULL
                          AND l2.item ->> 'itemName' = ti.item ->> 'label'
                          AND btrim(COALESCE(l2.item ->> 'notes', '')) = ''
                        )
                      )
                  )
                )
            )
          )
      ) line
      -- SCRUM-945 / SCRUM-981 point 9: the same template item's SET members.
      -- Match groupId first, with the editor's existing legacy-name/note fallback.
      -- Unbadged historical rows retain their old name-based marks; no list is deduplicated.
      CROSS JOIN LATERAL (
        SELECT
          COALESCE(jsonb_agg(member.item ORDER BY member.ord) FILTER (WHERE member.list = 'kids'), '[]'::jsonb) AS kids,
          COALESCE(jsonb_agg(member.item ORDER BY member.ord) FILTER (WHERE member.list = 'adults'), '[]'::jsonb) AS adults
        FROM (
          SELECT li.*
          FROM (
            SELECT 'kids' AS list, k.item, k.ord FROM jsonb_array_elements(ad.kids) WITH ORDINALITY AS k(item, ord)
            UNION ALL
            SELECT 'adults', a.item, a.ord FROM jsonb_array_elements(ad.adults) WITH ORDINALITY AS a(item, ord)
          ) li
          WHERE line.part = 0
            AND jsonb_typeof(li.item) = 'object'
            AND (
              (li.item ->> 'source' = 'set_menu' AND (
                  NULLIF(btrim(COALESCE(li.item ->> 'groupId', '')), '') = line.set_item ->> 'id'
                  OR (
                    NULLIF(btrim(COALESCE(li.item ->> 'groupId', '')), '') IS NULL
                    AND (
                      (line.set_item ->> 'type' = 'always_included'
                        AND li.item ->> 'itemName' = line.set_item ->> 'label'
                        AND btrim(COALESCE(li.item ->> 'notes', '')) = '')
                      OR (line.set_item ->> 'type' = 'choice_group'
                        AND btrim(COALESCE(li.item ->> 'notes', '')) = '(' || COALESCE(line.set_item ->> 'label', '') || ')')
                    )
                  )
              ))
              -- Unbadged rows cannot establish historical SET/EXTRA intent.
              -- Preserve 0050's name-based marks for that ambiguous legacy shape.
              OR (
                NULLIF(btrim(COALESCE(li.item ->> 'source', '')), '') IS NULL
                AND NULLIF(btrim(COALESCE(li.item ->> 'groupId', '')), '') IS NULL
                AND lower(regexp_replace(btrim(COALESCE(li.item ->> 'itemName', '')), '\s+', ' ', 'g'))
                  = lower(regexp_replace(btrim(COALESCE(line.dish, '')), '\s+', ' ', 'g'))
              )
            )
        ) member
      ) sa
      -- 0048's adults' note on a set-menu dish: the first adults' line that is the same dish
      -- as a kids' line of the dish's name, with another note.
      LEFT JOIN LATERAL (
        SELECT btrim(COALESCE(aa.item ->> 'notes', '')) AS note
        FROM jsonb_array_elements(sa.kids) AS kk(item)
        JOIN jsonb_array_elements(sa.adults) AS aa(item)
          ON jsonb_typeof(aa.item) = 'object'
          AND lower(regexp_replace(btrim(COALESCE(aa.item ->> 'itemName', '')), '\s+', ' ', 'g'))
            = lower(regexp_replace(btrim(COALESCE(kk.item ->> 'itemName', '')), '\s+', ' ', 'g'))
          AND (CASE WHEN aa.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (aa.item ->> 'quantity')::integer ELSE 1 END)
            = (CASE WHEN kk.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (kk.item ->> 'quantity')::integer ELSE 1 END)
          AND btrim(COALESCE(aa.item ->> 'productCode', '')) = btrim(COALESCE(kk.item ->> 'productCode', ''))
          AND btrim(COALESCE(aa.item ->> 'notes', '')) <> btrim(COALESCE(kk.item ->> 'notes', ''))
        WHERE line.part = 0
          AND ad.differ
          AND jsonb_typeof(kk.item) = 'object'
          AND lower(regexp_replace(btrim(COALESCE(kk.item ->> 'itemName', '')), '\s+', ' ', 'g'))
            = lower(regexp_replace(btrim(COALESCE(line.dish, '')), '\s+', ' ', 'g'))
        LIMIT 1
      ) an0 ON true
      -- 0048's adults' note on a kids' line: the first adults' line that is the same dish, with another note.
      LEFT JOIN LATERAL (
        SELECT btrim(COALESCE(aa.item ->> 'notes', '')) AS note
        FROM jsonb_array_elements(ad.adults) AS aa(item)
        WHERE line.part = 1
          AND ad.differ
          AND jsonb_typeof(aa.item) = 'object'
          AND lower(regexp_replace(btrim(COALESCE(aa.item ->> 'itemName', '')), '\s+', ' ', 'g'))
            = lower(regexp_replace(btrim(COALESCE(line.kl ->> 'itemName', '')), '\s+', ' ', 'g'))
          AND (CASE WHEN aa.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (aa.item ->> 'quantity')::integer ELSE 1 END)
            = (CASE WHEN line.kl ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (line.kl ->> 'quantity')::integer ELSE 1 END)
          AND btrim(COALESCE(aa.item ->> 'productCode', '')) = btrim(COALESCE(line.kl ->> 'productCode', ''))
          AND btrim(COALESCE(aa.item ->> 'notes', '')) <> btrim(COALESCE(line.kl ->> 'notes', ''))
        LIMIT 1
      ) an1 ON true
      -- Only metadata on the existing billed line: a second serving never adds a charge.
      LEFT JOIN LATERAL (
        SELECT jsonb_build_object('adult_serving', jsonb_strip_nulls(jsonb_build_object(
          'service_time', a.clock, 'service_group', NULLIF(btrim(a.item ->> 'serviceGroup'), ''),
          'note', NULLIF(btrim(a.item ->> 'notes'), '')
        ))) AS extra
        FROM (
          SELECT item, ord, CASE WHEN btrim(item ->> 'serviceTime') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
            THEN to_char(btrim(item ->> 'serviceTime')::time, 'HH24:MI') END AS clock
          FROM jsonb_array_elements(ad.adults) WITH ORDINALITY AS adults(item,ord)
        ) a
        WHERE ad.differ AND (line.part = 1 OR (line.part = 0 AND sm.bucket = 'kids'))
          AND lower(regexp_replace(btrim(a.item ->> 'itemName'), '\s+', ' ', 'g'))
            = lower(regexp_replace(btrim(line.basis ->> 'itemName'), '\s+', ' ', 'g'))
          AND COALESCE(NULLIF(btrim(a.item ->> 'productCode'), ''), '') = COALESCE(NULLIF(btrim(line.basis ->> 'productCode'), ''), '')
          AND (CASE WHEN a.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (a.item ->> 'quantity')::int ELSE 1 END)
            = (CASE WHEN line.basis ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (line.basis ->> 'quantity')::int ELSE 1 END)
          AND a.clock IS DISTINCT FROM (line.serving ->> 'service_time')
        ORDER BY a.ord LIMIT 1
      ) adult_service ON true
    ), '[]'::jsonb),
    'bar_lines', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'line_id', NULLIF(btrim(COALESCE(b.item ->> 'id', '')), ''),
        'charge_approved', COALESCE(b.item -> 'chargeApproved' = 'true'::jsonb, false),
        'source', CASE WHEN b.item ->> 'source' = 'set_menu' THEN 'set_menu' ELSE 'extra' END,
        'product_code', NULLIF(btrim(b.item ->> 'productCode'), ''),
        'name', b.item ->> 'itemName',
        'qty', CASE WHEN b.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (b.item ->> 'quantity')::integer ELSE 1 END,
        'note', NULLIF(btrim(b.item ->> 'notes'), ''),
        'unit_price_satang', CASE
          WHEN jsonb_typeof(b.item -> 'price') = 'number' AND (b.item ->> 'price')::numeric > 0
            THEN round((b.item ->> 'price')::numeric * 100)::bigint
        END
      ) || sv.serving ORDER BY b.ord)
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(bp.items) = 'array' THEN bp.items ELSE '[]'::jsonb END
      ) WITH ORDINALITY AS b(item, ord)
      -- SCRUM-1051: the bar line's own serving time and group, only when it stores a clock time.
      CROSS JOIN LATERAL (
        SELECT CASE
          WHEN t.clock IS NULL THEN '{}'::jsonb
          WHEN t.grp = '' THEN jsonb_build_object('service_time', t.clock)
          ELSE jsonb_build_object('service_time', t.clock, 'service_group', t.grp)
        END AS serving
        FROM (
          SELECT
            CASE
              WHEN jsonb_typeof(b.item -> 'serviceTime') = 'string'
                AND btrim(b.item ->> 'serviceTime') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
              THEN lpad(split_part(btrim(b.item ->> 'serviceTime'), ':', 1), 2, '0') || ':' || split_part(btrim(b.item ->> 'serviceTime'), ':', 2)
            END AS clock,
            CASE
              WHEN jsonb_typeof(b.item -> 'serviceGroup') = 'string'
              THEN left(regexp_replace(btrim(b.item ->> 'serviceGroup'), '\s+', ' ', 'g'), 60)
              ELSE ''
            END AS grp
        ) t
      ) sv
      WHERE jsonb_typeof(b.item) = 'object' AND NULLIF(btrim(b.item ->> 'itemName'), '') IS NOT NULL
    ), '[]'::jsonb),
    'cake', CASE
      WHEN kp.cake_mode::text IN ('INTERNAL', 'EXTERNAL') THEN jsonb_build_object(
        'mode', kp.cake_mode::text,
        'qty', kp.cake_quantity,
        'time', NULLIF(btrim(kp.cake_time), ''),
        'notes', NULLIF(btrim(kp.cake_notes), '')
      )
    END,
    'bar_service_time', NULLIF(btrim(bp.service_time), ''),
    -- SCRUM-1097 (M7, D6): the adults' food as the BEO reads it ('own', 'same', 'none', 'unset').
    'adults_mode', amode.mode
  ) AS kitchen_plan,
  -- SCRUM-1097 (M7, D36, R7): the programme rows. Each activity of the party (not one hidden from
  -- the timeline): its time as HH:MM on the park's clock (null when it has none, or none the BEO
  -- reads as a time), its name ("Entertainment" when it has none, as the BEO's list names it) and
  -- whether an outside company runs it; timed rows in time order, then the rest in the BEO's order.
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', act.id::text,
      'time', act.clock,
      'name', act.name,
      'outside_company', act.outside_company
    ) ORDER BY act.minute NULLS LAST, act.sort_order, act.created_at, act.id)
    FROM (
      SELECT
        i.id,
        i.sort_order,
        i.created_at,
        i.outside_company,
        COALESCE(NULLIF(btrim(i.custom_name), ''), 'Entertainment') AS name,
        CASE WHEN t.h IS NOT NULL THEN lpad(t.h::text, 2, '0') || ':' || lpad(t.m::text, 2, '0') END AS clock,
        t.h * 60 + t.m AS minute
      FROM beo_entertainment_items i
      LEFT JOIN LATERAL (
        -- The digits 0 to 9 only, as the BEO's clock reads them: the regex digit class follows the
        -- database's locale (under ICU it takes Thai digits), and the integer cast below refuses them.
        SELECT regexp_match(btrim(COALESCE(i.start_time, '')), '^([0-9]{1,2}):([0-9]{2})(?::[0-9]{2})?$') AS parts
      ) p ON true
      LEFT JOIN LATERAL (
        SELECT p.parts[1]::integer AS h, p.parts[2]::integer AS m
        WHERE p.parts IS NOT NULL AND p.parts[1]::integer <= 23 AND p.parts[2]::integer <= 59
      ) t ON true
      WHERE i.event_id = e.id
        AND i.tenant_id = e.tenant_id
        AND NOT (('entertainment::' || i.id::text) = ANY (COALESCE(e.suppressed_timeline_sources, '{}'::text[])))
    ) act
  ), '[]'::jsonb) AS programme
FROM core_events e
JOIN otoapp_v.events ev ON ev.id = e.id AND ev.tenant_id = e.tenant_id AND ev.type = 'party'
-- SCRUM-906: a party with a kitchen or bar plan and no package has a row too (the WHERE below).
LEFT JOIN beo_package_snapshots s ON s.event_id = e.id
LEFT JOIN beo_kitchen_plans kp ON kp.event_id = e.id
-- SCRUM-829: the kitchen plan's two lists and its "Different for adults" switch, read once.
CROSS JOIN LATERAL (
  SELECT
    COALESCE(
      jsonb_typeof(kp.menus) = 'object'
        AND jsonb_typeof(kp.menus -> 'adultsDiffer') = 'boolean'
        AND (kp.menus -> 'adultsDiffer')::text = 'true',
      false
    ) AS differ,
    CASE WHEN jsonb_typeof(kp.menus -> 'kids') = 'array' THEN kp.menus -> 'kids' ELSE '[]'::jsonb END AS kids,
    CASE WHEN jsonb_typeof(kp.menus -> 'adults') = 'array' THEN kp.menus -> 'adults' ELSE '[]'::jsonb END AS adults
) ad
-- SCRUM-906: the list the BEO's set-menu block reads the set menu's lines from: the kids' when it holds one.
CROSS JOIN LATERAL (
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM jsonb_array_elements(ad.kids) AS k(item)
      WHERE jsonb_typeof(k.item) = 'object' AND k.item ->> 'source' = 'set_menu'
    ) THEN 'kids'
    ELSE 'adults'
  END AS bucket
) sm
-- SCRUM-1097 (M7, D6): the kitchen plan's two lists as the BEO reads them for the adults' food
-- (the record's kitchenListsOf): the plan's own, else the older copy it still holds them in.
CROSS JOIN LATERAL (
  SELECT
    CASE
      WHEN jsonb_typeof(kp.menus -> 'kids') = 'array' THEN kp.menus -> 'kids'
      WHEN jsonb_typeof(kp.simplified_menus -> 'kids') = 'array' THEN kp.simplified_menus -> 'kids'
      ELSE '[]'::jsonb
    END AS kids,
    CASE
      WHEN jsonb_typeof(kp.menus -> 'adults') = 'array' THEN kp.menus -> 'adults'
      WHEN jsonb_typeof(kp.simplified_menus -> 'adults') = 'array' THEN kp.simplified_menus -> 'adults'
      ELSE '[]'::jsonb
    END AS adults
) alists
-- What the plan stores of the adults' food: its mode (one of the four, else none), its switch (a
-- boolean, else none), and whether its adults' list is their own as adultsDifferOf reads it (the
-- switch saved on, or adults' lines that are not line for line the kids': each line's dish name
-- folded as a cook reads it, its count, its till code and its note).
CROSS JOIN LATERAL (
  SELECT
    CASE
      WHEN jsonb_typeof(kp.menus) = 'object' AND (kp.menus ->> 'adultsMode') IN ('own', 'same', 'none', 'unset')
        THEN kp.menus ->> 'adultsMode'
    END AS stored,
    CASE
      WHEN jsonb_typeof(kp.menus) = 'object' AND jsonb_typeof(kp.menus -> 'adultsDiffer') = 'boolean'
        THEN (kp.menus -> 'adultsDiffer') = 'true'::jsonb
    END AS switch,
    COALESCE(jsonb_typeof(kp.menus) = 'object' AND (kp.menus -> 'adultsDiffer') = 'true'::jsonb, false)
    OR (
      EXISTS (SELECT 1 FROM jsonb_array_elements(alists.adults) AS a(item) WHERE jsonb_typeof(a.item) = 'object')
      AND NOT (
        (SELECT count(*) FROM jsonb_array_elements(alists.kids) AS k(item) WHERE jsonb_typeof(k.item) = 'object')
          = (SELECT count(*) FROM jsonb_array_elements(alists.adults) AS a(item) WHERE jsonb_typeof(a.item) = 'object')
        AND NOT EXISTS (
          SELECT 1
          FROM (
            SELECT k.item, row_number() OVER (ORDER BY k.ord) AS n
            FROM jsonb_array_elements(alists.kids) WITH ORDINALITY AS k(item, ord)
            WHERE jsonb_typeof(k.item) = 'object'
          ) kk
          JOIN (
            SELECT a.item, row_number() OVER (ORDER BY a.ord) AS n
            FROM jsonb_array_elements(alists.adults) WITH ORDINALITY AS a(item, ord)
            WHERE jsonb_typeof(a.item) = 'object'
          ) aa ON aa.n = kk.n
          WHERE CASE WHEN jsonb_typeof(kk.item -> 'itemName') = 'string' THEN lower(btrim(regexp_replace(normalize(kk.item ->> 'itemName', NFC), '\s+', ' ', 'g'))) ELSE '' END
              <> CASE WHEN jsonb_typeof(aa.item -> 'itemName') = 'string' THEN lower(btrim(regexp_replace(normalize(aa.item ->> 'itemName', NFC), '\s+', ' ', 'g'))) ELSE '' END
            OR CASE WHEN kk.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (kk.item ->> 'quantity')::integer ELSE 1 END
              <> CASE WHEN aa.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' THEN (aa.item ->> 'quantity')::integer ELSE 1 END
            OR CASE WHEN jsonb_typeof(kk.item -> 'productCode') = 'string' THEN regexp_replace(kk.item ->> 'productCode', '^\s+|\s+$', '', 'g') ELSE '' END
              <> CASE WHEN jsonb_typeof(aa.item -> 'productCode') = 'string' THEN regexp_replace(aa.item ->> 'productCode', '^\s+|\s+$', '', 'g') ELSE '' END
            OR CASE WHEN jsonb_typeof(kk.item -> 'notes') = 'string' THEN regexp_replace(kk.item ->> 'notes', '^\s+|\s+$', '', 'g') ELSE '' END
              <> CASE WHEN jsonb_typeof(aa.item -> 'notes') = 'string' THEN regexp_replace(aa.item ->> 'notes', '^\s+|\s+$', '', 'g') ELSE '' END
        )
      )
    ) AS own_list
) ahold
-- The adults' food (adultsModeOf): a stored mode, unless a writer of before flipped the switch alone
-- (on is Own; off over a stored Own is Same as kids); with no mode, their own list is Own, a party
-- whose steps are not finished (made since the release) is not chosen yet, and every other is Same.
CROSS JOIN LATERAL (
  SELECT CASE
    WHEN ahold.stored IS NOT NULL AND ahold.switch IS NULL THEN ahold.stored
    WHEN ahold.stored IS NOT NULL AND ahold.switch THEN 'own'
    WHEN ahold.stored = 'own' THEN 'same'
    WHEN ahold.stored IS NOT NULL THEN ahold.stored
    WHEN ahold.own_list THEN 'own'
    WHEN e.beo_steps_done_at IS NULL THEN 'unset'
    ELSE 'same'
  END AS raw_mode
) aread
-- Not chosen only where the party has food: with "Kitchen required" off the record asks nothing of the
-- adults' food, so the POS and the kitchen slip are not told it is not chosen (read as Same, as today).
CROSS JOIN LATERAL (
  SELECT CASE WHEN aread.raw_mode = 'unset' AND kp.food_required IS FALSE THEN 'same' ELSE aread.raw_mode END AS mode
) amode
LEFT JOIN beo_set_menu_templates m
  ON kp.set_menu_enabled AND m.id = kp.set_menu_template_id AND m.tenant_id = e.tenant_id
LEFT JOIN beo_set_menu_selections sel
  ON sel.event_id = e.id AND sel.template_id = m.id AND sel.is_submitted
LEFT JOIN beo_bar_plans bp ON bp.event_id = e.id
LEFT JOIN beo_event_billing bl ON bl.event_id = e.id
WHERE s.id IS NOT NULL OR kp.id IS NOT NULL OR bp.id IS NOT NULL;
