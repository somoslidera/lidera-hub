/* ===================== consultoria: gravador da reunião, envio de áudio e transcrição ===================== */
// A reunião é gravada em trechos de uns 6 minutos. Cada trecho fechado sobe para a pasta Gravações do cliente no Drive
// e é transcrito enquanto a reunião continua. Até subir, o trecho fica guardado no aparelho (IndexedDB), para não se perder
// se a aba fechar ou a internet cair. A transcrição fica em hub_visita_audios e entra no relatório junto com o resumo.
const GR={on:false,pausado:false,v:null,c:null,gid:null,stream:null,ac:null,an:null,buf:null,src:null,rec:null,parte:0,mime:'',ext:'',seg0:0,t0:0,acum:0,nivel:0,pico:0,calado:0,mudo:0,dado:0,ult:0,tick:null,wake:null,fila:[],rodando:false,aviso:'',envios:[],vivos:new Set(),abertos:0,cadeia:Promise.resolve(),mics:[],micId:''};
let GR_ALVO=360,GR_FOLGA=45;const GR_PASTA='Gravações';
const GR_EXT={m4a:'audio/mp4',mp4:'audio/mp4',aac:'audio/aac',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/ogg',webm:'audio/webm',weba:'audio/webm',flac:'audio/flac',aiff:'audio/aiff',aif:'audio/aiff'};
const grPad=n=>String(n).padStart(2,'0');
const grRel=s=>{s=Math.max(0,Math.round(s));const h=Math.floor(s/3600),m=Math.floor(s%3600/60);return (h?h+':'+grPad(m):m)+':'+grPad(s%60);};
const grDur=s=>{s=Math.round(s);if(s<60)return s+' s';const m=Math.round(s/60);return m<60?m+' min':Math.floor(m/60)+' h '+grPad(m%60)+' min';};
const grB64=b=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]||'');r.onerror=()=>rej(new Error('Não deu para ler o áudio.'));r.readAsDataURL(b);});

// ---------- guarda local (o que ainda não subiu) ----------
function grDB(){if(GR._db)return GR._db;GR._db=new Promise((res,rej)=>{let r;try{r=indexedDB.open('hub_gravador',1);}catch(e){return rej(e);}r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('trechos',{keyPath:'k'});d.createObjectStore('pedacos',{keyPath:['k','n']});};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});return GR._db;}
async function grIdb(loja,modo,f){try{const d=await grDB();return await new Promise((res,rej)=>{const t=d.transaction(loja,modo);const rq=f(t.objectStore(loja));t.oncomplete=()=>res(rq&&rq.result);t.onerror=t.onabort=()=>rej(t.error);});}catch(e){return null;}}
const grFaixa=k=>IDBKeyRange.bound([k,0],[k,1e9]);
function grApagaLocal(k){grIdb('trechos','readwrite',s=>s.delete(k));grIdb('pedacos','readwrite',s=>s.delete(grFaixa(k)));}

// ---------- gravação ----------
function grTipo(){const ts=[['audio/webm;codecs=opus','webm'],['audio/mp4;codecs=mp4a.40.2','m4a'],['audio/mp4','m4a'],['audio/ogg;codecs=opus','ogg'],['audio/webm','webm']];for(const t of ts)if(window.MediaRecorder&&MediaRecorder.isTypeSupported(t[0]))return t;return null;}
// reunião em sala: sem cancelamento de eco nem redução de ruído (eles cortam a voz de quem está longe); o ganho automático fica ligado
const grMicOpts=id=>({audio:Object.assign({channelCount:{ideal:1},echoCancellation:false,noiseSuppression:false,autoGainControl:true},id?{deviceId:{exact:id}}:{})});
const grSegTrecho=()=>(GR.acum+(GR.pausado?0:Date.now()-GR.t0))/1000;
const grSeg=()=>GR.seg0+grSegTrecho();
async function grIniciar(v,c,opts){opts=opts||{};
  if(GR.on)return toast('Já existe uma gravação em andamento.',{acao:'Abrir',onAcao:()=>go('v',GR.v.id,'notas')});
  const tp=grTipo();if(!tp||(!opts.stream&&!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)))return toast('Este navegador não grava áudio. Grave no gravador do celular e use "Enviar um áudio".',{erro:true,ms:9000});
  let stream=opts.stream,er=null;
  if(!stream){const salvo=localStorage.getItem('hub_mic')||'';try{stream=await navigator.mediaDevices.getUserMedia(grMicOpts(salvo));}catch(e){er=e;if(salvo){try{localStorage.setItem('hub_mic','');stream=await navigator.mediaDevices.getUserMedia(grMicOpts(''));}catch(e2){er=e2;}}}
    if(!stream)return toast(er&&(er.name==='NotAllowedError'||er.name==='SecurityError')?'Libere o microfone para o Hub no navegador e tente de novo.':er&&er.name==='NotFoundError'?'Nenhum microfone encontrado neste aparelho.':'Não deu para ligar o microfone.',{erro:true,ms:9000});}
  Object.assign(GR,{on:true,pausado:false,v,c,gid:crypto.randomUUID(),stream,parte:0,mime:tp[0],ext:tp[1],seg0:0,acum:0,nivel:0,pico:0,calado:0,mudo:0,aviso:'',semMic:false,ini:new Date(),teste:!!opts.stream,ult:Date.now()});
  grOuvir();grTrecho();GR.tick=setInterval(grTick,200);grWake();grMics();grPinta();grPill();}
function grOuvir(){try{if(!GR.ac)GR.ac=new (window.AudioContext||window.webkitAudioContext)();if(GR.src)try{GR.src.disconnect();}catch(e){}GR.an=GR.ac.createAnalyser();GR.an.fftSize=1024;GR.buf=new Float32Array(1024);GR.src=GR.ac.createMediaStreamSource(GR.stream);GR.src.connect(GR.an);if(GR.ac.state!=='running')GR.ac.resume().catch(()=>{});}catch(e){GR.an=null;}
  const tr=GR.stream.getAudioTracks()[0];if(tr){tr.onended=()=>{if(GR.on&&GR.stream.getAudioTracks()[0]===tr){toast('O microfone foi desligado. A gravação foi encerrada e o que já estava gravado está salvo.',{erro:true,ms:10000});grConcluir();}};tr.onmute=()=>{GR.semMic=true;};tr.onunmute=()=>{GR.semMic=false;};}}
function grTrecho(){const parte=++GR.parte;const meta={k:GR.gid+':'+parte,gid:GR.gid,parte,visita_id:GR.v.id,cliente_id:GR.c.id,inicio_s:Math.round(GR.seg0),dur_s:0,mime:GR.mime,ext:GR.ext,ini:GR.ini.getTime(),uid:S.me.id,estado:'gravando'};
  const rec=new MediaRecorder(GR.stream,{mimeType:GR.mime,audioBitsPerSecond:48000});const ped=[];let n=0;GR.abertos++;
  rec.ondataavailable=e=>{if(!e.data||!e.data.size)return;ped.push(e.data);GR.dado=Date.now();const reg={k:meta.k,n:n++,b:e.data};grIdb('pedacos','readwrite',s=>s.put(reg));if(GR.on&&GR.rec===rec&&!GR.pausado&&grSegTrecho()>=GR_ALVO+GR_FOLGA)grGirar();};
  rec.onstop=()=>grFechar(meta,ped,rec._dur!=null?rec._dur:n*3,rec._pico);
  rec.onerror=()=>{if(GR.rec===rec&&GR.on){toast('O gravador do navegador parou. O que já estava gravado está salvo.',{erro:true,ms:10000});grConcluir();}};
  grIdb('trechos','readwrite',s=>s.put(meta));rec.start(3000);GR.rec=rec;GR.t0=Date.now();GR.acum=0;GR.pico=0;GR.dado=Date.now();}
// fecha o trecho atual e abre o seguinte sem intervalo: o novo gravador começa antes de o antigo parar
function grGirar(){const velho=GR.rec;velho._dur=grSegTrecho();velho._pico=GR.an?GR.pico:null;GR.seg0+=velho._dur;grTrecho();try{velho.stop();}catch(e){}}
function grPausa(){if(!GR.on)return;if(GR.pausado){try{GR.rec.resume();}catch(e){}GR.t0=Date.now();GR.pausado=false;}else{try{GR.rec.pause();}catch(e){}GR.acum+=Date.now()-GR.t0;GR.pausado=true;}grPinta();grPill();}
function grConcluir(){if(!GR.on)return;const rec=GR.rec;rec._dur=grSegTrecho();rec._pico=GR.an?GR.pico:null;GR.on=false;clearInterval(GR.tick);try{rec.stop();}catch(e){}const st=GR.stream;
  setTimeout(()=>{try{st.getTracks().forEach(t=>{t.onended=null;t.stop();});}catch(e){}},400);if(GR.wake){try{GR.wake.release();}catch(e){}GR.wake=null;}grPinta();grPill();}
function grTick(){if(!GR.on)return;const agora=Date.now(),dt=Math.min(5,(agora-GR.ult)/1000);GR.ult=agora;let rms=0;if(GR.an){GR.an.getFloatTimeDomainData(GR.buf);let s=0;for(let i=0;i<GR.buf.length;i++)s+=GR.buf[i]*GR.buf[i];rms=Math.sqrt(s/GR.buf.length);}
  GR.nivel=Math.max(rms,GR.nivel*0.8);
  if(!GR.pausado){GR.pico=Math.max(GR.pico,rms);GR.calado=rms<0.012?GR.calado+dt:0;GR.mudo=rms<0.004?GR.mudo+dt:0;const t=grSegTrecho();
    // corta o trecho num silêncio perto dos 6 minutos; sem silêncio, corta de qualquer jeito um pouco depois
    if((t>=GR_ALVO-30&&GR.calado>=0.4)||t>=GR_ALVO+GR_FOLGA)grGirar();
    GR.aviso=GR.semMic?'Outro aplicativo pegou o microfone. A gravação volta quando ele for liberado.':agora-GR.dado>20000?'A gravação parou de receber som. Confira se o microfone continua liberado.':GR.an&&GR.mudo>25?'Quase não chega som ao microfone. Aproxime o aparelho de quem fala.':'';}
  const tx=grRel(grSeg());const el=$('#gr_t');if(el)el.textContent=tx;const nv=$('#gr_nv');if(nv)nv.style.width=Math.min(100,Math.round(Math.sqrt(GR.nivel)*170))+'%';const av=$('#gr_av');if(av&&av.textContent!==GR.aviso){av.textContent=GR.aviso;av.hidden=!GR.aviso;}
  const p=$('#gr_pill');if(p){const t2=$('#gr_pill_t');if(t2)t2.textContent=tx;p.hidden=!!el;p.classList.toggle('alerta',!!GR.aviso);}}
async function grFechar(meta,ped,dur,pico){try{const blob=new Blob(ped,{type:meta.mime.split(';')[0]});meta.dur_s=Math.max(1,Math.round(dur));meta.bytes=blob.size;meta.estado='fechada';
    // trecho vazio ou em silêncio total (microfone mudo): não sobe nem gasta transcrição
    if(blob.size<600||dur<1.5||(pico!=null&&pico<0.002)){if(pico!=null&&pico<0.002&&dur>=20)GR.calados=(GR.calados||0)+1;grApagaLocal(meta.k);return;}
    await grIdb('trechos','readwrite',s=>s.put(meta));GR.fila.push({meta,blob,st:'espera'});}finally{GR.abertos--;grPinta();grFila();
    if(!GR.on&&!GR.abertos&&GR.calados){if(!GR.fila.some(i=>i.meta.gid===meta.gid)&&!(V.audios||[]).some(a=>a.gravacao===meta.gid))toast('A gravação não captou som nenhum. Confira o microfone e grave de novo.',{erro:true,ms:10000});GR.calados=0;}}}
async function grWake(){try{if(navigator.wakeLock&&GR.on&&document.visibilityState==='visible')GR.wake=await navigator.wakeLock.request('screen');}catch(e){}}
document.addEventListener('visibilitychange',()=>{if(!GR.on||document.visibilityState!=='visible')return;grWake();if(GR.ac&&GR.ac.state!=='running')GR.ac.resume().catch(()=>{});});
async function grMics(){try{const ds=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput'&&d.deviceId&&d.deviceId!=='communications'&&d.deviceId!=='default');GR.mics=ds.map((d,i)=>({id:d.deviceId,nome:d.label||('Microfone '+(i+1))}));const tr=GR.stream.getAudioTracks()[0];GR.micId=(tr&&tr.getSettings&&tr.getSettings().deviceId)||'';grPinta();}catch(e){GR.mics=[];}}
async function grTrocarMic(id){if(!GR.on||GR.teste||!id)return;try{const ns=await navigator.mediaDevices.getUserMedia(grMicOpts(id));const velho=GR.stream,pausa=GR.pausado;if(pausa)grPausa();GR.stream=ns;GR.micId=id;localStorage.setItem('hub_mic',id);grOuvir();grGirar();velho.getTracks().forEach(t=>{t.onended=null;t.stop();});if(pausa)grPausa();toast('Microfone trocado');}catch(e){toast('Não deu para usar esse microfone.',{erro:true});}grPinta();}
document.addEventListener('change',e=>{if(e.target&&e.target.id==='gr_mic')grTrocarMic(e.target.value);});
window.addEventListener('beforeunload',e=>{if(GR.on||GR.abertos||GR.fila.length||GR.envios.length){e.preventDefault();e.returnValue='';}});

// ---------- fila: sobe o trecho para o Drive, registra e manda transcrever ----------
async function grFila(){if(GR.rodando)return;GR.rodando=true;try{while(GR.fila.length&&S.me){const it=GR.fila[0];let ok=false;try{ok=await grEnviar(it);}catch(e){it.erro=e.message||String(e);}
    if(ok){GR.fila.shift();}else{it.st='espera';it.tent=(it.tent||0)+1;grPinta();await new Promise(r=>{const tm=setTimeout(r,Math.min(60000,3000*Math.pow(2,it.tent)));window.addEventListener('online',()=>{clearTimeout(tm);r();},{once:true});});}grPinta();}}finally{GR.rodando=false;grPinta();}}
async function grEnviar(it){const m=it.meta,tipo=m.mime.split(';')[0];
  if(!it.arq){it.st='enviando';grPinta();const d=new Date(m.ini);const nome='Gravação '+d.getFullYear()+'-'+grPad(d.getMonth()+1)+'-'+grPad(d.getDate())+' '+grPad(d.getHours())+'h'+grPad(d.getMinutes())+' parte '+grPad(m.parte)+'.'+m.ext;
    it.arq=await uploadCli(new File([it.blob],nome,{type:tipo}),{cliente_id:m.cliente_id,caminho:GR_PASTA,portal:false});}
  if(!it.linha){const r=await sb.from('hub_visita_audios').upsert({visita_id:m.visita_id,cliente_id:m.cliente_id,gravacao:m.gid,parte:m.parte,inicio_s:m.inicio_s,dur_s:m.dur_s,origem:'gravador',nome:it.arq.nome,mime:tipo,bytes:m.bytes,drive_id:it.arq.drive_id,status:'transcrevendo',criado_por:S.me.id},{onConflict:'gravacao,parte'}).select().single();if(r.error)throw new Error(r.error.message);it.linha=r.data;}
  grApagaLocal(m.k);const a=it.linha;GR.vivos.add(a.id);grLinha(a);
  // a transcrição corre em fila própria, um trecho de cada vez, para cada trecho conhecer o fim do anterior
  GR.cadeia=GR.cadeia.then(()=>grTranscrever(a)).catch(()=>{});return true;}
async function grTranscrever(a,refazer,extra){GR.vivos.add(a.id);grLinha(Object.assign({},a,{status:'transcrevendo',erro:null}));let ult=null;
  try{for(let i=0;i<2;i++){try{const j=await fnIA('/audio/transcrever',Object.assign({audio_id:a.id,refazer:!!refazer},extra||{}));GR.vivos.delete(a.id);grLinha(j.audio);return j.audio;}catch(e){ult=e;if(i===0)await new Promise(r=>setTimeout(r,4000));}}}finally{GR.vivos.delete(a.id);}
  grLinha(Object.assign({},a,{status:'erro',erro:(ult&&ult.message)||'Não deu para transcrever este trecho.'}));return null;}
function grLinha(a){if(!a||!V.v||V.v.id!==a.visita_id)return;V.audios=V.audios||[];const i=V.audios.findIndex(x=>x.id===a.id);if(i>=0)V.audios[i]=a;else V.audios.push(a);grPinta();}
// estado de um trecho na tela: "transcrevendo" que ninguém está transcrevendo há mais de 5 minutos é tratado como falha
const grSt=a=>(a.status==='transcrevendo'||a.status==='enviado')&&!GR.vivos.has(a.id)&&Date.now()-new Date(a.atualizado_em||a.criado_em).getTime()>300000?'erro':a.status;
// trechos que ficaram no aparelho de uma sessão anterior (aba fechada, bateria, internet): sobem agora
async function grRecuperar(){if(GR.recuperou||!S.me||S.portal)return;GR.recuperou=true;const ms=await grIdb('trechos','readonly',s=>s.getAll());if(!ms||!ms.length)return;let n=0,seg=0;
  for(const m of ms.sort((a,b)=>a.ini-b.ini||a.parte-b.parte)){if(m.uid!==S.me.id||(GR.on&&m.gid===GR.gid)||GR.fila.some(i=>i.meta.k===m.k))continue;const ps=await grIdb('pedacos','readonly',s=>s.getAll(grFaixa(m.k)));if(!ps||!ps.length){grApagaLocal(m.k);continue;}
    const blob=new Blob(ps.sort((a,b)=>a.n-b.n).map(p=>p.b),{type:m.mime.split(';')[0]});if(m.estado!=='fechada'){m.dur_s=Math.max(1,ps.length*3);m.estado='fechada';}m.bytes=blob.size;if(blob.size<600){grApagaLocal(m.k);continue;}GR.fila.push({meta:m,blob,st:'espera'});n++;seg+=m.dur_s;}
  if(n){toast('Achei '+grDur(seg)+' de gravação que ainda não tinham sido enviados. Enviando agora.',{ms:9000});grFila();}}
// ao abrir o Hub: confere se ficou gravação guardada no aparelho
const grBoot=setInterval(()=>{if(S.me&&!S.portal&&typeof C!=='undefined'&&C.ok){clearInterval(grBoot);grRecuperar();}},4000);
// quanto falta transcrever desta visita (para o relatório esperar)
function grPendentes(vid){return (GR.on&&GR.v.id===vid?1:0)+(GR.v&&GR.v.id===vid?GR.abertos:0)+GR.fila.filter(i=>i.meta.visita_id===vid).length+GR.envios.filter(e=>e.visita_id===vid).length+(V.v&&V.v.id===vid?V.audios||[]:[]).filter(a=>GR.vivos.has(a.id)).length;}
function grTemFala(vid){return (V.v&&V.v.id===vid?V.audios||[]:[]).some(a=>a.status==='pronto'&&(a.texto||'').length>200)||grPendentes(vid)>0;}
async function grEspera(vid,ms){const fim=Date.now()+(ms||300000);await new Promise(r=>setTimeout(r,700));while(grPendentes(vid)&&Date.now()<fim)await new Promise(r=>setTimeout(r,800));return !grPendentes(vid);}

// ---------- áudio enviado pronto (gravador do celular, áudio do WhatsApp) ----------
function grDuracao(file){return new Promise(res=>{const a=document.createElement('audio');const u=URL.createObjectURL(file);let ja=false;const fim=v=>{if(ja)return;ja=true;URL.revokeObjectURL(u);res(isFinite(v)&&v>0?v:0);};a.preload='metadata';a.onloadedmetadata=()=>fim(a.duration);a.onerror=()=>fim(0);setTimeout(()=>fim(0),8000);a.src=u;});}
async function grArquivos(files,v,c){for(const f of files){const ext=(f.name.split('.').pop()||'').toLowerCase();const mime=GR_EXT[ext]||((f.type||'').startsWith('audio/')?f.type:'');
    if(!mime){toast(f.name+': formato não aceito. Use m4a, mp3, wav, ogg ou webm.',{erro:true,ms:8000});continue;}if(f.size>600*1048576){toast(f.name+': passa de 600 MB. Divida o áudio em partes.',{erro:true,ms:8000});continue;}
    const env={visita_id:v.id,nome:f.name,st:'Enviando o áudio…',gid:null};GR.envios.push(env);grPinta();
    try{await grArquivo(f,mime,v,c,env);}catch(e){toast(f.name+': '+(e.message||e),{erro:true,ms:9000});}
    GR.envios=GR.envios.filter(x=>x!==env);grPinta();}}
async function grArquivo(f,mime,v,c,env){const dur=Math.round(await grDuracao(f));const arq=await uploadCli(f.type===mime?f:new File([f],f.name,{type:mime}),{cliente_id:c.id,caminho:GR_PASTA,portal:false});
  const gid=crypto.randomUUID();const base={visita_id:v.id,cliente_id:c.id,gravacao:gid,origem:'arquivo',nome:f.name,mime,bytes:f.size,drive_id:arq.drive_id,status:'transcrevendo',criado_por:S.me.id};
  const ins=async rows=>{const r=await sb.from('hub_visita_audios').insert(rows).select();if(r.error)throw new Error(r.error.message);env.gid=gid;const d=r.data.sort((a,b)=>a.parte-b.parte);d.forEach(a=>GR.vivos.add(a.id));d.forEach(grLinha);return d;};
  const varios=async(itens,n,fx)=>{let i=0;await Promise.all(Array.from({length:Math.min(n,itens.length)},async()=>{while(i<itens.length){const k=i++;await fx(itens[k],k);}}));};
  // curto: vai inteiro, lido do Drive
  if(f.size<=14*1048576&&((dur>0&&dur<=GR_ALVO+90)||(!dur&&f.size<=2*1048576))){const d=await ins([Object.assign({parte:1,inicio_s:0,dur_s:dur},base)]);await grTranscrever(d[0]);return;}
  // m4a comum (gravador do iPhone e da maioria dos Android): o navegador recorta os trechos e a IA ouve só cada pedaço
  let mp4=null;if(/mp4|m4a/.test(mime)){try{mp4=await grMp4(f);}catch(e){mp4=null;}}
  if(mp4){const js=mp4.janelas(GR_ALVO);const rows=await ins(js.map((j,i)=>Object.assign({parte:i+1,inicio_s:Math.round(j.de),dur_s:Math.max(1,Math.round(j.ate-j.de))},base)));
    await varios(rows,2,async(a,i)=>{try{const b=await js[i].blob();await grTranscrever(a,false,{dados_b64:await grB64(b),dados_mime:'audio/aac'});}catch(e){GR.vivos.delete(a.id);grLinha(Object.assign({},a,{status:'erro',erro:'Não deu para ler este trecho do arquivo.'}));}});return;}
  // outros formatos longos: o arquivo inteiro vai para a IA, que transcreve por janelas
  const d1=await ins([Object.assign({parte:1,inicio_s:0,dur_s:dur||0},base)]);let a1=d1[0],total=dur;
  try{const p=await fnIA('/audio/preparar',{gravacao:gid});if(!total)total=p.dur_s||0;}catch(e){GR.vivos.delete(a1.id);grLinha(Object.assign({},a1,{status:'erro',erro:e.message}));throw e;}
  let rows=[a1];
  if(total>GR_ALVO+90){const n=Math.ceil(total/GR_ALVO);const up=await sb.from('hub_visita_audios').update({dur_s:GR_ALVO}).eq('id',a1.id).select().single();if(up.data){a1=up.data;grLinha(a1);}
    rows=[a1].concat(await ins(Array.from({length:n-1},(_,i)=>Object.assign({parte:i+2,inicio_s:(i+1)*GR_ALVO,dur_s:Math.min(GR_ALVO,total-(i+1)*GR_ALVO)},base))));}
  else if(total&&!a1.dur_s){const up=await sb.from('hub_visita_audios').update({dur_s:total}).eq('id',a1.id).select().single();if(up.data){a1=up.data;rows=[a1];}}
  await varios(rows,3,a=>grTranscrever(a));}
// lê a estrutura de um m4a (AAC) e devolve trechos prontos para tocar sozinhos, cortados em pontos de pouca fala
async function grMp4(file){const ler=async(a,n)=>new DataView(await file.slice(a,a+n).arrayBuffer());let off=0,mo=null;
  while(off+8<=file.size){const h=await ler(off,16);let sz=h.getUint32(0),hd=8;const tp=String.fromCharCode(h.getUint8(4),h.getUint8(5),h.getUint8(6),h.getUint8(7));if(sz===1){sz=Number(h.getBigUint64(8));hd=16;}else if(sz===0)sz=file.size-off;if(sz<8)break;if(tp==='moov'){mo={a:off+hd,n:sz-hd};break;}off+=sz;}
  if(!mo||mo.n>96*1048576)throw new Error('sem índice');const mv=new DataView(await file.slice(mo.a,mo.a+mo.n).arrayBuffer());
  const nome=p=>String.fromCharCode(mv.getUint8(p),mv.getUint8(p+1),mv.getUint8(p+2),mv.getUint8(p+3));
  const filhos=(a,b)=>{const r=[];let p=a;while(p+8<=b){let sz=mv.getUint32(p),hd=8;if(sz===1){sz=Number(mv.getBigUint64(p+8));hd=16;}if(sz<8||p+sz>b)break;r.push({tp:nome(p+4),a:p+hd,b:p+sz});p+=sz;}return r;};
  const acha=(l,tp)=>l.find(x=>x.tp===tp);let stbl=null,escala=0;
  for(const tk of filhos(0,mo.n).filter(x=>x.tp==='trak')){const md=acha(filhos(tk.a,tk.b),'mdia');if(!md)continue;const fm=filhos(md.a,md.b);const hd=acha(fm,'hdlr');if(!hd||nome(hd.a+8)!=='soun')continue;const mh=acha(fm,'mdhd');const mi=acha(fm,'minf');if(!mh||!mi)continue;escala=mv.getUint32(mh.a+(mv.getUint8(mh.a)===1?20:12));stbl=acha(filhos(mi.a,mi.b),'stbl');break;}
  if(!stbl||!escala)throw new Error('sem trilha de áudio');const tb=filhos(stbl.a,stbl.b);const sd=acha(tb,'stsd'),sz=acha(tb,'stsz'),sc=acha(tb,'stsc'),co=acha(tb,'stco'),c64=acha(tb,'co64'),tt=acha(tb,'stts');if(!sd||!sz||!sc||!(co||c64)||!tt)throw new Error('índice incompleto');
  // descrição do áudio: precisa ser AAC comum (LC)
  const e0=sd.a+8;if(nome(e0+4)!=='mp4a')throw new Error('não é AAC');const ver=mv.getUint16(e0+16);const ini=e0+8+28+(ver===1?16:ver===2?36:0);let es=acha(filhos(ini,e0+mv.getUint32(e0)),'esds');if(!es)throw new Error('sem esds');
  let p=es.a+4;const tag=()=>{const t=mv.getUint8(p++);let n=0,b;do{b=mv.getUint8(p++);n=(n<<7)|(b&127);}while(b&128);return [t,n];};
  let [t3]=tag();if(t3!==3)throw new Error('esds');p+=2;const fl=mv.getUint8(p++);if(fl&128)p+=2;if(fl&64)p+=1+mv.getUint8(p);if(fl&32)p+=2;let [t4]=tag();if(t4!==4)throw new Error('esds');p+=13;let [t5,n5]=tag();if(t5!==5||n5<2)throw new Error('esds');
  const b0=mv.getUint8(p),b1=mv.getUint8(p+1);const aot=b0>>3,fi=((b0&7)<<1)|(b1>>7),ch=(b1>>3)&15;if(aot!==2||fi>12||!ch||ch>7)throw new Error('AAC não suportado');
  // tamanhos, posições e tempos de cada quadro
  const fixo=mv.getUint32(sz.a+4),n=mv.getUint32(sz.a+8);if(!n)throw new Error('vazio');const tam=new Uint32Array(n);let soma=0;for(let i=0;i<n;i++){tam[i]=fixo||mv.getUint32(sz.a+12+i*4);soma+=tam[i];}
  const nco=mv.getUint32((co||c64).a+4);const cof=i=>co?mv.getUint32(co.a+8+i*4):Number(mv.getBigUint64(c64.a+8+i*8));const nsc=mv.getUint32(sc.a+4);const pos=new Float64Array(n);let s=0,e=0;
  for(let ci=1;ci<=nco&&s<n;ci++){while(e+1<nsc&&mv.getUint32(sc.a+8+(e+1)*12)<=ci)e++;const por=mv.getUint32(sc.a+8+e*12+4);let o=cof(ci-1);for(let j=0;j<por&&s<n;j++){pos[s]=o;o+=tam[s];s++;}}
  if(s<n)throw new Error('índice curto');const t=new Float64Array(n+1);let k=0,acc=0;const ntt=mv.getUint32(tt.a+4);for(let i=0;i<ntt&&k<n;i++){const q=mv.getUint32(tt.a+8+i*8),dl=mv.getUint32(tt.a+12+i*8);for(let j=0;j<q&&k<n;j++){t[k++]=acc/escala;acc+=dl;}}
  if(k<n)throw new Error('tempos curtos');t[n]=acc/escala;const dur=t[n];
  // arquivo com vídeo junto (áudio espalhado): deixa para o servidor
  if(pos[n-1]+tam[n-1]-pos[0]>soma*1.3+2*1048576)throw new Error('áudio intercalado');
  const idx=x=>{let a=0,b=n;while(a<b){const m=(a+b)>>1;if(t[m]<x)a=m+1;else b=m;}return a;};
  const mk=(s0,s1)=>async()=>{const a=pos[s0],buf=new Uint8Array(await file.slice(a,pos[s1-1]+tam[s1-1]).arrayBuffer());let tot=0;for(let i=s0;i<s1;i++)tot+=tam[i]+7;const out=new Uint8Array(tot);let q=0;
    for(let i=s0;i<s1;i++){const L=tam[i]+7;out[q]=0xFF;out[q+1]=0xF1;out[q+2]=((aot-1)<<6)|(fi<<2)|(ch>>2);out[q+3]=((ch&3)<<6)|(L>>11);out[q+4]=(L>>3)&255;out[q+5]=((L&7)<<5)|0x1F;out[q+6]=0xFC;out.set(buf.subarray(pos[i]-a,pos[i]-a+tam[i]),q+7);q+=L;}return new Blob([out],{type:'audio/aac'});};
  return {dur,janelas(alvo){alvo=Math.max(120,Math.min(alvo,Math.floor(5.5*1048576/(soma/dur))));const out=[];let s0=0;
    while(s0<n){let s1=n;if(dur-t[s0]>alvo+90){const a=idx(t[s0]+alvo-8),b=idx(t[s0]+alvo+8);let melhor=a,mv2=Infinity;for(let i=a;i<b;i++){let sm=0;for(let j=i;j<Math.min(n,i+12);j++)sm+=tam[j];if(sm<mv2){mv2=sm;melhor=i+6;}}s1=Math.min(n,Math.max(s0+1,melhor));}
      out.push({de:t[s0],ate:t[s1],blob:mk(s0,s1)});s0=s1;}return out;}};}

// ---------- junta os trechos de uma gravação (a mesma regra existe no servidor, em juntarPartes) ----------
const grSegDe=l=>{const m=l.match(/^\[(?:(\d+):)?(\d+):(\d+)\]/);return m?(+(m[1]||0))*3600+(+m[2])*60+(+m[3]):-1;};
const grPal=l=>l.replace(/^\[[\d:]+\]\s*[^:]{0,40}:/,'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim().split(' ').filter(Boolean);
function grRepetida(l,cauda){const a=grPal(l);if(a.length<3)return false;return cauda.some(c=>{const b=new Set(grPal(c));if(b.size<3)return false;return a.filter(w=>b.has(w)).length/a.length>=0.8;});}
function grJuntar(partes){const out=[];partes.forEach((p,i)=>{let ls=(p.texto||'').split('\n').filter(Boolean);const fim=p.inicio_s+p.dur_s;
    if(p.sobra_s>0&&p.dur_s>0&&i<partes.length-1)ls=ls.filter(l=>{const s=grSegDe(l);return s<0||s<fim+10;});
    const ant=i>0?partes[i-1]:null;if(ant&&ant.sobra_s>0&&ant.dur_s>0)ls=ls.filter(l=>{const s=grSegDe(l);return s<0||s>=ant.inicio_s+ant.dur_s+7;});
    if(i>0){const cauda=out.slice(-3);while(ls.length&&grRepetida(ls[0],cauda))ls.shift();}out.push(...ls);});return out.join('\n');}

// ---------- a tela ----------
function grGrupos(vid){const gs=[];const pega=(gid,ini)=>{let g=gs.find(x=>x.gid===gid);if(!g){g={gid,ini,rows:[],pend:0};gs.push(g);}return g;};
  (V.v&&V.v.id===vid?V.audios||[]:[]).forEach(a=>pega(a.gravacao,a.criado_em).rows.push(a));
  GR.fila.forEach(i=>{if(i.meta.visita_id===vid&&!i.linha)pega(i.meta.gid,new Date(i.meta.ini).toISOString()).pend++;});
  gs.forEach(g=>g.rows.sort((a,b)=>a.parte-b.parte));return gs.sort((a,b)=>String(a.ini).localeCompare(String(b.ini)));}
function grBloco(v,c,pe){if(!pe)return '';const gs=grGrupos(v.id);const aqui=GR.on&&GR.v.id===v.id;let h='';
  if(aqui){const g=gs.find(x=>x.gid===GR.gid);const feitos=g?g.rows.filter(a=>a.status==='pronto').length:0,fech=GR.parte-1;
    h+='<div class="gr on'+(GR.pausado?' pausa':'')+'"><div class="gr-top"><span class="gr-dot"></span><b class="gr-t" id="gr_t">'+grRel(grSeg())+'</b><span class="gr-st">'+(GR.pausado?'Em pausa':'Gravando')+'</span><span class="gr-nv" title="Volume que chega ao microfone"><i id="gr_nv"></i></span><span class="grow"></span><button class="btn btn-sm btn-ghost" data-x="gr-pausa">'+(GR.pausado?'Continuar':'Pausar')+'</button><button class="btn btn-sm btn-primary" data-x="gr-fim">Concluir gravação</button></div>'+
      '<div class="gr-av" id="gr_av"'+(GR.aviso?'':' hidden')+'>'+esc(GR.aviso)+'</div>'+
      '<div class="gr-info">'+(fech>0?'<b>'+feitos+' de '+fech+(fech===1?' trecho já transcrito':' trechos já transcritos')+'.</b> ':'')+'Deixe o Hub aberto na tela e o aparelho perto de quem fala. Dá para trocar de tela dentro do Hub e escrever o resumo enquanto grava.'+
      (GR.mics.length>1&&!GR.teste?' <label class="gr-mic">Microfone <select id="gr_mic">'+GR.mics.map(m=>'<option value="'+esc(m.id)+'"'+(m.id===GR.micId?' selected':'')+'>'+esc(m.nome)+'</option>').join('')+'</select></label>':'')+'</div></div>';}
  else if(GR.on)h+='<div class="gr"><div class="gr-cta"><span class="small soft">Há uma gravação em andamento em outra visita.</span><button class="btn btn-sm btn-soft" data-x="gr-ir">Abrir</button></div></div>';
  else h+='<div class="gr"><div class="gr-cta"><button class="btn btn-primary" data-x="gr-ini"><span class="gr-dot fixo"></span>Gravar a reunião</button><button class="btn btn-soft" data-x="gr-arq">'+IC.upload+'Enviar um áudio</button><span class="small soft">O Hub transcreve a conversa e usa no relatório. Avise quem está na sala de que a reunião será gravada.</span></div></div>';
  h+=GR.envios.filter(e=>e.visita_id===v.id&&!gs.some(g=>g.gid===e.gid)).map(e=>'<div class="gr-it"><span class="arq-i"><span class="spin"></span></span><div class="gr-m"><b>'+esc(e.nome)+'</b><span>'+esc(e.st)+'</span></div></div>').join('');
  h+=gs.filter(g=>!(aqui&&g.gid===GR.gid)).map(g=>{const n=g.rows.length+g.pend,ok=g.rows.filter(a=>grSt(a)==='pronto').length,er=g.rows.filter(a=>grSt(a)==='erro').length;const a0=g.rows[0],arq=a0&&a0.origem!=='gravador'&&!!a0.origem;const dur=g.rows.reduce((s,a)=>s+(a.dur_s||0),0);const tudo=n>0&&ok===n;
    const st=er?(er===1?'1 trecho não foi transcrito':er+' trechos não foram transcritos'):tudo?'Transcrita':g.rows.length?'Transcrevendo '+ok+' de '+n:'Enviando…';
    return '<div class="gr-it"><span class="arq-i">'+(tudo||er?IC.mic:'<span class="spin"></span>')+'</span><div class="gr-m"><b>'+esc(arq?a0.nome:'Gravação'+(dur?' de '+grDur(dur):''))+'</b><span>'+fmtRel(g.ini)+(arq&&dur?' · '+grDur(dur):'')+' · <i class="'+(er?'gr-er':tudo?'gr-ok':'')+'">'+st+'</i></span></div>'+
      (er?'<button class="btn btn-sm btn-soft" data-x="gr-tentar" data-id="'+g.gid+'">Tentar de novo</button>':'')+(ok?'<button class="btn btn-sm btn-ghost" data-x="gr-ver" data-id="'+g.gid+'">Ver transcrição</button>':'')+'<button class="ic-btn" data-x="gr-menu" data-id="'+g.gid+'" title="Mais opções">'+IC.dots+'</button></div>';}).join('');
  return h;}
function grPinta(){const el=$('#vis_grav');if(!el||!V.v||!S.rota||S.rota.tipo!=='v'||S.rota.id!==V.v.id)return;if(document.activeElement&&document.activeElement.id==='gr_mic')return;el.innerHTML=grBloco(V.v,V.c,cPodeEditar(V.c));}
function grPill(){let p=$('#gr_pill');if(!GR.on){if(p)p.parentNode.removeChild(p);return;}if(!p){p=document.createElement('button');p.id='gr_pill';p.dataset.x='gr-ir';p.hidden=!!$('#gr_t');document.body.appendChild(p);}
  p.className=GR.pausado?'pausa':'';p.innerHTML='<span class="gr-dot"></span><b id="gr_pill_t">'+grRel(grSeg())+'</b><span>'+(GR.pausado?'Em pausa':'Gravando')+' · '+esc(GR.c.nome||'')+'</span>';}
AX['gr-ini']=()=>{if(V.v&&cPodeEditar(V.c))grIniciar(V.v,V.c);};
AX['gr-pausa']=()=>grPausa();
AX['gr-fim']=()=>{const seg=grSeg();grConcluir();toast('Gravação de '+grDur(seg)+' concluída. A transcrição termina em instantes.',{ms:6000});};
AX['gr-ir']=()=>{if(GR.v)go('v',GR.v.id,'notas');};
AX['gr-arq']=()=>{const v=V.v,c=V.c;if(!v||!cPodeEditar(c))return;escolherArquivos(fs=>grArquivos(fs,v,c),'audio/*,.m4a,.mp3,.wav,.ogg,.opus,.oga,.webm,.aac,.flac,.mp4',true);};
AX['gr-tentar']=async gid=>{const g=grGrupos(V.v.id).find(x=>x.gid===gid);if(!g)return;for(const a of g.rows.filter(x=>grSt(x)==='erro'))await grTranscrever(a,true);};
AX['gr-ver']=gid=>{const g=grGrupos(V.v.id).find(x=>x.gid===gid);if(!g)return;const prontas=g.rows.filter(a=>a.status==='pronto');const tx=grJuntar(prontas);const falta=g.rows.length+g.pend-prontas.length;
  const bg=modal('<div class="modal-h">Transcrição da gravação</div><div class="modal-b gr-tx">'+(falta?'<div class="nota-box">'+(falta===1?'Ainda falta 1 trecho':'Ainda faltam '+falta+' trechos')+' desta gravação.</div>':'')+
    (tx?tx.split('\n').map(l=>{const m=l.match(/^\[([\d:]+)\]\s*([^:]{1,40}):\s*(.*)$/);return m?'<p><time>'+m[1]+'</time><b>'+esc(m[2])+'</b>'+esc(m[3])+'</p>':'<p>'+esc(l)+'</p>';}).join(''):'<p class="soft">Não há fala nesta gravação.</p>')+
    '</div><div class="modal-f"><span class="small soft grow">Transcrição automática: pode ter erro de escuta. Só a equipe da Lidera vê.</span><button class="btn btn-soft" id="gr_cp">'+IC.copy+'Copiar</button><button class="btn btn-primary" id="gr_fc">Fechar</button></div>',{lg:true});
  $('#gr_cp',bg).onclick=()=>{navigator.clipboard.writeText(tx).then(()=>toast('Transcrição copiada'),()=>toast('Não deu para copiar.',{erro:true}));};$('#gr_fc',bg).onclick=()=>fecharModal(bg);};
AX['gr-menu']=(gid,el)=>{const v=V.v,c=V.c;const g=grGrupos(v.id).find(x=>x.gid===gid);if(!g)return;const arqs=g.rows.filter((a,i,l)=>a.drive_id&&l.findIndex(b=>b.drive_id===a.drive_id)===i);const it=[];
  if(arqs.length&&arqs.length<=6)arqs.forEach((a,i)=>it.push({t:arqs.length>1?'Ouvir a parte '+(i+1):'Ouvir o áudio',ico:IC.open,f:()=>window.open(arqUrl(a.drive_id,'view'),'_blank')}));
  else if(arqs.length)it.push({t:'Abrir a pasta das gravações',ico:IC.folder,f:()=>{A.cid=c.id;A.pasta=GR_PASTA;go('c',c.id,'arquivos');}});
  const meet=g.rows.some(a=>a.origem==='meet'); // veio pronta do Google: não há áudio no Hub para transcrever de novo
  if(!meet)it.push({t:'Transcrever de novo',ico:IC.ia,f:async()=>{for(const a of g.rows)await grTranscrever(a,true);toast('Transcrição refeita');}},'-');
  it.push({t:meet?'Excluir a transcrição':'Excluir a gravação',ico:IC.trash,danger:true,f:async()=>{if(!await confirmar(meet?'Excluir a transcrição?':'Excluir a gravação?',(meet?'O texto sai do Hub e não volta sozinho. A gravação continua no Drive da conta da Lidera.':'O áudio vai para a lixeira do Google Drive e a transcrição é apagada.')+' O relatório que já foi escrito não muda.',{danger:true,ok:'Excluir'}))return;
      const r=await sb.from('hub_visita_audios').delete().eq('gravacao',gid);if(r.error)return toast(r.error.message,{erro:true});GR.fila=GR.fila.filter(i=>i.meta.gid!==gid);if(V.v===v)V.audios=(V.audios||[]).filter(a=>a.gravacao!==gid);grPinta();
      for(const a of arqs){try{await fn('/apagar',{drive_id:a.drive_id});}catch(e){}}toast(meet?'Transcrição excluída':'Gravação excluída');}});
  menu(el,it,{alinhar:'dir'});};
