/* Simulasi hardware reaktif + mode demo otomatis */
(() => {
  const $ = id => document.getElementById(id);
  const E = () => window.EWS;
  const ID = 'NODE-CODE-01';
  const node = () => E().getNode(ID);
  let hw, online = true, timer;

  function commit() {
    const n = node(), before = E().evaluateStatus(n).rank;
    Object.assign(n, { waterLevelCm: hw.level, rainfallMmHr: hw.rain, batteryPct: hw.batt,
      rateOfRiseCmHr: Math.max(0, Math.round((hw.level - 94) * 0.35)), buffering: false, bufferedPackets: 0, latencySec: 2 });
    n.history = E().rebuildHistory(n.waterLevelCm, n.rainfallMmHr, n.rateOfRiseCmHr);
    const st = E().evaluateStatus(n);
    if (st.rank > before) {
      E().showPhonePush(`${st.shortLabel.toUpperCase()}: ${n.name}`, `Air ${n.waterLevelCm} cm. Buka aplikasi untuk langkah aman.`);
      if (st.rank >= 2) E().state.lastBroadcast = { nodeId: ID, time: E().nowWib() };
      E().pushLog(`${st.label} di ${n.name} (${n.waterLevelCm} cm). Peringatan dikirim.`, 'alert');
    }
    E().renderAll();
  }

  function draw() {
    const st = E().evaluateStatus({ ...node(), waterLevelCm: hw.level });
    document.getElementById('hardware-3d-frame').contentWindow?.postMessage({ ews: 'state', ...hw, online,
      buffered: node().bufferedPackets, label: online ? st.label : 'Local buffering', color: online ? st.color : '#5AA9FF' }, '*');
  }

  const SHEET = {
    kumpul: ['Titik kumpul (contoh)', 'Balai RW terdekat, 250 m. Lewat jalan utama, hindari bantaran.'],
    panduan: ['Panduan banjir', 'Matikan listrik. Bawa dokumen dan obat. Jangan terobos arus.'],
    cctv: ['CCTV sungai', '<video src="./assets/Recording%202026-12-04%20195856.mp4" autoplay muted loop playsinline></video>'],
    notif: ['Notifikasi', '']
  };
  function menu(e) {
    const key = e.target.closest('[data-m]')?.dataset.m, box = $('m-sheet');
    if (!key) return;
    if (key === 'status') return E().switchMobileView('track');
    if (key === 'telp') return void (location.href = 'tel:112');
    if (key === 'peta') return $('mobile-minimap-canvas').scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (!SHEET[key]) return;
    const [title, body] = SHEET[key];
    box.innerHTML = `<h4>${title}</h4><p>${key === 'notif' ? $('m-alert-headline').textContent + ' · ' + $('m-metric-level').textContent : body}</p><button type="button">Tutup</button>`;
    box.querySelector('button').onclick = () => { box.hidden = true; };
    box.hidden = false; box.scrollIntoView({ block: 'nearest' });
  }

  function set(change) {
    Object.assign(hw, change);
    if (online) commit(); // saat offline, cloud tetap memegang data terakhir
    draw();
  }

  function signal(on) {
    online = on; clearInterval(timer);
    const n = node();
    if (on) { commit(); E().pushLog('Sinyal pulih, isi buffer dikirim ulang.'); }
    else {
      Object.assign(n, { buffering: true, bufferedPackets: 1 });
      timer = setInterval(() => { n.bufferedPackets++; draw(); E().renderAll(); }, 2000);
      E().renderAll();
    }
    draw();
  }

  // Sinkron bila nilai diubah dari tempat lain (skenario, slider peta)
  window.onEwsRender = () => {
    if (!hw) return;
    const n = node();
    if (!online && !n.buffering) { online = true; clearInterval(timer); commit(); return; } // dipulihkan lewat tombol kirim ulang
    if (online && !n.buffering) hw = { level: n.waterLevelCm, rain: n.rainfallMmHr, batt: n.batteryPct };
    draw();
  };

  /* ---------- Mode demo ---------- */
  let run = 0, paused = false;
  const wait = async (sec, id) => {
    for (let t = 0; t < sec * 10;) {
      await new Promise(r => setTimeout(r, 100));
      if (id !== run) throw 'stop';
      if (!paused) t++;
    }
  };
  const ramp = async (level, rain, id) => {
    const a = { ...hw };
    for (let i = 1; i <= 12; i++) {
      await wait(0.4, id);
      set({ level: Math.round(a.level + (level - a.level) * i / 12), rain: Math.round(a.rain + (rain - a.rain) * i / 12) });
    }
  };
  const say = text => { $('demo-text').textContent = text; };

  async function demo() {
    const id = ++run; paused = false; $('demo-pause').textContent = 'Jeda'; $('demo-bar').hidden = false;
    try {
      if (!online) signal(true);
      E().applyScenario('normal'); E().switchView('hardware');
      say('1. Kondisi normal: radar mengukur air, data terkirim lewat NB-IoT.'); await wait(6, id);
      say('2. Hujan turun, muka air naik ke Siaga 3.'); await ramp(150, 45, id); await wait(3, id);
      say('3. Sinyal hilang: data ditahan di local buffer.'); signal(false); await ramp(195, 65, id); await wait(4, id);
      say('4. Sinyal pulih: data dikirim ulang, Siaga 2 aktif.'); signal(true); await wait(5, id);
      say('5. Puncak hujan: Siaga 1.'); await ramp(248, 81, id); await wait(4, id);
      E().switchView('map'); say('6. Operator BPBD melihat titik merah di peta.'); await wait(7, id);
      E().switchView('mobile'); E().switchMobileView('home'); say('7. Warga menerima peringatan dan langkah aman.'); await wait(8, id);
      E().switchMobileView('report'); say('8. Warga melapor saluran tersumbat.');
      $('report-desc').value = 'Selokan tertutup sampah, air mulai meluap ke jalan.'; await wait(5, id);
      $('citizen-report-form').requestSubmit(); await wait(3, id);
      E().switchView('tickets'); say('9. BPBD memvalidasi laporan.'); await wait(4, id);
      $('btn-tkt-validate')?.click(); await wait(3, id);
      say('10. Tim DPUPKP ditugaskan.'); $('btn-tkt-dispatch')?.click(); await wait(5, id);
      say('11. Penanganan selesai.'); $('btn-tkt-resolve')?.click(); await wait(4, id);
      E().switchView('mobile'); E().switchMobileView('track'); say('12. Warga melihat laporannya selesai.'); await wait(6, id);
      $('demo-bar').hidden = true;
    } catch (e) { if (e !== 'stop') throw e; }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const n = node();
    hw = { level: n.waterLevelCm, rain: n.rainfallMmHr, batt: n.batteryPct };
    window.addEventListener('message', e => {
      if (e.source !== $('hardware-3d-frame').contentWindow) return;
      if (e.data?.ews === 'ready') draw();
      if (e.data?.ews !== 'set') return;
      const { online: on, ...change } = e.data.change;
      if (on !== undefined) signal(on); else set(change);
    });
    document.querySelector('.m-menu').addEventListener('click', menu);
    $('demo-start').onclick = demo;
    $('demo-stop').onclick = () => { run++; $('demo-bar').hidden = true; if (!online) signal(true); };
    $('demo-pause').onclick = e => { paused = !paused; e.target.textContent = paused ? 'Lanjut' : 'Jeda'; };
    draw();
  });
})();