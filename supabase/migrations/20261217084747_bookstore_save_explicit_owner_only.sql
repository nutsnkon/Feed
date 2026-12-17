
create function kf_bookstore_internal.save_book_as_owner(
  p_id uuid,p_previous timestamptz,p_title text,p_description text,p_price integer,p_pdf text,p_drive text
) returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.kf_bookstore_admins a where a.user_id=auth.uid()) then
    raise exception using errcode='42501',message='Bookstore owner only';
  end if;
  if p_pdf is not null and not exists(
    select 1 from storage.objects o where o.bucket_id='kf-bookstore-private-pdfs' and o.name=p_pdf
  ) then
    raise exception using errcode='23514',message='Book PDF not found';
  end if;
  if p_previous is null then
    insert into public.kf_bookstore_books(id,title,description,price_satang,pdf_path,drive_url)
    values(p_id,p_title,p_description,p_price,p_pdf,p_drive)
    returning id into saved;
  else
    update public.kf_bookstore_books
      set title=p_title,description=p_description,price_satang=p_price,pdf_path=p_pdf,drive_url=p_drive
      where id=p_id and updated_at=p_previous returning id into saved;
  end if;
  return saved;
end;
$$;
revoke all on function kf_bookstore_internal.save_book_as_owner(uuid,timestamptz,text,text,integer,text,text) from public,anon;
grant execute on function kf_bookstore_internal.save_book_as_owner(uuid,timestamptz,text,text,integer,text,text) to authenticated;
create function public.kf_bookstore_save_admin(
  p_id uuid,p_previous timestamptz,p_title text,p_description text,p_price integer,p_pdf text,p_drive text
) returns uuid language sql security invoker set search_path='' as $$
  select kf_bookstore_internal.save_book_as_owner(p_id,p_previous,p_title,p_description,p_price,p_pdf,p_drive);
$$;
revoke all on function public.kf_bookstore_save_admin(uuid,timestamptz,text,text,integer,text,text) from public,anon;
grant execute on function public.kf_bookstore_save_admin(uuid,timestamptz,text,text,integer,text,text) to authenticated;
