create table public.kf_book_sales_settings (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  test_requested_at timestamptz,
  test_accepted_at timestamptz
);
insert into public.kf_book_sales_settings default values;
alter table public.kf_book_sales_settings enable row level security;
revoke all on public.kf_book_sales_settings from public, anon, authenticated;
grant select,update on public.kf_book_sales_settings to service_role;

create table public.kf_book_sales_orders (
 id uuid primary key,
 book_id uuid not null,
 title text not null,
 price_satang integer not null check(price_satang between 1 and 99999999),
 pdf_path text not null,
 pdf_size bigint not null,
 email text not null,
 customer_token_hash text not null,
 ip_hash text not null,
 state text not null default 'awaiting_slip' check(state in ('awaiting_slip','pending','approved','sending','sent','rejected')),
 slip_path text,
 slip_hash text unique,
 bank_reference text unique,
 created_at timestamptz not null default now(),
 submitted_at timestamptz,
 approved_at timestamptz,
 reviewer uuid,
 gmail_message_id text,
 sent_at timestamptz
);
create index kf_book_sales_recent on public.kf_book_sales_orders(created_at desc);
create index kf_book_sales_queue on public.kf_book_sales_orders(state,submitted_at desc);
alter table public.kf_book_sales_orders enable row level security;
revoke all on public.kf_book_sales_orders from public, anon, authenticated;
grant select,insert,update,delete on public.kf_book_sales_orders to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('kf-bookstore-private-slips','kf-bookstore-private-slips',false,3145728,array['image/jpeg','image/png']);

create function public.kf_book_sale_checkout(p_id uuid,p_book uuid,p_email text,p_token_hash text,p_ip_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare b record; current_order public.kf_book_sales_orders%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(717367442);
  select * into current_order from public.kf_book_sales_orders o where o.id=p_id;
  if found then
    if current_order.customer_token_hash<>p_token_hash or current_order.book_id<>p_book or current_order.email<>p_email then
      return jsonb_build_object('error','conflict');
    end if;
    if current_order.state<>'awaiting_slip' then return jsonb_build_object('error','already_submitted'); end if;
    if current_order.created_at < now()-interval '30 minutes' then return jsonb_build_object('error','expired'); end if;
    return jsonb_build_object('id',p_id,'price',current_order.price_satang,'title',current_order.title,'created',current_order.created_at);
  end if;
  if not exists (select 1 from public.kf_book_sales_settings where singleton and enabled) then
    return jsonb_build_object('error','closed');
  end if;
  if (select count(*) from public.kf_book_sales_orders where created_at>now()-interval '1 day')>=300
     or (select count(*) from public.kf_book_sales_orders where created_at>now()-interval '20 minutes' and (ip_hash=p_ip_hash or email=p_email))>=8 then
    return jsonb_build_object('error','rate');
  end if;
  select bk.title,bk.price_satang,bk.pdf_path,(o.metadata->>'size')::bigint as pdf_size into b
    from public.kf_bookstore_books bk join storage.objects o on o.bucket_id='kf-bookstore-private-pdfs' and o.name=bk.pdf_path
    where bk.id=p_book and bk.is_published and bk.price_satang>0 and bk.drive_url is null and (o.metadata->>'size')::bigint>=5;
  if not found then return jsonb_build_object('error','unavailable'); end if;
  insert into public.kf_book_sales_orders(id,book_id,title,price_satang,pdf_path,pdf_size,email,customer_token_hash,ip_hash)
    values(p_id,p_book,b.title,b.price_satang,b.pdf_path,b.pdf_size,p_email,p_token_hash,p_ip_hash)
    returning * into current_order;
  return jsonb_build_object('id',p_id,'price',b.price_satang,'title',b.title,'created',current_order.created_at);
end;
$$;
revoke all on function public.kf_book_sale_checkout(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.kf_book_sale_checkout(uuid,uuid,text,text,text) to service_role;

create policy kf_book_sales_slips_service_only on storage.objects
as restrictive for all to anon,authenticated
using (bucket_id <> 'kf-bookstore-private-slips')
with check (bucket_id <> 'kf-bookstore-private-slips');
