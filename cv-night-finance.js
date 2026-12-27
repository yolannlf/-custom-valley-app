/* Custom Valley — finances internes, période cohérente, aucun paiement ni export automatique. */
function cvNightFinanceMonth(value){
 if(value==null||value==='')return '';const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';
 const p=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit'}).formatToParts(d);
 return p.find(x=>x.type==='year')?.value+'-'+p.find(x=>x.type==='month')?.value;
}
function cvNightFinanceReport(snapshot,period='all',query='',now=Date.now()){
 const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const tokens=norm(query).split(' ').filter(Boolean);
 const matches=fields=>tokens.every(t=>fields.map(norm).some(f=>f.includes(t)||f.replace(/ /g,'').includes(t)));
 const cents=v=>{if(v===null||v===undefined||String(v).trim()==='')return null;const n=Number(v);return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):null};
 const clients=new Map((snapshot?.clients||[]).map(c=>[c.id,c])),appts=new Map((snapshot?.appts||[]).map(a=>[a.id,a]));
 const payments=(Array.isArray(snapshot?.payments)?snapshot.payments:[]).filter(p=>p?.id).map(p=>{const a=appts.get(p.apptId),c=clients.get(a?.clientId||p.clientId),amount=cents(p.amount),refund=p.type==='Remboursement',name=c?.name||p.clientName||(p.apptId?'Client non retrouvé':'Paiement libre');return {id:p.id,kind:'payment',date:p.date,month:cvNightFinanceMonth(p.date),name:String(name),label:String(a?.service||p.note||'Paiement'),vehicle:String(a?.vehicle||''),method:String(p.method||'Autre'),type:String(p.type||'Paiement'),amount,refund,apptId:p.apptId||'',unlinked:!a,match:matches([name,a?.vehicle,a?.service,p.note,p.method,p.type])}});
 const expenses=(Array.isArray(snapshot?.expenses)?snapshot.expenses:[]).filter(e=>e?.id).map(e=>{const amount=cents(e.amount);return {id:e.id,kind:'expense',date:e.date,month:cvNightFinanceMonth(e.date),name:'',label:String(e.label||'Dépense'),vehicle:'',method:String(e.method||'Autre'),type:String(e.category||'Autre'),amount,refund:false,match:matches([e.label,e.category,e.method])}});
 const months=[...new Set([cvNightFinanceMonth(now),...payments.map(p=>p.month),...expenses.map(e=>e.month)].filter(Boolean))].sort().reverse();
 const inPeriod=x=>period==='all'||x.month===period,pp=payments.filter(inPeriod),ee=expenses.filter(inPeriod);
 const gross=pp.reduce((s,p)=>s+(!p.refund?(p.amount??0):0),0),refund=pp.reduce((s,p)=>s+(p.refund?(p.amount??0):0),0),spent=ee.reduce((s,e)=>s+(e.amount??0),0);
 const paid=new Map();for(const p of payments){if(!p.apptId||p.amount===null)continue;paid.set(p.apptId,(paid.get(p.apptId)||0)+(p.refund?-p.amount:p.amount))}
 const dues=[];let overpaid=0,invalidPrice=0;
 for(const a of appts.values()){if(a.status==='Annulé')continue;const price=cents(a.price);if(price===null){invalidPrice++;continue}const settled=paid.get(a.id)||0;if(settled>price)overpaid++;const due=Math.max(0,price-settled);if(due<=0)continue;dues.push({id:a.id,name:String(clients.get(a.clientId)?.name||a.clientName||'Client non renseigné'),service:String(a.service||'Prestation'),date:a.date,status:String(a.status||'Confirmé'),price,settled,due,finished:['Terminé','Livré'].includes(a.status)})}
 dues.sort((a,b)=>Number(b.finished)-Number(a.finished)||b.due-a.due);
 const finished=dues.filter(a=>a.finished).reduce((s,a)=>s+a.due,0),notFinished=dues.filter(a=>!a.finished).reduce((s,a)=>s+a.due,0);
 const methodMap=new Map();for(const p of pp)if(p.amount!==null)methodMap.set(p.method,(methodMap.get(p.method)||0)+(p.refund?-p.amount:p.amount));
 return {months,gross,refund,net:gross-refund,spent,balance:gross-refund-spent,finished,notFinished,totalDue:finished+notFinished,dues,overpaid,invalidPrice,invalidAmounts:[...pp,...ee].filter(x=>x.amount===null).length,invalidDates:[...payments,...expenses].filter(x=>!x.month).length,unlinked:pp.filter(p=>p.unlinked).length,methods:[...methodMap].sort((a,b)=>b[1]-a[1]),payments:pp.filter(p=>p.match).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)),expenses:ee.filter(e=>e.match).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0))};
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
