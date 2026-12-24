// hub-ia — escreve o relatório padrão de visita da Lidera a partir do resumo do consultor
// Rotas (sufixo depois de /functions/v1/hub-ia):
//   POST /relatorio  (membro com acesso ao cliente)  {visita_id, notas?}
//        → {relatorio:{kicker,titulo,subtitulo,rotulo,secoes:[{titulo,blocos:[...]}]}, acoes:[{titulo,descricao,lado,responsavel,prazo,prioridade}], resolvidas:[ids], titulo_visita}
// Secrets: GEMINI_API_KEY (a mesma do leitor de notas do Flow). Opcionais: HUB_IA_MODELO, GEMINI_MODEL.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY") || "";
const MODELOS = [...new Set([Deno.env.get("HUB_IA_MODELO") || "gemini-3.1-pro-preview", Deno.env.get("GEMINI_MODEL") || "gemini-3-flash-preview", "gemini-2.5-flash"])];
const PRECO_USD: Record<string, [number, number]> = { "gemini-3-flash-preview": [0.5, 3], "gemini-3.1-pro-preview": [2, 12], "gemini-2.5-flash": [0.3, 2.5] };
const FX_BRL = 5.4;

const admin = createClient(SB_URL, SRK, { auth: { persistSession: false } });
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const erro = (msg: string, status = 400) => json({ erro: msg }, status);

type Quem = { uid: string; email: string; papel: string };
async function quem(req: Request): Promise<Quem | null> {
  const h = req.headers.get("Authorization") || "";
  const jwt = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!jwt || jwt === ANON) return null;
  const anon = createClient(SB_URL, ANON, { auth: { persistSession: false } });
  const { data } = await anon.auth.getUser(jwt);
  if (!data?.user) return null;
  const uid = data.user.id, email = data.user.email || "";
  const { data: p } = await admin.from("perfis").select("papel").eq("id", uid).maybeSingle();
  if (p?.papel === "admin") return { uid, email, papel: "admin" };
  const { data: m } = await admin.from("hub_membros").select("papel").eq("user_id", uid).maybeSingle();
  return m ? { uid, email, papel: m.papel } : null;
}
async function podeCli(q: Quem, clienteId: string) {
  if (q.papel === "admin" || q.papel === "editor") return true;
  if (q.papel !== "consultor") return false;
  const { data } = await admin.from("hub_cliente_equipe").select("user_id").eq("cliente_id", clienteId).eq("user_id", q.uid).maybeSingle();
  return !!data;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
function dataExtenso(iso: string) { const [a, m, d] = iso.split("-").map(Number); return `${d} de ${MESES[m - 1]} de ${a}`; }
function diaSemana(iso: string) { return SEMANA[new Date(iso + "T12:00:00Z").getUTCDay()]; }

const BLOCO = {
  type: "OBJECT",
  properties: {
    tipo: { type: "STRING", enum: ["p", "sub", "itens", "passos", "destaque"] },
    texto: { type: "STRING" },
    titulo: { type: "STRING" },
    itens: { type: "ARRAY", items: { type: "OBJECT", properties: { rotulo: { type: "STRING" }, texto: { type: "STRING" } }, required: ["texto"] } },
  },
  required: ["tipo"],
};
const SCHEMA = {
  type: "OBJECT",
  properties: {
    titulo_visita: { type: "STRING" },
    secoes: { type: "ARRAY", items: { type: "OBJECT", properties: { titulo: { type: "STRING" }, blocos: { type: "ARRAY", items: BLOCO } }, required: ["titulo", "blocos"] } },
    acoes: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          titulo: { type: "STRING" }, descricao: { type: "STRING" }, lado: { type: "STRING", enum: ["lidera", "cliente"] },
          responsavel: { type: "STRING" }, prazo: { type: "STRING" }, prioridade: { type: "STRING", enum: ["alta", "media", "baixa"] },
        },
        required: ["titulo", "lado"],
      },
    },
    resolvidas: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["secoes", "acoes"],
};

const EXEMPLO = `{"titulo_visita":"Liderança do turno, estoque e atendimento no balcão","secoes":[{"titulo":"Resumo da Visita","blocos":[{"tipo":"p","texto":"A visita tratou de três frentes: o posicionamento da Helena como líder do turno da tarde, a organização do estoque e o alinhamento com a equipe do balcão. O objetivo é iniciar o próximo mês com o estoque conferido, os combinados com a equipe em andamento e a conversa com a Helena preparada."}]},{"titulo":"Posicionamento da Helena como Líder do Turno","blocos":[{"tipo":"p","texto":"Retomamos a conversa iniciada no último encontro sobre a liderança do turno da tarde e aprofundamos quais pontos fizeram sentido para a direção e quais ainda precisam ser esclarecidos."},{"tipo":"sub","texto":"Situações trazidas pelo seu Otávio"},{"tipo":"itens","itens":[{"rotulo":"Celular","texto":"Uso frequente do celular durante o expediente."},{"rotulo":"Horários","texto":"Descumprimento de horários em algumas ocasiões."}]},{"tipo":"p","texto":"Na percepção do seu Otávio, essas situações podem enfraquecer o posicionamento da Helena diante da equipe."},{"tipo":"destaque","titulo":"Roteiro da conversa com a Helena","itens":[{"texto":"Apresentar exemplos concretos das situações observadas."},{"texto":"Ouvir como a Helena enxerga essas situações."}]}]},{"titulo":"Alinhamento com a Equipe do Balcão","blocos":[{"tipo":"p","texto":"A Marina realizou uma primeira reunião com a equipe para alinhar o uso do celular, o uso do uniforme e as conversas paralelas durante o atendimento."},{"tipo":"itens","itens":[{"rotulo":"O que já melhorou","texto":"Alguns combinados já trouxeram melhorias no dia a dia do balcão."},{"rotulo":"O que ainda precisa ser retomado","texto":"O uso do celular e a forma de se comunicar com os clientes."}]}]},{"titulo":"Próximos Passos","blocos":[{"tipo":"passos","itens":[{"rotulo":"Conversa com a Helena","texto":"Conduzida pela consultoria no próximo encontro."},{"rotulo":"Contagem do estoque","texto":"Marina organiza a contagem na primeira semana do mês."}]}]}],"acoes":[{"titulo":"Conduzir a conversa de alinhamento com a Helena","descricao":"Seguir o roteiro combinado, com exemplos concretos e escuta.","lado":"lidera","responsavel":"Rafael","prazo":"","prioridade":"alta"},{"titulo":"Organizar a contagem do estoque","descricao":"Contar o estoque para iniciar o mês com tudo conferido.","lado":"cliente","responsavel":"Marina","prazo":"2027-01-08","prioridade":"media"}],"resolvidas":[]}`;

function montarPrompt(ctx: Record<string, any>) {
  const modelo = ctx.visita.modelo as string;
  const porModelo: Record<string, string> = {
    relatorio: `É um RELATÓRIO DE VISITA. Seções típicas: "Resumo da Visita" (um parágrafo com as frentes tratadas e o objetivo), uma seção por tema tratado, e por último "Próximos Passos".`,
    conversa: `É um relatório de CONVERSA INDIVIDUAL com ${ctx.visita.foco || "uma pessoa da equipe"}. Seções típicas: "Resumo da Conversa", "Pontos Fortes Observados", "Pontos de Desenvolvimento", os alinhamentos feitos, "Ações Alinhadas com ${ctx.visita.foco || "a pessoa"}" e "Acompanhamento no Retorno" (com um destaque listando os sinais que a consultoria vai observar).`,
    parecer: `É um PARECER DE VISITA${ctx.visita.foco ? " sobre o acompanhamento de " + ctx.visita.foco : ""}. Seções típicas: "Objetivo da Visita", uma seção por tema trabalhado, "Percepção da Consultoria" (a leitura franca dos consultores, com cuidado) e "Considerações Finais e Próximos Passos".`,
  };
  return `Você é redator(a) sênior do Lidera, consultoria brasileira de gestão de pessoas e liderança. Transforme as anotações do consultor no relatório padrão do Lidera e extraia as ações combinadas.

${porModelo[modelo] || porModelo.relatorio}

REGRAS DE CONTEÚDO
- Não deixe de fora nenhuma decisão, regra combinada, número, nome, data ou responsável que conste nas anotações: cada tema traz o que foi observado e o que ficou combinado sobre ele.
- Use somente o que está nas anotações e no contexto. Não invente fatos, números, nomes, falas, datas nem combinados. Se algo não está nas anotações, não escreva.
- As anotações podem vir soltas, em tópicos, com abreviações ou ditadas. Organize, complete as frases e dê ordem lógica, sem mudar o sentido.
- O que estiver em "notas_internas" é só para você entender o contexto: nunca leve para o relatório.
- Temas delicados (conflitos, comportamento, família na empresa): descreva situações observadas, percepções e combinados com respeito, sem rotular nem julgar pessoas.

REGRAS DE TEXTO
- Português do Brasil, tom profissional, próximo e direto. A consultoria fala na primeira pessoa do plural ("retomamos", "orientamos", "reforçamos").
- Chame as pessoas como aparecem nas anotações, com artigo ("o Rafael", "a Marina", "o seu Otávio").
- Nunca use travessão (— ou –). Use vírgula, dois-pontos ou ponto.
- Sem frases de efeito, sem elogios vazios, sem "é importante ressaltar". Parágrafos de 2 a 4 frases.
- Títulos de seção em estilo de título (iniciais maiúsculas), sem numeração: o sistema numera sozinho.

BLOCOS DISPONÍVEIS EM CADA SEÇÃO
- "p": parágrafo (campo texto).
- "sub": subtítulo curto dentro da seção (campo texto).
- "itens": lista com marcadores; cada item tem "rotulo" curto (opcional, sai em negrito) e "texto".
- "passos": lista numerada com "rotulo" e "texto". Use na seção de próximos passos e em ações alinhadas, dizendo quem faz e quando.
- "destaque": caixa de destaque com "titulo" curto e "itens" (só texto). Use no máximo duas vezes, para roteiro de conversa, sinais a observar ou o combinado central.
- De 4 a 7 seções. A última sempre traz os próximos passos.

AÇÕES (campo "acoes")
- Liste toda ação concreta combinada ou claramente necessária segundo as anotações. Nada de ação genérica.
- "lado": "cliente" quando quem executa é alguém da empresa cliente; "lidera" quando é um consultor do Lidera (${(ctx.consultores || []).join(", ") || "consultoria"}) ou "a consultoria".
- "titulo": curto, começando com verbo no infinitivo. "descricao": uma frase com o que precisa acontecer. "responsavel": primeiro nome de quem faz (vazio se as anotações não dizem).
- "prazo": data AAAA-MM-DD só quando as anotações indicarem data ou período claro (ex.: "primeira semana de janeiro" vira a sexta-feira dessa semana). Sem indicação, deixe vazio. A visita foi em ${ctx.visita.data} (${diaSemana(ctx.visita.data)}).
- "prioridade": alta, media ou baixa.
- "resolvidas": ids das pendências anteriores que as anotações dizem claramente que foram concluídas. Na dúvida, não inclua.
- Não repita em "acoes" uma pendência anterior que já está na lista: ela já existe no sistema. Só crie ação nova para combinados novos desta visita.
- "titulo_visita": resumo do encontro em até 8 palavras, sem ponto final.

EXEMPLO DE SAÍDA (outro cliente, só para mostrar formato e tom)
${EXEMPLO}

DADOS DESTA VISITA
${JSON.stringify(ctx, null, 1)}`;
}

const USO: { modelo: string; entrada: number; saida: number; raciocinio: number }[] = [];
async function gemini(modelo: string, prompt: string, prazoMs: number) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), Math.max(5000, prazoMs));
  try {
    const body = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, maxOutputTokens: 12000, ...(/^gemini-3/.test(modelo) ? { thinkingConfig: { thinkingLevel: "low" } } : { temperature: 0.4 }) },
    };
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${GEMINI_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal });
    if (!r.ok) return { ok: false, status: r.status, detalhe: (await r.text().catch(() => "")).slice(0, 300) };
    const g = await r.json();
    const um = g?.usageMetadata || {};
    USO.push({ modelo, entrada: +um.promptTokenCount || 0, saida: +um.candidatesTokenCount || 0, raciocinio: +um.thoughtsTokenCount || 0 });
    const txt = (g?.candidates?.[0]?.content?.parts || []).map((p: any) => p?.text || "").join("");
    try { return { ok: true, status: 200, detalhe: "", parsed: JSON.parse(txt) }; } catch { return { ok: false, status: 502, detalhe: "resposta fora do formato" }; }
  } catch (_e) {
    return { ok: false, status: ctl.signal.aborted ? 504 : 502, detalhe: ctl.signal.aborted ? "tempo esgotado" : "sem contato com a IA" };
  } finally { clearTimeout(tm); }
}

const limpa = (s: unknown, max = 4000) => String(s ?? "").replace(/\s*[—–]\s*/g, ", ").replace(/[ \t]+/g, " ").trim().slice(0, max);
function normalizar(p: any) {
  const secoes = (Array.isArray(p?.secoes) ? p.secoes : []).slice(0, 10).map((s: any) => ({
    titulo: limpa(s?.titulo, 160).replace(/^\d+[\.\)]\s*/, ""),
    blocos: (Array.isArray(s?.blocos) ? s.blocos : []).slice(0, 20).map((b: any) => {
      const tipo = ["p", "sub", "itens", "passos", "destaque"].includes(b?.tipo) ? b.tipo : "p";
      if (tipo === "p" || tipo === "sub") return { tipo, texto: limpa(b?.texto, tipo === "p" ? 3000 : 200) };
      const itens = (Array.isArray(b?.itens) ? b.itens : []).slice(0, 15).map((i: any) => ({ rotulo: limpa(i?.rotulo, 120).replace(/[:\.]$/, ""), texto: limpa(i?.texto, 1500) })).filter((i: any) => i.texto || i.rotulo);
      return tipo === "destaque" ? { tipo, titulo: limpa(b?.titulo, 160), itens } : { tipo, itens };
    }).filter((b: any) => (b.texto && b.texto.length) || (b.itens && b.itens.length)),
  })).filter((s: any) => s.titulo && s.blocos.length);
  const acoes = (Array.isArray(p?.acoes) ? p.acoes : []).slice(0, 30).map((a: any) => ({
    titulo: limpa(a?.titulo, 200).replace(/\.$/, ""), descricao: limpa(a?.descricao, 800), lado: a?.lado === "cliente" ? "cliente" : "lidera",
    responsavel: limpa(a?.responsavel, 80), prazo: /^\d{4}-\d{2}-\d{2}$/.test(String(a?.prazo || "")) ? a.prazo : null,
    prioridade: ["alta", "media", "baixa"].includes(a?.prioridade) ? a.prioridade : "media",
  })).filter((a: any) => a.titulo);
  return { secoes, acoes, resolvidas: (Array.isArray(p?.resolvidas) ? p.resolvidas : []).map(String), titulo_visita: limpa(p?.titulo_visita, 120).replace(/\.$/, "") };
}
// cabeçalho do documento: montado aqui, sempre igual ao padrão
export function cabecalho(modelo: string, cliente: string, foco: string, data: string) {
  const f = (foco || "").trim();
  if (modelo === "conversa") return { rotulo: "RELATÓRIO DE VISITA | CONFIDENCIAL", kicker: "RELATÓRIO DE VISITA | CONVERSA INDIVIDUAL", titulo: f ? `${cliente}: ${f}` : cliente, subtitulo: `Consultoria Lidera · Visita de ${dataExtenso(data)}` };
  if (modelo === "parecer") return { rotulo: "PARECER DE VISITA | CONFIDENCIAL", kicker: "PARECER DE VISITA DE CONSULTORIA" + (f ? ` | ACOMPANHAMENTO: ${f.toUpperCase()}` : ""), titulo: cliente, subtitulo: `Consultoria Lidera · Visita de ${dataExtenso(data)}` };
  return { rotulo: "RELATÓRIO DE VISITA | CONFIDENCIAL", kicker: "RELATÓRIO DE VISITA DE CONSULTORIA", titulo: cliente, subtitulo: `Consultoria Lidera · Visita de ${dataExtenso(data)}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const rota = new URL(req.url).pathname.replace(/^.*\/hub-ia/, "") || "/";
  const t0 = Date.now();
  try {
    if (req.method !== "POST" || rota !== "/relatorio") return erro("Rota não encontrada.", 404);
    const q = await quem(req);
    if (!q) return erro("Não autorizado.", 401);
    if (!GEMINI_KEY) return erro("A chave da IA não está configurada.", 500);
    const b = await req.json();
    const { data: v } = await admin.from("hub_visitas").select("*").eq("id", b.visita_id || "").maybeSingle();
    if (!v) return erro("Visita não encontrada.", 404);
    if (!(await podeCli(q, v.cliente_id))) return erro("Sem permissão neste cliente.", 403);
    const notas = String(b.notas ?? v.notas ?? "").trim();
    if (notas.length < 40) return erro("Escreva um pouco mais nas anotações da visita antes de gerar o relatório.", 400);
    const { data: c } = await admin.from("hub_clientes").select("nome,segmento,servico,objetivo,contatos").eq("id", v.cliente_id).maybeSingle();
    const { data: mem } = await admin.from("hub_membros").select("user_id,nome");
    const nomes = (v.consultores || []).map((u: string) => (mem || []).find((m: any) => m.user_id === u)?.nome).filter(Boolean).map((n: string) => n.split(" ")[0]);
    const { data: pend } = await admin.from("hub_tarefas").select("id,titulo,lado,resp_nome,prazo,status").eq("cliente_id", v.cliente_id).eq("rascunho", false).in("status", ["a_fazer", "andamento"]).or(`visita_id.is.null,visita_id.neq.${v.id}`).order("prazo", { nullsFirst: false }).limit(40);
    const ctx = {
      cliente: { nome: c?.nome || "", segmento: c?.segmento || "", trabalho: c?.servico || "", objetivo_do_projeto: c?.objetivo || "", pessoas: (c?.contatos || []).map((p: any) => [p.nome, p.cargo].filter(Boolean).join(", ")).filter(Boolean) },
      visita: { data: v.data, tipo: v.tipo, modelo: v.modelo, foco: v.foco || "", participantes: v.participantes || "", local: v.local || "", pauta: v.pauta || "" },
      consultores: nomes,
      pendencias_anteriores: (pend || []).map((p: any) => ({ id: p.id, titulo: p.titulo, com: p.lado === "cliente" ? "cliente" : "Lidera", responsavel: p.resp_nome || "", prazo: p.prazo || "" })),
      anotacoes_do_consultor: notas.slice(0, 60000),
      notas_internas: String(v.notas_internas || "").slice(0, 6000),
    };
    const prompt = montarPrompt(ctx);
    let res: any = null, usado = "";
    for (const m of MODELOS) {
      const resta = 140000 - (Date.now() - t0);
      if (resta < 15000) break;
      res = await gemini(m, prompt, Math.min(resta - 5000, 110000));
      if (res.ok) { usado = m; break; }
      if (res.status === 429 || res.status === 503) { await new Promise((r) => setTimeout(r, 2500)); res = await gemini(m, prompt, Math.min(140000 - (Date.now() - t0) - 5000, 90000)); if (res.ok) { usado = m; break; } }
    }
    const custo = USO.reduce((s, u) => { const p = PRECO_USD[u.modelo] || [0.5, 3]; return s + (u.entrada * p[0] + (u.saida + u.raciocinio) * p[1]) / 1e6 * FX_BRL; }, 0);
    try {
      await admin.from("ia_uso").insert({ org_id: null, email: q.email, modo: "hub-relatorio", modelos: [...new Set(USO.map((u) => u.modelo))].join("+"), chamadas: USO.length, entrada: USO.reduce((s, u) => s + u.entrada, 0), saida: USO.reduce((s, u) => s + u.saida, 0), raciocinio: USO.reduce((s, u) => s + u.raciocinio, 0), custo_est: Math.round(custo * 10000) / 10000, revisada: false, ok: !!res?.ok, ms: Date.now() - t0 });
    } catch (_e) { /* registro é melhor esforço */ }
    USO.length = 0;
    if (!res?.ok) return erro("A IA não respondeu agora (" + (res?.detalhe || res?.status || "sem resposta") + "). Tente de novo em instantes.", 502);
    const n = normalizar(res.parsed);
    if (!n.secoes.length) return erro("A IA não conseguiu montar o relatório com essas anotações. Tente detalhar um pouco mais.", 502);
    const ids = new Set((pend || []).map((p: any) => p.id));
    return json({ ok: true, modelo: usado, ms: Date.now() - t0, relatorio: { ...cabecalho(v.modelo, c?.nome || "", v.foco || "", v.data), secoes: n.secoes }, acoes: n.acoes, resolvidas: n.resolvidas.filter((i: string) => ids.has(i)), titulo_visita: n.titulo_visita });
  } catch (e) {
    return erro((e as Error).message || String(e), 500);
  }
});
