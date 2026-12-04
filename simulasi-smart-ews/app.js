(() => {
  'use strict';

  const DATA = window.SMART_EWS_DATA;
  const SAMPLE_PHOTOS = ['genangan', 'tersumbat', 'sedimentasi'];

  const state = {
    activeView: 'map',          // 'map' | 'analytics' | 'tickets' | 'mobile' | 'hardware'
    activeMobileView: 'home',   // 'home' | 'report' | 'track'
    activeChannel: 'fcm',       // 'fcm' | 'wa' | 'sms'
    activeRange: '6h',          // '1h' | '6h' | '24h' | '7d'
    mapMode: '3d',              // '3d' | '2d'
    deviceAngle: 'tilt',        // 'tilt' | 'front'
    scenarioId: 'normal',

    nodes: DATA.INITIAL_NODES.map(n => ({
      ...n,
      thresholds: { ...n.thresholds },
      history: n.history.map(p => ({ ...p }))
    })),
    selectedNodeId: 'NODE-CODE-01',

    filterDas: 'all',
    filterStatus: 'all',
    searchNode: '',
    showCitizenPins: true,

    tickets: DATA.INITIAL_TICKETS.map(t => ({ ...t })),
    selectedTicketId: DATA.INITIAL_TICKETS[0].id,
    filterTicketStatus: 'all',
    searchTicket: '',

    maintenance: DATA.INITIAL_MAINTENANCE.map(m => ({ ...m })),

    citizenLocId: DATA.CITIZEN_LOCATIONS[0].id,
    reportPin: {
      lat: DATA.CITIZEN_LOCATIONS[0].lat,
      lng: DATA.CITIZEN_LOCATIONS[0].lng,
      address: DATA.CITIZEN_LOCATIONS[0].name,
      nearestNodeId: DATA.CITIZEN_LOCATIONS[0].nodeId
    },
    samplePhotoIdx: 0,
    uploadedPhotoUrl: null,

    unreadTickets: 0,
    unreadMobileAlerts: 0,
    syncLogs: [],
    lastBroadcast: null,
    activeCamKey: 'cam1',
    cctvManualOverride: false,
    hudHidden: false
  };

  let leafletMap = null;
  let leafletReady = false;
  let leafletNodeMarkers = new Map();
  let leafletTicketMarkers = [];
  let toastTimer = null;
  let pushTimer = null;

  // ============================================================
  // UTILITIES
  // ============================================================
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function updateClock() {
    const d = new Date();
    const dateStr = `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}`;
    const timeStr = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
    const shortStr = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    const cd = document.getElementById('clock-date');
    const ct = document.getElementById('clock-time');
    const mt = document.getElementById('mobile-status-time');
    const hc = document.getElementById('cctv-hud-clock');
    if (cd) cd.textContent = dateStr;
    if (ct) ct.textContent = timeStr;
    if (mt) mt.textContent = shortStr;
    if (hc) hc.textContent = `REC · ${timeStr} WIB`;
  }

  function nowWib() {
    const d = new Date();
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} WIB`;
  }

  function nowShort() {
    const d = new Date();
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function fmtDec(n) {
    return Number(n).toFixed(1).replace('.', ',');
  }

  function evaluateStatus(node) {
    const cm = node.waterLevelCm;
    if (cm >= node.thresholds.siaga1) return DATA.STATUS_META.siaga1;
    if (cm >= node.thresholds.siaga2) return DATA.STATUS_META.siaga2;
    if (cm >= node.thresholds.siaga3) return DATA.STATUS_META.siaga3;
    return DATA.STATUS_META.normal;
  }

  function getNode(id) {
    return state.nodes.find(n => n.id === id) || state.nodes[0];
  }

  function getCitizenLocation() {
    return DATA.CITIZEN_LOCATIONS.find(l => l.id === state.citizenLocId) || DATA.CITIZEN_LOCATIONS[0];
  }

  function findNearestNode(lat, lng) {
    let best = state.nodes[0];
    let bestD = Infinity;
    for (const n of state.nodes) {
      const d = Math.hypot(n.lat - lat, n.lng - lng);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  function statusBadgeCls(key) {
    return `badge badge-${key}`;
  }

  function ticketBadgeCls(status) {
    if (status === 'Menunggu Validasi') return 'badge badge-siaga3';
    if (status === 'Tervalidasi') return 'badge badge-buffer';
    if (status === 'Ditugaskan DPUPKP') return 'badge badge-siaga2';
    return 'badge badge-normal';
  }

  function showToast(msg) {
    const region = document.getElementById('toast-region');
    if (!region) return;
    if (toastTimer) clearTimeout(toastTimer);
    region.innerHTML = `<div class="toast-item"><span>${esc(msg)}</span><button type="button" class="toast-close" aria-label="Tutup">&times;</button></div>`;
    region.querySelector('.toast-close')?.addEventListener('click', () => { region.innerHTML = ''; });
    toastTimer = setTimeout(() => { region.innerHTML = ''; }, 2800);
  }

  function pushLog(message, kind = 'info') {
    state.syncLogs.unshift({ time: nowWib(), message, kind });
    if (state.syncLogs.length > 20) state.syncLogs.pop();
    renderSyncLogs();
  }

  function showPhonePush(title, text) {
    const el = document.getElementById('m-push');
    if (!el) return;
    document.getElementById('m-push-time').textContent = nowShort();
    document.getElementById('m-push-title').textContent = title;
    document.getElementById('m-push-text').textContent = text;
    el.hidden = false;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { el.hidden = true; }, 5500);
  }

  // Size canvas sharply to its CSS container box
  function prepCanvas(canvas) {
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width || canvas.width || 300));
    const h = Math.max(80, Math.round(rect.height || canvas.height || 150));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  // ============================================================
  // PROJECTION & MAP (LEAFLET + AUTOMATIC DARK VECTOR FALLBACK)
  // ============================================================
  const BOUNDS = { minLat: -7.837, maxLat: -7.768, minLng: 110.342, maxLng: 110.412 };

  function projectToCanvas(lat, lng, w, h, pad = 22) {
    return {
      x: pad + ((lng - BOUNDS.minLng) / (BOUNDS.maxLng - BOUNDS.minLng)) * (w - pad * 2),
      y: pad + ((BOUNDS.maxLat - lat) / (BOUNDS.maxLat - BOUNDS.minLat)) * (h - pad * 2)
    };
  }

  function unprojectFromCanvas(x, y, w, h, pad = 22) {
    const lng = BOUNDS.minLng + ((x - pad) / (w - pad * 2)) * (BOUNDS.maxLng - BOUNDS.minLng);
    const lat = BOUNDS.maxLat - ((y - pad) / (h - pad * 2)) * (BOUNDS.maxLat - BOUNDS.minLat);
    return {
      lat: Math.max(BOUNDS.minLat + 0.002, Math.min(BOUNDS.maxLat - 0.002, lat)),
      lng: Math.max(BOUNDS.minLng + 0.002, Math.min(BOUNDS.maxLng - 0.002, lng))
    };
  }

  function initMainMap() {
    const host = document.getElementById('cc-leaflet-map');
    const note = document.getElementById('map-engine-note');
    if (typeof window.L !== 'undefined' && host) {
      try {
        leafletMap = window.L.map(host, {
          center: DATA.YOGYA_CENTER,
          zoom: 13,
          zoomControl: true
        });
        let tileErr = 0;
        const tiles = window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap',
          maxZoom: 19
        });
        tiles.on('tileerror', () => {
          tileErr += 1;
          if (tileErr >= 4 && leafletReady) activateFallbackMap('Peta Vektor Hidrologi (Mode Offline)');
        });
        tiles.addTo(leafletMap);

        DATA.RIVER_CORRIDORS.forEach(river => {
          window.L.polyline(river.coords, {
            color: river.color,
            weight: 4,
            opacity: 0.85,
            dashArray: '8 5'
          }).bindTooltip(river.id, { sticky: true }).addTo(leafletMap);
        });

        leafletReady = true;
        if (note) note.textContent = 'Peta GIS Leaflet · OpenStreetMap';
        setTimeout(() => centerMapOnJogja(false), 80);
        return;
      } catch (_e) {
        activateFallbackMap('Peta Vektor Hidrologi (Mode Offline)');
        return;
      }
    }
    activateFallbackMap('Peta Vektor Hidrologi (Mode Offline)');
  }

  function centerMapOnJogja(animate = false) {
    if (!leafletReady || !leafletMap || typeof window.L === 'undefined') return;
    const pts = state.nodes.map(n => [n.lat, n.lng]);
    if (!pts.length) {
      leafletMap.setView(DATA.YOGYA_CENTER, 13, { animate });
      return;
    }
    const stacked = window.innerWidth <= 1080;
    const padBR = (stacked || state.hudHidden) ? [48, 72] : [376, 212];
    leafletMap.fitBounds(window.L.latLngBounds(pts), {
      paddingTopLeft: [48, 76],
      paddingBottomRight: padBR,
      maxZoom: 13,
      animate
    });
  }

  function activateFallbackMap(label) {
    leafletReady = false;
    document.getElementById('cc-leaflet-map').hidden = true;
    document.getElementById('cc-fallback-map').hidden = false;
    const note = document.getElementById('map-engine-note');
    if (note && label) note.textContent = label;
    renderFallbackMainMap();
  }

  function getFilteredNodes() {
    const q = state.searchNode.trim().toLowerCase();
    return state.nodes.filter(node => {
      const st = evaluateStatus(node);
      if (state.filterDas !== 'all' && node.das !== state.filterDas) return false;
      if (state.filterStatus === 'alert' && st.rank === 0) return false;
      if (state.filterStatus === 'normal' && st.rank > 0) return false;
      if (state.filterStatus === 'buffering' && !node.buffering) return false;
      if (q) {
        const hay = `${node.id} ${node.name} ${node.kemantren} ${node.das}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderMainMap() {
    const filtered = getFilteredNodes();
    document.getElementById('map-empty-state').hidden = filtered.length > 0;

    if (leafletReady && leafletMap) {
      leafletNodeMarkers.forEach(m => leafletMap.removeLayer(m));
      leafletNodeMarkers.clear();
      leafletTicketMarkers.forEach(m => leafletMap.removeLayer(m));
      leafletTicketMarkers = [];

      filtered.forEach(node => {
        const st = evaluateStatus(node);
        const isSel = node.id === state.selectedNodeId;
        const code = node.buffering ? 'BUF' : st.key === 'normal' ? 'OK' : st.key.replace('siaga', 'S');
        const bg = node.buffering ? '#5AA9FF' : st.color;

        const icon = window.L.divIcon({
          className: '',
          html: `<div class="ews-pin ${isSel ? 'is-selected' : ''}" style="background:${bg}">${code}</div>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15]
        });

        const marker = window.L.marker([node.lat, node.lng], { icon, zIndexOffset: 500 })
          .addTo(leafletMap)
          .bindTooltip(
            `<strong>${esc(node.name)}</strong><br>${node.waterLevelCm} cm · ${fmtDec(node.rainfallMmHr)} mm/jam (${st.shortLabel})`,
            { direction: 'top', offset: [0, -14] }
          );

        marker.on('click', () => selectNode(node.id, false));
        leafletNodeMarkers.set(node.id, marker);
      });

      if (state.showCitizenPins) {
        state.tickets.forEach(tkt => {
          const icon = window.L.divIcon({
            className: '',
            html: `<div class="ews-tkt-pin" title="${esc(tkt.id)}"></div>`,
            iconSize: [14, 14],
            iconAnchor: [7, 7]
          });
          const m = window.L.marker([tkt.lat, tkt.lng], { icon })
            .addTo(leafletMap)
            .bindTooltip(`<strong>${esc(tkt.id)}</strong>: ${esc(tkt.category)}<br>${esc(tkt.status)}`, { direction: 'top' });
          m.on('click', () => {
            state.selectedTicketId = tkt.id;
            switchView('tickets');
          });
          leafletTicketMarkers.push(m);
        });
      }
    } else {
      renderFallbackMainMap();
    }
  }

  function renderFallbackMainMap() {
    const container = document.getElementById('cc-fallback-map');
    if (!container) return;
    const filtered = getFilteredNodes();
    const w = 960;
    const h = 620;

    let svg = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" style="background:#08110E;display:block">`;
    // Garis koridor jalan perkotaan halus
    const roads = [
      [[-7.7828, 110.348], [-7.7828, 110.408]],
      [[-7.8012, 110.346], [-7.8012, 110.408]],
      [[-7.8195, 110.350], [-7.8195, 110.406]],
      [[-7.770, 110.367], [-7.834, 110.367]],
      [[-7.770, 110.384], [-7.834, 110.384]]
    ];
    roads.forEach(r => {
      const p1 = projectToCanvas(r[0][0], r[0][1], w, h, 44);
      const p2 = projectToCanvas(r[1][0], r[1][1], w, h, 44);
      svg += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="#162721" stroke-width="2" />`;
    });

    DATA.RIVER_CORRIDORS.forEach(river => {
      const pts = river.coords.map(c => {
        const p = projectToCanvas(c[0], c[1], w, h, 44);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      }).join(' ');
      svg += `<polyline points="${pts}" fill="none" stroke="${river.color}" stroke-width="5" stroke-opacity="0.72" stroke-dasharray="10 6" stroke-linecap="round" />`;
      const top = projectToCanvas(river.coords[0][0], river.coords[0][1], w, h, 44);
      svg += `<text x="${top.x}" y="${top.y - 10}" text-anchor="middle" font-size="12" font-weight="700" fill="${river.color}">${esc(river.id)}</text>`;
    });

    const tugu = projectToCanvas(-7.7829, 110.3670, w, h, 44);
    svg += `<rect x="${tugu.x - 4}" y="${tugu.y - 4}" width="8" height="8" fill="#8A9F98" />`;
    svg += `<text x="${tugu.x - 10}" y="${tugu.y + 4}" text-anchor="end" font-size="11" fill="#A9BCB5">Tugu Yogyakarta</text>`;

    if (state.showCitizenPins) {
      state.tickets.forEach(tkt => {
        const p = projectToCanvas(tkt.lat, tkt.lng, w, h, 44);
        svg += `<g class="svg-tkt-hit" data-ticket-id="${esc(tkt.id)}" style="cursor:pointer">
          <rect x="${p.x - 6}" y="${p.y - 6}" width="12" height="12" rx="2" fill="#FFFFFF" stroke="#2BD46B" stroke-width="2" />
        </g>`;
      });
    }

    filtered.forEach(node => {
      const st = evaluateStatus(node);
      const p = projectToCanvas(node.lat, node.lng, w, h, 44);
      const isSel = node.id === state.selectedNodeId;
      const bg = node.buffering ? '#5AA9FF' : st.color;
      const code = node.buffering ? 'BUF' : st.key === 'normal' ? 'OK' : st.key.replace('siaga', 'S');
      svg += `<g class="svg-node-hit" data-node-id="${esc(node.id)}" style="cursor:pointer">
        ${isSel ? `<circle cx="${p.x}" cy="${p.y}" r="22" fill="none" stroke="#FFFFFF" stroke-width="2.5" />` : ''}
        <circle cx="${p.x}" cy="${p.y}" r="16" fill="${bg}" stroke="#060A09" stroke-width="2.5" />
        <text x="${p.x}" y="${p.y + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#060A09">${code}</text>
        <text x="${p.x}" y="${p.y + 30}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#E8F1ED">${esc(node.name)}</text>
      </g>`;
    });

    svg += '</svg>';
    container.innerHTML = svg;
    container.querySelectorAll('.svg-node-hit').forEach(el => {
      el.addEventListener('click', () => selectNode(el.dataset.nodeId, false));
    });
    container.querySelectorAll('.svg-tkt-hit').forEach(el => {
      el.addEventListener('click', () => {
        state.selectedTicketId = el.dataset.ticketId;
        switchView('tickets');
      });
    });
  }

  // ============================================================
  // TOP BAR & OPS STRIP
  // ============================================================
  function renderTopMeta() {
    let highestNode = state.nodes[0];
    let onlineCount = 0;
    let latSum = 0;
    let latCnt = 0;
    const bufferedNodes = [];

    state.nodes.forEach(n => {
      if (evaluateStatus(n).rank > evaluateStatus(highestNode).rank ||
          (evaluateStatus(n).rank === evaluateStatus(highestNode).rank && n.waterLevelCm > highestNode.waterLevelCm)) {
        highestNode = n;
      }
      if (n.buffering) {
        bufferedNodes.push(n);
      } else {
        onlineCount += 1;
        if (typeof n.latencySec === 'number') { latSum += n.latencySec; latCnt += 1; }
      }
    });

    const highestSt = evaluateStatus(highestNode);
    const chip = document.getElementById('top-alert-chip');
    chip.className = `alert-chip tone-${highestSt.key}`;
    document.getElementById('top-alert-text').textContent = `${highestSt.shortLabel} · ${highestNode.name} (${highestNode.waterLevelCm} cm)`;

    document.getElementById('kpi-online').textContent = `${onlineCount} / ${state.nodes.length}`;
    document.getElementById('kpi-latency').textContent = latCnt ? `${fmtDec(latSum / latCnt)} dtk` : 'Buffering';
    document.getElementById('kpi-last-broadcast').textContent = state.lastBroadcast
      ? `${state.lastBroadcast.time} (${getNode(state.lastBroadcast.nodeId).name})`
      : 'Belum ada';

    const bufBanner = document.getElementById('buffering-banner');
    if (bufferedNodes.length > 0) {
      const pkts = bufferedNodes.reduce((s, n) => s + n.bufferedPackets, 0);
      document.getElementById('buffering-banner-text').textContent =
        `Gangguan sinyal NB-IoT pada ${bufferedNodes.length} node (${bufferedNodes.map(n => n.name).join(', ')}). ${pkts} paket tersimpan di local buffer Quectel BG95.`;
      bufBanner.hidden = false;
    } else {
      bufBanner.hidden = true;
    }

    const pendingCount = state.tickets.filter(t => t.status === 'Menunggu Validasi').length;
    const tBadge = document.getElementById('badge-tickets');
    const totalTicketBadge = Math.max(pendingCount, state.unreadTickets);
    tBadge.hidden = totalTicketBadge <= 0;
    tBadge.textContent = String(totalTicketBadge);

    const mBadge = document.getElementById('badge-mobile');
    mBadge.hidden = state.unreadMobileAlerts <= 0;
    mBadge.textContent = String(state.unreadMobileAlerts);
  }

  // ============================================================
  // VIEW 1 SIDE & BOTTOM ANALYTICAL PANELS
  // ============================================================
  function renderInspector() {
    const node = getNode(state.selectedNodeId);
    const st = evaluateStatus(node);

    document.getElementById('insp-node-id').textContent = `${node.id} · ${node.das}`;
    document.getElementById('insp-node-name').textContent = node.name;
    document.getElementById('insp-node-loc').textContent = `Kemantren ${node.kemantren} · ${node.lat.toFixed(4)}, ${node.lng.toFixed(4)}`;

    const badge = document.getElementById('insp-status-badge');
    badge.className = node.buffering ? 'badge badge-buffer' : statusBadgeCls(st.key);
    badge.textContent = node.buffering ? `Buffer (${node.bufferedPackets})` : st.label;

    document.getElementById('insp-water-cm').textContent = String(node.waterLevelCm);
    document.getElementById('insp-water-cm').parentElement.style.color = st.color;
    document.getElementById('insp-rate-rise').textContent = `+${node.rateOfRiseCmHr} cm/jam`;
    document.getElementById('insp-rain-mm').textContent = fmtDec(node.rainfallMmHr);

    const pct = Math.min(100, Math.round((node.waterLevelCm / node.maxDepthCm) * 100));
    const fill = document.getElementById('insp-level-fill');
    fill.style.width = `${pct}%`;
    fill.style.background = st.color;

    document.getElementById('tick-s3').style.left = `${(node.thresholds.siaga3 / node.maxDepthCm) * 100}%`;
    document.getElementById('tick-s2').style.left = `${(node.thresholds.siaga2 / node.maxDepthCm) * 100}%`;
    document.getElementById('tick-s1').style.left = `${(node.thresholds.siaga1 / node.maxDepthCm) * 100}%`;
    document.getElementById('insp-threshold-legend').innerHTML =
      `<span>0</span><span>S3 ${node.thresholds.siaga3}</span><span>S2 ${node.thresholds.siaga2}</span><span>S1 ${node.thresholds.siaga1}</span><span>${node.maxDepthCm} cm</span>`;

    document.getElementById('insp-power').textContent = `${node.batteryPct}% · ${fmtDec(node.solarWatt)} W`;
    document.getElementById('insp-signal').textContent = node.buffering
      ? `Blank spot (${node.bufferedPackets} pkt)`
      : `${node.signalDbm} dBm · ${fmtDec(node.latencySec)} dtk`;

    const slider = document.getElementById('slider-water-level');
    slider.max = String(node.maxDepthCm - 10);
    slider.value = String(node.waterLevelCm);
    document.getElementById('slider-water-val').textContent = `${node.waterLevelCm} cm`;
  }

  function renderRankList() {
    const ol = document.getElementById('rank-list');
    const filtered = getFilteredNodes().slice().sort((a, b) => {
      const pa = a.waterLevelCm / a.thresholds.siaga1;
      const pb = b.waterLevelCm / b.thresholds.siaga1;
      return pb - pa;
    });

    document.getElementById('rank-count').textContent = `${filtered.length} node`;
    if (filtered.length === 0) {
      ol.innerHTML = `<li class="muted-sm">Tidak ada node sesuai filter.</li>`;
      return;
    }

    ol.innerHTML = filtered.map((node, idx) => {
      const st = evaluateStatus(node);
      const pct = Math.min(100, Math.round((node.waterLevelCm / node.thresholds.siaga1) * 100));
      const isTop1 = idx === 0 && st.rank >= 1;
      const isSel = node.id === state.selectedNodeId;
      const tag = idx === 0 ? 'TOP 1' : `NO.${idx + 1}`;
      return `
        <li>
          <button type="button" class="rank-btn ${isTop1 ? 'is-top1' : ''} ${isSel ? 'is-selected' : ''}" data-select-node="${esc(node.id)}">
            <span class="rank-row-top">
              <span class="rank-left">
                <span class="rank-tag tabular">${tag}</span>
                <span class="rank-name">${esc(node.name)}</span>
              </span>
              <span class="rank-val tabular">${node.waterLevelCm} cm</span>
            </span>
            <span class="rank-bar"><i style="width:${pct}%;background:${st.color}"></i></span>
          </button>
        </li>
      `;
    }).join('');

    ol.querySelectorAll('[data-select-node]').forEach(btn => {
      btn.addEventListener('click', () => selectNode(btn.dataset.selectNode, true));
    });
  }

  function drawRainTrendMini() {
    const node = getNode(state.selectedNodeId);
    document.getElementById('trend-node-name').textContent = node.name;
    document.getElementById('trend-rain-now').textContent = fmtDec(node.rainfallMmHr);

    const canvas = document.getElementById('trend-canvas');
    const setup = prepCanvas(canvas);
    if (!setup) return;
    const { ctx, w, h } = setup;
    ctx.clearRect(0, 0, w, h);

    const pts = node.history.slice(-12);
    const maxR = Math.max(40, Math.ceil(Math.max(...pts.map(p => p.rainfallMm)) / 20) * 20);
    const pad = { top: 10, right: 8, bottom: 18, left: 28 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;

    ctx.strokeStyle = '#1E312B';
    ctx.lineWidth = 1;
    ctx.font = '10px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#8A9F98';
    for (let i = 0; i <= 2; i++) {
      const y = pad.top + (ch * i) / 2;
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(String(Math.round(maxR - (maxR * i) / 2)), pad.left - 4, y + 3);
    }

    const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + ch);
    grad.addColorStop(0, 'rgba(43, 212, 107, 0.34)');
    grad.addColorStop(1, 'rgba(43, 212, 107, 0.02)');

    ctx.beginPath();
    pts.forEach((pt, idx) => {
      const x = pad.left + (cw * idx) / (pts.length - 1);
      const y = pad.top + ch - (pt.rainfallMm / maxR) * ch;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#2BD46B';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.lineTo(pad.left + cw, pad.top + ch);
    ctx.lineTo(pad.left, pad.top + ch);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.fillStyle = '#8A9F98';
    ctx.textAlign = 'left';
    ctx.fillText('-3j', pad.left, h - 4);
    ctx.textAlign = 'right';
    ctx.fillText('Kini', w - pad.right, h - 4);
  }

  function renderBottomDock() {
    // 1. Donut distribusi status
    const counts = { normal: 0, siaga3: 0, siaga2: 0, siaga1: 0 };
    state.nodes.forEach(n => { counts[evaluateStatus(n).key] += 1; });

    const dCanvas = document.getElementById('donut-canvas');
    const dSetup = prepCanvas(dCanvas);
    if (dSetup) {
      const { ctx, w, h } = dSetup;
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.41;
      const segs = [
        { key: 'normal', color: '#2BD46B', v: counts.normal },
        { key: 'siaga3', color: '#F2C230', v: counts.siaga3 },
        { key: 'siaga2', color: '#FB8B24', v: counts.siaga2 },
        { key: 'siaga1', color: '#FF5A5F', v: counts.siaga1 }
      ];
      let angle = -Math.PI / 2;
      segs.forEach(s => {
        if (!s.v) return;
        const sweep = (s.v / state.nodes.length) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r, angle, angle + sweep);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 13;
        ctx.stroke();
        angle += sweep;
      });
      ctx.fillStyle = '#E8F1ED';
      ctx.font = '700 20px "Barlow Semi Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(state.nodes.length), cx, cy + 3);
      ctx.fillStyle = '#8A9F98';
      ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('node', cx, cy + 16);
    }

    document.getElementById('donut-legend').innerHTML = [
      ['Normal', counts.normal, 'st-normal'],
      ['Siaga 3', counts.siaga3, 'st-siaga3'],
      ['Siaga 2', counts.siaga2, 'st-siaga2'],
      ['Siaga 1', counts.siaga1, 'st-siaga1']
    ].map(([lbl, cnt, cls]) =>
      `<li><span class="lg"><i class="lg-dot ${cls}"></i>${lbl}</span><strong class="tabular">${cnt}</strong></li>`
    ).join('');

    // 2. Bar chart curah hujan per node
    const bCanvas = document.getElementById('rainbars-canvas');
    const bSetup = prepCanvas(bCanvas);
    if (bSetup) {
      const { ctx, w, h } = bSetup;
      ctx.clearRect(0, 0, w, h);
      const pad = { top: 16, right: 6, bottom: 26, left: 26 };
      const cw = w - pad.left - pad.right;
      const ch = h - pad.top - pad.bottom;
      const maxR = Math.max(40, Math.ceil(Math.max(...state.nodes.map(n => n.rainfallMmHr)) / 20) * 20);

      ctx.strokeStyle = '#1E312B';
      ctx.fillStyle = '#8A9F98';
      ctx.font = '10px "Plus Jakarta Sans", sans-serif';
      for (let i = 0; i <= 2; i++) {
        const y = pad.top + (ch * i) / 2;
        ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
        ctx.textAlign = 'right';
        ctx.fillText(String(Math.round(maxR - (maxR * i) / 2)), pad.left - 4, y + 3);
      }

      const slot = cw / state.nodes.length;
      const barW = Math.max(10, slot * 0.56);
      state.nodes.forEach((n, idx) => {
        const st = evaluateStatus(n);
        const bh = Math.max(3, (n.rainfallMmHr / maxR) * ch);
        const x = pad.left + slot * idx + (slot - barW) / 2;
        const y = pad.top + ch - bh;
        ctx.fillStyle = st.rank >= 2 ? st.color : st.rank === 1 ? '#F2C230' : '#2BD46B';
        ctx.fillRect(x, y, barW, bh);

        ctx.fillStyle = '#A9BCB5';
        ctx.textAlign = 'center';
        ctx.font = '10px "Barlow Semi Condensed", sans-serif';
        ctx.fillText(n.id.split('-')[1].slice(0, 3) + n.id.slice(-1), x + barW / 2, h - 8);
      });
    }

    // 3. Kesehatan perangkat
    document.getElementById('health-list').innerHTML = state.nodes.map(n => {
      const sigTxt = n.buffering ? `Buffer (${n.bufferedPackets})` : `${n.signalDbm} dBm`;
      return `<li class="health-item"><span class="health-item-name">${esc(n.name)}</span><span class="health-item-val tabular">${n.batteryPct}% · ${sigTxt}</span></li>`;
    }).join('');

    // 4. Rata-rata muka air per DAS (% ambang Siaga 1)
    const dasOrder = ['DAS Code', 'DAS Winongo', 'DAS Gajahwong', 'Saluran Perkotaan'];
    document.getElementById('das-bars').innerHTML = dasOrder.map(das => {
      const grp = state.nodes.filter(n => n.das === das);
      const avgPct = Math.round(grp.reduce((s, n) => s + (n.waterLevelCm / n.thresholds.siaga1) * 100, 0) / grp.length);
      const maxSt = grp.reduce((best, n) => evaluateStatus(n).rank > best.rank ? evaluateStatus(n) : best, DATA.STATUS_META.normal);
      const fillW = Math.min(100, avgPct);
      return `
        <li class="das-item">
          <span class="das-item-top"><span>${esc(das)}</span><strong class="tabular">${avgPct}%</strong></span>
          <span class="das-track"><i style="width:${fillW}%;background:${maxSt.color}"></i></span>
        </li>
      `;
    }).join('');

    // 5. Laporan warga terbaru
    const rf = document.getElementById('recent-reports');
    rf.innerHTML = state.tickets.slice(0, 3).map(t => `
      <li>
        <button type="button" class="report-feed-btn" data-jump-ticket="${esc(t.id)}">
          <span class="rf-top"><strong class="tabular">${esc(t.id)}</strong><span class="${ticketBadgeCls(t.status)}">${esc(t.status)}</span></span>
          <span class="rf-title">${esc(t.category)} · ${esc(t.locationName)}</span>
        </button>
      </li>
    `).join('');

    rf.querySelectorAll('[data-jump-ticket]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.selectedTicketId = btn.dataset.jumpTicket;
        switchView('tickets');
      });
    });
  }

  function selectNode(nodeId, panMap = true) {
    state.selectedNodeId = nodeId;
    state.cctvManualOverride = false;
    const node = getNode(nodeId);
    renderInspector();
    renderRankList();
    drawRainTrendMini();
    renderMainMap();

    const analyticsSel = document.getElementById('analytics-node-select');
    if (analyticsSel) analyticsSel.value = nodeId;
    if (state.activeView === 'analytics') renderAnalyticsView(false);

    if (panMap && leafletReady && leafletMap) {
      leafletMap.panTo([node.lat, node.lng], { animate: true, duration: 0.3 });
    }
  }

  // ============================================================
  // VIEW 2: ANALITIK TIMESCALEDB & LIVE YOUTUBE CCTV
  // ============================================================
  function populateAnalyticsSelect() {
    const sel = document.getElementById('analytics-node-select');
    if (!sel) return;
    sel.innerHTML = state.nodes.map(n =>
      `<option value="${esc(n.id)}">${esc(n.name)} (${esc(n.das)})</option>`
    ).join('');
    sel.value = state.selectedNodeId;
  }

  function setCctvFeed(camKey, announce = false) {
    const feed = DATA.CCTV_FEEDS.find(f => f.key === camKey) || DATA.CCTV_FEEDS[0];
    state.activeCamKey = feed.key;
    const video = document.getElementById('cctv-video');
    if (video && video.dataset.activeKey !== feed.key) {
      video.dataset.activeKey = feed.key;
      video.src = feed.src;
      video.load();
      video.play().catch(() => {});
      const playBtn = document.getElementById('btn-cctv-play');
      if (playBtn) playBtn.textContent = 'Jeda video';
    }
    document.querySelectorAll('[data-cam-key]').forEach(btn => {
      const active = btn.dataset.camKey === feed.key;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    const hudCam = document.getElementById('cctv-hud-cam');
    const node = getNode(state.selectedNodeId);
    if (hudCam) hudCam.textContent = `${node.cctvId} · ${feed.label}`;
    if (announce) showToast(`Umpan video beralih ke ${feed.label}.`);
  }

  function getSeriesForRange(node, range) {
    const count = range === '1h' ? 12 : range === '6h' ? 24 : range === '24h' ? 24 : 14;
    const stepLabel = idx => {
      if (range === '1h') return `-${(count - 1 - idx) * 5}m`;
      if (range === '6h') return `-${((count - 1 - idx) * 0.25).toFixed(1).replace('.0', '')}j`;
      if (range === '24h') return `-${count - 1 - idx}j`;
      return `H-${count - 1 - idx}`;
    };

    const pts = [];
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const base = node.history[Math.min(node.history.length - 1, Math.floor(t * (node.history.length - 1)))];
      const mod = range === '7d' ? Math.sin(i * 1.1) * 16 : range === '24h' ? Math.sin(i * 0.7) * 10 : 0;
      const lvl = i === count - 1
        ? node.waterLevelCm
        : Math.max(25, Math.min(node.maxDepthCm - 5, Math.round(base.waterLevelCm + mod * (1 - t))));
      const rain = i === count - 1
        ? node.rainfallMmHr
        : Math.max(0, Math.round((base.rainfallMm + Math.abs(mod) * 0.3) * 10) / 10);
      pts.push({ label: i === count - 1 ? 'Kini' : stepLabel(i), waterLevelCm: lvl, rainfallMm: rain });
    }
    return pts;
  }

  function renderAnalyticsView(withLoading = false) {
    const node = getNode(state.selectedNodeId);
    const video = document.getElementById('cctv-video');
    if (!state.cctvManualOverride || !video?.dataset.activeKey) {
      setCctvFeed(node.cctvFeedKey || 'cam1', false);
    } else {
      const feed = DATA.CCTV_FEEDS.find(f => f.key === state.activeCamKey) || DATA.CCTV_FEEDS[0];
      const hudCam = document.getElementById('cctv-hud-cam');
      if (hudCam) hudCam.textContent = `${node.cctvId} · ${feed.label}`;
    }
    const st = evaluateStatus(node);
    const rangeName = state.activeRange === '1h' ? '1 jam terakhir'
      : state.activeRange === '6h' ? '6 jam terakhir'
      : state.activeRange === '24h' ? '24 jam terakhir' : '7 hari terakhir';

    document.getElementById('chart-title').textContent =
      `Muka air (cm) dan curah hujan (mm/jam) pada ${node.name}, ${rangeName}`;

    const badge = document.getElementById('analytics-status-badge');
    badge.className = statusBadgeCls(st.key);
    badge.textContent = st.label;

    document.getElementById('cctv-panel-title').textContent = node.cctvName;
    document.getElementById('cctv-cam-id').textContent = node.cctvId;
    document.getElementById('cctv-meta-reading').textContent =
      `Radar ${node.waterLevelCm} cm · Hujan ${fmtDec(node.rainfallMmHr)} mm/jam (${st.shortLabel})`;

    document.getElementById('input-th-s3').value = String(node.thresholds.siaga3);
    document.getElementById('input-th-s2').value = String(node.thresholds.siaga2);
    document.getElementById('input-th-s1').value = String(node.thresholds.siaga1);

    const series = getSeriesForRange(node, state.activeRange);
    const maxLvl = Math.max(...series.map(p => p.waterLevelCm));
    const avgLvl = Math.round(series.reduce((s, p) => s + p.waterLevelCm, 0) / series.length);
    const peakRain = Math.max(...series.map(p => p.rainfallMm));

    document.getElementById('period-stats').innerHTML = `
      <div><dt>Muka air tertinggi</dt><dd class="tabular">${maxLvl} cm</dd></div>
      <div><dt>Rata-rata periode</dt><dd class="tabular">${avgLvl} cm</dd></div>
      <div><dt>Curah hujan puncak</dt><dd class="tabular">${fmtDec(peakRain)} mm/j</dd></div>
      <div><dt>Laju kenaikan kini</dt><dd class="tabular">+${node.rateOfRiseCmHr} cm/j</dd></div>
    `;

    const loadingEl = document.getElementById('chart-loading');
    if (withLoading && loadingEl) {
      loadingEl.hidden = false;
      setTimeout(() => {
        loadingEl.hidden = true;
        drawTimeseriesChart(node, series);
      }, 220);
    } else {
      if (loadingEl) loadingEl.hidden = true;
      drawTimeseriesChart(node, series);
    }
  }

  function drawTimeseriesChart(node, series) {
    const canvas = document.getElementById('timeseries-canvas');
    const setup = prepCanvas(canvas);
    if (!setup) return;
    const { ctx, w, h } = setup;
    ctx.clearRect(0, 0, w, h);

    const pad = { top: 22, right: 50, bottom: 30, left: 48 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;
    const maxY = node.maxDepthCm;
    const maxRain = Math.max(60, Math.ceil(Math.max(...series.map(p => p.rainfallMm)) / 20) * 20);

    ctx.fillStyle = '#09100E';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#1B2D27';
    ctx.lineWidth = 1;
    ctx.font = '11px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#8A9F98';
    for (let i = 0; i <= 5; i++) {
      const y = pad.top + (ch * i) / 5;
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(maxY - (maxY * i) / 5)}`, pad.left - 7, y + 4);
      ctx.textAlign = 'left';
      ctx.fillText(`${Math.round(maxRain - (maxRain * i) / 5)}`, w - pad.right + 7, y + 4);
    }

    // Batang curah hujan (biru hidro)
    const barW = Math.max(7, (cw / series.length) * 0.44);
    series.forEach((pt, idx) => {
      const x = pad.left + (cw * idx) / (series.length - 1);
      const bh = (pt.rainfallMm / maxRain) * ch;
      ctx.fillStyle = 'rgba(76, 195, 245, 0.28)';
      ctx.fillRect(x - barW / 2, pad.top + ch - bh, barW, bh);
    });

    // Garis ambang batas
    const drawTh = (cm, color, lbl) => {
      const y = pad.top + ch - (cm / maxY) * ch;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.font = '600 10.5px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(`${lbl} (${cm} cm)`, pad.left + 6, y - 4);
    };
    drawTh(node.thresholds.siaga3, '#F2C230', 'Siaga 3');
    drawTh(node.thresholds.siaga2, '#FB8B24', 'Siaga 2');
    drawTh(node.thresholds.siaga1, '#FF5A5F', 'Siaga 1');

    // Area + garis muka air (emerald)
    const areaGrad = ctx.createLinearGradient(0, pad.top, 0, pad.top + ch);
    areaGrad.addColorStop(0, 'rgba(43, 212, 107, 0.28)');
    areaGrad.addColorStop(1, 'rgba(43, 212, 107, 0.01)');

    ctx.beginPath();
    series.forEach((pt, idx) => {
      const x = pad.left + (cw * idx) / (series.length - 1);
      const y = pad.top + ch - (pt.waterLevelCm / maxY) * ch;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#2BD46B';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.lineTo(pad.left + cw, pad.top + ch);
    ctx.lineTo(pad.left, pad.top + ch);
    ctx.closePath();
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Label X & titik akhir
    ctx.font = '11px "Plus Jakarta Sans", sans-serif';
    const step = Math.max(1, Math.floor(series.length / 6));
    series.forEach((pt, idx) => {
      const x = pad.left + (cw * idx) / (series.length - 1);
      const y = pad.top + ch - (pt.waterLevelCm / maxY) * ch;
      if (idx % step === 0 || idx === series.length - 1) {
        ctx.fillStyle = '#8A9F98';
        ctx.textAlign = 'center';
        ctx.fillText(pt.label, x, h - 8);
      }
      if (idx === series.length - 1) {
        const st = evaluateStatus(node);
        ctx.fillStyle = st.color;
        ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#060A09';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    });
  }

  // ============================================================
  // VIEW 3: TIKET & PEMELIHARAAN DPUPKP
  // ============================================================
  function drawDrainagePhoto(canvas, preset) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, h * 0.42, w, h * 0.58);
    ctx.fillStyle = '#64748B';
    ctx.fillRect(0, 0, w, h * 0.30);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(w * 0.24, h * 0.34, w * 0.52, h * 0.25);

    for (let x = w * 0.27; x < w * 0.74; x += 14) {
      ctx.fillStyle = '#475569';
      ctx.fillRect(x, h * 0.34, 4, h * 0.25);
    }

    if (preset === 'genangan') {
      ctx.fillStyle = 'rgba(56, 130, 184, 0.58)';
      ctx.fillRect(0, h * 0.45, w, h * 0.55);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.72, 78, 14, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (preset === 'tersumbat') {
      ctx.fillStyle = '#78350F';
      ctx.beginPath(); ctx.ellipse(w * 0.48, h * 0.47, 54, 15, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#15803D'; ctx.fillRect(w * 0.36, h * 0.41, 20, 9);
      ctx.fillStyle = '#CBD5E1'; ctx.fillRect(w * 0.53, h * 0.42, 16, 10);
    } else {
      ctx.fillStyle = '#7C5A3C';
      ctx.fillRect(w * 0.24, h * 0.45, w * 0.52, h * 0.14);
    }

    ctx.fillStyle = 'rgba(6, 10, 9, 0.8)';
    ctx.fillRect(0, h - 22, w, 22);
    ctx.fillStyle = '#E8F1ED';
    ctx.font = '600 10.5px "Plus Jakarta Sans", sans-serif';
    const labels = {
      genangan: 'Contoh kondisi PoC: genangan jalan perkotaan',
      tersumbat: 'Contoh kondisi PoC: grill inlet tersumbat sampah',
      sedimentasi: 'Contoh kondisi PoC: sedimentasi bak kontrol'
    };
    ctx.fillText(labels[preset] || 'Dokumentasi PoC', 8, h - 7);
  }

  function renderTicketsView() {
    const tbody = document.getElementById('cc-tickets-tbody');
    const q = state.searchTicket.trim().toLowerCase();
    const filtered = state.tickets.filter(t => {
      if (state.filterTicketStatus !== 'all' && t.status !== state.filterTicketStatus) return false;
      if (q) {
        const hay = `${t.id} ${t.locationName} ${t.category} ${t.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    document.getElementById('tickets-empty-state').hidden = filtered.length > 0;

    tbody.innerHTML = filtered.map(t => `
      <tr class="${t.id === state.selectedTicketId ? 'is-selected' : ''}">
        <td><span class="cell-main tabular">${esc(t.id)}</span><span class="cell-sub">${esc(t.createdAt)}</span></td>
        <td><span class="cell-main">${esc(t.locationName)}</span><span class="cell-sub">${esc(t.category)} · ${t.lat.toFixed(4)}, ${t.lng.toFixed(4)}</span></td>
        <td><span class="${ticketBadgeCls(t.status)}">${esc(t.status)}</span></td>
        <td><button type="button" class="btn btn-secondary btn-sm" data-open-ticket="${esc(t.id)}">Tinjau</button></td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-open-ticket]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.selectedTicketId = btn.dataset.openTicket;
        renderTicketsView();
      });
    });

    renderTicketDetail();
    renderMaintenanceTable();
  }

  function renderTicketDetail() {
    const box = document.getElementById('ticket-detail-body');
    const t = state.tickets.find(x => x.id === state.selectedTicketId) || state.tickets[0];
    if (!t) {
      box.innerHTML = `<p class="muted-sm">Belum ada tiket untuk ditinjau.</p>`;
      return;
    }

    const node = getNode(t.nearestNodeId);
    const photoHtml = t.photoDataUrl
      ? `<img src="${esc(t.photoDataUrl)}" alt="Foto laporan ${esc(t.id)}" />`
      : `<canvas id="detail-ticket-photo-canvas" width="380" height="145"></canvas>`;

    box.innerHTML = `
      <div class="insp-head" style="margin-top:4px;">
        <div>
          <p class="eyebrow tabular">${esc(t.id)} · ${esc(t.createdAt)}</p>
          <h3 class="insp-name" style="font-size:1rem;">${esc(t.category)}</h3>
        </div>
        <span class="${ticketBadgeCls(t.status)}">${esc(t.status)}</span>
      </div>
      <div class="tk-photo">${photoHtml}</div>
      <dl class="tk-meta">
        <div><dt>Lokasi</dt><dd>${esc(t.locationName)}</dd></div>
        <div><dt>Koordinat GPS</dt><dd class="tabular">${t.lat.toFixed(4)}, ${t.lng.toFixed(4)}</dd></div>
        <div><dt>Pelapor (UU PDP)</dt><dd>${esc(t.reporterAnon)}</dd></div>
        <div><dt>Node &amp; CCTV terdekat</dt><dd>${esc(node.name)} (${esc(node.cctvId)})</dd></div>
        <div><dt>Unit penanganan</dt><dd>${esc(t.assignedUnit)}</dd></div>
        <div><dt>Jadwal tindak lanjut</dt><dd>${esc(t.scheduledDate)}</dd></div>
      </dl>
      <div class="tk-desc">
        <strong>Laporan warga:</strong> ${esc(t.description)}
        <span class="cell-sub" style="margin-top:5px;">Catatan: ${esc(t.notes)}</span>
      </div>
      <div class="tk-actions">
        <div class="tk-action-row">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-tkt-goto-cctv">Cek CCTV terdekat</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-tkt-goto-map">Lihat di peta</button>
        </div>
        <div class="tk-action-row">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-tkt-validate" ${t.status !== 'Menunggu Validasi' ? 'disabled' : ''}>1. Validasi BPBD</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-tkt-dispatch" ${t.status === 'Ditugaskan DPUPKP' || t.status === 'Selesai' ? 'disabled' : ''}>2. Tugaskan DPUPKP</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-tkt-resolve" ${t.status === 'Selesai' ? 'disabled' : ''}>3. Selesai</button>
        </div>
      </div>
    `;

    if (!t.photoDataUrl) drawDrainagePhoto(document.getElementById('detail-ticket-photo-canvas'), t.photoPreset);

    document.getElementById('btn-tkt-goto-cctv')?.addEventListener('click', () => {
      state.selectedNodeId = t.nearestNodeId;
      populateAnalyticsSelect();
      switchView('analytics');
    });
    document.getElementById('btn-tkt-goto-map')?.addEventListener('click', () => {
      state.selectedNodeId = t.nearestNodeId;
      switchView('map');
    });
    document.getElementById('btn-tkt-validate')?.addEventListener('click', () => {
      t.status = 'Tervalidasi';
      t.notes = `Tervalidasi operator BPBD via peta GIS dan CCTV ${node.cctvId} pada ${nowWib()}.`;
      pushLog(`BPBD memvalidasi tiket ${t.id} (${t.locationName}). Status tersinkron ke Mobile EWS.`, 'info');
      showToast(`Tiket ${t.id} divalidasi BPBD.`);
      renderAll();
    });
    document.getElementById('btn-tkt-dispatch')?.addEventListener('click', () => {
      t.status = 'Ditugaskan DPUPKP';
      t.assignedUnit = 'Tim Pemeliharaan Drainase DPUPKP';
      t.scheduledDate = 'Hari ini, +45 menit';
      t.notes = `Tim DPUPKP ditugaskan menuju lokasi untuk penanganan ${t.category.toLowerCase()}.`;
      const mId = `MNT-DPUPKP-${14 + state.maintenance.length}`;
      state.maintenance.unshift({
        id: mId,
        asset: `${t.locationName} (${t.id})`,
        das: node.das,
        activity: `Tindak lanjut laporan: ${t.category}`,
        unit: 'DPUPKP Bidang Drainase',
        schedule: 'Hari ini (prioritas)',
        status: 'Terjadwal'
      });
      pushLog(`DPUPKP menugaskan tim untuk ${t.id} dan menambahkan jadwal ${mId}.`, 'info');
      showToast(`Tim DPUPKP ditugaskan untuk ${t.id}.`);
      renderAll();
    });
    document.getElementById('btn-tkt-resolve')?.addEventListener('click', () => {
      t.status = 'Selesai';
      if (t.assignedUnit === 'Belum ditugaskan') t.assignedUnit = 'Tim Reaksi Cepat BPBD & DPUPKP';
      t.scheduledDate = `Selesai ${nowShort()} WIB`;
      t.notes = 'Kendala drainase dibersihkan dan aliran kembali lancar.';
      pushLog(`Tiket ${t.id} selesai ditangani. Pelacakan warga diperbarui.`, 'citizen');
      showToast(`Tiket ${t.id} ditandai selesai.`);
      renderAll();
    });
  }

  function renderMaintenanceTable() {
    const tbody = document.getElementById('cc-maint-tbody');
    if (!tbody) return;
    tbody.innerHTML = state.maintenance.map(m => {
      const cls = m.status === 'Selesai' ? 'badge badge-normal' : m.status === 'Terjadwal' ? 'badge badge-buffer' : 'badge badge-siaga3';
      return `
        <tr>
          <td class="tabular"><strong>${esc(m.id)}</strong></td>
          <td><span class="cell-main">${esc(m.asset)}</span><span class="cell-sub">${esc(m.das)}</span></td>
          <td>${esc(m.activity)}</td>
          <td>${esc(m.unit)}</td>
          <td>${esc(m.schedule)}</td>
          <td><button type="button" class="${cls}" style="cursor:pointer" data-cycle-maint="${esc(m.id)}">${esc(m.status)}</button></td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-cycle-maint]').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = state.maintenance.find(x => x.id === btn.dataset.cycleMaint);
        if (!item) return;
        const order = ['Dalam Antrean', 'Terjadwal', 'Selesai'];
        item.status = order[(order.indexOf(item.status) + 1) % order.length];
        showToast(`Status ${item.id} diubah ke ${item.status}.`);
        renderMaintenanceTable();
      });
    });
  }

  // ============================================================
  // VIEW 4: MOBILE EWS WARGA (3D EMULATOR + MULTI-KANAL SNS)
  // ============================================================
  function populateCitizenLocationSelect() {
    const sel = document.getElementById('citizen-location-select');
    if (!sel) return;
    sel.innerHTML = DATA.CITIZEN_LOCATIONS.map(l =>
      `<option value="${esc(l.id)}">Lokasi: ${esc(l.name)}</option>`
    ).join('');
    sel.value = state.citizenLocId;
  }

  function renderMobileHome() {
    const loc = getCitizenLocation();
    const node = getNode(loc.nodeId);
    const st = evaluateStatus(node);

    const card = document.getElementById('m-hero-alert');
    card.className = `m-hero tone-${st.key}`;

    const badge = document.getElementById('m-status-badge');
    badge.className = `m-hero-status is-${st.key}`;
    badge.textContent = st.label;

    document.getElementById('m-node-distance').textContent = `${loc.distMeter} m dari Anda`;

    const headlines = {
      normal: `Kondisi ${node.name} aman`,
      siaga3: `Waspada kenaikan air di ${node.name}`,
      siaga2: `Siaga potensi genangan di ${node.kemantren}`,
      siaga1: `Peringatan darurat banjir: ${node.name}`
    };
    document.getElementById('m-alert-headline').textContent = headlines[st.key];
    document.getElementById('m-alert-summary').textContent =
      `Radar VEGAPULS 21 (${node.das}) membaca ${node.waterLevelCm} cm dengan curah hujan ${fmtDec(node.rainfallMmHr)} mm/jam.`;
    document.getElementById('m-metric-level').textContent = `${node.waterLevelCm} cm`;
    document.getElementById('m-metric-rain').textContent = `${fmtDec(node.rainfallMmHr)} mm/j`;
    document.getElementById('m-metric-rise').textContent = `+${node.rateOfRiseCmHr} cm/j`;

    document.getElementById('m-guidance-list').innerHTML =
      st.guidance.map(step => `<li>${esc(step)}</li>`).join('');

    drawMobileMiniMap('mobile-minimap-canvas', loc.lat, loc.lng, false);
  }

  function drawMobileMiniMap(canvasId, pinLat, pinLng, isPinPicker) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#EBF2F8';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#D5E1EC';
    ctx.lineWidth = 1;
    for (let x = 35; x < w; x += 55) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 30; y < h; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

    DATA.RIVER_CORRIDORS.forEach(river => {
      ctx.strokeStyle = '#166DB5';
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 3;
      ctx.beginPath();
      river.coords.forEach((c, idx) => {
        const p = projectToCanvas(c[0], c[1], w, h, 16);
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.globalAlpha = 1;
    });

    const mapColors = { normal: '#15803D', siaga3: '#B45309', siaga2: '#C2410C', siaga1: '#B91C1C' };
    state.nodes.forEach(node => {
      const st = evaluateStatus(node);
      const p = projectToCanvas(node.lat, node.lng, w, h, 16);
      ctx.fillStyle = mapColors[st.key];
      ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.5; ctx.stroke();
    });

    const pin = projectToCanvas(pinLat, pinLng, w, h, 16);
    ctx.fillStyle = '#0B2E63';
    ctx.beginPath(); ctx.arc(pin.x, pin.y, isPinPicker ? 7.5 : 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.5; ctx.stroke();

    ctx.fillStyle = '#0B2E63';
    ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(isPinPicker ? 'Pin laporan' : 'Posisi Anda', Math.min(w - 76, pin.x + 10), Math.max(14, pin.y + 4));
  }

  function renderMobileReportPreview() {
    const sampleCanvas = document.getElementById('report-sample-canvas');
    const uploadedImg = document.getElementById('report-uploaded-img');
    if (state.uploadedPhotoUrl) {
      sampleCanvas.hidden = true;
      uploadedImg.hidden = false;
      uploadedImg.src = state.uploadedPhotoUrl;
    } else {
      uploadedImg.hidden = true;
      sampleCanvas.hidden = false;
      drawDrainagePhoto(sampleCanvas, SAMPLE_PHOTOS[state.samplePhotoIdx]);
    }
    drawMobileMiniMap('report-pin-canvas', state.reportPin.lat, state.reportPin.lng, true);
    document.getElementById('report-gps-address').textContent = state.reportPin.address;
    document.getElementById('report-gps-coords').textContent =
      `${state.reportPin.lat.toFixed(4)}, ${state.reportPin.lng.toFixed(4)}`;
  }

  function renderMobileTracking() {
    const list = document.getElementById('m-track-list');
    document.getElementById('m-track-count').textContent = `${state.tickets.length} laporan`;
    const steps = ['Terkirim', 'BPBD', 'DPUPKP', 'Selesai'];
    const rankMap = { 'Menunggu Validasi': 1, 'Tervalidasi': 2, 'Ditugaskan DPUPKP': 3, 'Selesai': 4 };
    const pillMap = { 'Menunggu Validasi': 'p-wait', 'Tervalidasi': 'p-val', 'Ditugaskan DPUPKP': 'p-disp', 'Selesai': 'p-done' };

    list.innerHTML = state.tickets.map(t => {
      const done = rankMap[t.status] || 1;
      return `
        <article class="m-track-card">
          <div class="m-track-top">
            <span class="m-track-id tabular">${esc(t.id)}</span>
            <span class="m-track-pill ${pillMap[t.status] || 'p-wait'}">${esc(t.status)}</span>
          </div>
          <h4 class="m-track-title">${esc(t.category)}</h4>
          <p class="m-track-loc">${esc(t.locationName)} · ${esc(t.createdAt)}</p>
          <div class="m-stepper">
            ${steps.map((s, i) => `<span class="m-step ${i < done ? 'is-done' : ''}">${s}</span>`).join('')}
          </div>
        </article>
      `;
    }).join('');
  }

  function renderChannelPreview() {
    const stage = document.getElementById('channel-preview-stage');
    if (!stage) return;
    const loc = getCitizenLocation();
    const targetNode = state.lastBroadcast ? getNode(state.lastBroadcast.nodeId) : getNode(loc.nodeId);
    const st = evaluateStatus(targetNode);
    const timeStr = state.lastBroadcast ? state.lastBroadcast.time : nowWib();
    const headline = st.rank === 0
      ? `Pembaruan normal: ${targetNode.name}`
      : `PERINGATAN ${st.shortLabel.toUpperCase()}: ${targetNode.name} (${targetNode.das})`;

    if (state.activeChannel === 'fcm') {
      stage.innerHTML = `
        <div class="fcm-card">
          <div class="fcm-head"><span>Smart EWS Yogyakarta · Firebase Cloud Messaging</span><span class="tabular">${esc(timeStr)}</span></div>
          <h3 class="fcm-title">${esc(headline)}</h3>
          <p class="fcm-body">Muka air ${targetNode.waterLevelCm} cm (+${targetNode.rateOfRiseCmHr} cm/jam), hujan ${fmtDec(targetNode.rainfallMmHr)} mm/jam. ${esc(st.guidance[0])}</p>
        </div>
      `;
    } else if (state.activeChannel === 'wa') {
      const body = [
        `[${st.label.toUpperCase()} - SMART EWS KOTA YOGYAKARTA]`,
        `Sensor: ${targetNode.name} (${targetNode.das}, Kemantren ${targetNode.kemantren})`,
        `Tinggi air: ${targetNode.waterLevelCm} cm (S3 ${targetNode.thresholds.siaga3} | S2 ${targetNode.thresholds.siaga2} | S1 ${targetNode.thresholds.siaga1})`,
        `Curah hujan: ${fmtDec(targetNode.rainfallMmHr)} mm/jam`,
        `Arahan BPBD: ${st.guidance[0]}`
      ].join('\n');
      stage.innerHTML = `
        <div class="wa-card">
          <div class="wa-bubble">
            <div class="wa-sender">BPBD Kota Yogyakarta (WhatsApp Gateway)</div>
            ${esc(body)}
            <div class="wa-meta tabular">${esc(timeStr)}</div>
          </div>
        </div>
      `;
    } else {
      const sms = `BPBD YOGYA [${st.shortLabel.toUpperCase()}]: ${targetNode.name} air ${targetNode.waterLevelCm}cm, hujan ${fmtDec(targetNode.rainfallMmHr)}mm/j. ${st.rank >= 2 ? 'Amankan barang & waspada evakuasi. Info 112.' : 'Pantau drainase sekitar.'}`;
      stage.innerHTML = `
        <div class="sms-card">
          <div class="sms-meta">SMS Gateway Cadangan (BPBD-YOGYA) · ${esc(timeStr)}</div>
          <div>${esc(sms)}</div>
          <p class="muted-sm" style="margin-top:6px;">${sms.length} karakter (1 segmen SMS).</p>
        </div>
      `;
    }
  }

  function renderSyncLogs() {
    const list = document.getElementById('sync-event-log');
    const cnt = document.getElementById('sync-log-count');
    if (cnt) cnt.textContent = `${state.syncLogs.length} kejadian`;
    if (!list) return;
    if (state.syncLogs.length === 0) {
      list.innerHTML = `<li class="sync-item">Belum ada kejadian. Ubah skenario atau kirim laporan warga untuk melihat sinkronisasi.</li>`;
      return;
    }
    list.innerHTML = state.syncLogs.map(log => `
      <li class="sync-item ${log.kind === 'alert' ? 'is-alert' : log.kind === 'citizen' ? 'is-citizen' : ''}">
        <span class="sync-time tabular">${esc(log.time)}</span>
        ${esc(log.message)}
      </li>
    `).join('');
  }

  // ============================================================
  // VIEW SWITCHING & SCENARIO ENGINE
  // ============================================================
  function switchView(view) {
    state.activeView = view;
    document.body.classList.toggle('is-map-view', view === 'map');
    document.body.classList.toggle('is-hardware-view', view === 'hardware');
    ['map', 'analytics', 'tickets', 'mobile', 'hardware'].forEach(v => {
      const active = v === view;
      const btn = document.getElementById(`nav-${v}`);
      const sec = document.getElementById(`view-${v}`);
      if (btn) {
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
      }
      if (sec) sec.hidden = !active;
    });

    if (view === 'map') {
      renderMainMap();
      renderBottomDock();
      drawRainTrendMini();
      if (leafletReady && leafletMap) setTimeout(() => leafletMap.invalidateSize(), 60);
    } else if (view === 'analytics') {
      renderAnalyticsView(true);
    } else if (view === 'tickets') {
      state.unreadTickets = 0;
      renderTicketsView();
    } else if (view === 'mobile') {
      state.unreadMobileAlerts = 0;
      renderMobileHome();
      renderMobileReportPreview();
      renderMobileTracking();
      renderChannelPreview();
    } else if (view === 'hardware') {
      const frame = document.getElementById('hardware-3d-frame');
      if (frame && !frame.getAttribute('src') && frame.dataset.src) {
        frame.setAttribute('src', frame.dataset.src);
      }
    }
    renderTopMeta();
  }

  function switchMobileView(view) {
    state.activeMobileView = view;
    document.querySelectorAll('[data-m-view]').forEach(btn => {
      const active = btn.dataset.mView === view;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    ['home', 'report', 'track'].forEach(v => {
      document.getElementById(`m-view-${v}`).hidden = v !== view;
    });
    if (view === 'home') renderMobileHome();
    if (view === 'report') renderMobileReportPreview();
    if (view === 'track') renderMobileTracking();
  }

  function rebuildHistory(targetLevel, targetRain, riseRate) {
    const pts = [];
    const span = Math.max(18, Math.min(130, riseRate * 2.1));
    for (let i = 23; i >= 0; i--) {
      const p = (23 - i) / 23;
      const curve = Math.pow(p, 1.35);
      const wave = Math.sin(i * 0.5) * 3.5;
      const lvl = i === 0 ? targetLevel : Math.max(30, Math.min(290, Math.round(targetLevel - span * (1 - curve) + wave)));
      const rain = i === 0 ? targetRain : Math.max(0, Math.round((targetRain * (0.25 + 0.75 * Math.pow(Math.min(1, p * 1.15), 1.1)) + Math.sin(i * 0.7) * 2.4) * 10) / 10);
      pts.push({ offsetMin: i * 15, waterLevelCm: lvl, rainfallMm: rain });
    }
    return pts;
  }

  function applyScenario(scenarioId) {
    const sc = DATA.SCENARIOS[scenarioId];
    if (!sc) return;
    state.scenarioId = scenarioId;
    document.getElementById('scenario-select').value = scenarioId;

    let highestNode = state.nodes[0];
    state.nodes.forEach(node => {
      const ov = sc.overrides[node.id];
      if (ov) {
        Object.assign(node, ov);
        node.history = rebuildHistory(node.waterLevelCm, node.rainfallMmHr, node.rateOfRiseCmHr);
      }
      if (evaluateStatus(node).rank > evaluateStatus(highestNode).rank) highestNode = node;
    });

    const st = evaluateStatus(highestNode);
    if (st.rank >= 2) {
      state.lastBroadcast = { nodeId: highestNode.id, time: nowWib() };
      if (state.activeView !== 'mobile') state.unreadMobileAlerts += 1;
      showPhonePush(
        `${st.shortLabel.toUpperCase()}: ${highestNode.name}`,
        `Muka air ${highestNode.waterLevelCm} cm, hujan ${fmtDec(highestNode.rainfallMmHr)} mm/jam. ${st.guidance[0]}`
      );
      pushLog(`AWS Lambda mendeteksi ${st.label} di ${highestNode.name} (${highestNode.waterLevelCm} cm). AWS SNS mengirim peringatan ke Mobile EWS, WhatsApp, dan SMS.`, 'alert');
    } else {
      state.lastBroadcast = null;
      pushLog(`Skenario simulasi diubah ke: ${sc.label}.`, 'info');
    }

    showToast(`Skenario aktif: ${sc.label}`);
    renderAll();
  }

  function exportCsvForNode(node) {
    const series = getSeriesForRange(node, state.activeRange);
    const rows = [['node_id', 'lokasi', 'das', 'kemantren', 'waktu', 'muka_air_cm', 'curah_hujan_mm_jam', 'siaga3', 'siaga2', 'siaga1', 'status']];
    series.forEach(pt => {
      const st = pt.waterLevelCm >= node.thresholds.siaga1 ? 'Siaga 1'
        : pt.waterLevelCm >= node.thresholds.siaga2 ? 'Siaga 2'
        : pt.waterLevelCm >= node.thresholds.siaga3 ? 'Siaga 3' : 'Normal';
      rows.push([node.id, `"${node.name}"`, `"${node.das}"`, `"${node.kemantren}"`, pt.label, pt.waterLevelCm, pt.rainfallMm, node.thresholds.siaga3, node.thresholds.siaga2, node.thresholds.siaga1, st]);
    });
    const blob = new Blob([rows.map(r => r.join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TimescaleDB_${node.id}_${state.activeRange}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`CSV ${node.id} (${state.activeRange}) diunduh.`);
  }

  function renderAll() {
    renderTopMeta();
    renderInspector();
    renderRankList();
    drawRainTrendMini();
    renderMainMap();
    renderBottomDock();
    if (state.activeView === 'analytics') renderAnalyticsView(false);
    if (state.activeView === 'tickets') renderTicketsView();
    renderMobileHome();
    renderMobileReportPreview();
    renderMobileTracking();
    renderChannelPreview();
  }

  // ============================================================
  // EVENT BINDING
  // ============================================================
  function bindEvents() {
    document.querySelectorAll('[data-view]').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.querySelectorAll('[role="tablist"]').forEach(tablist => {
      tablist.addEventListener('keydown', e => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
        const idx = tabs.indexOf(document.activeElement);
        if (idx === -1) return;
        e.preventDefault();
        const next = e.key === 'ArrowRight' ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
        tabs[next].focus();
        tabs[next].click();
      });
    });

    document.getElementById('scenario-select').addEventListener('change', e => applyScenario(e.target.value));

    document.getElementById('btn-retry-buffer').addEventListener('click', () => {
      let flushed = 0;
      state.nodes.forEach(n => {
        if (n.buffering) {
          flushed += n.bufferedPackets;
          n.buffering = false;
          n.bufferedPackets = 0;
          n.latencySec = 2.0;
        }
      });
      pushLog(`Sinyal NB-IoT pulih. ${flushed} paket dari local buffer berhasil dikirim ulang (retry) ke AWS IoT Core.`, 'info');
      showToast(`${flushed} paket local buffer tersinkron ke TimescaleDB.`);
      renderAll();
    });

    // Map 3D / 2D toggle
    const setMapMode = mode => {
      state.mapMode = mode;
      document.getElementById('map-stage').dataset.mode = mode;
      document.getElementById('btn-map-3d').classList.toggle('is-active', mode === '3d');
      document.getElementById('btn-map-3d').setAttribute('aria-pressed', String(mode === '3d'));
      document.getElementById('btn-map-2d').classList.toggle('is-active', mode === '2d');
      document.getElementById('btn-map-2d').setAttribute('aria-pressed', String(mode === '2d'));
      if (leafletReady && leafletMap) setTimeout(() => leafletMap.invalidateSize(), 260);
    };
    document.getElementById('btn-map-3d').addEventListener('click', () => setMapMode('3d'));
    document.getElementById('btn-map-2d').addEventListener('click', () => setMapMode('2d'));

    document.getElementById('btn-center-map').addEventListener('click', () => {
      centerMapOnJogja(true);
      showToast('Peta dipusatkan ke Kota Yogyakarta.');
    });

    document.getElementById('btn-toggle-hud').addEventListener('click', e => {
      state.hudHidden = !state.hudHidden;
      document.getElementById('rt-canvas').classList.toggle('hud-hidden', state.hudHidden);
      e.currentTarget.classList.toggle('is-active', state.hudHidden);
      e.currentTarget.setAttribute('aria-pressed', String(state.hudHidden));
      e.currentTarget.textContent = state.hudHidden ? 'Tampilkan panel' : 'Fokus peta';
    });

    // Map filters
    document.getElementById('filter-das').addEventListener('change', e => { state.filterDas = e.target.value; renderMainMap(); renderRankList(); });
    document.getElementById('filter-status').addEventListener('change', e => { state.filterStatus = e.target.value; renderMainMap(); renderRankList(); });
    document.getElementById('search-node').addEventListener('input', e => { state.searchNode = e.target.value; renderMainMap(); renderRankList(); });
    document.getElementById('toggle-citizen-pins').addEventListener('change', e => { state.showCitizenPins = e.target.checked; renderMainMap(); });
    document.getElementById('btn-reset-map-filter').addEventListener('click', () => {
      state.filterDas = 'all'; state.filterStatus = 'all'; state.searchNode = '';
      document.getElementById('filter-das').value = 'all';
      document.getElementById('filter-status').value = 'all';
      document.getElementById('search-node').value = '';
      renderMainMap(); renderRankList();
    });

    // Inspector controls
    document.getElementById('slider-water-level').addEventListener('input', e => {
      const node = getNode(state.selectedNodeId);
      const prevRank = evaluateStatus(node).rank;
      const val = parseInt(e.target.value, 10);
      node.waterLevelCm = val;
      node.rateOfRiseCmHr = Math.max(2, Math.round((val - 70) * 0.25));
      node.history[node.history.length - 1].waterLevelCm = val;
      const next = evaluateStatus(node);
      if (next.rank > prevRank && next.rank >= 1) {
        state.lastBroadcast = { nodeId: node.id, time: nowWib() };
        if (state.activeView !== 'mobile') state.unreadMobileAlerts += 1;
        showPhonePush(`${next.shortLabel.toUpperCase()}: ${node.name}`, `Muka air naik ke ${val} cm. ${next.guidance[0]}`);
        pushLog(`Sensor ${node.name} melampaui ambang ${next.label} (${val} cm). AWS SNS mendorong peringatan ke Mobile EWS.`, 'alert');
      }
      renderAll();
    });

    document.getElementById('btn-open-analytics').addEventListener('click', () => { populateAnalyticsSelect(); switchView('analytics'); });
    document.getElementById('btn-goto-tickets').addEventListener('click', () => switchView('tickets'));

    document.getElementById('btn-broadcast-alert').addEventListener('click', () => {
      const node = getNode(state.selectedNodeId);
      const st = evaluateStatus(node);
      state.lastBroadcast = { nodeId: node.id, time: nowWib() };
      state.unreadMobileAlerts += 1;
      showPhonePush(`SIARAN ${st.shortLabel.toUpperCase()}: ${node.name}`, `Muka air ${node.waterLevelCm} cm. ${st.guidance[0]}`);
      pushLog(`Operator BPBD menyiarkan ${st.label} (${node.name}, ${node.waterLevelCm} cm) via AWS SNS ke FCM, WhatsApp, dan SMS.`, 'alert');
      showToast('Siaran AWS SNS terkirim ke Mobile EWS Warga.');
      renderTopMeta();
      renderChannelPreview();
    });

    // Analytics
    document.getElementById('analytics-node-select').addEventListener('change', e => {
      state.selectedNodeId = e.target.value;
      state.cctvManualOverride = false;
      renderAnalyticsView(true);
      renderInspector();
      renderRankList();
      renderMainMap();
    });

    document.querySelectorAll('[data-range]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeRange = btn.dataset.range;
        document.querySelectorAll('[data-range]').forEach(b => b.classList.toggle('is-active', b === btn));
        renderAnalyticsView(true);
      });
    });

    document.getElementById('btn-export-csv').addEventListener('click', () => exportCsvForNode(getNode(state.selectedNodeId)));
    document.getElementById('btn-export-pdf').addEventListener('click', () => window.print());
    document.querySelectorAll('[data-cam-key]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.cctvManualOverride = true;
        setCctvFeed(btn.dataset.camKey, true);
      });
    });

    const cctvVideoEl = document.getElementById('cctv-video');
    const cctvPlayBtn = document.getElementById('btn-cctv-play');
    if (cctvVideoEl && cctvPlayBtn) {
      cctvVideoEl.addEventListener('play', () => { cctvPlayBtn.textContent = 'Jeda video'; });
      cctvVideoEl.addEventListener('pause', () => { cctvPlayBtn.textContent = 'Putar video'; });
    }

    document.getElementById('btn-cctv-play').addEventListener('click', e => {
      const video = document.getElementById('cctv-video');
      if (!video) return;
      if (video.paused) {
        video.play().catch(() => {});
        e.currentTarget.textContent = 'Jeda video';
      } else {
        video.pause();
        e.currentTarget.textContent = 'Putar video';
      }
    });

    document.getElementById('btn-snapshot-cctv').addEventListener('click', () => {
      const node = getNode(state.selectedNodeId);
      const msg = document.getElementById('cctv-snapshot-msg');
      msg.className = 'feedback is-success';
      msg.textContent = `Verifikasi visual ${node.cctvId} (${node.waterLevelCm} cm) dicatat ke log investigasi pada ${nowWib()}.`;
      msg.hidden = false;
      pushLog(`Operator mencatat verifikasi visual CCTV ${node.cctvId} (${node.name}).`, 'info');
    });

    document.getElementById('threshold-form').addEventListener('submit', e => {
      e.preventDefault();
      const node = getNode(state.selectedNodeId);
      const s3 = parseInt(document.getElementById('input-th-s3').value, 10);
      const s2 = parseInt(document.getElementById('input-th-s2').value, 10);
      const s1 = parseInt(document.getElementById('input-th-s1').value, 10);
      const fb = document.getElementById('threshold-feedback');
      if (Number.isNaN(s3) || Number.isNaN(s2) || Number.isNaN(s1)) {
        fb.className = 'feedback is-error';
        fb.textContent = 'Isi seluruh angka ambang batas Siaga 3, Siaga 2, dan Siaga 1 dalam cm.';
        fb.hidden = false;
        return;
      }
      if (!(s3 < s2 && s2 < s1 && s1 <= node.maxDepthCm)) {
        fb.className = 'feedback is-error';
        fb.textContent = `Urutan tidak valid: pastikan Siaga 3 < Siaga 2 < Siaga 1 <= ${node.maxDepthCm} cm.`;
        fb.hidden = false;
        return;
      }
      node.thresholds = { siaga3: s3, siaga2: s2, siaga1: s1 };
      fb.className = 'feedback is-success';
      fb.textContent = `Ambang D2 ${node.name} diperbarui (${s3}/${s2}/${s1} cm) dan dievaluasi ulang.`;
      fb.hidden = false;
      pushLog(`BPBD memperbarui ambang D2 ${node.name}: S3=${s3}, S2=${s2}, S1=${s1} cm.`, 'info');
      renderAll();
    });

    // Tickets & Maintenance
    document.getElementById('filter-ticket-status').addEventListener('change', e => { state.filterTicketStatus = e.target.value; renderTicketsView(); });
    document.getElementById('search-ticket').addEventListener('input', e => { state.searchTicket = e.target.value; renderTicketsView(); });
    document.getElementById('btn-reset-ticket-filter').addEventListener('click', () => {
      state.filterTicketStatus = 'all'; state.searchTicket = '';
      document.getElementById('filter-ticket-status').value = 'all';
      document.getElementById('search-ticket').value = '';
      renderTicketsView();
    });

    const maintForm = document.getElementById('maint-form');
    document.getElementById('btn-toggle-maint-form').addEventListener('click', () => { maintForm.hidden = !maintForm.hidden; });
    document.getElementById('btn-cancel-maint').addEventListener('click', () => {
      maintForm.hidden = true; maintForm.reset(); document.getElementById('maint-form-error').hidden = true;
    });
    maintForm.addEventListener('submit', e => {
      e.preventDefault();
      const asset = document.getElementById('maint-asset').value.trim();
      const das = document.getElementById('maint-das').value;
      const activity = document.getElementById('maint-activity').value.trim();
      const schedule = document.getElementById('maint-schedule').value.trim();
      const err = document.getElementById('maint-form-error');
      if (!asset || !activity || !schedule) {
        err.textContent = 'Lengkapi nama aset, kegiatan, dan jadwal pelaksanaan.';
        err.hidden = false;
        return;
      }
      err.hidden = true;
      const id = `MNT-DPUPKP-${14 + state.maintenance.length}`;
      state.maintenance.unshift({ id, asset, das, activity, unit: 'DPUPKP Bidang Drainase', schedule, status: 'Terjadwal' });
      maintForm.reset();
      maintForm.hidden = true;
      pushLog(`DPUPKP menambahkan jadwal pemeliharaan ${id}: ${asset}.`, 'info');
      showToast(`Jadwal ${id} disimpan.`);
      renderMaintenanceTable();
    });

    // 3D Smartphone Emulator controls
    document.querySelectorAll('[data-device-angle]').forEach(btn => {
      btn.addEventListener('click', () => {
        const angle = btn.dataset.deviceAngle;
        state.deviceAngle = angle;
        document.getElementById('device-stage').dataset.angle = angle;
        document.querySelectorAll('[data-device-angle]').forEach(b => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
      });
    });

    document.getElementById('m-push-close').addEventListener('click', () => {
      document.getElementById('m-push').hidden = true;
    });

    document.querySelectorAll('[data-m-view]').forEach(btn => {
      btn.addEventListener('click', () => switchMobileView(btn.dataset.mView));
    });
    document.getElementById('btn-m-goto-report').addEventListener('click', () => switchMobileView('report'));

    document.getElementById('citizen-location-select').addEventListener('change', e => {
      state.citizenLocId = e.target.value;
      const loc = getCitizenLocation();
      state.reportPin = { lat: loc.lat, lng: loc.lng, address: loc.name, nearestNodeId: loc.nodeId };
      renderMobileHome(); renderMobileReportPreview(); renderChannelPreview();
    });

    document.getElementById('mobile-minimap-canvas').addEventListener('click', e => {
      const c = e.currentTarget;
      const rect = c.getBoundingClientRect();
      const { lat, lng } = unprojectFromCanvas(((e.clientX - rect.left) / rect.width) * c.width, ((e.clientY - rect.top) / rect.height) * c.height, c.width, c.height, 16);
      const nearest = findNearestNode(lat, lng);
      const st = evaluateStatus(nearest);
      showToast(`${nearest.name} (${nearest.das}): ${nearest.waterLevelCm} cm · ${st.label}`);
    });

    document.getElementById('report-pin-canvas').addEventListener('click', e => {
      const c = e.currentTarget;
      const rect = c.getBoundingClientRect();
      const { lat, lng } = unprojectFromCanvas(((e.clientX - rect.left) / rect.width) * c.width, ((e.clientY - rect.top) / rect.height) * c.height, c.width, c.height, 16);
      const nearest = findNearestNode(lat, lng);
      state.reportPin = { lat, lng, address: `Sekitar ${nearest.name}, ${nearest.kemantren}`, nearestNodeId: nearest.id };
      renderMobileReportPreview();
    });

    document.getElementById('btn-reset-gps-pin').addEventListener('click', () => {
      const loc = getCitizenLocation();
      state.reportPin = { lat: loc.lat, lng: loc.lng, address: loc.name, nearestNodeId: loc.nodeId };
      renderMobileReportPreview();
      showToast(`Pin GPS dikunci ke ${loc.name}.`);
    });

    document.getElementById('report-photo-file').addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => { state.uploadedPhotoUrl = String(reader.result); renderMobileReportPreview(); };
      reader.readAsDataURL(file);
    });

    document.getElementById('btn-cycle-sample-photo').addEventListener('click', () => {
      state.uploadedPhotoUrl = null;
      state.samplePhotoIdx = (state.samplePhotoIdx + 1) % SAMPLE_PHOTOS.length;
      renderMobileReportPreview();
    });

    document.getElementById('citizen-report-form').addEventListener('submit', e => {
      e.preventDefault();
      const descEl = document.getElementById('report-desc');
      const errEl = document.getElementById('report-desc-error');
      const submitBtn = document.getElementById('btn-submit-report');
      const desc = descEl.value.trim();

      if (desc.length < 10) {
        errEl.textContent = 'Tuliskan keterangan kondisi minimal 10 karakter.';
        errEl.hidden = false;
        descEl.focus();
        return;
      }
      errEl.hidden = true;

      const category = document.querySelector('input[name="category"]:checked')?.value || 'Genangan Jalan';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Mengirim ke DB D3...';

      setTimeout(() => {
        const nextNum = 205 + state.tickets.length;
        const newTkt = {
          id: `TKT-YOG-${nextNum}`,
          createdAt: `Baru saja (${nowShort()} WIB)`,
          reporterAnon: `Warga Teranonimisasi (#PEL-${nextNum}, UU PDP)`,
          category,
          locationName: state.reportPin.address,
          nearestNodeId: state.reportPin.nearestNodeId,
          lat: state.reportPin.lat,
          lng: state.reportPin.lng,
          description: desc,
          status: 'Menunggu Validasi',
          assignedUnit: 'Belum ditugaskan',
          scheduledDate: '-',
          photoPreset: SAMPLE_PHOTOS[state.samplePhotoIdx],
          photoDataUrl: state.uploadedPhotoUrl,
          notes: 'Laporan diterima DB D3. Menunggu validasi operator BPBD.'
        };
        state.tickets.unshift(newTkt);
        state.selectedTicketId = newTkt.id;
        state.unreadTickets += 1;

        descEl.value = '';
        state.uploadedPhotoUrl = null;
        submitBtn.disabled = false;
        submitBtn.textContent = 'Kirim laporan';

        const ok = document.getElementById('m-report-success');
        ok.textContent = `Laporan ${newTkt.id} terkirim ke Command Center (DB D3).`;
        ok.hidden = false;

        pushLog(`Warga mengirim laporan ${newTkt.id} (${category}, ${newTkt.locationName}). Langsung masuk antrean Command Center.`, 'citizen');
        showToast(`Laporan ${newTkt.id} terkirim ke Command Center.`);
        switchMobileView('track');
        renderAll();
      }, 260);
    });

    document.querySelectorAll('[data-channel]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeChannel = btn.dataset.channel;
        document.querySelectorAll('[data-channel]').forEach(b => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        renderChannelPreview();
      });
    });

    document.querySelectorAll('[data-quick-scenario]').forEach(btn => {
      btn.addEventListener('click', () => applyScenario(btn.dataset.quickScenario));
    });

    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      document.getElementById('toast-region').innerHTML = '';
      document.getElementById('m-push').hidden = true;
      const mf = document.getElementById('maint-form');
      if (mf && !mf.hidden) mf.hidden = true;
    });

    let resizeT = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeT);
      resizeT = setTimeout(() => {
        drawRainTrendMini();
        renderBottomDock();
        if (state.activeView === 'analytics') renderAnalyticsView(false);
      }, 150);
    });
  }

  // ============================================================
  // BOOTSTRAP
  // ============================================================
  function init() {
    document.body.classList.add('is-map-view');
    updateClock();
    setInterval(updateClock, 1000);
    populateAnalyticsSelect();
    populateCitizenLocationSelect();
    initMainMap();
    bindEvents();

    pushLog('Simulasi PoC aktif: 8 node sensor VEGAPULS 21 (DAS Code, Winongo, Gajahwong, Kali Belik) terhubung ke AWS IoT Core.', 'info');
    renderAll();

    // Dukungan query URL untuk demo dan screenshot tiap tampilan
    const params = new URLSearchParams(window.location.search);
    const qScenario = params.get('scenario');
    if (qScenario && DATA.SCENARIOS[qScenario]) applyScenario(qScenario);
    const qView = params.get('view') || params.get('cc');
    const qPov = params.get('pov');
    const qMob = params.get('m');
    if (qMob && ['home', 'report', 'track'].includes(qMob)) switchMobileView(qMob);
    if (qPov === 'mobile' || qView === 'mobile') switchView('mobile');
    else if (qPov === 'hardware' || qView === 'hardware') switchView('hardware');
    else if (qView && ['map', 'analytics', 'tickets'].includes(qView)) switchView(qView);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
