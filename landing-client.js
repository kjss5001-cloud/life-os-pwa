/* Life OS standalone landing controller. No credential in source. */
(function () {
  "use strict";
  const TTL=20000, MAX_ATTEMPTS=4, GAP=400, TIMEOUT=1500;
  const ENDPOINT="https://life-os-relay.life-os-hj.workers.dev";
  const TOKEN_KEY="life-os.landing.capability.v1", BLOCK_KEY="life-os.landing.blocked.v1";
  const tokenValid=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{43}$/.test(x);
  const commandValid=(c,now)=>c&&typeof c==="object"&&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c.id||"")&&
    (c.tab==="home"||c.tab==="auto")&&Number.isSafeInteger(c.issuedAt)&&
    Number.isSafeInteger(c.expiresAt)&&c.expiresAt-c.issuedAt===TTL&&
    c.issuedAt<=now+5000&&c.expiresAt>now;

  function createController({getToken,isBlocked,block,visible,post,land,onVerified=()=>{},onUnavailable=()=>{},now=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms))}) {
    let epoch=0, job=null, abort=null, manualAt=-Infinity, lastStart=-Infinity;
    function stop(){
      epoch++;
      const oldAbort=abort;
      job=null;
      abort=null;
      oldAbort?.abort();
    }
    function manual(){manualAt=now();stop();}
    async function start({force=false}={}) {
      if(job) return job;
      const token=getToken();
      if(!tokenValid(token)||isBlocked()||!visible()||(!force&&now()-lastStart<1500))return;
      lastStart=now();
      const version=++epoch;
      const allowed=()=>version===epoch&&visible()&&!isBlocked()&&getToken()===token;
      const run=async()=>{
        for(let i=0;i<MAX_ATTEMPTS&&allowed();i++){
          if(i){await wait(GAP);if(!allowed())break;}
          const requestAbort=new AbortController();abort=requestAbort;
          try {
            const peek=await post("peek",{},token,requestAbort.signal);
            if(!allowed())return;
            const c=peek?.command;
            if(c!==null&&!commandValid(c,now())){onUnavailable();continue;}
            onVerified();
            if(c===null)continue;
            // A command predating manual input is cancelled, never used to override it.
            const cancelled=c.issuedAt<=manualAt;
            const ack=await post("ack",{id:c.id},token,requestAbort.signal);
            if(!allowed())return;
            if(ack.ok===true&&ack.matched===true){
              if(!cancelled&&commandValid(c,now())&&c.issuedAt>manualAt)land(c.tab);
              return; // Claim once; no retries of a successfully claimed command.
            }
          } catch(e) {
            if(!allowed())return;
            if(e?.status===401){block();return;}
            onUnavailable();
            if(e?.status===429)return;
          } finally {if(abort===requestAbort)abort=null;}
        }
      };
      const current=run().finally(()=>{if(job===current)job=null;});
      job=current;
      return current;
    }
    return {start,stop,manual};
  }

  function pairStatus(has,blocked,connection){
    if(!has)return "아직 연결하지 않았어요.";
    if(blocked)return "등록용 해시 전달 후 연결 재확인을 눌러 주세요. 이미 등록했다면 키를 확인해 주세요.";
    if(connection==="verified")return "서버 등록 확인됨 · 실제 탭 이동은 홈 화면에서 테스트해 주세요.";
    if(connection==="unavailable")return "키는 저장됐지만 서버 연결을 확인하지 못했어요.";
    return "이 기기에 키 저장됨 · 서버 확인 전.";
  }

  // Same code is used by offline Node tests; browser path is the only UI initializer.
  if(typeof module==="object"&&module.exports){module.exports={createController,commandValid,tokenValid,pairStatus};return;}
  if(location.origin!=="https://kjss5001-cloud.github.io"||
     !(navigator.standalone===true||matchMedia("(display-mode: standalone)").matches))return;
  if(typeof goTab!=="function")return;
  const storage={get:k=>{try{return localStorage.getItem(k)}catch{return null}},
    set:(k,v)=>{try{localStorage.setItem(k,v);return true}catch{return false}},
    remove:k=>{try{localStorage.removeItem(k)}catch{}}};
  let blockedMemory=false, connectionStatus="unknown";
  const getToken=()=>storage.get(TOKEN_KEY);
  const isBlocked=()=>blockedMemory||storage.get(BLOCK_KEY)==="1";
  let updatePair=()=>{};
  const block=()=>{blockedMemory=true;connectionStatus="unknown";storage.set(BLOCK_KEY,"1");updatePair();};
  const onVerified=()=>{connectionStatus="verified";updatePair();};
  const onUnavailable=()=>{connectionStatus="unavailable";updatePair();};
  async function post(part,body,token,signal){
    const controller=new AbortController();
    const abort=()=>controller.abort();
    signal.addEventListener("abort",abort,{once:true});
    if(signal.aborted)abort();
    const timer=setTimeout(abort,TIMEOUT);
    try {
      const response=await fetch(ENDPOINT+"/landing/"+part,{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
        body:JSON.stringify(body),cache:"no-store",credentials:"omit",redirect:"error",signal:controller.signal
      });
      if(!response.ok){const e=new Error("landing request failed");e.status=response.status;throw e;}
      return await response.json();
    } finally{clearTimeout(timer);signal.removeEventListener("abort",abort);}
  }
  const controller=createController({getToken,isBlocked,block,visible:()=>!document.hidden,post,land:tab=>goTab(tab),onVerified,onUnavailable});
  let pending=null,pendingForce=false;
  function schedule(force=false){
    if(document.hidden)return;
    pendingForce=pendingForce||force;
    if(pending!==null)return;
    pending=setTimeout(()=>{
      const forceNow=pendingForce;pendingForce=false;pending=null;
      controller.start({force:forceNow});
    },120);
  }
  function clearPending(){
    if(pending!==null){clearTimeout(pending);pending=null;}
    pendingForce=false;
  }
  function stop(){clearPending();controller.stop();}
  function manual(event){
    if(!event.isTrusted)return;
    clearPending();controller.manual();
  }
  document.addEventListener("pointerdown",manual,true);
  document.addEventListener("keydown",manual,true);
  document.addEventListener("click",manual,true);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();else schedule(true);});
  window.addEventListener("focus",()=>schedule());
  window.addEventListener("pageshow",()=>schedule());

  const home=document.getElementById("view-home");
  if(home){
    const details=document.createElement("details");
    details.className="card";
    const summary=document.createElement("summary");summary.textContent="위젯 연결 설정";
    const status=document.createElement("p");status.setAttribute("role","status");
    const note=document.createElement("small");note.textContent="연결 키는 이 기기에서만 복사하세요. Muse에는 등록용 해시만 전달합니다.";
    const button=(text,fn)=>{
      const b=document.createElement("button");b.type="button";b.className="btn";b.textContent=text;
      b.addEventListener("click",fn);details.append(b);return b;
    };
    details.append(summary,status,note);
    let digest=null;
    async function updateDigest(){
      const t=getToken();digest=null;
      if(!tokenValid(t))return;
      const a=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t));
      if(getToken()===t)digest=Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,"0")).join("");
    }
    const create=button("연결 키 만들기",async()=>{
      if(tokenValid(getToken()))return;
      const raw=crypto.getRandomValues(new Uint8Array(32));
      const key=btoa(String.fromCharCode(...raw)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
      if(!storage.set(TOKEN_KEY,key)){status.textContent="이 기기에 키를 저장하지 못했어요.";return;}
      block();await updateDigest().catch(()=>{});updatePair();
    });
    async function copy(value,what){
      if(!value)return;
      try{await navigator.clipboard.writeText(value);status.textContent=what+" 복사됨";}
      catch{status.textContent="복사할 수 없어요. 홈 화면 웹앱에서 다시 시도해 주세요.";}
    }
    const copyRaw=button("위젯 연결 키 복사 (이 기기용)",()=>copy(getToken(),"연결 키"));
    const copyDigest=button("Muse 등록용 해시 복사",()=>copy(digest,"등록용 해시"));
    const retry=button("등록 완료 · 연결 재확인",()=>{
      if(!tokenValid(getToken()))return;
      blockedMemory=false;connectionStatus="unknown";storage.remove(BLOCK_KEY);updatePair();schedule(true);
    });
    const clear=button("이 기기 연결 해제",()=>{
      if(!confirm("이 기기의 위젯 연결 키를 삭제할까요? 재연결 시 새 등록이 필요합니다."))return;
      stop();storage.remove(TOKEN_KEY);storage.remove(BLOCK_KEY);digest=null;blockedMemory=false;connectionStatus="unknown";updatePair();
    });
    updatePair=()=>{
      const has=tokenValid(getToken());create.hidden=has;
      for(const b of [copyRaw,copyDigest,retry,clear])b.hidden=!has;
      status.textContent=pairStatus(has,isBlocked(),connectionStatus);
    };
    updatePair();updateDigest().catch(()=>{});home.append(details);
  }
  schedule();
})();
