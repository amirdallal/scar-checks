-- Invented sample: nothing here should be reported.

-- Near miss: a shared pool of pickup lockers. tenant_id records who holds one now and is empty
-- while it is free, so it cannot be part of a primary key.
create table lockers (
  bank_no integer not null,
  locker_no integer not null,
  tenant_id uuid,
  primary key (bank_no, locker_no)
);

-- Near miss: the column arrives later, and may be empty.
create table delivery_slots (
  id uuid primary key
);
alter table delivery_slots add column tenant_id uuid;
