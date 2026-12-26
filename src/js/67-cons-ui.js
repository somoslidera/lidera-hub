/* ===================== consultoria: camada de sistema (visual e navegação) ===================== */
const ROTAS_CONS=['painel','clientes','c','v','tarefas','agenda'];
function uiRota(t){document.body.classList.toggle('rota-cons',ROTAS_CONS.includes(t));if(C.ok)sbClientes();}
const semMov=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- gráficos em SVG, sem biblioteca ----
function anel(pct,tam,txt){const r=16,c=2*Math.PI*r,p=Math.max(0,Math.min(100,pct||0));
  return '<span class="anel" style="--t:'+(tam||44)+'px"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="'+r+'" class="a0"/><circle cx="20" cy="20" r="'+r+'" class="a1" stroke-dasharray="'+c.toFixed(1)+'" stroke-dashoffset="'+(c*(1-p/100)).toFixed(1)+'"/></svg><b>'+(txt==null?Math.round(p)+'%':txt)+'</b></span>';}
function rosca(partes,centro,rot){const r=42,c=2*Math.PI*r;const tot=partes.reduce((n,p)=>n+p.v,0);let ac=0;const vivos=partes.filter(p=>p.v);
  const segs=vivos.map(p=>{const len=c*p.v/tot;const vis=vivos.length>1?Math.max(len-3,1):len;const s='<circle cx="60" cy="60" r="'+r+'" fill="none" stroke="'+p.cor+'" stroke-width="13" stroke-dasharray="'+vis.toFixed(1)+' '+(c-vis).toFixed(1)+'" stroke-dashoffset="'+(-ac).toFixed(1)+'"/>';ac+=len;return s;}).join('');
  return '<div class="rosca"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="'+r+'" fill="none" class="r0" stroke-width="13"/><g transform="rotate(-90 60 60)">'+segs+'</g></svg><div class="rosca-c"><b>'+centro+'</b><span>'+rot+'</span></div></div>';}
function barras(itens){const mx=Math.max(1,...itens.map(i=>i.v));
  return '<div class="barras">'+itens.map(i=>'<div class="barra'+(i.atual?' atual':'')+'"><div class="barra-t"><em>'+i.v+'</em><i style="--hn:'+(i.v?Math.max(i.v/mx,.08):.02).toFixed(3)+'"></i></div><span>'+esc(i.t)+'</span></div>').join('')+'</div>';}
function contar(){if(semMov())return;$$('#content [data-cu]').forEach(el=>{const n=+el.dataset.cu;if(!n)return;const t0=performance.now();const d=420+Math.min(n,30)*14;
  const f=t=>{const k=Math.min(1,(t-t0)/d);el.textContent=Math.round(n*(1-Math.pow(1-k,3)));if(k<1&&el.isConnected)requestAnimationFrame(f);};el.textContent='0';requestAnimationFrame(f);});}
const SD_COR=['#3FA66B','#E0A021','#E5484D'];
function saudePill(s){return s.novo?'<span class="hp nv"><i></i>A começar</span>':s.nivel<0?'':'<span class="hp '+SD_CLS[s.nivel]+'"><i></i>'+SD_TXT[s.nivel]+'</span>';}
function planoPct(c){const pl=c.plano||[];const tot=pl.reduce((n,f)=>n+(f.entregas||[]).length,0),fe=pl.reduce((n,f)=>n+(f.entregas||[]).filter(e=>e.status==='feito').length,0);return {tot,fe,pct:tot?Math.round(fe/tot*100):0};}
function vazioUI(ico,t,sub,cta){return '<div class="vzu"><span class="vzu-i">'+ico+'</span><b>'+t+'</b>'+(sub?'<p>'+sub+'</p>':'')+(cta||'')+'</div>';}

// ---- barra lateral: atalho para os clientes ----
function sbClientes(){const el=$('#nav_cli');if(!el||!S.me||S.portal)return;
  const cls=C.clientes.filter(c=>!c.arquivado&&(c.status==='ativo'||c.status==='onboarding'));const meus=cls.filter(c=>cMeu(c.id));const base=meus.length?meus:cls;const lista=base.slice(0,8);
  if(!lista.length){el.innerHTML='';return;}const at=S.rota&&S.rota.tipo==='c'?S.rota.id:null;
  el.innerHTML='<div class="nav-lbl"><span>'+(meus.length?'Meus clientes':'Clientes ativos')+'</span></div>'+lista.map(c=>{const s=cSaude(c);return '<a class="sb-item sb-cli'+(at===c.id?' active':'')+'" onclick="go(\'c\',\''+c.id+'\')">'+cliIcone(c,'sm')+'<span class="sb-cli-n">'+esc(c.nome)+'</span>'+(s.nivel>0?'<i class="sb-dot n'+s.nivel+'" title="'+esc(s.motivo||'')+'"></i>':'')+'</a>';}).join('')+
    (base.length>8?'<a class="sb-item sb-mais" onclick="go(\'clientes\')">ver todos ('+base.length+')</a>':'');}

// ---- barra do topo nas telas da consultoria ----
function topCons(){const el=$('#top_actions');if(!el||S.portal||!S.me)return;const n=S.me.nome||S.me.email||'';
  el.innerHTML='<button class="top-busca" onclick="buscaAbrir()">'+IC.search+'<span>Buscar cliente ou página</span><kbd>'+(/Mac|iPhone|iPad/.test(navigator.platform)?'⌘K':'Ctrl K')+'</kbd></button>'+
    '<button class="btn top-novo" data-x="novo-menu">'+IC.plus+'<span>Novo</span></button><button class="top-eu" onclick="wsMenu(this)" title="'+esc(n)+'">'+avatar(n,'md')+'</button>';}
AX['novo-menu']=(id,el)=>{const it=[{t:'Visita',ico:IC.visita,f:()=>visitaNova(cliRota()||undefined)}];if(podeGerir())it.push({t:'Cliente',ico:IC.clientes,f:()=>clienteNovo()});menu(el,it,{alinhar:'dir'});};

// ---- primeiros passos de um cliente ----
function cliPassos(c,pe){if(!pe||c.status==='prospecto'||CF['passosOff_'+c.id])return '';const x=(C.extra||(C.extra={}))[c.id];if(!x)return '<div id="cli_passos"></div>';
  const P=[['Equipe da Lidera','Quem é o responsável e quem acompanha.',cEquipe(c.id).length>0,'cadastro'],
    ['Contatos no cliente','As pessoas com quem a consultoria fala.',(c.contatos||[]).some(p=>p.nome),'cadastro'],
    ['Objetivo do trabalho','O que o cliente quer conquistar.',!!(c.objetivo||'').trim(),'cadastro'],
    ['Vigência do contrato','Início e fim previsto, para o Hub avisar da renovação.',!!(c.inicio&&c.fim),'cadastro'],
    ['Plano de trabalho','Fases e entregas do projeto.',(c.plano||[]).length>0,'plano'],
    ['Primeira visita','Agende ou registre o primeiro encontro.',visDe(c.id).length>0,'visitas'],
    ['Contrato e materiais','Guarde tudo na pasta do cliente.',x.arq>0||!!c.pagina_id,'arquivos'],
    ['Acesso do cliente','O link para ele acompanhar as ações.',x.ac>0,'portal']];
  const pend=P.filter(p=>!p[2]),feitos=P.filter(p=>p[2]);if(!pend.length)return '<div id="cli_passos"></div>';
  return '<section class="passos" id="cli_passos"><div class="passos-h">'+anel(feitos.length/P.length*100,48,feitos.length+'/'+P.length)+'<div class="grow"><h2>'+(pend.length===1?'Falta 1 passo para completar o cadastro':'Faltam '+pend.length+' passos para completar o cadastro')+'</h2><p>Com tudo preenchido, o acompanhamento e o portal do cliente funcionam por inteiro.</p></div><button class="ic-btn" data-x="passos-off" data-id="'+c.id+'" title="Ocultar">'+IC.x+'</button></div>'+
    '<div class="passos-g">'+pend.map(p=>'<a class="passo" data-x="ir" data-r="c" data-id="'+c.id+'" data-e="'+p[3]+'"><span class="passo-c"></span><span class="passo-t"><b>'+p[0]+'</b><i>'+p[1]+'</i></span></a>').join('')+'</div>'+
    (feitos.length?'<div class="passos-ok">'+feitos.map(p=>'<span>'+IC.check+p[0]+'</span>').join('')+'</div>':'')+'</section>';}
async function cliPassosExtra(c,pe){if(!pe||c.status==='prospecto'||CF['passosOff_'+c.id])return;C.extra=C.extra||{};
  const [a,b]=await Promise.all([sb.from('hub_arquivos').select('id',{count:'exact',head:true}).eq('cliente_id',c.id),sb.from('hub_cliente_acessos').select('id',{count:'exact',head:true}).eq('cliente_id',c.id)]);
  C.extra[c.id]={arq:a.count||0,ac:b.count||0};const el=$('#cli_passos');if(el&&cliRota()===c.id)el.outerHTML=cliPassos(c,pe);}
AX['passos-off']=id=>{cfSet('passosOff_'+id,1);const el=$('#cli_passos');if(el)el.remove();};

// ---- logo do cliente ----
function cliLogoEnviar(){const i=document.createElement('input');i.type='file';i.accept='image/*';i.onchange=()=>{const f=i.files[0];if(!f)return;const img=new Image();const u=URL.createObjectURL(f);
  img.onload=async()=>{const T=192;const cv=document.createElement('canvas');cv.width=cv.height=T;const g=cv.getContext('2d');const k=Math.min(T/img.width,T/img.height);const w=img.width*k,h=img.height*k;g.drawImage(img,(T-w)/2,(T-h)/2,w,h);URL.revokeObjectURL(u);
    let d=cv.toDataURL('image/webp',.9);if(d.indexOf('data:image/webp')!==0)d=cv.toDataURL('image/png');if(d.length>300000)return toast('Imagem muito pesada. Tente uma logo mais simples.',{erro:true});
    if(await cliSalvar(cliRota(),{icone:d})){viewCliente(true);sbClientes();toast('Logo atualizada');}};
  img.onerror=()=>toast('Não consegui ler essa imagem.',{erro:true});img.src=u;};i.click();}
AX['cli-ico']=(id,el)=>{const c=cCli(cliRota());if(!c)return;const it=[{t:'Enviar a logo do cliente',ico:IC.clipe,f:cliLogoEnviar},{t:'Usar um emoji',ico:IC.page,f:()=>emojiPicker(el,async v=>{await cliSalvar(c.id,{icone:v});viewCliente(true);sbClientes();})}];
  if(c.icone)it.push({t:'Voltar para a inicial do nome',ico:IC.x,f:async()=>{await cliSalvar(c.id,{icone:null});viewCliente(true);sbClientes();}});menu(el,it);};

// ---- dados da empresa (ficam em hub_clientes.dados; o portal do cliente não recebe) ----
function cadEmpresa(c,d){const dd=c.dados||{};const f=(k,l,ph,cls)=>'<div class="field'+(cls||'')+'"><label>'+l+'</label><input class="input" data-cd="'+k+'" placeholder="'+ph+'" value="'+esc(dd[k]==null?'':dd[k])+'"'+d+'></div>';
  return f('razao','Razão social','')+'<div class="f2">'+f('cnpj','CNPJ','00.000.000/0000-00')+f('colaboradores','Nº de colaboradores','')+'</div>'+f('endereco','Endereço','')+'<div class="f2">'+f('site','Site','')+f('instagram','Instagram','@')+'</div>';}
document.addEventListener('change',async e=>{const el=e.target;const cid=cliRota();if(!cid||!el.dataset||!el.dataset.cd)return;const c=cCli(cid);if(!c)return;
  const dd=Object.assign({},c.dados||{});const v=el.value.trim();if(v)dd[el.dataset.cd]=v;else delete dd[el.dataset.cd];if(await cliSalvar(cid,{dados:dd}))flashSalvo(el);});
