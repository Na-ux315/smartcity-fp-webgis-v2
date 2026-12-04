(() => {
  'use strict';

  const DATA = window.SMART_EWS_DATA;

  // ============================================================
  // SHARED LIVE SIMULATION STATE (4-Layer IoT -> CC <-> Mobile)
  // ============================================================
  const state = {
    activePov: 'cc',            // 'cc' | 'mobile'
    activeCcView: 'map',        // 'map' | 'analytics' | 'tickets'
    activeMobileView: 'home',   // 'home' | 'report' | 'track'
    activeChannel: 'fcm',       // 'fcm' | 'wa' | 'sms'
    activeRange: '6h',          // '1h' | '6h' | '24h' | '7d'
    scenarioId: 'normal',

    nodes: DATA.INITIAL_NODES.map(n => ({
      ...n,
      thresholds: { ...n.thresholds },
      history: n.history.map(p => ({ ...p }))
    })),
    selectedNodeId: 'NODE-CODE-01',

    // Map filters
    filterDas: 'all',
    filterStatus: 'all',
    searchNode: '',
    showCitizenPins: true,

    // DB D3: Citizen reports & tickets
    tickets: DATA.INITIAL_TICKETS.map(t => ({ ...t })),
    selectedTicketId: DATA.INITIAL_TICKETS[0].id,
    filterTicketStatus: 'all',
    searchTicket: '',

    // DPUPKP Maintenance Schedule
    maintenance: DATA.INITIAL_MAINTENANCE.map(m => ({ ...m })),

    // Citizen PoV state
    citizenLocId: DATA.CITIZEN_LOCATIONS[0].id,
    reportPin: {
      lat: DATA.CITIZEN_LOCATIONS[0].lat,
      lng: DATA.CITIZEN_LOCATIONS[0].lng,
      address: DATA.CITIZEN_LOCATIONS[0].name,
      nearestNodeId: DATA.CITIZEN_LOCATIONS[0].nodeId
    },
    samplePhotoIdx: 0,
    uploadedPhotoUrl: null,

    // Cross-PoV unread counters & event log
    unreadCcTickets: 0,
    unreadMobileAlerts: 0,
    syncLogs: [],
    lastBroadcast: null
  };

  const SAMPLE_PHOTOS = ['genangan', 'tersumbat', 'sedimentasi'];

  // Leaflet references
  let leafletMap = null;
  let leafletReady = false;
  let leafletNodeMarkers = new Map();
  let leafletTicketMarkers = [];

  // ============================================================
  // HELPERS
  // ============================================================
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function nowWib() {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss} WIB`;
  }

  function nowShortTime() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatDec(n) {
    return Number(n).toFixed(1).replace('.', ',');
  }

  // Evaluasi ambang batas AWS Lambda Rules Engine (DB D2)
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
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  function badgeClassForStatus(statusKey) {
    return `status-badge badge-${statusKey}`;
  }

  function ticketBadgeClass(status) {
    if (status === 'Menunggu Validasi') return 'status-badge badge-siaga3';
    if (status === 'Tervalidasi') return 'status-badge badge-buffer';
    if (status === 'Ditugaskan DPUPKP') return 'status-badge badge-siaga2';
    return 'status-badge badge-normal';
  }

  function pushLog(message, kind = 'info') {
    state.syncLogs.unshift({
      time: nowWib(),
      message,
      kind
    });
    if (state.syncLogs.length > 20) state.syncLogs.pop();
    renderSyncLogs();
  }

  let toastTimer = null;
  function showToast(msg) {
    const region = document.getElementById('toast-region');
    if (!region) return;
    if (toastTimer) clearTimeout(toastTimer);
    region.innerHTML = `<div class="toast-item"><span>${esc(msg)}</span><button type="button" class="toast-close" aria-label="Tutup notifikasi">&times;</button></div>`;
    region.querySelector('.toast-close')?.addEventListener('click', () => {
      region.innerHTML = '';
    });
    toastTimer = setTimeout(() => {
      region.innerHTML = '';
    }, 2800);
  }

  // ============================================================
  // MAP COORDINATE PROJECTION (FOR FALLBACK MAP & MOBILE MINIMAPS)
  // ============================================================
  const BOUNDS = {
    minLat: -7.837,
    maxLat: -7.768,
    minLng: 110.342,
    maxLng: 110.412
  };

  function projectToCanvas(lat, lng, w, h, pad = 22) {
    const x = pad + ((lng - BOUNDS.minLng) / (BOUNDS.maxLng - BOUNDS.minLng)) * (w - pad * 2);
    const y = pad + ((BOUNDS.maxLat - lat) / (BOUNDS.maxLat - BOUNDS.minLat)) * (h - pad * 2);
    return { x, y };
  }

  function unprojectFromCanvas(x, y, w, h, pad = 22) {
    const lng = BOUNDS.minLng + ((x - pad) / (w - pad * 2)) * (BOUNDS.maxLng - BOUNDS.minLng);
    const lat = BOUNDS.maxLat - ((y - pad) / (h - pad * 2)) * (BOUNDS.maxLat - BOUNDS.minLat);
    return {
      lat: Math.max(BOUNDS.minLat + 0.002, Math.min(BOUNDS.maxLat - 0.002, lat)),
      lng: Math.max(BOUNDS.minLng + 0.002, Math.min(BOUNDS.maxLng - 0.002, lng))
    };
  }

  // ============================================================
  // LEAFLET GIS MAP + AUTOMATIC OFFLINE FALLBACK MAP
  // ============================================================
  function initMainMap() {
    const host = document.getElementById('cc-leaflet-map');
    const fallbackHost = document.getElementById('cc-fallback-map');
    const engineNote = document.getElementById('map-engine-note');

    if (typeof window.L !== 'undefined' && host) {
      try {
        leafletMap = window.L.map(host, {
          center: DATA.YOGYA_CENTER,
          zoom: 13,
          zoomControl: true
        });

        let tileErrorCount = 0;
        const tileLayer = window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19
        });

        tileLayer.on('tileerror', () => {
          tileErrorCount += 1;
          if (tileErrorCount >= 4 && leafletReady) {
            activateFallbackMap('Mode Peta Offline (Vektor Hidrologi Kota Yogyakarta)');
          }
        });

        tileLayer.addTo(leafletMap);

        // Gambar koridor 3 DAS utama Kota Yogyakarta
        DATA.RIVER_CORRIDORS.forEach(river => {
          window.L.polyline(river.coords, {
            color: river.color,
            weight: 4,
            opacity: 0.55,
            dashArray: '6 4'
          })
            .bindTooltip(river.id, { sticky: true })
            .addTo(leafletMap);
        });

        leafletReady = true;
        if (engineNote) {
          engineNote.textContent = 'Peta GIS Leaflet Kota Yogyakarta (DAS Code, Winongo, Gajahwong)';
        }
        return;
      } catch (_err) {
        activateFallbackMap('Peta Vektor Hidrologi Kota Yogyakarta (Mode Offline)');
        return;
      }
    }

    activateFallbackMap('Peta Vektor Hidrologi Kota Yogyakarta (Mode Offline)');
  }

  function activateFallbackMap(label) {
    leafletReady = false;
    const host = document.getElementById('cc-leaflet-map');
    const fallbackHost = document.getElementById('cc-fallback-map');
    const engineNote = document.getElementById('map-engine-note');
    if (host) host.hidden = true;
    if (fallbackHost) fallbackHost.hidden = false;
    if (engineNote && label) engineNote.textContent = label;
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
    const emptyEl = document.getElementById('map-empty-state');
    if (emptyEl) emptyEl.hidden = filtered.length > 0;

    if (leafletReady && leafletMap) {
      // Hapus marker lama
      leafletNodeMarkers.forEach(m => leafletMap.removeLayer(m));
      leafletNodeMarkers.clear();
      leafletTicketMarkers.forEach(m => leafletMap.removeLayer(m));
      leafletTicketMarkers = [];

      filtered.forEach(node => {
        const st = evaluateStatus(node);
        const isSel = node.id === state.selectedNodeId;
        const code = node.buffering
          ? 'BUF'
          : st.key === 'siaga1' ? 'S1'
          : st.key === 'siaga2' ? 'S2'
          : st.key === 'siaga3' ? 'S3' : 'OK';
        const bg = node.buffering ? '#1E3A8A' : st.color;

        const icon = window.L.divIcon({
          className: '',
          html: `<div class="ews-marker-pin ${isSel ? 'is-selected' : ''}" style="background:${bg}">${code}</div>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15]
        });

        const marker = window.L.marker([node.lat, node.lng], { icon, zIndexOffset: 500 })
          .addTo(leafletMap)
          .bindTooltip(
            `<strong>${esc(node.name)}</strong><br>${node.waterLevelCm} cm · ${formatDec(node.rainfallMmHr)} mm/jam (${st.shortLabel})`,
            { direction: 'top', offset: [0, -14] }
          );

        marker.on('click', () => {
          selectNode(node.id, false);
        });

        leafletNodeMarkers.set(node.id, marker);
      });

      if (state.showCitizenPins) {
        state.tickets.forEach(tkt => {
          const icon = window.L.divIcon({
            className: '',
            html: `<div class="ews-ticket-pin" title="${esc(tkt.id)}"></div>`,
            iconSize: [16, 16],
            iconAnchor: [8, 8]
          });
          const m = window.L.marker([tkt.lat, tkt.lng], { icon })
            .addTo(leafletMap)
            .bindTooltip(`<strong>${esc(tkt.id)}</strong>: ${esc(tkt.category)}<br>${esc(tkt.status)}`, { direction: 'top' });
          m.on('click', () => {
            state.selectedTicketId = tkt.id;
            switchCcView('tickets');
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
    const w = 900;
    const h = 600;

    let svg = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" style="background:#EDF3F8;display:block">`;

    // Jaringan jalan utama ilustratif Kota Yogyakarta (Tugu, Malioboro, Ringroad dalam)
    const roads = [
      [[-7.7828, 110.350], [-7.7828, 110.405]],
      [[-7.8012, 110.348], [-7.8012, 110.406]],
      [[-7.8195, 110.352], [-7.8195, 110.405]],
      [[-7.772, 110.367], [-7.832, 110.367]],
      [[-7.772, 110.384], [-7.832, 110.384]]
    ];
    roads.forEach(r => {
      const p1 = projectToCanvas(r[0][0], r[0][1], w, h, 40);
      const p2 = projectToCanvas(r[1][0], r[1][1], w, h, 40);
      svg += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="#D5E0EC" stroke-width="2" />`;
    });

    // Koridor 3 DAS
    DATA.RIVER_CORRIDORS.forEach(river => {
      const pts = river.coords.map(c => {
        const p = projectToCanvas(c[0], c[1], w, h, 40);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      }).join(' ');
      svg += `<polyline points="${pts}" fill="none" stroke="${river.color}" stroke-width="5" stroke-opacity="0.45" stroke-linecap="round" stroke-linejoin="round" />`;
      const top = projectToCanvas(river.coords[0][0], river.coords[0][1], w, h, 40);
      svg += `<text x="${top.x}" y="${top.y - 8}" text-anchor="middle" font-size="12" font-weight="700" fill="#0B2E63">${esc(river.id)}</text>`;
    });

    // Penanda Tugu Yogyakarta (referensi orientasi kota)
    const tugu = projectToCanvas(-7.7829, 110.3670, w, h, 40);
    svg += `<rect x="${tugu.x - 4}" y="${tugu.y - 4}" width="8" height="8" fill="#0B2E63" opacity="0.45" />`;
    svg += `<text x="${tugu.x - 10}" y="${tugu.y + 4}" text-anchor="end" font-size="11" font-weight="600" fill="#43566B">Tugu Yogyakarta</text>`;

    // Laporan warga
    if (state.showCitizenPins) {
      state.tickets.forEach(tkt => {
        const p = projectToCanvas(tkt.lat, tkt.lng, w, h, 40);
        svg += `<g class="svg-ticket-hit" data-ticket-id="${esc(tkt.id)}" style="cursor:pointer">
          <rect x="${p.x - 7}" y="${p.y - 7}" width="14" height="14" rx="3" fill="#0B2E63" stroke="#FFFFFF" stroke-width="2" />
        </g>`;
      });
    }

    // Node Sensor
    filtered.forEach(node => {
      const st = evaluateStatus(node);
      const p = projectToCanvas(node.lat, node.lng, w, h, 40);
      const isSel = node.id === state.selectedNodeId;
      const bg = node.buffering ? '#1E3A8A' : st.color;
      const code = node.buffering ? 'BUF' : st.key === 'normal' ? 'OK' : st.key.replace('siaga', 'S');

      svg += `<g class="svg-node-hit" data-node-id="${esc(node.id)}" style="cursor:pointer">
        ${isSel ? `<circle cx="${p.x}" cy="${p.y}" r="22" fill="none" stroke="#0B2E63" stroke-width="3" />` : ''}
        <circle cx="${p.x}" cy="${p.y}" r="16" fill="${bg}" stroke="#FFFFFF" stroke-width="2.5" />
        <text x="${p.x}" y="${p.y + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#FFFFFF">${code}</text>
        <text x="${p.x}" y="${p.y + 30}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#0F1F33">${esc(node.name)}</text>
      </g>`;
    });

    svg += '</svg>';
    container.innerHTML = svg;

    container.querySelectorAll('.svg-node-hit').forEach(el => {
      el.addEventListener('click', () => selectNode(el.dataset.nodeId, false));
    });
    container.querySelectorAll('.svg-ticket-hit').forEach(el => {
      el.addEventListener('click', () => {
        state.selectedTicketId = el.dataset.ticketId;
        switchCcView('tickets');
      });
    });
  }

  // ============================================================
  // COMMAND CENTER RENDERERS
  // ============================================================
  function renderTopMeta() {
    const clock = document.getElementById('meta-clock');
    if (clock) clock.textContent = `${nowShortTime()} WIB`;
    const mClock = document.getElementById('mobile-status-time');
    if (mClock) mClock.textContent = nowShortTime();

    // Status tertinggi di seluruh 8 node
    let highest = DATA.STATUS_META.normal;
    let onlineCount = 0;
    let latSum = 0;
    let latCnt = 0;
    const bufferedNodes = [];

    state.nodes.forEach(n => {
      const st = evaluateStatus(n);
      if (st.rank > highest.rank) highest = st;
      if (n.buffering) {
        bufferedNodes.push(n);
      } else {
        onlineCount += 1;
        if (typeof n.latencySec === 'number') {
          latSum += n.latencySec;
          latCnt += 1;
        }
      }
    });

    const highestEl = document.getElementById('meta-highest-status');
    if (highestEl) {
      highestEl.textContent = highest.label;
      highestEl.style.color = highest.text;
    }

    const onlineEl = document.getElementById('meta-online-nodes');
    if (onlineEl) onlineEl.textContent = `${onlineCount} / ${state.nodes.length}`;

    const latEl = document.getElementById('meta-latency');
    if (latEl) latEl.textContent = latCnt ? `${formatDec(latSum / latCnt)} dtk` : 'Buffering';

    // Banner Local Buffering (Risk #1)
    const bufBanner = document.getElementById('buffering-banner');
    const bufText = document.getElementById('buffering-banner-text');
    if (bufBanner && bufText) {
      if (bufferedNodes.length > 0) {
        const totalPkts = bufferedNodes.reduce((s, n) => s + n.bufferedPackets, 0);
        const names = bufferedNodes.map(n => n.name).join(', ');
        bufText.textContent = `Gangguan sinyal NB-IoT pada ${bufferedNodes.length} node (${names}). ${totalPkts} paket telemetri tersimpan aman pada local buffer Quectel BG95.`;
        bufBanner.hidden = false;
      } else {
        bufBanner.hidden = true;
      }
    }

    // Pending ticket counter
    const pendingCount = state.tickets.filter(t => t.status === 'Menunggu Validasi').length;
    const inlinePending = document.getElementById('cc-pending-ticket-count');
    if (inlinePending) inlinePending.textContent = String(pendingCount);

    // Cross-PoV badges
    const ccBadge = document.getElementById('badge-cc-tickets');
    if (ccBadge) {
      ccBadge.hidden = state.unreadCcTickets <= 0;
      ccBadge.textContent = String(state.unreadCcTickets);
    }

    const mBadge = document.getElementById('badge-mobile-alerts');
    if (mBadge) {
      mBadge.hidden = state.unreadMobileAlerts <= 0;
      mBadge.textContent = String(state.unreadMobileAlerts);
    }
  }

  function renderInspector() {
    const node = getNode(state.selectedNodeId);
    const st = evaluateStatus(node);

    document.getElementById('insp-node-id').textContent = `${node.id} · ${node.das}`;
    document.getElementById('insp-node-name').textContent = node.name;
    document.getElementById('insp-node-loc').textContent = `Kemantren ${node.kemantren} · ${node.lat.toFixed(4)}, ${node.lng.toFixed(4)}`;

    const badge = document.getElementById('insp-status-badge');
    badge.className = node.buffering ? 'status-badge badge-buffer' : badgeClassForStatus(st.key);
    badge.textContent = node.buffering ? `Local Buffer (${node.bufferedPackets} pkt)` : st.label;

    document.getElementById('insp-water-cm').textContent = String(node.waterLevelCm);
    document.getElementById('insp-rate-rise').textContent = `+${node.rateOfRiseCmHr} cm/jam`;
    document.getElementById('insp-rain-mm').textContent = formatDec(node.rainfallMmHr);

    const pct = Math.min(100, Math.round((node.waterLevelCm / node.maxDepthCm) * 100));
    const fill = document.getElementById('insp-level-fill');
    fill.style.width = `${pct}%`;
    fill.style.background = st.color;

    document.getElementById('tick-s3').style.left = `${(node.thresholds.siaga3 / node.maxDepthCm) * 100}%`;
    document.getElementById('tick-s2').style.left = `${(node.thresholds.siaga2 / node.maxDepthCm) * 100}%`;
    document.getElementById('tick-s1').style.left = `${(node.thresholds.siaga1 / node.maxDepthCm) * 100}%`;

    document.getElementById('insp-threshold-legend').innerHTML =
      `<span>0 cm</span><span>S3: ${node.thresholds.siaga3}</span><span>S2: ${node.thresholds.siaga2}</span><span>S1: ${node.thresholds.siaga1}</span><span>${node.maxDepthCm} cm</span>`;

    document.getElementById('insp-power').textContent = `${node.batteryPct}% · ${formatDec(node.solarWatt)} W`;
    document.getElementById('insp-signal').textContent = node.buffering
      ? `Blank Spot · Buffer ${node.bufferedPackets} pkt`
      : `${node.signalDbm} dBm · ${formatDec(node.latencySec)} dtk`;
    document.getElementById('insp-hardware').textContent = node.sensorModel;
    document.getElementById('insp-cctv-id').textContent = node.cctvId;

    const slider = document.getElementById('slider-water-level');
    slider.max = String(node.maxDepthCm - 10);
    slider.value = String(node.waterLevelCm);
    document.getElementById('slider-water-val').textContent = `${node.waterLevelCm} cm`;
  }

  function renderNodeQueue() {
    const list = document.getElementById('cc-node-list');
    const filtered = getFilteredNodes().slice().sort((a, b) => {
      const ra = evaluateStatus(a).rank;
      const rb = evaluateStatus(b).rank;
      if (rb !== ra) return rb - ra;
      return b.waterLevelCm - a.waterLevelCm;
    });

    document.getElementById('node-list-count').textContent = `${filtered.length} titik`;

    if (filtered.length === 0) {
      list.innerHTML = `<p class="panel-caption" style="padding:8px 2px;">Tidak ada titik yang cocok dengan filter saat ini.</p>`;
      return;
    }

    list.innerHTML = filtered.map(node => {
      const st = evaluateStatus(node);
      const isSel = node.id === state.selectedNodeId;
      const badgeCls = node.buffering ? 'status-badge badge-buffer' : badgeClassForStatus(st.key);
      const badgeTxt = node.buffering ? 'Buffering' : st.shortLabel;
      return `
        <button type="button" class="node-row-btn ${isSel ? 'is-selected' : ''}" data-select-node="${esc(node.id)}" role="listitem">
          <span class="node-row-main">
            <span class="node-row-name">${esc(node.name)}</span>
            <span class="node-row-meta">${esc(node.das)} · ${esc(node.kemantren)}</span>
          </span>
          <span class="node-row-right">
            <span class="node-row-cm tabular">${node.waterLevelCm} cm</span>
            <span class="${badgeCls}">${badgeTxt}</span>
          </span>
        </button>
      `;
    }).join('');

    list.querySelectorAll('[data-select-node]').forEach(btn => {
      btn.addEventListener('click', () => selectNode(btn.dataset.selectNode, true));
    });
  }

  function selectNode(nodeId, panMap = true) {
    state.selectedNodeId = nodeId;
    const node = getNode(nodeId);
    renderInspector();
    renderNodeQueue();
    renderMainMap();

    const analyticsSel = document.getElementById('analytics-node-select');
    if (analyticsSel) analyticsSel.value = nodeId;

    if (state.activeCcView === 'analytics') {
      renderAnalyticsView();
    }

    if (panMap && leafletReady && leafletMap) {
      leafletMap.panTo([node.lat, node.lng], { animate: true, duration: 0.35 });
    }
  }

  // ============================================================
  // SUB-VIEW 1B: TIMESCALEDB ANALYTICS & LIVE CCTV RENDERING
  // ============================================================
  function populateAnalyticsSelect() {
    const sel = document.getElementById('analytics-node-select');
    if (!sel) return;
    sel.innerHTML = state.nodes.map(n =>
      `<option value="${esc(n.id)}">${esc(n.name)} (${esc(n.das)})</option>`
    ).join('');
    sel.value = state.selectedNodeId;
  }

  function getSeriesForRange(node, range) {
    // Bangun seri waktu deterministik sesuai rentang filter (1h, 6h, 24h, 7d)
    const count = range === '1h' ? 12 : range === '6h' ? 24 : range === '24h' ? 24 : 14;
    const stepLabel = (idx) => {
      if (range === '1h') return `-${(count - 1 - idx) * 5}m`;
      if (range === '6h') return `-${((count - 1 - idx) * 0.25).toFixed(1).replace('.0', '')}j`;
      if (range === '24h') return `-${count - 1 - idx}j`;
      return `H-${count - 1 - idx}`;
    };

    const pts = [];
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const baseHist = node.history[Math.min(node.history.length - 1, Math.floor(t * (node.history.length - 1)))];
      const mod = range === '7d' ? Math.sin(i * 1.1) * 18 : range === '24h' ? Math.sin(i * 0.7) * 12 : 0;
      const lvl = i === count - 1
        ? node.waterLevelCm
        : Math.max(25, Math.min(node.maxDepthCm - 5, Math.round(baseHist.waterLevelCm + mod * (1 - t))));
      const rain = i === count - 1
        ? node.rainfallMmHr
        : Math.max(0, Math.round((baseHist.rainfallMm + Math.abs(mod) * 0.35) * 10) / 10);
      pts.push({ label: i === count - 1 ? 'Kini' : stepLabel(i), waterLevelCm: lvl, rainfallMm: rain });
    }
    return pts;
  }

  function renderAnalyticsView(withLoading = false) {
    const node = getNode(state.selectedNodeId);
    const st = evaluateStatus(node);
    const rangeName = state.activeRange === '1h' ? '1 jam terakhir'
      : state.activeRange === '6h' ? '6 jam terakhir'
      : state.activeRange === '24h' ? '24 jam terakhir' : '7 hari terakhir';

    document.getElementById('chart-title').textContent =
      `Tren tinggi muka air (cm) dan curah hujan (mm/jam) pada ${node.name}, ${rangeName}`;

    const badge = document.getElementById('analytics-status-badge');
    badge.className = badgeClassForStatus(st.key);
    badge.textContent = st.label;

    document.getElementById('cctv-panel-title').textContent = node.cctvName;
    document.getElementById('cctv-cam-id').textContent = node.cctvId;
    document.getElementById('cctv-meta-reading').textContent =
      `Level Radar: ${node.waterLevelCm} cm · Hujan: ${formatDec(node.rainfallMmHr)} mm/jam`;

    // Sync form ambang batas D2
    document.getElementById('input-th-s3').value = String(node.thresholds.siaga3);
    document.getElementById('input-th-s2').value = String(node.thresholds.siaga2);
    document.getElementById('input-th-s1').value = String(node.thresholds.siaga1);

    const loadingEl = document.getElementById('chart-loading');
    if (withLoading && loadingEl) {
      loadingEl.hidden = false;
      setTimeout(() => {
        loadingEl.hidden = true;
        drawTimeseriesChart(node);
      }, 240);
    } else {
      if (loadingEl) loadingEl.hidden = true;
      drawTimeseriesChart(node);
    }

    drawCctvFeed(node);
  }

  function drawTimeseriesChart(node) {
    const canvas = document.getElementById('timeseries-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const pad = { top: 24, right: 54, bottom: 36, left: 52 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;

    const series = getSeriesForRange(node, state.activeRange);
    const maxY = node.maxDepthCm;
    const maxRain = Math.max(60, Math.ceil(Math.max(...series.map(p => p.rainfallMm)) / 20) * 20);

    // Latar putih bersih & garis grid horizontal
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.font = '11px "Plus Jakarta Sans", "Segoe UI", sans-serif';
    ctx.fillStyle = '#526478';

    for (let i = 0; i <= 5; i++) {
      const y = pad.top + (ch * i) / 5;
      const valCm = Math.round(maxY - (maxY * i) / 5);
      const valRain = Math.round(maxRain - (maxRain * i) / 5);

      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();

      ctx.textAlign = 'right';
      ctx.fillText(`${valCm} cm`, pad.left - 8, y + 4);
      ctx.textAlign = 'left';
      ctx.fillText(`${valRain} mm`, w - pad.right + 8, y + 4);
    }

    // Batang curah hujan (sumbu kanan)
    const barW = Math.max(8, (cw / series.length) * 0.45);
    series.forEach((pt, idx) => {
      const x = pad.left + (cw * idx) / (series.length - 1);
      const bh = (pt.rainfallMm / maxRain) * ch;
      ctx.fillStyle = 'rgba(20, 95, 160, 0.24)';
      ctx.fillRect(x - barW / 2, pad.top + ch - bh, barW, bh);
    });

    // Garis ambang batas Siaga 3, Siaga 2, Siaga 1
    const drawThreshold = (cm, color, lbl) => {
      const y = pad.top + ch - (cm / maxY) * ch;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.font = '600 10.5px "Plus Jakarta Sans", "Segoe UI", sans-serif';
      ctx.fillText(`${lbl} (${cm} cm)`, pad.left + 6, y - 4);
    };

    drawThreshold(node.thresholds.siaga3, '#B45309', 'Siaga 3');
    drawThreshold(node.thresholds.siaga2, '#C2410C', 'Siaga 2');
    drawThreshold(node.thresholds.siaga1, '#B91C1C', 'Siaga 1');

    // Kurva tinggi muka air (sumbu kiri)
    ctx.strokeStyle = '#0B2E63';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    series.forEach((pt, idx) => {
      const x = pad.left + (cw * idx) / (series.length - 1);
      const y = pad.top + ch - (pt.waterLevelCm / maxY) * ch;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Titik pembacaan terkini & label sumbu X
    ctx.font = '11px "Plus Jakarta Sans", "Segoe UI", sans-serif';
    const step = Math.max(1, Math.floor(series.length / 6));
    series.forEach((pt, idx) => {
      const x = pad.left + (cw * idx) / (series.length - 1);
      const y = pad.top + ch - (pt.waterLevelCm / maxY) * ch;
      if (idx % step === 0 || idx === series.length - 1) {
        ctx.fillStyle = '#526478';
        ctx.textAlign = 'center';
        ctx.fillText(pt.label, x, h - 12);
      }
      if (idx === series.length - 1) {
        const st = evaluateStatus(node);
        ctx.fillStyle = st.color;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    });
  }

  function drawCctvFeed(node) {
    const canvas = document.getElementById('cctv-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const st = evaluateStatus(node);

    // Langit mendung / hujan sesuai intensitas curah hujan
    const skyDark = node.rainfallMmHr > 50 ? '#334155' : node.rainfallMmHr > 20 ? '#475569' : '#64748B';
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.48);
    skyGrad.addColorStop(0, '#1E293B');
    skyGrad.addColorStop(1, skyDark);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // Dinding talud beton kanan & kiri perspektif saluran sungai Yogyakarta
    ctx.fillStyle = '#6B7280';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.34);
    ctx.lineTo(w * 0.36, h * 0.44);
    ctx.lineTo(w * 0.24, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#525B69';
    ctx.beginPath();
    ctx.moveTo(w, h * 0.34);
    ctx.lineTo(w * 0.64, h * 0.44);
    ctx.lineTo(w * 0.76, h);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Gelagar jembatan & mounting pole sensor radar VEGAPULS 21 di bagian atas
    ctx.fillStyle = '#374151';
    ctx.fillRect(0, h * 0.25, w, 24);
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(w * 0.485, h * 0.25, 14, 30);
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(w * 0.475, h * 0.35, 24, 10);

    // Permukaan air dinamis berdasarkan node.waterLevelCm
    const levelRatio = Math.min(0.95, Math.max(0.12, node.waterLevelCm / node.maxDepthCm));
    const waterTopY = h - (h * 0.56 * levelRatio) - 10;

    const waterGrad = ctx.createLinearGradient(0, waterTopY, 0, h);
    waterGrad.addColorStop(0, st.rank >= 2 ? '#5C4B3B' : '#3B5870');
    waterGrad.addColorStop(1, st.rank >= 2 ? '#3A2E23' : '#1E3A52');
    ctx.fillStyle = waterGrad;
    ctx.fillRect(w * 0.22, waterTopY, w * 0.56, h - waterTopY);

    // Riak permukaan air
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.2;
    for (let y = waterTopY + 10; y < h - 8; y += 16) {
      ctx.beginPath();
      ctx.moveTo(w * 0.27, y);
      ctx.lineTo(w * 0.73, y);
      ctx.stroke();
    }

    // Mistar ukur ketinggian air (peilschaal) di dinding beton kiri
    const gaugeX = w * 0.26;
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(gaugeX, h * 0.38, 18, h * 0.54);
    ctx.fillStyle = '#B91C1C';
    ctx.fillRect(gaugeX, h * 0.38, 18, h * 0.14);
    ctx.fillStyle = '#C2410C';
    ctx.fillRect(gaugeX, h * 0.52, 18, h * 0.12);
    ctx.fillStyle = '#B45309';
    ctx.fillRect(gaugeX, h * 0.64, 18, h * 0.12);
    ctx.fillStyle = '#15803D';
    ctx.fillRect(gaugeX, h * 0.76, 18, h * 0.16);

    // Garis indikator tinggi muka air radar aktif
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(gaugeX - 4, waterTopY);
    ctx.lineTo(w * 0.74, waterTopY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Garis hujan proporsional terhadap curah hujan
    const drops = Math.min(90, Math.round(node.rainfallMmHr * 1.1));
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 1;
    for (let i = 0; i < drops; i++) {
      const rx = ((i * 53) % w);
      const ry = ((i * 37) % h);
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 4, ry + 11);
      ctx.stroke();
    }

    // HUD CCTV Diskominfo Kota Yogyakarta (label jujur Visualisasi Simulasi PoC)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fillRect(0, 0, w, 28);
    ctx.fillRect(0, h - 26, w, 26);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 11px "Plus Jakarta Sans", "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${node.cctvId} · ${node.name}`, 10, 18);

    ctx.textAlign = 'right';
    ctx.fillText(nowWib(), w - 10, 18);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#E2E8F0';
    ctx.fillText(`Visualisasi Simulasi CCTV PoC · Radar: ${node.waterLevelCm} cm (${st.shortLabel})`, 10, h - 9);
  }

  // ============================================================
  // SUB-VIEW 1C: TIKET WARGA (D3) & PEMELIHARAAN DPUPKP
  // ============================================================
  function drawDrainagePhoto(canvas, preset) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Latar jalan aspal & saluran drainase tepi jalan
    ctx.fillStyle = '#64748B';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, h * 0.42, w, h * 0.58);

    // Trotoar & grill inlet drainase
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(0, 0, w, h * 0.32);
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(w * 0.25, h * 0.34, w * 0.5, h * 0.26);

    for (let x = w * 0.28; x < w * 0.74; x += 14) {
      ctx.fillStyle = '#64748B';
      ctx.fillRect(x, h * 0.34, 4, h * 0.26);
    }

    if (preset === 'genangan') {
      ctx.fillStyle = 'rgba(56, 130, 184, 0.58)';
      ctx.fillRect(0, h * 0.44, w, h * 0.56);
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.72, 85, 16, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (preset === 'tersumbat') {
      ctx.fillStyle = '#78350F';
      ctx.beginPath();
      ctx.ellipse(w * 0.48, h * 0.47, 58, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#15803D';
      ctx.fillRect(w * 0.35, h * 0.41, 22, 10);
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(w * 0.52, h * 0.42, 18, 12);
    } else {
      // sedimentasi
      ctx.fillStyle = '#7C5A3C';
      ctx.fillRect(w * 0.25, h * 0.45, w * 0.5, h * 0.16);
      ctx.fillStyle = '#927052';
      ctx.beginPath();
      ctx.arc(w * 0.42, h * 0.55, 18, 0, Math.PI, true);
      ctx.arc(w * 0.60, h * 0.55, 22, 0, Math.PI, true);
      ctx.fill();
    }

    // Label konteks jujur
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(0, h - 22, w, 22);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 10.5px "Plus Jakarta Sans", "Segoe UI", sans-serif';
    const labelMap = {
      genangan: 'Contoh Kondisi PoC: Genangan Jalan Perkotaan',
      tersumbat: 'Contoh Kondisi PoC: Grill Inlet Tersumbat Sampah',
      sedimentasi: 'Contoh Kondisi PoC: Sedimentasi Bak Kontrol Drainase'
    };
    ctx.fillText(labelMap[preset] || 'Dokumentasi Lapangan PoC', 8, h - 7);
  }

  function renderTicketsView() {
    const tbody = document.getElementById('cc-tickets-tbody');
    const emptyEl = document.getElementById('tickets-empty-state');
    const q = state.searchTicket.trim().toLowerCase();

    const filtered = state.tickets.filter(t => {
      if (state.filterTicketStatus !== 'all' && t.status !== state.filterTicketStatus) return false;
      if (q) {
        const hay = `${t.id} ${t.locationName} ${t.category} ${t.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (emptyEl) emptyEl.hidden = filtered.length > 0;

    tbody.innerHTML = filtered.map(t => {
      const isSel = t.id === state.selectedTicketId;
      return `
        <tr class="${isSel ? 'is-selected' : ''}">
          <td>
            <span class="cell-strong tabular">${esc(t.id)}</span>
            <span class="cell-sub">${esc(t.createdAt)}</span>
          </td>
          <td>
            <span class="cell-strong">${esc(t.locationName)}</span>
            <span class="cell-sub">${esc(t.category)} · ${t.lat.toFixed(4)}, ${t.lng.toFixed(4)}</span>
          </td>
          <td><span class="${ticketBadgeClass(t.status)}">${esc(t.status)}</span></td>
          <td>
            <button type="button" class="btn btn-secondary btn-sm" data-open-ticket="${esc(t.id)}">
              Tinjau
            </button>
          </td>
        </tr>
      `;
    }).join('');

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
      box.innerHTML = `<p class="panel-caption">Belum ada tiket laporan warga untuk ditinjau.</p>`;
      return;
    }

    const node = getNode(t.nearestNodeId);
    const photoHtml = t.photoDataUrl
      ? `<img src="${esc(t.photoDataUrl)}" alt="Foto laporan warga ${esc(t.id)}" />`
      : `<canvas id="detail-ticket-photo-canvas" width="380" height="150"></canvas>`;

    box.innerHTML = `
      <div class="panel-head-inline" style="margin-top:10px;">
        <div>
          <p class="node-eyebrow tabular">${esc(t.id)} · ${esc(t.createdAt)}</p>
          <h3 class="node-title" style="font-size:1rem;">${esc(t.category)}</h3>
        </div>
        <span class="${ticketBadgeClass(t.status)}">${esc(t.status)}</span>
      </div>

      <div class="ticket-detail-photo">${photoHtml}</div>

      <dl class="ticket-meta-list">
        <div>
          <dt>Lokasi Laporan</dt>
          <dd>${esc(t.locationName)}</dd>
        </div>
        <div>
          <dt>Koordinat GPS</dt>
          <dd class="tabular">${t.lat.toFixed(4)}, ${t.lng.toFixed(4)}</dd>
        </div>
        <div>
          <dt>Pelapor (UU PDP)</dt>
          <dd>${esc(t.reporterAnon)}</dd>
        </div>
        <div>
          <dt>Node &amp; CCTV Terdekat</dt>
          <dd>${esc(node.name)} (${esc(node.cctvId)})</dd>
        </div>
        <div>
          <dt>Unit Penanganan</dt>
          <dd>${esc(t.assignedUnit)}</dd>
        </div>
        <div>
          <dt>Jadwal Tindak Lanjut</dt>
          <dd>${esc(t.scheduledDate)}</dd>
        </div>
      </dl>

      <div class="ticket-desc-box">
        <strong>Laporan Warga:</strong> ${esc(t.description)}
        <div class="cell-sub" style="margin-top:6px;">Catatan Operasional: ${esc(t.notes)}</div>
      </div>

      <div class="ticket-action-stack">
        <div class="ticket-action-row">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-tkt-goto-cctv">
            Verifikasi via CCTV Terdekat
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-tkt-goto-map">
            Lihat di Peta GIS
          </button>
        </div>

        <div class="ticket-action-row">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-tkt-validate" ${t.status !== 'Menunggu Validasi' ? 'disabled' : ''}>
            1. Validasi Laporan (BPBD)
          </button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-tkt-dispatch" ${t.status === 'Ditugaskan DPUPKP' || t.status === 'Selesai' ? 'disabled' : ''}>
            2. Tugaskan Tim DPUPKP
          </button>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-tkt-resolve" ${t.status === 'Selesai' ? 'disabled' : ''}>
            3. Tandai Selesai
          </button>
        </div>
      </div>
    `;

    if (!t.photoDataUrl) {
      drawDrainagePhoto(document.getElementById('detail-ticket-photo-canvas'), t.photoPreset);
    }

    document.getElementById('btn-tkt-goto-cctv')?.addEventListener('click', () => {
      state.selectedNodeId = t.nearestNodeId;
      populateAnalyticsSelect();
      switchCcView('analytics');
    });

    document.getElementById('btn-tkt-goto-map')?.addEventListener('click', () => {
      state.selectedNodeId = t.nearestNodeId;
      switchCcView('map');
    });

    document.getElementById('btn-tkt-validate')?.addEventListener('click', () => {
      t.status = 'Tervalidasi';
      t.notes = `Tervalidasi oleh operator BPBD via peta GIS dan CCTV ${node.cctvId} pada ${nowWib()}.`;
      pushLog(`BPBD memvalidasi tiket ${t.id} (${t.locationName}). Status tersinkron ke aplikasi warga.`, 'info');
      showToast(`Tiket ${t.id} divalidasi BPBD.`);
      renderAll();
    });

    document.getElementById('btn-tkt-dispatch')?.addEventListener('click', () => {
      t.status = 'Ditugaskan DPUPKP';
      t.assignedUnit = 'Tim Pemeliharaan Drainase DPUPKP Kota Yogyakarta';
      t.scheduledDate = 'Hari ini, +45 menit (Prioritas)';
      t.notes = `Tim DPUPKP ditugaskan menuju lokasi untuk penanganan ${t.category.toLowerCase()}.`;

      const maintId = `MNT-DPUPKP-${14 + state.maintenance.length}`;
      state.maintenance.unshift({
        id: maintId,
        asset: `${t.locationName} (Terkait ${t.id})`,
        das: node.das,
        activity: `Tindak lanjut tiket warga: ${t.category}`,
        unit: 'DPUPKP Bidang Drainase',
        schedule: 'Hari ini (Prioritas)',
        status: 'Terjadwal'
      });

      pushLog(`DPUPKP menugaskan tim lapangan untuk ${t.id} dan menambahkan jadwal ${maintId}.`, 'info');
      showToast(`Tim DPUPKP ditugaskan untuk ${t.id}. Status pelacakan warga diperbarui.`);
      renderAll();
    });

    document.getElementById('btn-tkt-resolve')?.addEventListener('click', () => {
      t.status = 'Selesai';
      if (t.assignedUnit === 'Belum ditugaskan') {
        t.assignedUnit = 'Tim Reaksi Cepat BPBD & DPUPKP';
      }
      t.scheduledDate = `Selesai ${nowShortTime()} WIB`;
      t.notes = 'Kendala drainase telah dibersihkan dan verifikasi aliran kembali lancar.';
      pushLog(`Tiket ${t.id} selesai ditangani. Notifikasi penyelesaian dikirim ke Mobile EWS.`, 'citizen');
      showToast(`Tiket ${t.id} ditandai Selesai.`);
      renderAll();
    });
  }

  function renderMaintenanceTable() {
    const tbody = document.getElementById('cc-maint-tbody');
    if (!tbody) return;

    tbody.innerHTML = state.maintenance.map(m => {
      const badgeCls = m.status === 'Selesai'
        ? 'status-badge badge-normal'
        : m.status === 'Terjadwal' ? 'status-badge badge-buffer' : 'status-badge badge-siaga3';
      return `
        <tr>
          <td class="tabular"><strong>${esc(m.id)}</strong></td>
          <td>
            <span class="cell-strong">${esc(m.asset)}</span>
            <span class="cell-sub">${esc(m.das)}</span>
          </td>
          <td>${esc(m.activity)}</td>
          <td>${esc(m.unit)}</td>
          <td>${esc(m.schedule)}</td>
          <td>
            <button type="button" class="${badgeCls}" style="cursor:pointer;" data-cycle-maint="${esc(m.id)}" title="Klik untuk ubah status jadwal">
              ${esc(m.status)}
            </button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-cycle-maint]').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = state.maintenance.find(x => x.id === btn.dataset.cycleMaint);
        if (!item) return;
        const order = ['Dalam Antrean', 'Terjadwal', 'Selesai'];
        item.status = order[(order.indexOf(item.status) + 1) % order.length];
        showToast(`Status pemeliharaan ${item.id} diubah menjadi ${item.status}.`);
        renderMaintenanceTable();
      });
    });
  }

  // ============================================================
  // MOBILE EWS APP (PoV MASYARAKAT & RELAWAN)
  // ============================================================
  function populateCitizenLocationSelect() {
    const sel = document.getElementById('citizen-location-select');
    if (!sel) return;
    sel.innerHTML = DATA.CITIZEN_LOCATIONS.map(l =>
      `<option value="${esc(l.id)}">Lokasi Anda: ${esc(l.name)}</option>`
    ).join('');
    sel.value = state.citizenLocId;
  }

  function renderMobileHome() {
    const loc = getCitizenLocation();
    const node = getNode(loc.nodeId);
    const st = evaluateStatus(node);

    const card = document.getElementById('m-hero-alert');
    card.className = `m-alert-card tone-${st.key}`;

    const badge = document.getElementById('m-status-badge');
    badge.className = badgeClassForStatus(st.key);
    badge.textContent = st.label;

    document.getElementById('m-node-distance').textContent = `${loc.distMeter} m dari lokasi Anda`;

    const headlines = {
      normal: `Kondisi Drainase ${node.name} Aman`,
      siaga3: `Waspada Kenaikan Air di ${node.name}`,
      siaga2: `Siaga Potensi Genangan di ${node.kemantren}`,
      siaga1: `Peringatan Darurat Banjir: ${node.name}`
    };

    document.getElementById('m-alert-headline').textContent = headlines[st.key];
    document.getElementById('m-alert-summary').textContent =
      `Sensor radar VEGAPULS 21 (${node.das}) membaca tinggi muka air ${node.waterLevelCm} cm dengan intensitas hujan lokal ${formatDec(node.rainfallMmHr)} mm/jam.`;

    document.getElementById('m-metric-level').textContent = `${node.waterLevelCm} cm`;
    document.getElementById('m-metric-rain').textContent = `${formatDec(node.rainfallMmHr)} mm/jam`;
    document.getElementById('m-metric-rise').textContent = `+${node.rateOfRiseCmHr} cm/jam`;

    const list = document.getElementById('m-guidance-list');
    list.innerHTML = st.guidance.map(step => `<li>${esc(step)}</li>`).join('');

    drawMobileMiniMap('mobile-minimap-canvas', loc.lat, loc.lng, false);
  }

  function drawMobileMiniMap(canvasId, pinLat, pinLng, isPinPicker) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#EEF4F9';
    ctx.fillRect(0, 0, w, h);

    // Jalan grid ringan
    ctx.strokeStyle = '#DCE6F0';
    ctx.lineWidth = 1;
    for (let x = 35; x < w; x += 55) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 30; y < h; y += 40) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    // 3 Koridor DAS
    DATA.RIVER_CORRIDORS.forEach(river => {
      ctx.strokeStyle = river.color;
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

    // Titik sensor di sekitar Yogyakarta
    state.nodes.forEach(node => {
      const st = evaluateStatus(node);
      const p = projectToCanvas(node.lat, node.lng, w, h, 16);
      ctx.fillStyle = st.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });

    // Pin lokasi warga / pin laporan GPS
    const pin = projectToCanvas(pinLat, pinLng, w, h, 16);
    ctx.fillStyle = '#0B2E63';
    ctx.beginPath();
    ctx.arc(pin.x, pin.y, isPinPicker ? 8 : 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#0B2E63';
    ctx.font = '700 10px "Plus Jakarta Sans", "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(isPinPicker ? 'Pin Lokasi Laporan' : 'Posisi Anda', Math.min(w - 92, pin.x + 10), Math.max(14, pin.y + 4));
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

    const steps = ['Terkirim', 'Validasi BPBD', 'Tim DPUPKP', 'Selesai'];
    const stepRank = {
      'Menunggu Validasi': 1,
      'Tervalidasi': 2,
      'Ditugaskan DPUPKP': 3,
      'Selesai': 4
    };

    list.innerHTML = state.tickets.map(t => {
      const done = stepRank[t.status] || 1;
      return `
        <article class="m-track-card">
          <div class="m-track-top">
            <span class="m-track-id tabular">${esc(t.id)} · ${esc(t.createdAt)}</span>
            <span class="${ticketBadgeClass(t.status)}">${esc(t.status)}</span>
          </div>
          <h4 class="m-track-title">${esc(t.category)}</h4>
          <p class="m-track-loc">${esc(t.locationName)} (${t.lat.toFixed(4)}, ${t.lng.toFixed(4)})</p>
          <p class="m-helper-text">${esc(t.notes)}</p>
          <div class="stepper-row" aria-label="Progres penanganan tiket ${esc(t.id)}">
            ${steps.map((s, idx) => `<span class="step-seg ${idx < done ? 'is-done' : ''}">${s}</span>`).join('')}
          </div>
        </article>
      `;
    }).join('');
  }

  function renderChannelPreview() {
    const stage = document.getElementById('channel-preview-stage');
    if (!stage) return;

    const loc = getCitizenLocation();
    const targetNode = state.lastBroadcast
      ? getNode(state.lastBroadcast.nodeId)
      : getNode(loc.nodeId);
    const st = evaluateStatus(targetNode);
    const timeStr = state.lastBroadcast ? state.lastBroadcast.time : nowWib();

    const alertHeadline = st.rank === 0
      ? `Pembaruan Normal: ${targetNode.name}`
      : `PERINGATAN ${st.shortLabel.toUpperCase()}: ${targetNode.name} (${targetNode.das})`;

    const actionLine = st.guidance[0];

    if (state.activeChannel === 'fcm') {
      stage.innerHTML = `
        <div class="notif-card-fcm">
          <div class="notif-card-head">
            <span><strong>Smart EWS Yogyakarta</strong> · Firebase Cloud Messaging (FCM)</span>
            <span class="tabular">${esc(timeStr)}</span>
          </div>
          <h3 class="notif-card-title">${esc(alertHeadline)}</h3>
          <p class="notif-card-body">
            Tinggi muka air ${targetNode.waterLevelCm} cm (+${targetNode.rateOfRiseCmHr} cm/jam), hujan lokal ${formatDec(targetNode.rainfallMmHr)} mm/jam. ${esc(actionLine)}
          </p>
        </div>
      `;
    } else if (state.activeChannel === 'wa') {
      const waBody = [
        `[${st.label.toUpperCase()} - SMART EWS KOTA YOGYAKARTA]`,
        `Lokasi Sensor: ${targetNode.name} (${targetNode.das}, Kemantren ${targetNode.kemantren})`,
        `Tinggi Muka Air: ${targetNode.waterLevelCm} cm (Ambang S3: ${targetNode.thresholds.siaga3} cm | S2: ${targetNode.thresholds.siaga2} cm | S1: ${targetNode.thresholds.siaga1} cm)`,
        `Curah Hujan Lokal: ${formatDec(targetNode.rainfallMmHr)} mm/jam`,
        `Arahan BPBD: ${actionLine}`,
        `Buka aplikasi Mobile EWS atau Jogja Smart Service untuk peta evakuasi dan pelaporan lapangan.`
      ].join('\n');

      stage.innerHTML = `
        <div class="wa-preview">
          <div class="wa-sender">BPBD Kota Yogyakarta (Siaran Resmi AWS SNS -> WhatsApp Gateway) · ${esc(timeStr)}</div>
          <div class="wa-bubble">${esc(waBody)}</div>
        </div>
      `;
    } else {
      const smsText = `BPBD YOGYA [${st.shortLabel.toUpperCase()}]: ${targetNode.name} (${targetNode.das}) air ${targetNode.waterLevelCm}cm, hujan ${formatDec(targetNode.rainfallMmHr)}mm/j. ${st.rank >= 2 ? 'Segera amankan barang & waspada evakuasi. Info 112.' : 'Pantau kondisi drainase sekitar.'}`;
      stage.innerHTML = `
        <div class="sms-preview">
          <div class="sms-meta">SMS Gateway Cadangan (Redundansi Tanpa Data Seluler) · Pengirim: BPBD-YOGYA · ${esc(timeStr)}</div>
          <div>${esc(smsText)}</div>
          <p class="m-helper-text" style="margin-top:8px;">Panjang pesan: ${smsText.length} karakter (1 segmen SMS standar).</p>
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
      list.innerHTML = `<li class="sync-log-item">Belum ada perubahan simulasi. Ubah skenario atau kirim laporan warga untuk melihat sinkronisasi lintas perspektif.</li>`;
      return;
    }

    list.innerHTML = state.syncLogs.map(log => `
      <li class="sync-log-item ${log.kind === 'alert' ? 'is-alert' : log.kind === 'citizen' ? 'is-citizen' : ''}">
        <span class="sync-log-time tabular">${esc(log.time)}</span>
        <span>${esc(log.message)}</span>
      </li>
    `).join('');
  }

  // ============================================================
  // NAVIGATION & SCENARIO ACTIONS
  // ============================================================
  function switchPov(pov) {
    state.activePov = pov;
    const isCc = pov === 'cc';

    document.getElementById('tab-btn-cc').classList.toggle('is-active', isCc);
    document.getElementById('tab-btn-cc').setAttribute('aria-selected', String(isCc));
    document.getElementById('tab-btn-mobile').classList.toggle('is-active', !isCc);
    document.getElementById('tab-btn-mobile').setAttribute('aria-selected', String(!isCc));

    document.getElementById('panel-cc').hidden = !isCc;
    document.getElementById('panel-mobile').hidden = isCc;

    if (isCc) {
      state.unreadCcTickets = 0;
      if (leafletReady && leafletMap && state.activeCcView === 'map') {
        setTimeout(() => leafletMap.invalidateSize(), 60);
      }
    } else {
      state.unreadMobileAlerts = 0;
      renderMobileHome();
      renderMobileReportPreview();
      renderMobileTracking();
      renderChannelPreview();
    }
    renderTopMeta();
  }

  function switchCcView(view) {
    state.activeCcView = view;
    document.querySelectorAll('[data-cc-view]').forEach(btn => {
      const active = btn.dataset.ccView === view;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    ['map', 'analytics', 'tickets'].forEach(v => {
      document.getElementById(`cc-view-${v}`).hidden = v !== view;
    });

    if (view === 'map') {
      renderMainMap();
      if (leafletReady && leafletMap) {
        setTimeout(() => leafletMap.invalidateSize(), 60);
      }
    } else if (view === 'analytics') {
      renderAnalyticsView(true);
    } else if (view === 'tickets') {
      renderTicketsView();
    }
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
      const progress = (23 - i) / 23;
      const curve = Math.pow(progress, 1.35);
      const wave = Math.sin(i * 0.5) * 3.5;
      const lvl = i === 0
        ? targetLevel
        : Math.max(30, Math.min(290, Math.round(targetLevel - span * (1 - curve) + wave)));
      const rainCurve = Math.pow(Math.min(1, progress * 1.15), 1.1);
      const rain = i === 0
        ? targetRain
        : Math.max(0, Math.round((targetRain * (0.25 + 0.75 * rainCurve) + Math.sin(i * 0.7) * 2.4) * 10) / 10);
      pts.push({ offsetMin: i * 15, waterLevelCm: lvl, rainfallMm: rain });
    }
    return pts;
  }

  function applyScenario(scenarioId) {
    const sc = DATA.SCENARIOS[scenarioId];
    if (!sc) return;
    state.scenarioId = scenarioId;

    const sel = document.getElementById('scenario-select');
    if (sel) sel.value = scenarioId;

    let highestNode = state.nodes[0];
    state.nodes.forEach(node => {
      const ov = sc.overrides[node.id];
      if (ov) {
        Object.assign(node, ov);
        node.history = rebuildHistory(node.waterLevelCm, node.rainfallMmHr, node.rateOfRiseCmHr);
      }
      if (evaluateStatus(node).rank > evaluateStatus(highestNode).rank) {
        highestNode = node;
      }
    });

    const highestStatus = evaluateStatus(highestNode);
    if (highestStatus.rank >= 2) {
      state.lastBroadcast = { nodeId: highestNode.id, time: nowWib() };
      if (state.activePov === 'cc') {
        state.unreadMobileAlerts += 1;
      }
      pushLog(
        `AWS Lambda mendeteksi ${highestStatus.label} di ${highestNode.name} (${highestNode.waterLevelCm} cm). AWS SNS mengirim notifikasi ke Mobile EWS, WhatsApp, dan SMS.`,
        'alert'
      );
    } else {
      state.lastBroadcast = null;
      pushLog(`Skenario simulasi diubah ke: ${sc.label}.`, 'info');
    }

    showToast(`Skenario aktif: ${sc.label}`);
    renderAll();
  }

  function exportCsvForNode(node) {
    const series = getSeriesForRange(node, state.activeRange);
    const rows = [
      ['node_id', 'lokasi', 'das', 'kemantren', 'waktu_relatif', 'tinggi_muka_air_cm', 'curah_hujan_mm_jam', 'ambang_siaga3_cm', 'ambang_siaga2_cm', 'ambang_siaga1_cm', 'status_kewaspadaan']
    ];
    series.forEach(pt => {
      const st = pt.waterLevelCm >= node.thresholds.siaga1 ? 'Siaga 1'
        : pt.waterLevelCm >= node.thresholds.siaga2 ? 'Siaga 2'
        : pt.waterLevelCm >= node.thresholds.siaga3 ? 'Siaga 3' : 'Normal';
      rows.push([
        node.id,
        `"${node.name}"`,
        `"${node.das}"`,
        `"${node.kemantren}"`,
        pt.label,
        pt.waterLevelCm,
        pt.rainfallMm,
        node.thresholds.siaga3,
        node.thresholds.siaga2,
        node.thresholds.siaga1,
        st
      ]);
    });

    const csv = rows.map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TimescaleDB_${node.id}_${state.activeRange}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`File CSV ${node.id} (${state.activeRange}) berhasil diunduh.`);
  }

  function renderAll() {
    renderTopMeta();
    renderInspector();
    renderNodeQueue();
    renderMainMap();
    if (state.activeCcView === 'analytics') renderAnalyticsView(false);
    if (state.activeCcView === 'tickets') renderTicketsView();
    renderMobileHome();
    renderMobileReportPreview();
    renderMobileTracking();
    renderChannelPreview();
  }

  // ============================================================
  // EVENT WIRING
  // ============================================================
  function bindEvents() {
    // Primary PoV tabs
    document.querySelectorAll('[data-pov]').forEach(btn => {
      btn.addEventListener('click', () => switchPov(btn.dataset.pov));
    });

    // Keyboard arrow support on tablists
    document.querySelectorAll('[role="tablist"]').forEach(tablist => {
      tablist.addEventListener('keydown', e => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
        const idx = tabs.indexOf(document.activeElement);
        if (idx === -1) return;
        e.preventDefault();
        const nextIdx = e.key === 'ArrowRight'
          ? (idx + 1) % tabs.length
          : (idx - 1 + tabs.length) % tabs.length;
        tabs[nextIdx].focus();
        tabs[nextIdx].click();
      });
    });

    // Global scenario selector
    document.getElementById('scenario-select').addEventListener('change', e => {
      applyScenario(e.target.value);
    });

    // Retry local buffering packets (Risk #1 recovery flow)
    document.getElementById('btn-retry-buffer').addEventListener('click', () => {
      let flushed = 0;
      state.nodes.forEach(n => {
        if (n.buffering) {
          flushed += n.bufferedPackets;
          n.buffering = false;
          n.bufferedPackets = 0;
          n.latencySec = 2.1;
        }
      });
      pushLog(`Koneksi NB-IoT pulih. ${flushed} paket telemetri dari local buffer berhasil dikirim ulang (retry) ke AWS IoT Core.`, 'info');
      showToast(`${flushed} paket dari local buffer berhasil disinkronkan ke TimescaleDB.`);
      renderAll();
    });

    // Command Center sub-tabs
    document.querySelectorAll('[data-cc-view]').forEach(btn => {
      btn.addEventListener('click', () => switchCcView(btn.dataset.ccView));
    });

    // Map filters
    document.getElementById('filter-das').addEventListener('change', e => {
      state.filterDas = e.target.value;
      renderMainMap();
      renderNodeQueue();
    });
    document.getElementById('filter-status').addEventListener('change', e => {
      state.filterStatus = e.target.value;
      renderMainMap();
      renderNodeQueue();
    });
    document.getElementById('search-node').addEventListener('input', e => {
      state.searchNode = e.target.value;
      renderMainMap();
      renderNodeQueue();
    });
    document.getElementById('toggle-citizen-pins').addEventListener('change', e => {
      state.showCitizenPins = e.target.checked;
      renderMainMap();
    });
    document.getElementById('btn-reset-map-filter').addEventListener('click', () => {
      state.filterDas = 'all';
      state.filterStatus = 'all';
      state.searchNode = '';
      document.getElementById('filter-das').value = 'all';
      document.getElementById('filter-status').value = 'all';
      document.getElementById('search-node').value = '';
      renderMainMap();
      renderNodeQueue();
    });

    // Inspector manual water-level simulation slider
    document.getElementById('slider-water-level').addEventListener('input', e => {
      const node = getNode(state.selectedNodeId);
      const prevRank = evaluateStatus(node).rank;
      const val = parseInt(e.target.value, 10);
      node.waterLevelCm = val;
      node.rateOfRiseCmHr = Math.max(2, Math.round((val - 70) * 0.25));
      node.history[node.history.length - 1].waterLevelCm = val;

      const nextStatus = evaluateStatus(node);
      if (nextStatus.rank > prevRank && nextStatus.rank >= 1) {
        state.lastBroadcast = { nodeId: node.id, time: nowWib() };
        if (state.activePov === 'cc') state.unreadMobileAlerts += 1;
        pushLog(`Sensor ${node.name} melampaui ambang ${nextStatus.label} (${val} cm). AWS SNS mendorong peringatan ke Mobile EWS.`, 'alert');
      }
      renderAll();
    });

    document.getElementById('btn-open-analytics').addEventListener('click', () => {
      populateAnalyticsSelect();
      switchCcView('analytics');
    });

    document.getElementById('btn-broadcast-alert').addEventListener('click', () => {
      const node = getNode(state.selectedNodeId);
      const st = evaluateStatus(node);
      state.lastBroadcast = { nodeId: node.id, time: nowWib() };
      state.unreadMobileAlerts += 1;
      pushLog(`Operator BPBD menyiarkan peringatan ${st.label} (${node.name}, ${node.waterLevelCm} cm) via AWS SNS ke FCM, WhatsApp, dan SMS.`, 'alert');
      showToast(`Siaran AWS SNS terkirim ke aplikasi Mobile EWS (cek tab PoV Masyarakat).`);
      renderTopMeta();
      renderChannelPreview();
    });

    // Analytics selectors & export
    document.getElementById('analytics-node-select').addEventListener('change', e => {
      state.selectedNodeId = e.target.value;
      renderAnalyticsView(true);
      renderInspector();
      renderNodeQueue();
      renderMainMap();
    });

    document.querySelectorAll('[data-range]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeRange = btn.dataset.range;
        document.querySelectorAll('[data-range]').forEach(b => b.classList.toggle('is-active', b === btn));
        renderAnalyticsView(true);
      });
    });

    document.getElementById('btn-export-csv').addEventListener('click', () => {
      exportCsvForNode(getNode(state.selectedNodeId));
    });

    document.getElementById('btn-export-pdf').addEventListener('click', () => {
      window.print();
    });

    document.getElementById('btn-snapshot-cctv').addEventListener('click', () => {
      const node = getNode(state.selectedNodeId);
      const msg = document.getElementById('cctv-snapshot-msg');
      msg.textContent = `Tangkapan verifikasi ${node.cctvId} (${node.waterLevelCm} cm) disimpan ke log investigasi pada ${nowWib()}.`;
      msg.hidden = false;
      pushLog(`Operator menyimpan bukti visual CCTV ${node.cctvId} (${node.name}).`, 'info');
    });

    // Threshold DB D2 form validation & update
    document.getElementById('threshold-form').addEventListener('submit', e => {
      e.preventDefault();
      const node = getNode(state.selectedNodeId);
      const s3 = parseInt(document.getElementById('input-th-s3').value, 10);
      const s2 = parseInt(document.getElementById('input-th-s2').value, 10);
      const s1 = parseInt(document.getElementById('input-th-s1').value, 10);
      const fb = document.getElementById('threshold-feedback');

      if (Number.isNaN(s3) || Number.isNaN(s2) || Number.isNaN(s1)) {
        fb.className = 'field-feedback is-error';
        fb.textContent = 'Isi seluruh angka ambang batas Siaga 3, Siaga 2, dan Siaga 1 dalam satuan cm.';
        fb.hidden = false;
        return;
      }
      if (!(s3 < s2 && s2 < s1 && s1 <= node.maxDepthCm)) {
        fb.className = 'field-feedback is-error';
        fb.textContent = `Urutan ambang batas tidak valid: pastikan Siaga 3 < Siaga 2 < Siaga 1 <= ${node.maxDepthCm} cm.`;
        fb.hidden = false;
        return;
      }

      node.thresholds = { siaga3: s3, siaga2: s2, siaga1: s1 };
      fb.className = 'field-feedback is-success';
      fb.textContent = `Ambang batas D2 untuk ${node.name} diperbarui (${s3}/${s2}/${s1} cm) dan langsung dievaluasi AWS Lambda.`;
      fb.hidden = false;
      pushLog(`BPBD memperbarui ambang batas D2 ${node.name}: S3=${s3} cm, S2=${s2} cm, S1=${s1} cm.`, 'info');
      renderAll();
    });

    // Ticket filters
    document.getElementById('filter-ticket-status').addEventListener('change', e => {
      state.filterTicketStatus = e.target.value;
      renderTicketsView();
    });
    document.getElementById('search-ticket').addEventListener('input', e => {
      state.searchTicket = e.target.value;
      renderTicketsView();
    });
    document.getElementById('btn-reset-ticket-filter').addEventListener('click', () => {
      state.filterTicketStatus = 'all';
      state.searchTicket = '';
      document.getElementById('filter-ticket-status').value = 'all';
      document.getElementById('search-ticket').value = '';
      renderTicketsView();
    });

    // Maintenance form
    const maintForm = document.getElementById('maint-form');
    document.getElementById('btn-toggle-maint-form').addEventListener('click', () => {
      maintForm.hidden = !maintForm.hidden;
    });
    document.getElementById('btn-cancel-maint').addEventListener('click', () => {
      maintForm.hidden = true;
      maintForm.reset();
      document.getElementById('maint-form-error').hidden = true;
    });
    maintForm.addEventListener('submit', e => {
      e.preventDefault();
      const asset = document.getElementById('maint-asset').value.trim();
      const das = document.getElementById('maint-das').value;
      const activity = document.getElementById('maint-activity').value.trim();
      const schedule = document.getElementById('maint-schedule').value.trim();
      const err = document.getElementById('maint-form-error');

      if (!asset || !activity || !schedule) {
        err.textContent = 'Lengkapi nama aset saluran, rencana kegiatan, dan jadwal pelaksanaan.';
        err.hidden = false;
        return;
      }

      err.hidden = true;
      const id = `MNT-DPUPKP-${14 + state.maintenance.length}`;
      state.maintenance.unshift({
        id,
        asset,
        das,
        activity,
        unit: 'DPUPKP Bidang Drainase',
        schedule,
        status: 'Terjadwal'
      });
      maintForm.reset();
      maintForm.hidden = true;
      pushLog(`DPUPKP menambahkan jadwal pemeliharaan baru ${id}: ${asset}.`, 'info');
      showToast(`Jadwal pemeliharaan ${id} berhasil disimpan.`);
      renderMaintenanceTable();
    });

    // ============================================================
    // MOBILE EWS EVENTS
    // ============================================================
    document.querySelectorAll('[data-m-view]').forEach(btn => {
      btn.addEventListener('click', () => switchMobileView(btn.dataset.mView));
    });

    document.getElementById('btn-m-goto-report').addEventListener('click', () => {
      switchMobileView('report');
    });

    document.getElementById('citizen-location-select').addEventListener('change', e => {
      state.citizenLocId = e.target.value;
      const loc = getCitizenLocation();
      state.reportPin = {
        lat: loc.lat,
        lng: loc.lng,
        address: loc.name,
        nearestNodeId: loc.nodeId
      };
      renderMobileHome();
      renderMobileReportPreview();
      renderChannelPreview();
    });

    // Klik titik sensor pada peta mini beranda mobile
    document.getElementById('mobile-minimap-canvas').addEventListener('click', e => {
      const canvas = e.currentTarget;
      const rect = canvas.getBoundingClientRect();
      const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
      const { lat, lng } = unprojectFromCanvas(cx, cy, canvas.width, canvas.height, 16);
      const nearest = findNearestNode(lat, lng);
      const st = evaluateStatus(nearest);
      showToast(`${nearest.name} (${nearest.das}): ${nearest.waterLevelCm} cm · ${st.label}`);
    });

    // Interactive GPS pin picker di formulir pelaporan warga
    document.getElementById('report-pin-canvas').addEventListener('click', e => {
      const canvas = e.currentTarget;
      const rect = canvas.getBoundingClientRect();
      const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
      const { lat, lng } = unprojectFromCanvas(cx, cy, canvas.width, canvas.height, 16);
      const nearest = findNearestNode(lat, lng);
      state.reportPin = {
        lat,
        lng,
        address: `Sekitar ${nearest.name}, Kemantren ${nearest.kemantren}`,
        nearestNodeId: nearest.id
      };
      renderMobileReportPreview();
    });

    document.getElementById('btn-reset-gps-pin').addEventListener('click', () => {
      const loc = getCitizenLocation();
      state.reportPin = {
        lat: loc.lat,
        lng: loc.lng,
        address: loc.name,
        nearestNodeId: loc.nodeId
      };
      renderMobileReportPreview();
      showToast(`Pin GPS dikunci ke lokasi simulasi Anda (${loc.name}).`);
    });

    // Photo picker & sample cycler
    document.getElementById('report-photo-file').addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        state.uploadedPhotoUrl = String(reader.result);
        renderMobileReportPreview();
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('btn-cycle-sample-photo').addEventListener('click', () => {
      state.uploadedPhotoUrl = null;
      state.samplePhotoIdx = (state.samplePhotoIdx + 1) % SAMPLE_PHOTOS.length;
      renderMobileReportPreview();
    });

    // Submit citizen report -> writes directly to shared DB D3 -> appears live in Web GIS CC
    document.getElementById('citizen-report-form').addEventListener('submit', e => {
      e.preventDefault();
      const descEl = document.getElementById('report-desc');
      const errEl = document.getElementById('report-desc-error');
      const submitBtn = document.getElementById('btn-submit-report');
      const desc = descEl.value.trim();

      if (desc.length < 10) {
        errEl.textContent = 'Tuliskan deskripsi singkat kondisi drainase atau genangan minimal 10 karakter.';
        errEl.hidden = false;
        descEl.focus();
        return;
      }
      errEl.hidden = true;

      const category = document.querySelector('input[name="category"]:checked')?.value || 'Genangan Jalan';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Mengirim laporan ke DB D3...';

      setTimeout(() => {
        const nextNum = 205 + state.tickets.length;
        const newTicket = {
          id: `TKT-YOG-${nextNum}`,
          createdAt: `Baru saja (${nowShortTime()} WIB)`,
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
          notes: 'Laporan diterima oleh DB D3. Menunggu validasi operator BPBD pada Web GIS Command Center.'
        };

        state.tickets.unshift(newTicket);
        state.selectedTicketId = newTicket.id;
        state.unreadCcTickets += 1;

        descEl.value = '';
        state.uploadedPhotoUrl = null;
        submitBtn.disabled = false;
        submitBtn.textContent = 'Kirim Laporan ke BPBD & DPUPKP';

        const okMsg = document.getElementById('m-report-success');
        okMsg.textContent = `Laporan ${newTicket.id} terkirim ke Web GIS Command Center (DB D3). Buka tab Web GIS Command Center untuk memvalidasi dan menugaskan DPUPKP.`;
        okMsg.hidden = false;

        pushLog(`Warga mengirim laporan baru ${newTicket.id} (${category} di ${newTicket.locationName}). Langsung masuk antrean Web GIS Command Center.`, 'citizen');
        showToast(`Laporan ${newTicket.id} terkirim ke Command Center.`);

        switchMobileView('track');
        renderAll();
      }, 280);
    });

    // Multi-channel preview tabs (FCM / WhatsApp / SMS)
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

    // Tutup notifikasi toast atau form pemeliharaan dengan tombol Escape
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      const toast = document.getElementById('toast-region');
      if (toast) toast.innerHTML = '';
      const mf = document.getElementById('maint-form');
      if (mf && !mf.hidden) mf.hidden = true;
    });

    // Quick scenario buttons in Mobile companion panel
    document.querySelectorAll('[data-quick-scenario]').forEach(btn => {
      btn.addEventListener('click', () => {
        applyScenario(btn.dataset.quickScenario);
      });
    });
  }

  // ============================================================
  // BOOTSTRAP
  // ============================================================
  function init() {
    populateAnalyticsSelect();
    populateCitizenLocationSelect();
    initMainMap();
    bindEvents();

    pushLog('Sistem simulasi PoC aktif: 8 node sensor VEGAPULS 21 (DAS Code, Winongo, Gajahwong, Kali Belik) terhubung via NB-IoT/4G MQTT TLS ke AWS IoT Core.', 'info');
    renderAll();

    // Dukungan parameter URL opsional agar mudah membuka tiap tampilan simulasi/mockup
    const params = new URLSearchParams(window.location.search);
    const qScenario = params.get('scenario');
    if (qScenario && DATA.SCENARIOS[qScenario]) applyScenario(qScenario);
    const qCc = params.get('cc');
    if (qCc && ['map', 'analytics', 'tickets'].includes(qCc)) switchCcView(qCc);
    const qMob = params.get('m');
    if (qMob && ['home', 'report', 'track'].includes(qMob)) switchMobileView(qMob);
    const qPov = params.get('pov');
    if (qPov === 'mobile' || qPov === 'cc') switchPov(qPov);

    // Update jam WIB setiap 30 detik (bukan animasi loop dekoratif)
    setInterval(() => {
      const clock = document.getElementById('meta-clock');
      if (clock) clock.textContent = `${nowShortTime()} WIB`;
      const mClock = document.getElementById('mobile-status-time');
      if (mClock) mClock.textContent = nowShortTime();
    }, 30000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
