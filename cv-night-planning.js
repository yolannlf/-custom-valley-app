let cvNightPlanningQuery='',cvNightPlanningStatus='all';
function cvNightPlanningFilterRows(snapshot,rows,query='',status='all'){
 const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),tokens=norm(query).split(' ').filter(Boolean),clients=new Map((snapshot?.clients||[]).filter(c=>c?.id).map(c=>[String(c.id),c]));
 return (rows||[]).filter(a=>{if(status!=='all'&&a.status!==status)return false;if(!tokens.length)return true;const c=clients.get(String(a.clientId||''))||{},hay=norm([a.vehicle,a.service,a.clientName,c.name,a.plate||a.siteBookingDetails?.Plaque||c.plate,c.phone,a.date].filter(Boolean).join(' ')),compact=hay.replace(/ /g,'');return tokens.every(t=>hay.includes(t)||compact.includes(t))});
}
function cvNightPlanningFilters(){
 if(memberMode||!state)return;const page=document.getElementById('planning'),tabs=page?.querySelector('#planTabs');if(!tabs||!page.classList.contains('on'))return;
 let section=page.querySelector('#cvNightPlanningFilters');if(section)return;
 section=document.createElement('section');section.id='cvNightPlanningFilters';section.className='card';section.setAttribute('aria-label','Rechercher un rendez-vous');
 const input=document.createElement('input'),select=document.createElement('select'),clear=document.createElement('button'),help=document.createElement('p'),grid=document.createElement('div');
 input.type='search';input.placeholder='Client, plaque, véhicule, prestation…';input.setAttribute('aria-label','Rechercher dans le planning');input.value=cvNightPlanningQuery;
 select.setAttribute('aria-label','Statut du rendez-vous');for(const [v,label] of [['all','Tous les statuts'],['À confirmer','À confirmer'],['Confirmé','Confirmé'],['Véhicule arrivé','Véhicule arrivé'],['En cours','En cours'],['Terminé','Terminé'],['Livré','Livré'],['Annulé','Annulé (onglet Tous)']]){const opt=document.createElement('option');opt.value=v;opt.textContent=label;select.append(opt)}select.value=cvNightPlanningStatus;
 const render=()=>{clear.disabled=!cvNightPlanningQuery&&cvNightPlanningStatus==='all';renderPlanning()};clear.type='button';clear.className='ghost';clear.textContent='Réinitialiser';clear.disabled=!cvNightPlanningQuery&&cvNightPlanningStatus==='all';
 input.addEventListener('input',()=>{cvNightPlanningQuery=input.value;render()});select.addEventListener('change',()=>{cvNightPlanningStatus=select.value;render()});clear.addEventListener('click',()=>{cvNightPlanningQuery='';cvNightPlanningStatus='all';input.value='';select.value='all';render()});
 grid.className='cvpa-filterrow';grid.append(input,select,clear);help.className='sub';help.textContent='Filtre la liste de l’onglet sélectionné, sans modifier les rendez-vous ni les compteurs du calendrier.';section.append(grid,help);tabs.after(section)
}

function cvNightCalendarShift(year,month,day,delta){
 if(!Number.isInteger(year)||!Number.isInteger(month)||!Number.isInteger(delta)||Math.abs(delta)>120)return null;
 const next=new Date(year,month+delta,1,12),y=next.getFullYear(),m=next.getMonth(),last=new Date(y,m+1,0,12).getDate(),selected=Number(String(day||'').slice(-2)),d=Number.isInteger(selected)&&selected>=1?Math.min(last,selected):1;
 return{year:y,month:m,day:y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0')}
}
function cvNightCalendarCounts(appointments,tasks,dayFor){
 const byDay=new Map(),add=(day,key)=>{if(!day||!cvNightReminderDay(day))return;const count=byDay.get(day)||{appointments:0,tasks:0};count[key]++;byDay.set(day,count)};
 for(const a of appointments||[])if(a?.status!=='Annulé'&&Number.isFinite(Date.parse(a?.date)))add(dayFor(a.date),'appointments');
 for(const t of tasks||[])if(!t?.done)add(cvNightTaskDay(t),'tasks');return byDay
}

/* Une réservation en plusieurs fiches ne doit pas gonfler le planning.
   Les fiches avec des différences ou des pièces distinctes restent accessibles. */
function cvNightPlanningDisplay(snapshot){
 const input=Array.isArray(snapshot?.appts)?snapshot.appts:[],groups=cv19MergeBookingRows(input.filter(a=>a?.id).map(a=>({a,active:a.status!=='Annulé',unseen:false}))),rows=[],conflicts=[];
 const linked=new Set();for(const key of ['payments','stockMovements','tasks','photos'])for(const x of Array.isArray(snapshot?.[key])?snapshot[key]:[])if(x?.apptId)linked.add(String(x.apptId));
 for(const [id,v] of Object.entries(snapshot?.settings?.cvIntakes||{}))if(v?.draft||v?.signed?.length)linked.add(String(id));
 const signature=a=>JSON.stringify([Number.isFinite(Date.parse(a.date))?Date.parse(a.date):String(a.date||''),String(a.status||'Confirmé'),String(a.clientId||''),String(a.vehicle||''),String(a.service||''),String(a.employeeId||''),String(a.price??''),String(a.duration??''),String(a.quoteId||''),String(a.notes||''),String(a.clientNote||''),String(a.clientName||''),String(a.clientEmail||''),String(a.clientPhone||''),String(a.plate||'').toUpperCase().replace(/[^A-Z0-9]/g,''),String(a.siteBookingDetails?.Plaque||'').toUpperCase().replace(/[^A-Z0-9]/g,''),String(a.siteBookingDetails?.['Année du véhicule']||''),!!a.portalRevokedAt,!!a.portalRevocationPendingAt]);
 for(const g of groups){
  const members=g.members||[g.a],unique=new Map();for(const a of members)if(!unique.has(String(a.id)))unique.set(String(a.id),a);
  if(members.length===1){rows.push(g.a);continue}
  const artifact=[...unique.values()].filter(a=>linked.has(String(a.id))||a.portalToken||a.portalPendingToken||a.portalPublishedAt||a.portalRevokedAt||a.portalRevocationPendingAt||a.arrivalMailState||a.readyMailState||a.cvOwnerOnlyCancellation||a.photos?.length||a.handoverQuality);
  const mismatch=members.some(a=>signature(a)!==signature(members[0]))||artifact.length>1;
  if(mismatch){rows.push(...unique.values());conflicts.push({ids:[...unique.keys()],a:g.a});continue}
  rows.push(artifact[0]||[...unique.values()].find(a=>String(a.id).startsWith('site-rdv-'))||unique.get(String(g.a.id))||g.a);
 }
 return{rows,conflicts}
}


/* Existing workshop tasks: one record, optional priority, no duplicate dashboard. */
function cvNightTaskPriority(t){return t?.priority==='urgent'?'urgent':'normal'}
function cvNightTaskDay(t){const s=String(t?.due||'').slice(0,10);return cvNightReminderDay(s)?s:''}
function cvNightTaskRevision(t){return JSON.stringify([t?.id,t?.title,t?.employeeId||'',t?.due||'',cvNightTaskPriority(t),!!t?.done,t?._updatedAt||''])}
function cvNightTaskInput(snapshot,fields){
 const title=String(fields?.title||'').trim(),employeeId=String(fields?.employeeId||''),due=String(fields?.due||''),priority=String(fields?.priority||'normal');
 if(!title||title.length>300)return {ok:false,reason:'Renseigne un titre de tâche (300 caractères maximum).'};
 if(due&&!cvNightReminderDay(due))return {ok:false,reason:'Renseigne une échéance valide.'};
 if(employeeId&&!(snapshot?.employees||[]).some(e=>String(e.id)===employeeId))return {ok:false,reason:'Choisis un membre existant ou laisse la tâche non attribuée.'};
 if(!['normal','urgent'].includes(priority))return {ok:false,reason:'Priorité invalide.'};
 return{ok:true,record:{title,employeeId,due,priority}}
}
function cvNightTaskDuplicate(tasks,record,excluded=''){
 const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
 return (tasks||[]).find(t=>t.id!==excluded&&!t.done&&norm(t.title)===norm(record.title)&&String(t.employeeId||'')===record.employeeId&&String(t.due||'')===record.due)||null
}
function cvNightTaskRows(snapshot,filter='open',today=new Date().toISOString().slice(0,10)){
 const entries=(snapshot?.tasks||[]).filter(t=>t?.id).map(t=>({t,day:cvNightTaskDay(t),urgent:cvNightTaskPriority(t)==='urgent',done:!!t.done,invalid:!!t.due&&!cvNightTaskDay(t)}));
 const counts={all:entries.length,open:entries.filter(x=>!x.done).length,late:entries.filter(x=>!x.done&&x.day&&x.day<today).length,today:entries.filter(x=>!x.done&&x.day===today).length,done:entries.filter(x=>x.done).length,unassigned:entries.filter(x=>!x.done&&!x.t.employeeId).length,urgent:entries.filter(x=>!x.done&&x.urgent).length};
 const bucket=x=>x.done?5:x.day&&x.day<today?0:x.day===today?1:x.invalid?2:x.day?3:4;
 const rows=entries.filter(x=>filter==='all'||filter==='open'&&!x.done||filter==='late'&&!x.done&&x.day&&x.day<today||filter==='today'&&!x.done&&x.day===today||filter==='done'&&x.done||filter==='unassigned'&&!x.done&&!x.t.employeeId||filter==='urgent'&&!x.done&&x.urgent).sort((a,b)=>bucket(a)-bucket(b)||Number(b.urgent)-Number(a.urgent)||(a.day||'9999').localeCompare(b.day||'9999')||String(a.t.title||'').localeCompare(String(b.t.title||''),'fr')).map(x=>x.t);
 return{rows,counts}
}


/* Internal reminders, separate from customer confirmation/24h email queues. */
function cvNightReminderDay(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s}
function cvNightReconcileReminders(snapshot,now=Date.now(),makeId=()=>String(now)){
 const notifications=!!snapshot?.settings?.notifications,desired=new Map(),aliasKeys=new Map(),original=Array.isArray(snapshot?.reminders)?snapshot.reminders:[],logs=new Set(Array.isArray(snapshot?.alertLog)?snapshot.alertLog:[]),clients=new Map((snapshot?.clients||[]).map(c=>[c.id,c]));
 const appts=(snapshot?.appts||[]).filter(a=>a?.id),byId=new Map(),variantsById=new Map();for(const a of appts){const id=String(a.id);if(!byId.has(id))byId.set(id,a);if(!variantsById.has(id))variantsById.set(id,[]);variantsById.get(id).push(a)}
 const eligible=a=>!['Annulé','Terminé','Livré','Véhicule arrivé','En cours'].includes(a.status);
 const candidates=[...byId.values()].map(a=>({a,active:eligible(a),unseen:false})),groups=typeof cv19MergeBookingRows==='function'?cv19MergeBookingRows(candidates):candidates.map(r=>({...r,members:[r.a]}));
 const hours=(value,fallback)=>Number.isFinite(+value)&&+value>0?+value:fallback,leads=[...new Set([hours(snapshot?.settings?.apptReminderHours,24),hours(snapshot?.settings?.secondReminderHours,2)])];
 for(const g of groups){const a=g.a,members=g.members||[a],ids=new Set(members.map(x=>String(x.id))),variants=[...ids].flatMap(id=>variantsById.get(id)||[]),start=Date.parse(a.date);if(!Number.isFinite(start)||start<=now||!variants.every(x=>eligible(x)&&Date.parse(x.date)===start&&String(x.service||'')===String(a.service||'')&&String(x.clientId||'')===String(a.clientId||'')))continue;
  for(const h of leads){const at=start-h*3600000;if(!Number.isFinite(new Date(at).getTime()))continue;const key='appt:'+a.id+':'+h;desired.set(key,{key,title:'RDV '+String(a.service||'Prestation'),note:String(clients.get(a.clientId)?.name||a.vehicle||'Client')+' · dans '+h+' h',at:new Date(at).toISOString(),type:'rdv',linkedId:a.id,auto:true,futureOnly:true});for(const id of ids)aliasKeys.set('appt:'+id+':'+h,key)}
 }
 for(const p of snapshot?.prospects||[]){if(!p?.id||['Gagné','Perdu'].includes(p.stage)||!cvNightReminderDay(p.followup))continue;const at=typeof cv19ParisIso==='function'?cv19ParisIso(p.followup+'T09:00'):new Date(p.followup+'T09:00:00').toISOString();if(!at)continue;const key='pros:'+p.id+':'+p.followup;desired.set(key,{key,title:'Relance prospect',note:String(p.name||p.vehicle||'Prospect')+' · '+String(p.service||''),at,type:'relance',linkedId:p.id,auto:true,futureOnly:false});aliasKeys.set(key,key)}
 const managed=r=>r?.auto===true&&typeof r.key==='string'&&(/^(?:appt|pros):/.test(r.key));
 const rows=new Map();for(const r of original){if(!managed(r))continue;const key=aliasKeys.get(r.key);if(!key)continue;if(!rows.has(key))rows.set(key,[]);rows.get(key).push(r)}
 const selected=new Map(),created=[],changes=new Map();
 for(const [key,d] of desired){const list=rows.get(key)||[],at=Date.parse(d.at),same=r=>Date.parse(r.at)===at&&!r.cvObsolete;
  const ranked=[...list].sort((a,b)=>Number(same(b))-Number(same(a))||Number(same(b)&&b.done)-Number(same(a)&&a.done)||Number(logs.has('notif:'+b.id))-Number(logs.has('notif:'+a.id))||Number(b.key===key)-Number(a.key===key)),candidate=ranked[0];
  const {futureOnly,...fields}=d;if(candidate&&same(candidate)){selected.set(candidate,key);const updated={...candidate,...fields};if(JSON.stringify(updated)!==JSON.stringify(candidate))changes.set(candidate,updated);continue}
  if(!notifications||futureOnly&&at<=now)continue;
  if(candidate){selected.set(candidate,key);const updated={...candidate,...fields,done:false};delete updated.cvObsolete;logs.delete('notif:'+candidate.id);changes.set(candidate,updated)}
  else created.push({id:makeId(),...fields,done:false})
 }
 const reminders=original.map(r=>{if(changes.has(r))return changes.get(r);if(!managed(r)||selected.has(r)||r.cvObsolete)return r;if(r.done)return r;return{...r,done:true,cvObsolete:true}});
 return{reminders:[...reminders,...created],alertLog:[...logs]};
}


/* Calendar exports are local, standards-compatible, and never book or change a slot. */
function cvNightCalendarDate(value){if(value===null||value===undefined||value==='')return null;const date=new Date(value);return Number.isFinite(date.getTime())?date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,''):null}
function cvNightCalendarText(value){return String(value??'').replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/[,;]/g,'\\$&').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'')}
function cvNightCalendarFold(line){let result='',part='',bytes=0;for(const char of String(line)){const cp=char.codePointAt(0),size=cp<=0x7f?1:cp<=0x7ff?2:cp<=0xffff?3:4;if(bytes+size>75){result+=part+'\r\n';part=' ';bytes=1}part+=char;bytes+=size}return result+part}
function cvNightCalendarUid(id){if(id===null||id===undefined||String(id).trim()==='')return '';try{return encodeURIComponent(String(id))+'@customvalley.local'}catch{return ''}}
function cvNightCalendarBuild(events,now=Date.now()){
 const stamp=cvNightCalendarDate(now),lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Custom Valley//Gestion//FR','CALSCALE:GREGORIAN','METHOD:PUBLISH'];let count=0,skipped=0;const seen=new Set();
 if(!stamp)return{count:0,skipped:(events||[]).length,text:''};
 for(const e of events||[]){const start=cvNightCalendarDate(e.start),end=cvNightCalendarDate(e.end),uid=String(e.uid||'');if(!start||!end||new Date(e.end).getTime()<=new Date(e.start).getTime()||!uid||!/^[-A-Za-z0-9._~!%*'()]+@customvalley\.local$/.test(uid)||seen.has(uid)){skipped++;continue}seen.add(uid);count++;
  lines.push('BEGIN:VEVENT','UID:'+uid,'DTSTAMP:'+stamp,'DTSTART:'+start,'DTEND:'+end,'SUMMARY:'+cvNightCalendarText(e.title),'DESCRIPTION:'+cvNightCalendarText(e.note),'BEGIN:VALARM','TRIGGER:-PT24H','ACTION:DISPLAY','DESCRIPTION:Rappel Custom Valley','END:VALARM','BEGIN:VALARM','TRIGGER:-PT2H','ACTION:DISPLAY','DESCRIPTION:Rappel Custom Valley','END:VALARM','END:VEVENT');
 }
 lines.push('END:VCALENDAR');return{count,skipped,text:lines.map(cvNightCalendarFold).join('\r\n')+'\r\n'}
}
function cvNightCalendarAppointments(snapshot,now=Date.now(),requestedId=null){
 const byId=new Map(),variants=new Map();for(const a of snapshot?.appts||[]){if(!a?.id)continue;const id=String(a.id);if(!byId.has(id))byId.set(id,a);if(!variants.has(id))variants.set(id,[]);variants.get(id).push(a)}
 const candidates=[...byId.values()].map(a=>({a,active:!['Annulé','Terminé','Livré'].includes(a.status),unseen:false}));
 const groups=typeof cv19MergeBookingRows==='function'?cv19MergeBookingRows(candidates):candidates.map(r=>({...r,members:[r.a]}));
 const clients=new Map((snapshot?.clients||[]).map(c=>[c.id,c])),events=[];let skipped=0;
 for(const g of groups){const a=g.a,members=(g.members||[a]).flatMap(m=>variants.get(String(m.id))||[m]);if(requestedId&&!members.some(m=>String(m.id)===String(requestedId)))continue;
  const active=members.filter(m=>!['Annulé','Terminé','Livré'].includes(m.status));if(!active.length)continue;
  const start=Date.parse(a.date),duration=a.duration===null||a.duration===undefined||a.duration===''?2:Number(a.duration);
  if(!requestedId&&Number.isFinite(start)&&start<=now)continue;
  const coherent=active.length===members.length&&members.every(m=>Date.parse(m.date)===start&&Number(m.duration===null||m.duration===undefined||m.duration===''?2:m.duration)===duration&&String(m.clientId||'')===String(a.clientId||'')&&String(m.service||'')===String(a.service||''));
  const uid=cvNightCalendarUid(a.id),end=start+duration*3600000;if(!coherent||!uid||!Number.isFinite(start)||!Number.isFinite(duration)||duration<=0||!Number.isFinite(new Date(end).getTime())){skipped++;continue}
  events.push({uid,start,end,title:'Custom Valley — '+String(a.service||'Rendez-vous'),note:[clients.get(a.clientId)?.name,a.vehicle].filter(Boolean).join(' ')});
 }
 events.sort((a,b)=>a.start-b.start||a.uid.localeCompare(b.uid));return {events,skipped}
}

/* Custom Valley — vérification locale des conflits de planning, sans modifier les réservations. */
function cvNightPlanningAudit(snapshot,now=Date.now(),days=30){
 const dayKey=v=>{const d=new Date(v);if(!Number.isFinite(d.getTime()))return '';const p=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);return ['year','month','day'].map(k=>p.find(x=>x.type===k)?.value||'').join('-')};
 const today=dayKey(now),end=dayKey(now+Math.max(0,days-1)*86400000),clients=new Map((snapshot?.clients||[]).map(c=>[c.id,c]));
 const rows=[],seen=new Set(),invalid=[];
 for(const a of snapshot?.appts||[]){
  if(!a?.id||['Annulé','Terminé','Livré'].includes(a.status))continue;
  const start=Date.parse(a.date),day=dayKey(a.date);
  if(!day||!Number.isFinite(start)){invalid.push({id:a.id,name:String(clients.get(a.clientId)?.name||a.clientName||'Client'),service:String(a.service||'Prestation')});continue}
  if(day<today||day>end)continue;
  const keys=['id:'+a.id,...(a.siteLeadId?['lead:'+a.siteLeadId]:[]),...(a.siteSubmissionId?['submission:'+a.siteSubmissionId]:[]),...(String(a.id).startsWith('site-rdv-')?['submission:'+String(a.id).slice(9)]:[])];
  if(keys.some(k=>seen.has(k)))continue;keys.forEach(k=>seen.add(k));
  const duration=Number(a.duration),validDuration=Number.isFinite(duration)&&duration>0,durationHours=validDuration?duration:2;
  rows.push({id:a.id,label:String(clients.get(a.clientId)?.name||a.clientName||a.vehicle||'Client'),service:String(a.service||'Prestation'),date:a.date,start,end:start+durationHours*3600000,day,employee:String(a.employeeId||''),estimated:!validDuration});
 }
 rows.sort((a,b)=>a.start-b.start);
 const conflicts=[],daysMap=new Map();
 for(let i=0;i<rows.length;i++){
  const a=rows[i];if(!daysMap.has(a.day))daysMap.set(a.day,[]);daysMap.get(a.day).push(a);
  for(let j=i+1;j<rows.length&&rows[j].start<a.end;j++){const b=rows[j];if(a.employee&&b.employee&&a.employee!==b.employee)continue;conflicts.push({a,b});}
 }
 const busy=[...daysMap].filter(([,arr])=>arr.length>2).map(([day,arr])=>({day,rows:arr}));
 return {conflicts,busy,invalid,total:rows.length};
}
/* Warn before saving an overlapping manual appointment; no data is altered. */
function cvNightAppointmentPreflight(snapshot,proposal,excludeId=''){
 const active=a=>a&&!['Annulé','Terminé','Livré'].includes(a.status);
 if(!active(proposal))return{overlaps:[],sameDay:[],duplicate:[],message:''};
 const start=Date.parse(proposal.date),duration=Number(proposal.duration);
 if(!Number.isFinite(start)||!Number.isFinite(duration)||duration<=0)return{overlaps:[],sameDay:[],duplicate:[],message:''};
 const day=v=>{const d=new Date(v);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(d):''};
 const end=start+duration*3600000,employee=String(proposal.employeeId||''),target=day(start),sameDay=[],overlaps=[],duplicate=[],seen=new Set(),norm=v=>String(v||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const keys=a=>['id:'+String(a.id||''),...(a.siteLeadId?['lead:'+a.siteLeadId]:[]),...(a.siteSubmissionId?['submission:'+a.siteSubmissionId]:[]),...(String(a.id||'').startsWith('site-rdv-')?['submission:'+String(a.id).slice(9)]:[])];
 const excluded=(snapshot?.appts||[]).find(a=>String(a.id)===String(excludeId));if(excluded)keys(excluded).forEach(k=>seen.add(k));
 for(const a of snapshot?.appts||[]){
  if(!a?.id||!active(a)||String(a.id)===String(excludeId))continue;const aliases=keys(a);if(aliases.some(k=>seen.has(k))){aliases.forEach(k=>seen.add(k));continue}aliases.forEach(k=>seen.add(k));
  const other=Date.parse(a.date),hours=Number(a.duration);if(!Number.isFinite(other))continue;
  if(day(other)===target)sameDay.push(a);
  const sameClient=proposal.clientId&&String(a.clientId||'')===String(proposal.clientId),sameService=norm(a.service)===norm(proposal.service),sameVehicle=norm(a.vehicle)===norm(proposal.vehicle);
  if(sameClient&&sameService&&sameVehicle&&other===start)duplicate.push(a);
  if(employee&&a.employeeId&&String(a.employeeId)!==employee)continue;
  if(other<end&&other+(Number.isFinite(hours)&&hours>0?hours:2)*3600000>start)overlaps.push(a);
 }
 const message=[duplicate.length?'Un rendez-vous identique semble déjà enregistré.':'',overlaps.length?overlaps.length+' chevauchement(s) possible(s) pour cette ressource.':'',sameDay.length>=2?'Cette journée contient déjà '+sameDay.length+' rendez-vous actifs.':''].filter(Boolean).join('\n');
 return{overlaps,sameDay,duplicate,message};
}
function cvNightConfirmAppointment(snapshot,proposal,excludeId=''){
 const result=cvNightAppointmentPreflight(snapshot,proposal,excludeId);return !result.message||confirm(result.message+'\n\nEnregistrer quand même ce rendez-vous manuel ?');
}
function installCvNightPlanning(){
 const css=document.createElement('style');css.textContent=`
 #cvNightPlanningAudit{border:1px solid var(--cv-line,#e2dce9);background:var(--cv-card,#fff);color:var(--cv-ink,#191323);padding:11px 12px;border-radius:13px;margin:10px 0}
 #cvNightPlanningAudit summary{cursor:pointer;font-size:13px;font-weight:750;line-height:1.45}
 #cvNightPlanningAudit .cvpa-sub{margin:5px 0 8px;color:var(--cv-muted,#62596f);font-size:12px;line-height:1.5}
 #cvNightPlanningAudit .cvpa-label{color:#78440d;background:#fff0d6;padding:8px 10px;border-radius:9px;font-size:12px;font-weight:700;margin:9px 0 4px;line-height:1.4}
 #cvNightPlanningAudit .cvpa-row{display:flex;width:100%;text-align:left;align-items:center;justify-content:space-between;gap:7px;min-height:44px;background:white;color:var(--cv-ink,#191323);border:0;border-bottom:1px solid var(--cv-line,#e2dce9);padding:7px}
 #cvNightPlanningAudit .cvpa-row span:first-child{min-width:0;overflow-wrap:anywhere}
 #cvNightPlanningAudit .cvpa-row small{display:block;color:var(--cv-muted,#62596f);margin-top:3px;font-size:11px}
 #cvNightPlanningAudit .cvpa-ok{color:#146647;font-size:12px;font-weight:700;margin:0}
 #cvNightPlanningAudit button:focus-visible,#cvNightPlanningAudit summary:focus-visible{outline:2px solid #622cb2;outline-offset:2px}
 `;document.head.appendChild(css);
 const fmt=v=>{const date=new Date(v);return Number.isFinite(date.getTime())?date.toLocaleString('fr-FR',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'Date à vérifier'};
 const make=(tag,cls,t)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(t!==undefined)e.textContent=t;return e};
 let open=false;
 function draw(){
  if(memberMode||!state)return;const page=document.getElementById('planning');if(!page||!page.classList.contains('on'))return;
  let section=document.getElementById('cvNightPlanningAudit');if(!section){section=make('section');section.id='cvNightPlanningAudit';section.setAttribute('aria-label','Contrôle du planning');const tab=page.querySelector('#planTabs');if(tab)tab.after(section);else page.prepend(section)}
  const data=cvNightPlanningAudit(state),n=data.conflicts.length+data.busy.length+data.invalid.length;section.replaceChildren();
  if(!n){section.appendChild(make('p','cvpa-ok','✓ Aucun chevauchement ni journée à vérifier sur les 30 prochains jours.'));return}
  const details=make('details');details.open=open;details.addEventListener('toggle',()=>{open=details.open});details.appendChild(make('summary','',n+' point(s) de planning à vérifier'));
  details.appendChild(make('p','cvpa-sub','Contrôle des 30 prochains jours selon les durées enregistrées. Les RDV attribués à des employés différents ne sont pas considérés comme un conflit automatique. Rien n’est annulé ni modifié.'));
  const addRow=(r)=>{const b=make('button','cvpa-row');b.type='button';const span=make('span');span.append(make('b','',r.label||r.name||'Client'),make('small','',[r.service,fmt(r.date),r.estimated?'Durée indicative : 2 h':''].filter(Boolean).join(' · ')));b.append(span,make('span','','›'));b.addEventListener('click',()=>{if(!memberMode&&(state.appts||[]).some(a=>a.id===r.id))modal('apptEdit',r.id)});details.appendChild(b)};
  for(const p of data.conflicts){details.appendChild(make('p','cvpa-label','Chevauchement possible · '+fmt(p.a.start)+' / '+fmt(p.b.start)));addRow(p.a);addRow(p.b)}
  for(const p of data.busy){const [y,m,d]=p.day.split('-');details.appendChild(make('p','cvpa-label',d+'/'+m+'/'+y+' · '+p.rows.length+' RDV (plus de deux)'));for(const r of p.rows)addRow(r)}
  for(const r of data.invalid){details.appendChild(make('p','cvpa-label','Date manquante ou invalide'));addRow(r)}
  section.appendChild(details);
 }
 const old=rolePlanning;rolePlanning=function(){old();try{if(memberMode){document.getElementById('cvNightPlanningAudit')?.remove();document.getElementById('cvNightPlanningFilters')?.remove();return}draw();cvNightPlanningFilters()}catch(error){console.warn('Contrôle planning indisponible',error)}};
}
