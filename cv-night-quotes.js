/* Custom Valley — suivi des devis existants, sans modification de statut ni envoi. */
/* Positive amount and bounded dates; no changes to historical quote records. */
function cvNightQuoteInput(values,defaults={}){
 const read=(key,fallback,min=0,max=Number.MAX_SAFE_INTEGER/100)=>{const raw=values[key];const v=raw===undefined||raw===null||String(raw).trim()===''?Number(fallback):Number(raw);return Number.isFinite(v)&&v>=min&&v<=max?v:null};
 const fields={parts:read('parts',0),material:read('material',0),hours:read('hours',0,0,8760),rate:read('rate',defaults.rate||50,.01),complexity:read('complexity',1,.01,100),days:read('days',defaults.days||30,1,3650),deposit:read('deposit',0),total:read('total',defaults.total,.01)};
 if(!String(values.service||'').trim())return{ok:false,message:'Choisis une prestation avant de créer le devis.'};
 if(Object.values(fields).some(v=>v===null)||!Number.isInteger(fields.days))return{ok:false,message:'Vérifie les montants, la durée et les jours de validité. Le prix doit être strictement positif.'};
 if(fields.deposit>fields.total+.001)return{ok:false,message:'L’acompte demandé ne peut pas dépasser le prix final du devis.'};
 return{ok:true,...fields};
}
function cvNightQuoteNumberDuplicates(quotes){
 const groups=new Map();
 for(const q of quotes||[]){const key=String(q?.number||'').trim().toUpperCase();if(!key||!q?.id)continue;if(!groups.has(key))groups.set(key,new Set());groups.get(key).add(String(q.id));}
 return new Set([...groups].filter(([,ids])=>ids.size>1).map(([key])=>key));
}
function cvNightQuoteRows(snapshot, filter='all', query='', now=Date.now()){
 const dayIndex=v=>{if(v===undefined||v===null||v==='')return NaN;const d=new Date(v);if(!Number.isFinite(d.getTime()))return NaN;const p=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d),parts=['year','month','day'].map(k=>Number(p.find(x=>x.type===k)?.value));return Date.UTC(parts[0],parts[1]-1,parts[2])/86400000};
 const td=dayIndex(now),clients=new Map((snapshot?.clients||[]).map(c=>[c.id,c]));
 const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const tokens=norm(query).split(' ').filter(Boolean);
 const duplicates=cvNightQuoteNumberDuplicates(snapshot?.quotes);
 const quotes=(Array.isArray(snapshot?.quotes)?snapshot.quotes:[]).filter(q=>q?.id).map(q=>{
  const c=clients.get(q.clientId)||{},status=String(q.status||'Brouillon'),valid=dayIndex(q.validUntil),created=dayIndex(q.date),daysUntil=Number.isFinite(valid)?valid-td:null,age=Number.isFinite(created)?td-created:null;
  const waiting=['Envoyé','Relance'].includes(status),closed=['Accepté','Refusé','Expiré'].includes(status),expired=status==='Expiré'||(!closed&&daysUntil!==null&&daysUntil<0),follow=waiting&&!expired&&age!==null&&age>=3;
  const soon=waiting&&!expired&&daysUntil!==null&&daysUntil>=0&&daysUntil<=7;
  const num=Number(q.total),total=Number.isFinite(num)&&num>=0?num:0,dep=Number(q.depositAmount);
  const fields=[q.number,q.clientName,c.name,q.clientEmail,c.email,q.clientPhone,c.phone,q.vehicle,q.vehiclePlate,c.plate,q.service,status].map(v=>norm(v));
  const matches=tokens.every(t=>fields.some(f=>f.includes(t)||f.replace(/ /g,'').includes(t)));
  return {id:q.id,number:String(q.number||'Devis'),name:String(q.clientName||c.name||'Sans client'),vehicle:String(q.vehicle||''),service:String(q.service||'Prestation'),status,date:q.date,validUntil:q.validUntil,daysUntil,age,total,deposit:Number.isFinite(dep)&&dep>0?dep:0,follow,soon,expired,matches,duplicateNumber:duplicates.has(String(q.number||'').trim().toUpperCase())};
 });
 const pred={
  all:()=>true,draft:r=>r.status==='Brouillon',sent:r=>['Envoyé','Relance'].includes(r.status),accepted:r=>r.status==='Accepté',closed:r=>['Refusé','Expiré'].includes(r.status),follow:r=>r.follow,soon:r=>r.soon,expired:r=>r.expired,
 };
 const rows=quotes.filter(r=>r.matches&&(pred[filter]||pred.all)(r)).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
 const counts=Object.fromEntries(Object.entries(pred).map(([k,p])=>[k,quotes.filter(p).length]));
 return {rows,counts,duplicateNumbers:duplicates.size,total:Math.round(rows.reduce((s,r)=>s+r.total,0)*100)/100};
}
function installCvNightQuotes(){
 const css=document.createElement('style');css.textContent=`
 #cvNightQuoteFilters{margin:8px 0 12px;color:var(--cv-ink,#191323)}
 #cvNightQuoteFilters .cvq-controls{display:grid;grid-template-columns:1fr;gap:8px}
 #cvNightQuoteFilters input,#cvNightQuoteFilters select{width:100%;min-width:0;padding:11px 12px;background:#faf8fc;color:var(--cv-ink,#191323);border:1px solid #8e7c9e;border-radius:11px;font:inherit}
 #cvNightQuoteFilters input::placeholder{color:var(--cv-muted,#62596f);opacity:1}
 #cvNightQuoteFilters .cvq-count{margin:8px 0;font-size:12px;color:var(--cv-muted,#62596f);line-height:1.5}
 #cvNightQuoteFilters .cvq-count b{color:var(--cv-ink,#191323)}
 #moreBody .cvq-row{width:100%;display:flex;justify-content:space-between;align-items:flex-start;gap:9px;text-align:left;background:var(--cv-card,#fff);color:var(--cv-ink,#191323);border:1px solid var(--cv-line,#e2dce9);border-radius:13px;margin:0 0 7px;padding:12px;min-height:64px}
 #moreBody .cvq-row>span:first-child{min-width:0;flex:1;overflow-wrap:anywhere}
 #moreBody .cvq-row small{color:var(--cv-muted,#62596f);font-size:12px;display:block;margin-top:4px;line-height:1.4}
 #moreBody .cvq-end{display:grid;justify-items:end;gap:5px;text-align:right;flex:none;max-width:40%}
 #moreBody .cvq-tag{padding:3px 6px;border-radius:8px;background:#fff0d6;color:#78440d;font-size:10px;font-weight:700;white-space:normal;text-align:right}
 #moreBody .cvq-end .status{white-space:normal}
 #cvNightQuoteFilters input:focus-visible,#cvNightQuoteFilters select:focus-visible,#moreBody .cvq-row:focus-visible{outline:2px solid #622cb2;outline-offset:2px}
 @media(min-width:680px){#cvNightQuoteFilters .cvq-controls{grid-template-columns:minmax(0,1.5fr) minmax(0,1fr)}}
 `;document.head.appendChild(css);
 let filter='all',query='';
 const make=(tag,cls,t)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(t!==undefined)e.textContent=t;return e};
 const money=v=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(v);
 const fmt=v=>{if(!v)return'Non renseignée';const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleDateString('fr-FR',{timeZone:'Europe/Paris'}):'Non renseignée'};
 function draw(){
  if(memberMode||!state||activeMore!=='quotes')return;
  const main=document.getElementById('moreBody');if(!main||!document.querySelector('#more.page.on'))return;
  const list=main.querySelector('.list');if(!list)return;
  let section=document.getElementById('cvNightQuoteFilters');if(section)section.remove();section=make('section');section.id='cvNightQuoteFilters';section.setAttribute('aria-label','Rechercher et filtrer les devis');
  const controls=make('div','cvq-controls');const input=make('input');input.type='search';input.placeholder='N°, client, véhicule, prestation…';input.setAttribute('aria-label','Rechercher un devis');input.autocomplete='off';input.value=query;
  const select=make('select');select.setAttribute('aria-label','Filtrer les devis');const labels=[['all','Tous les devis'],['draft','Brouillons'],['sent','Envoyés'],['accepted','Acceptés'],['closed','Refusés / expirés'],['follow','Relance à envisager'],['soon','Validité dans 7 jours'],['expired','Validité dépassée']];
  controls.append(input,select);const count=make('p','cvq-count');count.setAttribute('aria-live','polite');section.append(controls,count);list.before(section);
  function paint(){
   const data=cvNightQuoteRows(state,filter,query);if(!select.children.length){for(const [k,label] of labels){const opt=make('option','',label+' ('+data.counts[k]+')');opt.value=k;select.appendChild(opt)}select.value=filter}
   count.replaceChildren(make('b','',String(data.rows.length)+' devis affiché(s)'),document.createTextNode(' · '+money(data.total)+' de montants de devis, pas de CA encaissé.'));
   if(data.duplicateNumbers)count.append(document.createElement('br'),make('b','','⚠ '+data.duplicateNumbers+' numéro(s) de devis en double : vérifie les dossiers sans les renuméroter.'));list.replaceChildren();if(!data.rows.length){list.appendChild(make('div','empty','Aucun devis dans cette vue'));return}
   for(const r of data.rows){const b=make('button','cvq-row');b.type='button';const left=make('span');left.append(make('b','',r.number+' · '+r.service),make('small','',[r.name,r.vehicle,fmt(r.date)].filter(Boolean).join(' · ')),make('small','','Valide jusqu’au : '+fmt(r.validUntil)));if(r.deposit>0)left.appendChild(make('small','','Acompte demandé : '+money(r.deposit)+' (pas un paiement confirmé)'));const right=make('span','cvq-end');right.append(make('b','',money(r.total)),make('span','status '+statusClass(r.status),r.status));if(r.duplicateNumber)right.appendChild(make('span','cvq-tag','N° en double'));if(r.expired&&r.status!=='Expiré')right.appendChild(make('span','cvq-tag','Validité dépassée'));else if(r.soon)right.appendChild(make('span','cvq-tag',r.daysUntil===0?'Échéance aujourd’hui':'Échéance : '+r.daysUntil+' j'));else if(r.follow)right.appendChild(make('span','cvq-tag','Relance à envisager'));b.append(left,right);b.addEventListener('click',()=>{if(!memberMode&&(state.quotes||[]).some(q=>q.id===r.id))modal('quoteView',r.id)});list.appendChild(b)}
  }
  input.addEventListener('input',()=>{query=input.value;paint()});select.addEventListener('change',()=>{filter=select.value;paint()});paint();
 }
 const old=renderMore;renderMore=function(){old();try{draw()}catch(e){console.warn('Suivi devis indisponible',e)}};
}
