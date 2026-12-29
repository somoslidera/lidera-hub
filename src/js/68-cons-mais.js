// ===================== Resultados (indicadores), preparação da visita, renovação, prospectos e entrega do mês =====================

// ---------- indicadores de resultado por cliente (ficam em hub_clientes.dados.indicadores) ----------
const IND_SUG=[['Rotatividade (turnover)','pct','menor'],['Absenteísmo','pct','menor'],['Clima da equipe (nota)','nota','maior'],['eNPS','num','maior'],['Horas de treinamento por pessoa','h','maior'],['Líderes com plano de desenvolvimento','pct','maior'],['Tempo para fechar uma vaga','dias','menor'],['Avaliação da liderança (nota)','nota','maior']];
const IND_UN=[['pct','Percentual (%)'],['num','Número'],['nota','Nota'],['dias','Dias'],['h','Horas'],['rs','Reais (R$)']];
const mesAtual=()=>hoje().slice(0,7);
const mesTxt=m=>{const p=String(m).split('-');return MESES_C[+p[1]-1]+'/'+p[0].slice(2);};
const indNum=v=>(Math.round(v*100)/100).toLocaleString('pt-BR',{maximumFractionDigits:2});
function indFmt(v,un){if(v==null||v===''||isNaN(v))return '·';const n=indNum(+v);return un==='pct'?n+'%':un==='rs'?'R$ '+n:un==='dias'?n+(+v===1?' dia':' dias'):un==='h'?n+' h':n;}
const indDe=c=>Array.isArray((c.dados||{}).indicadores)?c.dados.indicadores:[];
const indPts=i=>Object.keys(i.pts||{}).filter(m=>i.pts[m]!=null&&i.pts[m]!=='').sort().map(m=>({m,v:+i.pts[m]}));
function indRes(i){const p=indPts(i);if(!p.length)return {p,n:0,meta:i.meta==null||i.meta===''?null:+i.meta};const a=p[p.length-1],b=p[0];const delta=p.length>1?a.v-b.v:null;
  const bom=delta==null||delta===0?null:(i.melhor==='menor'?delta<0:delta>0);const meta=i.meta==null||i.meta===''?null:+i.meta;
  return {p,n:p.length,a,b,delta,bom,meta,naMeta:meta==null?null:(i.melhor==='menor'?a.v<=meta:a.v>=meta)};}
function indDelta(i,r,curto){if(!r.n||r.delta==null)return '';const ab=Math.abs(r.delta);const t=i.un==='pct'?indNum(ab)+' p.p.':indFmt(ab,i.un);
  return '<span class="ind-d '+(r.bom===true?'ok':r.bom===false?'cr':'')+'">'+(r.delta>0?'▲':r.delta<0?'▼':'=')+' '+t+(curto?'':' desde '+mesTxt(r.b.m))+'</span>';}
function indSpark(i,r){const W=260,H=64,pad=8;const p=r.p.slice(-12);
  if(p.length<2)return '<div class="ind-s1">'+(p.length?'Lance o próximo mês para ver a evolução.':'Nenhum lançamento ainda.')+'</div>';
  const vs=p.map(x=>x.v).concat(r.meta!=null?[r.meta]:[]);let mn=Math.min.apply(null,vs),mx=Math.max.apply(null,vs);if(mx===mn){mx+=1;mn-=1;}
  const X=k=>pad+k*(W-2*pad)/(p.length-1),Y=v=>H-pad-(v-mn)*(H-2*pad)/(mx-mn);const pts=p.map((x,k)=>X(k).toFixed(1)+','+Y(x.v).toFixed(1));
  const ok=x=>r.meta==null?null:(i.melhor==='menor'?x.v<=r.meta:x.v>=r.meta);
  return '<svg class="ind-sp" viewBox="0 0 '+W+' '+H+'"><polygon class="sp-a" points="'+X(0).toFixed(1)+','+(H-2)+' '+pts.join(' ')+' '+X(p.length-1).toFixed(1)+','+(H-2)+'"/>'+
    (r.meta!=null?'<line class="sp-m" x1="'+pad+'" x2="'+(W-pad)+'" y1="'+Y(r.meta).toFixed(1)+'" y2="'+Y(r.meta).toFixed(1)+'"/>':'')+
    '<polyline class="sp-l" points="'+pts.join(' ')+'"/>'+p.map((x,k)=>'<circle class="sp-d'+(ok(x)===true?' ok':ok(x)===false?' cr':'')+'" cx="'+X(k).toFixed(1)+'" cy="'+Y(x.v).toFixed(1)+'" r="'+(k===p.length-1?3.8:2.6)+'"><title>'+mesTxt(x.m)+': '+indFmt(x.v,i.un)+'</title></circle>').join('')+'</svg>';}
function indCard(i,click){const r=indRes(i);const tag=click?'a':'div';
  return '<'+tag+' class="ind"'+(click?' data-x="ind-abrir" data-id="'+esc(i.id)+'"':'')+'><div class="ind-h"><b>'+esc(i.nome)+'</b>'+(click&&i.portal?'<span class="ind-p" title="O cliente vê no portal">'+IC.eye+'</span>':'')+'</div>'+
    '<div class="ind-v"><b>'+(r.n?indFmt(r.a.v,i.un):'·')+'</b>'+indDelta(i,r)+'</div>'+indSpark(i,r)+
    '<div class="ind-f"><span>'+(r.meta!=null?'Meta: '+indFmt(r.meta,i.un)+(r.naMeta?' · atingida':''):(i.melhor==='menor'?'Quanto menor, melhor':'Quanto maior, melhor'))+'</span><span>'+(r.n?mesTxt(r.a.m):'')+'</span></div></'+tag+'>';}
function cliResultados(c,pe){const l=indDe(c);
  if(!l.length)return '<section class="sec">'+vazioUI(IC.status,'Mostre o resultado do trabalho','Acompanhe mês a mês os números que a consultoria quer mover, como rotatividade, absenteísmo e clima. É o que prova o valor do trabalho na hora de renovar.',pe?'<button class="btn btn-primary" data-x="ind-novo">'+IC.plus+'Adicionar indicador</button>':'')+'</section>';
  const mel=l.filter(i=>indRes(i).bom===true).length,nm=l.filter(i=>indRes(i).naMeta===true).length;
  return '<div class="res-top"><div class="grow"><h2>Resultados do trabalho</h2><p>'+l.length+(l.length===1?' indicador acompanhado':' indicadores acompanhados')+(mel?' · '+mel+(mel===1?' melhorou':' melhoraram')+' desde o primeiro lançamento':'')+(nm?' · '+nm+(nm===1?' na meta':' na meta'):'')+'</p></div>'+(pe?'<button class="btn btn-primary" data-x="ind-novo">'+IC.plus+'Indicador</button>':'')+'</div>'+
    '<div class="inds">'+l.map(i=>indCard(i,true)).join('')+'</div><div class="small soft" style="margin-top:12px">Clique em um indicador para lançar o mês ou ajustar a meta. O cliente só vê os que você marcar para o portal.</div>';}
function cliResCard(c){const l=indDe(c);if(!l.length)return '';const ir='data-x="ir" data-r="c" data-id="'+c.id+'" data-e="resultados"';
  return secao('Resultados','<div class="res-l">'+l.slice(0,4).map(i=>{const r=indRes(i);return '<a class="res-i" '+ir+'><span>'+esc(i.nome)+'</span><b>'+(r.n?indFmt(r.a.v,i.un):'·')+'</b>'+indDelta(i,r,true)+'</a>';}).join('')+'</div>','<a class="sec-l" '+ir+'>abrir</a>');}
function ptIndic(c){const l=(c.indicadores||[]).filter(i=>i&&i.nome);if(!l.length)return '';return ptSec('Resultados do trabalho','<div class="inds pt">'+l.map(i=>indCard(i,false)).join('')+'</div>');}
const indSalvar=(cid,lista)=>{const c=cCli(cid);return cliSalvar(cid,{dados:Object.assign({},c.dados||{},{indicadores:lista})});};
AX['ind-novo']=(id,el)=>{const c=cCli(cliRota());if(!c)return;const tem=indDe(c).map(i=>i.nome);
  menu(el,[{lbl:'Mais usados em gestão de pessoas'}].concat(IND_SUG.filter(s=>!tem.includes(s[0])).map(s=>({t:s[0],f:()=>indModal(null,{nome:s[0],un:s[1],melhor:s[2]})})),['-',{t:'Outro indicador',ico:IC.plus,f:()=>indModal(null,{})}]),{alinhar:'dir'});};
AX['ind-abrir']=id=>indModal(id);
function indModal(iid,pre){const cid=cliRota();const c=cCli(cid);if(!c)return;const pe=cPodeEditar(c);
  const i=iid?indDe(c).find(x=>x.id===iid):Object.assign({id:uid(),nome:'',un:'pct',melhor:'menor',meta:null,portal:false,pts:{}},pre||{});if(!i)return;
  const d=pe?'':' disabled';const pts=indPts(i).reverse();if(pe&&!pts.some(p=>p.m===mesAtual()))pts.unshift({m:mesAtual(),v:''});
  const anoH=new Date().getFullYear();const anos=[];for(let a=anoH+1;a>=anoH-6;a--)anos.push(a);pts.forEach(p=>{const a=+String(p.m).slice(0,4);if(a&&!anos.includes(a))anos.push(a);});anos.sort((x,y)=>y-x);
  const linha=p=>{const pa=p.m.split('-');return '<div class="ind-pt"><select class="input sm ip-m"'+d+'>'+MESES_C.map((m,k)=>'<option value="'+String(k+1).padStart(2,'0')+'"'+(+pa[1]===k+1?' selected':'')+'>'+m+'</option>').join('')+'</select><select class="input sm ip-a"'+d+'>'+anos.map(a=>'<option'+(+pa[0]===a?' selected':'')+'>'+a+'</option>').join('')+'</select><input class="input sm ip-v" type="number" step="any" inputmode="decimal" placeholder="valor" value="'+(p.v===''?'':p.v)+'"'+d+'>'+(pe?'<button class="ic-btn" data-ipx title="Remover">'+IC.x+'</button>':'')+'</div>';};
  const bg=modal('<div class="modal-h">'+(iid?'Indicador':'Novo indicador')+'</div><div class="modal-b">'+
    '<div class="field"><label>Nome</label><input class="input" id="in_nome" value="'+esc(i.nome)+'" placeholder="Ex.: Rotatividade"'+d+'></div>'+
    '<div class="f2"><div class="field"><label>Unidade</label><select class="input" id="in_un"'+d+'>'+IND_UN.map(u=>'<option value="'+u[0]+'"'+(i.un===u[0]?' selected':'')+'>'+u[1]+'</option>').join('')+'</select></div>'+
      '<div class="field"><label>O que é bom</label><select class="input" id="in_mel"'+d+'><option value="menor"'+(i.melhor==='menor'?' selected':'')+'>Quanto menor, melhor</option><option value="maior"'+(i.melhor!=='menor'?' selected':'')+'>Quanto maior, melhor</option></select></div></div>'+
    '<div class="f2"><div class="field"><label>Meta (opcional)</label><input class="input" id="in_meta" type="number" step="any" inputmode="decimal" value="'+(i.meta==null?'':i.meta)+'"'+d+'></div><div class="field"><label>Portal</label><label class="chk" style="height:36px"><input type="checkbox" id="in_portal"'+(i.portal?' checked':'')+d+'> O cliente vê este indicador</label></div></div>'+
    '<div class="field"><label>Lançamentos por mês</label><div id="in_pts">'+pts.map(linha).join('')+'</div>'+(pe?'<button class="btn btn-sm btn-soft" id="in_add" style="margin-top:6px">'+IC.plus+'Outro mês</button>':'')+'</div>'+
    '</div><div class="modal-f">'+(iid&&pe?'<button class="btn btn-ghost" id="in_del" style="color:var(--red);margin-right:auto">Excluir</button>':'')+'<button class="btn btn-ghost" onclick="fecharModal()">'+(pe?'Cancelar':'Fechar')+'</button>'+(pe?'<button class="btn btn-primary" id="in_ok">Salvar</button>':'')+'</div>');
  if(!pe)return;
  bg.addEventListener('click',e=>{const b=e.target.closest('[data-ipx]');if(b)b.parentElement.remove();});
  $('#in_add',bg).onclick=()=>{const rs=$$('.ind-pt',bg);let m=mesAtual();if(rs.length){const u=rs[rs.length-1];const dt=new Date(+u.querySelector('.ip-a').value,+u.querySelector('.ip-m').value-2,1);m=dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0');}
    $('#in_pts',bg).insertAdjacentHTML('beforeend',linha({m,v:''}));const n=$$('.ind-pt .ip-v',bg).pop();if(n)n.focus();};
  const del=$('#in_del',bg);if(del)del.onclick=async()=>{if(!await confirmar('Excluir este indicador?','Os lançamentos de "'+i.nome+'" serão apagados.'))return;if(await indSalvar(cid,indDe(cCli(cid)).filter(x=>x.id!==i.id))){fecharModal(bg);viewCliente(true);}};
  $('#in_ok',bg).onclick=async()=>{const nome=$('#in_nome',bg).value.trim();if(!nome)return toast('Dê um nome ao indicador.',{erro:true});const ps={};
    $$('.ind-pt',bg).forEach(r=>{const v=r.querySelector('.ip-v').value;if(v==='')return;ps[r.querySelector('.ip-a').value+'-'+r.querySelector('.ip-m').value]=+v;});
    const mv=$('#in_meta',bg).value;const novo={id:i.id,nome,un:$('#in_un',bg).value,melhor:$('#in_mel',bg).value,meta:mv===''?null:+mv,portal:$('#in_portal',bg).checked,pts:ps};
    const lista=indDe(cCli(cid)).slice();const k=lista.findIndex(x=>x.id===i.id);if(k>=0)lista[k]=novo;else lista.push(novo);
    const b=$('#in_ok',bg);b.disabled=true;if(await indSalvar(cid,lista)){fecharModal(bg);toast('Indicador salvo');viewCliente(true);}else b.disabled=false;};
  const f=$('#in_nome',bg);if(f&&!i.nome)f.focus();else{const v=$('.ip-v',bg);if(v&&v.value==='')v.focus();}}

// ---------- preparação da visita: o que ter em mãos antes de chegar ao cliente ----------
function prepDados(v,c){const tk=C.tarefas.filter(t=>t.cliente_id===c.id&&!t.rascunho);
  const ult=visDe(c.id).filter(x=>x.id!==v.id&&x.status==='realizada'&&x.data<=v.data).sort((a,b)=>b.data.localeCompare(a.data))[0]||null;
  const ab=l=>tk.filter(t=>t.lado===l&&tkAberta(t)).length,at=l=>tk.filter(t=>t.lado===l&&tkAtrasada(t)).length;
  const fe=ult?tk.filter(t=>t.status==='concluida'&&t.concluida_em&&dISO(new Date(t.concluida_em))>=ult.data):[];
  const fase=(c.plano||[]).find(f=>(f.entregas||[]).some(e=>e.status!=='feito'))||null;const ents=fase?(fase.entregas||[]).filter(e=>e.status!=='feito'):[];
  return {ult,abC:ab('cliente'),abL:ab('lidera'),atC:at('cliente'),atL:at('lidera'),fe,fase,ents,inds:indDe(c).map(i=>({i,r:indRes(i)})).filter(x=>x.r.n)};}
function visPrep(v,c,pe){const p=prepDados(v,c);const pl=(n,s,pp)=>n+' '+(n===1?s:pp);
  const bx=(l,b,s,cls)=>'<div class="prep-c'+(cls?' '+cls:'')+'"><span>'+l+'</span><b>'+b+'</b><i>'+s+'</i></div>';
  const feC=p.fe.filter(t=>t.lado==='cliente').length;
  return '<section class="prep"><div class="prep-h"><span class="prep-i">'+IC.tarefa+'</span><div class="grow"><b>Preparação do encontro</b><i>Para chegar ao cliente com tudo em mãos.</i></div>'+(pe?'<button class="btn btn-sm btn-soft" data-x="vis-pauta">'+IC.ia+'Sugerir pauta</button>':'')+'</div>'+
    '<div class="prep-g">'+bx('Último encontro',p.ult?fmtHa(p.ult.data):'Nenhum',p.ult?'<a class="lk" data-x="ir" data-r="v" data-id="'+p.ult.id+'">'+esc(p.ult.titulo||TIPO_VIS[p.ult.tipo]||'abrir')+'</a>':'este será o primeiro')+
      bx('Com o cliente',pl(p.abC,'ação aberta','ações abertas'),p.atC?p.atC+' em atraso':'nenhuma em atraso',p.atC?'cr':'')+
      bx('Com a Lidera',pl(p.abL,'ação aberta','ações abertas'),p.atL?p.atL+' em atraso':'nenhuma em atraso',p.atL?'cr':'')+
      bx(p.ult?'Concluídas desde então':'Concluídas',p.fe.length,p.fe.length?feC+' pelo cliente · '+(p.fe.length-feC)+' pela Lidera':'nada concluído ainda')+'</div>'+
    (p.fase?'<div class="prep-l"><b>Fase atual do plano: '+esc(p.fase.nome)+'</b><ul>'+p.ents.slice(0,4).map(e=>'<li>'+esc(e.texto||'')+(e.status==='andamento'?' <span class="and">em andamento</span>':'')+'</li>').join('')+(p.ents.length>4?'<li class="soft">e mais '+(p.ents.length-4)+'</li>':'')+'</ul></div>':'')+
    (p.inds.length?'<div class="prep-l"><b>Resultados acompanhados</b><div class="prep-ch">'+p.inds.map(x=>'<span>'+esc(x.i.nome)+' <b>'+indFmt(x.r.a.v,x.i.un)+'</b>'+indDelta(x.i,x.r,true)+'</span>').join('')+'</div></div>':'')+'</section>';}
AX['vis-pauta']=async()=>{const v=V.v,c=V.c;if(!v||!c||!cPodeEditar(c))return;const p=prepDados(v,c);const L=[];
  L.push(p.ult?'Como foi o período desde o último encontro':'Apresentações e alinhamento de expectativas');
  if(p.abC+p.abL)L.push('Repasse das ações combinadas ('+p.abC+' com vocês, '+p.abL+' com a Lidera)'+(p.atC+p.atL?', com atenção às que passaram do prazo':''));
  if(p.fase)L.push(p.fase.nome+(p.ents.length?': '+p.ents.slice(0,2).map(e=>e.texto).filter(Boolean).join('; '):''));
  const ip=p.inds.filter(x=>x.i.portal);if(ip.length)L.push('Leitura dos resultados: '+ip.map(x=>x.i.nome).join(', '));
  L.push('Próximos passos e data do próximo encontro');const txt=L.map((t,k)=>(k+1)+'. '+t).join('\n');
  if((v.pauta||'').trim()&&!await confirmar('Trocar a pauta?','A pauta que está escrita será substituída pela sugestão.'))return;
  if(await visSalvar({pauta:txt})){visAba();toast('Pauta sugerida. Ajuste como quiser: o cliente vê no portal.');}};

// ---------- contrato: vigência no cabeçalho e aviso de renovação ----------
function cliVig(c){if(!c.fim)return '';const d=dObj(c.fim);return 'contrato até '+MESES_C[d.getMonth()]+' de '+d.getFullYear();}

// ---------- prospectos: etapa e próximo passo (ficam em hub_clientes.dados.funil) ----------
const FUNIL=[['contato','Primeiro contato'],['diagnostico','Diagnóstico'],['proposta','Proposta enviada'],['negociacao','Negociação']];
const fnDe=c=>{const f=Object.assign({etapa:'contato',passo:'',data:''},(c.dados||{}).funil||{});if(!FUNIL.some(x=>x[0]===f.etapa))f.etapa='contato';return f;};
const fnSalvar=(cid,patch)=>{const c=cCli(cid);const d=Object.assign({},c.dados||{},{funil:Object.assign({},fnDe(c),patch)});if(patch.etapa)d.jornada=jnMarcar(c,patch.etapa);return cliSalvar(cid,{dados:d});};
function funilHTML(cls){const h=hoje();return '<div class="funil">'+FUNIL.map((e,k)=>{const l=cls.filter(c=>fnDe(c).etapa===e[0]);
  return '<div class="fn-col"><div class="fn-ch"><b>'+e[1]+'</b><i>'+l.length+'</i></div>'+(l.length?l.map(c=>{const f=fnDe(c);const atr=f.data&&f.data<h;
    return '<a class="fn-c" data-x="ir" data-r="c" data-id="'+c.id+'"><div class="fn-ct">'+cliIcone(c)+'<b>'+esc(c.nome)+'</b></div><div class="fn-ps'+(f.passo?'':' sem')+'">'+esc(f.passo||'Sem próximo passo definido')+'</div>'+
      '<div class="fn-cf">'+(f.data?'<span class="pz'+(atr?' atr':'')+'">'+(atr?'venceu ':'até ')+fmtDia(f.data)+'</span>':'<span></span>')+(k<FUNIL.length-1&&cPodeEditar(c)?'<button class="fn-av" data-x="fn-avanca" data-id="'+c.id+'" title="Avançar para '+FUNIL[k+1][1]+'">Avançar'+(IC.chevr||'')+'</button>':'')+'</div></a>';}).join(''):'<div class="fn-vz">Ninguém nesta etapa</div>')+'</div>';}).join('')+'</div>';}
AX['fn-avanca']=async id=>{const c=cCli(id);if(!c)return;const k=FUNIL.findIndex(x=>x[0]===fnDe(c).etapa);if(k<FUNIL.length-1&&await fnSalvar(id,{etapa:FUNIL[k+1][0]}))viewClientes(true);};
function cliFunil(c,pe){const f=fnDe(c);const d=pe?'':' disabled';const atr=f.data&&f.data<hoje();const ke=FUNIL.findIndex(x=>x[0]===f.etapa);
  return '<section class="passos fnl" id="cli_passos"><div class="passos-h"><div class="grow"><h2>Negociação em andamento</h2><p>Enquanto for prospecto, acompanhe aqui a etapa e o próximo passo. Só a equipe da Lidera vê.</p></div></div>'+
    '<div class="fn-et">'+FUNIL.map((e,k)=>'<button class="'+(k===ke?'on':k<ke?'ok':'')+'" data-x="fn-etapa" data-id="'+e[0]+'"'+d+'><i>'+(k<ke?IC.check:(k+1))+'</i>'+e[1]+'</button>').join('')+'</div>'+
    '<div class="fn-f"><div class="field grow"><label>Próximo passo</label><input class="input" data-fn="passo" value="'+esc(f.passo)+'" placeholder="Ex.: enviar a proposta, ligar para o diretor"'+d+'></div><div class="field"><label>Até quando'+(atr?' <em>(venceu)</em>':'')+'</label><input class="input" type="date" data-fn="data" value="'+esc(f.data)+'"'+d+'></div></div>'+
    (pe?'<div class="fn-b"><button class="btn btn-primary" data-x="fn-ganhou">'+IC.check+'Fechou: virar cliente ativo</button><button class="btn btn-ghost" data-x="fn-perdeu">Não avançou</button></div>':'')+'</section>';}
AX['fn-etapa']=async id=>{const cid=cliRota();if(cid&&await fnSalvar(cid,{etapa:id}))viewCliente(true);};
AX['fn-ganhou']=async()=>{const cid=cliRota();const c=cCli(cid);if(!c)return;if(!await confirmar('Virar cliente ativo?',c.nome+' passa a contar na carteira ativa, com visitas, ações e saúde acompanhadas.'))return;
  if(await cliSalvar(cid,{status:'ativo',inicio:c.inicio||hoje(),dados:Object.assign({},c.dados||{},{jornada:jnMarcar(c,'fechamento')})})){toast('Cliente ativo. Bom trabalho!');sbBadges();viewCliente(true);}};
AX['fn-perdeu']=async()=>{const cid=cliRota();const c=cCli(cid);if(!c)return;if(!await confirmar('Encerrar esta negociação?',c.nome+' vai para Encerrados. O cadastro e os arquivos continuam guardados.'))return;
  if(await cliSalvar(cid,{status:'encerrado'})){sbBadges();viewCliente(true);}};
AX['ir-funil']=()=>{cfSet('cliSt','prospecto');go('clientes');};
document.addEventListener('change',async e=>{const el=e.target;const cid=cliRota();if(!cid||!el.dataset||!el.dataset.fn)return;const p={};p[el.dataset.fn]=el.value.trim();if(await fnSalvar(cid,p))flashSalvo(el);});

// ---------- painel: renovações, prospectos e entrega do mês ----------
function painelExtras(pend,ativos,cls){const h=hoje();
  ativos.filter(c=>c.fim&&difDias(c.fim)<=60).sort((a,b)=>b.fim.localeCompare(a.fim)).forEach(c=>{const n=difDias(c.fim);
    pend.unshift('<a class="pd" data-x="ir" data-r="c" data-id="'+c.id+'" data-e="cadastro"><span class="pd-i am">'+IC.relatorio+'</span><span class="pd-t"><b>'+esc(c.nome)+'</b>'+(n<0?'O contrato venceu em '+fmtDia(c.fim):n===0?'O contrato termina hoje':'O contrato termina em '+n+(n===1?' dia':' dias'))+'. Hora de falar da renovação</span><span class="pd-a">Abrir</span></a>');});
  cls.filter(c=>c.status==='prospecto'&&fnDe(c).data&&fnDe(c).data<=h).forEach(c=>{const f=fnDe(c);
    pend.push('<a class="pd" data-x="ir" data-r="c" data-id="'+c.id+'"><span class="pd-i">'+IC.clientes+'</span><span class="pd-t"><b>'+esc(c.nome)+' · prospecto</b>'+esc(f.passo||'Próximo passo')+(f.data<h?', venceu em '+fmtDia(f.data):', é hoje')+'</span><span class="pd-a">Abrir</span></a>');});}
function prospCard(cls,card){const l=cls.filter(c=>c.status==='prospecto');if(!l.length)return '';const h=hoje();l.sort((a,b)=>(fnDe(a).data||'9999').localeCompare(fnDe(b).data||'9999')||a.nome.localeCompare(b.nome,'pt'));
  return card('Prospectos','<div class="cart">'+l.slice(0,6).map(c=>{const f=fnDe(c);const et=(FUNIL.find(x=>x[0]===f.etapa)||FUNIL[0])[1];
    return '<a class="cart-i" data-x="ir" data-r="c" data-id="'+c.id+'">'+cliIcone(c,'sm')+'<span class="cart-n2"><b>'+esc(c.nome)+'</b><i>'+esc(f.passo||'Sem próximo passo definido')+'</i></span>'+(f.data?'<span class="pz'+(f.data<h?' atr':'')+'">'+fmtDia(f.data)+'</span>':'')+'<span class="tag gray">'+et+'</span></a>';}).join('')+'</div>'+(l.length>6?'<div class="mais soft">e mais '+(l.length-6)+'</div>':''),'<a class="sec-l" data-x="ir-funil">funil</a>');}
function entregaMesCard(ativos,vis,card){const m=mesAtual(),h=hoje();
  const L=ativos.filter(c=>+c.cadencia_dias>0).map(c=>{const vv=vis.filter(v=>v.cliente_id===c.id&&v.data.slice(0,7)===m&&v.status!=='cancelada');const fe=vv.filter(v=>v.status==='realizada').length,ma=vv.filter(v=>v.status==='agendada'&&v.data>=h).length;let esp=Math.max(1,Math.round(30/c.cadencia_dias));
    if(+c.cadencia_dias>45){const ul=vis.filter(v=>v.cliente_id===c.id&&v.status==='realizada'&&v.data.slice(0,7)<m).map(v=>v.data).sort().pop();esp=(fe||ma||!ul||addDias(ul,+c.cadencia_dias).slice(0,7)<=m)?1:0;}
    return {c,fe,ma,esp,falta:Math.max(0,esp-fe-ma)};}).filter(x=>x.esp||x.fe||x.ma);
  if(!L.some(x=>x.fe||x.ma))return '';L.sort((a,b)=>b.falta-a.falta||a.c.nome.localeCompare(b.c.nome,'pt'));
  const tot=L.reduce((n,x)=>n+x.esp,0),fe=L.reduce((n,x)=>n+Math.min(x.fe,x.esp),0);
  return card('Entrega do mês','<div class="ems">'+L.map(x=>{const n=Math.min(8,Math.max(x.esp,x.fe+x.ma));let dots='';for(let k=0;k<n;k++)dots+='<i class="'+(k<x.fe?'f':k<x.fe+x.ma?'m':'')+'"></i>';
    return '<a class="em" data-x="ir" data-r="c" data-id="'+x.c.id+'" data-e="visitas">'+cliIcone(x.c,'sm')+'<span class="em-n">'+esc(x.c.nome)+'</span><span class="em-d">'+dots+'</span><span class="em-t"><b>'+x.fe+' de '+x.esp+'</b>'+(x.falta?'<em>falta marcar '+x.falta+'</em>':x.ma?'<i>'+x.ma+(x.ma===1?' marcada':' marcadas')+'</i>':'<i>completo</i>')+'</span></a>';}).join('')+
    '</div><div class="small soft" style="margin-top:8px">Visitas realizadas no mês contra o combinado no cadastro de cada cliente.</div>','<span class="sec-l">'+MESES_L[new Date().getMonth()]+' · '+fe+' de '+tot+'</span>');}
