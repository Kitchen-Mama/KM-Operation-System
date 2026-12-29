-- AUTH-DEV-SOURCE-2 — 0002 access control, v4 CANDIDATE. NOT applied anywhere (no project, no migration run). Dev-only target.
-- v4 = v3 (outputs/auth-dev-source-1/db/0002_access_control.v3.CANDIDATE.sql, read-only) with ONE change:
--   V4-01 km_role enum = the Owner ten roles (owner-sku-policy.json, 2026-12-24): the six v3 values in v3 order, then
--         operations_purchasing_manager, finance, ceo, cfo. No other statement changed. A role value grants NOTHING by itself:
--         SKU general read is granted by 0004 (RLS helper); other modules keep their own checks (no ERP-wide expansion).
-- v3 header follows unchanged:
-- AUTH-DEV-SOURCE-1 — 0002 access control, v3 CANDIDATE.
-- Base: outputs/auth-foundation-plan-2/schema/0002_access_control.CANDIDATE.sql (read-only). Named changes (DB-DIFF.md):
--   V3-01 (AUTH-P2-01) km_private.require_admin now checks the caller's JWT session row (km_private.session_alive) and
--         raises SESSION_ENDED before the admin check. Every admin RPC calls it first, so a refusal raises => the whole
--         transaction rolls back: zero rows, zero revision bump, zero audit.
--   V3-02 (AUTH-P2-01) no direct table SELECT for authenticated: the three self-read grants/policies are removed.
--         Self view is km_my_access() only (session + status checked). RLS stays enabled with no policy => deny.
--   V3-03 (AUTH-P2-02) km_admin_revoke_role(user, role, reason): one named active role, revision bump, ROLE_REVOKE audit,
--         ROLE_NOT_ACTIVE otherwise; never touches other roles or site grants.
--   V3-04 EXECUTE is revoked / granted per NAMED function of this migration (PLAN-2 used a schema-wide
--         "revoke execute on all functions in schema public", which would also hit functions of other modules).
-- Migration order: 0001 SKU six tables (SKU R4 — NOT delivered; BLOCKED) -> 0002 this file -> 0003 synthetic seed.
-- Everything here is NOT_RUN until applied in an approved Dev project and tested with real JWTs (db/SQL-TEST-PLAN.md).

create schema if not exists km_private;
revoke all on schema km_private from public, anon, authenticated;

create type km_user_status as enum ('INVITED', 'ACTIVE', 'SUSPENDED');
create type km_role as enum ('operations_specialist', 'purchasing', 'shipping', 'coo', 'admin', 'pm', 'operations_purchasing_manager', 'finance', 'ceo', 'cfo');

create table km_app_users (
  user_id         uuid primary key references auth.users(id) on delete restrict,
  status          km_user_status not null,
  activated_at    timestamptz,
  suspended_at    timestamptz,
  suspend_reason  text,
  access_revision bigint not null default 1,
  created_at      timestamptz not null default now()
);

create table km_user_invitations (
  invitation_id    uuid primary key default gen_random_uuid(),
  email_normalized text not null check (email_normalized = lower(btrim(email_normalized))),
  invited_by       uuid not null references auth.users(id),
  invited_at       timestamptz not null default now(),
  expires_at       timestamptz not null,
  accepted_user_id uuid unique references auth.users(id),
  accepted_at      timestamptz,
  revoked_at       timestamptz,
  revoked_by       uuid references auth.users(id),
  check (not (accepted_at is not null and revoked_at is not null))
);
create unique index km_user_invitations_open on km_user_invitations (email_normalized) where accepted_at is null and revoked_at is null;

create table km_user_roles (
  role_grant_id uuid primary key default gen_random_uuid(),
  user_id    uuid not null references km_app_users(user_id),
  role       km_role not null,
  granted_by uuid not null references auth.users(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id),
  revoke_reason text
);
create unique index km_user_roles_active on km_user_roles (user_id, role) where revoked_at is null;

create table km_site_grants (
  grant_id       uuid primary key default gen_random_uuid(),
  user_id        uuid not null references km_app_users(user_id),
  marketplace_id text not null references marketplaces(marketplace_id),
  can_view       boolean not null,
  granted_by     uuid not null references auth.users(id),
  granted_at     timestamptz not null default now(),
  revoked_at     timestamptz,
  revoked_by     uuid references auth.users(id),
  reason         text
);
create unique index km_site_grants_active on km_site_grants (user_id, marketplace_id) where revoked_at is null;
create index km_site_grants_history on km_site_grants (user_id, marketplace_id, granted_at);

create table km_access_audit (
  audit_id       bigint generated always as identity primary key,
  at             timestamptz not null default now(),
  actor_kind     text not null check (actor_kind in ('USER', 'ADMIN', 'SYSTEM')),
  actor_user_id  uuid references auth.users(id),
  actor_label    text,
  event          text not null check (event in ('INVITE','INVITE_REVOKE','ACTIVATE','SUSPEND','REINSTATE','OFFBOARD',
                   'ROLE_GRANT','ROLE_REVOKE','SITE_GRANT','SITE_REVOKE')),
  target_user_id uuid,
  invitation_id  uuid,
  marketplace_id text,
  role           km_role,
  reason         text,
  check ((actor_kind = 'SYSTEM') = (actor_user_id is null))
);

create function km_private.audit_immutable() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'km_access_audit is append-only'; end $$;
create trigger km_access_audit_no_update before update or delete on km_access_audit for each row execute function km_private.audit_immutable();
create trigger km_access_audit_no_truncate before truncate on km_access_audit for each statement execute function km_private.audit_immutable();

alter table km_app_users        enable row level security;
alter table km_user_invitations enable row level security;
alter table km_user_roles       enable row level security;
alter table km_site_grants      enable row level security;
alter table km_access_audit     enable row level security;

-- V3-02: no direct table privilege for any client role; RLS enabled with NO policy (deny) as a second wall.
revoke all on km_app_users, km_user_invitations, km_user_roles, km_site_grants, km_access_audit from public, anon, authenticated;

-- ---------- helpers (km_private: not exposed through the Data API) ----------
create function km_private.session_alive() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.sessions s
                 where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid and s.user_id = auth.uid()
                   and (s.not_after is null or s.not_after > now()))
$$;
create function km_private.is_active_admin(p_uid uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.km_app_users u join public.km_user_roles r on r.user_id = u.user_id
                 where u.user_id = p_uid and u.status = 'ACTIVE' and r.role = 'admin' and r.revoked_at is null)
$$;
-- V3-01: the ONE guard every admin RPC calls first. Order: identity -> session alive -> active admin -> not self.
create function km_private.require_admin(p_target uuid) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if not km_private.session_alive() then raise exception 'SESSION_ENDED' using errcode = '42501'; end if;
  if not km_private.is_active_admin(v) then raise exception 'ADMIN_REQUIRED' using errcode = '42501'; end if;
  if p_target is not null and p_target = v then raise exception 'SELF_CHANGE_NOT_PERMITTED' using errcode = '42501'; end if;
  return v;
end $$;

-- ---------- self view: one call per request (GS and Node), no cache ----------
create function public.km_my_access() returns jsonb language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then jsonb_build_object('state', 'NO_SESSION')
    when not km_private.session_alive() then jsonb_build_object('state', 'SESSION_ENDED')
    else coalesce((
      select jsonb_build_object('state', 'OK', 'user_id', u.user_id, 'status', u.status, 'access_revision', u.access_revision,
        'roles', coalesce((select jsonb_agg(r.role order by r.role) from public.km_user_roles r where r.user_id = u.user_id and r.revoked_at is null), '[]'::jsonb),
        'site_ids', case when u.status = 'ACTIVE' then coalesce((select jsonb_agg(g.marketplace_id order by g.marketplace_id) from public.km_site_grants g
                          where g.user_id = u.user_id and g.revoked_at is null and g.can_view), '[]'::jsonb) else '[]'::jsonb end)
      from public.km_app_users u where u.user_id = auth.uid()), jsonb_build_object('state', 'NOT_PROVISIONED'))
  end
$$;

-- ---------- self-service redemption: the narrow entry for a caller WITHOUT an app user yet ----------
-- Not guarded by require_admin (the caller is not an admin and has no km_app_users row); it checks the session itself.
create function public.km_redeem_invitation() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text; v_inv uuid;
begin
  if v_uid is null or not km_private.session_alive() then return jsonb_build_object('ok', false, 'code', 'AUTH_REQUIRED'); end if;
  if exists (select 1 from public.km_app_users where user_id = v_uid) then return jsonb_build_object('ok', false, 'code', 'ALREADY_PROVISIONED'); end if;
  select lower(btrim(i.identity_data ->> 'email')) into v_email
    from auth.identities i join auth.users au on au.id = i.user_id
   where i.user_id = v_uid and i.provider = 'google'
     and coalesce((i.identity_data ->> 'email_verified')::boolean, false) and au.email_confirmed_at is not null
     and lower(btrim(au.email)) = lower(btrim(i.identity_data ->> 'email'))
   limit 1;
  if v_email is null then return jsonb_build_object('ok', false, 'code', 'EMAIL_NOT_VERIFIED'); end if;
  update public.km_user_invitations set accepted_at = now(), accepted_user_id = v_uid
   where email_normalized = v_email and accepted_at is null and revoked_at is null and expires_at > now()
   returning invitation_id into v_inv;
  if v_inv is null then
    return jsonb_build_object('ok', false, 'code', case
      when exists (select 1 from public.km_user_invitations where email_normalized = v_email and accepted_at is not null) then 'INVITATION_ALREADY_CLAIMED'
      when exists (select 1 from public.km_user_invitations where email_normalized = v_email and revoked_at is not null) then 'INVITATION_REVOKED'
      when exists (select 1 from public.km_user_invitations where email_normalized = v_email) then 'INVITATION_EXPIRED'
      else 'NOT_INVITED' end);
  end if;
  insert into public.km_app_users (user_id, status, activated_at) values (v_uid, 'ACTIVE', now());   -- no role, no grant
  insert into public.km_access_audit (actor_kind, actor_user_id, event, target_user_id, invitation_id) values ('USER', v_uid, 'ACTIVATE', v_uid, v_inv);
  return jsonb_build_object('ok', true);
end $$;

-- ---------- admin RPCs: require_admin FIRST (session + active admin + not self), same-transaction audit ----------
create function public.km_admin_invite(p_email text, p_expires_at timestamptz) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := km_private.require_admin(null); v_id uuid;
begin
  if p_expires_at <= now() or p_expires_at > now() + interval '30 days' then raise exception 'INVALID_EXPIRY'; end if;
  insert into public.km_user_invitations (email_normalized, invited_by, expires_at) values (lower(btrim(p_email)), v_admin, p_expires_at) returning invitation_id into v_id;
  insert into public.km_access_audit (actor_kind, actor_user_id, event, invitation_id) values ('ADMIN', v_admin, 'INVITE', v_id);
  return v_id;
end $$;
create function public.km_admin_revoke_invitation(p_invitation uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := km_private.require_admin(null);
begin
  update public.km_user_invitations set revoked_at = now(), revoked_by = v_admin where invitation_id = p_invitation and accepted_at is null and revoked_at is null;
  if not found then raise exception 'INVITATION_NOT_OPEN'; end if;
  insert into public.km_access_audit (actor_kind, actor_user_id, event, invitation_id) values ('ADMIN', v_admin, 'INVITE_REVOKE', p_invitation);
end $$;
create function public.km_admin_grant_site(p_user uuid, p_marketplace text, p_reason text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := km_private.require_admin(p_user);
begin
  insert into public.km_site_grants (user_id, marketplace_id, can_view, granted_by, reason) values (p_user, p_marketplace, true, v_admin, p_reason);
  update public.km_app_users set access_revision = access_revision + 1 where user_id = p_user;
  insert into public.km_access_audit (actor_kind, actor_user_id, event, target_user_id, marketplace_id, reason) values ('ADMIN', v_admin, 'SITE_GRANT', p_user, p_marketplace, p_reason);
end $$;
create function public.km_admin_revoke_site(p_user uuid, p_marketplace text, p_reason text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := km_private.require_admin(p_user);
begin
  update public.km_site_grants set revoked_at = now(), revoked_by = v_admin where user_id = p_user and marketplace_id = p_marketplace and revoked_at is null;
  if not found then raise exception 'GRANT_NOT_ACTIVE'; end if;
  update public.km_app_users set access_revision = access_revision + 1 where user_id = p_user;
  insert into public.km_access_audit (actor_kind, actor_user_id, event, target_user_id, marketplace_id, reason) values ('ADMIN', v_admin, 'SITE_REVOKE', p_user, p_marketplace, p_reason);
end $$;
create function public.km_admin_grant_role(p_user uuid, p_role km_role) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := km_private.require_admin(p_user);
begin
  insert into public.km_user_roles (user_id, role, granted_by) values (p_user, p_role, v_admin);
  update public.km_app_users set access_revision = access_revision + 1 where user_id = p_user;
  insert into public.km_access_audit (actor_kind, actor_user_id, event, target_user_id, role) values ('ADMIN', v_admin, 'ROLE_GRANT', p_user, p_role);
end $$;
-- V3-03 (AUTH-P2-02): revoke exactly one active role; other roles and site grants untouched
create function public.km_admin_revoke_role(p_user uuid, p_role km_role, p_reason text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := km_private.require_admin(p_user);
begin
  update public.km_user_roles set revoked_at = now(), revoked_by = v_admin, revoke_reason = p_reason
   where user_id = p_user and role = p_role and revoked_at is null;
  if not found then raise exception 'ROLE_NOT_ACTIVE'; end if;
  update public.km_app_users set access_revision = access_revision + 1 where user_id = p_user;
  insert into public.km_access_audit (actor_kind, actor_user_id, event, target_user_id, role, reason) values ('ADMIN', v_admin, 'ROLE_REVOKE', p_user, p_role, p_reason);
end $$;
create function public.km_admin_suspend(p_user uuid, p_reason text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := km_private.require_admin(p_user);
begin
  update public.km_app_users set status = 'SUSPENDED', suspended_at = now(), suspend_reason = p_reason, access_revision = access_revision + 1
   where user_id = p_user and status = 'ACTIVE';
  if not found then raise exception 'USER_NOT_ACTIVE'; end if;
  delete from auth.sessions where user_id = p_user;
  insert into public.km_access_audit (actor_kind, actor_user_id, event, target_user_id, reason) values ('ADMIN', v_admin, 'SUSPEND', p_user, p_reason);
end $$;
create function public.km_admin_reinstate(p_user uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := km_private.require_admin(p_user);
begin
  update public.km_app_users set status = 'ACTIVE', suspended_at = null, suspend_reason = null, access_revision = access_revision + 1
   where user_id = p_user and status = 'SUSPENDED';
  if not found then raise exception 'USER_NOT_SUSPENDED'; end if;
  insert into public.km_access_audit (actor_kind, actor_user_id, event, target_user_id) values ('ADMIN', v_admin, 'REINSTATE', p_user);
end $$;
create function public.km_admin_offboard(p_user uuid, p_reason text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_admin uuid := km_private.require_admin(p_user);
begin
  update public.km_app_users set status = 'SUSPENDED', suspended_at = coalesce(suspended_at, now()), suspend_reason = p_reason, access_revision = access_revision + 1 where user_id = p_user;
  if not found then raise exception 'USER_NOT_PROVISIONED'; end if;
  update public.km_site_grants set revoked_at = now(), revoked_by = v_admin where user_id = p_user and revoked_at is null;
  update public.km_user_roles  set revoked_at = now(), revoked_by = v_admin, revoke_reason = 'OFFBOARD' where user_id = p_user and revoked_at is null;
  delete from auth.sessions where user_id = p_user;
  insert into public.km_access_audit (actor_kind, actor_user_id, event, target_user_id, reason) values ('ADMIN', v_admin, 'OFFBOARD', p_user, p_reason);
end $$;

-- ---------- V3-04: EXECUTE per named function of THIS migration only ----------
revoke execute on function km_private.audit_immutable(), km_private.session_alive(), km_private.is_active_admin(uuid),
  km_private.require_admin(uuid) from public, anon, authenticated;
revoke execute on function public.km_my_access(), public.km_redeem_invitation(),
  public.km_admin_invite(text, timestamptz), public.km_admin_revoke_invitation(uuid),
  public.km_admin_grant_site(uuid, text, text), public.km_admin_revoke_site(uuid, text, text),
  public.km_admin_grant_role(uuid, km_role), public.km_admin_revoke_role(uuid, km_role, text),
  public.km_admin_suspend(uuid, text), public.km_admin_reinstate(uuid), public.km_admin_offboard(uuid, text) from public, anon;
grant execute on function public.km_my_access(), public.km_redeem_invitation() to authenticated;
grant execute on function public.km_admin_invite(text, timestamptz), public.km_admin_revoke_invitation(uuid),
  public.km_admin_grant_site(uuid, text, text), public.km_admin_revoke_site(uuid, text, text),
  public.km_admin_grant_role(uuid, km_role), public.km_admin_revoke_role(uuid, km_role, text),
  public.km_admin_suspend(uuid, text), public.km_admin_reinstate(uuid), public.km_admin_offboard(uuid, text) to authenticated;   -- each calls require_admin first
-- service_role: no grant here and not used for ordinary reads; the Node server and GS call with the USER's token.
