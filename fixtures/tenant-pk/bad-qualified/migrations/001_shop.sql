-- Invented sample: upper case, a schema-qualified name and a named constraint.
CREATE TABLE public.shops (
  id uuid PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.orders (
  id uuid NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.shops (id),
  total_cents integer NOT NULL,
  -- PLANTED: next line
  CONSTRAINT orders_pkey PRIMARY KEY (id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.shops, public.orders TO app_user;
