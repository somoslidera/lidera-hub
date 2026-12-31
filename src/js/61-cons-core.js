/* ===================== consultoria: dados, regras e peças compartilhadas ===================== */
Object.assign(IC,{
  painel:_sv('<rect x="2.5" y="2.5" width="4.6" height="5.6" rx="1"/><rect x="8.9" y="2.5" width="4.6" height="3.2" rx="1"/><rect x="8.9" y="7.9" width="4.6" height="5.6" rx="1"/><rect x="2.5" y="10.3" width="4.6" height="3.2" rx="1"/>'),
  clientes:_sv('<path d="M2.5 13.5V4.2a.7.7 0 0 1 .7-.7h5.1a.7.7 0 0 1 .7.7v9.3M9 7h3.8a.7.7 0 0 1 .7.7v5.8M1.5 13.5h13M4.8 6h2M4.8 8.3h2M4.8 10.6h2M11.2 9.5h.1M11.2 11.6h.1"/>'),
  tarefa:_sv('<circle cx="8" cy="8" r="5.6"/><path d="M5.5 8.2l1.7 1.7 3.3-3.6"/>'),
  visita:_sv('<path d="M8 14s4.3-3.9 4.3-7.3A4.3 4.3 0 0 0 3.7 6.700C3.7 10.1 8 14 8 14z"/><circle cx="8" cy="6.6" r="1.6"/>'),
  relatorio:_sv('<path d="M4 1.8h5.2L12.5 5v8.5a.7.7 0 0 1-.7.7H4a.7.7 0 0 1-.7-.7V2.5a.7.7 0 0 1 .7-.7z"/><path d="M9 1.9V5h3.3M5.6 8h4.8M5.6 10.2h4.8M5.6 12.300h2.8"/>'),
  portal:_sv('<circle cx="8" cy="8" r="5.7"/><path d="M2.3 8h11.4M8 2.3c1.700 1.6 2.500 3.500 2.500 5.700S9.700 12.100 8 13.700C6.300 12.100 5.500 10.200 5.500 8S6.300 3.900 8 2.300z"/>'),
  ia:_sv('<path d="M7 2.500l1.100 3.100 3.100 1.100-3.100 1.100L7 10.900 5.900 7.800 2.800 6.700l3.100-1.100zM12 9.800l.6 1.600 1.600.6-1.600.6-.6 1.600-.6-1.600-1.600-.6 1.600-.6z"/>'),
  mic:_sv('<rect x="6" y="1.800" width="4" height="7.400" rx="2"/><path d="M3.800 7.600a4.200 4.200 0 0 0 8.400 0M8 11.800v2.400"/>'),
  enviar:_sv('<path d="M13.700 2.300L7 9M13.700 2.300l-4.200 11.200L7 9 2.500 6.500z"/>'),
  alerta:_sv('<path d="M8 2.300l6 10.700H2z"/><path d="M8 6.500v3M8 11.200v.1"/>'),
  cadeado:_sv('<rect x="3.500" y="7" width="9" height="6.500" rx="1.200"/><path d="M5.500 7V5a2.500 2.500 0 0 1 5 0v2"/>'),
  clipe:_sv('<path d="M12.600 7.300l-4.700 4.700a2.700 2.700 0 0 1-3.800-3.800l5-5a1.800 1.800 0 0 1 2.600 2.600l-4.900 4.900a.9.9 0 0 1-1.300-1.300l4.300-4.300"/>'),
  fase:_sv('<path d="M3 13.500V2.500M3 3.200h8.500l-1.700 2.500 1.700 2.500H3"/>'),
  voltar:_sv('<path d="M9.500 3.500L5 8l4.500 4.500"/>'),
  zap:_sv('<path d="M2.600 13.400l.8-2.800A5.600 5.600 0 1 1 5.500 12.700z"/><path d="M6.200 6c0 2 1.800 3.800 3.800 3.800"/>')
});

document.querySelectorAll('[data-ic]').forEach(e=>{if(!e.innerHTML)e.innerHTML=IC[e.dataset.ic]||'';});
function sbBadges(){const el=$('#sb_n_tk');if(!el||!S.me)return;const vis=new Set(cVisiveis().map(c=>c.id));const n=C.tarefas.filter(t=>vis.has(t.cliente_id)&&!t.rascunho&&t.lado==='lidera'&&t.resp_user===S.me.id&&tkAtrasada(t)).length;el.textContent=n||'';el.style.display=n?'':'none';tbBadge(n);sbClientes();}
const C={clientes:[],equipe:[],tarefas:[],visitas:[],ativ:[],ok:false,em:0,p:null,view:null,stale:false};
const CF=JSON.parse(localStorage.getItem('hub_cf')||'{}');
function cfSet(k,v){CF[k]=v;try{localStorage.setItem('hub_cf',JSON.stringify(CF));}catch(e){}}
const FN_IA=SUPA_URL+'/functions/v1/hub-ia';

const ST_CLI={prospecto:['Prospecto','gray'],onboarding:['Início','blue'],ativo:['Ativo','green'],pausado:['Pausado','yellow'],encerrado:['Encerrado','gray']};
const TIPO_VIS={visita:'Visita presencial',online:'Reunião on-line',conversa:'Conversa individual',treinamento:'Treinamento',outro:'Outro encontro'};
const MODELO_REL={relatorio:'Relatório de visita',conversa:'Conversa individual',parecer:'Parecer de visita'};
const ST_TK={a_fazer:'A fazer',andamento:'Em andamento',concluida:'Concluída',cancelada:'Cancelada'};
const SERVICOS=['Consultoria em Gestão e Desenvolvimento','Educação Corporativa','Inteligência Artificial Aplicada aos Negócios','Aconselhamento Estratégico Empresarial'];
const MESES_L=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const MESES_C=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const DIAS_L=['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'];

// ---- datas ----
const dISO=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const dObj=s=>new Date(String(s).slice(0,10)+'T12:00:00');
function addDias(s,n){const d=dObj(s);d.setDate(d.getDate()+n);return dISO(d);}
function difDias(a,b){return Math.round((dObj(a)-dObj(b||hoje()))/864e5);}
function fmtDia(s,ano){if(!s)return '';const d=dObj(s);return d.getDate()+' '+MESES_C[d.getMonth()]+(ano||d.getFullYear()!==new Date().getFullYear()?' '+d.getFullYear():'');}
function fmtDiaLongo(s){const d=dObj(s);return d.getDate()+' de '+MESES_L[d.getMonth()]+' de '+d.getFullYear();}
function fmtQuando(s){if(!s)return '';const n=difDias(s);if(n===0)return 'hoje';if(n===1)return 'amanhã';if(n===-1)return 'ontem';if(n>1&&n<7)return DIAS_L[dObj(s).getDay()].replace('-feira','');return fmtDia(s);}
function fmtHa(s){if(!s)return 'nunca';const n=-difDias(String(s).slice(0,10));if(n<=0)return 'hoje';if(n===1)return 'ontem';if(n<60)return 'há '+n+' dias';return 'há '+Math.round(n/30)+' meses';}
function inicioSemana(s){const d=dObj(s||hoje());const w=(d.getDay()+6)%7;d.setDate(d.getDate()-w);return dISO(d);}

// ---- carga ----
async function cLoad(forcar){
  if(C.ok&&!forcar&&Date.now()-C.em<60000)return;
  if(C.p)return C.p;
  C.p=(async()=>{
    const d60=new Date(Date.now()-75*864e5).toISOString();
    const [cl,eq,tk,vi,at]=await Promise.all([
      sb.from('hub_clientes').select('*').order('nome'),
      sb.from('hub_cliente_equipe').select('*'),
      sbTudo(()=>sb.from('hub_tarefas').select('*').neq('status','cancelada').or('status.neq.concluida,concluida_em.gte.'+d60).order('prazo',{nullsFirst:false}).order('id'),8000),
      sbTudo(()=>sb.from('hub_visitas').select('id,cliente_id,data,hora,duracao_min,tipo,modelo,titulo,foco,local,participantes,consultores,status,relatorio_status,publicado_em,criado_por,atualizado_em,pauta,meet,meet_link,meet_aviso').order('data',{ascending:false}).order('id'),6000),
      sb.from('hub_atividade').select('*').order('em',{ascending:false}).limit(120)]);
    const ruim=[cl,eq,tk,vi,at].find(r=>r.error);if(ruim)throw ruim.error;
    C.clientes=cl.data||[];C.equipe=eq.data||[];C.tarefas=tk.data||[];C.visitas=vi.data||[];C.ativ=at.data||[];C.ok=true;C.em=Date.now();C.stale=false;sbBadges();
  })();
  try{await C.p;}finally{C.p=null;}
}
const cCli=id=>C.clientes.find(c=>c.id===id);
const cEquipe=cid=>C.equipe.filter(e=>e.cliente_id===cid);
const cMeu=cid=>!!S.me&&C.equipe.some(e=>e.cliente_id===cid&&e.user_id===S.me.id);
function cMeusIds(){const ids=C.equipe.filter(e=>e.user_id===S.me.id).map(e=>e.cliente_id);return ids;}
function cEscopo(){ // 'meus' só faz sentido se estou em alguma equipe
  const meus=cMeusIds();const modo=meus.length?(CF.escopo||'meus'):'todos';return {modo,meus,tem:meus.length>0};}
function cVisiveis(){const e=cEscopo();return C.clientes.filter(c=>!c.arquivado&&(e.modo==='todos'||e.meus.includes(c.id)));}
const tkAberta=t=>t.status==='a_fazer'||t.status==='andamento';
const tkAtrasada=t=>tkAberta(t)&&t.prazo&&t.prazo<hoje();
const tkDe=cid=>C.tarefas.filter(t=>t.cliente_id===cid&&!t.rascunho);
const visDe=cid=>C.visitas.filter(v=>v.cliente_id===cid);
function membroNome(id,curto){const m=S.membros.find(x=>x.user_id===id);const n=m?(m.nome||m.email):'';return curto?n.split(' ')[0].split('@')[0]:n;}
function tkResp(t,curto){if(t.resp_nome)return t.resp_nome;if(t.lado==='lidera'&&t.resp_user)return membroNome(t.resp_user,curto);return '';}
const CORES_AV=['#1D3573','#448361','#D9730D','#9065B0','#337EA9','#C14C8A','#A48A57','#5F5E5B'];
function corDe(s){let h=0;s=String(s||'');for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;return CORES_AV[h%CORES_AV.length];}
function avatar(nome,cls){const n=(nome||'?').trim();return '<span class="av '+(cls||'')+'" style="background:'+corDe(n)+';color:#fff" title="'+esc(n)+'">'+esc(n[0]||'?')+'</span>';}
function avEquipe(cid,max){const eq=cEquipe(cid);if(!eq.length)return '<span class="soft">sem equipe</span>';
  return '<span class="avs">'+eq.slice(0,max||4).map(e=>avatar(membroNome(e.user_id))).join('')+(eq.length>(max||4)?'<span class="av">+'+(eq.length-(max||4))+'</span>':'')+'</span>';}
function cliIcone(c,cls){const i=c&&c.icone;if(i&&/^(https?:|data:)/.test(i))return '<span class="cli-ico '+(cls||'')+'"><img src="'+esc(i)+'" alt=""></span>';
  if(i)return '<span class="cli-ico emoji '+(cls||'')+'">'+esc(i)+'</span>';const n=(c&&c.nome)||'?';return '<span class="cli-ico '+(cls||'')+'" style="background:'+corDe(n)+'">'+esc(n.trim()[0].toUpperCase())+'</span>';}

// ---- saúde do cliente: poucos sinais, sempre com o motivo à vista ----
function cSaude(c){
  const tk=tkDe(c.id),vs=visDe(c.id);
  const feitas=vs.filter(v=>v.status==='realizada').sort((a,b)=>b.data.localeCompare(a.data));
  const prox=vs.filter(v=>v.status==='agendada'&&v.data>=hoje()).sort((a,b)=>a.data.localeCompare(b.data))[0]||null;
  const ult=feitas[0]||null;const dias=ult?-difDias(ult.data):null;const cad=+c.cadencia_dias||0;
  const atL=tk.filter(t=>t.lado==='lidera'&&tkAtrasada(t)).length,atC=tk.filter(t=>t.lado==='cliente'&&tkAtrasada(t)).length;
  const abL=tk.filter(t=>t.lado==='lidera'&&tkAberta(t)).length,abC=tk.filter(t=>t.lado==='cliente'&&tkAberta(t)).length;
  const rasc=vs.filter(v=>v.relatorio_status==='rascunho').length;
  const sinais=[];let nivel=0;const up=n=>{if(n>nivel)nivel=n;};
  if(c.status==='ativo'||c.status==='onboarding'){
    if(!ult){sinais.push({n:1,t:'Nenhuma visita registrada'});up(1);}
    else if(cad&&dias>cad*2.5){sinais.push({n:2,t:'Sem visita há '+dias+' dias (combinado: a cada '+cad+')'});up(2);}
    else if(cad&&dias>cad*1.4){sinais.push({n:1,t:'Sem visita há '+dias+' dias (combinado: a cada '+cad+')'});up(1);}
    else sinais.push({n:0,t:'Última visita '+fmtHa(ult.data)});
    if(atL>=3){sinais.push({n:2,t:atL+' ações da Lidera em atraso'});up(2);}else if(atL){sinais.push({n:1,t:atL+(atL>1?' ações da Lidera em atraso':' ação da Lidera em atraso')});up(1);}else sinais.push({n:0,t:'Lidera em dia'});
    if(atC>=5){sinais.push({n:2,t:atC+' ações do cliente em atraso'});up(2);}else if(atC>=2){sinais.push({n:1,t:atC+' ações do cliente em atraso'});up(1);}else sinais.push({n:0,t:atC?'1 ação do cliente em atraso':'Cliente em dia'});
    if(!prox){sinais.push({n:1,t:'Sem próxima visita agendada'});up(1);}else sinais.push({n:0,t:'Próxima visita '+fmtQuando(prox.data)});
    if(c.sentimento===3){sinais.push({n:2,t:'Consultor sinalizou risco'});up(2);}else if(c.sentimento===2){sinais.push({n:1,t:'Consultor sinalizou atenção'});up(1);}
    if(c.fim){const fd=difDias(c.fim);if(fd<0){sinais.push({n:2,t:'Contrato venceu em '+fmtDia(c.fim)});up(2);}else if(fd<=60){sinais.push({n:1,t:'Contrato termina em '+fd+(fd===1?' dia':' dias')});up(1);}}
  }
  const neutro=!(c.status==='ativo'||c.status==='onboarding');
  // cliente recém-cadastrado, ainda sem nenhum histórico: não é alarme, é começo
  const novo=!neutro&&!feitas.length&&!atL&&!atC&&!(c.sentimento>=2)&&!(c.fim&&difDias(c.fim)<=60);
  return {novo,nivel:(neutro||novo)?-1:nivel,sinais,ult,prox,dias,atL,atC,abL,abC,rasc,motivo:(sinais.filter(s=>s.n===nivel&&nivel>0)[0]||{}).t||''};
}
const SD_CLS={'-1':'ne','0':'ok','1':'at','2':'cr'};
const SD_TXT={'-1':'','0':'Em dia','1':'Atenção','2':'Crítico'};
function saudeDot(s,comTexto){return '<span class="sd '+SD_CLS[s.nivel]+'"><i></i>'+(comTexto?'<span>'+SD_TXT[s.nivel]+'</span>':'')+'</span>';}

// ---- moldura das telas ----
function cTela(crumbs,titulo,html,opts){opts=opts||{};destruirEditor();S.pagina=null;renderTopActions();topCons();setCrumbs(crumbs);document.title=titulo+' · Hub';
  const c=$('#content');const rol=opts.manter?c.scrollTop:0;c.innerHTML='<div class="cx'+(opts.manter?'':' entra')+(opts.cls?' '+opts.cls:'')+'">'+html+'</div>';c.scrollTop=rol;}
function cCarregando(crumbs,titulo){cTela(crumbs,titulo,'<div class="carregando"><span class="spin"></span></div>');}
function cRedesenhar(){if(!S.me||S.portal)return;if(!C.view)return;const a=document.activeElement;if(a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA'||a.isContentEditable)&&$('#content').contains(a)){C.stale=true;return;}if($('#modais').children.length){C.stale=true;return;}C.view(true);}
const cRt=debounce(async()=>{try{await cLoad(true);}catch(e){return;}if(S.rota&&['painel','clientes','c','tarefas','agenda'].includes(S.rota.tipo))cRedesenhar();},900);
function cAssinar(){if(C.rt)return;C.rt=sb.channel('hub-cons').on('postgres_changes',{event:'*',schema:'public',table:'hub_tarefas'},cRt).on('postgres_changes',{event:'*',schema:'public',table:'hub_visitas'},cRt)
  .on('postgres_changes',{event:'*',schema:'public',table:'hub_clientes'},cRt).on('postgres_changes',{event:'INSERT',schema:'public',table:'hub_atividade'},cRt).subscribe();}

// ---- ações por atributo (data-x) ----
const AX={};
document.addEventListener('click',e=>{const el=e.target.closest('[data-x]');if(!el)return;const f=AX[el.dataset.x];if(!f)return;if(el.tagName!=='LABEL'&&el.tagName!=='INPUT')e.preventDefault();f(el.dataset.id,el,e);});

// ---- tarefas: linha, alternar, criar, abrir ----
function prazoHTML(t){if(!t.prazo)return '';const n=difDias(t.prazo);if(t.status==='concluida')return '<span class="pz">'+fmtDia(t.prazo)+'</span>';
  if(n<0)return '<span class="pz atr">'+(n===-1?'venceu ontem':'atrasada há '+(-n)+' dias')+'</span>';if(n===0)return '<span class="pz hoje">vence hoje</span>';return '<span class="pz">'+(n<7?fmtQuando(t.prazo):fmtDia(t.prazo))+'</span>';}
function ladoTag(l){return '<span class="lado '+l+'">'+(l==='cliente'?'Cliente':'Lidera')+'</span>';}
function tkLinha(t,o){o=o||{};const c=cCli(t.cliente_id);const feita=t.status==='concluida';const resp=tkResp(t,true);
  return '<div class="tk'+(feita?' feita':'')+(tkAtrasada(t)?' atr':'')+'" data-tk="'+t.id+'">'+
    '<button class="tk-c'+(t.status==='andamento'?' and':'')+'" data-x="tk-toggle" data-id="'+t.id+'" title="'+(feita?'Reabrir':'Concluir')+'">'+(feita?IC.check:'')+'</button>'+
    '<div class="tk-m" data-x="tk-abrir" data-id="'+t.id+'"><div class="tk-t">'+esc(t.titulo||'Sem título')+(t.pede_arquivo?' <span class="tk-i" title="Pede um arquivo">'+IC.clipe+'</span>':'')+(!t.portal&&t.lado==='lidera'?' <span class="tk-i" title="Só a equipe vê">'+IC.cadeado+'</span>':'')+'</div>'+
    '<div class="tk-s">'+(o.cliente&&c?'<span class="tk-cli">'+esc(c.nome)+'</span>':'')+(o.lado!==false?ladoTag(t.lado):'')+(resp?'<span>'+esc(resp)+'</span>':'')+prazoHTML(t)+(t.status==='andamento'?'<span class="and">em andamento</span>':'')+'</div></div></div>';}
function tkOrdem(a,b){const fa=a.status==='concluida',fb=b.status==='concluida';if(fa!==fb)return fa?1:-1;if(fa)return (b.concluida_em||'').localeCompare(a.concluida_em||'');
  return (a.prazo||'9999').localeCompare(b.prazo||'9999')||(a.criado_em||'').localeCompare(b.criado_em||'');}
function acessoPorNome(acessos,nome){const n=String(nome||'').trim().toLowerCase();if(!n)return null;const ex=(acessos||[]).filter(x=>(x.nome||'').trim().toLowerCase()===n);if(ex.length===1)return ex[0];if(ex.length)return null;const pr=(acessos||[]).filter(x=>(x.nome||'').trim().toLowerCase().split(' ')[0]===n);return pr.length===1?pr[0]:null;}
function tkCopias(id){const a=[];const c=C.tarefas.find(x=>x.id===id);if(c)a.push(c);const v=(V.tarefas||[]).find(x=>x.id===id);if(v&&v!==c)a.push(v);return a;}
async function tkSalvar(id,patch){const cs=tkCopias(id);const antes=cs.map(t=>{const o={};for(const k in patch)o[k]=t[k];return o;});cs.forEach(t=>Object.assign(t,patch));
  const {data,error}=await sb.from('hub_tarefas').update(patch).eq('id',id).select().single();
  if(error){cs.forEach((t,i)=>Object.assign(t,antes[i]));toast('Não deu para salvar: '+error.message,{erro:true,ms:6000});return null;}cs.forEach(t=>Object.assign(t,data));return data;}
AX['tk-toggle']=async(id,el)=>{const t=tkCopias(id).slice(-1)[0];if(!t)return;const c=cCli(t.cliente_id);if(!cPodeEditar(c))return toast('Você só tem permissão de leitura.',{erro:true});
  const ant=t.status;const novo=ant==='concluida'?'a_fazer':'concluida';const linha=el.closest('.tk');if(linha){linha.classList.toggle('feita',novo==='concluida');el.innerHTML=novo==='concluida'?IC.check:'';}
  if(!await tkSalvar(id,{status:novo})){cRedesenharOuVisita();return;}
  if(novo==='concluida')toast('Ação concluída',{acao:'Desfazer',onAcao:async()=>{await tkSalvar(id,{status:ant});cRedesenharOuVisita();}});setTimeout(cRedesenharOuVisita,350);};
AX['tk-abrir']=id=>tkAbrir(id);
function cRedesenharOuVisita(){if(S.rota&&S.rota.tipo==='v'){if(typeof visAcoesRender==='function')visAcoesRender();}else cRedesenhar();}
function cPodeEditar(c){if(S.papel==='admin'||S.papel==='editor')return true;if(S.papel==='consultor')return !!c&&cMeu(c.id);return false;}
async function tkCriar(row){const base={lado:'lidera',status:'a_fazer',prioridade:'media',portal:true,rascunho:false,ordem:Date.now()};const r=Object.assign(base,row);
  if(r.lado==='lidera'&&!r.resp_user&&!r.resp_nome)r.resp_user=S.me.id;
  const {data,error}=await sb.from('hub_tarefas').insert(r).select().single();if(error){toast('Não deu para criar: '+error.message,{erro:true});return null;}
  if(!data.rascunho)C.tarefas.push(data);return data;}
// linha de criação rápida: digita e dá Enter
function tkRapida(clienteId,lado,extra){return '<div class="tk-nova"><span class="tk-c vz">'+IC.plus+'</span><input class="tk-in" placeholder="'+(lado==='cliente'?'Nova ação para o cliente…':'Nova ação para a Lidera…')+'" data-cli="'+clienteId+'" data-lado="'+lado+'" data-extra="'+esc(JSON.stringify(extra||{}))+'" onkeydown="tkRapidaKey(event,this)"></div>';}
async function tkRapidaKey(e,inp){if(e.key!=='Enter')return;const v=inp.value.trim();if(!v)return;inp.disabled=true;const extra=JSON.parse(inp.dataset.extra||'{}');
  const t=await tkCriar(Object.assign({cliente_id:inp.dataset.cli,lado:inp.dataset.lado,titulo:v},extra));inp.disabled=false;if(!t)return;inp.value='';
  if(t.rascunho||S.rota.tipo==='v'){V.tarefas.push(t);visAcoesRender();const n=$('.tk-in[data-lado="'+t.lado+'"]');n&&n.focus();}
  else{const cli=inp.dataset.cli,lado=inp.dataset.lado;C.view(true);const n=$('.tk-in[data-cli="'+cli+'"][data-lado="'+lado+'"]');n&&n.focus();}}

async function tkAbrir(id){let t=C.tarefas.find(x=>x.id===id)||(V.tarefas||[]).find(x=>x.id===id);if(!t){const r=await sb.from('hub_tarefas').select('*').eq('id',id).maybeSingle();t=r.data;}if(!t)return toast('Ação não encontrada.',{erro:true});
  const c=cCli(t.cliente_id);const pe=cPodeEditar(c);const dis=pe?'':' disabled';
  const [ac,nt,ar]=await Promise.all([sb.from('hub_cliente_acessos').select('id,nome,nivel,ativo').eq('cliente_id',t.cliente_id).eq('ativo',true).order('nome'),
    sb.from('hub_tarefa_notas').select('*').eq('tarefa_id',id).order('criado_em'),sb.from('hub_arquivos').select('drive_id,nome,tamanho,origem,enviado_por').eq('tarefa_id',id)]);
  const acessos=ac.data||[];let notas=nt.data||[];const arqs=ar.data||[];const eq=cEquipe(t.cliente_id).map(e=>e.user_id);
  const membros=S.membros.slice().sort((a,b)=>(eq.includes(b.user_id)-eq.includes(a.user_id))||(a.nome||'').localeCompare(b.nome||''));
  const vis=t.visita_id?C.visitas.find(v=>v.id===t.visita_id):null;
  const bg=modal('<div class="modal-h"><span>'+cliIcone(c,'sm')+'</span><span class="grow" style="font-weight:500;color:var(--muted);font-size:14px">'+esc(c?c.nome:'')+'</span><button class="ic-btn" data-f="x">'+IC.x+'</button></div>'+
    '<div class="modal-b tkm"><textarea class="tkm-t" id="tk_t" rows="1" placeholder="O que precisa ser feito?"'+dis+'>'+esc(t.titulo)+'</textarea>'+
    '<div class="tkm-g">'+
      '<label>Com quem está</label><div class="seg" id="tk_lado"><button data-v="lidera" class="'+(t.lado==='lidera'?'on':'')+'"'+dis+'>Lidera</button><button data-v="cliente" class="'+(t.lado==='cliente'?'on':'')+'"'+dis+'>Cliente</button></div>'+
      '<label>Responsável</label><div id="tk_resp_box"></div>'+
      '<label>Prazo</label><div class="row"><input class="input sm" type="date" id="tk_prazo" value="'+esc(t.prazo||'')+'" style="width:170px"'+dis+'>'+(pe?'<button class="btn btn-sm btn-soft" data-f="d7">+7 dias</button>':'')+'</div>'+
      '<label>Situação</label><select class="input sm" id="tk_status" style="width:190px"'+dis+'>'+Object.keys(ST_TK).map(k=>'<option value="'+k+'"'+(t.status===k?' selected':'')+'>'+ST_TK[k]+'</option>').join('')+'</select>'+
      '<label>Prioridade</label><select class="input sm" id="tk_pri" style="width:190px"'+dis+'><option value="alta"'+(t.prioridade==='alta'?' selected':'')+'>Alta</option><option value="media"'+(t.prioridade==='media'?' selected':'')+'>Média</option><option value="baixa"'+(t.prioridade==='baixa'?' selected':'')+'>Baixa</option></select>'+
      '<label>No portal</label><div><label class="chk"><input type="checkbox" id="tk_portal"'+(t.portal?' checked':'')+dis+'> O cliente vê esta ação</label><label class="chk"><input type="checkbox" id="tk_arq"'+(t.pede_arquivo?' checked':'')+dis+'> Pede o envio de um arquivo</label></div>'+
    '</div>'+
    '<div class="tkm-l">Detalhes</div><textarea class="input tkm-d" id="tk_d" rows="3" placeholder="Contexto, critério de pronto, links…"'+dis+'>'+esc(t.descricao||'')+'</textarea>'+
    (vis?'<div class="tkm-o">'+IC.visita+'<span>Nasceu na visita de '+fmtDia(vis.data,true)+(vis.titulo?': '+esc(vis.titulo):'')+'</span><a data-f="vis">abrir</a></div>':'')+
    (arqs.length?'<div class="tkm-l">Arquivos</div><div class="tkm-arq">'+arqs.map(a=>'<a href="'+arqUrl(a.drive_id,'view')+'" target="_blank">'+IC.clipe+'<span>'+esc(a.nome)+'</span><span class="soft">'+fmtBytes(a.tamanho)+(a.origem==='cliente'?' · enviado por '+esc(a.enviado_por||'cliente'):'')+'</span></a>').join('')+'</div>':'')+
    '<div class="tkm-l">Comentários</div><div id="tk_notas"></div>'+(pe?'<div class="row tkm-c"><input class="input" id="tk_nota" placeholder="Escreva um comentário (o cliente vê)…"><button class="btn btn-soft" data-f="nota">Enviar</button></div>':'')+
    '</div><div class="modal-f">'+(pe?'<button class="btn btn-danger" data-f="del" style="margin-right:auto">Excluir</button>':'')+'<button class="btn btn-primary" data-f="ok">'+(pe?'Salvar':'Fechar')+'</button></div>',{lg:false,cls:'tk-modal',semFoco:true});
  const ta=$('#tk_t',bg);const cresce=()=>{ta.style.height='auto';ta.style.height=ta.scrollHeight+'px';};setTimeout(cresce,0);ta.oninput=cresce;
  let lado=t.lado;
  const respBox=()=>{const b=$('#tk_resp_box',bg);if(lado==='lidera')b.innerHTML='<select class="input sm" id="tk_ru" style="width:220px"'+dis+'><option value="">Ninguém definido</option>'+membros.map(m=>'<option value="'+m.user_id+'"'+(t.resp_user===m.user_id?' selected':'')+'>'+esc(m.nome||m.email)+'</option>').join('')+'</select>';
    else b.innerHTML='<div class="row" style="flex-wrap:wrap"><input class="input sm" id="tk_rn" style="width:180px" placeholder="Nome de quem faz" value="'+esc(t.lado==='cliente'?(t.resp_nome||''):'')+'" list="tk_rl"'+dis+'><datalist id="tk_rl">'+acessos.map(a=>'<option value="'+esc(a.nome)+'">').join('')+((c&&c.contatos)||[]).map(p=>'<option value="'+esc(p.nome)+'">').join('')+'</datalist></div><div class="small soft" style="margin-top:3px">Se o nome bater com alguém que tem acesso ao portal, a ação aparece para essa pessoa.</div>';};
  respBox();
  $$('#tk_lado button',bg).forEach(b=>b.onclick=()=>{if(!pe)return;lado=b.dataset.v;$$('#tk_lado button',bg).forEach(x=>x.classList.toggle('on',x===b));respBox();});
  const notasRender=()=>{$('#tk_notas',bg).innerHTML=notas.length?notas.map(n=>'<div class="nota '+n.lado+'"><div class="nota-h"><b>'+esc(n.autor_nome||'')+'</b><span>'+(n.lado==='cliente'?'cliente · ':'')+fmtRel(n.criado_em)+'</span></div><div>'+esc(n.texto)+'</div></div>').join(''):'<div class="soft small" style="padding:2px 0 8px">Nenhum comentário ainda.</div>';};
  notasRender();
  const coletar=()=>{const p={titulo:ta.value.trim(),descricao:$('#tk_d',bg).value,lado,prazo:$('#tk_prazo',bg).value||null,status:$('#tk_status',bg).value,prioridade:$('#tk_pri',bg).value,portal:$('#tk_portal',bg).checked,pede_arquivo:$('#tk_arq',bg).checked};
    if(lado==='lidera'){p.resp_user=$('#tk_ru',bg).value||null;p.resp_nome=null;p.resp_acesso=null;}else{const n=$('#tk_rn',bg).value.trim();p.resp_user=null;p.resp_nome=n||null;const a=acessoPorNome(acessos,n);p.resp_acesso=a?a.id:null;}return p;};
  bg.addEventListener('click',async e=>{const b=e.target.closest('[data-f]');if(!b)return;const f=b.dataset.f;
    if(f==='x'){fecharModal(bg);if(C.stale)cRedesenharOuVisita();}
    else if(f==='d7'){$('#tk_prazo',bg).value=addDias($('#tk_prazo',bg).value||hoje(),7);}
    else if(f==='vis'){fecharModal(bg);go('v',t.visita_id);}
    else if(f==='nota'){const i=$('#tk_nota',bg);const v=i.value.trim();if(!v)return;const {data,error}=await sb.from('hub_tarefa_notas').insert({tarefa_id:id,autor_user:S.me.id,autor_nome:S.me.nome||S.me.email,lado:'lidera',texto:v}).select().single();if(error)return toast(error.message,{erro:true});notas.push(data);i.value='';notasRender();}
    else if(f==='del'){if(!await confirmar('Excluir esta ação?','Ela some para a equipe e para o cliente.',{danger:true,ok:'Excluir'}))return;const {error}=await sb.from('hub_tarefas').delete().eq('id',id);if(error)return toast(error.message,{erro:true});C.tarefas=C.tarefas.filter(x=>x.id!==id);if(V.tarefas)V.tarefas=V.tarefas.filter(x=>x.id!==id);fecharModal(bg);cRedesenharOuVisita();}
    else if(f==='ok'){if(pe){const p=coletar();if(!p.titulo)return toast('Dê um título para a ação.',{erro:true});b.disabled=true;if(!await tkSalvar(id,p)){b.disabled=false;return;}}fecharModal(bg);cRedesenharOuVisita();}});
  $('#tk_nota',bg)&&($('#tk_nota',bg).onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('[data-f=nota]',bg).click();}});}

// ---- chamadas ----
async function fnIA(rota,body){const s=(await sb.auth.getSession()).data.session;const r=await fetch(FN_IA+rota,{method:'POST',headers:{'apikey':SUPA_ANON,'Authorization':'Bearer '+(s?s.access_token:''),'Content-Type':'application/json'},body:JSON.stringify(body||{})});
  let j={};try{j=await r.json();}catch(e){}if(!r.ok)throw new Error(j.erro||('Erro '+r.status));return j;}
// envio de arquivo para a pasta de um cliente (equipe) ou pelo portal (base='/portal')
async function uploadCli(file,campos,base,onProg){base=base||'';
  if(file.size<=4*1024*1024){const fd=new FormData();fd.append('file',file);fd.append('nome',file.name);for(const k in campos)if(campos[k]!=null)fd.append(k,String(campos[k]));return (await fn(base+'/upload',fd)).arquivo;}
  const ini=await fn(base+'/upload/iniciar',Object.assign({nome:file.name,mime:file.type||'application/octet-stream',tamanho:file.size},campos));
  const r=await fetch(ini.sessao,{method:'PUT',headers:{'Content-Type':file.type||'application/octet-stream'},body:file});if(!r.ok)throw new Error('O envio falhou ('+r.status+').');
  const g=await r.json();return (await fn(base+'/upload/concluir',Object.assign({drive_id:g.id,pasta:ini.pasta},campos))).arquivo;}
function mimeIco(m,nome){m=m||'';if(m.startsWith('image/'))return IC.image;if(m.startsWith('video/'))return IC.video;return IC.arquivos;}
const V={};
