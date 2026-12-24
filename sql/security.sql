-- ============================================================
-- كيدز ستور — تقوية الأمان
-- ============================================================

-- 1) منع أي وصول مباشر للجداول الحساسة من anon
revoke all on public.orders from anon;
revoke all on public.admin_secret from anon;
revoke all on public.orders from authenticated;
revoke all on public.admin_secret from authenticated;

-- 2) إبطاء محاولات كود الإدارة الغلط (ضد التخمين)
create or replace function public._pass_ok(p_pass text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare ok boolean;
begin
  select exists (select 1 from public.admin_secret where pass = p_pass) into ok;
  if not ok then perform pg_sleep(0.6); end if;
  return ok;
end;
$$;

-- 3) كود إدارة جديد عشوائي (هيتعرض مرة واحدة هنا وبس)
update public.admin_secret set pass = encode(gen_random_bytes(10), 'hex') where id = 1;

-- 4) حد أقصى للطلبات: ٣ في الساعة لنفس الرقم، و٨٠ في الساعة للمحل كله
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

  if (select count(*) from public.orders where phone = v_phone and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'too_many_orders';
  end if;
  if (select count(*) from public.orders where created_at > now() - interval '1 hour') >= 80 then
    raise exception 'shop_busy';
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

-- 5) طلباتي: حد أقصى للصفوف
create or replace function public.my_orders(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone,''), '\s|-', '', 'g');
begin
  if v_phone !~ '^01[0-9]{9}$' then return '[]'::jsonb; end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc), '[]'::jsonb)
    from (
      select code, status, total, lines, created_at
      from public.orders where phone = v_phone
      order by created_at desc limit 20
    ) o
  );
end;
$$;

grant execute on function public.create_order(text,text,text,text,jsonb) to anon;
grant execute on function public.my_orders(text) to anon;

-- 6) الكود الجديد (يظهر مرة واحدة)
select pass as new_admin_code from public.admin_secret where id = 1;
