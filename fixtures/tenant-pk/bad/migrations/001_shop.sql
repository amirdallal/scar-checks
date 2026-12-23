-- Invented sample: a small shop. One mistake is planted in this folder.
create table shops (
  id uuid primary key,
  name text not null
);

-- orders has a tenant_id column, but the primary key leaves it out.
create table orders (
  -- PLANTED: next line
  id uuid primary key,
  tenant_id uuid not null references shops (id),
  total_cents integer not null
);

grant select, insert, update, delete on shops, orders to app_user;
