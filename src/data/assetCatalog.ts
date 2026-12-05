import {
  BuildingCategory,
  BuildingStyle,
  CharacterActionState,
  CharacterBehaviorRule,
  CustomCharacterRole,
  EnemyKind,
  PropType,
  RtsUnitRole,
} from '../types/game';
import type { HeroSpriteKind } from '../engine/SpriteSheetLoader';

export interface CharacterCatalogEntry {
  id: string;
  name: string;
  group: 'Hero' | 'RTS Squad' | 'Living Villagers' | 'Wild Threats';
  roleLabel: string;
  summary: string;
  spriteSource:
    | { type: 'sheet'; kind: HeroSpriteKind }
    | { type: 'enemy'; kind: EnemyKind };
  placeableRole?: RtsUnitRole;
  actions: CharacterBehaviorRule[];
  torchRadius?: string;
}

export interface BuildingCatalogEntry {
  key: string;
  name: string;
  region: string;
  category: BuildingCategory;
  defaultStyle: BuildingStyle;
  defaultW: number;
  defaultH: number;
  description: string;
}

export interface PropCatalogEntry {
  type: PropType;
  name: string;
  group: 'Trees & Canopy' | 'Flora & Paths' | 'Village & Market' | 'Resources & Lighting';
  description: string;
  treeType?: 'tree_oak' | 'tree_pine' | 'tree_palm' | 'thorn_tree';
}

export const DEFAULT_CHARACTER_ROLE_PRESETS: Record<
  CustomCharacterRole,
  { label: string; summary: string; carryTorchInFog: boolean; rules: CharacterBehaviorRule[] }
> = {
  farmer: {
    label: 'Petani / Ladang',
    summary: 'Menggarap ladang & sawah terdekat, berjalan di jalan setapak desa, dan beristirahat di perumahan.',
    carryTorchInFog: false,
    rules: [
      {
        action: 'idle',
        label: 'Idle / Istirahat',
        triggerCondition: 'Berdiri tenang saat menunggu giliran atau selesai panen.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Berjalan / Patroli Lahan',
        triggerCondition: 'Berjalan antar petak ladang, sawah, dan rumah warga.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Bekerja / Menggarap Sawah',
        triggerCondition: 'Otomatis mencangkul & merawat tanaman saat tiba di Ladang atau Sawah.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Bela Diri',
        triggerCondition: 'Mengayunkan alat saat musuh mendekat dalam radius 48px.',
        enabled: false,
      },
    ],
  },
  merchant: {
    label: 'Pedagang / Niaga',
    summary: 'Hilang-timbul mengantar barang antara Pasar, Balai Umum, dan Perumahan sepanjang jalan utama.',
    carryTorchInFog: true,
    rules: [
      {
        action: 'idle',
        label: 'Idle / Menjaga Lapak',
        triggerCondition: 'Berhenti sejenak di area Pasar atau Fasilitas Umum.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Berjalan / Antar Barang',
        triggerCondition: 'Aktif berjalan mengikuti jalan antar Pasar, Balai, dan rumah.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Berdagang / Menata Barang',
        triggerCondition: 'Melakukan animasi merapikan dagangan ketika tiba di dekat Pasar.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Mengusir Gangguan',
        triggerCondition: 'Menjaga barang jika ada ancaman musuh tepat di depan lapak.',
        enabled: false,
      },
    ],
  },
  guard: {
    label: 'Penjaga / Ksatria',
    summary: 'Berpatroli menjaga batas administratif dan menyerang musuh liar yang mendekati warga.',
    carryTorchInFog: true,
    rules: [
      {
        action: 'idle',
        label: 'Siaga / Jaga Pos',
        triggerCondition: 'Berdiri waspada di persimpangan atau pos jaga saat situasi aman.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Patroli Batas Wilayah',
        triggerCondition: 'Berjalan patroli menyusuri jalan, bangunan umum, dan batas desa.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Inspeksi / Periksa Area',
        triggerCondition: 'Memeriksa pos jaga atau lentera jalan saat malam hari.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Menyerang / Bertarung',
        triggerCondition: 'Otomatis mengejar dan menyerang musuh (Raider/Slime/Automaton) dalam jarak 140px.',
        enabled: true,
      },
    ],
  },
  scout: {
    label: 'Pengintai / Penjelajah',
    summary: 'Bergerak cepat dengan obor menerangi kabut gelap di luar batas administratif wilayah.',
    carryTorchInFog: true,
    rules: [
      {
        action: 'idle',
        label: 'Mengamati Sekitar',
        triggerCondition: 'Berhenti sebentar membaca arah angin dan memantau batas luar.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Berlari / Menjelajah Cepat',
        triggerCondition: 'Bergerak lebih cepat melintasi jalan setapak hingga luar batas wilayah.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Memetakan Medan',
        triggerCondition: 'Mengumpulkan catatan medan di dekat pepohonan atau perbatasan.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Serangan Cepat',
        triggerCondition: 'Menyerang musuh di luar perbatasan yang masuk jangkauan obor.',
        enabled: true,
      },
    ],
  },
  citizen: {
    label: 'Warga Desa',
    summary: 'Menghidupkan suasana desa dengan berkunjung ke fasilitas umum, tempat ibadah, dan taman.',
    carryTorchInFog: false,
    rules: [
      {
        action: 'idle',
        label: 'Bersantai / Mengobrol',
        triggerCondition: 'Berhenti di taman, alun-alun, atau halaman rumah.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Berjalan Santai',
        triggerCondition: 'Berjalan kaki antar rumah, tempat ibadah, dan taman.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Aktivitas Harian',
        triggerCondition: 'Membersihkan halaman atau beraktivitas saat tiba di tujuan.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Menghindar / Bertahan',
        triggerCondition: 'Nonaktif secara default agar warga tetap damai.',
        enabled: false,
      },
    ],
  },
};

export const CHARACTER_CATALOG: CharacterCatalogEntry[] = [
  {
    id: 'hero_herbalist',
    name: 'Commander (Herbalist)',
    group: 'Hero',
    roleLabel: 'Playable Hero · Pembawa Obor',
    summary: 'Karakter utama yang dikendalikan pemain. Membawa obor penembus kabut gelap di luar batas wilayah.',
    spriteSource: { type: 'sheet', kind: 'herbalist' },
    torchRadius: '150px cahaya obor penuh menembus kabut luar',
    actions: [
      {
        action: 'idle',
        label: 'Idle (Siaga)',
        triggerCondition: 'Saat tidak ada input WASD / Arrow keys.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Jalan & Lari (Shift)',
        triggerCondition: 'WASD / Arrow bergerak; tahan Shift untuk sprint (+45% kecepatan, memakai stamina).',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Panen & Tebang',
        triggerCondition: 'Tekan Space atau klik di dekat pohon, batu, bijih besi, atau semak.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Tebas & Serang',
        triggerCondition: 'Tekan Space atau klik kiri mengarah ke musuh dalam jangkauan 52px.',
        enabled: true,
      },
    ],
  },
  {
    id: 'unit_worker',
    name: 'RTS Gatherer Worker',
    group: 'RTS Squad',
    roleLabel: 'Unit RTS · Pekerja Sumber Daya',
    summary: 'Unit pekerja yang menebang kayu, menambang batu/kristal, dan berkeliling membantu desa saat idle.',
    spriteSource: { type: 'sheet', kind: 'worker' },
    placeableRole: 'worker',
    actions: [
      {
        action: 'idle',
        label: 'Idle & Keliling Desa',
        triggerCondition: 'Jika tidak diberi perintah, pekerja berjalan singkat di sekitar sumber daya.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Berjalan ke Target',
        triggerCondition: 'Saat diberi perintah Move (Klik Kanan) atau menuju pohon/tambang terdekat.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Menebang & Menambang',
        triggerCondition: 'Saat mode Harvest aktif dan pekerja berada dalam jarak 24px dari prop alam.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Ayunan Alat Kerja',
        triggerCondition: 'Menghantam node kayu/batu untuk menghasilkan Wood, Stone, dan Iron.',
        enabled: true,
      },
    ],
  },
  {
    id: 'unit_scout',
    name: 'RTS Pathfinder Scout',
    group: 'RTS Squad',
    roleLabel: 'Unit RTS · Pengintai Cepat',
    summary: 'Unit berkecepatan tinggi dengan lentera obor kecil yang mampu mengawal hero menembus kabut.',
    spriteSource: { type: 'sheet', kind: 'noble' },
    placeableRole: 'scout',
    torchRadius: '78px cahaya lentera pembuka kabut',
    actions: [
      {
        action: 'idle',
        label: 'Siaga & Patroli Ringan',
        triggerCondition: 'Berjaga di sekitar Hero ketika tidak ada perintah aktif.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Berlari Cepat',
        triggerCondition: 'Kecepatan 115px/s menuju titik klik kanan atau mengejar target.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Pindai Medan',
        triggerCondition: 'Membuka visibilitas obor di area kabut luar batas wilayah.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Serang Ancaman',
        triggerCondition: 'Menyerang otomatis musuh dalam radius 88px.',
        enabled: true,
      },
    ],
  },
  {
    id: 'unit_knight',
    name: 'RTS Vanguard Knight',
    group: 'RTS Squad',
    roleLabel: 'Unit RTS · Ksatria Pelindung',
    summary: 'Unit pertahanan garis depan dengan HP tinggi (140) dan serangan jarak dekat kuat.',
    spriteSource: { type: 'sheet', kind: 'mage' },
    placeableRole: 'knight',
    actions: [
      {
        action: 'idle',
        label: 'Siaga Formasi',
        triggerCondition: 'Berjaga dalam formasi Guard di sekitar Hero.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Maju Menyerbu',
        triggerCondition: 'Bergerak mendekati musuh yang terdeteksi dalam radius 88px.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Kawal Benteng',
        triggerCondition: 'Bertahan di sekitar bangunan Outpost/Barracks saat patroli.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Serangan Berat (22 DMG)',
        triggerCondition: 'Menghantam musuh tiap 0.85s saat jarak <= 22px.',
        enabled: true,
      },
    ],
  },
  {
    id: 'unit_archer',
    name: 'RTS Ranger Archer',
    group: 'RTS Squad',
    roleLabel: 'Unit RTS · Pemanah Jarak Jauh',
    summary: 'Menjaga jarak aman (95px) sambil menembaki musuh dari kejauhan hingga 140px.',
    spriteSource: { type: 'sheet', kind: 'herbalist' },
    placeableRole: 'archer',
    actions: [
      {
        action: 'idle',
        label: 'Membidik Area',
        triggerCondition: 'Siaga mengawasi perimeter saat tidak ada musuh.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Reposisi Jarak Aman',
        triggerCondition: 'Mendekat hingga batas 95px dari target musuh.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Siapkan Anak Panah',
        triggerCondition: 'Saat mode Guard mengikuti Hero dari belakang.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Tembakan Jarak Jauh (140px)',
        triggerCondition: 'Menyerang musuh dalam jangkauan 140px tanpa harus kontak fisik.',
        enabled: true,
      },
    ],
  },
  {
    id: 'npc_farmer',
    name: 'Petani Desa (Farmer)',
    group: 'Living Villagers',
    roleLabel: 'NPC Otonom · Sawah & Ladang',
    summary: 'Bekerja aktif di area Ladang dan Sawah agar zona pertanian desa terlihat hidup sepanjang hari.',
    spriteSource: { type: 'sheet', kind: 'worker' },
    actions: [
      {
        action: 'idle',
        label: 'Bernapas / Mengelap Keringat',
        triggerCondition: 'Jeda singkat jika jalur terhalang bangunan atau air.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Berpindah Petak Sawah',
        triggerCondition: 'Berjalan mencari petak Ladang/Sawah baru setelah timer kerja selesai.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Menggarap Lahan',
        triggerCondition: 'Animasi kerja aktif selama 2.4–5.2 detik ketika tiba di petak Farmland/Paddy.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Nonaktif (Damai)',
        triggerCondition: 'Petani fokus mengolah lahan dan tidak menyerang.',
        enabled: false,
      },
    ],
  },
  {
    id: 'npc_merchant',
    name: 'Pedagang & Gerobak (Merchant & Cart)',
    group: 'Living Villagers',
    roleLabel: 'NPC Otonom · Niaga & Trafik Jalan',
    summary: 'Mengisi lalu lintas jalan utama serta lalu-lalang membawa dagangan antar Pasar dan Balai Umum.',
    spriteSource: { type: 'sheet', kind: 'noble' },
    torchRadius: 'Lentera gerobak menyala saat senja & malam',
    actions: [
      {
        action: 'idle',
        label: 'Berhenti di Lapak',
        triggerCondition: 'Berhenti 1.6–4 detik saat tiba di Pasar atau bangunan umum.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Lalu-Lalang Jalan Utama',
        triggerCondition: 'Mengikuti waypoints jalan (trafficRoutes) bolak-balik sesuai kepadatan trafik.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Bongkar Muat Barang',
        triggerCondition: 'Menata barang saat singgah di area pasar.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Nonaktif (Damai)',
        triggerCondition: 'Pedagang fokus menjaga arus niaga.',
        enabled: false,
      },
    ],
  },
  {
    id: 'npc_worshipper',
    name: 'Peziarah & Warga Ibadah',
    group: 'Living Villagers',
    roleLabel: 'NPC Otonom · Tempat Ibadah & Perumahan',
    summary: 'Berjalan antar kawasan perumahan dan tempat ibadah (Masjid, Pura, Gereja) di dalam desa.',
    spriteSource: { type: 'sheet', kind: 'mage' },
    actions: [
      {
        action: 'idle',
        label: 'Beribadah / Tenang',
        triggerCondition: 'Berhenti tenang di halaman tempat ibadah atau perumahan.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Berjalan Antar Bangunan',
        triggerCondition: 'Menuju target bangunan berkategori Worship atau Housing.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Merawat Halaman',
        triggerCondition: 'Beraktivitas ringan saat singgah di kompleks ibadah.',
        enabled: false,
      },
      {
        action: 'attack',
        label: 'Nonaktif (Damai)',
        triggerCondition: 'Warga sipil tidak melakukan aksi tempur.',
        enabled: false,
      },
    ],
  },
  {
    id: 'enemy_raider',
    name: 'Outland Raider',
    group: 'Wild Threats',
    roleLabel: 'Musuh Liar · Patroli Luar Desa',
    summary: 'Berpatroli di pinggiran peta dan menyerang Hero atau unit jika memasuki jarak deteksi.',
    spriteSource: { type: 'enemy', kind: 'raider' },
    actions: [
      {
        action: 'idle',
        label: 'Jaga Titik Patroli',
        triggerCondition: 'Menunggu di titik patroli asal saat Hero berada di luar radius 170px.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Mengejar Target (74px/s)',
        triggerCondition: 'Otomatis mengejar Hero ketika jarak < 170px.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Telegraf Serangan (0.42s)',
        triggerCondition: 'Memunculkan cincin peringatan merah sebelum memukul.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Serang Dekat (10 DMG)',
        triggerCondition: 'Menyerang setiap 1.4s bila jarak <= 24px.',
        enabled: true,
      },
    ],
  },
  {
    id: 'enemy_slime',
    name: 'Moss Slime',
    group: 'Wild Threats',
    roleLabel: 'Makhluk Liar · Rawa & Hutan',
    summary: 'Makhluk kenyal yang melompat lambat dan menyerang dengan telegraf jelas.',
    spriteSource: { type: 'enemy', kind: 'slime' },
    actions: [
      {
        action: 'idle',
        label: 'Berdenyut di Rumput',
        triggerCondition: 'Diam beranimasi di area asal saat tidak ada penyusup.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Melompat Mendekat (58px/s)',
        triggerCondition: 'Mengejar Hero dalam radius 170px.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Ancang-Ancang Lunge',
        triggerCondition: 'Cincin telegraf 0.42s sebelum menerjang.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Benturan Lendir',
        triggerCondition: 'Memberi 10 damage bila Hero gagal menghindar dalam 24px.',
        enabled: true,
      },
    ],
  },
  {
    id: 'enemy_automaton',
    name: 'Stone Automaton',
    group: 'Wild Threats',
    roleLabel: 'Konstruk Kuno · Reruntuhan',
    summary: 'Penjaga batu kuno dengan pola serangan telegraf lambat dan langkah mantap.',
    spriteSource: { type: 'enemy', kind: 'automaton' },
    actions: [
      {
        action: 'idle',
        label: 'Aktif Siaga',
        triggerCondition: 'Menjaga pos asal sampai target mendekat < 170px.',
        enabled: true,
      },
      {
        action: 'walk',
        label: 'Berjalan Berat (74px/s)',
        triggerCondition: 'Menutup jarak menuju Hero saat terpicu.',
        enabled: true,
      },
      {
        action: 'work',
        label: 'Isi Daya Hantaman',
        triggerCondition: 'Cincin telegraf menyala sebelum pukulan turun.',
        enabled: true,
      },
      {
        action: 'attack',
        label: 'Hantaman Batu',
        triggerCondition: 'Menyerang pada jarak <= 24px dengan cooldown 1.4s.',
        enabled: true,
      },
    ],
  },
];

export const BUILDING_CATALOG: BuildingCatalogEntry[] = [
  // Perumahan
  { key: 'rumah_gadang_smoke', name: 'Rumah Gadang Asap', region: 'Sumatra Barat', category: 'housing', defaultStyle: 'house', defaultW: 4, defaultH: 3, description: 'Rumah adat atap gonjong dengan kepulan asap dapur hangat.' },
  { key: 'rumah_gadang_hearth', name: 'Rumah Gadang Tungku', region: 'Sumatra Barat', category: 'housing', defaultStyle: 'apartment', defaultW: 4, defaultH: 3, description: 'Hunian keluarga besar dengan tungku dan ukiran kayu.' },
  { key: 'joglo_classic', name: 'Rumah Joglo Klasik', region: 'Jawa Tengah', category: 'housing', defaultStyle: 'house', defaultW: 3, defaultH: 3, description: 'Hunian tradisional Jawa beratap limasan hangat.' },
  { key: 'joglo_jawa', name: 'Joglo Jawa', region: 'Jawa', category: 'housing', defaultStyle: 'house', defaultW: 3, defaultH: 3, description: 'Rumah pendopo keluarga berhalaman rapi.' },
  { key: 'limas_jawa', name: 'Rumah Limas Jawa', region: 'Jawa', category: 'housing', defaultStyle: 'apartment', defaultW: 3, defaultH: 3, description: 'Hunian warga dengan atap limas berlapis.' },
  { key: 'tongkonan_classic', name: 'Tongkonan Klasik', region: 'Toraja', category: 'housing', defaultStyle: 'house', defaultW: 3, defaultH: 3, description: 'Rumah adat beratap perahu melengkung.' },
  { key: 'sasak_bale_tani', name: 'Bale Tani Sasak', region: 'Lombok / NTB', category: 'housing', defaultStyle: 'house', defaultW: 3, defaultH: 3, description: 'Rumah adat Sasak berdinding anyaman bambu dan atap alang.' },
  { key: 'bolon_batak', name: 'Rumah Bolon Batak', region: 'Sumatra Utara', category: 'housing', defaultStyle: 'house', defaultW: 3, defaultH: 3, description: 'Rumah panggung khas Batak berukir gorga.' },
  { key: 'panggung_bugis', name: 'Rumah Panggung Bugis', region: 'Sulawesi Selatan', category: 'housing', defaultStyle: 'house', defaultW: 3, defaultH: 3, description: 'Rumah panggung kayu yang sejuk dan tinggi.' },
  { key: 'honai_dani', name: 'Honai Dani', region: 'Papua', category: 'housing', defaultStyle: 'house', defaultW: 2, defaultH: 2, description: 'Hunian bundar beratap jerami hangat khas pegunungan.' },
  { key: 'rumah_nelayan_canoe', name: 'Rumah Nelayan Pesisir', region: 'Nusantara', category: 'housing', defaultStyle: 'house', defaultW: 3, defaultH: 3, description: 'Pondok tepi air lengkap dengan perahu kayu.' },

  // Pasar
  { key: 'pasar_pavilion', name: 'Pavilion Pasar Rakyat', region: 'Nusantara', category: 'market', defaultStyle: 'commercial', defaultW: 4, defaultH: 3, description: 'Pusat jual beli hasil tani dan kerajinan desa.' },
  { key: 'warung_jamu_kopi', name: 'Warung Jamu & Kopi', region: 'Nusantara', category: 'market', defaultStyle: 'commercial', defaultW: 3, defaultH: 3, description: 'Kedai singgah warga dan pedagang musafir.' },
  { key: 'melayu_sambas', name: 'Kedai Melayu Sambas', region: 'Kalimantan Barat', category: 'market', defaultStyle: 'commercial', defaultW: 3, defaultH: 3, description: 'Bangunan niaga beranda luas untuk transaksi barang.' },

  // Fasilitas Umum
  { key: 'pendopo_joglo_tables', name: 'Balai Pendopo Desa', region: 'Jawa', category: 'public', defaultStyle: 'civic', defaultW: 4, defaultH: 3, description: 'Balai musyawarah warga dengan meja jamuan terbuka.' },
  { key: 'pendopo_gamelan', name: 'Pendopo Seni & Balai', region: 'Jawa / Bali', category: 'public', defaultStyle: 'civic', defaultW: 4, defaultH: 3, description: 'Balai budaya tempat berkumpulnya warga desa.' },
  { key: 'pendopo_well', name: 'Pendopo Sumur Umum', region: 'Nusantara', category: 'public', defaultStyle: 'civic', defaultW: 3, defaultH: 3, description: 'Fasilitas air bersih dan titik temu lingkungan.' },
  { key: 'bale_bali', name: 'Bale Banjar Bali', region: 'Bali', category: 'public', defaultStyle: 'civic', defaultW: 3, defaultH: 3, description: 'Balai pertemuan adat dan kegiatan masyarakat.' },
  { key: 'dalam_loka_sumbawa', name: 'Istana Dalam Loka', region: 'Sumbawa / NTB', category: 'public', defaultStyle: 'civic', defaultW: 4, defaultH: 3, description: 'Balai agung bertiang kayu bersejarah.' },
  { key: 'bubungan_tinggi_banjar', name: 'Balai Bubungan Tinggi', region: 'Kalimantan Selatan', category: 'public', defaultStyle: 'civic', defaultW: 4, defaultH: 3, description: 'Gedung pelayanan utama berbubungan tinggi.' },

  // Tempat Ibadah
  { key: 'masjid_nusantara', name: 'Masjid Nusantara', region: 'Nusantara', category: 'worship', defaultStyle: 'civic', defaultW: 4, defaultH: 4, description: 'Masjid beratap tumpang khas Nusantara untuk ibadah warga.' },
  { key: 'gereja_desa', name: 'Gereja Desa', region: 'Nusantara', category: 'worship', defaultStyle: 'civic', defaultW: 3, defaultH: 3, description: 'Tempat ibadah berlonceng untuk warga desa.' },
  { key: 'bale_banjar_pura', name: 'Pura & Bale Ibadah', region: 'Bali', category: 'worship', defaultStyle: 'civic', defaultW: 3, defaultH: 3, description: 'Kawasan suci dengan gerbang candi bentar.' },
  { key: 'pura_meru_tier', name: 'Pura Meru Bertingkat', region: 'Bali / Lombok', category: 'worship', defaultStyle: 'tower', defaultW: 3, defaultH: 3, description: 'Menara atap tumpang sakral yang megah.' },
  { key: 'bale_padmasana', name: 'Padmasana Desa', region: 'Bali', category: 'worship', defaultStyle: 'beacon', defaultW: 3, defaultH: 3, description: 'Altar terbuka untuk persembahyangan bersama.' },

  // Industri & Lumbung
  { key: 'lumbung_single', name: 'Lumbung Padi Tunggal', region: 'Nusantara', category: 'industry', defaultStyle: 'warehouse', defaultW: 3, defaultH: 3, description: 'Gudang penyimpanan hasil panen sawah dan ladang.' },
  { key: 'lumbung_cluster', name: 'Kompleks Lumbung', region: 'Lombok / Bali', category: 'industry', defaultStyle: 'warehouse', defaultW: 4, defaultH: 3, description: 'Gugusan lumbung untuk stok pangan dan kayu.' },
  { key: 'lumbung_bali', name: 'Jineng / Lumbung Bali', region: 'Bali', category: 'industry', defaultStyle: 'lumber_mill', defaultW: 3, defaultH: 3, description: 'Lumbung bertiang tinggi untuk hasil kebun & kayu.' },
  { key: 'bale_tani_tools', name: 'Bengkel & Lumbung Tani', region: 'Nusantara', category: 'industry', defaultStyle: 'forge', defaultW: 3, defaultH: 3, description: 'Tempat menempa perkakas tani dan mengolah bahan.' },
  { key: 'istana_panggung', name: 'Pos Jaga Panggung', region: 'Nusantara', category: 'industry', defaultStyle: 'outpost', defaultW: 4, defaultH: 3, description: 'Pos komando untuk melatih dan mengatur pasukan.' },
  { key: 'betang_shields', name: 'Barak Rumah Betang', region: 'Kalimantan', category: 'industry', defaultStyle: 'barracks', defaultW: 4, defaultH: 3, description: 'Markas panjang penjaga dan ksatria desa.' },
];

export const PROP_CATALOG: PropCatalogEntry[] = [
  { type: 'tree_oak', name: 'Oak & Fruit Tree', group: 'Trees & Canopy', description: 'Pohon rindang tropis/temperate penghasil kayu & buah.', treeType: 'tree_oak' },
  { type: 'tree_pine', name: 'Pine Tree', group: 'Trees & Canopy', description: 'Pohon cemara tinggi untuk kawasan hutan dan perbukitan.', treeType: 'tree_pine' },
  { type: 'tree_palm', name: 'Palm Tree', group: 'Trees & Canopy', description: 'Pohon kelapa & palem pesisir atau sawah.', treeType: 'tree_palm' },
  { type: 'thorn_tree', name: 'Gnarled Ancient Tree', group: 'Trees & Canopy', description: 'Pohon tua berakar kokoh di pinggiran hutan.', treeType: 'thorn_tree' },
  { type: 'bush', name: 'Berry Bush', group: 'Flora & Paths', description: 'Semak berbunga dan buah liar yang dapat dipanen.', },
  { type: 'wildflower', name: 'Wildflowers', group: 'Flora & Paths', description: 'Hamparan bunga liar warna-warni yang bergoyang tertiup angin.' },
  { type: 'stepping_stone', name: 'Stepping Stone', group: 'Flora & Paths', description: 'Batu pijakan alami di halaman rumah dan jalan setapak.' },
  { type: 'fence', name: 'Garden Fence', group: 'Flora & Paths', description: 'Pagar kayu pembatas pekarangan dan kebun.' },
  { type: 'market_stall', name: 'Market Stall', group: 'Village & Market', description: 'Tenda lapak pasar tempat pedagang berhenti.' },
  { type: 'vendor_counter', name: 'Herb Vendor', group: 'Village & Market', description: 'Penjual ramuan & rempah animasi di lapak kayu.' },
  { type: 'fountain', name: 'Public Well', group: 'Village & Market', description: 'Sumur batu berair jernih dengan riak animasi.' },
  { type: 'barrel', name: 'Produce Barrel', group: 'Village & Market', description: 'Tong kayu penyimpanan bahan pangan.' },
  { type: 'crate', name: 'Cargo Crate', group: 'Village & Market', description: 'Peti logistik di dekat pasar dan lumbung.' },
  { type: 'bench', name: 'Park Bench', group: 'Village & Market', description: 'Bangku kayu untuk taman dan alun-alun.' },
  { type: 'streetlamp', name: 'Iron Lamp', group: 'Resources & Lighting', description: 'Lampu jalan besi yang memancarkan cahaya hangat di malam/kabut.' },
  { type: 'campfire', name: 'Campfire', group: 'Resources & Lighting', description: 'Api unggun hangat penembus kabut yang memulihkan HP Hero.' },
  { type: 'iron_ore', name: 'Iron Ore Vein', group: 'Resources & Lighting', description: 'Bongkahan bijih besi untuk ditambang.' },
  { type: 'crystal_node', name: 'Crystal Node', group: 'Resources & Lighting', description: 'Kristal bercahaya sumber energi & senjata tingkat tinggi.' },
  { type: 'rock', name: 'Field Boulder', group: 'Resources & Lighting', description: 'Batu alam penghasil material konstruksi.' },
];

export const CHARACTER_ACTION_BADGE_META: Record<
  CharacterActionState,
  { title: string; colorClass: string }
> = {
  idle: { title: 'Idle', colorClass: 'text-slate-200 border-slate-600 bg-slate-800/80' },
  walk: { title: 'Walk / Run', colorClass: 'text-sky-300 border-sky-500/40 bg-sky-950/50' },
  work: { title: 'Work / Harvest', colorClass: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/50' },
  attack: { title: 'Attack / Defend', colorClass: 'text-rose-300 border-rose-500/40 bg-rose-950/50' },
};
