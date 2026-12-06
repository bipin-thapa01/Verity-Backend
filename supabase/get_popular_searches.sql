begin;

lock table public.search_history in share row exclusive mode;

alter table public.search_history
  drop constraint if exists search_history_email_key;

create table if not exists public.search_term_counts (
  key text primary key,
  search_count bigint not null check (search_count > 0)
);

alter table public.search_term_counts enable row level security;
revoke all on table public.search_term_counts from public, anon, authenticated;

truncate table public.search_term_counts;

insert into public.search_term_counts (key, search_count)
select lower(btrim(sh.key)), count(*)
from public.search_history as sh
where nullif(btrim(sh.key), '') is not null
group by lower(btrim(sh.key));

create index if not exists search_term_counts_popular_idx
  on public.search_term_counts (search_count desc, key asc);

create or replace function public.increment_search_term_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_key text;
begin
  normalized_key := lower(btrim(new.key));

  if nullif(normalized_key, '') is not null then
    insert into public.search_term_counts as counts (key, search_count)
    values (normalized_key, 1)
    on conflict (key) do update
      set search_count = counts.search_count + 1;
  end if;

  return new;
end;
$$;

revoke all on function public.increment_search_term_count() from public, anon, authenticated;

drop trigger if exists search_history_increment_term_count on public.search_history;
create trigger search_history_increment_term_count
after insert on public.search_history
for each row execute function public.increment_search_term_count();

create or replace function public.get_popular_searches()
returns table (key text, search_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select counts.key, counts.search_count
  from public.search_term_counts as counts
  order by counts.search_count desc, counts.key asc
  limit 6;
$$;

revoke all on function public.get_popular_searches() from public;
grant execute on function public.get_popular_searches() to anon, authenticated;

notify pgrst, 'reload schema';
commit;
