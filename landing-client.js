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

  function copyValue(value,{legacyCopy,modernCopy,manual,success}){
    if(typeof value!=="string"||!value){manual();return Promise.resolve(false);}
    try{if(legacyCopy(value)===true){success();return Promise.resolve(true);}}catch{}
    let pending;
    try{pending=modernCopy(value);}catch{}
    if(pending&&typeof pending.then==="function"){
      return pending.then(()=>{success();return true;},()=>{manual();return false;});
    }
    manual();return Promise.resolve(false);
  }

  // Same code is used by offline Node tests; browser path is the only UI initializer.
  if(typeof module==="object"&&module.exports){module.exports={createController,commandValid,tokenValid,pairStatus,copyValue};return;}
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
  const heading=home?.querySelector("header h1");
  if(home&&heading){
    // One compact button at the existing top title; the controls live in a modal only.
    const opener=document.createElement("button");
    opener.type="button";opener.textContent="위젯 연결";opener.setAttribute("aria-haspopup","dialog");
    opener.setAttribute("aria-controls","life-os-pair-dialog");
    opener.style.cssText="flex:none;white-space:nowrap;font-size:11px;line-height:1.1;padding:7px 8px;border:1px solid var(--line);border-radius:10px;background:#ffffff09;color:#d4e9fa";
    const titleRow=document.createElement("div");
    titleRow.style.cssText="display:flex;align-items:center;gap:7px;flex-wrap:wrap";
    heading.before(titleRow);titleRow.append(heading,opener);

    const popup=document.createElement("dialog");
    popup.id="life-os-pair-dialog";popup.className="shell-guide";
    popup.setAttribute("aria-labelledby","life-os-pair-title");
    popup.style.cssText="box-sizing:border-box;padding:16px;max-width:calc(100% - 24px);max-height:calc(100dvh - 48px);overflow:auto";
    const top=document.createElement("header");
    const title=document.createElement("strong");title.id="life-os-pair-title";title.textContent="위젯 연결 설정";
    const close=document.createElement("button");close.type="button";close.textContent="닫기";
    close.setAttribute("aria-label","위젯 연결 설정 닫기");
    close.style.cssText="border:1px solid var(--line);border-radius:10px;padding:6px 12px;color:white;background:#ffffff09;font-size:13px";
    top.append(title,close);
    const status=document.createElement("p");status.setAttribute("role","status");
    const note=document.createElement("small");note.textContent="위젯 키는 이 아이폰의 Scriptable에만 붙여넣으세요. Muse에는 등록용 해시만 전달합니다.";
    const feedback=document.createElement("p");feedback.setAttribute("role","status");feedback.setAttribute("aria-live","polite");
    const button=(text,fn)=>{
      const b=document.createElement("button");b.type="button";b.className="btn";b.textContent=text;
      b.addEventListener("click",fn);popup.append(b);return b;
    };
    popup.append(top,status,note);
    let digest=null,copyEpoch=0,lastValue="",lastWhat="";
    async function updateDigest(){
      const t=getToken();digest=null;updatePair();
      if(!tokenValid(t))return;
      const a=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(t));
      if(getToken()===t)digest=Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,"0")).join("");
      updatePair();
    }
    const create=button("연결 키 만들기",async()=>{
      if(tokenValid(getToken()))return;
      const raw=crypto.getRandomValues(new Uint8Array(32));
      const key=btoa(String.fromCharCode(...raw)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
      if(!storage.set(TOKEN_KEY,key)){feedback.textContent="이 기기에 키를 저장하지 못했어요.";return;}
      block();await updateDigest().catch(()=>{});updatePair();
    });
    const copyRaw=button("위젯 연결 키 복사",()=>copy(getToken(),"위젯 연결 키"));
    const copyDigest=button("Muse 등록용 해시 복사",()=>copy(digest,"등록용 해시"));
    const retry=button("등록 완료 · 연결 재확인",()=>{
      if(!tokenValid(getToken()))return;
      blockedMemory=false;connectionStatus="unknown";storage.remove(BLOCK_KEY);updatePair();schedule(true);
    });
    const clear=button("이 기기 연결 해제",()=>{
      if(!confirm("이 기기의 위젯 연결 키를 삭제할까요? 재연결 시 새 등록이 필요합니다."))return;
      stop();storage.remove(TOKEN_KEY);storage.remove(BLOCK_KEY);digest=null;blockedMemory=false;connectionStatus="unknown";clearCopy();updatePair();
    });
    clear.classList.add("gray");
    popup.append(feedback);
    const setHidden=(element,hidden)=>{element.hidden=hidden;element.style.display=hidden?"none":"";};
    const manualBox=document.createElement("div");setHidden(manualBox,true);
    const field=document.createElement("textarea");field.readOnly=true;field.rows=2;
    field.setAttribute("aria-label","복사할 값");field.setAttribute("autocomplete","off");field.setAttribute("autocapitalize","off");field.spellcheck=false;
    field.style.cssText="font-size:16px;width:100%;box-sizing:border-box;-webkit-user-select:text;user-select:text;overflow-wrap:anywhere";
    const manualHint=document.createElement("small");manualHint.textContent="아래 값을 길게 누른 뒤 ‘복사’를 선택하세요. 위젯 연결 키는 다른 사람에게 보내지 마세요.";
    manualBox.append(manualHint,field);popup.append(manualBox);
    const manualButton=button("직접 선택해서 복사",()=>{if(lastValue)showManual(lastValue,lastWhat);});
    manualButton.classList.add("gray");setHidden(manualButton,true);
    function selectField(value){
      setHidden(manualBox,false);field.value=value;
      try{field.focus({preventScroll:true});}catch{field.focus();}
      try{field.select();field.setSelectionRange(0,value.length);}catch{}
    }
    function hideField(){field.value="";setHidden(manualBox,true);field.blur();}
    function showManual(value,what){
      if(!value)return;
      selectField(value);feedback.textContent=what+"을 길게 눌러 ‘복사’를 선택하세요.";
      setHidden(manualButton,false);
    }
    function clearCopy(){
      copyEpoch++;lastValue="";lastWhat="";hideField();setHidden(manualButton,true);feedback.textContent="";
    }
    function copy(value,what){
      clearCopy();
      if(!value){feedback.textContent="아직 준비 중이에요. 잠시 후 다시 눌러 주세요.";return;}
      const version=copyEpoch;
      lastValue=value;lastWhat=what;
      const current=()=>version===copyEpoch&&popup.open;
      // Legacy copy and modern Clipboard request are initiated directly from the button click.
      // The visible read-only fallback stays local and is cleared on close or backgrounding.
      copyValue(value,{
        legacyCopy:v=>{
          selectField(v);
          return typeof document.execCommand==="function"&&document.execCommand("copy");
        },
        modernCopy:v=>navigator.clipboard?.writeText(v),
        success:()=>{
          if(!current())return;hideField();setHidden(manualButton,false);
          feedback.textContent=what+" 복사됨. 붙여넣기가 안 되면 ‘직접 선택해서 복사’를 눌러 주세요.";
        },
        manual:()=>{if(current())showManual(value,what);}
      });
    }
    updatePair=()=>{
      const has=tokenValid(getToken());setHidden(create,has);
      for(const b of [copyRaw,copyDigest,retry,clear])setHidden(b,!has);
      copyDigest.disabled=!digest;
      status.textContent=pairStatus(has,isBlocked(),connectionStatus);
    };
    opener.addEventListener("click",()=>{clearCopy();updatePair();updateDigest().catch(()=>{feedback.textContent="등록용 해시를 준비하지 못했어요. 다시 열어 주세요.";});popup.showModal();});
    close.addEventListener("click",()=>popup.close());
    popup.addEventListener("click",event=>{
      if(event.target!==popup)return;
      const r=popup.getBoundingClientRect();
      if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)popup.close();
    });
    popup.addEventListener("close",()=>{clearCopy();opener.focus();});
    document.addEventListener("visibilitychange",()=>{if(document.hidden)clearCopy();});
    updatePair();updateDigest().catch(()=>{});document.body.append(popup);
  }
  schedule();
})();
