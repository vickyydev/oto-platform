-- SCRUM-1109 (a clearer band) - 0143: NO NAME AND NO NANNY'S NAME ON A BAND.
--
-- The owner, 1 December 2026, after seeing the new band's previews: "remove
-- the name and nanny name an tel number." From this release the platform
-- sends no name, no nanny's name and no phone number on any band it
-- composes, and the band renderer draws none of them whatever a document or
-- a template says.
--
-- A counter box that has not had its update yet still draws a name and a
-- nanny's name from a band document when its template has "Holder name" or
-- "Assigned nanny name" on, and it composes its own documents while its
-- internet is down. This takes both keys off every live kids and adult band
-- template, which every release reads as off, so those boxes stop too. The
-- version is bumped as an edit bumps it and the config bundle's hash moves,
-- so every box pulls the template at its next heartbeat. (The adult's phone
-- number is not a template toggle on an older box: on a band such a box
-- composes offline it goes only with the box update.)
--
-- Both keys stay known to the template schema (a box parses templates
-- strictly); neither is offered on a band in the Console any more. Kitchen
-- and bar tickets keep their "Holder name". Archived rows are not touched.
-- Run again, it changes nothing.
--
-- Replaces, before it ever left the branch, a 0143 that turned the adult
-- band's name on: the owner's word of the same evening reversed it.
UPDATE "pos"."print_template"
SET "fields" = "fields" - 'holderName' - 'assignedNannyName',
    "version" = "version" + 1,
    "updated_at" = now()
WHERE "type" IN ('kids_wristband', 'adult_wristband')
  AND "archived_at" IS NULL
  AND ("fields" ? 'holderName' OR "fields" ? 'assignedNannyName');
