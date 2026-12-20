create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  stripe_customer text unique
);
alter table public.profiles enable row level security;
create policy "Read own profile" on public.profiles for select to authenticated using ((select auth.uid()) = id);

create table public.plans (
  id text primary key,
  monthly_summaries integer not null
);
alter table public.plans enable row level security;
create policy "Plans are public" on public.plans for select using (true);

create table public.summaries (
  id bigint generated always as identity primary key,
  owner uuid not null references auth.users on delete cascade default auth.uid(),
  body text not null,
  created_at timestamptz not null default now()
);
alter table public.summaries enable row level security;
create policy "Read own summaries" on public.summaries for select to authenticated using ((select auth.uid()) = owner);
create policy "Delete own summaries" on public.summaries for delete to authenticated using ((select auth.uid()) = owner);

create table public.usage (
  owner uuid not null references auth.users on delete cascade,
  month date not null,
  used integer not null default 0,
  primary key (owner, month)
);
alter table public.usage enable row level security;

create table public.invites (
  id bigint generated always as identity primary key,
  team_owner uuid not null references auth.users on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  unique (team_owner, email)
);
alter table public.invites enable row level security;
create policy "Read own invites" on public.invites for select to authenticated using ((select auth.uid()) = team_owner);

-- Work done after the response: sent by the cron drain, retried up to five times.
create table public.jobs (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb not null,
  dedupe text unique,
  attempts integer not null default 0,
  status text not null default 'pending' check (status in ('pending', 'done', 'dead')),
  run_after timestamptz not null default now()
);
alter table public.jobs enable row level security;

-- One quota unit, atomically: the row is created or incremented only while under the plan's limit.
create function public.consume_quota(p_owner uuid) returns boolean
language sql security definer set search_path = '' as $$
  insert into public.usage (owner, month, used)
  select p_owner, date_trunc('month', now())::date, 1
  where exists (select 1 from public.profiles p join public.plans l on l.id = p.plan where p.id = p_owner and l.monthly_summaries > 0)
  on conflict (owner, month) do update set used = public.usage.used + 1
    where public.usage.used < (select l.monthly_summaries from public.profiles p join public.plans l on l.id = p.plan where p.id = p_owner)
  returning true;
$$;

-- A Stripe event becomes at most one job: the event id is the dedupe key.
create function public.enqueue(p_kind text, p_payload jsonb, p_dedupe text) returns void
language sql security definer set search_path = '' as $$
  insert into public.jobs (kind, payload, dedupe) values (p_kind, p_payload, p_dedupe) on conflict (dedupe) do nothing;
$$;

create function public.create_invite(p_owner uuid, p_email text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  insert into public.invites (team_owner, email) values (p_owner, p_email) on conflict (team_owner, email) do nothing returning id into v_id;
  if v_id is not null then
    insert into public.jobs (kind, payload, dedupe) values ('invite_email', jsonb_build_object('invite', v_id, 'to', p_email), 'invite-' || v_id);
  end if;
  return v_id;
end $$;

-- Marks a job done, or counts the failure and gives up after five attempts with a growing delay.
create function public.finish_job(p_id bigint, p_ok boolean) returns void
language sql security definer set search_path = '' as $$
  update public.jobs set
    status = case when p_ok then 'done' when attempts + 1 >= 5 then 'dead' else 'pending' end,
    attempts = attempts + case when p_ok then 0 else 1 end,
    run_after = now() + make_interval(secs => power(2, attempts + 1) * (30 + floor(random() * 30)))
  where id = p_id;
$$;

-- Sets the plan for the profile a Stripe customer belongs to; the first grant links the customer to the profile.
create function public.set_plan(p_customer text, p_owner uuid, p_plan text) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set plan = p_plan, stripe_customer = coalesce(stripe_customer, p_customer)
  where (p_owner is not null and id = p_owner) or stripe_customer = p_customer;
$$;

revoke execute on function public.consume_quota, public.enqueue, public.create_invite, public.finish_job, public.set_plan from public, anon, authenticated;
