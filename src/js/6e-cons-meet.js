/* ===================== consultoria: reunião pelo Google Meet ===================== */
// Uma reunião com Meet tem UM evento, na agenda de Consultorias da conta da Lidera, com a equipe e o cliente convidados.
// Quem cria, muda e cancela o evento é a função hub-drive (/agenda/sync). A tela só diz se a visita usa o Meet e quem é convidado.
const mtLink=u=>/^https:\/\/meet\.google\.com\/[a-z0-9-]+$/i.test(String(u||''))?String(u):'';
const mtEmails=t=>[...new Set(String(t||'').toLowerCase().split(/[\s,;]+/).filter(x=>/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))];
const mtContatos=c=>((c&&c.contatos)||[]).filter(p=>mtEmails(p.email).length===1).map(p=>({nome:p.nome||p.email,cargo:p.cargo||'',email:mtEmails(p.email)[0]}));
const mtBotao=(u,cls)=>{const l=mtLink(u);return l?'<a class="btn btn-primary '+(cls||'')+'" href="'+esc(l)+'" target="_blank" rel="noopener">'+IC.video+'Entrar na reunião</a>':'';};

// ---------- escolha dos convidados (janela de agendar e janela da visita) ----------
function mtCampos(c,sel){sel=sel||[];const ct=mtContatos(c);const fora=sel.filter(e=>!ct.some(p=>p.email===e));
  return '<div class="field"><label>Quem do cliente recebe o convite</label>'+(ct.length?'<div class="chks">'+ct.map(p=>'<label class="chk" title="'+esc(p.email)+'"><input type="checkbox" class="mt_c" value="'+esc(p.email)+'"'+(sel.includes(p.email)?' checked':'')+'> '+esc(p.nome)+(p.cargo?' <span class="soft small">'+esc(p.cargo)+'</span>':'')+'</label>').join('')+'</div>':'<div class="small soft">Nenhum contato deste cliente tem e-mail no cadastro.</div>')+'</div>'+
    '<div class="field"><label>Outros e-mails (opcional)</label><input class="input mt_o" value="'+esc(fora.join(', '))+'" placeholder="separados por vírgula"></div>'+
    '<div class="small soft">O Google envia o convite por e-mail à equipe escalada e a quem você marcar. O convite avisa que a reunião será gravada e transcrita.</div>';}
// devolve null quando há um e-mail escrito errado
function mtLer(el){const txt=($('.mt_o',el)||{}).value||'';const outros=mtEmails(txt);if(txt.split(/[\s,;]+/).filter(Boolean).some(x=>!mtEmails(x).length))return null;
  return [...new Set($$('.mt_c:checked',el).map(x=>x.value).concat(outros))];}

// ---------- na tela da visita ----------
// a transcrição do Meet entra em hub_visita_audios; esta linha só conta em que pé está a busca
const mtIni=v=>Date.parse(v.data+'T'+(/^\d{2}:\d{2}/.test(v.hora||'')?String(v.hora).slice(0,5):'00:00')+':00-03:00');
const mtTemTr=v=>(V.v&&V.v.id===v.id?V.audios||[]:[]).some(a=>a.origem==='meet');
function mtTrLinha(v,pe){if(!pe||!mtLink(v.meet_link)||mtTemTr(v)||Date.now()<mtIni(v))return '';const t=V.mtTr&&V.mtTr.vid===v.id?V.mtTr:{};
  const passou=Date.now()>mtIni(v)+((v.duracao_min||60)+60)*60000;const b='<button class="btn btn-sm btn-soft" data-x="mt-tr">Buscar agora</button>';
  const [cl,tx,bt]=t.busca?['','Buscando a transcrição no Google…','']:t.situacao==='semperm'?['at','A transcrição automática ainda não foi liberada.'+(ehAdmin()?' Conecte o Google Meet de novo em Configurações.':' Um administrador precisa conectar o Google Meet de novo.'),'']:
    t.situacao==='erro'?['at',esc(t.msg||'Não deu para buscar a transcrição.'),b]:t.situacao==='andamento'?['','A reunião ainda está aberta ou o Google está preparando a transcrição.',b]:
    passou?['at','A transcrição não chegou. Busque de novo ou envie um áudio da reunião.',b]:['','A transcrição entra aqui sozinha alguns minutos depois do fim da reunião.',b];
  return '<div class="mt-tr'+(cl?' '+cl:'')+'"><span>'+tx+'</span>'+bt+'</div>';}
async function mtBuscar(manual){const v=V.v;if(!v||(V.mtTr&&V.mtTr.vid===v.id&&V.mtTr.busca))return;const pinta=()=>{const el=$('#mt_bloco');if(el&&V.v===v)el.innerHTML=mtBloco(v,V.c,cPodeEditar(V.c));};
  V.mtTr={vid:v.id,busca:true};pinta();let r;try{r=await fn('/meet/transcricao',{visita_id:v.id});}catch(e){r={situacao:'erro',msg:e.message};}
  if(V.v!==v)return;
  if(r.novas||r.situacao==='nada'){const a=await sb.from('hub_visita_audios').select('*').eq('visita_id',v.id).order('criado_em').order('parte');if(V.v!==v)return;if(a.data)V.audios=a.data;} // "nada" também: o agendador pode ter trazido antes
  V.mtTr=Object.assign({vid:v.id},r);pinta();grPinta();
  if(r.novas)toast('A transcrição da reunião chegou.');else if(manual&&!mtTemTr(v))toast(r.situacao==='erro'?r.msg:r.situacao==='semperm'?'A transcrição automática ainda não foi liberada.':r.situacao==='andamento'?'O Google ainda está preparando a transcrição.':'Nenhuma transcrição nova por enquanto.',{erro:r.situacao==='erro'});}
// ao abrir a visita: só depois da hora marcada, e só enquanto não houver transcrição
function mtAbriu(){const v=V.v;if(v&&v.meet&&v.status!=='cancelada'&&mtLink(v.meet_link)&&cPodeEditar(V.c)&&!mtTemTr(v)&&Date.now()>mtIni(v)&&Date.now()<mtIni(v)+30*864e5)mtBuscar();}
AX['mt-tr']=()=>mtBuscar(true);
function mtBloco(v,c,pe){const l=mtLink(v.meet_link);
  if(!v.meet){if(!pe||!AG.meet||v.status!=='agendada'||v.tipo!=='online'||v.data<hoje())return '';
    return '<div class="mt-box"><span class="mt-i">'+IC.video+'</span><div class="mt-t"><b>Reunião pelo Google Meet</b><span>Cria a sala, envia o convite e já deixa a gravação e a transcrição ligadas.</span></div><button class="btn btn-soft" data-x="mt-abrir">Usar o Google Meet</button></div>';}
  if(v.status==='cancelada')return '';
  const conv=v.meet_convidados||[];const ag=v.status==='agendada';
  return '<div class="mt-box'+(v.meet_aviso?' at':'')+'"><span class="mt-i">'+IC.video+'</span><div class="mt-t"><b>Reunião pelo Google Meet</b><span>'+(v.meet_aviso?esc(v.meet_aviso):l?(conv.length?conv.length+(conv.length===1?' convidado do cliente':' convidados do cliente'):'Ninguém do cliente foi convidado ainda')+(ag?' · mudar data, hora ou convidados avisa todos por e-mail':''):'Criando a sala…')+'</span></div>'+
    '<div class="mt-b">'+mtBotao(l)+(l?'<button class="btn btn-ghost" data-x="mt-copiar" title="Copiar o link da reunião" aria-label="Copiar o link da reunião">'+IC.link+'</button>':'')+(pe&&ag?(v.meet_aviso||!l?'<button class="btn btn-soft" data-x="mt-tentar">Tentar de novo</button>':'')+'<button class="btn btn-ghost" data-x="mt-menu" aria-label="Mais opções da reunião">'+IC.dots+'</button>':'')+'</div></div>'+mtTrLinha(v,pe);}
AX['mt-copiar']=()=>copiar(mtLink(V.v&&V.v.meet_link),'Link da reunião copiado');
AX['mt-tentar']=(id,el)=>{if(el)el.disabled=true;agSync(V.v.id,true,true);};
AX['mt-menu']=(id,el)=>menu(el,[{t:'Mudar os convidados',ico:IC.pessoas,f:()=>AX['mt-abrir']()},{t:'Buscar a transcrição agora',ico:IC.mic,f:()=>mtBuscar(true)},'-',{t:'Não usar o Google Meet',ico:IC.x,danger:true,f:async()=>{const v=V.v;if(!await confirmar('Tirar o Google Meet desta reunião?','O evento é cancelado e os convidados recebem o aviso de cancelamento por e-mail. A visita continua marcada no Hub.',{ok:'Tirar o Google Meet',danger:true}))return;if(await visSalvar({meet:false},v)&&V.v===v)visRender(true);}}],{alinhar:'dir'});
AX['mt-abrir']=()=>{const v=V.v,c=V.c;if(!v)return;if(!v.hora)return toast('Informe a hora da reunião antes de usar o Google Meet.',{erro:true});
  const bg=modal('<div class="modal-h">'+(v.meet?'Convidados da reunião':'Reunião pelo Google Meet')+'</div><div class="modal-b">'+mtCampos(c,v.meet_convidados)+'</div><div class="modal-f"><button class="btn btn-ghost" onclick="fecharModal()">Cancelar</button><button class="btn btn-primary" id="mt_ok">'+(v.meet?'Salvar e avisar':'Criar e convidar')+'</button></div>',{semFoco:true});
  $('#mt_ok',bg).onclick=async()=>{const conv=mtLer(bg);if(!conv)return toast('Confira os e-mails: há um endereço incompleto.',{erro:true});const b=$('#mt_ok',bg);b.disabled=true;if(await visSalvar({meet:true,meet_convidados:conv},v)){fecharModal(bg);if(V.v===v)visRender(true);}else b.disabled=false;};};

// a sincronização voltou: leva o link e o aviso para a tela
function mtVolta(vid,m){if(!m)return;const novo={meet_link:m.link||null,meet_aviso:m.aviso||null};let mudou=false;[C.visitas.find(x=>x.id===vid),V.v&&V.v.id===vid?V.v:null].forEach(x=>{if(!x)return;if(x.meet_link!==novo.meet_link||x.meet_aviso!==novo.meet_aviso)mudou=true;Object.assign(x,novo);});
  const el=$('#mt_bloco');if(el&&V.v&&V.v.id===vid)el.innerHTML=mtBloco(V.v,V.c,cPodeEditar(V.c));
  else if(mudou&&S.rota&&S.rota.tipo==='c')cRedesenhar();
  if(m.avisou)toast(m.acao==='criada'?'Reunião criada no Google Meet. Convites enviados.':m.acao==='cancelada'?'Reunião cancelada no Google. Os convidados foram avisados.':'Reunião atualizada. Os convidados foram avisados.');}

// ---------- configurações (só administrador conecta) ----------
async function cfgMeet(b){let st={conectado:false};try{st=await fn('/meet/status');}catch(e){st.erro=e.message;}let ags=[];if(st.conectado&&ehAdmin()){try{ags=(await fn('/meet/agendas')).agendas||[];}catch(e){st.erro=e.message;}}
  b.innerHTML='<div class="card"><h3>Google Meet das consultorias</h3><p>As reuniões on-line marcadas no Hub viram um evento na agenda escolhida aqui, com sala do Meet, convite por e-mail, gravação e transcrição. A conta conectada é a organizadora, e as gravações ficam no Drive dela.</p>'+
    '<div style="margin-top:14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">'+(st.conectado?'<span class="chip" style="background:var(--green-bg);color:var(--green)">● Conectado</span><span class="small muted">'+esc(st.email||'')+'</span>':'<span class="chip" style="background:var(--red-bg);color:var(--red)">● Não conectado</span>')+(st.erro?'<span class="small muted">'+esc(st.erro)+'</span>':'')+'</div>'+
    (st.conectado&&st.transcricao===false?'<div class="nota-box" style="margin-top:12px">Falta liberar a <b>transcrição automática</b>. '+(ehAdmin()?'Clique em “Conectar de novo” e deixe marcadas todas as permissões.':'Um administrador precisa conectar de novo.')+' Marcar reuniões continua funcionando.</div>':'')+
    (st.conectado&&ehAdmin()?'<div class="field" style="margin-top:14px"><label>Agenda das reuniões</label><select class="input" id="mt_ag"><option value="">Escolha a agenda…</option>'+ags.map(a=>'<option value="'+esc(a.id)+'"'+(a.id===st.agenda_id?' selected':'')+'>'+esc(a.nome)+'</option>').join('')+'</select><div class="small soft" style="margin-top:4px">Vale para as próximas reuniões. As já marcadas continuam na agenda em que foram criadas.</div></div>':'')+
    (ehAdmin()?'<div style="margin-top:14px"><button class="btn btn-primary" id="mt_con">'+(st.conectado?'Conectar de novo':'Conectar o Google Meet')+'</button><div class="small soft" style="margin-top:6px">Use a mesma conta do Google Drive do Hub.</div></div>':'<p style="margin-top:10px">Só administradores conectam o Google Meet.</p>')+'</div>';
  const s=$('#mt_ag',b);if(s)s.onchange=async()=>{if(!s.value)return;try{await fn('/meet/agenda',{id:s.value});AG.meet=true;toast('Agenda das reuniões definida.');}catch(e){toast(e.message,{erro:true,ms:7000});}};
  const k=$('#mt_con',b);if(k)k.onclick=async()=>{k.disabled=true;try{location.href=(await fn('/meet/url')).url;}catch(e){k.disabled=false;toast(e.message,{erro:true,ms:7000});}};}
