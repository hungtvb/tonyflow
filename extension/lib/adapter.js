(()=>{
 if(globalThis.__tonyflowAdapter)return;globalThis.__tonyflowAdapter=true;
 const query=s=>{try{return s?Array.from(document.querySelectorAll(s)):[]}catch{return []}};
 const visible=e=>!!(e?.isConnected&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');
 const edit=e=>visible(e)&&(e.isContentEditable||e.matches('textarea,input[type=text],input:not([type])'));
 const button=e=>visible(e)&&e.matches('button,[role=button],input[type=submit]');
 const enabled=e=>button(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!e.closest('[inert]');
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const label=e=>String(e.getAttribute('aria-label')||e.getAttribute('title')||e.innerText||'').trim();
 function only(s,p,name){const a=query(s).filter(p);if(a.length!==1)throw Error(name+' requires exactly one matching element; found '+a.length);return a[0]}
 function norm(s){return String(s??'').replace(/[\u200B\u200C\u200D\uFEFF]/g,'').replace(/\s+/g,' ').trim()}
 function value(e){if(e.matches('textarea,input'))return norm(e.value);const c=e.cloneNode(true);c.querySelectorAll('[contenteditable=false]').forEach(x=>x.remove());return norm(c.textContent)}
 function media(profile,kind){
   const result=[];
   for(const e of query(profile.result)){
     if(kind==='text'){const text=String(e.innerText||e.textContent||'').trim();if(text)result.push({kind:'text',key:'text:'+text,text});continue}
     for(const m of (e.matches('video,img,a[href]')?[e]:Array.from(e.querySelectorAll('video,img,a[href]')))){
       const url=m.currentSrc||m.src||m.href||'';if(!/^(https:|blob:)/.test(url))continue;
       const type=m.tagName==='VIDEO'?'video':m.tagName==='IMG'?'image':/\.(mp4|webm|mov)(\?|$)/i.test(url)?'video':/\.(png|jpe?g|webp|avif)(\?|$)/i.test(url)?'image':'';
       if(type!==kind)continue;if(m.tagName==='VIDEO'&&m.readyState<2)continue;if(m.tagName==='IMG'&&(!m.complete||m.naturalWidth<128||m.naturalHeight<128))continue;
       result.push({kind:type,key:type+':'+url,url});
     }
   }
   return [...new Map(result.map(r=>[r.key,r])).values()];
 }
 function inspect(p,k){
   let promptOK=false,submitOK=false,ready=false,resultValid=false,detail=[];
   try{only(p.prompt,edit,'Prompt');promptOK=true}catch(e){detail.push(e.message)}
   try{const b=only(p.submit,button,'Submit');submitOK=true;ready=enabled(b)}catch(e){detail.push(e.message)}
   try{if(p.result){document.querySelectorAll(p.result);resultValid=true}}catch{}
   return {promptOK,submitOK,ready,resultValid,detail,busy:query(p.busy).some(visible),error:query(p.error).filter(visible).map(label).filter(Boolean).join(' ').slice(0,1000),media:media(p,k),url:location.href,editorText:promptOK?value(only(p.prompt,edit,'Prompt')):''};
 }
 async function prefill(p,prompt){
   const e=only(p.prompt,edit,'Prompt');e.focus();
   if(e.matches('textarea,input')){
     const proto=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,prompt);
     e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:prompt}));e.dispatchEvent(new Event('change',{bubbles:true}));
   }else{
     const sel=getSelection(),range=document.createRange();range.selectNodeContents(e);sel.removeAllRanges();sel.addRange(range);
     if(!document.execCommand('insertText',false,prompt)){e.textContent=prompt;e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:prompt}))}
   }
   await wait(400);if(value(only(p.prompt,edit,'Prompt'))!==norm(prompt))throw Error('Prompt insertion was not confirmed. Nothing submitted.');return {ok:true};
 }
 async function upload(p,files){
   const input=only(p.file,e=>e.matches('input[type=file]'),'File input');
   if(files.length>1&&!input.multiple)throw Error('File input only accepts one file; upload manually');
   const dt=new DataTransfer();
   for(const f of files){const res=await fetch(f.data);const blob=await res.blob();dt.items.add(new File([blob],f.name,{type:f.type||blob.type}))}
   input.files=dt.files;input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));await wait(500);
   return {ok:true,requested:files.length,confirmation:'Check provider preview before sending'};
 }
 async function configure(profile,settings){
   const missing=[],verified=[];
   for(const [key,wanted] of Object.entries(settings||{})){
     if(!wanted)continue;const rule=profile.settings?.[key];
     if(!rule?.selector){missing.push(key+': configure manually');continue}
     try{
       const control=only(rule.selector,visible,key+' control');const target=norm(wanted);
       if(control.tagName==='SELECT'){
         const matches=Array.from(control.options).filter(o=>norm(o.textContent)===target||norm(o.value)===target);
         if(matches.length!==1)throw Error('Option match not unique');
         Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(control,matches[0].value);
         control.dispatchEvent(new Event('input',{bubbles:true}));control.dispatchEvent(new Event('change',{bubbles:true}));await wait(250);
         const actual=only(rule.selector,visible,key+' control');if(norm(actual.value)!==norm(matches[0].value))throw Error('Selected value not confirmed');
       }else{
         const current=norm(label(control));if(current===target){verified.push(key);continue}
         if(!button(control)||!enabled(control)||!rule.optionSelector)throw Error('Custom menu requires enabled control and optionSelector');
         control.click();await wait(200);
         const choices=query(rule.optionSelector).filter(e=>visible(e)&&norm(label(e))===target);
         if(choices.length!==1)throw Error('Option match not unique');
         choices[0].click();await wait(250);
         const after=only(rule.selector,visible,key+' control');if(norm(label(after))!==target)throw Error('Control label not confirmed');
       }verified.push(key);
     }catch(e){missing.push(key+': '+e.message);break;}
   }return {verified,missing};
 }
 function selectPattern(e,role){
   if(role==='result'&&e.matches('video,img'))return e.tagName.toLowerCase();
   for(const k of ['data-testid','aria-label','name','placeholder']){const x=e.getAttribute(k);if(!x)continue;const s=e.tagName.toLowerCase()+'['+k+'="'+CSS.escape(x)+'"]';if((role==='result'&&k==='data-testid')||query(s).length===1)return s;}
   if(e.id&&query('#'+CSS.escape(e.id)).length===1)return '#'+CSS.escape(e.id);
   const parts=[];for(let n=e;n&&n!==document.body;n=n.parentElement){const peers=Array.from(n.parentElement?.children||[]).filter(x=>x.tagName===n.tagName);parts.unshift(n.tagName.toLowerCase()+(peers.length>1?':nth-of-type('+(peers.indexOf(n)+1)+')':''));const s=parts.join(' > ');if(query(s).length===1)return s;}return 'body > '+parts.join(' > ');
 }
 let cancel;
 function pick(role){
   cancel?.();const box=document.createElement('div');box.style.cssText='position:fixed;z-index:2147483647;left:50%;top:16px;transform:translateX(-50%);background:#171d2a;color:white;border:2px solid #8bd9ff;border-radius:10px;padding:14px;font:14px system-ui;pointer-events:none';box.textContent='TonyFlow · chọn '+role+' · Esc để hủy';document.body.append(box);
   let last,old;
   const target=e=>role==='prompt'?e.closest('textarea,input,[contenteditable=true]'):role==='submit'?e.closest('button,[role=button],input[type=submit]'):e;
   const move=ev=>{if(last)last.style.outline=old;last=target(ev.target);if(last){old=last.style.outline;last.style.outline='3px solid #8bd9ff'}};
   const finish=()=>{if(last)last.style.outline=old;box.remove();document.removeEventListener('mousemove',move,true);document.removeEventListener('click',click,true);document.removeEventListener('keydown',key,true);cancel=null};
   const click=ev=>{ev.preventDefault();ev.stopImmediatePropagation();const e=target(ev.target);if(!e)return;const selector=selectPattern(e,role);finish();chrome.runtime.sendMessage({scope:'TF_PICK',role,selector}).catch(()=>{})};
   const key=ev=>{if(ev.key==='Escape')finish()};
   document.addEventListener('mousemove',move,true);document.addEventListener('click',click,true);document.addEventListener('keydown',key,true);cancel=finish;
 }
 chrome.runtime.onMessage.addListener((m,s,reply)=>{
   if(m.scope!=='TF_ADAPTER')return;
   (async()=>{
    const p=m.profile||{};
    if(m.action==='ping')return {ok:true,url:location.href};
    if(m.action==='inspect')return inspect(p,m.kind);
    if(m.action==='discover'){
      const editors=query('textarea,[contenteditable=true],input[type=text]').filter(edit);
      const buttons=query('button,[role=button],input[type=submit]').filter(button).filter(e=>/generate|create|send|submit|tạo|gửi|arrow_upward/i.test(label(e)));
      return {promptCandidates:editors.map(e=>({selector:selectPattern(e,'prompt'),label:label(e)})).slice(0,20),submitCandidates:buttons.map(e=>({selector:selectPattern(e,'submit'),label:label(e)})).slice(0,20)};
    }

    if(m.action==='prefill')return prefill(p,m.prompt);
    if(m.action==='upload')return upload(p,m.files);
    if(m.action==='configure')return configure(p,m.settings);
    if(m.action==='pick'){pick(m.role);return {ok:true}}
    if(m.action==='submit'){
      const e=only(p.prompt,edit,'Prompt'),b=only(p.submit,button,'Submit');
      const st=inspect(p,m.kind);if(value(e)!==norm(m.prompt)||!enabled(b)||st.busy||st.error)throw Error('Pre-submit validation failed; nothing clicked');
      const before=st.media;const previousUrl=location.href;b.click();
      await wait(500);const after=inspect(p,m.kind);
      return {ok:true,baseline:before,previousUrl,ack:after.busy||!after.ready||!after.editorText||after.media.some(r=>!before.some(o=>o.key===r.key))};
    }
    throw Error('Unknown adapter action');
   })().then(reply,e=>reply({error:e.message}));return true;
 });
})();
