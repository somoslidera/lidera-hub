// deno test supabase/functions/hub-drive/transcricao.test.ts
import type { Resp } from "./meet.ts";
import { coletar, filtroSala, idDe, montarTexto, nomeDe } from "./transcricao.ts";

const ok = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const igual = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
const T0 = Date.parse("2027-01-10T17:00:00Z"), em = (s: number) => new Date(T0 + s * 1000).toISOString();
const AGORA = T0 + 3600_000;
// deno-lint-ignore no-explicit-any
type Obj = any;

// Meet falso: uma chamada, uma transcrição, falas em páginas
function meet(op: { estado?: string; fim?: string | null; falas?: Obj[]; status?: number; pagina?: number } = {}) {
  const log: string[] = [];
  const falas = op.falas || [
    { participant: "p/1", text: "Bom dia.", startTime: em(2), endTime: em(3) },
    { participant: "p/1", text: "Vamos começar.", startTime: em(5), endTime: em(7) },
    { participant: "p/2", text: "Bom dia, pessoal.", startTime: em(9), endTime: em(11) },
  ];
  const fim = op.fim === undefined ? em(1800) : op.fim;
  const ponte = (path: string): Promise<Resp> => {
    log.push(path);
    const r = (j: Obj, status = 200): Promise<Resp> => Promise.resolve({ ok: status < 300, status, j });
    if (op.status) return r({ error: { message: "Request had insufficient authentication scopes.", status: "PERMISSION_DENIED" } }, op.status);
    if (path.startsWith("conferenceRecords?")) return r({ conferenceRecords: [{ name: "conferenceRecords/a", startTime: em(0), ...(fim ? { endTime: fim } : {}) }] });
    if (path.includes("/entries")) {
      const n = op.pagina || 100, i = Number(new URLSearchParams(path.split("?")[1]).get("pageToken") || 0);
      return r({ transcriptEntries: falas.slice(i, i + n), ...(i + n < falas.length ? { nextPageToken: String(i + n) } : {}) });
    }
    if (path.includes("/participants")) return r({ participants: [{ name: "p/1", signedinUser: { displayName: "Ana: Lidera" } }, { name: "p/2", anonymousUser: { displayName: "Beto" } }] });
    if (path.includes("/transcripts")) return r({ transcripts: [{ name: "conferenceRecords/a/transcripts/t1", state: op.estado || "FILE_GENERATED", startTime: em(0), ...(fim ? { endTime: fim } : {}) }] });
    return r({}, 404);
  };
  return { log, dep: { meet: ponte, agora: () => AGORA } };
}
const sala = { espaco: "spaces/xyz", link: "https://meet.google.com/abc-defg-hij", lidas: [] as string[] };

Deno.test("traz a transcrição da sala, com quem falou e o tempo", async () => {
  const m = meet(), c = await coletar(sala, m.dep);
  igual(c.novas.length, 1, "novas"); igual(c.andamento, false, "terminou"); igual(c.novas[0].dur_s, 1800, "duração");
  igual(c.novas[0].texto, "[00:02] Ana Lidera: Bom dia. Vamos começar.\n[00:09] Beto: Bom dia, pessoal.", "texto");
  ok(decodeURIComponent(m.log[0]).includes('filter=space.name = "spaces/xyz"'), "filtra pela sala");
});
Deno.test("transcrição já lida não é buscada de novo", async () => {
  const m = meet(), c = await coletar({ ...sala, lidas: ["conferenceRecords/a/transcripts/t1"] }, m.dep);
  igual(c.novas, [], "novas"); ok(!m.log.some((l) => l.includes("/entries")), "não baixa as falas");
});
Deno.test("o mesmo registro dá sempre o mesmo id, e no formato uuid", async () => {
  igual(await idDe("x"), await idDe("x"), "estável"); ok(await idDe("x") !== await idDe("y"), "distinto");
  ok(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(await idDe("x")), "uuid");
});
Deno.test("reunião em andamento espera", async () => {
  const c = await coletar(sala, meet({ estado: "STARTED", fim: null }).dep);
  igual([c.novas.length, c.andamento], [0, true], "espera");
});
Deno.test("encerrada há pouco espera; encerrada há mais de 15 minutos entra sem o documento", async () => {
  igual((await coletar(sala, meet({ estado: "ENDED", fim: em(3300) }).dep)).andamento, true, "há 5 minutos");
  igual((await coletar(sala, meet({ estado: "ENDED", fim: em(1800) }).dep)).novas.length, 1, "há 30 minutos");
});
Deno.test("lê todas as páginas de falas", async () => {
  const falas = Array.from({ length: 25 }, (_, i) => ({ participant: i % 2 ? "p/1" : "p/2", text: "fala " + i, startTime: em(i * 60), endTime: em(i * 60 + 5) }));
  const c = await coletar(sala, meet({ falas, pagina: 10 }).dep);
  igual(c.novas[0].texto.split("\n").length, 25, "falas");
});
Deno.test("falta de permissão vira uma mensagem clara", async () => {
  let msg = ""; try { await coletar(sala, meet({ status: 403 }).dep); } catch (e) { msg = (e as Error).message; }
  ok(/conectar o Google Meet de novo/.test(msg), msg);
});
Deno.test("sem identificador da sala usa o código do link; sem nenhum, não chama o Google", async () => {
  igual(filtroSala(null, sala.link), 'space.meeting_code = "abc-defg-hij"', "código");
  igual(filtroSala('spaces/x" OR 1', "https://mal.test/a"), null, "nada fora do formato entra no filtro");
  const m = meet(); await coletar({ espaco: null, link: null, lidas: [] }, m.dep); igual(m.log, [], "sem chamadas");
});
Deno.test("nome vazio, fala vazia, hora acima de uma hora e pausa longa", () => {
  igual(nomeDe({}), "Participante", "sem nome");
  const t = montarTexto([{ participant: "a", text: "um", startTime: em(3601), endTime: em(3602) }, { participant: "a", text: " ", startTime: em(3603) }, { participant: "a", text: "dois", startTime: em(3700), endTime: em(3701) }], new Map(), em(0));
  igual(t, "[1:00:01] Participante: um\n[1:01:40] Participante: dois", "texto");
});
