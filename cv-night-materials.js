/* Matière réellement consommée sur un dossier. Indicateur interne, pas une dépense comptable. */
function cvNightMaterialGroups(snapshot){
 const rows=Array.isArray(snapshot?.appts)?snapshot.appts:[];
 if(typeof cvNightFinanceBookingGroups==='function')return cvNightFinanceBookingGroups(rows);
 return rows.filter(a=>a?.id).map(a=>({a,members:[a],ids:[String(a.id)],conflict:false}))
}
function cvNightMaterialJobEligible(group){
 return !!(group?.a&&!group.conflict&&group.members.every(a=>a.status!=='Annulé'&&!a.portalRevokedAt&&!a.portalRevocationPendingAt))
}
function cvNightMaterialJob(snapshot,id){
 if(id===undefined||id===null||String(id)==='')return{ok:false,reason:'Rendez-vous manquant.'};
 const group=cvNightMaterialGroups(snapshot).find(g=>g.ids.includes(String(id)));
 if(!group)return{ok:false,reason:'Rendez-vous introuvable.'};
 if(!cvNightMaterialJobEligible(group))return{ok:false,reason:'Le rendez-vous est annulé, en attente ou ses fiches sont incohérentes.'};
 return{ok:true,id:group.a.id,group}
}
function cvNightMaterialChoices(snapshot){
 return cvNightMaterialGroups(snapshot).filter(cvNightMaterialJobEligible).map(g=>g.a).sort((a,b)=>{
 const priority=x=>['Véhicule arrivé','En cours'].includes(x.status)?0:['Confirmé','À confirmer'].includes(x.status)?1:2;
 return priority(a)-priority(b)||Math.abs((Date.parse(a.date)||0)-Date.now())-Math.abs((Date.parse(b.date)||0)-Date.now())||String(a.id).localeCompare(String(b.id))
 })
}
function cvNightMaterialSnapshot(item,quantity){
 const units=cvNightStockUnits(quantity),cost=cvNightStockNumber(item?.cost,null);
 if(units===null||units<=0||cost===null||!Number.isFinite(cost)||cost<=0)return{cvMaterialUnitCost:null,cvMaterialCostCents:null};
 const cents=cvNightStockCostCents(item.cost,units);
 return {cvMaterialUnitCost:cents===null?null:cost,cvMaterialCostCents:cents}
}
function cvNightMaterialLedger(snapshot,id){
 const group=cvNightMaterialGroups(snapshot).find(g=>g.ids.includes(String(id))),ids=new Set(group?.ids||[String(id)]),rows=[],moves=new Map();
 for(const move of snapshot?.stockMovements||[]){if(!move?.apptId||!ids.has(String(move.apptId))||move.type!=='Sortie'||move.cvReversalOf||!move.id)continue;const key=String(move.id);if(!moves.has(key))moves.set(key,[]);moves.get(key).push(move)}
 for(const variants of moves.values()){const m=variants[0],fingerprint=x=>JSON.stringify([x.stockId,x.apptId,x.type,x.qty,x.unit,x.cvMaterialCostCents,x.cvReversedBy]),duplicateConflict=variants.some(x=>fingerprint(x)!==fingerprint(m));
  const compensated=cvNightStockHistoryState(snapshot,m)==='reversed',validQty=!duplicateConflict&&cvNightStockUnits(m.qty)!==null&&cvNightStockUnits(m.qty)>0,cents=Number.isSafeInteger(m.cvMaterialCostCents)&&m.cvMaterialCostCents>=0?m.cvMaterialCostCents:null;
  rows.push({id:m.id,name:String(m.name||'Article'),qty:m.qty,unit:String(m.unit||''),date:m.date,compensated,cents,validQty,duplicateConflict})
 }
 rows.sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
 const active=rows.filter(x=>!x.compensated),unknown=active.filter(x=>x.cents===null||!x.validQty).length;
 let total=0,overflow=false;for(const r of active){if(r.cents===null||!r.validQty)continue;if(!Number.isSafeInteger(total+r.cents)){overflow=true;break}total+=r.cents}
 return{rows,active:active.length,unknown,totalCents:overflow||active.length&&unknown===active.length?null:total,overflow,conflict:!!group?.conflict}
}
function cvNightMaterialMoney(cents){return new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(cents/100)}
function cvNightMaterialSelectHtml(preselect=''){
 const list=cvNightMaterialChoices(state),chosen=preselect?cvNightMaterialJob(state,preselect).id:'',options=list.map(a=>'<option value="'+esc(String(a.id))+'" '+(String(a.id)===String(chosen)?'selected':'')+'>'+esc((Number.isFinite(Date.parse(a.date))?fmtDT(a.date):'Date à vérifier')+' · '+String(a.vehicle||a.service||'Rendez-vous')+(a.vehicle&&a.service?' · '+a.service:''))+'</option>').join('');
 return '<div class="field"><label for="cvStockMoveAppt">Rendez-vous lié (facultatif)</label><select id="cvStockMoveAppt" onchange="cvNightStockPreview()"><option value="">Utilisation atelier non rattachée</option>'+options+'</select><div class="sub">Pour retrouver les consommables et coûts enregistrés dans le dossier du véhicule.</div></div>'
}
function cvNightMaterialStockForAppointment(id){
 if(memberMode||cvNightStockBusy)return;
 const linked=cvNightMaterialJob(state,id);if(!linked.ok)return alert(linked.reason);
 const items=(state.stock||[]).filter(s=>!cvNightStockArchived(s)&&cvNightStockUnits(s.qty)!==null&&cvNightStockUnits(s.qty)>0).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'fr'));
 const root=document.createElement('section'),h=document.createElement('h2'),note=document.createElement('p'),field=document.createElement('div'),label=document.createElement('label'),select=document.createElement('select'),actions=document.createElement('div'),back=document.createElement('button'),next=document.createElement('button');
 h.textContent='Consommation du rendez-vous';note.className='sub';note.textContent='Sélectionne un article, puis enregistre la quantité avec le formulaire de stock habituel. Aucun mouvement n’est encore créé.';
 field.className='field';label.textContent='Article disponible';label.htmlFor='cvMaterialStockItem';select.id='cvMaterialStockItem';const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=items.length?'Choisir un article…':'Aucun article disponible';select.append(placeholder);
 for(const item of items){const option=document.createElement('option');option.value=String(item.id);option.textContent=String(item.name||'Article')+' · '+cvNightStockFormat(item.qty)+' '+String(item.unit||'');select.append(option)}
 field.append(label,select);actions.className='actions';back.type=next.type='button';back.className='ghost';next.className='primary';back.textContent='Retour au rendez-vous';next.textContent='Continuer';next.disabled=true;
 back.onclick=()=>modal('apptEdit',id);select.onchange=()=>{next.disabled=!select.value};next.onclick=()=>{const item=(state.stock||[]).find(x=>String(x.id)===select.value);if(!item||cvNightStockArchived(item)||!(cvNightStockUnits(item.qty)>0))return alert('Cet article n’a plus de stock disponible.');if(!cvNightMaterialJob(state,id).ok)return alert('Rendez-vous modifié : rouvre sa fiche.');cvNightStockOpen(item.id,'Sortie',false,id)};
 actions.append(back,next);root.append(h,note,field,actions);sheet.replaceChildren(root);bindIds(sheet);mb.classList.remove('hide')
}
function cvNightMaterialControls(appt,after){
 if(memberMode||!appt?.id||!after?.parentNode)return;
 const ledger=cvNightMaterialLedger(state,appt.id),section=document.createElement('section');section.className='cv19-contactcard cvm-ledger';section.style.marginTop='12px';
 const h=document.createElement('h3');h.textContent='Consommables du rendez-vous';section.append(h);
 const total=document.createElement('div');total.className='notice';total.textContent=ledger.active+' consommation(s) active(s) · '+(ledger.totalCents===null?'Coût matière non calculable':cvNightMaterialMoney(ledger.totalCents)+' de coûts matière enregistrés')+(ledger.unknown?' · '+ledger.unknown+' coût(s) à vérifier':'');section.append(total);
 const help=document.createElement('p');help.className='sub';help.textContent='Coûts unitaires enregistrés au moment des sorties, hors main-d’œuvre et autres charges. Aucun encaissement ou dépense comptable n’est créé.';section.append(help);
 for(const r of ledger.rows){const line=document.createElement('div');line.className='cvm-row';const label=document.createElement('b'),detail=document.createElement('span');label.textContent=r.name+' · '+cvNightStockFormat(r.qty)+' '+r.unit;detail.textContent=(r.compensated?'Compensé · non compté':r.duplicateConflict?'Mouvement contradictoire à vérifier':r.cents===null||!r.validQty?'Coût non renseigné':cvNightMaterialMoney(r.cents)+' estimés')+(Number.isFinite(Date.parse(r.date))?' · '+new Date(r.date).toLocaleDateString('fr-FR',{timeZone:'Europe/Paris'}):'');line.append(label,detail);section.append(line)}
 if(!ledger.rows.length){const empty=document.createElement('p');empty.className='sub';empty.textContent='Aucun consommable rattaché à ce véhicule.';section.append(empty)}
 const add=document.createElement('button');add.type='button';add.className='ghost full';add.textContent='Enregistrer une consommation';add.disabled=!cvNightMaterialJob(state,appt.id).ok;add.onclick=()=>cvNightMaterialStockForAppointment(appt.id);section.append(add);after.after(section)
}
