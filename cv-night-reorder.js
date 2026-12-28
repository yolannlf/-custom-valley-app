/* Liste interne de réapprovisionnement — aucun achat, aucune modification de stock. */
function cvNightReorderParse(value){
 const raw=String(value??'').trim(),match=raw.match(/^(?:(\d+)(?:[.,](\d{0,8}))?|[.,](\d{1,8}))$/);if(!match)return null;
 try{const units=BigInt(match[1]||'0')*100000000n+BigInt((match[2]||match[3]||'').padEnd(8,'0')||'0');return units<=BigInt(Number.MAX_SAFE_INTEGER)?Number(units):null}catch{return null}
}
function cvNightReorderDecimal(units){if(!Number.isSafeInteger(units)||units<0)return'';const n=BigInt(units),whole=n/100000000n,frac=String(n%100000000n).padStart(8,'0').replace(/0+$/,'');return String(whole)+(frac?'.'+frac:'')}
function cvNightReorderRows(snapshot,canFinance=false,choices={}){
 const rows=[],groups=new Map();
 for(const item of Array.isArray(snapshot?.stock)?snapshot.stock:[]){if(!item?.id)continue;const key=String(item.id);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item)}
 for(const [id,items] of groups){
  const item=items[0],fingerprint=x=>JSON.stringify([x.name,x.cat,x.sku,x.unit,x.qty,x.min,x.archivedAt,...(canFinance?[x.supplier,x.cost]:[])]),duplicateConflict=items.some(x=>fingerprint(x)!==fingerprint(item)),archived=cvNightStockArchived(item),qty=cvNightStockUnits(item.qty),min=cvNightStockUnits(item.min),archiveIssue=archived&&qty!==0;
  if(archived&&!archiveIssue&&!duplicateConflict)continue;
  if(!archiveIssue&&!duplicateConflict&&qty!==null&&min!==null&&qty>min)continue;
  const inventoryIssue=duplicateConflict?'Plusieurs fiches contradictoires pour cet article : vérifie l’inventaire.':archiveIssue?'Archive à vérifier : restaure l’article avant réapprovisionnement.':qty===null?'Quantité de stock à vérifier.':min===null?'Seuil minimum à renseigner.':'';
  const need=inventoryIssue?null:Math.max(0,min-qty),raw=inventoryIssue?'':Object.hasOwn(choices,id)?String(choices[id]??''):need>0?cvNightReorderDecimal(need):'';
  const chosen=inventoryIssue||!raw.trim()?null:cvNightReorderParse(raw),inputInvalid=!inventoryIssue&&!!raw.trim()&&chosen===null;
  const cost=canFinance?cvNightStockNumber(item.cost,null):null,unitCost=cost!==null&&cost>0&&cvNightStockCostCents(item.cost,1)!==null?cost:null;
  const amount=chosen!==null&&chosen>0&&unitCost!==null?cvNightStockCostCents(item.cost,chosen):null;
  const supplier=canFinance?String(item.supplier||'').trim():'';
  rows.push({id,name:String(item.name||'Article'),cat:String(item.cat||item.category||'Autre'),sku:String(item.sku||''),supplier,unit:String(item.unit||'unité(s)'),qty,min,need,raw,chosen,unitCost,amount,inventoryIssue,inputInvalid})
 }
 return rows.sort((a,b)=>a.supplier.localeCompare(b.supplier,'fr')||a.name.localeCompare(b.name,'fr')||a.id.localeCompare(b.id))
}
function cvNightReorderPlan(snapshot,canFinance=false,choices={}){
 const rows=cvNightReorderRows(snapshot,canFinance,choices),selected=rows.filter(r=>r.chosen!==null&&r.chosen>0&&!r.inventoryIssue&&!r.inputInvalid);
 let total=0,over=false;for(const r of selected){if(r.amount!==null){if(!Number.isSafeInteger(total+r.amount)){over=true;break}total+=r.amount}}
 return {rows,selected: selected.length,invalid:rows.filter(r=>r.inputInvalid).length,attention:rows.filter(r=>r.inventoryIssue||r.chosen===null&&!r.inputInvalid).length,excluded:rows.filter(r=>r.chosen===0).length,
  missingCosts:canFinance?selected.filter(r=>r.amount===null).length:0,totalCents:canFinance&&!over&&(!selected.length||selected.some(r=>r.amount!==null))?total:null,over,canFinance:!!canFinance};
}
function cvNightReorderFingerprint(snapshot,canFinance=false){
 return JSON.stringify(cvNightReorderRows(snapshot,canFinance).map(r=>[r.id,r.name,r.cat,r.sku,r.supplier,r.unit,r.qty,r.min,r.unitCost,r.inventoryIssue]))
}
function cvNightReorderMoney(cents){return new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(cents/100)}
function cvNightReorderNumber(units){return units===null?'À renseigner':cvNightReorderDecimal(units).replace('.',',')}
function cvNightReorderGroup(r,canFinance){return canFinance?(r.supplier||'Fournisseur non renseigné'):'Articles à réapprovisionner'}
function cvNightReorderText(plan){
 const out=['Custom Valley — Liste interne de réapprovisionnement','Proposition à vérifier : aucune commande n’a été passée.'];let group;
 for(const r of plan.rows){if(r.chosen===0)continue;const g=cvNightReorderGroup(r,plan.canFinance);if(group!==g){out.push('',g);group=g}
  let line='• '+r.name+(r.sku?' (réf. '+r.sku+')':'')+' : '+(r.inventoryIssue?r.inventoryIssue:r.inputInvalid?'Quantité invalide':r.chosen===null?'Quantité à définir':cvNightReorderNumber(r.chosen)+' '+r.unit);
  if(plan.canFinance&&r.chosen>0)line+=' · '+(r.amount===null?'coût non renseigné':cvNightReorderMoney(r.amount)+' estimés');out.push(line)
 }
 if(plan.canFinance)out.push('',plan.totalCents===null?'Total estimé non calculable avec les coûts connus.':'Total des coûts renseignés : '+cvNightReorderMoney(plan.totalCents)+(plan.missingCosts?' · '+plan.missingCosts+' article(s) sans coût connu.':'') );
 if(plan.attention)out.push(plan.attention+' ligne(s) à vérifier ou compléter.');return out.join('\n')
}
function cvNightReorderCsvCell(v){let raw=String(v??'');if(/^[\s\u0000-\u001f]*[=+\-@]/.test(raw)||/^[\t\r\n]/.test(raw))raw="'"+raw;return '"'+raw.replaceAll('"','""')+'"'}
function cvNightReorderCsv(plan){
 const headings=['Article','Référence','Catégorie','Stock actuel','Seuil','Quantité à prévoir','Unité','État',...(plan.canFinance?['Fournisseur','Coût unitaire enregistré','Coût estimé']:[])];
 const rows=[headings];for(const r of plan.rows){if(r.chosen===0)continue;const status=r.inventoryIssue|| (r.inputInvalid?'Quantité invalide':r.chosen===null?'À définir':'À vérifier avant achat');
 rows.push([r.name,r.sku,r.cat,r.qty===null?'':cvNightReorderNumber(r.qty),r.min===null?'':cvNightReorderNumber(r.min),r.chosen===null?'':cvNightReorderNumber(r.chosen),r.unit,status,...(plan.canFinance?[r.supplier,r.unitCost===null?'':String(r.unitCost).replace('.',','),r.amount===null?'':(r.amount/100).toFixed(2).replace('.',',')]:[])])}
 return '\ufeff'+rows.map(row=>row.map(cvNightReorderCsvCell).join(';')).join('\r\n')
}
function cvNightReorderAllowed(){return !memberMode||allowed('stockManage')}
function cvNightReorderFinanceAllowed(){return !memberMode||allowed('finances')}
function cvNightReorderAddButton(section){
 if(!section||!state||!cvNightReorderAllowed())return;
 const plan=cvNightReorderPlan(state,cvNightReorderFinanceAllowed());
 const button=document.createElement('button');button.type='button';button.className='ghost full';button.style.marginTop='5px';button.id='cvReorderOpen';button.textContent='Préparer le réapprovisionnement'+(plan.rows.length?' ('+plan.rows.length+')':'');button.disabled=!plan.rows.length;button.title='Liste interne des articles au seuil ou à vérifier, sans passer de commande.';
 button.addEventListener('click',()=>{if(cvNightReorderAllowed())cvNightOpenReorder()});section.append(button)
}
function cvNightOpenReorder(){
 if(!state||!cvNightReorderAllowed())return;
 const finance=cvNightReorderFinanceAllowed(),fingerprint=cvNightReorderFingerprint(state,finance),choices=Object.create(null),initial=cvNightReorderPlan(state,finance,choices),lines=new Map();
 if(!document.getElementById('cvReorderStyle')){const css=document.createElement('style');css.id='cvReorderStyle';css.textContent=`
 .sheet .cvr-panel{display:grid;gap:12px;color:var(--cv-ink,#191323)}
 .sheet .cvr-panel h2,.sheet .cvr-panel h3{margin:0;line-height:1.35}
 .sheet .cvr-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
 .sheet .cvr-heading h2{flex:1;min-width:0;overflow-wrap:anywhere}
 .sheet .cvr-row{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:10px;padding:12px;border:1px solid #d8cde4;border-radius:12px;background:#faf8fc}
 .sheet .cvr-row>*{min-width:0;overflow-wrap:anywhere}
 .sheet .cvr-row p,.sheet .cvr-panel .sub{font-size:13px;line-height:1.45;margin:4px 0;color:#51465f}
 .sheet .cvr-row input{width:100%;min-width:0;font-size:16px;min-height:44px;background:white;border:1px solid #8e7c9e;border-radius:9px;padding:8px;color:#191323}
 .sheet .cvr-row label{font-size:13px;color:#51465f;font-weight:650;display:block;margin-bottom:4px}
 .sheet .cvr-panel .cvr-error{color:#94253f;font-size:13px;font-weight:650}
 .sheet .cvr-group{font-size:15px;color:#482176;padding-top:6px;overflow-wrap:anywhere}
 .sheet .cvr-total{background:#f2e8ff;border:1px solid #d6c1ee;color:#241637;border-radius:12px;padding:12px;line-height:1.5}
 .sheet .cvr-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
 .sheet .cvr-actions button,.sheet .cvr-heading button{min-height:44px;white-space:normal;overflow-wrap:anywhere}
 @media(max-width:440px){.sheet .cvr-row,.sheet .cvr-actions{grid-template-columns:1fr}}
 `;document.head.append(css)}
 const make=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n};
 const root=make('section','cvr-panel'),top=make('div','cvr-heading'),close=make('button','ghost','Fermer');close.type='button';close.onclick=()=>closeM();top.append(make('h2','','Réapprovisionnement'),close);root.append(top,make('div','notice','Liste interne, sans commande ni changement de stock. Les quantités proposées atteignent seulement le seuil enregistré. Vérifie les conditionnements chez le fournisseur.'));
 const summary=make('div','cvr-total');summary.setAttribute('aria-live','polite');root.append(summary);
 let group;
 for(const r of initial.rows){const g=cvNightReorderGroup(r,finance);if(g!==group){group=g;root.append(make('h3','cvr-group',g))}
  const card=make('article','cvr-row'),left=make('div'),right=make('div');left.append(make('b','',r.name),make('p','sub',[r.sku?'Réf. '+r.sku:'',r.cat,'Stock : '+cvNightReorderNumber(r.qty)+' '+r.unit,'Seuil : '+cvNightReorderNumber(r.min)+' '+r.unit].filter(Boolean).join(' · ')));
  if(finance)left.append(make('p','sub',r.unitCost===null?'Coût unitaire non renseigné':'Coût unitaire : '+new Intl.NumberFormat('fr-FR',{maximumFractionDigits:8}).format(r.unitCost)+' €'));
  if(r.inventoryIssue){right.append(make('p','cvr-error',r.inventoryIssue));card.append(left,right);root.append(card);continue}
  const input=make('input');input.type='text';input.inputMode='decimal';input.value=r.raw;input.placeholder='À définir';input.autocomplete='off';const label=make('label','','Quantité à prévoir · '+r.unit);input.id='cvr-qty-'+lines.size;label.htmlFor=input.id;const hint=make('p','sub',r.need===0?'Seuil atteint : définis la quantité utile.':'Proposition au seuil : '+cvNightReorderNumber(r.need)+' '+r.unit);const result=make('p','sub');
  right.append(label,input,hint,result);lines.set(r.id,{input,result});input.addEventListener('input',()=>{choices[r.id]=input.value;update()});card.append(left,right);root.append(card)
 }
 if(!initial.rows.length)root.append(make('p','empty','Aucune alerte de réapprovisionnement.'));
 const actions=make('div','cvr-actions'),copy=make('button','primary','Copier la liste'),csv=make('button','ghost','Exporter CSV'),refresh=make('button','ghost full','Recalculer depuis le stock'),status=make('p','sub');for(const button of [copy,csv,refresh])button.type='button';status.setAttribute('aria-live','polite');actions.append(copy,csv);root.append(actions,refresh,status);
 function current(){return cvNightReorderPlan(state,finance,choices)}
 function fresh(){return cvNightReorderAllowed()&&cvNightReorderFinanceAllowed()===finance&&cvNightReorderFingerprint(state,finance)===fingerprint}
 function update(){
  if(!root.isConnected)return;const plan=current(),ok=fresh();
  for(const r of plan.rows){const row=lines.get(r.id);if(!row)continue;row.input.setAttribute('aria-invalid',r.inputInvalid?'true':'false');row.result.className=r.inputInvalid?'cvr-error':'sub';row.result.textContent=r.inputInvalid?'Quantité invalide : 8 décimales maximum.':r.chosen===null?'Quantité à définir.':r.chosen===0?'Exclu de la liste.':finance?r.amount===null?'Coût estimé non renseigné.':cvNightReorderMoney(r.amount)+' estimés':'Quantité retenue.'}
  summary.textContent=plan.selected+' article(s) retenu(s) · '+plan.attention+' à vérifier ou compléter'+(finance?' · '+(plan.totalCents===null?'Total à vérifier':cvNightReorderMoney(plan.totalCents)+' de coûts renseignés')+(plan.missingCosts?' · '+plan.missingCosts+' coût(s) inconnu(s)':''):'')+(plan.invalid?' · Corrige les quantités invalides.':'');
  if(!ok)status.textContent='Le stock ou les droits ont changé. Recalcule la liste avant de copier ou d’exporter.';
  copy.disabled=csv.disabled=!ok||!plan.selected||!!plan.invalid||plan.over;
 }
 function authorizedPlan(){if(!fresh()){update();return null}const p=current();return p.selected&&!p.invalid&&!p.over?p:null}
 copy.onclick=async()=>{const p=authorizedPlan();if(!p)return;copy.disabled=true;try{await navigator.clipboard.writeText(cvNightReorderText(p));status.textContent='Liste copiée. Aucune commande passée.'}catch(e){status.textContent='Copie indisponible : utilise l’export CSV.'}finally{update()}};
 csv.onclick=()=>{const p=authorizedPlan();if(!p)return;const url=URL.createObjectURL(new Blob([cvNightReorderCsv(p)],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='custom-valley-reapprovisionnement.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);status.textContent='Liste CSV préparée. Aucune commande passée.'};
 refresh.onclick=()=>{if(!cvNightReorderAllowed())return closeM();if(!Object.keys(choices).length||confirm('Recalculer depuis le stock actuel ? Les quantités saisies dans cette liste seront remplacées.'))cvNightOpenReorder()};
 sheet.replaceChildren(root);mb.classList.remove('hide');bindIds(sheet);update()
}
