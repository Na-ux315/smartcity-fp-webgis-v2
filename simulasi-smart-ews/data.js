/* Data Simulasi PoC: Cellular NB-IoT & Public Cloud PaaS Smart EWS Kota Yogyakarta
 * Parameter teknis dan lokasi merujuk pada Proposal Proyek Akhir Kelompok 35 ITS.
 * Nilai pembacaan sensor, tiket awal, dan jadwal pemeliharaan merupakan data simulasi PoC.
 */

window.SMART_EWS_DATA = (() => {
  const YOGYA_CENTER = [-7.7985, 110.3820];

  // Tiga rekaman video lokal CCTV Yogyakarta (simulasi PoC, tanpa unduh ulang)
  const CCTV_FEEDS = [
    {
      key: 'cam1',
      label: 'Kamera 1 · DAS Code',
      src: './assets/Recording%202026-12-04%20195334.mp4',
      fileName: 'Recording 2026-12-04 195334.mp4'
    },
    {
      key: 'cam2',
      label: 'Kamera 2 · Sagan & Winongo',
      src: './assets/Recording%202026-12-04%20195651.mp4',
      fileName: 'Recording 2026-12-04 195651.mp4'
    },
    {
      key: 'cam3',
      label: 'Kamera 3 · Gajahwong & Kotagede',
      src: './assets/Recording%202026-12-04%20195856.mp4',
      fileName: 'Recording 2026-12-04 195856.mp4'
    }
  ];

  // Tiga koridor Daerah Aliran Sungai (DAS) utama Kota Yogyakarta (utara ke selatan)
  const RIVER_CORRIDORS = [
    {
      id: 'DAS Winongo',
      color: '#4CC3F5',
      coords: [
        [-7.7720, 110.3515],
        [-7.7818, 110.3532],
        [-7.7915, 110.3542],
        [-7.8015, 110.3548],
        [-7.8145, 110.3562],
        [-7.8290, 110.3578]
      ]
    },
    {
      id: 'DAS Code',
      color: '#2BD46B',
      coords: [
        [-7.7705, 110.3698],
        [-7.7830, 110.3694],
        [-7.7920, 110.3702],
        [-7.8012, 110.3712],
        [-7.8134, 110.3728],
        [-7.8295, 110.3742]
      ]
    },
    {
      id: 'DAS Gajahwong',
      color: '#4CC3F5',
      coords: [
        [-7.7725, 110.3948],
        [-7.7865, 110.3955],
        [-7.7988, 110.3958],
        [-7.8125, 110.3976],
        [-7.8266, 110.3992],
        [-7.8350, 110.4005]
      ]
    }
  ];

  const STATUS_META = {
    normal: {
      key: 'normal',
      rank: 0,
      label: 'Normal',
      shortLabel: 'Normal',
      color: '#2BD46B',
      bg: 'rgba(43, 212, 107, 0.14)',
      text: '#4BE385',
      border: 'rgba(43, 212, 107, 0.35)',
      guidance: [
        'Saluran drainase dan debit sungai berada pada kapasitas aman.',
        'Jaga kebersihan lubang inlet saluran di depan rumah dari sampah dedaunan.',
        'Gunakan menu Lapor jika menemukan selokan tersumbat atau talud retak.'
      ]
    },
    siaga3: {
      key: 'siaga3',
      rank: 1,
      label: 'Siaga 3 (Waspada)',
      shortLabel: 'Siaga 3',
      color: '#F2C230',
      bg: 'rgba(242, 194, 48, 0.14)',
      text: '#F7D35C',
      border: 'rgba(242, 194, 48, 0.35)',
      guidance: [
        'Kenaikan muka air terdeteksi akibat curah hujan lokal. Pantau pembaruan tiap 15 menit.',
        'Amankan kendaraan dan barang penting dari area halaman atau jalan yang rendah.',
        'Hindari melintasi titik saluran terbuka dan ikuti informasi resmi BPBD Kota Yogyakarta.'
      ]
    },
    siaga2: {
      key: 'siaga2',
      rank: 2,
      label: 'Siaga 2 (Siaga)',
      shortLabel: 'Siaga 2',
      color: '#FB8B24',
      bg: 'rgba(251, 139, 36, 0.14)',
      text: '#FFA45A',
      border: 'rgba(251, 139, 36, 0.35)',
      guidance: [
        'Potensi genangan tinggi di koridor DAS dan permukiman bantaran dalam 30 hingga 60 menit.',
        'Pindahkan dokumen penting, obat, dan perangkat elektronik ke tempat lebih tinggi.',
        'Matikan sumber listrik di lantai dasar jika air mulai masuk dan siapkan tas siaga keluarga.'
      ]
    },
    siaga1: {
      key: 'siaga1',
      rank: 3,
      label: 'Siaga 1 (Awas)',
      shortLabel: 'Siaga 1',
      color: '#FF5A5F',
      bg: 'rgba(255, 90, 95, 0.16)',
      text: '#FF8A8D',
      border: 'rgba(255, 90, 95, 0.40)',
      guidance: [
        'Ambang bahaya luapan terlampaui. Segera evakuasi mandiri ke titik kumpul aman terdekat.',
        'Utamakan lansia, anak, dan warga disabilitas. Jauhi jembatan rendah dan arus saluran deras.',
        'Hubungi Posko BPBD Kota Yogyakarta (112) apabila membutuhkan bantuan evakuasi.'
      ]
    }
  };

  function generateHistory(baseLevel, baseRain, trend = 0) {
    // 24 titik historis (15 menit per titik = 6 jam, diperluas untuk filter 1j/6j/24j/7h)
    const pts = [];
    for (let i = 23; i >= 0; i--) {
      const progress = (23 - i) / 23;
      const wave = Math.sin(i * 0.55) * 4.5 + Math.cos(i * 0.3) * 2.5;
      const lvl = Math.max(25, Math.min(295, Math.round(baseLevel - trend * (1 - progress) + wave)));
      const rain = Math.max(0, Math.round((baseRain * (0.45 + 0.55 * progress) + Math.sin(i * 0.8) * 3) * 10) / 10);
      pts.push({ offsetMin: i * 15, waterLevelCm: lvl, rainfallMm: rain });
    }
    return pts;
  }

  const INITIAL_NODES = [
    {
      id: 'NODE-CODE-01',
      name: 'Jembatan Gondolayu',
      das: 'DAS Code',
      kemantren: 'Jetis',
      lat: -7.7830,
      lng: 110.3694,
      maxDepthCm: 300,
      thresholds: { siaga3: 140, siaga2: 185, siaga1: 230 },
      waterLevelCm: 94,
      rateOfRiseCmHr: 6,
      rainfallMmHr: 12.4,
      batteryPct: 92,
      solarWatt: 7.4,
      signalDbm: -78,
      networkType: 'NB-IoT Telkomsel M2M',
      latencySec: 1.8,
      buffering: false,
      bufferedPackets: 0,
      cctvId: 'CAM-DISKOM-01',
      cctvFeedKey: 'cam1',
      cctvName: 'CCTV Diskominfo Jembatan Gondolayu (DAS Code)',
      sensorModel: 'VEGAPULS 21 (80 GHz Radar, IP68)',
      transceiver: 'Quectel BG95 (MQTT TLS 1.2)',
      history: generateHistory(94, 12.4, 14)
    },
    {
      id: 'NODE-SAGA-01',
      name: 'Saluran Kali Belik Sagan',
      das: 'Saluran Perkotaan',
      kemantren: 'Gondokusuman',
      lat: -7.7814,
      lng: 110.3798,
      maxDepthCm: 250,
      thresholds: { siaga3: 115, siaga2: 155, siaga1: 195 },
      waterLevelCm: 122,
      rateOfRiseCmHr: 14,
      rainfallMmHr: 24.8,
      batteryPct: 87,
      solarWatt: 5.9,
      signalDbm: -84,
      networkType: '4G LTE M2M Indosat',
      latencySec: 2.1,
      buffering: false,
      bufferedPackets: 0,
      cctvId: 'CAM-DISKOM-06',
      cctvFeedKey: 'cam2',
      cctvName: 'CCTV Diskominfo Simpang Sagan (Kali Belik)',
      sensorModel: 'VEGAPULS 21 (80 GHz Radar, IP68)',
      transceiver: 'SIM7600 (MQTT TLS 1.2)',
      history: generateHistory(122, 24.8, 28)
    },
    {
      id: 'NODE-CODE-02',
      name: 'Jembatan Sayidan',
      das: 'DAS Code',
      kemantren: 'Gondomanan',
      lat: -7.8012,
      lng: 110.3712,
      maxDepthCm: 300,
      thresholds: { siaga3: 135, siaga2: 180, siaga1: 225 },
      waterLevelCm: 88,
      rateOfRiseCmHr: 4,
      rainfallMmHr: 10.2,
      batteryPct: 95,
      solarWatt: 8.1,
      signalDbm: -75,
      networkType: 'NB-IoT Telkomsel M2M',
      latencySec: 1.6,
      buffering: false,
      bufferedPackets: 0,
      cctvId: 'CAM-DISKOM-02',
      cctvFeedKey: 'cam1',
      cctvName: 'CCTV Diskominfo Koridor Sayidan (DAS Code)',
      sensorModel: 'VEGAPULS 21 (80 GHz Radar, IP68)',
      transceiver: 'Quectel BG95 (MQTT TLS 1.2)',
      history: generateHistory(88, 10.2, 8)
    },
    {
      id: 'NODE-CODE-03',
      name: 'Keparakan Hilir',
      das: 'DAS Code',
      kemantren: 'Mergangsan',
      lat: -7.8134,
      lng: 110.3728,
      maxDepthCm: 300,
      thresholds: { siaga3: 145, siaga2: 190, siaga1: 235 },
      waterLevelCm: 82,
      rateOfRiseCmHr: 3,
      rainfallMmHr: 8.6,
      batteryPct: 89,
      solarWatt: 7.2,
      signalDbm: -81,
      networkType: 'NB-IoT Telkomsel M2M',
      latencySec: 2.0,
      buffering: false,
      bufferedPackets: 0,
      cctvId: 'CAM-DISKOM-07',
      cctvFeedKey: 'cam1',
      cctvName: 'CCTV Diskominfo Jembatan Keparakan',
      sensorModel: 'VEGAPULS 21 (80 GHz Radar, IP68)',
      transceiver: 'Quectel BG95 (MQTT TLS 1.2)',
      history: generateHistory(82, 8.6, 5)
    },
    {
      id: 'NODE-WINO-01',
      name: 'Jembatan Serangan',
      das: 'DAS Winongo',
      kemantren: 'Ngampilan',
      lat: -7.8015,
      lng: 110.3548,
      maxDepthCm: 300,
      thresholds: { siaga3: 135, siaga2: 180, siaga1: 225 },
      waterLevelCm: 76,
      rateOfRiseCmHr: 2,
      rainfallMmHr: 7.5,
      batteryPct: 91,
      solarWatt: 7.9,
      signalDbm: -79,
      networkType: 'NB-IoT Telkomsel M2M',
      latencySec: 1.9,
      buffering: false,
      bufferedPackets: 0,
      cctvId: 'CAM-DISKOM-03',
      cctvFeedKey: 'cam2',
      cctvName: 'CCTV Diskominfo Bantaran Serangan (Winongo)',
      sensorModel: 'VEGAPULS 21 (80 GHz Radar, IP68)',
      transceiver: 'Quectel BG95 (MQTT TLS 1.2)',
      history: generateHistory(76, 7.5, 4)
    },
    {
      id: 'NODE-WINO-02',
      name: 'Jembatan Bener Tegalrejo',
      das: 'DAS Winongo',
      kemantren: 'Tegalrejo',
      lat: -7.7818,
      lng: 110.3532,
      maxDepthCm: 300,
      thresholds: { siaga3: 140, siaga2: 185, siaga1: 230 },
      waterLevelCm: 84,
      rateOfRiseCmHr: 5,
      rainfallMmHr: 11.0,
      batteryPct: 84,
      solarWatt: 6.6,
      signalDbm: -86,
      networkType: '4G LTE M2M Indosat',
      latencySec: 2.3,
      buffering: false,
      bufferedPackets: 0,
      cctvId: 'CAM-DISKOM-08',
      cctvFeedKey: 'cam2',
      cctvName: 'CCTV Diskominfo Hulu Winongo Tegalrejo',
      sensorModel: 'VEGAPULS 21 (80 GHz Radar, IP68)',
      transceiver: 'SIM7600 (MQTT TLS 1.2)',
      history: generateHistory(84, 11.0, 9)
    },
    {
      id: 'NODE-GAJA-01',
      name: 'Jembatan Muja-Muju',
      das: 'DAS Gajahwong',
      kemantren: 'Umbulharjo',
      lat: -7.7988,
      lng: 110.3958,
      maxDepthCm: 300,
      thresholds: { siaga3: 135, siaga2: 180, siaga1: 225 },
      waterLevelCm: 91,
      rateOfRiseCmHr: 6,
      rainfallMmHr: 14.1,
      batteryPct: 90,
      solarWatt: 7.1,
      signalDbm: -80,
      networkType: 'NB-IoT Telkomsel M2M',
      latencySec: 1.7,
      buffering: false,
      bufferedPackets: 0,
      cctvId: 'CAM-DISKOM-04',
      cctvFeedKey: 'cam3',
      cctvName: 'CCTV Diskominfo Jembatan Muja-Muju',
      sensorModel: 'VEGAPULS 21 (80 GHz Radar, IP68)',
      transceiver: 'Quectel BG95 (MQTT TLS 1.2)',
      history: generateHistory(91, 14.1, 12)
    },
    {
      id: 'NODE-GAJA-02',
      name: 'SAH Kotagede',
      das: 'DAS Gajahwong',
      kemantren: 'Kotagede',
      lat: -7.8266,
      lng: 110.3992,
      maxDepthCm: 260,
      thresholds: { siaga3: 120, siaga2: 160, siaga1: 200 },
      waterLevelCm: 98,
      rateOfRiseCmHr: 9,
      rainfallMmHr: 18.5,
      batteryPct: 86,
      solarWatt: 6.4,
      signalDbm: -83,
      networkType: 'NB-IoT Telkomsel M2M',
      latencySec: 2.2,
      buffering: false,
      bufferedPackets: 0,
      cctvId: 'CAM-DISKOM-05',
      cctvFeedKey: 'cam3',
      cctvName: 'CCTV Diskominfo Saluran Air Hujan Kotagede',
      sensorModel: 'VEGAPULS 21 (80 GHz Radar, IP68)',
      transceiver: 'Quectel BG95 (MQTT TLS 1.2)',
      history: generateHistory(98, 18.5, 16)
    }
  ];

  // Skenario simulasi hidrologi & konektivitas
  const SCENARIOS = {
    normal: {
      id: 'normal',
      label: 'Hujan Ringan (Normal / Siaga 3 Sagan)',
      description: 'Kondisi operasional harian: 7 node Normal, saluran Kali Belik Sagan pada ambang Siaga 3.',
      overrides: {
        'NODE-CODE-01': { waterLevelCm: 94, rateOfRiseCmHr: 6, rainfallMmHr: 12.4, buffering: false, bufferedPackets: 0, latencySec: 1.8 },
        'NODE-SAGA-01': { waterLevelCm: 122, rateOfRiseCmHr: 14, rainfallMmHr: 24.8, buffering: false, bufferedPackets: 0, latencySec: 2.1 },
        'NODE-CODE-02': { waterLevelCm: 88, rateOfRiseCmHr: 4, rainfallMmHr: 10.2, buffering: false, bufferedPackets: 0, latencySec: 1.6 },
        'NODE-CODE-03': { waterLevelCm: 82, rateOfRiseCmHr: 3, rainfallMmHr: 8.6, buffering: false, bufferedPackets: 0, latencySec: 2.0 },
        'NODE-WINO-01': { waterLevelCm: 76, rateOfRiseCmHr: 2, rainfallMmHr: 7.5, buffering: false, bufferedPackets: 0, latencySec: 1.9 },
        'NODE-WINO-02': { waterLevelCm: 84, rateOfRiseCmHr: 5, rainfallMmHr: 11.0, buffering: false, bufferedPackets: 0, latencySec: 2.3 },
        'NODE-GAJA-01': { waterLevelCm: 91, rateOfRiseCmHr: 6, rainfallMmHr: 14.1, buffering: false, bufferedPackets: 0, latencySec: 1.7 },
        'NODE-GAJA-02': { waterLevelCm: 98, rateOfRiseCmHr: 9, rainfallMmHr: 18.5, buffering: false, bufferedPackets: 0, latencySec: 2.2 }
      }
    },
    'code-siaga2': {
      id: 'code-siaga2',
      label: 'Hujan Lebat DAS Code (Siaga 2)',
      description: 'Curah hujan 52 mm/jam di Jetis dan Gondokusuman memicu Siaga 2 di Gondolayu dan Kali Belik Sagan.',
      overrides: {
        'NODE-CODE-01': { waterLevelCm: 198, rateOfRiseCmHr: 34, rainfallMmHr: 52.6, buffering: false, bufferedPackets: 0, latencySec: 2.2 },
        'NODE-SAGA-01': { waterLevelCm: 168, rateOfRiseCmHr: 29, rainfallMmHr: 58.1, buffering: false, bufferedPackets: 0, latencySec: 2.4 },
        'NODE-CODE-02': { waterLevelCm: 152, rateOfRiseCmHr: 22, rainfallMmHr: 41.0, buffering: false, bufferedPackets: 0, latencySec: 2.0 },
        'NODE-CODE-03': { waterLevelCm: 128, rateOfRiseCmHr: 16, rainfallMmHr: 34.5, buffering: false, bufferedPackets: 0, latencySec: 2.1 },
        'NODE-WINO-01': { waterLevelCm: 108, rateOfRiseCmHr: 12, rainfallMmHr: 27.4, buffering: false, bufferedPackets: 0, latencySec: 1.9 },
        'NODE-WINO-02': { waterLevelCm: 118, rateOfRiseCmHr: 15, rainfallMmHr: 31.2, buffering: false, bufferedPackets: 0, latencySec: 2.3 },
        'NODE-GAJA-01': { waterLevelCm: 142, rateOfRiseCmHr: 19, rainfallMmHr: 39.8, buffering: false, bufferedPackets: 0, latencySec: 2.0 },
        'NODE-GAJA-02': { waterLevelCm: 136, rateOfRiseCmHr: 21, rainfallMmHr: 44.2, buffering: false, bufferedPackets: 0, latencySec: 2.5 }
      }
    },
    'ekstrem-siaga1': {
      id: 'ekstrem-siaga1',
      label: 'Hujan Ekstrem (Siaga 1 Awas)',
      description: 'Debit kiriman hulu + hujan >75 mm/jam: Gondolayu dan SAH Kotagede melewati ambang Siaga 1 (Merah).',
      overrides: {
        'NODE-CODE-01': { waterLevelCm: 248, rateOfRiseCmHr: 54, rainfallMmHr: 81.4, buffering: false, bufferedPackets: 0, latencySec: 2.6 },
        'NODE-SAGA-01': { waterLevelCm: 186, rateOfRiseCmHr: 38, rainfallMmHr: 74.0, buffering: false, bufferedPackets: 0, latencySec: 2.7 },
        'NODE-CODE-02': { waterLevelCm: 204, rateOfRiseCmHr: 41, rainfallMmHr: 68.5, buffering: false, bufferedPackets: 0, latencySec: 2.4 },
        'NODE-CODE-03': { waterLevelCm: 164, rateOfRiseCmHr: 28, rainfallMmHr: 56.2, buffering: false, bufferedPackets: 0, latencySec: 2.5 },
        'NODE-WINO-01': { waterLevelCm: 148, rateOfRiseCmHr: 22, rainfallMmHr: 49.0, buffering: false, bufferedPackets: 0, latencySec: 2.2 },
        'NODE-WINO-02': { waterLevelCm: 162, rateOfRiseCmHr: 26, rainfallMmHr: 55.4, buffering: false, bufferedPackets: 0, latencySec: 2.6 },
        'NODE-GAJA-01': { waterLevelCm: 194, rateOfRiseCmHr: 36, rainfallMmHr: 71.2, buffering: false, bufferedPackets: 0, latencySec: 2.3 },
        'NODE-GAJA-02': { waterLevelCm: 214, rateOfRiseCmHr: 44, rainfallMmHr: 78.6, buffering: false, bufferedPackets: 0, latencySec: 2.8 }
      }
    },
    'nbiot-buffering': {
      id: 'nbiot-buffering',
      label: 'Gangguan Sinyal NB-IoT (Local Buffering)',
      description: 'Simulasi mitigasi Risiko #1: 2 node saluran tertutup mengalami blank spot dan mengaktifkan local buffer + retry.',
      overrides: {
        'NODE-CODE-01': { waterLevelCm: 158, rateOfRiseCmHr: 20, rainfallMmHr: 36.2, buffering: false, bufferedPackets: 0, latencySec: 2.4 },
        'NODE-SAGA-01': { waterLevelCm: 164, rateOfRiseCmHr: 24, rainfallMmHr: 42.0, buffering: true, bufferedPackets: 7, latencySec: null },
        'NODE-CODE-02': { waterLevelCm: 118, rateOfRiseCmHr: 12, rainfallMmHr: 28.5, buffering: false, bufferedPackets: 0, latencySec: 2.2 },
        'NODE-CODE-03': { waterLevelCm: 102, rateOfRiseCmHr: 9, rainfallMmHr: 21.0, buffering: false, bufferedPackets: 0, latencySec: 2.1 },
        'NODE-WINO-01': { waterLevelCm: 95, rateOfRiseCmHr: 8, rainfallMmHr: 19.4, buffering: false, bufferedPackets: 0, latencySec: 2.0 },
        'NODE-WINO-02': { waterLevelCm: 112, rateOfRiseCmHr: 11, rainfallMmHr: 25.1, buffering: false, bufferedPackets: 0, latencySec: 2.5 },
        'NODE-GAJA-01': { waterLevelCm: 124, rateOfRiseCmHr: 14, rainfallMmHr: 30.8, buffering: false, bufferedPackets: 0, latencySec: 2.1 },
        'NODE-GAJA-02': { waterLevelCm: 138, rateOfRiseCmHr: 18, rainfallMmHr: 38.4, buffering: true, bufferedPackets: 5, latencySec: null }
      }
    }
  };

  // Foto kondisi nyata untuk laporan warga (DB D3 & Mobile EWS App)
  const REPORT_PHOTOS = {
    genangan: {
      src: './assets/genangan%20air%20dijalan.jpeg',
      caption: 'Dokumentasi lapangan: genangan air di jalan perkotaan'
    },
    tersumbat: {
      src: './assets/saluran%20tersumbat%20sampah.jpg',
      caption: 'Dokumentasi lapangan: saluran drainase tersumbat sampah'
    },
    sedimentasi: {
      src: './assets/sedimentasi%20pendangkalan.webp',
      caption: 'Dokumentasi lapangan: sedimentasi dan pendangkalan saluran'
    }
  };

  // Daftar tiket awal pada DB D3 (pelapor teranonimisasi sesuai UU PDP No. 27/2022)
  const INITIAL_TICKETS = [
    {
      id: 'TKT-YOG-204',
      createdAt: 'Hari ini, 17:42 WIB',
      reporterAnon: 'Warga Teranonimisasi (#PEL-204, UU PDP)',
      category: 'Saluran Tersumbat Sampah',
      locationName: 'Jl. Prof. Dr. Yohanes, Sagan (Gondokusuman)',
      nearestNodeId: 'NODE-SAGA-01',
      lat: -7.7824,
      lng: 110.3772,
      description: 'Grill inlet saluran air hujan tertutup tumpukan ranting dan plastik pascahujan, air mulai menggenang di tepi jalan sekitar 12 cm.',
      status: 'Menunggu Validasi',
      assignedUnit: 'Belum ditugaskan',
      scheduledDate: '-',
      photoPreset: 'tersumbat',
      photoDataUrl: null,
      notes: 'Menunggu verifikasi operator BPBD melalui peta GIS dan CCTV Simpang Sagan.'
    },
    {
      id: 'TKT-YOG-203',
      createdAt: 'Hari ini, 16:15 WIB',
      reporterAnon: 'Warga Teranonimisasi (#PEL-203, UU PDP)',
      category: 'Sedimentasi / Pendangkalan',
      locationName: 'Koridor SAH Kotagede, Kemantren Kotagede',
      nearestNodeId: 'NODE-GAJA-02',
      lat: -7.8254,
      lng: 110.3965,
      description: 'Endapan pasir dan lumpur menumpuk di bak kontrol saluran air hujan sehingga aliran menuju Kali Gajahwong melambat.',
      status: 'Ditugaskan DPUPKP',
      assignedUnit: 'Tim Pemeliharaan Drainase Wilayah Timur (DPUPKP)',
      scheduledDate: 'Besok, 08:30 WIB',
      photoPreset: 'sedimentasi',
      photoDataUrl: null,
      notes: 'Tervalidasi via CCTV CAM-DISKOM-05. Dijadwalkan pengerukan sedimentasi dan pembersihan bak kontrol.'
    },
    {
      id: 'TKT-YOG-202',
      createdAt: 'Kemarin, 19:20 WIB',
      reporterAnon: 'Relawan Kemantren (#REL-018, UU PDP)',
      category: 'Genangan Jalan',
      locationName: 'Bantaran Sayidan, Gondomanan',
      nearestNodeId: 'NODE-CODE-02',
      lat: -7.8024,
      lng: 110.3688,
      description: 'Genangan lokal setinggi 15 cm di gang permukiman bantaran DAS Code akibat saluran sekunder meluap sementara.',
      status: 'Selesai',
      assignedUnit: 'Tim Reaksi Cepat BPBD & DPUPKP',
      scheduledDate: 'Selesai kemarin, 21:05 WIB',
      photoPreset: 'genangan',
      photoDataUrl: null,
      notes: 'Sumbatan pada gorong-gorong keluaran telah dibersihkan dan aliran kembali normal.'
    }
  ];

  // Jadwal inventarisasi & pemeliharaan drainase DPUPKP
  const INITIAL_MAINTENANCE = [
    {
      id: 'MNT-DPUPKP-11',
      asset: 'Saluran Air Hujan (SAH) Kotagede Segmen B',
      das: 'DAS Gajahwong',
      activity: 'Pengerukan sedimentasi & pembersihan grill inlet',
      unit: 'DPUPKP Bidang Drainase',
      schedule: 'Besok, 08:30 WIB',
      status: 'Terjadwal'
    },
    {
      id: 'MNT-DPUPKP-12',
      asset: 'Node Sensor NODE-CODE-01 (Jembatan Gondolayu)',
      das: 'DAS Code',
      activity: 'Kalibrasi rutin VEGAPULS 21 & pembersihan rain gauge',
      unit: 'Teknisi Lapangan BPBD / Diskominfo',
      schedule: 'Jumat, 09:00 WIB',
      status: 'Terjadwal'
    },
    {
      id: 'MNT-DPUPKP-13',
      asset: 'Saluran Kali Belik Koridor Sagan',
      das: 'Saluran Perkotaan',
      activity: 'Normalisasi penampang & inspeksi penutup saluran',
      unit: 'DPUPKP & DLH Kota Yogyakarta',
      schedule: 'Senin depan, 08:00 WIB',
      status: 'Dalam Antrean'
    }
  ];

  const CITIZEN_LOCATIONS = [
    { id: 'loc-code-jetis', name: 'Bantaran Code, Gondolayu (Jetis)', lat: -7.7834, lng: 110.3690, nodeId: 'NODE-CODE-01', distMeter: 110 },
    { id: 'loc-sagan', name: 'Kawasan Sagan, Gondokusuman', lat: -7.7819, lng: 110.3792, nodeId: 'NODE-SAGA-01', distMeter: 85 },
    { id: 'loc-sayidan', name: 'Permukiman Sayidan, Gondomanan', lat: -7.8015, lng: 110.3710, nodeId: 'NODE-CODE-02', distMeter: 95 },
    { id: 'loc-kotagede', name: 'Koridor SAH Kotagede', lat: -7.8261, lng: 110.3986, nodeId: 'NODE-GAJA-02', distMeter: 120 },
    { id: 'loc-winongo', name: 'Serangan, Ngampilan (DAS Winongo)', lat: -7.8018, lng: 110.3545, nodeId: 'NODE-WINO-01', distMeter: 130 }
  ];

  return {
    YOGYA_CENTER,
    CCTV_FEEDS,
    REPORT_PHOTOS,
    RIVER_CORRIDORS,
    STATUS_META,
    INITIAL_NODES,
    SCENARIOS,
    INITIAL_TICKETS,
    INITIAL_MAINTENANCE,
    CITIZEN_LOCATIONS
  };
})();
