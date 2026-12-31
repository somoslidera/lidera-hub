// hub-drive — ponte do Hub · by Lidera com o Google Drive da contato@
// Rotas (sufixo depois de /functions/v1/hub-drive):
//   POST /oauth/url        (admin)   → {url}  link de autorização do Google
//   GET  /oauth/callback             ← Google volta aqui com ?code&state; guarda o refresh token em hub_config
//   POST /status           (membro)  → {conectado,email,pasta,pasta_link}
//   POST /token            (membro)  → {t,exp}  token assinado p/ URLs de arquivo (<img>, <video>, <iframe>)
//   POST /upload           (editor)  multipart (file, pagina_id) ou JSON {pagina_id,nome,mime,dataB64} → arquivo
//   GET  /arquivo?id&modo=view|thumb|download&sz=w1200[&t=]   ← proxy do conteúdo
//   POST /apagar           (editor)  {drive_id}
//   POST /compartilhar     (admin)   {email, papel:'reader'|'writer'}
//   POST /pasta            (editor)  {pagina_id} → garante pasta da página, devolve link
// Consultoria:
//   upload aceita {cliente_id, caminho, portal, tarefa_id} no lugar de pagina_id (pasta Clientes/<cliente>/<caminho>)
//   POST /cliente/pasta    {cliente_id, caminho?}          → link da pasta no Drive
//   POST /cliente/mover    {drive_id, caminho}             → muda o arquivo de pasta
//   POST /acesso/criar     {cliente_id,nome,email,telefone,cargo,nivel} → acesso ao portal + link pessoal
//   POST /acesso/chave     {acesso_id}                     → renova o link pessoal
//   POST /acesso/remover   {acesso_id, apagar_conta}
//   POST /portal/entrar    (público) {chave}               → {email, token_hash} para entrar sem senha
//   POST /portal/token     (cliente) {cliente_id}          → token p/ abrir arquivos compartilhados
//   POST /portal/upload[/iniciar|/concluir] (cliente)      → envia arquivo para "Recebidos do cliente"
// Agenda do Google (uma conta por pessoa da equipe; o Hub só mexe na agenda que ele mesmo cria):
//   POST /agenda/url          (equipe) → {url}  link de autorização do Google (volta em /oauth/callback com state "ag.")
//   POST /agenda/status       (equipe) → {eu:{conectado,email,erro}, conectados:[user_id]}
//   POST /agenda/sync         (equipe) {visita_id} | {todas:true} | {orfaos:true} → cria, atualiza ou remove os eventos
//   POST /agenda/desconectar  (equipe) {apagar} → esquece a conta; com apagar, remove a agenda criada pelo Hub
// Google Meet (uma conta organizadora; a regra está em meet.ts; /agenda/sync também cuida dele):
//   POST /meet/url            (admin)  → {url}  link de autorização (volta em /oauth/callback com state "mt.")
//   POST /meet/status         (equipe) → {conectado,email,agenda_id,agenda}
//   POST /meet/agendas        (admin)  → {agendas:[{id,nome}]}  agendas em que a conta pode escrever
//   POST /meet/agenda         (admin)  {id} → escolhe a agenda das reuniões
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { limparEmails, sincronizar, type Resp, type Sala } from "./meet.ts";
import { coletar } from "./transcricao.ts";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const GID = Deno.env.get("GOOGLE_CLIENT_ID") || "";
const GSEC = Deno.env.get("GOOGLE_CLIENT_SECRET") || "";
const SIGN = Deno.env.get("HUB_SIGN") || SRK;
const APP_URL = Deno.env.get("HUB_APP_URL") || "https://somoslidera.github.io/lidera-hub/";
const ROOT_NAME = "Lidera Hub";
const SCOPE = "https://www.googleapis.com/auth/drive.file";

const admin = createClient(SB_URL, SRK, { auth: { persistSession: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (b: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json", ...extra } });
const erro = (msg: string, status = 400) => json({ erro: msg }, status);

// ---------- auth ----------
type Quem = { uid: string; email: string; papel: "admin" | "editor" | "consultor" | "leitor" };
async function quem(req: Request, tokenQuery?: string | null): Promise<Quem | null> {
  const h = req.headers.get("Authorization") || "";
  const jwt = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (jwt && jwt !== ANON) {
    const anon = createClient(SB_URL, ANON, { auth: { persistSession: false } });
    const { data } = await anon.auth.getUser(jwt);
    if (data?.user) return await papelDe(data.user.id, data.user.email || "");
  }
  if (tokenQuery) {
    const v = await verificar(tokenQuery);
    if (v) return v.uid.startsWith("p:") ? { uid: v.uid, email: "", papel: "leitor" } : await papelDe(v.uid, "");
  }
  return null;
}
async function papelDe(uid: string, email: string): Promise<Quem | null> {
  const { data: p } = await admin.from("perfis").select("papel").eq("id", uid).maybeSingle();
  if (p?.papel === "admin") return { uid, email, papel: "admin" };
  const { data: m } = await admin.from("hub_membros").select("papel").eq("user_id", uid).maybeSingle();
  if (m) return { uid, email, papel: m.papel };
  return null;
}
const edita = (q: Quem | null) => !!q && (q.papel === "admin" || q.papel === "editor");
async function naEquipe(uid: string, clienteId: string) {
  const { data } = await admin.from("hub_cliente_equipe").select("user_id").eq("cliente_id", clienteId).eq("user_id", uid).maybeSingle();
  return !!data;
}
// pode mexer nos arquivos e acessos deste cliente? (admin e editor sempre; consultor só se está na equipe)
async function podeCli(q: Quem | null, clienteId: string) {
  if (!q || !/^[0-9a-f-]{36}$/i.test(clienteId || "")) return false;
  if (q.papel === "admin" || q.papel === "editor") return true;
  if (q.papel === "consultor") return await naEquipe(q.uid, clienteId);
  return false;
}
async function podePag(q: Quem | null, paginaId: string) {
  if (edita(q)) return true;
  if (!q || q.papel !== "consultor" || !paginaId) return false;
  const { data: p } = await admin.from("hub_paginas").select("cliente_id").eq("id", paginaId).maybeSingle();
  return !!p?.cliente_id && (await naEquipe(q.uid, p.cliente_id));
}
// pessoa do cliente logada no portal
async function quemPortal(req: Request, clienteId?: string) {
  const h = req.headers.get("Authorization") || "";
  const jwt = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!jwt || jwt === ANON) return null;
  const anon = createClient(SB_URL, ANON, { auth: { persistSession: false } });
  const { data } = await anon.auth.getUser(jwt);
  if (!data?.user) return null;
  let qy = admin.from("hub_cliente_acessos").select("*").eq("user_id", data.user.id).eq("ativo", true);
  if (clienteId && /^[0-9a-f-]{36}$/i.test(clienteId)) qy = qy.eq("cliente_id", clienteId);
  const { data: l } = await qy.order("ultimo_acesso", { ascending: false, nullsFirst: false }).limit(20);
  for (const a of l || []) {
    const { data: c } = await admin.from("hub_clientes").select("arquivado").eq("id", a.cliente_id).maybeSingle();
    if (c && !c.arquivado) return a;
  }
  return null;
}
async function portalPodeArquivo(acessoId: string, driveId: string) {
  const { data: a } = await admin.from("hub_cliente_acessos").select("id,cliente_id,nivel,ativo").eq("id", acessoId).maybeSingle();
  if (!a || !a.ativo) return false;
  const { data: f } = await admin.from("hub_arquivos").select("cliente_id,portal,tarefa_id").eq("drive_id", driveId).maybeSingle();
  if (!f || f.cliente_id !== a.cliente_id || !f.portal) return false;
  const { data: c } = await admin.from("hub_clientes").select("arquivado").eq("id", a.cliente_id).maybeSingle();
  if (!c || c.arquivado) return false;
  if (a.nivel === "gestor") return true;
  if (!f.tarefa_id) return false;
  const { data: t } = await admin.from("hub_tarefas").select("resp_acesso").eq("id", f.tarefa_id).maybeSingle();
  return !!t && t.resp_acesso === a.id;
}
async function consultorPodeArquivo(q: Quem, driveId: string) {
  const { data: f } = await admin.from("hub_arquivos").select("cliente_id,pagina_id").eq("drive_id", driveId).maybeSingle();
  if (!f) return false;
  if (f.cliente_id) return await naEquipe(q.uid, f.cliente_id);
  return !!f.pagina_id && (await podePag(q, f.pagina_id));
}
// a entrada sem senha só vale para conta criada pelo portal, que não é da equipe nem usuária do Flow
async function contaSoDoPortal(uid: string): Promise<{ email: string } | null> {
  const { data } = await admin.auth.admin.getUserById(uid);
  const u = data?.user;
  if (!u || !u.email || u.user_metadata?.portal_hub !== true) return null;
  const { data: m } = await admin.from("hub_membros").select("user_id").eq("user_id", uid).maybeSingle();
  if (m) return null;
  const { data: p } = await admin.from("perfis").select("papel,org_id").eq("id", uid).maybeSingle();
  if (p && (p.org_id || p.papel === "admin" || p.papel === "consultor")) return null;
  return { email: u.email };
}
const adminDoFlow = async (uid: string) => (await admin.from("perfis").select("papel").eq("id", uid).maybeSingle()).data?.papel === "admin";
async function contaDoFlow(uid: string) {
  const { data: p } = await admin.from("perfis").select("papel,org_id").eq("id", uid).maybeSingle();
  return !!p && (!!p.org_id || p.papel === "admin" || p.papel === "consultor");
}
function chaveNova() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const limpaCaminho = (s: unknown) => String(s || "").split("/").map((x) => nomeSeguro(x.trim())).filter((x) => x && x !== "Sem título").join("/");

// token assinado p/ URLs de arquivo: base64url(uid.exp).hmac
async function hmac(s: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SIGN), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(s));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function assinar(uid: string, horas = 12) {
  const exp = Math.floor(Date.now() / 1000) + horas * 3600;
  const corpo = `${uid}.${exp}`;
  return { t: `${btoa(corpo).replace(/=+$/, "")}.${await hmac(corpo)}`, exp };
}
async function verificar(t: string) {
  const [b, sig] = t.split(".");
  if (!b || !sig) return null;
  let corpo = "";
  try { corpo = atob(b); } catch { return null; }
  if ((await hmac(corpo)) !== sig) return null;
  const i = corpo.lastIndexOf(".");
  const uid = corpo.slice(0, i), exp = Number(corpo.slice(i + 1));
  if (i < 1 || !Number.isFinite(exp) || exp < Date.now() / 1000) return null;
  if (!/^(p:)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uid)) return null;
  return { uid };
}

// ---------- config ----------
async function cfg(chave: string) {
  const { data } = await admin.from("hub_config").select("valor").eq("chave", chave).maybeSingle();
  return data?.valor || null;
}
async function cfgSet(chave: string, valor: unknown) {
  await admin.from("hub_config").upsert({ chave, valor, atualizado_em: new Date().toISOString() });
}

// ---------- google ----------
async function accessToken(): Promise<string> {
  const g = await cfg("google");
  if (!g?.refresh_token) throw new Error("Google Drive não conectado. Peça para um administrador conectar em Configurações.");
  if (g.access_token && g.expira && g.expira > Date.now() / 1000 + 60) return g.access_token;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: GID, client_secret: GSEC, refresh_token: g.refresh_token, grant_type: "refresh_token" }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("Falha ao renovar o acesso ao Google: " + (j.error_description || j.error || r.status));
  await cfgSet("google", { ...g, access_token: j.access_token, expira: Math.floor(Date.now() / 1000) + (j.expires_in || 3600) });
  return j.access_token;
}
async function gapi(path: string, init: RequestInit = {}, raw = false) {
  const tk = await accessToken();
  const r = await fetch(path.startsWith("http") ? path : "https://www.googleapis.com/drive/v3/" + path, {
    ...init,
    headers: { ...(init.headers || {}), Authorization: "Bearer " + tk },
  });
  if (raw) return r;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Google Drive: " + (j.error?.message || r.status));
  return j;
}
async function pastaRaiz(): Promise<string> {
  const g = (await cfg("google")) || {};
  if (g.pasta_id) {
    const ok = await gapi(`files/${g.pasta_id}?fields=id,trashed`, {}, true);
    if (ok.ok) { const j = await ok.json(); if (!j.trashed) return g.pasta_id; }
  }
  const q = encodeURIComponent(`name = '${ROOT_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and 'root' in parents`);
  const lista = await gapi(`files?q=${q}&fields=files(id,name)`);
  let id = lista.files?.[0]?.id;
  if (!id) {
    const f = await gapi("files?fields=id", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: ROOT_NAME, mimeType: "application/vnd.google-apps.folder" }) });
    id = f.id;
  }
  await cfgSet("google", { ...(await cfg("google")), pasta_id: id });
  return id;
}
function nomeSeguro(s: string) { return (s || "Sem título").replace(/[\\/:*?"<>|]/g, "-").slice(0, 80); }
async function pastaDaPagina(paginaId: string): Promise<string> {
  const { data: p } = await admin.from("hub_paginas").select("id,titulo,drive_pasta").eq("id", paginaId).maybeSingle();
  if (!p) throw new Error("Página não encontrada.");
  if (p.drive_pasta) {
    const ok = await gapi(`files/${p.drive_pasta}?fields=id,trashed`, {}, true);
    if (ok.ok) { const j = await ok.json(); if (!j.trashed) return p.drive_pasta; }
    else if (ok.status !== 404) throw new Error("Google Drive não respondeu agora (" + ok.status + "). Tente de novo em instantes.");
  }
  const raiz = await pastaRaiz();
  const f = await gapi("files?fields=id", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: nomeSeguro(p.titulo), mimeType: "application/vnd.google-apps.folder", parents: [raiz] }) });
  await admin.from("hub_paginas").update({ drive_pasta: f.id }).eq("id", paginaId);
  return f.id;
}
async function subpasta(pai: string, nome: string): Promise<string> {
  const q = encodeURIComponent(`name = '${nome.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and '${pai}' in parents`);
  const lista = await gapi(`files?q=${q}&fields=files(id,name)`);
  if (lista.files?.[0]?.id) return lista.files[0].id;
  const f = await gapi("files?fields=id", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: nome, mimeType: "application/vnd.google-apps.folder", parents: [pai] }) });
  return f.id;
}
async function pastaCaminho(paginaId: string, caminho: string): Promise<string> {
  let atual = await pastaDaPagina(paginaId);
  for (const parte of String(caminho || "").split("/").map((x) => nomeSeguro(x.trim())).filter(Boolean)) atual = await subpasta(atual, parte);
  return atual;
}
async function pastaDoCliente(clienteId: string): Promise<string> {
  const { data: c } = await admin.from("hub_clientes").select("id,nome,drive_pasta").eq("id", clienteId).maybeSingle();
  if (!c) throw new Error("Cliente não encontrado.");
  if (c.drive_pasta) {
    const ok = await gapi(`files/${c.drive_pasta}?fields=id,trashed`, {}, true);
    if (ok.ok) { const j = await ok.json(); if (!j.trashed) return c.drive_pasta; }
  }
  const clientes = await subpasta(await pastaRaiz(), "Clientes");
  const id = await subpasta(clientes, nomeSeguro(c.nome));
  await admin.from("hub_clientes").update({ drive_pasta: id }).eq("id", clienteId);
  return id;
}
async function pastaClienteCaminho(clienteId: string, caminho: string): Promise<string> {
  let atual = await pastaDoCliente(clienteId);
  for (const parte of limpaCaminho(caminho).split("/").filter(Boolean)) atual = await subpasta(atual, parte);
  return atual;
}
const sim = (v: unknown) => v === true || v === "true" || v === "1" || v === 1;
// para onde vai o arquivo e o que gravar em hub_arquivos (texto = erro)
async function destino(q: Quem, b: Record<string, unknown>): Promise<{ pasta: string; linha: Record<string, unknown> } | string> {
  const cli = String(b.cliente_id || "");
  if (cli) {
    if (!(await podeCli(q, cli))) return "Sem permissão neste cliente.";
    const caminho = limpaCaminho(b.caminho);
    return { pasta: await pastaClienteCaminho(cli, caminho), linha: { pagina_id: null, cliente_id: cli, caminho, portal: sim(b.portal), tarefa_id: b.tarefa_id || null, origem: "lidera" } };
  }
  const pag = String(b.pagina_id || "");
  if (!pag) return "pagina_id ausente.";
  if (!(await podePag(q, pag))) return "Sem permissão para enviar arquivos.";
  const pastaId = String(b.pasta_id || "");
  return { pasta: /^[\w-]+$/.test(pastaId) ? pastaId : await pastaDaPagina(pag), linha: { pagina_id: pag } };
}
async function destinoPortal(a: Record<string, any>, b: Record<string, unknown>): Promise<{ pasta: string; linha: Record<string, unknown> } | string> {
  let tarefa: string | null = null;
  if (b.tarefa_id) {
    const { data: t } = await admin.from("hub_tarefas").select("id,cliente_id,resp_acesso,portal,rascunho").eq("id", String(b.tarefa_id)).maybeSingle();
    if (!t || t.cliente_id !== a.cliente_id || !t.portal || t.rascunho) return "Tarefa não encontrada.";
    if (a.nivel !== "gestor" && t.resp_acesso !== a.id) return "Sem acesso a essa tarefa.";
    tarefa = t.id;
  } else if (a.nivel !== "gestor") return "Sem permissão para enviar arquivos.";
  const caminho = "Recebidos do cliente";
  return { pasta: await pastaClienteCaminho(a.cliente_id, caminho), linha: { pagina_id: null, cliente_id: a.cliente_id, caminho, portal: true, tarefa_id: tarefa, origem: "cliente", enviado_por: a.nome } };
}
async function lerEnvio(req: Request) {
  const ct = req.headers.get("content-type") || "";
  if (ct.includes("multipart/form-data")) {
    const fd = await req.formData();
    const f = fd.get("file");
    if (!(f instanceof File)) return null;
    const b: Record<string, unknown> = {};
    for (const [k, v] of fd.entries()) if (typeof v === "string") b[k] = v;
    return { b, nome: String(fd.get("nome") || f.name || "arquivo"), mime: f.type || "application/octet-stream", bytes: new Uint8Array(await f.arrayBuffer()) };
  }
  const b = await req.json();
  if (!b.dataB64) return null;
  const bin = atob(b.dataB64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { b, nome: b.nome || "arquivo", mime: b.mime || "application/octet-stream", bytes };
}
async function gravarArquivo(f: Record<string, any>, pasta: string, linha: Record<string, unknown>, uid: string, tamanho: number) {
  const { data: row, error: errG } = await admin.from("hub_arquivos").upsert({ ...linha, drive_id: f.id, nome: f.name, mime: f.mimeType, tamanho: +(f.size || tamanho || 0), link: f.webViewLink || null, pasta_id: pasta, criado_por: uid }, { onConflict: "drive_id" }).select().single();
  if (errG || !row) throw new Error("O arquivo subiu para o Drive, mas não deu para registrar no Hub: " + (errG?.message || "sem resposta"));
  return { id: row?.id, drive_id: f.id, nome: f.name, mime: f.mimeType, tamanho: +(f.size || tamanho || 0), link: f.webViewLink, tem_thumb: !!f.thumbnailLink, caminho: row?.caminho || "", portal: !!row?.portal, cliente_id: row?.cliente_id || null, origem: row?.origem || "lidera", criado_em: row?.criado_em, tarefa_id: row?.tarefa_id || null };
}
async function abrirSessao(req: Request, pasta: string, nome: string, mime: string, tamanho: number) {
  const origem = req.headers.get("Origin") || "";
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,webViewLink,thumbnailLink", {
    method: "POST",
    headers: { Authorization: "Bearer " + (await accessToken()), "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": mime || "application/octet-stream", ...(tamanho ? { "X-Upload-Content-Length": String(tamanho) } : {}), ...(origem ? { Origin: origem } : {}) },
    body: JSON.stringify({ name: nome, parents: [pasta] }),
  });
  if (!r.ok) throw new Error("Google não abriu a sessão de envio: " + (await r.text()).slice(0, 300));
  return r.headers.get("Location");
}
async function enviar(pasta: string, nome: string, mime: string, bytes: Uint8Array) {
  const meta = JSON.stringify({ name: nome, parents: [pasta] });
  const limite = "hub" + crypto.randomUUID().replace(/-/g, "");
  const enc = new TextEncoder();
  const head = enc.encode(`--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${limite}\r\nContent-Type: ${mime || "application/octet-stream"}\r\n\r\n`);
  const tail = enc.encode(`\r\n--${limite}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0); body.set(bytes, head.length); body.set(tail, head.length + bytes.length);
  return await gapi("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,thumbnailLink,iconLink", {
    method: "POST", headers: { "Content-Type": `multipart/related; boundary=${limite}` }, body,
  });
}

// ---------- agenda do Google (uma conta por pessoa da equipe) ----------
// Escopo calendar.app.created: o Hub cria uma agenda própria na conta da pessoa e só enxerga e altera essa agenda.
const AG_SCOPE = "openid email https://www.googleapis.com/auth/calendar.app.created";
const AG_NOME = "Lidera · Consultoria";
const AG_TZ = "America/Sao_Paulo";
const AG_TIPO: Record<string, string> = { visita: "Visita", online: "Reunião on-line", conversa: "Conversa", treinamento: "Treinamento", outro: "Encontro" };
const AG_DUR: Record<string, number> = { visita: 120, online: 60, conversa: 60, treinamento: 180, outro: 60 };
// deno-lint-ignore no-explicit-any
type Ag = any;
const b64u = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uLer = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));
const appBase = () => APP_URL.replace(/[?#].*$/, "");
const voltar = (cod: string) => Response.redirect(appBase() + "?agenda=" + cod, 302);

async function agEstado(uid: string, tipo = "ag") {
  const corpo = `${tipo}|${uid}|${Math.floor(Date.now() / 1000) + 900}`;
  return `${tipo}.${b64u(corpo)}.${await hmac(corpo)}`;
}
async function agEstadoLer(state: string, tipo = "ag"): Promise<string | null> {
  const p = state.split(".");
  if (p.length !== 3 || p[0] !== tipo) return null;
  let corpo = "";
  try { corpo = b64uLer(p[1]); } catch { return null; }
  if ((await hmac(corpo)) !== p[2]) return null;
  const [k, uid, exp] = corpo.split("|");
  if (k !== tipo || +exp < Date.now() / 1000 || !/^[0-9a-f-]{36}$/i.test(uid || "")) return null;
  return uid;
}
async function agToken(a: Ag): Promise<string> {
  if (a.access_token && a.expira && a.expira > Date.now() / 1000 + 60) return a.access_token;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: GID, client_secret: GSEC, refresh_token: a.refresh_token, grant_type: "refresh_token" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) {
    const msg = j.error === "invalid_grant" ? "A autorização do Google venceu ou foi retirada. Conecte a agenda de novo." : "Não deu para renovar o acesso ao Google (" + (j.error || r.status) + ").";
    await admin.from("hub_agenda_google").update({ erro: msg, erro_em: new Date().toISOString() }).eq("user_id", a.user_id);
    throw new Error(msg);
  }
  a.access_token = j.access_token; a.expira = Math.floor(Date.now() / 1000) + (j.expires_in || 3600);
  await admin.from("hub_agenda_google").update({ access_token: a.access_token, expira: a.expira, erro: null, erro_em: null }).eq("user_id", a.user_id);
  return a.access_token;
}
async function agApi(a: Ag, path: string, init: RequestInit = {}) {
  const tk = await agToken(a);
  const r = await fetch("https://www.googleapis.com/calendar/v3/" + path, { ...init, headers: { Authorization: "Bearer " + tk, ...(init.body ? { "Content-Type": "application/json" } : {}) } });
  // deno-lint-ignore no-explicit-any
  let j: any = {};
  if (r.status !== 204) j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}
// deno-lint-ignore no-explicit-any
function agErro(r: { status: number; j: any }) {
  const m = String(r.j?.error?.message || "");
  const motivo = String(r.j?.error?.errors?.[0]?.reason || r.j?.error?.status || "");
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(motivo) || /has not been used in project|is disabled/i.test(m)) return "A API do Google Agenda ainda não está ativada no projeto Google da Lidera.";
  if (/insufficient/i.test(motivo + m)) return "O Google não liberou a permissão de agenda. Conecte de novo e marque a caixa da agenda.";
  return "Google Agenda: " + (m || r.status);
}
const calUrl = (id: string) => "calendars/" + encodeURIComponent(id);
async function agCalendario(a: Ag, refazer = false): Promise<string> {
  if (a.calendario_id && !refazer) return a.calendario_id;
  const c = await agApi(a, "calendars", { method: "POST", body: JSON.stringify({ summary: AG_NOME, description: "Visitas e encontros marcados no Hub da Lidera. Esta agenda é preenchida sozinha: para mudar uma visita, altere no Hub.", timeZone: AG_TZ }) });
  if (!c.ok || !c.j.id) throw new Error(agErro(c));
  a.calendario_id = c.j.id;
  await admin.from("hub_agenda_google").update({ calendario_id: c.j.id }).eq("user_id", a.user_id);
  await admin.from("hub_agenda_eventos").delete().eq("user_id", a.user_id).neq("calendario_id", c.j.id);
  try { await agApi(a, "users/me/calendarList/" + encodeURIComponent(c.j.id) + "?colorRgbFormat=true", { method: "PATCH", body: JSON.stringify({ backgroundColor: "#1a2b6b", foregroundColor: "#ffffff", selected: true }) }); } catch { /* cor é enfeite */ }
  return c.j.id;
}
async function sha(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const maisMin = (data: string, hora: string, min: number) => {
  const [y, m, d] = data.split("-").map(Number), [hh, mm] = hora.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) + min * 60000).toISOString().slice(0, 19);
};
// deno-lint-ignore no-explicit-any
function agEvento(v: any, cli: any) {
  const tit = String(v.titulo || "").trim();
  const link = appBase() + "#v/" + v.id;
  const linhas: string[] = [];
  if (String(v.pauta || "").trim()) linhas.push("Pauta:\n" + String(v.pauta).trim());
  if (v.foco) linhas.push("Com: " + v.foco);
  if (v.participantes) linhas.push("Participantes: " + v.participantes);
  linhas.push("Abrir no Hub: " + link);
  const local = String(v.local || "").trim() || (v.tipo === "online" ? "" : String(cli?.dados?.endereco || cli?.cidade || "").trim());
  // deno-lint-ignore no-explicit-any
  const ev: any = {
    summary: `${AG_TIPO[v.tipo] || "Encontro"} · ${cli?.nome || "Cliente"}` + (tit ? ": " + tit : ""),
    description: linhas.join("\n\n"), location: local, status: "confirmed", transparency: "opaque",
    source: { title: "Hub · by Lidera", url: link }, extendedProperties: { private: { hub_visita: v.id } },
  };
  const hora = /^\d{2}:\d{2}/.test(String(v.hora || "")) ? String(v.hora).slice(0, 5) : "";
  if (hora) {
    const dur = Math.min(Math.max(+v.duracao_min || AG_DUR[v.tipo] || 60, 15), 720);
    ev.start = { dateTime: `${v.data}T${hora}:00`, timeZone: AG_TZ };
    ev.end = { dateTime: maisMin(v.data, hora, dur), timeZone: AG_TZ };
    ev.reminders = { useDefault: false, overrides: [{ method: "popup", minutes: 60 }, { method: "popup", minutes: 1440 }] };
  } else {
    ev.start = { date: v.data };
    ev.end = { date: maisMin(v.data, "00:00", 1440).slice(0, 10) };
    ev.reminders = { useDefault: false, overrides: [{ method: "popup", minutes: 900 }] }; // 9h da véspera
  }
  return ev;
}
type AgRes = { criados: number; atualizados: number; removidos: number; erros: string[]; quem: string[] };
const agVazio = (): AgRes => ({ criados: 0, atualizados: 0, removidos: 0, erros: [], quem: [] });
const agSoma = (a: AgRes, b: AgRes) => { a.criados += b.criados; a.atualizados += b.atualizados; a.removidos += b.removidos; for (const e of b.erros) if (!a.erros.includes(e)) a.erros.push(e); for (const u of b.quem) if (!a.quem.includes(u)) a.quem.push(u); return a; };
// Deixa os eventos de UMA visita iguais ao que está no Hub. soUser limita a uma pessoa.
async function agSyncVisita(visitaId: string, soUser?: string): Promise<AgRes> {
  const res = agVazio();
  const { data: v } = await admin.from("hub_visitas").select("id,cliente_id,data,hora,duracao_min,tipo,titulo,foco,local,participantes,consultores,status,pauta,meet").eq("id", visitaId).maybeSingle();
  // com o Google Meet, a equipe já é convidada no evento único: o evento individual sairia em dobro
  const noMeet = !!v?.meet && !!(await admin.from("hub_meet_salas").select("visita_id").eq("visita_id", visitaId).maybeSingle()).data;
  let qm = admin.from("hub_agenda_eventos").select("*").eq("visita_id", visitaId);
  if (soUser) qm = qm.eq("user_id", soUser);
  const maps = (await qm).data || [];
  const vale = !!v && v.status !== "cancelada" && !noMeet;
  const querem: string[] = vale ? (v!.consultores || []) : [];
  let alvo = [...new Set<string>([...querem, ...maps.map((m: Ag) => m.user_id)])];
  if (soUser) alvo = alvo.filter((u) => u === soUser);
  if (!alvo.length) return res;
  const contas = (await admin.from("hub_agenda_google").select("*").in("user_id", alvo)).data || [];
  if (!contas.length && !maps.length) return res;
  const cli = vale ? (await admin.from("hub_clientes").select("nome,cidade,dados").eq("id", v!.cliente_id).maybeSingle()).data : null;
  for (const uid of alvo) {
    const a = contas.find((x: Ag) => x.user_id === uid), m = maps.find((x: Ag) => x.user_id === uid);
    const tirar = () => admin.from("hub_agenda_eventos").delete().eq("visita_id", visitaId).eq("user_id", uid);
    try {
      if (!a) { if (m) await tirar(); continue; }
      if (!querem.includes(uid)) {
        if (m) { const r = await agApi(a, `${calUrl(m.calendario_id)}/events/${m.evento_id}`, { method: "DELETE" }); if (!r.ok && ![404, 410].includes(r.status)) throw new Error(agErro(r)); await tirar(); res.removidos++; }
        continue;
      }
      if (!m && v!.status !== "agendada") continue; // visita registrada depois de acontecer não entra na agenda
      const ev = agEvento(v, cli), marca = await sha(JSON.stringify(ev)), corpo = JSON.stringify(ev);
      if (m && m.marca === marca && m.calendario_id === a.calendario_id) { res.quem.push(uid); continue; }
      let cal = await agCalendario(a);
      if (m && m.calendario_id === cal) {
        const r = await agApi(a, `${calUrl(cal)}/events/${m.evento_id}`, { method: "PUT", body: corpo });
        if (r.ok) { await admin.from("hub_agenda_eventos").update({ marca, atualizado_em: new Date().toISOString() }).eq("visita_id", visitaId).eq("user_id", uid); res.atualizados++; res.quem.push(uid); continue; }
        if (![404, 410].includes(r.status)) throw new Error(agErro(r)); // só evento apagado no Google vira evento novo
      }
      let r = await agApi(a, `${calUrl(cal)}/events`, { method: "POST", body: corpo });
      if (r.status === 404) { cal = await agCalendario(a, true); r = await agApi(a, `${calUrl(cal)}/events`, { method: "POST", body: corpo }); } // a pessoa apagou a agenda: cria outra
      if (!r.ok || !r.j.id) throw new Error(agErro(r));
      await admin.from("hub_agenda_eventos").upsert({ visita_id: visitaId, user_id: uid, evento_id: r.j.id, calendario_id: cal, marca, atualizado_em: new Date().toISOString() });
      if (m) res.atualizados++; else res.criados++;
      res.quem.push(uid);
    } catch (e) {
      const msg = (e as Error).message || String(e);
      if (!res.erros.includes(msg)) res.erros.push(msg);
    }
  }
  return res;
}
// Confere tudo de UMA pessoa: visitas marcadas daqui para a frente e eventos que sobraram.
async function agSyncTudo(uid: string): Promise<AgRes> {
  const res = agVazio();
  const hoje = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const vs = (await admin.from("hub_visitas").select("id").eq("status", "agendada").gte("data", hoje).contains("consultores", [uid]).limit(400)).data || [];
  const ms = (await admin.from("hub_agenda_eventos").select("visita_id").eq("user_id", uid).limit(2000)).data || [];
  const ids = new Set<string>(vs.map((x: Ag) => x.id));
  const mids = ms.map((x: Ag) => x.visita_id);
  if (mids.length) {
    const ex = (await admin.from("hub_visitas").select("id,data,status,consultores").in("id", mids)).data || [];
    for (const id of mids) {
      const x = ex.find((y: Ag) => y.id === id);
      if (!x || x.status === "cancelada" || !(x.consultores || []).includes(uid) || x.data >= hoje) ids.add(id);
    }
  }
  for (const id of ids) agSoma(res, await agSyncVisita(id, uid));
  return res;
}
// Eventos de visitas que não existem mais (cliente excluído, por exemplo).
async function agOrfaos(): Promise<AgRes> {
  const res = agVazio();
  const ms = (await admin.from("hub_agenda_eventos").select("visita_id").limit(3000)).data || [];
  const salas = (await admin.from("hub_meet_salas").select("visita_id").limit(3000)).data || [];
  const mids = [...new Set<string>([...ms, ...salas].map((x: Ag) => x.visita_id))];
  if (!mids.length) return res;
  const ex = new Set<string>(((await admin.from("hub_visitas").select("id").in("id", mids)).data || []).map((x: Ag) => x.id));
  for (const id of mids) {
    if (ex.has(id)) continue;
    const m = await mtSyncVisita(id);
    if (m?.erro) res.erros.push(m.erro);
    agSoma(res, await agSyncVisita(id));
  }
  return res;
}

// ---------- reunião pelo Google Meet (uma conta organizadora, um evento por visita) ----------
const MT_LER = "https://www.googleapis.com/auth/meetings.space.readonly"; // ler as transcrições; quem conectou antes dela existir continua marcando reuniões
const MT_SCOPES = ["https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.calendarlist.readonly", "https://www.googleapis.com/auth/meetings.space.settings", MT_LER];
const mtLe = (c: Ag) => !!c?.refresh_token && (c.escopos || []).includes(MT_LER);
async function mtToken(): Promise<string> {
  const c = (await cfg("meet")) || {};
  if (!c.refresh_token) throw new Error("O Google Meet ainda não foi conectado. Um administrador conecta em Configurações.");
  if (c.access_token && c.expira > Date.now() / 1000 + 60) return c.access_token;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: GID, client_secret: GSEC, refresh_token: c.refresh_token, grant_type: "refresh_token" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) throw new Error(j.error === "invalid_grant" ? "A autorização do Google Meet venceu ou foi retirada. Um administrador precisa conectar de novo." : "Não deu para renovar o acesso ao Google Meet (" + (j.error || r.status) + ").");
  await cfgSet("meet", { ...c, access_token: j.access_token, expira: Math.floor(Date.now() / 1000) + (j.expires_in || 3600) });
  return j.access_token;
}
const mtPonte = (base: string) => async (path: string, init: RequestInit = {}): Promise<Resp> => {
  const r = await fetch(base + path, { ...init, headers: { Authorization: "Bearer " + (await mtToken()), ...(init.body ? { "Content-Type": "application/json" } : {}) } });
  return { ok: r.ok, status: r.status, j: r.status === 204 ? {} : await r.json().catch(() => ({})) };
};
const mtAgenda = mtPonte("https://www.googleapis.com/calendar/v3/"), mtMeet = mtPonte("https://meet.googleapis.com/v2/");
async function mtEquipe(uids: string[]): Promise<string[]> {
  if (!uids.length) return [];
  const ms = (await admin.from("hub_membros").select("user_id,email,google_email").in("user_id", uids)).data || [];
  const out: string[] = [];
  for (const uid of uids) {
    const m = ms.find((x: Ag) => x.user_id === uid);
    const e = m?.google_email || m?.email || (await admin.auth.admin.getUserById(uid)).data?.user?.email; // administrador do Flow pode não estar em hub_membros
    if (e) out.push(e);
  }
  return out;
}
type MtRes = { acao: string; avisou: boolean; link: string | null; aviso: string | null; erro?: string };
async function mtSyncVisita(visitaId: string): Promise<MtRes | null> {
  const { data: v } = await admin.from("hub_visitas").select("id,cliente_id,data,hora,duracao_min,tipo,titulo,local,consultores,status,pauta,meet,meet_convidados,meet_link,meet_aviso").eq("id", visitaId).maybeSingle();
  const { data: sala } = await admin.from("hub_meet_salas").select("calendario_id,evento_id,espaco,link,marca,marca_convite,aviso").eq("visita_id", visitaId).maybeSingle();
  if (!sala && !v?.meet) return null;
  const anotar = async (link: string | null, aviso: string | null) => {
    if (v && (v.meet_link !== link || v.meet_aviso !== aviso)) await admin.from("hub_visitas").update({ meet_link: link, meet_aviso: aviso }).eq("id", visitaId);
  };
  try {
    const c = (await cfg("meet")) || {};
    if (!sala && !c.calendario_id) throw new Error("Falta escolher a agenda das reuniões em Configurações, Google Meet.");
    const cli = v ? (await admin.from("hub_clientes").select("nome").eq("id", v.cliente_id).maybeSingle()).data : null;
    const emails = v?.meet ? limparEmails([...(await mtEquipe(v.consultores || [])), ...(v.meet_convidados || [])]) : [];
    const s = await sincronizar({ visita: v, cliente: cli?.nome || "", emails, sala: sala as Sala | null, calendario_id: c.calendario_id || "" }, { agenda: mtAgenda, meet: mtMeet });
    if (s.sala) {
      if (s.acao !== "nada") {
        const { error } = await admin.from("hub_meet_salas").upsert({ visita_id: visitaId, ...s.sala, atualizado_em: new Date().toISOString() });
        if (error) throw new Error("A reunião foi criada no Google, mas o Hub não conseguiu guardar o registro. Tente de novo.");
      }
    } else if (sala) await admin.from("hub_meet_salas").delete().eq("visita_id", visitaId);
    const link = s.sala?.link || null, aviso = s.sala?.aviso || null;
    await anotar(link, aviso);
    return { acao: s.acao, avisou: s.avisou, link, aviso };
  } catch (e) {
    const msg = (e as Error).message || String(e);
    await anotar(v?.meet_link || null, msg);
    return { acao: "nada", avisou: false, link: v?.meet_link || null, aviso: msg, erro: msg };
  }
}
// Traz as transcrições novas da sala da visita. Repetir não duplica: o id sai do registro do Google e as lidas ficam anotadas.
type MtTr = { situacao: "ok" | "andamento" | "nada" | "semperm" | "erro"; novas: number; msg?: string };
async function mtColetar(visitaId: string): Promise<MtTr> {
  if (!mtLe(await cfg("meet"))) return { situacao: "semperm", novas: 0 };
  const { data: sala } = await admin.from("hub_meet_salas").select("espaco,link,lidas").eq("visita_id", visitaId).maybeSingle();
  const { data: v } = await admin.from("hub_visitas").select("id,cliente_id").eq("id", visitaId).maybeSingle();
  if (!sala || !v) return { situacao: "nada", novas: 0 };
  const anotar = (x: Ag) => admin.from("hub_meet_salas").update({ coleta_em: new Date().toISOString(), ...x }).eq("visita_id", visitaId);
  try {
    const c = await coletar({ espaco: sala.espaco, link: sala.link, lidas: sala.lidas || [] }, { meet: mtMeet });
    if (c.novas.length) {
      const { error } = await admin.from("hub_visita_audios").upsert(c.novas.map((n) => ({
        visita_id: v.id, cliente_id: v.cliente_id, gravacao: n.gravacao, parte: 1, inicio_s: 0, dur_s: n.dur_s, origem: "meet", nome: "Reunião no Google Meet", status: "pronto", texto: n.texto, modelo: "google-meet", criado_em: n.inicio,
      })), { onConflict: "gravacao,parte", ignoreDuplicates: true });
      if (error) throw new Error("A transcrição chegou, mas o Hub não conseguiu guardar: " + error.message);
    }
    const { error } = await anotar(c.novas.length ? { lidas: [...(sala.lidas || []), ...c.novas.map((n) => n.nome)] } : {});
    if (error) throw new Error("O Hub não conseguiu anotar a busca: " + error.message);
    return { situacao: c.novas.length ? "ok" : c.andamento ? "andamento" : "nada", novas: c.novas.length };
  } catch (e) {
    await anotar({}); // conta como tentativa: a próxima fica para daqui a alguns minutos
    return { situacao: "erro", novas: 0, msg: (e as Error).message || String(e) };
  }
}
async function mtCallback(url: URL) {
  const ir = (c: string) => Response.redirect(appBase() + "?meet=" + c, 302);
  const uid = await agEstadoLer(url.searchParams.get("state") || "", "mt"), code = url.searchParams.get("code");
  if (!uid || (await papelDe(uid, ""))?.papel !== "admin") return new Response("Pedido inválido ou expirado. Volte ao Hub e tente de novo.", { status: 400 });
  if (!code) return ir("cancelado");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: GID, client_secret: GSEC, redirect_uri: `${SB_URL}/functions/v1/hub-drive/oauth/callback`, grant_type: "authorization_code" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token || !j.refresh_token) return ir("erro");
  const dados = String(j.scope || "").split(" ");
  if (!MT_SCOPES.every((s) => dados.includes(s))) return ir("semperm");
  let email = "";
  try { email = JSON.parse(new TextDecoder().decode(Uint8Array.from(b64uLer(String(j.id_token).split(".")[1]), (c) => c.charCodeAt(0)))).email || ""; } catch { /* tratado abaixo */ }
  const drv = String(((await cfg("google")) || {}).email || "").toLowerCase();
  if (!email || (drv && email.toLowerCase() !== drv)) return ir("conta"); // a organizadora é a conta da Lidera, não a de uma pessoa
  const antes = (await cfg("meet")) || {};
  await cfgSet("meet", { refresh_token: j.refresh_token, access_token: j.access_token, expira: Math.floor(Date.now() / 1000) + (j.expires_in || 3600), email, escopos: dados, calendario_id: antes.email === email ? antes.calendario_id || null : null, calendario_nome: antes.email === email ? antes.calendario_nome || null : null, em: new Date().toISOString() });
  return ir("ok");
}
async function agCallback(url: URL) {
  const state = url.searchParams.get("state") || "", code = url.searchParams.get("code");
  const uid = await agEstadoLer(state);
  if (!uid) return new Response("Pedido inválido ou expirado. Volte ao Hub e tente de novo.", { status: 400 });
  if (!code) return voltar("cancelado");
  const redir = `${SB_URL}/functions/v1/hub-drive/oauth/callback`;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: GID, client_secret: GSEC, redirect_uri: redir, grant_type: "authorization_code" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token || !j.refresh_token) return voltar("erro");
  if (!String(j.scope || "").includes("calendar.app.created")) return voltar("semperm");
  let email = "";
  try { email = JSON.parse(new TextDecoder().decode(Uint8Array.from(b64uLer(String(j.id_token).split(".")[1]), (c) => c.charCodeAt(0)))).email || ""; } catch { /* sem e-mail, segue */ }
  const { data: antes } = await admin.from("hub_agenda_google").select("email,calendario_id").eq("user_id", uid).maybeSingle();
  const mesma = !!antes && !!antes.calendario_id && antes.email === email;
  if (antes && !mesma) await admin.from("hub_agenda_eventos").delete().eq("user_id", uid);
  const linha = { user_id: uid, email, refresh_token: j.refresh_token, access_token: j.access_token, expira: Math.floor(Date.now() / 1000) + (j.expires_in || 3600), calendario_id: mesma ? antes!.calendario_id : null, ligado_em: new Date().toISOString(), erro: null, erro_em: null };
  const { error } = await admin.from("hub_agenda_google").upsert(linha);
  if (error) return voltar("erro");
  try {
    if (mesma) { const g = await agApi(linha, calUrl(linha.calendario_id!)); if (!g.ok) await agCalendario(linha, true); }
    else await agCalendario(linha);
  } catch (e) {
    const msg = (e as Error).message || "";
    await admin.from("hub_agenda_google").update({ erro: msg, erro_em: new Date().toISOString() }).eq("user_id", uid);
    return voltar(/API do Google Agenda/.test(msg) ? "api" : "erro");
  }
  return voltar("ok");
}

// ---------- handler ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);
  const rota = url.pathname.replace(/^.*\/hub-drive/, "") || "/";
  try {
    // ----- OAuth -----
    if (rota === "/oauth/url" && req.method === "POST") {
      const q = await quem(req);
      if (!q || q.papel !== "admin") return erro("Só administradores conectam o Drive.", 403);
      if (!GID || !GSEC) return erro("GOOGLE_CLIENT_ID/SECRET não configurados na função.", 500);
      const state = crypto.randomUUID();
      await cfgSet("oauth_state", { state, em: Date.now(), por: q.uid });
      const redir = `${SB_URL}/functions/v1/hub-drive/oauth/callback`;
      const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      u.search = new URLSearchParams({ client_id: GID, redirect_uri: redir, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", include_granted_scopes: "true", state }).toString();
      return json({ url: u.toString() });
    }
    if (rota === "/oauth/callback") {
      if ((url.searchParams.get("state") || "").startsWith("ag.")) return await agCallback(url);
      if ((url.searchParams.get("state") || "").startsWith("mt.")) return await mtCallback(url);
      const code = url.searchParams.get("code"), state = url.searchParams.get("state");
      const st = await cfg("oauth_state");
      if (!code || !state || !st || st.state !== state || Date.now() - st.em > 15 * 60 * 1000) return new Response("Pedido inválido ou expirado. Volte ao Hub e tente de novo.", { status: 400 });
      const redir = `${SB_URL}/functions/v1/hub-drive/oauth/callback`;
      const r = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: GID, client_secret: GSEC, redirect_uri: redir, grant_type: "authorization_code" }),
      });
      const j = await r.json();
      if (!j.refresh_token) return new Response("O Google não devolveu o refresh token: " + JSON.stringify(j), { status: 400 });
      await cfgSet("google", { refresh_token: j.refresh_token, access_token: j.access_token, expira: Math.floor(Date.now() / 1000) + (j.expires_in || 3600), em: new Date().toISOString() });
      await cfgSet("oauth_state", {});
      let email = "";
      try { const a = await gapi("about?fields=user"); email = a.user?.emailAddress || ""; } catch { /* ok */ }
      const pasta = await pastaRaiz();
      await cfgSet("google", { ...(await cfg("google")), email, pasta_id: pasta });
      return Response.redirect(APP_URL + (APP_URL.includes("?") ? "&" : "?") + "drive=ok", 302);
    }

    // ----- arquivo (GET, aceita token na query) -----
    if (rota === "/arquivo" && req.method === "GET") {
      const q = await quem(req, url.searchParams.get("t"));
      if (!q) return erro("Não autorizado.", 401);
      const id = url.searchParams.get("id") || "";
      const modo = url.searchParams.get("modo") || "view";
      const sz = (url.searchParams.get("sz") || "w1200").replace(/[^a-z0-9]/gi, "");
      if (!/^[\w-]+$/.test(id)) return erro("id inválido");
      if (q.uid.startsWith("p:") && !(await portalPodeArquivo(q.uid.slice(2), id))) return erro("Não autorizado.", 403);
      if (q.papel === "consultor" && !(await consultorPodeArquivo(q, id))) return erro("Não autorizado.", 403);
      if (modo === "thumb") {
        const meta = await gapi(`files/${id}?fields=thumbnailLink,mimeType,name`);
        if (!meta.thumbnailLink) return erro("Sem miniatura.", 404);
        const tl = meta.thumbnailLink.replace(/=s\d+(-[a-z]+)?$/, "=" + (sz.startsWith("w") || sz.startsWith("s") ? sz : "w" + sz));
        const r = await fetch(tl, { headers: { Authorization: "Bearer " + (await accessToken()) } });
        if (!r.ok) return erro("Miniatura indisponível.", 404);
        return new Response(r.body, { headers: { ...CORS, "Content-Type": r.headers.get("content-type") || "image/jpeg", "Cache-Control": "private, max-age=86400" } });
      }
      const meta = await gapi(`files/${id}?fields=name,mimeType,size`);
      const faixa = req.headers.get("Range") || "";
      const r = await gapi(`files/${id}?alt=media`, faixa ? { headers: { Range: faixa } } : {}, true);
      if (!r.ok) return erro("Arquivo indisponível.", r.status === 416 ? 416 : 404);
      const h: Record<string, string> = { ...CORS, "Content-Type": meta.mimeType || "application/octet-stream", "Cache-Control": "private, max-age=3600", "Accept-Ranges": "bytes" };
      if (r.status === 206) {
        const cr = r.headers.get("content-range"), cl = r.headers.get("content-length");
        if (cr) h["Content-Range"] = cr;
        if (cl) h["Content-Length"] = cl;
        h["Content-Disposition"] = `${modo === "download" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(meta.name || "arquivo")}`;
        return new Response(r.body, { status: 206, headers: h });
      }
      if (meta.size) h["Content-Length"] = String(meta.size);
      h["Content-Disposition"] = `${modo === "download" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(meta.name || "arquivo")}`;
      return new Response(r.body, { headers: h });
    }

    if (req.method !== "POST") return erro("Rota não encontrada.", 404);

    // ----- portal do cliente -----
    if (rota === "/portal/entrar") { // público: troca a chave do link pessoal por uma entrada sem senha
      const { chave } = await req.json();
      if (!/^[\w-]{20,60}$/.test(chave || "")) return erro("Link inválido.", 400);
      const { data: a } = await admin.from("hub_cliente_acessos").select("id,email,nome,ativo,chave_expira,conta_propria,user_id,cliente_id").eq("chave", chave).maybeSingle();
      if (!a || !a.ativo) return erro("Este link não vale mais. Peça um novo ao seu consultor.", 403);
      if (a.chave_expira && new Date(a.chave_expira).getTime() < Date.now()) return erro("Este link venceu. Peça um novo ao seu consultor.", 403);
      const { data: cl } = await admin.from("hub_clientes").select("arquivado").eq("id", a.cliente_id).maybeSingle();
      if (!cl || cl.arquivado) return erro("Este link não vale mais. Peça um novo ao seu consultor.", 403);
      const conta = a.conta_propria && a.user_id ? await contaSoDoPortal(a.user_id) : null;
      if (!conta) return json({ ok: true, precisa_senha: true, email: a.email, nome: a.nome });
      const { data: g, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: conta.email });
      if (error || !g?.properties?.hashed_token) return erro("Não deu para abrir o acesso agora. Tente de novo.", 500);
      return json({ ok: true, email: conta.email, nome: a.nome, token_hash: g.properties.hashed_token, cliente_id: a.cliente_id });
    }
    if (rota.startsWith("/portal/")) {
      if (rota === "/portal/token") {
        const { cliente_id } = await req.json().catch(() => ({}));
        const a = await quemPortal(req, cliente_id);
        if (!a) return erro("Não autorizado.", 401);
        return json(await assinar("p:" + a.id));
      }
      if (rota === "/portal/upload") {
        if (!(await quemPortal(req))) return erro("Não autorizado.", 401);
        if (+(req.headers.get("content-length") || 0) > 9 * 1024 * 1024) return erro("Arquivo grande demais para este envio.");
        const env = await lerEnvio(req);
        if (!env) return erro("Arquivo ausente.");
        const a = await quemPortal(req, String(env.b.cliente_id || ""));
        if (!a) return erro("Não autorizado.", 401);
        if (env.bytes.length > 6 * 1024 * 1024) return erro("Arquivo grande demais para este envio.");
        const d = await destinoPortal(a, env.b);
        if (typeof d === "string") return erro(d, 403);
        const f = await enviar(d.pasta, env.nome, env.mime, env.bytes);
        const arquivo = await gravarArquivo({ ...f, name: f.name || env.nome, mimeType: f.mimeType || env.mime }, d.pasta, d.linha, a.user_id, env.bytes.length);
        await admin.from("hub_atividade").insert({ cliente_id: a.cliente_id, tipo: "arquivo_cliente", ref: arquivo.id, texto: arquivo.nome, por: a.user_id, por_nome: a.nome, lado: "cliente" });
        return json({ ok: true, arquivo });
      }
      if (rota === "/portal/upload/iniciar") {
        const b = await req.json();
        const a = await quemPortal(req, b.cliente_id);
        if (!a) return erro("Não autorizado.", 401);
        if (!b.nome) return erro("nome é obrigatório.");
        if (!(+b.tamanho > 0)) return erro("Informe o tamanho do arquivo.");
        if (+b.tamanho > 300 * 1024 * 1024) return erro("O limite por arquivo é 300 MB.");
        const d = await destinoPortal(a, b);
        if (typeof d === "string") return erro(d, 403);
        return json({ ok: true, sessao: await abrirSessao(req, d.pasta, b.nome, b.mime, +b.tamanho || 0), pasta: d.pasta });
      }
      if (rota === "/portal/upload/concluir") {
        const b = await req.json();
        const a = await quemPortal(req, b.cliente_id);
        if (!a) return erro("Não autorizado.", 401);
        if (!/^[\w-]+$/.test(b.drive_id || "")) return erro("drive_id inválido");
        const d = await destinoPortal(a, b);
        if (typeof d === "string") return erro(d, 403);
        const f = await gapi(`files/${b.drive_id}?fields=id,name,mimeType,size,webViewLink,thumbnailLink,parents`);
        if (!(f.parents || []).includes(d.pasta)) return erro("Arquivo fora da pasta do cliente.", 403);
        if (+(f.size || 0) > 300 * 1024 * 1024) { await gapi(`files/${b.drive_id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) }, true); return erro("O limite por arquivo é 300 MB.", 400); }
        const arquivo = await gravarArquivo(f, d.pasta, d.linha, a.user_id, 0);
        await admin.from("hub_atividade").insert({ cliente_id: a.cliente_id, tipo: "arquivo_cliente", ref: arquivo.id, texto: arquivo.nome, por: a.user_id, por_nome: a.nome, lado: "cliente" });
        return json({ ok: true, arquivo });
      }
      return erro("Rota não encontrada.", 404);
    }

    if (rota === "/meet/coletar") { // só o agendador do banco, com a chave que fica em hub_config
      const chave = await cfg("meet_cron"), veio = req.headers.get("x-hub-cron") || "";
      if (req.method !== "POST" || typeof chave !== "string" || chave.length < 40 || veio !== chave) return erro("Não autorizado.", 401);
      if (!mtLe(await cfg("meet"))) return json({ ok: true, visitas: 0, semperm: true });
      const { data: ids, error } = await admin.rpc("hub_meet_pendentes");
      if (error) return erro(error.message, 500);
      const t0 = Date.now(), res: MtTr[] = [];
      for (const id of (ids || []) as string[]) { if (Date.now() - t0 > 50000) break; res.push(await mtColetar(id)); }
      const erros = res.filter((r) => r.situacao === "erro").map((r) => r.msg);
      if (erros.length) console.error("meet/coletar:", [...new Set(erros)].join(" | "));
      return json({ ok: !erros.length, visitas: res.length, novas: res.reduce((s, r) => s + r.novas, 0), erros: erros.length });
    }

    // ----- demais rotas: POST autenticado -----
    const q = await quem(req);
    if (!q) return erro("Não autorizado.", 401);

    if (rota === "/status") {
      const g = (await cfg("google")) || {};
      return json({ conectado: !!g.refresh_token, email: g.email || "", pasta: g.pasta_id || "", pasta_link: g.pasta_id ? `https://drive.google.com/drive/folders/${g.pasta_id}` : "", papel: q.papel });
    }
    if (rota === "/token") return json(await assinar(q.uid));

    // ----- agenda do Google de cada pessoa da equipe -----
    if (rota.startsWith("/agenda/")) {
      if (q.papel === "leitor") return erro("Só a equipe usa a agenda.", 403);
      if (rota === "/agenda/url") {
        if (!GID || !GSEC) return erro("GOOGLE_CLIENT_ID/SECRET não configurados na função.", 500);
        const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        u.search = new URLSearchParams({ client_id: GID, redirect_uri: `${SB_URL}/functions/v1/hub-drive/oauth/callback`, response_type: "code", scope: AG_SCOPE, access_type: "offline", prompt: "consent select_account", state: await agEstado(q.uid) }).toString();
        return json({ url: u.toString() });
      }
      if (rota === "/agenda/status") {
        const { data: l } = await admin.from("hub_agenda_google").select("user_id,email,erro,ligado_em");
        const eu = (l || []).find((x) => x.user_id === q.uid);
        return json({ eu: eu ? { conectado: true, email: eu.email, erro: eu.erro || "", desde: eu.ligado_em } : { conectado: false }, conectados: (l || []).filter((x) => !x.erro).map((x) => x.user_id), agenda: AG_NOME, meet: !!((await cfg("meet")) || {}).calendario_id });
      }
      if (rota === "/agenda/sync") {
        const b = await req.json().catch(() => ({}));
        if (b.todas) return json({ ok: true, ...(await agSyncTudo(q.uid)) });
        if (b.orfaos) return json({ ok: true, ...(await agOrfaos()) });
        if (!/^[0-9a-f-]{36}$/i.test(b.visita_id || "")) return erro("visita_id inválido");
        const { data: v } = await admin.from("hub_visitas").select("cliente_id,consultores").eq("id", b.visita_id).maybeSingle();
        if (v && !(v.consultores || []).includes(q.uid) && !(await podeCli(q, v.cliente_id))) return erro("Sem permissão para esta visita.", 403);
        const meet = await mtSyncVisita(b.visita_id); // antes dos eventos individuais: eles saem quando a reunião tem Meet
        const ag = await agSyncVisita(b.visita_id);
        return json({ ok: true, ...ag, meet });
      }
      if (rota === "/agenda/desconectar") {
        const b = await req.json().catch(() => ({}));
        const { data: a } = await admin.from("hub_agenda_google").select("*").eq("user_id", q.uid).maybeSingle();
        if (a) {
          if (b.apagar && a.calendario_id) { try { await agApi(a, calUrl(a.calendario_id), { method: "DELETE" }); } catch { /* agenda já não existe ou acesso caiu */ } }
          const drv = ((await cfg("google")) || {}).email || "";
          const { count: outras } = await admin.from("hub_agenda_google").select("user_id", { count: "exact", head: true }).eq("email", a.email || "").neq("user_id", q.uid);
          const mesma = !!a.email && (String(a.email).toLowerCase() === String(drv).toLowerCase() || (outras || 0) > 0);
          // revogar tira a autorização da conta Google inteira para este app; se o Drive do Hub usa a mesma conta, ele cairia junto
          if (!mesma) { try { await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: a.refresh_token }) }); } catch { /* segue */ } }
        }
        await admin.from("hub_agenda_eventos").delete().eq("user_id", q.uid);
        await admin.from("hub_agenda_google").delete().eq("user_id", q.uid);
        return json({ ok: true });
      }
      if (rota === "/agenda/diag") { // só administrador: a API do Google Agenda está ativada no projeto?
        if (q.papel !== "admin") return erro("Só administradores.", 403);
        const r = await fetch("https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=1", { headers: { Authorization: "Bearer " + (await accessToken()) } });
        const j = await r.json().catch(() => ({}));
        return json({ status: r.status, motivo: j.error?.errors?.[0]?.reason || j.error?.status || "", detalhe: (j.error?.details || []).map((d: Ag) => d.reason).filter(Boolean) });
      }
      return erro("Rota não encontrada.", 404);
    }

    // ----- Google Meet das consultorias -----
    if (rota.startsWith("/meet/")) {
      if (q.papel === "leitor") return erro("Só a equipe usa o Google Meet.", 403);
      const c = (await cfg("meet")) || {};
      if (rota === "/meet/status") return json({ conectado: !!c.refresh_token, email: c.email || "", agenda_id: c.calendario_id || "", agenda: c.calendario_nome || "", transcricao: mtLe(c) });
      if (rota === "/meet/transcricao") {
        const b = await req.json().catch(() => ({}));
        if (!/^[0-9a-f-]{36}$/i.test(b.visita_id || "")) return erro("visita_id inválido");
        const { data: v } = await admin.from("hub_visitas").select("cliente_id").eq("id", b.visita_id).maybeSingle();
        if (!v || !(await podeCli(q, v.cliente_id))) return erro("Sem permissão para esta visita.", 403); // transcrição é só de quem edita o cliente
        return json(await mtColetar(b.visita_id));
      }
      if (q.papel !== "admin") return erro("Só administradores conectam o Google Meet.", 403);
      if (rota === "/meet/url") {
        if (!GID || !GSEC) return erro("GOOGLE_CLIENT_ID/SECRET não configurados na função.", 500);
        const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
        u.search = new URLSearchParams({ client_id: GID, redirect_uri: `${SB_URL}/functions/v1/hub-drive/oauth/callback`, response_type: "code", scope: ["openid", "email", ...MT_SCOPES].join(" "), access_type: "offline", prompt: "consent select_account", login_hint: String(((await cfg("google")) || {}).email || ""), state: await agEstado(q.uid, "mt") }).toString();
        return json({ url: u.toString() });
      }
      if (rota === "/meet/agendas" || rota === "/meet/agenda") {
        const r = await mtAgenda("users/me/calendarList?minAccessRole=writer&maxResults=250");
        if (!r.ok) return erro("Não deu para ler as agendas da conta (" + r.status + ").", 502);
        const l = (r.j.items || []).map((x: Ag) => ({ id: x.id, nome: x.summaryOverride || x.summary }));
        if (rota === "/meet/agendas") return json({ agendas: l });
        const b = await req.json().catch(() => ({}));
        const a = l.find((x: Ag) => x.id === b.id);
        if (!a) return erro("Agenda não encontrada nesta conta.");
        await cfgSet("meet", { ...((await cfg("meet")) || {}), calendario_id: a.id, calendario_nome: a.nome });
        return json({ ok: true });
      }
      return erro("Rota não encontrada.", 404);
    }

    if (rota === "/upload") {
      const env = await lerEnvio(req);
      if (!env) return erro("Arquivo ausente.");
      const d = await destino(q, env.b);
      if (typeof d === "string") return erro(d, 403);
      const f = await enviar(d.pasta, env.nome, env.mime, env.bytes);
      return json({ ok: true, arquivo: await gravarArquivo({ ...f, name: f.name || env.nome, mimeType: f.mimeType || env.mime }, d.pasta, d.linha, q.uid, env.bytes.length) });
    }
    // ----- upload grande: sessão retomável (o navegador manda os bytes direto ao Google) -----
    if (rota === "/upload/iniciar") {
      const b = await req.json();
      if (!b.nome) return erro("nome é obrigatório.");
      const d = await destino(q, b);
      if (typeof d === "string") return erro(d, 403);
      return json({ ok: true, sessao: await abrirSessao(req, d.pasta, b.nome, b.mime, +b.tamanho || 0), pasta: d.pasta });
    }
    if (rota === "/upload/concluir") {
      const b = await req.json();
      if (!/^[\w-]+$/.test(b.drive_id || "")) return erro("drive_id inválido");
      const d = await destino(q, b.cliente_id ? b : { ...b, pasta_id: b.pasta_id || b.pasta });
      if (typeof d === "string") return erro(d, 403);
      const { data: ja } = await admin.from("hub_arquivos").select("cliente_id,pagina_id").eq("drive_id", b.drive_id).maybeSingle();
      if (ja && (ja.cliente_id !== (d.linha.cliente_id || null) || ja.pagina_id !== (d.linha.pagina_id || null))) return erro("Esse arquivo já pertence a outro lugar do Hub.", 403);
      const f = await gapi(`files/${b.drive_id}?fields=id,name,mimeType,size,webViewLink,thumbnailLink,parents`);
      if (!(f.parents || []).includes(d.pasta)) return erro("Arquivo fora da pasta de destino.", 403);
      return json({ ok: true, arquivo: await gravarArquivo(f, d.pasta, d.linha, q.uid, 0) });
    }
    if (rota === "/apagar") {
      const { drive_id } = await req.json();
      if (!/^[\w-]+$/.test(drive_id || "")) return erro("id inválido");
      const { data: linha } = await admin.from("hub_arquivos").select("cliente_id,pagina_id").eq("drive_id", drive_id).maybeSingle();
      const pode = linha?.cliente_id ? await podeCli(q, linha.cliente_id) : (linha?.pagina_id ? await podePag(q, linha.pagina_id) : edita(q));
      if (!pode) return erro("Sem permissão.", 403);
      const rg = await gapi(`files/${drive_id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) }, true);
      if (!rg.ok && rg.status !== 404) { const j = await rg.json().catch(() => ({})); return erro("Google Drive: " + (j.error?.message || rg.status), 502); }
      await admin.from("hub_arquivos").delete().eq("drive_id", drive_id);
      return json({ ok: true });
    }
    // ----- pastas e acessos por cliente -----
    if (rota === "/cliente/pasta") {
      const { cliente_id, caminho } = await req.json();
      if (!(await podeCli(q, cliente_id))) return erro("Sem permissão neste cliente.", 403);
      const id = await pastaClienteCaminho(cliente_id, caminho || "");
      return json({ ok: true, pasta: id, link: `https://drive.google.com/drive/folders/${id}` });
    }
    if (rota === "/cliente/mover") {
      const { drive_id, caminho } = await req.json();
      if (!/^[\w-]+$/.test(drive_id || "")) return erro("id inválido");
      const { data: linha } = await admin.from("hub_arquivos").select("id,cliente_id,pasta_id").eq("drive_id", drive_id).maybeSingle();
      if (!linha?.cliente_id || !(await podeCli(q, linha.cliente_id))) return erro("Sem permissão.", 403);
      const cam = limpaCaminho(caminho);
      const nova = await pastaClienteCaminho(linha.cliente_id, cam);
      if (nova !== linha.pasta_id) {
        const atual = await gapi(`files/${drive_id}?fields=parents`);
        await gapi(`files/${drive_id}?addParents=${nova}&removeParents=${(atual.parents || []).join(",")}&fields=id`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" });
      }
      await admin.from("hub_arquivos").update({ caminho: cam, pasta_id: nova }).eq("id", linha.id);
      return json({ ok: true, caminho: cam });
    }
    if (rota === "/acesso/criar") {
      const b = await req.json();
      if (!(await podeCli(q, b.cliente_id))) return erro("Sem permissão neste cliente.", 403);
      const em = String(b.email || "").toLowerCase().trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return erro("E-mail inválido.");
      const nome = String(b.nome || "").trim();
      if (!nome) return erro("Informe o nome.");
      let { data: uid } = await admin.rpc("hub_uid_por_email", { p_email: em });
      let contaPropria = true, jaExistia = false;
      if (uid) {
        jaExistia = true;
        if (!(await contaSoDoPortal(uid))) contaPropria = false; // já usa o Flow ou o Hub: entra com a senha que já tem
        else {
          const { data: outros } = await admin.from("hub_cliente_acessos").select("cliente_id").eq("user_id", uid).neq("cliente_id", b.cliente_id);
          for (const o of outros || []) if (!(await podeCli(q, o.cliente_id))) { contaPropria = false; break; } // pessoa de outro cliente, que quem cria não atende
        }
      } else {
        const { data, error } = await admin.auth.admin.createUser({ email: em, password: chaveNova() + "aA1!", email_confirm: true, user_metadata: { nome, portal_hub: true } });
        if (error || !data.user) return erro("Não deu para criar o acesso: " + (error?.message || ""), 400);
        uid = data.user.id;
      }
      const chave = chaveNova();
      const { data: row, error: e2 } = await admin.from("hub_cliente_acessos").upsert({
        cliente_id: b.cliente_id, user_id: uid, nome, email: em, telefone: b.telefone || null, cargo: b.cargo || null,
        nivel: b.nivel === "colaborador" ? "colaborador" : "gestor", ativo: true, chave, chave_expira: new Date(Date.now() + 90 * 86400000).toISOString(), conta_propria: contaPropria, criado_por: q.uid,
      }, { onConflict: "cliente_id,email" }).select().single();
      if (e2) return erro("Não deu para salvar o acesso: " + e2.message, 400);
      return json({ ok: true, acesso: row, ja_existia: jaExistia });
    }
    if (rota === "/acesso/chave") {
      const { acesso_id } = await req.json();
      const { data: a } = await admin.from("hub_cliente_acessos").select("id,cliente_id").eq("id", acesso_id).maybeSingle();
      if (!a || !(await podeCli(q, a.cliente_id))) return erro("Sem permissão.", 403);
      const { data: row } = await admin.from("hub_cliente_acessos").update({ chave: chaveNova(), chave_expira: new Date(Date.now() + 90 * 86400000).toISOString() }).eq("id", a.id).select().single();
      return json({ ok: true, acesso: row });
    }
    if (rota === "/acesso/remover") {
      const { acesso_id, apagar_conta } = await req.json();
      const { data: a } = await admin.from("hub_cliente_acessos").select("id,cliente_id,user_id,conta_propria").eq("id", acesso_id).maybeSingle();
      if (!a || !(await podeCli(q, a.cliente_id))) return erro("Sem permissão.", 403);
      await admin.from("hub_cliente_acessos").delete().eq("id", a.id);
      if (apagar_conta && a.user_id && a.conta_propria) {
        const { count } = await admin.from("hub_cliente_acessos").select("id", { count: "exact", head: true }).eq("user_id", a.user_id);
        const { data: p } = await admin.from("perfis").select("papel,org_id").eq("id", a.user_id).maybeSingle();
        const { data: m } = await admin.from("hub_membros").select("user_id").eq("user_id", a.user_id).maybeSingle();
        if (!count && !m && (!p || (!p.org_id && p.papel === "cliente"))) await admin.auth.admin.deleteUser(a.user_id);
      }
      return json({ ok: true });
    }
    if (rota === "/pasta/criar") {
      const { pagina_id, caminho } = await req.json();
      if (!(await podePag(q, pagina_id))) return erro("Sem permissão.", 403);
      if (!pagina_id) return erro("pagina_id ausente.");
      const id = await pastaCaminho(pagina_id, caminho || "Pasta");
      return json({ ok: true, pasta: id, link: `https://drive.google.com/drive/folders/${id}` });
    }
    if (rota === "/pasta") {
      const { pagina_id } = await req.json();
      if (!(await podePag(q, pagina_id))) return erro("Sem permissão.", 403);
      const id = await pastaDaPagina(pagina_id);
      return json({ ok: true, pasta: id, link: `https://drive.google.com/drive/folders/${id}` });
    }
    // ----- membros (admin) -----
    if (rota === "/membro/criar") {
      if (q.papel !== "admin") return erro("Só administradores.", 403);
      const { email, nome, senha, papel, google_email, trocar_senha } = await req.json();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || "")) return erro("E-mail inválido.");
      const em = String(email).toLowerCase().trim();
      // já existe no Auth? (membro do Flow, por exemplo) → mantém a senha, a não ser que peçam para trocar
      let uid = "";
      const { data: jaId } = await admin.rpc("hub_uid_por_email", { p_email: em });
      const ja = jaId ? { id: String(jaId) } : null;
      if (ja) {
        uid = ja.id;
        if (trocar_senha && senha && senha.length >= 6) {
          if ((await contaDoFlow(uid)) && !(await adminDoFlow(q.uid))) return erro("Essa pessoa já usa o Flow. A senha dela só é trocada por um administrador do Flow ou por ela mesma, em Esqueci minha senha.", 403);
          await admin.auth.admin.updateUserById(uid, { password: senha });
        }
      }
      else {
        if (!senha || senha.length < 6) return erro("Senha com ao menos 6 caracteres.");
        const { data, error } = await admin.auth.admin.createUser({ email: em, password: senha, email_confirm: true, user_metadata: { nome } });
        if (error || !data.user) return erro("Não deu para criar a conta: " + (error?.message || ""), 400);
        uid = data.user.id;
      }
      await admin.from("hub_membros").upsert({ user_id: uid, email: em, nome: nome || "", papel: ["admin", "editor", "consultor", "leitor"].includes(papel) ? papel : "editor", google_email: google_email || null });
      return json({ ok: true, user_id: uid, ja_existia: !!ja });
    }
    if (rota === "/membro/remover") {
      if (q.papel !== "admin") return erro("Só administradores.", 403);
      const { user_id, apagar_conta } = await req.json();
      if (!/^[0-9a-f-]{36}$/i.test(user_id || "")) return erro("user_id inválido");
      const { data: era } = await admin.from("hub_membros").select("user_id").eq("user_id", user_id).maybeSingle();
      await admin.from("hub_membros").delete().eq("user_id", user_id);
      if (apagar_conta && era) { // só apaga a conta de quem era membro do Hub, não usa o Flow e não tem acesso de portal
        const { count: ac } = await admin.from("hub_cliente_acessos").select("id", { count: "exact", head: true }).eq("user_id", user_id);
        if (!(await contaDoFlow(user_id)) && !ac) await admin.auth.admin.deleteUser(user_id);
      }
      return json({ ok: true });
    }
    if (rota === "/membro/senha") {
      if (q.papel !== "admin") return erro("Só administradores.", 403);
      const { user_id, senha } = await req.json();
      if (!senha || senha.length < 6) return erro("Senha com ao menos 6 caracteres.");
      if (!/^[0-9a-f-]{36}$/i.test(user_id || "")) return erro("user_id inválido");
      const { data: alvo } = await admin.from("hub_membros").select("user_id").eq("user_id", user_id).maybeSingle();
      if (!alvo) return erro("Essa pessoa não é membro do Hub.", 403);
      if ((await contaDoFlow(user_id)) && !(await adminDoFlow(q.uid))) return erro("Essa pessoa também usa o Flow. A senha dela só é trocada por um administrador do Flow ou por ela mesma, em Esqueci minha senha.", 403);
      const { error } = await admin.auth.admin.updateUserById(user_id, { password: senha });
      if (error) return erro(error.message, 400);
      return json({ ok: true });
    }
    if (rota === "/compartilhar") {
      if (q.papel !== "admin") return erro("Só administradores.", 403);
      const { email, papel } = await req.json();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || "")) return erro("E-mail inválido.");
      const raiz = await pastaRaiz();
      await gapi(`files/${raiz}/permissions?sendNotificationEmail=false&fields=id`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "user", role: papel === "writer" ? "writer" : "reader", emailAddress: email }) });
      return json({ ok: true });
    }
    return erro("Rota não encontrada.", 404);
  } catch (e) {
    return erro((e as Error).message || String(e), 500);
  }
});
