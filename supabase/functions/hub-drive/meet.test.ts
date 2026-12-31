// deno test supabase/functions/hub-drive/meet.test.ts
import { AVISO_GRAVACAO, eventoId, limparEmails, linkMeet, type Resp, type Sala, sincronizar, type Visita } from "./meet.ts";

const ok = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const igual = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); };

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const AGORA = Date.parse("2027-01-05T12:00:00-03:00");
const visita = (x: Partial<Visita> = {}): Visita => ({ id: ID, data: "2027-01-10", hora: "14:00", duracao_min: 60, tipo: "online", titulo: "Devolutiva", local: null, pauta: "Resultados", status: "agendada", meet: true, ...x });

// Google falso: guarda os eventos e anota cada chamada
function google(op: { semLink?: number; meetFalha?: boolean } = {}) {
  // deno-lint-ignore no-explicit-any
  const evs = new Map<string, any>();
  const log: { m: string; path: string }[] = [];
  let pend = op.semLink || 0;
  // deno-lint-ignore no-explicit-any
  const r = (status: number, j: any = {}): Resp => ({ ok: status < 300, status, j: structuredClone(j) });
  const agenda = (path: string, init: RequestInit = {}) => {
    const m = init.method || "GET";
    log.push({ m, path });
    const id = (path.match(/\/events\/([^?]+)/) || [])[1], b = init.body ? JSON.parse(String(init.body)) : {};
    if (m === "POST") {
      if (evs.has(b.id)) return Promise.resolve(r(409));
      const ev = { ...b, conferenceData: undefined, hangoutLink: "https://meet.google.com/abc-defg-hij" };
      evs.set(b.id, ev);
      if (pend > 0) return Promise.resolve(r(200, { ...ev, hangoutLink: undefined }));
      return Promise.resolve(r(200, ev));
    }
    const ev = evs.get(id);
    if (!ev) return Promise.resolve(r(404));
    if (m === "GET") { if (pend > 0) { pend--; return Promise.resolve(r(200, { ...ev, hangoutLink: undefined })); } return Promise.resolve(r(200, ev)); }
    if (m === "PATCH") { Object.assign(ev, b); return Promise.resolve(r(200, ev)); }
    if (m === "DELETE") { ev.status = "cancelled"; return Promise.resolve(r(204)); }
    return Promise.resolve(r(400));
  };
  const meet = (path: string, init: RequestInit = {}) => {
    log.push({ m: "MEET " + (init.method || "GET"), path });
    if (op.meetFalha) return Promise.resolve(r(403));
    return Promise.resolve(r(200, { name: "spaces/xyz123" }));
  };
  return { evs, log, dep: { agenda, meet, agora: () => AGORA, esperar: () => Promise.resolve() }, emails: () => log.filter((l) => l.path.includes("sendUpdates=all")).length };
}
const pedido = (v: Visita | null, sala: Sala | null, emails = ["equipe@lidera.test", "cliente@x.test"]) => ({ visita: v, cliente: "Cliente X", emails, sala, calendario_id: "cal@g" });

Deno.test("marcar cria um só evento, com sala, convidados e gravação ligada", async () => {
  const g = google();
  const s = await sincronizar(pedido(visita(), null), g.dep);
  igual(g.evs.size, 1, "eventos"); igual(s.acao, "criada", "ação");
  const ev = g.evs.get(eventoId(ID));
  igual(ev.attendees.map((a: { email: string }) => a.email), ["equipe@lidera.test", "cliente@x.test"], "convidados");
  ok(ev.description.includes(AVISO_GRAVACAO), "o convite avisa da gravação");
  ok(!/#v\/|hub\./.test(ev.description), "o convite não leva link interno");
  igual(ev.end.dateTime, "2027-01-10T15:00:00", "término");
  igual(s.sala?.espaco, "spaces/xyz123", "espaço"); igual(s.sala?.aviso, null, "sem aviso");
  ok(g.log.some((l) => l.m === "MEET PATCH" && l.path.startsWith("spaces/xyz123?")), "liga os registros pelo nome do espaço");
});
Deno.test("sincronizar de novo sem mudança não chama o Google", async () => {
  const g = google(); const s = await sincronizar(pedido(visita(), null), g.dep); const n = g.log.length;
  const t = await sincronizar(pedido(visita(), s.sala), g.dep);
  igual(t.acao, "nada", "ação"); igual(g.log.length, n, "chamadas");
});
Deno.test("remarcar muda o mesmo evento, avisa e guarda quem já confirmou", async () => {
  const g = google(); const s = await sincronizar(pedido(visita(), null), g.dep);
  g.evs.get(eventoId(ID)).attendees[1].responseStatus = "accepted";
  const t = await sincronizar(pedido(visita({ hora: "16:00" }), s.sala), g.dep);
  igual(g.evs.size, 1, "eventos"); igual(t.avisou, true, "avisou"); igual(g.evs.get(eventoId(ID)).start.dateTime, "2027-01-10T16:00:00", "hora");
  igual(g.evs.get(eventoId(ID)).attendees[1].responseStatus, "accepted", "resposta");
});
Deno.test("mudar só a pauta atualiza o evento sem mandar e-mail", async () => {
  const g = google(); const s = await sincronizar(pedido(visita(), null), g.dep); const n = g.emails();
  const t = await sincronizar(pedido(visita({ pauta: "Outra pauta" }), s.sala), g.dep);
  igual(t.acao, "atualizada", "ação"); igual(t.avisou, false, "avisou"); igual(g.emails(), n, "e-mails");
  ok(g.evs.get(eventoId(ID)).description.includes("Outra pauta"), "pauta nova");
});
for (const [nome, v] of [["cancelar", visita({ status: "cancelada" })], ["desligar o Meet", visita({ meet: false })], ["excluir a visita", null]] as [string, Visita | null][]) {
  Deno.test(nome + " cancela o evento e avisa", async () => {
    const g = google(); const s = await sincronizar(pedido(visita(), null), g.dep);
    const t = await sincronizar(pedido(v, s.sala), g.dep);
    igual([t.acao, t.sala, t.avisou], ["cancelada", null, true], "saída"); igual(g.evs.get(eventoId(ID)).status, "cancelled", "evento");
  });
}
Deno.test("reativar depois de cancelar volta com o mesmo evento e avisa", async () => {
  const g = google(); const s = await sincronizar(pedido(visita(), null), g.dep);
  await sincronizar(pedido(visita({ status: "cancelada" }), s.sala), g.dep);
  const t = await sincronizar(pedido(visita(), null), g.dep);
  igual(g.evs.size, 1, "eventos"); igual(g.evs.get(eventoId(ID)).status, "confirmed", "evento"); igual(t.avisou, true, "avisou"); ok(t.sala?.link, "link");
});
Deno.test("duas sincronizações ao mesmo tempo não criam dois eventos nem dois convites", async () => {
  const g = google();
  await Promise.all([sincronizar(pedido(visita(), null), g.dep), sincronizar(pedido(visita(), null), g.dep)]);
  igual(g.evs.size, 1, "eventos");
  igual(g.log.filter((l) => l.m === "PATCH" && l.path.includes("sendUpdates=all")).length, 0, "aviso repetido");
});
Deno.test("reunião que já passou não convida, não muda e não manda cancelamento", async () => {
  const g = google(); const s = await sincronizar(pedido(visita(), null), g.dep); const n = g.emails();
  const depois = { ...g.dep, agora: () => Date.parse("2027-01-11T12:00:00-03:00") };
  igual((await sincronizar(pedido(visita({ titulo: "Outro" }), s.sala), depois)).acao, "nada", "mudar");
  igual((await sincronizar(pedido(null, s.sala), depois)).avisou, false, "excluir");
  igual(g.emails(), n, "e-mails"); igual(g.evs.get(eventoId(ID)).status, "confirmed", "fica como registro");
});
Deno.test("sala demora a sair: espera e devolve o link", async () => {
  const s = await sincronizar(pedido(visita(), null), google({ semLink: 2 }).dep);
  igual(s.sala?.link, "https://meet.google.com/abc-defg-hij", "link");
});
Deno.test("gravação que não ligou vira aviso, e a tentativa seguinte resolve sem novo e-mail", async () => {
  const g = google({ meetFalha: true }); const s = await sincronizar(pedido(visita(), null), g.dep);
  ok(s.sala?.link && s.sala.aviso && !s.sala.espaco, "aviso com link"); const n = g.emails();
  const bom = google(); bom.evs.set(eventoId(ID), g.evs.get(eventoId(ID)));
  const t = await sincronizar(pedido(visita(), s.sala), bom.dep);
  igual(t.sala?.aviso, null, "aviso"); igual(bom.emails() + n, n, "e-mails");
});
Deno.test("sem hora não marca", async () => {
  let e = ""; try { await sincronizar(pedido(visita({ hora: null }), null), google().dep); } catch (x) { e = (x as Error).message; }
  ok(e.includes("Informe a hora"), "erro claro");
});
Deno.test("e-mails e link são conferidos", () => {
  igual(limparEmails(["A@x.com", "a@x.com", "ruim", "b@x.com, c@x.com", null]), ["a@x.com"], "e-mails");
  igual(linkMeet("https://meet.google.com.evil.test/abc"), null, "link de fora");
});
