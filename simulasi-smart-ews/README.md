# Simulasi Web Smart EWS Kota Yogyakarta

Aplikasi web simulasi *Proof of Concept* (PoC) untuk proyek **Cellular NB-IoT & Public Cloud PaaS Smart EWS** (Proyek Akhir Praktikum Smart City Kelompok 35, Departemen Teknologi Informasi, FTEIC ITS). Aplikasi ini memvisualisasikan dua sudut pandang utama dalam satu antarmuka bertab yang saling tersinkronisasi secara langsung: **Web GIS Command Center** untuk operator instansi (BPBD dan DPUPKP Kota Yogyakarta) serta **Enterprise Mobile EWS App** untuk masyarakat dan relawan.

> **Catatan:** Seluruh pembacaan sensor, umpan visual CCTV, tiket awal, dan jadwal pemeliharaan merupakan **data simulasi PoC** berbasis spesifikasi teknis proposal yang berjalan lokal di memori browser (data kembali ke kondisi awal saat halaman dimuat ulang).

---

## Fitur Utama

### 1. Tab Web GIS Command Center (PoV Instansi: BPBD & DPUPKP)

- **Pemantauan Peta Real-Time (Mockup 1):**
  - Tema gelap ruang kendali (*emerald-obsidian*) dengan sudut panel membulat halus dan peta spasial **layar penuh (*full-bleed*)** Kota Yogyakarta berbasis Leaflet + OpenStreetMap. Mendukung sakelar **3D / 2D**, tombol **Pusatkan Yogya**, serta tombol **Fokus peta** untuk menyembunyikan atau menampilkan panel mengambang.
  - Menampilkan tiga koridor utama (**DAS Code**, **DAS Winongo**, **DAS Gajahwong**) dan **8 node sensor** (Jembatan Gondolayu, Saluran Kali Belik Sagan, Jembatan Sayidan, Keparakan Hilir, Jembatan Serangan, Jembatan Bener Tegalrejo, Jembatan Muja-Muju, serta SAH Kotagede).
  - Penanda status kewaspadaan berkode warna dan label teks: **Normal (`OK`)**, **Siaga 3 (`S3`)**, **Siaga 2 (`S2`)**, **Siaga 1 (`S1`)**, dan **Local Buffering (`BUF`)**, ditambah pin laporan warga (`DB D3`) yang dapat dinyalakan atau disembunyikan.
  - Panel kanan mengambang transparan (*frosted HUD*) terdiri dari inspektor telemetri node (VEGAPULS 21, curah hujan lokal, LiFePO4/Surya 10W, sinyal M2M, slider uji tinggi air manual, tombol **Kirim siaran AWS SNS**), **Peringkat tinggi air terhadap ambang Siaga 1** (`TOP 1`, `NO.2` dst.), serta grafik tren hujan 6 jam.
  - Dock analitik 5 panel mengambang transparan di bagian bawah peta: **Distribusi status node** (donut), **Curah hujan per node** (bar), **Kesehatan perangkat**, **Muka air rata-rata per DAS**, dan **Laporan warga terbaru**.
- **Analitik Historis TimescaleDB & Rekaman CCTV Lokal (Mockup 2):**
  - Grafik deret waktu ganda (tinggi muka air cm dan curah hujan mm/jam) dari simulasi **Managed TimescaleDB (D1)** dengan filter rentang `1 Jam`, `6 Jam`, `24 Jam`, dan `7 Hari` beserta kartu ringkasan periode.
  - Panel **CCTV Pemantauan Yogyakarta** memutar 3 rekaman `.mp4` lokal secara berulang (*loop*) dan otomatis menyesuaikan kamera sesuai koridor node aktif, dilengkapi pemilih **Kamera 1** (`Recording 2026-12-04 195334.mp4`), **Kamera 2** (`Recording 2026-12-04 195651.mp4`), **Kamera 3** (`Recording 2026-12-04 195856.mp4`), stempel waktu HUD langsung, kontrol putar/jeda, serta tombol **Catat verifikasi visual**.
  - Ekspor data telemetri node aktif ke format **CSV** serta cetak laporan langsung ke **PDF** (*Print Layout*).
  - Formulir **Konfigurasi Ambang Batas DB D2 (RBAC BPBD)** untuk mengubah batas Siaga 3, Siaga 2, dan Siaga 1 dengan validasi urutan dan evaluasi ulang langsung oleh simulasi *AWS Lambda Rules Engine*.
- **Tiket Laporan Warga (DB D3) & Pemeliharaan DPUPKP (Mockup 3):**
  - Daftar laporan warga dengan pelapor teranonimisasi otomatis sesuai **UU PDP No. 27/2022**, lengkap dengan filter status dan pencarian.
  - Panel validasi yang memuat foto kondisi, koordinat GPS, tautan cepat ke peta GIS dan CCTV terdekat, serta alur penanganan: **Validasi Laporan (BPBD)** -> **Tugaskan Tim DPUPKP** (otomatis menambah baris jadwal pemeliharaan) -> **Tandai Selesai**.
  - Tabel **Inventarisasi & Jadwal Pemeliharaan Drainase DPUPKP** dengan formulir penambahan jadwal baru dan pengubah status (`Dalam Antrean`, `Terjadwal`, `Selesai`).

### 2. Tab Enterprise Mobile EWS App (PoV Masyarakat & Relawan)

- **Emulator Smartphone 3D:**
  - Antarmuka aplikasi warga dibungkus dalam emulator ponsel 3D (bingkai titanium, tombol samping, *Dynamic Island*, bayangan lantai, dan layar terang ramah luar ruang) dengan sakelar sudut pandang **Miring 3D** dan **Tampak depan**.
  - Notifikasi *heads-up* Firebase FCM muncul langsung di bagian atas layar ponsel saat skenario Siaga atau siaran AWS SNS dipicu.
- **Beranda & Peta Kerawanan Sekitar (Mockup 4):**
  - Pilihan 5 titik lokasi simulasi warga (Bantaran Code Gondolayu, Kawasan Sagan, Permukiman Sayidan, Koridor SAH Kotagede, dan Serangan Winongo).
  - Kartu status kewaspadaan terkini sesuai pembacaan sensor terdekat, panduan bernomor **Apa yang perlu saya lakukan?**, tombol cepat **Laporkan genangan atau saluran tersumbat** serta **Telepon darurat 112**, dan peta mini interaktif.
- **Lapor Kendala Drainase / Crowdsourcing (Mockup 5):**
  - Pilihan kategori kendala (`Genangan Jalan`, `Saluran Tersumbat`, `Sedimentasi`, `Talud / Saluran Rusak`).
  - Unggah foto langsung dari perangkat lokal atau gunakan tombol **Ganti Contoh Kondisi** untuk simulasi cepat.
  - Konfirmasi pin koordinat GPS interaktif dengan mengetuk peta mini atau menekan **Gunakan Lokasi Saya**.
  - Validasi deskripsi singkat (minimal 10 karakter) dan keterangan anonimisasi UU PDP.
- **Pelacakan Status Laporan & Distribusi Multi-Kanal AWS SNS:**
  - Tab **Status** pada layar ponsel menampilkan progres 4 tahap (`Terkirim`, `Validasi BPBD`, `Tim DPUPKP`, `Selesai`) yang langsung terbarui ketika operator memproses tiket di Tab 1.
  - Panel pendamping menampilkan pratinjau pesan otomatis lintas kanal (**Firebase FCM Push**, **WhatsApp Broadcast**, dan **SMS Gateway Cadangan**) beserta **Log Sinkronisasi Lintas Perspektif (CC <-> Mobile)**.

### 3. Tab Hardware 3D (Viewer 3D Node Sensor NB-IoT)

- Memuat tampilan penuh [Node Sensor Smart EWS NB-IoT Viewer 3D](Node%20Sensor%20Smart%20EWS%20NB-IoT%20%E2%80%94%20Viewer%203D.html) berbasis **Three.js** tanpa pengurangan fitur, lengkap dengan mode **Gabungan**, **Bongkar**, **Satu komponen**, slider **Rakit/Bongkar**, tombol **Putar otomatis**, **Reset kamera**, kontrol orbit 360 derajat, serta daftar spesifikasi dan fungsi 10 komponen perangkat lapangan (tiang mounting, radar VEGAPULS 21, rain gauge, enclosure IP67/IP68, Quectel BG95, SIM M2M, charge controller, baterai LiFePO4, antena LTE, dan panel surya 10W).

### 4. Kontrol Skenario Global & Simulasi Local Buffering

Menu **Skenario Simulasi** pada bilah atas menyediakan 4 skenario uji:
1. `Hujan Ringan (Normal / Siaga 3 Sagan)`
2. `Hujan Lebat DAS Code (Siaga 2)`
3. `Puncak Hujan Ekstrem (Siaga 1 Awas)`
4. `Gangguan Sinyal NB-IoT (Local Buffering)`: mensimulasikan *blank spot* sinyal pada 2 node saluran tertutup, menahan paket di *local buffer* perangkat Quectel BG95, dan menampilkan tombol **Pulihkan Sinyal & Kirim Ulang (Retry)**.

---

## Struktur Direktori & Teknologi

```text
simulasi-smart-ews/
├── index.html                                    # Struktur halaman utama, 5 tab navigasi, dan kontrol aksesibilitas
├── styles.css                                    # Tema dark command-center, HUD kaca transparan, emulator 3D, dan gaya cetak PDF
├── data.js                                       # Dataset simulasi PoC: 8 node sensor, koridor 3 DAS, skenario, tiket D3, dan jadwal DPUPKP
├── app.js                                        # Mesin simulasi 4 lapis IoT, integrasi Leaflet + fallback offline, grafik Canvas, dan sinkronisasi 2 arah
├── Node Sensor Smart EWS NB-IoT - Viewer 3D.html # Viewer 3D interaktif Three.js 10 komponen hardware node sensor (file asli bernama menggunakan tanda pisah panjang)
├── README.md                                     # Dokumentasi fitur dan panduan menjalankan simulasi
└── assets/
    ├── logo-its.png                      # Logo Institut Teknologi Sepuluh Nopember
    ├── logo-nbiot.png                    # Logo proyek Smart EWS NB-IoT Yogyakarta
    ├── genangan air dijalan.jpeg         # Foto kondisi laporan warga: genangan jalan
    ├── saluran tersumbat sampah.jpg      # Foto kondisi laporan warga: saluran tersumbat
    ├── sedimentasi pendangkalan.webp     # Foto kondisi laporan warga: sedimentasi
    ├── Recording 2026-12-04 195334.mp4   # Umpan CCTV Kamera 1 (DAS Code)
    ├── Recording 2026-12-04 195651.mp4   # Umpan CCTV Kamera 2 (Kali Belik & Winongo)
    └── Recording 2026-12-04 195856.mp4   # Umpan CCTV Kamera 3 (Gajahwong & Kotagede)
```

- **Teknologi:** HTML5, CSS3 (CSS Variables, Grid/Flexbox), Vanilla JavaScript, Canvas 2D API, serta [Leaflet 1.9.4](https://leafletjs.com/) dan tile peta OpenStreetMap via CDN.
- **Dependensi lokal:** Tidak memerlukan `npm install`, bundler, atau basis data lokal.
- **Konfigurasi deployment:** Tidak ada konfigurasi deployment produksi di folder ini; proyek ditujukan sebagai simulasi statis lokal (dapat juga diletakkan di layanan static hosting mana pun tanpa langkah build).

---

## Prasyarat

- Browser modern (Google Chrome, Microsoft Edge, atau Mozilla Firefox versi terbaru).
- Koneksi internet (opsional): digunakan untuk memuat pustaka Leaflet, font `Plus Jakarta Sans`, dan tile peta OpenStreetMap. Jika offline, aplikasi tetap berjalan normal dengan font sistem (`Segoe UI`) dan **Peta Vektor Hidrologi Kota Yogyakarta** bawaan.
- Opsional untuk menjalankan server HTTP lokal: **Node.js 18+**, **Python 3**, atau ekstensi **Live Server** di VS Code.

---

## Cara Menjalankan

### Opsi 1: Buka Langsung di Browser (Paling Cepat, Tanpa Server)

1. Buka folder `simulasi-smart-ews` di File Explorer.
2. Klik ganda file `index.html`, atau jalankan lewat PowerShell dari dalam folder `simulasi-smart-ews`:

```powershell
Start-Process .\index.html
```

### Opsi 2: Jalankan via Server Lokal (Disarankan untuk Demo & Peta OpenStreetMap)

Menggunakan server HTTP lokal memastikan tile OpenStreetMap dan fitur unduh/cetak berjalan mulus tanpa pembatasan protokol `file://`.

**Menggunakan VS Code Live Server:**
1. Buka folder `simulasi-smart-ews` di Visual Studio Code.
2. Klik kanan `index.html`, lalu pilih **Open with Live Server**.

**Menggunakan Node.js (tanpa install paket tambahan):**

Jalankan perintah berikut di PowerShell dari dalam folder `simulasi-smart-ews`:

```powershell
node -e "const h=require('http'),f=require('fs'),p=require('path'),root=p.resolve('.'),m={'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'application/javascript;charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.mp4':'video/mp4'};h.createServer((q,s)=>{const u=decodeURIComponent((q.url||'/').split('?')[0]),r=u==='/'?'index.html':u.replace(/^\/+/,''),fp=p.resolve(root,r);if(!fp.startsWith(root)){s.writeHead(403);return s.end('Forbidden');}f.stat(fp,(e,st)=>{if(e||!st.isFile()){s.writeHead(404);return s.end('Not found');}const ct=m[p.extname(fp).toLowerCase()]||'application/octet-stream',rng=q.headers.range;if(rng){const [a,b]=rng.replace(/bytes=/,'').split('-'),start=parseInt(a,10),end=b?parseInt(b,10):st.size-1;s.writeHead(206,{'Content-Range':'bytes '+start+'-'+end+'/'+st.size,'Accept-Ranges':'bytes','Content-Length':end-start+1,'Content-Type':ct});return f.createReadStream(fp,{start,end}).pipe(s);}s.writeHead(200,{'Content-Length':st.size,'Accept-Ranges':'bytes','Content-Type':ct});f.createReadStream(fp).pipe(s);});}).listen(4173,'127.0.0.1',()=>console.log('Server aktif di http://127.0.0.1:4173/'));"
```

Setelah server berjalan, buka `http://127.0.0.1:4173/` di browser. Tekan `Ctrl + C` di terminal untuk menghentikan server.

**Alternatif menggunakan Python 3 (jika terpasang):**

```bash
python -m http.server 4173
```

---

## Parameter URL Langsung (Untuk Demo & Screenshot Bab 6)

Aplikasi mendukung parameter query URL opsional untuk membuka tampilan atau skenario tertentu secara langsung:

| Parameter | Nilai yang Didukung | Fungsi |
| --- | --- | --- |
| `pov` | `cc`, `mobile`, `hardware` | Memilih tampilan utama (Command Center, Mobile EWS App, atau Viewer Hardware 3D) |
| `cc` | `map`, `analytics`, `tickets` | Memilih sub-tab pada Web GIS Command Center |
| `m` | `home`, `report`, `track` | Memilih layar pada Mobile EWS App |
| `scenario` | `normal`, `code-siaga2`, `ekstrem-siaga1`, `nbiot-buffering` | Mengaktifkan skenario simulasi saat halaman dibuka |

Contoh tautan cepat saat memakai server lokal (`http://127.0.0.1:4173/`):

- **Mockup 1 (Peta Real-Time):** `http://127.0.0.1:4173/?pov=cc&cc=map`
- **Mockup 2 (Analitik & CCTV Siaga 1):** `http://127.0.0.1:4173/?pov=cc&cc=analytics&scenario=ekstrem-siaga1`
- **Mockup 3 (Tiket Warga & Pemeliharaan DPUPKP):** `http://127.0.0.1:4173/?pov=cc&cc=tickets`
- **Mockup 4 (Beranda Mobile EWS & Multi-Kanal):** `http://127.0.0.1:4173/?pov=mobile&m=home&scenario=ekstrem-siaga1`
- **Mockup 5 (Formulir Lapor Warga):** `http://127.0.0.1:4173/?pov=mobile&m=report`
- **Viewer Hardware 3D:** `http://127.0.0.1:4173/?view=hardware`

---

## Panduan Singkat Uji Sinkronisasi Dua Arah

1. **Uji Alur Peringatan Dini (Command Center -> Mobile Warga):**
   - Pada tab **Web GIS Command Center**, geser slider **Uji Ketinggian Air Node Ini** pada `Jembatan Gondolayu` melewati `230 cm` (atau ubah skenario ke **Puncak Hujan Ekstrem (Siaga 1 Awas)**).
   - Lencana notifikasi merah muncul di tab **Enterprise Mobile EWS App**. Buka tab tersebut untuk melihat kartu darurat **Siaga 1 (Awas)**, panduan evakuasi, serta pratinjau pesan **FCM / WhatsApp / SMS** yang otomatis terisi data node terbaru.
2. **Uji Alur Pelaporan Warga (Mobile Warga -> Command Center -> Mobile Warga):**
   - Pada tab **Enterprise Mobile EWS App**, buka menu bawah **Lapor**, ketuk peta GPS untuk menentukan lokasi, isi deskripsi kendala, lalu klik **Kirim Laporan ke BPBD & DPUPKP**.
   - Pindah ke tab **Web GIS Command Center -> Tiket Warga & Pemeliharaan DPUPKP**. Tiket baru langsung muncul di baris teratas.
   - Klik **1. Validasi Laporan (BPBD)** lalu **2. Tugaskan Tim DPUPKP**, kemudian kembali ke menu **Status** di Mobile EWS App untuk melihat tahapan progres pelaporan warga bergerak secara langsung.

---

## Troubleshooting

- **Video CCTV `.mp4` tidak berjalan atau tidak bisa digeser durasinya:** Pastikan ketiga file rekaman berada di dalam folder `simulasi-smart-ews/assets/` dan jalankan lewat server lokal yang mendukung HTTP `Range` (Opsi 2 dengan perintah Node.js di atas atau VS Code Live Server). Jika browser menunda pemutaran otomatis, klik tombol **Putar video** di bawah bingkai CCTV.
- **Peta OpenStreetMap tidak memuat tile jalan:** Pastikan perangkat terhubung ke internet dan jalankan lewat server lokal (Opsi 2). Jika jaringan tidak tersedia atau diblokir, aplikasi otomatis beralih ke **Peta Vektor Hidrologi Kota Yogyakarta (Mode Offline)** sehingga seluruh marker sensor dan interaksi tetap berfungsi.
- **Tombol Cetak Laporan (PDF) menampilkan panel menu:** Gunakan browser berbasis Chromium (Chrome/Edge) dan pilih tujuan **Save as PDF** pada dialog cetak; aturan `@media print` di `styles.css` otomatis menyembunyikan bilah navigasi dan tombol kontrol.
- **Data laporan/jadwal yang baru ditambahkan hilang setelah refresh:** Perilaku ini normal karena seluruh state simulasi disimpan di memori browser (`app.js`) tanpa backend.
