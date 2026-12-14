-- Barcode food: an entry can come from a scanned packet, looked up on Open Food Facts.
-- It keeps what it was (name, how much) and where the numbers came from (source + barcode), so
-- every scanned row has a source. Typed entries leave these empty, as before.

alter table nutrition_entry
  add column food_name   text check (food_name is null or length(food_name) between 1 and 120),
  add column amount      int  check (amount is null or amount between 1 and 2000),
  add column amount_unit text check (amount_unit is null or amount_unit in ('g', 'ml')),
  add column source      text check (source is null or source = 'off'),
  add column source_ref  text check (source_ref is null or source_ref ~ '^[0-9]{8,14}$');

alter table nutrition_entry add constraint nutrition_entry_source_whole check (
  (source is null and source_ref is null and food_name is null and amount is null and amount_unit is null)
  or (source is not null and source_ref is not null and food_name is not null and amount is not null and amount_unit is not null and kind = 'macros')
);
