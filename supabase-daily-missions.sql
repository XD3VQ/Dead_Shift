-- Run after supabase-account-setup.sql. Existing inventory and progression are retained.
begin;

insert into public.cosmetic_catalog (id, price, purchasable) values
  ('arctic', 600, true), ('hazmat', 900, true), ('crimson', 750, true),
  ('desert', 850, true), ('nightwatch', 1200, true), ('solar-flare', 1600, true),
  ('spectral', 2200, true)
on conflict (id) do update set price = excluded.price, purchasable = excluded.purchasable;

create table if not exists public.player_daily_missions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mission_day date not null,
  baseline jsonb not null,
  claimed text[] not null default '{}',
  total_claimed bigint not null default 0
);
alter table public.player_daily_missions enable row level security;
revoke all on public.player_daily_missions from public, anon, authenticated;

create or replace function public.get_daily_missions(
  p_claim text default null,
  p_expected_revision bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_day date := (now() at time zone 'UTC')::date;
  v_today integer;
  v_progress jsonb;
  v_revision bigint;
  v_sequence bigint;
  v_daily public.player_daily_missions%rowtype;
  v_missions jsonb;
  v_reward integer;
begin
  if v_user is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;

  select progress, revision, reward_sequence into v_progress, v_revision, v_sequence
    from public.player_progress where user_id = v_user for update;
  if not found then
    return jsonb_build_object('error', 'progress_not_initialized');
  end if;
  v_today := v_day - date '2026-01-01';

  insert into public.player_daily_missions as daily (user_id, mission_day, baseline)
    values (v_user, v_day, v_progress -> 'stats')
    on conflict (user_id) do update set
      mission_day = excluded.mission_day, baseline = excluded.baseline, claimed = '{}'
      where daily.mission_day <> excluded.mission_day;
  select * into v_daily from public.player_daily_missions where user_id = v_user;

  select jsonb_agg(
    jsonb_build_object('id', m.stat, 'label', m.label, 'target', m.target, 'xp', m.xp,
      'progress', least(m.target, greatest(0,
        coalesce((v_progress -> 'stats' ->> m.stat)::bigint, 0)
        - coalesce((v_daily.baseline ->> m.stat)::bigint, 0))),
      'claimed', m.stat = any(v_daily.claimed)) order by m.idx
  ) into v_missions
  from (
    select * from (values
      (0, 'kills', 'Eliminate 40 infected', 40, 180),
      (1, 'survivalSeconds', 'Survive 4 minutes across runs', 240, 200),
      (2, 'waves', 'Reach 6 wave milestones', 6, 220),
      (3, 'wardenKills', 'Defeat the Warden', 1, 300),
      (4, 'runs', 'Finish 3 runs', 3, 180),
      (5, 'raiderKills', 'Eliminate 3 raiders', 3, 220),
      (6, 'rescues', 'Recruit 2 survivors', 2, 220)
    ) as pool(idx, stat, label, target, xp)
    where ((idx - v_today) % 7 + 7) % 7 in (0, 2, 4)
  ) m;

  if p_claim is not null then
    if p_expected_revision is distinct from v_revision then
      return jsonb_build_object('error', '40001');
    end if;
    select (item ->> 'xp')::integer into v_reward
      from jsonb_array_elements(v_missions) item
      where item ->> 'id' = p_claim and item ->> 'claimed' = 'false'
        and (item ->> 'progress')::integer >= (item ->> 'target')::integer;
    if not found then
      return jsonb_build_object('error', 'mission_unavailable');
    end if;

    update public.player_daily_missions
      set claimed = array_append(claimed, p_claim), total_claimed = total_claimed + 1
      where user_id = v_user returning * into v_daily;
    update public.player_progress
      set progress = jsonb_set(progress, '{xp}', to_jsonb(least(1000000000, (progress ->> 'xp')::bigint + v_reward))),
        revision = revision + 1, updated_at = now()
      where user_id = v_user returning progress, revision into v_progress, v_revision;
    select jsonb_agg(case when item ->> 'id' = p_claim then item || '{"claimed":true}'::jsonb else item end order by ord)
      into v_missions from jsonb_array_elements(v_missions) with ordinality as q(item, ord);
  end if;

  return jsonb_build_object('day', v_day, 'missions', v_missions, 'total_claimed', v_daily.total_claimed)
    || case when p_claim is null then '{}'::jsonb
       else jsonb_build_object('progress', v_progress, 'revision', v_revision,
         'reward_sequence', v_sequence, 'awarded_xp', v_reward) end;
end;
$$;

revoke all on function public.get_daily_missions(text,bigint) from public, anon, authenticated;
grant execute on function public.get_daily_missions(text,bigint) to authenticated;
commit;
