/* Custom Valley — raccourcis et accessibilité de navigation. */
function cvNightQuickCounts(snapshot,leads){
 const safe=a=>Array.isArray(a)?a:[];
 return {quotes:safe(snapshot?.quotes).filter(q=>['Brouillon','Envoyé','Relance','À confirmer'].includes(q.status)).length,stock:typeof cvNightStockRows==='function'?cvNightStockRows(snapshot).low:safe(snapshot?.stock).filter(x=>!x.archivedAt&&Number.isFinite(Number(x.qty))&&Number.isFinite(Number(x.min))&&Number(x.qty)<=Number(x.min)).length,leads:safe(leads).filter(l=>!['traite','archive'].includes(l.status)&&!['confirmed','cancelled'].includes(l.payload?._booking_status)).length};
}
function installCvNightNav(){
 const style=document.createElement('style');style.textContent=`
 #cvNightShortcuts{margin:12px 0 16px;color:var(--cv-ink,#191323)}
 #home .cv181-workspace[hidden]{display:none!important}
 #cvNightShortcuts h3{margin:0 0 8px;font-size:15px}
 #cvNightShortcuts .cvnq-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
 #cvNightShortcuts button{display:flex;align-items:center;text-align:left;gap:8px;min-width:0;min-height:51px;border-radius:12px;padding:8px 10px;color:inherit;background:var(--cv-card,#fff);border:1px solid rgba(147,93,222,.22)}
 #cvNightShortcuts button b{font-size:12px;line-height:1.25;overflow-wrap:anywhere;flex:1}
 #cvNightShortcuts button .cvnq-num{font-size:10px;font-weight:700;color:var(--cv-accent,#56249b);background:var(--cv-soft,#f0e9fa);padding:3px 6px;border-radius:12px;flex:none}
 #cvNightShortcuts button svg{width:18px;height:18px;flex:none;color:var(--cv-accent,#56249b)}
 #cvNightShortcuts button:focus-visible,#app .nav button:focus-visible,#home .cvnq-kpi:focus-visible{outline:2px solid #ad82fa;outline-offset:2px}
 #home .cvnq-kpi{cursor:pointer}
 #home .cvnq-kpi:hover{border-color:rgba(147,93,222,.6)}
 @media(min-width:680px){#cvNightShortcuts .cvnq-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
 @media(max-width:375px){#app .nav button{font-size:11px;letter-spacing:normal}#app .nav button span:not(#cv19NewRdvBadge){white-space:normal;overflow-wrap:anywhere;text-align:center}#app .nav button svg{width:16px;height:16px}}
 `;document.head.appendChild(style);
 const make=(tag,cls,t)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(t!==undefined)e.textContent=t;return e};
 function show(){
  if(memberMode||!state)return;const nav=document.querySelector('#app .nav');
  if(nav)for(const b of nav.querySelectorAll('button[data-p]')){if(b.classList.contains('on'))b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');b.type='button';}
  const page=document.getElementById('home');if(!page||!page.classList.contains('on'))return;
  let section=document.getElementById('cvNightShortcuts');
  if(!section){section=make('section');section.id='cvNightShortcuts';section.setAttribute('aria-label','Raccourcis gestion');const anchor=document.getElementById('cvNightWorkshop')||document.getElementById('cvNightSearch')||page.querySelector('.hero');if(anchor)anchor.after(section);else page.prepend(section)}
  const counts=cvNightQuickCounts(state,typeof siteLeads==='undefined'?[]:siteLeads);
  section.replaceChildren();section.appendChild(make('h3','','Gestion de l’atelier'));const grid=make('div','cvnq-grid');section.appendChild(grid);
  const defs=[['Devis','quotes',counts.quotes,()=>openMore('quotes'),'devis ouverts'],['Mails','gmail',null,()=>v17OpenContacts('gmail'),''],['Demandes du site','site',counts.leads,()=>openMore('siteleads'),'demandes à traiter'],['Stock','stock',counts.stock,()=>goPage('stock'),'articles à vérifier'],['Finances','finances',null,()=>openMore('finances'),''],['Modifier le site','siteconfig',null,()=>openMore('siteconnect'),'']];
  const paths={quotes:'M6 3h8l4 4v14H6z M14 3v5h5 M9 12h6 M9 16h6',gmail:'M3 5h18v14H3z M3 6l9 7 9-7',site:'M3 4h18v16H3z M3 8h18 M6 6h1 M9 6h1',stock:'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10',finances:'M4 19V5 M4 19h16 M8 16v-4 M12 16V9 M16 16V6 M20 16v-6',siteconfig:'M4 5h16v14H4z M4 9h16 M8 7h1 M11 7h1 M10 15l2 2 4-5'};
  for(const [label,key,count,action,desc] of defs){const b=make('button');b.type='button';const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',paths[key]);svg.appendChild(path);b.append(svg,make('b','',label));if(count!==null){b.appendChild(make('span','cvnq-num',String(count)));b.setAttribute('aria-label',label+', '+count+' '+desc)}b.addEventListener('click',()=>{if(!memberMode&&state)action()});grid.appendChild(b)}
  const legacy=page.querySelector('.cv181-workspace');if(legacy){const actions=[...legacy.querySelectorAll('button')].map(b=>b.getAttribute('onclick'));const known=["openMore('gmail')","openMore('quotes')","openMore('finances')","openMore('siteleads')","openMore('siteconnect')"];if(actions.length&&actions.every(x=>known.includes(x)))legacy.hidden=true;}
  for(const [id,action,label] of [['v17Ca',()=>openMore('finances'),'Voir les encaissements'],['v17Due',()=>openMore('finances'),'Voir les paiements dus'],['v17Today',()=>goPage('planning'),'Voir le planning']]){const kpi=document.getElementById(id)?.closest('.card');if(!kpi||kpi.dataset.cvnqBound)continue;kpi.dataset.cvnqBound='1';kpi.classList.add('cvnq-kpi');kpi.tabIndex=0;kpi.setAttribute('role','button');kpi.setAttribute('aria-label',label);kpi.addEventListener('click',()=>{if(!memberMode&&state)action()});kpi.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!memberMode&&state)action()}})}
 }
 const prior=render;render=function(){prior();try{if(memberMode){document.getElementById('cvNightShortcuts')?.remove();const legacy=document.querySelector('#home .cv181-workspace');if(legacy)legacy.hidden=false;return}show()}catch(e){console.warn('Raccourcis indisponibles',e)}};
}
