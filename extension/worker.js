importScripts('lib/core.js','lib/assets.js');
const T=TF, A=TFAssets, KEY='tonyflow.state.v1';
let state, serial=Promise.resolve(), bridgeAt=0;
const lock=fn=>{const next=serial.then(fn,fn);serial=next.catch(()=>{});return next};
async function load(){
 if(state)return state;
 const raw=(await chrome.storage.local.get(KEY))[KEY];
 state={...T.newState(),...(raw||{}),settings:{...T.newState().settings,...raw?.settings}};
 T.recover(state);await save();return state;
}
const save=()=>chrome.storage.local.set({[KEY]:state});
const log=(message,jobId=null,level='info')=>{state.log.push({ts:Date.now(),message:T.clip(message,1500),jobId,level});state.log=state.log.slice(-500)};
const change=(j,status,error='')=>{j.status=status;j.updatedAt=Date.now();j.error=error;log(j.title+': '+status+(error?' — '+error:''),j.id,status==='review'||status==='failed'?'warn':'info')};
const getJob=id=>{const j=state.jobs.find(x=>x.id===id);if(!j)throw Error('Job not found');return j};
const profileFor=(j)=>state.profiles[j.provider]?.[j.kind]||{};
async function adapter(tabId,provider,action,payload={}){
 const tab=await chrome.tabs.get(tabId);
 if(T.providerFor(tab.url)!==provider)throw Error('Bound tab is no longer on '+provider);
 if(action==='ping'||action==='inspect'||action==='discover'||action==='pick'){
   try{const r=await chrome.tabs.sendMessage(tabId,{scope:'TF_ADAPTER',action:'ping'});if(!r?.ok)throw Error('missing')}
   catch{await chrome.scripting.executeScript({target:{tabId},files:['lib/adapter.js']})}
 }
 const r=await chrome.tabs.sendMessage(tabId,{scope:'TF_ADAPTER',action,...payload});
 if(!r||r.error)throw Error(r?.error||'Provider adapter unavailable');
 return r;
}
async function download(j,index){
 const r=j.results[index];if(!r||!T.validResultUrl(r.url))throw Error('No downloadable HTTPS URL (use provider download for blob/stream/text)');
 const id=await chrome.downloads.download({url:r.url,filename:T.filename(j.project||state.project,j,index,r),conflictAction:'uniquify',saveAs:false});
 r.downloadId=id;r.downloadState='requested';log('Download requested #'+id,j.id);await save();return id;
}
async function upstreamFiles(j){
 const files=[];let total=0;
 for(const id of j.inputFrom||[]){
   const parent=getJob(id);
   for(const r of parent.results.filter(r=>r.kind==='image'||r.kind==='video')){
     if(!T.allowedMediaHost(r.url))throw Error('Upstream URL unavailable or outside approved hosts');
     const origin=new URL(r.url).origin+'/*';if(!await chrome.permissions.contains({origins:[origin]}))throw Error('Media host permission not granted');
     const res=await fetch(r.url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});if(!res.ok)throw Error('Upstream media unavailable');
     const type=res.headers.get('content-type')||'';if(!type.startsWith(r.kind+'/'))throw Error('Upstream output is not expected media');
     const max=12*1024*1024;if(Number(res.headers.get('content-length'))+total>max)throw Error('Auto handoff limited to 12 MB');
     const chunks=[];const reader=res.body.getReader();try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();throw Error('Auto handoff exceeds 12 MB');}chunks.push(value)}}finally{reader.releaseLock()}
     const blob=new Blob(chunks,{type});files.push({name:T.safe(parent.title)+'-'+files.length+'.'+type.split('/')[1].split(';')[0],type,data:await A.toDataURL(blob)});
   }
 }return files;
}
async function prepare(j){
 const b=state.bindings[j.provider];if(!b?.tabId)return;
 const p=profileFor(j);const prompt=T.interpolate(j,state.jobs);
 if(/\{\{[\w.-]+\.text\}\}/.test(prompt)){change(j,'failed','Unresolved workflow text input');return}
 j.dispatch={tabId:b.tabId,profile:{...p},prompt,baseline:[],projectUrl:null,startedAt:Date.now(),attemptId:T.uid(),stableKey:'',stableSince:0,ack:false};
 j.attempt++;change(j,'preparing');await save();
 try{
   const st=await adapter(b.tabId,j.provider,'inspect',{profile:p,kind:j.kind});
   if(!st.promptOK||!st.submitOK||!st.resultValid)throw Error('Calibrate prompt, submit and result selectors first');
   if(st.busy||st.error)throw Error('Provider already busy or displaying an error');
   j.dispatch.projectUrl=st.url;
   const configured=await adapter(b.tabId,j.provider,'configure',{profile:p,settings:{model:j.model,mode:j.mode,ratio:j.ratio,duration:j.duration,outputs:j.outputs!==1?String(j.outputs):''}});
   // Settings may change the composer, so fill prompt only after configuring.
   await adapter(b.tabId,j.provider,'prefill',{profile:p,prompt});
   let attachNote=configured.missing.join('; ');
   if((j.refs.length||j.inputFrom?.length)&&p.file){
     try{let size=0;const files=[];for(const id of j.refs){const v=await A.get(id);if(!v?.blob)throw Error('Missing asset: '+id);size+=v.blob.size;if(size>12*1024*1024)throw Error('Automatic attachment limited to 12 MB total; attach manually');files.push({name:v.name,type:v.blob.type,data:await A.toDataURL(v.blob)})}
       if(j.inputFrom?.length&&state.settings.autoHandoff){const upstream=await upstreamFiles(j);files.push(...upstream)}
       if(files.reduce((n,f)=>n+f.data.length,0)>17*1024*1024)throw Error('Attachments exceed automatic transfer limit');
       if(files.length){await adapter(b.tabId,j.provider,'upload',{profile:p,files});attachNote=[attachNote,'Attachment requested; check actual previews.'].filter(Boolean).join('\n')}
     }catch(e){attachNote=[attachNote,'Attach manually: '+e.message].filter(Boolean).join('\n')}
   }
   const needsConfirm=state.settings.confirm||j.refs.length||j.refNotes||configured.missing.length||j.inputFrom?.length;
   if(needsConfirm){change(j,'awaiting',attachNote||'Confirm provider settings, references and credit usage before submission.');await save();return}
   await dispatch(j);
 }catch(e){change(j,'review',e.message);state.run=false;await save()}
}
async function dispatch(j){
 const d=j.dispatch;if(!d)throw Error('Prepare job first');
 const st=await adapter(d.tabId,j.provider,'inspect',{profile:d.profile,kind:j.kind});
 if(st.url!==d.projectUrl||st.busy||st.error||!st.ready)throw Error('Provider project changed, busy, or not ready');
 d.baseline=st.media;d.startedAt=Date.now();
 change(j,'submitting');await save(); // durable before click: never blindly resubmit after worker restart
 try{
   const result=await adapter(d.tabId,j.provider,'submit',{profile:d.profile,kind:j.kind,prompt:d.prompt});
   d.baseline=result.baseline;d.ack=result.ack;
   change(j,'running');await save();
 }catch(e){change(j,'review','Submission outcome uncertain: '+e.message);state.run=false;await save()}
}
async function monitor(j){
 const d=j.dispatch;
 try{
   const st=await adapter(d.tabId,j.provider,'inspect',{profile:d.profile,kind:j.kind});
   if(st.url!==d.projectUrl)throw Error('Project or page changed during generation; inspect provider');
   if(st.error)throw Error('Provider reported: '+st.error);
   if(!d.ack&&(st.busy||!st.ready||!st.editorText))d.ack=true;
   const next=T.candidateResults(d.baseline,st.media,j.kind);
   if(next.length>j.outputs){j.results=next;throw Error('More results than expected; verify ownership before continuing')}
   if(next.length===j.outputs){
     const key=next.map(r=>r.key).sort().join('|');
     if(d.stableKey!==key){d.stableKey=key;d.stableSince=Date.now()}
     const stableFor=j.kind==='text'?15000:6000;
     if(!st.busy&&Date.now()-d.stableSince>=stableFor){
       j.results=next;
       change(j,'done');state.lastRunAt=Date.now();await save();
       if(state.settings.download)for(let i=0;i<next.length;i++){if(T.validResultUrl(next[i].url))try{await download(j,i)}catch(e){log('Download needs attention: '+e.message,j.id,'warn')}}
       if(state.settings.notification)chrome.notifications.create({type:'basic',iconUrl:'icons/128.png',title:'TonyFlow',message:j.title+' completed'}).catch(()=>{});
       return;
     }
   }else d.stableKey='';
   if(Date.now()-d.startedAt>state.settings.timeout*60000)throw Error('Timed out. Provider might still be generating; inspect before retry.');
 }catch(e){change(j,'review',e.message);state.run=false}
 await save();
}
async function tick(){
 await load();
 for(const j of state.jobs.filter(j=>j.status==='running'))await monitor(j);
 if(state.run&&Date.now()-state.lastRunAt>=state.settings.delay*1000){
   for(const j of T.eligible(state.jobs,state.bindings,state.settings.concurrency,state.runScope)){if(!state.run)break;await prepare(j)}
   if(!state.jobs.some(j=>(!state.runScope||!j.project||j.project===state.runScope)&&(j.status==='queued'||T.inFlight(j.status))))state.run=false;
 }
 await save();
}
async function bridge(){
 if(!state.settings.bridge||!state.settings.bridgeToken||Date.now()-bridgeAt<5000)return;
 bridgeAt=Date.now();
 try{
   const base='http://127.0.0.1:'+state.settings.bridgePort;
   const headers={'Authorization':'Bearer '+state.settings.bridgeToken,'Content-Type':'application/json'};
   const r=await fetch(base+'/extension/poll',{headers,signal:AbortSignal.timeout(4000)});if(!r.ok)throw Error('Bridge '+r.status);
   const data=await r.json();state.bridgeResults??={};for(const cmd of data.commands||[]){
     let response=state.bridgeResults[cmd.id];
     // Only enqueue/read; the user retains control of starting the queue.
     try{if(response!==undefined){}else if(cmd.type==='enqueue'){if(state.jobs.length>1800)throw Error('Queue size limit');const j=T.makeJob(cmd.args);j.project=state.project;j.refNotes=[j.refNotes,'MCP imported job: confirm on provider.'].filter(Boolean).join('\n');state.jobs.push(j);response={id:j.id,status:j.status};log('MCP enqueued '+j.title)}
      else if(cmd.type==='status'){response={run:state.run,jobs:state.jobs.map(j=>({id:j.id,title:j.title,provider:j.provider,status:j.status,error:j.error}))}}
      else if(cmd.type==='workflows'){response={workflows:state.workflows.map(w=>({id:w.id,name:w.name,nodes:w.nodes.map(n=>({key:n.key,title:n.title,provider:n.provider,kind:n.kind}))}))}}
      else if(cmd.type==='queueWorkflow'){const wf=state.workflows.find(w=>w.id===cmd.args.id);if(!wf)throw Error('Workflow not found');const jobs=T.instantiate(wf.nodes,state.project);if(state.jobs.length+jobs.length>2000)throw Error('Queue limit');for(const j of jobs)j.refNotes=[j.refNotes,'MCP queued workflow: confirm on provider.'].filter(Boolean).join('\n');state.jobs.push(...jobs);response={ids:jobs.map(j=>j.id),status:'queued'}}
      else if(cmd.type==='assets'){response={assets:state.assets.map(({id,name,type,size,album})=>({id,name,type,size,album}))}}
      else throw Error('Unsupported bridge command');
     }catch(e){response={error:e.message}}
     state.bridgeResults[cmd.id]=response;const keys=Object.keys(state.bridgeResults);for(const k of keys.slice(0,-500))delete state.bridgeResults[k];await save();
     await fetch(base+'/extension/result',{method:'POST',headers,body:JSON.stringify({id:cmd.id,response}),signal:AbortSignal.timeout(4000)});
   }
 }catch(e){/* bridge can be offline; do not block provider automation */}
}
async function action(m,sender){
 await load();const a=m.action,d=m.data||{};
 if(a==='state')return state;
 if(a==='tick'){await tick();await bridge();return state}
 if(a==='project'){state.project=T.clip(d.name,100)||'TonyFlow Studio';state.projects??=[];if(!state.projects.includes(state.project))state.projects.push(state.project)}
 else if(a==='archiveImport'){
  const archive=d.archive;if(!archive||archive.format!=='tonyflow-project-v1')throw Error('Invalid archive');
  if(!Array.isArray(archive.jobs)||archive.jobs.length>200||!Array.isArray(archive.workflows)||archive.workflows.length>100||!Array.isArray(archive.prompts)||archive.prompts.length>200)throw Error('Archive exceeds limits');
  const project=T.clip(archive.project,100)||state.project;const jobs=archive.jobs.map((j,i)=>T.makeJob({...j,project,refs:(j.refs||[]).filter(id=>state.assets.some(a=>a.id===id))},i));
  const workflows=archive.workflows.map(w=>{T.instantiate(w.nodes,project);return {id:T.uid(),name:T.clip(w.name,100),nodes:w.nodes}});const prompts=archive.prompts.map(p=>({id:T.uid(),name:T.clip(p.name,100),prompt:T.clip(p.prompt),provider:T.providers.includes(p.provider)?p.provider:'flow',kind:['image','video','text'].includes(p.kind)?p.kind:'video'})).filter(p=>p.prompt);
  if(state.jobs.length+jobs.length>2000)throw Error('Queue limit');state.project=project;state.projects??=[];if(!state.projects.includes(project))state.projects.push(project);state.jobs.push(...jobs);state.workflows.push(...workflows);state.prompts.push(...prompts);
 }
 else if(a==='settings'){
  const p=d.settings||{},old=state.settings;
  state.settings={...old,concurrency:T.integer(p.concurrency,1,3,old.concurrency),timeout:T.integer(p.timeout,1,60,old.timeout),delay:T.integer(p.delay,3,300,old.delay),confirm:p.confirm===undefined?old.confirm:!!p.confirm,download:p.download===undefined?old.download:!!p.download,notification:p.notification===undefined?old.notification:!!p.notification,autoHandoff:p.autoHandoff===undefined?old.autoHandoff:!!p.autoHandoff,bridge:p.bridge===undefined?old.bridge:!!p.bridge,bridgeToken:p.bridgeToken===undefined?old.bridgeToken:T.clip(p.bridgeToken,128),bridgePort:T.integer(p.bridgePort,1024,65535,old.bridgePort)}
 }
 else if(a==='bind'){
   const tab=await chrome.tabs.get(d.tabId),provider=T.providerFor(tab.url);if(!provider||provider!==d.provider)throw Error('Select a matching provider tab');
   if(!T.canBind(state,provider,tab.id))throw Error('Cannot change tab while jobs active');
   await adapter(tab.id,provider,'ping');state.bindings[provider]={tabId:tab.id,url:tab.url,title:tab.title};
 }
 else if(a==='profile'){
   if(!T.providers.includes(d.provider)||!['video','image','text'].includes(d.kind))throw Error('Invalid profile');
   if(state.jobs.some(j=>j.provider===d.provider&&T.inFlight(j.status)))throw Error('Wait until current job completes');
   const p={};for(const k of ['prompt','submit','result','busy','error','file'])p[k]=T.clip(d.profile?.[k],1000);
   p.settings={};for(const k of ['model','mode','ratio','duration','outputs']){const r=d.profile?.settings?.[k];if(r?.selector)p.settings[k]={selector:T.clip(r.selector,1000),optionSelector:T.clip(r.optionSelector,1000)}}
   state.profiles[d.provider]??={};state.profiles[d.provider][d.kind]=p;
 }
 else if(a==='pick'){
   if(!['prompt','submit','result','busy','error'].includes(d.role))throw Error('Invalid picker');
   const b=state.bindings[d.provider];if(!b)throw Error('Bind tab first');
   if(state.jobs.some(j=>j.provider===d.provider&&T.inFlight(j.status)))throw Error('Wait until current job completes');
   b.pick={kind:d.kind,role:d.role};await save();await adapter(b.tabId,d.provider,'pick',{role:d.role});
 }
 else if(a==='discover'){const b=state.bindings[d.provider];if(!b)throw Error('Bind tab first');return adapter(b.tabId,d.provider,'discover',{kind:d.kind});}
 else if(a==='inspect'){
   const b=state.bindings[d.provider];if(!b)throw Error('Bind tab first');
   return adapter(b.tabId,d.provider,'inspect',{profile:state.profiles[d.provider]?.[d.kind]||{},kind:d.kind});
 }
 else if(a==='add'){
   if(state.jobs.length>=2000)throw Error('Queue limit');
   state.jobs.push(T.makeJob({...d.job,project:d.job.project||state.project},state.jobs.length));
 }
 else if(a==='updateJob'){
   const j=getJob(d.id);if(j.status!=='queued')throw Error('Only queued jobs editable');const replacement=T.makeJob({...j,...d.job},0);Object.assign(j,replacement,{id:j.id,depends:j.depends,inputFrom:j.inputFrom,nodeKey:j.nodeKey,createdAt:j.createdAt,attempt:j.attempt});
 }
 else if(a==='move'){
   const i=state.jobs.findIndex(j=>j.id===d.id),n=i+(d.direction==='up'?-1:1);if(i>=0&&n>=0&&n<state.jobs.length&&state.jobs[i].status==='queued'&&state.jobs[n].status==='queued'){[state.jobs[i],state.jobs[n]]=[state.jobs[n],state.jobs[i]]}
 }
 else if(a==='batch'){
   const jobs=T.parseBatch(d.text,{...d.defaults,project:state.project});if(state.jobs.length+jobs.length>2000)throw Error('Queue limit');state.jobs.push(...jobs);
 }
 else if(a==='workflowSave'){
   T.workflowValidate(d.nodes);T.instantiate(d.nodes,state.project);const wf={id:d.id||T.uid(),name:T.clip(d.name,100)||'Workflow',nodes:d.nodes};state.workflows=state.workflows.filter(x=>x.id!==wf.id);state.workflows.push(wf)
 }
 else if(a==='workflowRun'){
   const wf=state.workflows.find(x=>x.id===d.id);if(!wf)throw Error('Workflow not found');const jobs=T.instantiate(wf.nodes,state.project);if(state.jobs.length+jobs.length>2000)throw Error('Queue limit');state.jobs.push(...jobs);log('Workflow queued: '+wf.name)
 }
 else if(a==='workflowDelete'){state.workflows=state.workflows.filter(x=>x.id!==d.id)}
 else if(a==='templateSave'){const item={id:d.id||T.uid(),name:T.clip(d.name,100)||'Prompt',prompt:T.clip(d.prompt),provider:T.providers.includes(d.provider)?d.provider:'flow',kind:d.kind};if(!item.prompt)throw Error('Prompt required');state.prompts=state.prompts.filter(x=>x.id!==item.id);state.prompts.push(item)}
 else if(a==='templateDelete'){state.prompts=state.prompts.filter(x=>x.id!==d.id)}
 else if(a==='assetRegister'){if(!d.asset?.id||!d.asset.name)throw Error('Asset metadata missing');const v=await A.get(d.asset.id);if(!v?.blob)throw Error('Asset not stored');state.assets.push({id:v.id,name:v.name,type:v.blob.type,size:v.blob.size,album:T.clip(d.asset.album,100)||'General',createdAt:Date.now()})}
 else if(a==='assetDelete'){if(state.jobs.some(j=>T.inFlight(j.status)&&j.refs.includes(d.id)))throw Error('Asset used by active job');state.assets=state.assets.filter(x=>x.id!==d.id);await A.remove(d.id)}
 else if(a==='start'){const scope=d.allProjects?null:state.project;if(!state.jobs.some(j=>j.status==='queued'&&(!scope||!j.project||j.project===scope)))throw Error('No queued jobs');state.run=true;state.runScope=scope;log('Queue started: '+(scope||'all projects'));await save();await tick()}
 else if(a==='pause'){state.run=false;log('Scheduling paused; submitted jobs remain monitored')}
 else if(a==='confirm'){const j=getJob(d.id);if(j.status!=='awaiting')throw Error('Job not waiting for confirmation');await dispatch(j).catch(e=>{change(j,'awaiting',e.message)});await save()}
 else if(a==='cancelPrep'){const j=getJob(d.id);if(j.status!=='awaiting')throw Error('Not awaiting');change(j,'queued');j.dispatch=null;state.run=false}
 else if(a==='retry'){const j=getJob(d.id);if(!['review','failed','skipped','done'].includes(j.status)||!d.confirmed)throw Error('Explicit confirmation required');change(j,'queued');j.dispatch=null;j.results=[]}
 else if(a==='skip'){const j=getJob(d.id);if(!['queued','review','failed'].includes(j.status))throw Error('Cannot skip active job');change(j,'skipped')}
 else if(a==='markDone'){const j=getJob(d.id);if(j.status!=='review'||!d.confirmed)throw Error('Review confirmation required');change(j,'done');}
 else if(a==='delete'){const j=getJob(d.id);if(T.inFlight(j.status)||state.jobs.some(x=>x.depends.includes(j.id)))throw Error('Cannot delete an active job or a dependency');state.jobs=state.jobs.filter(x=>x.id!==j.id)}
 else if(a==='clearFinished'){state.jobs=state.jobs.filter(j=>!['done','skipped','failed'].includes(j.status)||state.jobs.some(x=>x.depends.includes(j.id)))}
 else if(a==='download'){return {id:await download(getJob(d.id),d.index)}}
 else throw Error('Unknown action: '+a);
 await save();return state;
}
chrome.runtime.onMessage.addListener((m,s,reply)=>{
 if(m.scope==='TF_PICK'){
   lock(async()=>{await load();const provider=T.providerFor(s.tab?.url),b=state.bindings[provider];if(!b||b.tabId!==s.tab.id||b.pick?.role!==m.role)return;const {kind,role}=b.pick;state.profiles[provider]??={};state.profiles[provider][kind]??={};state.profiles[provider][kind][role]=T.clip(m.selector,1000);delete b.pick;await save();return {ok:true}}).then(reply,e=>reply({error:e.message}));return true;
 }
 if(m.scope!=='TF_STUDIO'||s.tab&&s.url&&!s.url.startsWith(chrome.runtime.getURL('')))return;
 lock(()=>action(m,s)).then(v=>reply({ok:true,data:v}),e=>reply({ok:false,error:e.message}));return true;
});
chrome.runtime.onInstalled.addListener(()=>{chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(()=>{});chrome.alarms.create('tonyflow-tick',{periodInMinutes:0.5})});
chrome.runtime.onStartup.addListener(()=>chrome.alarms.create('tonyflow-tick',{periodInMinutes:0.5}));
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='tonyflow-tick')lock(async()=>{await tick();await bridge()}).catch(console.error)});
chrome.downloads.onChanged.addListener(delta=>{if(!delta.state&&!delta.error)return;lock(async()=>{await load();let touched=false;for(const j of state.jobs)for(const r of j.results)if(r.downloadId===delta.id){r.downloadState=delta.state?.current||'interrupted';r.downloadError=delta.error?.current||'';touched=true}if(touched)await save()}).catch(console.error)});
