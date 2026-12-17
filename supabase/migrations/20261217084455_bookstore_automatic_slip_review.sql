
alter table public.kf_book_sales_settings
  add column auto_slip_enabled boolean not null default false;
alter table public.kf_book_sales_orders
  add column approval_basis text check (approval_basis is null or approval_basis in ('bank_verified','slip_visual')),
  add column auto_slip_result text check (auto_slip_result is null or auto_slip_result in ('approved','unreadable','amount','recipient','duplicate','reference','ambiguous','mail','file')),
  add column auto_slip_reviewed_at timestamptz,
  add column auto_slip_claim_hash text,
  add column auto_slip_claim_until timestamptz;

create index kf_book_sales_auto_queue on public.kf_book_sales_orders(submitted_at,id)
where state='pending' and auto_slip_result is null;

create function public.kf_book_auto_claim()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare row_id uuid; row_price integer; token text;
begin
  if not exists(
    select 1 from public.kf_book_sales_settings
    where singleton and enabled and auto_slip_enabled and test_accepted_at is not null
  ) then return null; end if;
  select o.id,o.price_satang into row_id,row_price
    from public.kf_book_sales_orders o
    where o.state='pending' and o.auto_slip_result is null
      and o.slip_path is not null and o.slip_hash is not null
      and o.submitted_at>=now()-interval '48 hours'
      and (o.auto_slip_claim_until is null or o.auto_slip_claim_until<now())
    order by o.submitted_at,o.id limit 1 for update skip locked;
  if not found then return null; end if;
  token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  update public.kf_book_sales_orders
    set auto_slip_claim_hash=encode(sha256(convert_to(token,'UTF8')),'hex'),
        auto_slip_claim_until=now()+interval '10 minutes'
    where id=row_id;
  return jsonb_build_object('id',row_id,'price',row_price,'proof',token);
end $$;
revoke all on function public.kf_book_auto_claim() from public,anon,authenticated;
grant execute on function public.kf_book_auto_claim() to service_role;

create function public.kf_book_auto_resolve(
  p_id uuid,p_hash text,p_amount integer,p_recipient text,p_ref text,p_hold text
) returns text language plpgsql security invoker set search_path='' as $$
declare rec public.kf_book_sales_orders%rowtype;
        final_reason text;
begin
  if not exists(
    select 1 from public.kf_book_sales_settings
    where singleton and enabled and auto_slip_enabled and test_accepted_at is not null for share
  ) then return 'paused'; end if;
  select * into rec from public.kf_book_sales_orders
    where id=p_id and state='pending' and auto_slip_result is null
      and auto_slip_claim_hash=p_hash and auto_slip_claim_until>=now() for update;
  if not found then return 'stale'; end if;
  if p_hold is not null then
    if p_hold not in ('unreadable','amount','recipient','duplicate','reference','ambiguous','mail','file') then return 'invalid'; end if;
    final_reason:=p_hold;
  elsif p_amount is distinct from rec.price_satang then final_reason:='amount';
  elsif p_recipient is distinct from 'ชัชวาล มังคละ' then final_reason:='recipient';
  elsif p_ref is null or p_ref !~ '^[A-Z0-9]{5,64}$' then final_reason:='reference';
  else
    begin
      update public.kf_book_sales_orders set state='approved',approval_basis='slip_visual',bank_reference=p_ref,
          approved_at=now(),auto_slip_result='approved',auto_slip_reviewed_at=now(),
          auto_slip_claim_hash=null,auto_slip_claim_until=null
        where id=p_id;
      return 'approved';
    exception when unique_violation then final_reason:='duplicate';
    end;
  end if;
  update public.kf_book_sales_orders set auto_slip_result=final_reason,auto_slip_reviewed_at=now(),
         auto_slip_claim_hash=null,auto_slip_claim_until=null
    where id=p_id;
  return 'hold:'||final_reason;
end $$;
revoke all on function public.kf_book_auto_resolve(uuid,text,integer,text,text,text) from public,anon,authenticated;
grant execute on function public.kf_book_auto_resolve(uuid,text,integer,text,text,text) to service_role;
