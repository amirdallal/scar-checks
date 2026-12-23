-- Invented sample: the same mistake written as a table constraint.
create table shops (
  id uuid primary key,
  name text not null
);

create table order_items (
  id uuid not null,
  tenant_id uuid not null references shops (id),
  order_id uuid not null,
  quantity integer not null,
  -- PLANTED: next line
  primary key (id)
);

grant select, insert, update, delete on shops, order_items to app_user;
