
/* User-entered amounts are exact cents; historic values remain untouched. */
function cvNightFinanceInputCents(value){
 const raw=String(value??'').trim(),m=raw.match(/^(?:(\d+)(?:[.,](\d{0,2}))?|[.,](\d{1,2}))$/);if(!m)return null;
 const cent=Number((m[1]||'0')+(m[2]||m[3]||'').padEnd(2,'0'));
 return Number.isSafeInteger(cent)&&cent>=0?cent:null
}


/* Do not orphan the financial ledger, an accepted quote, or signed reception records. */
function cvNightAppointmentDeleteIds(snapshot,id){const group=cvNightFinanceGroupFor(snapshot?.appts||[],id);return group?.ids||[String(id)]}
function cvNightAppointmentDeleteBlock(snapshot,id){
 const ids=new Set(cvNightAppointmentDeleteIds(snapshot,id)),appointments=(snapshot?.appts||[]).filter(a=>ids.has(String(a.id))),quoteIds=new Set(appointments.map(a=>String(a.quoteId||'')).filter(Boolean));
 if((snapshot?.stockMovements||[]).some(m=>ids.has(String(m.apptId||''))))return 'Des consommables sont rattachés à ce rendez-vous. Conserve le dossier pour garder l’historique matière.';
 if((snapshot?.payments||[]).some(p=>ids.has(String(p.apptId||''))||quoteIds.has(String(p.quoteId||''))))return 'Des règlements sont liés à ce rendez-vous. Conserve-le dans l’historique ; utilise Annulé ou Livré selon sa situation.';
 const intake=snapshot?.settings?.cvIntakes||{};
 if([...ids].some(key=>Object.hasOwn(intake,key)&&!!intake[key]?.signed?.length))return 'Une fiche de réception signée est liée à ce rendez-vous. Conserve le dossier dans l’historique.';
 if(quoteIds.size)return 'Ce rendez-vous est lié à un devis. Utilise Annulé ou Livré pour conserver son historique.';
 return '';
}
function cvNightQuoteDeleteBlock(snapshot,id){
 const q=(snapshot?.quotes||[]).find(x=>String(x.id)===String(id));if(!q)return '';
 if(q.clientAcceptance||['Accepté','Payé','Acompte payé'].includes(q.status))return 'Ce devis a été accepté. Conserve-le dans l’historique.';
 if((snapshot?.payments||[]).some(p=>String(p.quoteId||'')===String(id))||(snapshot?.appts||[]).some(a=>String(a.quoteId||'')===String(id)))return 'Ce devis est lié à un rendez-vous ou à un règlement. Conserve son historique.';
 if(q.portalToken||q.portalPendingToken||q.portalPublishedAt||q.publishedAt)return 'Ce devis possède un lien client publié. Conserve-le dans l’historique plutôt que de supprimer une éventuelle acceptation en ligne.';
 return '';
}

/* Custom Valley — finances internes, période cohérente, aucun paiement ni export automatique. */
function cvNightFinanceMonth(value){
 if(value==null||value==='')return '';const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';
 const p=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit'}).formatToParts(d);
 return p.find(x=>x.type==='year')?.value+'-'+p.find(x=>x.type==='month')?.value;
}
/* A site booking may have several local aliases. Group only exact IDs/lead/submission aliases. */
function cvNightFinanceCents(v){if(v===null||v===undefined||String(v).trim()==='')return null;const n=Number(v);return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):null}
function cvNightFinanceBookingGroups(appointments){
 const raw=Array.isArray(appointments)?appointments:[],byId=new Map(),variants=new Map();
 for(const a of raw){if(!a?.id)continue;const key=String(a.id);if(!byId.has(key))byId.set(key,a);if(!variants.has(key))variants.set(key,[]);variants.get(key).push(a)}
 const candidates=[...byId.values()].map(a=>({a,active:a.status!=='Annulé',unseen:false}));
 const groups=typeof cv19MergeBookingRows==='function'?cv19MergeBookingRows(candidates):candidates.map(r=>({...r,members:[r.a]}));
 return groups.map(g=>{
  const members=g.members||[g.a],a=g.a,ids=members.map(x=>String(x.id)),every=ids.flatMap(id=>variants.get(id)||[]),price=cvNightFinanceCents(a?.price),status=String(a?.status||'Confirmé'),prices=new Set(every.map(x=>cvNightFinanceCents(x.price))),statuses=new Set(every.map(x=>String(x.status||'Confirmé'))),clients=new Set(every.map(x=>String(x.clientId||'')).filter(Boolean)),dates=new Set(every.map(x=>Date.parse(x.date)).filter(Number.isFinite)),services=new Set(every.map(x=>String(x.service||'').trim()).filter(Boolean)),issues=[];
  if(prices.has(null))issues.push('prix non renseigné ou invalide');
  if(prices.size>1)issues.push('prix différents');if(statuses.size>1)issues.push('statuts différents');if(clients.size>1)issues.push('clients différents');if(dates.size>1)issues.push('dates différentes');if(services.size>1)issues.push('prestations différentes');
  return{a,members,ids,price,status,conflict:issues.length>0,issues,aliases:every.length>1,allCancelled:every.every(x=>x.status==='Annulé')};
 })
}
function cvNightFinanceGroupFor(rows,id){return id===undefined||id===null||id===''?null:cvNightFinanceBookingGroups(rows).find(g=>g.ids.includes(String(id)))||null}

/* Internal cash journal only: typed selection, integer-cent limits and coherent aliases. */
function cvNightFinancePaymentLimit(snapshot,id,type,existing){return cvNightFinanceLimitForGroup(snapshot,id,type,existing,id?cvNightFinanceGroupFor(snapshot?.appts||[],id):null)}
function cvNightFinanceLimitForGroup(snapshot,id,type,existing,group,records){
 const refund=type==='Remboursement';
 if(!['Acompte','Solde','Paiement','Remboursement'].includes(type))return{ok:false,reason:'Type de mouvement invalide.'};
 if(!id)return{ok:true,free:true,min:1,max:Number.MAX_SAFE_INTEGER};
 if(!group)return{ok:false,reason:'Rendez-vous introuvable.'};
 if(group.conflict)return{ok:false,reason:'Rendez-vous à vérifier : '+group.issues.join(' · ')+'.'};
 const cancelledCorrection=!refund&&group.allCancelled&&existing&&existing.type!=='Remboursement'&&group.ids.includes(String(existing.apptId));
 if(!refund&&group.allCancelled&&!cancelledCorrection)return{ok:false,reason:'Rendez-vous annulé : aucun encaissement supplémentaire.'};
 const ids=new Set(group.ids),rows=(records??snapshot?.payments??[]).filter(p=>ids.has(String(p.apptId))&&(!existing||p.id!==existing.id));
 let net=0;for(const p of rows){const cents=cvNightFinanceCents(p.amount);if(cents===null)return{ok:false,reason:'Un règlement associé présente un montant invalide.'};net+=p.type==='Remboursement'?-cents:cents;if(!Number.isSafeInteger(net))return{ok:false,reason:'Montants associés à vérifier.'}}
 const max=refund?Math.max(0,net):Math.min(Math.max(0,group.price-net),cancelledCorrection?(cvNightFinanceCents(existing.amount)??0):Number.MAX_SAFE_INTEGER),min=refund?1:Math.max(1,-net);
 return Number.isSafeInteger(max)?{ok:true,group,net,min,max,free:false}:{ok:false,reason:'Montants associés à vérifier.'};
}
function cvNightFinancePaymentAllowed(snapshot,id,type,amount,existing){
 const limit=cvNightFinancePaymentLimit(snapshot,id,type,existing),cents=cvNightFinanceCents(amount);
 return limit.ok&&cents!==null&&cents>=limit.min&&cents<=limit.max;
}
function cvNightFinancePaymentChoices(snapshot,type){
 const byId=new Map();for(const p of snapshot?.payments||[]){const key=String(p.apptId||'');if(!byId.has(key))byId.set(key,[]);byId.get(key).push(p)}
 return cvNightFinanceBookingGroups(snapshot?.appts||[]).flatMap(g=>{
  const limit=cvNightFinanceLimitForGroup(snapshot,g.a.id,type,null,g,g.ids.flatMap(id=>byId.get(id)||[]));
  return limit.ok&&limit.max>=limit.min?[{a:g.a,limit}]:[];
 });
}

/* Appointment-level view of the existing cash journal. Nothing is paid or posted here. */
function cvNightAppointmentFinanceOverview(snapshot,id){
 const group=cvNightFinanceGroupFor(snapshot?.appts||[],id);
 if(!group)return{price:null,paid:null,due:null,rows:[],issues:['Rendez-vous introuvable.'],quoteOnly:0,canReceive:false,canRefund:false};
 const ids=new Set(group.ids),quoteIds=new Set(group.members.map(a=>String(a.quoteId||'')).filter(Boolean)),all=snapshot?.payments||[],linked=all.filter(p=>ids.has(String(p?.apptId||''))),issues=[...group.issues],seen=new Set(),counts=new Map();
 for(const p of all)if(p?.id){const key=String(p.id);counts.set(key,(counts.get(key)||0)+1)}
 const rows=[],quoteOnly=new Set();let net=0,gross=0,refunds=0,bad=false;
 for(const p of all)if(!p?.apptId&&p?.quoteId&&quoteIds.has(String(p.quoteId))&&p.id)quoteOnly.add(String(p.id));
 for(const p of linked){const key=String(p?.id||'');if(!key||counts.get(key)>1){bad=true;if(key&&seen.has(key))continue;if(key)seen.add(key);rows.push({id:key,type:String(p?.type||'Paiement'),date:p?.date,method:String(p?.method||'Autre'),value:null,unverified:true});continue}
  const cents=cvNightFinanceCents(p.amount),isRefund=p.type==='Remboursement';if(cents===null){bad=true;rows.push({id:key,type:String(p?.type||'Paiement'),date:p?.date,method:String(p?.method||'Autre'),value:null,unverified:true});continue}
  const value=isRefund?-cents:cents;net+=value;if(isRefund)refunds+=cents;else gross+=cents;if(!Number.isSafeInteger(net)||!Number.isSafeInteger(gross)||!Number.isSafeInteger(refunds))bad=true;
  rows.push({id:key,type:String(p.type||'Paiement'),date:p.date,method:String(p.method||'Autre'),value,unverified:false})
 }
 rows.sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
 if(bad)issues.push('Mouvement dupliqué, incomplet ou montant invalide : vérifie le journal des règlements.');
 if(!bad&&net<0)issues.push('Remboursements supérieurs aux encaissements.');
 if(!bad&&group.price!==null&&net>group.price)issues.push('Encaissement net supérieur au prix prévu.');
 const price=group.conflict?null:group.price,paid=bad?null:net,limitOk=!group.conflict&&!bad&&net>=0,due=group.allCancelled||!limitOk||price===null||paid===null?null:Math.max(0,price-paid);
 return{id:group.a.id,price,paid,due,rows,issues,quoteOnly:quoteOnly.size,cancelled:group.allCancelled,canReceive:limitOk&&quoteOnly.size===0&&!group.allCancelled&&due>0,canRefund:limitOk&&net>0,gross:bad?null:gross,refunds:bad?null:refunds};
}
function cvNightAppointmentFinanceControls(appt,after){
 if(memberMode||!appt?.id||!after?.parentNode)return;
 const info=cvNightAppointmentFinanceOverview(state,appt.id),section=document.createElement('section'),h=document.createElement('h3'),grid=document.createElement('div'),desc=document.createElement('p');
 const money=c=>c===null?'À vérifier':new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(c/100);
 section.className='cv19-contactcard cvm-finance';section.style.marginTop='12px';h.textContent='Règlements de la prestation';grid.className='cv19-ledger-grid';
 for(const [label,value] of [['Prix prévu',money(info.price)],['Net enregistré',money(info.paid)],['Reste à recevoir',info.cancelled?'Annulé':money(info.due)]]){const cell=document.createElement('div'),small=document.createElement('small'),strong=document.createElement('b');small.textContent=label;strong.textContent=value;cell.append(small,strong);grid.append(cell)}
 desc.className='sub';desc.textContent='Journal interne : aucun paiement bancaire déclenché. Les règlements qui ne sont pas explicitement rattachés au rendez-vous ne sont pas déduits.';
 section.append(h,grid,desc);
 if(info.gross!==null&&info.refunds!==null&&info.refunds>0){const p=document.createElement('p');p.className='sub';p.textContent='Encaissements '+money(info.gross)+' · remboursements '+money(info.refunds);section.append(p)}
 if(info.quoteOnly){const p=document.createElement('p');p.className='notice';p.textContent=info.quoteOnly+' règlement(s) lié(s) seulement au devis, non déduit(s). Vérifie leur rattachement avant un nouvel encaissement.';section.append(p)}
 if(info.issues.length){const p=document.createElement('p');p.className='notice';p.textContent=info.issues.join(' · ');section.append(p)}
 if(info.rows.length){const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Voir les '+info.rows.length+' mouvement(s) du dossier';details.append(summary);for(const row of info.rows){const b=document.createElement(row.unverified?'div':'button'),left=document.createElement('span'),label=document.createElement('b'),sub=document.createElement('small'),amount=document.createElement('b');b.className='cv19-row';label.textContent=row.type;sub.textContent=[row.method,Number.isFinite(Date.parse(row.date))?new Date(row.date).toLocaleDateString('fr-FR',{timeZone:'Europe/Paris'}):'Date à vérifier'].join(' · ');left.append(label,sub);amount.textContent=money(row.value);b.append(left,amount);if(!row.unverified){b.type='button';b.onclick=()=>{const current=cvNightAppointmentFinanceOverview(state,appt.id);if(!current.rows.some(r=>r.id===row.id&&!r.unverified))return alert('Mouvement modifié. Rouvre la fiche.');modal('payEdit',row.id)}}details.append(b)}section.append(details)}
 else{const p=document.createElement('p');p.className='sub';p.textContent='Aucun règlement rattaché à ce véhicule.';section.append(p)}
 if(info.canReceive||info.canRefund){const b=document.createElement('button');b.type='button';b.className='ghost full';b.textContent=info.canReceive?'Enregistrer un règlement':'Enregistrer un remboursement';b.onclick=()=>{const current=cvNightAppointmentFinanceOverview(state,appt.id);if(!current.canReceive&&!current.canRefund)return alert('Solde modifié. Rouvre la fiche.');modal('pay',current.id)};section.append(b)}
 after.after(section)
}

function cvNightFinanceReport(snapshot,period='all',query='',now=Date.now()){
 const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const tokens=norm(query).split(' ').filter(Boolean);
 const matches=fields=>tokens.every(t=>fields.map(norm).some(f=>f.includes(t)||f.replace(/ /g,'').includes(t)));
 const cents=cvNightFinanceCents;
 const clients=new Map((snapshot?.clients||[]).map(c=>[c.id,c])),appts=new Map((snapshot?.appts||[]).map(a=>[a.id,a]));
 const payments=(Array.isArray(snapshot?.payments)?snapshot.payments:[]).filter(p=>p?.id).map(p=>{const a=appts.get(p.apptId),c=clients.get(a?.clientId||p.clientId),amount=cents(p.amount),refund=p.type==='Remboursement',name=c?.name||p.clientName||(p.apptId?'Client non retrouvé':'Paiement libre');return {id:p.id,kind:'payment',date:p.date,month:cvNightFinanceMonth(p.date),name:String(name),label:String(a?.service||p.note||'Paiement'),vehicle:String(a?.vehicle||''),method:String(p.method||'Autre'),type:String(p.type||'Paiement'),amount,refund,apptId:p.apptId||'',unlinked:!a,match:matches([name,a?.vehicle,a?.service,p.note,p.method,p.type])}});
 const expenses=(Array.isArray(snapshot?.expenses)?snapshot.expenses:[]).filter(e=>e?.id).map(e=>{const amount=cents(e.amount);return {id:e.id,kind:'expense',date:e.date,month:cvNightFinanceMonth(e.date),name:'',label:String(e.label||'Dépense'),vehicle:'',method:String(e.method||'Autre'),type:String(e.category||'Autre'),amount,refund:false,match:matches([e.label,e.category,e.method])}});
 const months=[...new Set([cvNightFinanceMonth(now),...payments.map(p=>p.month),...expenses.map(e=>e.month)].filter(Boolean))].sort().reverse();
 const inPeriod=x=>period==='all'||x.month===period,pp=payments.filter(inPeriod),ee=expenses.filter(inPeriod);
 const gross=pp.reduce((s,p)=>s+(!p.refund?(p.amount??0):0),0),refund=pp.reduce((s,p)=>s+(p.refund?(p.amount??0):0),0),spent=ee.reduce((s,e)=>s+(e.amount??0),0);
 const paid=new Map();for(const p of payments){if(!p.apptId||p.amount===null)continue;paid.set(p.apptId,(paid.get(p.apptId)||0)+(p.refund?-p.amount:p.amount))}
 const dues=[],uncertainGroups=[];let overpaid=0,invalidPrice=0,aliasGroups=0;
 for(const g of cvNightFinanceBookingGroups(snapshot?.appts||[])){const a=g.a;if(!a||g.allCancelled)continue;if(g.aliases)aliasGroups++;
  if(g.conflict){if(g.issues.some(x=>x.includes('prix non renseigné')))invalidPrice++;uncertainGroups.push({id:a.id,name:String(clients.get(a.clientId)?.name||a.clientName||'Client non renseigné'),service:String(a.service||'Prestation'),date:a.date,issues:g.issues});continue}
  const price=g.price,settled=g.members.reduce((sum,m)=>sum+(paid.get(m.id)||0),0);if(settled>price)overpaid++;const due=Math.max(0,price-settled);if(due<=0)continue;dues.push({id:a.id,name:String(clients.get(a.clientId)?.name||a.clientName||'Client non renseigné'),service:String(a.service||'Prestation'),date:a.date,status:g.status,price,settled,due,finished:['Terminé','Livré'].includes(g.status),aliases:g.aliases})
 }
 dues.sort((a,b)=>Number(b.finished)-Number(a.finished)||b.due-a.due);
 const finished=dues.filter(a=>a.finished).reduce((s,a)=>s+a.due,0),notFinished=dues.filter(a=>!a.finished).reduce((s,a)=>s+a.due,0);
 const methodMap=new Map();for(const p of pp)if(p.amount!==null)methodMap.set(p.method,(methodMap.get(p.method)||0)+(p.refund?-p.amount:p.amount));
 return {months,gross,refund,net:gross-refund,spent,balance:gross-refund-spent,finished,notFinished,totalDue:finished+notFinished,dues,overpaid,invalidPrice,aliasGroups,uncertainGroups,invalidAmounts:[...pp,...ee].filter(x=>x.amount===null).length,invalidDates:[...payments,...expenses].filter(x=>!x.month).length,unlinked:pp.filter(p=>p.unlinked).length,methods:[...methodMap].sort((a,b)=>b[1]-a[1]),payments:pp.filter(p=>p.match).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)),expenses:ee.filter(e=>e.match).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0))};
}
function cvNightFinanceCSV(report){
 const cell=v=>{let s=String(v??'');if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
 const date=v=>{const d=new Date(v);return v&&Number.isFinite(d.getTime())?d.toLocaleDateString('fr-FR',{timeZone:'Europe/Paris'}):''};
 const amt=(v,sign=1)=>v===null?'':(sign*v/100).toFixed(2).replace('.',',');
 const lines=[['Type','Date','Client','Libellé','Véhicule','Mode','Catégorie ou statut','Montant EUR'].map(cell).join(';')];
 for(const p of report.payments||[])lines.push([cell('Encaissement'),cell(date(p.date)),cell(p.name),cell(p.label),cell(p.vehicle),cell(p.method),cell(p.type),amt(p.amount,p.refund?-1:1)].join(';'));
 for(const e of report.expenses||[])lines.push([cell('Dépense'),cell(date(e.date)),cell(''),cell(e.label),cell(''),cell(e.method),cell(e.type),amt(e.amount,-1)].join(';'));
 return '\uFEFF'+lines.join('\r\n')+'\r\n';
}
function installCvNightFinance(){
 const style=document.createElement('style');style.textContent=`
 #cvNightFinanceControls{margin:8px 0 12px;color:var(--cv-ink,#191323)}
 #cvNightFinanceControls .cvnf-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
 #cvNightFinanceControls input,#cvNightFinanceControls select{width:100%;min-width:0;padding:10px 11px;background:#faf8fc;color:var(--cv-ink,#191323);border:1px solid #8e7c9e;border-radius:11px;font:inherit}
 #cvNightFinanceControls input::placeholder{color:var(--cv-muted,#62596f);opacity:1}
 #cvNightFinanceControls .cvnf-note,#cvNightFinanceDue .cvnf-note{font-size:12px;line-height:1.45;color:var(--cv-muted,#62596f);margin:7px 0}
 #cvNightFinanceDue{padding:10px 12px;margin:12px 0;background:var(--cv-card,#fff);color:var(--cv-ink,#191323);border:1px solid var(--cv-line,#e2dce9);border-radius:13px}
 #cvNightFinanceDue summary{font-weight:750;cursor:pointer;padding:7px 0}
 #cvNightFinanceDue .cvnf-due-row{width:100%;display:flex;justify-content:space-between;align-items:center;text-align:left;gap:8px;background:#fff;color:var(--cv-ink,#191323);border:0;border-bottom:1px solid var(--cv-line,#e2dce9);padding:9px 5px;min-height:44px}
 #cvNightFinanceDue .cvnf-due-row span{min-width:0;overflow-wrap:anywhere}
 #cvNightFinanceDue small{font-size:12px;display:block;margin-top:3px;color:var(--cv-muted,#62596f)}
 #moreBody .cvnf-row{background:var(--cv-card,#fff);color:var(--cv-ink,#191323);border:1px solid var(--cv-line,#e2dce9);border-radius:13px;padding:12px;margin-bottom:7px}
 #moreBody .cvnf-row .cvnf-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
 #moreBody .cvnf-head>span:first-child{min-width:0;overflow-wrap:anywhere}
 #moreBody .cvnf-row small{display:block;color:var(--cv-muted,#62596f);margin-top:4px;font-size:12px;line-height:1.35}
 #moreBody .cvnf-actions{display:flex;align-items:center;gap:8px;margin-top:7px}
 #moreBody .cvnf-actions button{min-height:42px}
 #moreBody .cvnf-actions details summary{cursor:pointer;padding:7px 0;font-size:12px;color:var(--cv-muted,#62596f)}
 #cvNightFinanceControls button{width:100%;margin-top:7px;min-height:44px}
 #cvNightFinanceControls button:focus-visible,#cvNightFinanceControls input:focus-visible,#cvNightFinanceControls select:focus-visible,#cvNightFinanceDue button:focus-visible{outline:2px solid #622cb2;outline-offset:2px}
 `;document.head.appendChild(style);
 let period='',query='',dueOpen=false;
 const make=(tag,cls,t)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(t!==undefined)e.textContent=t;return e};
 const money=c=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(c/100);
 const fmt=v=>{const d=new Date(v);return v&&Number.isFinite(d.getTime())?d.toLocaleDateString('fr-FR',{timeZone:'Europe/Paris'}):'Date à vérifier'};
 function draw(){
  if(memberMode||!state||activeMore!=='finances')return;const main=document.getElementById('moreBody');if(!main||!document.querySelector('#more.page.on'))return;
  const grid=main.querySelector('.grid'),lists=[...main.querySelectorAll(':scope > .list')];if(!grid||lists.length<2)return;
  if(!period)period=cvNightFinanceMonth(Date.now());
  let control=document.getElementById('cvNightFinanceControls');if(control)control.remove();control=make('section');control.id='cvNightFinanceControls';control.setAttribute('aria-label','Période et recherche des finances');grid.before(control);
  const fields=make('div','cvnf-controls'),select=make('select'),input=make('input');select.setAttribute('aria-label','Période financière');input.type='search';input.placeholder='Client, libellé, moyen…';input.setAttribute('aria-label','Rechercher un mouvement');input.value=query;fields.append(select,input);control.appendChild(fields);const note=make('p','cvnf-note','Montants enregistrés dans Custom Valley, pas un relevé bancaire ni un résultat comptable. La recherche filtre les listes, pas les indicateurs de période.');control.appendChild(note);const exportBtn=make('button','ghost','Exporter les mouvements affichés (CSV)');exportBtn.type='button';control.appendChild(exportBtn);
  let due=document.getElementById('cvNightFinanceDue');if(due)due.remove();due=make('section');due.id='cvNightFinanceDue';due.setAttribute('aria-label','Restes à encaisser');grid.after(due);
  function paint(){
   const report=cvNightFinanceReport(state,period,query);if(!select.children.length){const monthOptions=[...report.months];if(period!=='all'&&!monthOptions.includes(period))monthOptions.push(period);for(const [v,label] of [['all','Toutes les dates'],...monthOptions.sort().reverse().map(v=>{const d=new Date(v+'-15T12:00:00Z');return[v,d.toLocaleDateString('fr-FR',{timeZone:'Europe/Paris',month:'long',year:'numeric'})]})]){const opt=make('option','',label);opt.value=v;select.appendChild(opt)}select.value=period}
   grid.replaceChildren();
   for(const [label,value,cls,sub] of [['Encaissements nets',report.net,report.net>=0?'green':'red','Remboursements : '+money(report.refund)],['Dépenses enregistrées',report.spent,'','Période choisie'],['Solde des mouvements',report.balance,report.balance>=0?'green':'red','Entrées nettes moins dépenses'],['Reste sur rendez-vous',report.totalDue,'orange','Toutes dates, hors annulés']]){const card=make('div','card');card.append(make('div','label',label),make('div','value '+cls,money(value)),make('div','sub',sub));grid.appendChild(card)}
   due.replaceChildren();const dd=make('details');dd.open=dueOpen;dd.addEventListener('toggle',()=>{dueOpen=dd.open});dd.appendChild(make('summary','',report.dues.length+' RDV avec solde à recevoir'));
   dd.appendChild(make('p','cvnf-note','Prestations terminées : '+money(report.finished)+' · Prestations non terminées : '+money(report.notFinished)+'. Ces montants ne sont pas encaissés.'));
   if(report.overpaid||report.invalidPrice)dd.appendChild(make('p','cvnf-note','À vérifier : '+report.overpaid+' trop-perçu(s), '+report.invalidPrice+' montant(s) de RDV non renseigné(s).'));
   if(report.aliasGroups)dd.appendChild(make('p','cvnf-note',report.aliasGroups+' groupe(s) de rendez-vous avec alias : les groupes cohérents ne sont comptés qu’une fois.'));
   if(report.uncertainGroups.length){dd.appendChild(make('p','cvnf-note','Attention : '+report.uncertainGroups.length+' dossier(s) incohérent(s) exclu(s) du reste à encaisser, sans suppression. Ouvre-les pour vérifier.'));for(const r of report.uncertainGroups){const b=make('button','cvnf-due-row');b.type='button';const left=make('span');left.append(make('b','',r.name+' · '+r.service),make('small','',r.issues.join(' · ')));b.append(left,make('span','status warn','À vérifier'));b.onclick=()=>modal('apptEdit',r.id);dd.appendChild(b)}}
   for(const r of report.dues){const b=make('button','cvnf-due-row');b.type='button';const left=make('span');left.append(make('b','',r.name),make('small','',[r.service,fmt(r.date),r.status].join(' · ')));b.append(left,make('b','',money(r.due)));b.addEventListener('click',()=>{if(!memberMode&&(state.appts||[]).some(a=>a.id===r.id))modal('apptEdit',r.id)});dd.appendChild(b)}
   due.appendChild(dd);const methods=make('details');methods.appendChild(make('summary','','Encaissements nets par moyen de paiement'));if(!report.methods.length)methods.appendChild(make('p','cvnf-note','Aucun encaissement pour cette période.'));for(const [method,value] of report.methods){const p=make('p','cvnf-note',method+' : '+money(value));methods.appendChild(p)}due.appendChild(methods);
   note.textContent='Montants saisis dans Custom Valley, pas un relevé bancaire ni un résultat comptable. Recherche dans les listes uniquement.'+(report.invalidAmounts||report.invalidDates?' À vérifier : '+report.invalidAmounts+' montant(s) invalide(s), '+report.invalidDates+' date(s) manquante(s).':'')+(report.unlinked?' '+report.unlinked+' paiement(s) sans RDV lié.':'');
   for(const [list,rows,kind] of [[lists[0],report.payments,'payment'],[lists[1],report.expenses,'expense']]){list.replaceChildren();if(!rows.length){list.appendChild(make('div','empty',kind==='payment'?'Aucun encaissement dans cette vue':'Aucune dépense dans cette vue'));continue}
    for(const r of rows){const card=make('article','cvnf-row'),head=make('div','cvnf-head'),left=make('span');left.append(make('b','',kind==='payment'?r.name:r.label),make('small','',[kind==='payment'?r.label:r.type,r.vehicle,r.method,fmt(r.date)].filter(Boolean).join(' · ')));head.append(left,make('b',r.amount===null?'red':kind==='expense'||r.refund?'orange':'green',r.amount===null?'Montant à vérifier':money((kind==='expense'||r.refund?-1:1)*r.amount)));card.appendChild(head);const actions=make('div','cvnf-actions'),edit=make('button','ghost','Modifier');edit.type='button';edit.addEventListener('click',()=>{if(!memberMode)modal(kind==='payment'?'payEdit':'expenseEdit',r.id)});const other=make('details');other.appendChild(make('summary','','Autres actions'));const del=make('button','danger','Supprimer…');del.type='button';del.addEventListener('click',()=>{if(!memberMode)(kind==='payment'?deletePayment:deleteExpense)(r.id)});other.appendChild(del);actions.append(edit,other);card.appendChild(actions);list.appendChild(card)}
   }
   exportBtn.disabled=!report.payments.length&&!report.expenses.length;
   exportBtn.onclick=()=>{if(memberMode)return;const csv=cvNightFinanceCSV(cvNightFinanceReport(state,period,query)),url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='custom-valley-mouvements-'+(period==='all'?'toutes-dates':period)+'.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  }
  select.addEventListener('change',()=>{period=select.value;paint()});input.addEventListener('input',()=>{query=input.value;paint()});paint();
 }
 const old=renderMore;renderMore=function(){old();try{draw()}catch(error){console.warn('Suivi financier indisponible',error)}};
}
