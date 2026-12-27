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
 const old=rolePlanning;rolePlanning=function(){old();try{if(memberMode){document.getElementById('cvNightPlanningAudit')?.remove();return}draw()}catch(error){console.warn('Contrôle planning indisponible',error)}};
}
