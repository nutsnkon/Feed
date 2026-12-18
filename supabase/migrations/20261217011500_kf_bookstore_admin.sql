begin;

create table public.kf_bookstore_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.kf_bookstore_admins enable row level security;
revoke all on public.kf_bookstore_admins from public, anon, authenticated;

create function public.kf_is_bookstore_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.kf_bookstore_admins where user_id = (select auth.uid())
  );
$$;
revoke all on function public.kf_is_bookstore_admin() from public, anon;
grant execute on function public.kf_is_bookstore_admin() to authenticated;

create table public.kf_bookstore_books (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 150),
  description text not null default '' check (char_length(description) <= 2000),
  price_satang integer not null check (price_satang between 0 and 99999999),
  pdf_path text not null unique check (
    split_part(pdf_path, '/', 1) = id::text
    and pdf_path ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]pdf$'
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function public.kf_touch_bookstore_book()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;
create trigger kf_touch_bookstore_book before update on public.kf_bookstore_books
for each row execute function public.kf_touch_bookstore_book();

alter table public.kf_bookstore_books enable row level security;
revoke all on public.kf_bookstore_books from public, anon, authenticated;
grant select on public.kf_bookstore_books to authenticated;
grant insert (id,title,description,price_satang,pdf_path),
      update (title,description,price_satang,pdf_path)
      on public.kf_bookstore_books to authenticated;
create policy "kf_bookstore_admin_read" on public.kf_bookstore_books
for select to authenticated using ((select public.kf_is_bookstore_admin()));
create policy "kf_bookstore_admin_add" on public.kf_bookstore_books
for insert to authenticated with check ((select public.kf_is_bookstore_admin()));
create policy "kf_bookstore_admin_edit" on public.kf_bookstore_books
for update to authenticated using ((select public.kf_is_bookstore_admin()))
with check ((select public.kf_is_bookstore_admin()));

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('kf-bookstore-private-pdfs','kf-bookstore-private-pdfs',false,10485760,array['application/pdf']::text[]);

-- Restrictive policies prevent old, broader policies on storage.objects
-- from admitting a non-admin into this bucket. Other buckets are unaffected.
create policy "kf_bookstore_private_auth_bucket" on storage.objects
as restrictive for all to authenticated
using (bucket_id <> 'kf-bookstore-private-pdfs' or (select public.kf_is_bookstore_admin()))
with check (bucket_id <> 'kf-bookstore-private-pdfs' or (select public.kf_is_bookstore_admin()));
create policy "kf_bookstore_private_anon_bucket" on storage.objects
as restrictive for all to anon
using (bucket_id <> 'kf-bookstore-private-pdfs')
with check (bucket_id <> 'kf-bookstore-private-pdfs');
create policy "kf_bookstore_pdf_admin_read" on storage.objects
for select to authenticated using (
  bucket_id = 'kf-bookstore-private-pdfs' and (select public.kf_is_bookstore_admin())
);
create policy "kf_bookstore_pdf_admin_upload" on storage.objects
for insert to authenticated with check (
  bucket_id = 'kf-bookstore-private-pdfs'
  and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]pdf$'
  and (select public.kf_is_bookstore_admin())
);
-- Existing permissive policies must not allow changes/deletes to these files.
create policy "kf_bookstore_pdf_no_overwrite" on storage.objects
as restrictive for update to authenticated
using (bucket_id <> 'kf-bookstore-private-pdfs')
with check (bucket_id <> 'kf-bookstore-private-pdfs');
create policy "kf_bookstore_pdf_no_delete" on storage.objects
as restrictive for delete to authenticated using (bucket_id <> 'kf-bookstore-private-pdfs');

commit;
