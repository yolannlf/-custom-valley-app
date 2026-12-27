/* Custom Valley — sauvegardes locales vérifiables et chiffrement Web Crypto. */
const CV_BACKUP_COLLECTIONS=['clients','appts','stock','stockMovements','payments','expenses','quotes','prospects','services','activity','reminders','employees','tasks'];
const CV_BACKUP_ITERATIONS=600000;
function cvBackupObject(v){return v!==null&&typeof v==='object'&&!Array.isArray(v)}
function cvBackupId(v){return (typeof v==='number'&&Number.isSafeInteger(v)&&v>=0)||(typeof v==='string'&&v.length>0&&v.length<=250&&!/[\s"'<>\\&`]/.test(v)&&!['__proto__','constructor','prototype'].includes(v))}
function cvBackupValidate(pack,currentVersion=19){
 if(!cvBackupObject(pack))throw Error('Fichier JSON invalide.');
 if(pack.app!==undefined&&pack.app!=='CustomValleyGestion')throw Error('Ce fichier ne provient pas de Custom Valley.');
 const source=cvBackupObject(pack.data)?pack.data:pack,version=Number(source.version);
 if(!Number.isFinite(version)||version<=0||version>Number(currentVersion))throw Error('Version de sauvegarde incompatible.');
 if(!Array.isArray(source.clients)||!Array.isArray(source.appts))throw Error('Les dossiers clients ou rendez-vous sont manquants.');
 const stack=[source];while(stack.length){const value=stack.pop();if(value&&typeof value==='object')for(const [key,item] of Object.entries(value)){if(['__proto__','constructor','prototype'].includes(key))throw Error('Clé de données non autorisée.');if(item&&typeof item==='object')stack.push(item);}}
 const counts={};
 for(const k of CV_BACKUP_COLLECTIONS){
  const rows=source[k];if(rows==null){counts[k]=0;continue}if(!Array.isArray(rows))throw Error('Collection incompatible : '+k);
  const seen=new Set();for(const record of rows){if(!cvBackupObject(record)||!cvBackupId(record.id))throw Error('Identifiant invalide dans '+k);const key=String(record.id);if(seen.has(key))throw Error('Identifiant en double dans '+k);seen.add(key);
   for(const name of ['clientId','apptId','quoteId','employeeId','stockId','siteLeadId','siteSubmissionId'])if(record[name]!==undefined&&record[name]!==null&&record[name]!==''&&!cvBackupId(record[name]))throw Error('Liaison invalide dans '+k);}
  counts[k]=rows.length;
 }
 if(source.settings!==undefined&&!cvBackupObject(source.settings))throw Error('Paramètres incompatibles.');
 if(source.syncMeta!==undefined&&!cvBackupObject(source.syncMeta))throw Error('Métadonnées incompatibles.');
 if(source.alertLog!==undefined&&!Array.isArray(source.alertLog))throw Error('Journal incompatible.');
 const exportedAt=String(pack.exportedAt||source.updatedAt||source.createdAt||'');
 return {source,version,counts,exportedAt,encrypted:false};
}
function cvBackupB64(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)}
function cvBackupUnb64(value){if(typeof value!=='string'||value.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))throw Error('Encodage de sauvegarde invalide.');const bin=atob(value),out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out}
async function cvBackupKey(pass,salt,api=crypto){const base=await api.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);return api.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:CV_BACKUP_ITERATIONS},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function cvBackupEncrypt(pack,pass,api=crypto){
 if(typeof pass!=='string'||pass.length<12)throw Error('Choisis au moins 12 caractères.');
 const salt=api.getRandomValues(new Uint8Array(16)),iv=api.getRandomValues(new Uint8Array(12)),key=await cvBackupKey(pass,salt,api);
 const data=new TextEncoder().encode(JSON.stringify(pack)),ct=await api.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode('CustomValleyGestion:backup:1')},key,data);
 return {app:'CustomValleyGestion',format:'cvbackup-encrypted',formatVersion:1,kdf:'PBKDF2-SHA256',iterations:CV_BACKUP_ITERATIONS,cipher:'AES-256-GCM',salt:cvBackupB64(salt),iv:cvBackupB64(iv),ciphertext:cvBackupB64(new Uint8Array(ct))};
}
async function cvBackupDecrypt(pack,pass,api=crypto){
 if(!cvBackupObject(pack)||pack.app!=='CustomValleyGestion'||pack.format!=='cvbackup-encrypted'||pack.formatVersion!==1||pack.kdf!=='PBKDF2-SHA256'||pack.iterations!==CV_BACKUP_ITERATIONS||pack.cipher!=='AES-256-GCM')throw Error('Format chiffré incompatible.');
 const salt=cvBackupUnb64(pack.salt),iv=cvBackupUnb64(pack.iv),ct=cvBackupUnb64(pack.ciphertext);
 if(salt.length!==16||iv.length!==12||ct.length<17)throw Error('En-tête chiffré invalide.');
 try{const key=await cvBackupKey(pass,salt,api),plaintext=await api.subtle.decrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode('CustomValleyGestion:backup:1')},key,ct);return JSON.parse(new TextDecoder().decode(plaintext))}catch(e){throw Error('Mot de passe incorrect ou fichier modifié/endommagé.')}
}
function installCvNightBackup(){
 const el=(tag,txt,cls)=>{let n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n};
 let busy=false;
 const panel=()=>document.getElementById('cvBackupPanel');
 const note=(text,kind='notice')=>el('div',text,kind);
 const card=()=>el('div',undefined,'card');
 const button=(txt,fn,cls='ghost full')=>{let b=el('button',txt,cls);b.type='button';b.onclick=fn;return b};
 const field=(label,autocomplete)=>{let wrap=el('div',undefined,'field'),id='cvBackupPass-'+Math.random().toString(36).slice(2),l=el('label',label),input=el('input');l.htmlFor=id;input.id=id;input.type='password';input.autocomplete=autocomplete;input.spellcheck=false;wrap.append(l,input);return{wrap,input}};
 const isOwner=()=>!memberMode&&!!state;
 const makePack=()=>({app:'CustomValleyGestion',version:VERSION,mode:'local-no-pin',exportedAt:isoNow(),data:state});
 const download=(pack,encrypted)=>{const a=el('a'),url=URL.createObjectURL(new Blob([JSON.stringify(pack)],{type:'application/json'}));a.href=url;a.download='custom-valley-'+todayKey()+(encrypted?'-chiffre':'')+'.cvbackup';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000)};
 const recorded=async(encrypted)=>{state.settings.lastBackup=isoNow();state.settings.lastBackupMode=encrypted?'chiffre':'simple';addActivity('backup','Sauvegarde exportée',encrypted?'Fichier local chiffré':'Fichier local non chiffré');await save();if(activeMore==='backup')renderMore()};
 window.cvNightOpenBackupExport=()=>{
  if(!isOwner()||busy)return;const p=panel();if(!p)return;p.replaceChildren();let c=card(),a=field('Mot de passe (12 caractères minimum)','new-password'),b=field('Confirmer le mot de passe','new-password'),status=el('p','','sub');
  c.append(el('b','Exporter un fichier chiffré'),note('Garde ton mot de passe ailleurs que le fichier. Sans lui, aucun déchiffrement ne sera possible.'),a.wrap,b.wrap,status);
  const go=button('Chiffrer et télécharger',async()=>{if(busy||!isOwner())return;const pass=a.input.value;if(pass.length<12||pass!==b.input.value){status.textContent='Les mots de passe doivent correspondre et comporter au moins 12 caractères.';return}busy=true;go.disabled=true;status.textContent='Chiffrement local en cours…';try{const packet=await cvBackupEncrypt(makePack(),pass);a.input.value=b.input.value='';download(packet,true);await recorded(true)}catch(e){status.textContent=e.message||'Export impossible.'}finally{busy=false;go.disabled=false}},'primary full');
  c.append(go,button('Annuler',()=>p.replaceChildren()));p.append(c);a.input.focus();
 };
 exportBackup=async function(){if(!isOwner()||busy||!confirm('Le fichier non chiffré contient des données confidentielles. Préfère la sauvegarde chiffrée si possible. Télécharger quand même ?'))return;busy=true;try{download(makePack(),false);await recorded(false)}catch(e){alert('Export impossible.')}finally{busy=false}};
 function showPreview(pack,encrypted){
  const p=panel();if(!p)return;let result;try{result=cvBackupValidate(pack,VERSION)}catch(e){p.replaceChildren(note(e.message||'Sauvegarde incompatible.'));return}
  p.replaceChildren();const c=card();c.append(el('b','✓ Fichier lisible et structure vérifiée'),el('p',(encrypted?'Chiffrement authentifié · ':'Fichier non chiffré · ')+'Version '+result.version+(Number.isFinite(Date.parse(result.exportedAt))?' · '+fmtDT(result.exportedAt):''),'sub'));
  const keys=[['clients','Clients'],['appts','Rendez-vous'],['quotes','Devis'],['prospects','Prospects'],['payments','Paiements'],['expenses','Dépenses'],['stock','Articles stock'],['employees','Membres']];const table=el('div',undefined,'grid2');for(const [key,label]of keys){let box=card();box.append(el('div',label,'label'),el('b',String(result.counts[key]||0),'value sm'));table.append(box)}c.append(table,el('p','Contrôle de format uniquement, aucune donnée restaurée. Les signatures existantes ne sont pas modifiées.','sub'));
  const linked=!!syncCfg?.token;c.append(note(linked?'Cet appareil est synchronisé : la restauration qui remplacerait les dossiers est bloquée pour éviter de propager des suppressions. Tu peux examiner ce fichier sur un appareil non lié.':'La restauration remplacera les données locales. Exporte d’abord une sauvegarde de cet appareil.'));
  if(!linked){const restore=button('Restaurer sur cet appareil',async()=>{if(!isOwner()||busy||syncCfg?.token)return alert('Restauration impossible sur un appareil lié.');if(!confirm('Remplacer les données locales par cette sauvegarde ('+result.counts.clients+' clients, '+result.counts.appts+' RDV, '+result.counts.quotes+' devis) ? Cette opération ne peut pas être annulée sans autre sauvegarde.'))return;busy=true;restore.disabled=true;try{const candidate=migrate(clone(result.source));await putRaw(candidate);state=candidate;lastSnapshot=clone(candidate);render();alert('Sauvegarde restaurée sur cet appareil.')}catch(e){alert('Impossible de restaurer le fichier.')}finally{busy=false;restore.disabled=false}},'primary full');c.append(restore)}
  c.append(button('Fermer la vérification',()=>p.replaceChildren()));p.append(c)
 }
 restoreBackup=async function(file){if(!file||!isOwner()||busy)return;const p=panel();if(!p)return;busy=true;p.replaceChildren(note('Lecture du fichier local…'));try{if(file.size>100*1024*1024)throw Error('Fichier supérieur à 100 Mo : vérification non disponible sur cet appareil.');const pack=JSON.parse(await file.text());if(pack?.format==='cvbackup-encrypted'){
   p.replaceChildren();const c=card(),pw=field('Mot de passe de la sauvegarde','current-password'),status=el('p','','sub');c.append(el('b','Sauvegarde chiffrée'),pw.wrap,status);
   const unlock=button('Déchiffrer et vérifier',async()=>{if(busy||!isOwner())return;busy=true;unlock.disabled=true;status.textContent='Déchiffrement local…';try{const raw=await cvBackupDecrypt(pack,pw.input.value);pw.input.value='';showPreview(raw,true)}catch(e){pw.input.value='';status.textContent=e.message||'Déchiffrement impossible.'}finally{busy=false;unlock.disabled=false}},'primary full');c.append(unlock,button('Annuler',()=>p.replaceChildren()));p.append(c);pw.input.focus();
  }else showPreview(pack,false)
 }catch(e){p.replaceChildren(note(e.message||'Fichier invalide.'))}finally{busy=false}};
}
