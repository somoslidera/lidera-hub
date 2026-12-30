/* ===================== consultoria: painel, clientes, ações e agenda ===================== */
const saudacao=()=>{const h=new Date().getHours();return h<5?'Boa noite':h<12?'Bom dia':h<18?'Boa tarde':'Boa noite';};
function escopoSeg(){const e=cEscopo();if(!e.tem||S.papel==='consultor')return '';return '<div class="seg sm"><button class="'+(e.modo==='meus'?'on':'')+'" data-x="escopo" data-id="meus">Meus clientes</button><button class="'+(e.modo==='todos'?'on':'')+'" data-x="escopo" data-id="todos">Todos</button></div>';}
AX['escopo']=id=>{cfSet('escopo',id);C.view&&C.view(true);};
AX['ir']=(id,el)=>go(el.dataset.r,id,el.dataset.e);
AX['vis-nova']=id=>visitaNova(id||null);
AX['cli-novo']=()=>clienteNovo();
async function cPronto(cr,titulo){const r=S.rota;if(C.ok){if(Date.now()-C.em>90000)cLoad(true).then(()=>{if(S.rota===r)cRedesenhar();}).catch(()=>{});cAssinar();return true;}
  cCarregando(cr,titulo);try{await cLoad();}catch(e){cTela(cr,titulo,'<div class="vazio-box">Não deu para carregar: '+esc(e.message||e)+'</div>');return false;}cAssinar();return S.rota===r;}
const PLANO_MODELO=[
  {nome:'Imersão e Raízes',periodo:'Mês 1',objetivo:'Entender a empresa por dentro: história, pessoas, cultura e rotina de gestão.',entregas:['Entrevistas com a direção e as lideranças','Diagnóstico organizacional e de clima','Mapa da estrutura, dos papéis e das responsabilidades','Devolutiva do diagnóstico com as prioridades']},
  {nome:'Perfil, Pessoas e Cultura Viva',periodo:'Meses 2 e 3',objetivo:'Conhecer quem são as pessoas e transformar a cultura em comportamento do dia a dia.',entregas:['Mapeamento de perfis comportamentais da equipe','Devolutivas individuais de perfil','Missão, visão e valores traduzidos em comportamentos','Descrição de cargos e responsabilidades','Rituais de cultura e de comunicação interna']},
  {nome:'Liderança, Performance e Engajamento',periodo:'Meses 4 e 5',objetivo:'Preparar as lideranças e criar a rotina de gestão que sustenta o resultado.',entregas:['Formação das lideranças','Rotina de feedback e conversas individuais','Avaliação de desempenho e metas por área','Indicadores de pessoas: rotatividade, faltas e clima','Plano de engajamento e retenção de talentos']},
  {nome:'Síntese, Expansão e Entregas Finais',periodo:'Mês 6',objetivo:'Consolidar o que foi construído e deixar a empresa pronta para seguir sozinha.',entregas:['Relatório final com a evolução dos indicadores','Manual de gestão de pessoas da empresa','Plano de continuidade para os próximos 12 meses','Encontro de encerramento com a direção']}];
const planoModelo=()=>PLANO_MODELO.map(f=>({id:sid(),nome:f.nome,periodo:f.periodo,objetivo:f.objetivo,entregas:f.entregas.map(t=>({id:sid(),texto:t,status:'pendente'}))}));
const ATV={tarefa_concluida:['concluiu',IC.tarefa],tarefa_reaberta:['reabriu',IC.tarefa],relatorio_publicado:['publicou o relatório',IC.relatorio],relatorio_finalizado:['finalizou o relatório',IC.relatorio],portal_primeiro_acesso:['entrou no portal pela primeira vez',IC.portal],tarefa_comentario:['comentou em',IC.tarefa],arquivo_cliente:['enviou o arquivo',IC.clipe],visita_agendada:['agendou',IC.calendario]};
function atvLinha(a,comCliente){const m=ATV[a.tipo]||['registrou',IC.clock];const c=cCli(a.cliente_id);const alvo=a.tipo==='portal_primeiro_acesso'?'':' <b>'+esc(a.texto||'')+'</b>';
  const r=a.tipo.startsWith('relatorio')?'v':'c';const id=r==='v'?a.ref:a.cliente_id;
  return '<a class="atv '+(a.lado==='cliente'?'cli':'')+'" data-x="ir" data-r="'+r+'" data-id="'+esc(id||'')+'"><span class="atv-i">'+m[1]+'</span><span class="atv-t"><b>'+esc(a.por_nome||(a.lado==='cliente'?'Cliente':'Equipe'))+'</b> '+m[0]+alvo+(comCliente&&c?' <span class="soft">· '+esc(c.nome)+'</span>':'')+'</span><span class="atv-q">'+fmtRel(a.em)+'</span></a>';}
function visLinha(v,o){o=o||{};const c=cCli(v.cliente_id);const d=dObj(v.data);const rs=v.relatorio_status;
  const st=v.status==='cancelada'?'<span class="tag gray">Cancelada</span>':v.status==='agendada'?(v.data<hoje()?'<span class="tag orange">Falta registrar</span>':'<span class="tag blue">Agendada</span>'):rs==='publicado'?'<span class="tag green">Publicado</span>':rs==='finalizado'?'<span class="tag purple">Finalizado</span>':rs==='rascunho'?'<span class="tag yellow">Rascunho</span>':visComercial(v)?'<span class="tag gray">Reunião comercial</span>':'<span class="tag orange">Sem relatório</span>';
  return '<a class="vis" data-x="ir" data-r="v" data-id="'+v.id+'"><span class="vis-d"><b>'+d.getDate()+'</b><i>'+MESES_C[d.getMonth()]+'</i></span><span class="vis-m"><span class="vis-t">'+(o.cliente&&c?esc(c.nome):esc(v.titulo||TIPO_VIS[v.tipo]))+'</span><span class="vis-s">'+(o.cliente?esc(v.titulo||TIPO_VIS[v.tipo])+' · ':'')+esc(TIPO_VIS[v.tipo])+(v.hora?' · '+esc(String(v.hora).slice(0,5)):'')+((v.consultores||[]).length?' · '+v.consultores.map(u=>esc(membroNome(u,true))).filter(Boolean).join(', '):'')+'</span></span>'+st+'</a>';}

async function viewPainel(manter){if(!S.me)return;C.view=viewPainel;const cr=[{t:'Painel',go:'painel',ico:IC.painel}];if(!await cPronto(cr,'Painel'))return;
  const nome=(S.me.nome||S.me.email).split(' ')[0].split('@')[0];const hj=new Date();const h=hoje();
  const cls=cVisiveis();const ids=new Set(cls.map(c=>c.id));const ativos=cls.filter(c=>c.status==='ativo'||c.status==='onboarding');const sd={};cls.forEach(c=>sd[c.id]=cSaude(c));
  const vis=C.visitas.filter(v=>ids.has(v.cliente_id));const ini=inicioSemana(),fim=addDias(ini,6);
  const visSem=vis.filter(v=>v.status!=='cancelada'&&v.data>=ini&&v.data<=fim);
  const tks=C.tarefas.filter(t=>ids.has(t.cliente_id)&&!t.rascunho);
  const minhas=tks.filter(t=>t.lado==='lidera'&&tkAberta(t)&&t.resp_user===S.me.id).sort(tkOrdem);
  const atrL=tks.filter(t=>t.lado==='lidera'&&tkAtrasada(t)).length,atrC=tks.filter(t=>t.lado==='cliente'&&tkAtrasada(t)).length;
  const abL=tks.filter(t=>t.lado==='lidera'&&tkAberta(t)).length,abC=tks.filter(t=>t.lado==='cliente'&&tkAberta(t)).length;
  const relPend=vis.filter(v=>v.status==='realizada'&&(v.relatorio_status==='rascunho'||(v.relatorio_status==='sem'&&!visComercial(v)))&&-difDias(v.data)<=60).sort((a,b)=>a.data.localeCompare(b.data));
  const semReg=vis.filter(v=>v.status==='agendada'&&v.data<h).sort((a,b)=>a.data.localeCompare(b.data));
  const prox=vis.filter(v=>v.status==='agendada'&&v.data>=h).sort((a,b)=>(a.data+(a.hora||'')).localeCompare(b.data+(b.hora||''))).slice(0,6);
  const semProx=ativos.filter(c=>!sd[c.id].prox);
  if(!C.clientes.length){return cTela(cr,'Painel','<div class="cx-vazio"><div class="cx-vz-i">'+IC.clientes+'</div><h2>'+saudacao()+', '+esc(nome)+'</h2><p>Aqui fica a rotina da consultoria: os clientes, as visitas, os relatórios e as ações de cada lado.<br>'+(podeGerir()?'Comece cadastrando o primeiro cliente.':'Você ainda não está na equipe de nenhum cliente. Peça a um administrador para incluir você.')+'</p>'+(podeGerir()?'<button class="btn btn-primary" data-x="cli-novo">'+IC.plus+'Cadastrar cliente</button>':'')+'</div>',{manter});}
  const pend=[];
  semReg.forEach(v=>pend.push('<a class="pd" data-x="ir" data-r="v" data-id="'+v.id+'"><span class="pd-i am">'+IC.calendario+'</span><span class="pd-t"><b>'+esc((cCli(v.cliente_id)||{}).nome||'')+'</b>A visita de '+fmtDia(v.data)+' ainda está como agendada</span><span class="pd-a">Registrar</span></a>'));
  relPend.forEach(v=>pend.push('<a class="pd" data-x="ir" data-r="v" data-id="'+v.id+'"><span class="pd-i az">'+IC.relatorio+'</span><span class="pd-t"><b>'+esc((cCli(v.cliente_id)||{}).nome||'')+'</b>'+(v.relatorio_status==='rascunho'?'Relatório em rascunho':'Falta o relatório')+' da visita de '+fmtDia(v.data)+'</span><span class="pd-a">'+(v.relatorio_status==='rascunho'?'Continuar':'Escrever')+'</span></a>'));
  painelExtras(pend,ativos,cls);
  const semProxHtml=semProx.length?(semProx.length<=3?semProx.map(c=>'<a class="pd" data-x="vis-nova" data-id="'+c.id+'"><span class="pd-i">'+IC.visita+'</span><span class="pd-t"><b>'+esc(c.nome)+'</b>Sem próxima visita marcada</span><span class="pd-a">Agendar</span></a>').join(''):
    '<div class="pd pd-grupo"><span class="pd-i">'+IC.visita+'</span><span class="pd-t"><b>'+semProx.length+' clientes sem próxima visita</b><span class="pd-chips">'+semProx.slice(0,10).map(c=>'<a class="chip" data-x="vis-nova" data-id="'+c.id+'">'+cliIcone(c,'sm')+esc(c.nome)+'</a>').join('')+(semProx.length>10?'<a class="chip" data-x="ir" data-r="agenda">+'+(semProx.length-10)+'</a>':'')+'</span></span></div>'):'';
  const niv=[0,0,0];let nvs=0;ativos.forEach(c=>{const n=sd[c.id].nivel;if(sd[c.id].novo)nvs++;else if(n>=0)niv[n]++;});
  const d30=new Date(Date.now()-30*864e5).toISOString();const feitas30=tks.filter(t=>t.status==='concluida'&&t.concluida_em&&t.concluida_em>=d30).length;
  const abertas=abL+abC,emDia=abertas?Math.round((abertas-atrL-atrC)/abertas*100):100;
  const meses=[];for(let i=5;i>=0;i--){const d=new Date(hj.getFullYear(),hj.getMonth()-i,1);const k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');meses.push({t:MESES_C[d.getMonth()],v:vis.filter(v=>v.status==='realizada'&&v.data.slice(0,7)===k).length,atual:i===0});}
  const atencao=ativos.filter(c=>sd[c.id].nivel>0).sort((a,b)=>(sd[b.id].nivel-sd[a.id].nivel)||a.nome.localeCompare(b.nome,'pt'));
  const atv=C.ativ.filter(a=>ids.has(a.cliente_id)).slice(0,8);
  const pl=(n,s,p)=>n+' '+(n===1?s:p);const partes=[];if(visSem.length)partes.push(pl(visSem.length,'visita nesta semana','visitas nesta semana'));if(atrL)partes.push(pl(atrL,'ação sua ou da equipe em atraso','ações da Lidera em atraso'));if(relPend.length)partes.push(pl(relPend.length,'relatório a finalizar','relatórios a finalizar'));
  const nvsHero=ativos.filter(c=>sd[c.id].novo).length;
  const resumo=partes.length?'Você tem '+(partes.length>1?partes.slice(0,-1).join(', ')+' e '+partes[partes.length-1]:partes[0])+'.':(nvsHero===ativos.length&&ativos.length?(ativos.length===1?'Seu cliente está cadastrado':'Seus '+ativos.length+' clientes estão cadastrados')+'. Registre a primeira visita para o acompanhamento começar.':!ativos.length?'Cadastre o primeiro cliente para começar o acompanhamento.':'Tudo em dia na sua carteira. Bom trabalho.');
  const pv=prox[0];const pvC=pv&&cCli(pv.cliente_id);
  const kpi=(ico,n,t,pe,cls,x)=>'<a class="kpi2 '+(cls||'')+'" '+(x||'')+'><span class="kpi-i">'+ico+'</span><b data-cu="'+n+'">'+n+'</b><span class="kpi-l">'+t+'</span><span class="kpi-f">'+pe+'</span></a>';
  const card=(t,corpo,extra,cls)=>'<section class="sec'+(cls?' '+cls:'')+'"><div class="sec-h"><h2>'+t+'</h2>'+(extra||'')+'</div>'+corpo+'</section>';
  cTela(cr,'Painel','<div class="hero"><div class="hero-t"><div class="hero-d">'+DIAS_L[hj.getDay()]+', '+hj.getDate()+' de '+MESES_L[hj.getMonth()]+'</div><h1>'+saudacao()+', '+esc(nome)+'</h1><p>'+resumo+'</p>'+
      '<div class="hero-a">'+(cls.length?'<button class="btn btn-ouro" data-x="vis-nova">'+IC.plus+'Registrar visita</button>':'')+(podeGerir()?'<button class="btn btn-vidro" data-x="cli-novo">'+IC.plus+'Novo cliente</button>':'')+escopoSeg()+'</div></div>'+
      (pv?'<a class="hero-n" data-x="ir" data-r="v" data-id="'+pv.id+'"><span class="hero-nl">Próxima visita</span><span class="hero-nc">'+(pvC?cliIcone(pvC):'')+'<b>'+esc((pvC||{}).nome||'')+'</b></span><span class="hero-nq">'+fmtQuando(pv.data)+(pv.hora?' às '+esc(pv.hora):'')+'</span>'+(pv.titulo?'<span class="hero-nt">'+esc(pv.titulo)+'</span>':'')+'</a>':
        '<a class="hero-n vazio" data-x="vis-nova"><span class="hero-nl">Próxima visita</span><span class="hero-nq">Nenhuma marcada</span><span class="hero-nt">Agendar agora</span></a>')+'</div>'+
    '<div class="kpis2">'+kpi(IC.clientes,ativos.length,ativos.length===1?'cliente ativo':'clientes ativos',niv[1]+niv[2]?pl(niv[1]+niv[2],'pede atenção','pedem atenção'):nvs===ativos.length&&nvs?'prontos para começar':'todos em dia','','data-x="ir" data-r="clientes"')+
      kpi(IC.calendario,visSem.length,visSem.length===1?'visita nesta semana':'visitas nesta semana',pl(meses[5].v,'realizada no mês','realizadas no mês'),'','data-x="ir" data-r="agenda"')+
      kpi(IC.tarefa,atrL,'ações da Lidera em atraso','de '+pl(abL,'aberta','abertas'),atrL?'cr':'ok','data-x="ir" data-r="tarefas" data-id="lidera"')+
      kpi(IC.equipe||IC.clientes,atrC,'ações de clientes em atraso','de '+pl(abC,'aberta','abertas'),atrC?'at':'ok','data-x="ir" data-r="tarefas" data-id="cliente"')+
      kpi(IC.relatorio,relPend.length,relPend.length===1?'relatório a finalizar':'relatórios a finalizar','últimos 60 dias',relPend.length?'at':'ok')+'</div>'+
    '<div class="dash"><div class="dcol">'+
      card('Precisa de você',(pend.length||semProxHtml?'<div class="pds">'+pend.slice(0,7).join('')+semProxHtml+'</div>'+(pend.length>7?'<div class="mais soft">e mais '+(pend.length-7)+'</div>':''):vazioUI(IC.check,'Nada pendente por aqui','Relatórios em dia e todos os clientes com visita marcada.')),pend.length?'<span class="sec-b">'+(pend.length+semProx.length)+'</span>':'')+
      card('Ritmo da consultoria',!meses.some(m=>m.v)&&!abertas&&!feitas30?vazioUI(IC.calendario,'O ritmo aparece aqui','A cada visita registrada, o gráfico mostra as visitas por mês e o andamento das ações.','<button class="btn btn-soft btn-sm" data-x="vis-nova">'+IC.plus+'Registrar a primeira visita</button>'):'<div class="ritmo"><div class="ritmo-g"><div class="ritmo-t">Visitas realizadas por mês</div>'+barras(meses)+'</div><div class="ritmo-s"><div><b data-cu="'+feitas30+'">'+feitas30+'</b><span>ações concluídas em 30 dias</span></div><div><b data-cu="'+abertas+'">'+abertas+'</b><span>ações em aberto</span></div><div>'+(abertas?anel(emDia,46)+'<span>das ações dentro do prazo</span>':'<b>·</b><span>sem ações em aberto</span>')+'</div></div></div>')+
      entregaMesCard(ativos,vis,card)+
      card('Minhas ações',(minhas.length?'<div class="tks">'+minhas.slice(0,7).map(t=>tkLinha(t,{cliente:true,lado:false})).join('')+'</div>'+(minhas.length>7?'<div class="mais soft">e mais '+(minhas.length-7)+'</div>':''):vazioUI(IC.tarefa,'Nenhuma ação aberta no seu nome','As ações nascem do relatório de cada visita.')),'<a class="sec-l" data-x="ir" data-r="tarefas" data-id="minhas">ver todas</a>')+
    '</div><div class="dcol">'+
      card('Próximas visitas',(prox.length?'<div class="viss">'+prox.map(v=>visLinha(v,{cliente:true})).join('')+'</div>':vazioUI(IC.calendario,'Nenhuma visita marcada','','<button class="btn btn-soft btn-sm" data-x="vis-nova">'+IC.plus+'Agendar</button>')),'<a class="sec-l" data-x="ir" data-r="agenda">agenda</a>')+
      card('Saúde da carteira','<div class="saude">'+rosca([{v:niv[0],cor:SD_COR[0]},{v:niv[1],cor:SD_COR[1]},{v:niv[2],cor:SD_COR[2]},{v:nvs,cor:'var(--nv)'}],ativos.length,ativos.length===1?'cliente':'clientes')+'<div class="saude-l"><div><i style="background:'+SD_COR[0]+'"></i><span>Em dia</span><b>'+niv[0]+'</b></div><div><i style="background:'+SD_COR[1]+'"></i><span>Atenção</span><b>'+niv[1]+'</b></div><div><i style="background:'+SD_COR[2]+'"></i><span>Crítico</span><b>'+niv[2]+'</b></div>'+(nvs?'<div><i style="background:var(--nv)"></i><span>A começar</span><b>'+nvs+'</b></div>':'')+'</div></div>'+
        (atencao.length?'<div class="cart">'+atencao.slice(0,5).map(c=>'<a class="cart-i" data-x="ir" data-r="c" data-id="'+c.id+'">'+cliIcone(c,'sm')+'<span class="cart-n2"><b>'+esc(c.nome)+'</b><i>'+esc(sd[c.id].motivo||'')+'</i></span>'+saudeDot(sd[c.id])+'</a>').join('')+'</div>'+(atencao.length>5?'<div class="mais soft">e mais '+(atencao.length-5)+'</div>':''):''),'<a class="sec-l" data-x="ir" data-r="clientes">clientes</a>')+
      prospCard(cls,card)+
      (atv.length?card('Movimento recente','<div class="atvs">'+atv.map(a=>atvLinha(a,true)).join('')+'</div>'):'')+
    '</div></div>',{manter});if(!manter)contar();}

// ---------- clientes ----------
async function viewClientes(manter){C.view=viewClientes;const cr=[{t:'Clientes',go:'clientes',ico:IC.clientes}];if(!await cPronto(cr,'Clientes'))return;
  const f=CF.cliSt||'ativos';const q=(C.cliQ||'').toLowerCase();const e=cEscopo();const vista=CF.cliVista||'cartoes';
  let cls=C.clientes.filter(c=>e.modo==='todos'||e.meus.includes(c.id));const base=cls;
  cls=cls.filter(c=>f==='arquivados'?c.arquivado:(!c.arquivado&&(f==='todos'||(f==='ativos'?(c.status==='ativo'||c.status==='onboarding'):c.status===f))));
  if(q)cls=cls.filter(c=>(c.nome+' '+(c.segmento||'')+' '+(c.cidade||'')).toLowerCase().includes(q));
  const sd={};cls.forEach(c=>sd[c.id]=cSaude(c));cls.sort((a,b)=>a.nome.localeCompare(b.nome,'pt'));
  const nf=k=>base.filter(c=>k==='arquivados'?c.arquivado:(!c.arquivado&&(k==='todos'||(k==='ativos'?(c.status==='ativo'||c.status==='onboarding'):c.status===k)))).length;
  const fs=[['ativos','Ativos'],['prospecto','Prospectos'],['pausado','Pausados'],['encerrado','Encerrados'],['todos','Todos'],['arquivados','Arquivados']];
  const linha=c=>{const s=sd[c.id];return '<a class="cl" data-x="ir" data-r="c" data-id="'+c.id+'">'+cliIcone(c)+'<span class="cl-n"><b>'+esc(c.nome)+'</b><i>'+esc([c.segmento,c.cidade].filter(Boolean).join(' · ')||(c.servico||''))+'</i></span>'+
    '<span class="cl-s"><span class="tag st '+ST_CLI[c.status][1]+'"><i></i>'+ST_CLI[c.status][0]+'</span></span>'+
    '<span class="cl-h">'+(s.nivel>=0||s.novo?saudePill(s)+(s.motivo?'<i>'+esc(s.motivo)+'</i>':''):'')+'</span>'+
    '<span class="cl-v"><b>'+(s.prox?fmtQuando(s.prox.data):'sem data')+'</b><i>'+(s.ult?'última '+fmtHa(s.ult.data):'nenhuma visita')+'</i></span>'+
    '<span class="cl-a"><b>'+s.abL+'</b> Lidera<br><b>'+s.abC+'</b> cliente</span><span class="cl-e">'+avEquipe(c.id,3)+'</span></a>';};
  const cartao=c=>{const s=sd[c.id];const p=planoPct(c);const atr=s.atL+s.atC;return '<a class="cc" data-x="ir" data-r="c" data-id="'+c.id+'"><div class="cc-top">'+cliIcone(c,'xl')+'<div class="cc-n"><b>'+esc(c.nome)+'</b><i>'+esc([c.segmento,c.cidade].filter(Boolean).join(' · ')||(c.servico||'')||' ')+'</i></div>'+(s.nivel>=0||s.novo?saudePill(s):'<span class="tag st '+ST_CLI[c.status][1]+'"><i></i>'+ST_CLI[c.status][0]+'</span>')+'</div>'+
    '<div class="cc-mot'+(s.nivel>0?' n'+s.nivel:'')+'">'+esc(s.nivel>0?s.motivo:(s.nivel===0?'Visitas e ações em dia':s.novo?'Cadastrado, pronto para a primeira visita':ST_CLI[c.status][0]))+'</div>'+
    (p.tot?'<div class="cc-pl"><div class="prog"><div style="width:'+p.pct+'%"></div></div><span><b>'+p.pct+'%</b> do plano</span></div>':'<div class="cc-pl sem">Plano de trabalho ainda não montado</div>')+
    '<div class="cc-g"><div><span>Próxima visita</span><b>'+(s.prox?fmtQuando(s.prox.data):'sem data')+'</b></div><div><span>Última visita</span><b>'+(s.ult?fmtHa(s.ult.data):'nenhuma')+'</b></div><div><span>Ações</span><b>'+(s.abL+s.abC)+(atr?' <em>'+atr+' em atraso</em>':'')+'</b></div></div>'+
    '<div class="cc-f">'+avEquipe(c.id,4)+'<span class="cc-ir">Abrir'+(IC.chevr||'')+'</span></div></a>';};
  cTela(cr,'Clientes','<div class="cx-h"><div><h1 class="cx-t">Clientes</h1><div class="cx-sub">'+cls.length+(cls.length===1?' cliente':' clientes')+(q?' na busca':'')+'</div></div><div class="cx-acts">'+escopoSeg()+(podeGerir()?'<button class="btn btn-primary" data-x="cli-novo">'+IC.plus+'Novo cliente</button>':'')+'</div></div>'+
    '<div class="filtros"><div class="busca-l">'+IC.search+'<input id="cli_q" placeholder="Buscar cliente…" value="'+esc(C.cliQ||'')+'"></div><div class="pills">'+fs.filter(x=>x[0]==='ativos'||x[0]==='todos'||f===x[0]||nf(x[0])).map(x=>'<button class="pill'+(f===x[0]?' on':'')+'" data-x="cli-f" data-id="'+x[0]+'">'+x[1]+'<i>'+nf(x[0])+'</i></button>').join('')+'</div>'+
      (f==='prospecto'?'':'<div class="seg sm vista"><button class="'+(vista==='cartoes'?'on':'')+'" data-x="cli-vista" data-id="cartoes" title="Cartões">'+IC.painel+'</button><button class="'+(vista==='lista'?'on':'')+'" data-x="cli-vista" data-id="lista" title="Lista">'+(IC.lista||IC.menu)+'</button></div>')+'</div>'+
    (cls.length?(f==='prospecto'?funilHTML(cls):vista==='cartoes'?'<div class="ccs">'+cls.map(cartao).join('')+'</div>':'<div class="cls tabela"><div class="cl cab"><span></span><span class="cl-n">Cliente</span><span class="cl-s">Situação</span><span class="cl-h">Saúde</span><span class="cl-v">Próxima visita</span><span class="cl-a">Ações abertas</span><span class="cl-e">Equipe</span></div>'+cls.map(linha).join('')+'</div>'):
      vazioUI(IC.clientes,C.clientes.length?'Nenhum cliente neste filtro':'Nenhum cliente cadastrado ainda',C.clientes.length?'Troque o filtro ou a busca.':'Cadastre o primeiro cliente para começar.',podeGerir()&&!C.clientes.length?'<button class="btn btn-primary" data-x="cli-novo">'+IC.plus+'Novo cliente</button>':'')),{manter});
  const i=$('#cli_q');if(i){i.oninput=debounce(()=>{C.cliQ=i.value;const p=i.selectionStart;viewClientes(true).then(()=>{const n=$('#cli_q');if(n){n.focus();n.setSelectionRange(p,p);}});},180);}}
AX['cli-f']=id=>{cfSet('cliSt',id);viewClientes(true);};
AX['cli-vista']=id=>{cfSet('cliVista',id);viewClientes(true);};

function clienteNovo(){if(!podeGerir())return toast('Só administradores e editores cadastram clientes.',{erro:true});
  const mem=S.membros.slice().sort((a,b)=>(a.nome||a.email).localeCompare(b.nome||b.email,'pt'));
  const bg=modal('<div class="modal-h">Novo cliente</div><div class="modal-b"><div class="field"><label>Nome da empresa</label><input class="input" id="cn_nome" placeholder="Como vocês chamam o cliente"></div>'+
    '<div class="f2"><div class="field"><label>Segmento</label><input class="input" id="cn_seg" placeholder="Supermercado, indústria…"></div><div class="field"><label>Cidade</label><input class="input" id="cn_cid"></div></div>'+
    '<div class="field"><label>Serviço contratado</label><select class="input" id="cn_serv">'+SERVICOS.map(s=>'<option>'+esc(s)+'</option>').join('')+'</select></div>'+
    '<div class="f2"><div class="field"><label>Situação</label><select class="input" id="cn_st">'+Object.keys(ST_CLI).map(k=>'<option value="'+k+'"'+(k==='ativo'?' selected':'')+'>'+ST_CLI[k][0]+'</option>').join('')+'</select></div><div class="field"><label>Início</label><input class="input" type="date" id="cn_ini" value="'+hoje()+'"></div></div>'+
    '<div class="field"><label>Visitas a cada</label><div class="row"><input class="input" type="number" id="cn_cad" value="15" min="1" style="width:90px"><span class="muted">dias</span></div></div>'+
    '<div class="field"><label>Equipe da Lidera neste cliente</label><div class="chks">'+mem.map(m=>'<label class="chk"><input type="checkbox" class="cn_eq" value="'+m.user_id+'"'+(m.user_id===S.me.id?' checked':'')+'> '+esc(m.nome||m.email)+'</label>').join('')+'</div></div>'+
    '<label class="chk"><input type="checkbox" id="cn_plano" checked> Começar com o plano modelo de 6 meses (gestão de pessoas)</label>'+
    '</div><div class="modal-f"><button class="btn btn-ghost" onclick="fecharModal()">Cancelar</button><button class="btn btn-primary" id="cn_ok">Cadastrar</button></div>');
  $('#cn_ok',bg).onclick=async()=>{const nome=$('#cn_nome',bg).value.trim();if(!nome)return toast('Informe o nome do cliente.',{erro:true});const b=$('#cn_ok',bg);b.disabled=true;
    const row={nome,segmento:$('#cn_seg',bg).value.trim()||null,cidade:$('#cn_cid',bg).value.trim()||null,servico:$('#cn_serv',bg).value,status:$('#cn_st',bg).value,inicio:$('#cn_ini',bg).value||null,cadencia_dias:+$('#cn_cad',bg).value||15,plano:$('#cn_plano',bg).checked?planoModelo():[],criado_por:S.me.id};
    const {data,error}=await sb.from('hub_clientes').insert(row).select().single();if(error){b.disabled=false;return toast('Não deu para cadastrar: '+error.message,{erro:true});}
    const eq=$$('.cn_eq:checked',bg).map((x,i)=>({cliente_id:data.id,user_id:x.value,funcao:i===0?'responsavel':'consultor'}));if(eq.length){const r=await sb.from('hub_cliente_equipe').insert(eq).select();if(!r.error)C.equipe.push(...r.data);else toast('O cliente foi cadastrado, mas a equipe não foi gravada. Marque a equipe na aba Cadastro.',{erro:true,ms:8000});}
    C.clientes.push(data);fecharModal(bg);toast('Cliente cadastrado');go('c',data.id);};}

// ---------- nova visita ----------
function visitaNova(cid,pre){pre=pre||{};const cls=C.clientes.filter(c=>!c.arquivado&&cPodeEditar(c)).sort((a,b)=>a.nome.localeCompare(b.nome,'pt'));
  if(!cls.length)return toast(C.clientes.some(c=>!c.arquivado)?'Você só tem permissão de leitura.':'Cadastre um cliente primeiro.',{erro:true});
  if(cid&&!cls.some(c=>c.id===cid)){const cx=cCli(cid);return toast(cx&&cx.arquivado?'Este cliente está arquivado. Traga de volta às listas para registrar visitas.':'Você não tem permissão para registrar visita neste cliente.',{erro:true,ms:6000});}
  const eqDe=id=>cEquipe(id).map(e=>e.user_id);
  const bg=modal('<div class="modal-h">'+(pre.gravar?'Gravar reunião':pre.agendar?'Agendar visita':'Nova visita')+'</div><div class="modal-b">'+
    '<div class="field"><label>Cliente</label><select class="input" id="vn_cli">'+(cid||cls.length===1?'':'<option value="">Escolha o cliente…</option>')+cls.map(c=>'<option value="'+c.id+'"'+(c.id===cid?' selected':'')+'>'+esc(c.nome)+'</option>').join('')+'</select></div>'+
    '<div class="f2"><div class="field"><label>Data</label><input class="input" type="date" id="vn_data" value="'+(pre.data||hoje())+'"></div><div class="field"><label>Hora (opcional)</label><input class="input" type="time" id="vn_hora"></div></div>'+
    '<div class="f2"><div class="field"><label>Tipo de encontro</label><select class="input" id="vn_tipo">'+Object.keys(TIPO_VIS).map(k=>'<option value="'+k+'">'+TIPO_VIS[k]+'</option>').join('')+'</select></div><div class="field"><label>Duração</label><select class="input" id="vn_dur">'+agDurOpts(AG_DUR.visita)+'</select></div></div>'+
    '<div class="field" id="vn_foco_f" style="display:none"><label>Com quem foi a conversa</label><input class="input" id="vn_foco" placeholder="Nome da pessoa"></div>'+
    '<div class="field"><label>Assunto (opcional)</label><input class="input" id="vn_tit" placeholder="Ex.: Devolutiva do diagnóstico"></div>'+
    '<div class="field"><label>Quem da Lidera vai</label><div class="chks" id="vn_cons"></div></div>'+
    '<div id="vn_meet_f" style="display:none"><label class="chk vn-meet"><input type="checkbox" id="vn_meet"> '+IC.video+'Reunião pelo Google Meet</label><div id="vn_meet_c"></div></div>'+
    '<div class="vn-st" id="vn_st"></div>'+
    '</div><div class="modal-f"><button class="btn btn-ghost" onclick="fecharModal()">Cancelar</button><button class="btn btn-primary" id="vn_ok">Salvar</button></div>',{semFoco:true});
  const cons=()=>{const id=$('#vn_cli',bg).value;const eq=eqDe(id);const lista=S.membros.filter(m=>eq.includes(m.user_id)||m.user_id===S.me.id);$('#vn_cons',bg).innerHTML=lista.map(m=>'<label class="chk"><input type="checkbox" class="vn_c" value="'+m.user_id+'"'+(m.user_id===S.me.id||lista.length===1?' checked':'')+'> '+esc(m.nome||m.email)+'</label>').join('');};
  const ehFut=()=>{const d=$('#vn_data',bg).value,h=$('#vn_hora',bg).value;if(d>hoje())return true;if(d<hoje()||!h)return false;const a=new Date();return h>String(a.getHours()).padStart(2,'0')+':'+String(a.getMinutes()).padStart(2,'0');};
  const comMeet=()=>AG.meet&&ehFut()&&$('#vn_tipo',bg).value==='online'&&$('#vn_meet',bg).checked;
  const meetF=()=>{$('#vn_meet_f',bg).style.display=AG.meet&&ehFut()&&$('#vn_tipo',bg).value==='online'?'':'none';const cx=$('#vn_meet_c',bg),id=$('#vn_cli',bg).value;if(!comMeet()||!id){cx.innerHTML='';cx.dataset.cli='';}else if(cx.dataset.cli!==id){cx.innerHTML=mtCampos(cCli(id),[]);cx.dataset.cli=id;}};
  const st=()=>{meetF();const fut=ehFut();$('#vn_st',bg).innerHTML=fut?IC.calendario+'<span>Fica na agenda como visita marcada. O cliente vê a data no portal.'+(comMeet()?'':agDica($$('.vn_c:checked',bg).map(x=>x.value)))+'</span>':pre.gravar?IC.mic+'<span>Ao salvar, o gravador já começa. Deixe o celular sobre a mesa, com a tela ligada.</span>':IC.relatorio+'<span>Ao salvar, você já cai na tela para escrever o resumo e gerar o relatório.</span>';$('#vn_ok',bg).textContent=comMeet()?'Agendar e convidar':fut?'Agendar':pre.gravar?'Salvar e gravar':'Salvar e escrever o resumo';};
  let durMex=false;$('#vn_dur',bg).onchange=()=>{durMex=true;};$('#vn_cli',bg).onchange=()=>{cons();st();};$('#vn_cons',bg).onchange=st;$('#vn_data',bg).onchange=st;$('#vn_hora',bg).onchange=st;$('#vn_tipo',bg).onchange=e=>{$('#vn_foco_f',bg).style.display=e.target.value==='conversa'?'':'none';if(!durMex)$('#vn_dur',bg).value=AG_DUR[e.target.value]||60;st();};$('#vn_meet',bg).onchange=st;cons();st();
  $('#vn_ok',bg).onclick=async()=>{const cli=$('#vn_cli',bg).value,data=$('#vn_data',bg).value;if(!cli)return toast('Escolha o cliente.',{erro:true});if(!data)return toast('Informe a data.',{erro:true});const tipo=$('#vn_tipo',bg).value;const fut=ehFut();const mt=comMeet();if(mt&&!$('#vn_hora',bg).value)return toast('Informe a hora da reunião.',{erro:true});const conv=mt?mtLer($('#vn_meet_c',bg)):[];if(!conv)return toast('Confira os e-mails: há um endereço incompleto.',{erro:true});const b=$('#vn_ok',bg);b.disabled=true;
    const row={cliente_id:cli,data,hora:$('#vn_hora',bg).value||null,tipo,modelo:tipo==='conversa'?'conversa':'relatorio',titulo:$('#vn_tit',bg).value.trim(),foco:tipo==='conversa'?($('#vn_foco',bg).value.trim()||null):null,consultores:$$('.vn_c:checked',bg).map(x=>x.value),duracao_min:+$('#vn_dur',bg).value||null,status:fut?'agendada':'realizada',criado_por:S.me.id};if(mt)Object.assign(row,{meet:true,meet_convidados:conv});
    const {data:v,error}=await sb.from('hub_visitas').insert(row).select().single();if(error){b.disabled=false;return toast('Não deu para salvar: '+error.message,{erro:true});}
    C.visitas.unshift(v);fecharModal(bg);if(fut)agSync(v.id,true,mt);if(fut){toast('Visita agendada para '+fmtDia(data));cRedesenhar();}else{if(pre.gravar)GR_AUTO=v.id;go('v',v.id);}};}

// ---------- todas as ações ----------
async function viewTarefas(manter){C.view=viewTarefas;const cr=[{t:'Ações',go:'tarefas',ico:IC.tarefa}];if(!await cPronto(cr,'Ações'))return;
  if(S.rota.id&&['minhas','lidera','cliente','todas'].includes(S.rota.id)&&!manter){CF.tkF=S.rota.id;}
  const f=CF.tkF||'minhas';const feitas=!!C.tkFeitas;const cls=cVisiveis();const ids=new Set(cls.map(c=>c.id));
  if(C.tkCli&&!ids.has(C.tkCli))C.tkCli='';const fc=C.tkCli||'';
  let tks=C.tarefas.filter(t=>ids.has(t.cliente_id)&&!t.rascunho&&(feitas?t.status==='concluida':tkAberta(t)));
  if(f==='minhas')tks=tks.filter(t=>t.lado==='lidera'&&t.resp_user===S.me.id);else if(f!=='todas')tks=tks.filter(t=>t.lado===f);
  if(fc)tks=tks.filter(t=>t.cliente_id===fc);tks.sort(tkOrdem);
  const h=hoje(),fim=addDias(inicioSemana(),6);const g=[['Atrasadas',[],'cr'],['Hoje',[]],['Esta semana',[]],['Mais adiante',[]],['Sem prazo',[]]];
  if(feitas)g.length=0;else tks.forEach(t=>{(!t.prazo?g[4]:t.prazo<h?g[0]:t.prazo===h?g[1]:t.prazo<=fim?g[2]:g[3])[1].push(t);});
  const fs=[['minhas','Minhas'],['lidera','Da Lidera'],['cliente','Dos clientes'],['todas','Todas']];
  const corpo=feitas?(tks.length?'<div class="tks">'+tks.slice(0,150).map(t=>tkLinha(t,{cliente:true})).join('')+'</div>':'<div class="vazio-box">Nenhuma ação concluída nos últimos 75 dias.</div>')
    :(tks.length?g.filter(x=>x[1].length).map(x=>'<div class="tk-g '+(x[2]||'')+'"><div class="tk-gh">'+x[0]+'<span>'+x[1].length+'</span></div><div class="tks">'+x[1].map(t=>tkLinha(t,{cliente:true,lado:f==='todas'})).join('')+'</div></div>').join(''):'<div class="ok-box">'+IC.check+'Nenhuma ação aberta neste filtro.</div>');
  cTela(cr,'Ações','<div class="cx-h"><div><h1 class="cx-t">Ações</h1><div class="cx-sub">Tudo o que ficou combinado nas visitas, de um lado e do outro.</div></div><div class="cx-acts">'+escopoSeg()+'</div></div>'+
    '<div class="filtros"><div class="pills">'+fs.map(x=>'<button class="pill'+(f===x[0]?' on':'')+'" data-x="tk-f" data-id="'+x[0]+'">'+x[1]+'</button>').join('')+'</div><select class="input sm" id="tk_cli" style="width:auto;max-width:220px"><option value="">Todos os clientes</option>'+cls.slice().sort((a,b)=>a.nome.localeCompare(b.nome,'pt')).map(c=>'<option value="'+c.id+'"'+(fc===c.id?' selected':'')+'>'+esc(c.nome)+'</option>').join('')+'</select><label class="chk" style="margin-left:auto"><input type="checkbox" id="tk_feitas"'+(feitas?' checked':'')+'> Concluídas</label></div>'+corpo,{manter,cls:'estreita'});
  $('#tk_cli').onchange=e=>{C.tkCli=e.target.value;viewTarefas(true);};$('#tk_feitas').onchange=e=>{C.tkFeitas=e.target.checked;viewTarefas(true);};}
AX['tk-f']=id=>{cfSet('tkF',id);viewTarefas(true);};

// ---------- agenda ----------
async function viewAgenda(manter){C.view=viewAgenda;const cr=[{t:'Agenda',go:'agenda',ico:IC.calendario}];if(!await cPronto(cr,'Agenda'))return;
  const cls=cVisiveis();const ids=new Set(cls.map(c=>c.id));const h=hoje();const ini=inicioSemana(),fim=addDias(ini,6),fim2=addDias(ini,13);
  const vis=C.visitas.filter(v=>ids.has(v.cliente_id)&&v.status!=='cancelada');
  const fut=vis.filter(v=>v.data>=h&&v.status==='agendada').sort((a,b)=>(a.data+(a.hora||'')).localeCompare(b.data+(b.hora||'')));
  const semReg=vis.filter(v=>v.status==='agendada'&&v.data<h).sort((a,b)=>b.data.localeCompare(a.data));
  const feitas=vis.filter(v=>v.status==='realizada').slice(0,25);
  const ativos=cls.filter(c=>c.status==='ativo'||c.status==='onboarding');const semProx=ativos.filter(c=>!fut.some(v=>v.cliente_id===c.id)).map(c=>({c,s:cSaude(c)})).sort((a,b)=>(b.s.dias==null?9999:b.s.dias)-(a.s.dias==null?9999:a.s.dias));
  const grp=(t,l)=>l.length?'<section class="sec"><div class="sec-h"><h2>'+t+'</h2><span class="sec-n">'+l.length+'</span></div><div class="viss">'+l.map(v=>visLinha(v,{cliente:true})).join('')+'</div></section>':'';
  cTela(cr,'Agenda','<div class="cx-h"><div><h1 class="cx-t">Agenda</h1><div class="cx-sub">Visitas marcadas, visitas a registrar e quem está sem data.</div></div><div class="cx-acts">'+escopoSeg()+(cls.length?'<button class="btn btn-primary" data-x="vis-nova">'+IC.plus+'Visita</button>':'')+'</div></div>'+
    agFaixa()+'<div class="g2"><div>'+grp('Falta registrar',semReg)+grp('Esta semana',fut.filter(v=>v.data<=fim))+grp('Semana que vem',fut.filter(v=>v.data>fim&&v.data<=fim2))+grp('Mais adiante',fut.filter(v=>v.data>fim2))+(fut.length||semReg.length?'':'<div class="vazio-box">Nenhuma visita marcada.</div>')+grp('Realizadas',feitas)+'</div><div>'+
    '<section class="sec"><div class="sec-h"><h2>Sem próxima visita</h2><span class="sec-n">'+semProx.length+'</span></div>'+(semProx.length?'<div class="cart">'+semProx.map(x=>'<a class="cart-i" data-x="vis-nova" data-id="'+x.c.id+'">'+cliIcone(x.c,'sm')+'<span class="cart-n">'+esc(x.c.nome)+'</span><span class="cart-m">'+(x.s.ult?'última '+fmtHa(x.s.ult.data):'nenhuma visita')+'</span><span class="pd-a">Agendar</span></a>').join('')+'</div>':'<div class="ok-box">'+IC.check+'Todos os clientes ativos têm visita marcada.</div>')+'</section></div></div>',{manter});}
