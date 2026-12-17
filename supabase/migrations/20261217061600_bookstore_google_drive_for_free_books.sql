alter table public.kf_bookstore_books
  add column drive_url text,
  alter column pdf_path drop not null,
  add constraint kf_bookstore_drive_free_only check (
    (pdf_path is not null or drive_url is not null)
    and (drive_url is null or (
      price_satang = 0 and
      drive_url ~ '^https://drive[.]google[.]com/file/d/[A-Za-z0-9_-]{10,150}/view([?]resourcekey=[A-Za-z0-9_-]{1,180})?$'
    ))
  );

create function kf_bookstore_internal.free_drive(target_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select b.drive_url
  from public.kf_bookstore_books b
  where b.id = target_id and b.is_published is true and b.price_satang = 0
$$;
revoke all on function kf_bookstore_internal.free_drive(uuid) from public;
grant execute on function kf_bookstore_internal.free_drive(uuid) to anon, authenticated;

create function public.kf_bookstore_free_drive(target_id uuid)
returns text
language sql stable security invoker set search_path = ''
as $$ select kf_bookstore_internal.free_drive(target_id) $$;
revoke all on function public.kf_bookstore_free_drive(uuid) from public;
grant execute on function public.kf_bookstore_free_drive(uuid) to anon, authenticated;
