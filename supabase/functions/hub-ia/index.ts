// hub-ia — escreve o relatório padrão de visita da Lidera a partir do resumo do consultor
// Rotas (sufixo depois de /functions/v1/hub-ia):
//   POST /relatorio  (membro com acesso ao cliente)  {visita_id, notas?}
//        → {relatorio:{kicker,titulo,subtitulo,rotulo,secoes:[{titulo,blocos:[...]}]}, acoes:[{titulo,descricao,lado,responsavel,prazo,prioridade}], resolvidas:[ids], titulo_visita}
//        Usa as anotações do consultor e, quando houver, a transcrição das gravações da visita.
//   POST /audio/transcrever {audio_id, refazer?, dados_b64?, dados_mime?} → {audio}
//        transcreve um trecho. O áudio vem do Drive (pasta do cliente); num áudio longo enviado inteiro, o navegador pode mandar
//        só o pedaço daquele trecho em dados_b64, e aí a IA recebe e cobra apenas esse pedaço.
//   POST /audio/preparar {gravacao} → {dur_s}                áudio longo enviado inteiro: leva o arquivo para a IA e devolve a duração
// Secrets: GEMINI_API_KEY (a mesma do leitor de notas do Flow), GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET (os do hub-drive).
// Opcionais: HUB_IA_MODELO, GEMINI_MODEL, HUB_IA_MODELO_AUDIO.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY") || "";
const MODELOS = [...new Set([Deno.env.get("HUB_IA_MODELO") || "gemini-3.1-pro-preview", Deno.env.get("GEMINI_MODEL") || "gemini-3-flash-preview", "gemini-2.5-flash"])];
const MODELOS_AUDIO = [...new Set([Deno.env.get("HUB_IA_MODELO_AUDIO") || "gemini-3.1-pro-preview", "gemini-3-flash-preview", "gemini-3.5-flash-lite"])];
const PRECO_USD: Record<string, [number, number]> = { "gemini-3-flash-preview": [0.5, 3], "gemini-3.1-pro-preview": [2, 12], "gemini-2.5-flash": [0.3, 2.5], "gemini-3.5-flash-lite": [0.3, 2.5] };
const GID = Deno.env.get("GOOGLE_CLIENT_ID") || "";
const GSEC = Deno.env.get("GOOGLE_CLIENT_SECRET") || "";
const G_API = "https://generativelanguage.googleapis.com";
const INLINE_MAX = 14 * 1024 * 1024; // acima disso o áudio vai pela área de arquivos da IA
const ARQ_MAX = 600 * 1024 * 1024;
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
  return `Você é redator(a) sênior do Lidera, consultoria brasileira de gestão de pessoas e liderança. Transforme o material da visita no relatório padrão do Lidera e extraia as ações combinadas.

FONTES
- "anotacoes_do_consultor": o que o consultor escreveu ou ditou sobre a visita.
- "transcricao_da_reuniao" (quando houver): a gravação da reunião transcrita automaticamente, com a marca de tempo e quem falou. É a conversa bruta.
- Use a transcrição para recuperar com fidelidade o que foi tratado, observado, decidido e combinado, com nomes, números, datas e responsáveis. Não reproduza falas ao pé da letra, não mencione "gravação" nem "transcrição" no texto, e deixe de fora amenidades, conversa paralela, repetições e assuntos que não são da consultoria.
- A transcrição pode trazer erro de escuta em nomes e termos: prefira a grafia que aparece no contexto (pessoas do cliente, consultores) e nas anotações.
- A indicação de quem falou pode vir trocada na transcrição: confie mais no conteúdo e no contexto do que no rótulo de quem falou.
- Se anotações e transcrição divergirem, vale a anotação do consultor. O que o consultor anotou mostra o que ele considera mais importante.
- Onde estas instruções dizem "anotações", entenda as anotações e a transcrição juntas.

${porModelo[modelo] || porModelo.relatorio}

REGRAS DE CONTEÚDO
- Não deixe de fora nenhuma decisão, regra combinada, número, nome, data ou responsável que conste nas anotações: cada tema traz o que foi observado e o que ficou combinado sobre ele.
- Use somente o que está nas anotações, na transcrição e no contexto. Não invente fatos, números, nomes, falas, datas nem combinados. Se algo não está nas anotações, não escreva.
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

type Uso = { modelo: string; entrada: number; saida: number; raciocinio: number };
async function gemini(modelo: string, prompt: string, prazoMs: number, USO: Uso[]) {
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

// ---------- gravações: Drive, área de arquivos da IA e transcrição ----------
async function driveToken(): Promise<string> {
  const { data } = await admin.from("hub_config").select("valor").eq("chave", "google").maybeSingle();
  const g = data?.valor;
  if (!g?.refresh_token) throw new Error("Google Drive não conectado.");
  if (g.access_token && g.expira && g.expira > Date.now() / 1000 + 60) return g.access_token;
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: GID, client_secret: GSEC, refresh_token: g.refresh_token, grant_type: "refresh_token" }) });
  const j = await r.json();
  if (!j.access_token) throw new Error("Falha ao renovar o acesso ao Google: " + (j.error_description || j.error || r.status));
  await admin.from("hub_config").upsert({ chave: "google", valor: { ...g, access_token: j.access_token, expira: Math.floor(Date.now() / 1000) + (j.expires_in || 3600) }, atualizado_em: new Date().toISOString() });
  return j.access_token;
}
async function driveBytes(driveId: string, de?: number, ate?: number): Promise<Uint8Array> {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${driveId}?alt=media`, { headers: { Authorization: "Bearer " + (await driveToken()), ...(de != null ? { Range: `bytes=${de}-${ate}` } : {}) } });
  if (!r.ok) throw new Error(r.status === 404 ? "O áudio não está mais no Google Drive." : "Não deu para ler o áudio no Google Drive (" + r.status + ").");
  return new Uint8Array(await r.arrayBuffer());
}
function b64(bytes: Uint8Array) { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
// formato que a IA entende, pelo tipo ou pela extensão do arquivo
function mimeIA(mime: string, nome: string): string | null {
  const m = (mime || "").toLowerCase().split(";")[0].trim(), e = (nome || "").toLowerCase().split(".").pop() || "";
  const por: Record<string, string> = { webm: "audio/webm", weba: "audio/webm", m4a: "audio/m4a", mp4: "audio/m4a", aac: "audio/aac", mp3: "audio/mp3", mpga: "audio/mp3", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", flac: "audio/flac", aiff: "audio/aiff", aif: "audio/aiff" };
  if (/webm/.test(m)) return "audio/webm";
  if (/mp4|m4a|x-m4a/.test(m)) return "audio/m4a";
  if (/mpeg|mp3/.test(m)) return "audio/mp3";
  if (/wav/.test(m)) return "audio/wav";
  if (/ogg|opus/.test(m)) return "audio/ogg";
  if (/aac/.test(m)) return "audio/aac";
  if (/flac/.test(m)) return "audio/flac";
  if (/aiff/.test(m)) return "audio/aiff";
  return por[e] || null;
}
// leva o arquivo do Drive para a área de arquivos da IA em pedaços (fica lá por 48 horas)
async function iaArquivo(a: any, arq: any, mime: string): Promise<string> {
  if (a.ia_arquivo && a.ia_ate && new Date(a.ia_ate).getTime() > Date.now() + 15 * 60000) return a.ia_arquivo;
  // outro trecho da mesma gravação pode já ter levado o arquivo
  const { data: ja } = await admin.from("hub_visita_audios").select("ia_arquivo,ia_ate").eq("gravacao", a.gravacao).not("ia_arquivo", "is", null).gt("ia_ate", new Date(Date.now() + 15 * 60000).toISOString()).limit(1).maybeSingle();
  if (ja?.ia_arquivo) return ja.ia_arquivo;
  const tam = +arq.tamanho || 0;
  if (!tam) throw new Error("Não sei o tamanho do áudio. Envie o arquivo de novo.");
  if (tam > ARQ_MAX) throw new Error("O áudio passa de 600 MB. Envie em partes menores.");
  const ini = await fetch(`${G_API}/upload/v1beta/files?key=${GEMINI_KEY}`, { method: "POST", headers: { "X-Goog-Upload-Protocol": "resumable", "X-Goog-Upload-Command": "start", "X-Goog-Upload-Header-Content-Length": String(tam), "X-Goog-Upload-Header-Content-Type": mime, "Content-Type": "application/json" }, body: JSON.stringify({ file: { display_name: "hub-audio-" + a.gravacao } }) });
  const url = ini.headers.get("x-goog-upload-url");
  if (!ini.ok || !url) throw new Error("A IA não abriu o envio do áudio (" + ini.status + ").");
  const gran = +(ini.headers.get("x-goog-upload-chunk-granularity") || 0) || 8 * 1024 * 1024;
  const passo = Math.max(gran, Math.floor((16 * 1024 * 1024) / gran) * gran);
  let fim: any = null;
  for (let off = 0; off < tam; off += passo) {
    const ate = Math.min(off + passo, tam) - 1, ultimo = ate === tam - 1;
    const bytes = await driveBytes(a.drive_id, off, ate);
    const r = await fetch(url, { method: "POST", headers: { "X-Goog-Upload-Offset": String(off), "X-Goog-Upload-Command": ultimo ? "upload, finalize" : "upload" }, body: bytes });
    if (!r.ok) throw new Error("O envio do áudio para a IA falhou (" + r.status + ").");
    if (ultimo) fim = await r.json().catch(() => null);
  }
  let f = fim?.file;
  if (!f?.uri) throw new Error("A IA não confirmou o recebimento do áudio.");
  for (let i = 0; i < 40 && f.state && f.state !== "ACTIVE"; i++) {
    if (f.state === "FAILED") throw new Error("A IA não conseguiu ler esse áudio. Tente outro formato (m4a ou mp3).");
    await new Promise((r) => setTimeout(r, 1500));
    f = await (await fetch(`${G_API}/v1beta/${f.name}?key=${GEMINI_KEY}`)).json();
  }
  await admin.from("hub_visita_audios").update({ ia_arquivo: f.uri, ia_ate: new Date(Date.now() + 46 * 3600000).toISOString() }).eq("gravacao", a.gravacao);
  return f.uri;
}
const mmss = (s: number) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? String(h).padStart(2, "0") + ":" : "") + String(m).padStart(2, "0") + ":" + String(x).padStart(2, "0"); };
function promptTranscricao(ctx: Record<string, any>) {
  return `Você é transcritor(a) profissional. O áudio é a gravação de uma reunião de consultoria de gestão de pessoas e liderança, em português do Brasil.${ctx.janela ? `\n\nTranscreva SOMENTE o trecho que vai de ${ctx.janela[0]} até ${ctx.janela[1]} do áudio. Ignore o que vem antes e depois.` : ""}

COMO TRANSCREVER
- Escreva tudo o que for dito, na ordem, sem resumir, sem interpretar e sem acrescentar nada. Não invente falas: o que não der para entender vira [inaudível].
- Limpe só o ruído da fala: hesitações ("é...", "ãh", "né" repetido), gaguejos e palavras repetidas por engano. Mantenha as palavras, os números, os nomes e o sentido exatamente como foram ditos.
- Uma linha por fala. Comece cada linha com a marca de tempo do início da fala e quem fala, assim: [MM:SS] Nome: texto da fala
- A marca de tempo é a posição no áudio${ctx.janela ? " inteiro" : ", contada a partir de 00:00 no início deste áudio"}, em minutos e segundos.
- Quem fala: use o primeiro nome quando ele ficar claro pela própria conversa ou pela lista de pessoas abaixo. Sem certeza, use "Consultor", "Consultora", "Cliente" ou "Pessoa 1", "Pessoa 2", sempre o mesmo rótulo para a mesma voz.
- Falas longas da mesma pessoa: quebre em linhas a cada mudança de assunto ou a cada meio minuto, repetindo a marca de tempo e o nome.
- Se o trecho não tiver fala nenhuma (silêncio, ruído, música), responda somente: [sem fala]
- Responda só com a transcrição, sem título, sem comentários e sem formatação.

PARA ACERTAR A GRAFIA DOS NOMES
- Cliente: ${ctx.cliente || "não informado"}
- Consultores do Lidera: ${(ctx.consultores || []).join(", ") || "não informado"}
- Pessoas do cliente: ${(ctx.pessoas || []).join("; ") || "não informado"}${ctx.participantes ? "\n- Participantes desta reunião: " + ctx.participantes : ""}${ctx.anterior ? `\n\nO TRECHO ANTERIOR DA MESMA REUNIÃO TERMINOU ASSIM (mantenha os mesmos rótulos de quem fala, não repita estas falas e comece a contar o tempo deste áudio do zero):\n${ctx.anterior}` : ""}`;
}
async function geminiAudio(modelo: string, parte: Record<string, unknown>, prompt: string, prazoMs: number, USO: Uso[]) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), Math.max(5000, prazoMs));
  try {
    const body = { contents: [{ role: "user", parts: [parte, { text: prompt }] }], generationConfig: { maxOutputTokens: 24000, ...(/^gemini-3/.test(modelo) ? { thinkingConfig: { thinkingLevel: "low" } } : { temperature: 0.2 }) } };
    const r = await fetch(`${G_API}/v1beta/models/${modelo}:generateContent?key=${GEMINI_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal });
    if (!r.ok) return { ok: false, status: r.status, detalhe: (await r.text().catch(() => "")).slice(0, 300), texto: "", cortado: false };
    const g = await r.json();
    const um = g?.usageMetadata || {};
    USO.push({ modelo, entrada: +um.promptTokenCount || 0, saida: +um.candidatesTokenCount || 0, raciocinio: +um.thoughtsTokenCount || 0 });
    const cand = g?.candidates?.[0];
    const texto = (cand?.content?.parts || []).filter((p: any) => !p?.thought).map((p: any) => p?.text || "").join("");
    if (!texto.trim()) return { ok: false, status: 502, detalhe: g?.promptFeedback?.blockReason ? "a IA recusou este trecho" : "a IA devolveu o trecho vazio", texto: "", cortado: false };
    return { ok: true, status: 200, detalhe: "", texto, cortado: cand?.finishReason === "MAX_TOKENS" };
  } catch (_e) {
    return { ok: false, status: ctl.signal.aborted ? 504 : 502, detalhe: ctl.signal.aborted ? "tempo esgotado" : "sem contato com a IA", texto: "", cortado: false };
  } finally { clearTimeout(tm); }
}
// deixa a transcrição em linhas "[MM:SS] Nome: fala", com o tempo contado do início da gravação
function arrumarTranscricao(txt: string, somaS: number, de?: number, ate?: number) {
  if (somaS >= 60 && de == null) { // a IA às vezes continua a contagem do trecho anterior em vez de recomeçar do zero
    const ts = [...txt.matchAll(/^\**\[?(\d{1,3}):(\d{2})(?::(\d{2}))?\]?/gm)].map((m) => m[3] != null ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2]);
    if (ts.length && Math.min(...ts) >= somaS - 30) somaS = 0;
  }
  const linhas = txt.replace(/```[a-z]*\n?/gi, "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (linhas.every((l) => /^\[?sem fala\]?\.?$/i.test(l))) return "";
  const out: string[] = [];
  for (const l of linhas) {
    const m = l.match(/^\**\[?(\d{1,3}):(\d{2})(?::(\d{2}))?\]?\**\s*[-–—]?\s*(.*)$/);
    if (!m) { if (/^\[?sem fala\]?\.?$/i.test(l)) continue; if (out.length) out[out.length - 1] += " " + l; else out.push(l); continue; }
    let s = m[3] != null ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
    if (de != null && ate != null && (s < de - 20 || s > ate + 20)) { if (s <= ate - de + 20) s += de; else continue; }
    const fala = m[4].replace(/\*\*/g, "").trim();
    if (!fala) continue;
    const nova = "[" + mmss(s + somaS) + "] " + fala;
    if (out.length && out[out.length - 1].replace(/^\[[\d:]+\]\s*[^:]{0,40}:\s*/, "") === nova.replace(/^\[[\d:]+\]\s*[^:]{0,40}:\s*/, "") && fala.length > 25) continue; // a IA às vezes repete a última fala
    out.push(nova);
  }
  return out.join("\n");
}
async function contextoAudio(v: any) {
  const { data: c } = await admin.from("hub_clientes").select("nome,contatos").eq("id", v.cliente_id).maybeSingle();
  const { data: mem } = await admin.from("hub_membros").select("user_id,nome");
  const { data: pes } = await admin.from("hub_cliente_pessoas").select("nome,cargo").eq("cliente_id", v.cliente_id).eq("ativo", true).order("lider", { ascending: false }).limit(120);
  const nomes = new Set<string>();
  for (const p of (c?.contatos || [])) if (p?.nome) nomes.add([p.nome, p.cargo].filter(Boolean).join(", "));
  for (const p of (pes || [])) if (p?.nome && ![...nomes].some((n) => n.startsWith(p.nome))) nomes.add([p.nome, p.cargo].filter(Boolean).join(", "));
  const todos = (mem || []).map((m: any) => (m.nome || "").split(" ")[0]).filter(Boolean);
  const daVisita = (v.consultores || []).map((u: string) => (mem || []).find((m: any) => m.user_id === u)?.nome).filter(Boolean).map((n: string) => n.split(" ")[0]);
  return { cliente: c?.nome || "", consultores: daVisita.length ? daVisita : todos, pessoas: [...nomes].slice(0, 120), participantes: v.participantes || "" };
}
async function registrarUso(q: Quem, modo: string, USO: Uso[], ok: boolean, t0: number) {
  if (!USO.length) return;
  const custo = USO.reduce((s, u) => { const p = PRECO_USD[u.modelo] || [0.5, 3]; return s + (u.entrada * p[0] + (u.saida + u.raciocinio) * p[1]) / 1e6 * FX_BRL; }, 0);
  try {
    await admin.from("ia_uso").insert({ org_id: null, email: q.email, modo, modelos: [...new Set(USO.map((u) => u.modelo))].join("+"), chamadas: USO.length, entrada: USO.reduce((s, u) => s + u.entrada, 0), saida: USO.reduce((s, u) => s + u.saida, 0), raciocinio: USO.reduce((s, u) => s + u.raciocinio, 0), custo_est: Math.round(custo * 10000) / 10000, revisada: false, ok, ms: Date.now() - t0 });
  } catch (_e) { /* registro é melhor esforço */ }
}
// o áudio precisa ser um arquivo registrado na pasta do mesmo cliente
async function audioDoPedido(q: Quem, filtro: Record<string, string>) {
  const { data: a } = await admin.from("hub_visita_audios").select("*").match(filtro).order("parte").limit(1).maybeSingle();
  if (!a) return "Gravação não encontrada.";
  if (!(await podeCli(q, a.cliente_id))) return "Sem permissão neste cliente.";
  if (!a.drive_id) return "Este trecho ainda não terminou de subir.";
  const { data: arq } = await admin.from("hub_arquivos").select("drive_id,cliente_id,nome,mime,tamanho").eq("drive_id", a.drive_id).maybeSingle();
  if (!arq || arq.cliente_id !== a.cliente_id) return "O áudio não está na pasta deste cliente.";
  const mime = mimeIA(a.mime || arq.mime || "", arq.nome || a.nome || "");
  if (!mime) return "Formato de áudio não aceito. Use m4a, mp3, wav, ogg ou webm.";
  return { a, arq, mime };
}
async function rotaPreparar(q: Quem, b: any, t0: number) {
  const x = await audioDoPedido(q, { gravacao: String(b.gravacao || "") });
  if (typeof x === "string") return erro(x, 403);
  const uri = await iaArquivo(x.a, x.arq, x.mime);
  let dur = 0;
  try { // a IA conta 32 unidades por segundo de áudio: serve para saber a duração de um arquivo que o navegador não leu
    const r = await fetch(`${G_API}/v1beta/models/${MODELOS_AUDIO[0]}:countTokens?key=${GEMINI_KEY}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ role: "user", parts: [{ file_data: { mime_type: x.mime, file_uri: uri } }] }] }) });
    const j = await r.json();
    dur = Math.round((+j.totalTokens || 0) / 32);
  } catch (_e) { /* sem duração: o navegador decide */ }
  return json({ ok: true, dur_s: dur, ms: Date.now() - t0 });
}
async function rotaTranscrever(q: Quem, b: any, t0: number) {
  const x = await audioDoPedido(q, { id: String(b.audio_id || "") });
  if (typeof x === "string") return erro(x, 403);
  const { a, arq, mime } = x;
  if (a.status === "pronto" && !b.refazer) return json({ ok: true, audio: a });
  const { data: v } = await admin.from("hub_visitas").select("id,cliente_id,consultores,participantes").eq("id", a.visita_id).maybeSingle();
  if (!v) return erro("Visita não encontrada.", 404);
  await admin.from("hub_visita_audios").update({ status: "transcrevendo", erro: null }).eq("id", a.id);
  const USO: Uso[] = [];
  const falha = async (msg: string, status = 502) => { await admin.from("hub_visita_audios").update({ status: "erro", erro: msg.slice(0, 300) }).eq("id", a.id); await registrarUso(q, "hub-transcricao", USO, false, t0); return erro(msg, status); };
  try {
    const { count: irmaos } = await admin.from("hub_visita_audios").select("id", { count: "exact", head: true }).eq("gravacao", a.gravacao);
    const tam = +arq.tamanho || +a.bytes || 0;
    // pedaço já recortado no navegador (só em áudio enviado inteiro): é exatamente o trecho deste registro
    const pedaco = a.origem === "arquivo" && typeof b.dados_b64 === "string" && b.dados_b64.length > 100 && b.dados_b64.length < 17 * 1024 * 1024 ? { mime: mimeIA(String(b.dados_mime || ""), ""), dados: b.dados_b64 as string } : null;
    if (pedaco && !pedaco.mime) return await falha("Formato do trecho não aceito.", 400);
    let janela = !pedaco && a.origem === "arquivo" && (irmaos || 0) > 1, sobra = 0;
    let parte: Record<string, unknown>;
    if (pedaco) parte = { inline_data: { mime_type: pedaco.mime, data: pedaco.dados } };
    else if (janela || tam > INLINE_MAX) { parte = { file_data: { mime_type: mime, file_uri: await iaArquivo(a, arq, mime) } }; if (a.origem !== "arquivo") return await falha("Este trecho é grande demais para transcrever.", 400); janela = true; sobra = 30; }
    else parte = { inline_data: { mime_type: mime, data: b64(await driveBytes(a.drive_id)) } };
    const ctx: Record<string, any> = await contextoAudio(v);
    if (janela) ctx.janela = [mmss(a.inicio_s), mmss(a.inicio_s + (a.dur_s || 36000) + sobra)];
    if (a.parte > 1) {
      const { data: ant } = await admin.from("hub_visita_audios").select("texto").eq("gravacao", a.gravacao).eq("parte", a.parte - 1).eq("status", "pronto").maybeSingle();
      if (ant?.texto) ctx.anterior = ant.texto.split("\n").slice(-6).map((l: string) => l.replace(/^\[[\d:]+\]\s*/, "")).join("\n").slice(-900);
    }
    const prompt = promptTranscricao(ctx);
    let res: any = null, usado = "";
    const ordem = MODELOS_AUDIO.includes(b.modelo) ? [b.modelo, ...MODELOS_AUDIO.filter((m) => m !== b.modelo)] : MODELOS_AUDIO;
    for (const m of ordem) {
      const resta = 140000 - (Date.now() - t0);
      if (resta < 20000) break;
      res = await geminiAudio(m, parte, prompt, Math.min(resta - 5000, 115000), USO);
      if (res.ok) { usado = m; break; }
      if (res.status === 429 || res.status === 503) { await new Promise((r) => setTimeout(r, 2500)); const r2 = 140000 - (Date.now() - t0); if (r2 > 20000) { res = await geminiAudio(m, parte, prompt, Math.min(r2 - 5000, 90000), USO); if (res.ok) { usado = m; break; } } }
    }
    if (!res?.ok) return await falha("A IA não transcreveu este trecho agora (" + (res?.detalhe || res?.status || "sem resposta") + ").");
    const texto = janela ? arrumarTranscricao(res.texto, 0, a.inicio_s, a.inicio_s + (a.dur_s || 36000) + sobra) : arrumarTranscricao(res.texto, a.inicio_s);
    const { data: novo, error } = await admin.from("hub_visita_audios").update({ status: "pronto", texto, sobra_s: sobra, erro: res.cortado ? "O trecho é longo e a transcrição pode ter sido cortada no fim." : null, modelo: usado }).eq("id", a.id).select().single();
    if (error) return await falha("A transcrição ficou pronta, mas não deu para salvar: " + error.message, 500);
    await registrarUso(q, "hub-transcricao", USO, true, t0);
    return json({ ok: true, audio: novo, ms: Date.now() - t0 });
  } catch (e) {
    return await falha((e as Error).message || String(e), 500);
  }
}
// ---- junta os trechos de uma gravação (a mesma regra existe no navegador, em grJuntar) ----
const segDe = (l: string) => { const m = l.match(/^\[(?:(\d+):)?(\d+):(\d+)\]/); return m ? (+(m[1] || 0)) * 3600 + +m[2] * 60 + +m[3] : -1; };
const palavras = (l: string) => l.replace(/^\[[\d:]+\]\s*[^:]{0,40}:/, "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
function repetida(l: string, cauda: string[]) {
  const a = palavras(l); if (a.length < 3) return false;
  return cauda.some((c) => { const b = new Set(palavras(c)); if (b.size < 3) return false; return a.filter((w) => b.has(w)).length / a.length >= 0.8; });
}
function juntarPartes(partes: { inicio_s: number; dur_s: number; sobra_s: number; texto: string }[]) {
  const out: string[] = [];
  partes.forEach((p, i) => {
    let ls = (p.texto || "").split("\n").filter(Boolean);
    const fim = p.inicio_s + p.dur_s;
    // janela com sobra: a emenda fica 10 s depois do fim da janela. Até ali vale o trecho de trás, que ouviu o contexto todo;
    // dali em diante vale o da frente. A folga de 3 s e a comparação do texto cobrem a diferença de marcação entre os dois.
    if (p.sobra_s > 0 && p.dur_s > 0 && i < partes.length - 1) ls = ls.filter((l) => { const s = segDe(l); return s < 0 || s < fim + 10; });
    const ant = i > 0 ? partes[i - 1] : null;
    if (ant && ant.sobra_s > 0 && ant.dur_s > 0) ls = ls.filter((l) => { const s = segDe(l); return s < 0 || s >= ant.inicio_s + ant.dur_s + 7; });
    if (i > 0) { const cauda = out.slice(-3); while (ls.length && repetida(ls[0], cauda)) ls.shift(); }
    out.push(...ls);
  });
  return out.join("\n");
}
// a transcrição das gravações da visita, na ordem em que foram feitas
async function transcricaoDaVisita(visitaId: string) {
  const { data } = await admin.from("hub_visita_audios").select("gravacao,parte,inicio_s,dur_s,sobra_s,texto,criado_em").eq("visita_id", visitaId).eq("status", "pronto").order("criado_em").order("parte").limit(800);
  const grupos: { g: string; partes: any[] }[] = [];
  for (const r of (data || [])) { let g = grupos.find((x) => x.g === r.gravacao); if (!g) { g = { g: r.gravacao, partes: [] }; grupos.push(g); } g.partes.push(r); }
  const textos = grupos.map((g) => juntarPartes(g.partes.sort((x, y) => x.parte - y.parte))).filter(Boolean);
  return textos.map((t, i) => (textos.length > 1 ? `--- Gravação ${i + 1} ---\n` : "") + t).join("\n\n");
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
    if (req.method !== "POST" || !["/relatorio", "/audio/transcrever", "/audio/preparar"].includes(rota)) return erro("Rota não encontrada.", 404);
    const q = await quem(req);
    if (!q) return erro("Não autorizado.", 401);
    if (!GEMINI_KEY) return erro("A chave da IA não está configurada.", 500);
    const b = await req.json();
    if (rota === "/audio/transcrever") return await rotaTranscrever(q, b, t0);
    if (rota === "/audio/preparar") return await rotaPreparar(q, b, t0);
    const USO: Uso[] = [];
    const { data: v } = await admin.from("hub_visitas").select("*").eq("id", b.visita_id || "").maybeSingle();
    if (!v) return erro("Visita não encontrada.", 404);
    if (!(await podeCli(q, v.cliente_id))) return erro("Sem permissão neste cliente.", 403);
    const notas = String(b.notas ?? v.notas ?? "").trim();
    const transcricao = (await transcricaoDaVisita(v.id)).slice(0, 260000);
    if (notas.length < 40 && transcricao.length < 300) return erro("Escreva um pouco mais nas anotações da visita, ou grave a reunião, antes de gerar o relatório.", 400);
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
      ...(transcricao ? { transcricao_da_reuniao: transcricao } : {}),
      notas_internas: String(v.notas_internas || "").slice(0, 6000),
    };
    const prompt = montarPrompt(ctx);
    let res: any = null, usado = "";
    for (const m of MODELOS) {
      const resta = 140000 - (Date.now() - t0);
      if (resta < 15000) break;
      res = await gemini(m, prompt, Math.min(resta - 5000, 110000), USO);
      if (res.ok) { usado = m; break; }
      if (res.status === 429 || res.status === 503) { await new Promise((r) => setTimeout(r, 2500)); res = await gemini(m, prompt, Math.min(140000 - (Date.now() - t0) - 5000, 90000), USO); if (res.ok) { usado = m; break; } }
    }
    await registrarUso(q, "hub-relatorio", USO, !!res?.ok, t0);
    if (!res?.ok) return erro("A IA não respondeu agora (" + (res?.detalhe || res?.status || "sem resposta") + "). Tente de novo em instantes.", 502);
    const n = normalizar(res.parsed);
    if (!n.secoes.length) return erro("A IA não conseguiu montar o relatório com essas anotações. Tente detalhar um pouco mais.", 502);
    const ids = new Set((pend || []).map((p: any) => p.id));
    return json({ ok: true, modelo: usado, ms: Date.now() - t0, com_gravacao: !!transcricao, relatorio: { ...cabecalho(v.modelo, c?.nome || "", v.foco || "", v.data), secoes: n.secoes }, acoes: n.acoes, resolvidas: n.resolvidas.filter((i: string) => ids.has(i)), titulo_visita: n.titulo_visita });
  } catch (e) {
    return erro((e as Error).message || String(e), 500);
  }
});
