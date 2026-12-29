-- C0-SKU-INTERACTIONS-1 — PROPOSAL ONLY. NEVER RUN. NOT in APPLY-ORDER.md, NOT applied, NOT approved, no rollback is needed
-- because nothing is created. It records what a REAL SKU writer needs so the in-memory writer of this candidate
-- (server/src/sku-writer.ts + sku-store-memory.ts) has a reviewable database counterpart. Running it needs its own named Owner
-- approval (target project, executor, before/after checks), a Codex review of this file, and a fresh catalog read.
--
-- What already exists in 0001/0002/0004/0005 and is RE-USED (not recreated here):
--   * sku_details_sku_uq (lower(btrim(sku)))           -> case-insensitive SKU uniqueness (IA07)
--   * product_series_name_uq (lower(btrim(series)))    -> controlled series mapping / rename conflicts (DE06)
--   * product_features_series_language_uq              -> one copy per series + language (D06)
--   * *_bump_source_revision statement triggers         -> every committed write moves the read revision (read-back, DA15)
--   * km_private.session_alive(), km_app_users / km_user_roles (ACTIVE + not revoked)
-- What this proposal adds:
--   1. km_private.sku_writer()           : pm / admin, ACTIVE, live session — the ONE write guard (8 other roles: read only)
--   2. km_private.sku_write_receipts     : (actor, Idempotency-Key) -> fingerprint + answer; replay / KEY_REUSED (IA10)
--   3. public.km_sku_create / km_sku_patch / km_feature_put / km_series_rename : SECURITY DEFINER, fixed search_path, ONE
--      transaction each; price / currency / identity keys refused; Running create / transition refused (no inventory baseline);
--      expected version required for every change of an existing row (DE05).
-- Deliberately NOT here: price writes (C group), delete, import, Regional / Tax, Supplier, upload, inventory writers, Live.
-- Magnet (IA12): the Dev column stays text (magnet_type); the writer stores 'true' / 'false' / NULL. A boolean column is a later,
--   separate migration that first classifies every existing raw value (unknown raws are kept, never coerced) — not proposed here.
-- Numeric(18,4) (UN / D02): kg / cm values are written as given (at most 4 decimals = 0.1 g); a value needing more precision is
--   refused by the writer before it reaches this function (no silent rounding).
BEGIN;

create function km_private.sku_writer() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if not km_private.session_alive() then raise exception 'SESSION_ENDED' using errcode = '42501'; end if;
  if not exists (select 1 from public.km_app_users u join public.km_user_roles r on r.user_id = u.user_id
                  where u.user_id = v and u.status = 'ACTIVE' and r.revoked_at is null
                    and r.role in ('pm'::public.km_role, 'admin'::public.km_role)) then
    raise exception 'WRITE_NOT_AUTHORIZED' using errcode = '42501';
  end if;
  return v;
end $$;
revoke execute on function km_private.sku_writer() from public, anon, authenticated;

create table km_private.sku_write_receipts (
  actor uuid not null,
  idem_key text not null check (idem_key ~ '^[A-Za-z0-9_-]{16,128}$'),
  fingerprint text not null,
  answer jsonb not null,
  created_at timestamptz not null default now(),
  constraint sku_write_receipts_pk primary key (actor, idem_key)
);
alter table km_private.sku_write_receipts enable row level security;
revoke all on km_private.sku_write_receipts from public, anon, authenticated;

-- receipt check: same key + same fingerprint -> the stored answer; same key + other request -> KEY_REUSED; none -> null
create function km_private.sku_receipt(p_actor uuid, p_key text, p_fp text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r km_private.sku_write_receipts;
begin
  select * into r from km_private.sku_write_receipts where actor = p_actor and idem_key = p_key;
  if not found then return null; end if;
  if r.fingerprint <> p_fp then raise exception 'IDEMPOTENCY_KEY_REUSED' using errcode = 'P0001'; end if;
  return r.answer || jsonb_build_object('replayed', true);
end $$;
revoke execute on function km_private.sku_receipt(uuid, text, text) from public, anon, authenticated;

-- keys a caller may never send (checked before any write; mirrors PRICE_KEYS / IDENTITY_KEYS / SERVER_MANAGED of sku-writer.ts)
create function km_private.sku_refused_keys(p jsonb) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(k order by k), '{}') from jsonb_object_keys(p) k
   where k in ('minimum_price', 'msrp', 'selling_price', 'base_currency', 'sku_id', 'created_at', 'updated_at', 'series_id', 'series')
$$;

create function public.km_sku_create(p_body jsonb, p_key text, p_fp text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v uuid := km_private.sku_writer(); prior jsonb; new_id text; ans jsonb;
begin
  prior := km_private.sku_receipt(v, p_key, p_fp); if prior is not null then return prior; end if;
  if cardinality(km_private.sku_refused_keys(p_body)) > 0 then raise exception 'FIELD_NOT_AUTHORIZED' using errcode = '42501'; end if;
  if km_private.sku_lifecycle_running(p_body ->> 'lifecycle') then raise exception 'RUNNING_BASELINE_NOT_AVAILABLE' using errcode = 'P0001'; end if;
  new_id := 'SKU-' || replace(gen_random_uuid()::text, '-', '');
  insert into public.sku_details (sku_id, sku, inventory_condition, product_name, product_name_cn, category, lifecycle, product_manager,
      gs1_type, gs1_code, image_url, battery_type, magnet_type, material, product_use, units_per_carton, created_at, updated_at)
    values (new_id, btrim(p_body ->> 'sku'), p_body ->> 'inventory_condition', p_body ->> 'product_name', p_body ->> 'product_name_cn',
      p_body ->> 'category', p_body ->> 'lifecycle', p_body ->> 'product_manager', p_body ->> 'gs1_type', p_body ->> 'gs1_code',
      p_body ->> 'image_url', p_body ->> 'battery_type', p_body ->> 'magnet_type', p_body ->> 'material', p_body ->> 'product_use',
      (p_body ->> 'units_per_carton')::integer, now(), now());
  -- measures: written by the same statement family through km_private.sku_apply_measures (kg / cm only, one group at a time)
  perform km_private.sku_apply_measures(new_id, coalesce(p_body -> 'measures', '{}'::jsonb));
  ans := jsonb_build_object('ok', true, 'code', 'SKU_CREATED', 'result', jsonb_build_object('sku_id', new_id));
  insert into km_private.sku_write_receipts (actor, idem_key, fingerprint, answer) values (v, p_key, p_fp, ans);
  return ans;
exception when unique_violation then raise exception 'SKU_DUPLICATE' using errcode = '23505';
end $$;

create function public.km_sku_patch(p_sku_id text, p_body jsonb, p_expected timestamptz, p_key text, p_fp text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v uuid := km_private.sku_writer(); prior jsonb; cur public.sku_details; ans jsonb;
begin
  prior := km_private.sku_receipt(v, p_key, p_fp); if prior is not null then return prior; end if;
  if cardinality(km_private.sku_refused_keys(p_body)) > 0 then raise exception 'FIELD_NOT_AUTHORIZED' using errcode = '42501'; end if;
  if p_body ? 'sku' or p_body ? 'inventory_condition' then raise exception 'IDENTITY_IMMUTABLE' using errcode = 'P0001'; end if;
  if p_expected is null then raise exception 'VERSION_REQUIRED' using errcode = 'P0001'; end if;
  select * into cur from public.sku_details where sku_id = p_sku_id for update;               -- row lock for the whole transaction
  if not found then raise exception 'SKU_NOT_FOUND' using errcode = 'P0002'; end if;
  if cur.updated_at is distinct from p_expected then raise exception 'VERSION_CONFLICT' using errcode = 'P0001', detail = cur.updated_at::text; end if;
  if p_body ? 'lifecycle' and km_private.sku_lifecycle_running(p_body ->> 'lifecycle') and not km_private.sku_lifecycle_running(cur.lifecycle) then
    raise exception 'RUNNING_BASELINE_NOT_AVAILABLE' using errcode = 'P0001';
  end if;
  -- only the keys present are written (minimal change groups): a raw EOL / legacy unit / legacy tag text is never rewritten by a name edit
  update public.sku_details set
      product_name = case when p_body ? 'product_name' then p_body ->> 'product_name' else product_name end,
      product_name_cn = case when p_body ? 'product_name_cn' then p_body ->> 'product_name_cn' else product_name_cn end,
      category = case when p_body ? 'category' then p_body ->> 'category' else category end,
      lifecycle = case when p_body ? 'lifecycle' then p_body ->> 'lifecycle' else lifecycle end,
      product_manager = case when p_body ? 'product_manager' then p_body ->> 'product_manager' else product_manager end,
      image_url = case when p_body ? 'image_url' then p_body ->> 'image_url' else image_url end,
      magnet_type = case when p_body ? 'magnet_type' then p_body ->> 'magnet_type' else magnet_type end,
      material = case when p_body ? 'material' then p_body ->> 'material' else material end,
      product_use = case when p_body ? 'product_use' then p_body ->> 'product_use' else product_use end,
      updated_at = now()
    where sku_id = p_sku_id;
  perform km_private.sku_apply_measures(p_sku_id, coalesce(p_body -> 'measures', '{}'::jsonb));
  ans := jsonb_build_object('ok', true, 'code', 'SKU_UPDATED', 'result', jsonb_build_object('sku_id', p_sku_id));
  insert into km_private.sku_write_receipts (actor, idem_key, fingerprint, answer) values (v, p_key, p_fp, ans);
  return ans;
end $$;

-- OPEN for review (bodies intentionally left as specification, so nobody mistakes this draft for a runnable writer):
--   km_private.sku_lifecycle_running(text)  : true only for the RUNNING group (Running in the Market / Active / Running);
--                                             EOL is PHASING_OUT, Closure is CLOSURE, unknown is UNMAPPED (never RUNNING).
--   km_private.sku_apply_measures(text, jsonb): per group, units 'cm' / 'kg' only, numeric(18,4) text, item_size + item_size_2
--                                             share item_dimension_unit (D03), unknown stored units need the acknowledge list.
--                                             R2 (MI2-01): a stored value under a NULL / '' / whitespace unit counts as unknown
--                                             (decided from "a stored value exists", never from truthiness); only a stored 'cm' lets
--                                             one item set travel alone — otherwise the other set must be sent (never guessed,
--                                             cleared or rounded) or the request is refused (ITEM_UNIT_SHARED_SEND_BOTH_SETS).
--   public.km_feature_put(...)               : full copy per (series_id, language), expected updated_at (null = create),
--                                             returns affected sku_ids; receipt as above.
--   public.km_series_rename(...)             : expected current name, product_series_name_uq conflict -> SERIES_NAME_CONFLICT,
--                                             renames the series text on every SKU of that series in the same transaction.
--                                             R1 (MI1-03): also takes the preview_token of the rename preview = sha256 of the
--                                             canonical JSON {series_id, name, members[(sku_id, sku, series, updated_at)]} and
--                                             recomputes it under FOR UPDATE of the series row + its member rows; any drift
--                                             (member added / moved in / moved out / edited, or A->B->A) -> PREVIEW_STALE.
-- Grants (only after review): execute on the four public functions to authenticated; nothing to anon; no table grant changes.
ROLLBACK;   -- a proposal: even pasted by mistake it creates nothing
