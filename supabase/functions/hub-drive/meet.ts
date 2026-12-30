// Reunião pelo Google Meet: UM evento por visita, na agenda de Consultorias da conta organizadora.
// Aqui fica só a regra (sem banco e sem segredo), para poder ser testada com um Google falso: `deno test`.
// A função hub-drive entrega a visita, os e-mails e as duas pontes (Google Agenda e API do Meet).

// deno-lint-ignore no-explicit-any
type Obj = any;
export type Resp = { ok: boolean; status: number; j: Obj };
export type Ponte = (path: string, init?: RequestInit) => Promise<Resp>;
export type Sala = { calendario_id: string; evento_id: string; espaco: string | null; link: string | null; marca: string; marca_convite: string; aviso: string | null };
export type Visita = { id: string; data: string; hora: string | null; duracao_min: number | null; tipo: string; titulo: string | null; local: string | null; pauta: string | null; status: string; meet: boolean };
export type Pedido = {
  visita: Visita | null; // null = a visita foi excluída no Hub
  cliente: string;
  emails: string[]; // equipe escalada + convidados do cliente
  sala: Sala | null; // o que já existe no Google para esta visita
  calendario_id: string;
};
export type Dep = { agenda: Ponte; meet: Ponte; agora?: () => number; esperar?: (ms: number) => Promise<void> };
export type Saida = { acao: "nada" | "criada" | "atualizada" | "cancelada"; sala: Sala | null; avisou: boolean };

export const TZ = "America/Sao_Paulo";
export const AVISO_GRAVACAO = "Esta reunião será gravada e transcrita para o registro do trabalho. Se preferir que não seja, avise antes de começar.";
const EMAIL = /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/;

export function limparEmails(l: unknown, max = 40): string[] {
  const out: string[] = [];
  for (const x of Array.isArray(l) ? l : []) {
    const e = String(x || "").trim().toLowerCase();
    if (EMAIL.test(e) && !out.includes(e)) out.push(e);
  }
  return out.slice(0, max);
}
// O id do evento sai do id da visita: duas sincronizações ao mesmo tempo não criam dois convites.
export const eventoId = (visitaId: string) => "hub" + visitaId.replace(/-/g, "").toLowerCase();
export const linkMeet = (u: unknown) => (/^https:\/\/meet\.google\.com\/[a-z0-9-]+$/i.test(String(u || "")) ? String(u) : null);

const horaDe = (v: Visita) => (/^\d{2}:\d{2}/.test(String(v.hora || "")) ? String(v.hora).slice(0, 5) : "");
const minutos = (v: Visita) => Math.min(Math.max(Number(v.duracao_min) || 60, 15), 720);
function somar(data: string, hora: string, min: number) {
  const [y, m, d] = data.split("-").map(Number), [hh, mm] = hora.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) + min * 60000).toISOString().slice(0, 19);
}
// Brasília não tem horário de verão desde 2019: UTC-3 fixo.
const fimMs = (v: Visita) => Date.parse(somar(v.data, horaDe(v) || "23:59", minutos(v)) + "-03:00");

export function corpoEvento(v: Visita, cliente: string) {
  const hora = horaDe(v);
  const tit = String(v.titulo || "").trim();
  const partes: string[] = [];
  if (String(v.pauta || "").trim()) partes.push("Pauta:\n" + String(v.pauta).trim());
  partes.push(AVISO_GRAVACAO);
  // o convite vai para o cliente: nada de link interno do Hub nem anotação da equipe
  return {
    summary: `Lidera · ${cliente || "Cliente"}` + (tit ? ": " + tit : ""),
    description: partes.join("\n\n"),
    location: String(v.local || "").trim(),
    status: "confirmed",
    start: { dateTime: `${v.data}T${hora}:00`, timeZone: TZ },
    end: { dateTime: somar(v.data, hora, minutos(v)), timeZone: TZ },
    guestsCanModify: false,
    guestsCanInviteOthers: false,
    extendedProperties: { private: { hub_visita: v.id } },
  };
}
async function sha(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function msgErro(r: Resp) {
  const m = String(r.j?.error?.message || ""), motivo = String(r.j?.error?.errors?.[0]?.reason || r.j?.error?.status || "");
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(motivo) || /has not been used in project|is disabled/i.test(m)) return "A API do Google Agenda ou do Meet ainda não está ativada no projeto Google da Lidera.";
  if (/insufficient/i.test(motivo + m)) return "O Google não liberou a permissão. Um administrador precisa conectar o Google Meet de novo.";
  return "Google Meet: " + (m || r.status);
}

const evUrl = (cal: string, id = "", q = "") => `calendars/${encodeURIComponent(cal)}/events${id ? "/" + id : ""}${q ? "?" + q : ""}`;
const linkDe = (ev: Obj) => linkMeet(ev?.hangoutLink) || linkMeet((ev?.conferenceData?.entryPoints || []).find((p: Obj) => p.entryPointType === "video")?.uri);

// Liga a gravação e a transcrição automáticas. Sala criada pela Agenda só muda pelo nome do espaço, não pelo código.
async function ligarRegistros(meet: Ponte, link: string): Promise<{ espaco: string | null; aviso: string | null }> {
  const ruim = "A sala foi criada, mas a gravação e a transcrição automáticas não ligaram. Ligue pelo Meet ao começar.";
  try {
    const g = await meet("spaces/" + link.split("/").pop());
    const nome = String(g.j?.name || "");
    if (!g.ok || !/^spaces\/[\w-]+$/.test(nome)) return { espaco: null, aviso: ruim };
    const mask = "config.artifactConfig.recordingConfig.autoRecordingGeneration,config.artifactConfig.transcriptionConfig.autoTranscriptionGeneration";
    const p = await meet(`${nome}?updateMask=${encodeURIComponent(mask)}`, {
      method: "PATCH",
      body: JSON.stringify({ config: { artifactConfig: { recordingConfig: { autoRecordingGeneration: "ON" }, transcriptionConfig: { autoTranscriptionGeneration: "ON" } } } }),
    });
    return p.ok ? { espaco: nome, aviso: null } : { espaco: null, aviso: ruim };
  } catch {
    return { espaco: null, aviso: ruim };
  }
}

export async function sincronizar(p: Pedido, dep: Dep): Promise<Saida> {
  const agora = dep.agora || Date.now, esperar = dep.esperar || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const { visita: v, sala } = p;

  // ---- não é mais reunião pelo Meet: cancela o que houver ----
  if (!v || !v.meet || v.status === "cancelada") {
    if (!sala) return { acao: "nada", sala: null, avisou: false };
    // reunião que já aconteceu fica na agenda como registro, e ninguém recebe aviso de cancelamento
    const g = await dep.agenda(evUrl(sala.calendario_id, sala.evento_id));
    if (g.status === 404 || g.status === 410 || g.j?.status === "cancelled") return { acao: "cancelada", sala: null, avisou: false };
    if (!g.ok) throw new Error(msgErro(g));
    if (Date.parse(g.j?.end?.dateTime || "") < agora()) return { acao: "nada", sala: null, avisou: false };
    const d = await dep.agenda(evUrl(sala.calendario_id, sala.evento_id, "sendUpdates=all"), { method: "DELETE" });
    if (!d.ok && ![404, 410].includes(d.status)) throw new Error(msgErro(d));
    return { acao: "cancelada", sala: null, avisou: true };
  }
  // ---- visita já realizada ou que já passou: não mexe no evento nem convida ninguém ----
  if (v.status !== "agendada" || fimMs(v) < agora()) return { acao: "nada", sala, avisou: false };
  if (!horaDe(v)) throw new Error("Informe a hora para marcar a reunião pelo Google Meet.");

  const cal = sala?.calendario_id || p.calendario_id, id = sala?.evento_id || eventoId(v.id);
  const base = corpoEvento(v, p.cliente), emails = limparEmails(p.emails);
  const { description: _d, ...semTexto } = base;
  const marca = await sha(JSON.stringify([base, emails]));
  const marca_convite = await sha(JSON.stringify([semTexto, emails])); // pauta fica de fora: ela é salva a cada ajuste e não pode virar um e-mail por vez
  if (sala && sala.marca === marca && sala.link && sala.espaco) return { acao: "nada", sala, avisou: false };

  const novaSala = { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } };
  let r: Resp, acao: Saida["acao"] = "atualizada", avisou = false;
  const mudar = async (avisar: boolean) => {
    const g = await dep.agenda(evUrl(cal, id));
    if (!g.ok) return g;
    const antes: Obj[] = g.j?.status === "cancelled" ? [] : g.j?.attendees || [];
    const attendees = emails.map((email) => {
      const x = antes.find((y) => String(y.email || "").toLowerCase() === email); // guarda o "sim" de quem já respondeu
      return x ? { email, responseStatus: x.responseStatus || "needsAction" } : { email };
    });
    avisar = avisar || g.j?.status === "cancelled"; // alguém apagou o evento no Google: ele volta, e os convidados ficam sabendo
    avisou = avisar;
    return await dep.agenda(evUrl(cal, id, `conferenceDataVersion=1&sendUpdates=${avisar ? "all" : "none"}`), {
      method: "PATCH", body: JSON.stringify({ ...base, attendees, ...(linkDe(g.j) ? {} : { conferenceData: novaSala }) }),
    });
  };
  if (sala) r = await mudar(sala.marca_convite !== marca_convite);
  else {
    acao = "criada"; avisou = true;
    r = await dep.agenda(evUrl(cal, "", "conferenceDataVersion=1&sendUpdates=all"), { method: "POST", body: JSON.stringify({ id, ...base, attendees: emails.map((email) => ({ email })), conferenceData: novaSala }) });
    if (r.status === 409) r = await mudar(false); // já existe: outra sincronização chegou antes, ou a reunião foi cancelada e está voltando
  }
  if ([404, 410].includes(r.status) && sala) throw new Error("O evento desta reunião foi apagado no Google Agenda. Desligue e ligue de novo o Google Meet nesta visita.");
  if (!r.ok) throw new Error(msgErro(r));

  let link = linkDe(r.j);
  for (let i = 0; !link && i < 4; i++) { // o Google pode levar um instante para criar a sala
    await esperar(700 * (i + 1));
    const g = await dep.agenda(evUrl(cal, id));
    if (g.ok) link = linkDe(g.j);
  }
  const reg = !link ? { espaco: null, aviso: "O convite foi enviado, mas o Google ainda não devolveu o link da sala. Sincronize de novo em um minuto." }
    : sala?.espaco && sala.link === link ? { espaco: sala.espaco, aviso: null } : await ligarRegistros(dep.meet, link);
  return { acao, avisou, sala: { calendario_id: cal, evento_id: id, link, marca, marca_convite, ...reg } };
}
