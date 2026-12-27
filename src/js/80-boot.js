/* ===================== boot ===================== */
async function bootApp(){temaAplicar();
  const h=location.hash;
  if(h.indexOf('type=recovery')>=0){await sleep(400);telaNovaSenha();return;}
  if(h.indexOf('access_token')>=0){await sleep(600);history.replaceState(null,'',location.pathname);}
  if(location.search.indexOf('drive=ok')>=0){history.replaceState(null,'',location.pathname+'#config/drive');toast('Google Drive conectado!');}
  const agq=location.search.match(/[?&]agenda=(\w+)/);if(agq){history.replaceState(null,'',location.pathname+'#agenda');window.AG_VOLTA=agq[1];}
  const en=h.match(/^#entrar\/([\w-]{20,60})/);if(en){await entrarPorLink(en[1]);return;}
  let session=null;try{session=(await sb.auth.getSession()).data.session;}catch(e){}
  if(!session){let ch=null;try{ch=localStorage.getItem('hub_chave');}catch(e){}if(ch){await entrarPorLink(ch,true);return;}showLogin();return;}
  await afterAuth();}
sb.auth.onAuthStateChange((ev)=>{if(ev==='PASSWORD_RECOVERY')telaNovaSenha();if(ev==='SIGNED_OUT'){S.me=null;if(S.portal){location.hash='';location.reload();return;}showLogin();}});
document.addEventListener('DOMContentLoaded',bootApp);
