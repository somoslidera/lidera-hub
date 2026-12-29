/* ===================== consultoria: jornada do cliente ===================== */
// Os marcos da relação com o cliente, do primeiro contato ao encerramento. Os marcos comerciais e os avulsos ficam em
// hub_clientes.dados.jornada (só a equipe vê; o portal do cliente não recebe). Início e encerramento são as datas do cadastro.
const JN=[['contato','Primeiro contato'],['diagnostico','Diagnóstico'],['proposta','Proposta enviada'],['fechamento','Contrato fechado'],['inicio','Início do projeto'],['projeto','Projeto em andamento'],['fim','Encerramento']];
const JN_COM=['contato','diagnostico','proposta','fechamento'];
const jnDe=c=>{const j=(c.dados||{}).jornada||{};return {marcos:Object.assign({},j.marcos||{}),extras:Array.isArray(j.extras)?j.extras.slice():[]};};
const jnBRL=v=>(+v).toLocaleString('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:(+v)%1?2:0,maximumFractionDigits:2});
// marca a data de um marco comercial, se ainda não tiver (usado quando o prospecto muda de etapa ou fecha)
function jnMarcar(c,k,quando){const j=jnDe(c);if(JN_COM.includes(k)&&!(j.marcos[k]||{}).data)j.marcos[k]=Object.assign({},j.marcos[k]||{},{data:quando||hoje()});return j;}
// encontro da fase comercial (enquanto prospecto, ou até o dia do contrato): não fica devendo relatório de visita
function visComercial(v){const c=cCli(v.cliente_id);if(!c)return false;if(c.status==='prospecto')return true;const f=(jnDe(c).marcos.fechamento||{}).data;return !!f&&v.data<=f;}
function jnMarco(c,k){if(k==='inicio')return {data:c.inicio||''};if(k==='fim')return {data:c.fim||''};return jnDe(c).marcos[k]||{};}
function jnPassos(c,pe){const h=hoje();const pros=c.status==='prospecto',enc=c.status==='encerrado',ini=!!c.inicio;const et=pros?fnDe(c).etapa:'';
  const atual=enc?'fim':pros?(et==='negociacao'?'proposta':et):'projeto';const ia=JN.findIndex(x=>x[0]===atual);
  return JN.map((e,k)=>{const m=jnMarco(c,e[0]);let t=e[1],sub='',vz=false;
    const est=k===ia?'on':e[0]==='projeto'?(enc&&ini?'ok':''):(m.data&&m.data<=h?'ok':k<ia?'pul':'');
    if(e[0]==='projeto'){if(c.status==='pausado')t='Projeto pausado';if(enc&&ini)t='Projeto realizado';
      if(!pros){const pl=c.plano||[];const fi=pl.findIndex(f=>(f.entregas||[]).some(x=>x.status!=='feito'));const nv=visDe(c.id).filter(v=>v.status==='realizada').length,na=tkDe(c.id).filter(x=>x.status==='concluida').length;
        sub=[pl.length?(fi<0?'Plano concluído':'Fase '+(fi+1)+' de '+pl.length):'',nv?nv+(nv===1?' visita':' visitas'):'',na?na+(na===1?' ação concluída':' ações concluídas'):''].filter(Boolean).join(' · ')||'Sem visitas ainda';}}
    else{if(e[0]==='fim'){if(enc)t=ini?'Projeto encerrado':'Negociação encerrada';else if(m.data&&m.data>h)t='Encerramento previsto';}
      if(e[0]==='proposta'&&et==='negociacao'&&k===ia)t='Proposta em negociação';
      sub=m.data?fmtDia(m.data,true)+(m.valor?' · '+jnBRL(m.valor):''):(e[0]==='fim'&&!enc?(pe?'definir previsão':''):(pe?'definir data':'sem data'));vz=!m.data;}
    return {k:e[0],t,sub,vz,est,nota:m.nota||''};});}
function jnHTML(c,pe){const ps=jnPassos(c,pe);const ex=jnDe(c).extras.slice().sort((a,b)=>String(a.data||'').localeCompare(String(b.data||'')));
  return '<div class="jn">'+ps.map((p,k)=>'<button class="jn-p '+p.est+'" data-x="jn-ed" data-id="'+p.k+'"'+(pe||p.k==='projeto'?'':' disabled')+(p.nota?' title="'+esc(p.nota)+'"':'')+'><i>'+(p.est==='ok'?IC.check:(k+1))+'</i><b>'+esc(p.t)+'</b><span'+(p.vz?' class="vz2"':'')+'>'+esc(p.sub)+'</span></button>').join('')+'</div>'+
    (ex.length?'<div class="jn-xs">'+ex.map(x=>'<a class="jn-x" data-x="jn-ed" data-id="x:'+esc(x.id)+'"><time>'+(x.data?fmtDia(x.data,true):'')+'</time><b>'+esc(x.titulo||'')+'</b>'+(x.nota?'<span>'+esc(x.nota)+'</span>':'')+'</a>').join('')+'</div>':'');}
function jnSecao(c,pe){return secao('Jornada do cliente',jnHTML(c,pe)+'<div class="small soft jn-obs">Do primeiro contato ao projeto em andamento. Só a equipe da Lidera vê.</div>',pe?'<a class="sec-l" data-x="jn-ed" data-id="novo">adicionar marco</a>':'');}
// o que a jornada põe na linha do tempo do cliente: marcos com data, marcos avulsos e visitas realizadas
function jnLinhas(c){const out=[];const lk=l=>{const u=urlSegura(l);return u&&/^https?:/.test(u)?u:'';};
  const linha=(id,t,m,o)=>({em:m.data+'T12:00:0'+(o||0),h:'<a class="atv jn-l" data-x="jn-ed" data-id="'+esc(id)+'"><span class="atv-i">'+(IC.fase||IC.check)+'</span><span class="atv-t"><b>'+esc(t)+'</b>'+(m.valor?' · '+jnBRL(m.valor):'')+(m.nota?' <span class="soft">· '+esc(m.nota)+'</span>':'')+(lk(m.link)?' <span class="jn-doc" data-x="jn-doc" data-id="'+esc(lk(m.link))+'">abrir documento</span>':'')+'</span><span class="atv-q">'+fmtDia(m.data,true)+'</span></a>'});
  JN.forEach(e=>{if(e[0]==='projeto')return;const m=jnMarco(c,e[0]);if(!m.data||(e[0]==='fim'&&m.data>hoje()))return;out.push(linha(e[0],e[0]==='fim'?'Encerramento':e[1],m,JN.indexOf(e)+1));});
  jnDe(c).extras.forEach(x=>{if(x.data)out.push(linha('x:'+x.id,x.titulo||'Marco',x));});
  visDe(c.id).filter(v=>v.status==='realizada').forEach(v=>out.push({em:v.data+'T'+(/^\d\d:\d\d/.test(v.hora||'')?v.hora.slice(0,5):'12:00')+':00',h:'<a class="atv" data-x="ir" data-r="v" data-id="'+v.id+'"><span class="atv-i">'+IC.visita+'</span><span class="atv-t"><b>Encontro realizado</b> '+esc(v.titulo||'')+'</span><span class="atv-q">'+fmtDia(v.data,true)+'</span></a>'}));
  return out;}
AX['jn-doc']=(u,el,ev)=>{if(ev){ev.preventDefault();ev.stopPropagation();}const s=urlSegura(u);if(s)window.open(s,'_blank','noopener');};
AX['jn-ed']=id=>{const cid=cliRota();const c=cCli(cid);if(!c)return;if(id==='projeto')return go('c',cid,(c.plano||[]).length?'plano':'visitas');if(!cPodeEditar(c))return;
  const ex=id==='novo'||id.startsWith('x:');const xi=ex&&id!=='novo'?jnDe(c).extras.find(x=>x.id===id.slice(2)):null;if(ex&&id!=='novo'&&!xi)return;
  const m=ex?(xi||{}):jnMarco(c,id);const fixo=id==='inicio'||id==='fim';const comValor=id==='proposta'||id==='fechamento';const nome=ex?(xi?'Marco da jornada':'Novo marco da jornada'):JN.find(x=>x[0]===id)[1];
  const bg=modal('<div class="modal-h">'+esc(nome)+'</div><div class="modal-b">'+
    (ex?'<div class="field"><label>O que aconteceu</label><input class="input" id="jn_t" maxlength="120" value="'+esc(m.titulo||'')+'" placeholder="Ex.: renovação do contrato, aditivo, reunião de resultados"></div>':'')+
    '<div class="jn-f"><div class="field"><label>Data</label><input class="input" type="date" id="jn_d" value="'+esc(m.data||'')+'"></div>'+(comValor?'<div class="field grow"><label>Valor (R$)</label><input class="input" id="jn_v" inputmode="decimal" value="'+(m.valor?String(m.valor).replace('.',','):'')+'" placeholder="Opcional"></div>':'')+'</div>'+
    (fixo?'<div class="small soft">Esta é a mesma data que aparece no cadastro do cliente.</div>':
      '<div class="field"><label>Observação</label><textarea class="input" id="jn_n" rows="3" maxlength="600" placeholder="Quem participou, o que ficou combinado">'+esc(m.nota||'')+'</textarea></div><div class="field"><label>Link do documento</label><input class="input" id="jn_l" value="'+esc(m.link||'')+'" placeholder="Opcional: proposta, contrato, ata"></div><div class="small soft">Só a equipe da Lidera vê a jornada.</div>')+
    '</div><div class="modal-f">'+((m.data||xi)?'<button class="btn btn-ghost" id="jn_x">'+(ex?'Excluir marco':'Limpar')+'</button><span class="grow"></span>':'')+'<button class="btn btn-ghost" id="jn_c">Cancelar</button><button class="btn btn-primary" id="jn_s">Salvar</button></div>');
  const gravar=async limpar=>{const d=$('#jn_d',bg).value||'';let ok;
    if(fixo){ok=await cliSalvar(cid,{[id]:limpar?null:(d||null)});}
    else{const nota=$('#jn_n',bg).value.trim(),bruto=$('#jn_l',bg).value.trim(),link=urlSegura(bruto);let valor=0;
      if(!limpar){if(!d)return toast('Informe a data.',{erro:true});if(bruto&&!/^https?:/.test(link))return toast('O link precisa começar com https://',{erro:true});
        if(comValor){const v=$('#jn_v',bg).value.trim();if(v){valor=parseFloat(v.replace(/[^\d,.-]/g,'').replace(/\.(?=\d{3}(\D|$))/g,'').replace(',','.'));if(!isFinite(valor)||valor<0)return toast('Confira o valor.',{erro:true});}}}
      const j=jnDe(c);const reg={data:d};if(valor)reg.valor=valor;if(nota)reg.nota=nota;if(link)reg.link=link;
      if(ex){const t=$('#jn_t',bg).value.trim();if(!limpar&&!t)return toast('Escreva o que aconteceu.',{erro:true});j.extras=j.extras.filter(x=>!xi||x.id!==xi.id);if(!limpar)j.extras.push(Object.assign({id:xi?xi.id:crypto.randomUUID(),titulo:t},reg));}
      else if(limpar)j.marcos=Object.fromEntries(Object.entries(j.marcos).filter(e=>e[0]!==id));else j.marcos[id]=reg;
      const dados=Object.assign({},c.dados||{},{jornada:j});
      // prospecto: registrar um marco mais adiantado também avança a etapa da negociação
      if(!limpar&&!ex&&c.status==='prospecto'){const f=fnDe(c);if(FUNIL.findIndex(x=>x[0]===id)>FUNIL.findIndex(x=>x[0]===f.etapa))dados.funil=Object.assign({},f,{etapa:id});}
      ok=await cliSalvar(cid,{dados});}
    if(ok){fecharModal(bg);viewCliente(true);}};
  $('#jn_s',bg).onclick=()=>gravar(false);$('#jn_c',bg).onclick=()=>fecharModal(bg);const bx=$('#jn_x',bg);
  if(bx)bx.onclick=async()=>{if(ex&&!await confirmar('Excluir este marco?','Ele sai da jornada e da linha do tempo do cliente.',{danger:true,ok:'Excluir'}))return;gravar(true);};};
