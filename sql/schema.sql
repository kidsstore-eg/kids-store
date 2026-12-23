-- ============================================================
-- كيدز ستور — ديرمواس : قاعدة البيانات
-- شغّل الملف ده كله مرة واحدة في Supabase SQL Editor
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- الجداول ----------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'kids',
  price numeric not null default 0,
  compare_price numeric,
  description text,
  material text,
  sizes jsonb not null default '[]'::jsonb,
  image text,
  available boolean not null default true,
  sort int not null default 100,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  customer_name text not null,
  phone text not null,
  address text not null,
  note text,
  lines jsonb not null default '[]'::jsonb,
  total numeric not null default 0,
  status text not null default 'new',
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  key text primary key,
  value jsonb not null
);

create table if not exists public.admin_secret (
  id int primary key default 1,
  pass text not null,
  constraint admin_secret_single check (id = 1)
);

create sequence if not exists public.order_code_seq start 1001;

create index if not exists orders_phone_idx on public.orders (phone);
create index if not exists orders_created_idx on public.orders (created_at desc);

-- ---------- الحماية ----------
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.settings enable row level security;
alter table public.admin_secret enable row level security;

drop policy if exists products_read on public.products;
create policy products_read on public.products for select using (true);

drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select using (true);

-- الطلبات وكود الإدارة: مفيش أي وصول مباشر. كل حاجة عن طريق الدوال اللي تحت.

grant usage on schema public to anon;
grant select on public.products to anon;
grant select on public.settings to anon;
grant usage, select on sequence public.order_code_seq to anon;

-- ---------- أدوات داخلية ----------
create or replace function public._pass_ok(p_pass text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (select 1 from public.admin_secret where pass = p_pass);
$$;

-- ---------- المتجر ----------
create or replace function public.create_order(
  p_name text,
  p_phone text,
  p_address text,
  p_note text,
  p_lines jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone,''), '\s|-', '', 'g');
  v_lines jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_item jsonb;
  v_prod public.products;
  v_qty int;
  v_code text;
begin
  if coalesce(trim(p_name),'') = '' then raise exception 'name_required'; end if;
  if v_phone !~ '^01[0-9]{9}$' then raise exception 'bad_phone'; end if;
  if length(coalesce(trim(p_address),'')) < 6 then raise exception 'bad_address'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'empty_cart';
  end if;

  for v_item in select * from jsonb_array_elements(p_lines) loop
    select * into v_prod from public.products
      where id::text = coalesce(v_item->>'id','') and available = true
      limit 1;
    if not found then raise exception 'product_not_found'; end if;

    v_qty := least(greatest(coalesce((v_item->>'qty')::int, 1), 1), 20);
    v_total := v_total + v_prod.price * v_qty;
    v_lines := v_lines || jsonb_build_object(
      'id', v_prod.id,
      'name', v_prod.name,
      'size', coalesce(v_item->>'size',''),
      'qty', v_qty,
      'price', v_prod.price
    );
  end loop;

  v_code := 'KS-' || nextval('public.order_code_seq');

  insert into public.orders (code, customer_name, phone, address, note, lines, total)
  values (v_code, trim(p_name), v_phone, trim(p_address), coalesce(trim(p_note),''), v_lines, v_total);

  return jsonb_build_object('code', v_code, 'total', v_total);
end;
$$;

create or replace function public.my_orders(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone,''), '\s|-', '', 'g');
  v_out jsonb;
begin
  if v_phone !~ '^01[0-9]{9}$' then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc), '[]'::jsonb)
    into v_out
    from (
      select code, status, total, lines, created_at
      from public.orders
      where phone = v_phone
      order by created_at desc
      limit 20
    ) o;
  return v_out;
end;
$$;

-- ---------- لوحة الإدارة ----------
create or replace function public.admin_check(p_pass text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select public._pass_ok(p_pass);
$$;

create or replace function public.admin_orders(p_pass text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public._pass_ok(p_pass) then raise exception 'unauthorized'; end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc), '[]'::jsonb)
    from (
      select id, code, customer_name, phone, address, note, lines, total, status, created_at
      from public.orders order by created_at desc limit 300
    ) o
  );
end;
$$;

create or replace function public.admin_set_status(p_pass text, p_id uuid, p_status text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public._pass_ok(p_pass) then raise exception 'unauthorized'; end if;
  if p_status not in ('new','confirmed','delivered','cancelled') then raise exception 'bad_status'; end if;
  update public.orders set status = p_status where id = p_id;
  return true;
end;
$$;

create or replace function public.admin_products(p_pass text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public._pass_ok(p_pass) then raise exception 'unauthorized'; end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(p) order by p.sort, p.created_at desc), '[]'::jsonb)
    from public.products p
  );
end;
$$;

create or replace function public.admin_save_product(p_pass text, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_row public.products;
begin
  if not public._pass_ok(p_pass) then raise exception 'unauthorized'; end if;

  v_id := nullif(coalesce(p->>'id',''), '')::uuid;

  if v_id is null then
    insert into public.products (name, category, price, compare_price, description, material, sizes, image, available, sort)
    values (
      coalesce(p->>'name',''),
      coalesce(nullif(p->>'category',''), 'kids'),
      coalesce((p->>'price')::numeric, 0),
      nullif(p->>'compare_price','')::numeric,
      coalesce(p->>'description',''),
      coalesce(p->>'material',''),
      coalesce(p->'sizes', '[]'::jsonb),
      coalesce(p->>'image',''),
      coalesce((p->>'available')::boolean, true),
      coalesce((p->>'sort')::int, 100)
    ) returning * into v_row;
  else
    update public.products set
      name = coalesce(p->>'name', name),
      category = coalesce(nullif(p->>'category',''), category),
      price = coalesce((p->>'price')::numeric, price),
      compare_price = nullif(p->>'compare_price','')::numeric,
      description = coalesce(p->>'description', description),
      material = coalesce(p->>'material', material),
      sizes = coalesce(p->'sizes', sizes),
      image = coalesce(p->>'image', image),
      available = coalesce((p->>'available')::boolean, available),
      sort = coalesce((p->>'sort')::int, sort)
    where id = v_id
    returning * into v_row;
  end if;

  return to_jsonb(v_row);
end;
$$;

create or replace function public.admin_delete_product(p_pass text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public._pass_ok(p_pass) then raise exception 'unauthorized'; end if;
  delete from public.products where id = p_id;
  return true;
end;
$$;

create or replace function public.admin_settings(p_pass text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public._pass_ok(p_pass) then raise exception 'unauthorized'; end if;
  return coalesce((select value from public.settings where key = 'store'), '{}'::jsonb);
end;
$$;

create or replace function public.admin_save_settings(p_pass text, p jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_val jsonb;
begin
  if not public._pass_ok(p_pass) then raise exception 'unauthorized'; end if;

  v_val := p - 'admin_pass';

  insert into public.settings (key, value) values ('store', v_val)
  on conflict (key) do update set value = public.settings.value || v_val;

  if coalesce(p->>'admin_pass','') <> '' then
    update public.admin_secret set pass = p->>'admin_pass' where id = 1;
  end if;

  return true;
end;
$$;

-- ---------- الصلاحيات على الدوال ----------
grant execute on function public.create_order(text,text,text,text,jsonb) to anon;
grant execute on function public.my_orders(text) to anon;
grant execute on function public.admin_check(text) to anon;
grant execute on function public.admin_orders(text) to anon;
grant execute on function public.admin_set_status(text,uuid,text) to anon;
grant execute on function public.admin_products(text) to anon;
grant execute on function public.admin_save_product(text,jsonb) to anon;
grant execute on function public.admin_delete_product(text,uuid) to anon;
grant execute on function public.admin_settings(text) to anon;
grant execute on function public.admin_save_settings(text,jsonb) to anon;
