// Bookmark Caddy [v3] - robust fallback, immediate categories, dedupe
(function(){
  'use strict';

  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  const DEFAULT_CATEGORIES = [
    "Tous",
    "YouTube",
    "OpenAI / AI",
    "3D / Creative",
    "SFX / VFX assets",
    "Code",
    "News",
    "Design",
    "Social",
    "Notes",
    "Images"
  ];

  // Quick banner helper (for fallback info)
  function banner(msg){
    const id = 'bclite-banner';
    let b = document.getElementById(id);
    if(!b){
      b = document.createElement('div');
      b.id = id;
      b.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;padding:10px 14px;border-radius:12px;background:rgba(255,200,0,.12);color:#ffd27d;border:1px solid rgba(255,200,0,.3);backdrop-filter:blur(8px);z-index:9999;font-size:13px;';
      document.body.appendChild(b);
    }
    b.textContent = msg;
    setTimeout(()=>{ b.remove(); }, 6000);
  }

  // Classification rules
  const RULES = [
    {cat:"YouTube", rx: /(youtube\.com|youtu\.be)/i},
    {cat:"OpenAI / AI", rx: /(openai\.com|chatgpt|anthropic|perplexity|huggingface|kaggle|paperswithcode|replicate\.com|langchain|modal\.com|replicate)/i},
    {cat:"3D / Creative", rx: /(blender|unrealengine|adobe|mixamo|sketchfab|polyhaven|artstation|behance|kitsu|pixabay|unsplash|dribbble|cgcookie|cgtrader|quixel|substance3d)/i},
    {cat:"SFX / VFX assets", rx: /(videvo|motionarray|footage|productioncrate|freesound\.org|videezy|soundsnap|lensdistortions|boombox)/i},
    {cat:"Code", rx: /(github|gitlab|bitbucket|stackoverflow|npmjs|deno|bun|codesandbox|codepen|regex101|mdn\.mozilla|w3schools|vitejs|nextjs|reactjs|vuejs|svelte)/i},
    {cat:"News", rx: /(bbc\.|cnn\.|lemonde\.|nytimes\.|reuters\.|apnews\.|aljazeera|guardian\.com|washingtonpost|theverge|wired\.com)/i},
    {cat:"Design", rx: /(dribbble|behance|brand|type|font|typography|figma|uicolors|uimovement|iconfinder|flaticon|lordicon|lottiefiles)/i},
    {cat:"Social", rx: /(twitter\.com|x\.com|instagram\.com|facebook\.com|tiktok\.com|reddit\.com|pinterest\.com)/i}
  ];

  function matchesShortcut(e, shortcutStr){
    if(!shortcutStr) return false;
    const want = shortcutStr.toLowerCase().replace(/\s+/g,'');
    const parts = want.split('+');
    const key = parts[parts.length-1];
    const needCtrl = parts.includes('ctrl') || parts.includes('control');
    const needShift = parts.includes('shift');
    const needAlt = parts.includes('alt') || parts.includes('option');
    const needMeta = parts.includes('meta') || parts.includes('cmd') || parts.includes('⌘') || parts.includes('win');
    const eventKey = (e.key || '').toLowerCase();
    return (eventKey === key) && (!!e.ctrlKey === needCtrl) && (!!e.shiftKey === needShift) && (!!e.altKey === needAlt) && (!!e.metaKey === needMeta);
  }

  // Utils
  function getDomain(u){ try{ return new URL(u).hostname.replace(/^www\./,''); }catch(e){ return ''; } }
  function isImageUrl(u){ return /\.(png|jpe?g|webp|gif|bmp|svg)(\?.*)?$/i.test(u); }
  function youtubeIdFromUrl(u){
    try{ const url=new URL(u); if(url.hostname.includes('youtube.com')) return url.searchParams.get('v'); if(url.hostname==='youtu.be') return url.pathname.slice(1); return null; }catch(e){ return null; }
  }
  function classify(url, title=''){ const str=`${url} ${title}`; for(const r of RULES){ if(r.rx.test(str)) return r.cat; } return "Tous"; }
  function guessTitleFromUrl(url){
    try{ const u=new URL(url); const path=u.pathname.split('/').filter(Boolean).pop()||u.hostname; return decodeURIComponent(path.replace(/[-_]/g,' ')).slice(0,80); }catch(e){ return (url||'').slice(0,80); }
  }
  function youtubeThumb(id){ return `https://img.youtube.com/vi/${id}/hqdefault.jpg`; }
  function faviconFor(url){ const d=getDomain(url); return `https://icons.duckduckgo.com/ip3/${d}.ico`; }
  function fmtDate(ts){ const d=new Date(ts); return d.toLocaleString(); }

  async function fetchYoutubeTitle(url){
    try{ const r=await fetch(`https://noembed.com/embed?url=${encodeURIComponent(url)}`); if(r.ok){ const j=await r.json(); if(j&&j.title) return j.title; } }catch(_){}
    try{ const r2=await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`); if(r2.ok){ const j2=await r2.json(); if(j2&&j2.title) return j2.title; } }catch(_){}
    return null;
  }

  // Storage (IDB + fallback)
  const DB_NAME='bclite'; const DB_VERSION=4; let db=null; let FALLBACK=false;
  function openDB(){ return new Promise((resolve)=>{
    let supported=false; try{ supported=!!window.indexedDB; }catch(_){ supported=false; }
    if(!supported){ FALLBACK=true; banner("Mode simplifié: IndexedDB indisponible → sauvegarde locale allégée (pas d'images)."); resolve(null); return; }
    const req=indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror=()=>{ FALLBACK=true; banner("IndexedDB bloqué → mode simplifié (pas d'images)."); resolve(null); };
    req.onsuccess=()=>{ db=req.result; resolve(db); };
    req.onupgradeneeded=()=>{
      const dbu=req.result;
      let store;
      if(!dbu.objectStoreNames.contains('items')){
        store=dbu.createObjectStore('items',{keyPath:'id'});
      }else{ store=req.transaction.objectStore('items'); }
      if(!store.indexNames.contains('by_url')) store.createIndex('by_url','url',{unique:false});
      if(!store.indexNames.contains('by_category')) store.createIndex('by_category','category',{unique:false});
      if(!store.indexNames.contains('by_created')) store.createIndex('by_created','createdAt',{unique:false});
      if(!store.indexNames.contains('by_pinned')) store.createIndex('by_pinned','pinned',{unique:false});
      if(!dbu.objectStoreNames.contains('settings')) dbu.createObjectStore('settings',{keyPath:'key'});
    };
  });}

  function tx(name, mode='readonly'){ return db.transaction(name, mode).objectStore(name); }
  function idb_getAllItems(){ return new Promise((res,rej)=>{ const out=[]; const r=tx('items').openCursor(); r.onerror=()=>rej(r.error); r.onsuccess=()=>{ const c=r.result; if(c){ out.push(c.value); c.continue(); }else res(out);} }); }
  function idb_putItem(obj){ return new Promise((res,rej)=>{ const r=tx('items','readwrite').put(obj); r.onsuccess=()=>res(obj); r.onerror=()=>rej(r.error); }); }
  function idb_deleteItem(id){ return new Promise((res,rej)=>{ const r=tx('items','readwrite').delete(id); r.onsuccess=()=>res(); r.onerror=()=>rej(r.error); }); }
  function idb_getByUrl(url){ return new Promise((res,rej)=>{ const r=tx('items').index('by_url').get(url); r.onsuccess=()=>res(r.result||null); r.onerror=()=>rej(r.error); }); }
  function idb_setSetting(k,v){ return new Promise((res,rej)=>{ const r=tx('settings','readwrite').put({key:k,value:v}); r.onsuccess=()=>res(v); r.onerror=()=>rej(r.error); }); }
  function idb_getSetting(k){ return new Promise((res,rej)=>{ const r=tx('settings').get(k); r.onsuccess=()=>res(r.result? r.result.value:null); r.onerror=()=>rej(r.error); }); }

  const LSK_ITEMS='bcl_v3_items'; const LSK_SETTINGS='bcl_v3_settings';
  function ls_readItems(){ try{ return JSON.parse(localStorage.getItem(LSK_ITEMS)||'[]'); }catch(_){ return []; } }
  function ls_writeItems(a){ localStorage.setItem(LSK_ITEMS, JSON.stringify(a)); }
  function ls_readSettings(){ try{ return JSON.parse(localStorage.getItem(LSK_SETTINGS)||'{}'); }catch(_){ return {}; } }
  function ls_writeSettings(o){ localStorage.setItem(LSK_SETTINGS, JSON.stringify(o)); }

  async function getAllItems(){ return FALLBACK ? ls_readItems() : await idb_getAllItems(); }
  async function putItem(obj){
    if(FALLBACK){ const a=ls_readItems(); const i=a.findIndex(x=>x.id===obj.id); if(i>=0)a[i]=obj; else a.push(obj); ls_writeItems(a); return obj; }
    return await idb_putItem(obj);
  }
  async function deleteItem(id){
    if(FALLBACK){ ls_writeItems(ls_readItems().filter(x=>x.id!==id)); return; }
    return await idb_deleteItem(id);
  }
  async function getByUrl(url){
    if(!url) return null;
    if(FALLBACK){ return ls_readItems().find(x=>x.url===url)||null; }
    return await idb_getByUrl(url);
  }
  async function setSetting(k,v){ if(FALLBACK){ const s=ls_readSettings(); s[k]=v; ls_writeSettings(s); return v; } return await idb_setSetting(k,v); }
  async function getSetting(k){ if(FALLBACK){ const s=ls_readSettings(); return (k in s)? s[k]:null; } return await idb_getSetting(k); }

  // State
  let state = {
    items: [], view:'grid', activeCategory:'Tous', search:'',
    categories: [...DEFAULT_CATEGORIES],
    overlayShortcut: 'Ctrl+Shift+B',
    retentionDays: 0
  };

  // Elements
  const catList=$('#categoryList'); const cardGrid=$('#cardGrid');
  const searchInput=$('#searchInput'); const clearSearchBtn=$('#clearSearchBtn');

  // Render categories immediately
  renderCategories();

  // Sidebar
  $('#btnQuickPanel').addEventListener('click', openOverlay);
  $('#openOverlayBtn').addEventListener('click', openOverlay);
  $('#addCategoryBtn').addEventListener('click', ()=>{
    const name=($('#newCategoryName').value||'').trim(); if(!name) return;
    if(!state.categories.includes(name)){ state.categories.push(name); renderCategories(); }
    $('#newCategoryName').value='';
  });

  // Header
  $('#addUrlBtn').addEventListener('click', ()=> showAddUrlForm());
  $('#addNoteBtn').addEventListener('click', ()=> showAddNoteForm());
  $('#toggleGridBtn').addEventListener('click', ()=>{ state.view= state.view==='grid'?'list':'grid'; document.body.dataset.view=state.view; render(); });
  $('#imageUploadInput').addEventListener('change', onImagesSelected);
  async function onImagesSelected(ev){
    if(FALLBACK){ alert("Images locales désactivées en mode simplifié."); ev.target.value=''; return; }
    const files=Array.from(ev.target.files||[]); if(!files.length) return;
    const chosen=prompt('Catégorie pour ces images (laisser vide = Images):','Images')||'Images';
    for(const f of files){
      const arr=await f.arrayBuffer();
      const blob=new Blob([arr],{type:f.type||'image/png'});
      const obj={ id:'image_'+Date.now()+'_'+Math.random().toString(36).slice(2,8), type:'image', title:f.name.replace(/\.[^.]+$/,''), category:chosen, createdAt:Date.now(), pinned:false, blob:blob, mime:f.type||'image/png' };
      await putItem(obj); await sleep(4);
    }
    await loadItems(); ev.target.value='';
  }

  searchInput.addEventListener('input', ()=>{ state.search=searchInput.value.toLowerCase(); render(); });
  clearSearchBtn.addEventListener('click', ()=>{ state.search=''; searchInput.value=''; render(); });

  // Import/Export
  $('#exportJsonBtn').addEventListener('click', async ()=>{
    const items = state.items.map(it => { if(it.type==='image'){ const c={...it}; delete c.blob; return c; } return it; });
    const payload={items, categories:state.categories, ts:Date.now(), note:"Images locales non incluses."};
    const blob=new Blob([JSON.stringify(payload,null,2)], {type:'application/json'});
    const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='bookmark_caddy_export_v3.json'; a.click();
  });
  $('#importJsonFile').addEventListener('change', async ev=>{
    const f=ev.target.files[0]; if(!f) return;
    try{
      const txt=await f.text(); const j=JSON.parse(txt); const arr=Array.isArray(j)? j : (j.items||[]);
      let count=0;
      for(const it of arr){ if(it.type==='image') continue; await putItem(it); count++; }
      await loadItems(); alert(`Import: ${count} éléments (images locales ignorées).`);
    }catch(_){ alert('Fichier JSON invalide.'); }
    ev.target.value='';
  });
  $('#importBookmarksHtml').addEventListener('change', async ev=>{
    const f=ev.target.files[0]; if(!f) return;
    const html=await f.text(); const temp=document.createElement('div'); temp.innerHTML=html;
    const links=Array.from(temp.querySelectorAll('a[href]')); let count=0;
    for(const a of links){
      const url=a.getAttribute('href'); if(!/^https?:/i.test(url)) continue;
      let title=(a.textContent||'').trim();
      const yid=youtubeIdFromUrl(url);
      if(yid && !title){ const t = await fetchYoutubeTitle(url); title = t || guessTitleFromUrl(url); }
      const exist=await getByUrl(url); if(exist) continue;
      const cat=classify(url, title);
      const obj={ id:'link_'+Date.now()+'_'+Math.random().toString(36).slice(2,8), type:'link', url, title: title||guessTitleFromUrl(url), category:cat, createdAt:Date.now(), domain:getDomain(url), pinned:false };
      await enrichThumb(obj); await putItem(obj); count++; await sleep(3);
    }
    await loadItems(); alert(`Import favoris: ${count} liens.`); ev.target.value='';
  });

  // Settings
  const overlayShortcutInput=$('#overlayShortcut');
  const retentionDaysInput=$('#retentionDays');
  $('#purgeBtn').addEventListener('click', async ()=>{
    const days=parseInt(retentionDaysInput.value||'0',10); if(!days||days<=0){ alert("Définissez un nombre de jours > 0"); return; }
    const cutoff=Date.now()-days*24*3600*1000; let changed=0;
    for(const it of state.items){
      if(it.lastThumbAt && it.lastThumbAt<cutoff){ delete it.thumb; delete it.lastThumbAt; await putItem(it); changed++; }
    }
    await loadItems(); alert(`Purge: ${changed} vignettes supprimées.`);
  });

  // Overlay
  const overlay=$('#overlay');
  $('#closeOverlayBtn').addEventListener('click', closeOverlay);
  $('#qpPasteBtn').addEventListener('click', async ()=>{
    try{ const t=await navigator.clipboard.readText(); showAddUrlForm(t,true); }catch(_){ showOverlayForm(info("Collez (Ctrl+V) dans le champ URL.")); showAddUrlForm('',true); }
  });
  $('#qpManualBtn').addEventListener('click', ()=> showAddUrlForm('',true));
  $('#qpNoteBtn').addEventListener('click', ()=> showAddNoteForm(true));

  function openOverlay(){ overlay.classList.remove('hidden'); }
  function closeOverlay(){ overlay.classList.add('hidden'); $('#qpForm').innerHTML=''; }
  function showOverlayForm(node){ const zone=$('#qpForm'); zone.classList.remove('hide'); zone.innerHTML=''; zone.appendChild(node); }
  function info(msg){ const d=document.createElement('div'); d.className='stack gap8'; d.innerHTML=`<small>${msg}</small>`; return d; }

  // Forms
  function formAddUrl(defaultUrl='', inOverlay=false){
    const wrap=document.createElement('div'); wrap.className='stack gap6';
    wrap.innerHTML=`
      <input id="urlInput" placeholder="https://…">
      <div class="row gap6">
        <input id="titleInput" placeholder="Titre (auto si YouTube)">
        <button id="autoTitleBtn" class="btn sm">Auto titre</button>
      </div>
      <div class="row gap6">
        <select id="catSelect"></select>
        <label class="row gap6"><input type="checkbox" id="autoTitleIfYT" checked> Auto-titre YouTube</label>
      </div>
      <div class="row gap6">
        <button id="saveUrlBtn" class="btn primary">Enregistrer</button>
        <button id="cancelBtn" class="btn">Annuler</button>
      </div>`;
    const sel=wrap.querySelector('#catSelect');
    for(const c of state.categories){ const o=document.createElement('option'); o.value=c; o.textContent=c; sel.appendChild(o); }
    const urlEl=wrap.querySelector('#urlInput'); const titleEl=wrap.querySelector('#titleInput'); const autoBox=wrap.querySelector('#autoTitleIfYT');
    urlEl.value=defaultUrl||'';
    wrap.querySelector('#autoTitleBtn').addEventListener('click', async ()=>{
      const u=(urlEl.value||'').trim(); if(!u) return alert('Saisissez une URL');
      const yid=youtubeIdFromUrl(u); if(!yid) return alert("Pas un lien YouTube");
      const t=await fetchYoutubeTitle(u); if(t) titleEl.value=t; else alert('Auto-titre indisponible (réseau/CORS).');
    });
    wrap.querySelector('#saveUrlBtn').addEventListener('click', async ()=>{
      const url=(urlEl.value||'').trim(); if(!/^https?:\/\//i.test(url)) return alert('URL invalide (http/https requis)');
      let title=(titleEl.value||'').trim();
      const yid=youtubeIdFromUrl(url); if(yid && autoBox.checked && !title){ const t=await fetchYoutubeTitle(url); if(t) title=t; }
      if(!title) title=guessTitleFromUrl(url);
      let category=sel.value || classify(url, title);
      const exist=await getByUrl(url);
      if(exist){
        // update existing (title/category), keep createdAt, domain, pinned
        exist.title=title; exist.category=category||exist.category;
        await putItem(exist);
      }else{
        const obj={ id:'link_'+Date.now()+'_'+Math.random().toString(36).slice(2,8), type:'link', url, title, category, createdAt:Date.now(), domain:getDomain(url), pinned:false };
        await enrichThumb(obj); await putItem(obj);
      }
      await loadItems(); if(inOverlay) closeOverlay();
    });
    wrap.querySelector('#cancelBtn').addEventListener('click', ()=>{ if(inOverlay) closeOverlay(); else wrap.remove(); });
    urlEl.addEventListener('input', ()=>{ const u=urlEl.value.trim(); sel.value=classify(u); });
    return wrap;
  }
  function formAddNote(inOverlay=false, existing=null){
    const w=document.createElement('div'); w.className='stack gap6';
    const title=existing? (existing.title||'') : ''; const body=existing? (existing.note||''):'';
    w.innerHTML=`
      <input id="noteTitle" placeholder="Titre de la note" value="${(title||'').replace(/"/g,'&quot;')}">
      <textarea id="noteBody" placeholder="Contenu de la note…">${(body||'').replace(/</g,'&lt;')}</textarea>
      <div class="row gap6">
        <button id="saveNoteBtn" class="btn primary">${existing?'Mettre à jour':'Enregistrer'}</button>
        <button id="cancelBtn" class="btn">Annuler</button>
      </div>`;
    w.querySelector('#saveNoteBtn').addEventListener('click', async ()=>{
      const t=(w.querySelector('#noteTitle').value||'').trim()||'Sans titre';
      const b=(w.querySelector('#noteBody').value||'').trim();
      if(existing){ existing.title=t; existing.note=b; await putItem(existing); }
      else{ const obj={ id:'note_'+Date.now()+'_'+Math.random().toString(36).slice(2,8), type:'note', title:t, note:b, category:'Notes', createdAt:Date.now(), pinned:false }; await putItem(obj); }
      await loadItems(); if(inOverlay) closeOverlay();
    });
    w.querySelector('#cancelBtn').addEventListener('click', ()=>{ if(inOverlay) closeOverlay(); else w.remove(); });
    return w;
  }
  function showAddUrlForm(defaultUrl='', inOverlay=false){
    const form=formAddUrl(defaultUrl,inOverlay);
    if(inOverlay){ showOverlayForm(form); }
    else{ const c=document.createElement('div'); c.className='glass'; c.style.margin='10px'; c.style.padding='10px'; c.appendChild(form); document.body.prepend(c); }
  }
  function showAddNoteForm(inOverlay=false){
    const form=formAddNote(inOverlay);
    if(inOverlay){ showOverlayForm(form); }
    else{ const c=document.createElement('div'); c.className='glass'; c.style.margin='10px'; c.style.padding='10px'; c.appendChild(form); document.body.prepend(c); }
  }

  async function enrichThumb(obj){
    if(obj.type!=='link') return;
    const yid=youtubeIdFromUrl(obj.url||''); if(yid){ obj.thumb=youtubeThumb(yid); obj.lastThumbAt=Date.now(); return; }
    if(isImageUrl(obj.url||'')){ obj.thumb=obj.url; obj.lastThumbAt=Date.now(); return; }
  }

  function renderCategories(){
    if(!catList) return;
    catList.innerHTML='';
    const counts={};
    for(const it of (state.items||[])){
      const c = it.type==='note' ? 'Notes' : (it.type==='image' ? (it.category||'Images') : (it.category||'Tous'));
      counts[c]=(counts[c]||0)+1; counts['Tous']=(counts['Tous']||0)+1;
    }
    const cats = new Set(['Tous', ...state.categories.filter(c=>c!=='Tous')]);
    for(const c of cats){
      const li=document.createElement('li'); li.className=(c===state.activeCategory)?'active':'';
      li.innerHTML=`<span>${c}</span><span class="count">${counts[c]||0}</span>`;
      li.addEventListener('click', ()=>{ state.activeCategory=c; render(); });
      catList.appendChild(li);
    }
  }

  function objUrl(bl){ try{ return URL.createObjectURL(bl); }catch(_){ return null; } }
  function makeCategoryEditable(chip, item){
    chip.addEventListener('click', async ()=>{
      const sel=document.createElement('select');
      for(const c of state.categories){ const o=document.createElement('option'); o.value=c; o.textContent=c; sel.appendChild(o); }
      sel.value=item.category || (item.type==='note'?'Notes': (item.type==='image'?'Images':'Tous'));
      chip.replaceWith(sel); sel.focus();
      sel.addEventListener('change', async ()=>{ item.category=sel.value; await putItem(item); await loadItems(); });
      sel.addEventListener('blur', ()=>{ render(); });
    });
  }

  function render(){
    renderCategories();
    cardGrid.innerHTML='';
    const tLink=$('#cardTemplate'); const tNote=$('#noteTemplate'); const tImg=$('#imageTemplate');

    let items=(state.items||[]).slice();
    if(state.activeCategory && state.activeCategory!=='Tous'){
      items=items.filter(it=>{
        if(it.type==='note') return state.activeCategory==='Notes';
        const cat = (it.type==='image' ? (it.category||'Images') : (it.category||'Tous'));
        return cat===state.activeCategory;
      });
    }
    if(state.search){
      const q=state.search; items=items.filter(it=>(`${it.title||''} ${it.domain||''} ${it.category||''} ${it.note||''}`).toLowerCase().includes(q));
    }
    items.sort((a,b)=> (b.pinned - a.pinned) || (b.createdAt - a.createdAt));
    document.body.dataset.view=state.view; if(state.view==='list') cardGrid.style.gridTemplateColumns='1fr'; else cardGrid.style.removeProperty('grid-template-columns');

    for(const it of items){
      let el;
      if(it.type==='note'){
        el=tNote.content.firstElementChild.cloneNode(true);
        el.querySelector('.title').textContent=it.title||'Sans titre';
        el.querySelector('.note-body').textContent=it.note||'';
      }else if(it.type==='image'){
        el=tImg.content.firstElementChild.cloneNode(true);
        el.querySelector('.title').textContent=it.title||'Image';
        const im=el.querySelector('.thumb'); if(it.blob){ const u=objUrl(it.blob); if(u) im.src=u; }
      }else{
        el=tLink.content.firstElementChild.cloneNode(true);
        el.querySelector('.title').textContent=it.title||it.url||'';
        el.querySelector('.domain').textContent=it.domain||'';
        el.querySelector('.domain-small').textContent=it.domain||'';
        const img=el.querySelector('.thumb'); const fb=el.querySelector('.thumb-fallback');
        if(it.thumb){ img.src=it.thumb; img.onload=()=>{img.style.display='block'; fb.style.display='none';}; img.onerror=()=>{img.style.display='none'; fb.style.display='flex';}; }
        else{ img.style.display='none'; fb.style.display='flex'; el.querySelector('.favicon').src=faviconFor(it.url); }
        el.querySelector('.open').addEventListener('click', ()=> window.open(it.url,'_blank'));
      }
      const createdEl=el.querySelector('.createdAt'); if(createdEl) createdEl.textContent=fmtDate(it.createdAt);
      const catEl=el.querySelector('.category'); if(catEl){ catEl.textContent= it.category || (it.type==='note'?'Notes': (it.type==='image'?'Images':'Tous')); makeCategoryEditable(catEl,it); }
      const pinBtn=el.querySelector('.pin'); pinBtn && pinBtn.addEventListener('click', async ()=>{ it.pinned=!it.pinned; await putItem(it); await loadItems(); });
      const delBtn=el.querySelector('.del'); delBtn && delBtn.addEventListener('click', async ()=>{ if(confirm('Supprimer ?')){ await deleteItem(it.id); await loadItems(); } });
      const editBtn=el.querySelector('.edit'); if(editBtn){
        editBtn.addEventListener('click', async ()=>{
          if(it.type==='note'){
            const form=formAddNote(false,it); const c=document.createElement('div'); c.className='glass'; c.style.margin='10px'; c.style.padding='10px'; c.appendChild(form); document.body.prepend(c);
          }else if(it.type==='image'){
            const nt=prompt('Nouveau titre :', it.title||'Image'); if(nt!==null){ it.title=nt.trim()||it.title; await putItem(it); await loadItems(); }
          }else{
            const nt=prompt('Nouveau titre :', it.title||''); if(nt===null) return; it.title=(nt||'').trim()||it.title;
            const nc=prompt('Nouvelle catégorie :', it.category||'Tous'); if(nc!==null){ it.category=(nc||'').trim()||it.category; }
            await putItem(it); await loadItems();
          }
        });
      }
      cardGrid.appendChild(el);
    }
  }

  // Load/init
  async function loadItems(){
    state.items = await getAllItems();
    state.categories = (await getSetting('categories')) || [...DEFAULT_CATEGORIES];
    const sc = await getSetting('overlayShortcut'); state.overlayShortcut = sc || 'Ctrl+Shift+B';
    const rd = await getSetting('retentionDays'); state.retentionDays = Number.isFinite(rd)? rd : 0;
    $('#overlayShortcut').value = state.overlayShortcut; $('#retentionDays').value = state.retentionDays||0;
    render();
  }
  async function seed(){
    const seen = await getSetting('seeded_v3'); if(seen) return;
    const demo=[
      {url:'https://youtu.be/dQw4w9WgXcQ', title:'YouTube — exemple', category:'YouTube'},
      {url:'https://openai.com', title:'OpenAI', category:'OpenAI / AI'},
      {url:'https://github.com', title:'GitHub', category:'Code'}
    ];
    for(const d of demo){
      const exist=await getByUrl(d.url); if(exist) continue;
      const obj={ id:'link_'+Date.now()+'_'+Math.random().toString(36).slice(2,8), type:'link', url:d.url, title:d.title, category:d.category, createdAt:Date.now(), domain:getDomain(d.url), pinned:false };
      await enrichThumb(obj); await putItem(obj); await sleep(4);
    }
    await setSetting('categories', state.categories);
    await setSetting('seeded_v3', 1);
  }

  $('#overlayShortcut').addEventListener('change', async ()=>{ state.overlayShortcut=$('#overlayShortcut').value||'Ctrl+Shift+B'; await setSetting('overlayShortcut', state.overlayShortcut); });
  $('#retentionDays').addEventListener('change', async ()=>{ const v=parseInt($('#retentionDays').value||'0',10)||0; state.retentionDays=v; await setSetting('retentionDays', v); });
  window.addEventListener('keydown', (e)=>{ if(matchesShortcut(e, state.overlayShortcut)){ e.preventDefault(); openOverlay(); }});
  window.addEventListener('beforeunload', async ()=>{ await setSetting('categories', state.categories); });

  openDB().then(async ()=>{ await seed(); await loadItems(); }).catch(()=>{ FALLBACK=true; banner("Mode simplifié (fallback) activé."); seed().then(loadItems); });

})();