/* Propositions d'horaires : règles publiques actuelles, jamais une réservation. */
let cv19PublicBookingConfig=null, cv19PublicBookingFetchedAt=0, cv19ReplyRequest=0;
function cv19ParisDay(v){
 const d=new Date(v);if(!Number.isFinite(d.getTime()))return '';
 const parts=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
 return ['year','month','day'].map(k=>parts.find(x=>x.type===k)?.value||'').join('-');
}
function cv19ParisEpoch(day,minutes){
 const naive=Date.parse(day+'T00:00:00Z')+minutes*60000;if(!Number.isFinite(naive))return NaN;
 const formatter=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 let guess=naive;
 for(let i=0;i<3;i++){const seen=Date.parse(formatter.format(new Date(guess)).replace(' ','T')+'Z');if(!Number.isFinite(seen))return NaN;guess+=naive-seen}
 return guess;
}
function cv19SlotLabel(date){
 const d=new Date(date);if(!Number.isFinite(d.getTime()))return '';
 return d.toLocaleDateString('fr-FR',{timeZone:'Europe/Paris',weekday:'long',day:'numeric',month:'long'})+' à '+new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d).replace(':','h');
}
function cv19LiveDuration(config,service,message){
 const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const target=norm(service),context=norm([message?.subject,message?.snippet].filter(Boolean).join(' '));
 if(!target)return 0;
 if(target==='passage a la valise')return 30;
 if(target==='lustrage des phares')return 60;
 if(target==='lustrage polissage')return 120;
 // The booking page exposes fixed hours for suitable work. Quote-only or ambiguous work should be discussed first.
 if(!target.includes('vitres'))return 0;
 const catalog=(Array.isArray(config?.catalog)?config.catalog:[]).filter(x=>x?.quoteOnly===false&&Number(x.duration)>0&&norm(x.name).includes('vitres'));
 const exact=catalog.find(x=>norm(x.name)===target);
 if(exact)return Math.max(30,Math.round(Number(exact.duration)*60));
 const scope=target+' '+context;
 let matches=[];
 if(/\b(?:complet|completes|integral|integrale|pack)\b/.test(scope))matches=catalog.filter(x=>/\b(?:pack|complet)\b/.test(norm(x.name)));
 else if(/\b(?:arriere|arrières|3 4)\b/.test(scope))matches=catalog.filter(x=>norm(x.name).includes('arriere')&&!norm(x.name).includes('pack'));
 else if(/\bavant\b/.test(scope))matches=catalog.filter(x=>norm(x.name).includes('avant')&&!norm(x.name).includes('pack'));
 if(!matches.length)return 0;
 return Math.max(30,...matches.map(x=>Math.round(Number(x.duration)*60)));
}
function cv19LiveEmailSlots(config,snapshot,service,message=null,count=3,now=Date.now()){
 const b=config?.booking,need=cv19LiveDuration(config,service,message);
 if(!b?.enabled||!need||!Array.isArray(b.days)||!Array.isArray(b.blocked)||!Array.isArray(b.closedDates)||!Number.isFinite(Number(b.minLeadHours))||!Number.isFinite(Number(b.horizonDays)))return [];
 const days=new Set(b.days.map(Number)),closed=new Set(b.closedDates),horizon=Math.max(0,Math.min(120,Number(b.horizonDays))),lead=now+Math.max(0,Number(b.minLeadHours))*3600000;
 const blocked=b.blocked.map(x=>[Date.parse(x.start),Date.parse(x.end)]);
 if(blocked.some(([a,z])=>!Number.isFinite(a)||!Number.isFinite(z)||z<=a))return [];
 // Add any locally recorded jobs even if a recent synchronization has not yet reached the public calendar.
 for(const a of snapshot?.appts||[]){if(a?.status==='Annulé')continue;const start=Date.parse(a?.date),duration=Number(a?.duration);if(Number.isFinite(start)&&Number.isFinite(duration)&&duration>0)blocked.push([start,start+duration*3600000])}
 const first=Date.parse(cv19ParisDay(now)+'T12:00:00Z'),out=[];
 if(!Number.isFinite(first))return [];
 for(let offset=0;offset<=horizon&&out.length<count;offset++){
  const noon=new Date(first+offset*86400000),key=noon.toISOString().slice(0,10);
  if(!days.has(noon.getUTCDay())||closed.has(key))continue;
  const dayStart=cv19ParisEpoch(key,0),dayEnd=cv19ParisEpoch(key,1440),occupied=new Set(blocked.filter(([a])=>a>=dayStart&&a<dayEnd).map(([a])=>a));
  if(occupied.size>=2)continue;
  for(const minutes of [570,870]){if(minutes+need>1110)continue;const start=cv19ParisEpoch(key,minutes),end=start+need*60000;
   if(start<lead||blocked.some(([a,z])=>start<z&&end>a))continue;
   out.push(new Date(start));if(out.length>=count)break;
  }
 }
 return out;
}
async function cv19RefreshPublicBooking(){
 cv19PublicBookingConfig=null;cv19PublicBookingFetchedAt=0;
 if(typeof navigator!=='undefined'&&!navigator.onLine)return null;
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),6000);
 try{const response=await fetch(CV_SITE_LEADS_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'public_config'}),signal:ctrl.signal});if(!response.ok)return null;const cfg=await response.json();if(cfg?.ok&&cfg.booking){cv19PublicBookingConfig={booking:cfg.booking,catalog:Array.isArray(cfg.catalog)?cfg.catalog:[]};cv19PublicBookingFetchedAt=Date.now();return cv19PublicBookingConfig}}catch{}finally{clearTimeout(timer)}
 return null;
}
function cv19FreshPublicBooking(now=Date.now()){return cv19PublicBookingConfig&&cv19PublicBookingFetchedAt&&now-cv19PublicBookingFetchedAt<2*60000?cv19PublicBookingConfig:null}

function cv19SafeAppointmentReply(m,context,intent='prise_rdv'){
 const first=String(m?.fromName||context?.contactName||'').trim().split(/\s+/)[0],hello=first&&first.includes('@')===false&&first.toLowerCase()!=='contact'?'Bonjour '+first+',':'Bonjour,';
 if(intent==='confirmation')return hello+'\n\nMerci pour votre retour. Je vérifie le créneau indiqué et je vous confirme la réservation.\n\nCustom Valley';
 const service=String(context?.knownService||'').trim(),vehicle=String(context?.knownVehicle||'').trim(),slots=Array.isArray(context?.slots)?context.slots:[];
 const ask=!service?'Pouvez-vous me préciser la prestation souhaitée et le modèle du véhicule ?':!vehicle?'Pouvez-vous me confirmer le modèle du véhicule ainsi que le créneau qui vous conviendrait ?':'Quel créneau vous conviendrait ?';
 const middle=slots.length?'Voici les créneaux actuellement disponibles, sous réserve de confirmation :\n'+slots.map(x=>'• '+x).join('\n'):'Je vais vérifier le planning pour vous proposer un créneau adapté.';
 return hello+'\n\nMerci pour votre demande'+(service?' concernant '+service.toLowerCase():'')+'. '+middle+'\n\n'+ask+'\n\nCustom Valley';
}
/* Regroupements par identifiants vérifiés, jamais par ressemblance de nom. */
function cv19MailDeduplicate(messages){
 const map=new Map();
 for(const m of Array.isArray(messages)?messages:[]){if(!m?.id)continue;const key=String(m.id),old=map.get(key);if(!old){map.set(key,m);continue}
  const score=x=>Number(!!x.threadId)*8+['fromEmail','from','subject','date','snippet'].reduce((n,k)=>n+Number(!!x[k]),0);
  const a=score(m)>score(old)?m:old,b=a===m?old:m;
  // Do not mutate synchronized messages; preserve a known thread ID and fill holes only.
  const row={...b,...a};for(const k of ['threadId','fromEmail','from','subject','date','snippet'])if(!row[k]&&b[k])row[k]=b[k];
  map.set(key,row);
 }
 return [...map.values()];
}
function cv19MailUnread(row){return (row?.messages||[]).some(m=>m.unread===true||(Array.isArray(m.labelIds)&&m.labelIds.includes('UNREAD')))}
function cv19MailOverdue(row,now=Date.now()){const age=Date.parse(row?.m?.date);return !row?.hidden&&!row?.automatic&&!row?.done&&Number.isFinite(age)&&now-age>=3*86400000;}
function cv19MailMatches(row,query){
 const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const tokens=norm(query).split(' ').filter(Boolean);
 if(!tokens.length)return true;
 const fields=[row?.who?.record?.name,row?.who?.email,...(row?.messages||[]).flatMap(m=>[m.from,m.fromEmail,m.fromName,m.subject,m.snippet])].map(norm);
 return tokens.every(t=>fields.some(f=>f.includes(t)||f.replace(/ /g,'').includes(t)));
}
function cv19BookingAliases(a,l){
 const keys=[];
 const add=(prefix,value)=>{if(value!==undefined&&value!==null&&String(value).trim())keys.push(prefix+String(value))};
 add('appt:',a?.id);add('lead:',a?.siteLeadId);add('lead:',l?.id);
 add('sub:',a?.siteSubmissionId);add('sub:',l?.submission_id);
 if(String(a?.id||'').startsWith('site-rdv-'))add('sub:',String(a.id).slice(9));
 return [...new Set(keys)];
}
function cv19MergeBookingRows(candidates){
 const rows=(Array.isArray(candidates)?candidates:[]).filter(r=>r&&(r.a?.id||r.l?.id));
 const parent=rows.map((_,i)=>i),byKey=new Map();
 const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i};
 const join=(a,b)=>{a=root(a);b=root(b);if(a!==b)parent[b]=a};
 for(const [i,r] of rows.entries())for(const key of cv19BookingAliases(r.a,r.l)){if(byKey.has(key))join(byKey.get(key),i);else byKey.set(key,i)}
 const groups=new Map();
 rows.forEach((r,i)=>{const k=root(i);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r)});
 return [...groups.values()].map(group=>{
  const stamp=r=>Date.parse(r.a?._updatedAt||r.a?.updatedAt||r.a?.createdAt||'')||0;
  const canonical=r=>Number(!!r.a)*8+Number(!!r.a?.siteLeadId)*2+Number(String(r.a?.id||'').startsWith('site-rdv-'))+Number(!!r.l);
  const best=[...group].sort((a,b)=>Number(!!b.a)-Number(!!a.a)||stamp(b)-stamp(a)||canonical(b)-canonical(a))[0];
  const members=group.map(r=>r.a).filter(Boolean);
  return {...best,members,unseen:!!best.active&&!members.some(a=>!!a.newRdvSeenAt)&&group.some(r=>r.unseen)};
 });
}
/* Contrôle atelier privé : ne modifie ni les données financières, ni la fiche de réception signée. */
const CV19_HANDOVER_CHECKS=[
 ['finish','Finitions / résultat final contrôlés'],
 ['clean','Véhicule et zones travaillées propres'],
 ['parts','Clés et accessoires présents'],
 ['instructions','Consignes d’entretien prêtes'],
 ['balance','Solde client vérifié (sans déclarer payé)'],
 ['photos','Photos finales réalisées si utiles']
];
function cv19HandoverState(record){
 const data=record&&typeof record==='object'?record:{},checks={};
 for(const [key] of CV19_HANDOVER_CHECKS){const v=data.checks?.[key];checks[key]=['ok','na'].includes(v)?v:''}
 const checked=Object.values(checks).filter(v=>v==='ok').length,notApplicable=Object.values(checks).filter(v=>v==='na').length;
 return {checks,checked,notApplicable,total:CV19_HANDOVER_CHECKS.length,updatedAt:typeof data.updatedAt==='string'&&Number.isFinite(Date.parse(data.updatedAt))?data.updatedAt:''};
}
function cv19HandoverRecord(input,now){const normalized=cv19HandoverState({checks:input});return{version:1,checks:normalized.checks,updatedAt:new Date(now).toISOString()}}
function cv19HandoverRevision(data){const x=cv19HandoverState(data);return JSON.stringify([x.checks,x.updatedAt])}
/* Fiche client : seuls les règlements explicitement rattachés sont comptés. */
function cv19ClientLedger(records,appointments,quotes,payments,signedCents){
 const clients=new Set((records||[]).filter(c=>c?.id).map(c=>String(c.id)));
 const scoped=(appointments||[]).filter(a=>a?.id&&clients.has(String(a.clientId)));
 const appts=new Map(scoped.map(a=>[String(a.id),a]));
 const financeGroups=typeof cvNightFinanceBookingGroups==='function'?cvNightFinanceBookingGroups(appointments||[]).filter(g=>g.members.some(a=>clients.has(String(a.clientId)))):null;
 if(financeGroups)for(const g of financeGroups){if(g.conflict)continue;for(const a of g.members)appts.set(String(a.id),a)}
 const quoteMap=new Map((quotes||[]).filter(q=>q?.id&&clients.has(String(q.clientId))).map(q=>[String(q.id),q]));
 const values=new Map(),rows=[],journal=cvNightFinanceCanonicalMovements(payments);let gross=0,refunds=0,unallocatedQuote=0,invalid=0;
 const linkedToClient=p=>p?.apptId?appts.has(String(p.apptId)):p?.quoteId&&quoteMap.has(String(p.quoteId));
 const journalIssues=journal.issues.filter(issue=>issue.variants.some(linkedToClient));
 const duplicateCash=journal.rows.filter(p=>journal.duplicateIds.has(String(p.id))&&linkedToClient(p)).length;
 const cents=cvNightFinanceCents;
 for(const p of journal.rows){
  const a=p.apptId?appts.get(String(p.apptId)):null,q=!p.apptId&&p.quoteId?quoteMap.get(String(p.quoteId)):null;if(!a&&!q)continue;
  const amount=cents(p.amount),value=amount===null?null:signedCents(p);
  if(amount===null)invalid++;else{if(p.type==='Remboursement')refunds+=amount;else gross+=amount;if(a)values.set(String(a.id),(values.get(String(a.id))||0)+value);else unallocatedQuote+=value}
  rows.push({id:p.id,date:p.date,method:String(p.method||'Autre'),type:String(p.type||'Paiement'),label:String(a?.service||q?.number||q?.service||'Règlement'),vehicle:String(a?.vehicle||q?.vehicle||''),value,quoteOnly:!!q,duplicate:journal.duplicateIds.has(String(p.id)),receipt:!!p.portalSessionId});
 }
 const groups=financeGroups||cv19MergeBookingRows([...appts.values()].map(a=>({a,active:a.status!=='Annulé',unseen:false})));
 const gAlias=(g,m)=>g.aliases||m.length>1;let finished=0,upcoming=0,duplicates=financeGroups?0:Math.max(0,scoped.length-appts.size),uncertain=0,overpaid=0;
 for(const group of groups){const members=group.members||[group.a],a=group.a;if(!a)continue;
  const price=cents(a.price),states=new Set(members.map(x=>String(x.status||''))),prices=new Set(members.map(x=>cents(x.price)));
  if(gAlias(group,members))duplicates++;
  if(group.allCancelled)continue;
  if(group.conflict||states.size>1||prices.size>1||price===null||cvNightFinanceGroupJournalIssue(journal,{...group,ids:group.ids||members.map(x=>String(x.id)),members})||cvNightFinanceGroupQuoteOnly(journal,{...group,members}).length){uncertain++;continue}
  if(a.status==='Annulé')continue;const paid=members.reduce((sum,x)=>sum+(values.get(String(x.id))||0),0),due=Math.max(0,price-paid);
  if(paid>price)overpaid++;if(['Terminé','Livré'].includes(a.status))finished+=due;else upcoming+=due;
 }
 rows.sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
 return{gross,refunds,net:gross-refunds,finished,upcoming,unallocatedQuote,duplicates,uncertain,invalid,overpaid,rows,journalIssues:journalIssues.length,duplicateCash};
}
/* Recherche CRM normalisée : accent, espaces, téléphone, immatriculation. */
function cv19ContactMatches(value, query){
 const text=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const compact=v=>text(v).replace(/ /g,'');
 const terms=text(query).split(' ').filter(Boolean);
 if(!terms.length)return true;
 const allowed=['name','clientName','phone','clientPhone','email','clientEmail','address','clientAddress','vehicle','plate','service','source','stage','date','created_at','createdAt','preferred_date','followup','number','status','notes','message'];
 const payloadAllowed=['Plaque','Année du véhicule','Option souhaitée','Teinte souhaitée','_reference'];
 const rows=Array.isArray(value)?value:[value];const values=[];
 for(const r of rows){if(!r||typeof r!=='object')continue;for(const k of allowed){if(r[k]!=null&&typeof r[k]!=='object'){values.push(String(r[k]));if(/phone/i.test(k)){const p=String(r[k]).replace(/\D/g,'');if(p.startsWith('33')&&p.length===11)values.push('0'+p.slice(2));if(p.startsWith('0')&&p.length===10)values.push('33'+p.slice(1));}}}
 for(const p of [r.payload,r.siteBookingDetails])if(p&&typeof p==='object')for(const k of payloadAllowed)if(p[k]!=null&&typeof p[k]!=='object')values.push(String(p[k]));
 if(r.date||r.preferred_date){const d=new Date(r.date||r.preferred_date);if(Number.isFinite(d.getTime()))values.push(d.toLocaleDateString('fr-FR',{timeZone:'Europe/Paris'}))}
 }
 const long=values.map(text).join(' '),packed=values.map(compact);
 return terms.every(t=>long.includes(t)||packed.some(x=>x.includes(t)));
}
function cv19ClientFilterMatch(records,apps,filter,now=Date.now()){
 const recent=(apps||[]).some(a=>!['Annulé','Terminé','Livré'].includes(a.status)&&Number.isFinite(Date.parse(a.date))&&Date.parse(a.date)>=now-3600000);
 const history=(apps||[]).some(a=>['Terminé','Livré'].includes(a.status));
 const noAppts=!(apps||[]).some(a=>a.status!=='Annulé');
 const missing=!records.some(c=>String(c.phone||'').trim())||!records.some(c=>String(c.email||'').trim());
 return filter==='next'?recent:filter==='history'?history:filter==='none'?noAppts:filter==='incomplete'?missing:true;
}
/* Custom Valley: owner CRM. Existing collections remain the source of truth. */
/* Client history is a read-only projection of the same booking groups as Planning. */
/* Existing contacts are grouped only for display. A shared email is not proof of identity. */
function cv19ContactIdentityKeys(r){
 const name=String(r?.name||r?.clientName||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const raw=String(r?.email||r?.clientEmail||'').trim().toLowerCase(),email=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(raw)?raw:'';
 let phone=String(r?.phone||r?.clientPhone||'').replace(/\D/g,'');if(phone.startsWith('0033')&&phone.length===13)phone='0'+phone.slice(4);else if(phone.startsWith('33')&&phone.length===11)phone='0'+phone.slice(2);if(phone.length<7)phone='';
 return{name,email,phone}
}
function cv19ContactIdentityPair(a,b){
 const x=cv19ContactIdentityKeys(a),y=cv19ContactIdentityKeys(b),sameEmail=!!(x.email&&x.email===y.email),samePhone=!!(x.phone&&x.phone===y.phone),shared=sameEmail||samePhone;
 const contradiction=!!(x.name&&y.name&&x.name!==y.name||x.email&&y.email&&x.email!==y.email||x.phone&&y.phone&&x.phone!==y.phone);
 return{shared,compatible:shared&&!contradiction&&!a?.cvContactDistinct&&!b?.cvContactDistinct&&(!!(x.name&&x.name===y.name)||sameEmail&&samePhone)}
}
function cv19ContactDisplayGroups(records,mode='client'){
 const groups=[],byKey=new Map(),byId=new Map(),keyList=r=>{const x=cv19ContactIdentityKeys(r);return [x.email?'email:'+x.email:'',x.phone?'phone:'+x.phone:'',x.name?'name:'+x.name:''].filter(Boolean)};
 const score=r=>['name','phone','email','address','vehicle','plate','notes'].reduce((n,k)=>n+Number(!!r?.[k]),0);
 const stamp=r=>Date.parse(r?.updatedAt||r?._updatedAt||r?.createdAt||'')||0;
 for(const r of records||[]){if(!r?.id)continue;const rid=String(r.id);if(byId.has(rid)){const old=byId.get(rid);if(JSON.stringify(old.record)!==JSON.stringify(r))old.group.ambiguous=true;continue}
  const keys=keyList(r),candidates=[...new Set(keys.flatMap(k=>[...(byKey.get(k)||[])]))],eligible=candidates.filter(g=>g.records.every(a=>cv19ContactIdentityPair(a,r).compatible));
  const group=eligible.length===1?eligible[0]:{key:'id:'+rid,record:r,records:[],ambiguous:false};
  if(eligible.length!==1)groups.push(group);
  if(candidates.some(g=>g!==group)||eligible.length>1){group.ambiguous=true;for(const g of candidates)if(g!==group)g.ambiguous=true}
  group.records.push(r);byId.set(rid,{record:r,group});if(mode==='prospect'?stamp(r)>stamp(group.record):score(r)>score(group.record))group.record=r;
  for(const key of keys){if(!byKey.has(key))byKey.set(key,new Set());byKey.get(key).add(group)}
 }
 return groups
}
function cv19ProspectSuppressionKey(record){
 const x=cv19ContactIdentityKeys(record);
 return x.name&&(x.email||x.phone)?'identity:'+ (x.email?'email:'+x.email:'phone:'+x.phone)+'|name:'+x.name:'';
}
function cv19ContactMatchesUniqueGroup(records,groups,row,matcher){
 const ids=new Set((records||[]).map(r=>String(r.id))),found=(groups||[]).filter(g=>g.records.some(r=>matcher(r,row)));
 return found.length===1&&found[0].records.some(r=>ids.has(String(r.id)));
}
/* Client archives keep every booking, quote and cash-journal association. */
function cv19ClientStoredArchived(records){return !!records?.length&&records.every(c=>!!c.cvClientArchivedAt)}
function cv19ClientOpenQuotes(snapshot,ids,apps){
 return (snapshot?.quotes||[]).filter(q=>ids.has(String(q.clientId))&&!['Refusé','Expiré','Annulé'].includes(q.status)&&!(['Accepté','Payé','Acompte payé'].includes(q.status)&&apps.some(a=>String(a.quoteId||'')===String(q.id)&&['Terminé','Livré'].includes(a.status))));
}
function cv19ClientArchivePlan(snapshot,records,action='archive'){
 const ids=new Set((records||[]).filter(r=>r?.id).map(r=>String(r.id))),current=(snapshot?.clients||[]).filter(c=>ids.has(String(c.id)));
 if(!ids.size||current.length!==ids.size)return{ok:false,reason:'Fiche cliente modifiée ou introuvable. Actualise les contacts.'};
 if(action==='restore')return current.some(c=>c.cvClientArchivedAt)?{ok:true,records:current}:{ok:false,reason:'Cette fiche est déjà active.'};
 if(action!=='archive')return{ok:false,reason:'Action invalide.'};
 if(cv19ClientStoredArchived(current))return{ok:false,reason:'Cette fiche est déjà archivée.'};
 const apps=(snapshot?.appts||[]).filter(a=>ids.has(String(a.clientId)));
 if(apps.some(a=>!['Annulé','Terminé','Livré'].includes(a.status)))return{ok:false,reason:'Un rendez-vous est encore actif. Termine-le ou annule-le avant d’archiver.'};
 if(cv19ClientOpenQuotes(snapshot,ids,apps).length)return{ok:false,reason:'Un devis est encore ouvert. Clôture-le ou traite-le avant d’archiver.'};
 for(const a of apps.filter(a=>['Terminé','Livré'].includes(a.status))){const f=cvNightAppointmentFinanceOverview(snapshot,a.id);if(f.due===null||f.due>0||f.issues.length)return{ok:false,reason:'Un solde de prestation reste à recevoir ou à vérifier.'}}
 return{ok:true,records:current}
}
function cv19ClientArchiveView(snapshot,records){
 if(!cv19ClientStoredArchived(records))return false;
 const ids=new Set(records.map(r=>String(r.id))),apps=(snapshot?.appts||[]).filter(a=>ids.has(String(a.clientId))),active=apps.some(a=>!['Annulé','Terminé','Livré'].includes(a.status));
 const quoteActive=cv19ClientOpenQuotes(snapshot,ids,apps).length>0;
 return !active&&!quoteActive
}
function cv19ClientDeleteBlock(snapshot,id){
 const key=String(id??'');if(!key)return '';
 return (snapshot?.appts||[]).some(a=>String(a.clientId||'')===key)||(snapshot?.quotes||[]).some(q=>String(q.clientId||'')===key)||(snapshot?.payments||[]).some(p=>String(p.clientId||'')===key)?'Historique lié : conserve la fiche client et utilise Archiver depuis l’espace propriétaire.':'';
}
function cv19ClientAppointments(snapshot,records,display=null){
 const ids=new Set((records||[]).filter(r=>r?.id).map(r=>String(r.id))),view=display||(typeof cvNightPlanningDisplay==='function'?cvNightPlanningDisplay(snapshot):{rows:snapshot?.appts||[],conflicts:[]});
 const rows=view.rows.filter(a=>a?.id&&ids.has(String(a.clientId))).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
 const rowIds=new Set(rows.map(a=>String(a.id)));
 return{rows,conflicts:(view.conflicts||[]).filter(g=>g.ids.some(id=>rowIds.has(String(id))))};
}
function cv19AppointmentPlateInput(value,previous=''){
 const raw=String(value??'').trim(),old=String(previous??'').trim();
 if(raw===old)return{ok:true,value:old};
 if(!raw)return{ok:true,value:''};
 if(raw.length>24||!/^[- A-Za-z0-9]+$/.test(raw)||raw.replace(/[^A-Za-z0-9]/g,'').length<2||raw.replace(/[^A-Za-z0-9]/g,'').length>16)return{ok:false,message:'Immatriculation invalide. Saisis uniquement les lettres, chiffres et séparateurs de la plaque.'};
 return{ok:true,value:raw.toUpperCase().replace(/ +/g,' ')}
}
function cv19SignedAppointmentPlates(snapshot,appointment){
 if(!appointment?.id)return [];
 const record=snapshot?.settings?.cvIntakes?.[String(appointment.id)];
 return (record?.signed||[]).filter(x=>x?.document&&String(x.document.reference)===String(appointment.id)&&String(x.document.plate||'').trim()).map(x=>String(x.document.plate).trim());
}
function cv19VehicleHistory(records,appointments,extract=()=>({})){
 const clean=v=>String(v??'').trim(),norm=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),plateKey=v=>norm(v).replace(/ /g,'');
 const groups=new Map(),assignments=new Map();
 function add(model,plate,year,appt,plateConflict=''){
  model=clean(model);plate=clean(plate);year=clean(year);const compact=plateKey(plate),modelKey=norm(model);
  if(!modelKey&&!compact&&!appt)return;
  // No plate means an unconfirmed vehicle identity, even when a model matches.
  const key=plateConflict?'conflict:'+String(appt.id):compact?'plate:'+compact:modelKey?'model:'+modelKey:'unknown';
  if(!groups.has(key))groups.set(key,{key,plate:compact?plate.toUpperCase():'',models:new Map(),years:new Set(),appointments:[],unknown:!compact,plateConflict});
  const group=groups.get(key);if(modelKey&&!group.models.has(modelKey))group.models.set(modelKey,model);if(year)group.years.add(year);
  if(appt?.id){group.appointments.push(appt);assignments.set(String(appt.id),key)}
 }
 for(const r of records||[])add(r?.vehicle,r?.plate,r?.vehicleYear,null);
 for(const a of appointments||[]){const d=extract(a)||{},plates=[a.plate,d.plate,a.siteBookingDetails?.Plaque,...(Array.isArray(d.signedPlates)?d.signedPlates:[])].map(clean).filter(Boolean),distinct=new Map();for(const p of plates){const k=plateKey(p);if(k&&!distinct.has(k))distinct.set(k,p.toUpperCase())}const conflict=distinct.size>1?[...distinct.values()].join(' / '):'';add(a.vehicle||d.model,conflict?'':plates[0]||'',d.year,a,conflict)}
 const rows=[...groups.values()].map(g=>{const models=[...g.models.values()],years=[...g.years];const label=[models.join(' / ')||'Véhicule non renseigné',years.length===1?years[0]:'',g.plateConflict?'Plaques à vérifier : '+g.plateConflict:g.plate||'Immatriculation non attribuée',models.length>1||years.length>1?'À vérifier':''].filter(Boolean).join(' · ');return {key:g.key,label,plate:g.plate,count:g.appointments.length,unknown:g.unknown,conflict:!!g.plateConflict||models.length>1||years.length>1}});
 rows.sort((a,b)=>Number(a.unknown)-Number(b.unknown)||a.label.localeCompare(b.label,'fr'));
 return{rows,assignments};
}
function cv19FilterVehicleAppointments(rows,history,key='all'){
 return key==='all'?(rows||[]):(rows||[]).filter(a=>history.assignments.get(String(a.id))===key)
}
function installCv19(){
 const clean=v=>String(v??'').trim();
 const has=v=>v!==undefined&&v!==null&&clean(v)!=='';
 const safeDate=v=>has(v)&&Number.isFinite(Date.parse(v))?fmtDT(v):'Non renseigné';
 const email=v=>v163Email(v),phone=v=>v17Phone(v);
 const same=(a,b)=>{if(!a||!b)return false;const ia=cv19ContactIdentityKeys(a),ib=cv19ContactIdentityKeys(b);if(ia.name&&ib.name&&ia.name!==ib.name||ia.phone&&ib.phone&&ia.phone!==ib.phone)return false;if(a.cvContactDistinct||b.cvContactDistinct){const known=r=>(state.clients||[]).includes(r)||(state.prospects||[]).includes(r);if(known(a)&&known(b))return a===b;const x=v17Norm(a.name||a.clientName),y=v17Norm(b.name||b.clientName);if(!x||!y||x!==y)return false}const e=email(a.email||a.clientEmail),f=email(b.email||b.clientEmail),p=phone(a.phone||a.clientPhone),q=phone(b.phone||b.clientPhone);return !!((e&&f&&e===f)||((!e||!f)&&p&&q&&p===q))};
 const matches=(records,row)=>records.some(r=>same(r,row));
 const sortDate=(a,b)=>String(b.created_at||b.createdAt||b.date||'').localeCompare(String(a.created_at||a.createdAt||a.date||''));
 const leads=()=>siteLeads||[];
 const leadFor=a=>a?leads().find(l=>a.siteLeadId&&l.id===a.siteLeadId||a.siteSubmissionId&&l.submission_id===a.siteSubmissionId||l.submission_id&&a.id==='site-rdv-'+l.submission_id):null;
 const apptFor=l=>(state.appts||[]).find(a=>a.siteLeadId===l.id||l.submission_id&&(a.siteSubmissionId===l.submission_id||a.id==='site-rdv-'+l.submission_id));
 const readPrice=l=>{const p=l?.payload||{},raw=clean(p['Prix vitres teintées']||p['Tarif indicatif lustrage']||p['Tarif indicatif lustrage des phares']||p.Tarif);return /^\d+(?:[ \u00a0\u202f]\d{3})*(?:[,.]\d{1,2})?\s*€\s*$/.test(raw)?Number(raw.replace(/[\s€]/g,'').replace(',','.')):null};
 const details=(l,a)=>{const p=l?.payload||a?.siteBookingDetails||{};return {'Année du véhicule':p['Année du véhicule'],'Immatriculation':p.Plaque,'Carrosserie':p['Type de véhicule']||p['Carrosserie lustrage'],'Vitres à teinter':p['Option souhaitée'],'Teinte':p['Teinte souhaitée'],'Formule':p['Formule lustrage']==='brillance'?'Brillance · 1 passe':p['Formule lustrage']==='correction'?'Correction · 2 passes':p['Formule lustrage'],'Céramique':p['Traitement céramique souhaité'],'Phares':p['Nombre de phares à lustrer'],'Lieu':p.Lieu,'Durée réservée':p.Durée,'Tarif transmis':p['Prix vitres teintées']||p['Tarif indicatif lustrage']||p['Tarif indicatif lustrage des phares']||p.Tarif,'CGV acceptées':p._cgv_accepted_at?safeDate(p._cgv_accepted_at):undefined,'Référence':p._reference}};
 const labelRows=rows=>`<dl class="cv19-details">${Object.entries(rows).filter(([,v])=>has(v)).map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
 const identity=(records)=>{const fields=['name','phone','email','address','notes'];return Object.fromEntries(fields.map(k=>[k,records.map(r=>r[k]).find(has)||'']))};
 const section=(title,body,count)=>`<section class="cv19-section"><h3>${esc(title)}${count!==undefined?` <span class="pill">${count}</span>`:''}</h3>${body}</section>`;
 const stats=()=>{const clients=v17ClientGroups(),prospects=v17ProspectGroups().filter(g=>clients.filter(c=>matches(c.records,g.record)).length!==1),site=leads().filter(l=>!['traite','archive'].includes(l.status)&&!apptFor(l)&&l.payload?._booking_status!=='confirmed'),due=prospects.filter(g=>!['Gagné','Perdu'].includes(g.record.stage)&&g.record.followup&&g.record.followup<=todayKey());return {clients,prospects,site,due}};
 const appointments=(records,display=null)=>cv19ClientAppointments(state,records,display).rows;
 const upcoming=arr=>arr.filter(a=>Date.parse(a.date)>=Date.now()-3600000&&!['Annulé','Terminé','Livré'].includes(a.status)).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
 // Prefer existing contact associations; never merge or delete records.
 function contactMail(records){const ids=new Set(records.map(r=>String(r.id)));return cv18MailRows().filter(row=>!row.hidden&&row.messages.some(m=>{const found=cv18Contact(m);return !found.ambiguous&&!!found.record&&ids.has(String(found.record.id))}))}
 function quoteRows(records){const ids=new Set(records.map(r=>String(r.id))),groups=v17ClientGroups();return (state.quotes||[]).filter(q=>{if(q.clientId)return ids.has(String(q.clientId));if(!matches(records,q))return false;const found=groups.filter(g=>matches(g.records,q));return found.length===1&&found[0].records.some(r=>ids.has(String(r.id)))}).sort(sortDate)}
 const exactClient=r=>{const found=v17ClientGroups().filter(g=>matches(g.records,r));return found.length===1?found[0]:null};
 function actionRows(rows,kind,display){return rows.map((r,i)=>`<button type="button" class="cv19-row" data-cv19-${kind}="${i}">${display(r)}</button>`).join('')}
 function bindRows(root,kind,rows,fn){root.querySelectorAll(`[data-cv19-${kind}]`).forEach(b=>b.onclick=()=>fn(rows[Number(b.dataset['cv19'+kind[0].toUpperCase()+kind.slice(1)])]))}
 const mailDisplay=r=>`<span><b>${esc(r.m.subject||'Sans objet')}</b><small>${esc(r.who.email||r.m.from||'')} · ${safeDate(r.m.date)}</small></span><span class="pill">${r.done?'Traité':'À traiter'}</span>`;
 const appointmentDisplay=a=>{const l=leadFor(a),p=details(l,a);return `<span><b>${esc(a.service||'Prestation')}</b><small>${safeDate(a.date)} · ${esc(a.vehicle||'Véhicule non renseigné')}</small>${[p['Vitres à teinter'],p.Teinte,p.Formule,p['Année du véhicule'],p.Immatriculation||a.plate].filter(has).length?`<small>${esc([p['Vitres à teinter'],p.Teinte,p.Formule,p['Année du véhicule'],p.Immatriculation||a.plate].filter(has).join(' · '))}</small>`:''}</span><span class="cv19-end">${has(a.price)&&(+a.price>0||readPrice(l)===0)?`<b>${euro(a.price)}</b>`:''}<span class="status ${statusClass(a.status)}">${esc(a.status)}</span></span>`};
 function groupView(group){if(!group)return;const c=group.record,records=group.records,contact=identity([c,...records]),storedArchived=cv19ClientStoredArchived(records),anyArchived=records.some(r=>r.cvClientArchivedAt),archiveView=cv19ClientArchiveView(state,records),allClientGroups=v17ClientGroups(),clientHistory=cv19ClientAppointments(state,records),apps=clientHistory.rows,next=upcoming(apps),old=apps.filter(a=>!next.includes(a)),qs=quoteRows(records),ms=contactMail(records),requests=leads().filter(l=>apps.some(a=>leadFor(a)?.id===l.id)||!apptFor(l)&&cv19ContactMatchesUniqueGroup(records,allClientGroups,l,same)).sort(sortDate),related=(state.prospects||[]).filter(p=>cv19ContactMatchesUniqueGroup(records,allClientGroups,p,same));
 const ledger=cv19ClientLedger(records,state.appts||[],qs,state.payments||[],cvNightSignedPaymentCents),money=c=>euro(c/100);
 const ledgerBody=`<div class="cv19-contactcard"><div class="cv19-ledger-grid"><div><small>Net encaissé</small><b>${money(ledger.net)}</b></div><div><small>Reste · prestations terminées</small><b>${money(ledger.finished)}</b></div><div><small>Reste · autres RDV</small><b>${money(ledger.upcoming)}</b></div></div><p class="sub">Encaissements ${money(ledger.gross)} · remboursements ${money(ledger.refunds)}. Les devis non réglés ne sont pas comptés comme encaissements.</p>${ledger.unallocatedQuote!==0?'<p class="sub">Règlements rattachés seulement aux devis : '+money(ledger.unallocatedQuote)+' (non déduits du reste des RDV).</p>':''}${ledger.duplicates||ledger.uncertain||ledger.invalid||ledger.overpaid||ledger.journalIssues||ledger.duplicateCash?'<p class="notice">'+esc([ledger.duplicates?ledger.duplicates+' groupe(s) de RDV avec alias, comptés une seule fois':'',ledger.uncertain?ledger.uncertain+' RDV aux données incohérentes, exclus du reste':'',ledger.invalid?ledger.invalid+' montant(s) invalide(s), à vérifier':'',ledger.overpaid?ledger.overpaid+' trop-perçu(s), à vérifier':'',ledger.journalIssues?ledger.journalIssues+' mouvement(s) contradictoire(s) exclu(s) des encaissements nets':'',ledger.duplicateCash?ledger.duplicateCash+' règlement(s) avec copie identique, compté(s) une seule fois':''].filter(Boolean).join(' · '))+'</p>':''}</div>`;
 const ledgerRows=actionRows(ledger.rows,'payment',p=>`<span><b>${esc(p.type)} · ${esc(p.label)}</b><small>${safeDate(p.date)} · ${esc(p.method)}${p.vehicle?' · '+esc(p.vehicle):''}${p.quoteOnly?' · Devis seulement':''}${p.duplicate?' · Copie identique':''}${p.receipt?' · Reçu conservé':''}</small></span><b class="${p.value!==null&&p.value<0?'red':'green'}">${p.value===null?'À vérifier':money(p.value)}</b>`);
 const ledgerSection=section('Règlements liés',ledgerBody+(ledger.rows.length>8?'<details><summary>Voir les '+ledger.rows.length+' règlements</summary>'+ledgerRows+'</details>':ledgerRows||empty('Aucun règlement rattaché à cette fiche')),ledger.rows.length);
 const vehicleHistory=cv19VehicleHistory(records,apps,a=>{const l=leadFor(a),d=details(l,a);return{model:l?.vehicle,plate:d.Immatriculation,year:d['Année du véhicule'],signedPlates:cv19SignedAppointmentPlates(state,a)}});
 const historyFilter=vehicleHistory.rows.length?'<div class="cv19-filter"><label for="cv19VehicleHistoryFilter">Filtrer les rendez-vous par véhicule</label><select id="cv19VehicleHistoryFilter"><option value="all">Tous les véhicules</option>'+vehicleHistory.rows.map((v,i)=>'<option value="'+i+'">'+esc(v.label)+' ('+v.count+' RDV)</option>').join('')+'</select></div><p class="sub">Les dossiers sans plaque restent séparés : aucune attribution automatique. Devis, mails et règlements ne sont pas filtrés.</p>':'';
 const historyHtml=(future,past)=>section('Prochains rendez-vous',actionRows(future,'next',appointmentDisplay)||empty('Aucun rendez-vous à venir dans cette vue'),future.length)+section('Historique rendez-vous',actionRows(past,'past',appointmentDisplay)||empty('Aucun ancien rendez-vous dans cette vue'),past.length);
 const vehicleList=vehicleHistory.rows.length?'<ul class="cv19-vehicles">'+vehicleHistory.rows.map(v=>'<li>'+esc(v.label)+' <small>('+v.count+' RDV)</small></li>').join('')+'</ul>':empty('Aucun véhicule renseigné');
 const historyWarning=clientHistory.conflicts.length?'<p class="notice">'+clientHistory.conflicts.length+' groupe(s) de fiches de rendez-vous à vérifier. Les fiches distinctes restent consultables.</p>':'';

 sheet.innerHTML=`<div class="cv19-sheethead"><div><small>FICHE CLIENT${storedArchived?' · ARCHIVÉE':''}</small><h2>${esc(contact.name||'Client')}</h2><p>${apps.length} rendez-vous · ${qs.length} devis · ${ms.length} conversation(s) Gmail</p>${group.ambiguous?'<p class="notice">Identité ou coordonnées communes avec une autre fiche : les dossiers restent séparés.</p>':''}${storedArchived&&!archiveView?'<p class="notice">Une nouvelle activité existe pour ce client archivé. Réactive sa fiche pour créer une nouvelle prestation.</p>':''}</div><button class="ghost" id="cv19Close">Fermer</button></div><div class="cv19-contactcard">${labelRows({'Téléphone':contact.phone||'Non renseigné','E-mail':contact.email||'Non renseigné','Adresse':contact.address,'Notes':contact.notes})}<div class="cv19-buttons">${contact.phone?`<a class="ghost" href="tel:${esc(contact.phone.replace(/[^+\d]/g,''))}">Appeler</a>`:''}${email(contact.email)?`<a class="ghost" href="mailto:${esc(email(contact.email))}">Écrire</a>`:''}<button class="ghost" id="cv19Edit">Modifier</button><button class="primary" id="cv19NewAppt" ${c.cvClientArchivedAt?'disabled':''}>+ RDV</button><button class="ghost" id="cv19NewQuote" ${c.cvClientArchivedAt?'disabled':''}>+ Devis</button><button class="ghost" id="cv19ClientArchiveAction">${anyArchived?'Restaurer la fiche':'Archiver la fiche'}</button></div></div>${section('Véhicules',vehicleList+historyFilter)}${historyWarning}<div id="cv19VehicleHistoryRows">${historyHtml(next,old)}</div>${section('Devis',actionRows(qs,'quote',q=>`<span><b>${esc(q.number||'Devis')} · ${esc(q.service||'')}</b><small>${safeDate(q.date)} · ${esc(q.status||'')}</small></span><b>${euro(q.total)}</b>`)||empty('Aucun devis lié'),qs.length)}${ledgerSection}${section('Conversations Gmail',actionRows(ms,'mail',mailDisplay)||empty('Aucune conversation synchronisée pour ce contact'),ms.length)}${section('Demandes du site',actionRows(requests,'lead',l=>`<span><b>${esc(l.service||'Demande')}</b><small>Reçue le ${safeDate(l.created_at)}</small></span><span class="pill">${l.payload?._booking_status==='confirmed'?'RDV confirmé':esc(siteLeadStatusLabel(l.status))}</span>`)||empty('Aucune demande du site liée'),requests.length)}${related.length?section('Anciens prospects liés',related.map(p=>`<p class="sub">${esc(p.service||'Demande')} · ${esc(p.stage||'Nouveau')}${p.notes?' · '+esc(p.notes):''}</p>`).join(''),related.length):''}`;
 document.getElementById('cv19ClientArchiveAction').onclick=()=>archiveClientSheet(group,anyArchived?'restore':'archive');
 document.getElementById('cv19Close').onclick=closeM;document.getElementById('cv19Edit').onclick=()=>modal('clientEdit',c.id);document.getElementById('cv19NewAppt').onclick=()=>modal('appt',c.id);document.getElementById('cv19NewQuote').onclick=()=>{modal('quote');const select=document.getElementById('qclient');if(select){select.value=c.id;if(select.value===c.id){quoteClientPrefill();smartQuoteCalc()}}};
 const historyRoot=document.getElementById('cv19VehicleHistoryRows'),vehicleSelect=document.getElementById('cv19VehicleHistoryFilter');
 const bindHistory=(future,past)=>{bindRows(historyRoot,'next',future,a=>{if(a)modal('apptEdit',a.id)});bindRows(historyRoot,'past',past,a=>{if(a)modal('apptEdit',a.id)})};bindHistory(next,old);
 if(vehicleSelect)vehicleSelect.onchange=()=>{const key=vehicleSelect.value==='all'?'all':vehicleHistory.rows[Number(vehicleSelect.value)]?.key;if(!key)return;const future=cv19FilterVehicleAppointments(next,vehicleHistory,key),past=cv19FilterVehicleAppointments(old,vehicleHistory,key);historyRoot.innerHTML=historyHtml(future,past);bindHistory(future,past)};
 bindRows(sheet,'quote',qs,q=>modal('quoteView',q.id));bindRows(sheet,'payment',ledger.rows,p=>{if(p&&!p.duplicate&&!p.receipt)modal('payEdit',p.id);else alert('Ce mouvement est conservé sans modification. Consulte le journal des règlements.')});bindRows(sheet,'mail',ms,cv18MailThread);bindRows(sheet,'lead',requests,leadView);bindIds(sheet);mb.classList.remove('hide')}
 function archiveClientSheet(group,action){
 if(memberMode||!group)return;
 const ids=JSON.stringify(group.records.map(r=>String(r.id)).sort()),plan=cv19ClientArchivePlan(state,group.records,action),restoring=action==='restore',title=restoring?'Restaurer la fiche client':'Archiver la fiche client';
 const root=document.createElement('section'),h=document.createElement('h2'),name=document.createElement('b'),p=document.createElement('p'),actions=document.createElement('div'),back=document.createElement('button'),confirmButton=document.createElement('button');
 h.textContent=title;name.textContent=group.record.name||'Client';p.className=plan.ok?'sub':'notice';p.textContent=plan.ok?(restoring?'La fiche reviendra parmi les clients actifs. Son historique est conservé.':'La fiche sera rangée dans Archives. Tous ses rendez-vous, devis, règlements et documents restent accessibles.'):plan.reason;
 actions.className='actions';back.type=confirmButton.type='button';back.className='ghost';back.textContent='Retour au client';confirmButton.className='primary';confirmButton.textContent=restoring?'Confirmer la restauration':'Confirmer l’archivage';confirmButton.disabled=!plan.ok;
 back.onclick=()=>{const current=v17ClientGroups().find(g=>g.records.some(r=>r.id===group.record.id));if(current)groupView(current);else closeM()};
 confirmButton.onclick=async()=>{if(confirmButton.disabled||memberMode)return;const current=v17ClientGroups().find(g=>g.records.some(r=>String(r.id)===String(group.record.id)));if(!current||JSON.stringify(current.records.map(r=>String(r.id)).sort())!==ids){p.className='notice';p.textContent='Les fiches ont changé. Reviens à la fiche client pour vérifier.';confirmButton.disabled=true;return}
  const check=cv19ClientArchivePlan(state,current.records,action);if(!check.ok){p.className='notice';p.textContent=check.reason;confirmButton.disabled=true;return}
  confirmButton.disabled=true;back.disabled=true;const stamp=isoNow(),before=check.records.map(r=>({r,stamp:r.cvClientArchivedAt}));for(const entry of before)entry.r.cvClientArchivedAt=restoring?'':stamp;
  try{await save(true);renderClients();const updated=v17ClientGroups().find(g=>g.records.some(r=>String(r.id)===String(group.record.id)));if(updated)groupView(updated);else closeM()}
  catch(e){for(const entry of before){if(entry.stamp===undefined)delete entry.r.cvClientArchivedAt;else entry.r.cvClientArchivedAt=entry.stamp}p.className='notice';p.textContent='Enregistrement impossible. Réessaie.';confirmButton.disabled=false;back.disabled=false}
 };
 actions.append(back,confirmButton);root.append(h,name,p,actions);sheet.replaceChildren(root);bindIds(sheet);mb.classList.remove('hide')
 }
 function leadView(l){if(!l)return;const ap=apptFor(l),known=exactClient(l),confirmed=l.payload?._booking_status==='confirmed';sheet.innerHTML=`<div class="cv19-sheethead"><div><small>DEMANDE SITE</small><h2>${esc(l.name||'Contact')}</h2><p>${esc(l.service||siteLeadFormLabel(l.form_name))} · ${confirmed?'RDV confirmé sur le site':esc(siteLeadStatusLabel(l.status))}</p></div><button class="ghost" id="cv19LeadClose">Fermer</button></div><div class="cv19-contactcard">${labelRows({'Téléphone':l.phone||'Non renseigné','E-mail':l.email||'Non renseigné','Véhicule':l.vehicle,'Reçue le':safeDate(l.created_at),'Date souhaitée':l.preferred_date?safeDate(l.preferred_date):'Non renseignée',...details(l),'Message':l.message})}</div><div class="cv19-buttons"><button class="ghost" id="cv19LeadClient">${known?'Ouvrir la fiche client':'Créer une fiche client'}</button><button class="primary" id="cv19LeadAppt">${confirmed&&!ap?'Synchroniser le RDV':ap?'Ouvrir le rendez-vous':'Préparer un RDV'}</button>${!ap&&!confirmed?'<button class="ghost" id="cv19LeadQuote">Créer un devis</button>':''}${!confirmed?`<button class="ghost" id="cv19LeadStatus">${l.status==='traite'?'Archiver':'Marquer traité'}</button>`:''}</div>`;
 document.getElementById('cv19LeadClose').onclick=closeM;document.getElementById('cv19LeadClient').onclick=()=>known?groupView(known):siteLeadToClient(l.id);document.getElementById('cv19LeadAppt').onclick=async()=>{if(ap)return modal('apptEdit',ap.id);if(!confirmed)return siteLeadToAppt(l.id);await loadSiteLeads(false);const synced=apptFor(l);if(synced)modal('apptEdit',synced.id);else alert('Le RDV confirmé n’est pas encore synchronisé. Aucun doublon ne sera créé.')};const q=document.getElementById('cv19LeadQuote'),st=document.getElementById('cv19LeadStatus');if(q)q.onclick=()=>siteLeadToQuote(l.id);if(st)st.onclick=async()=>{await siteLeadSetStatus(l.id,l.status==='traite'?'archive':'traite');closeM();v17RenderClients()};mb.classList.remove('hide')}
 const oldClientGroup=v17OpenClientGroup;
 v17OpenClientGroup=function(token){if(memberMode)return oldClientGroup(token);const group=v17ClientGroup(token);if(group)groupView(group)};
 const previousOwnerModal=modal;
 const ownerModal=function(t,id){if(memberMode)return previousOwnerModal(t,id);if(t==='clientView'){const group=v17ClientGroups().find(g=>g.records.some(c=>c.id===id));return group?groupView(group):previousOwnerModal(t,id)}previousOwnerModal(t,id);if(t==='apptEdit'){
 const a=apptBy(id);if(!a)return;const l=leadFor(a),c=clientBy(a.clientId),g=c&&v17ClientGroups().find(x=>x.records.some(r=>r.id===c.id)),box=document.createElement('section');box.className='cv19-contactcard cv19-apptinfo';box.innerHTML=`<h3>Client et réservation</h3>${labelRows({'Client':c?.name||l?.name||'Sans client','Téléphone':c?.phone||l?.phone||'Non renseigné','E-mail':c?.email||l?.email||'Non renseigné','Véhicule':a.vehicle||l?.vehicle||c?.vehicle,'Plaque du dossier (privée)':a.plate,'RDV':safeDate(a.date),'Réservation reçue le':safeDate(l?.created_at||a.createdAt),'Origine':l||a.siteSubmissionId?'Site internet':'Application','Statut du site':l?.payload?._booking_status==='confirmed'||a.siteBookingDetails?._booking_status==='confirmed'?'Confirmé en ligne':undefined,...details(l,a)})}${g?'<button type="button" class="ghost full" id="cv19ApptClient">Ouvrir la fiche client complète</button>':''}`;sheet.querySelector('h2')?.after(box);const b=box.querySelector('button');if(b)b.onclick=()=>groupView(g);const financeGroup=typeof cvNightFinanceGroupFor==='function'?cvNightFinanceGroupFor(state.appts||[],a.id):null;if(financeGroup?.conflict){const n=document.createElement('p');n.className='notice';n.textContent='Solde à vérifier : '+financeGroup.issues.join(' · ')+'. Aucun encaissement supplémentaire sur ce dossier avant vérification.';box.append(n)}readyControls(a,box);arrivalControls(a,box);cv19TrackingStatusControls(a,box);if(typeof cvNightAppointmentFinanceControls==='function')cvNightAppointmentFinanceControls(a,box);if(typeof cvNightMaterialControls==='function')cvNightMaterialControls(a,box);if(typeof cvIntakeControls==='function')cvIntakeControls(a,box);
 }else if(t==='prospectView'){const p=(state.prospects||[]).find(x=>x.id===id);if(!p)return;const ms=contactMail([p]),req=leads().filter(l=>same(p,l));const b=document.createElement('div');b.innerHTML=section('Conversations Gmail',actionRows(ms,'mail',mailDisplay)||empty('Aucun mail lié'),ms.length)+section('Demandes du site',actionRows(req,'lead',l=>`<span><b>${esc(l.service||'Demande')}</b><small>${safeDate(l.created_at)}</small></span>`)||empty('Aucune demande liée'),req.length);sheet.append(b);bindRows(b,'mail',ms,cv18MailThread);bindRows(b,'lead',req,leadView)} };
 // Boot restores the original role-aware modal; install owner wrapper afterwards.
 const installPrevious=installRoleInterface;installRoleInterface=function(){installPrevious();if(!memberMode)modal=ownerModal};
 const previousCard=apptCard;apptCard=function(a){if(memberMode)return previousCard(a);const c=clientBy(a.clientId),l=leadFor(a),p=details(l,a),website=l?.payload?._booking_status==='confirmed'||a.siteBookingDetails?._booking_status==='confirmed';return `<div class="item click cv19-plan-card" onclick="modal('apptEdit',decodeURIComponent('${encodeURIComponent(String(a.id)).replaceAll("'",'%27')}'))"><div class="row"><div><b>${esc(c?.name||l?.name||'Sans client')}</b><div class="sub">${safeDate(a.date)} · ${esc(a.service||'Prestation')}</div><div class="sub">${esc([a.vehicle||l?.vehicle,p['Année du véhicule'],p['Vitres à teinter'],p.Teinte,p.Formule].filter(has).join(' · '))}</div></div><div class="cv19-end">${+a.price>0?`<b>${euro(a.price)}</b>`:''}<span class="status ${statusClass(a.status)}">${esc(a.status)}</span>${website?'<small>Confirmé en ligne</small>':''}</div></div></div>`};
 // Do not mix incoming mail with site requests or follow-up tasks.
 const oldContacts=v17RenderClients;let contactFilter='active',siteFilter='todo',clientFilter='active';
 v17ContactTab='clients';
 v17RenderClients=function(){if(memberMode)return oldContacts();const tabs=document.getElementById('v17ContactTabs'),list=document.getElementById('clientlist'),search=document.getElementById('clientSearch'),add=document.getElementById('v17ContactAdd');if(!tabs||!list||!search||!add||!state)return;const data=stats();const defs=[['clients','Clients',data.clients.length],['prospects','Prospects',data.prospects.length],['site','Demandes site',data.site.length],['todo','Relances',data.due.length]];if(!defs.some(x=>x[0]===v17ContactTab))v17ContactTab='clients';tabs.innerHTML=defs.map(([k,l,n])=>`<button type="button" class="${v17ContactTab===k?'on':''}" data-cv19-tab="${k}" aria-pressed="${v17ContactTab===k}">${l}<span class="v17-count">${n}</span></button>`).join('');tabs.querySelectorAll('button').forEach(b=>b.onclick=()=>{v17ContactTab=b.dataset.cv19Tab;search.value='';v17RenderClients()});const q=clean(search.value),fits=x=>cv19ContactMatches(x,q);add.classList.toggle('hide',v17ContactTab==='todo');add.textContent=v17ContactTab==='clients'?'+ Client':v17ContactTab==='prospects'?'+ Prospect':'Actualiser';add.onclick=()=>v17ContactTab==='clients'?modal('client'):v17ContactTab==='prospects'?modal('prospect'):loadSiteLeads(false);search.placeholder=v17ContactTab==='clients'?'Nom, téléphone, e-mail, véhicule…':v17ContactTab==='prospects'?'Nom, prestation, véhicule…':'Nom, prestation, date…';
 if(v17ContactTab==='clients'){const display=cvNightPlanningDisplay(state),rows=data.clients.filter(g=>{const apps=appointments(g.records,display);const archived=cv19ClientArchiveView(state,g.records);return fits([...g.records,...apps])&&(clientFilter==='all'||clientFilter==='archives'?clientFilter==='all'||archived:!archived&&cv19ClientFilterMatch(g.records,apps,clientFilter))}).sort((a,b)=>clean(a.record.name).localeCompare(clean(b.record.name),'fr',{sensitivity:'base'}));const filters=[['active','Clients actifs'],['all','Tous les clients'],['archives','Archives'],['next','RDV à venir'],['history','Prestations terminées'],['none','Sans RDV'],['incomplete','Coordonnées incomplètes']];list.innerHTML='<div class="cv19-filter"><label for="cv19ClientFilter">Afficher</label><select id="cv19ClientFilter">'+filters.map(([k,label])=>'<option value="'+k+'" '+(clientFilter===k?'selected':'')+'>'+label+'</option>').join('')+'</select></div><p class="sub" style="margin:5px 0 10px">'+rows.length+' résultat(s) sur '+data.clients.length+' client(s)</p>'+(actionRows(rows,'client',g=>{const c=identity([g.record,...g.records]),aps=appointments(g.records,display),next=upcoming(aps)[0],last=aps.find(a=>['Terminé','Livré'].includes(a.status)),vehicle=g.record.vehicle||aps[0]?.vehicle,plate=g.records.find(r=>has(r.plate))?.plate;return `<span><b>${esc(c.name||'Client')}</b><small>${esc([vehicle,plate,c.phone].filter(has).join(' · '))}</small>${c.email?`<small>${esc(c.email)}</small>`:''}${g.ambiguous?'<small>Identité à vérifier · dossiers séparés</small>':''}${cv19ClientStoredArchived(g.records)?'<small>Fiche archivée</small>':g.records.some(r=>r.cvClientArchivedAt)?'<small>Certaines fiches archivées</small>':''}${next?`<small class="cv19-next">Prochain RDV : ${safeDate(next.date)} · ${esc(next.service)}</small>`:last?`<small>Dernière prestation : ${safeDate(last.date)} · ${esc(last.service)}</small>`:''}</span><span class="pill">${aps.filter(a=>a.status!=='Annulé').length} RDV</span>`})||empty('Aucun client dans ce filtre'));bindRows(list,'client',rows,groupView);document.getElementById('cv19ClientFilter').onchange=e=>{clientFilter=e.target.value;v17RenderClients()}}
 else if(v17ContactTab==='prospects'||v17ContactTab==='todo'){const isTodo=v17ContactTab==='todo',all=(isTodo?data.due:data.prospects).filter(g=>fits(g.records));const shown=all.filter(g=>isTodo||contactFilter==='all'||contactFilter==='active'&&!['Gagné','Perdu'].includes(g.record.stage)||contactFilter==='closed'&&['Gagné','Perdu'].includes(g.record.stage));const stages=[...new Set(['Nouveau','À chiffrer','Devis envoyé','Relance','Gagné','Perdu',...shown.map(g=>g.record.stage||'Nouveau')])];list.innerHTML=(isTodo?`<div class="cv19-quiet">Relances arrivées à échéance. <button class="mini" id="cv19MailLink">Voir la messagerie</button></div>`:`<div class="cv19-filter"><label for="cv19ProspectFilter">Afficher</label><select id="cv19ProspectFilter"><option value="active" ${contactFilter==='active'?'selected':''}>En cours</option><option value="all" ${contactFilter==='all'?'selected':''}>Tous</option><option value="closed" ${contactFilter==='closed'?'selected':''}>Clôturés</option></select></div>`)+stages.map(stage=>{const rows=shown.filter(g=>(g.record.stage||'Nouveau')===stage);return rows.length?section(stage,rows.map(g=>`<button class="cv19-row" type="button" data-cv19-prospect="${shown.indexOf(g)}"><span><b>${esc(g.record.name||g.record.vehicle||'Prospect')}</b><small>${esc([g.record.service,g.record.vehicle,g.record.source].filter(has).join(' · '))}</small>${g.record.followup?`<small>Relance : ${fmtDate(g.record.followup)}</small>`:''}</span>${+g.record.estimate>0?`<b>${euro(g.record.estimate)}</b>`:''}</button>`).join(''),rows.length):''}).join('')+(shown.length?'':empty(isTodo?'Aucune relance à faire':'Aucun prospect trouvé'));bindRows(list,'prospect',shown,g=>modal('prospectView',g.record.id));const select=document.getElementById('cv19ProspectFilter'),mail=document.getElementById('cv19MailLink');if(select)select.onchange=()=>{contactFilter=select.value;v17RenderClients()};if(mail)mail.onclick=cv18OpenInbox}
 else {const all=[...leads()].sort(sortDate),rows=(siteFilter==='todo'?data.site:siteFilter==='booked'?all.filter(l=>l.status!=='archive'&&(apptFor(l)||l.payload?._booking_status==='confirmed')):all).filter(fits);list.innerHTML=`<div class="cv19-filter"><label for="cv19SiteFilter">Afficher</label><select id="cv19SiteFilter"><option value="todo" ${siteFilter==='todo'?'selected':''}>À traiter</option><option value="booked" ${siteFilter==='booked'?'selected':''}>Rendez-vous réservés</option><option value="all" ${siteFilter==='all'?'selected':''}>Toutes les demandes</option></select></div>`+(siteLeadsError?`<p class="notice">${esc(siteLeadsError)}</p>`:'')+(actionRows(rows,'lead',l=>`<span><b>${esc(l.name||'Contact')}</b><small>${esc([l.service,l.vehicle].filter(has).join(' · '))}</small><small>Reçue le ${safeDate(l.created_at)}${l.preferred_date?' · RDV '+safeDate(l.preferred_date):''}</small></span><span class="pill">${l.payload?._booking_status==='confirmed'?'Réservé':esc(siteLeadStatusLabel(l.status))}</span>`)||empty('Aucune demande dans cette vue'));bindRows(list,'lead',rows,leadView);document.getElementById('cv19SiteFilter').onchange=e=>{siteFilter=e.target.value;v17RenderClients()}}
 bindIds(clients)};
 const oldOpenMore=openMore;openMore=function(p){if(!memberMode&&['prospects','siteleads'].includes(p))return v17OpenContacts(p==='prospects'?'prospects':'site');return oldOpenMore(p)};
 const oldSetup=v17SetupLayout;v17SetupLayout=function(){oldSetup();if(!memberMode){const title=clients.querySelector('h2'),sub=clients.querySelector('.row .sub');if(title)title.textContent='Contacts';if(sub)sub.textContent='Les fiches, les demandes et les relances, sans mélange.'}};
 const oldLoad=loadSiteLeads;loadSiteLeads=async function(silent=true){await oldLoad(silent);if(!memberMode&&document.querySelector('#clients.page.on'))v17RenderClients()};
 const oldEmployeeView=buildEmployeeView;buildEmployeeView=function(e){const v=oldEmployeeView(e);for(const list of [v.appts,v.data?.appts])for(const a of list||[])delete a.siteBookingDetails;return v};
 // Preserve the exact submitted fields for new or existing imported bookings, without overwriting manual details.
 const oldImporter=v176ImportBookings;v176ImportBookings=async function(){await oldImporter();if(memberMode||!syncCfg?.token)return;let changed=false;for(const a of state.appts||[]){const l=leadFor(a);if(!l)continue;const p=l.payload||{};const keys=['Année du véhicule','Plaque','Type de véhicule','Option souhaitée','Teinte souhaitée','Carrosserie lustrage','Formule lustrage','Traitement céramique souhaité','Nombre de phares à lustrer','Lieu','Durée','Tarif','Tarif indicatif lustrage','Tarif indicatif lustrage des phares','Prix vitres teintées','_reference','_booking_status','_cgv_accepted_at'];const meta=Object.fromEntries(keys.filter(k=>has(p[k])).map(k=>[k,p[k]]));if(JSON.stringify(a.siteBookingDetails||{})!==JSON.stringify(meta)){a.siteBookingDetails=meta;changed=true}const c=clientBy(a.clientId);if(c){for(const [k,v] of [['phone',l.phone],['email',l.email],['vehicle',l.vehicle],['plate',p.Plaque]])if(!has(c[k])&&has(v)){c[k]=v;changed=true}}const price=readPrice(l);if(!a.price&&!a.sitePriceImported&&price!==null&&price>0){a.price=price;a.sitePriceImported=true;changed=true}}if(changed){await save(true);render()}};
 // Compact thread inbox, retaining the existing reply, hide, restore and read-only mark actions.
 const cv19DraftInFlight=new Set(),previousDraftCreate=v16CreateGmailDraft;v16CreateGmailDraft=async function(id){const key=String(id);if(memberMode||cv19DraftInFlight.has(key))return;cv19DraftInFlight.add(key);const button=[...sheet.querySelectorAll('button.primary')].find(b=>/créer le brouillon/i.test(b.textContent)),label=button?.textContent;if(button){button.disabled=true;button.textContent='Création du brouillon…'}try{return await previousDraftCreate(id)}finally{cv19DraftInFlight.delete(key);if(button?.isConnected){button.disabled=false;button.textContent=label}}};
 let inbox='todo',mailQ='';const previousMailRows=cv18MailRows;cv18MailRows=function(){if(!state?.gmail)return [];const original=state.gmail.messages;try{state.gmail.messages=cv19MailDeduplicate(original);return previousMailRows()}finally{state.gmail.messages=original}};const previousThread=cv18MailThread;cv18MailThread=function(row){previousThread(row);if(memberMode)return;const known=row.who?.record,kind=row.who?.kind;if(known){const b=document.createElement('button');b.className='ghost full';b.textContent=kind==='client'?'Ouvrir la fiche client':'Ouvrir la fiche prospect';b.onclick=()=>modal(kind==='client'?'clientView':'prospectView',known.id);sheet.querySelector('.actions')?.before(b)}if(row.who?.ambiguous){const n=document.createElement('div');n.className='notice';const t=document.createElement('p');t.textContent='Contact à vérifier : cette adresse correspond à plusieurs fiches ou à une liaison incohérente. Aucun rapprochement automatique.';const b=document.createElement('button');b.type='button';b.className='ghost full';b.textContent='Rechercher les fiches correspondantes';b.onclick=()=>{closeM();v17OpenContacts(row.who.candidateKinds?.includes('client')?'clients':'prospects');const search=document.getElementById('clientSearch');if(search){search.value=row.who.email||'';v17RenderClients()}};n.append(t,b);sheet.querySelector('.actions')?.before(n)}if(!row.hidden){const handled=document.createElement('button');handled.type='button';handled.className='ghost full';handled.textContent=row.done?'Remettre cette conversation à traiter':'Marquer cette conversation traitée';handled.onclick=()=>{cv18ToggleMail(row.m,!row.done);closeM()};sheet.querySelector('.actions')?.before(handled)}};
 v17RenderGmailManager=function(){if(memberMode)return;moreTitle.textContent='Messagerie';moreAdd.classList.add('hide');const g=state.gmail||{},rows=cv18MailRows(),preparedIds=new Set((g.drafts||[]).map(d=>String(d.messageId||''))),rules={todo:x=>!x.hidden&&!x.done&&!x.automatic,all:x=>!x.hidden,done:x=>!x.hidden&&x.done,client:x=>!x.hidden&&x.who.kind==='client',prospect:x=>!x.hidden&&x.who.kind==='prospect',new:x=>!x.hidden&&!x.automatic&&x.who.kind==='new'&&!x.who.ambiguous,ambiguous:x=>!x.hidden&&!!x.who.ambiguous,auto:x=>!x.hidden&&x.automatic,hidden:x=>x.hidden,unread:x=>!x.hidden&&cv19MailUnread(x),overdue:x=>cv19MailOverdue(x)};const tabs=[['todo','À traiter'],['all','Tous'],['done','Traités']];moreBody.innerHTML=`<div class="cv19-inbox-top"><div><b>${esc(g.account||'Gmail')}</b><small>${g.connected?'Connecté':'Non connecté'}${g.lastSync?' · '+safeDate(g.lastSync):''}</small></div><button class="ghost" id="cv19MailRefresh">${g.connected?'Actualiser':'Connecter'}</button></div>${g.lastError?`<p class="notice">${esc(g.lastError)}</p>`:''}<div class="v17-contact-tabs cv19-mailtabs">${tabs.map(([k,l])=>`<button type="button" data-inbox="${k}" class="${inbox===k?'on':''}">${l}<span class="v17-count">${rows.filter(rules[k]).length}</span></button>`).join('')}</div><div class="cv19-filter"><label for="cv19MailFilter">Autres filtres</label><select id="cv19MailFilter"><option value="">Vue principale</option>${[['client','Clients'],['prospect','Prospects'],['new','Nouveaux contacts'],['ambiguous','Contacts à vérifier'],['unread','Non lus Gmail'],['overdue','À traiter depuis 3 jours'],['auto','Automatiques'],['hidden','Masqués']].map(([k,l])=>`<option value="${k}" ${inbox===k?'selected':''}>${l} (${rows.filter(rules[k]).length})</option>`).join('')}</select></div><div class="field"><input type="search" id="cv19MailSearch" aria-label="Rechercher un e-mail" value="${esc(mailQ)}" placeholder="Expéditeur, objet, contenu…"></div><p id="cv19MailResults" class="sub" aria-live="polite"></p><div class="list" id="cv19InboxRows"></div><details class="cv19-quiet"><summary>Connexion et réglages Gmail</summary><div class="cv19-buttons"><button class="ghost" id="cv19Reconnect">Reconnecter</button>${g.connected?'<button class="ghost" id="cv19Disconnect">Déconnecter</button>':''}</div><p class="sub">Le statut traité reste sur cet appareil. Aucun mail n’est supprimé.</p></details>`;
 const root=document.getElementById('cv19InboxRows'),search=document.getElementById('cv19MailSearch');function draw(){const q=clean(search.value),rule=rules[inbox]||rules.todo,shown=rows.filter(x=>rule(x)&&cv19MailMatches(x,q));document.getElementById('cv19MailResults').textContent=shown.length+' conversation(s) dans cette vue';root.innerHTML=shown.map((r,i)=>`<article class="cv19-inbox-row"><button type="button" data-cv19-msg="${i}" class="cv19-row"><span><b>${esc(r.who.record?.name||v163MessageName(r.m))}</b><small class="cv19-subject">${esc(r.m.subject||'Sans objet')}</small><small>${safeDate(r.m.date)} · ${r.messages.length} message(s)${cv19MailUnread(r)?' · Non lu Gmail':''}</small>${cv19MailOverdue(r)?'<small class="cv19-next">À traiter depuis au moins 3 jours</small>':''}${r.messages.some(m=>preparedIds.has(String(m.id)))?'<small>Brouillon déjà préparé · historique local</small>':''}</span><span class="pill">${r.hidden?'Masqué':r.done?'Traité':r.automatic?'Auto':r.who.ambiguous?'À vérifier':r.who.kind==='client'?'Client':r.who.kind==='prospect'?'Prospect':'Nouveau'}</span></button><div class="cv19-buttons cv19-mail-actions">${r.hidden?`<button class="mini" data-cv19-restore="${i}">Restaurer</button>`:`<button class="mini" data-cv19-done="${i}">${r.done?'Remettre à traiter':'Marquer traité'}</button><button class="mini" data-cv19-hide="${i}">Masquer le fil</button>`}</div></article>`).join('')||empty('Aucune conversation dans cette vue');bindRows(root,'msg',shown,cv18MailThread);bindRows(root,'done',shown,r=>cv18ToggleMail(r.m,!r.done));bindRows(root,'hide',shown,async r=>{if(!confirm('Masquer cette conversation seulement dans Custom Valley ? Aucun message ne sera supprimé de Gmail.'))return;for(const m of r.messages)v165HiddenMessageMap()[String(m.id)]=isoNow();await save();v17RenderGmailManager()});bindRows(root,'restore',shown,async r=>{const hiddenContacts=[...new Set(r.messages.map(v165MessageContactKey).filter(k=>!!v165HiddenContactMap()[k]))];if(hiddenContacts.length&&!confirm('Ce contact est masqué dans son ensemble. Restaurer aussi ses autres conversations ?'))return;for(const m of r.messages)delete v165HiddenMessageMap()[String(m.id)];for(const k of hiddenContacts)delete v165HiddenContactMap()[k];await save();v17RenderGmailManager()})}search.oninput=()=>{mailQ=search.value;draw()};moreBody.querySelectorAll('[data-inbox]').forEach(b=>b.onclick=()=>{inbox=b.dataset.inbox;v17RenderGmailManager()});document.getElementById('cv19MailFilter').onchange=e=>{inbox=e.target.value||'todo';v17RenderGmailManager()};document.getElementById('cv19MailRefresh').onclick=()=>g.connected?v16GmailSync(false):v175ConnectGmail();document.getElementById('cv19Reconnect').onclick=v175ConnectGmail;const d=document.getElementById('cv19Disconnect');if(d)d.onclick=v175DisconnectGmail;draw();};
 // Automatic booking tracking uses the same server-issued link in both mails.
 const cv19TrackingCache=new Map();let cv19TrackingBusy=false;
 const trackingLead=a=>{if(!a)return '';const l=leadFor(a);return (l?.payload?._booking_status==='confirmed'||a?.siteBookingDetails?._booking_status==='confirmed')?(l?.id||a.siteLeadId||''):''};
 const trackingPayload=a=>{const p=v15JobPayload(a);if(a.status==='À confirmer'&&String(a.notes||'').startsWith('Demande reçue sur le site · à confirmer avec le client'))p.status='Confirmé';return p};
 const isWebsiteBooking=a=>cvNightJobIsSite(a);
 const cancelledLeadId=a=>leadFor(a)?.id||a.siteLeadId||'';
 async function syncBookingCore(a){
  if(!a||!cvNightJobCanNotify(state,a)||!cvNightJobTrackingOpen(a.date))throw Error('Suivi annulé, en attente ou expiré.');
  const id=trackingLead(a);if(!id)throw Error('Réservation en ligne introuvable.');
  const group=cvNightFinanceGroupFor(state.appts,a.id);
  if(group?.members.some(x=>x.status==='Annulé')||group?.issues.some(x=>!['prix différents','prix non renseigné ou invalide','statuts différents'].includes(x)))throw Error('Rendez-vous dupliqué incohérent : vérifie les fiches avant de transmettre le suivi.');
  const p=trackingPayload(a),ids=[a.id,...(group?.members||[]).filter(x=>x.id!==a.id).map(x=>x.id)];let result,linkedId;
  for(const candidate of ids){try{result=await v15PortalApi('owner_booking_sync',{lead_id:id,appt_id:candidate,payload:p,status:p.status});linkedId=candidate;break}catch(e){if(!/tracking_conflict/.test(String(e?.message||e))||candidate===ids.at(-1))throw e}}
  if(result?.ok!==true||typeof result.token!=='string'||!/^rdv_[0-9a-f]{64}$/.test(result.token))throw Error('Lien de suivi non confirmé.');
  if(!cvNightJobCanNotify(state,apptBy(a.id)))throw Error('Le rendez-vous a changé pendant la synchronisation.');
  cv19TrackingCache.set(id,JSON.stringify(p));return{...result,apptId:linkedId}
 }
 const syncBooking=async a=>cvNightWithJobLock(a.id,()=>syncBookingCore(apptBy(a.id)));
 const cv19CancelRetry=new Map();
 async function cancelOnline(a,quiet=false){
  if(!syncCfg?.token||!navigator.onLine)throw Error('Connecte l’application à Internet et à la synchronisation Patron avant d’annuler.');
  let id=cancelledLeadId(a);if(!id){await loadSiteLeads(quiet);a=apptBy(a.id)||a;id=cancelledLeadId(a)}
  if(!id)throw Error('Impossible de retrouver la réservation en ligne. Actualise les demandes du site avant de réessayer.');
  await cvNightRevokeJobGroup(a.id,id,quiet);cv19TrackingCache.delete(id);
  const l=leadFor(apptBy(a.id)||a);if(l){l.status='archive';l.payload={...l.payload,_booking_status:'cancelled'}}return id
 }
 const syncManual=v15SyncPublishedJobs;
 v15SyncPublishedJobs=async function(){
  await syncManual();if(memberMode||!syncCfg?.token||!navigator.onLine||cv19TrackingBusy)return;cv19TrackingBusy=true;
  try{
   const cancelled=(state.appts||[]).filter(a=>isWebsiteBooking(a)&&a.status==='Annulé'&&!a.portalRevokedAt&&cvNightJobRevocation(state,a.id)?.state!=='revoked');
   let attempts=0;for(const a of cancelled){if(attempts>=5)break;const key=cancelledLeadId(a)||String(a.id);if((cv19CancelRetry.get(key)||0)>Date.now())continue;attempts++;cv19CancelRetry.set(key,Date.now()+60000);try{await cancelOnline(a,true)}catch(e){}}
   const candidates=(state.appts||[]).filter(a=>trackingLead(a)&&cvNightJobCanNotify(state,a)&&cvNightJobTrackingOpen(a.date)).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)||(Date.parse(b._updatedAt||b.updatedAt||b.createdAt)||0)-(Date.parse(a._updatedAt||a.updatedAt||a.createdAt)||0)),seen=new Set();
   for(const a of candidates){const id=trackingLead(a);if(seen.has(id))continue;seen.add(id);if(seen.size>20)break;if(cv19TrackingCache.get(id)===JSON.stringify(trackingPayload(a)))continue;try{await syncBooking(a)}catch(e){if(/tracking_revoked/.test(String(e?.message||e)))cv19TrackingCache.set(id,JSON.stringify(trackingPayload(a)))}}
  }finally{cv19TrackingBusy=false}
 };
 const shareManual=v15ShareJob;
 v15ShareJob=async function(id){
  const a=apptBy(id);if(!a||memberMode)return;
  if(!cvNightJobCanNotify(state,a)||!cvNightJobTrackingOpen(a.date))return alert('Le suivi de ce rendez-vous est annulé, en attente ou expiré.');
  if(!isWebsiteBooking(a))return shareManual(id);
  try{if(!trackingLead(a)){await loadSiteLeads(true);if(!trackingLead(apptBy(id)))throw Error('Réservation en ligne introuvable. Aucun autre lien créé.')}
   const r=await syncBooking(apptBy(id));if(!cvNightJobCanNotify(state,apptBy(id)))throw Error('Le rendez-vous a changé.');const url='https://customvalley.fr/suivi.html?t='+encodeURIComponent(r.token),text='Bonjour, vous pouvez suivre votre véhicule chez Custom Valley ici : '+url;
   if(navigator.share)await navigator.share({title:'Suivi véhicule — Custom Valley',text,url});else{await navigator.clipboard.writeText(text);alert('Lien de suivi copié.')}
  }catch(e){if(e?.name!=='AbortError')alert('Suivi automatique impossible : '+String(e?.message||e))}
 };
 const deleteTracked=deleteAppt;
 deleteAppt=async function(id){
  let a=apptBy(id);if(!a)return;
  const block=cvNightAppointmentDeleteBlock(state,id);if(block)return alert(block);
  if(memberMode){const reason=cvNightEmployeeBookingBlock(a,'delete');if(reason)return alert(reason);return deleteTracked(id)}
  if(!isWebsiteBooking(a)&&!cvNightJobHasArtifacts(a)&&!syncCfg?.token)return deleteTracked(id);
  if(!confirm('Supprimer ce rendez-vous et annuler ses rappels et son lien de suivi ? Les encaissements sont conservés.'))return;
  const ids=cvNightJobGroupIds(id);
  try{if(isWebsiteBooking(a))await cancelOnline(a);else await cvNightRevokeJobGroup(id)}
  catch(e){alert('Rendez-vous conservé : '+String(e?.message||e));return false}
  const currentBlock=cvNightAppointmentDeleteBlock(state,id);if(currentBlock){alert('Rendez-vous annulé mais conservé : '+currentBlock);return false}
  const prior=state.appts.slice(),tombs=clone(ensureSyncMeta(state).syncMeta.tombstones.appts),selected=prior.filter(x=>ids.includes(String(x.id)));
  for(const row of selected)if(row.siteSubmissionId)state.syncMeta.tombstones.appts['site-rdv-'+row.siteSubmissionId]=isoNow();
  state.appts=prior.filter(x=>!ids.includes(String(x.id)));
  try{await save();closeM();return true}catch(e){state.appts=prior;state.syncMeta.tombstones.appts=tombs;alert('Suivi annulé, suppression locale non enregistrée. Réessaie.');return false}
 };
 function cv19StatusChangeBlocked(a,next){
  if(!a||!next)return 'Rendez-vous ou statut introuvable.';
  if(next!=='Annulé'&&(cvNightJobRevocationHold(state,a)||a.status==='Annulé'&&(isWebsiteBooking(a)||cvNightJobHasArtifacts(a))))return 'Ce rendez-vous a un suivi annulé ou en attente. Termine l’annulation ou crée un nouveau rendez-vous ; l’ancien lien ne sera pas réactivé.';
  return ''
 }
 async function cv19CancelBeforeStatus(a,next){
  if(next!=='Annulé'||memberMode)return;
  if(isWebsiteBooking(a))await cancelOnline(a);else if(cvNightJobHasArtifacts(a)||syncCfg?.token)await cvNightRevokeJobGroup(a.id)
 }
 const priorApptStatus=saveApptStatus;let cv19ApptStatusBusy=false;
 saveApptStatus=async function(id){
  if(cv19ApptStatusBusy)return false;cv19ApptStatusBusy=true;
  try{const a=apptBy(id),next=document.getElementById('editStatus')?.value;
   if(!a)return false;const blocked=memberMode?cvNightEmployeeBookingBlock(a,'upsert',{status:next}):cv19StatusChangeBlocked(a,next);if(blocked){alert(blocked);return false}
   try{await cv19CancelBeforeStatus(a,next)}catch(e){alert('Annulation non confirmée : '+String(e?.message||e));return false}
   return await priorApptStatus(id)
  }finally{cv19ApptStatusBusy=false}
 };

 const priorApptEdit=saveApptEdit;let cv19ApptEditBusy=false;
saveApptEdit=async function(id){
 if(cv19ApptEditBusy)return false;cv19ApptEditBusy=true;const plateField=!memberMode?document.getElementById('eaplate'):null;try{
 const a=apptBy(id),nextStatus=document.getElementById('eastatus')?.value;
 if(!a)return false;
 if(plateField){const check=cv19AppointmentPlateInput(plateField.value,a.plate);if(!check.ok){alert(check.message);return false}plateField.disabled=true}
 if(!memberMode){const blocked=cv19StatusChangeBlocked(a,nextStatus);if(blocked){alert(blocked);return false}}
 if(memberMode&&typeof cvNightEmployeeBookingBlock==='function'){const reason=cvNightEmployeeBookingBlock(a,'upsert',{status:nextStatus,date:document.getElementById('eadt')?.value||undefined,duration:document.getElementById('eadur')?.value,service:document.getElementById('easrv')?.value});if(reason){alert(reason);return false}}
 if(nextStatus!=='Annulé'){const date=document.getElementById('eadt')?.value,price=Number(document.getElementById('eaprice')?.value||0),duration=Number(document.getElementById('eadur')?.value);if(!date||!Number.isFinite(Date.parse(date))||!Number.isFinite(price)||price<0||!Number.isFinite(duration)||duration<=0){alert('Vérifie la date, la durée et le prix avant d’enregistrer.');return false}}
 if(!memberMode&&!isWebsiteBooking(a)&&!trackingLead(a)&&nextStatus!=='Annulé'&&typeof cvNightConfirmAppointment==='function'){
  const proposal={...a,date:new Date(document.getElementById('eadt').value).toISOString(),duration:Number(document.getElementById('eadur').value),status:nextStatus,service:document.getElementById('easrv')?.value||a.service,vehicle:document.getElementById('eaveh')?.value||a.vehicle,employeeId:document.getElementById('eaemployee')?.value||''};
  const moved=Date.parse(proposal.date)!==Date.parse(a.date)||proposal.duration!==Number(a.duration)||proposal.employeeId!==String(a.employeeId||'')||['Annulé','Terminé','Livré'].includes(a.status)&&!['Annulé','Terminé','Livré'].includes(nextStatus);
  if(moved&&cvNightJobHasArtifacts(a)&&!cvNightJobTrackingOpen(a.portalTrackingDate||a.date)&&cvNightJobTrackingOpen(proposal.date)){alert('L’ancien lien de suivi a expiré. Crée un nouveau rendez-vous plutôt que de réactiver ce lien.');return false}
  if(moved&&!cvNightConfirmAppointment(state,proposal,a.id))return false;
 }
 if(!memberMode&&nextStatus==='Annulé'){
  try{await cv19CancelBeforeStatus(a,nextStatus)}catch(e){alert('Annulation non confirmée : '+String(e?.message||e));return false}
 }else if(!memberMode&&isWebsiteBooking(a)){
  if(!trackingLead(a)){alert('Réservation en ligne introuvable. Actualise les demandes du site avant de modifier le rendez-vous.');return false}
  try{
   const nextDate=new Date(document.getElementById('eadt').value).toISOString();
   if(document.getElementById('easrv').value!==a.service||Number(document.getElementById('eadur').value)!==Number(a.duration))throw Error('La prestation et la durée d’un rendez-vous en ligne ne peuvent pas être modifiées ici.');
   if(nextDate!==new Date(a.date).toISOString()){
    if(!syncCfg?.token||!navigator.onLine)throw Error('Connecte l’application à Internet et à la synchronisation Patron.');
    const leadId=trackingLead(a),r=await cvNightWithJobLock(a.id,async()=>{if(!cvNightJobCanNotify(state,apptBy(a.id)))throw Error('Annulation en cours.');return v15PortalApi('owner_booking_reschedule',{lead_id:leadId,appt_id:a.id,old_date:a.date,new_date:nextDate,hours:Number(a.duration)})});
    if(!r?.ok||!r.preferred_date)throw Error('Déplacement non confirmé.');
    const l=leadFor(a),local=r.preferred_date;
    if(l){l.preferred_date=local;l.payload={...l.payload,'Date souhaitée':local,'Jour souhaité':local.slice(0,10),'Heure souhaitée':local.slice(-5)};}
    if(a.siteBookingDetails)a.siteBookingDetails={...a.siteBookingDetails,'Date souhaitée':local,'Jour souhaité':local.slice(0,10),'Heure souhaitée':local.slice(-5)};
    cv19TrackingCache.delete(leadId);
   }
  }catch(e){alert('Rendez-vous conservé : '+String(e?.message||e));return false}
 }
 if(!memberMode&&nextStatus!=='Annulé'&&cvNightJobRevocationHold(state,apptBy(id))){alert('Annulation en cours : modification refusée.');return false}
 return await priorApptEdit(id);
 }finally{if(plateField)plateField.disabled=false;cv19ApptEditBusy=false}
};
 function cv19ParisIso(s){const target=Date.parse(s+':00Z');if(!Number.isFinite(target))return null;let n=target;const f=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});for(let i=0;i<3;i++){const seen=Date.parse(f.format(new Date(n)).replace(' ','T')+'Z');if(!Number.isFinite(seen))return null;n+=target-seen;}return new Date(n).toISOString();}
const previousLoadCancelled=loadSiteLeads;loadSiteLeads=async function(silent=true){await previousLoadCancelled(silent);if(memberMode||siteLeadsError)return;let changed=false;for(const a of state.appts||[]){const l=leadFor(a);if(l?.payload?._booking_status==='cancelled'&&a.status!=='Annulé'){a.status='Annulé';if(a.siteBookingDetails)a.siteBookingDetails={...a.siteBookingDetails,_booking_status:'cancelled'};changed=true}else if(!cvNightJobRevocationHold(state,a)&&l?.payload?._booking_status==='confirmed'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(l.preferred_date||'')){const date=cv19ParisIso(l.preferred_date);if(date&&(!Number.isFinite(Date.parse(a.date))||date!==new Date(a.date).toISOString())){a.date=date;a._updatedAt=isoNow();changed=true;cv19TrackingCache.delete(trackingLead(a));}}}if(changed){await save(true);render()}};


 const arrivalBusy=new Set();
 async function sendArrival(a,quiet=false){
  if(!a||memberMode||!cvNightJobCanNotify(state,a)||!['Véhicule arrivé','En cours'].includes(a.status)||arrivalBusy.has(a.id)||['pending','sending','sent','failed','unknown','cancelled'].includes(a.arrivalMailState))return;
  const id=a.id;arrivalBusy.add(id);
  try{
   if(!syncCfg?.token||!navigator.onLine)throw Error('Réception enregistrée. Le suivi sera envoyé après reconnexion.');
   await cvNightWithJobLock(id,async()=>{
    let current=apptBy(id);if(!cvNightJobCanNotify(state,current)||!['Véhicule arrivé','En cours'].includes(current.status))return;
    if(['pending','sending','sent','failed','unknown','cancelled'].includes(current.arrivalMailState))return;
    let leadId=trackingLead(current);
    if(isWebsiteBooking(current)&&!leadId){await loadSiteLeads(true);current=apptBy(id);leadId=trackingLead(current);if(!leadId)throw Error('Réservation en ligne introuvable.')}
    let l=leadFor(current),client=clientBy(current.clientId),recipient=email(l?.email||client?.email);
    if(!recipient)throw Error('Adresse e-mail manquante : renseigne-la, puis réessaie l’envoi du suivi.');
    let linkedId=id;if(leadId){const linked=await syncBookingCore(current);linkedId=linked.apptId}else await cvNightPublishJobCore(id);
    current=apptBy(id);if(!cvNightJobCanNotify(state,current)||!['Véhicule arrivé','En cours'].includes(current.status))return;
    l=leadFor(current);client=clientBy(current.clientId);const to=email(l?.email||client?.email);
    if(!to||to!==recipient)throw Error('Le destinataire a changé pendant la préparation. Vérifie la fiche avant de réessayer.');
    if(leadId&&trackingLead(current)!==leadId)throw Error('La réservation a changé.');
    const r=await v15PortalApi('owner_vehicle_arrived',{appt_id:linkedId,lead_id:leadId||null,email:recipient,vehicle:current.vehicle||l?.vehicle||client?.vehicle||'',service:current.service,tracking_link:leadId?'':v15JobLink(current)});
    const result=cvNightJobQueueState(r);current=apptBy(id);if(!current)return;const groupIds=cvNightJobGroupIds(id);for(const row of state.appts||[])if(groupIds.includes(String(row.id)))row.arrivalMailState=result;await save(true)
   })
  }catch(e){if(!quiet)alert('Véhicule arrivé enregistré. Mail de suivi en attente : '+String(e?.message||e))}finally{arrivalBusy.delete(id)}
 }
 async function requestArrival(id,old){const a=apptBy(id);if(!a||memberMode||old==='Véhicule arrivé'||a.status!=='Véhicule arrivé'||!cvNightJobCanNotify(state,a))return;if(!a.arrivalMailRequestedAt){a.arrivalMailRequestedAt=isoNow();await save(true)}await sendArrival(a)}
 const oldArrivalEdit=saveApptEdit;saveApptEdit=async function(id){const old=apptBy(id)?.status;const ok=await oldArrivalEdit(id);if(ok===false)return false;await requestArrival(id,old);return ok};
 const oldArrivalStatus=saveApptStatus;saveApptStatus=async function(id){const old=apptBy(id)?.status;const ok=await oldArrivalStatus(id);if(ok===false)return false;await requestArrival(id,old);return ok};
 const oldArrivalSync=v15SyncPublishedJobs;v15SyncPublishedJobs=async function(){await oldArrivalSync();if(memberMode||!syncCfg?.token||!navigator.onLine)return;for(const a of (state.appts||[]).filter(a=>cvNightJobCanNotify(state,a)&&a.arrivalMailRequestedAt&&!a.arrivalMailState&&['Véhicule arrivé','En cours'].includes(a.status)).slice(0,10)){await sendArrival(a,true)}};

 function cv19TrackingStatusControls(a,box){
  if(memberMode||!a||!box?.parentNode)return;
  const mark=cvNightJobRevocation(state,a.id),pending=mark?.state==='pending'||!!a.portalRevocationPendingAt,revoked=mark?.state==='revoked'||!!a.portalRevokedAt;
  const cancelled=a.status==='Annulé';if(!pending&&!revoked&&!cancelled&&cvNightJobTrackingOpen(a.date))return;
  const bar=document.createElement('div');bar.className='notice';bar.style.marginTop='12px';
  const title=document.createElement('b'),detail=document.createElement('div');detail.className='sub';
  title.textContent=revoked?'Suivi et notifications annulés':pending?'Annulation en attente de confirmation':cancelled?'Rendez-vous annulé':'Suivi expiré';
  detail.textContent=revoked?'Le lien précédent n’est plus partageable. Les notifications déjà envoyées restent dans l’historique.':pending?'Le partage et les nouveaux envois sont bloqués. Termine l’annulation avant de supprimer la fiche.':cancelled?'Le suivi et les nouveaux envois sont désactivés pour ce rendez-vous.':'Le lien client est accessible au maximum 30 jours après le rendez-vous.';
  bar.append(title,detail);
  if(pending&&!revoked){const retry=document.createElement('button');retry.type='button';retry.className='ghost full';retry.style.marginTop='8px';retry.textContent='Terminer l’annulation';retry.onclick=async()=>{if(retry.disabled)return;const current=apptBy(a.id);if(!current)return;retry.disabled=true;try{await cv19CancelBeforeStatus(current,'Annulé');closeM();render();if(apptBy(a.id))modal('apptEdit',a.id)}catch(err){detail.textContent='Annulation non confirmée : '+String(err?.message||err);retry.disabled=false}};bar.append(retry)}
  box.after(bar)
 }
 function arrivalControls(a,box){
  const r=document.createElement('div');r.className='cv19-contactcard';r.style.marginTop='12px';
  r.innerHTML='<h3>Réception du véhicule</h3><p class="sub" data-arrival-state>Le lien de suivi est envoyé lors du passage en « Véhicule arrivé ».</p><div class="cv19-buttons"><button type="button" class="ghost" data-arrival-refresh>Actualiser</button><button type="button" class="ghost" data-arrival-send hidden>Envoyer le suivi</button></div>';box.after(r);
  const label=r.querySelector('[data-arrival-state]'),retry=r.querySelector('[data-arrival-send]');let current=a.arrivalMailState||'not_queued';
  function draw(){const labels={not_queued:'Le lien de suivi est envoyé lors du passage en « Véhicule arrivé ».',pending:'Mail de réception en attente',sending:'Envoi en cours',sent:'Mail de réception envoyé',failed:'Échec : contacte le client par téléphone.',unknown:'Envoi non confirmé : vérifier avant tout renvoi.',cancelled:'Mail annulé.'};label.textContent=!cvNightJobCanNotify(state,apptBy(a.id))?'Rendez-vous annulé ou annulation en attente : aucun nouveau mail.':labels[current]||current;retry.hidden=current!=='not_queued'||!cvNightJobCanNotify(state,apptBy(a.id))||!['Véhicule arrivé','En cours'].includes(apptBy(a.id)?.status)}
  async function check(){if(!syncCfg?.token)return;try{const x=await v15PortalApi('owner_vehicle_arrived_status',{appt_id:a.id});current=cvNightJobQueueState(x);draw()}catch(e){}}
  r.querySelector('[data-arrival-refresh]').onclick=check;retry.onclick=async()=>{const currentAppt=apptBy(a.id);if(current!=='not_queued'||!cvNightJobCanNotify(state,currentAppt))return;currentAppt.arrivalMailRequestedAt=currentAppt.arrivalMailRequestedAt||isoNow();await save(true);await sendArrival(currentAppt);await check()};draw();check();
 }
 function qualityControls(a,row){
  if(memberMode||!a||a.status==='Annulé')return;const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
  const source=cv19HandoverState(a.handoverQuality),detailsEl=el('details');detailsEl.dataset.cv19Quality='1';const summaryEl=el('summary'),status=el('p','','sub'),help=el('p','Contrôle interne facultatif. Enregistrer ne change ni le statut du véhicule, ni le paiement, ni le mail envoyé au client.','sub');
  let draft={...source.checks},revision=cv19HandoverRevision(a.handoverQuality),saving=false;
  const list=el('div',undefined,'cv19-quality-grid');const update=()=>{const v=cv19HandoverState({checks:draft});summaryEl.textContent='Contrôle qualité facultatif · '+v.checked+' vérifié(s), '+v.notApplicable+' sans objet sur '+v.total;const changed=JSON.stringify(draft)!==JSON.stringify(cv19HandoverState(apptBy(a.id)?.handoverQuality).checks);status.textContent=changed?'Modifications non enregistrées.':source.updatedAt?'Contrôle enregistré le '+safeDate(source.updatedAt):'Aucun contrôle enregistré.';saveButton.disabled=saving||!changed;};
  for(const [key,label]of CV19_HANDOVER_CHECKS){const line=el('label',undefined,'cv19-quality-line'),labelText=el('span',label),select=el('select');select.setAttribute('aria-label',label);for(const [v,title]of [['','À vérifier'],['ok','Vérifié'],['na','Sans objet']]){const opt=el('option',title);opt.value=v;select.append(opt)}select.value=draft[key];select.onchange=()=>{draft[key]=select.value;update()};line.append(labelText,select);list.append(line)}
  const saveButton=el('button','Enregistrer le contrôle','ghost full');saveButton.type='button';saveButton.onclick=async()=>{if(saving||memberMode)return;const current=apptBy(a.id);if(!current||current.status==='Annulé'){status.textContent='Rendez-vous indisponible.';return}if(cv19HandoverRevision(current.handoverQuality)!==revision){status.textContent='Le contrôle a été modifié sur un autre appareil. Ferme et rouvre la fiche avant de recommencer.';return}saving=true;saveButton.disabled=true;const previous=current.handoverQuality,record=cv19HandoverRecord(draft,Date.now());current.handoverQuality=record;try{await save(true);revision=cv19HandoverRevision(record);source.updatedAt=record.updatedAt;status.textContent='Contrôle enregistré. Aucun mail ou règlement modifié.';summaryEl.textContent='Contrôle qualité facultatif · '+cv19HandoverState(record).checked+' vérifié(s), '+cv19HandoverState(record).notApplicable+' sans objet sur '+CV19_HANDOVER_CHECKS.length;}catch(e){if(previous===undefined)delete current.handoverQuality;else current.handoverQuality=previous;status.textContent='Enregistrement impossible. Réessaie.'}finally{saving=false;saveButton.disabled=JSON.stringify(draft)===JSON.stringify(cv19HandoverState(apptBy(a.id)?.handoverQuality).checks)}};
  detailsEl.append(summaryEl,help,list,status,saveButton);row.querySelector('[data-ready-state]')?.after(detailsEl);update();
 }
 function readyControls(a,box){
 const lead=leadFor(a),client=clientBy(a.clientId),recipient=email(lead?.email||client?.email),row=document.createElement('div');row.className='cv19-contactcard';row.style.marginTop='12px';
 row.innerHTML='<h3>Fin de la prestation</h3><p class="sub" data-ready-state></p><div class="cv19-buttons"><button type="button" class="primary" data-ready-action>Prêt à récupérer · prévenir par e-mail</button><button type="button" class="ghost" data-ready-refresh>Actualiser</button></div>';
 box.after(row);qualityControls(a,row);const stateLabel=row.querySelector('[data-ready-state]'),button=row.querySelector('[data-ready-action]'),refresh=row.querySelector('[data-ready-refresh]');let busy=false,current=a.readyMailState||'not_queued';
 function draw(){const record=apptBy(a.id),labels={not_queued:recipient?'Destinataire : '+recipient:'Aucune adresse e-mail renseignée',pending:'Mail en attente d’envoi',sending:'Envoi en cours',sent:'Mail envoyé au client',failed:'Échec de l’envoi : contacte le client par téléphone',unknown:'Envoi non confirmé : vérifier avant tout renvoi',cancelled:'Notification annulée'};
  stateLabel.textContent=!cvNightJobCanNotify(state,record)?'Rendez-vous annulé ou annulation en attente : aucun nouveau mail.':labels[current]||current;
  button.disabled=busy||!recipient||!cvNightJobCanNotify(state,record)||record?.status==='Livré'||current!=='not_queued';button.textContent=current==='sent'?'Client prévenu':'Prêt à récupérer · prévenir par e-mail';refresh.disabled=busy
 }
 async function check(){if(!syncCfg?.token||busy||!row.isConnected)return;try{const r=await v15PortalApi('owner_vehicle_ready_status',{appt_id:a.id});current=cvNightJobQueueState(r);draw()}catch(e){if(current==='not_queued')stateLabel.textContent='État de l’envoi à vérifier ; actualise si nécessaire.'}}
 refresh.onclick=check;
 button.onclick=async()=>{
  if(busy||current!=='not_queued'||!recipient)return;
  if(!syncCfg?.token||!navigator.onLine)return alert('Connecte la synchronisation Patron avant de prévenir le client.');
  const before=apptBy(a.id);if(!cvNightJobCanNotify(state,before)||before.status==='Livré')return alert('Ce rendez-vous ne peut plus être notifié.');
  const l=leadFor(before),cl=clientBy(before.clientId),to=email(l?.email||cl?.email);if(to!==recipient)return alert('Le destinataire a changé : rouvre la fiche et vérifie l’adresse.');
  const vehicle=before.vehicle||l?.vehicle||cl?.vehicle||'',service=before.service;
  const draft='Destinataire : '+recipient+'\nObjet : Votre véhicule est prêt à être récupéré — Custom Valley\n\nBonjour, la prestation sur votre véhicule est terminée'+(vehicle?' ('+vehicle+')':'')+'. Vous pouvez venir le récupérer à l’atelier, 14 rue Olivier de Serres, 49070 Beaucouzé. Pour organiser votre récupération : 07 81 47 96 93.\n\nMerci de votre confiance. Custom Valley.';
  if(!confirm(draft+'\n\nEnvoyer cette notification et marquer le véhicule terminé ?'))return;
  busy=true;draw();
  try{await cvNightWithJobLock(a.id,async()=>{
   let record=apptBy(a.id);if(!cvNightJobCanNotify(state,record)||record.status==='Livré')throw Error('Le rendez-vous a été annulé ou modifié.');
   let leadId=trackingLead(record);if(isWebsiteBooking(record)&&!leadId){await loadSiteLeads(true);record=apptBy(a.id);leadId=trackingLead(record);if(!leadId)throw Error('Réservation en ligne introuvable.')}
   const latestLead=leadFor(record),latestClient=clientBy(record.clientId);
   if(!cvNightJobCanNotify(state,record)||email(latestLead?.email||latestClient?.email)!==recipient||(record.vehicle||latestLead?.vehicle||latestClient?.vehicle||'')!==vehicle||record.service!==service)throw Error('La fiche a changé. Vérifie le destinataire et la prestation avant un nouvel envoi.');
   const manualLink=!leadId&&cvNightManualToken(record.portalToken)&&record.portalPublishedAt&&!record.portalPendingToken&&!cvNightManualJobIssue(state,record)?v15JobLink(record):'';
   const r=await v15PortalApi('owner_vehicle_ready',{appt_id:record.id,lead_id:leadId||null,email:recipient,vehicle,service:record.service,tracking_link:manualLink});
   current=cvNightJobQueueState(r);record=apptBy(a.id);if(!record)return;const groupIds=cvNightJobGroupIds(record.id);for(const member of state.appts||[])if(groupIds.includes(String(member.id)))member.readyMailState=current;
   if(['pending','sending','sent'].includes(current)&&cvNightJobCanNotify(state,record)){for(const member of state.appts||[])if(groupIds.includes(String(member.id))&&cvNightJobCanNotify(state,member)){member.status='Terminé';member.readyMailRequestedAt=member.readyMailRequestedAt||isoNow()}addActivity('appt','Véhicule prêt à récupérer',record.vehicle||record.service||'');await save(true);if(leadId)try{await syncBookingCore(record)}catch(e){}render()}
   else await save(true);draw()
  })}catch(e){alert('Notification non enregistrée : '+String(e?.message||e))}
  finally{busy=false;draw();check()}
 };draw();check();
 }

 // Owner-only booking inbox; the existing appointment remains the source of truth.
 let cv19NewRdvFilter='unseen';
 const cv19RdvActive=st=>!['Annulé','Terminé','Livré','Véhicule arrivé','En cours'].includes(st);
 function cv19NewRdvRows(){
  const rows=[],now=Date.now(),recent=now-30*86400000;
  for(const a of state.appts||[]){
   const l=leadFor(a),site=!!(l||isWebsiteBooking(a)),key=l?.id||a.siteLeadId||a.siteSubmissionId||a.id;
   if(a.status==='Annulé'||l?.payload?._booking_status==='cancelled'||l?.status==='archive')continue;
   const created=l?.created_at||a.createdAt||'',date=a.date||l?.preferred_date||'',active=cv19RdvActive(a.status);
   if(!active&&(!created||Date.parse(created)<recent))continue;
   if(!active&&a.status==='Livré'&&Date.parse(date)<recent)continue;
   if(active&&Date.parse(date)<now-86400000&&(!created||Date.parse(created)<recent))continue;
   rows.push({a,l,key,created,date,site,active,unseen:active&&!a.newRdvSeenAt,name:clientBy(a.clientId)?.name||l?.name||'Sans client',vehicle:a.vehicle||l?.vehicle||'',service:a.service||l?.service||'',status:a.status,price:+a.price||readPrice(l)||0});
  }
  for(const l of leads())if(l.payload?._booking_status==='confirmed'&&l.status!=='archive'&&!apptFor(l)&&Date.parse(l.preferred_date)>=now-86400000){
   rows.push({a:null,l,key:l.id,created:l.created_at,date:l.preferred_date,site:true,active:true,unseen:true,name:l.name||'Contact du site',vehicle:l.vehicle||'',service:l.service||'',status:'Confirmé',price:readPrice(l)||0});
  }
  return cv19MergeBookingRows(rows).sort((a,b)=>(Date.parse(b.created)||0)-(Date.parse(a.created)||0)||String(a.date).localeCompare(String(b.date)));
 }
 async function cv19OpenNewRdv(row){
  let a=row.a;if(!a&&row.l){await loadSiteLeads(false);a=apptFor(row.l);}
  if(a){if(!a.newRdvSeenAt){a.newRdvSeenAt=isoNow();await save(true);}renderNewRdv();modal('apptEdit',a.id);}
  else if(row.l)leadView(row.l);
 }
 function renderNewRdv(){
  if(memberMode||!state)return;const nav=document.querySelector('#app .nav'),planningPage=document.getElementById('planning');if(!nav||!planningPage)return;
  let page=document.getElementById('newrdv');if(!page){page=document.createElement('div');page.id='newrdv';page.className='page';planningPage.after(page);}
  let button=nav.querySelector('[data-p="newrdv"]');if(!button){button=document.createElement('button');button.type='button';button.dataset.p='newrdv';button.dataset.cvNav='newrdv';button.style.position='relative';button.innerHTML=cv18NavIcon('planning')+'<span>Nouv. RDV</span><span id="cv19NewRdvBadge" style="position:absolute;top:1px;right:2px;min-width:16px;border-radius:20px;padding:2px 4px;background:#a655e8;color:white;font-size:10px;font-weight:800" hidden></span>';nav.querySelector('[data-p="planning"]')?.after(button);button.onclick=()=>goPage('newrdv');}
  const rows=cv19NewRdvRows(),count=rows.filter(x=>x.unseen).length,badge=button.querySelector('#cv19NewRdvBadge');if(badge){badge.hidden=!count;badge.textContent=count>99?'99+':String(count)}button.setAttribute('aria-label','Nouveaux rendez-vous'+(count?' : '+count+' non consultés':''));
  if(!page.classList.contains('on'))return;title.textContent='Nouveaux RDV';
  const filtered=cv19NewRdvFilter==='unseen'?rows.filter(x=>x.unseen):rows;
  page.innerHTML='<div class="row"><div><h2 style="margin:8px 0 2px">Nouveaux rendez-vous</h2><p class="sub">Triés par date de réservation, pas par date du rendez-vous.</p></div><button type="button" class="ghost" id="cv19NewRdvRefresh">Actualiser</button></div><div class="v17-contact-tabs"><button type="button" id="cv19NewRdvUnread" class="'+(cv19NewRdvFilter==='unseen'?'on':'')+'">Non consultés <span class="v17-count">'+count+'</span></button><button type="button" id="cv19NewRdvAll" class="'+(cv19NewRdvFilter==='all'?'on':'')+'">Tous les récents</button></div>'+(count?'<div class="row" style="margin:10px 0"><div class="sub">Ouvre une fiche pour la marquer comme consultée.</div><button class="ghost" type="button" id="cv19NewRdvReadAll">Tout marquer lu</button></div>':'')+'<div class="list" id="cv19NewRdvList">'+(actionRows(filtered,'newrdv',r=>'<span><b>'+esc(r.name)+'</b><small>'+esc([r.vehicle,r.service].filter(has).join(' · '))+'</small><small>Reçu : '+safeDate(r.created)+' · '+(r.site?'Site internet':'Application')+'</small><small>RDV : '+safeDate(r.date)+'</small></span><span class="cv19-end">'+(r.unseen?'<span class="status purple">Nouveau</span>':'<span class="pill">Consulté</span>')+(r.price>0?'<b>'+euro(r.price)+'</b>':'')+'<small>'+esc(r.status)+'</small></span>')||empty(cv19NewRdvFilter==='unseen'?'Aucun nouveau rendez-vous à consulter':'Aucun rendez-vous récent'))+'</div>';
  if(siteLeadsError)page.querySelector('#cv19NewRdvList').insertAdjacentHTML('beforebegin','<p class="notice">Synchronisation du site à vérifier.</p>');
  bindRows(page,'newrdv',filtered,cv19OpenNewRdv);
  document.getElementById('cv19NewRdvUnread').onclick=()=>{cv19NewRdvFilter='unseen';renderNewRdv()};
  document.getElementById('cv19NewRdvAll').onclick=()=>{cv19NewRdvFilter='all';renderNewRdv()};
  document.getElementById('cv19NewRdvRefresh').onclick=async()=>{await loadSiteLeads(false);renderNewRdv()};
  const all=document.getElementById('cv19NewRdvReadAll');if(all)all.onclick=async()=>{for(const r of rows.filter(x=>x.unseen&&x.a))r.a.newRdvSeenAt=isoNow();await save(true);renderNewRdv()};
 }
 const cv19OldNewRdvLoad=loadSiteLeads;loadSiteLeads=async function(silent=true){await cv19OldNewRdvLoad(silent);renderNewRdv()};
 const oldRender=render;render=function(){oldRender();const version=document.querySelector('#app .top .tiny');if(version&&!memberMode)version.textContent='V19 · Espace propriétaire';renderNewRdv()};
}
