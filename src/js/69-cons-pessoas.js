// ===================== Pessoas do cliente (hub_cliente_pessoas) e páginas/documentos dentro do cliente =====================
const PS={cid:null,l:[],docs:{},q:'',setor:''};
async function cliPessoas(c,pe){const {data,error}=await sb.from('hub_cliente_pessoas').select('*').eq('cliente_id',c.id).order('nome');
  const aqui=()=>cliRota()===c.id&&S.rota.extra==='pessoas';if(!aqui())return;if(PS.cid!==c.id){PS.cid=c.id;PS.q='';PS.setor='';}PS.l=data||[];PS.docs={};
  const ids=PS.l.map(p=>p.pagina_id).filter(Boolean);
  if(ids.length){const r=await sb.from('hub_paginas').select('id,parent_id,titulo').in('parent_id',ids).eq('arquivada',false);(r.data||[]).forEach(d=>{(PS.docs[d.parent_id]=PS.docs[d.parent_id]||[]).push(d);});}
  await arqToken();if(!aqui())return;psRender();if(error)toast(error.message,{erro:true});}
function psFiltra(){const q=PS.q.trim().toLowerCase();return PS.l.filter(p=>(!PS.setor||p.setor===PS.setor)&&(!q||(p.nome+' '+p.cargo+' '+p.setor+' '+p.area+' '+p.perfil).toLowerCase().includes(q)));}
function psLista(l){if(!l.length)return '<div class="vz" style="padding:18px 4px">Ninguém neste filtro.</div>';
  return '<div class="pss">'+l.map(p=>{const docs=PS.docs[p.pagina_id]||[];return '<a class="ps" data-x="ps-abrir" data-id="'+p.id+'">'+avatar(p.nome,'md')+'<div class="ps-m"><b>'+esc(p.nome)+(p.lider?'<span class="ps-ld" title="Liderança">'+IC.starOn+'</span>':'')+'</b><i>'+esc([p.cargo,p.setor].filter(Boolean).join(' · ')||'Cargo não informado')+'</i>'+
    '<div class="ps-t">'+(p.perfil?'<span class="tag blue">'+esc(p.perfil)+'</span>':'')+(p.arquivo?'<span class="ps-c">'+IC.arquivos+'Perfil</span>':'')+(docs.length?'<span class="ps-c">'+IC.page+docs.length+(docs.length===1?' documento':' documentos')+'</span>':'')+(p.notas?'<span class="ps-c">'+IC.texto+'Anotações</span>':'')+'</div></div></a>';}).join('')+'</div>';}
function psRender(){const el=$('#cli_async');const c=cCli(PS.cid);if(!el||!c)return;const pe=cPodeEditar(c);
  if(!PS.l.length){el.innerHTML='<section class="sec">'+vazioUI(IC.pessoas,'As pessoas do cliente ficam aqui','Cadastre líderes e colaboradores acompanhados, com cargo, perfil comportamental e anotações. Só a equipe da Lidera vê.',pe?'<button class="btn btn-primary" data-x="ps-nova">'+IC.plus+'Adicionar pessoa</button>':'')+'</section>';return;}
  const setores=Array.from(new Set(PS.l.map(p=>p.setor).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'pt'));const lid=PS.l.filter(p=>p.lider).length,pf=PS.l.filter(p=>p.arquivo).length;
  el.innerHTML='<div class="res-top"><div class="grow"><h2>Pessoas</h2><p>'+PS.l.length+(PS.l.length===1?' pessoa':' pessoas')+(lid?' · '+lid+(lid===1?' líder':' líderes'):'')+(pf?' · '+pf+' com relatório de perfil':'')+' · só a equipe da Lidera vê</p></div>'+(pe?'<button class="btn btn-primary" data-x="ps-nova">'+IC.plus+'Pessoa</button>':'')+'</div>'+
    '<div class="filtros"><div class="busca-l">'+IC.search+'<input id="ps_q" placeholder="Buscar por nome, cargo ou perfil…" value="'+esc(PS.q)+'"></div>'+(setores.length?'<div class="pills"><button class="pill'+(!PS.setor?' on':'')+'" data-x="ps-setor" data-id="">Todos<i>'+PS.l.length+'</i></button>'+setores.map(s=>'<button class="pill'+(PS.setor===s?' on':'')+'" data-x="ps-setor" data-id="'+esc(s)+'">'+esc(s)+'<i>'+PS.l.filter(p=>p.setor===s).length+'</i></button>').join('')+'</div>':'')+'</div><div id="ps_l">'+psLista(psFiltra())+'</div>';
  const i=$('#ps_q');if(i)i.oninput=debounce(()=>{PS.q=i.value;const x=$('#ps_l');if(x)x.innerHTML=psLista(psFiltra());},140);}
AX['ps-setor']=id=>{PS.setor=id||'';psRender();};
AX['ps-nova']=()=>psModal(null);
AX['ps-abrir']=id=>psModal(id);
function psModal(id){const c=cCli(PS.cid);if(!c)return;const pe=cPodeEditar(c);const p=id?PS.l.find(x=>x.id===id):{nome:'',cargo:'',setor:'',area:'',perfil:'',lider:false,notas:''};if(!p)return;const d=pe?'':' disabled';
  const docs=PS.docs[p.pagina_id]||[];const f=(k,l,ph)=>'<div class="field"><label>'+l+'</label><input class="input" id="ps_'+k+'" value="'+esc(p[k]||'')+'" placeholder="'+(ph||'')+'"'+d+'></div>';
  const links=(p.arquivo?'<a class="ps-lk" href="'+arqUrl(p.arquivo.drive_id,'view')+'" target="_blank">'+IC.arquivos+'<span>Relatório de perfil comportamental</span>'+IC.open+'</a>':'')+
    (p.pagina_id?'<a class="ps-lk" data-pg="'+p.pagina_id+'">'+IC.page+'<span>Ficha completa, com anotações e arquivos</span>'+IC.chev+'</a>':'')+docs.map(x=>'<a class="ps-lk" data-pg="'+x.id+'">'+IC.page+'<span>'+esc(x.titulo||'Documento')+'</span>'+IC.chev+'</a>').join('');
  const bg=modal('<div class="modal-h">'+(id?esc(p.nome):'Nova pessoa')+'</div><div class="modal-b">'+f('nome','Nome','Nome completo')+'<div class="f2">'+f('cargo','Cargo','')+f('setor','Setor','')+'</div><div class="f2">'+f('area','Área de atuação','')+f('perfil','Perfil comportamental','Ex.: Executor e Comunicador')+'</div>'+
    '<label class="chk" style="margin-bottom:8px"><input type="checkbox" id="ps_lider"'+(p.lider?' checked':'')+d+'> É liderança</label>'+
    '<div class="field"><label>Anotações da consultoria</label><textarea class="input" rows="4" id="ps_notas" placeholder="Pontos fortes, cuidados, combinados de desenvolvimento."'+d+'>'+esc(p.notas||'')+'</textarea></div>'+
    (links?'<div class="field"><label>Documentos desta pessoa</label><div class="ps-lks">'+links+'</div></div>':'')+
    '</div><div class="modal-f">'+(id&&pe?'<button class="btn btn-ghost" id="ps_del" style="color:var(--red);margin-right:auto">Excluir</button>':'')+'<button class="btn btn-ghost" onclick="fecharModal()">'+(pe?'Cancelar':'Fechar')+'</button>'+(pe?'<button class="btn btn-primary" id="ps_ok">Salvar</button>':'')+'</div>');
  bg.addEventListener('click',e=>{const a=e.target.closest('[data-pg]');if(a){fecharModal(bg);abrirPagina(a.dataset.pg);}});
  if(!pe)return;
  const del=$('#ps_del',bg);if(del)del.onclick=async()=>{if(!await confirmar('Excluir esta pessoa?','O cadastro de '+p.nome+' sai da lista. Os arquivos e a ficha dela continuam guardados.'))return;const {error}=await sb.from('hub_cliente_pessoas').delete().eq('id',p.id);if(error)return toast(error.message,{erro:true});fecharModal(bg);cliPessoas(c,pe);};
  $('#ps_ok',bg).onclick=async()=>{const v=k=>$('#ps_'+k,bg).value.trim();if(!v('nome'))return toast('Informe o nome.',{erro:true});
    const row={nome:v('nome'),cargo:v('cargo'),setor:v('setor'),area:v('area'),perfil:v('perfil'),lider:$('#ps_lider',bg).checked,notas:$('#ps_notas',bg).value.trim(),atualizado_em:new Date().toISOString()};
    const b=$('#ps_ok',bg);b.disabled=true;const r=id?await sb.from('hub_cliente_pessoas').update(row).eq('id',id):await sb.from('hub_cliente_pessoas').insert(Object.assign({cliente_id:c.id,criado_por:S.me.id},row));
    if(r.error){b.disabled=false;return toast('Não deu para salvar: '+r.error.message,{erro:true});}fecharModal(bg);toast(id?'Cadastro atualizado':'Pessoa adicionada');cliPessoas(c,pe);};
  if(!id){const n=$('#ps_nome',bg);if(n)n.focus();}}

// ---------- páginas e documentos do cliente, dentro da aba Arquivos ----------
AX['arq-pags']=()=>{A.pasta='#pags';arqRender();};
async function pagsRender(c,el){el.innerHTML='<div class="arqs-g"><aside class="pastas"><a class="pa" data-x="arq-pasta" data-id="*"><span class="pa-i">'+IC.arquivos+'</span><span class="pa-n">Todos os arquivos</span></a><a class="pa on"><span class="pa-i">'+IC.page+'</span><span class="pa-n">Páginas e documentos</span></a></aside><div class="arq-main"><div class="arq-h"><div class="grow"><b>Páginas e documentos</b><span class="soft small pg-sub"> · atas, escopos, pesquisas e materiais escritos deste cliente</span></div><button class="btn btn-soft" onclick="abrirPagina(\''+c.pagina_id+'\')">'+IC.open+'Abrir a página do cliente</button></div><div id="pags_l"><div class="carregando"><span class="spin"></span></div></div></div></div>';
  const [pg,ps]=await Promise.all([sb.from('hub_paginas').select('id,parent_id,base_id,tipo,titulo,icone,atualizado_em').eq('cliente_id',c.id).eq('arquivada',false),sb.from('hub_cliente_pessoas').select('pagina_id').eq('cliente_id',c.id)]);
  const box=$('#pags_l');if(!box||A.cid!==c.id||A.pasta!=='#pags')return;const L=pg.data||[];const fora=new Set((ps.data||[]).map(x=>x.pagina_id).filter(Boolean));const basesP=new Set(L.filter(p=>fora.has(p.id)&&p.base_id).map(p=>p.base_id));L.forEach(p=>{if(p.base_id&&basesP.has(p.base_id))fora.add(p.id);});
  const filhos={};L.forEach(p=>{const k=p.parent_id||p.base_id;(filhos[k]=filhos[k]||[]).push(p);});const out=[];let nPess=0;
  const anda=(id,n)=>{(filhos[id]||[]).slice().sort((a,b)=>(a.titulo||'').localeCompare(b.titulo||'','pt',{numeric:true})).forEach(p=>{if(fora.has(p.id)){nPess++;return;}
    if(p.tipo==='base'){const gen=!p.titulo||/^base de dados$/i.test(p.titulo.trim());if(!gen&&(filhos[p.id]||[]).some(x=>!fora.has(x.id)))out.push({p,n,grupo:true});anda(p.id,gen?n:n+1);return;}
    out.push({p,n});anda(p.id,n+1);});};
  anda(c.pagina_id,0);
  box.innerHTML=(out.length?'<div class="pgs">'+out.map(x=>x.grupo?'<div class="pg-g" style="padding-left:'+(12+x.n*20)+'px">'+esc(x.p.titulo)+'</div>':'<a class="pg" style="padding-left:'+(12+x.n*20)+'px" onclick="abrirPagina(\''+x.p.id+'\')"><span class="pg-i">'+(x.p.icone&&x.p.icone.length<=4?esc(x.p.icone):IC.page)+'</span><span class="pg-t">'+esc(x.p.titulo||'Sem título')+'</span><span class="pg-d">'+(x.p.atualizado_em?fmtDia(String(x.p.atualizado_em).slice(0,10)):'')+'</span></a>').join('')+'</div>':'<div class="arq-vz">'+IC.page+'<b>Nenhuma página escrita ainda</b><span>As atas e documentos deste cliente aparecem aqui.</span></div>')+
    (nPess?'<div class="small soft" style="margin-top:12px">As fichas individuais dos colaboradores estão na aba <a class="lk" data-x="ir" data-r="c" data-id="'+c.id+'" data-e="pessoas">Pessoas</a>.</div>':'');}
