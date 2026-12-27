/* Custom Valley — inventaire propriétaire, sans changement automatique de stock. */
function cvNightStockNumber(value,fallback=0){
 if(value===null||value===undefined||String(value).trim()==='')return fallback;
 const n=Number(String(value).trim().replace(',','.'));return Number.isFinite(n)&&n>=0?n:null;
}
function cvNightStockAdjustment(before,after){
 const a=cvNightStockNumber(before,null),b=cvNightStockNumber(after,null);
 if(a===null||b===null||a===b)return null;
 return {type:b>a?'Entrée':'Sortie',qty:Math.round(Math.abs(b-a)*1e8)/1e8,reason:'Correction d’inventaire'};
}
function cvNightStockRows(snapshot,query='',category='all',filter='all'){
 const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const words=norm(query).split(' ').filter(Boolean);
 const records=(Array.isArray(snapshot?.stock)?snapshot.stock:[]).filter(s=>s?.id).map(s=>{
  const qty=cvNightStockNumber(s.qty,0),min=cvNightStockNumber(s.min,0),cost=cvNightStockNumber(s.cost,0),width=cvNightStockNumber(s.width,0),cat=String(s.cat||s.category||'Autre'),invalid=qty===null||min===null;
  const fields=[s.name,s.supplier,s.sku,cat,s.unit].map(norm),match=words.every(t=>fields.some(f=>f.includes(t)||f.replace(/ /g,'').includes(t)));
  return {id:s.id,name:String(s.name||'Article'),cat,qty,min,cost,width,unit:String(s.unit||'unité(s)'),supplier:String(s.supplier||''),sku:String(s.sku||''),invalid,match,low:!invalid&&qty<=min,empty:!invalid&&qty===0,needed:!invalid?Math.max(0,min-qty):null};
 });
 const categories=[...new Set(records.map(r=>r.cat))].sort((a,b)=>a.localeCompare(b,'fr'));
 const rows=records.filter(r=>r.match&&(category==='all'||category===r.cat)&&(filter==='all'||filter==='low'&&(r.low||r.invalid)||filter==='empty'&&r.empty||filter==='ok'&&!r.low&&!r.invalid)).sort((a,b)=>Number(b.invalid)-Number(a.invalid)||Number(b.empty)-Number(a.empty)||Number(b.low)-Number(a.low)||a.cat.localeCompare(b.cat,'fr')||a.name.localeCompare(b.name,'fr'));
 return {rows,categories,total:records.length,value:records.reduce((sum,r)=>sum+(!r.invalid&&r.cost!==null?r.qty*r.cost:0),0),low:records.filter(r=>r.low||r.invalid).length,empty:records.filter(r=>r.empty).length,invalid:records.filter(r=>r.invalid).length};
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
 const fmt=v=>new Intl.NumberFormat('fr-FR',{maximumFractionDigits:4}).format(v);
 const money=v=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(v);
 function draw(){
  if(memberMode||!state)return;const page=document.getElementById('stock');if(!page||!page.classList.contains('on'))return;
  const input=document.getElementById('stockSearch'),list=document.getElementById('stocklist'),moves=document.getElementById('stockMoves');if(!input||!list||!moves)return;
  let section=document.getElementById('cvNightStockFilters');
  if(!section){section=make('section');section.id='cvNightStockFilters';section.setAttribute('aria-label','Filtres de stock');(input.closest('.field')||input).after(section)}
  const data=cvNightStockRows(state,input.value,category,filter);if(category!=='all'&&!data.categories.includes(category)){category='all';return draw()}
  for(const [id,value] of [['stockCount',String(data.total)],['stockAlerts',String(data.low)],['stockValue',money(data.value)]]){const e=document.getElementById(id);if(e)e.textContent=value}section.replaceChildren();const controls=make('div','cvs-filters');const cat=make('select'),status=make('select');cat.setAttribute('aria-label','Catégorie du stock');status.setAttribute('aria-label','État du stock');
  for(const [key,label] of [['all','Toutes catégories'],...data.categories.map(x=>[x,x])]){const o=make('option','',label);o.value=key;cat.appendChild(o)}cat.value=category;
  for(const [key,label] of [['all','Tous les articles'],['low','Alerte / à vérifier'],['empty','Rupture'],['ok','Au-dessus du seuil']]){const o=make('option','',label);o.value=key;status.appendChild(o)}status.value=filter;
  cat.addEventListener('change',()=>{category=cat.value;draw()});status.addEventListener('change',()=>{filter=status.value;draw()});controls.append(cat,status);section.append(controls,make('p','cvs-count',data.rows.length+' article(s) affiché(s) sur '+data.total+' · '+data.low+' à vérifier'));
  list.replaceChildren();if(!data.rows.length)list.appendChild(make('div','empty','Aucun article dans ce filtre.'));
  for(const r of data.rows){
   const card=make('article','cvs-card'),head=make('div','cvs-head'),name=make('div');name.append(make('b','',r.name),make('p','cvs-meta',[r.cat,r.sku?'Réf. '+r.sku:'',r.supplier].filter(Boolean).join(' · ')));
   const right=make('div');right.append(make('div','cvs-qty',r.invalid?'À vérifier':fmt(r.qty)+' '+r.unit),make('span','status '+(r.invalid||r.empty?'bad':r.low?'warn':'ok'),r.invalid?'Quantité invalide':r.empty?'Rupture':r.low?'Seuil atteint':'OK'));head.append(name,right);card.appendChild(head);
   const meta=[r.min!==null?'Seuil : '+fmt(r.min)+' '+r.unit:'Seuil invalide',r.width>0?'Largeur : '+fmt(r.width)+' m':'',r.width>0&&r.qty!==null&&r.unit==='m'?'Surface : '+fmt(r.width*r.qty)+' m²':'',r.cost>0?'Coût unitaire : '+money(r.cost):''].filter(Boolean).join(' · ');card.appendChild(make('p','cvs-meta',meta));
   if(r.needed>0)card.appendChild(make('p','cvs-need','Pour atteindre le seuil : '+fmt(r.needed)+' '+r.unit+(r.cost>0?' · au coût enregistré : '+money(r.needed*r.cost):'')));
   const actions=make('div','cvs-actions'),guard=()=>!memberMode&&state&&(state.stock||[]).some(x=>x.id===r.id);
   for(const [label,action] of [['− Utiliser',()=>moveStock(r.id,'Sortie')],['+ Ajouter',()=>moveStock(r.id,'Entrée')],['Modifier',()=>modal('stockEdit',r.id)]]){const b=make('button','ghost',label);b.type='button';b.addEventListener('click',()=>{if(guard())action()});actions.appendChild(b)}card.appendChild(actions);
   const more=make('details');more.appendChild(make('summary','','Autres actions'));const del=make('button','danger','Supprimer l’article…');del.type='button';del.addEventListener('click',()=>{if(guard())deleteStock(r.id)});more.appendChild(del);card.appendChild(more);
   list.appendChild(card);
  }
  for(const [id,kind,label] of [['stockCount','all','Afficher tout le stock'],['stockAlerts','low','Afficher les alertes stock']]){const el=document.getElementById(id)?.closest('.card');if(!el||el.dataset.cvsBound)continue;el.dataset.cvsBound='1';el.classList.add('cvs-kpi');el.tabIndex=0;el.setAttribute('role','button');el.setAttribute('aria-label',label);const click=()=>{if(!memberMode){filter=kind;category='all';draw()}};el.addEventListener('click',click);el.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();click()}})}
  let h=document.getElementById('cvNightStockHistory');if(!h){h=make('section');h.id='cvNightStockHistory';h.setAttribute('aria-label','Historique de stock');moves.before(h)}h.replaceChildren();
  const bar=make('div','cvs-history-head'),select=make('select');select.setAttribute('aria-label','Filtrer les mouvements de stock');for(const [k,l] of [['all','Tous les mouvements'],['Entrée','Entrées'],['Sortie','Sorties'],['adjust','Corrections d’inventaire']]){const o=make('option','',l);o.value=k;select.appendChild(o)}select.value=history;select.addEventListener('change',()=>{history=select.value;limit=20;draw()});bar.appendChild(select);h.appendChild(bar);
  const movements=[...(state.stockMovements||[])].filter(m=>history==='all'||history==='adjust'&&m.reason==='Correction d’inventaire'||m.type===history).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));h.appendChild(make('p','',Math.min(limit,movements.length)+' affiché(s) sur '+movements.length+' mouvement(s)'));
  moves.replaceChildren();if(!movements.length)moves.appendChild(make('div','empty','Aucun mouvement'));
  for(const m of movements.slice(0,limit)){const card=make('div','item cvs-move'),text=make('div');const amount=cvNightStockNumber(m.qty,0);text.append(make('b','',(m.type==='Entrée'?'+':'−')+(amount===null?'À vérifier':fmt(amount))+' '+String(m.unit||'')+' · '+String(m.name||'Article')),make('p','sub',[m.reason||'Mouvement',Number.isFinite(Date.parse(m.date))?new Date(m.date).toLocaleString('fr-FR',{timeZone:'Europe/Paris'}):'Date à vérifier'].join(' · ')));const buttons=make('div');const undo=make('button','ghost','Annuler');undo.type='button';undo.addEventListener('click',()=>{if(!memberMode&&(state.stockMovements||[]).some(x=>x.id===m.id))undoStockMovement(m.id)});buttons.appendChild(undo);card.append(text,buttons);moves.appendChild(card)}
  if(movements.length>limit){const more=make('button','ghost full','Afficher 20 mouvements supplémentaires');more.type='button';more.addEventListener('click',()=>{limit+=20;draw()});moves.appendChild(more)}
 }
 const prior=renderStock;renderStock=function(){prior();try{if(memberMode){document.getElementById('cvNightStockFilters')?.remove();document.getElementById('cvNightStockHistory')?.remove();return}draw()}catch(error){console.warn('Filtres de stock indisponibles',error)}};
}
