/* ===================== celular: barra de app e ações rápidas ===================== */
// No celular o Hub se comporta como aplicativo: cinco botões fixos embaixo, com as ações do dia a dia no botão central.
let GR_AUTO=null; // visita recém-criada pelo atalho "Gravar reunião": o gravador liga sozinho ao abrir
function tbIr(r){sbToggle(false);go(r);}
function tbPinta(){const t=S.rota?({c:'clientes',v:'clientes'}[S.rota.tipo]||S.rota.tipo):'';$$('#tabbar .tb').forEach(b=>b.classList.toggle('on',b.dataset.tb===t));}
function tbBadge(n){const el=$('#tb_n_tk');if(el){el.textContent=n>9?'9+':(n||'');el.style.display=n?'':'none';}}
function tbAcoes(){if(!S.me)return;const cid=cliRota()||(S.rota&&S.rota.tipo==='v'&&V.v?V.v.cliente_id:undefined)||undefined;const am=new Date(Date.now()+864e5);const amanha=am.getFullYear()+'-'+String(am.getMonth()+1).padStart(2,'0')+'-'+String(am.getDate()).padStart(2,'0');
  const it=[{t:'Gravar reunião',d:'Liga o gravador agora; o relatório sai da gravação',ico:IC.mic,f:()=>visitaNova(cid,{gravar:true})},
    {t:'Registrar visita',d:'Escrever o resumo e gerar o relatório',ico:IC.visita,f:()=>visitaNova(cid)},
    {t:'Agendar visita',d:'Marca na agenda da equipe',ico:IC.calendario,f:()=>visitaNova(cid,{agendar:true,data:amanha})},
    {t:'Nova ação',d:'Uma tarefa para a Lidera ou para o cliente',ico:IC.tarefa,f:()=>acaoNova(cid)}];
  if(podeGerir())it.push({t:'Novo cliente',d:'Cadastrar um cliente ou prospecto',ico:IC.clientes,f:()=>clienteNovo()});
  it.push({t:'Buscar',d:'Cliente, página ou arquivo',ico:IC.search,f:()=>buscaAbrir()});
  const bg=modal('<div class="modal-h">O que você quer fazer?</div><div class="modal-b qa">'+it.map((x,i)=>'<button class="qa-i" data-i="'+i+'"><span class="qa-ic">'+x.ico+'</span><span class="qa-t"><b>'+x.t+'</b><em>'+x.d+'</em></span><span class="qa-ch">'+IC.chev+'</span></button>').join('')+'</div>',{semFoco:true});
  $$('.qa-i',bg).forEach(b=>b.onclick=()=>{fecharModal(bg);it[+b.dataset.i].f();});}
// ação avulsa, sem precisar entrar no cliente
function acaoNova(cid){const cls=C.clientes.filter(c=>!c.arquivado&&cPodeEditar(c)).sort((a,b)=>a.nome.localeCompare(b.nome,'pt'));
  if(!cls.length)return toast(C.clientes.some(c=>!c.arquivado)?'Você só tem permissão de leitura.':'Cadastre um cliente primeiro.',{erro:true});
  const bg=modal('<div class="modal-h">Nova ação</div><div class="modal-b">'+
    '<div class="field"><label>Cliente</label><select class="input" id="an_cli">'+(cls.some(c=>c.id===cid)||cls.length===1?'':'<option value="">Escolha o cliente…</option>')+cls.map(c=>'<option value="'+c.id+'"'+(c.id===cid?' selected':'')+'>'+esc(c.nome)+'</option>').join('')+'</select></div>'+
    '<div class="field"><label>O que precisa ser feito</label><input class="input" id="an_t" maxlength="200" placeholder="Ex.: enviar a pauta da próxima reunião"></div>'+
    '<div class="f2"><div class="field"><label>Com quem fica</label><select class="input" id="an_l"><option value="lidera">Lidera</option><option value="cliente">Cliente</option></select></div><div class="field"><label>Prazo (opcional)</label><input class="input" type="date" id="an_p"></div></div>'+
    '</div><div class="modal-f"><button class="btn btn-ghost" id="an_c">Cancelar</button><button class="btn btn-primary" id="an_ok">Criar ação</button></div>',{semFoco:true});
  $('#an_c',bg).onclick=()=>fecharModal(bg);
  $('#an_ok',bg).onclick=async()=>{const cli=$('#an_cli',bg).value;if(!cli)return toast('Escolha o cliente.',{erro:true});const t=$('#an_t',bg).value.trim();if(!t)return toast('Escreva o que precisa ser feito.',{erro:true});const b=$('#an_ok',bg);b.disabled=true;
    const r=await tkCriar({cliente_id:cli,lado:$('#an_l',bg).value,titulo:t,prazo:$('#an_p',bg).value||null});b.disabled=false;if(!r)return;fecharModal(bg);toast('Ação criada');sbBadges();cRedesenhar();};}
// com o teclado aberto a barra some, para não cobrir o que se está digitando
(function(){const campo='input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]),textarea,[contenteditable="true"],[contenteditable=""]';
  document.addEventListener('focusin',e=>{const t=e.target;if(t&&t.matches&&t.matches(campo))document.body.classList.add('tecl');});
  document.addEventListener('focusout',()=>setTimeout(()=>{const a=document.activeElement;if(!a||!a.matches||!a.matches(campo))document.body.classList.remove('tecl');},120));})();
