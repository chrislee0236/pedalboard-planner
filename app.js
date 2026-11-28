(() => {
  'use strict';
  const ROOT = 'https://raw.githubusercontent.com/PedalPlayground/pedalplayground/master/public';
  const URLS = {
    pedals: `${ROOT}/data/pedals.json`,
    boards: `${ROOT}/data/pedalboards.json`,
    pedalImages: `${ROOT}/images/pedals/`,
    boardImages: `${ROOT}/images/pedalboards/`
  };
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const els = {
    dataState: $('#dataState'), search: $('#pedalSearch'), results: $('#searchResults'), added: $('#addedList'),
    count: $('#pedalCount'), boardSearch: $('#boardSearch'), boardSearchResults: $('#boardSearchResults'), boardWidth: $('#boardWidth'), boardHeight: $('#boardHeight'), unitSelect: $('#unitSelect'), gearPanel: $('#gearPanel'),
    gap: $('#gapInput'), surface: $('#boardSurface'), layer: $('#pedalLayer'), stage: $('#boardStage'), viewport: $('#canvasViewport'),
    setupOverview: $('#setupOverview'), canvasHint: $('#canvasHint'), anchorTray: $('#anchorTray'),
    empty: $('#dropEmpty'), widthLabel: $('#widthLabel'), heightLabel: $('#heightLabel'), dimensionTop: $('#dimensionTop'),
    dimensionSide: $('#dimensionSide'), inspector: $('#inspector'), status: $('#layoutStatus'), area: $('#usedArea'),
    placed: $('#placedCount'), toast: $('#toast'), dialog: $('#pedalDialog'), form: $('#pedalForm'), savedDialog: $('#savedDialog'),
    savedList: $('#savedList'), savedCount: $('#savedCount'), projectTitle: $('#projectTitle')
  };
  const CACHE_KEY = 'board-planner-data-v1';
  const STATE_KEY = 'board-planner-current-v1';
  const SAVED_KEY = 'board-planner-saved-v1';
  const UNIT_KEY = 'board-planner-unit-v1';
  const FAVORITE_KEY = 'board-planner-favorites-v1';
  const PORT_PROFILE_KEY = 'board-planner-jack-profiles-v1';
  const BOARD_OVERHANG_IN = 0.25;
  let unit = localStorage.getItem(UNIT_KEY) === 'in' ? 'in' : 'mm';
  let jackThicknessIn = 0.25;
  let favoriteKeys = new Set(), favoritesOnly = false;
  let pedalCatalog = [], boardCatalog = [], items = [], selectedId = null, currentBoard = null;
  let scale = 28, zoom = 1, toastTimer = 0, drag = null, queryTimer = 0, flowStep = 1, portDraw = null, boardConfirmed = false, layoutGenerated = false;

  const readJSON = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
  const writeJSON = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
  favoriteKeys = new Set(readJSON(FAVORITE_KEY) || []);
  const uid = () => `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const unitFactor = () => unit === 'mm' ? 25.4 : 1;
  const fromUnit = value => (Number(value) || 0) / unitFactor();
  const toUnit = inches => inches * unitFactor();
  const formatMeasure = (inches, digits = 1) => `${toUnit(inches).toFixed(digits).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1')} ${unit}`;
  const formatSize = (w, h, digits = 1) => `${formatMeasure(w, digits)} × ${formatMeasure(h, digits)}`;
  const dimensions = () => ({ w: Math.max(5, fromUnit(els.boardWidth.value) || 24), h: Math.max(4, fromUnit(els.boardHeight.value) || 12) });
  const clearanceIn = () => Math.max(0, fromUnit(els.gap.value));
  function setInputFromInches(input, value, digits = 1) { input.value = Number(toUnit(value).toFixed(digits)); }
  function updateUnitControls() {
    els.unitSelect.value = unit;
    document.querySelectorAll('[data-unit-label]').forEach(label => { label.textContent = unit; });
    const mm = unit === 'mm';
    Object.assign(els.boardWidth, mm ? { min: '127', max: '1524', step: '0.1' } : { min: '5', max: '60', step: '0.1' });
    Object.assign(els.boardHeight, mm ? { min: '101.6', max: '762', step: '0.1' } : { min: '4', max: '30', step: '0.1' });
    Object.assign(els.gap, mm ? { min: '0', max: '76.2', step: '0.1' } : { min: '0', max: '3', step: '0.05' });
    document.querySelectorAll('[name="width"],[name="height"]').forEach(input => Object.assign(input, mm ? { min: '12.7', step: '0.1' } : { min: '0.5', step: '0.01' }));
  }
  const normalize = x => ({ brand: x.Brand || x.brand || '', name: x.Name || x.name || x.Model || x.model || 'Unnamed',
    w: Number(x.Width ?? x.width ?? x.w) || 0, h: Number(x.Height ?? x.height ?? x.h) || 0,
    image: x.Image || x.image || '', key: String(x.Image || x.image || x.Name || x.name || '').split('/').pop().replace(/\.[^.]+$/, '').toLowerCase() });
  const fullName = p => [p.brand, p.name].filter(Boolean).join(' ');
  const pedalModelKey = p => [p.brand || '', p.name || '', p.image || p.key || ''].map(x => String(x).trim().toLowerCase()).join('::');
  const pedalProfileKey = p => p.profileKey || pedalModelKey(p);
  function getJackProfile(p) { const profile = (readJSON(PORT_PROFILE_KEY) || {})[pedalProfileKey(p)]; return Array.isArray(profile?.connectors) ? structuredClone(profile.connectors) : []; }
  function persistJackProfiles() {
    const profiles = readJSON(PORT_PROFILE_KEY) || {};
    for (const item of items) if (item.connectors) profiles[pedalProfileKey(item)] = { w:item.w, h:item.h, connectors:structuredClone(item.connectors), savedAt:Date.now() };
    writeJSON(PORT_PROFILE_KEY, profiles);
  }
  function toggleFavorite(p) {
    const key = pedalModelKey(p);
    if (favoriteKeys.has(key)) favoriteKeys.delete(key); else favoriteKeys.add(key);
    writeJSON(FAVORITE_KEY, [...favoriteKeys]); renderSearch();
  }
  const pedalImage = p => p.image ? URLS.pedalImages + encodeURIComponent(p.image) : '';
  const imgMarkup = (src, alt, cls = '') => src ? `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}" loading="lazy" referrerpolicy="no-referrer">` : `<span class="thumb-placeholder">▧</span>`;
  function notify(message) { els.toast.textContent = message; els.toast.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2300); }

  async function loadCatalog() {
    els.dataState.classList.remove('error');
    els.dataState.innerHTML = '<i></i> 데이터 연결 중';
    try {
      const [pRes, bRes] = await Promise.all([fetch(URLS.pedals, { cache: 'no-cache' }), fetch(URLS.boards, { cache: 'no-cache' })]);
      if (!pRes.ok || !bRes.ok) throw new Error('GitHub 데이터 요청에 실패했습니다.');
      const [pData, bData] = await Promise.all([pRes.json(), bRes.json()]);
      pedalCatalog = pData.map(normalize).filter(p => p.w > 0 && p.h > 0);
      boardCatalog = bData.map(normalize).filter(b => b.w > 0 && b.h > 0);
      writeJSON(CACHE_KEY, { pedals: pData, boards: bData, fetchedAt: Date.now() });
      els.dataState.innerHTML = '<i></i> GitHub 동기화됨';
    } catch (error) {
      const cached = readJSON(CACHE_KEY);
      if (cached?.pedals && cached?.boards) {
        pedalCatalog = cached.pedals.map(normalize).filter(p => p.w > 0 && p.h > 0);
        boardCatalog = cached.boards.map(normalize).filter(b => b.w > 0 && b.h > 0);
        els.dataState.classList.add('error');
        els.dataState.innerHTML = '<i></i> 저장된 데이터 사용 중';
      } else {
        pedalCatalog = [];
        boardCatalog = [];
        els.dataState.classList.add('error');
        els.dataState.innerHTML = '<i></i> 데이터 연결 실패';
        els.results.innerHTML = '<div class="empty-search">데이터에 연결할 수 없습니다.<br>네트워크를 확인하거나 직접 페달을 입력하세요.</div>';
      }
    }
    renderBoardOptions();
    renderSearch();
  }

  function renderBoardOptions(query = els.boardSearch.value, show = false) {
    const q = (query || '').trim().toLowerCase();
    const matches = boardCatalog.map((b, i) => ({ b, i })).filter(({ b }) => !q || `${b.brand} ${b.name}`.toLowerCase().includes(q)).slice(0, 40);
    const direct = `<button class="board-result" data-direct-board="true"><span class="board-result-copy"><strong>직접 크기 입력</strong><span>사용자 지정 보드 크기</span></span><span class="board-result-size">＋</span></button>`;
    const rows = matches.map(({ b, i }) => `<button class="board-result" data-board-index="${i}">${b.image ? `<img src="${esc(URLS.boardImages + b.image)}" alt="" loading="lazy">` : ''}<span class="board-result-copy"><strong>${esc(b.brand)} ${esc(b.name)}</strong><span>${formatSize(b.w, b.h, 1)}</span></span><span class="board-result-size">↗</span></button>`).join('');
    els.boardSearchResults.innerHTML = `${direct}${rows || (q ? '<div class="board-search-empty">일치하는 보드가 없습니다. 직접 크기를 입력해 보세요.</div>' : '')}`;
    els.boardSearchResults.hidden = !show;
  }
  const boardKey = b => `${b.key}-${b.brand}-${b.name}-${b.w}x${b.h}`.toLowerCase();

  function renderSearch() {
    const q = els.search.value.trim().toLowerCase();
    const filter = $('#favoriteFilter');
    if (filter) { filter.classList.toggle('active', favoritesOnly); filter.setAttribute('aria-pressed', String(favoritesOnly)); }
    if (!q && !favoritesOnly) { els.results.innerHTML = '<div class="empty-search">브랜드나 페달명을 검색해 보세요.</div>'; return; }
    const matches = pedalCatalog.filter(p => (!favoritesOnly || favoriteKeys.has(pedalModelKey(p))) && (!q || `${p.brand} ${p.name}`.toLowerCase().includes(q)))
      .sort((a,b) => Number(favoriteKeys.has(pedalModelKey(b))) - Number(favoriteKeys.has(pedalModelKey(a)))).slice(0, 30);
    if (!matches.length) { els.results.innerHTML = `<div class="empty-search">${favoritesOnly && !q ? '즐겨찾기한 페달이 없습니다.' : `‘${esc(q)}’ 검색 결과가 없습니다.`}<br>＋ 버튼으로 직접 추가할 수 있어요.</div>`; return; }
    els.results.innerHTML = matches.map((p, i) => `<button class="pedal-result" data-catalog="${i}" title="${esc(fullName(p))}"><span class="result-thumb">${imgMarkup(pedalImage(p), fullName(p))}</span><span class="result-copy"><strong>${esc(p.name)}</strong><span>${esc(p.brand)} · ${formatSize(p.w, p.h, 1)}</span></span><span class="favorite-star${favoriteKeys.has(pedalModelKey(p))?' active':''}" data-favorite-index="${i}" role="button" tabindex="0" aria-label="${favoriteKeys.has(pedalModelKey(p))?'즐겨찾기 해제':'즐겨찾기 추가'}" aria-pressed="${favoriteKeys.has(pedalModelKey(p))}">★</span><span class="result-add">＋</span></button>`).join('');
    $$('.pedal-result', els.results).forEach((button, i) => button.addEventListener('click', e => { if (e.target.closest('.favorite-star')) return; addPedal(matches[i]); }));
    $$('.favorite-star', els.results).forEach((star, i) => {
      const toggle = e => { e.preventDefault(); e.stopPropagation(); toggleFavorite(matches[i]); };
      star.addEventListener('click', toggle); star.addEventListener('keydown', e => { if (e.key==='Enter'||e.key===' ') toggle(e); });
    });
  }

  function addPedal(p) {
    const item = { id: uid(), brand: p.brand, name: p.name, w: p.w, h: p.h, image: p.image, key: p.key, profileKey:pedalModelKey(p), x: 0.25, y: 0.25, rotation: 0, fixed: false, custom: false, connectors: getJackProfile({ ...p, profileKey:pedalModelKey(p) }) };
    items.push(item); selectedId = item.id; flowStep = 1; layoutGenerated = false; updateWorkflowNav(); saveCurrent(); render(); notify(`${p.name} 보드에 추가됨`);
  }
  function addCustom(data) {
    const title = data.name.trim();
    if (!title) return;
    const parts = title.split('/').map(x => x.trim());
    const item = { id: uid(), brand: parts.length > 1 ? parts[0] : '사용자 입력', name: parts.length > 1 ? parts.slice(1).join(' / ') : parts[0],
      w: fromUnit(data.width), h: fromUnit(data.height), image: '', key: '', x: .25, y: .25, rotation: 0, fixed: false, custom: true, connectors: [] };
    items.push(item); selectedId = item.id; flowStep = 1; layoutGenerated = false; updateWorkflowNav(); saveCurrent(); render(); notify('사용자 페달이 추가됐어요');
  }

  function oriented(item, rotation = item.rotation) { const turn = rotation % 180 !== 0; return { w: turn ? item.h : item.w, h: turn ? item.w : item.h }; }
  function axisForJackCenter(cx, cy) {
    const xEdge = Math.min(Math.abs(cx), Math.abs(1-cx));
    const yEdge = Math.min(Math.abs(cy), Math.abs(1-cy));
    if (xEdge < yEdge - 1e-6) return 'width';
    if (yEdge < xEdge - 1e-6) return 'height';
    // On a corner bisector, choose a stable axis from the starting quadrant.
    if (cx < .5) return 'width';
    if (cy < .5) return 'height';
    return 'width';
  }
  function fitPortToAxis(port, item, axis = port.axis) {
    if (axis === 'height') {
      const cy = port.y + port.h / 2;
      port.h = Math.min(1, jackThicknessIn / item.h);
      port.y = cy - port.h / 2;
    } else {
      const cx = port.x + port.w / 2;
      port.w = Math.min(1, jackThicknessIn / item.w);
      port.x = cx - port.w / 2;
    }
    port.axis = axis;
    return port;
  }
  function preparePorts(item) {
    let changed = false;
    item.connectors = (item.connectors || []).map(c => {
      let port;
      if (Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.w) && Number.isFinite(c.h)) {
        const axis = c.axis === 'width' || c.axis === 'height' ? c.axis : axisForJackCenter(c.x+c.w/2,c.y+c.h/2);
        port = fitPortToAxis({ x:c.x, y:c.y, w:c.w, h:c.h, depth:0, side:'free', axis }, item, axis);
      }
      else {
        const along = Math.max(.12, Number(c.width) || .45), offset = Math.min(100, Math.max(0, Number(c.offset ?? 50))) / 100;
        const side = ['top','right','bottom','left'].includes(c.side) ? c.side : 'top';
        const alongVertical = side === 'left' || side === 'right';
        const w = alongVertical ? jackThicknessIn / item.w : Math.min(1, along / item.w);
        const h = alongVertical ? Math.min(1, along / item.h) : jackThicknessIn / item.h;
        const x = alongVertical ? (side === 'left' ? -w : 1) : (1-w)*offset;
        const y = alongVertical ? (1-h)*offset : (side === 'top' ? -h : 1);
        const axis = alongVertical ? 'width' : 'height';
        port = fitPortToAxis({ x, y, w, h, depth:0, side:'free', axis }, item, axis);
      }
      if (!Number.isFinite(c.x) || !Number.isFinite(c.y) || Math.abs((c.x || 0)-port.x)>1e-6 || Math.abs((c.y || 0)-port.y)>1e-6 || Math.abs((c.w || 0)-port.w)>1e-6 || Math.abs((c.h || 0)-port.h)>1e-6 || Number(c.depth)!==0 || c.side !== 'free' || c.axis !== port.axis) changed = true;
      return port;
    });
    return changed;
  }
  function zonesFor(item, x = item.x, y = item.y, rotation = item.rotation) {
    const body = oriented(item, rotation), zones = [], ports = [];
    for (const c of item.connectors || []) {
      const r = rotation === 90 ? { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w } : c;
      const port = { x: x + r.x * body.w, y: y + r.y * body.h, w: r.w * body.w, h: r.h * body.h };
      ports.push(port);
      zones.push(port);
    }
    return { body: { x, y, w: body.w, h: body.h }, zones, ports };
  }
  function shapesFor(item, x = item.x, y = item.y, rotation = item.rotation) { const g = zonesFor(item, x, y, rotation); return [g.body, ...g.zones]; }
  function overlaps(a, b, gap = 0) { return a.x < b.x + b.w + gap - 1e-6 && a.x + a.w + gap > b.x + 1e-6 && a.y < b.y + b.h + gap - 1e-6 && a.y + a.h + gap > b.y + 1e-6; }
  function validAt(item, x, y, rotation, placed, gap) {
    const { w: bw, h: bh } = dimensions();
    const current = zonesFor(item, x, y, rotation);
    // Allow a small pedal overhang beyond every board edge.
    if (current.body.x < -BOARD_OVERHANG_IN - 1e-6 || current.body.y < -BOARD_OVERHANG_IN - 1e-6 || current.body.x + current.body.w > bw + BOARD_OVERHANG_IN + 1e-6 || current.body.y + current.body.h > bh + BOARD_OVERHANG_IN + 1e-6) return false;
    const clipToBoard = s => {
      const x1 = Math.max(0, s.x), y1 = Math.max(0, s.y), x2 = Math.min(bw, s.x + s.w), y2 = Math.min(bh, s.y + s.h);
      return x2 - x1 > 1e-6 && y2 - y1 > 1e-6 ? { x:x1, y:y1, w:x2-x1, h:y2-y1 } : null;
    };
    const shapes = [current.body, ...current.zones.map(clipToBoard).filter(Boolean)];
    for (const other of placed) {
      const existing = zonesFor(other), otherShapes = [existing.body, ...existing.zones.map(clipToBoard).filter(Boolean)];
      if (overlaps(current.body, existing.body, gap)) return false;
      if (shapes.some(a => otherShapes.some(b => overlaps(a, b)))) return false;
    }
    return true;
  }

  function autoArrange() {
    if (!boardConfirmed) { setFlowStep(2); notify('자동 배치 전에 페달보드를 선택하거나 크기를 지정하세요'); return; }
    const missingPorts = items.filter(i => !(i.connectors || []).length);
    if (missingPorts.length) {
      flowStep = 3; selectedId = missingPorts[0].id; updateWorkflowNav(); render();
      notify(`${missingPorts[0].name}의 잭 영역을 먼저 지정하세요`); return;
    }
    flowStep = 5; updateWorkflowNav(); renderInspector();
    const gap = clearanceIn(), { w: boardW, h: boardH } = dimensions();
    const draft = items.map(i => ({ ...i, connectors: (i.connectors || []).map(c => ({ ...c })) }));
    const fixed = draft.filter(i => i.fixed), moving = draft.filter(i => !i.fixed).sort((a, b) => oriented(b).w * oriented(b).h - oriented(a).w * oriented(a).h);
    for (const f of fixed) if (!validAt(f, f.x, f.y, f.rotation, fixed.filter(x => x.id !== f.id), gap)) { notify('고정된 페달 또는 커넥터 영역이 겹쳐 있어요'); return; }
    const placed = [...fixed], step = .25;
    for (const item of moving) {
      let best = null;
      const preferredRotation = item.w > item.h ? 90 : 0;
      const rotations = [...new Set([preferredRotation, item.rotation, item.rotation === 0 ? 90 : 0])];
      for (const rotation of rotations) {
        for (let y = -BOARD_OVERHANG_IN; y <= boardH + BOARD_OVERHANG_IN; y += step) for (let x = -BOARD_OVERHANG_IN; x <= boardW + BOARD_OVERHANG_IN; x += step) {
          if (!validAt(item, x, y, rotation, placed, gap)) continue;
          const body = oriented(item, rotation), right = x + body.w;
          const bottom = y + body.h;
          // Prefer reusing an existing row's top alignment, even when pedal heights differ.
          const rowPenalty = placed.length ? Math.min(...placed.map(p => Math.abs(y-p.y))) * 6 : 0;
          const portraitPenalty = body.h >= body.w ? 0 : 10 + (body.w-body.h)*.6;
          const overhang = Math.max(0,-x) + Math.max(0,x+body.w-boardW) + Math.max(0,-y) + Math.max(0,y+body.h-boardH);
          const score = bottom * 3 + right + rowPenalty + portraitPenalty + overhang * 50 + (rotation === preferredRotation ? 0 : .05);
          if (!best || score < best.score) best = { x, y, rotation, score, right: Math.max(right, ...placed.map(p => p.x + oriented(p).w)), bottom: Math.max(bottom, ...placed.map(p => p.y + oriented(p).h)), body };
        }
      }
      if (!best) { els.status.textContent = '모든 페달을 배치하지 못했습니다. 보드 크기나 간격을 조정하세요.'; notify('배치 공간이 부족합니다. 크기·간격을 확인하세요.'); return; }
      item.x = best.x; item.y = best.y; item.rotation = best.rotation; placed.push(item);
    }
    items = draft;
    selectedId = items.length ? selectedId || items[0].id : null;
    layoutGenerated = true; saveCurrent(); render(); els.status.textContent = '조건을 만족하는 배치를 찾았습니다'; notify('자동 배치를 완료했어요');
  }

  function render() { renderWorkflowView(); renderBoard(); renderGearList(); renderInspector(); updateStatus(); updateWorkflowNav(); }
  function renderWorkflowView() {
    const setup = flowStep <= 3 || (flowStep === 5 && !layoutGenerated);
    const gearSelection = flowStep === 1;
    els.gearPanel.style.display = gearSelection ? 'flex' : 'none';
    els.setupOverview.hidden = !setup || gearSelection;
    els.viewport.style.display = gearSelection ? 'none' : '';
    els.setupOverview.classList.toggle('port-setup', flowStep === 3);
    $('.board-select-wrap').style.display = flowStep === 2 ? 'flex' : 'none';
    $('.dimension-control').style.display = flowStep >= 2 ? 'flex' : 'none';
    $('.gap-control').style.display = flowStep === 5 ? 'flex' : 'none';
    $('#autoArrange').style.display = flowStep === 5 ? '' : 'none';
    els.stage.style.display = setup ? 'none' : '';
    els.inspector.style.display = setup ? 'none' : '';
    els.canvasHint.style.display = setup ? 'none' : '';
    $('.zoom-controls').style.display = setup ? 'none' : '';
    els.anchorTray.hidden = flowStep !== 4;
    els.viewport.classList.toggle('anchor-placement', flowStep === 4);
    if (!setup) {
      els.canvasHint.innerHTML = flowStep === 4
        ? '<span class="hint-icon">◆</span> 아래 대기 페달을 보드에 드래그하면 기준 위치로 고정됩니다. 배치하지 않을 페달은 자동으로 놓입니다.'
        : layoutGenerated
          ? '<span class="hint-icon">↖</span> 자동 배치 결과를 드래그해 직접 조정하세요 <span class="hint-divider">·</span> 선택 후 <kbd>R</kbd> 회전'
          : '<span class="hint-icon">✳</span> 배치 조건이 준비됐습니다. 자동 배치를 실행하면 보드가 생성됩니다.';
      if (flowStep === 4) renderAnchorTray();
      return;
    }
    const missing = items.filter(i => !(i.connectors || []).length).length;
    if (flowStep === 1) {
      // Gear selection uses its own centered panel; search and selected pedals stay together.
    } else if (flowStep === 2) {
      els.setupOverview.innerHTML = `<span class="setup-kicker">STEP 02 / BOARD</span><h2 class="setup-title">페달보드를 선택하세요</h2><p class="setup-description">상단에서 보드를 검색하거나 크기를 입력하세요. 실제 배치를 고려해 페달은 보드 경계에서 최대 ${formatMeasure(BOARD_OVERHANG_IN,1)}까지 돌출될 수 있습니다.</p><div class="setup-board-preview">${currentBoard?.image ? `<img src="${esc(URLS.boardImages + currentBoard.image)}" alt="${esc(currentBoard.name)}">` : `<strong>${boardConfirmed ? 'CUSTOM BOARD' : 'BOARD NOT SELECTED'}</strong>`}</div><div class="setup-metrics"><span>${esc(currentBoard?.brand || 'Custom')}</span><span>${formatSize(dimensions().w, dimensions().h, 1)}</span><span>${items.length} pedals</span><span>돌출 허용 ${formatMeasure(BOARD_OVERHANG_IN,1)}</span></div><button class="workflow-next" id="boardContinue" ${boardConfirmed?'':'disabled'}>보드 선택 완료 · 잭 위치 설정 →</button>`;
    } else if (flowStep === 3) {
      const item = items.find(i => i.id === selectedId) || items[0];
      if (item) preparePorts(item);
      const done = items.length - missing, index = Math.max(0, items.findIndex(i => i.id === item?.id));
      const pad = .75, canvasRatio = item ? (item.w + pad*2) / (item.h + pad*2) : 1;
      const canvasMaxW = Math.max(240, Math.min(620, els.viewport.clientWidth-100));
      const canvasW = Math.min(canvasMaxW, 360*canvasRatio), canvasH = canvasW/canvasRatio;
      const insetX = item ? pad/(item.w+pad*2)*100 : 5, insetY = item ? pad/(item.h+pad*2)*100 : 5;
      const markerMarkup = item ? item.connectors.map((p,i) => `<span class="port-marker" style="left:${p.x*100}%;top:${p.y*100}%;width:${p.w*100}%;height:${p.h*100}%" title="잭 영역 ${i+1}"></span>`).join('') : '';
      const tabs = items.map((p,i) => `<button class="port-pedal-tab${p.id===item?.id?' active':''}${p.connectors?.length?' complete':''}" data-port-pedal="${esc(p.id)}"><span>${String(i+1).padStart(2,'0')}</span>${esc(p.name)}<b>${p.connectors?.length?'✓':'○'}</b></button>`).join('');
      const portRows = item?.connectors.map((p,i) => `<div class="port-edit-row"><span class="port-index">${String(i+1).padStart(2,'0')}</span><span class="port-range-label">${p.axis==='height'?`사용자 길이 ${formatMeasure(p.w*item.w,1)} · 고정 두께 ${formatMeasure(p.h*item.h,1)}`:`고정 폭 ${formatMeasure(p.w*item.w,1)} · 사용자 길이 ${formatMeasure(p.h*item.h,1)}`}</span><button data-delete-port="${i}" aria-label="잭 영역 삭제">×</button></div>`).join('') || '<div class="port-empty-note">페달 이미지에서 필요한 잭 영역을 원하는 크기로 자유롭게 드래그하세요.</div>';
      els.setupOverview.innerHTML = `<div class="port-setup-head"><div><span class="setup-kicker">STEP 03 / JACK PORTS</span><h2 class="setup-title">페달별 잭 위치를 지정하세요</h2><p class="setup-description">페달 이미지에서 잭이 있는 부분을 드래그해 영역으로 지정하세요. 고정 두께는 설정값이 적용됩니다.</p></div><div class="setup-progress"><b>${done}</b> / ${items.length} 완료</div></div><div class="port-thickness-control"><label for="jackThickness">고정 폭 / 두께</label><input id="jackThickness" type="number" min="${unit==='mm'?1:.04}" step="${unit === 'mm' ? 0.1 : 0.01}" value="${Number(toUnit(jackThicknessIn).toFixed(unit==='mm'?1:2))}"><span>${unit}</span><small>짧은 축은 고정, 긴 축은 드래그 길이</small></div><div class="port-pedal-strip">${tabs}</div>${item ? `<div class="port-editor-viewport"><div class="port-editor-canvas" id="portEditorCanvas" style="width:${canvasW}px;height:${canvasH}px"><div class="port-image-frame" id="portImageFrame" style="left:${insetX}%;top:${insetY}%;width:${100-insetX*2}%;height:${100-insetY*2}%">${item.image?`<img src="${esc(pedalImage(item))}" alt="${esc(fullName(item))}" draggable="false">`:''}<div class="port-draw-layer">${markerMarkup}</div></div></div></div><div class="port-canvas-caption"><span><strong>${esc(fullName(item))}</strong> · ${formatSize(item.w,item.h,1)}</span><span>위치는 자유롭게 지정되며 가장자리에 맞춰 이동하지 않습니다</span></div><div class="port-manager"><div class="port-manager-head"><strong>지정한 잭 영역</strong><span>${item.connectors.length}개</span></div><div class="port-edit-list">${portRows}</div></div><div class="port-screen-footer"><div class="port-screen-nav"><button class="button button-quiet" id="portPrevious" ${index===0?'disabled':''}>← 이전 페달</button><button class="button button-quiet" id="portNext" ${index===items.length-1?'disabled':''}>다음 페달 →</button></div><button class="button button-primary" id="continueFlow">모든 잭 설정 완료 · 기준 페달 고정으로 →</button></div>` : '<div class="setup-empty">페달을 먼저 추가해 주세요.</div>'}`;
      $$('[data-port-pedal]', els.setupOverview).forEach(button => button.onclick = () => { selectedId = button.dataset.portPedal; render(); });
      $('#portPrevious')?.addEventListener('click', () => { if(index>0){selectedId=items[index-1].id;render();} });
      $('#portNext')?.addEventListener('click', () => { if(index<items.length-1){selectedId=items[index+1].id;render();} });
      $('#continueFlow', els.setupOverview)?.addEventListener('click', () => {
        const missingItem = items.find(p => !(p.connectors || []).length);
        if (missingItem) { selectedId = missingItem.id; render(); notify(`${missingItem.name}의 잭 위치를 먼저 지정하세요`); return; }
        setFlowStep(4);
      });
      $('#jackThickness')?.addEventListener('change', e => {
        jackThicknessIn = Math.max(.04, fromUnit(e.target.value));
        for (const pedal of items) { preparePorts(pedal); for (const port of pedal.connectors || []) fitPortToAxis(port, pedal); }
        layoutGenerated = false; saveCurrent(); render();
      });
      $$('[data-delete-port]', els.setupOverview).forEach(button => button.onclick = () => { item.connectors.splice(Number(button.dataset.deletePort),1); layoutGenerated = false; saveCurrent(); render(); });
      const canvas = $('#portEditorCanvas'), imageFrame = $('#portImageFrame');
      if (canvas && imageFrame) attachPortDrawing(canvas, imageFrame, item);
    } else {
      const fixedCount = items.filter(i => i.fixed).length;
      els.setupOverview.innerHTML = `<span class="setup-kicker">STEP 05 / AUTO LAYOUT</span><h2 class="setup-title">배치 조건이 준비됐어요</h2><p class="setup-description">페달과 잭 영역 설정이 완료됐습니다. 자동 배치는 보드 안쪽을 우선 사용하며, 공간이 필요하면 경계에서 최대 ${formatMeasure(BOARD_OVERHANG_IN,1)}까지 허용합니다.</p><div class="setup-metrics"><span>${items.length} pedals</span><span>${items.length - missing} ports ready</span><span>${fixedCount} fixed</span><span>${formatSize(dimensions().w, dimensions().h, 1)}</span><span>돌출 허용 ${formatMeasure(BOARD_OVERHANG_IN,1)}</span></div><button class="workflow-next" id="runSetupAuto">✳ 자동 배치 생성</button>`;
    }
    $$('[data-overview-pedal]', els.setupOverview).forEach(button => button.onclick = () => { selectedId = button.dataset.overviewPedal; render(); });
    $('#boardContinue')?.addEventListener('click', () => { if (!boardConfirmed) { notify('보드를 검색해 선택하거나 크기를 직접 입력하세요'); els.boardSearch.focus(); return; } setFlowStep(3); });
    $('#runSetupAuto')?.addEventListener('click', autoArrange);
  }
  function renderBoard() {
    const { w, h } = dimensions();
    const inspectorSpace = getComputedStyle(els.inspector).display === 'none' ? 60 : els.inspector.offsetWidth + 90;
    const availableW = Math.max(300, els.viewport.clientWidth - inspectorSpace), availableH = Math.max(160, els.viewport.clientHeight - (flowStep === 4 ? 280 : 170));
    scale = Math.max(12, Math.min(40, availableW / w, availableH / h) * zoom);
    const width = w * scale, height = h * scale;
    els.stage.style.width = `${width}px`; els.stage.style.height = `${height}px`;
    els.stage.style.setProperty('--overhang-size', `${BOARD_OVERHANG_IN * scale}px`);
    $('#overhangGuide span').textContent = `각 변 허용 돌출 · ${formatMeasure(BOARD_OVERHANG_IN,1)}`;
    els.surface.style.width = `${width}px`; els.surface.style.height = `${height}px`;
    els.surface.style.backgroundImage = currentBoard?.image ? `linear-gradient(#12151288,#12151288), url("${URLS.boardImages}${encodeURIComponent(currentBoard.image)}")` : '';
    els.surface.style.backgroundSize = '100% 100%';
    els.surface.style.backgroundPosition = 'center';
    els.layer.className = 'pedal-layer';
    els.dimensionTop.style.width = `${width}px`; els.dimensionSide.style.height = `${height}px`;
    els.widthLabel.textContent = formatMeasure(w,1); els.heightLabel.textContent = formatMeasure(h,1);
    const visibleItems = flowStep === 4 ? items.filter(item => item.fixed) : items;
    els.empty.classList.toggle('hidden', visibleItems.length > 0);
    els.empty.innerHTML = flowStep === 4 && !visibleItems.length
      ? '<div class="drop-mark">◆</div><strong>기준 위치를 정할 페달을 놓으세요</strong><span>아래 대기 목록에서 고정할 페달만<br>보드 위로 드래그해 주세요.</span>'
      : '<div class="drop-mark">＋</div><strong>보드가 비어 있어요</strong><span>왼쪽에서 페달을 검색해 추가하거나<br>자동 배치를 실행하세요.</span>';
    els.layer.innerHTML = '';
    visibleItems.forEach(item => {
      const size = oriented(item), geo = zonesFor(item);
      const block = document.createElement('div'); block.className = `pedal-block${selectedId === item.id ? ' selected' : ''}${item.fixed ? ' fixed' : ''}`;
      block.dataset.id = item.id;
      Object.assign(block.style, { left: `${item.x * scale}px`, top: `${item.y * scale}px`, width: `${size.w * scale}px`, height: `${size.h * scale}px` });
      if (item.image) {
        const artWidth = (item.rotation === 90 ? item.w : size.w) * scale, artHeight = (item.rotation === 90 ? item.h : size.h) * scale;
        const markers = geo.ports.map(p => `<span class="port-marker" style="left:${(p.x - item.x) / size.w * 100}%;top:${(p.y - item.y) / size.h * 100}%;width:${p.w / size.w * 100}%;height:${p.h / size.h * 100}%"></span>`).join('');
        block.innerHTML = `<img class="pedal-art${item.rotation === 90 ? ' rotated' : ''}" src="${esc(pedalImage(item))}" alt="${esc(fullName(item))}" loading="lazy" style="width:${artWidth}px;height:${artHeight}px"><span class="pedal-label">${esc(item.name)}</span>${markers}`;
      }
      else block.innerHTML = `<span class="pedal-label">${esc(item.name)}</span>${geo.ports.map(p=>`<span class="port-marker" style="left:${(p.x-item.x)/size.w*100}%;top:${(p.y-item.y)/size.h*100}%;width:${p.w/size.w*100}%;height:${p.h/size.h*100}%"></span>`).join('')}`;
      block.addEventListener('pointerdown', beginDrag); block.addEventListener('click', () => { selectedId = item.id; render(); });
      els.layer.append(block);
    });
  }
  function renderAnchorTray() {
    const waiting = items.filter(item => !item.fixed);
    els.anchorTray.innerHTML = `<div class="anchor-tray-head"><div><span class="eyebrow">OPTIONAL ANCHORS</span><strong>고정할 페달만 보드로 드래그</strong></div><span>${items.filter(i=>i.fixed).length} fixed</span></div>${waiting.length ? `<div class="anchor-tray-items">${waiting.map(item=>`<button class="anchor-item" data-anchor-id="${esc(item.id)}">${item.image?`<img src="${esc(pedalImage(item))}" alt="" draggable="false">`:''}<span><strong>${esc(item.name)}</strong><small>${formatSize(item.w,item.h,1)}</small></span><span class="anchor-grip">⠿</span></button>`).join('')}</div>` : '<div class="anchor-tray-done">모든 페달을 기준 위치로 고정했습니다. 고정하지 않을 페달은 이 목록에 남겨두세요.</div>'}`;
    $$('[data-anchor-id]', els.anchorTray).forEach(button => {
      const item = items.find(i=>i.id===button.dataset.anchorId);
      if (!item) return;
      let start = null, moved = false, ghost = null;
      button.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault(); start = { x:e.clientX, y:e.clientY }; moved = false;
        const move = ev => {
          if (!start) return;
          if (Math.abs(ev.clientX-start.x)+Math.abs(ev.clientY-start.y)>8) moved = true;
          if (moved) {
            if (!ghost) { ghost = document.createElement('div'); ghost.className = 'anchor-drag-ghost'; ghost.innerHTML = `${item.image?`<img src="${esc(pedalImage(item))}" alt="">`:''}<span>${esc(item.name)}</span>`; document.body.append(ghost); }
            ghost.style.left = `${ev.clientX+12}px`; ghost.style.top = `${ev.clientY+12}px`;
          }
        };
        const up = ev => {
          window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
          ghost?.remove(); ghost = null;
          if (!start) return;
          if (moved) {
            const r = els.surface.getBoundingClientRect(), inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
            if (inside) {
              const size = oriented(item), d = dimensions();
              item.x = Math.max(-BOARD_OVERHANG_IN, Math.min(d.w-size.w+BOARD_OVERHANG_IN, (ev.clientX-r.left)/scale-size.w/2));
              item.y = Math.max(-BOARD_OVERHANG_IN, Math.min(d.h-size.h+BOARD_OVERHANG_IN, (ev.clientY-r.top)/scale-size.h/2));
              const otherFixed = items.filter(candidate => candidate.fixed && candidate.id !== item.id);
              if (!validAt(item, item.x, item.y, item.rotation, otherFixed, clearanceIn())) { notify('커넥터 여유와 페달 간격을 확보할 수 있는 위치에 놓아주세요'); }
              else { item.fixed = true; item.anchorPlaced = true; selectedId = item.id; layoutGenerated = false; saveCurrent(); render(); notify(`${item.name} 기준 위치를 고정했어요`); }
            } else notify('기준 페달을 보드 위에 놓아주세요');
          } else { selectedId = item.id; render(); }
          start = null;
        };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      });
    });
  }
  function renderGearList() {
    els.count.textContent = items.length;
    if (!items.length) { els.added.innerHTML = '<div class="list-empty">검색하여 페달을 추가하세요.</div>'; return; }
    els.added.innerHTML = items.map(i => `<div class="gear-row${selectedId === i.id ? ' active' : ''}" data-id="${esc(i.id)}"><span class="gear-thumb">${imgMarkup(pedalImage(i), fullName(i))}</span><span class="gear-copy"><strong>${esc(i.name)}</strong><span>${formatSize(i.w,i.h,1)}</span></span><span class="port-check${i.connectors?.length ? ' ready' : ''}" title="${i.connectors?.length ? '잭 영역 지정 완료' : '잭 영역 지정 필요'}">${i.connectors?.length ? '✓' : '○'}</span><span class="row-lock">${i.fixed ? '◆' : ''}</span><button class="remove-gear" data-remove="${esc(i.id)}" aria-label="${esc(i.name)} 제거">×</button></div>`).join('');
    $$('.gear-row', els.added).forEach(row => { row.addEventListener('click', e => { if (e.target.closest('[data-remove]')) return; selectedId = row.dataset.id; render(); }); });
    $$('[data-remove]', els.added).forEach(btn => btn.addEventListener('click', e => { e.stopPropagation(); items = items.filter(i => i.id !== btn.dataset.remove); if (selectedId === btn.dataset.remove) selectedId = items.at(-1)?.id || null; saveCurrent(); render(); }));
  }

  function renderInspector() {
    if (flowStep === 3) {
      const done = items.filter(i => i.connectors?.length).length;
      els.inspector.innerHTML = `<div class="port-side-panel"><span class="eyebrow">STEP 03 / PORT SETUP</span><div class="inspector-orbit">⌖</div><strong>잭 위치 설정</strong><p>페달 선택, 이미지 편집, 잭 영역 관리를 중앙 화면에서 함께 진행합니다.</p><div class="port-side-count"><b>${done}</b><span> / ${items.length} 페달 완료</span></div><div class="port-side-checklist">${items.map(i=>`<div><span>${esc(i.name)}</span><b class="${i.connectors?.length?'ready':''}">${i.connectors?.length?'완료':'대기'}</b></div>`).join('')}</div><small>각 페달에 잭 영역을 하나 이상 표시하면 다음 단계로 이동할 수 있습니다.</small></div>`;
      return;
    }
    const item = items.find(i => i.id === selectedId);
    if (!item) { els.inspector.innerHTML = '<div class="inspector-empty"><div class="inspector-orbit">◎</div><strong>페달을 선택하세요</strong><span>크기, 위치, 커넥터 여유를<br>여기서 조정할 수 있어요.</span></div>'; return; }
    preparePorts(item);
    const flowCopy = flowStep === 2 ? '<strong>페달보드 선택</strong><br>상단에서 보드 이름을 검색해 선택하거나, 너비와 높이를 직접 입력하세요.'
      : flowStep === 3 ? '<strong>잭 영역 지정</strong><br>이미지 안팎으로 필요한 사각형을 자유롭게 드래그하세요. 지정한 사각형만 배치 충돌 계산에 사용합니다.'
      : flowStep === 4 ? '<strong>우선 배치 위치</strong><br>아래 대기 목록에서 기준으로 둘 페달만 보드 위에 놓으세요. 보드에 놓인 페달은 자동으로 고정됩니다.'
      : flowStep === 5 ? '<strong>자동 배치</strong><br>상단의 자동 배치를 누르면 고정된 페달을 기준으로 나머지를 배치합니다. 생성 후에는 보드에서 직접 조정할 수 있어요.'
      : '<strong>페달 설정</strong><br>보드에 사용할 페달과 치수를 확인하세요. 다음 단계에서 잭 위치를 직접 표시할 수 있습니다.';
    els.inspector.innerHTML = `<div class="inspector-head"><div><span class="eyebrow">SELECTED PEDAL</span><h2>${esc(item.name)}</h2></div><button class="icon-button" id="closeInspector" title="선택 해제">×</button></div>
      <p class="flow-note">${flowCopy}</p>
      <div class="inspector-section"><div class="section-title">치수 <span>${esc(item.brand || '직접 입력')}</span></div><div class="inspector-grid">
        <label class="field">너비<div class="unit-field"><input id="itemW" type="number" min="${unit==='mm'?12.7:.5}" step="${unit==='mm'?1:.01}" value="${Number(toUnit(item.w).toFixed(unit==='mm'?1:2))}"><em>${unit}</em></div></label>
        <label class="field">높이<div class="unit-field"><input id="itemH" type="number" min="${unit==='mm'?12.7:.5}" step="${unit==='mm'?1:.01}" value="${Number(toUnit(item.h).toFixed(unit==='mm'?1:2))}"><em>${unit}</em></div></label>
        ${(flowStep === 5 && layoutGenerated) || (flowStep === 4 && item.fixed) ? `<label class="field">보드 X<div class="unit-field"><input id="itemX" type="number" step="${unit==='mm'?1:.05}" value="${Number(toUnit(item.x).toFixed(unit==='mm'?1:2))}"><em>${unit}</em></div></label><label class="field">보드 Y<div class="unit-field"><input id="itemY" type="number" step="${unit==='mm'?1:.05}" value="${Number(toUnit(item.y).toFixed(unit==='mm'?1:2))}"><em>${unit}</em></div></label>` : ''}
      </div></div>
      <div class="inspector-section"><div class="section-title">${flowStep >= 4 ? '회전 / 우선 배치' : '방향'}</div><div class="fixed-toggle"><span>회전 ${item.rotation}°</span><button class="button button-quiet" id="rotateItem">↻ 회전</button></div>${(flowStep === 5 && layoutGenerated) || (flowStep === 4 && item.fixed) ? `<div class="fixed-toggle" style="margin-top:13px"><span>이 위치 고정</span><input class="toggle" id="fixedItem" type="checkbox" ${item.fixed ? 'checked' : ''}></div>` : flowStep === 4 ? '<p class="connector-intro">기준으로 둘 페달은 아래 대기 목록에서 보드 위로 드래그하세요.</p>' : ''}</div>

      ${flowStep === 1 ? '<button class="workflow-next" id="continueFlow">페달 선택 완료 · 보드 선택 →</button>' : flowStep === 2 ? '<button class="workflow-next" id="continueFlow">보드 설정 완료 · 잭 위치 지정 →</button>' : flowStep === 3 ? '<button class="workflow-next" id="continueFlow">잭 위치 설정 완료 · 기준 페달 지정 →</button>' : flowStep === 4 ? '<button class="workflow-next" id="continueFlow">기준 위치 설정 완료 · 자동 배치로 →</button>' : flowStep === 5 ? '<button class="workflow-next" id="runArrangement">✳ 자동 배치 실행</button>' : ''}
      ${flowStep === 4 && item.fixed ? '<div class="inspector-section"><button class="workflow-next" id="unpinSelected">고정 해제 · 대기 목록으로</button></div>' : ''}<div class="inspector-section"><button class="danger-button" id="removeSelected">페달 삭제</button></div>`;
    $('#closeInspector').onclick = () => { selectedId = null; render(); };
    $('#rotateItem').onclick = () => { item.rotation = (item.rotation + 90) % 180; saveCurrent(); render(); };
    $('#fixedItem')?.addEventListener('change', e => { item.fixed = e.target.checked; if (flowStep < 5) layoutGenerated = false; saveCurrent(); render(); });
    for (const [id, key] of [['itemW','w'],['itemH','h'],['itemX','x'],['itemY','y']]) { const field = $(`#${id}`, els.inspector); if (field) field.onchange = e => { item[key] = Math.max(key === 'w' || key === 'h' ? .5 : 0, fromUnit(e.target.value)); if (key === 'w' || key === 'h') { for (const port of item.connectors || []) fitPortToAxis(port, item); layoutGenerated = false; } saveCurrent(); render(); }; }
    $('#continueFlow', els.inspector)?.addEventListener('click', () => {
      if ((flowStep === 1 || flowStep === 2) && !items.length) { notify('페달을 한 개 이상 추가하세요'); return; }
      if (flowStep === 2 && !boardConfirmed) { notify('위에서 페달보드를 선택하거나 직접 크기를 지정하세요'); els.boardSearch.focus(); return; }
      if (flowStep === 3) {
        const missing = items.find(i => !(i.connectors || []).length);
        if (missing) { selectedId = missing.id; render(); notify(`${missing.name}의 잭 영역을 표시한 뒤 계속하세요`); return; }
      }
      setFlowStep(flowStep + 1);
    });
    $('#runArrangement')?.addEventListener('click', autoArrange);
    $('#unpinSelected')?.addEventListener('click', () => { item.fixed = false; item.anchorPlaced = false; selectedId = null; if (flowStep < 5) layoutGenerated = false; saveCurrent(); render(); notify(`${item.name}을 대기 목록으로 옮겼어요`); });
    const removeSelected = $('#removeSelected', els.inspector);
    if (removeSelected) removeSelected.onclick = () => { items = items.filter(i => i.id !== item.id); selectedId = items.at(-1)?.id || null; layoutGenerated = false; saveCurrent(); render(); notify(`${item.name} 페달을 삭제했어요`); };
  }

  function attachPortDrawing(canvas, imageFrame, item) {
    const draggedPort = (a, b, axis) => {
      const rect = {
        x:Math.min(a.x,b.x), y:Math.min(a.y,b.y),
        w:Math.abs(a.x-b.x), h:Math.abs(a.y-b.y), depth:0, side:'free'
      };
      return fitPortToAxis(rect, item, axis);
    };
    const point = e => {
      const c = canvas.getBoundingClientRect(), r = imageFrame.getBoundingClientRect();
      const x = Math.max((c.left-r.left)/r.width, Math.min((c.right-r.left)/r.width, (e.clientX-r.left)/r.width));
      const y = Math.max((c.top-r.top)/r.height, Math.min((c.bottom-r.top)/r.height, (e.clientY-r.top)/r.height));
      return { x, y };
    };
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); const p = point(e); portDraw = { start: p, current: p, axis: axisForJackCenter(p.x,p.y) };
      const preview = document.createElement('span'); preview.className = 'port-preview'; canvas.append(preview); portDraw.preview = preview;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!portDraw) return;
      portDraw.current = point(e); const a = portDraw.start, b = portDraw.current;
      const c=canvas.getBoundingClientRect(), r=imageFrame.getBoundingClientRect();
      const rect = draggedPort(a,b,portDraw.axis);
      Object.assign(portDraw.preview.style, { left: `${(r.left-c.left+rect.x*r.width)/c.width*100}%`, top: `${(r.top-c.top+rect.y*r.height)/c.height*100}%`, width: `${rect.w*r.width/c.width*100}%`, height: `${rect.h*r.height/c.height*100}%` });
    });
    canvas.addEventListener('pointerup', e => {
      if (!portDraw) return;
      const a = portDraw.start, b = point(e), rect = draggedPort(a,b,portDraw.axis);
      portDraw.preview.remove(); portDraw = null;
      if (rect.w < .005 || rect.h < .005) { notify('잭 영역은 가로와 세로를 모두 드래그해 지정해 주세요'); return; }
      item.connectors.push(rect); layoutGenerated = false; saveCurrent(); render(); notify('드래그한 사각형을 잭 영역으로 지정했어요');
    });
    canvas.addEventListener('pointercancel', () => { if (portDraw?.preview) portDraw.preview.remove(); portDraw = null; });
  }

  function setFlowStep(step) {
    const target = Math.max(1, Math.min(5, step));
    if (target > 1 && !items.length) { flowStep = 1; notify('먼저 사용할 페달을 추가하세요'); }
    else if (target >= 3 && !boardConfirmed) { flowStep = 2; notify('먼저 페달보드를 선택하거나 크기를 지정하세요'); }
    else if (target >= 4) {
      const missing = items.find(i => !(i.connectors || []).length);
      if (missing) { flowStep = 3; selectedId = missing.id; notify(`${missing.name}의 잭 영역을 먼저 지정하세요`); }
      else flowStep = target === 5 && flowStep < 4 ? 4 : target;
    } else flowStep = target;
    if (flowStep === 3 && !selectedId && items.length) selectedId = items[0].id;
    if (flowStep === 4 && !selectedId && items.length) selectedId = items.find(i => !i.fixed)?.id || items[0].id;
    updateWorkflowNav();
    saveCurrent();
    render();
    if (flowStep === 1) els.search.focus();
    if (flowStep === 2) els.boardSearch.focus();
    if (flowStep === 3 && !items.length) notify('먼저 페달을 보드에 추가하세요');
  }
  function updateWorkflowNav() {
    $$('.workflow-step').forEach(button => {
      const n = Number(button.dataset.step); button.classList.toggle('active', n === flowStep); button.classList.toggle('complete', n < flowStep);
    });
    const auto = $('#autoArrange');
    auto.disabled = flowStep < 5 || !boardConfirmed || !items.length || items.some(i => !(i.connectors || []).length);
    $('#exportImage').disabled = !layoutGenerated || !items.length;
    const previous = $('#previousStep'), next = $('#nextStep');
    if (previous) previous.disabled = flowStep <= 1;
    if (next) {
      const labels = ['페달 선택','보드 선택','잭 위치 지정','기준 페달 고정','자동 배치'];
      const nextLabel = $('#nextStepLabel');
      if (nextLabel) nextLabel.textContent = flowStep === 5 ? (layoutGenerated ? '다시 배치' : '자동 배치') : `다음 · ${labels[flowStep]}`;
      next.setAttribute('aria-label', flowStep === 5 ? (layoutGenerated ? '자동 배치 다시 실행' : '자동 배치 실행') : `${labels[flowStep]} 단계로 이동`);
      next.disabled = (flowStep === 1 && !items.length) || (flowStep === 2 && !boardConfirmed) || (flowStep === 3 && items.some(i => !(i.connectors || []).length)) || (flowStep >= 4 && (!boardConfirmed || items.some(i => !(i.connectors || []).length)));
    }
  }

  function updateStatus() {
    const { w, h } = dimensions(), used = items.reduce((sum, i) => sum + i.w * i.h, 0), pct = Math.min(100, Math.round(used / (w * h) * 100));
    const visible = flowStep === 4 ? items.filter(i => i.fixed) : items;
    els.area.textContent = `사용 면적 ${pct}%`; els.placed.textContent = `${items.length}개 페달`; els.empty.classList.toggle('hidden', visible.length > 0);
    if (!items.length) els.status.textContent = '배치 준비 완료';
    else if (!boardConfirmed) els.status.textContent = '페달보드 선택 필요';
    else if (items.some(i => !(i.connectors || []).length)) els.status.textContent = `잭 위치 지정 필요 · ${items.filter(i => !(i.connectors || []).length).length}개 페달`;
    else if (flowStep === 4) els.status.textContent = `기준 위치 지정 중 · ${items.filter(i=>i.fixed).length}개 고정`;
    else if (flowStep === 5 && !layoutGenerated) els.status.textContent = '자동 배치 실행 대기';
    else if (!validateAll()) els.status.textContent = '배치 조건 위반 · 위치 또는 간격을 확인하세요';
    else els.status.textContent = '배치 조건 충족';
  }
  function beginDrag(event) {
    if (event.button !== 0) return;
    if (flowStep < 4 || (flowStep === 5 && !layoutGenerated)) return;
    const item = items.find(i => i.id === event.currentTarget.dataset.id); if (!item) return;
    event.preventDefault(); selectedId = item.id; drag = { id: item.id, startX: event.clientX, startY: event.clientY, x: item.x, y: item.y, moved: false };
    const move = e => {
      if (!drag || drag.id !== item.id) return;
      const dx = (e.clientX - drag.startX) / scale, dy = (e.clientY - drag.startY) / scale;
      if (Math.abs(dx) + Math.abs(dy) > .025) drag.moved = true;
      item.x = Math.max(-BOARD_OVERHANG_IN, Math.min(dimensions().w - oriented(item).w + BOARD_OVERHANG_IN, drag.x + dx)); item.y = Math.max(-BOARD_OVERHANG_IN, Math.min(dimensions().h - oriented(item).h + BOARD_OVERHANG_IN, drag.y + dy));
      renderBoard(); renderGearList();
    };
    const up = () => { if (!drag || drag.id !== item.id) return; if (drag.moved) { saveCurrent(); els.status.textContent = validateAll() ? '수동 배치 조정 완료' : '간격 또는 커넥터 영역이 겹칩니다'; } drag = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); render(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  function validateAll() {
    const gap = clearanceIn();
    return items.every(i => validAt(i, i.x, i.y, i.rotation, items.filter(x => x.id !== i.id), gap));
  }
  function saveCurrent() { persistJackProfiles(); writeJSON(STATE_KEY, { items: items.map(item => ({ ...item, rotation: 0 })), selectedId, currentBoard, boardConfirmed, layoutGenerated: layoutGenerated && items.every(item => item.rotation === 0), flowStep, w: dimensions().w, h: dimensions().h, gap: clearanceIn(), jackThicknessIn, unitVersion: 2, title: els.projectTitle.textContent }); }
  function loadExportImage(src) {
    return new Promise(resolve => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = src;
    });
  }
  async function exportBoardImage() {
    if (!layoutGenerated || !items.length) { notify('먼저 자동 배치를 완성하세요'); return; }
    const { w, h } = dimensions(), ppi = Math.min(80, 4800 / Math.max(w,h));
    const boardW = w * ppi, boardH = h * ppi, overhang = BOARD_OVERHANG_IN * ppi;
    const margin = 32, titleBand = 38, boardX = margin + overhang, boardY = margin + titleBand + overhang;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(margin*2 + boardW + overhang*2);
    canvas.height = Math.ceil(margin*2 + titleBand + boardH + overhang*2);
    const ctx = canvas.getContext('2d');
    if (!ctx) { notify('이미지를 만들 수 없습니다'); return; }
    ctx.imageSmoothingQuality = 'high';
    const boardImage = currentBoard?.image ? await loadExportImage(URLS.boardImages + encodeURIComponent(currentBoard.image)) : null;
    const pedalImages = await Promise.all(items.map(item => item.image ? loadExportImage(pedalImage(item)) : null));
    ctx.fillStyle = '#101310'; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle = '#e9eee4'; ctx.font = '600 17px system-ui, sans-serif'; ctx.textBaseline = 'top';
    ctx.fillText(els.projectTitle.textContent || '페달보드 구성', margin, margin-7);
    ctx.fillStyle = '#b7c0b2'; ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`${formatSize(w,h,1)}  ·  ${items.length} pedals`, margin, margin+14);
    ctx.fillStyle = 'rgba(168,215,94,.045)'; ctx.fillRect(margin, margin+titleBand, boardW+overhang*2, boardH+overhang*2);
    ctx.strokeStyle = 'rgba(168,215,94,.8)'; ctx.lineWidth = 1.5; ctx.setLineDash([7,5]);
    ctx.strokeRect(margin+0.75, margin+titleBand+0.75, boardW+overhang*2-1.5, boardH+overhang*2-1.5); ctx.setLineDash([]);
    ctx.fillStyle = '#1b201b'; ctx.fillRect(boardX,boardY,boardW,boardH);
    if (boardImage) ctx.drawImage(boardImage,boardX,boardY,boardW,boardH);
    ctx.fillStyle = 'rgba(21,32,22,.33)'; ctx.fillRect(boardX,boardY,boardW,boardH);
    for (let x=0; x<=w+1e-6; x+=.2) {
      const major = Math.abs(x-Math.round(x)) < .001;
      ctx.strokeStyle = major ? 'rgba(220,235,212,.15)' : 'rgba(220,235,212,.06)'; ctx.lineWidth = major ? 1.1 : .6;
      ctx.beginPath(); ctx.moveTo(boardX+x*ppi,boardY); ctx.lineTo(boardX+x*ppi,boardY+boardH); ctx.stroke();
    }
    for (let y=0; y<=h+1e-6; y+=.2) {
      const major = Math.abs(y-Math.round(y)) < .001;
      ctx.strokeStyle = major ? 'rgba(220,235,212,.15)' : 'rgba(220,235,212,.06)'; ctx.lineWidth = major ? 1.1 : .6;
      ctx.beginPath(); ctx.moveTo(boardX,boardY+y*ppi); ctx.lineTo(boardX+boardW,boardY+y*ppi); ctx.stroke();
    }
    ctx.strokeStyle = '#c5fb62'; ctx.lineWidth = 2; ctx.strokeRect(boardX,boardY,boardW,boardH);
    items.forEach((item,index) => {
      const size = oriented(item), x=boardX+item.x*ppi, y=boardY+item.y*ppi, width=size.w*ppi, height=size.h*ppi, image=pedalImages[index];
      ctx.save(); ctx.shadowColor='rgba(0,0,0,.48)'; ctx.shadowBlur=8; ctx.shadowOffsetY=3;
      ctx.fillStyle='#202520'; ctx.fillRect(x,y,width,height); ctx.restore();
      if (image) {
        if (item.rotation === 90) {
          ctx.save();
          ctx.translate(x+width/2,y+height/2); ctx.rotate(Math.PI/2);
          ctx.drawImage(image,-item.w*ppi/2,-item.h*ppi/2,item.w*ppi,item.h*ppi);
          ctx.restore();
        } else ctx.drawImage(image,x,y,width,height);
      } else {
        ctx.fillStyle='#303830'; ctx.fillRect(x,y,width,height);
      }
      ctx.strokeStyle=item.fixed?'#c5fb62':'rgba(225,235,218,.75)'; ctx.lineWidth=item.fixed?2:1; ctx.strokeRect(x,y,width,height);
      const labelH=Math.min(height,Math.max(17,ppi*.2));
      ctx.fillStyle='rgba(13,17,13,.84)'; ctx.fillRect(x,y+height-labelH,width,labelH);
      ctx.fillStyle='#f0f4eb'; ctx.font=`${Math.max(9,Math.min(13,ppi*.16))}px system-ui, sans-serif`; ctx.textBaseline='middle';
      ctx.textAlign='center'; ctx.fillText(item.name,x+width/2,y+height-labelH/2,Math.max(4,width-8)); ctx.textAlign='start';
      const geo=zonesFor(item);
      for (const port of geo.ports) {
        const px=boardX+port.x*ppi, py=boardY+port.y*ppi, pw=port.w*ppi, ph=port.h*ppi;
        ctx.fillStyle='rgba(197,251,98,.16)'; ctx.fillRect(px,py,pw,ph);
        ctx.strokeStyle='#ff8c5a'; ctx.lineWidth=1.4; ctx.strokeRect(px,py,pw,ph);
      }
    });
    let blob;
    try { blob = await new Promise(resolve => canvas.toBlob(resolve,'image/png')); }
    catch { notify('이미지 안의 원본 사진을 PNG로 읽지 못했어요'); return; }
    if (!blob) { notify('PNG 저장에 실패했어요. 이미지 주소의 접근 권한을 확인해 주세요'); return; }
    const fileName = `${(els.projectTitle.textContent || 'pedalboard').replace(/[^a-z0-9가-힣]+/gi,'-').replace(/^-|-$/g,'') || 'pedalboard'}-layout.png`;
    const link = document.createElement('a'); link.href=URL.createObjectURL(blob); link.download=fileName; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),1000); notify('배치 이미지를 PNG로 내보냈어요');
  }
  function restoreCurrent() {
    const state = readJSON(STATE_KEY); if (!state) return;
    const hadSavedRotation = Array.isArray(state.items) && state.items.some(item => Number(item.rotation) % 180 !== 0); items = Array.isArray(state.items) ? state.items.map(item => ({ ...item, rotation: 0 })) : []; selectedId = state.selectedId; currentBoard = state.currentBoard || null;
    els.boardSearch.value = currentBoard ? `${currentBoard.brand || ''} ${currentBoard.name || ''}`.trim() : '';
    boardConfirmed = state.boardConfirmed ?? Boolean(currentBoard); layoutGenerated = Boolean(state.layoutGenerated) && !hadSavedRotation; jackThicknessIn = Number(state.jackThicknessIn) || .25;
    for (const item of items) if (!(item.connectors || []).length) { const profile = getJackProfile(item); if (profile.length) item.connectors = profile; }
    const migratedPorts = items.reduce((changed, item) => preparePorts(item) || changed, false);
    const savedStep = state.flowStep ?? (state.layoutGenerated ? 5 : 1);
    flowStep = Math.max(1, Math.min(5, Number(savedStep) || 1));
    if (flowStep >= 3 && !boardConfirmed) flowStep = 2;
    if (flowStep >= 4 && items.some(i => !(i.connectors || []).length)) flowStep = 3;
    if (flowStep === 5 && !layoutGenerated) flowStep = 4;
    if (migratedPorts && boardConfirmed && items.length) {
      layoutGenerated = false;
      flowStep = 3;
      selectedId = items.find(i => i.connectors?.length)?.id || items[0].id;
    }
    if (state.w) setInputFromInches(els.boardWidth, state.w, unit === 'mm' ? 1 : 2); if (state.h) setInputFromInches(els.boardHeight, state.h, unit === 'mm' ? 1 : 2); if (state.gap != null) setInputFromInches(els.gap, state.gap, unit === 'mm' ? 1 : 2);
    if (state.title) els.projectTitle.textContent = state.title;
    if (migratedPorts) saveCurrent(); else persistJackProfiles();
  }
  function getSaved() { return readJSON(SAVED_KEY) || []; }
  function saveBoard() {
    if (!items.length) { notify('저장할 페달을 먼저 추가하세요'); return; }
    if (!boardConfirmed) { setFlowStep(2); notify('먼저 페달보드를 선택하세요'); return; }
    const missing = items.find(i => !(i.connectors || []).length);
    if (missing) { selectedId = missing.id; setFlowStep(3); notify(`${missing.name}의 잭 영역을 먼저 지정하세요`); return; }
    if (!layoutGenerated) { setFlowStep(4); notify('기준 페달을 선택한 뒤 자동 배치를 실행하세요'); return; }
    const defaultName = `${currentBoard?.name || '내 보드'} ${new Date().toLocaleDateString('ko-KR')}`;
    const title = els.projectTitle.textContent.trim() || defaultName;
    els.projectTitle.textContent = title;
    const snapshot = { id: uid(), title, items: items.map(item => ({ ...structuredClone(item), rotation: 0 })), currentBoard: structuredClone(currentBoard), boardConfirmed: true, layoutGenerated: items.every(item => item.rotation === 0), w: dimensions().w, h: dimensions().h, gap: clearanceIn(), jackThicknessIn, savedAt: Date.now() };
    const saved = getSaved(); saved.unshift(snapshot);
    if (!writeJSON(SAVED_KEY, saved.slice(0, 30))) { notify('브라우저 저장 공간이 부족해 레이아웃을 저장하지 못했어요'); return; }
    updateSavedCount(); saveCurrent(); notify(`“${snapshot.title}” 레이아웃을 저장했어요`);
  }
  function updateSavedCount() { els.savedCount.textContent = getSaved().length; }
  function openSaved() {
    const saved = getSaved();
    els.savedList.innerHTML = saved.length ? saved.map(s => `<div class="saved-item"><div class="saved-preview">${formatSize(s.w,s.h,1)}</div><div class="saved-item-copy"><strong>${esc(s.title)}</strong><span>${s.items.length}개 페달 · ${new Date(s.savedAt).toLocaleDateString('ko-KR')}</span></div><button class="button button-quiet" data-load-saved="${esc(s.id)}">열기</button><button class="remove-gear" data-delete-saved="${esc(s.id)}" aria-label="삭제">×</button></div>`).join('') : '<div class="no-saved">저장된 보드가 없습니다.</div>';
    els.savedDialog.showModal();
    $$('[data-load-saved]', els.savedList).forEach(btn => btn.onclick = () => { const saved = getSaved(), s = saved.find(x => x.id === btn.dataset.loadSaved); if (!s) return; jackThicknessIn = Number(s.jackThicknessIn) || .25; const hadSavedRotation = Array.isArray(s.items) && s.items.some(item => Number(item.rotation) % 180 !== 0); items = Array.isArray(s.items) ? s.items.map(item => ({ ...item, rotation: 0 })) : []; for (const item of items) if (!(item.connectors || []).length) { const profile = getJackProfile(item); if (profile.length) item.connectors = profile; } const migratedPorts = items.reduce((changed, item) => preparePorts(item) || changed, false); currentBoard = s.currentBoard; boardConfirmed = true; layoutGenerated = Boolean(s.layoutGenerated) && !hadSavedRotation && items.every(i => i.connectors?.length); flowStep = layoutGenerated ? 5 : items.some(i => !i.connectors?.length) ? 3 : 4; if (migratedPorts) { layoutGenerated = false; flowStep = 3; s.items = structuredClone(items); s.layoutGenerated = false; s.jackThicknessIn = jackThicknessIn; writeJSON(SAVED_KEY, saved); } selectedId = migratedPorts ? (items.find(i => i.connectors?.length)?.id || items[0]?.id) : items[0]?.id || null; setInputFromInches(els.boardWidth, s.w, unit==='mm'?1:2); setInputFromInches(els.boardHeight, s.h, unit==='mm'?1:2); setInputFromInches(els.gap, s.gap, unit==='mm'?1:2); els.projectTitle.textContent = s.title; els.boardSearch.value = currentBoard ? `${currentBoard.brand || ''} ${currentBoard.name || ''}`.trim() : ''; renderBoardOptions(); saveCurrent(); render(); els.savedDialog.close(); notify(migratedPorts ? '잭 설정을 현재 기준으로 맞췄어요. 자동 배치를 다시 실행해 주세요' : '저장한 보드를 불러왔어요'); });
    $$('[data-delete-saved]', els.savedList).forEach(btn => btn.onclick = () => { writeJSON(SAVED_KEY, getSaved().filter(x => x.id !== btn.dataset.deleteSaved)); updateSavedCount(); openSaved(); });
  }

  function selectBoard(index) {
    if (index === null) {
      currentBoard = null; boardConfirmed = true; layoutGenerated = false; els.boardSearch.value = ''; els.boardSearchResults.hidden = true; els.projectTitle.textContent = '사용자 지정 보드'; saveCurrent(); render(); return;
    }
    const b = boardCatalog[Number(index)]; if (!b) return;
    currentBoard = { name: b.name, brand: b.brand, key: boardKey(b), image: b.image };
    boardConfirmed = true; layoutGenerated = false;
    setInputFromInches(els.boardWidth, b.w, unit==='mm'?1:2); setInputFromInches(els.boardHeight, b.h, unit==='mm'?1:2);
    els.boardSearch.value = `${b.brand} ${b.name}`.trim();
    els.boardSearchResults.hidden = true;
    els.projectTitle.textContent = `${b.name} 구성`;
    saveCurrent(); render();
  }
  function handleKeys(e) {
    if (['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName) || els.dialog.open || els.savedDialog.open) return;
    if (e.key === '/' && document.activeElement !== els.search) { e.preventDefault(); els.search.focus(); }
    if (!selectedId) return;
    if (flowStep < 4) return;
    const item = items.find(i => i.id === selectedId); if (!item) return;
    if (e.key.toLowerCase() === 'r') { item.rotation = (item.rotation + 90) % 180; saveCurrent(); render(); }
    if (flowStep === 5 && !layoutGenerated) return;
    if (e.key.toLowerCase() === 'f' && flowStep === 5 && layoutGenerated) { item.fixed = !item.fixed; saveCurrent(); render(); }
    if (flowStep === 4 && !item.fixed) return;
    const step = e.shiftKey ? .25 : .05;
    if (e.key === 'ArrowLeft') item.x = Math.max(-BOARD_OVERHANG_IN, item.x - step);
    if (e.key === 'ArrowRight') item.x = Math.min(dimensions().w - oriented(item).w + BOARD_OVERHANG_IN, item.x + step);
    if (e.key === 'ArrowUp') item.y = Math.max(-BOARD_OVERHANG_IN, item.y - step);
    if (e.key === 'ArrowDown') item.y = Math.min(dimensions().h - oriented(item).h + BOARD_OVERHANG_IN, item.y + step);
    if (e.key.startsWith('Arrow')) { e.preventDefault(); saveCurrent(); render(); }
  }

  $('#customPedal').onclick = () => { $('input[name="width"]').value = Number(toUnit(3).toFixed(unit==='mm'?1:2)); $('input[name="height"]').value = Number(toUnit(4).toFixed(unit==='mm'?1:2)); els.dialog.showModal(); };
  $('#addCustomButton').onclick = () => {
    if (!els.form.reportValidity()) return;
    const data = Object.fromEntries(new FormData(els.form));
    addCustom(data); els.dialog.close(); els.form.reset();
  };
  $$('[data-close-custom]').forEach(button => button.addEventListener('click', () => {
    els.dialog.close(); els.form.reset();
  }));
  els.dialog.addEventListener('close', () => els.form.reset());
  $('#autoArrange').onclick = autoArrange;
  $('#exportImage').onclick = exportBoardImage;
  $('#saveBoard').onclick = saveBoard;
  $('#openSaved').onclick = openSaved;
  $('#closeSaved').onclick = () => els.savedDialog.close();
  $('#refreshData').onclick = loadCatalog;
  els.projectTitle.addEventListener('focus', () => { els.projectTitle.dataset.previousTitle = els.projectTitle.textContent; });
  els.projectTitle.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); els.projectTitle.blur(); }
    if (e.key === 'Escape') { e.preventDefault(); els.projectTitle.textContent = els.projectTitle.dataset.previousTitle || '새로운 보드'; els.projectTitle.blur(); }
  });
  els.projectTitle.addEventListener('blur', () => {
    const title = els.projectTitle.textContent.replace(/[\r\n]+/g, ' ').trim() || '새로운 보드';
    els.projectTitle.textContent = title;
    saveCurrent();
  });
  $('#favoriteFilter').onclick = () => { favoritesOnly = !favoritesOnly; renderSearch(); };
  $('#previousStep').onclick = () => setFlowStep(flowStep - 1);
  $('#nextStep').onclick = () => { if (flowStep === 5) autoArrange(); else setFlowStep(flowStep + 1); };
  els.search.addEventListener('input', () => { clearTimeout(queryTimer); queryTimer = setTimeout(renderSearch, 100); });
  els.boardSearch.addEventListener('focus', () => renderBoardOptions(els.boardSearch.value, true));
  els.boardSearch.addEventListener('input', () => renderBoardOptions(els.boardSearch.value, true));
  els.boardSearch.addEventListener('blur', () => setTimeout(() => { els.boardSearchResults.hidden = true; }, 170));
  els.boardSearch.addEventListener('keydown', e => {
    if (e.key === 'Escape') { els.boardSearchResults.hidden = true; return; }
    if (e.key === 'Enter') { e.preventDefault(); const first = $('[data-board-index]', els.boardSearchResults); if (first) selectBoard(first.dataset.boardIndex); else selectBoard(null); }
  });
  els.boardSearchResults.addEventListener('mousedown', e => e.preventDefault());
  els.boardSearchResults.addEventListener('click', e => {
    const direct = e.target.closest('[data-direct-board]');
    const result = e.target.closest('[data-board-index]');
    if (direct) selectBoard(null);
    else if (result) selectBoard(result.dataset.boardIndex);
  });
  $$('.workflow-step').forEach(button => button.onclick = () => setFlowStep(Number(button.dataset.step)));
  $('#gearContinue').onclick = () => { if (!items.length) { notify('페달을 한 개 이상 추가하세요'); els.search.focus(); return; } setFlowStep(2); };
  els.unitSelect.addEventListener('change', () => {
    const board = dimensions(), gap = clearanceIn();
    unit = els.unitSelect.value === 'in' ? 'in' : 'mm'; localStorage.setItem(UNIT_KEY, unit);
    setInputFromInches(els.boardWidth, board.w, unit==='mm'?1:2); setInputFromInches(els.boardHeight, board.h, unit==='mm'?1:2); setInputFromInches(els.gap, gap, unit==='mm'?1:2);
    updateUnitControls(); saveCurrent(); render();
  });
  [els.boardWidth, els.boardHeight].forEach(input => input.addEventListener('change', () => { boardConfirmed = true; layoutGenerated = false; saveCurrent(); render(); }));
  els.gap.addEventListener('change', () => { saveCurrent(); render(); });
  $('#zoomIn').onclick = () => { zoom = Math.min(1.5, zoom + .1); renderBoard(); $('#zoomLabel').textContent = `${Math.round(zoom * 100)}%`; };
  $('#zoomOut').onclick = () => { zoom = Math.max(.6, zoom - .1); renderBoard(); $('#zoomLabel').textContent = `${Math.round(zoom * 100)}%`; };
  $('#fitBoard').onclick = () => { zoom = 1; renderBoard(); $('#zoomLabel').textContent = '100%'; };
  document.addEventListener('keydown', handleKeys);
  window.addEventListener('resize', () => renderBoard());
  setInputFromInches(els.boardWidth,24,1); setInputFromInches(els.boardHeight,12,1); setInputFromInches(els.gap,.25,2);
  updateUnitControls(); restoreCurrent(); updateUnitControls(); updateSavedCount(); render(); loadCatalog();
})();
