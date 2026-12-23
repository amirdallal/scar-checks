-- Invented sample: the key is added after the table.
create table shops (
  id uuid primary key,
  name text not null
);

create table customers (
  id uuid not null,
  tenant_id uuid not null references shops (id),
  email text not null
);

-- PLANTED: next line
alter table customers add primary key (id);

grant select, insert, update, delete on shops, customers to app_user;
