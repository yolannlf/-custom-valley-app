/* Custom Valley — recherche globale locale et propriétaire uniquement. */
function cvNightSearchRows(snapshot, query) {
 const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const compact=v=>norm(v).replace(/ /g,'');
 const terms=norm(query).split(' ').filter(Boolean);
 if(compact(query).length<2||!terms.length||!snapshot)return [];
 const rows=[],clients=Array.isArray(snapshot.clients)?snapshot.clients:[];
 const clientMap=new Map(clients.map(c=>[c.id,c]));
 const fmtDateSafe=v=>{const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleDateString('fr-FR'):''};
 const add=(kind,r,label,subtitle,fields,action)=>{
  if(!r||!r.id)return;
  const values=fields.map(v=>String(v??''));
  const all=norm(values.join(' '));
  const compacts=values.map(compact);
  if(!terms.every(t=>all.includes(t)||compacts.some(v=>v.includes(t))))return;
  rows.push({kind,id:r.id,label:String(label||'Sans intitulé'),subtitle:String(subtitle||''),action,score:norm(label).startsWith(norm(query))?2:1});
 };
 const appts=Array.isArray(snapshot.appts)?snapshot.appts:[];
 for(const c of clients)add('Client',c,c.name||'Client',[c.vehicle,c.plate,c.phone].filter(Boolean).join(' · '),[c.name,c.phone,c.email,c.vehicle,c.plate],'clientView');
 for(const p of Array.isArray(snapshot.prospects)?snapshot.prospects:[])add('Prospect',p,p.name||p.vehicle||'Prospect',[p.vehicle,p.service,p.stage].filter(Boolean).join(' · '),[p.name,p.phone,p.email,p.vehicle,p.plate,p.service,p.stage],'prospectView');
 for(const a of appts){const c=clientMap.get(a.clientId)||{};add('Rendez-vous',a,c.name||a.clientName||a.vehicle||'Rendez-vous',[a.vehicle,a.service,fmtDateSafe(a.date),a.status].filter(Boolean).join(' · '),[c.name,c.phone,c.email,a.clientName,a.vehicle,a.plate,c.plate,a.service,fmtDateSafe(a.date),a.status],'apptEdit')}
 for(const q of Array.isArray(snapshot.quotes)?snapshot.quotes:[]){const c=clientMap.get(q.clientId)||{};add('Devis',q,q.number||'Devis',[q.clientName||c.name,q.vehicle,q.service,q.status].filter(Boolean).join(' · '),[q.number,q.clientName,c.name,c.phone,c.email,q.vehicle,q.service,q.status],'quoteView')}
 return rows.sort((a,b)=>b.score-a.score).slice(0,40);
}
function installCvNightSearch(){
 const style=document.createElement('style');style.textContent=`
 #cvNightSearch {margin:12px 0 16px;padding:14px;border:1px solid rgba(147,93,222,.32);border-radius:18px;background:var(--cv-card,#fff);color:var(--cv-ink,#191323)}
 #cvNightSearch .cvns-title{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;font-weight:750}
 #cvNightSearch .cvns-input{display:flex;gap:8px;align-items:center}
 #cvNightSearch input{width:100%;min-width:0;font:inherit;padding:12px;border-radius:12px;border:1px solid #8e7c9e;background:#faf8fc;color:var(--cv-ink,#191323)}
 #cvNightSearch .cvns-result{display:flex;align-items:center;gap:10px;width:100%;text-align:left;padding:11px 8px;border:0;border-bottom:1px solid rgba(145,145,145,.17);background:transparent;color:inherit;min-height:48px}
 #cvNightSearch .cvns-result:last-child{border-bottom:0}
 #cvNightSearch .cvns-text{flex:1;min-width:0;overflow-wrap:anywhere}
 #cvNightSearch .cvns-text small{display:block;color:var(--cv-muted,#62596f);font-size:12px;margin-top:3px;line-height:1.35}
 #cvNightSearch .cvns-tag{flex:none;color:var(--cv-accent,#56249b);background:var(--cv-soft,#f0e9fa);padding:4px 7px;border-radius:9px;font-size:10px;font-weight:700}
 #cvNightSearch .cvns-empty{margin:8px 0 0;font-size:12px;color:var(--cv-muted,#62596f)}
  #cvNightSearch input::placeholder{color:var(--cv-muted,#62596f);opacity:1}
 #cvNightSearch button:focus-visible,#cvNightSearch input:focus-visible{outline:2px solid #a87bfc;outline-offset:2px}
 `;document.head.appendChild(style);
 let query='';
 function draw(){
  if(memberMode||!state)return;
  const page=document.getElementById('home');if(!page||!page.classList.contains('on'))return;
  let section=document.getElementById('cvNightSearch');
  if(!section){section=document.createElement('section');section.id='cvNightSearch';section.setAttribute('aria-label','Recherche globale');section.innerHTML='<div class="cvns-title"><label for="cvNightSearchInput">Recherche globale</label><small class="muted">Atelier</small></div><div class="cvns-input"><input type="search" id="cvNightSearchInput" aria-label="Rechercher dans les dossiers" placeholder="Nom, plaque, téléphone, devis…" autocomplete="off"></div><div id="cvNightSearchResults" aria-live="polite"></div>';const hero=page.querySelector('.hero');if(hero)hero.after(section);else page.prepend(section);const input=section.querySelector('input');input.value=query;input.addEventListener('input',()=>{query=input.value;results(section)});input.addEventListener('keydown',e=>{if(e.key==='Escape'){query='';input.value='';results(section)}})}
  results(section);
 }
 function results(section){
  if(memberMode||!state)return;
  const root=section.querySelector('#cvNightSearchResults');if(!root)return;
  root.replaceChildren();
  if(query.trim().length<2)return;
  const rows=cvNightSearchRows(state,query);
  if(!rows.length){const p=document.createElement('p');p.className='cvns-empty';p.textContent='Aucun résultat dans les dossiers enregistrés.';root.appendChild(p);return}
  for(const r of rows){const btn=document.createElement('button');btn.type='button';btn.className='cvns-result';const span=document.createElement('span');span.className='cvns-text';const b=document.createElement('b');b.textContent=r.label;span.appendChild(b);if(r.subtitle){const small=document.createElement('small');small.textContent=r.subtitle;span.appendChild(small)}const tag=document.createElement('span');tag.className='cvns-tag';tag.textContent=r.kind;btn.append(span,tag);btn.addEventListener('click',()=>{if(memberMode||!state)return;const collection={clientView:'clients',prospectView:'prospects',apptEdit:'appts',quoteView:'quotes'}[r.action];if(!(state[collection]||[]).some(x=>x.id===r.id)){results(section);return}modal(r.action,r.id)});root.appendChild(btn)}
  if(rows.length===40){const p=document.createElement('p');p.className='cvns-empty';p.textContent='40 premiers résultats. Affine ta recherche si nécessaire.';root.appendChild(p)}
 }
 const prior=render;render=function(){prior();try{if(memberMode){document.getElementById('cvNightSearch')?.remove();query='';return}draw()}catch(error){console.warn('Recherche globale indisponible',error)}};
}
