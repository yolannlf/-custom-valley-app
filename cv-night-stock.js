
/* Stock transitions use integer slices (1e-8), not binary floating additions.
   Event application is a single quantity + journal operation, also used by the owner. */
const CV_STOCK_SCALE=100000000;
function cvNightStockUnits(value,input=false){
 if(value===null||value===undefined||typeof value==='boolean'||typeof value==='object')return null;
 const raw=String(value).trim();if(!raw)return null;
 if(typeof value==='string'&&!(input?/^(?:\d+(?:[.,]\d{0,8})?|[.,]\d{1,8})$/:/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/).test(raw))return null;
 const n=Number(raw.replace(',','.')),scaled=Math.round(n*CV_STOCK_SCALE);
 return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(scaled)?scaled:null;
}
function cvNightStockInputValue(value){const n=cvNightStockUnits(value);return n===null?'':(n/CV_STOCK_SCALE).toFixed(8).replace(/\.?0+$/,'')}
function cvNightStockFormat(value){const n=cvNightStockUnits(value);return n===null?'À vérifier':new Intl.NumberFormat('fr-FR',{maximumFractionDigits:8}).format(n/CV_STOCK_SCALE)}
/* Convert a recorded unit cost and fixed stock slices to exact, half-up cents. */
function cvNightStockCostCents(value,units){
 if(!Number.isSafeInteger(units)||units<=0||typeof value!=='number'&&typeof value!=='string')return null;
 const raw=String(value).trim().replace(',','.').replace(/^\./,'0.'),match=raw.match(/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i),numeric=Number(raw);
 if(!match||!Number.isFinite(numeric)||numeric<=0)return null;
 try{const decimal=match[2]||'',exponent=Number(match[3]||0),power=decimal.length-exponent;if(!Number.isSafeInteger(power)||Math.abs(power)>40||(match[1]+decimal).length>50)return null;
  let numerator=BigInt(units)*BigInt(match[1]+decimal)*100n,denominator=100000000n;if(power>=0)denominator*=10n**BigInt(power);else numerator*=10n**BigInt(-power);
  const cents=(numerator+denominator/2n)/denominator;return cents<=BigInt(Number.MAX_SAFE_INTEGER)?Number(cents):null
 }catch{return null}
}

function cvNightStockArchived(item){return typeof item?.archivedAt==='string'&&!!item.archivedAt}
function cvNightStockActive(item){return !cvNightStockArchived(item)||cvNightStockArchiveIssue(item)}
function cvNightStockArchiveIssue(item){return cvNightStockArchived(item)&&cvNightStockUnits(item.qty)!==0}
function cvNightStockArchivePlan(snapshot,id,action){
 const item=(snapshot?.stock||[]).find(x=>x.id===id);if(!item||!['archive','restore'].includes(action))return{ok:false,reason:'Article ou action introuvable.'};
 const archived=cvNightStockArchived(item),units=cvNightStockUnits(item.qty);
 if(action==='archive'){if(archived)return{ok:false,reason:'Cet article est déjà archivé.'};if(units!==0)return{ok:false,reason:'Le stock doit être exactement à zéro avant l’archivage. Enregistre d’abord une sortie ou une correction justifiée.'}}
 else if(!archived)return{ok:false,reason:'Cet article n’est pas archivé.'};
 return{ok:true,item,action,current:units===null?null:units/CV_STOCK_SCALE,archived,unit:String(item.unit||'')}
}
function cvNightStockArchiveApply(snapshot,id,action,when,expectedQty,expectedArchived){
 const plan=cvNightStockArchivePlan(snapshot,id,action);if(!plan.ok)return plan;
 if(expectedArchived!==undefined&&expectedArchived!==plan.archived||expectedQty!==undefined&&cvNightStockUnits(expectedQty)!==cvNightStockUnits(plan.current))return{ok:false,reason:'L’article a changé depuis son ouverture.'};
 plan.item.archivedAt=action==='archive'?when:'';plan.item._updatedAt=when;
 return{...plan,qty:plan.current??0}
}

function cvNightStockMovePlan(item,type,raw){
 if(!item||!['Entrée','Sortie'].includes(type))return {ok:false,reason:'Article ou mouvement introuvable.'};
 if(cvNightStockArchived(item))return{ok:false,reason:'Article archivé : restaure-le avant tout mouvement.'};
 const current=cvNightStockUnits(item.qty),quantity=cvNightStockUnits(raw,true);
 if(current===null)return{ok:false,reason:'Quantité actuelle invalide : corrige d’abord l’inventaire.'};
 if(quantity===null||quantity<=0)return{ok:false,reason:'Saisis une quantité strictement positive (8 décimales au maximum).'};
 const next=current+(type==='Entrée'?quantity:-quantity);
 if(next<0)return{ok:false,reason:'Stock insuffisant pour cette sortie.'};
 if(!Number.isSafeInteger(next))return{ok:false,reason:'Quantité résultante trop élevée.'};
 return{ok:true,current:current/CV_STOCK_SCALE,qty:quantity/CV_STOCK_SCALE,next:next/CV_STOCK_SCALE,type,unit:String(item.unit||'')};
}
function cvNightStockHistoryState(snapshot,m){
 if(!m)return'unknown';
 if(m.cvReversalOf)return'reversal';
 if(m.cvReversedBy||(snapshot?.stockMovements||[]).some(x=>x.cvReversalOf===m.id))return'reversed';
 return'active'
}
function cvNightStockReversalRevision(m){
 return JSON.stringify([m?.id,m?.stockId,m?.type,m?.qty,m?.unit,m?.reason,m?.date,m?.cvReversalOf||'',m?.cvReversedBy||'',...(m?.apptId?[m.apptId,m.cvMaterialUnitCost??null,m.cvMaterialCostCents??null]:[])]);
}
function cvNightStockReversalPlan(snapshot,id){
 const m=(snapshot?.stockMovements||[]).find(x=>x.id===id);
 if(!m)return{ok:false,reason:'Mouvement introuvable.'};
 if(m.cvOwnerMaterialMovement)return{ok:false,reason:'Consommation liée à un dossier : compensation depuis l’espace Patron.'};
 if(cvNightStockHistoryState(snapshot,m)!=='active')return{ok:false,reason:'Ce mouvement a déjà été compensé ou est lui-même un contre-mouvement.'};
 if(!['Entrée','Sortie'].includes(m.type))return{ok:false,reason:'Type historique non reconnu : vérifie le stock.'};
 const item=(snapshot?.stock||[]).find(x=>x.id===m.stockId);
 if(!item)return{ok:false,reason:'Article supprimé ou introuvable : aucune correction effectuée.'};
 if(!m.unit||String(item.unit||'')!==String(m.unit))return{ok:false,reason:'L’unité du mouvement et celle de l’article diffèrent.'};
 const plan=cvNightStockMovePlan(item,m.type==='Entrée'?'Sortie':'Entrée',m.qty);
 return plan.ok?{...plan,item,m,revision:cvNightStockReversalRevision(m)}:plan;
}
function cvNightStockRecordMove(snapshot,id,type,qty,moveId,when,actor=null,expectedQty,expectedUnit,context=null){
 const item=(snapshot?.stock||[]).find(x=>x.id===id),plan=cvNightStockMovePlan(item,type,qty);
 if(!plan.ok)return plan;
 if(expectedQty!==undefined&&cvNightStockUnits(expectedQty)!==cvNightStockUnits(item.qty)||expectedUnit!==undefined&&String(expectedUnit)!==plan.unit)return{ok:false,reason:'Le stock a changé depuis la saisie. Actualise puis vérifie la quantité.'};
 if(typeof moveId!=='string'||!moveId||moveId.length>240||(snapshot.stockMovements||[]).some(x=>x.id===moveId))return{ok:false,reason:'Ce mouvement est déjà enregistré.'};
 let material={};if(context?.apptId){if(type!=='Sortie'||actor)return{ok:false,reason:'Rattachement d’une consommation depuis l’espace Patron uniquement.'};const linked=cvNightMaterialJob(snapshot,context.apptId);if(!linked.ok)return linked;material={apptId:linked.id,...cvNightMaterialSnapshot(item,plan.qty)}}
 item.qty=plan.next;item._updatedAt=when;
 snapshot.stockMovements??=[];
 snapshot.stockMovements.unshift({id:moveId,stockId:item.id,name:item.name,type,qty:plan.qty,unit:item.unit,reason:actor?(type==='Sortie'?'Utilisé par ':'Ajouté par ')+String(actor.name||'Membre'):(type==='Sortie'?'Utilisation atelier':'Réapprovisionnement'),date:when,_updatedAt:when,...material,...(actor?.id?{employeeId:actor.id}:{})});
 return{...plan,item}
}
function cvNightStockRecordReversal(snapshot,id,moveId,when,actor=null,expectedQty,expectedRevision){
 const plan=cvNightStockReversalPlan(snapshot,id);if(!plan.ok)return plan;
 if(actor&&plan.m.apptId)return{ok:false,reason:'Consommation liée à un dossier : compensation depuis l’espace Patron.'};
 if(expectedQty!==undefined&&cvNightStockUnits(expectedQty)!==cvNightStockUnits(plan.current)||expectedRevision!==undefined&&expectedRevision!==plan.revision)return{ok:false,reason:'Le mouvement ou le stock a changé depuis son ouverture.'};
 if(typeof moveId!=='string'||!moveId||moveId.length>240||snapshot.stockMovements.some(x=>x.id===moveId))return{ok:false,reason:'Contre-mouvement déjà enregistré.'};
 plan.item.qty=plan.next;plan.item._updatedAt=when;
 plan.m.cvReversedBy=moveId;plan.m._updatedAt=when;
 snapshot.stockMovements.unshift({id:moveId,stockId:plan.item.id,name:plan.item.name,type:plan.type,qty:plan.qty,unit:plan.unit,reason:'Contre-mouvement du mouvement initial',date:when,_updatedAt:when,cvReversalOf:plan.m.id,...(plan.m.apptId?{apptId:plan.m.apptId,cvMaterialUnitCost:plan.m.cvMaterialUnitCost??null,cvMaterialCostCents:plan.m.cvMaterialCostCents??null}:{}),...(actor?.id?{employeeId:actor.id}:{})});
 return plan
}
function cvNightStockReversalId(id){
 try{const value='cv-stock-reversal-'+encodeURIComponent(String(id));return value.length<=240?value:''}catch{return''}
}
function cvNightStockEventApply(snapshot,ev,actor,when){
 if(!ev||!actor?.id)return{ok:false,reason:'Auteur ou événement invalide.'};
 if(ev.type==='stock_use')return cvNightStockRecordMove(snapshot,ev.targetId,'Sortie',ev.value,'cv-stock-event-'+ev.id,when,actor);
 if(ev.type==='stock_move'){
  const v=ev.value;if(!v||typeof v!=='object'||cvNightStockUnits(v.expectedQty)===null||typeof v.unit!=='string')return{ok:false,reason:'Mouvement incomplet.'};
  return cvNightStockRecordMove(snapshot,ev.targetId,v.type,v.qty,'cv-stock-event-'+ev.id,when,actor,v.expectedQty,v.unit);
 }
 if(ev.type==='stock_reverse'){
  const v=ev.value;if(!v||typeof v!=='object'||cvNightStockUnits(v.expectedQty)===null||typeof v.revision!=='string')return{ok:false,reason:'Correction incomplète.'};
  return cvNightStockRecordReversal(snapshot,ev.targetId,cvNightStockReversalId(ev.targetId),when,actor,v.expectedQty,v.revision);
 }
 if(ev.type==='stock_archive'){const v=ev.value;if(!v||typeof v!=='object'||typeof v.expectedArchived!=='boolean'||(v.expectedQty!==null&&cvNightStockUnits(v.expectedQty)===null))return{ok:false,reason:'Archivage incomplet.'};return cvNightStockArchiveApply(snapshot,ev.targetId,v.action,when,v.expectedQty,v.expectedArchived)}
 return{ok:false,reason:'Action stock inconnue.'}
}

/* Custom Valley — inventaire propriétaire, sans changement automatique de stock. */
function cvNightStockNumber(value,fallback=0){
 if(value===null||value===undefined||String(value).trim()==='')return fallback;
 const n=Number(String(value).trim().replace(',','.'));return Number.isFinite(n)&&n>=0?n:null;
}
function cvNightStockAdjustment(before,after){
 const a=cvNightStockUnits(before),b=cvNightStockUnits(after);
 if(a===null||b===null||a===b)return null;
 return {type:b>a?'Entrée':'Sortie',qty:Math.abs(b-a)/CV_STOCK_SCALE,reason:'Correction d’inventaire'};
}
function cvNightStockRows(snapshot,query='',category='all',filter='all'){
 const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const words=norm(query).split(' ').filter(Boolean);
 const records=(Array.isArray(snapshot?.stock)?snapshot.stock:[]).filter(s=>s?.id).map(s=>{
  const units=cvNightStockUnits(s.qty),qty=units===null?null:units/CV_STOCK_SCALE,min=cvNightStockNumber(s.min,0),cost=cvNightStockNumber(s.cost,0),width=cvNightStockNumber(s.width,0),cat=String(s.cat||s.category||'Autre'),invalid=qty===null||min===null;
  const fields=[s.name,s.supplier,s.sku,cat,s.unit].map(norm),match=words.every(t=>fields.some(f=>f.includes(t)||f.replace(/ /g,'').includes(t)));
  const archived=cvNightStockArchived(s),archiveIssue=cvNightStockArchiveIssue(s);return {id:s.id,name:String(s.name||'Article'),cat,qty,min,cost,width,unit:String(s.unit||'unité(s)'),supplier:String(s.supplier||''),sku:String(s.sku||''),archived,archiveIssue,invalid:invalid||archiveIssue,match,low:!archived&&!invalid&&qty<=min,empty:!archived&&!invalid&&qty===0,needed:!archived&&!invalid?Math.max(0,min-qty):null};
 });
 const categories=[...new Set(records.map(r=>r.cat))].sort((a,b)=>a.localeCompare(b,'fr')),active=records.filter(r=>!r.archived||r.archiveIssue),archived=records.filter(r=>r.archived);
 const rows=records.filter(r=>r.match&&(category==='all'||category===r.cat)&&(filter==='archived'?r.archived:(!r.archived||r.archiveIssue)&&(filter==='all'||filter==='low'&&(r.low||r.invalid)||filter==='empty'&&r.empty||filter==='ok'&&!r.low&&!r.invalid))).sort((a,b)=>Number(b.invalid)-Number(a.invalid)||Number(b.empty)-Number(a.empty)||Number(b.low)-Number(a.low)||a.cat.localeCompare(b.cat,'fr')||a.name.localeCompare(b.name,'fr'));
 return {rows,categories,total:active.length,archived:archived.length,value:active.reduce((sum,r)=>sum+(r.qty!==null&&r.cost!==null&&Number.isFinite(r.qty*r.cost)?r.qty*r.cost:0),0),low:active.filter(r=>r.low||r.invalid).length,empty:active.filter(r=>r.empty).length,invalid:active.filter(r=>r.invalid).length};
}

function cvNightStockLegacyHistoryCard(m){
 const mark=cvNightStockHistoryState(state,m),stateText=mark==='reversal'?'Contre-mouvement':mark==='reversed'?'Compensé':m.type==='Entrée'||m.type==='Sortie'?m.type:'À vérifier';
 const canReverse=mark==='active'&&(!memberMode||allowed('stockManage')&&allowed('deleteRecords')),plan=canReverse?cvNightStockReversalPlan(state,m.id):null;
 const qty=cvNightStockUnits(m.qty);
 return `<div class="item"><div class="row"><div style="min-width:0;overflow-wrap:anywhere"><b>${m.type==='Entrée'?'+':m.type==='Sortie'?'−':''} ${qty===null?'À vérifier':cvNightStockFormat(qty/CV_STOCK_SCALE)} ${esc(m.unit)} · ${esc(m.name)}</b><div class="sub">${esc(m.reason||'Mouvement manuel')} · ${Number.isFinite(Date.parse(m.date))?fmtDT(m.date):'Date à vérifier'}</div></div><div style="flex:0;text-align:right"><span class="status ${mark==='reversed'?'purple':m.type==='Entrée'?'ok':'warn'}">${esc(stateText)}</span>${canReverse&&plan?.ok?`<div style="margin-top:6px"><button class="mini" data-movement-id="${esc(m.id)}" onclick="undoStockMovement(this.dataset.movementId)">Compenser</button></div>`:canReverse&&plan?`<div class="tiny">${esc(plan.reason)}</div>`:''}</div></div></div>`
}

function installCvNightStock(){
 const style=document.createElement('style');style.textContent=`
 #cvNightStockFilters{margin:8px 0 12px;color:var(--cv-ink,#191323)}
 #cvNightStockFilters .cvs-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
 #cvNightStockFilters select,#cvNightStockHistory select{width:100%;min-width:0;padding:10px;border:1px solid #8e7c9e;border-radius:11px;background:#faf8fc;color:var(--cv-ink,#191323);font:inherit}
 #cvNightStockFilters .cvs-count{font-size:12px;color:var(--cv-muted,#62596f);margin:7px 0}
 #stocklist .cvs-card{margin:0 0 8px;padding:12px;border:1px solid var(--cv-line,#e2dce9);border-radius:14px;background:var(--cv-card,#fff);color:var(--cv-ink,#191323)}
 #stocklist .cvs-head{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
 #stocklist .cvs-head>div:first-child{min-width:0;overflow-wrap:anywhere}
 #stocklist .cvs-meta{font-size:12px;color:var(--cv-muted,#62596f);line-height:1.45;margin:4px 0}
 #stocklist .cvs-qty{font-size:18px;font-weight:800;white-space:normal;overflow-wrap:anywhere;text-align:right}
 #stocklist .cvs-need{font-size:12px;color:#78440d;background:#fff0d6;padding:7px 8px;border-radius:8px;margin:6px 0;line-height:1.4}
 #stocklist .cvs-actions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:8px}
 #stocklist .cvs-actions button{min-height:44px;font-size:12px;padding:8px 4px;overflow-wrap:anywhere}
 #stocklist details{margin-top:7px;font-size:12px;color:var(--cv-muted,#62596f)}
 #stocklist details summary{cursor:pointer;padding:7px 0}
 #stocklist details button{margin-top:5px}
 #cvNightStockHistory{margin:8px 0}
 #cvNightStockHistory .cvs-history-head{display:flex;align-items:center;gap:7px}
 #cvNightStockHistory p{font-size:12px;color:var(--cv-muted,#62596f);margin:6px 0}
 #stockMoves .cvs-move{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
 #stockMoves .cvs-move>div:first-child{min-width:0;overflow-wrap:anywhere}
 #stockMoves .cvs-move button{min-height:40px}
 #stock .cvs-kpi{cursor:pointer}
 #stock button:focus-visible,#stock select:focus-visible,#stock .cvs-kpi:focus-visible{outline:2px solid #622cb2;outline-offset:2px}
 `;document.head.appendChild(style);
 let filter='all',category='all',history='all',limit=20;
 const make=(tag,cls,t)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(t!==undefined)e.textContent=t;return e};
 const fmt=v=>new Intl.NumberFormat('fr-FR',{maximumFractionDigits:8}).format(v);
 const money=v=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(v);
 function draw(){
  if(memberMode&&!allowed('stockManage')||!state)return;const page=document.getElementById('stock');if(!page||!page.classList.contains('on'))return;
  const input=document.getElementById('stockSearch'),list=document.getElementById('stocklist'),moves=document.getElementById('stockMoves');if(!input||!list||!moves)return;
  let section=document.getElementById('cvNightStockFilters');
  if(!section){section=make('section');section.id='cvNightStockFilters';section.setAttribute('aria-label','Filtres de stock');(input.closest('.field')||input).after(section)}
  const data=cvNightStockRows(state,input.value,category,filter),financialVisible=!memberMode||allowed('finances');if(category!=='all'&&!data.categories.includes(category)){category='all';return draw()}
  for(const [id,value] of [['stockCount',String(data.total)],['stockAlerts',String(data.low)],['stockValue',financialVisible?money(data.value):'—']]){const e=document.getElementById(id);if(e)e.textContent=value}section.replaceChildren();const controls=make('div','cvs-filters');const cat=make('select'),status=make('select');cat.setAttribute('aria-label','Catégorie du stock');status.setAttribute('aria-label','État du stock');
  for(const [key,label] of [['all','Toutes catégories'],...data.categories.map(x=>[x,x])]){const o=make('option','',label);o.value=key;cat.appendChild(o)}cat.value=category;
  for(const [key,label] of [['all','Tous les articles'],['low','Alerte / à vérifier'],['empty','Rupture'],['ok','Au-dessus du seuil'],['archived','Archives']]){const o=make('option','',label);o.value=key;status.appendChild(o)}status.value=filter;
  cat.addEventListener('change',()=>{category=cat.value;draw()});status.addEventListener('change',()=>{filter=status.value;draw()});controls.append(cat,status);section.append(controls,make('p','cvs-count',data.rows.length+' article(s) affiché(s) · '+data.total+' en stock · '+data.archived+' archive(s) · '+data.low+' à vérifier'));if(typeof cvNightReorderAddButton==='function')cvNightReorderAddButton(section);
  list.replaceChildren();if(!data.rows.length)list.appendChild(make('div','empty','Aucun article dans ce filtre.'));
  for(const r of data.rows){
   const card=make('article','cvs-card'),head=make('div','cvs-head'),name=make('div');name.append(make('b','',r.name),make('p','cvs-meta',[r.cat,r.sku?'Réf. '+r.sku:'',financialVisible?r.supplier:''].filter(Boolean).join(' · ')));
   const right=make('div');right.append(make('div','cvs-qty',r.qty===null?'À vérifier':fmt(r.qty)+' '+r.unit),make('span','status '+(r.invalid||r.empty?'bad':r.archived?'purple':r.low?'warn':'ok'),r.archiveIssue?'Archive à vérifier':r.invalid?'Quantité invalide':r.archived?'Archivé':r.empty?'Rupture':r.low?'Seuil atteint':'OK'));head.append(name,right);card.appendChild(head);
   const meta=[r.min!==null?'Seuil : '+fmt(r.min)+' '+r.unit:'Seuil invalide',r.width>0?'Largeur : '+fmt(r.width)+' m':'',r.width>0&&r.qty!==null&&r.unit==='m'?'Surface : '+fmt(r.width*r.qty)+' m²':'',financialVisible&&r.cost>0?'Coût unitaire : '+money(r.cost):''].filter(Boolean).join(' · ');card.appendChild(make('p','cvs-meta',meta));
   if(r.needed>0)card.appendChild(make('p','cvs-need','Pour atteindre le seuil : '+fmt(r.needed)+' '+r.unit+(financialVisible&&r.cost>0?' · au coût enregistré : '+money(r.needed*r.cost):'')));
   const actions=make('div','cvs-actions'),guard=()=>state&&(!memberMode||allowed('stockManage'))&&(state.stock||[]).some(x=>x.id===r.id),canArchive=!memberMode||allowed('stockManage')&&allowed('deleteRecords');let more=null;
   if(r.archived){if(canArchive){const restore=make('button','ghost','Restaurer');restore.type='button';restore.addEventListener('click',()=>{if(guard())cvNightArchiveStock(r.id,'restore')});actions.appendChild(restore)}card.appendChild(make('p','cvs-meta',r.archiveIssue?'Restaure cet article pour corriger la quantité.':'Historique conservé, article exclu du stock actif.'))}
   else{for(const [label,action] of [['− Utiliser',()=>moveStock(r.id,'Sortie')],['+ Ajouter',()=>moveStock(r.id,'Entrée')],['Modifier',()=>modal('stockEdit',r.id)]]){const b=make('button','ghost',label);b.type='button';b.addEventListener('click',()=>{if(guard())action()});actions.appendChild(b)}
    if(canArchive){more=make('details');more.appendChild(make('summary','','Autres actions'));const archive=make('button','ghost','Archiver l’article');archive.type='button';archive.addEventListener('click',()=>{if(guard())cvNightArchiveStock(r.id,'archive')});more.appendChild(archive)}
   }card.appendChild(actions);if(more)card.appendChild(more);
   list.appendChild(card);
  }
  for(const [id,kind,label] of [['stockCount','all','Afficher tout le stock'],['stockAlerts','low','Afficher les alertes stock']]){const el=document.getElementById(id)?.closest('.card');if(!el||el.dataset.cvsBound)continue;el.dataset.cvsBound='1';el.classList.add('cvs-kpi');el.tabIndex=0;el.setAttribute('role','button');el.setAttribute('aria-label',label);const click=()=>{if(!memberMode||allowed('stockManage')){filter=kind;category='all';draw()}};el.addEventListener('click',click);el.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();click()}})}
  let h=document.getElementById('cvNightStockHistory');if(!h){h=make('section');h.id='cvNightStockHistory';h.setAttribute('aria-label','Historique de stock');moves.before(h)}h.replaceChildren();
  const bar=make('div','cvs-history-head'),select=make('select');select.setAttribute('aria-label','Filtrer les mouvements de stock');for(const [k,l] of [['all','Tous les mouvements'],['Entrée','Entrées'],['Sortie','Sorties'],['adjust','Corrections d’inventaire'],['reversal','Contre-mouvements']]){const o=make('option','',l);o.value=k;select.appendChild(o)}select.value=history;select.addEventListener('change',()=>{history=select.value;limit=20;draw()});bar.appendChild(select);h.appendChild(bar);
  const reversalIds=new Set((state.stockMovements||[]).map(m=>m.cvReversalOf).filter(Boolean));const movements=[...(state.stockMovements||[])].filter(m=>history==='all'||history==='adjust'&&m.reason==='Correction d’inventaire'||history==='reversal'&&(m.cvReversalOf||m.cvReversedBy||reversalIds.has(m.id))||m.type===history).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));h.appendChild(make('p','',Math.min(limit,movements.length)+' affiché(s) sur '+movements.length+' mouvement(s)'));
  moves.replaceChildren();if(!movements.length)moves.appendChild(make('div','empty','Aucun mouvement'));
  for(const m of movements.slice(0,limit)){const card=make('div','item cvs-move'),text=make('div'),mark=cvNightStockHistoryState(state,m),plan=mark==='active'?cvNightStockReversalPlan(state,m.id):null;const amount=cvNightStockUnits(m.qty);text.append(make('b','',(m.type==='Entrée'?'+':m.type==='Sortie'?'−':'')+(amount===null?'À vérifier':fmt(amount/CV_STOCK_SCALE))+' '+String(m.unit||'')+' · '+String(m.name||'Article')),make('p','sub',[mark==='reversal'?'Contre-mouvement enregistré':mark==='reversed'?'Mouvement compensé':m.reason||'Mouvement',m.apptId||m.cvOwnerMaterialMovement?'Dossier véhicule lié':'',Number.isFinite(Date.parse(m.date))?new Date(m.date).toLocaleString('fr-FR',{timeZone:'Europe/Paris'}):'Date à vérifier'].filter(Boolean).join(' · ')));const buttons=make('div');if(mark==='reversed'||mark==='reversal'){buttons.appendChild(make('span','status purple',mark==='reversed'?'Compensé':'Correction'))}else if(plan?.ok&&(!memberMode||allowed('stockManage')&&allowed('deleteRecords'))){const undo=make('button','ghost','Compenser');undo.type='button';undo.addEventListener('click',()=>{if((!memberMode||allowed('stockManage')&&allowed('deleteRecords'))&&(state.stockMovements||[]).some(x=>x.id===m.id))undoStockMovement(m.id)});buttons.appendChild(undo)}else{buttons.appendChild(make('span','tiny',plan?.reason||'À vérifier'))}card.append(text,buttons);moves.appendChild(card)}
  if(movements.length>limit){const more=make('button','ghost full','Afficher 20 mouvements supplémentaires');more.type='button';more.addEventListener('click',()=>{limit+=20;draw()});moves.appendChild(more)}
 }
 const prior=renderStock;renderStock=function(){prior();try{if(memberMode&&!allowed('stockManage')){document.getElementById('cvNightStockFilters')?.remove();document.getElementById('cvNightStockHistory')?.remove();return}draw()}catch(error){console.warn('Filtres de stock indisponibles',error)}};
}
