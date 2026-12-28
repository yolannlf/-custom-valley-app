/* Custom Valley — safe links and input validation, no automatic changes to stored settings. */
function cvNightHttpsUrl(value){
 const raw=String(value??'').trim();if(!raw)return'';
 if(!/^https:\/\//i.test(raw)||/[\s\\\u0000-\u001f\u007f-\u009f]/.test(raw)||raw.length>2048||raw.slice(8).split(/[/?#]/)[0].includes('@'))return null;
 try{const u=new URL(raw);if(u.protocol!=='https:'||!u.hostname||u.username||u.password)return null;return raw}catch{return null}
}
function cvNightWebsite(value){
 const raw=String(value??'').trim();if(!raw)return'';
 if(/[?#]/.test(raw))return null;
 if(/^https:\/\//i.test(raw))return cvNightHttpsUrl(raw);
 if(/^[a-z][a-z0-9+.-]*:|^\/|@/i.test(raw))return null;
 const safe=cvNightHttpsUrl('https://'+raw);if(!safe)return null;
 try{const u=new URL(safe);return u.hostname.includes('.')?raw:null}catch{return null}
}
function cvNightGoogleReviewUrl(value){
 const safe=cvNightHttpsUrl(value);if(!safe)return safe;
 const hosts=['g.page','maps.app.goo.gl','goo.gl','share.google','google.com','www.google.com','maps.google.com','search.google.com','google.fr','www.google.fr','maps.google.fr','search.google.fr'];
 try{const u=new URL(safe);return !u.port&&hosts.includes(u.hostname.toLowerCase())?safe:null}catch{return null}
}
function cvNightGoogleOAuthUrl(value,callback){
 const safe=cvNightHttpsUrl(value);if(!safe)return null;
 try{const u=new URL(safe),p=u.searchParams;if(u.hostname!=='accounts.google.com'||u.port||u.pathname!=='/o/oauth2/v2/auth')return null;
  for(const key of ['state','redirect_uri','response_type','client_id'])if(p.getAll(key).length!==1)return null;
  return p.get('redirect_uri')===callback&&p.get('response_type')==='code'&&/^[A-Za-z0-9_-]{20,512}$/.test(p.get('state')||'')&&!!p.get('client_id')?safe:null
 }catch{return null}
}
function cvNightAppReturn(locationLike){
 const origin=String(locationLike?.origin||''),pathname=String(locationLike?.pathname||'');
 if(!/^https:\/\//i.test(origin)||!pathname.startsWith('/')||/[\r\n]/.test(pathname))return 'https://yolannlf.github.io/-custom-valley-app/';
 return origin+pathname;
}
function cvNightQuoteReturn(locationLike){return encodeURIComponent(cvNightAppReturn(locationLike)).replace(/'/g,'%27')}
function cvNightSettingsDecimal(value,min,max=Number.MAX_SAFE_INTEGER/100){
 const raw=String(value??'').trim();if(!raw||!/^(?:\d+(?:[.,]\d{0,2})?|[.,]\d{1,2})$/.test(raw))return null;
 const n=Number(raw.replace(',','.'));return Number.isFinite(n)&&n>=min&&n<=max&&Number.isSafeInteger(Math.round(n*100))?n:null
}
function cvNightSettingsInteger(value,min,max){
 const raw=String(value??'').trim();if(!/^\d+$/.test(raw))return null;const n=Number(raw);return Number.isSafeInteger(n)&&n>=min&&n<=max?n:null
}
function cvNightSettingsInput(f,prior={}){
 const fail=reason=>({ok:false,reason}),text=v=>String(v??'').trim(),goal=cvNightSettingsDecimal(f.monthlyGoal,0),labor=cvNightSettingsDecimal(f.laborRate,.01),markup=cvNightSettingsDecimal(f.materialMarkup,0),validity=cvNightSettingsInteger(f.quoteValidity,1,3650),mode=text(f.vatMode);
 if(goal===null)return fail('Objectif mensuel : renseigne un montant positif ou nul, au centime près.');
 if(labor===null)return fail('Taux horaire : renseigne un montant strictement positif, au centime près.');
 if(markup===null)return fail('Marge matière : renseigne un pourcentage positif ou nul.');
 if(validity===null)return fail('Validité du devis : renseigne un nombre entier de jours (1 à 3 650).');
 if(!['unknown','franchise','tva20','custom'].includes(mode))return fail('Choisis explicitement le régime de TVA.');
 const rate=mode==='custom'?cvNightSettingsDecimal(f.vatRate,0,100):mode==='tva20'?20:mode==='franchise'?0:prior.vatRate??0;
 if(mode==='custom'&&rate===null)return fail('Renseigne le taux de TVA choisi, entre 0 et 100 %.');
 const siret=text(f.siret).replace(/\s/g,'');if(siret&&!/^\d{14}$/.test(siret))return fail('Le SIRET doit contenir 14 chiffres, ou rester vide en attendant confirmation.');
 const website=cvNightWebsite(f.website);if(website===null)return fail('Le site doit être une adresse web HTTPS valide ou un nom de domaine, sans paramètres ni fragment.');
 const voiceRate=Number(f.voiceRate);if(![.88,.94,1].includes(voiceRate))return fail('Choisis un débit de parole proposé.');
 return{ok:true,values:{monthlyGoal:goal,laborRate:labor,materialMarkup:markup,quoteValidity:validity,legalName:text(f.legalName),legalForm:text(f.legalForm),capital:text(f.capital),address:text(f.address),siret,rcs:text(f.rcs),website,vatMode:mode,vatRate:rate,vatNote:mode==='franchise'?'TVA non applicable — article 293 B du CGI':mode==='tva20'?'TVA 20 %':mode==='custom'?'TVA '+String(rate).replace('.',',')+' %':prior.vatNote||'',paymentTerms:text(f.paymentTerms),voiceName:text(f.voiceName),voiceRate}}
}
function cvNightStrictDate(value){
 const v=String(value??'');if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const d=new Date(v+'T12:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v
}
function cvNightSiteSettingsInput(f){
 const fail=reason=>({ok:false,reason});
 const days=Array.isArray(f.days)?[...new Set(f.days.map(v=>cvNightSettingsInteger(v,0,6)))]:[];
 if(!days.length||days.includes(null))return fail('Choisis au moins un jour ouvert valide.');
 const lead=cvNightSettingsInteger(f.lead,0,2880),horizon=cvNightSettingsInteger(f.horizon,7,120);
 if(lead===null)return fail('Délai avant rendez-vous : nombre entier de 0 à 2 880 heures.');
 if(horizon===null)return fail('Nombre de jours proposés : entier entre 7 et 120.');
 const raw=Array.isArray(f.closed)?f.closed:String(f.closed??'').split(/[,;\n]/),closed=[...new Set(raw.map(x=>String(x).trim()).filter(Boolean))].sort();
 if(closed.some(x=>!cvNightStrictDate(x)))return fail('Une date de fermeture est invalide. Utilise AAAA-MM-JJ (ex. 2027-01-01).');
 const review=cvNightGoogleReviewUrl(f.review),payment=cvNightHttpsUrl(f.payment);
 if(review===null)return fail('Lien avis : utilise une adresse HTTPS Google officielle (g.page, Google Maps ou Google).');
 if(payment===null)return fail('Lien de paiement : adresse HTTPS valide, sans identifiant ni mot de passe dans le lien.');
 return{ok:true,values:{bookingStart:'09:30',bookingEnd:'18:30',bookingSlotMinutes:300,bookingMinLeadHours:lead,bookingDays:days.sort((a,b)=>a-b),bookingHorizonDays:horizon,bookingClosedDates:closed,googleReviewUrl:review,paymentLink:payment}}
}
function cvNightOwnerSyncStatus({linked,online,busy,pending,lastSyncAt,error}){
 if(!linked)return{txt:'☁️ Non liée',cls:'',detail:'Données locales uniquement.'};
 if(!online)return{txt:'☁️ Hors ligne',cls:'err',detail:'Les modifications enregistrées restent sur cet appareil jusqu’à la reconnexion.'};
 if(busy)return{txt:'🔄 Synchro…',cls:'busy',detail:'Synchronisation en cours.'};
 if(error)return{txt:'⚠️ Sync à vérifier',cls:'err',detail:'La dernière synchronisation n’a pas été confirmée. Tes données locales sont conservées.'};
 if(pending||!lastSyncAt)return{txt:'⏳ À synchroniser',cls:'busy',detail:'Modifications locales enregistrées, synchronisation distante non encore confirmée.'};
 return{txt:'☁️ Synchronisé',cls:'ok',detail:'Dernière synchronisation confirmée.'}
}
function cvNightPublicBookingConfig(settings,appointments,now=Date.now()){
 const days=settings.bookingDays==null?[1,2,3,4,5,6]:Array.isArray(settings.bookingDays)?settings.bookingDays:[],lead=cvNightSettingsInteger(settings.bookingMinLeadHours??12,0,2880),horizon=cvNightSettingsInteger(settings.bookingHorizonDays??45,7,120),closed=settings.bookingClosedDates==null?[]:Array.isArray(settings.bookingClosedDates)?settings.bookingClosedDates:null;
 if(lead===null||horizon===null||!days.length||days.some(d=>cvNightSettingsInteger(d,0,6)===null)||!closed||closed.some(d=>!cvNightStrictDate(d)))throw Error('Réglages de disponibilité à vérifier avant publication.');
 const blocked=[],seen=new Set(),startRange=now-86400000,endRange=now+(horizon+2)*86400000;
 for(const a of appointments||[]){if(a?.status==='Annulé')continue;const start=Date.parse(a?.date);if(!Number.isFinite(start)){if(!['Terminé','Livré'].includes(a?.status))throw Error('Un rendez-vous actif a une date invalide : vérifie le planning avant publication.');continue}
  if(start<startRange||start>endRange)continue;
  const duration=a.duration===undefined||a.duration===null||a.duration===''?2:Number(a.duration),end=start+duration*3600000;
  if(!Number.isFinite(duration)||duration<=0||!Number.isFinite(new Date(end).getTime()))throw Error('Une durée de rendez-vous est invalide : vérifie le planning avant publication.');
  const key=start+':'+end;if(!seen.has(key)){seen.add(key);blocked.push({start:new Date(start).toISOString(),end:new Date(end).toISOString()})}
 }
 return{enabled:settings.bookingEnabled!==false,timezone:'Europe/Paris',days:[...new Set(days.map(Number))].sort((a,b)=>a-b),start:'09:30',end:'18:30',slotMinutes:300,minLeadHours:lead,horizonDays:horizon,closedDates:[...new Set(closed)].sort(),blocked}
}

/* Employee receipts are part of the encrypted owner snapshot; never acknowledge a queue before durable persistence. */
function cvNightEmployeeId(v){return typeof v==='number'?Number.isSafeInteger(v)&&v>=0:typeof v==='string'&&v.length>0&&v.length<=250&&!/[\s"'<>\\&`]/.test(v)&&!['__proto__','constructor','prototype'].includes(v)}
function cvNightEmployeeVersion(v){return typeof v==='number'&&Number.isSafeInteger(v)&&v>=0}
function cvNightEmployeeChannel(r,id){
 if(r?.ok!==true||String(r.employee_id)!==String(id)||!cvNightEmployeeVersion(r.changes_version))throw Error('Réponse de synchronisation employé incohérente.');
 const c=r.changes_ciphertext,i=r.changes_iv;
 if((c!=null&&c!==''&&typeof c!=='string')||(i!=null&&i!==''&&typeof i!=='string')||Boolean(c)!==Boolean(i))throw Error('File employé incomplète : aucune opération effacée.');
 return Boolean(c)
}
function cvNightEmployeePack(pack,id){
 if(!pack||pack.v!==1||String(pack.employeeId)!==String(id)||!Array.isArray(pack.events)||pack.events.length>1000||pack.events.some(e=>!cvNightEmployeeId(e?.id)))throw Error('Opérations employé invalides : file conservée.');
 return pack.events
}
function cvNightEmployeeMeta(local,remote){
 const ordered=[local||{},remote||{}].sort((a,b)=>(Date.parse(a.updatedAt)||0)-(Date.parse(b.updatedAt)||0)||JSON.stringify(a.syncMeta?.employeeEventIds||[]).localeCompare(JSON.stringify(b.syncMeta?.employeeEventIds||[])));
 const ids=new Map(),receipts=new Map();
 for(const snap of ordered){
  const meta=snap.syncMeta||{};
  for(const id of Array.isArray(meta.employeeEventIds)?meta.employeeEventIds:[])if(cvNightEmployeeId(id))ids.set(String(id),id);
  for(const [employee,rows] of Object.entries(meta.memberResults||{})){
   if(!cvNightEmployeeId(employee)||!Array.isArray(rows))continue;
   if(!receipts.has(employee))receipts.set(employee,new Map());
   const m=receipts.get(employee);
   for(const r of rows){if(!cvNightEmployeeId(r?.id)||typeof r.ok!=='boolean')continue;const key=String(r.id),prior=m.get(key);ids.set(key,r.id);m.set(key,prior&&prior.ok!==r.ok?{id:r.id,ok:false,message:'Résultat contradictoire : vérifie la fiche propriétaire.'}:{id:r.id,ok:r.ok,message:String(r.message||'').slice(0,500)})}
  }
 }
 return{employeeEventIds:[...ids.values()].slice(-5000),memberResults:Object.fromEntries([...receipts].map(([e,r])=>[e,[...r.values()].slice(-1000)]))}
}
function cvNightEmployeeAccessReady(e){return !!(e?.accessToken&&e?.accessKey&&!e.accessRevoked&&!e.accessPendingToken&&!e.accessPendingKey)}

/* External receipts are not estimates: keep the exact provider value and a stable identity. */
function cvNightPortalToken(t){return typeof t==='string'&&/^[A-Za-z0-9_-]{24,600}$/.test(t)}
function cvNightPortalAmount(v){if(typeof v!=='number'||!Number.isFinite(v)||v<=0||!Number.isSafeInteger(Math.round(v*100))||Math.abs(v*100-Math.round(v*100))>1e-6)return null;return Math.round(v*100)/100}
function cvNightQuoteRemotePlan(snapshot,q,remote){
 const patch={},issues=[],terminal=['Accepté','Refusé','Acompte payé'],allowed=['Brouillon','Envoyé','Accepté','Refusé','Acompte payé','Expiré'];let payment=null;
 if(!remote||String(remote.quote_id)!==String(q.id)||!allowed.includes(remote.status))return{patch,payment,issue:'Réponse du devis en ligne incohérente.'};
 const p=remote.payload||{},accept=p.acceptance,refuse=p.refusal,paid=p.payment;if(cvNightPortalAmount(p.total)!==null&&cvNightPortalAmount(Number(q.total))!==cvNightPortalAmount(p.total))issues.push('Le montant du devis publié diffère du dossier local. Conserve le document en ligne et vérifie la fiche avant toute correction.');
 const acceptValid=!!(accept&&typeof accept.name==='string'&&accept.name.trim()&&Number.isFinite(Date.parse(accept.acceptedAt))&&accept.signature);
 const refuseValid=!!(refuse&&Number.isFinite(Date.parse(refuse.at)));
 let status=remote.status;
 if(status==='Accepté'&&!acceptValid){issues.push('Accord client incomplet : vérifie le document en ligne.');status=q.status}
 if(status==='Refusé'&&!refuseValid){issues.push('Refus client non daté : vérifie le document en ligne.');status=q.status}
 if(status==='Acompte payé'){
  const amount=cvNightPortalAmount(paid?.amountTotal),session=paid?.sessionId;if(!acceptValid&&!q.clientAcceptance)issues.push('Accord signé absent du reçu en ligne : vérifie le devis.');
  if(paid?.provider!=='stripe'||typeof session!=='string'||!/^cs_live_[A-Za-z0-9_]{5,280}$/.test(session)||amount===null||!Number.isFinite(Date.parse(paid?.paidAt))){
   issues.push(typeof session==='string'&&session.startsWith('cs_test_')?'Paiement Stripe de test : aucun encaissement réel créé.':'Acompte annoncé sans reçu Stripe complet : aucun montant créé.');status=q.status;
  }else{
   const existing=(snapshot.payments||[]).filter(x=>x.portalSessionId===session);
   if(existing.length){if(existing.length!==1||String(existing[0].quoteId)!==String(q.id)||cvNightPortalAmount(Number(existing[0].amount))!==amount)issues.push('Reçu Stripe déjà présent mais incohérent : vérifie les règlements.');else if(!existing[0].apptId&&(snapshot.appts||[]).some(a=>String(a.quoteId||'')===String(q.id)))issues.push('Acompte enregistré sur le devis : rattachement au rendez-vous à vérifier.')}
   else{
    const groups=cvNightFinanceBookingGroups(snapshot.appts||[]).filter(g=>g.members.some(a=>String(a.quoteId||'')===String(q.id)));
    let apptId='';
    if(groups.length===1&&!groups[0].conflict&&!groups[0].allCancelled&&(!q.clientId||!groups[0].a.clientId||String(q.clientId)===String(groups[0].a.clientId))&&cvNightFinancePaymentAllowed(snapshot,groups[0].a.id,'Acompte',amount,null))apptId=groups[0].a.id;
    else if(groups.length)issues.push('Acompte enregistré sur le devis : rattachement au rendez-vous à vérifier.');
    payment={id:'cv-stripe-'+session,apptId,quoteId:q.id,amount,type:'Acompte',method:'Stripe',date:paid.paidAt,note:'Acompte en ligne '+String(q.number||''),portalSessionId:session};
    if(cvNightPortalAmount(Number(q.depositAmount))!==amount)issues.push('Acompte Stripe différent du montant prévu : montant réellement payé conservé.');
   }
  }
 }
 if(terminal.includes(q.status)&&status!==q.status&&!(q.status==='Accepté'&&status==='Acompte payé')){if(terminal.includes(status))issues.push('Statuts client contradictoires : le statut enregistré est conservé.');status=q.status}
 if(status==='Brouillon'&&q.status!=='Brouillon')status=q.status;
 if(q.clientAcceptance&&['Brouillon','Envoyé','Expiré','Refusé'].includes(status))status=q.status;
 if(status!==q.status&&allowed.includes(status)){patch.status=status;patch.portalUpdatedAt=remote.updated_at||''}
 if(acceptValid&&!q.clientAcceptance)patch.clientAcceptance={name:accept.name.trim().slice(0,160),acceptedAt:accept.acceptedAt,signatureCaptured:true};
 else if(acceptValid&&q.clientAcceptance&&(q.clientAcceptance.name!==accept.name.trim()||q.clientAcceptance.acceptedAt!==accept.acceptedAt))issues.push('Accord signé différent du reçu déjà enregistré : accord initial conservé.');
 if(refuseValid&&!q.clientRefusalAt&&!q.clientAcceptance)patch.clientRefusalAt=refuse.at;
 return{patch,payment,issue:issues.join(' ')}
}

/* Media flags and signed storage URLs are scoped to a single selected dossier. */
function cvNightMediaId(id){return typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)}
function cvNightMediaUrl(value){
 const safe=cvNightHttpsUrl(value);if(!safe)return'';
 try{const u=new URL(safe);return u.hostname==='vqzplasmuvajenirpbrj.supabase.co'&&!u.port&&!u.hash&&u.pathname.startsWith('/storage/v1/object/sign/cv-job-media/')&&u.searchParams.getAll('token').length===1&&!!u.searchParams.get('token')?safe:''}catch{return''}
}
function cvNightMediaOptions(kind,share,publish){if(!['avant','apres'].includes(kind)||typeof share!=='boolean'||typeof publish!=='boolean')return null;return{kind,share_client:share,publish_gallery:publish}}

/* Revocation is a durable owner-side tombstone, not merely a display status. */
function cvNightJobHasArtifacts(a){return !!(a&&(a.portalToken||a.portalPendingToken||a.portalPublishedAt||a.portalRevokedAt||a.portalRevocationPendingAt||a.readyMailState||a.readyMailRequestedAt||a.arrivalMailState||a.arrivalMailRequestedAt||a.cvOwnerOnlyCancellation))}
function cvNightJobIsSite(a){return !!(a&&(a.siteLeadId||a.siteSubmissionId||String(a.id||'').startsWith('site-rdv-')||['confirmed','cancelled'].includes(a.siteBookingDetails?._booking_status)))}
function cvNightManualToken(t){return cvNightPortalToken(t)&&!t.startsWith('rdv_')}
function cvNightJobTrackingOpen(date,now=Date.now()){const d=Date.parse(date);return Number.isFinite(d)&&d+30*86400000-now>1000}
function cvNightJobRevocation(snapshot,id){const records=snapshot?.syncMeta?.jobRevocations||{};return cvNightEmployeeId(id)&&Object.hasOwn(records,String(id))?records[String(id)]:null}
function cvNightJobRevocationHold(snapshot,a){return !!(a&&(a.portalRevokedAt||a.portalRevocationPendingAt||cvNightJobRevocation(snapshot,a.id)))}
function cvNightJobCanNotify(snapshot,a){return !!(a&&a.status!=='Annulé'&&!cvNightJobRevocationHold(snapshot,a))}
function cvNightManualJobIssue(snapshot,a,now=Date.now()){
 if(!a)return 'Rendez-vous introuvable.';
 if(cvNightJobIsSite(a))return 'Ce rendez-vous possède son propre suivi automatique du site.';
 if(!cvNightJobCanNotify(snapshot,a))return 'Suivi annulé ou révocation en attente : aucun lien ne peut être partagé.';
 if(!cvNightJobTrackingOpen(a.date,now))return 'Le suivi de ce rendez-vous est expiré (30 jours maximum).';
 if((a.portalToken||a.portalPendingToken)&&a.portalTrackingDate&&!cvNightJobTrackingOpen(a.portalTrackingDate,now))return 'L’ancien lien a expiré. Crée un nouveau rendez-vous pour un nouveau suivi.';
 if(a.portalToken&&!cvNightManualToken(a.portalToken)||a.portalPendingToken&&!cvNightManualToken(a.portalPendingToken))return 'Lien de suivi incohérent : vérifie le dossier.';
 return ''
}
function cvNightJobQueueState(r){if(r?.ok!==true||!['not_queued','pending','sending','sent','failed','unknown','cancelled'].includes(r.state))throw Error('État des notifications non confirmé.');return r.state}
function cvNightJobQueueAfterRevoke(r){const value=cvNightJobQueueState(r);if(['pending','sending'].includes(value))throw Error('Une notification est encore en cours : réessaie l’annulation avant toute suppression.');return value}
function cvNightJobRevocationMerge(local,remote){
 const result=Object.create(null);
 for(const snap of [local,remote])for(const [id,m] of Object.entries(snap?.syncMeta?.jobRevocations||{})){
  if(!cvNightEmployeeId(id)||!['pending','revoked'].includes(m?.state)||!Number.isFinite(Date.parse(m.at)))continue;
  const previous=result[id],rank=m.state==='revoked'?2:1,priorRank=previous?.state==='revoked'?2:previous?1:0;
  if(!previous||rank>priorRank||rank===priorRank&&Date.parse(m.at)>Date.parse(previous.at)){
   const row={state:m.state,at:m.at};for(const k of ['arrival','ready'])if(['not_queued','sent','failed','unknown','cancelled'].includes(m[k]))row[k]=m[k];result[id]=row
  }
 }
 return Object.fromEntries(Object.entries(result).sort(([a],[b])=>a.localeCompare(b)))
}
function cvNightApplyJobRevocation(a,m){
 if(!a||!m)return;
 if(m.state==='revoked'){
  a.status='Annulé';a.portalRevokedAt=m.at;delete a.portalRevocationPendingAt;delete a.portalToken;delete a.portalPendingToken;delete a.portalTrackingDate;
  if(a.siteBookingDetails)a.siteBookingDetails={...a.siteBookingDetails,_booking_status:'cancelled'};
  for(const [k,type] of [['arrivalMailState','arrival'],['readyMailState','ready']]){
   const remote=m[type];if(remote&&remote!=='not_queued')a[k]=remote;else if(a[k]&&['pending','sending','not_queued'].includes(a[k]))a[k]='cancelled';
  }
 }else if(m.state==='pending')a.portalRevocationPendingAt=m.at;
}
function cvNightApplyJobRevocations(snapshot){for(const a of snapshot?.appts||[]){const mark=cvNightJobRevocation(snapshot,a?.id);if(mark)cvNightApplyJobRevocation(a,mark)}return snapshot}
function cvNightJobMark(snapshot,id,mark){
 if(!cvNightEmployeeId(id))throw Error('Identifiant du rendez-vous invalide.');
 snapshot.syncMeta??={};snapshot.syncMeta.jobRevocations??={};const before=cvNightJobRevocation(snapshot,id);
 if(before?.state==='revoked'&&mark.state!=='revoked'){for(const a of snapshot.appts||[])if(String(a.id)===String(id))cvNightApplyJobRevocation(a,before);return before;}
 snapshot.syncMeta.jobRevocations[String(id)]={...mark};
 for(const a of snapshot.appts||[])if(String(a.id)===String(id))cvNightApplyJobRevocation(a,mark);return mark
}
