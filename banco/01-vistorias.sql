-- =============================================================================
-- BANCO DO APP VISTORIA DE ENTREGA (Studio -> SQL Editor)
-- App: https://vistoria-exemplo.hydra.fgr.com.br   Schema: app_vistoria_exemplo
-- Feito a partir do 01-banco-modelo.sql do Guia Iniciante FGR.
--
-- Papéis (tabela "acessos"):
--   leitor       vê as vistorias;
--   vistoriador  cria vistorias e edita enquanto estão em rascunho; conclui;
--   admin        tudo, inclusive reabrir, apagar e gerenciar acessos.
-- Uma vistoria CONCLUÍDA fica travada para o vistoriador (só admin reabre).
-- Só abre dados para o login Microsoft do Lab, e-mail @fgr.com.br, quem está no cadastro.
-- Pode rodar de novo sem estragar nada (idempotente). Não usa DROP de tabela.
-- =============================================================================

create schema if not exists app_vistoria_exemplo;

-- -----------------------------------------------------------------------------
-- 1. TABELAS DO APP
--    Regra do Hydra: NUNCA FK para auth.users.
-- -----------------------------------------------------------------------------
create table if not exists app_vistoria_exemplo.vistorias (
  id             uuid primary key default gen_random_uuid(),
  empreendimento text check (empreendimento is null or char_length(empreendimento) <= 120),
  unidade        text not null check (char_length(unidade) between 1 and 60),
  cliente        text check (cliente is null or char_length(cliente) <= 120),
  data           date not null default current_date,
  vistoriador    text check (vistoriador is null or char_length(vistoriador) <= 120),
  status         text not null default 'rascunho' check (status in ('rascunho', 'concluida')),
  concluida_em   timestamptz,
  criado_por     text,
  criado_em      timestamptz not null default now(),
  atualizado_por text,
  atualizado_em  timestamptz not null default now()
);
create index if not exists vistorias_data_idx on app_vistoria_exemplo.vistorias (data desc, criado_em desc);

create table if not exists app_vistoria_exemplo.vistoria_itens (
  id          uuid primary key default gen_random_uuid(),
  vistoria_id uuid not null references app_vistoria_exemplo.vistorias (id) on delete cascade,
  comodo      text not null check (char_length(comodo) between 1 and 60),
  item        text not null check (char_length(item) between 1 and 80),
  situacao    text not null check (situacao in ('ok', 'pend', 'na')),
  obs         text check (obs is null or char_length(obs) <= 1000),
  atualizado_em timestamptz not null default now(),
  constraint vistoria_itens_unico unique (vistoria_id, comodo, item)
);

-- -----------------------------------------------------------------------------
-- 2. AUDITORIA
-- -----------------------------------------------------------------------------
create table if not exists app_vistoria_exemplo.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  row_id      text,
  action      text not null,
  changed_by  uuid,
  old_data    jsonb,
  new_data    jsonb,
  changed_at  timestamptz not null default now()
);

create or replace function app_vistoria_exemplo.fn_audit()
returns trigger
language plpgsql
security invoker
set search_path = app_vistoria_exemplo, pg_temp
as $$
begin
  insert into app_vistoria_exemplo.audit_log (table_name, row_id, action, changed_by, old_data, new_data)
  values (tg_table_name,
          coalesce(new.id::text, old.id::text),
          tg_op,
          auth.uid(),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. CADASTRO DE ACESSOS (3º fator) — igual ao modelo, com o papel "vistoriador"
-- -----------------------------------------------------------------------------
create table if not exists app_vistoria_exemplo.acessos (
  id             uuid primary key default gen_random_uuid(),
  email          text not null unique,
  nome           text,
  papel          text not null,
  proprietario   boolean not null default false,
  criado_por     text,
  criado_em      timestamptz not null default now(),
  atualizado_por text,
  atualizado_em  timestamptz not null default now(),
  constraint acessos_email_fgr check (email = lower(email) and email ~ '^[a-z0-9._%+-]+@fgr\.com\.br$'),
  constraint acessos_papel check (papel in ('leitor', 'vistoriador', 'admin')),
  constraint acessos_proprietario_admin check (not proprietario or papel = 'admin'),
  constraint acessos_nome_tamanho check (nome is null or char_length(nome) <= 120)
);

create or replace function app_vistoria_exemplo.fn_acessos_carimbo()
returns trigger
language plpgsql
security invoker
set search_path = app_vistoria_exemplo, pg_temp
as $$
declare
  quem text := lower(auth.jwt() ->> 'email');
begin
  if tg_op = 'UPDATE' and lower(trim(new.email)) <> old.email then
    raise exception 'O e-mail não pode ser alterado. Remova o acesso e cadastre o e-mail correto.' using errcode = 'P0001';
  end if;
  new.email := lower(trim(new.email));
  new.nome := nullif(trim(coalesce(new.nome, '')), '');
  new.atualizado_por := coalesce(quem, 'sistema');
  new.atualizado_em := now();
  if tg_op = 'INSERT' then
    new.criado_por := coalesce(quem, 'sistema');
    new.criado_em := now();
  else
    new.criado_por := old.criado_por;
    new.criado_em := old.criado_em;
  end if;
  return new;
end;
$$;

create or replace trigger acessos_carimbo
  before insert or update on app_vistoria_exemplo.acessos
  for each row execute function app_vistoria_exemplo.fn_acessos_carimbo();

create or replace function app_vistoria_exemplo.fn_acessos_protege_proprietario()
returns trigger
language plpgsql
security invoker
set search_path = app_vistoria_exemplo, pg_temp
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    if new.proprietario then
      raise exception 'Somente o proprietário do app pode ser marcado como proprietário.' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if old.proprietario and (tg_op = 'DELETE' or new.papel <> old.papel or not new.proprietario) then
    raise exception 'Este é o proprietário do app: o acesso dele não pode ser alterado nem removido.' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.proprietario and not old.proprietario then
    raise exception 'Somente o proprietário do app pode ser marcado como proprietário.' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;

create or replace trigger acessos_0_protege_proprietario
  before insert or update or delete on app_vistoria_exemplo.acessos
  for each row execute function app_vistoria_exemplo.fn_acessos_protege_proprietario();

create or replace function app_vistoria_exemplo.fn_acessos_protege_admin()
returns trigger
language plpgsql
security invoker
set search_path = app_vistoria_exemplo, pg_temp
as $$
begin
  if old.papel <> 'admin' or (tg_op = 'UPDATE' and new.papel = 'admin') then
    return coalesce(new, old);
  end if;
  perform pg_advisory_xact_lock(hashtext('app_vistoria_exemplo.acessos.admin'));
  if old.email = lower(auth.jwt() ->> 'email') then
    raise exception 'Você não pode tirar o seu próprio acesso de administrador. Peça a outro administrador.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from app_vistoria_exemplo.acessos where papel = 'admin' and id <> old.id) then
    raise exception 'É preciso manter pelo menos um administrador.' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;

create or replace trigger acessos_protege_admin
  before update or delete on app_vistoria_exemplo.acessos
  for each row execute function app_vistoria_exemplo.fn_acessos_protege_admin();

-- -----------------------------------------------------------------------------
-- 4. PAPEL DE QUEM ESTÁ LOGADO (null = sem acesso). Igual ao modelo.
-- -----------------------------------------------------------------------------
create or replace function app_vistoria_exemplo.papel_atual()
returns text
language sql
stable
security definer
set search_path = app_vistoria_exemplo, pg_temp
as $$
  select a.papel from app_vistoria_exemplo.acessos a
  where a.email = lower(auth.jwt() ->> 'email')
    and lower(auth.jwt() ->> 'email') like '%@fgr.com.br'
    and coalesce(auth.jwt() -> 'app_metadata' -> 'providers', '[]'::jsonb) ? 'azure'
    and exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) m
                where m ->> 'method' = 'oauth');
$$;

-- -----------------------------------------------------------------------------
-- 5. CARIMBOS DA VISTORIA (quem criou/alterou vem do login, não do navegador)
-- -----------------------------------------------------------------------------
create or replace function app_vistoria_exemplo.fn_vistorias_carimbo()
returns trigger
language plpgsql
security invoker
set search_path = app_vistoria_exemplo, pg_temp
as $$
declare
  quem text := coalesce(lower(auth.jwt() ->> 'email'), 'sistema');
begin
  -- O app salva a vistoria inteira de tempos em tempos: sem mudança, não grava (nem audita).
  if tg_op = 'UPDATE'
     and (new.empreendimento, new.unidade, new.cliente, new.data, new.vistoriador, new.status)
         is not distinct from (old.empreendimento, old.unidade, old.cliente, old.data, old.vistoriador, old.status) then
    return null;
  end if;
  new.atualizado_por := quem;
  new.atualizado_em := now();
  if tg_op = 'INSERT' then
    new.criado_por := quem;
    new.criado_em := now();
  else
    new.criado_por := old.criado_por;
    new.criado_em := old.criado_em;
  end if;
  if new.status = 'concluida' and (tg_op = 'INSERT' or old.status <> 'concluida') then
    new.concluida_em := now();
  elsif new.status = 'rascunho' then
    new.concluida_em := null;
  else
    new.concluida_em := old.concluida_em;
  end if;
  return new;
end;
$$;

create or replace trigger vistorias_carimbo
  before insert or update on app_vistoria_exemplo.vistorias
  for each row execute function app_vistoria_exemplo.fn_vistorias_carimbo();

create or replace function app_vistoria_exemplo.fn_itens_carimbo()
returns trigger
language plpgsql
security invoker
set search_path = app_vistoria_exemplo, pg_temp
as $$
begin
  new.obs := nullif(trim(coalesce(new.obs, '')), '');
  if tg_op = 'UPDATE' then
    if new.vistoria_id <> old.vistoria_id then
      raise exception 'Um item não pode mudar de vistoria.' using errcode = 'P0001';
    end if;
    if (new.situacao, new.obs) is not distinct from (old.situacao, old.obs) then
      return null;  -- sem mudança: não grava (nem audita)
    end if;
  end if;
  new.atualizado_em := now();
  return new;
end;
$$;

create or replace trigger itens_carimbo
  before insert or update on app_vistoria_exemplo.vistoria_itens
  for each row execute function app_vistoria_exemplo.fn_itens_carimbo();

create or replace trigger audit_vistorias
  after insert or update or delete on app_vistoria_exemplo.vistorias
  for each row execute function app_vistoria_exemplo.fn_audit();
create or replace trigger audit_vistoria_itens
  after insert or update or delete on app_vistoria_exemplo.vistoria_itens
  for each row execute function app_vistoria_exemplo.fn_audit();
create or replace trigger audit_acessos
  after insert or update or delete on app_vistoria_exemplo.acessos
  for each row execute function app_vistoria_exemplo.fn_audit();

revoke execute on function app_vistoria_exemplo.papel_atual() from public, anon;
grant execute on function app_vistoria_exemplo.papel_atual() to authenticated, service_role;
revoke execute on function app_vistoria_exemplo.fn_audit() from public, anon, authenticated;
revoke execute on function app_vistoria_exemplo.fn_acessos_carimbo() from public, anon, authenticated;
revoke execute on function app_vistoria_exemplo.fn_acessos_protege_admin() from public, anon, authenticated;
revoke execute on function app_vistoria_exemplo.fn_acessos_protege_proprietario() from public, anon, authenticated;
revoke execute on function app_vistoria_exemplo.fn_vistorias_carimbo() from public, anon, authenticated;
revoke execute on function app_vistoria_exemplo.fn_itens_carimbo() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 6. RLS EM TODAS AS TABELAS
--    p_<cmd> PERMISSIVE libera · r_<cmd> RESTRICTIVE exige (anula as regras abertas
--    hydra_auto_* que a automação cria sozinha). 'false' = ninguém pelo app.
--    Vistoria em rascunho: vistoriador e admin editam. Concluída: só admin.
-- -----------------------------------------------------------------------------
alter table app_vistoria_exemplo.vistorias      enable row level security;
alter table app_vistoria_exemplo.vistoria_itens enable row level security;
alter table app_vistoria_exemplo.audit_log      enable row level security;
alter table app_vistoria_exemplo.acessos        enable row level security;
alter table app_vistoria_exemplo.acessos        no force row level security;  -- papel_atual() depende disso

do $$
declare
  sch    constant text := 'app_vistoria_exemplo';
  membro constant text := 'app_vistoria_exemplo.papel_atual() is not null';
  admin  constant text := 'app_vistoria_exemplo.papel_atual() = ''admin''';
  equipe constant text := 'app_vistoria_exemplo.papel_atual() in (''vistoriador'', ''admin'')';
  rascunho constant text := 'exists (select 1 from app_vistoria_exemplo.vistorias v where v.id = vistoria_id and v.status = ''rascunho'')';
  edita_vistoria constant text := format('(%s or (%s and status = ''rascunho''))', admin, equipe);
  edita_item     constant text := format('(%s or (%s and %s))', admin, equipe, rascunho);
  r record;
  clausula text;
begin
  for r in
    select * from (values
      -- tabela,          cmd,      using,          with check
      ('vistorias',       'select', membro,         null),
      ('vistorias',       'insert', null,           equipe),
      ('vistorias',       'update', edita_vistoria, equipe),
      ('vistorias',       'delete', admin,          null),
      ('vistoria_itens',  'select', membro,         null),
      ('vistoria_itens',  'insert', null,           edita_item),
      ('vistoria_itens',  'update', edita_item,     edita_item),
      ('vistoria_itens',  'delete', edita_item,     null),
      ('acessos',         'select', admin,          null),
      ('acessos',         'insert', null,           admin),
      ('acessos',         'update', admin,          admin),
      ('acessos',         'delete', admin,          null),
      ('audit_log',       'select', admin,          null),
      ('audit_log',       'insert', null,           'changed_by = auth.uid() and ' || membro),
      ('audit_log',       'update', 'false',        'false'),
      ('audit_log',       'delete', 'false',        null)
    ) as v(tabela, cmd, usando, checa)
  loop
    clausula := concat_ws(' ',
      case when r.usando is not null then format('using (%s)', r.usando) end,
      case when r.checa  is not null then format('with check (%s)', r.checa) end);
    if coalesce(r.usando, r.checa) <> 'false'
       and not exists (select 1 from pg_policies where schemaname = sch and tablename = r.tabela and policyname = 'p_' || r.cmd) then
      execute format('create policy %I on %I.%I as permissive for %s to authenticated %s', 'p_' || r.cmd, sch, r.tabela, r.cmd, clausula);
    end if;
    if not exists (select 1 from pg_policies where schemaname = sch and tablename = r.tabela and policyname = 'r_' || r.cmd) then
      execute format('create policy %I on %I.%I as restrictive for %s to authenticated %s', 'r_' || r.cmd, sch, r.tabela, r.cmd, clausula);
    end if;
  end loop;

  -- visitante sem login (anon) não lê nem grava nada
  for r in select table_name as tabela from information_schema.tables where table_schema = sch and table_type = 'BASE TABLE' loop
    if not exists (select 1 from pg_policies where schemaname = sch and tablename = r.tabela and policyname = 'r_anon') then
      execute format('create policy r_anon on %I.%I as restrictive for all to anon using (false) with check (false)', sch, r.tabela);
    end if;
  end loop;
end $$;

grant usage on schema app_vistoria_exemplo to authenticated, service_role;
grant select, insert, update, delete on all tables in schema app_vistoria_exemplo to authenticated;
grant all on all tables in schema app_vistoria_exemplo to service_role;

-- -----------------------------------------------------------------------------
-- 7. PROPRIETÁRIO (primeiro admin)
-- -----------------------------------------------------------------------------
insert into app_vistoria_exemplo.acessos (email, papel, proprietario)
values ('kaua@fgr.com.br', 'admin', true)
on conflict (email) do nothing;

-- Para liberar mais gente (rode quando precisar):
-- insert into app_vistoria_exemplo.acessos (email, nome, papel) values ('fulano@fgr.com.br', 'Fulano', 'vistoriador');

-- -----------------------------------------------------------------------------
-- CONFERÊNCIA: todas as colunas devem dar true
-- -----------------------------------------------------------------------------
select
  (select count(*) = 0 from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'app_vistoria_exemplo' and c.relkind = 'r' and not c.relrowsecurity) as rls_em_todas,
  (select count(*) = 4 from pg_policies where schemaname = 'app_vistoria_exemplo' and policyname = 'r_anon') as anon_fechado,
  (select count(*) = 16 from pg_policies where schemaname = 'app_vistoria_exemplo' and policyname like 'r\_%' and policyname <> 'r_anon') as regras_restritivas,
  exists (select 1 from app_vistoria_exemplo.acessos where proprietario and papel = 'admin') as tem_proprietario,
  (select not relforcerowsecurity from pg_class where oid = 'app_vistoria_exemplo.acessos'::regclass) as dono_le_cadastro,
  position('''oauth''' in pg_get_functiondef('app_vistoria_exemplo.papel_atual()'::regprocedure)) > 0 as so_login_microsoft;
