-- Hub · by Lidera — módulo de consultoria (clientes, visitas, relatórios, tarefas, arquivos, portal do cliente)
-- Roda depois de hub-schema.sql, no mesmo projeto. Idempotente.

-- ---------- papéis: entra o "consultor" (só vê os clientes em que está na equipe) ----------
alter table hub_membros drop constraint if exists hub_membros_papel_check;
alter table hub_membros add constraint hub_membros_papel_check check (papel in ('admin','editor','consultor','leitor'));

-- ---------- clientes ----------
create table if not exists hub_clientes (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null,
  icone         text,                                   -- emoji ou imagem (data:/https:)
  segmento      text,
  cidade        text,
  servico       text,                                   -- tipo de trabalho contratado
  status        text not null default 'ativo' check (status in ('prospecto','onboarding','ativo','pausado','encerrado')),
  inicio        date,
  fim           date,
  cadencia_dias int default 15,                         -- de quantos em quantos dias tem visita
  sentimento    smallint,                               -- leitura do consultor: 1 bem, 2 atenção, 3 risco
  objetivo      text not null default '',               -- objetivo do projeto (o cliente vê)
  contatos      jsonb not null default '[]'::jsonb,     -- [{id,nome,cargo,telefone,email,principal}]
  dados         jsonb not null default '{}'::jsonb,     -- razão social, CNPJ, endereço…
  notas         text not null default '',               -- anotações internas
  plano         jsonb not null default '[]'::jsonb,     -- fases: [{id,nome,periodo,objetivo,entregas:[{id,texto,status}]}]
  plano_portal  boolean not null default true,
  pastas        jsonb not null default '[{"caminho":"Contrato e proposta","portal":false},{"caminho":"Diagnóstico","portal":false},{"caminho":"Relatórios de visita","portal":true},{"caminho":"Materiais e treinamentos","portal":true},{"caminho":"Recebidos do cliente","portal":true}]'::jsonb,
  pagina_id     uuid references hub_paginas(id) on delete set null,   -- área de documentos (páginas) do cliente
  drive_pasta   text,
  arquivado     boolean not null default false,
  criado_por    uuid,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists hub_cliente_equipe (
  cliente_id uuid not null references hub_clientes(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  funcao     text not null default 'consultor' check (funcao in ('responsavel','consultor','apoio')),
  primary key (cliente_id, user_id)
);
create index if not exists hub_cliente_equipe_user on hub_cliente_equipe(user_id);

-- pessoas do cliente com acesso ao portal
create table if not exists hub_cliente_acessos (
  id            uuid primary key default gen_random_uuid(),
  cliente_id    uuid not null references hub_clientes(id) on delete cascade,
  user_id       uuid references auth.users(id) on delete set null,
  nome          text not null,
  email         text not null,
  telefone      text,
  cargo         text,
  nivel         text not null default 'gestor' check (nivel in ('gestor','colaborador')),  -- gestor vê tudo do cliente; colaborador só as próprias tarefas
  ativo         boolean not null default true,
  chave         text,                                   -- chave do link pessoal de acesso (entra sem senha)
  chave_expira  timestamptz,
  conta_propria boolean not null default true,          -- false = a pessoa já tinha conta (Flow/Hub): entra só com a senha dela
  aceito_em     timestamptz,
  ultimo_acesso timestamptz,
  criado_por    uuid,
  criado_em     timestamptz not null default now(),
  unique (cliente_id, email)
);
create index if not exists hub_cliente_acessos_user on hub_cliente_acessos(user_id);
create unique index if not exists hub_cliente_acessos_chave on hub_cliente_acessos(chave) where chave is not null;

-- ---------- acesso ----------
create or replace function hub_restrito() returns boolean language sql stable security definer set search_path = public as $$
  select not coalesce((select true from perfis where id = auth.uid() and papel = 'admin'), false)
     and exists (select 1 from hub_membros where user_id = auth.uid() and papel = 'consultor');
$$;
create or replace function hub_cli_pode(cid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select hub_pode() and (not hub_restrito() or exists (select 1 from hub_cliente_equipe e where e.cliente_id = cid and e.user_id = auth.uid()));
$$;
create or replace function hub_cli_edita(cid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select hub_edita() or (hub_restrito() and exists (select 1 from hub_cliente_equipe e where e.cliente_id = cid and e.user_id = auth.uid()));
$$;

-- ---------- visitas e relatórios ----------
create table if not exists hub_visitas (
  id               uuid primary key default gen_random_uuid(),
  cliente_id       uuid not null references hub_clientes(id) on delete cascade,
  data             date not null default current_date,
  hora             text,
  tipo             text not null default 'visita' check (tipo in ('visita','online','conversa','treinamento','outro')),
  modelo           text not null default 'relatorio' check (modelo in ('relatorio','conversa','parecer')),
  titulo           text not null default '',
  foco             text,                                -- pessoa ou tema (ex.: "Tati")
  local            text,
  participantes    text,
  consultores      uuid[] not null default '{}',
  status           text not null default 'realizada' check (status in ('agendada','realizada','cancelada')),
  pauta            text not null default '',            -- o que vamos tratar (antes)
  notas            text not null default '',            -- resumo bruto do consultor (interno)
  notas_internas   text not null default '',            -- percepções que NÃO entram no relatório
  relatorio        jsonb,                               -- versão de trabalho
  publicado        jsonb,                               -- instantâneo que o cliente vê
  relatorio_status text not null default 'sem' check (relatorio_status in ('sem','rascunho','finalizado','publicado')),
  publicado_em     timestamptz,
  publicado_por    uuid,
  ia               jsonb,
  criado_por       uuid,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);
create index if not exists hub_visitas_cli on hub_visitas(cliente_id, data desc);
create index if not exists hub_visitas_data on hub_visitas(data);

-- ---------- tarefas (ações) ----------
create table if not exists hub_tarefas (
  id            uuid primary key default gen_random_uuid(),
  cliente_id    uuid not null references hub_clientes(id) on delete cascade,
  visita_id     uuid references hub_visitas(id) on delete set null,
  titulo        text not null default '',
  descricao     text not null default '',
  lado          text not null default 'lidera' check (lado in ('lidera','cliente')),
  resp_user     uuid,                                   -- consultor responsável (lado lidera)
  resp_acesso   uuid references hub_cliente_acessos(id) on delete set null,  -- pessoa do cliente com acesso ao portal
  resp_nome     text,                                   -- nome livre do responsável
  prazo         date,
  prioridade    text not null default 'media' check (prioridade in ('alta','media','baixa')),
  status        text not null default 'a_fazer' check (status in ('a_fazer','andamento','concluida','cancelada')),
  portal        boolean not null default true,          -- aparece no portal do cliente
  rascunho      boolean not null default false,         -- nasceu de uma visita ainda não publicada
  pede_arquivo  boolean not null default false,         -- o cliente entrega um arquivo nesta tarefa
  concluida_em  timestamptz,
  concluida_por uuid,
  concluida_por_nome text,
  ordem         double precision not null default 0,
  criado_por    uuid,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists hub_tarefas_cli on hub_tarefas(cliente_id, status);
create index if not exists hub_tarefas_visita on hub_tarefas(visita_id);
create index if not exists hub_tarefas_resp on hub_tarefas(resp_user) where status in ('a_fazer','andamento');

create table if not exists hub_tarefa_notas (
  id         bigserial primary key,
  tarefa_id  uuid not null references hub_tarefas(id) on delete cascade,
  autor_user uuid,
  autor_nome text not null default '',
  lado       text not null default 'lidera' check (lado in ('lidera','cliente')),
  texto      text not null,
  criado_em  timestamptz not null default now()
);
create index if not exists hub_tarefa_notas_t on hub_tarefa_notas(tarefa_id, criado_em);

-- linha do tempo / novidades
create table if not exists hub_atividade (
  id         bigserial primary key,
  cliente_id uuid not null references hub_clientes(id) on delete cascade,
  tipo       text not null,
  ref        uuid,
  texto      text not null default '',
  por        uuid,
  por_nome   text not null default '',
  lado       text not null default 'lidera',
  em         timestamptz not null default now()
);
create index if not exists hub_atividade_cli on hub_atividade(cliente_id, em desc);
create index if not exists hub_atividade_em on hub_atividade(em desc);

-- ---------- arquivos por cliente ----------
alter table hub_arquivos add column if not exists cliente_id uuid references hub_clientes(id) on delete set null;
alter table hub_arquivos add column if not exists caminho text not null default '';
alter table hub_arquivos add column if not exists portal boolean not null default false;
alter table hub_arquivos add column if not exists origem text not null default 'lidera';
alter table hub_arquivos add column if not exists tarefa_id uuid references hub_tarefas(id) on delete set null;
alter table hub_arquivos add column if not exists enviado_por text;
create index if not exists hub_arquivos_cli on hub_arquivos(cliente_id) where cliente_id is not null;

-- ---------- páginas ligadas a um cliente ----------
alter table hub_paginas add column if not exists cliente_id uuid references hub_clientes(id) on delete set null;
create index if not exists hub_paginas_cliente on hub_paginas(cliente_id) where cliente_id is not null;

-- hub_touch respeita o modo silencioso (propagação de cliente_id não mexe em "Editado")
create or replace function hub_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and coalesce(current_setting('hub.sem_touch', true), '') = '1' then return new; end if;
  new.atualizado_em := now();
  new.atualizado_por := coalesce(auth.uid(), new.atualizado_por);
  if new.criado_por is null then new.criado_por := auth.uid(); end if;
  return new;
end $$;

create or replace function hub_pag_cliente() returns trigger language plpgsql security definer set search_path = public as $$
declare pai uuid;
begin
  if tg_op = 'INSERT' then
    if new.cliente_id is null then
      pai := coalesce(new.base_id, new.parent_id);
      if pai is not null then select cliente_id into new.cliente_id from hub_paginas where id = pai; end if;
    end if;
    return new;
  end if;
  if (new.parent_id is distinct from old.parent_id or new.base_id is distinct from old.base_id)
     and not exists (select 1 from hub_clientes c where c.pagina_id = new.id) then
    pai := coalesce(new.base_id, new.parent_id);
    if pai is null then new.cliente_id := null; else select cliente_id into new.cliente_id from hub_paginas where id = pai; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_hub_pag_cliente on hub_paginas;
create trigger trg_hub_pag_cliente before insert or update of parent_id, base_id on hub_paginas for each row execute function hub_pag_cliente();

create or replace function hub_pag_cliente_prop() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cliente_id is distinct from old.cliente_id then
    perform set_config('hub.sem_touch', '1', true);
    update hub_paginas f set cliente_id = new.cliente_id
     where (f.parent_id = new.id or f.base_id = new.id) and f.cliente_id is distinct from new.cliente_id
       and not exists (select 1 from hub_clientes c where c.pagina_id = f.id);
  end if;
  return null;
end $$;
drop trigger if exists trg_hub_pag_cliente_prop on hub_paginas;
create trigger trg_hub_pag_cliente_prop after update of cliente_id on hub_paginas for each row execute function hub_pag_cliente_prop();

-- liga (ou desliga) a área de documentos de um cliente
create or replace function hub_cli_vincular_pagina(p_cliente uuid, p_pagina uuid) returns void language plpgsql security definer set search_path = public as $$
declare antiga uuid;
begin
  if not hub_cli_edita(p_cliente) then raise exception 'Sem permissão.'; end if;
  -- consultor só liga página que já é do cliente; página geral ou de outro cliente, só admin e editor
  if p_pagina is not null and not hub_edita() and not exists (select 1 from hub_paginas where id = p_pagina and cliente_id = p_cliente) then raise exception 'Sem permissão para usar essa página.'; end if;
  select pagina_id into antiga from hub_clientes where id = p_cliente;
  perform set_config('hub.sem_touch', '1', true);
  if antiga is not null and antiga is distinct from p_pagina then
    update hub_clientes set pagina_id = null where id = p_cliente;
    update hub_paginas set cliente_id = null where id = antiga;
  end if;
  if p_pagina is not null then
    if exists (select 1 from hub_clientes where pagina_id = p_pagina and id <> p_cliente) then raise exception 'Essa página já é a área de outro cliente.'; end if;
    update hub_clientes set pagina_id = p_pagina where id = p_cliente;
    update hub_paginas set cliente_id = p_cliente where id = p_pagina;
  end if;
end $$;

-- ---------- datas de atualização ----------
create or replace function hub_touch2() returns trigger language plpgsql as $$
begin
  new.atualizado_em := now();
  if tg_op = 'INSERT' and new.criado_por is null then new.criado_por := auth.uid(); end if;
  return new;
end $$;
drop trigger if exists trg_hub_clientes_touch on hub_clientes;
create trigger trg_hub_clientes_touch before insert or update on hub_clientes for each row execute function hub_touch2();
drop trigger if exists trg_hub_visitas_touch on hub_visitas;
create trigger trg_hub_visitas_touch before insert or update on hub_visitas for each row execute function hub_touch2();
drop trigger if exists trg_hub_tarefas_touch on hub_tarefas;
create trigger trg_hub_tarefas_touch before insert or update on hub_tarefas for each row execute function hub_touch2();

-- quem está agindo: nome e lado
create or replace function hub_quem(p_cliente uuid, out nome text, out lado text) language plpgsql stable security definer set search_path = public as $$
begin
  select m.nome into nome from hub_membros m where m.user_id = auth.uid();
  if nome is not null then lado := 'lidera'; return; end if;
  select p.nome into nome from perfis p where p.id = auth.uid() and p.papel = 'admin';
  if nome is not null then lado := 'lidera'; return; end if;
  select a.nome into nome from hub_cliente_acessos a where a.user_id = auth.uid() and a.cliente_id = p_cliente limit 1;
  if nome is not null then lado := 'cliente'; return; end if;
  nome := ''; lado := 'lidera';
end $$;

-- tarefa: carimbo de conclusão + registro na linha do tempo
create or replace function hub_tarefa_antes() returns trigger language plpgsql security definer set search_path = public as $$
declare q record;
begin
  if new.status = 'concluida' and (tg_op = 'INSERT' or old.status is distinct from 'concluida') then
    new.concluida_em := coalesce(new.concluida_em, now());
    new.concluida_por := coalesce(auth.uid(), new.concluida_por);
    if new.concluida_por_nome is null then select * into q from hub_quem(new.cliente_id); new.concluida_por_nome := q.nome; end if;
  elsif new.status <> 'concluida' then
    new.concluida_em := null; new.concluida_por := null; new.concluida_por_nome := null;
  end if;
  return new;
end $$;
drop trigger if exists trg_hub_tarefa_antes on hub_tarefas;
create trigger trg_hub_tarefa_antes before insert or update on hub_tarefas for each row execute function hub_tarefa_antes();

create or replace function hub_tarefa_log() returns trigger language plpgsql security definer set search_path = public as $$
declare q record;
begin
  if new.rascunho then return null; end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status and (new.status = 'concluida' or old.status = 'concluida') then
    select * into q from hub_quem(new.cliente_id);
    insert into hub_atividade(cliente_id, tipo, ref, texto, por, por_nome, lado)
      values (new.cliente_id, case when new.status = 'concluida' then 'tarefa_concluida' else 'tarefa_reaberta' end, new.id, new.titulo, auth.uid(), q.nome, q.lado);
  end if;
  return null;
end $$;
drop trigger if exists trg_hub_tarefa_log on hub_tarefas;
create trigger trg_hub_tarefa_log after update on hub_tarefas for each row execute function hub_tarefa_log();

-- visita: ao finalizar/publicar o relatório, as ações saem do rascunho e entra um registro na linha do tempo
create or replace function hub_visita_log() returns trigger language plpgsql security definer set search_path = public as $$
declare q record;
begin
  if new.relatorio_status in ('finalizado','publicado') and (tg_op = 'INSERT' or old.relatorio_status is distinct from new.relatorio_status) then
    update hub_tarefas set rascunho = false where visita_id = new.id and rascunho;
    select * into q from hub_quem(new.cliente_id);
    insert into hub_atividade(cliente_id, tipo, ref, texto, por, por_nome, lado)
      values (new.cliente_id, case when new.relatorio_status = 'publicado' then 'relatorio_publicado' else 'relatorio_finalizado' end, new.id, coalesce(nullif(new.titulo, ''), 'Relatório de visita'), auth.uid(), q.nome, 'lidera');
  end if;
  return null;
end $$;
drop trigger if exists trg_hub_visita_log on hub_visitas;
create trigger trg_hub_visita_log after insert or update of relatorio_status on hub_visitas for each row execute function hub_visita_log();

-- ---------- RLS ----------
alter table hub_clientes        enable row level security;
alter table hub_cliente_equipe  enable row level security;
alter table hub_cliente_acessos enable row level security;
alter table hub_visitas         enable row level security;
alter table hub_tarefas         enable row level security;
alter table hub_tarefa_notas    enable row level security;
alter table hub_atividade       enable row level security;

drop policy if exists hub_clientes_sel on hub_clientes;
create policy hub_clientes_sel on hub_clientes for select using (hub_cli_pode(id));
drop policy if exists hub_clientes_ins on hub_clientes;
create policy hub_clientes_ins on hub_clientes for insert with check (hub_edita());
drop policy if exists hub_clientes_upd on hub_clientes;
create policy hub_clientes_upd on hub_clientes for update using (hub_cli_edita(id)) with check (hub_cli_edita(id));
drop policy if exists hub_clientes_del on hub_clientes;
create policy hub_clientes_del on hub_clientes for delete using (hub_admin());

drop policy if exists hub_cli_equipe_sel on hub_cliente_equipe;
create policy hub_cli_equipe_sel on hub_cliente_equipe for select using (hub_cli_pode(cliente_id));
drop policy if exists hub_cli_equipe_all on hub_cliente_equipe;
create policy hub_cli_equipe_all on hub_cliente_equipe for all using (hub_edita()) with check (hub_edita());

drop policy if exists hub_cli_acessos_sel on hub_cliente_acessos;
-- só quem edita o cliente lê os acessos: a chave do link pessoal não fica ao alcance de quem só consulta
create policy hub_cli_acessos_sel on hub_cliente_acessos for select using (hub_cli_edita(cliente_id));
drop policy if exists hub_cli_acessos_upd on hub_cliente_acessos;
create policy hub_cli_acessos_upd on hub_cliente_acessos for update using (hub_cli_edita(cliente_id)) with check (hub_cli_edita(cliente_id));
drop policy if exists hub_cli_acessos_del on hub_cliente_acessos;
create policy hub_cli_acessos_del on hub_cliente_acessos for delete using (hub_cli_edita(cliente_id));

drop policy if exists hub_visitas_sel on hub_visitas;
create policy hub_visitas_sel on hub_visitas for select using (hub_cli_pode(cliente_id));
drop policy if exists hub_visitas_mod on hub_visitas;
create policy hub_visitas_mod on hub_visitas for all using (hub_cli_edita(cliente_id)) with check (hub_cli_edita(cliente_id));

drop policy if exists hub_tarefas_sel on hub_tarefas;
create policy hub_tarefas_sel on hub_tarefas for select using (hub_cli_pode(cliente_id));
drop policy if exists hub_tarefas_mod on hub_tarefas;
create policy hub_tarefas_mod on hub_tarefas for all using (hub_cli_edita(cliente_id)) with check (hub_cli_edita(cliente_id));

drop policy if exists hub_tarefa_notas_sel on hub_tarefa_notas;
create policy hub_tarefa_notas_sel on hub_tarefa_notas for select using (exists (select 1 from hub_tarefas t where t.id = tarefa_id and hub_cli_pode(t.cliente_id)));
drop policy if exists hub_tarefa_notas_ins on hub_tarefa_notas;
create policy hub_tarefa_notas_ins on hub_tarefa_notas for insert with check (autor_user = auth.uid() and lado = 'lidera' and exists (select 1 from hub_tarefas t where t.id = tarefa_id and hub_cli_edita(t.cliente_id)));
drop policy if exists hub_tarefa_notas_del on hub_tarefa_notas;
create policy hub_tarefa_notas_del on hub_tarefa_notas for delete using (autor_user = auth.uid() or hub_admin());

drop policy if exists hub_atividade_sel on hub_atividade;
create policy hub_atividade_sel on hub_atividade for select using (hub_cli_pode(cliente_id));
drop policy if exists hub_atividade_ins on hub_atividade;
create policy hub_atividade_ins on hub_atividade for insert with check (hub_cli_edita(cliente_id));

-- páginas: o consultor restrito só enxerga (e edita) as páginas dos clientes dele
drop policy if exists hub_paginas_sel on hub_paginas;
create policy hub_paginas_sel on hub_paginas for select using (case when cliente_id is null then (select hub_pode() and not hub_restrito()) else hub_cli_pode(cliente_id) end);
drop policy if exists hub_paginas_ins on hub_paginas;
create policy hub_paginas_ins on hub_paginas for insert with check (case when cliente_id is null then (select hub_edita()) else hub_cli_edita(cliente_id) end);
drop policy if exists hub_paginas_upd on hub_paginas;
create policy hub_paginas_upd on hub_paginas for update using (case when cliente_id is null then (select hub_edita()) else hub_cli_edita(cliente_id) end)
  with check (case when cliente_id is null then (select hub_edita()) else hub_cli_edita(cliente_id) end);
drop policy if exists hub_paginas_del on hub_paginas;
create policy hub_paginas_del on hub_paginas for delete using (case when cliente_id is null then (select hub_edita()) else hub_cli_edita(cliente_id) end);

drop policy if exists hub_versoes_sel on hub_versoes;
create policy hub_versoes_sel on hub_versoes for select using (exists (select 1 from hub_paginas p where p.id = pagina_id));

drop policy if exists hub_arquivos_sel on hub_arquivos;
create policy hub_arquivos_sel on hub_arquivos for select using (
  case when cliente_id is not null then hub_cli_pode(cliente_id)
       when pagina_id is not null then exists (select 1 from hub_paginas p where p.id = pagina_id)
       else (select hub_pode() and not hub_restrito()) end);
drop policy if exists hub_arquivos_upd on hub_arquivos;
create policy hub_arquivos_upd on hub_arquivos for update
  using (case when cliente_id is not null then hub_cli_edita(cliente_id) else (select hub_edita()) end)
  with check (case when cliente_id is not null then hub_cli_edita(cliente_id) else (select hub_edita()) end);
drop policy if exists hub_arquivos_del on hub_arquivos;
create policy hub_arquivos_del on hub_arquivos for delete using (case when cliente_id is not null then hub_cli_edita(cliente_id) else (select hub_edita()) end);

-- ---------- portal do cliente (tudo por função: o cliente não lê tabela nenhuma direto) ----------
-- seção em que a ação aparece no portal do cliente (vazio = lista corrida)
alter table hub_tarefas add column if not exists grupo text;

create or replace function hub_portal(p_cliente uuid default null, p_previa boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a hub_cliente_acessos; c hub_clientes; v_gestor boolean; v_eu jsonb; v_lista jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
  if p_previa then
    if p_cliente is null or not hub_cli_pode(p_cliente) then raise exception 'Sem acesso a esse cliente.'; end if;
    select * into c from hub_clientes where id = p_cliente;
    v_gestor := true;
    v_eu := jsonb_build_object('id', null, 'nome', 'Prévia do portal', 'email', '', 'nivel', 'gestor');
  else
    select x.* into a from hub_cliente_acessos x join hub_clientes k on k.id = x.cliente_id
      where x.user_id = auth.uid() and x.ativo and not k.arquivado and (p_cliente is null or x.cliente_id = p_cliente)
      order by x.ultimo_acesso desc nulls last, x.criado_em limit 1;
    if a.id is null then return jsonb_build_object('sem_acesso', true); end if;
    select * into c from hub_clientes where id = a.cliente_id;
    v_gestor := a.nivel = 'gestor';
    v_eu := jsonb_build_object('id', a.id, 'nome', a.nome, 'email', a.email, 'nivel', a.nivel, 'conta_propria', a.conta_propria);
    if a.aceito_em is null then
      insert into hub_atividade(cliente_id, tipo, ref, texto, por, por_nome, lado) values (c.id, 'portal_primeiro_acesso', a.id, 'Entrou no portal pela primeira vez', auth.uid(), a.nome, 'cliente');
    end if;
    if a.ultimo_acesso is null or a.ultimo_acesso < now() - interval '20 minutes' then
      update hub_cliente_acessos set ultimo_acesso = now(), aceito_em = coalesce(aceito_em, now()) where id = a.id;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'nome', k.nome, 'icone', k.icone) order by k.nome), '[]'::jsonb) into v_lista
      from hub_cliente_acessos x join hub_clientes k on k.id = x.cliente_id where x.user_id = auth.uid() and x.ativo and not k.arquivado;
  end if;
  return jsonb_build_object(
    'previa', p_previa,
    'eu', v_eu,
    'clientes', v_lista,
    'cliente', jsonb_build_object('id', c.id, 'nome', c.nome, 'icone', c.icone, 'objetivo', case when v_gestor then c.objetivo else '' end,
       'plano', case when v_gestor and c.plano_portal then c.plano else '[]'::jsonb end,
       'pastas', (select coalesce(jsonb_agg(p), '[]'::jsonb) from jsonb_array_elements(c.pastas) p where coalesce((p->>'portal')::boolean, false)),
       'indicadores', case when v_gestor then (select coalesce(jsonb_agg(i), '[]'::jsonb) from jsonb_array_elements(case when jsonb_typeof(c.dados->'indicadores') = 'array' then c.dados->'indicadores' else '[]'::jsonb end) i where coalesce((i->>'portal')::boolean, false)) else '[]'::jsonb end),
    'equipe', (select coalesce(jsonb_agg(jsonb_build_object('nome', coalesce(nullif(m.nome, ''), m.email), 'funcao', e.funcao) order by e.funcao desc, m.nome), '[]'::jsonb)
               from hub_cliente_equipe e join hub_membros m on m.user_id = e.user_id where e.cliente_id = c.id),
    'pessoas', case when v_gestor then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome) order by x.nome), '[]'::jsonb) from hub_cliente_acessos x where x.cliente_id = c.id and x.ativo) else '[]'::jsonb end,
    'tarefas', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', t.id, 'titulo', t.titulo, 'descricao', t.descricao, 'grupo', t.grupo, 'lado', t.lado, 'prazo', t.prazo, 'prioridade', t.prioridade, 'status', t.status,
          'resp_acesso', t.resp_acesso, 'pede_arquivo', t.pede_arquivo, 'visita_id', t.visita_id, 'criado_em', t.criado_em,
          'concluida_em', t.concluida_em, 'concluida_por_nome', t.concluida_por_nome,
          'resp', coalesce(nullif(t.resp_nome, ''), (select x.nome from hub_cliente_acessos x where x.id = t.resp_acesso), (select m.nome from hub_membros m where m.user_id = t.resp_user), ''),
          'notas', (select coalesce(jsonb_agg(jsonb_build_object('autor', n.autor_nome, 'lado', n.lado, 'texto', n.texto, 'em', n.criado_em) order by n.criado_em), '[]'::jsonb) from hub_tarefa_notas n where n.tarefa_id = t.id),
          'arquivos', (select coalesce(jsonb_agg(jsonb_build_object('drive_id', f.drive_id, 'nome', f.nome, 'mime', f.mime, 'tamanho', f.tamanho) order by f.criado_em), '[]'::jsonb) from hub_arquivos f where f.tarefa_id = t.id and f.portal)
        ) order by t.prazo nulls last, t.criado_em), '[]'::jsonb)
        from hub_tarefas t where t.cliente_id = c.id and t.portal and not t.rascunho and t.status <> 'cancelada' and (v_gestor or t.resp_acesso = a.id)),
    'relatorios', case when v_gestor then (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'data', v.data, 'tipo', v.tipo, 'modelo', v.modelo, 'titulo', v.titulo, 'foco', v.foco, 'publicado_em', v.publicado_em, 'conteudo', v.publicado) order by v.data desc, v.publicado_em desc), '[]'::jsonb)
        from hub_visitas v where v.cliente_id = c.id and v.relatorio_status = 'publicado' and v.publicado is not null) else '[]'::jsonb end,
    'visitas', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'data', v.data, 'hora', v.hora, 'tipo', v.tipo, 'titulo', v.titulo, 'local', v.local, 'pauta', v.pauta, 'meet_link', case when v.meet then v.meet_link end) order by v.data, v.hora), '[]'::jsonb)
        from hub_visitas v where v.cliente_id = c.id and v.status = 'agendada' and v.data >= (now() at time zone 'America/Sao_Paulo')::date and v_gestor),
    'arquivos', case when v_gestor then (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'drive_id', f.drive_id, 'nome', f.nome, 'mime', f.mime, 'tamanho', f.tamanho, 'caminho', f.caminho, 'origem', f.origem, 'criado_em', f.criado_em, 'enviado_por', f.enviado_por) order by f.criado_em desc), '[]'::jsonb)
        from hub_arquivos f where f.cliente_id = c.id and f.portal) else '[]'::jsonb end
  );
end $$;

-- o cliente muda o andamento de uma tarefa dele
create or replace function hub_portal_tarefa(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare t hub_tarefas; a hub_cliente_acessos;
begin
  select * into t from hub_tarefas where id = p_id and portal and not rascunho;
  if t.id is null then raise exception 'Tarefa não encontrada.'; end if;
  select x.* into a from hub_cliente_acessos x join hub_clientes k on k.id = x.cliente_id where x.user_id = auth.uid() and x.cliente_id = t.cliente_id and x.ativo and not k.arquivado limit 1;
  if a.id is null then raise exception 'Sem acesso.'; end if;
  if t.status = 'cancelada' then raise exception 'Essa ação foi cancelada.'; end if;
  if t.lado <> 'cliente' then raise exception 'Essa ação está com a Lidera.'; end if;
  if a.nivel <> 'gestor' and t.resp_acesso is distinct from a.id then raise exception 'Sem acesso.'; end if;
  if p_status not in ('a_fazer','andamento','concluida') then raise exception 'Situação inválida.'; end if;
  update hub_tarefas set status = p_status, concluida_por_nome = case when p_status = 'concluida' then a.nome else null end where id = p_id;
end $$;

-- o cliente deixa um comentário numa tarefa
create or replace function hub_portal_nota(p_id uuid, p_texto text) returns void language plpgsql security definer set search_path = public as $$
declare t hub_tarefas; a hub_cliente_acessos;
begin
  if coalesce(btrim(p_texto), '') = '' then raise exception 'Escreva o comentário.'; end if;
  select * into t from hub_tarefas where id = p_id and portal and not rascunho;
  if t.id is null then raise exception 'Tarefa não encontrada.'; end if;
  select x.* into a from hub_cliente_acessos x join hub_clientes k on k.id = x.cliente_id where x.user_id = auth.uid() and x.cliente_id = t.cliente_id and x.ativo and not k.arquivado limit 1;
  if a.id is null then raise exception 'Sem acesso.'; end if;
  if a.nivel <> 'gestor' and t.resp_acesso is distinct from a.id then raise exception 'Sem acesso.'; end if;
  insert into hub_tarefa_notas(tarefa_id, autor_user, autor_nome, lado, texto) values (p_id, auth.uid(), a.nome, 'cliente', left(btrim(p_texto), 4000));
  insert into hub_atividade(cliente_id, tipo, ref, texto, por, por_nome, lado) values (t.cliente_id, 'tarefa_comentario', t.id, t.titulo, auth.uid(), a.nome, 'cliente');
end $$;

-- só para as funções de borda (service_role)
create or replace function hub_uid_por_email(p_email text) returns uuid language sql stable security definer set search_path = public, auth as $$
  select id from auth.users where lower(email) = lower(btrim(p_email)) limit 1;
$$;
revoke all on function hub_uid_por_email(text) from public, anon, authenticated;
grant execute on function hub_uid_por_email(text) to service_role;

grant execute on function hub_portal(uuid, boolean) to authenticated;
grant execute on function hub_portal_tarefa(uuid, text) to authenticated;
grant execute on function hub_portal_nota(uuid, text) to authenticated;
grant execute on function hub_cli_vincular_pagina(uuid, uuid) to authenticated;
grant execute on function hub_restrito() to authenticated;
grant execute on function hub_cli_pode(uuid) to authenticated;
grant execute on function hub_cli_edita(uuid) to authenticated;
revoke all on function hub_portal(uuid, boolean) from anon;
revoke all on function hub_portal_tarefa(uuid, text) from anon;
revoke all on function hub_portal_nota(uuid, text) from anon;

grant select, insert, update, delete on hub_clientes, hub_cliente_equipe, hub_cliente_acessos, hub_visitas, hub_tarefas, hub_tarefa_notas, hub_atividade to authenticated;
-- nos acessos do portal, a tela só altera estes campos; e-mail, conta, chave e validade só mudam pela função do servidor
revoke insert, update on hub_cliente_acessos from authenticated;
grant update (nome, telefone, cargo, nivel, ativo) on hub_cliente_acessos to authenticated;
grant usage, select on sequence hub_tarefa_notas_id_seq, hub_atividade_id_seq to authenticated;
revoke all on hub_clientes, hub_cliente_equipe, hub_cliente_acessos, hub_visitas, hub_tarefas, hub_tarefa_notas, hub_atividade from anon;

-- tempo real
do $$ declare t text; begin
  foreach t in array array['hub_tarefas','hub_visitas','hub_atividade','hub_clientes'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;
create table if not exists hub_cliente_pessoas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references hub_clientes(id) on delete cascade,
  nome text not null,
  cargo text not null default '',
  setor text not null default '',
  area text not null default '',
  perfil text not null default '',
  lider boolean not null default false,
  notas text not null default '',
  pagina_id uuid references hub_paginas(id) on delete set null,
  arquivo jsonb,
  ativo boolean not null default true,
  origem text not null default 'hub',
  criado_por uuid,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists hub_cliente_pessoas_cli on hub_cliente_pessoas(cliente_id);
alter table hub_cliente_pessoas enable row level security;
drop policy if exists hub_cli_pessoas_sel on hub_cliente_pessoas;
create policy hub_cli_pessoas_sel on hub_cliente_pessoas for select using (hub_cli_pode(cliente_id));
drop policy if exists hub_cli_pessoas_mod on hub_cliente_pessoas;
create policy hub_cli_pessoas_mod on hub_cliente_pessoas for all using (hub_cli_edita(cliente_id)) with check (hub_cli_edita(cliente_id));
grant select, insert, update, delete on hub_cliente_pessoas to authenticated;

-- ---------- agenda do Google por consultor ----------
-- Cada pessoa da equipe liga a própria conta do Google. O Hub cria nela uma agenda própria ("Lidera · Consultoria")
-- e grava ali as visitas marcadas em que a pessoa está escalada. O Hub não lê nem altera os outros compromissos.
-- Só a Edge Function (service_role) lê estas tabelas: o token do Google nunca chega ao navegador.
alter table hub_visitas add column if not exists duracao_min int;

create table if not exists hub_agenda_google (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  email          text not null default '',
  refresh_token  text not null,
  access_token   text,
  expira         bigint,
  calendario_id  text,
  ligado_em      timestamptz not null default now(),
  erro           text,
  erro_em        timestamptz
);
create table if not exists hub_agenda_eventos (
  visita_id      uuid not null,
  user_id        uuid not null references auth.users(id) on delete cascade,
  evento_id      text not null,
  calendario_id  text not null,
  marca          text not null default '',
  atualizado_em  timestamptz not null default now(),
  primary key (visita_id, user_id)
);
create index if not exists hub_agenda_eventos_user on hub_agenda_eventos(user_id);
alter table hub_agenda_google  enable row level security;
alter table hub_agenda_eventos enable row level security;
revoke all on hub_agenda_google, hub_agenda_eventos from anon, authenticated;

-- ---------- reunião pelo Google Meet ----------
-- Um evento por visita, na agenda de Consultorias da conta organizadora, com a equipe e o cliente convidados.
-- meet e meet_convidados são escolhas da tela; meet_link e meet_aviso quem escreve é a Edge Function hub-drive.
alter table hub_visitas add column if not exists meet boolean not null default false;
alter table hub_visitas add column if not exists meet_convidados text[] not null default '{}';
alter table hub_visitas add column if not exists meet_link text;
alter table hub_visitas add column if not exists meet_aviso text;
-- sem chave estrangeira de propósito: ao excluir a visita, a linha fica até o evento ser cancelado no Google
create table if not exists hub_meet_salas (
  visita_id      uuid primary key,
  calendario_id  text not null,
  evento_id      text not null,
  espaco         text,                       -- spaces/... do Meet: é por ele que a transcrição será ligada à visita
  link           text,
  marca          text not null default '',
  marca_convite  text not null default '',
  aviso          text,
  atualizado_em  timestamptz not null default now()
);
alter table hub_meet_salas enable row level security;
revoke all on hub_meet_salas from anon, authenticated;
-- transcrições já trazidas: a mesma não entra duas vezes, e a que a equipe apagou não volta sozinha
alter table hub_meet_salas add column if not exists lidas text[] not null default '{}';
alter table hub_meet_salas add column if not exists coleta_em timestamptz;

-- Reuniões que podem ter transcrição nova: começaram nos últimos 3 dias; depois da primeira transcrição, só até 6 h do fim
-- (a sala pode ter sido usada de novo no mesmo dia). Depois disso a busca é pela tela da visita.
create or replace function hub_meet_pendentes() returns setof uuid language sql stable security definer set search_path = public as $$
  select x.id from (
    select v.id, s.lidas, s.coleta_em, coalesce(v.duracao_min, 60) as dur,
           (v.data + (case when v.hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]' then left(v.hora, 5) else '00:00' end)::time) at time zone 'America/Sao_Paulo' as ini
      from hub_meet_salas s join hub_visitas v on v.id = s.visita_id
     where v.meet and v.status <> 'cancelada'
  ) x
  where x.ini <= now() and x.ini > now() - interval '3 days'
    and (cardinality(x.lidas) = 0 or x.ini + make_interval(mins => x.dur) > now() - interval '6 hours')
    and (x.coleta_em is null or x.coleta_em < now() - interval '8 minutes')
  order by x.coleta_em nulls first, x.ini limit 20;
$$;
revoke all on function hub_meet_pendentes() from public, anon, authenticated;
grant execute on function hub_meet_pendentes() to service_role;

-- Chamada a cada 10 minutos pelo agendador: só acorda a função hub-drive quando há reunião esperando.
-- A chave nasce no banco, em hub_config (que o navegador não lê), e não aparece aqui nem no agendamento.
insert into hub_config (chave, valor) values ('meet_cron', to_jsonb(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))) on conflict (chave) do nothing;
create or replace function hub_meet_coletar() returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from hub_meet_pendentes()) then return; end if;
  perform net.http_post(
    url := 'https://fvcbxorfstqqeewocxkf.supabase.co/functions/v1/hub-drive/meet/coletar',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hub-cron', (select valor #>> '{}' from hub_config where chave = 'meet_cron')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function hub_meet_coletar() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('hub_meet_10min', '*/10 * * * *', 'select public.hub_meet_coletar()');
  end if;
end $$;

-- ---------- gravações das visitas e a transcrição de cada trecho ----------
-- Um registro por trecho transcrito. No gravador do Hub cada trecho é um arquivo no Drive (pasta Gravações do cliente);
-- num áudio enviado inteiro, vários trechos apontam para o mesmo arquivo, cada um com a sua janela (inicio_s, dur_s).
-- A transcrição é material interno: só quem edita o cliente lê, e ela nunca entra no portal.
create table if not exists hub_visita_audios (
  id uuid primary key default gen_random_uuid(),
  visita_id uuid not null references hub_visitas(id) on delete cascade,
  cliente_id uuid not null references hub_clientes(id) on delete cascade,
  gravacao uuid not null,
  parte int not null default 1,
  inicio_s int not null default 0,
  dur_s int not null default 0,
  origem text not null default 'gravador' check (origem in ('gravador', 'arquivo')),
  nome text,
  mime text,
  bytes bigint not null default 0,
  drive_id text,
  status text not null default 'enviado' check (status in ('enviado', 'transcrevendo', 'pronto', 'erro')),
  texto text not null default '',
  erro text,
  modelo text,
  ia_arquivo text,
  ia_ate timestamptz,
  criado_por uuid,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (gravacao, parte)
);
create index if not exists hub_visita_audios_vis on hub_visita_audios(visita_id, criado_em);
drop trigger if exists trg_hub_visita_audios_touch on hub_visita_audios;
create trigger trg_hub_visita_audios_touch before insert or update on hub_visita_audios for each row execute function hub_touch2();
alter table hub_visita_audios enable row level security;
drop policy if exists hub_visita_audios_all on hub_visita_audios;
create policy hub_visita_audios_all on hub_visita_audios for all using (hub_cli_edita(cliente_id))
  with check (hub_cli_edita(cliente_id) and exists (select 1 from hub_visitas v where v.id = visita_id and v.cliente_id = hub_visita_audios.cliente_id));
grant select, insert, update, delete on hub_visita_audios to authenticated;
revoke all on hub_visita_audios from anon;
-- janela de um áudio longo lida direto do arquivo inteiro: a IA ouve "sobra_s" segundos além do fim, para não perder a fala da emenda
alter table hub_visita_audios add column if not exists sobra_s int not null default 0;
-- 'meet': transcrição trazida do Google Meet, já pronta e sem arquivo de áudio no Hub
alter table hub_visita_audios drop constraint if exists hub_visita_audios_origem_check;
alter table hub_visita_audios add constraint hub_visita_audios_origem_check check (origem in ('gravador', 'arquivo', 'meet'));
