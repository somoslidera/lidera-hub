/* ===================== consultoria: agenda do Google de cada pessoa da equipe ===================== */
// Cada pessoa liga a própria conta. A função hub-drive cria nela a agenda "Lidera · Consultoria" e mantém ali
// as visitas marcadas em que a pessoa está escalada. O Hub não lê nem mexe nos outros compromissos.
const AG={eu:null,con:new Set(),ok:false,fila:{},nome:'Lidera · Consultoria',meet:false};
const AG_CAMPOS=['data','hora','duracao_min','tipo','titulo','foco','local','participantes','consultores','status','pauta','meet','meet_convidados'];
const AG_DUR={visita:120,online:60,conversa:60,treinamento:180,outro:60};
const AG_DURS=[[30,'30 min'],[60,'1 hora'],[90,'1h30'],[120,'2 horas'],[180,'3 horas'],[240,'4 horas'],[480,'8 horas']];
function agDurOpts(sel){sel=+sel||0;return AG_DURS.map(d=>'<option value="'+d[0]+'"'+(d[0]===sel?' selected':'')+'>'+d[1]+'</option>').join('');}
const agMsg=m=>String(m||'').replace(/^Google Agenda: /,'');
async function agCarregar(){try{const j=await fn('/agenda/status');AG.eu=j.eu||{conectado:false};AG.con=new Set(j.conectados||[]);AG.nome=j.agenda||AG.nome;AG.meet=!!j.meet;AG.ok=true;}catch(e){AG.ok=false;}
  const el=$('#ag_faixa');if(el)el.outerHTML=agFaixa();if(window.AG_VOLTA)agVolta();return AG;}
function agPrimeiro(id){const m=(S.membros||[]).find(x=>x.user_id===id);return m?String(m.nome||m.email||'').split(' ')[0]:'';}
function agNomes(ids){const n=(ids||[]).filter(id=>AG.con.has(id)).map(agPrimeiro).filter(Boolean);return n.length>1?n.slice(0,-1).join(', ')+' e '+n[n.length-1]:(n[0]||'');}
// frase curta para a tela da visita e para a janela de agendar
function agDica(ids){const n=agNomes(ids);return n?' Entra também na agenda do Google de '+esc(n)+'.':'';}
// meet: a visita usa (ou acabou de deixar de usar) o Google Meet, então sincroniza mesmo sem agenda pessoal conectada
function agSync(vid,avisar,meet){if(!vid||(!AG.con.size&&!meet))return;clearTimeout(AG.fila[vid]);AG.fila[vid]=setTimeout(async()=>{delete AG.fila[vid];
  try{const j=await fn('/agenda/sync',{visita_id:vid});mtVolta(vid,j.meet);if(j.erros&&j.erros.length)toast('Agenda do Google: '+agMsg(j.erros[0]),{erro:true,ms:8000});else if(avisar&&j.criados){const n=agNomes(j.quem);if(n)toast('Entrou na agenda do Google de '+n+'.');}}
  catch(e){toast('Agenda do Google: '+agMsg(e.message),{erro:true,ms:8000});}},avisar?60:2500);}
function agOrfaos(){if(AG.con.size||AG.meet)fn('/agenda/sync',{orfaos:true}).catch(()=>{});}
async function agTudo(){try{const j=await fn('/agenda/sync',{todas:true});if(j.erros&&j.erros.length){toast('Agenda do Google: '+agMsg(j.erros[0]),{erro:true,ms:8000});return j;}
    const p=[];if(j.criados)p.push(j.criados+(j.criados===1?' visita entrou':' visitas entraram'));if(j.atualizados)p.push(j.atualizados+(j.atualizados===1?' foi atualizada':' foram atualizadas'));if(j.removidos)p.push(j.removidos+(j.removidos===1?' saiu':' saíram'));
    toast(p.length?'Agenda do Google: '+p.join(', ')+'.':'A sua agenda do Google já está em dia.');return j;}catch(e){toast('Agenda do Google: '+agMsg(e.message),{erro:true,ms:8000});return null;}}
async function agVolta(){const c=window.AG_VOLTA;window.AG_VOLTA=null;if(!c)return;
  const M={cancelado:'A conexão com o Google Agenda foi cancelada.',semperm:'O Google não liberou a permissão de agenda. Conecte de novo e deixe marcada a caixa que fala em agendas.',api:'A API do Google Agenda não está ativada no projeto Google da Lidera.',erro:'Não deu para concluir a conexão com o Google Agenda. Tente de novo.'};
  if(c!=='ok')return toast(M[c]||M.erro,{erro:true,ms:9000});toast('Google Agenda conectada. Levando as visitas marcadas…');await agTudo();}
function agFaixa(){if(!AG.ok||!S.papel||S.papel==='leitor')return '<div id="ag_faixa"></div>';const eu=AG.eu||{};let t,s,b,cls='';
  if(!eu.conectado){t='Leve as visitas para a sua agenda do Google';s='Conecte a sua conta uma vez. Toda visita marcada em que você estiver escalado entra, muda e sai da sua agenda sozinha.';b='<button class="btn btn-primary" data-x="ag-conectar">Conectar Google Agenda</button>';}
  else if(eu.erro){cls=' erro';t='A ligação com a sua agenda do Google caiu';s=esc(agMsg(eu.erro));b='<button class="btn btn-primary" data-x="ag-conectar">Conectar de novo</button>';}
  else{cls=' on';t='Google Agenda conectada';s=esc(eu.email||'')+(eu.email?' · ':'')+'as visitas em que você está escalado ficam na agenda “'+esc(AG.nome)+'”.';b='<button class="btn btn-soft" data-x="ag-tudo">Sincronizar agora</button><button class="btn btn-ghost" data-x="ag-menu" aria-label="Mais opções">'+IC.dots+'</button>';}
  const eq=(S.membros||[]).filter(m=>m.papel!=='leitor');
  const equipe=(S.papel==='admin'||S.papel==='editor')&&eq.length>1?'<div class="ag-eq"><span class="ag-eql">Equipe</span>'+eq.map(m=>{const on=AG.con.has(m.user_id);return '<span class="ag-p'+(on?' on':'')+'" title="'+(on?'Agenda conectada':'Ainda não conectou a agenda')+'">'+(on?IC.check:'')+esc(agPrimeiro(m.user_id))+'</span>';}).join('')+'</div>':'';
  return '<div class="ag-faixa'+cls+'" id="ag_faixa"><span class="ag-i">'+IC.calendario+'</span><div class="ag-t"><b>'+t+'</b><span>'+s+'</span>'+equipe+'</div><div class="ag-b">'+b+'</div></div>';}
AX['ag-conectar']=async(id,el)=>{if(el&&el.tagName==='BUTTON')el.disabled=true;try{const j=await fn('/agenda/url');location.href=j.url;}catch(e){if(el&&el.tagName==='BUTTON')el.disabled=false;toast(e.message,{erro:true});}};
AX['ag-tudo']=async(id,el)=>{if(el)el.disabled=true;await agTudo();if(el)el.disabled=false;agCarregar();};
AX['ag-menu']=(id,el)=>menu(el,[{t:'Abrir o Google Agenda',ico:IC.open,f:()=>window.open('https://calendar.google.com/','_blank','noopener')},{t:'Trocar de conta do Google',ico:IC.calendario,f:()=>AX['ag-conectar']()},'-',
  {t:'Desconectar',ico:IC.x,danger:true,f:async()=>{if(!await confirmar('Desconectar o Google Agenda?','As visitas deixam de entrar na sua agenda. A agenda “'+AG.nome+'”, criada pelo Hub, sai da sua conta do Google. Os seus outros compromissos não são tocados.',{ok:'Desconectar',danger:true}))return;
    try{await fn('/agenda/desconectar',{apagar:true});toast('Google Agenda desconectada.');}catch(e){toast(e.message,{erro:true});}agCarregar();}}],{alinhar:'dir'});
