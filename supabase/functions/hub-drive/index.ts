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
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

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
    if (v) return { uid: v.uid, email: "", papel: "leitor" };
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
  const { data: l } = await qy.order("ultimo_acesso", { ascending: false, nullsFirst: false }).limit(1);
  return l?.[0] || null;
}
async function portalPodeArquivo(acessoId: string, driveId: string) {
  const { data: a } = await admin.from("hub_cliente_acessos").select("id,cliente_id,nivel,ativo").eq("id", acessoId).maybeSingle();
  if (!a || !a.ativo) return false;
  const { data: f } = await admin.from("hub_arquivos").select("cliente_id,portal,tarefa_id").eq("drive_id", driveId).maybeSingle();
  if (!f || f.cliente_id !== a.cliente_id || !f.portal) return false;
  if (a.nivel === "gestor") return true;
  if (!f.tarefa_id) return false;
  const { data: t } = await admin.from("hub_tarefas").select("resp_acesso").eq("id", f.tarefa_id).maybeSingle();
  return !!t && t.resp_acesso === a.id;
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
  const [uid, exp] = corpo.split(".");
  if (+exp < Date.now() / 1000) return null;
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
  const { data: row } = await admin.from("hub_arquivos").upsert({ ...linha, drive_id: f.id, nome: f.name, mime: f.mimeType, tamanho: +(f.size || tamanho || 0), link: f.webViewLink || null, pasta_id: pasta, criado_por: uid }, { onConflict: "drive_id" }).select().single();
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
      if (modo === "thumb") {
        const meta = await gapi(`files/${id}?fields=thumbnailLink,mimeType,name`);
        if (!meta.thumbnailLink) return erro("Sem miniatura.", 404);
        const tl = meta.thumbnailLink.replace(/=s\d+(-[a-z]+)?$/, "=" + (sz.startsWith("w") || sz.startsWith("s") ? sz : "w" + sz));
        const r = await fetch(tl, { headers: { Authorization: "Bearer " + (await accessToken()) } });
        if (!r.ok) return erro("Miniatura indisponível.", 404);
        return new Response(r.body, { headers: { ...CORS, "Content-Type": r.headers.get("content-type") || "image/jpeg", "Cache-Control": "private, max-age=86400" } });
      }
      const meta = await gapi(`files/${id}?fields=name,mimeType,size`);
      const r = await gapi(`files/${id}?alt=media`, {}, true);
      if (!r.ok) return erro("Arquivo indisponível.", 404);
      const h: Record<string, string> = { ...CORS, "Content-Type": meta.mimeType || "application/octet-stream", "Cache-Control": "private, max-age=3600", "Accept-Ranges": "bytes" };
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
      if (!a.conta_propria || !a.user_id) return json({ ok: true, precisa_senha: true, email: a.email, nome: a.nome });
      const { data: g, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: a.email });
      if (error || !g?.properties?.hashed_token) return erro("Não deu para abrir o acesso agora. Tente de novo.", 500);
      return json({ ok: true, email: a.email, nome: a.nome, token_hash: g.properties.hashed_token, cliente_id: a.cliente_id });
    }
    if (rota.startsWith("/portal/")) {
      if (rota === "/portal/token") {
        const { cliente_id } = await req.json().catch(() => ({}));
        const a = await quemPortal(req, cliente_id);
        if (!a) return erro("Não autorizado.", 401);
        return json(await assinar("p:" + a.id));
      }
      if (rota === "/portal/upload") {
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
        const arquivo = await gravarArquivo(f, d.pasta, d.linha, a.user_id, 0);
        await admin.from("hub_atividade").insert({ cliente_id: a.cliente_id, tipo: "arquivo_cliente", ref: arquivo.id, texto: arquivo.nome, por: a.user_id, por_nome: a.nome, lado: "cliente" });
        return json({ ok: true, arquivo });
      }
      return erro("Rota não encontrada.", 404);
    }

    // ----- demais rotas: POST autenticado -----
    const q = await quem(req);
    if (!q) return erro("Não autorizado.", 401);

    if (rota === "/status") {
      const g = (await cfg("google")) || {};
      return json({ conectado: !!g.refresh_token, email: g.email || "", pasta: g.pasta_id || "", pasta_link: g.pasta_id ? `https://drive.google.com/drive/folders/${g.pasta_id}` : "", papel: q.papel });
    }
    if (rota === "/token") return json(await assinar(q.uid));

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
      const f = await gapi(`files/${b.drive_id}?fields=id,name,mimeType,size,webViewLink,thumbnailLink,parents`);
      let linha: Record<string, unknown>;
      if (b.cliente_id) {
        if (!(await podeCli(q, b.cliente_id))) return erro("Sem permissão neste cliente.", 403);
        linha = { pagina_id: null, cliente_id: b.cliente_id, caminho: limpaCaminho(b.caminho), portal: sim(b.portal), tarefa_id: b.tarefa_id || null, origem: "lidera" };
      } else {
        if (!(await podePag(q, b.pagina_id || ""))) return erro("Sem permissão.", 403);
        linha = { pagina_id: b.pagina_id || null };
      }
      return json({ ok: true, arquivo: await gravarArquivo(f, b.pasta || (f.parents || [])[0] || "", linha, q.uid, 0) });
    }
    if (rota === "/apagar") {
      const { drive_id } = await req.json();
      if (!/^[\w-]+$/.test(drive_id || "")) return erro("id inválido");
      const { data: linha } = await admin.from("hub_arquivos").select("cliente_id,pagina_id").eq("drive_id", drive_id).maybeSingle();
      const pode = linha?.cliente_id ? await podeCli(q, linha.cliente_id) : (linha?.pagina_id ? await podePag(q, linha.pagina_id) : edita(q));
      if (!pode) return erro("Sem permissão.", 403);
      await gapi(`files/${drive_id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) });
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
        const { data: p } = await admin.from("perfis").select("papel,org_id").eq("id", uid).maybeSingle();
        const { data: m } = await admin.from("hub_membros").select("user_id").eq("user_id", uid).maybeSingle();
        if (m || (p && (p.org_id || p.papel === "admin" || p.papel === "consultor"))) contaPropria = false; // já usa o Flow ou o Hub: entra com a senha que já tem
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
      const { data: lista } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const ja = lista?.users?.find((u) => (u.email || "").toLowerCase() === em);
      if (ja) { uid = ja.id; if (trocar_senha && senha && senha.length >= 6) await admin.auth.admin.updateUserById(uid, { password: senha }); }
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
      await admin.from("hub_membros").delete().eq("user_id", user_id);
      if (apagar_conta) {
        const { data: p } = await admin.from("perfis").select("papel,org_id").eq("id", user_id).maybeSingle();
        if (!p || (!p.org_id && p.papel !== "admin" && p.papel !== "consultor")) await admin.auth.admin.deleteUser(user_id);
      }
      return json({ ok: true });
    }
    if (rota === "/membro/senha") {
      if (q.papel !== "admin") return erro("Só administradores.", 403);
      const { user_id, senha } = await req.json();
      if (!senha || senha.length < 6) return erro("Senha com ao menos 6 caracteres.");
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
