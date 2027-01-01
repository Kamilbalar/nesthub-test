'use strict';
const $=id=>document.getElementById(id);
const state={version:'1.0',started:new Date().toISOString(),environment:{},mic:{result:'not_tested'},touch:{events:0,types:{}},voice:{result:'not_tested'},events:[]};
let currentStream=null,ctx=null,raf=0,timer=0,requestId=0,busy=false,activeAudio=null,speechTimer=0,voiceRun=0;
const line=(s)=>{state.events.push(new Date().toLocaleTimeString('cs-CZ')+' '+s);if(state.events.length>80)state.events.shift();$('log').textContent=state.events.join('\n');$('log').scrollTop=$('log').scrollHeight;};
const tag=(id,s,kind='')=>{const el=$(id);el.textContent=s;el.className='tag '+kind;};
const yes=v=>v?'Ano':'Ne';
function policy(){
  try {const p=document.permissionsPolicy||document.featurePolicy;return p&&typeof p.allowsFeature==='function'?p.allowsFeature('microphone'):null;} catch(_){return null;}
}
function voiceList(){
  const voices=window.speechSynthesis?.getVoices()||[];
  const cz=voices.filter(v=>/^cs(?:[-_]|$)/i.test(v.lang));
  state.voice.availableCzech=cz.map(v=>({name:v.name,lang:v.lang,local:v.localService}));
  $('voices').textContent=!window.speechSynthesis?'API syntézy řeči chybí.':cz.length?'Český hlas: '+cz.map(v=>v.name).join(', '):'Český hlas nebyl nalezen (celkem '+voices.length+' hlasů).';
  return cz;
}
async function inspect(){
  const e=state.environment;
  Object.assign(e,{secure:window.isSecureContext,protocol:location.protocol,topLevel:window.top===window.self,policy:policy(),getUserMedia:typeof navigator.mediaDevices?.getUserMedia==='function',touchPoints:navigator.maxTouchPoints||0,pointerEvents:'PointerEvent'in window,ua:navigator.userAgent,receiver:location.pathname.endsWith('/receiver.html')});
  $('environment').textContent=(e.secure?'Bezpečný kontext':'Nezabezpečený kontext')+' · '+(e.topLevel?'hlavní stránka':'vložený rámec')+' · '+e.touchPoints+' hlášených dotykových bodů';
  $('secure').textContent=yes(e.secure);$('gum').textContent=yes(e.getUserMedia);
  $('frame').textContent=(e.topLevel?'Hlavní':'Iframe')+' / '+(e.policy===null?'Neznámá':e.policy?'Povoleno':'Blokováno');
  try{e.permission=(await navigator.permissions.query({name:'microphone'})).state;}catch(_){e.permission='unknown';}
  $('permission').textContent=({granted:'Povoleno',denied:'Zamítnuto',prompt:'Zeptá se',unknown:'Neznámé'})[e.permission]||e.permission;
  try {const ds=await navigator.mediaDevices.enumerateDevices();e.audioInputs=ds.filter(d=>d.kind==='audioinput').length;$('inputs').textContent=e.audioInputs+' logických vstupů';}
  catch(_){e.audioInputs=null;$('inputs').textContent='Nezjištěno';}
  voiceList();line('Prostředí: HTTPS/secure='+e.secure+', gUM='+e.getUserMedia+', policy='+e.policy+', top='+e.topLevel);
}
function clearMic(){
  clearTimeout(timer);cancelAnimationFrame(raf);
  if(currentStream)currentStream.getTracks().forEach(t=>t.stop());currentStream=null;
  if(ctx){ctx.close().catch(()=>{});ctx=null;}
  $('level').style.width='0%';$('level').parentElement.setAttribute('aria-valuenow','0');
  busy=false;$('mic').disabled=false;$('stop').disabled=true;
}
function stopMic(reason='zastaveno'){
  requestId++;if(busy){state.mic.ended=reason;if(state.mic.result==='requesting'){state.mic.result='no_response';tag('mic-status','Bez výsledku','wait');$('mic-detail').textContent='Žádost nedokončena: '+reason+'.';}
  else if(state.mic.result==='stream_open'){tag('mic-status',state.mic.signal?'Signál zachycen':'Stream bez signálu',state.mic.signal?'ok':'wait');$('mic-detail').textContent=state.mic.signal?'Signál zachycen; úroveň závisí na zvuku.':'Audio stream otevřen, ale nebyl zjištěn dostatečný signál.';}
  line('Mikrofon: '+reason+'; '+state.mic.result+'; signál='+Boolean(state.mic.signal));}clearMic();
}
async function testMic(){
  if(busy)return;
  state.mic={result:'requesting',signal:false,peakRms:0};const n=++requestId;
  if(!window.isSecureContext){state.mic.result='insecure';tag('mic-status','Vyžaduje HTTPS','wait');$('mic-detail').textContent='HTTP na síťové IP nestačí. Použij důvěryhodné HTTPS; localhost je jen PC.';line('Mikrofon: nezabezpečený kontext, výsledek neprůkazný.');return;}
  if(typeof navigator.mediaDevices?.getUserMedia!=='function'){state.mic.result='api_missing';tag('mic-status','API chybí','bad');$('mic-detail').textContent='V bezpečném kontextu není getUserMedia dostupné.';line('Mikrofon: getUserMedia chybí.');return;}
  if(policy()===false){state.mic.result='policy_blocked';tag('mic-status','Blokováno politikou','bad');$('mic-detail').textContent='Tento kontext mikrofon nepovoluje. Zkus oficiální receiver na důvěryhodném HTTPS.';line('Mikrofon: blokován politikou rámce nebo prohlížeče.');return;}
  busy=true;$('mic').disabled=true;$('stop').disabled=false;tag('mic-status','Čekám na souhlas','wait');$('mic-detail').textContent='Povol mikrofon, pokud se zobrazí dotaz. Žádost skončí po 15 s.';
  timer=setTimeout(()=>stopMic('časový limit žádosti'),15000);
  try{
    const C=window.AudioContext||window.webkitAudioContext;
    if(C){try{ctx=new C();ctx.resume().catch(()=>{});}catch(_){}}
    const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
    if(n!==requestId){stream.getTracks().forEach(t=>t.stop());return;}
    currentStream=stream;clearTimeout(timer);state.mic.result='stream_open';
    state.mic.tracks=stream.getAudioTracks().map(t=>({enabled:t.enabled,muted:t.muted,readyState:t.readyState,channels:t.getSettings?.().channelCount??null}));
    if(!state.mic.tracks.length){state.mic.result='no_audio_track';tag('mic-status','Bez audio stopy','bad');stopMic('neobsahuje audio stopu');return;}
    tag('mic-status','Stream otevřen','wait');$('mic-detail').textContent='Mluv nebo tleskni. Sleduj úroveň signálu (15 sekund).';
    line('Mikrofon: audio stream otevřen, '+state.mic.tracks.length+' stop.');
    timer=setTimeout(()=>stopMic('test dokončen'),15000);
    if(!ctx){state.mic.meterUnavailable=true;$('mic-detail').textContent='Audio stream otevřen; měření signálu není dostupné.';return;}
    const source=ctx.createMediaStreamSource(stream), analyser=ctx.createAnalyser();analyser.fftSize=1024;source.connect(analyser);
    const buf=new Float32Array(analyser.fftSize);
    const tick=()=>{if(n!==requestId)return;analyser.getFloatTimeDomainData(buf);const rms=Math.sqrt(buf.reduce((s,v)=>s+v*v,0)/buf.length);
      state.mic.peakRms=Math.max(state.mic.peakRms,rms);const p=Math.min(100,Math.round(rms*300));$('level').style.width=p+'%';$('level').parentElement.setAttribute('aria-valuenow',p);
      if(rms>0.015&&!state.mic.signal){state.mic.signal=true;tag('mic-status','Signál zachycen','ok');line('Mikrofon: detekován audio signál.');}raf=requestAnimationFrame(tick);};tick();
    inspect();
  }catch(err){
    if(n!==requestId)return;state.mic.result='error';state.mic.error=err.name;state.mic.message=String(err.message||'');tag('mic-status',err.name||'Chyba','bad');
    $('mic-detail').textContent=({NotAllowedError:'Přístup odmítnut nebo blokován; neznamená poruchu mikrofonu.',NotFoundError:'Prohlížeč nenabídl žádný použitelný audio vstup.',NotReadableError:'Audio vstup nelze otevřít, může být obsazený či nedostupný.',SecurityError:'Přístup blokuje zabezpečení zařízení.'})[err.name]||String(err.message||err);
    line('Mikrofon: '+err.name+' — '+String(err.message||''));clearMic();
  }
}
function touch(type){state.touch.events++;state.touch.types[type]=(state.touch.types[type]||0)+1;$('touch-count').textContent=state.touch.events+' událostí · '+type;tag('touch-status',state.touch.types.touch?'Dotyk potvrzen':'Interakce: '+type,state.touch.types.touch?'ok':'wait');line('Dotyk: '+type);}
function clearVoice(){voiceRun++;clearTimeout(speechTimer);if(window.speechSynthesis)window.speechSynthesis.cancel();if(activeAudio){activeAudio.pause();activeAudio=null;}}
function speak(){
  clearVoice();const run=voiceRun;const cz=voiceList();state.voice.confirmation=null;
  if(!cz.length||typeof SpeechSynthesisUtterance!=='function'){state.voice.result='no_czech_voice';tag('voice-status','Bez českého TTS','wait');line('TTS: český hlas není dostupný.');$('voice-detail').textContent='Použij český WAV připravený na PC.';return;}
  const u=new SpeechSynthesisUtterance('Ahoj, test českého hlasu je připraven.');u.voice=cz[0];u.lang='cs-CZ';state.voice.result='tts_requested';tag('voice-status','Přehrávám TTS','wait');
  u.onstart=()=>{if(run!==voiceRun)return;line('TTS: začátek přehrávání.');};
  u.onend=()=>{if(run!==voiceRun)return;clearTimeout(speechTimer);state.voice.result='tts_ended';tag('voice-status','Potvrď poslech','wait');line('TTS: systém hlásí konec, nutno potvrdit sluchem.');};
  u.onerror=e=>{if(run!==voiceRun)return;clearTimeout(speechTimer);state.voice.result='tts_error';state.voice.error=e.error;tag('voice-status','Chyba TTS','bad');line('TTS: '+e.error);};
  speechTimer=setTimeout(()=>{if(run!==voiceRun)return;clearVoice();state.voice.result='tts_timeout';tag('voice-status','TTS bez výsledku','wait');line('TTS: časový limit.');},15000);
  try{speechSynthesis.speak(u);}catch(e){clearVoice();state.voice.result='tts_error';tag('voice-status','Chyba TTS','bad');line(String(e));}
}
async function tone(){
  clearVoice();state.voice.confirmation=null;state.voice.result='tone_requested';tag('voice-status','Test tónu','wait');let ac;
  try{ac=new (window.AudioContext||window.webkitAudioContext)();await ac.resume();const osc=ac.createOscillator(),gain=ac.createGain();osc.frequency.value=660;gain.gain.value=.12;osc.connect(gain);gain.connect(ac.destination);osc.start();osc.stop(ac.currentTime+.45);osc.onended=()=>ac.close();state.voice.tone='started';state.voice.result='tone_started';$('voice-detail').textContent='Krátký tón 660 Hz. Pokud jsi jej slyšel, funguje přehrávání zvuku.';line('Tón: odeslán do reproduktoru (poslech ověř ručně).');}
  catch(e){if(ac)ac.close().catch(()=>{});state.voice.tone='error';state.voice.result='tone_error';line('Tón: '+e.message);}
}
function sample(){
  clearVoice();const run=voiceRun;state.voice.confirmation=null;state.voice.result='wav_requested';tag('voice-status','Přehrávám WAV','wait');
  const a=new Audio('czech.wav');activeAudio=a;
  const fail=()=>{if(run!==voiceRun)return;clearTimeout(speechTimer);state.voice.result='wav_error';if(activeAudio)activeAudio.pause();tag('voice-status','WAV nedostupný','wait');$('voice-detail').textContent='Vytvoř czech.wav podle návodu a obnov stránku.';line('WAV: soubor chybí nebo přehrávání selhalo.');};
  a.onended=()=>{if(run!==voiceRun)return;clearTimeout(speechTimer);state.voice.result='wav_ended';tag('voice-status','Potvrď poslech','wait');line('WAV: přehrávání dokončeno, potvrď sluchem.');};
  a.onerror=fail;speechTimer=setTimeout(fail,15000);try{const p=a.play();if(p)p.catch(fail);}catch(_){fail();}
}
function confirmVoice(heard){if(heard&&!/^(tts_|wav_)/.test(state.voice.result)){$('voice-detail').textContent='Nejdřív spusť české TTS nebo WAV, ne samotný tón.';return;}state.voice.confirmation={heardCzech:heard,source:state.voice.result};tag('voice-status',heard?'Čeština potvrzena':'Čeština nepotvrzena',heard?'ok':'bad');line('Poslech: uživatel '+(heard?'potvrdil':'nepotvrdil')+' českou řeč.');}
function report(){return JSON.stringify(state,null,2);}
$('refresh').onclick=inspect;$('mic').onclick=testMic;$('stop').onclick=()=>stopMic();$('speak').onclick=speak;$('tone').onclick=tone;$('sample').onclick=sample;$('heard').onclick=()=>confirmVoice(true);$('notheard').onclick=()=>confirmVoice(false);
if('PointerEvent'in window){$('touch').addEventListener('pointerdown',e=>touch(e.pointerType||'unknown'));}else{$('touch').addEventListener('touchstart',()=>touch('touch'),{passive:true});$('touch').addEventListener('click',()=>touch('click (typ neznámý)'));}
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(report());$('report-detail').textContent='Výsledky zkopírovány.';}catch(_){$('report-detail').textContent='Schránka není dostupná. Vyfoť obrazovku nebo zkus JSON.';}};
$('download').onclick=()=>{try{const url=URL.createObjectURL(new Blob([report()],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='nesthub-vysledky.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);$('report-detail').textContent='Stažení vyžádáno; Hub nemusí podporovat ukládání.';}catch(_){$('report-detail').textContent='Stažení není dostupné. Vyfoť obrazovku.';}};
if(window.speechSynthesis)window.speechSynthesis.addEventListener('voiceschanged',voiceList);
window.addEventListener('pagehide',()=>{stopMic('stránka ukončena');clearVoice();});
inspect();
