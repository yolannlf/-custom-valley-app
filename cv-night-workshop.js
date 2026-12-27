/* Custom Valley — tableau opérationnel, lecture seule. */
function cvNightWorkshop(snapshot, now=Date.now()){
 const rows={expected:[],working:[],ready:[],check:[]};
 if(!snapshot)return rows;
 const parisDay=v=>{const d=new Date(v);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('fr-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(d):''};
 const td=parisDay(now),clients=new Map((snapshot.clients||[]).map(c=>[c.id,c]));
 const seen=new Set(),byDate=(a,b)=>(Date.parse(a.date)||0)-(Date.parse(b.date)||0);
 for(const a of [...(snapshot.appts||[])].sort(byDate)){
   if(!a?.id||['Annulé','Livré'].includes(a.status))continue;
   const keys=['id:'+a.id,...(a.siteLeadId?['lead:'+a.siteLeadId]:[]),...(a.siteSubmissionId?['submission:'+a.siteSubmissionId]:[]),...(String(a.id).startsWith('site-rdv-')?['submission:'+String(a.id).slice(9)]:[])];
   if(keys.some(k=>seen.has(k)))continue;keys.forEach(k=>seen.add(k));
   const c=clients.get(a.clientId)||{},timestamp=Date.parse(a.date),when=parisDay(a.date);
   const row={id:a.id,name:String(c.name||a.clientName||'Client non renseigné'),vehicle:String(a.vehicle||c.vehicle||''),service:String(a.service||'Prestation'),date:a.date,status:String(a.status||'Confirmé')};
   if(['Véhicule arrivé','En cours'].includes(row.status))rows.working.push(row);
   else if(row.status==='Terminé')rows.ready.push(row);
   else if(['Confirmé','À confirmer'].includes(row.status)){
     if(!when||!Number.isFinite(timestamp)||timestamp<now-60*60000)rows.check.push(row);
     else if(when===td)rows.expected.push(row);
   }
 }
 return rows;
}
function installCvNightWorkshop(){
 let selected='';const sections=[['expected','À recevoir','Aujourd’hui'],['working','En atelier','Arrivés / en cours'],['ready','À restituer','Terminés, non livrés'],['check','À vérifier','Horaire dépassé']];
 const style=document.createElement('style');style.textContent=`
 #cvNightWorkshop{margin:12px 0 16px;padding:14px;border:1px solid rgba(147,93,222,.25);border-radius:18px;background:var(--cv-card,#fff);color:var(--cv-ink,#191323)}
 #cvNightWorkshop h3{margin:0 0 4px;font-size:16px}
 #cvNightWorkshop .cvnw-sub{font-size:12px;color:var(--cv-muted,#62596f);margin:0 0 12px}
 #cvNightWorkshop .cvnw-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
 #cvNightWorkshop .cvnw-tile{min-height:84px;border:1px solid rgba(147,93,222,.23);border-radius:12px;background:#f8f4fc;text-align:left;color:inherit;padding:10px;display:grid;grid-template-columns:1fr auto;align-content:center;gap:3px;min-width:0}
 #cvNightWorkshop .cvnw-tile[aria-expanded=true]{border-color:#ad82fa;background:#eadcf8}
 #cvNightWorkshop .cvnw-tile b{font-size:13px;overflow-wrap:anywhere;align-self:center}
 #cvNightWorkshop .cvnw-tile strong{font-size:22px;line-height:1;font-weight:800;align-self:center;color:#56249b}
 #cvNightWorkshop .cvnw-tile[data-kind=ready] strong{color:#146647}
 #cvNightWorkshop .cvnw-tile[data-kind=check] strong{color:#965411}
 #cvNightWorkshop .cvnw-tile small{grid-column:1/-1;font-size:11px;color:var(--cv-muted,#62596f);line-height:1.3}
 #cvNightWorkshop .cvnw-row{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;background:transparent;border:none;border-bottom:1px solid rgba(150,150,150,.16);padding:11px 5px;color:inherit;min-height:52px}
 #cvNightWorkshop .cvnw-row span:first-child{min-width:0;overflow-wrap:anywhere}
 #cvNightWorkshop .cvnw-row small{display:block;color:var(--cv-muted,#62596f);margin-top:4px;font-size:11px}
 #cvNightWorkshop .cvnw-heading{margin:12px 0 2px;font-size:12px;font-weight:700}
 #cvNightWorkshop .cvnw-note{font-size:12px;color:var(--cv-muted,#62596f);margin:9px 0 0}
 #cvNightWorkshop button:focus-visible{outline:2px solid #ad82fa;outline-offset:2px}
 @media(min-width:680px){#cvNightWorkshop .cvnw-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
 `;document.head.appendChild(style);
 const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
 function show(){
  if(memberMode||!state)return;
  const page=document.getElementById('home');if(!page||!page.classList.contains('on'))return;
  let section=document.getElementById('cvNightWorkshop');if(!section){section=make('section');section.id='cvNightWorkshop';section.setAttribute('aria-label','Gestion de l’atelier');const search=document.getElementById('cvNightSearch'),hero=page.querySelector('.hero');(search||hero)?(search||hero).after(section):page.prepend(section)}
  const data=cvNightWorkshop(state);section.replaceChildren();
  section.append(make('h3','','Atelier maintenant'),make('p','cvnw-sub','Les véhicules à gérer, sans ouvrir le planning.'));
  const grid=make('div','cvnw-grid');section.appendChild(grid);
  const list=make('div','cvnw-list');section.appendChild(list);
  let btns=[];
  const setOpen=(kind)=>{selected=selected===kind?'':kind;renderRows()};
  for(const [kind,label,sub] of sections){const b=make('button','cvnw-tile');b.type='button';b.dataset.kind=kind;b.setAttribute('aria-expanded',String(kind===selected));b.append(make('b','',label),make('strong','',String(data[kind].length)),make('small','',sub));b.addEventListener('click',()=>setOpen(kind));grid.appendChild(b);btns.push([kind,b]);}
  function renderRows(){for(const [kind,b] of btns)b.setAttribute('aria-expanded',String(kind===selected));list.replaceChildren();if(!selected)return;const desc=sections.find(x=>x[0]===selected);if(!desc)return;list.appendChild(make('p','cvnw-heading',desc[1]+' · '+data[selected].length));if(!data[selected].length){list.appendChild(make('p','cvnw-note','Aucun véhicule dans cette catégorie.'));return;}
   for(const r of data[selected]){const b=make('button','cvnw-row');b.type='button';const span=make('span');span.appendChild(make('b','',r.name));const d=new Date(r.date);const stamp=Number.isFinite(d.getTime())?d.toLocaleString('fr-FR',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'Date à vérifier';span.appendChild(make('small','',[r.vehicle,r.service,stamp,r.status].filter(Boolean).join(' · ')));b.append(span,make('span','','›'));b.addEventListener('click',()=>{if(!memberMode&&(state.appts||[]).some(a=>a.id===r.id))modal('apptEdit',r.id)});list.appendChild(b);}
   if(selected==='check')list.appendChild(make('p','cvnw-note','Vérifie le statut avant toute annulation ou relance. Aucun changement automatique.'));
  }
  renderRows();
 }
 const prev=render;render=function(){prev();try{if(memberMode){document.getElementById('cvNightWorkshop')?.remove();selected='';return}show()}catch(e){console.warn('Tableau atelier indisponible',e)}};
}
