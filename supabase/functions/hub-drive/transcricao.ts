// Transcrição do Google Meet: acha as chamadas feitas na sala da visita e monta o texto no formato que o Hub já usa.
// Como em meet.ts, aqui fica só a regra (sem banco e sem segredo): `deno test`.
// A ligação é pelo identificador da sala, nunca pelo título. O Google apaga chamadas e falas 30 dias depois.
import { linkMeet, msgErro, type Ponte } from "./meet.ts";

// deno-lint-ignore no-explicit-any
type Obj = any;
export type Nova = { nome: string; gravacao: string; inicio: string; dur_s: number; texto: string };
export type Coleta = { novas: Nova[]; andamento: boolean; chamadas: number };

const FOLGA_MS = 15 * 60000; // encerrada há mais que isso: as falas já estão completas, mesmo sem o documento no Drive
const MAX_PAGINAS = 100; // 100 páginas de 100 falas: bem mais que um dia de reunião

async function listar(meet: Ponte, path: string, campo: string, tam: number): Promise<Obj[]> {
  const out: Obj[] = [];
  let token = "";
  for (let i = 0; i < MAX_PAGINAS; i++) {
    const r = await meet(`${path}${path.includes("?") ? "&" : "?"}pageSize=${tam}${token ? "&pageToken=" + encodeURIComponent(token) : ""}`);
    if (!r.ok) throw new Error(msgErro(r));
    out.push(...(r.j?.[campo] || []));
    token = String(r.j?.nextPageToken || "");
    if (!token) return out;
  }
  throw new Error("A transcrição é longa demais para trazer de uma vez."); // melhor avisar do que guardar pela metade
}

export function filtroSala(espaco: string | null, link: string | null): string | null {
  if (/^spaces\/[\w-]+$/.test(espaco || "")) return `space.name = "${espaco}"`;
  const cod = linkMeet(link)?.split("/").pop(); // sala em que a gravação automática não ligou, mas alguém ligou na hora
  return cod ? `space.meeting_code = "${cod}"` : null;
}
// o mesmo registro do Google dá sempre o mesmo id: repetir a busca não duplica
export async function idDe(nome: string) {
  const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("meet:" + nome)))].slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const s = h.map((b) => b.toString(16).padStart(2, "0")).join("");
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join("-");
}
const p2 = (n: number) => String(n).padStart(2, "0");
const marca = (s: number) => (s >= 3600 ? Math.floor(s / 3600) + ":" + p2(Math.floor((s % 3600) / 60)) : p2(Math.floor(s / 60))) + ":" + p2(s % 60);
export function nomeDe(p: Obj) {
  const n = String(p?.signedinUser?.displayName || p?.anonymousUser?.displayName || p?.phoneUser?.displayName || "");
  return n.replace(/[:\[\]\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40).trim() || "Participante"; // a tela separa nome e fala pelos dois-pontos
}
// "[MM:SS] Nome: fala", juntando as falas seguidas da mesma pessoa
export function montarTexto(falas: Obj[], nomes: Map<string, string>, inicio: string) {
  const zero = Date.parse(inicio);
  const out: { quem: string; s: number; fim: number; t: string }[] = [];
  const ordem = falas.map((f) => ({ f, ms: Date.parse(f.startTime) || zero })).sort((a, b) => a.ms - b.ms);
  for (const { f, ms } of ordem) {
    const t = String(f.text || "").replace(/\s+/g, " ").trim();
    if (!t) continue;
    const s = Math.max(0, Math.floor((ms - zero) / 1000)), fim = Math.max(s, Math.floor(((Date.parse(f.endTime) || ms) - zero) / 1000));
    const u = out[out.length - 1], quem = String(f.participant || "");
    if (u && u.quem === quem && s - u.fim <= 20 && u.t.length + t.length < 600) { u.t += " " + t; u.fim = fim; } else out.push({ quem, s, fim, t });
  }
  return out.map((x) => `[${marca(x.s)}] ${nomes.get(x.quem) || "Participante"}: ${x.t}`).join("\n");
}

export async function coletar(p: { espaco: string | null; link: string | null; lidas: string[] }, dep: { meet: Ponte; agora?: () => number }): Promise<Coleta> {
  const agora = (dep.agora || Date.now)(), filtro = filtroSala(p.espaco, p.link);
  const out: Coleta = { novas: [], andamento: false, chamadas: 0 };
  if (!filtro) return out;
  const chamadas = await listar(dep.meet, "conferenceRecords?filter=" + encodeURIComponent(filtro), "conferenceRecords", 100);
  out.chamadas = chamadas.length;
  for (const c of chamadas) {
    if (!c.endTime) out.andamento = true;
    let nomes: Map<string, string> | null = null;
    for (const t of await listar(dep.meet, c.name + "/transcripts", "transcripts", 100)) {
      if (p.lidas.includes(t.name)) continue;
      const pronta = t.state === "FILE_GENERATED" || (t.state === "ENDED" && agora - Date.parse(t.endTime || c.endTime || "") > FOLGA_MS);
      if (!pronta) { out.andamento = true; continue; }
      nomes ||= new Map((await listar(dep.meet, c.name + "/participants", "participants", 250)).map((x) => [String(x.name), nomeDe(x)]));
      const falas = await listar(dep.meet, t.name + "/entries", "transcriptEntries", 100);
      const inicio = t.startTime || c.startTime, fim = t.endTime || c.endTime || inicio;
      out.novas.push({ nome: t.name, gravacao: await idDe(t.name), inicio, dur_s: Math.max(0, Math.round((Date.parse(fim) - Date.parse(inicio)) / 1000)) || 0, texto: montarTexto(falas, nomes, inicio) });
    }
  }
  out.novas.sort((a, b) => Date.parse(a.inicio) - Date.parse(b.inicio));
  return out;
}
