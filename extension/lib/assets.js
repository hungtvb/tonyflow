/* Local binary asset vault; stored in the extension's IndexedDB. */
(function(root){
 const open=()=>new Promise((resolve,reject)=>{const r=indexedDB.open('tonyflow-assets',1);r.onupgradeneeded=()=>r.result.createObjectStore('media',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
 async function transaction(mode,fn){const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('media',mode);const req=fn(tx.objectStore('media'));let value;req.onsuccess=()=>{value=req.result};req.onerror=()=>reject(req.error);tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Asset transaction aborted'))})}finally{db.close()}}
 const put=(v)=>transaction('readwrite',s=>s.put(v));
 const get=(id)=>transaction('readonly',s=>s.get(id));
 const remove=(id)=>transaction('readwrite',s=>s.delete(id));
 const toDataURL=async(blob)=>{const bytes=new Uint8Array(await blob.arrayBuffer());let out='';for(let i=0;i<bytes.length;i+=32768)out+=String.fromCharCode(...bytes.subarray(i,i+32768));return 'data:'+(blob.type||'application/octet-stream')+';base64,'+btoa(out)};
 root.TFAssets={put,get,remove,toDataURL};
})(globalThis);
