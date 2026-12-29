-- Add the new visual-only skins to the existing account shop.
begin;

insert into public.cosmetic_catalog (id, price, purchasable) values
  ('foundry', 1450, true),
  ('marsh-scout', 1050, true)
on conflict (id) do update
set price = excluded.price, purchasable = excluded.purchasable;

commit;
