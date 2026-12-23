-- Invented sample: the fixed twin. Nothing here should be reported.

-- Near miss: no tenant column, so a primary key on id alone is correct.
create table shops (
  id uuid primary key,
  name text not null
);

create table orders (
  tenant_id uuid not null references shops (id),
  id uuid not null,
  total_cents integer not null,
  primary key (tenant_id, id)
);

create table order_items (
  id uuid not null,
  tenant_id uuid not null,
  order_id uuid not null,
  quantity integer not null,
  -- Near miss: tenant_id is in the key, only not first.
  primary key (id, tenant_id),
  foreign key (tenant_id, order_id) references orders (tenant_id, id)
);

create table currencies (
  -- Near miss: this table has no tenant_id; the word is only here and inside a longer name.
  code text primary key,
  legacy_tenant_id_note text
);

-- Near miss: a key added afterwards that does include tenant_id.
create table customers (
  id uuid not null,
  tenant_id uuid not null
);
alter table customers add constraint customers_pkey primary key (tenant_id, id);

grant select, insert, update, delete on shops, orders, order_items to app_user;
