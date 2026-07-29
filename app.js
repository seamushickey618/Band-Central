// ---------- Supabase connection ----------
// The database host/user/password are NOT valid browser API credentials.
// Use the project's publishable key (or legacy anon key) from Supabase:
// Project Settings -> API Keys. The key is stored only in this browser.
const SUPABASE_PROJECT_REF = 'mvfrulwessdepnpcnglp';
const SUPABASE_URL = `https://${SUPABASE_PROJECT_REF}.supabase.co`;
const SUPABASE_KEY_STORAGE = `band-central:${SUPABASE_PROJECT_REF}:publishable-key`;

function legacyJwtProjectRef(key) {
  try {
    if (!key || key.split('.').length !== 3) return null;
    const payload = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '='))).ref || null;
  } catch (_) {
    return null;
  }
}

function getSupabaseKey() {
  let key = (localStorage.getItem(SUPABASE_KEY_STORAGE) || '').trim();
  const embeddedWrongKey = localStorage.getItem('band-central:supabase-key');
  if (embeddedWrongKey) localStorage.removeItem('band-central:supabase-key');

  const legacyRef = legacyJwtProjectRef(key);
  if (legacyRef && legacyRef !== SUPABASE_PROJECT_REF) {
    localStorage.removeItem(SUPABASE_KEY_STORAGE);
    key = '';
  }

  if (!key) {
    key = (window.prompt(
      'Band Central needs the Supabase publishable key for project mvfrulwessdepnpcnglp.\n\n' +
      'Copy it from Supabase Dashboard -> Project Settings -> API Keys, then paste it here:'
    ) || '').trim();

    const enteredLegacyRef = legacyJwtProjectRef(key);
    if (enteredLegacyRef && enteredLegacyRef !== SUPABASE_PROJECT_REF) {
      window.alert(`That key belongs to ${enteredLegacyRef}, not ${SUPABASE_PROJECT_REF}. Reload and paste the correct key.`);
      key = '';
    }
    if (key) localStorage.setItem(SUPABASE_KEY_STORAGE, key);
  }

  if (!key) {
    throw new Error('Missing Supabase publishable key for project mvfrulwessdepnpcnglp. Reload the page and paste the correct key.');
  }
  return key;
}

const SUPABASE_KEY = getSupabaseKey();
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let state = { todos: [], shows: [], transactions: [], links: [], setlist: [], setlists: [], setlistItems: [], structures: [], structureColumns: [], structureRows: [], tabs: [], practices: [], events: [], documents: [], inventory: [], contacts: [], inventorySheets: [], inventorySheetItems: [] };
const FILES_BUCKET = 'band-files';

const GEAR_ITEMS = ['HiWatt Head & Cab','JC 60','JC 40','Carr Belray','Bass Amp','Drum Kit','Kick Pedal','Throne','Snare','Cymbals'];

const INVENTORY_CATEGORIES = ['Drum','Guitar','Cymbal','Bass','Pedal','Pedalboard','Interface','Preamp','Speaker','Amp','Microphone','Headphones','Cables','Patchbay','Power Supply','Computer','DAW','VST Instrument','Plugin','Monitoring','Keyboard','Mic Stand (count)','Drum Hardware','Case','Other'];

function inventoryFromRow(r){
  return { id:r.id, item:r.item, category:r.category||'Other', owner:r.owner, photoPath:r.photo_path, photoMime:r.photo_mime,
           serialNumber:r.serial_number, value:r.value, sortOrder:r.sort_order||0 };
}
function inventorySheetFromRow(r){
  return { id:r.id, name:r.name, sortOrder:r.sort_order||0 };
}
function inventorySheetItemFromRow(r){
  return { id:r.id, sheetId:r.sheet_id, inventoryId:r.inventory_id };
}
function contactFromRow(r){
  return { id:r.id, name:r.name, email:r.email, phone:r.phone, role:r.role, instagram:r.instagram, website:r.website, sortOrder:r.sort_order||0 };
}

function gearFromJson(g){
  g = g || {};
  return { items: Array.isArray(g.items) ? g.items : [], guitarCount: g.guitarCount!=null ? g.guitarCount : null, other: g.other || '' };
}
function gearSummary(gear){
  if(!gear) return '';
  const parts = [...(gear.items||[])];
  if(gear.guitarCount!=null && gear.guitarCount!=='') parts.push('Guitar Count: '+gear.guitarCount);
  if(gear.other) parts.push(gear.other);
  return parts.join(', ');
}
function gearFieldsHtml(prefix, gear){
  gear = gearFromJson(gear);
  return `
    <div class="fc-field">
      <label>Gear to bring</label>
      <div class="fc-gear-grid">
        ${GEAR_ITEMS.map((item,i)=>`
          <label class="fc-gear-check">
            <input type="checkbox" id="${prefix}-gear-${i}" value="${escapeHtml(item)}" ${gear.items.includes(item)?'checked':''}/>
            ${escapeHtml(item)}
          </label>
        `).join('')}
      </div>
      <div class="fc-form-grid" style="margin-top:10px;">
        <div class="fc-field"><label>Guitar Count</label><input type="number" step="1" min="0" id="${prefix}-gear-guitars" value="${gear.guitarCount!=null?gear.guitarCount:''}"/></div>
        <div class="fc-field"><label>Other</label><input id="${prefix}-gear-other" placeholder="Anything else…" value="${escapeHtml(gear.other||'')}"/></div>
      </div>
    </div>
  `;
}
function readGearFromForm(prefix, modal){
  const items = GEAR_ITEMS.filter((item,i)=> modal.querySelector(`#${prefix}-gear-${i}`).checked);
  const guitarRaw = modal.querySelector(`#${prefix}-gear-guitars`).value;
  const other = modal.querySelector(`#${prefix}-gear-other`).value.trim();
  return { items, guitarCount: guitarRaw!=='' ? Number(guitarRaw) : null, other: other || '' };
}
const statusBar = document.getElementById('status-bar');

function setStatus(msg, isError){
  statusBar.textContent = msg;
  statusBar.style.color = isError ? 'var(--red)' : 'var(--ink-soft)';
}

// ---------- helpers ----------
function fmtMoney(n){
  const v = Number(n)||0;
  const sign = v < 0 ? '-' : '';
  return sign + '$' + Math.abs(v).toLocaleString(undefined,{minimumFractionDigits:0, maximumFractionDigits:2});
}
function fmtDate(iso){
  if(!iso) return '—';
  const d = new Date(iso + 'T12:00:00');
  if(isNaN(d)) return iso;
  return d.toLocaleDateString('en-US',{month:'short', day:'numeric', year:'numeric'});
}
function fmtDateShort(iso){
  if(!iso) return '—';
  const d = new Date(iso + 'T12:00:00');
  if(isNaN(d)) return iso;
  return d.toLocaleDateString('en-US',{month:'short', year:'2-digit'});
}
function todayISO(){ return new Date().toISOString().slice(0,10); }
function escapeHtml(s){
  const d = document.createElement('div');
  d.textContent = s==null?'':String(s);
  return d.innerHTML;
}

// ---------- row <-> app field mapping ----------
function showFromRow(r){
  return { id:r.id, date:r.show_date, dateLabel:r.date_label, venue:r.venue, city:r.city,
           bill:r.bill||[], promoter:r.promoter, payout:r.payout, capacity:r.capacity, lineup:r.lineup,
           soldOut: !!r.sold_out, gear: gearFromJson(r.gear) };
}
function txnFromRow(r){
  return { id:r.id, date:r.txn_date, item:r.item, amount:Number(r.amount), category:r.category };
}
function linkFromRow(r){
  return { id:r.id, label:r.label, url:r.url, group:r.group_name };
}
function todoFromRow(r){
  return { id:r.id, text:r.text, done:r.done, sortOrder:r.sort_order||0,
           priority:r.priority||'medium', timeSensitive:!!r.time_sensitive, description:r.description||'' };
}
function setlistFromRow(r){
  return { id:r.id, name:r.name, musician1:r.musician1_tuning, musician2:r.musician2_tuning, musician3:r.musician3_tuning,
           musician4:r.musician4_tuning, key:r.song_key, bpm:r.bpm, status:r.status||'demo', demoLink:r.demo_link,
           structureId:r.structure_id, audioPath:r.audio_path, audioMime:r.audio_mime,
           audioMarkers: Array.isArray(r.audio_markers) ? r.audio_markers : [], sortOrder:r.sort_order,
           isrc:r.isrc, upc:r.upc, releaseDate:r.release_date, audioDurationSeconds:r.audio_duration_seconds };
}
function setlistDefFromRow(r){
  return { id:r.id, name:r.name, sortOrder:r.sort_order };
}
function setlistItemFromRow(r){
  return { id:r.id, setlistId:r.setlist_id, songId:r.song_id, sortOrder:r.sort_order };
}
function structureFromRow(r){
  return { id:r.id, title:r.title, lyrics:r.content||'' };
}
function structureColumnFromRow(r){
  return { id:r.id, songId:r.song_id, name:r.name||'', sortOrder:r.sort_order };
}
function structureRowFromRow(r){
  return { id:r.id, songId:r.song_id, cells: r.cells||{}, sortOrder:r.sort_order };
}
function tabFromRow(r){
  return { id:r.id, songId:r.song_id, name:r.name, content:r.content||'', sortOrder:r.sort_order };
}
function practiceFromRow(r){
  return { id:r.id, date:r.practice_date, time:r.practice_time, location:r.location, gear: gearFromJson(r.gear) };
}
function eventFromRow(r){
  return { id:r.id, name:r.name, date:r.event_date, time:r.event_time, location:r.location, gear: gearFromJson(r.gear) };
}
function documentFromRow(r){
  return { id:r.id, name:r.name, date:r.doc_date, filePath:r.file_path, fileName:r.file_name, mimeType:r.mime_type, fileSize:r.file_size };
}

// ---------- data loading ----------
async function loadAll(){
  setStatus('loading data…');
  const [todosRes, showsRes, txnsRes, linksRes, setlistRes, setlistsRes, setlistItemsRes, structuresRes, structureColumnsRes, structureRowsRes, tabsRes, practicesRes, eventsRes, documentsRes, inventoryRes, contactsRes, sheetsRes, sheetItemsRes] = await Promise.all([
    sb.from('todos').select('*').eq('band_id', currentBandId).order('sort_order', {ascending:true}),
    sb.from('shows').select('*').eq('band_id', currentBandId),
    sb.from('transactions').select('*').eq('band_id', currentBandId),
    sb.from('links').select('*').eq('band_id', currentBandId).order('created_at', {ascending:true}),
    sb.from('setlist_songs').select('*').eq('band_id', currentBandId).order('sort_order', {ascending:true}),
    sb.from('setlists').select('*').eq('band_id', currentBandId).order('sort_order', {ascending:true}),
    sb.from('setlist_items').select('*').eq('band_id', currentBandId).order('sort_order', {ascending:true}),
    sb.from('song_structures').select('*').eq('band_id', currentBandId).order('created_at', {ascending:true}),
    sb.from('song_structure_columns').select('*').eq('band_id', currentBandId).order('sort_order', {ascending:true}),
    sb.from('song_structure_rows').select('*').eq('band_id', currentBandId).order('sort_order', {ascending:true}),
    sb.from('song_tabs').select('*').eq('band_id', currentBandId).order('sort_order', {ascending:true}),
    sb.from('practices').select('*').eq('band_id', currentBandId),
    sb.from('events').select('*').eq('band_id', currentBandId),
    sb.from('documents').select('*').eq('band_id', currentBandId).order('created_at', {ascending:false}),
    sb.from('inventory').select('*').eq('band_id', currentBandId).order('sort_order', {ascending:true}),
    sb.from('contacts').select('*').eq('band_id', currentBandId).order('sort_order', {ascending:true}),
    sb.from('inventory_sheets').select('*').eq('band_id', currentBandId).order('sort_order', {ascending:true}),
    sb.from('inventory_sheet_items').select('*').eq('band_id', currentBandId),
  ]);
  if(todosRes.error || showsRes.error || txnsRes.error || linksRes.error || setlistRes.error || setlistsRes.error || setlistItemsRes.error || structuresRes.error || structureColumnsRes.error || structureRowsRes.error || tabsRes.error || practicesRes.error || eventsRes.error || documentsRes.error || inventoryRes.error || contactsRes.error || sheetsRes.error || sheetItemsRes.error){
    console.error(todosRes.error, showsRes.error, txnsRes.error, linksRes.error, setlistRes.error, setlistsRes.error, setlistItemsRes.error, structuresRes.error, structureColumnsRes.error, structureRowsRes.error, tabsRes.error, practicesRes.error, eventsRes.error, documentsRes.error, inventoryRes.error, contactsRes.error, sheetsRes.error, sheetItemsRes.error);
    setStatus('Could not load data — check your Supabase connection.', true);
    return;
  }
  state.todos = todosRes.data.map(todoFromRow);
  state.shows = showsRes.data.map(showFromRow);
  state.transactions = txnsRes.data.map(txnFromRow);
  state.links = linksRes.data.map(linkFromRow);
  state.setlist = setlistRes.data.map(setlistFromRow);
  state.setlists = setlistsRes.data.map(setlistDefFromRow);
  state.setlistItems = setlistItemsRes.data.map(setlistItemFromRow);
  state.structures = structuresRes.data.map(structureFromRow);
  state.structureColumns = structureColumnsRes.data.map(structureColumnFromRow);
  state.structureRows = structureRowsRes.data.map(structureRowFromRow);
  state.tabs = tabsRes.data.map(tabFromRow);
  state.practices = practicesRes.data.map(practiceFromRow);
  state.events = eventsRes.data.map(eventFromRow);
  state.documents = documentsRes.data.map(documentFromRow);
  state.inventory = inventoryRes.data.map(inventoryFromRow);
  state.contacts = contactsRes.data.map(contactFromRow);
  state.inventorySheets = sheetsRes.data.map(inventorySheetFromRow);
  state.inventorySheetItems = sheetItemsRes.data.map(inventorySheetItemFromRow);
  setStatus('synced · ' + new Date().toLocaleTimeString());
  renderAll();
}

function renderAll(){
  renderTodos();
  renderLinks();
  renderShows();
  renderFinances();
  renderHomeBandFund();
  renderSetlist();
  renderPractices();
  renderEvents();
  renderHomeUpcomingShows();
  renderDocuments();
  renderInventoryTab();
  renderContacts();
  refreshStructureViews();
}

// ---------- tabs ----------
function activateTab(tabId){
  document.querySelectorAll('.fc-nav button').forEach(b=>b.classList.remove('active'));
  document.querySelectorAll('.fc-tab').forEach(t=>t.classList.remove('active'));
  const navBtn = document.querySelector(`.fc-nav button[data-tab="${tabId}"]`);
  if(navBtn){
    navBtn.classList.add('active');
  } else {
    const homeBtn = document.querySelector('.fc-nav button[data-tab="home"]');
    if(homeBtn) homeBtn.classList.add('active');
  }
  const el = document.getElementById('tab-'+tabId);
  if(el) el.classList.add('active');
  window.scrollTo(0,0);
}

function setupTabs(){
  document.querySelectorAll('.fc-nav button').forEach(btn=>{
    btn.addEventListener('click', ()=>activateTab(btn.dataset.tab));
  });
  const pastShowsLink = document.getElementById('past-shows-link');
  if(pastShowsLink) pastShowsLink.addEventListener('click', e=>{ e.preventDefault(); activateTab('past-shows'); });
  const cashflowLink = document.getElementById('cashflow-link');
  if(cashflowLink) cashflowLink.addEventListener('click', e=>{ e.preventDefault(); activateTab('cashflow'); });
  document.querySelectorAll('.back-link[data-back-to]').forEach(link=>{
    link.addEventListener('click', e=>{ e.preventDefault(); activateTab(link.dataset.backTo); });
  });
}

// ---------- todos ----------
let draggedTodoId = null;
const PRIORITY_LABELS = {high:'High', medium:'Med', low:'Low'};

function renderTodos(){
  const list = document.getElementById('todo-list');
  const sorted = [...state.todos].sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
  if(sorted.length===0){
    list.innerHTML = '<div class="fc-empty">Nothing on the list. Add something below.</div>';
    return;
  }
  list.innerHTML = sorted.map(t=>`
    <div class="fc-todo-item ${t.done?'done':''}" data-id="${t.id}" draggable="true">
      <span class="fc-todo-handle" title="Drag to reorder">⠿</span>
      <input type="checkbox" ${t.done?'checked':''} class="todo-check" />
      <div class="fc-todo-body">
        <div class="fc-todo-toprow">
          <span class="fc-todo-text">${escapeHtml(t.text)}</span>
          <span class="fc-priority-tag priority-${t.priority}">${PRIORITY_LABELS[t.priority]||'Med'}</span>
          ${ t.timeSensitive ? '<span class="fc-time-sensitive-tag" title="Time sensitive">⏱</span>' : '' }
        </div>
        ${ t.description ? `<div class="fc-todo-desc">${escapeHtml(t.description)}</div>` : '' }
      </div>
      <button class="fc-icon-btn edit todo-edit" title="Edit">✎</button>
      <button class="fc-icon-btn danger todo-del" title="Remove">✕</button>
    </div>
  `).join('');

  list.querySelectorAll('.fc-todo-item').forEach(el=>{
    el.addEventListener('dragstart', e=>{
      draggedTodoId = el.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      el.classList.add('dragging');
    });
    el.addEventListener('dragend', ()=>{
      draggedTodoId = null;
      list.querySelectorAll('.fc-todo-item').forEach(x=>x.classList.remove('dragging','drag-over'));
    });
    el.addEventListener('dragover', e=>{
      e.preventDefault();
      if(el.dataset.id === draggedTodoId) return;
      el.classList.add('drag-over');
    });
    el.addEventListener('dragleave', ()=>{ el.classList.remove('drag-over'); });
    el.addEventListener('drop', async e=>{
      e.preventDefault();
      el.classList.remove('drag-over');
      const targetId = el.dataset.id;
      if(!draggedTodoId || draggedTodoId === targetId) return;
      reorderTodos(draggedTodoId, targetId);
    });
  });
  list.querySelectorAll('.todo-check').forEach(cb=>{
    cb.addEventListener('change', async (e)=>{
      const id = e.target.closest('.fc-todo-item').dataset.id;
      const done = e.target.checked;
      const t = state.todos.find(x=>x.id===id); const prev = t.done; t.done = done;
      renderTodos();
      const {error} = await sb.from('todos').update({done}).eq('id', id);
      if(error){ console.error(error); t.done = prev; renderTodos(); setStatus('Failed to save: '+error.message, true); }
    });
  });
  list.querySelectorAll('.todo-del').forEach(btn=>{
    btn.addEventListener('click', async (e)=>{
      const id = e.target.closest('.fc-todo-item').dataset.id;
      const removed = state.todos.find(x=>x.id===id);
      state.todos = state.todos.filter(x=>x.id!==id);
      renderTodos();
      const {error} = await sb.from('todos').delete().eq('id', id);
      if(error){ console.error(error); state.todos.push(removed); renderTodos(); setStatus('Failed to delete: '+error.message, true); }
    });
  });
  list.querySelectorAll('.todo-edit').forEach(btn=>{
    btn.addEventListener('click', (e)=>{
      const id = e.target.closest('.fc-todo-item').dataset.id;
      openTodoModal(state.todos.find(x=>x.id===id));
    });
  });
}

function openTodoModal(existing){
  const modal = openModal(`
    <h3>Edit task</h3>
    <div class="fc-field"><label>Task</label><input id="td-text" value="${escapeHtml(existing.text)}"/></div>
    <div class="fc-form-grid">
      <div class="fc-field">
        <label>Priority</label>
        <select id="td-priority">
          <option value="high" ${existing.priority==='high'?'selected':''}>High</option>
          <option value="medium" ${existing.priority==='medium'?'selected':''}>Medium</option>
          <option value="low" ${existing.priority==='low'?'selected':''}>Low</option>
        </select>
      </div>
      <div class="fc-field" style="display:flex; align-items:center; gap:8px; margin-top:18px;">
        <input type="checkbox" id="td-time-sensitive" style="width:auto;" ${existing.timeSensitive?'checked':''}/>
        <label style="margin:0;">Time sensitive</label>
      </div>
    </div>
    <div class="fc-field"><label>Description / Status</label><textarea id="td-description" class="fc-structure-textarea" style="min-height:100px;" placeholder="Notes, current status, next steps…">${escapeHtml(existing.description||'')}</textarea></div>
    <div class="fc-modal-actions">
      <button class="fc-btn ghost" id="td-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>
      <button class="fc-btn ghost" id="td-cancel">Cancel</button>
      <button class="fc-btn" id="td-save">Save changes</button>
    </div>
  `);
  modal.querySelector('#td-cancel').addEventListener('click', ()=>modal.remove());
  modal.querySelector('#td-delete').addEventListener('click', async ()=>{
    state.todos = state.todos.filter(x=>x.id!==existing.id);
    renderTodos(); modal.remove();
    const {error} = await sb.from('todos').delete().eq('id', existing.id);
    if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
  });
  modal.querySelector('#td-save').addEventListener('click', async ()=>{
    const text = modal.querySelector('#td-text').value.trim();
    if(!text){ alert('Task text is required.'); return; }
    const payload = {
      text,
      priority: modal.querySelector('#td-priority').value,
      time_sensitive: modal.querySelector('#td-time-sensitive').checked,
      description: modal.querySelector('#td-description').value.trim() || null
    };
    const prev = {...existing};
    Object.assign(existing, todoFromRow({...existing, ...payload, id:existing.id, sort_order:existing.sortOrder, done:existing.done}));
    renderTodos(); modal.remove();
    const {error} = await sb.from('todos').update(payload).eq('id', existing.id);
    if(error){ console.error(error); Object.assign(existing, prev); renderTodos(); setStatus('Failed to save: '+error.message, true); }
  });
}

async function reorderTodos(draggedId, targetId){
  const sorted = [...state.todos].sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
  const fromIdx = sorted.findIndex(t=>t.id===draggedId);
  const toIdx = sorted.findIndex(t=>t.id===targetId);
  if(fromIdx===-1 || toIdx===-1) return;
  const [moved] = sorted.splice(fromIdx, 1);
  sorted.splice(toIdx, 0, moved);
  sorted.forEach((t,i)=>{ t.sortOrder = i+1; });
  renderTodos();
  const {error} = await Promise.all(
    sorted.map(t => sb.from('todos').update({sort_order:t.sortOrder}).eq('id', t.id))
  ).then(results => {
    const failed = results.find(r=>r.error);
    return failed || {error:null};
  });
  if(error){ console.error(error); setStatus('Failed to save new order: '+error.message, true); await loadAll(); }
}

function setupAddTodo(){
  const btn = document.getElementById('todo-add-btn');
  const input = document.getElementById('todo-input');
  async function add(){
    const v = input.value.trim();
    if(!v) return;
    input.value='';
    const nextOrder = Math.max(0, ...state.todos.map(t=>t.sortOrder||0)) + 1;
    const {data, error} = await sb.from('todos').insert({text:v, done:false, sort_order:nextOrder, band_id:currentBandId}).select().single();
    if(error){ setStatus('Failed to add — try again.', true); return; }
    state.todos.push(todoFromRow(data));
    renderTodos();
  }
  btn.addEventListener('click', add);
  input.addEventListener('keydown', e=>{ if(e.key==='Enter') add(); });
}

// ---------- links ----------
function renderLinks(){
  const wrap = document.getElementById('links-groups');
  if(state.links.length===0){
    wrap.innerHTML = '<div class="fc-empty-links">No links yet. Add one above.</div>';
    return;
  }
  const groups = {}; const order = [];
  state.links.forEach(l=>{
    const g = l.group || 'Other';
    if(!groups[g]){ groups[g]=[]; order.push(g); }
    groups[g].push(l);
  });
  wrap.innerHTML = order.map(g => `
    <div class="fc-link-group">
      <h3>${escapeHtml(g)}</h3>
      ${groups[g].map(l=>`
        <div class="fc-link-row" data-id="${l.id}">
          <a class="fc-link-name" href="${escapeHtml(l.url)}" target="_blank" rel="noopener">${escapeHtml(l.label)}</a>
          <div class="fc-row-actions">
            <button class="fc-icon-btn edit link-edit" title="Edit">✎</button>
            <button class="fc-icon-btn danger link-del" title="Remove">✕</button>
          </div>
        </div>
      `).join('')}
    </div>
  `).join('');

  wrap.querySelectorAll('.link-del').forEach(btn=>{
    btn.addEventListener('click', async e=>{
      const id = e.target.closest('.fc-link-row').dataset.id;
      if(!confirm('Remove this link?')) return;
      const removed = state.links.find(x=>x.id===id);
      state.links = state.links.filter(x=>x.id!==id);
      renderLinks();
      const {error} = await sb.from('links').delete().eq('id', id);
      if(error){ console.error(error); state.links.push(removed); renderLinks(); setStatus('Failed to delete: '+error.message, true); }
    });
  });
  wrap.querySelectorAll('.link-edit').forEach(btn=>{
    btn.addEventListener('click', e=>{
      const id = e.target.closest('.fc-link-row').dataset.id;
      openLinkModal(state.links.find(x=>x.id===id));
    });
  });
}

function openLinkModal(existing){
  const isEdit = !!existing;
  const modal = openModal(`
    <h3>${isEdit ? 'Edit link' : 'Add a link'}</h3>
    <div class="fc-field"><label>Label</label><input id="l-label" placeholder="Instagram" value="${isEdit?escapeHtml(existing.label):''}"/></div>
    <div class="fc-field"><label>URL</label><input id="l-url" placeholder="https://…" value="${isEdit?escapeHtml(existing.url):''}"/></div>
    <div class="fc-field"><label>Group</label><input id="l-group" placeholder="Social + Contact" value="${isEdit?escapeHtml(existing.group):''}"/></div>
    <div class="fc-modal-actions">
      ${isEdit ? '<button class="fc-btn ghost" id="l-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>' : ''}
      <button class="fc-btn ghost" id="l-cancel">Cancel</button>
      <button class="fc-btn" id="l-save">${isEdit?'Save changes':'Save link'}</button>
    </div>
  `);
  modal.querySelector('#l-cancel').addEventListener('click', ()=>modal.remove());
  if(isEdit){
    modal.querySelector('#l-delete').addEventListener('click', async ()=>{
      if(!confirm('Remove this link?')) return;
      state.links = state.links.filter(x=>x.id!==existing.id);
      renderLinks(); modal.remove();
      const {error} = await sb.from('links').delete().eq('id', existing.id);
      if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
    });
  }
  modal.querySelector('#l-save').addEventListener('click', async ()=>{
    const label = modal.querySelector('#l-label').value.trim();
    const url = modal.querySelector('#l-url').value.trim();
    const group = modal.querySelector('#l-group').value.trim() || 'Other';
    if(!label || !url){ alert('Label and URL are required.'); return; }
    if(isEdit){
      const prev = {...existing};
      existing.label=label; existing.url=url; existing.group=group;
      renderLinks(); modal.remove();
      const {error} = await sb.from('links').update({label, url, group_name:group, band_id:currentBandId}).eq('id', existing.id);
      if(error){ console.error(error); Object.assign(existing, prev); renderLinks(); setStatus('Failed to save: '+error.message, true); }
    } else {
      modal.remove();
      const {data, error} = await sb.from('links').insert({label, url, group_name:group, band_id:currentBandId}).select().single();
      if(error){ setStatus('Failed to add link.', true); return; }
      state.links.push(linkFromRow(data));
      renderLinks();
    }
  });
}
function setupAddLink(){ document.getElementById('add-link-btn').addEventListener('click', ()=>openLinkModal(null)); }

// ---------- shows ----------
function showStatus(show){
  if(!show.date) return 'tbd';
  return show.date >= todayISO() ? 'upcoming' : 'played';
}

function renderShows(){
  const sorted = [...state.shows].filter(s=>showStatus(s)!=='upcoming').sort((a,b)=> (b.date||'').localeCompare(a.date||''));

  const tbody = document.querySelector('#shows-table tbody');
  if(sorted.length===0){
    tbody.innerHTML = `<tr><td colspan="10" class="fc-empty">No past shows logged yet.</td></tr>`;
  } else {
    tbody.innerHTML = sorted.map(s=>`
      <tr data-id="${s.id}">
        <td>${s.date ? fmtDate(s.date) : (s.dateLabel ? escapeHtml(s.dateLabel) : '—')}</td>
        <td>${escapeHtml(s.venue||'—')}</td>
        <td>${s.capacity!=null?escapeHtml(s.capacity):'—'}</td>
        <td>${escapeHtml(s.city||'—')}</td>
        <td>${(s.bill&&s.bill.length)?escapeHtml(s.bill.join(', ')):'—'}</td>
        <td>${escapeHtml(s.promoter||'—')}</td>
        <td>${s.payout!=null? '<span class="fc-amt-pos">'+fmtMoney(s.payout)+'</span>' : '—'}</td>
        <td style="text-align:center;">
          <input type="checkbox" class="show-soldout-toggle" ${s.soldOut?'checked':''} title="Sold out" />
        </td>
        <td>${(()=>{ const g = gearSummary(s.gear); return g ? escapeHtml(g) : '—'; })()}</td>
        <td>
          <div class="fc-row-actions">
            <button class="fc-icon-btn edit show-edit" title="Edit">✎</button>
            <button class="fc-icon-btn danger show-del" title="Delete">✕</button>
          </div>
        </td>
      </tr>
    `).join('');
    tbody.querySelectorAll('.show-del').forEach(btn=>{
      btn.addEventListener('click', async (e)=>{
        const id = e.target.closest('tr').dataset.id;
        if(!confirm('Delete this show from the log?')) return;
        const removed = state.shows.find(x=>x.id===id);
        state.shows = state.shows.filter(x=>x.id!==id);
        refreshShowViews();
        const {error} = await sb.from('shows').delete().eq('id', id);
        if(error){ console.error(error); state.shows.push(removed); refreshShowViews(); setStatus('Failed to delete: '+error.message, true); }
      });
    });
    tbody.querySelectorAll('.show-edit').forEach(btn=>{
      btn.addEventListener('click', (e)=>{
        const id = e.target.closest('tr').dataset.id;
        openShowModal(state.shows.find(x=>x.id===id));
      });
    });
    tbody.querySelectorAll('.show-soldout-toggle').forEach(cb=>{
      cb.addEventListener('change', async (e)=>{
        const id = e.target.closest('tr').dataset.id;
        const s = state.shows.find(x=>x.id===id);
        const prev = s.soldOut;
        s.soldOut = e.target.checked;
        refreshShowViews();
        const {error} = await sb.from('shows').update({sold_out:s.soldOut}).eq('id', id);
        if(error){ console.error(error); s.soldOut = prev; refreshShowViews(); setStatus('Failed to save: '+error.message, true); }
      });
    });
  }
}

// Shows appear in two places (Show Log table, Home's Upcoming Events) —
// refresh both together, same reasoning as refreshPracticeViews below.
function refreshShowViews(){
  renderShows();
  renderHomeUpcomingShows();
}

function showCardHtml(s){
  const status = showStatus(s);
  const stampLabel = status==='upcoming' ? 'booked' : status==='tbd' ? 'tbd' : 'played';
  return `
    <div class="fc-show-card" data-id="${s.id}">
      <button class="fc-icon-btn edit fc-card-edit show-card-edit" title="Edit">✎</button>
      <div class="fc-stamp ${status}" ${s.soldOut?'style="top:32px;"':''}>${stampLabel}</div>
      ${ s.soldOut ? '<div class="fc-stamp soldout">sold out</div>' : '' }
      <div class="fc-show-date">${s.date ? fmtDate(s.date) : (s.dateLabel ? escapeHtml(s.dateLabel) : '—')}</div>
      <div class="fc-show-venue">${escapeHtml(s.venue||'TBD')}</div>
      <div class="fc-show-city">${escapeHtml(s.city||'')}${s.capacity!=null?' · cap. '+escapeHtml(s.capacity):''}</div>
      ${ (s.bill&&s.bill.length) ? `<div class="fc-show-bill">w/ ${escapeHtml(s.bill.join(', '))}</div>` : '' }
      ${ (()=>{ const g = gearSummary(s.gear); return g ? `<div class="fc-show-gear">🎒 ${escapeHtml(g)}</div>` : ''; })() }
      <div class="fc-show-meta">
        <span>${escapeHtml(s.promoter||'—')}</span>
        <span class="fc-payout ${s.payout>0?'pos':''}">${s.payout!=null?fmtMoney(s.payout):'—'}</span>
      </div>
    </div>
  `;
}

function practiceCardHtml(p){
  return `
    <div class="fc-show-card fc-practice-card" data-id="${p.id}">
      <button class="fc-icon-btn edit fc-card-edit practice-card-edit" title="Edit">✎</button>
      <div class="fc-stamp practice">practice</div>
      <div class="fc-show-date">${fmtDate(p.date)}${p.time?' · '+escapeHtml(p.time):''}</div>
      <div class="fc-show-venue">${escapeHtml(p.location||'TBD')}</div>
      ${ (()=>{ const g = gearSummary(p.gear); return g ? `<div class="fc-show-gear">🎒 ${escapeHtml(g)}</div>` : ''; })() }
    </div>
  `;
}

function eventCardHtml(e){
  return `
    <div class="fc-show-card fc-event-card" data-id="${e.id}">
      <button class="fc-icon-btn edit fc-card-edit event-card-edit" title="Edit">✎</button>
      <div class="fc-stamp event">event</div>
      <div class="fc-show-date">${fmtDate(e.date)}${e.time?' · '+escapeHtml(e.time):''}</div>
      <div class="fc-show-venue">${escapeHtml(e.name||'Event')}</div>
      <div class="fc-show-city">${escapeHtml(e.location||'')}</div>
      ${ (()=>{ const g = gearSummary(e.gear); return g ? `<div class="fc-show-gear">🎒 ${escapeHtml(g)}</div>` : ''; })() }
    </div>
  `;
}

function openShowModal(existing){
  const isEdit = !!existing;
  const modal = openModal(`
    <h3>${isEdit ? 'Edit show' : 'Add a show'}</h3>
    <div class="fc-form-grid">
      <div class="fc-field"><label>Date</label><input type="date" id="f-date" value="${isEdit?(existing.date||''):todayISO()}"/></div>
      <div class="fc-field"><label>City</label><input id="f-city" placeholder="Montreal, QC" value="${isEdit?escapeHtml(existing.city||''):''}"/></div>
      <div class="fc-field"><label>Venue</label><input id="f-venue" placeholder="Casa del Popolo" value="${isEdit?escapeHtml(existing.venue||''):''}"/></div>
      <div class="fc-field"><label>Promoter</label><input id="f-promoter" placeholder="KickDrum" value="${isEdit?escapeHtml(existing.promoter||''):''}"/></div>
      <div class="fc-field" style="grid-column:1/-1;"><label>Bill (comma separated)</label><input id="f-bill" placeholder="Rugby, Palomine" value="${isEdit?escapeHtml((existing.bill||[]).join(', ')):''}"/></div>
      <div class="fc-field"><label>Venue capacity</label><input type="number" step="1" id="f-capacity" placeholder="150" value="${isEdit&&existing.capacity!=null?existing.capacity:''}"/></div>
      <div class="fc-field"><label>Payout ($)</label><input type="number" step="0.01" id="f-payout" placeholder="150" value="${isEdit&&existing.payout!=null?existing.payout:''}"/></div>
    </div>
    <div class="fc-field" style="display:flex; align-items:center; gap:8px; margin-top:-2px;">
      <input type="checkbox" id="f-soldout" style="width:auto;" ${isEdit&&existing.soldOut?'checked':''}/>
      <label style="margin:0;">Sold out</label>
    </div>
    ${gearFieldsHtml('f', existing?existing.gear:null)}
    <div class="fc-modal-actions">
      ${isEdit ? '<button class="fc-btn ghost" id="f-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>' : ''}
      <button class="fc-btn ghost" id="f-cancel">Cancel</button>
      <button class="fc-btn" id="f-save">${isEdit?'Save changes':'Save show'}</button>
    </div>
  `);
  modal.querySelector('#f-cancel').addEventListener('click', ()=>modal.remove());
  if(isEdit){
    modal.querySelector('#f-delete').addEventListener('click', async ()=>{
      if(!confirm('Delete this show from the log?')) return;
      state.shows = state.shows.filter(x=>x.id!==existing.id);
      refreshShowViews(); modal.remove();
      const {error} = await sb.from('shows').delete().eq('id', existing.id);
      if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
    });
  }
  modal.querySelector('#f-save').addEventListener('click', async ()=>{
    const date = modal.querySelector('#f-date').value || null;
    const bill = modal.querySelector('#f-bill').value.split(',').map(s=>s.trim()).filter(Boolean);
    const payoutRaw = modal.querySelector('#f-payout').value;
    const capacityRaw = modal.querySelector('#f-capacity').value;
    const payload = {
      show_date: date,
      date_label: null,
      venue: modal.querySelector('#f-venue').value.trim() || null,
      city: modal.querySelector('#f-city').value.trim() || null,
      bill,
      promoter: modal.querySelector('#f-promoter').value.trim() || null,
      payout: payoutRaw ? Number(payoutRaw) : null,
      capacity: capacityRaw ? Number(capacityRaw) : null,
      lineup: isEdit ? existing.lineup : null,
      sold_out: modal.querySelector('#f-soldout').checked,
      gear: readGearFromForm('f', modal)
    };
    if(isEdit){
      const prev = {...existing};
      Object.assign(existing, showFromRow({...payload, id:existing.id}));
      refreshShowViews(); modal.remove();
      const {error} = await sb.from('shows').update(payload).eq('id', existing.id);
      if(error){ console.error(error); Object.assign(existing, prev); refreshShowViews(); setStatus('Failed to save: '+error.message, true); }
    } else {
      modal.remove();
      const {data, error} = await sb.from('shows').insert({...payload, band_id:currentBandId}).select().single();
      if(error){ setStatus('Failed to add show.', true); return; }
      state.shows.push(showFromRow(data));
      refreshShowViews();
    }
  });
}
function setupAddShow(){
  ['add-show-btn','add-show-home-btn'].forEach(id=>{
    const btn = document.getElementById(id);
    if(btn) btn.addEventListener('click', ()=>openShowModal(null));
  });
}

// ---------- finances ----------
function getFinanceSummary(){
  const txns = state.transactions;
  // "Savings" entries mark a carry-forward balance at a point in time (this year's
  // opening balance = last year's closing balance). Only the MOST RECENT one is
  // live — everything before it (older transactions and older Savings markers) is
  // already baked into that number, so including them again would double-count.
  const savingsEntries = txns.filter(t => (t.category||'') === 'Savings' && t.date)
                              .sort((a,b)=> b.date.localeCompare(a.date));
  const cutover = savingsEntries[0] || null;
  const countable = cutover
    ? txns.filter(t => t.id === cutover.id || (t.date && t.date >= cutover.date && (t.category||'') !== 'Savings'))
    : txns;

  const inTotal = countable.filter(t=>t.amount>0).reduce((a,t)=>a+Number(t.amount),0);
  const outTotal = countable.filter(t=>t.amount<0).reduce((a,t)=>a+Number(t.amount),0);
  const net = inTotal + outTotal;
  return { countable, inTotal, outTotal, net };
}

function renderHomeBandFund(){
  const wrap = document.getElementById('home-band-fund-summary');
  if(!wrap) return;
  const { inTotal, outTotal, net } = getFinanceSummary();
  wrap.innerHTML = `
    <div class="fc-receipt-item"><div class="l">Total In</div><div class="v" style="color:var(--green)">${fmtMoney(inTotal)}</div></div>
    <div class="fc-receipt-item"><div class="l">Total Out</div><div class="v" style="color:var(--red)">${fmtMoney(outTotal)}</div></div>
    <div class="fc-receipt-item"><div class="l">Net</div><div class="v">${fmtMoney(net)}</div></div>
  `;
}

function renderFinances(){
  const { countable, inTotal, outTotal, net } = getFinanceSummary();
  const txns = state.transactions;

  document.getElementById('fc-receipt').innerHTML = `
    <div class="fc-receipt-item"><div class="l">Total In</div><div class="v" style="color:var(--green)">${fmtMoney(inTotal)}</div></div>
    <div class="fc-receipt-item"><div class="l">Total Out</div><div class="v" style="color:var(--red)">${fmtMoney(outTotal)}</div></div>
    <div class="fc-receipt-item"><div class="l">Net</div><div class="v">${fmtMoney(net)}</div></div>

    <div class="fc-receipt-item"><div class="l">Transactions</div><div class="v">${txns.length}</div></div>
  `;

  const cats = {};
  countable.forEach(t=>{ const c = t.category || 'Uncategorized'; cats[c] = (cats[c]||0) + Number(t.amount); });
  const catEntries = Object.entries(cats).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));
  const maxAbs = Math.max(1, ...catEntries.map(([,v])=>Math.abs(v)));
  const catWrap = document.getElementById('fc-categories');
  if(catEntries.length===0){
    catWrap.innerHTML = '<div class="fc-empty">No transactions yet.</div>';
  } else {
    catWrap.innerHTML = catEntries.map(([cat,val])=>{
      const pct = Math.round(Math.abs(val)/maxAbs*100);
      const color = val>=0 ? 'var(--green)' : 'var(--red)';
      return `
        <div class="fc-cat-row">
          <div class="fc-cat-label">${escapeHtml(cat)}</div>
          <div class="fc-cat-bar-track"><div class="fc-cat-bar" style="width:${pct}%; background:${color};"></div></div>
          <div class="fc-cat-val" style="color:${color};">${fmtMoney(val)}</div>
        </div>
      `;
    }).join('');
  }

  const sorted = [...txns].sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  const tbody = document.querySelector('#txn-table tbody');
  if(sorted.length===0){
    tbody.innerHTML = `<tr><td colspan="5" class="fc-empty">No transactions yet.</td></tr>`;
  } else {
    tbody.innerHTML = sorted.map(t=>`
      <tr data-id="${t.id}">
        <td>${fmtDateShort(t.date)}</td>
        <td>${escapeHtml(t.item)}</td>
        <td><span class="fc-tag">${escapeHtml(t.category||'Uncategorized')}</span></td>
        <td style="text-align:right;" class="${t.amount>=0?'fc-amt-pos':'fc-amt-neg'}">${fmtMoney(t.amount)}</td>
        <td>
          <div class="fc-row-actions">
            <button class="fc-icon-btn edit txn-edit" title="Edit">✎</button>
            <button class="fc-icon-btn danger txn-del" title="Delete">✕</button>
          </div>
        </td>
      </tr>
    `).join('');
    tbody.querySelectorAll('.txn-del').forEach(btn=>{
      btn.addEventListener('click', async (e)=>{
        const id = e.target.closest('tr').dataset.id;
        if(!confirm('Delete this transaction?')) return;
        const removed = state.transactions.find(x=>x.id===id);
        state.transactions = state.transactions.filter(x=>x.id!==id);
        renderFinances();
        const {error} = await sb.from('transactions').delete().eq('id', id);
        if(error){ console.error(error); state.transactions.push(removed); renderFinances(); setStatus('Failed to delete: '+error.message, true); }
      });
    });
    tbody.querySelectorAll('.txn-edit').forEach(btn=>{
      btn.addEventListener('click', (e)=>{
        const id = e.target.closest('tr').dataset.id;
        openTxnModal(state.transactions.find(x=>x.id===id));
      });
    });
  }
}

function openTxnModal(existing){
  const isEdit = !!existing;
  const modal = openModal(`
    <h3>${isEdit ? 'Edit transaction' : 'Add a transaction'}</h3>
    <div class="fc-field"><label>Date</label><input type="date" id="t-date" value="${isEdit?(existing.date||''):todayISO()}"/></div>
    <div class="fc-field"><label>Item</label><input id="t-item" placeholder="Merch order, show payout, gas…" value="${isEdit?escapeHtml(existing.item||''):''}"/></div>
    <div class="fc-form-grid">
      <div class="fc-field"><label>Amount ($ — use negative for expenses)</label><input type="number" step="0.01" id="t-amt" placeholder="-45" value="${isEdit?existing.amount:''}"/></div>
      <div class="fc-field"><label>Category</label><input id="t-cat" placeholder="Show Travel" value="${isEdit?escapeHtml(existing.category||''):''}"/></div>
    </div>
    <div class="fc-note">Tip: positive = money in (show payout, merch profit). Negative = money out (transport, gear, fees).</div>
    <div class="fc-modal-actions">
      ${isEdit ? '<button class="fc-btn ghost" id="t-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>' : ''}
      <button class="fc-btn ghost" id="t-cancel">Cancel</button>
      <button class="fc-btn" id="t-save">${isEdit?'Save changes':'Save transaction'}</button>
    </div>
  `);
  modal.querySelector('#t-cancel').addEventListener('click', ()=>modal.remove());
  if(isEdit){
    modal.querySelector('#t-delete').addEventListener('click', async ()=>{
      if(!confirm('Delete this transaction?')) return;
      state.transactions = state.transactions.filter(x=>x.id!==existing.id);
      renderFinances(); modal.remove();
      const {error} = await sb.from('transactions').delete().eq('id', existing.id);
      if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
    });
  }
  modal.querySelector('#t-save').addEventListener('click', async ()=>{
    const item = modal.querySelector('#t-item').value.trim();
    const amt = Number(modal.querySelector('#t-amt').value);
    if(!item || isNaN(amt)){ alert('Item and a valid amount are required.'); return; }
    const payload = {
      txn_date: modal.querySelector('#t-date').value || null,
      item, amount: amt,
      category: modal.querySelector('#t-cat').value.trim() || 'Uncategorized'
    };
    if(isEdit){
      const prev = {...existing};
      Object.assign(existing, txnFromRow({...payload, id:existing.id}));
      renderFinances(); modal.remove();
      const {error} = await sb.from('transactions').update(payload).eq('id', existing.id);
      if(error){ console.error(error); Object.assign(existing, prev); renderFinances(); setStatus('Failed to save: '+error.message, true); }
    } else {
      modal.remove();
      const {data, error} = await sb.from('transactions').insert({...payload, band_id:currentBandId}).select().single();
      if(error){ setStatus('Failed to add transaction.', true); return; }
      state.transactions.push(txnFromRow(data));
      renderFinances();
    }
  });
}
function setupAddTxn(){ document.getElementById('add-txn-btn').addEventListener('click', ()=>openTxnModal(null)); }

// ---------- setlist ----------
function songAudioUrl(s){
  if(!s.audioPath) return null;
  return sb.storage.from(FILES_BUCKET).getPublicUrl(s.audioPath).data.publicUrl;
}
function fmtMMSS(totalSeconds){
  const sec = Math.max(0, Math.round(Number(totalSeconds)||0));
  const m = Math.floor(sec/60), s = sec%60;
  return m+':'+String(s).padStart(2,'0');
}
function fmtDuration(totalSeconds){
  const sec = Math.max(0, Math.round(Number(totalSeconds)||0));
  const h = Math.floor(sec/3600), m = Math.floor((sec%3600)/60), s = sec%60;
  return h>0 ? `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}` : `${m}:${String(s).padStart(2,'0')}`;
}

// Reads a local audio File's duration before it's even uploaded, so newly
// added tracks contribute to "Total time" immediately.
function probeFileDuration(file){
  return new Promise(resolve=>{
    const url = URL.createObjectURL(file);
    const probe = new Audio();
    const done = (val)=>{ URL.revokeObjectURL(url); resolve(val); };
    probe.addEventListener('loadedmetadata', ()=> done(isFinite(probe.duration)?probe.duration:null));
    probe.addEventListener('error', ()=> done(null));
    probe.src = url;
  });
}

// Self-healing backfill: songs whose audio was uploaded before duration
// tracking existed have no stored value yet. Probe once, quietly, and
// persist it so future loads don't need to re-probe.
let songsBeingProbed = new Set();
function probeSongDuration(song, onResolved){
  if(song.audioDurationSeconds != null || !song.audioPath || songsBeingProbed.has(song.id)) return;
  songsBeingProbed.add(song.id);
  const probe = new Audio();
  probe.preload = 'metadata';
  probe.src = songAudioUrl(song);
  probe.addEventListener('loadedmetadata', async ()=>{
    songsBeingProbed.delete(song.id);
    if(isFinite(probe.duration) && probe.duration>0){
      song.audioDurationSeconds = probe.duration;
      onResolved();
      const {error} = await sb.from('setlist_songs').update({audio_duration_seconds:probe.duration}).eq('id', song.id);
      if(error) console.error('Failed to save probed duration:', error);
    }
  });
  probe.addEventListener('error', ()=>{ songsBeingProbed.delete(song.id); });
}

function totalDurationOf(songs){
  const total = songs.reduce((sum,s)=> sum + (s.audioDurationSeconds||0), 0);
  const pending = songs.filter(s=>s.audioPath && s.audioDurationSeconds==null).length;
  return { total, pending };
}

function setlistRowHtml(s){
  return `
    <tr data-id="${s.id}" draggable="true">
      <td><span class="fc-row-handle" title="Drag to reorder">⠿</span></td>
      <td>${escapeHtml(s.name)}</td>
      <td><span class="fc-status-tag ${s.status}">${s.status==='interlude'?'Interlude':s.status==='finished'?'Finished':'Demo'}</span></td>
      <td>${escapeHtml(s.musician1||'—')}</td>
      <td>${escapeHtml(s.musician2||'—')}</td>
      <td>${escapeHtml(s.musician3||'—')}</td>
      <td>${escapeHtml(s.musician4||'—')}</td>
      <td>${escapeHtml(s.key||'—')}</td>
      <td>${s.bpm!=null?escapeHtml(s.bpm):'—'}</td>
      <td>${s.demoLink ? `<a class="fc-link-name" href="${escapeHtml(s.demoLink)}" target="_blank" rel="noopener">listen ↗</a>` : '—'}</td>
      <td>${escapeHtml(s.isrc||'—')}</td>
      <td>${escapeHtml(s.upc||'—')}</td>
      <td>${s.releaseDate ? fmtDate(s.releaseDate) : '—'}</td>
      <td>
        ${ s.audioPath ? `
          <div class="fc-audio-cell">
            <audio controls preload="none" src="${songAudioUrl(s)}" id="song-audio-${s.id}"></audio>
            ${ s.audioMarkers.length ? `<div class="fc-marker-chips">${s.audioMarkers.map(m=>`<button class="fc-marker-chip" data-audio-id="${s.id}" data-seconds="${m.seconds}">${escapeHtml(m.label)} (${fmtMMSS(m.seconds)})</button>`).join('')}</div>` : '' }
          </div>
        ` : '—' }
      </td>
      <td><button class="fc-btn small song-tabs-btn" data-id="${s.id}">${s.structureId ? 'Tabs/Structure/Lyrics' : '+ Tabs/Structure/Lyrics'}</button></td>
      <td>
        <div class="fc-row-actions">
          <button class="fc-icon-btn edit setlist-edit" title="Edit">✎</button>
          <button class="fc-icon-btn danger setlist-del" title="Delete">✕</button>
        </div>
      </td>
    </tr>
  `;
}

let activeSetlistView = 'catalog';
let draggedSetlistId = null;
let draggedSetlistItemId = null;

function renderSetlist(){
  renderSetlistMenu();
  if(activeSetlistView === 'catalog'){
    document.getElementById('songs-catalog-view').style.display = 'block';
    document.getElementById('songs-setlist-view').style.display = 'none';
    renderSongsCatalog();
  } else {
    const stillExists = state.setlists.some(sl=>sl.id===activeSetlistView);
    if(!stillExists){ activeSetlistView = 'catalog'; renderSetlist(); return; }
    document.getElementById('songs-catalog-view').style.display = 'none';
    document.getElementById('songs-setlist-view').style.display = 'block';
    renderSetlistItemsView(activeSetlistView);
  }
}

function renderSetlistMenu(){
  const wrap = document.getElementById('setlist-menu');
  const pills = [];
  pills.push(`<button class="fc-sheet-pill ${activeSetlistView==='catalog'?'active':''}" data-view="catalog">All Songs</button>`);
  [...state.setlists].sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0)).forEach(sl=>{
    pills.push(`<button class="fc-sheet-pill ${activeSetlistView===sl.id?'active':''}" data-view="${sl.id}">${escapeHtml(sl.name)}</button>`);
  });
  pills.push(`<button class="fc-sheet-pill new-sheet" id="new-setlist-btn">+ New Setlist</button>`);
  wrap.innerHTML = pills.join('');
  wrap.querySelectorAll('.fc-sheet-pill[data-view]').forEach(btn=>{
    btn.addEventListener('click', ()=>{ activeSetlistView = btn.dataset.view; renderSetlist(); });
  });
  const newBtn = document.getElementById('new-setlist-btn');
  if(newBtn) newBtn.addEventListener('click', createSetlist);
}

function renderCatalogTotalTime(){
  const el = document.getElementById('catalog-total-time');
  if(!el) return;
  const withAudio = state.setlist.filter(s=>s.audioPath);
  if(withAudio.length===0){ el.textContent = ''; return; }
  const { total, pending } = totalDurationOf(withAudio);
  el.textContent = `Total time (all songs with audio): ${fmtDuration(total)}${pending ? ' (still calculating…)' : ''}`;
}

function renderSongsCatalog(){
  const songs = [...state.setlist].sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
  const body = document.querySelector('#setlist-table tbody');
  body.innerHTML = songs.length
    ? songs.map(s=>setlistRowHtml(s)).join('')
    : `<tr><td colspan="16" class="fc-empty">No songs yet.</td></tr>`;

  renderCatalogTotalTime();
  songs.forEach(s => probeSongDuration(s, renderCatalogTotalTime));

  body.querySelectorAll('tr[data-id]').forEach(row=>{
    row.addEventListener('dragstart', e=>{
      draggedSetlistId = row.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', ()=>{
      draggedSetlistId = null;
      body.querySelectorAll('tr').forEach(x=>x.classList.remove('dragging','drag-over'));
    });
    row.addEventListener('dragover', e=>{
      e.preventDefault();
      if(row.dataset.id === draggedSetlistId) return;
      row.classList.add('drag-over');
    });
    row.addEventListener('dragleave', ()=>{ row.classList.remove('drag-over'); });
    row.addEventListener('drop', e=>{
      e.preventDefault();
      row.classList.remove('drag-over');
      const targetId = row.dataset.id;
      if(!draggedSetlistId || draggedSetlistId === targetId) return;
      reorderSetlist(draggedSetlistId, targetId);
    });
  });

  body.querySelectorAll('.setlist-del').forEach(btn=>{
    btn.addEventListener('click', async e=>{
      const id = e.target.closest('tr').dataset.id;
      if(!confirm('Delete this song? It will also be removed from any setlists.')) return;
      const removed = state.setlist.find(x=>x.id===id);
      state.setlist = state.setlist.filter(x=>x.id!==id);
      state.setlistItems = state.setlistItems.filter(it=>it.songId!==id);
      renderSetlist();
      const {error} = await sb.from('setlist_songs').delete().eq('id', id);
      if(error){ console.error(error); state.setlist.push(removed); renderSetlist(); setStatus('Failed to delete: '+error.message, true); }
    });
  });
  body.querySelectorAll('.setlist-edit').forEach(btn=>{
    btn.addEventListener('click', e=>{
      const id = e.target.closest('tr').dataset.id;
      const s = state.setlist.find(x=>x.id===id);
      openSetlistModal(s);
    });
  });
  body.querySelectorAll('.song-tabs-btn').forEach(btn=>{
    btn.addEventListener('click', e=>{
      const id = e.target.closest('tr').dataset.id;
      const s = state.setlist.find(x=>x.id===id);
      openSongTabsModal(s);
    });
  });
  body.querySelectorAll('.fc-marker-chip').forEach(chip=>{
    chip.addEventListener('click', ()=>{
      const audio = document.getElementById('song-audio-'+chip.dataset.audioId);
      if(!audio) return;
      audio.currentTime = Number(chip.dataset.seconds);
      audio.play();
    });
  });
}

async function reorderSetlist(draggedId, targetId){
  const group = [...state.setlist].sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
  const fromIdx = group.findIndex(s=>s.id===draggedId);
  const toIdx = group.findIndex(s=>s.id===targetId);
  if(fromIdx===-1 || toIdx===-1) return;
  const [moved] = group.splice(fromIdx, 1);
  group.splice(toIdx, 0, moved);
  group.forEach((s,i)=>{ s.sortOrder = i+1; });
  renderSetlist();
  const results = await Promise.all(group.map(s => sb.from('setlist_songs').update({sort_order:s.sortOrder}).eq('id', s.id)));
  const failed = results.find(r=>r.error);
  if(failed){ console.error(failed.error); setStatus('Failed to save new order: '+failed.error.message, true); await loadAll(); }
}

// ---------- setlists (curated, orderable subsets of the song catalog) ----------
async function createSetlist(){
  const name = prompt('Setlist name:');
  if(!name || !name.trim()) return;
  const sort_order = state.setlists.length + 1;
  const {data, error} = await sb.from('setlists').insert({name:name.trim(), sort_order, band_id:currentBandId}).select().single();
  if(error){ alert('Failed to create setlist: '+error.message); return; }
  state.setlists.push(setlistDefFromRow(data));
  activeSetlistView = data.id;
  renderSetlist();
}

function renameSetlist(sl){
  const newName = prompt('Rename setlist:', sl.name);
  if(newName===null || !newName.trim()) return;
  const prev = sl.name;
  sl.name = newName.trim();
  renderSetlist();
  sb.from('setlists').update({name:sl.name}).eq('id', sl.id).then(({error})=>{
    if(error){ console.error(error); sl.name = prev; renderSetlist(); setStatus('Failed to rename: '+error.message, true); }
  });
}

async function deleteSetlistFn(sl){
  if(!confirm(`Delete the setlist "${sl.name}"? The songs themselves won't be deleted, just this list.`)) return;
  state.setlists = state.setlists.filter(x=>x.id!==sl.id);
  state.setlistItems = state.setlistItems.filter(x=>x.setlistId!==sl.id);
  activeSetlistView = 'catalog';
  renderSetlist();
  const {error} = await sb.from('setlists').delete().eq('id', sl.id);
  if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
}

async function addSongToSetlist(setlistId, songId){
  const existingCount = state.setlistItems.filter(it=>it.setlistId===setlistId).length;
  const {data, error} = await sb.from('setlist_items').insert({setlist_id:setlistId, song_id:songId, sort_order:existingCount+1, band_id:currentBandId}).select().single();
  if(error){ alert('Failed to add: '+error.message); return; }
  state.setlistItems.push(setlistItemFromRow(data));
  renderSetlist();
}

async function reorderSetlistItems(setlistId, draggedItemId, targetItemId){
  const group = state.setlistItems.filter(it=>it.setlistId===setlistId).sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
  const fromIdx = group.findIndex(it=>it.id===draggedItemId);
  const toIdx = group.findIndex(it=>it.id===targetItemId);
  if(fromIdx===-1 || toIdx===-1) return;
  const [moved] = group.splice(fromIdx, 1);
  group.splice(toIdx, 0, moved);
  group.forEach((it,i)=>{ it.sortOrder = i+1; });
  renderSetlist();
  const results = await Promise.all(group.map(it => sb.from('setlist_items').update({sort_order:it.sortOrder}).eq('id', it.id)));
  const failed = results.find(r=>r.error);
  if(failed){ console.error(failed.error); setStatus('Failed to save order: '+failed.error.message, true); await loadAll(); }
}

function renderSetlistTotalTime(songs){
  const el = document.getElementById('setlist-total-time');
  if(!el) return;
  const withAudio = songs.filter(s=>s.audioPath);
  if(withAudio.length===0){ el.textContent = ''; return; }
  const { total, pending } = totalDurationOf(withAudio);
  el.textContent = `Total time: ${fmtDuration(total)}${pending ? ' (still calculating…)' : ''}`;
}

function renderSetlistItemsView(setlistId){
  const sl = state.setlists.find(x=>x.id===setlistId);
  document.getElementById('setlist-name-display').textContent = sl.name;

  const items = state.setlistItems.filter(it=>it.setlistId===setlistId).sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
  const itemSongs = items.map(it=>state.setlist.find(s=>s.id===it.songId)).filter(Boolean);
  renderSetlistTotalTime(itemSongs);
  itemSongs.forEach(s => probeSongDuration(s, ()=>renderSetlistTotalTime(itemSongs)));

  const body = document.querySelector('#setlist-items-table tbody');
  body.innerHTML = items.length ? items.map(it=>{
    const song = state.setlist.find(s=>s.id===it.songId);
    if(!song) return '';
    return `
      <tr data-itemid="${it.id}" draggable="true">
        <td><span class="fc-row-handle" title="Drag to reorder">⠿</span></td>
        <td>${escapeHtml(song.name)}</td>
        <td>${escapeHtml(song.seamus||'—')}</td>
        <td>${escapeHtml(song.fiona||'—')}</td>
        <td>${escapeHtml(song.pablo||'—')}</td>
        <td>${escapeHtml(song.tom||'—')}</td>
        <td>${escapeHtml(song.key||'—')}</td>
        <td>${song.bpm!=null?escapeHtml(song.bpm):'—'}</td>
        <td>${song.demoLink ? `<a class="fc-link-name" href="${escapeHtml(song.demoLink)}" target="_blank" rel="noopener">listen ↗</a>` : '—'}</td>
        <td><button class="fc-icon-btn danger setlist-item-remove" title="Remove from setlist">✕</button></td>
      </tr>
    `;
  }).join('') : `<tr><td colspan="10" class="fc-empty">No songs in this setlist yet — add one above.</td></tr>`;

  const usedIds = new Set(items.map(it=>it.songId));
  const selectEl = document.getElementById('setlist-add-song-select');
  const available = state.setlist.filter(s=>!usedIds.has(s.id)).sort((a,b)=>a.name.localeCompare(b.name));
  selectEl.innerHTML = '<option value="">— choose a song —</option>' + available.map(s=>`<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
  selectEl.onchange = async ()=>{
    const songId = selectEl.value;
    if(!songId) return;
    await addSongToSetlist(setlistId, songId);
    selectEl.value = '';
  };

  body.querySelectorAll('tr[data-itemid]').forEach(row=>{
    row.addEventListener('dragstart', e=>{
      draggedSetlistItemId = row.dataset.itemid;
      e.dataTransfer.effectAllowed = 'move';
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', ()=>{
      draggedSetlistItemId = null;
      body.querySelectorAll('tr').forEach(x=>x.classList.remove('dragging','drag-over'));
    });
    row.addEventListener('dragover', e=>{
      e.preventDefault();
      if(row.dataset.itemid === draggedSetlistItemId) return;
      row.classList.add('drag-over');
    });
    row.addEventListener('dragleave', ()=>row.classList.remove('drag-over'));
    row.addEventListener('drop', e=>{
      e.preventDefault();
      row.classList.remove('drag-over');
      if(!draggedSetlistItemId || draggedSetlistItemId === row.dataset.itemid) return;
      reorderSetlistItems(setlistId, draggedSetlistItemId, row.dataset.itemid);
    });
  });
  body.querySelectorAll('.setlist-item-remove').forEach(btn=>{
    btn.addEventListener('click', async e=>{
      const itemId = e.target.closest('tr').dataset.itemid;
      const removed = state.setlistItems.find(x=>x.id===itemId);
      state.setlistItems = state.setlistItems.filter(x=>x.id!==itemId);
      renderSetlist();
      const {error} = await sb.from('setlist_items').delete().eq('id', itemId);
      if(error){ console.error(error); state.setlistItems.push(removed); renderSetlist(); setStatus('Failed to remove: '+error.message, true); }
    });
  });

  document.getElementById('rename-setlist-btn').onclick = () => renameSetlist(sl);
  document.getElementById('delete-setlist-btn').onclick = () => deleteSetlistFn(sl);
}

function parseMMSS(str){
  str = (str||'').trim();
  if(!str) return null;
  if(str.includes(':')){
    const [m,s] = str.split(':').map(x=>Number(x));
    if(isNaN(m)||isNaN(s)) return null;
    return m*60+s;
  }
  const n = Number(str);
  return isNaN(n) ? null : n;
}

function markerRowHtml(label, seconds){
  return `
    <div class="fc-marker-row">
      <input class="marker-label" placeholder="Chorus" value="${escapeHtml(label||'')}"/>
      <input class="fc-marker-time marker-time" placeholder="1:24" value="${seconds!=null?fmtMMSS(seconds):''}"/>
      <button class="fc-icon-btn danger marker-remove-row" title="Remove">✕</button>
    </div>
  `;
}

function openSetlistModal(existing){
  const isEdit = !!existing;
  const modal = openModal(`
    <h3>${isEdit ? 'Edit song' : 'Add a song'}</h3>
    <div class="fc-field"><label>Name</label><input id="sl-name" placeholder="Song title" value="${isEdit?escapeHtml(existing.name):''}"/></div>
    <div class="fc-field"><label>Status</label>
      <select id="sl-status">
        <option value="demo" ${isEdit && existing.status==='demo' || !isEdit ? 'selected':''}>Demo</option>
        <option value="finished" ${isEdit && existing.status==='finished' ? 'selected':''}>Finished</option>
        <option value="interlude" ${isEdit && existing.status==='interlude' ? 'selected':''}>Interlude (live transition track)</option>
      </select>
    </div>
    <div class="fc-form-grid">
      <div class="fc-field"><label>Musician 1 Tuning</label><input id="sl-seamus" value="${isEdit?escapeHtml(existing.musician1||''):''}"/></div>
      <div class="fc-field"><label>Musician 2 Tuning</label><input id="sl-fiona" value="${isEdit?escapeHtml(existing.musician2||''):''}"/></div>
      <div class="fc-field"><label>Musician 3 Tuning</label><input id="sl-pablo" value="${isEdit?escapeHtml(existing.musician3||''):''}"/></div>
      <div class="fc-field"><label>Musician 4 Tuning</label><input id="sl-tom" value="${isEdit?escapeHtml(existing.musician4||''):''}"/></div>
      <div class="fc-field"><label>Key</label><input id="sl-key" value="${isEdit?escapeHtml(existing.key||''):''}"/></div>
      <div class="fc-field"><label>BPM</label><input type="number" step="1" id="sl-bpm" value="${isEdit&&existing.bpm!=null?existing.bpm:''}"/></div>
    </div>
    <div class="fc-field"><label>Link to Track</label><input id="sl-demolink" placeholder="https://open.spotify.com/… or drive link" value="${isEdit?escapeHtml(existing.demoLink||''):''}"/></div>

    <div class="fc-subsection-title" style="margin-top:0;">Release Info</div>
    <div class="fc-form-grid">
      <div class="fc-field"><label>ISRC</label><input id="sl-isrc" placeholder="QZZ7R2469162" value="${isEdit?escapeHtml(existing.isrc||''):''}"/></div>
      <div class="fc-field"><label>UPC</label><input id="sl-upc" placeholder="199097560334" value="${isEdit?escapeHtml(existing.upc||''):''}"/></div>
      <div class="fc-field"><label>Release Date</label><input type="date" id="sl-release-date" value="${isEdit?(existing.releaseDate||''):''}"/></div>
    </div>

    <div class="fc-field"><label>MP3</label>
      ${ isEdit && existing.audioPath ? `
        <audio controls preload="none" src="${songAudioUrl(existing)}" style="width:100%; margin-bottom:6px;"></audio>
        <label style="display:flex; align-items:center; gap:6px; text-transform:none; font-family:inherit; font-size:13px;">
          <input type="checkbox" id="sl-audio-remove" style="width:auto;"/> Remove this audio file
        </label>
      ` : '' }
      <input type="file" id="sl-audio" accept="audio/*"/>
    </div>

    <div class="fc-field">
      <label>Timestamps</label>
      <div id="sl-markers">${(isEdit?existing.audioMarkers:[]).map(m=>markerRowHtml(m.label, m.seconds)).join('')}</div>
      <button class="fc-btn small ghost" id="sl-add-marker" type="button">+ Add timestamp</button>
      <div class="fc-note" style="margin-top:6px;">Time as m:ss (e.g. 1:24). Click a timestamp chip under the player to jump there.</div>
    </div>

    <div class="fc-modal-actions">
      ${isEdit ? '<button class="fc-btn ghost" id="sl-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>' : ''}
      <button class="fc-btn ghost" id="sl-cancel">Cancel</button>
      <button class="fc-btn" id="sl-save">${isEdit?'Save changes':'Save song'}</button>
    </div>
  `);
  modal.querySelector('.fc-modal').classList.add('wide');
  modal.querySelector('#sl-cancel').addEventListener('click', ()=>modal.remove());
  modal.querySelector('#sl-add-marker').addEventListener('click', ()=>{
    const wrap = modal.querySelector('#sl-markers');
    wrap.insertAdjacentHTML('beforeend', markerRowHtml('', null));
    wireMarkerRemoveButtons(modal);
  });
  wireMarkerRemoveButtons(modal);

  if(isEdit){
    modal.querySelector('#sl-delete').addEventListener('click', async ()=>{
      if(!confirm('Delete this song? It will also be removed from any setlists.')) return;
      state.setlist = state.setlist.filter(x=>x.id!==existing.id);
      state.setlistItems = state.setlistItems.filter(it=>it.songId!==existing.id);
      renderSetlist(); modal.remove();
      if(existing.audioPath) await sb.storage.from(FILES_BUCKET).remove([existing.audioPath]);
      const {error} = await sb.from('setlist_songs').delete().eq('id', existing.id);
      if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
    });
  }
  modal.querySelector('#sl-save').addEventListener('click', async ()=>{
    const name = modal.querySelector('#sl-name').value.trim();
    if(!name){ alert('Name is required.'); return; }
    const bpmRaw = modal.querySelector('#sl-bpm').value;
    const demoLinkEl = modal.querySelector('#sl-demolink');
    const audioFile = modal.querySelector('#sl-audio').files[0];
    const removeAudioEl = modal.querySelector('#sl-audio-remove');
    const removeAudio = removeAudioEl ? removeAudioEl.checked : false;
    const status = modal.querySelector('#sl-status').value;

    const markers = [];
    modal.querySelectorAll('#sl-markers .fc-marker-row').forEach(row=>{
      const label = row.querySelector('.marker-label').value.trim();
      const seconds = parseMMSS(row.querySelector('.marker-time').value);
      if(label && seconds!=null) markers.push({label, seconds});
    });

    setStatus('saving…');
    const payload = {
      name,
      musician1_tuning: modal.querySelector('#sl-seamus').value.trim() || null,
      musician2_tuning: modal.querySelector('#sl-fiona').value.trim() || null,
      musician3_tuning: modal.querySelector('#sl-pablo').value.trim() || null,
      musician4_tuning: modal.querySelector('#sl-tom').value.trim() || null,
      song_key: modal.querySelector('#sl-key').value.trim() || null,
      bpm: bpmRaw ? Number(bpmRaw) : null,
      is_demo: status==='demo',
      status: status,
      demo_link: demoLinkEl ? (demoLinkEl.value.trim() || null) : (isEdit ? existing.demoLink : null),
      isrc: modal.querySelector('#sl-isrc').value.trim() || null,
      upc: modal.querySelector('#sl-upc').value.trim() || null,
      release_date: modal.querySelector('#sl-release-date').value || null,
      audio_markers: markers
    };

    if(audioFile){
      const path = storagePathFor(audioFile);
      const { error: upErr } = await sb.storage.from(FILES_BUCKET).upload(path, audioFile);
      if(upErr){ setStatus('Audio upload failed: '+upErr.message, true); return; }
      if(isEdit && existing.audioPath) await sb.storage.from(FILES_BUCKET).remove([existing.audioPath]);
      payload.audio_path = path;
      payload.audio_mime = audioFile.type || null;
      payload.audio_duration_seconds = await probeFileDuration(audioFile);
    } else if(removeAudio && isEdit && existing.audioPath){
      await sb.storage.from(FILES_BUCKET).remove([existing.audioPath]);
      payload.audio_path = null;
      payload.audio_mime = null;
      payload.audio_markers = [];
      payload.audio_duration_seconds = null;
    } else if(isEdit){
      payload.audio_path = existing.audioPath;
      payload.audio_mime = existing.audioMime;
    }

    if(isEdit){
      const prev = {...existing};
      Object.assign(existing, setlistFromRow({
        id: existing.id, sort_order: existing.sortOrder,
        name: payload.name, musician1_tuning: payload.musician1_tuning, musician2_tuning: payload.musician2_tuning,
        musician3_tuning: payload.musician3_tuning, musician4_tuning: payload.musician4_tuning, song_key: payload.song_key,
        bpm: payload.bpm, is_demo: payload.is_demo, status: payload.status, demo_link: payload.demo_link,
        structure_id: existing.structureId, audio_path: payload.audio_path, audio_mime: payload.audio_mime,
        audio_markers: payload.audio_markers, isrc: payload.isrc, upc: payload.upc, release_date: payload.release_date,
        audio_duration_seconds: payload.audio_duration_seconds !== undefined ? payload.audio_duration_seconds : existing.audioDurationSeconds
      }));
      renderSetlist(); modal.remove();
      const {error} = await sb.from('setlist_songs').update(payload).eq('id', existing.id);
      if(error){ console.error(error); Object.assign(existing, prev); renderSetlist(); setStatus('Failed to save: '+error.message, true); }
      else setStatus('synced · ' + new Date().toLocaleTimeString());
    } else {
      payload.sort_order = state.setlist.length + 1;
      modal.remove();
      const {data, error} = await sb.from('setlist_songs').insert({...payload, band_id:currentBandId}).select().single();
      if(error){ setStatus('Failed to add song: '+error.message, true); return; }
      state.setlist.push(setlistFromRow(data));
      renderSetlist();
    }
  });
}

function wireMarkerRemoveButtons(modal){
  modal.querySelectorAll('.marker-remove-row').forEach(btn=>{
    btn.onclick = () => btn.closest('.fc-marker-row').remove();
  });
}

function setupAddSetlist(){
  document.getElementById('add-setlist-btn').addEventListener('click', ()=>openSetlistModal(null));
}

// ---------- song structure & tabs (per-song modal, reachable from the Songs page) ----------

let activeStructureModalRefresh = null;
let draggedSongTabId = null;

function refreshStructureViews(){
  if(activeStructureModalRefresh) activeStructureModalRefresh();
}

async function reorderSongTabs(songId, draggedId, targetId){
  const group = state.tabs.filter(t=>t.songId===songId).sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
  const fromIdx = group.findIndex(t=>t.id===draggedId);
  const toIdx = group.findIndex(t=>t.id===targetId);
  if(fromIdx===-1 || toIdx===-1) return;
  const previousOrder = group.map(t=>({id:t.id, sortOrder:t.sortOrder}));
  const [moved] = group.splice(fromIdx, 1);
  group.splice(toIdx, 0, moved);
  group.forEach((t,i)=>{ t.sortOrder = i+1; });
  refreshStructureViews();
  const results = await Promise.all(group.map(t => sb.from('song_tabs').update({sort_order:t.sortOrder}).eq('id', t.id)));
  const failed = results.find(r=>r.error);
  if(failed){
    console.error(failed.error);
    previousOrder.forEach(prev=>{
      const tab = state.tabs.find(t=>t.id===prev.id);
      if(tab) tab.sortOrder = prev.sortOrder;
    });
    refreshStructureViews();
    setStatus('Failed to save tab order: '+failed.error.message, true);
  }
}

async function addStructureColumn(songId){
  const sortOrder = Math.max(0, ...state.structureColumns.filter(c=>c.songId===songId).map(c=>c.sortOrder||0)) + 1;
  const {data, error} = await sb.from('song_structure_columns').insert({song_id:songId, name:'', sort_order:sortOrder, band_id:currentBandId}).select().single();
  if(error){ setStatus('Failed to add column: '+error.message, true); return; }
  state.structureColumns.push(structureColumnFromRow(data));
  refreshStructureViews();
}

async function renameStructureColumn(colId){
  const col = state.structureColumns.find(c=>c.id===colId);
  if(!col) return;
  const newName = prompt('Rename this column:', col.name);
  if(newName===null) return;
  const prev = col.name;
  col.name = newName.trim();
  refreshStructureViews();
  const {error} = await sb.from('song_structure_columns').update({name:col.name}).eq('id', colId);
  if(error){ console.error(error); col.name = prev; refreshStructureViews(); setStatus('Failed to rename column: '+error.message, true); }
}

async function deleteStructureColumn(colId){
  if(!confirm('Delete this column? Any values in it will be lost.')) return;
  const removed = state.structureColumns.find(c=>c.id===colId);
  state.structureColumns = state.structureColumns.filter(c=>c.id!==colId);
  refreshStructureViews();
  const {error} = await sb.from('song_structure_columns').delete().eq('id', colId);
  if(error){ console.error(error); state.structureColumns.push(removed); refreshStructureViews(); setStatus('Failed to delete column: '+error.message, true); }
}

function structureEditorBodyHtml(structure){
  const cols = state.structureColumns.filter(c=>c.songId===structure.id).sort((a,b)=>a.sortOrder-b.sortOrder);
  const rows = state.structureRows.filter(r=>r.songId===structure.id).sort((a,b)=>a.sortOrder-b.sortOrder);
  const tabs = state.tabs.filter(t=>t.songId===structure.id).sort((a,b)=>a.sortOrder-b.sortOrder);
  return `
    <div class="fc-subsection-title">
      Structure
      <div class="fc-row-actions" style="gap:6px; margin-left:auto;">
        <button class="fc-btn small stcol-add">+ Add column</button>
        <button class="fc-btn small strow-add">+ Add row</button>
      </div>
    </div>
    <div style="overflow-x:auto;">
      <table class="fc-ledger">
        <thead><tr>
          ${ cols.length ? cols.map(c=>`
            <th>
              <div class="fc-col-head">
                <span>${c.name ? escapeHtml(c.name) : '<em>Untitled</em>'}</span>
                <span class="fc-row-actions" style="gap:2px;">
                  <button class="fc-icon-btn edit stcol-rename" data-colid="${c.id}" title="Rename column">✎</button>
                  <button class="fc-icon-btn danger stcol-del" data-colid="${c.id}" title="Delete column">✕</button>
                </span>
              </div>
            </th>
          `).join('') : '' }
          <th></th>
        </tr></thead>
        <tbody>
          ${ rows.length ? rows.map(r=>`
            <tr data-rowid="${r.id}">
              ${ cols.map(c=>`<td>${escapeHtml(r.cells[c.id]||'')||'—'}</td>`).join('') }
              <td>
                <div class="fc-row-actions">
                  <button class="fc-icon-btn edit strow-edit" title="Edit">✎</button>
                  <button class="fc-icon-btn danger strow-del" title="Delete">✕</button>
                </div>
              </td>
            </tr>
          `).join('') : `<tr><td colspan="${cols.length+1}" class="fc-empty">No rows yet.</td></tr>` }
        </tbody>
      </table>
    </div>

    <div class="fc-subsection-title">Tabs<button class="fc-btn small tab-add" style="margin-left:auto;">+ Add tab</button></div>
    ${ tabs.length ? tabs.map(t=>`
      <div class="fc-structure-tab-block" data-tabid="${t.id}" draggable="true">
        <div class="fc-structure-tab-head">
          <span class="fc-tab-handle" title="Drag to reorder">⠿</span>
          <div class="fc-structure-tab-name">${escapeHtml(t.name)}</div>
          <div class="fc-row-actions">
            <button class="fc-icon-btn edit tab-edit" title="Edit">✎</button>
            <button class="fc-icon-btn danger tab-del" title="Delete">✕</button>
          </div>
        </div>
        <div class="fc-structure-pre">${t.content ? escapeHtml(t.content) : '<span class="fc-empty">Empty — click edit to write this tab.</span>'}</div>
      </div>
    `).join('') : '<div class="fc-empty">No tabs yet.</div>' }
  `;
}

function openSongTabsModal(setlistSong){
  const modal = openModal(`<div id="song-tabs-body"></div>`);
  modal.querySelector('.fc-modal').classList.add('wide');

  function wireEditorButtons(structure){
    const body = modal.querySelector('#song-tabs-body');
    body.querySelectorAll('.stcol-add').forEach(btn=>btn.addEventListener('click', ()=>addStructureColumn(structure.id)));
    body.querySelectorAll('.stcol-rename').forEach(btn=>btn.addEventListener('click', ()=>renameStructureColumn(btn.dataset.colid)));
    body.querySelectorAll('.stcol-del').forEach(btn=>btn.addEventListener('click', ()=>deleteStructureColumn(btn.dataset.colid)));
    body.querySelectorAll('.strow-add').forEach(btn=>btn.addEventListener('click', ()=>openStructureRowModal(structure.id, null)));
    body.querySelectorAll('.strow-edit').forEach(btn=>btn.addEventListener('click', e=>{
      const id = e.target.closest('tr').dataset.rowid;
      openStructureRowModal(structure.id, state.structureRows.find(x=>x.id===id));
    }));
    body.querySelectorAll('.strow-del').forEach(btn=>btn.addEventListener('click', async e=>{
      const id = e.target.closest('tr').dataset.rowid;
      if(!confirm('Delete this row?')) return;
      const removed = state.structureRows.find(x=>x.id===id);
      state.structureRows = state.structureRows.filter(x=>x.id!==id);
      refreshStructureViews();
      const {error} = await sb.from('song_structure_rows').delete().eq('id', id);
      if(error){ console.error(error); state.structureRows.push(removed); refreshStructureViews(); setStatus('Failed to delete row: '+error.message, true); }
    }));
    body.querySelectorAll('.fc-structure-tab-block').forEach(block=>{
      block.addEventListener('dragstart', e=>{
        draggedSongTabId = block.dataset.tabid;
        e.dataTransfer.effectAllowed = 'move';
        block.classList.add('dragging');
      });
      block.addEventListener('dragend', ()=>{
        draggedSongTabId = null;
        body.querySelectorAll('.fc-structure-tab-block').forEach(x=>x.classList.remove('dragging','drag-over'));
      });
      block.addEventListener('dragover', e=>{
        e.preventDefault();
        if(block.dataset.tabid === draggedSongTabId) return;
        block.classList.add('drag-over');
      });
      block.addEventListener('dragleave', ()=>block.classList.remove('drag-over'));
      block.addEventListener('drop', e=>{
        e.preventDefault();
        block.classList.remove('drag-over');
        const targetId = block.dataset.tabid;
        if(!draggedSongTabId || draggedSongTabId === targetId) return;
        reorderSongTabs(structure.id, draggedSongTabId, targetId);
      });
    });
    body.querySelectorAll('.tab-add').forEach(btn=>btn.addEventListener('click', ()=>openTabModal(structure.id, null)));
    body.querySelectorAll('.tab-edit').forEach(btn=>btn.addEventListener('click', e=>{
      const id = e.target.closest('.fc-structure-tab-block').dataset.tabid;
      openTabModal(structure.id, state.tabs.find(x=>x.id===id));
    }));
    body.querySelectorAll('.tab-del').forEach(btn=>btn.addEventListener('click', async e=>{
      const id = e.target.closest('.fc-structure-tab-block').dataset.tabid;
      if(!confirm('Delete this tab?')) return;
      const removed = state.tabs.find(x=>x.id===id);
      state.tabs = state.tabs.filter(x=>x.id!==id);
      refreshStructureViews();
      const {error} = await sb.from('song_tabs').delete().eq('id', id);
      if(error){ console.error(error); state.tabs.push(removed); refreshStructureViews(); setStatus('Failed to delete tab: '+error.message, true); }
    }));
  }

  function render(){
    if(!document.body.contains(modal)){ activeStructureModalRefresh = null; return; }
    const body = modal.querySelector('#song-tabs-body');

    if(!setlistSong.structureId){
      const linkable = state.structures.filter(s=>!state.setlist.some(x=>x.structureId===s.id));
      body.innerHTML = `
        <h3>Tabs/Structure/Lyrics — ${escapeHtml(setlistSong.name)}</h3>
        <p class="fc-empty">Nothing here yet for this song.</p>
        ${ linkable.length ? `
          <div class="fc-field"><label>Or link an existing structure</label>
            <select id="stm-link-existing">
              <option value="">— choose —</option>
              ${linkable.map(s=>`<option value="${s.id}">${escapeHtml(s.title)}</option>`).join('')}
            </select>
          </div>
        ` : '' }
        <div class="fc-modal-actions">
          <button class="fc-btn ghost" id="stm-close">Close</button>
          <button class="fc-btn" id="stm-create">+ Create structure &amp; tabs</button>
        </div>
      `;
      body.querySelector('#stm-close').addEventListener('click', ()=>{ activeStructureModalRefresh=null; modal.remove(); });
      body.querySelector('#stm-create').addEventListener('click', async ()=>{
        const {data, error} = await sb.from('song_structures').insert({title:setlistSong.name, band_id:currentBandId}).select().single();
        if(error){ setStatus('Failed to create: '+error.message, true); return; }
        const newStructure = structureFromRow(data);
        state.structures.push(newStructure);
        const {error: linkErr} = await sb.from('setlist_songs').update({structure_id:newStructure.id}).eq('id', setlistSong.id);
        if(linkErr){ setStatus('Failed to link: '+linkErr.message, true); return; }
        setlistSong.structureId = newStructure.id;
        renderSetlist();
        render();
      });
      const linkSelect = body.querySelector('#stm-link-existing');
      if(linkSelect){
        linkSelect.addEventListener('change', async ()=>{
          const chosenId = linkSelect.value;
          if(!chosenId) return;
          const {error} = await sb.from('setlist_songs').update({structure_id:chosenId}).eq('id', setlistSong.id);
          if(error){ setStatus('Failed to link: '+error.message, true); return; }
          setlistSong.structureId = chosenId;
          renderSetlist();
          render();
        });
      }
      return;
    }

    const structure = state.structures.find(s=>s.id===setlistSong.structureId);
    if(!structure){ setlistSong.structureId = null; render(); return; }

    const otherStructures = state.structures.filter(s=>s.id!==structure.id && !state.setlist.some(x=>x.structureId===s.id));

    body.innerHTML = `
      <h3>Tabs/Structure/Lyrics — ${escapeHtml(setlistSong.name)}</h3>
      <div class="fc-subsection-title" style="margin-top:0;">Lyrics</div>
      <textarea id="stm-lyrics" class="fc-structure-textarea" style="min-height:160px;" placeholder="Paste or write lyrics here…">${escapeHtml(structure.lyrics||'')}</textarea>
      <div style="text-align:right; margin-top:8px; margin-bottom:6px;">
        <button class="fc-btn small" id="stm-save-lyrics">Save Lyrics</button>
      </div>
      ${structureEditorBodyHtml(structure)}
      <div class="fc-modal-actions">
        ${ otherStructures.length ? `
          <select id="stm-replace" style="width:auto; margin-right:auto;">
            <option value="">Replace with existing…</option>
            ${otherStructures.map(s=>`<option value="${s.id}">${escapeHtml(s.title)}</option>`).join('')}
          </select>
        ` : '' }
        <button class="fc-btn ghost" id="stm-delete" style="color:var(--red); border-color:var(--red);">Delete structure</button>
        <button class="fc-btn ghost" id="stm-close">Close</button>
      </div>
    `;
    wireEditorButtons(structure);
    body.querySelector('#stm-save-lyrics').addEventListener('click', async ()=>{
      const newLyrics = body.querySelector('#stm-lyrics').value;
      const prev = structure.lyrics;
      structure.lyrics = newLyrics;
      setStatus('saving…');
      const {error} = await sb.from('song_structures').update({content:newLyrics, updated_at:new Date().toISOString()}).eq('id', structure.id);
      if(error){ console.error(error); structure.lyrics = prev; setStatus('Failed to save lyrics: '+error.message, true); }
      else setStatus('synced · ' + new Date().toLocaleTimeString());
    });
    body.querySelector('#stm-close').addEventListener('click', ()=>{ activeStructureModalRefresh=null; modal.remove(); });
    body.querySelector('#stm-delete').addEventListener('click', async ()=>{
      if(!confirm('Delete this structure and all its rows/tabs? This cannot be undone.')) return;
      const structId = structure.id;
      state.structures = state.structures.filter(x=>x.id!==structId);
      state.structureColumns = state.structureColumns.filter(c=>c.songId!==structId);
      state.structureRows = state.structureRows.filter(r=>r.songId!==structId);
      state.tabs = state.tabs.filter(t=>t.songId!==structId);
      setlistSong.structureId = null;
      renderSetlist();
      render();
      const {error} = await sb.from('song_structures').delete().eq('id', structId);
      if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
    });
    const replaceSelect = body.querySelector('#stm-replace');
    if(replaceSelect){
      replaceSelect.addEventListener('change', async ()=>{
        const chosenId = replaceSelect.value;
        if(!chosenId) return;
        const {error} = await sb.from('setlist_songs').update({structure_id:chosenId}).eq('id', setlistSong.id);
        if(error){ setStatus('Failed to link: '+error.message, true); return; }
        setlistSong.structureId = chosenId;
        renderSetlist();
        render();
      });
    }
  }

  activeStructureModalRefresh = render;
  render();
}

function openStructureRowModal(songId, existing){
  const isEdit = !!existing;
  const cols = state.structureColumns.filter(c=>c.songId===songId).sort((a,b)=>a.sortOrder-b.sortOrder);
  const modal = openModal(`
    <h3>${isEdit ? 'Edit row' : 'Add a row'}</h3>
    ${ cols.length ? cols.map(c=>`
      <div class="fc-field">
        <label>${c.name ? escapeHtml(c.name) : 'Untitled column'}</label>
        <input class="sr-cell" data-colid="${c.id}" value="${isEdit?escapeHtml(existing.cells[c.id]||''):''}"/>
      </div>
    `).join('') : '<div class="fc-note" style="margin-top:0;">This song has no columns yet — add one first with "+ Add column".</div>' }
    <div class="fc-modal-actions">
      ${isEdit ? '<button class="fc-btn ghost" id="sr-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>' : ''}
      <button class="fc-btn ghost" id="sr-cancel">Cancel</button>
      <button class="fc-btn" id="sr-save">${isEdit?'Save changes':'Add row'}</button>
    </div>
  `);
  modal.querySelector('#sr-cancel').addEventListener('click', ()=>modal.remove());
  if(isEdit){
    modal.querySelector('#sr-delete').addEventListener('click', async ()=>{
      if(!confirm('Delete this row?')) return;
      state.structureRows = state.structureRows.filter(x=>x.id!==existing.id);
      refreshStructureViews(); modal.remove();
      const {error} = await sb.from('song_structure_rows').delete().eq('id', existing.id);
      if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
    });
  }
  modal.querySelector('#sr-save').addEventListener('click', async ()=>{
    const cells = {};
    modal.querySelectorAll('.sr-cell').forEach(input=>{ cells[input.dataset.colid] = input.value.trim(); });
    if(isEdit){
      const prev = {...existing};
      existing.cells = cells;
      refreshStructureViews(); modal.remove();
      const {error} = await sb.from('song_structure_rows').update({cells}).eq('id', existing.id);
      if(error){ console.error(error); Object.assign(existing, prev); refreshStructureViews(); setStatus('Failed to save: '+error.message, true); }
    } else {
      const payload = { song_id:songId, cells, sort_order: state.structureRows.filter(r=>r.songId===songId).length + 1 };
      modal.remove();
      const {data, error} = await sb.from('song_structure_rows').insert({...payload, band_id:currentBandId}).select().single();
      if(error){ setStatus('Failed to add row: '+error.message, true); return; }
      state.structureRows.push(structureRowFromRow(data));
      refreshStructureViews();
    }
  });
}

function openTabModal(songId, existing){
  const isEdit = !!existing;
  const modal = openModal(`
    <h3>${isEdit ? 'Edit tab' : 'Add a tab'}</h3>
    <div class="fc-field"><label>Name</label><input id="tb-name" placeholder="Chorus Lead" value="${isEdit?escapeHtml(existing.name):''}"/></div>
    <div class="fc-field"><label>Tab (plain text)</label><textarea id="tb-content" class="fc-structure-textarea" placeholder="E|---|&#10;B|---|&#10;G|---|&#10;D|---|&#10;A|---|&#10;E|---|">${isEdit?escapeHtml(existing.content):''}</textarea></div>
    <div class="fc-modal-actions">
      ${isEdit ? '<button class="fc-btn ghost" id="tb-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>' : ''}
      <button class="fc-btn ghost" id="tb-cancel">Cancel</button>
      <button class="fc-btn" id="tb-save">${isEdit?'Save changes':'Add tab'}</button>
    </div>
  `);
  modal.querySelector('.fc-modal').classList.add('wide');
  modal.querySelector('#tb-cancel').addEventListener('click', ()=>modal.remove());
  if(isEdit){
    modal.querySelector('#tb-delete').addEventListener('click', async ()=>{
      if(!confirm('Delete this tab?')) return;
      state.tabs = state.tabs.filter(x=>x.id!==existing.id);
      refreshStructureViews(); modal.remove();
      const {error} = await sb.from('song_tabs').delete().eq('id', existing.id);
      if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
    });
  }
  modal.querySelector('#tb-save').addEventListener('click', async ()=>{
    const name = modal.querySelector('#tb-name').value.trim() || 'New Tab';
    const content = modal.querySelector('#tb-content').value;
    if(isEdit){
      const prev = {...existing};
      existing.name = name; existing.content = content;
      refreshStructureViews(); modal.remove();
      const {error} = await sb.from('song_tabs').update({name, content}).eq('id', existing.id);
      if(error){ console.error(error); Object.assign(existing, prev); refreshStructureViews(); setStatus('Failed to save: '+error.message, true); }
    } else {
      const payload = { song_id:songId, name, content, sort_order: state.tabs.filter(t=>t.songId===songId).length + 1 };
      modal.remove();
      const {data, error} = await sb.from('song_tabs').insert({...payload, band_id:currentBandId}).select().single();
      if(error){ setStatus('Failed to add tab: '+error.message, true); return; }
      state.tabs.push(tabFromRow(data));
      refreshStructureViews();
    }
  });
}

// ---------- practices ----------
function renderPractices(){
  const tbody = document.querySelector('#practices-table tbody');
  const sorted = [...state.practices].sort((a,b)=>(a.date||'').localeCompare(b.date||''));
  if(sorted.length===0){
    tbody.innerHTML = `<tr><td colspan="5" class="fc-empty">No practices scheduled yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = sorted.map(p=>`
    <tr data-id="${p.id}">
      <td>${fmtDate(p.date)}</td>
      <td>${escapeHtml(p.time||'—')}</td>
      <td>${escapeHtml(p.location||'—')}</td>
      <td>${(()=>{ const g = gearSummary(p.gear); return g ? escapeHtml(g) : '—'; })()}</td>
      <td>
        <div class="fc-row-actions">
          <button class="fc-icon-btn edit practice-edit" title="Edit">✎</button>
          <button class="fc-icon-btn danger practice-del" title="Remove">✕</button>
        </div>
      </td>
    </tr>
  `).join('');
  tbody.querySelectorAll('.practice-edit').forEach(btn=>{
    btn.addEventListener('click', e=>{
      const id = e.target.closest('tr').dataset.id;
      openPracticeModal(state.practices.find(x=>x.id===id));
    });
  });
  tbody.querySelectorAll('.practice-del').forEach(btn=>{
    btn.addEventListener('click', async e=>{
      const id = e.target.closest('tr').dataset.id;
      if(!confirm('Delete this practice?')) return;
      const removed = state.practices.find(x=>x.id===id);
      state.practices = state.practices.filter(x=>x.id!==id);
      refreshPracticeViews();
      const {error} = await sb.from('practices').delete().eq('id', id);
      if(error){ console.error(error); state.practices.push(removed); refreshPracticeViews(); setStatus('Failed to delete: '+error.message, true); }
    });
  });
}

// Practices show up in three places (Practice Schedule table, Shows tab's
// Upcoming Events, Home's Upcoming Events) — refresh all three together so an
// add/edit/delete shows up everywhere instantly instead of waiting on the
// realtime round-trip.
function refreshPracticeViews(){
  renderPractices();
  renderHomeUpcomingShows();
}

function openPracticeModal(existing){
  const isEdit = !!existing;
  const modal = openModal(`
    <h3>${isEdit ? 'Edit practice' : 'Add a practice'}</h3>
    <div class="fc-form-grid">
      <div class="fc-field"><label>Date</label><input type="date" id="pr-date" value="${isEdit?(existing.date||''):todayISO()}"/></div>
      <div class="fc-field"><label>Time</label><input type="time" id="pr-time" value="${isEdit?(existing.time||''):''}"/></div>
    </div>
    <div class="fc-field"><label>Location</label><input id="pr-location" placeholder="Mai/son" value="${isEdit?escapeHtml(existing.location||''):''}"/></div>
    ${gearFieldsHtml('pr', existing?existing.gear:null)}
    <div class="fc-modal-actions">
      ${isEdit ? '<button class="fc-btn ghost" id="pr-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>' : ''}
      <button class="fc-btn ghost" id="pr-cancel">Cancel</button>
      <button class="fc-btn" id="pr-save">${isEdit?'Save changes':'Add practice'}</button>
    </div>
  `);
  modal.querySelector('#pr-cancel').addEventListener('click', ()=>modal.remove());
  if(isEdit){
    modal.querySelector('#pr-delete').addEventListener('click', async ()=>{
      if(!confirm('Delete this practice?')) return;
      state.practices = state.practices.filter(x=>x.id!==existing.id);
      refreshPracticeViews(); modal.remove();
      const {error} = await sb.from('practices').delete().eq('id', existing.id);
      if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
    });
  }
  modal.querySelector('#pr-save').addEventListener('click', async ()=>{
    const payload = {
      practice_date: modal.querySelector('#pr-date').value || null,
      practice_time: modal.querySelector('#pr-time').value || null,
      location: modal.querySelector('#pr-location').value.trim() || null,
      gear: readGearFromForm('pr', modal)
    };
    if(isEdit){
      const prev = {...existing};
      Object.assign(existing, practiceFromRow({...payload, id:existing.id}));
      refreshPracticeViews(); modal.remove();
      const {error} = await sb.from('practices').update(payload).eq('id', existing.id);
      if(error){ console.error(error); Object.assign(existing, prev); refreshPracticeViews(); setStatus('Failed to save: '+error.message, true); }
    } else {
      modal.remove();
      const {data, error} = await sb.from('practices').insert({...payload, band_id:currentBandId}).select().single();
      if(error){ setStatus('Failed to add: '+error.message, true); return; }
      state.practices.push(practiceFromRow(data));
      refreshPracticeViews();
    }
  });
}

function setupAddPractice(){
  ['add-practice-btn','add-practice-home-btn'].forEach(id=>{
    const btn = document.getElementById(id);
    if(btn) btn.addEventListener('click', ()=>openPracticeModal(null));
  });
}

// ---------- events ----------
function renderEvents(){
  const tbody = document.querySelector('#events-table tbody');
  if(!tbody) return;
  const sorted = [...state.events].sort((a,b)=>(a.date||'').localeCompare(b.date||''));
  if(sorted.length===0){
    tbody.innerHTML = `<tr><td colspan="6" class="fc-empty">No events logged yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = sorted.map(e=>`
    <tr data-id="${e.id}">
      <td>${fmtDate(e.date)}</td>
      <td>${escapeHtml(e.time||'—')}</td>
      <td>${escapeHtml(e.name)}</td>
      <td>${escapeHtml(e.location||'—')}</td>
      <td>${(()=>{ const g = gearSummary(e.gear); return g || '—'; })()}</td>
      <td>
        <div class="fc-row-actions">
          <button class="fc-icon-btn edit event-edit" title="Edit">✎</button>
          <button class="fc-icon-btn danger event-del" title="Remove">✕</button>
        </div>
      </td>
    </tr>
  `).join('');
  tbody.querySelectorAll('.event-edit').forEach(btn=>{
    btn.addEventListener('click', e=>{
      const id = e.target.closest('tr').dataset.id;
      openEventModal(state.events.find(x=>x.id===id));
    });
  });
  tbody.querySelectorAll('.event-del').forEach(btn=>{
    btn.addEventListener('click', async e=>{
      const id = e.target.closest('tr').dataset.id;
      if(!confirm('Delete this event?')) return;
      const removed = state.events.find(x=>x.id===id);
      state.events = state.events.filter(x=>x.id!==id);
      refreshEventViews();
      const {error} = await sb.from('events').delete().eq('id', id);
      if(error){ console.error(error); state.events.push(removed); refreshEventViews(); setStatus('Failed to delete: '+error.message, true); }
    });
  });
}

// Events show up in two places (Event Log table, Home's Upcoming Events) —
// refresh both together, same reasoning as refreshPracticeViews.
function refreshEventViews(){
  renderEvents();
  renderHomeUpcomingShows();
}

function openEventModal(existing){
  const isEdit = !!existing;
  const modal = openModal(`
    <h3>${isEdit ? 'Edit event' : 'Add an event'}</h3>
    <div class="fc-field"><label>Name</label><input id="ev-name" placeholder="Live Session" value="${isEdit?escapeHtml(existing.name):''}"/></div>
    <div class="fc-form-grid">
      <div class="fc-field"><label>Date</label><input type="date" id="ev-date" value="${isEdit?(existing.date||''):todayISO()}"/></div>
      <div class="fc-field"><label>Time</label><input type="time" id="ev-time" value="${isEdit?(existing.time||''):''}"/></div>
    </div>
    <div class="fc-field"><label>Location</label><input id="ev-location" placeholder="Studio, venue, etc." value="${isEdit?escapeHtml(existing.location||''):''}"/></div>
    ${gearFieldsHtml('ev', existing?existing.gear:null)}
    <div class="fc-modal-actions">
      ${isEdit ? '<button class="fc-btn ghost" id="ev-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>' : ''}
      <button class="fc-btn ghost" id="ev-cancel">Cancel</button>
      <button class="fc-btn" id="ev-save">${isEdit?'Save changes':'Add event'}</button>
    </div>
  `);
  modal.querySelector('#ev-cancel').addEventListener('click', ()=>modal.remove());
  if(isEdit){
    modal.querySelector('#ev-delete').addEventListener('click', async ()=>{
      if(!confirm('Delete this event?')) return;
      state.events = state.events.filter(x=>x.id!==existing.id);
      refreshEventViews(); modal.remove();
      const {error} = await sb.from('events').delete().eq('id', existing.id);
      if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
    });
  }
  modal.querySelector('#ev-save').addEventListener('click', async ()=>{
    const name = modal.querySelector('#ev-name').value.trim();
    if(!name){ alert('Name is required.'); return; }
    const payload = {
      name,
      event_date: modal.querySelector('#ev-date').value || null,
      event_time: modal.querySelector('#ev-time').value || null,
      location: modal.querySelector('#ev-location').value.trim() || null,
      gear: readGearFromForm('ev', modal)
    };
    if(isEdit){
      const prev = {...existing};
      Object.assign(existing, eventFromRow({...payload, id:existing.id}));
      refreshEventViews(); modal.remove();
      const {error} = await sb.from('events').update(payload).eq('id', existing.id);
      if(error){ console.error(error); Object.assign(existing, prev); refreshEventViews(); setStatus('Failed to save: '+error.message, true); }
    } else {
      modal.remove();
      const {data, error} = await sb.from('events').insert({...payload, band_id:currentBandId}).select().single();
      if(error){ setStatus('Failed to add: '+error.message, true); return; }
      state.events.push(eventFromRow(data));
      refreshEventViews();
    }
  });
}

function setupAddEvent(){
  ['add-event-btn','add-event-home-btn'].forEach(id=>{
    const btn = document.getElementById(id);
    if(btn) btn.addEventListener('click', ()=>openEventModal(null));
  });
}

// ---------- home: upcoming shows (mirrors the Shows tab's upcoming list) ----------
// ---------- home: Upcoming Events (shows + practices merged, moved here from the Shows tab) ----------
function renderHomeUpcomingShows(){
  const wrap = document.getElementById('home-upcoming-shows');
  const upcomingShows = state.shows.filter(s=>showStatus(s)==='upcoming').map(s=>({type:'show', date:s.date, item:s}));
  const upcomingPractices = state.practices.filter(p=>p.date && p.date >= todayISO()).map(p=>({type:'practice', date:p.date, item:p}));
  const upcomingEvents = state.events.filter(e=>e.date && e.date >= todayISO()).map(e=>({type:'event', date:e.date, item:e}));
  const upcomingCombined = [...upcomingShows, ...upcomingPractices, ...upcomingEvents].sort((a,b)=>(a.date||'').localeCompare(b.date||''));

  if(upcomingCombined.length===0){
    wrap.innerHTML = '<div class="fc-empty">Nothing booked yet. Add a show, practice, or event above.</div>';
    return;
  }
  wrap.innerHTML = upcomingCombined.map(x => {
    if(x.type==='show') return showCardHtml(x.item);
    if(x.type==='practice') return practiceCardHtml(x.item);
    return eventCardHtml(x.item);
  }).join('');
  wrap.querySelectorAll('.show-card-edit').forEach(btn=>{
    btn.addEventListener('click', e=>{
      const id = e.target.closest('.fc-show-card').dataset.id;
      openShowModal(state.shows.find(x=>x.id===id));
    });
  });
  wrap.querySelectorAll('.practice-card-edit').forEach(btn=>{
    btn.addEventListener('click', e=>{
      const id = e.target.closest('.fc-show-card').dataset.id;
      openPracticeModal(state.practices.find(x=>x.id===id));
    });
  });
  wrap.querySelectorAll('.event-card-edit').forEach(btn=>{
    btn.addEventListener('click', e=>{
      const id = e.target.closest('.fc-show-card').dataset.id;
      openEventModal(state.events.find(x=>x.id===id));
    });
  });
}

// ---------- files (documents: stage plots, tech riders, etc.) ----------
function fileIconLabel(mimeType, fileName){
  const ext = (fileName.split('.').pop()||'').toUpperCase();
  return ext.slice(0,4) || 'FILE';
}
function isImage(mimeType){ return mimeType && mimeType.startsWith('image/'); }
function docPublicUrl(doc){
  return sb.storage.from(FILES_BUCKET).getPublicUrl(doc.filePath).data.publicUrl;
}
function fmtFileSize(bytes){
  if(bytes==null) return '';
  if(bytes < 1024) return bytes + ' B';
  if(bytes < 1024*1024) return (bytes/1024).toFixed(0) + ' KB';
  return (bytes/(1024*1024)).toFixed(1) + ' MB';
}

function renderDocuments(){
  const tbody = document.querySelector('#documents-table tbody');
  if(state.documents.length===0){
    tbody.innerHTML = `<tr><td colspan="5" class="fc-empty">No files yet — drag something into the box above.</td></tr>`;
    return;
  }
  const sorted = [...state.documents].sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  tbody.innerHTML = sorted.map(d=>`
    <tr data-id="${d.id}">
      <td>${ isImage(d.mimeType) ? `<img class="fc-doc-thumb" src="${docPublicUrl(d)}" alt="">` : `<div class="fc-doc-icon">${escapeHtml(fileIconLabel(d.mimeType, d.fileName))}</div>` }</td>
      <td>${escapeHtml(d.name)}</td>
      <td>${d.date ? fmtDate(d.date) : '—'}</td>
      <td>
        <a class="fc-link-name" href="${docPublicUrl(d)}" target="_blank" rel="noopener" download="${escapeHtml(d.fileName)}">${escapeHtml(d.fileName)}</a>
        <span class="fc-doc-filename">${fmtFileSize(d.fileSize)}</span>
      </td>
      <td>
        <div class="fc-row-actions">
          <button class="fc-icon-btn edit doc-edit" title="Edit / replace">✎</button>
          <button class="fc-icon-btn danger doc-del" title="Delete">✕</button>
        </div>
      </td>
    </tr>
  `).join('');

  tbody.querySelectorAll('.doc-edit').forEach(btn=>{
    btn.addEventListener('click', e=>{
      const id = e.target.closest('tr').dataset.id;
      openDocumentModal(state.documents.find(x=>x.id===id));
    });
  });
  tbody.querySelectorAll('.doc-del').forEach(btn=>{
    btn.addEventListener('click', async e=>{
      const id = e.target.closest('tr').dataset.id;
      if(!confirm('Delete this file? This removes it permanently.')) return;
      const removed = state.documents.find(x=>x.id===id);
      state.documents = state.documents.filter(x=>x.id!==id);
      renderDocuments();
      await sb.storage.from(FILES_BUCKET).remove([removed.filePath]);
      const {error} = await sb.from('documents').delete().eq('id', id);
      if(error){ console.error(error); state.documents.push(removed); renderDocuments(); setStatus('Failed to delete: '+error.message, true); }
    });
  });
}

function storagePathFor(file){
  const rand = Math.random().toString(36).slice(2,10);
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${Date.now()}-${rand}-${safeName}`;
}

async function uploadOneFile(file){
  const path = storagePathFor(file);
  const { error: upErr } = await sb.storage.from(FILES_BUCKET).upload(path, file);
  if(upErr){ setStatus('Upload failed: '+upErr.message, true); return null; }
  const nameGuess = file.name.replace(/\.[^.]+$/, '');
  const payload = {
    name: nameGuess,
    doc_date: todayISO(),
    file_path: path,
    file_name: file.name,
    mime_type: file.type || null,
    file_size: file.size || null
  };
  const {data, error} = await sb.from('documents').insert({...payload, band_id:currentBandId}).select().single();
  if(error){ setStatus('Failed to save file record: '+error.message, true); return null; }
  return documentFromRow(data);
}

async function handleFiles(fileList){
  const files = Array.from(fileList);
  if(files.length===0) return;
  setStatus('uploading ' + files.length + ' file' + (files.length>1?'s':'') + '…');
  const uploaded = [];
  for(const file of files){
    const doc = await uploadOneFile(file);
    if(doc){ state.documents.push(doc); uploaded.push(doc); }
  }
  renderDocuments();
  setStatus('synced · ' + new Date().toLocaleTimeString());
  // for a single file, immediately offer to rename/date it while it's top of mind
  if(uploaded.length===1){
    openDocumentModal(uploaded[0]);
  }
}

function setupDropzone(){
  const zone = document.getElementById('dropzone');
  const input = document.getElementById('file-input');
  zone.addEventListener('click', ()=>input.click());
  input.addEventListener('change', ()=>{ handleFiles(input.files); input.value=''; });
  ['dragenter','dragover'].forEach(evt=>{
    zone.addEventListener(evt, e=>{ e.preventDefault(); zone.classList.add('dragover'); });
  });
  ['dragleave','drop'].forEach(evt=>{
    zone.addEventListener(evt, e=>{ e.preventDefault(); zone.classList.remove('dragover'); });
  });
  zone.addEventListener('drop', e=>{
    if(e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
  });
}

function openDocumentModal(existing){
  const modal = openModal(`
    <h3>Edit file</h3>
    <div class="fc-field"><label>Name</label><input id="doc-name" value="${escapeHtml(existing.name)}"/></div>
    <div class="fc-field"><label>Date</label><input type="date" id="doc-date" value="${existing.date||''}"/></div>
    <div class="fc-field"><label>Current file</label>
      <div class="fc-note" style="margin-top:0;">${escapeHtml(existing.fileName)} ${fmtFileSize(existing.fileSize)}</div>
    </div>
    <div class="fc-field"><label>Replace file (optional)</label><input type="file" id="doc-replace"/></div>
    <div class="fc-modal-actions">
      <button class="fc-btn ghost" id="doc-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>
      <button class="fc-btn ghost" id="doc-cancel">Cancel</button>
      <button class="fc-btn" id="doc-save">Save changes</button>
    </div>
  `);
  modal.querySelector('#doc-cancel').addEventListener('click', ()=>modal.remove());
  modal.querySelector('#doc-delete').addEventListener('click', async ()=>{
    if(!confirm('Delete this file? This removes it permanently.')) return;
    state.documents = state.documents.filter(x=>x.id!==existing.id);
    renderDocuments(); modal.remove();
    await sb.storage.from(FILES_BUCKET).remove([existing.filePath]);
    const {error} = await sb.from('documents').delete().eq('id', existing.id);
    if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
  });
  modal.querySelector('#doc-save').addEventListener('click', async ()=>{
    const name = modal.querySelector('#doc-name').value.trim() || existing.name;
    const date = modal.querySelector('#doc-date').value || null;
    const replaceInput = modal.querySelector('#doc-replace');
    const newFile = replaceInput.files && replaceInput.files[0];

    setStatus('saving…');
    let payload = { name, doc_date: date };
    let newFilePath = null, newFileName = null, newMime = null, newSize = null;

    if(newFile){
      newFilePath = storagePathFor(newFile);
      const { error: upErr } = await sb.storage.from(FILES_BUCKET).upload(newFilePath, newFile);
      if(upErr){ setStatus('Upload failed: '+upErr.message, true); return; }
      await sb.storage.from(FILES_BUCKET).remove([existing.filePath]);
      newFileName = newFile.name;
      newMime = newFile.type || null;
      newSize = newFile.size || null;
      payload.file_path = newFilePath;
      payload.file_name = newFileName;
      payload.mime_type = newMime;
      payload.file_size = newSize;
    }

    const prev = {...existing};
    existing.name = name;
    existing.date = date;
    if(newFile){
      existing.filePath = newFilePath;
      existing.fileName = newFileName;
      existing.mimeType = newMime;
      existing.fileSize = newSize;
    }
    renderDocuments(); modal.remove();

    const {error} = await sb.from('documents').update(payload).eq('id', existing.id);
    if(error){ console.error(error); Object.assign(existing, prev); renderDocuments(); setStatus('Failed to save: '+error.message, true); }
    else setStatus('synced · ' + new Date().toLocaleTimeString());
  });
}

// ---------- inventory ----------
let activeInventoryView = 'total'; // 'total' | 'category:<Name>' | a sheet uuid

function getActiveInventoryItems(){
  if(activeInventoryView === 'total') return state.inventory;
  if(activeInventoryView.startsWith('category:')){
    const cat = activeInventoryView.slice('category:'.length);
    return state.inventory.filter(i=>i.category===cat);
  }
  // custom sheet: items checked into inventory_sheet_items for this sheet
  const ids = new Set(state.inventorySheetItems.filter(si=>si.sheetId===activeInventoryView).map(si=>si.inventoryId));
  return state.inventory.filter(i=>ids.has(i.id));
}

function renderInventorySheetMenu(){
  const wrap = document.getElementById('inventory-sheet-menu');
  const categoriesPresent = [...new Set(state.inventory.map(i=>i.category))].sort();
  const pills = [];
  pills.push(`<button class="fc-sheet-pill ${activeInventoryView==='total'?'active':''}" data-view="total">Total</button>`);
  categoriesPresent.forEach(cat=>{
    const view = 'category:'+cat;
    pills.push(`<button class="fc-sheet-pill ${activeInventoryView===view?'active':''}" data-view="${escapeHtml(view)}">${escapeHtml(cat)}</button>`);
  });
  [...state.inventorySheets].sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0)).forEach(s=>{
    pills.push(`<button class="fc-sheet-pill ${activeInventoryView===s.id?'active':''}" data-view="${s.id}">${escapeHtml(s.name)}</button>`);
  });
  pills.push(`<button class="fc-sheet-pill new-sheet" id="new-inventory-sheet-btn">+ New Inventory</button>`);
  wrap.innerHTML = pills.join('');

  wrap.querySelectorAll('.fc-sheet-pill[data-view]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      activeInventoryView = btn.dataset.view;
      renderInventoryTab();
    });
  });
  document.getElementById('new-inventory-sheet-btn').addEventListener('click', async ()=>{
    const sortOrder = Math.max(0, ...state.inventorySheets.map(s=>s.sortOrder||0)) + 1;
    const {data, error} = await sb.from('inventory_sheets').insert({name:'New Inventory', sort_order:sortOrder, band_id:currentBandId}).select().single();
    if(error){ setStatus('Failed to create sheet: '+error.message, true); return; }
    state.inventorySheets.push(inventorySheetFromRow(data));
    activeInventoryView = data.id;
    renderInventoryTab();
  });
}

function renderInventoryTab(){
  renderInventorySheetMenu();
  renderInventorySummary();

  const isCustomSheet = !['total'].includes(activeInventoryView) && !activeInventoryView.startsWith('category:');
  document.getElementById('inventory-table-view').style.display = isCustomSheet ? 'none' : 'block';
  document.getElementById('inventory-sheet-view').style.display = isCustomSheet ? 'block' : 'none';

  if(isCustomSheet){
    renderInventorySheetChecklist();
  } else {
    document.getElementById('inventory-list-title').textContent = activeInventoryView==='total' ? 'Gear List' : activeInventoryView.slice('category:'.length);
    renderInventory();
  }
}

function renderInventorySummary(){
  const items = getActiveInventoryItems();
  const totalItems = items.length;
  const totalValue = items.reduce((a,i)=>a+(Number(i.value)||0),0);

  document.getElementById('inventory-summary').innerHTML = `
    <div class="fc-receipt-item"><div class="l">Total Items</div><div class="v">${totalItems}</div></div>
    <div class="fc-receipt-item"><div class="l">Total Value</div><div class="v" style="color:var(--green)">${fmtMoney(totalValue)}</div></div>
  `;

  const counts = {};
  items.forEach(i=>{ const c = i.category||'Other'; counts[c] = (counts[c]||0)+1; });
  const entries = Object.entries(counts).sort((a,b)=>b[1]-a[1]);
  const max = Math.max(1, ...entries.map(([,v])=>v));
  const wrap = document.getElementById('inventory-categories');
  if(entries.length===0){
    wrap.innerHTML = '<div class="fc-empty">No gear logged yet.</div>';
  } else {
    wrap.innerHTML = entries.map(([cat,count])=>{
      const pct = Math.round(count/max*100);
      return `
        <div class="fc-cat-row">
          <div class="fc-cat-label">${escapeHtml(cat)}</div>
          <div class="fc-cat-bar-track"><div class="fc-cat-bar" style="width:${pct}%; background:var(--violet);"></div></div>
          <div class="fc-cat-val">${count}</div>
        </div>
      `;
    }).join('');
  }
}

// ---------- inventory: Total / per-category table ----------
let draggedInventoryId = null;

function inventoryPhotoUrl(inv){
  if(!inv.photoPath) return null;
  return sb.storage.from(FILES_BUCKET).getPublicUrl(inv.photoPath).data.publicUrl;
}

function renderInventory(){
  const tbody = document.querySelector('#inventory-table tbody');
  const items = activeInventoryView==='total' ? state.inventory : getActiveInventoryItems();
  const sorted = [...items].sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
  if(sorted.length===0){
    tbody.innerHTML = `<tr><td colspan="8" class="fc-empty">No gear logged yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = sorted.map(inv=>`
    <tr data-id="${inv.id}" draggable="true">
      <td><span class="fc-row-handle" title="Drag to reorder">⠿</span></td>
      <td>${ inv.photoPath ? `<img class="fc-doc-thumb" src="${inventoryPhotoUrl(inv)}" alt="">` : `<div class="fc-doc-icon">—</div>` }</td>
      <td>${escapeHtml(inv.item)}</td>
      <td>${escapeHtml(inv.serialNumber||'—')}</td>
      <td><span class="fc-tag">${escapeHtml(inv.category)}</span></td>
      <td>${escapeHtml(inv.owner||'—')}</td>
      <td>${inv.value!=null ? fmtMoney(inv.value) : '—'}</td>
      <td>
        <div class="fc-row-actions">
          <button class="fc-icon-btn edit inv-edit" title="Edit">✎</button>
          <button class="fc-icon-btn danger inv-del" title="Delete">✕</button>
        </div>
      </td>
    </tr>
  `).join('');

  tbody.querySelectorAll('tr').forEach(row=>{
    row.addEventListener('dragstart', e=>{
      draggedInventoryId = row.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', ()=>{
      draggedInventoryId = null;
      tbody.querySelectorAll('tr').forEach(x=>x.classList.remove('dragging','drag-over'));
    });
    row.addEventListener('dragover', e=>{
      e.preventDefault();
      if(row.dataset.id === draggedInventoryId) return;
      row.classList.add('drag-over');
    });
    row.addEventListener('dragleave', ()=>{ row.classList.remove('drag-over'); });
    row.addEventListener('drop', e=>{
      e.preventDefault();
      row.classList.remove('drag-over');
      const targetId = row.dataset.id;
      if(!draggedInventoryId || draggedInventoryId === targetId) return;
      reorderInventory(draggedInventoryId, targetId);
    });
  });

  tbody.querySelectorAll('.inv-edit').forEach(btn=>{
    btn.addEventListener('click', e=>{
      const id = e.target.closest('tr').dataset.id;
      openInventoryModal(state.inventory.find(x=>x.id===id));
    });
  });
  tbody.querySelectorAll('.inv-del').forEach(btn=>{
    btn.addEventListener('click', async e=>{
      const id = e.target.closest('tr').dataset.id;
      if(!confirm('Delete this inventory item? This removes it everywhere, including any custom sheets it belongs to.')) return;
      const removed = state.inventory.find(x=>x.id===id);
      state.inventory = state.inventory.filter(x=>x.id!==id);
      state.inventorySheetItems = state.inventorySheetItems.filter(si=>si.inventoryId!==id);
      renderInventoryTab();
      if(removed.photoPath) await sb.storage.from(FILES_BUCKET).remove([removed.photoPath]);
      const {error} = await sb.from('inventory').delete().eq('id', id);
      if(error){ console.error(error); state.inventory.push(removed); renderInventoryTab(); setStatus('Failed to delete: '+error.message, true); }
    });
  });
}

async function reorderInventory(draggedId, targetId){
  const sorted = [...state.inventory].sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
  const fromIdx = sorted.findIndex(t=>t.id===draggedId);
  const toIdx = sorted.findIndex(t=>t.id===targetId);
  if(fromIdx===-1 || toIdx===-1) return;
  const [moved] = sorted.splice(fromIdx, 1);
  sorted.splice(toIdx, 0, moved);
  sorted.forEach((t,i)=>{ t.sortOrder = i+1; });
  renderInventory();
  const results = await Promise.all(sorted.map(t => sb.from('inventory').update({sort_order:t.sortOrder}).eq('id', t.id)));
  const failed = results.find(r=>r.error);
  if(failed){ console.error(failed.error); setStatus('Failed to save new order: '+failed.error.message, true); await loadAll(); }
}

function openInventoryModal(existing){
  const isEdit = !!existing;
  const defaultCategory = activeInventoryView.startsWith('category:') ? activeInventoryView.slice('category:'.length) : null;
  const modal = openModal(`
    <h3>${isEdit ? 'Edit item' : 'Add an item'}</h3>
    <div class="fc-field"><label>Item</label><input id="inv-item" placeholder="SM57" value="${isEdit?escapeHtml(existing.item):''}"/></div>
    <div class="fc-form-grid">
      <div class="fc-field"><label>Serial Number</label><input id="inv-serial" placeholder="US12345" value="${isEdit?escapeHtml(existing.serialNumber||''):''}"/></div>
      <div class="fc-field"><label>Value ($)</label><input type="number" step="0.01" id="inv-value" placeholder="120" value="${isEdit&&existing.value!=null?existing.value:''}"/></div>
      <div class="fc-field">
        <label>Category</label>
        <select id="inv-category">
          ${INVENTORY_CATEGORIES.map(c=>`<option value="${escapeHtml(c)}" ${(isEdit?existing.category===c:defaultCategory===c)?'selected':''}>${escapeHtml(c)}</option>`).join('')}
        </select>
      </div>
      <div class="fc-field"><label>Owner</label><input id="inv-owner" placeholder="Band / Sam / etc." value="${isEdit?escapeHtml(existing.owner||''):''}"/></div>
    </div>
    ${ isEdit && existing.photoPath ? `<div class="fc-field"><label>Current photo</label><img class="fc-doc-thumb" style="width:80px;height:80px;" src="${inventoryPhotoUrl(existing)}"></div>` : '' }
    <div class="fc-field"><label>${isEdit && existing.photoPath ? 'Replace photo' : 'Photo'} (optional)</label><input type="file" id="inv-photo" accept="image/*"/></div>
    <div class="fc-modal-actions">
      ${isEdit ? '<button class="fc-btn ghost" id="inv-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>' : ''}
      <button class="fc-btn ghost" id="inv-cancel">Cancel</button>
      <button class="fc-btn" id="inv-save">${isEdit?'Save changes':'Add item'}</button>
    </div>
  `);
  modal.querySelector('#inv-cancel').addEventListener('click', ()=>modal.remove());
  if(isEdit){
    modal.querySelector('#inv-delete').addEventListener('click', async ()=>{
      if(!confirm('Delete this inventory item? This removes it everywhere, including any custom sheets it belongs to.')) return;
      state.inventory = state.inventory.filter(x=>x.id!==existing.id);
      state.inventorySheetItems = state.inventorySheetItems.filter(si=>si.inventoryId!==existing.id);
      renderInventoryTab(); modal.remove();
      if(existing.photoPath) await sb.storage.from(FILES_BUCKET).remove([existing.photoPath]);
      const {error} = await sb.from('inventory').delete().eq('id', existing.id);
      if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
    });
  }
  modal.querySelector('#inv-save').addEventListener('click', async ()=>{
    const item = modal.querySelector('#inv-item').value.trim();
    if(!item){ alert('Item name is required.'); return; }
    const photoFile = modal.querySelector('#inv-photo').files[0];
    setStatus('saving…');
    const payload = {
      item,
      category: modal.querySelector('#inv-category').value,
      owner: modal.querySelector('#inv-owner').value.trim() || null,
      serial_number: modal.querySelector('#inv-serial').value.trim() || null,
      value: modal.querySelector('#inv-value').value ? Number(modal.querySelector('#inv-value').value) : null
    };
    if(photoFile){
      const path = storagePathFor(photoFile);
      const { error: upErr } = await sb.storage.from(FILES_BUCKET).upload(path, photoFile);
      if(upErr){ setStatus('Photo upload failed: '+upErr.message, true); return; }
      if(isEdit && existing.photoPath) await sb.storage.from(FILES_BUCKET).remove([existing.photoPath]);
      payload.photo_path = path;
      payload.photo_mime = photoFile.type || null;
    }
    if(isEdit){
      const prev = {...existing};
      existing.item = payload.item; existing.category = payload.category; existing.owner = payload.owner;
      existing.serialNumber = payload.serial_number; existing.value = payload.value;
      if(photoFile){ existing.photoPath = payload.photo_path; existing.photoMime = payload.photo_mime; }
      renderInventoryTab(); modal.remove();
      const {error} = await sb.from('inventory').update(payload).eq('id', existing.id);
      if(error){ console.error(error); Object.assign(existing, prev); renderInventoryTab(); setStatus('Failed to save: '+error.message, true); }
      else setStatus('synced · ' + new Date().toLocaleTimeString());
    } else {
      payload.sort_order = Math.max(0, ...state.inventory.map(x=>x.sortOrder||0)) + 1;
      modal.remove();
      const {data, error} = await sb.from('inventory').insert({...payload, band_id:currentBandId}).select().single();
      if(error){ setStatus('Failed to add item: '+error.message, true); return; }
      state.inventory.push(inventoryFromRow(data));
      renderInventoryTab();
    }
  });
}

function setupAddInventory(){
  document.getElementById('add-inventory-btn').addEventListener('click', ()=>openInventoryModal(null));
}

// ---------- inventory: custom sheet checklist ----------
function renderInventorySheetChecklist(){
  const sheet = state.inventorySheets.find(s=>s.id===activeInventoryView);
  if(!sheet) return; // sheet was deleted elsewhere; menu re-render will reset view
  document.getElementById('inventory-sheet-name-display').textContent = sheet.name;

  const checkedIds = new Set(state.inventorySheetItems.filter(si=>si.sheetId===sheet.id).map(si=>si.inventoryId));
  const wrap = document.getElementById('inventory-sheet-checklist');
  if(state.inventory.length===0){
    wrap.innerHTML = '<div class="fc-empty">No gear in the master inventory yet — add some from the Total sheet first.</div>';
    return;
  }
  const byCategory = {};
  [...state.inventory].sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0)).forEach(inv=>{
    const c = inv.category||'Other';
    if(!byCategory[c]) byCategory[c] = [];
    byCategory[c].push(inv);
  });
  wrap.innerHTML = Object.entries(byCategory).map(([cat, items])=>`
    <div class="fc-checklist-group">
      <h4>${escapeHtml(cat)}</h4>
      ${items.map(inv=>`
        <div class="fc-checklist-row">
          <input type="checkbox" class="sheet-item-check" data-inv-id="${inv.id}" ${checkedIds.has(inv.id)?'checked':''}/>
          <span class="fc-checklist-item">${escapeHtml(inv.item)}</span>
          ${inv.owner ? `<span class="fc-checklist-owner">${escapeHtml(inv.owner)}</span>` : ''}
        </div>
      `).join('')}
    </div>
  `).join('');

  wrap.querySelectorAll('.sheet-item-check').forEach(cb=>{
    cb.addEventListener('change', async e=>{
      const invId = e.target.dataset.invId;
      if(e.target.checked){
        const {data, error} = await sb.from('inventory_sheet_items').insert({sheet_id:sheet.id, inventory_id:invId, band_id:currentBandId}).select().single();
        if(error){ console.error(error); e.target.checked = false; setStatus('Failed to save: '+error.message, true); return; }
        state.inventorySheetItems.push(inventorySheetItemFromRow(data));
      } else {
        const rec = state.inventorySheetItems.find(si=>si.sheetId===sheet.id && si.inventoryId===invId);
        state.inventorySheetItems = state.inventorySheetItems.filter(si=>si!==rec);
        const {error} = await sb.from('inventory_sheet_items').delete().eq('sheet_id', sheet.id).eq('inventory_id', invId);
        if(error){ console.error(error); if(rec) state.inventorySheetItems.push(rec); setStatus('Failed to save: '+error.message, true); return; }
      }
      renderInventorySummary();
    });
  });
}

function setupInventorySheetActions(){
  document.getElementById('rename-sheet-btn').addEventListener('click', async ()=>{
    const sheet = state.inventorySheets.find(s=>s.id===activeInventoryView);
    if(!sheet) return;
    const newName = prompt('Rename this inventory sheet:', sheet.name);
    if(!newName || !newName.trim()) return;
    const prev = sheet.name;
    sheet.name = newName.trim();
    renderInventoryTab();
    const {error} = await sb.from('inventory_sheets').update({name:sheet.name}).eq('id', sheet.id);
    if(error){ console.error(error); sheet.name = prev; renderInventoryTab(); setStatus('Failed to rename: '+error.message, true); }
  });
  document.getElementById('delete-sheet-btn').addEventListener('click', async ()=>{
    const sheet = state.inventorySheets.find(s=>s.id===activeInventoryView);
    if(!sheet) return;
    if(!confirm(`Delete the "${sheet.name}" sheet? This won't remove any gear from your inventory.`)) return;
    state.inventorySheets = state.inventorySheets.filter(s=>s.id!==sheet.id);
    state.inventorySheetItems = state.inventorySheetItems.filter(si=>si.sheetId!==sheet.id);
    activeInventoryView = 'total';
    renderInventoryTab();
    const {error} = await sb.from('inventory_sheets').delete().eq('id', sheet.id);
    if(error){ console.error(error); setStatus('Failed to delete sheet: '+error.message, true); await loadAll(); }
  });
}

// ---------- contacts ----------
let draggedContactId = null;

function renderContacts(){
  const tbody = document.querySelector('#contacts-table tbody');
  const sorted = [...state.contacts].sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
  if(sorted.length===0){
    tbody.innerHTML = `<tr><td colspan="8" class="fc-empty">No contacts yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = sorted.map(c=>`
    <tr data-id="${c.id}" draggable="true">
      <td><span class="fc-row-handle" title="Drag to reorder">⠿</span></td>
      <td>${escapeHtml(c.name)}</td>
      <td>${c.email ? `<a class="fc-link-name" href="mailto:${escapeHtml(c.email)}">${escapeHtml(c.email)}</a>` : '—'}</td>
      <td>${c.phone ? `<a class="fc-link-name" href="tel:${escapeHtml(c.phone)}">${escapeHtml(c.phone)}</a>` : '—'}</td>
      <td>${escapeHtml(c.role||'—')}</td>
      <td>${c.instagram ? `<a class="fc-link-name" href="${escapeHtml(c.instagram.startsWith('http')?c.instagram:'https://instagram.com/'+c.instagram.replace(/^@/,''))}" target="_blank" rel="noopener">${escapeHtml(c.instagram)}</a>` : '—'}</td>
      <td>${c.website ? `<a class="fc-link-name" href="${escapeHtml(c.website.startsWith('http')?c.website:'https://'+c.website)}" target="_blank" rel="noopener">${escapeHtml(c.website)}</a>` : '—'}</td>
      <td>
        <div class="fc-row-actions">
          <button class="fc-icon-btn edit contact-edit" title="Edit">✎</button>
          <button class="fc-icon-btn danger contact-del" title="Delete">✕</button>
        </div>
      </td>
    </tr>
  `).join('');

  tbody.querySelectorAll('tr').forEach(row=>{
    row.addEventListener('dragstart', e=>{
      draggedContactId = row.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', ()=>{
      draggedContactId = null;
      tbody.querySelectorAll('tr').forEach(x=>x.classList.remove('dragging','drag-over'));
    });
    row.addEventListener('dragover', e=>{
      e.preventDefault();
      if(row.dataset.id === draggedContactId) return;
      row.classList.add('drag-over');
    });
    row.addEventListener('dragleave', ()=>{ row.classList.remove('drag-over'); });
    row.addEventListener('drop', e=>{
      e.preventDefault();
      row.classList.remove('drag-over');
      const targetId = row.dataset.id;
      if(!draggedContactId || draggedContactId === targetId) return;
      reorderContacts(draggedContactId, targetId);
    });
  });

  tbody.querySelectorAll('.contact-edit').forEach(btn=>{
    btn.addEventListener('click', e=>{
      const id = e.target.closest('tr').dataset.id;
      openContactModal(state.contacts.find(x=>x.id===id));
    });
  });
  tbody.querySelectorAll('.contact-del').forEach(btn=>{
    btn.addEventListener('click', async e=>{
      const id = e.target.closest('tr').dataset.id;
      if(!confirm('Delete this contact?')) return;
      const removed = state.contacts.find(x=>x.id===id);
      state.contacts = state.contacts.filter(x=>x.id!==id);
      renderContacts();
      const {error} = await sb.from('contacts').delete().eq('id', id);
      if(error){ console.error(error); state.contacts.push(removed); renderContacts(); setStatus('Failed to delete: '+error.message, true); }
    });
  });
}

async function reorderContacts(draggedId, targetId){
  const sorted = [...state.contacts].sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));
  const fromIdx = sorted.findIndex(t=>t.id===draggedId);
  const toIdx = sorted.findIndex(t=>t.id===targetId);
  if(fromIdx===-1 || toIdx===-1) return;
  const [moved] = sorted.splice(fromIdx, 1);
  sorted.splice(toIdx, 0, moved);
  sorted.forEach((t,i)=>{ t.sortOrder = i+1; });
  renderContacts();
  const results = await Promise.all(sorted.map(t => sb.from('contacts').update({sort_order:t.sortOrder}).eq('id', t.id)));
  const failed = results.find(r=>r.error);
  if(failed){ console.error(failed.error); setStatus('Failed to save new order: '+failed.error.message, true); await loadAll(); }
}

function openContactModal(existing){
  const isEdit = !!existing;
  const modal = openModal(`
    <h3>${isEdit ? 'Edit contact' : 'Add a contact'}</h3>
    <div class="fc-field"><label>Name</label><input id="ct-name" placeholder="Jane Doe" value="${isEdit?escapeHtml(existing.name):''}"/></div>
    <div class="fc-form-grid">
      <div class="fc-field"><label>Email</label><input type="email" id="ct-email" placeholder="jane@email.com" value="${isEdit?escapeHtml(existing.email||''):''}"/></div>
      <div class="fc-field"><label>Phone</label><input id="ct-phone" placeholder="514-555-0123" value="${isEdit?escapeHtml(existing.phone||''):''}"/></div>
    </div>
    <div class="fc-field"><label>Role</label><input id="ct-role" placeholder="Booking agent, sound engineer…" value="${isEdit?escapeHtml(existing.role||''):''}"/></div>
    <div class="fc-form-grid">
      <div class="fc-field"><label>Instagram</label><input id="ct-instagram" placeholder="@handle" value="${isEdit?escapeHtml(existing.instagram||''):''}"/></div>
      <div class="fc-field"><label>Website</label><input id="ct-website" placeholder="example.com" value="${isEdit?escapeHtml(existing.website||''):''}"/></div>
    </div>
    <div class="fc-modal-actions">
      ${isEdit ? '<button class="fc-btn ghost" id="ct-delete" style="margin-right:auto; color:var(--red); border-color:var(--red);">Delete</button>' : ''}
      <button class="fc-btn ghost" id="ct-cancel">Cancel</button>
      <button class="fc-btn" id="ct-save">${isEdit?'Save changes':'Add contact'}</button>
    </div>
  `);
  modal.querySelector('#ct-cancel').addEventListener('click', ()=>modal.remove());
  if(isEdit){
    modal.querySelector('#ct-delete').addEventListener('click', async ()=>{
      if(!confirm('Delete this contact?')) return;
      state.contacts = state.contacts.filter(x=>x.id!==existing.id);
      renderContacts(); modal.remove();
      const {error} = await sb.from('contacts').delete().eq('id', existing.id);
      if(error){ console.error(error); setStatus('Failed to delete: '+error.message, true); await loadAll(); }
    });
  }
  modal.querySelector('#ct-save').addEventListener('click', async ()=>{
    const name = modal.querySelector('#ct-name').value.trim();
    if(!name){ alert('Name is required.'); return; }
    const payload = {
      name,
      email: modal.querySelector('#ct-email').value.trim() || null,
      phone: modal.querySelector('#ct-phone').value.trim() || null,
      role: modal.querySelector('#ct-role').value.trim() || null,
      instagram: modal.querySelector('#ct-instagram').value.trim() || null,
      website: modal.querySelector('#ct-website').value.trim() || null
    };
    if(isEdit){
      const prev = {...existing};
      Object.assign(existing, contactFromRow({...payload, id:existing.id, sort_order:existing.sortOrder}));
      renderContacts(); modal.remove();
      const {error} = await sb.from('contacts').update(payload).eq('id', existing.id);
      if(error){ console.error(error); Object.assign(existing, prev); renderContacts(); setStatus('Failed to save: '+error.message, true); }
    } else {
      payload.sort_order = Math.max(0, ...state.contacts.map(x=>x.sortOrder||0)) + 1;
      modal.remove();
      const {data, error} = await sb.from('contacts').insert({...payload, band_id:currentBandId}).select().single();
      if(error){ setStatus('Failed to add contact: '+error.message, true); return; }
      state.contacts.push(contactFromRow(data));
      renderContacts();
    }
  });
}

function setupAddContact(){
  document.getElementById('add-contact-btn').addEventListener('click', ()=>openContactModal(null));
}

function openModal(html){
  const backdrop = document.createElement('div');
  backdrop.className = 'fc-modal-backdrop';
  backdrop.innerHTML = `<div class="fc-modal">${html}</div>`;
  backdrop.addEventListener('click',(e)=>{ if(e.target===backdrop) backdrop.remove(); });
  document.body.appendChild(backdrop);
  return backdrop;
}

// ---------- realtime: pick up changes made by other band members ----------
function setupRealtime(){
  sb.channel('band-hub-changes')
    .on('postgres_changes', {event:'*', schema:'public', table:'todos', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'shows', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'transactions', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'links', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'setlist_songs', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'setlists', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'setlist_items', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'song_structures', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'song_structure_columns', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'song_structure_rows', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'song_tabs', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'practices', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'events', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'documents', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'inventory', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'contacts', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'inventory_sheets', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .on('postgres_changes', {event:'*', schema:'public', table:'inventory_sheet_items', filter:`band_id=eq.${currentBandId}`}, loadAll)
    .subscribe();
}

async function initApp(){
  setupTabs();
  setupAddTodo();
  setupAddLink();
  setupAddShow();
  setupAddTxn();
  setupAddSetlist();
  setupAddPractice();
  setupAddEvent();
  setupDropzone();
  setupAddInventory();
  setupInventorySheetActions();
  setupAddContact();
  setupTeamButton();
  await loadAll();
  setupRealtime();
}

const SECTION_LABELS = { shows:'Shows', finances:'Finances', songs:'Songs', documentation:'Documentation', contacts:'Contacts' };

function setupTeamButton(){
  document.getElementById('team-btn').onclick = openTeamModal;
}

async function openTeamModal(){
  const { data: { user } } = await sb.auth.getUser();
  const { data: myMembership } = await sb.from('band_members').select('role').eq('band_id', currentBandId).eq('user_id', user.id).single();
  const isOwner = myMembership && myMembership.role === 'owner';

  const modal = openModal(`<div id="team-modal-body"></div>`);
  modal.querySelector('.fc-modal').classList.add('wide');

  async function render(){
    const body = modal.querySelector('#team-modal-body');
    const [membersRes, restrictedRes, invitesRes] = await Promise.all([
      sb.from('band_members').select('id, role, user_id').eq('band_id', currentBandId),
      sb.from('band_restricted_sections').select('section').eq('band_id', currentBandId),
      isOwner ? sb.from('band_invites').select('*').eq('band_id', currentBandId).eq('status','pending') : Promise.resolve({data:[]}),
    ]);
    let members = membersRes.data || [];
    if(members.length){
      const { data: profilesData } = await sb.from('profiles').select('id, username, email').in('id', members.map(m=>m.user_id));
      const byId = Object.fromEntries((profilesData||[]).map(p=>[p.id,p]));
      members = members.map(m=>({...m, profile: byId[m.user_id]}));
    }
    const restricted = new Set((restrictedRes.data||[]).map(r=>r.section));
    const invites = invitesRes.data || [];

    body.innerHTML = `
      <h3>Team</h3>
      <div class="fc-subsection-title" style="margin-top:0;">Members</div>
      ${members.map(m=>`
        <div class="fc-checklist-row">
          <span class="fc-checklist-item">${escapeHtml(m.profile ? (m.profile.username||m.profile.email) : 'Unknown')}</span>
          <span class="fc-tag">${escapeHtml(m.role)}</span>
        </div>
      `).join('') || '<div class="fc-empty">No members yet.</div>'}

      ${ isOwner ? `
        <div class="fc-subsection-title">Invite Someone</div>
        <div class="fc-field"><label>Email</label><input type="email" id="team-invite-email" placeholder="bandmate@email.com"/></div>
        <button class="fc-btn small" id="team-invite-send">Send Invite</button>

        ${ invites.length ? `
          <div class="fc-subsection-title">Pending Invites</div>
          ${invites.map(inv=>`
            <div class="fc-checklist-row">
              <span class="fc-checklist-item">${escapeHtml(inv.email)}</span>
              <button class="fc-icon-btn danger team-cancel-invite" data-id="${inv.id}" title="Cancel invite">✕</button>
            </div>
          `).join('')}
        ` : '' }

        <div class="fc-subsection-title">Restrict Sections (owner-only when checked)</div>
        <div class="fc-gear-grid">
          ${Object.entries(SECTION_LABELS).map(([key,label])=>`
            <label class="fc-gear-check">
              <input type="checkbox" class="team-section-toggle" data-section="${key}" ${restricted.has(key)?'checked':''}/>
              ${escapeHtml(label)}
            </label>
          `).join('')}
        </div>
      ` : `
        ${ restricted.size ? `<div class="fc-note">Restricted to the owner: ${[...restricted].map(s=>SECTION_LABELS[s]).join(', ')}</div>` : '' }
      `}

      <div class="fc-modal-actions">
        <button class="fc-btn ghost" id="team-close">Close</button>
      </div>
    `;

    body.querySelector('#team-close').addEventListener('click', ()=>modal.remove());

    if(isOwner){
      body.querySelector('#team-invite-send').addEventListener('click', async ()=>{
        const emailInput = body.querySelector('#team-invite-email');
        const email = emailInput.value.trim();
        if(!email) return;
        const { error } = await sb.from('band_invites').insert({ band_id:currentBandId, email, invited_by:user.id });
        if(error){ alert('Failed to invite: '+error.message); return; }
        emailInput.value = '';
        await render();
      });
      body.querySelectorAll('.team-cancel-invite').forEach(btn=>{
        btn.addEventListener('click', async ()=>{
          await sb.from('band_invites').delete().eq('id', btn.dataset.id);
          await render();
        });
      });
      body.querySelectorAll('.team-section-toggle').forEach(cb=>{
        cb.addEventListener('change', async ()=>{
          const section = cb.dataset.section;
          if(cb.checked){
            const { error } = await sb.from('band_restricted_sections').insert({ band_id:currentBandId, section });
            if(error){ alert('Failed to restrict: '+error.message); cb.checked=false; }
          } else {
            const { error } = await sb.from('band_restricted_sections').delete().eq('band_id', currentBandId).eq('section', section);
            if(error){ alert('Failed to update: '+error.message); cb.checked=true; }
          }
        });
      });
    }
  }

  await render();
}

// ============================================================
// Real authentication (Supabase Auth) + multi-tenant project/band model.
// Every table is scoped by band_id, enforced server-side via RLS — the
// client-side currentBandId below is for UX (which band's data to show),
// not the actual security boundary. The security boundary is in the
// database: a user can only ever read/write rows belonging to a band
// under a project they own.
// ============================================================
let currentBandId = null;
let currentProject = null;

function showScreen(id){
  ['site-lock','dashboard-screen'].forEach(s=>{
    document.getElementById(s).style.display = (s===id) ? 'flex' : 'none';
  });
  document.body.classList.add('locked'); // hides the main app header/content
}

function showApp(){
  document.body.classList.remove('locked');
  ['site-lock','dashboard-screen'].forEach(s=>{
    document.getElementById(s).style.display = 'none';
  });
}

// ---------- sign in / sign up / forgot password ----------
function showLockPanel(panel){
  ['lock-signin','lock-signup','lock-forgot'].forEach(id=>{
    document.getElementById(id).style.display = (id===panel) ? 'block' : 'none';
  });
}

function setupSiteLock(){
  const emailInput = document.getElementById('lock-email');
  const passInput = document.getElementById('lock-password');
  const errorEl = document.getElementById('lock-error');
  async function attemptSignIn(){
    errorEl.style.display = 'none';
    const email = emailInput.value.trim();
    const password = passInput.value;
    if(!email || !password) return;
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if(error){ errorEl.textContent = error.message; errorEl.style.display = 'block'; return; }
    afterLogin();
  }
  document.getElementById('lock-submit').addEventListener('click', attemptSignIn);
  [emailInput, passInput].forEach(el=>{
    el.addEventListener('keydown', e=>{ if(e.key==='Enter') attemptSignIn(); });
  });

  document.getElementById('show-signup').addEventListener('click', e=>{ e.preventDefault(); showLockPanel('lock-signup'); });
  document.getElementById('show-signin-from-signup').addEventListener('click', e=>{ e.preventDefault(); showLockPanel('lock-signin'); });
  document.getElementById('signup-submit').addEventListener('click', async ()=>{
    const errEl = document.getElementById('signup-error');
    const okEl = document.getElementById('signup-success');
    errEl.style.display = 'none'; okEl.style.display = 'none';
    const username = document.getElementById('signup-username').value.trim();
    const email = document.getElementById('signup-email').value.trim();
    const password = document.getElementById('signup-password').value;
    const confirm = document.getElementById('signup-password-confirm').value;
    if(!username){ errEl.textContent = 'Choose a username.'; errEl.style.display='block'; return; }
    if(!/^[a-zA-Z0-9_]{3,20}$/.test(username)){ errEl.textContent = 'Username must be 3-20 characters: letters, numbers, underscores only.'; errEl.style.display='block'; return; }
    if(!email || !password){ errEl.textContent = 'Email and password are required.'; errEl.style.display='block'; return; }
    if(password.length < 6){ errEl.textContent = 'Password must be at least 6 characters.'; errEl.style.display='block'; return; }
    if(password !== confirm){ errEl.textContent = 'Passwords do not match.'; errEl.style.display='block'; return; }

    const { data, error } = await sb.auth.signUp({ email, password, options: { data: { username } } });
    if(error){ errEl.textContent = error.message; errEl.style.display='block'; return; }
    if(!data.user){ okEl.textContent = 'Account created — check your email to confirm, then sign in.'; okEl.style.display='block'; return; }

    if(!data.session){
      // Email confirmation is required on this project: there's no logged-in
      // session yet, so we can't create the profile row now (RLS requires
      // auth.uid() to match). The username is safely stored on the auth user's
      // metadata above, and the profile gets created automatically the moment
      // this person actually logs in for the first time — see ensureProfileExists().
      okEl.textContent = 'Account created — check your email to confirm, then sign in.';
      okEl.style.display = 'block';
      return;
    }

    const { error: profileErr } = await sb.from('profiles').insert({ id: data.user.id, username, email });
    if(profileErr){
      if(profileErr.message && profileErr.message.includes('duplicate')){
        errEl.textContent = 'That username is already taken.';
      } else {
        errEl.textContent = profileErr.message;
      }
      errEl.style.display = 'block';
      return;
    }
    afterLogin();
  });

  document.getElementById('show-forgot').addEventListener('click', e=>{ e.preventDefault(); showLockPanel('lock-forgot'); });
  document.getElementById('show-signin-from-forgot').addEventListener('click', e=>{ e.preventDefault(); showLockPanel('lock-signin'); });
  document.getElementById('forgot-submit').addEventListener('click', async ()=>{
    const errEl = document.getElementById('forgot-error');
    const okEl = document.getElementById('forgot-success');
    errEl.style.display = 'none'; okEl.style.display = 'none';
    const email = document.getElementById('forgot-email').value.trim();
    if(!email){ errEl.textContent = 'Enter your email first.'; errEl.style.display='block'; return; }
    const { error } = await sb.auth.resetPasswordForEmail(email);
    if(error){ errEl.textContent = error.message; errEl.style.display='block'; return; }
    okEl.textContent = 'Reset link sent — check your email.';
    okEl.style.display = 'block';
  });
}

async function checkExistingSession(){
  const { data: { session } } = await sb.auth.getSession();
  if(session){ afterLogin(); } else { showScreen('site-lock'); setupSiteLock(); }
}

// Covers the case where signup couldn't create the profile row immediately
// (email confirmation was pending, so there was no session yet to satisfy
// RLS). The username survives on the auth user's own metadata regardless,
// so we can create the profile the moment a real session exists.
async function ensureProfileExists(){
  const { data: { user } } = await sb.auth.getUser();
  if(!user) return;
  const { data: existing } = await sb.from('profiles').select('id').eq('id', user.id).maybeSingle();
  if(existing) return;
  const fallbackUsername = (user.email||'user').split('@')[0].replace(/[^a-zA-Z0-9_]/g,'').slice(0,20) || 'user';
  const username = user.user_metadata?.username || fallbackUsername;
  const { error } = await sb.from('profiles').insert({ id:user.id, username, email:user.email });
  if(error) console.error('Failed to create profile on login:', error);
}

async function afterLogin(){
  await ensureProfileExists();
  showScreen('dashboard-screen');
  await showDashboard();
}

document.getElementById('logout-btn').addEventListener('click', async ()=>{
  await sb.auth.signOut();
  location.reload();
});
document.getElementById('dashboard-logout').addEventListener('click', async e=>{
  e.preventDefault();
  await sb.auth.signOut();
  location.reload();
});
document.getElementById('back-to-dashboard-btn').addEventListener('click', ()=>{
  location.reload();
});

// ---------- dashboard: list + create projects ----------
let draggedProjectId = null;

async function showDashboard(){
  const { data: { user } } = await sb.auth.getUser();
  const { data: profile } = await sb.from('profiles').select('username').eq('id', user.id).single();
  document.getElementById('dashboard-username').textContent = profile ? profile.username : user.email;

  await renderPendingInvites(user);

  const { data: projects, error } = await sb.from('projects').select('*').eq('owner_id', user.id).order('sort_order', {ascending:true});
  window.__dashboardProjects = (error || !projects) ? [] : projects;
  await renderDashboardSection();

  document.getElementById('add-band-project-btn').onclick = () => createProject();
}

async function renderPendingInvites(user){
  const cardEl = document.getElementById('pending-invites-card');
  const listEl = document.getElementById('pending-invites-list');
  const { data: invites } = await sb.from('band_invites').select('*, bands(name)').eq('status', 'pending').ilike('email', user.email);
  if(!invites || invites.length===0){ cardEl.style.display = 'none'; return; }
  cardEl.style.display = 'block';
  listEl.innerHTML = invites.map(inv=>`
    <div class="fc-dashboard-project-row" data-id="${inv.id}">
      <div style="flex:1;"><div class="name">${escapeHtml(inv.bands ? inv.bands.name : 'A band')}</div><div class="fc-note" style="margin:0;">invited you to join</div></div>
      <button class="fc-btn small invite-accept" data-id="${inv.id}">Accept</button>
      <button class="fc-btn small ghost invite-decline" data-id="${inv.id}">Decline</button>
    </div>
  `).join('');
  listEl.querySelectorAll('.invite-accept').forEach(btn=>{
    btn.addEventListener('click', async ()=>{
      const { error } = await sb.rpc('accept_band_invite', { invite_id: btn.dataset.id });
      if(error){ alert('Failed to accept: '+error.message); return; }
      await showDashboard();
    });
  });
  listEl.querySelectorAll('.invite-decline').forEach(btn=>{
    btn.addEventListener('click', async ()=>{
      await sb.from('band_invites').update({ status:'declined' }).eq('id', btn.dataset.id);
      await showDashboard();
    });
  });
}

async function renderDashboardSection(){
  const items = window.__dashboardProjects;
  const listEl = document.getElementById('dashboard-band-list');
  if(items.length===0){
    listEl.innerHTML = `<p class="fc-empty">None yet — add one above.</p>`;
    return;
  }

  // content overview per band: a quick count across the most-visible tables
  const overviews = await Promise.all(items.map(async p=>{
    const { data: bandRow } = await sb.from('bands').select('id').eq('project_id', p.id).limit(1).single();
    if(!bandRow) return '';
    const bandId = bandRow.id;
    const [shows, songs, todosRes] = await Promise.all([
      sb.from('shows').select('id', {count:'exact', head:true}).eq('band_id', bandId),
      sb.from('setlist_songs').select('id', {count:'exact', head:true}).eq('band_id', bandId),
      sb.from('todos').select('id', {count:'exact', head:true}).eq('band_id', bandId),
    ]);
    return `${shows.count||0} shows · ${songs.count||0} songs · ${todosRes.count||0} to-dos`;
  }));

  listEl.innerHTML = items.map((p,i)=>`
    <div class="fc-dashboard-project-row" data-id="${p.id}" draggable="true">
      <span class="fc-row-handle" title="Drag to reorder">⠿</span>
      <div style="flex:1;">
        <div class="name">${escapeHtml(p.name)}</div>
        <div class="fc-note" style="margin:0;">${escapeHtml(overviews[i]||'')}</div>
      </div>
      <button class="fc-icon-btn danger project-del" title="Delete" data-id="${p.id}">✕</button>
      <span class="project-enter" data-id="${p.id}">Enter →</span>
    </div>
  `).join('');

  listEl.querySelectorAll('.fc-dashboard-project-row').forEach(row=>{
    row.addEventListener('dragstart', e=>{
      draggedProjectId = row.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', ()=>{
      draggedProjectId = null;
      listEl.querySelectorAll('.fc-dashboard-project-row').forEach(x=>x.classList.remove('dragging','drag-over'));
    });
    row.addEventListener('dragover', e=>{
      e.preventDefault();
      if(row.dataset.id === draggedProjectId) return;
      row.classList.add('drag-over');
    });
    row.addEventListener('dragleave', ()=>row.classList.remove('drag-over'));
    row.addEventListener('drop', e=>{
      e.preventDefault();
      row.classList.remove('drag-over');
      if(!draggedProjectId || draggedProjectId === row.dataset.id) return;
      reorderProjects(draggedProjectId, row.dataset.id);
    });
  });
  listEl.querySelectorAll('.project-enter').forEach(el=>{
    el.addEventListener('click', ()=>{
      const p = window.__dashboardProjects.find(x=>x.id===el.dataset.id);
      if(p) enterProject(p);
    });
  });
  listEl.querySelectorAll('.project-del').forEach(btn=>{
    btn.addEventListener('click', async e=>{
      e.stopPropagation();
      const id = btn.dataset.id;
      const p = window.__dashboardProjects.find(x=>x.id===id);
      if(!confirm(`Delete "${p.name}"? This permanently removes everything in it.`)) return;
      const { error } = await sb.from('projects').delete().eq('id', id);
      if(error){ alert('Failed to delete: '+error.message); return; }
      window.__dashboardProjects = window.__dashboardProjects.filter(x=>x.id!==id);
      await renderDashboardSection();
    });
  });
}

async function reorderProjects(draggedId, targetId){
  const group = window.__dashboardProjects;
  const fromIdx = group.findIndex(p=>p.id===draggedId);
  const toIdx = group.findIndex(p=>p.id===targetId);
  if(fromIdx===-1 || toIdx===-1) return;
  const [moved] = group.splice(fromIdx, 1);
  group.splice(toIdx, 0, moved);
  group.forEach((p,i)=>{ p.sort_order = i+1; });
  await renderDashboardSection();
  const results = await Promise.all(group.map(p => sb.from('projects').update({sort_order:p.sort_order}).eq('id', p.id)));
  const failed = results.find(r=>r.error);
  if(failed){ console.error(failed.error); alert('Failed to save new order: '+failed.error.message); await showDashboard(); }
}

async function createProject(){
  const name = prompt("Band name:");
  if(!name || !name.trim()) return;
  const { data: { user } } = await sb.auth.getUser();
  const sort_order = window.__dashboardProjects.length + 1;
  const { data: project, error } = await sb.from('projects').insert({ owner_id:user.id, name:name.trim(), project_type:'band', sort_order }).select().single();
  if(error){ alert('Failed to create: '+error.message); return; }

  const { data: band, error: bandErr } = await sb.from('bands').insert({ project_id:project.id, name:project.name }).select().single();
  if(bandErr){ alert('Failed to set up band: '+bandErr.message); return; }

  const { error: memberErr } = await sb.from('band_members').insert({ band_id:band.id, user_id:user.id, role:'owner' });
  if(memberErr){ alert('Failed to set up ownership: '+memberErr.message); return; }

  window.__dashboardProjects.push(project);
  await renderDashboardSection();
}

async function enterProject(project){
  currentProject = project;
  const { data: bands, error } = await sb.from('bands').select('*').eq('project_id', project.id).limit(1);
  if(error || !bands || bands.length===0){ alert('Could not load this band.'); showScreen('dashboard-screen'); return; }
  enterBand(bands[0]);
}

function enterBand(band){
  currentBandId = band.id;
  document.getElementById('current-band-name').textContent = band.name;
  showApp();
  initApp();
}

checkExistingSession();
