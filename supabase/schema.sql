create table news(id bigint generated always as identity primary key, title text not null, category text not null,
  points text[] not null, tags text[] not null default '{}', summary text not null,
  source_url text unique not null, created_at timestamptz default now());
create table likes(news_id bigint references news on delete cascade, user_id uuid default auth.uid(), primary key(news_id,user_id));
create table comments(id bigint generated always as identity primary key, news_id bigint not null references news on delete cascade,
  user_id uuid not null default auth.uid(), name text, body text not null check(char_length(body) between 1 and 500));
create table comment_likes(comment_id bigint references comments on delete cascade, user_id uuid default auth.uid(), primary key(comment_id,user_id));

create function set_name() returns trigger language plpgsql as $$ begin
  new.user_id := auth.uid();
  new.name := coalesce(auth.jwt()->'user_metadata'->>'full_name', split_part(auth.jwt()->>'email','@',1));
  return new; end $$;
create trigger comment_name before insert on comments for each row execute function set_name();

alter table news enable row level security;
create policy read on news for select using (true);
do $$ declare t text; begin foreach t in array array['likes','comments','comment_likes'] loop
  execute format('alter table %I enable row level security', t);
  execute format('create policy read on %I for select using (true)', t);
  execute format('create policy add on %I for insert to authenticated with check (user_id = auth.uid())', t);
  execute format('create policy del on %I for delete to authenticated using (user_id = auth.uid())', t);
end loop; end $$;
grant select on news, likes, comments, comment_likes to anon, authenticated;
grant insert, delete on likes, comments, comment_likes to authenticated;
grant select, insert on news to service_role;
alter publication supabase_realtime add table news;
