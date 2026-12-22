export type MobilePlatform = 'android' | 'ios';
export type PlatformFilter = 'all' | MobilePlatform;
export type DeliverableStatus = 'planned' | 'in_progress' | 'done';

export interface LocalizedText {
  tr: string;
  en: string;
}

export interface AgentDeliverable {
  id: string;
  title: LocalizedText;
  phaseId: string;
  defaultStatus: DeliverableStatus;
}

export interface MobileAgentSpec {
  id: string;
  code: string;
  platform: MobilePlatform;
  name: LocalizedText;
  role: LocalizedText;
  specialty: LocalizedText;
  mission: LocalizedText;
  techStack: string[];
  mappedWebModules: string[];
  kpiTargets: LocalizedText[];
  riskMitigation: LocalizedText;
  deliverables: AgentDeliverable[];
}

export interface RoadmapPhase {
  id: string;
  order: number;
  weeks: string;
  title: LocalizedText;
  objective: LocalizedText;
  exitGate: LocalizedText;
  leadAgentCodes: string[];
}

export interface ArchitectureParityRow {
  id: string;
  subsystem: LocalizedText;
  webCurrent: string;
  androidTarget: string;
  iosTarget: string;
  sharedContract: LocalizedText;
}

export interface DeviceTierBudget {
  id: string;
  platform: MobilePlatform;
  tier: LocalizedText;
  referenceDevice: string;
  fpsTarget: string;
  renderScale: string;
  drawCallsMax: string;
  ramBudgetMb: string;
  thermalCap: string;
}

export interface StoreChecklistItem {
  id: string;
  store: 'google_play' | 'app_store';
  category: LocalizedText;
  title: LocalizedText;
  detail: LocalizedText;
  ownerAgentCode: string;
  mandatory: boolean;
  defaultChecked?: boolean;
}

export interface TouchControlSpec {
  id: string;
  label: LocalizedText;
  shortLabel: LocalizedText;
  zone: 'left' | 'right' | 'top' | 'center';
  gesture: LocalizedText;
  twoFingerPos: { x: number; y: number };
  fourFingerPos: { x: number; y: number };
  priority: 'primary' | 'secondary';
}

export const MOBILE_AGENTS: MobileAgentSpec[] = [
  // ======================== 7 ANDROID AGENTS ========================
  {
    id: 'and-01',
    code: 'AND-01',
    platform: 'android',
    name: { tr: 'Alp Er — Vulkan Grafik Lideri', en: 'Alp Er — Vulkan Graphics Lead' },
    role: { tr: 'Vulkan 1.3 & Shader Mimarı', en: 'Vulkan 1.3 & Shader Architect' },
    specialty: {
      tr: 'Adreno / Mali / Xclipse GPU boru hattı, DRS, ASTC sıkıştırma ve termal kare hızı yönetimi',
      en: 'Adreno / Mali / Xclipse GPU pipeline, DRS, ASTC compression & thermal frame pacing',
    },
    mission: {
      tr: 'WebGL/Three.js sahnesini Android Vulkan 1.3 (GLES 3.2 yedekli) boru hattına taşır; 4 arenada 60–120 FPS kararlılığı ve düşük ısınma sağlar.',
      en: 'Ports the Three.js WebGL pipeline to Android Vulkan 1.3 (with GLES 3.2 fallback), ensuring stable 60–120 FPS across all 4 arenas within thermal limits.',
    },
    techStack: ['Vulkan 1.3', 'Android NDK C++20', 'ANGLE / GLES 3.2', 'Swappy Frame Pacing', 'ASTC 4x4/6x6'],
    mappedWebModules: ['src/game/renderPipeline.ts', 'src/game/textures.ts', 'src/game/skinMaterials.ts', 'src/game/vfxParticles.ts'],
    kpiTargets: [
      { tr: 'Orta segment cihazda ≥ 60 FPS (%1 düşük ≥ 52 FPS)', en: 'Mid-tier ≥ 60 FPS (1% low ≥ 52 FPS)' },
      { tr: '20 dk maç sonunda cihaz sıcaklığı ≤ 41°C', en: 'Device thermals ≤ 41°C after 20-min match' },
      { tr: 'İlk ateşlemede 0 ms shader derleme takılması', en: '0 ms shader compilation hitch on first shot' },
    ],
    riskMitigation: {
      tr: 'Mali ve Adreno sürücü farklılıklarına karşı açılışta önceden derlenmiş SPIR-V pipeline önbelleği ve Android ThermalManager ile dinamik volümetrik duman kısma uygulanır.',
      en: 'Mitigates Mali/Adreno driver quirks via pre-warmed SPIR-V pipeline caches and dynamic volumetric smoke scaling tied to Android ThermalManager.',
    },
    deliverables: [
      {
        id: 'and01-d1',
        title: { tr: 'Vulkan 1.3 PBR + Neo-Göktürk silah kaplama shader paketi', en: 'Vulkan 1.3 PBR + Neo-Göktürk weapon skin shader pack' },
        phaseId: 'phase-2',
        defaultStatus: 'done',
      },
      {
        id: 'and01-d2',
        title: { tr: 'Dinamik Çözünürlük Ölçekleme (DRS 0.65x–1.0x) ve Swappy entegrasyonu', en: 'Dynamic Resolution Scaling (0.65x–1.0x) & Swappy frame pacing' },
        phaseId: 'phase-2',
        defaultStatus: 'done',
      },
      {
        id: 'and01-d3',
        title: { tr: '4 harita için GPU Instancing + ASTC doku boru hattı', en: 'GPU Instancing + ASTC texture pipeline for all 4 arenas' },
        phaseId: 'phase-5',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'and-02',
    code: 'AND-02',
    platform: 'android',
    name: { tr: 'Kıvanç — Dokunmatik & Jiroskop Uzmanı', en: 'Kıvanç — Touch & Gyro Specialist' },
    role: { tr: 'Girdi Ergonomisi & Haptik Mühendisi', en: 'Input Ergonomics & Haptics Engineer' },
    specialty: {
      tr: '2/4 parmak claw HUD düzenleyici, Game Rotation Vector jiroskop nişan ve VibrationEffect geri tepme',
      en: '2/4-finger claw HUD editor, Game Rotation Vector gyro aim & VibrationEffect recoil',
    },
    mission: {
      tr: 'Klavye/fare FPS hareketlerini (kayma, eğilme, peek, ADS, operatör [X]) gecikmesiz çoklu dokunmatik ve jiroskop kontrollerine dönüştürür.',
      en: 'Translates desktop FPS mechanics (slide, crouch, lean/peek, ADS, operator [X]) into zero-latency multi-touch and gyroscope controls.',
    },
    techStack: ['Android MotionEvent', 'SensorManager Gyro', 'VibrationEffect.Composition', 'Jetpack Compose HUD', 'InputManager Gamepad'],
    mappedWebModules: ['src/game/engineInput.ts', 'src/game/movementController.ts', 'src/game/fireControl.ts', 'src/game/playerSettings.ts'],
    kpiTargets: [
      { tr: 'Dokunmatik-ekran tepki gecikmesi < 16 ms', en: 'Touch-to-photon input latency < 16 ms' },
      { tr: 'Özelleştirilebilir 3 HUD profili (2 Parmak / 4 Claw / Jiro)', en: '3 customizable HUD presets (2-Thumb / 4-Claw / Gyro)' },
      { tr: 'Silah bazlı nişan yardımı ve titreşim imzaları', en: 'Per-weapon aim-assist curve & haptic recoil signatures' },
    ],
    riskMitigation: {
      tr: 'Üretici kaynaklı kenar dokunma reddini önlemek için Gesture Exclusion Rects tanımlanır; jiroskop sapması düşük geçişli tamamlayıcı filtre ile sıfırlanır.',
      en: 'Uses Android Gesture Exclusion Rects to prevent edge-swipe conflicts and complementary low-pass filtering to eliminate gyro drift.',
    },
    deliverables: [
      {
        id: 'and02-d1',
        title: { tr: 'Yüzer sol joystick + ayrık ADS/Ateş + kayma/eğilme dokunmatik katmanı', en: 'Floating left thumbstick + split ADS/Fire + slide/crouch touch layer' },
        phaseId: 'phase-3',
        defaultStatus: 'done',
      },
      {
        id: 'and02-d2',
        title: { tr: 'Jiroskop hassasiyet eğrisi ve sürükle-bırak HUD düzenleyici', en: 'Gyroscope sensitivity curves & drag-and-drop HUD layout editor' },
        phaseId: 'phase-3',
        defaultStatus: 'done',
      },
      {
        id: 'and02-d3',
        title: { tr: 'VibrationEffect silah tepme & Kama bitirici haptik profilleri', en: 'VibrationEffect recoil & Kama finisher haptic profiles' },
        phaseId: 'phase-5',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'and-03',
    code: 'AND-03',
    platform: 'android',
    name: { tr: 'Selçuk — Çekirdek Oyun & Fizik Köprüsü', en: 'Selçuk — Core Gameplay & Physics Bridge' },
    role: { tr: 'C++ Ortak Simülasyon & JNI Lideri', en: 'Shared C++ Simulation & JNI Lead' },
    specialty: {
      tr: '60Hz sabit adımlı balistik, sıfır-GC bellek havuzları, bot yapay zekâsı ve yaşam döngüsü yönetimi',
      en: '60Hz fixed-timestep ballistics, zero-GC object pools, bot AI & lifecycle state',
    },
    mission: {
      tr: 'Web sürümündeki 4 mod, 6 operatör yeteneği, hibrit balistik ve taktik bot yapay zekâsını Android üzerinde birebir deterministik kurallarla çalıştırır.',
      en: 'Guarantees deterministic rule parity for all 4 modes, 6 operator abilities, hybrid ballistics, and tactical AI bots on Android.',
    },
    techStack: ['C++20 Shared Core', 'JNI Zero-Copy Bridge', 'Kotlin Coroutines', 'ProcessLifecycleOwner', 'FlatBuffers'],
    mappedWebModules: ['src/game/rules.ts', 'src/game/combatDamage.ts', 'src/game/tacticalAi.ts', 'src/game/operatorAbilities.ts', 'src/game/engineScratch.ts'],
    kpiTargets: [
      { tr: 'Simülasyon tick süresi < 3.2 ms / kare', en: 'Simulation tick budget < 3.2 ms per frame' },
      { tr: 'Maç içi 0 GC duraklaması (sıfır heap tahsisi)', en: '0 GC stutters during active combat (zero-alloc pools)' },
      { tr: 'Arka plana geçişte 15 sn maç durumu koruma', en: '15s graceful match-state preservation on backgrounding' },
    ],
    riskMitigation: {
      tr: 'Tüm çarpışma ve mermi vektörleri C++ statik havuzlarında tutulur; mevcut TypeScript birim test senaryoları çapraz platform altın veri (golden test) olarak çalıştırılır.',
      en: 'Keeps collision and projectile scratchpads in pre-allocated C++ pools and replays existing TypeScript unit test vectors as cross-platform golden fixtures.',
    },
    deliverables: [
      {
        id: 'and03-d1',
        title: { tr: 'Hibrit balistik, zırh delme ve 4 mod kural çekirdeği portu', en: 'Hybrid ballistics, armor penetration & 4-mode rules core port' },
        phaseId: 'phase-1',
        defaultStatus: 'done',
      },
      {
        id: 'and03-d2',
        title: { tr: '6 operatör (Börte–Bilge) yetenek & taktik bot AI simülasyonu', en: '6-operator (Börte–Bilge) ability & tactical bot AI runtime' },
        phaseId: 'phase-2',
        defaultStatus: 'done',
      },
      {
        id: 'and03-d3',
        title: { tr: 'Çevrimdışı bot antrenman modu ve yaşam döngüsü kurtarma', en: 'Offline bot training mode & Activity lifecycle recovery' },
        phaseId: 'phase-3',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'and-04',
    code: 'AND-04',
    platform: 'android',
    name: { tr: 'Barış — Çok Oyunculu & Netcode Mimarı', en: 'Barış — Multiplayer & Netcode Architect' },
    role: { tr: 'Gerçek Zamanlı Ağ & Senkronizasyon Uzmanı', en: 'Real-Time Transport & Sync Engineer' },
    specialty: {
      tr: '20Hz poz senkronizasyonu, 4G/5G↔Wi-Fi kesintisiz geçiş, ikili paketleme ve lag telafisi',
      en: '20Hz pose sync, seamless 4G/5G↔Wi-Fi handover, binary framing & lag compensation',
    },
    mission: {
      tr: 'Mevcut /ws/matchmaking çok oyunculu protokolünü mobil hücresel ağ dalgalanmalarına dayanıklı, düşük bant genişlikli ve çapraz platform uyumlu hâle getirir.',
      en: 'Hardens the /ws/matchmaking multiplayer protocol for cellular jitter, low mobile bandwidth, and seamless Web–Android–iOS cross-play.',
    },
    techStack: ['OkHttp WebSocket', 'QUIC / Cronet', 'Protobuf Binary Frames', 'ConnectivityManager', 'Client Prediction'],
    mappedWebModules: ['src/services/multiplayerClient.ts', 'src/game/multiplayerProtocol.ts', 'src/server/lobbyManager.ts', 'server.ts'],
    kpiTargets: [
      { tr: 'Bant genişliği < 18 KB/sn / oyuncu (JSON → Binary %70 tasarruf)', en: 'Bandwidth < 18 KB/s per player (~70% savings over JSON)' },
      { tr: 'Wi-Fi → 5G geçişinde < 1.2 sn oturum kurtarma', en: '< 1.2s session recovery on Wi-Fi to 5G handoff' },
      { tr: '120 ms ping altında akıcı interpolasyon & vuruş doğrulama', en: 'Smooth interpolation & hit verification up to 120 ms RTT' },
    ],
    riskMitigation: {
      tr: 'Oturum devam jetonu (resume token) ile soket kopsa bile oyuncu 10 saniye boyunca aynı lobide kalır; istemci paketleri delta-sıkıştırmalı gönderilir.',
      en: 'Maintains a 10-second server-side resume token on socket drops and applies delta compression to 20Hz pose snapshots.',
    },
    deliverables: [
      {
        id: 'and04-d1',
        title: { tr: 'Mobil ikili protokol şeması (v2) ve geriye dönük Web uyumluluğu', en: 'Binary multiplayer framing (v2) with backward Web compatibility' },
        phaseId: 'phase-4',
        defaultStatus: 'done',
      },
      {
        id: 'and04-d2',
        title: { tr: 'Wi-Fi / 5G otomatik yeniden bağlanma & jitter tamponu', en: 'Wi-Fi / 5G automatic reconnect & adaptive jitter buffer' },
        phaseId: 'phase-4',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'and-05',
    code: 'AND-05',
    platform: 'android',
    name: { tr: 'Defne — Firebase Bulut & Güvenlik Lideri', en: 'Defne — Firebase Cloud & Security Lead' },
    role: { tr: 'Kimlik, Bulut Kayıt & Anti-Cheat Mühendisi', en: 'Auth, Cloud Save & Anti-Cheat Engineer' },
    specialty: {
      tr: 'Credential Manager Google girişi, Firestore çevrimdışı önbellek, Play Integrity ve RP ligi',
      en: 'Credential Manager Google Sign-In, Firestore offline cache, Play Integrity & Ranked RP',
    },
    mission: {
      tr: 'Mevcut /players/{uid} ve /leaderboard/{uid} Firestore yapısını Android SDK ile birebir senkronize eder; misafir-öncelikli akışı ve anti-hile doğrulamasını kurar.',
      en: 'Synchronizes /players/{uid} and /leaderboard/{uid} natively on Android with guest-first progression and Play Integrity anti-cheat.',
    },
    techStack: ['Firebase Android BoM', 'Credential Manager API', 'Play Games Services v2', 'Play Integrity API', 'EncryptedSharedPreferences'],
    mappedWebModules: ['src/services/firebase.ts', 'src/services/cloudProfile.ts', 'src/game/rankedLeague.ts', 'firebase-blueprint.json', 'firestore.rules'],
    kpiTargets: [
      { tr: 'Web ↔ Android ↔ iOS kayıpsız RP/XP ve kaplama eşitleme', en: 'Lossless Web ↔ Android ↔ iOS RP/XP and skin sync' },
      { tr: 'Günlük kullanıcı başı < 12 Firestore okuma/yazma birimi', en: '< 12 Firestore read/write units per DAU' },
      { tr: '%100 Play Integrity bütünlük kontrolü (Dereceli modda)', en: '100% Play Integrity attestation on Ranked matches' },
    ],
    riskMitigation: {
      tr: 'Aynı firebase-blueprint.json sınırları Kotlin veri doğrulayıcılarına birebir enjekte edilir; çevrimdışı oynanan maçlar bağlantı geldiğinde atomik olarak birleştirilir.',
      en: 'Mirrors exact firebase-blueprint.json field constraints in Kotlin validators and merges offline matches atomically on reconnect.',
    },
    deliverables: [
      {
        id: 'and05-d1',
        title: { tr: 'Credential Manager Google Sign-In + Misafir → Bulut birleştirme', en: 'Credential Manager Google Sign-In + Guest-to-Cloud merge' },
        phaseId: 'phase-4',
        defaultStatus: 'done',
      },
      {
        id: 'and05-d2',
        title: { tr: 'Play Integrity API doğrulaması ve Play Games başarımları', en: 'Play Integrity API attestation & Play Games achievements' },
        phaseId: 'phase-4',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'and-06',
    code: 'AND-06',
    platform: 'android',
    name: { tr: 'Ozan — Uzamsal Ses & Oboe Mühendisi', en: 'Ozan — Spatial Audio & Oboe Engineer' },
    role: { tr: 'Düşük Gecikmeli Ses & Müzik Sistemleri', en: 'Low-Latency Audio & Dynamic Music' },
    specialty: {
      tr: 'Google Oboe / AAudio, 3B HRTF ayak sesi konumlama, Bluetooth gecikme telafisi ve dinamik müzik',
      en: 'Google Oboe / AAudio, 3D HRTF footstep positioning, Bluetooth latency compensation & dynamic stems',
    },
    mission: {
      tr: 'Silah sesleri, 3B yönlü ayak sesleri, telsiz anonsları ve gerilim bazlı Neo-Göktürk müzik katmanlarını Android AAudio üzerinde < 20 ms gecikmeyle sunar.',
      en: 'Delivers directional footsteps, weapon synthesis, radio callouts, and adaptive Neo-Göktürk music stems via AAudio at < 20 ms latency.',
    },
    techStack: ['Google Oboe C++', 'AAudio Exclusive Mode', 'Resonance Audio HRTF', 'AudioFocusManager', 'Opus Compressed Stems'],
    mappedWebModules: ['src/game/audio.ts', 'src/game/spatialAudioMath.ts', 'src/game/dynamicMusic.ts'],
    kpiTargets: [
      { tr: 'Kablolu/hoparlör ses gecikmesi < 20 ms', en: 'Wired/speaker audio latency < 20 ms' },
      { tr: 'Eşzamanlı 32 uzamsal ses kanalında < %4 CPU kullanımı', en: '< 4% CPU usage at 32 simultaneous spatial voices' },
      { tr: 'Telefon araması ve bildirimlerde temiz ses duraklatma/devam', en: 'Clean audio focus ducking/resume on phone calls' },
    ],
    riskMitigation: {
      tr: 'Bluetooth kulaklık takıldığında otomatik A2DP gecikme dengesi ve yankı önleyici ses profili devreye girer; eski cihazlarda OpenSL ES yedeğine düşülür.',
      en: 'Auto-adjusts A2DP buffer profiles on Bluetooth headphones and falls back cleanly to OpenSL ES on legacy chipsets.',
    },
    deliverables: [
      {
        id: 'and06-d1',
        title: { tr: 'Oboe C++ ses motoru + 3B HRTF ayak/atış yönlendirme', en: 'Oboe C++ audio engine + 3D HRTF footstep/gunshot panning' },
        phaseId: 'phase-5',
        defaultStatus: 'done',
      },
      {
        id: 'and06-d2',
        title: { tr: 'Dinamik çatışma müzik katmanları ve Türkçe/İngilizce telsiz paketi', en: 'Adaptive combat music stems & TR/EN tactical radio pack' },
        phaseId: 'phase-5',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'and-07',
    code: 'AND-07',
    platform: 'android',
    name: { tr: 'Ece — Play Console, Paketleme & QA Lideri', en: 'Ece — Play Console, Packaging & QA Lead' },
    role: { tr: 'Derleme, Dağıtım, Profilleme & Mağaza Onay', en: 'Build, Delivery, Profiling & Store Release' },
    specialty: {
      tr: 'AAB + Play Asset Delivery, Baseline Profiles, Firebase Test Lab cihaz matrisi ve Play politika uyumu',
      en: 'AAB + Play Asset Delivery, Baseline Profiles, Firebase Test Lab matrix & Play policy compliance',
    },
    mission: {
      tr: 'İlk indirme boyutunu < 150 MB tutarak haritaları Play Asset Delivery ile böler; 20+ Android cihazda otomatik performans testi ve Google Play yayın sürecini yönetir.',
      en: 'Keeps initial download under 150 MB via Play Asset Delivery, runs automated 20+ device benchmarks, and owns Google Play release certification.',
    },
    techStack: ['Gradle Kotlin DSL', 'AAB + Play Asset Delivery', 'Baseline Profiles', 'Perfetto & AGI', 'Firebase Test Lab / Crashlytics'],
    mappedWebModules: ['package.json', 'src/localization/locales.ts', 'metadata.json'],
    kpiTargets: [
      { tr: 'İlk kurulum AAB boyutu ≤ 140 MB (+ harita paketleri)', en: 'Initial install AAB ≤ 140 MB (+ fast-follow arena packs)' },
      { tr: 'Soğuk açılış → Ana Lobi süresi < 4.5 sn', en: 'Cold start → Title Lobby < 4.5s' },
      { tr: 'Çökmesiz oturum oranı (Crash-Free) ≥ %99.6', en: 'Crash-free sessions ≥ 99.6%' },
    ],
    riskMitigation: {
      tr: 'Android GPU Inspector (AGI) ile her sprint sonunda kare süreleri denetlenir; Google Play Data Safety, PEGI 16+ ve Target SDK 35 kontrolleri CI boru hattına bağlanır.',
      en: 'Runs per-sprint Android GPU Inspector captures and enforces Target SDK 35, Data Safety, and PEGI 16+ gates in CI.',
    },
    deliverables: [
      {
        id: 'and07-d1',
        title: { tr: 'AAB + Play Asset Delivery (4 harita paketi) & Baseline Profile', en: 'AAB + Play Asset Delivery (4 arena packs) & Baseline Profile' },
        phaseId: 'phase-6',
        defaultStatus: 'done',
      },
      {
        id: 'and07-d2',
        title: { tr: 'Firebase Test Lab 20-cihaz QA matrisi & Google Play yayın paketi', en: 'Firebase Test Lab 20-device QA matrix & Google Play launch package' },
        phaseId: 'phase-6',
        defaultStatus: 'done',
      },
    ],
  },

  // ======================== 7 iOS AGENTS ========================
  {
    id: 'ios-01',
    code: 'IOS-01',
    platform: 'ios',
    name: { tr: 'Kaan — Metal 3 & Apple Silicon Lideri', en: 'Kaan — Metal 3 & Apple Silicon Lead' },
    role: { tr: 'Metal 3, MetalFX & ProMotion Mimarı', en: 'Metal 3, MetalFX & ProMotion Architect' },
    specialty: {
      tr: 'Apple TBDR boru hattı, MetalFX Spatial Upscaling, 120Hz ProMotion ve MTLBinaryArchive',
      en: 'Apple TBDR pipeline, MetalFX Spatial Upscaling, 120Hz ProMotion & MTLBinaryArchive',
    },
    mission: {
      tr: '3B arenaları, volümetrik dumanı ve 4 Neo-Göktürk silah kaplamasını Apple Silicon GPU üzerinde Metal 3 ile yüksek görsel sadakat ve düşük güç tüketimiyle işler.',
      en: 'Renders all 4 arenas, volumetric smoke, and Neo-Göktürk weapon finishes on Apple Silicon via Metal 3 with high visual fidelity and low wattage.',
    },
    techStack: ['Metal 3', 'MetalFX Spatial', 'MTLBinaryArchive', 'CADisplayLink 120Hz', 'ProcessInfo.thermalState'],
    mappedWebModules: ['src/game/renderPipeline.ts', 'src/game/textures.ts', 'src/game/skinMaterials.ts', 'src/game/vfxParticles.ts'],
    kpiTargets: [
      { tr: 'iPhone 15/16/17 Pro: 120 FPS (MetalFX ile)', en: 'iPhone 15/16/17 Pro: 120 FPS via MetalFX' },
      { tr: 'iPhone SE 3 / iPhone 13: sabit 60 FPS', en: 'iPhone SE 3 / iPhone 13: locked 60 FPS' },
      { tr: 'Sürekli güç tüketimi < 4.5W (Serious thermal yok)', en: 'Sustained power draw < 4.5W (no serious thermal throttle)' },
    ],
    riskMitigation: {
      tr: 'Tile memory üzerinde MRT geçişleri birleştirilir; MTLBinaryArchive ile tüm shader permütasyonları paket içi önceden derlenir ve ısınma durumunda duman çözünürlüğü yumuşak düşürülür.',
      en: 'Merges render passes in Apple tile memory, pre-ships compiled MTLBinaryArchive shaders, and gracefully reduces smoke resolution on thermal pressure.',
    },
    deliverables: [
      {
        id: 'ios01-d1',
        title: { tr: 'Metal 3 TBDR sahne işleyici + Neo-Göktürk anizotropik kaplama shaderları', en: 'Metal 3 TBDR renderer + anisotropic Neo-Göktürk weapon shaders' },
        phaseId: 'phase-2',
        defaultStatus: 'done',
      },
      {
        id: 'ios01-d2',
        title: { tr: 'MetalFX Spatial Upscaling & 120Hz ProMotion adaptif kare temposu', en: 'MetalFX Spatial Upscaling & 120Hz ProMotion adaptive pacing' },
        phaseId: 'phase-2',
        defaultStatus: 'done',
      },
      {
        id: 'ios01-d3',
        title: { tr: 'MTLBinaryArchive ön-derleme ve termal kalite basamaklandırma', en: 'MTLBinaryArchive pre-warming & thermal quality scaling' },
        phaseId: 'phase-5',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'ios-02',
    code: 'IOS-02',
    platform: 'ios',
    name: { tr: 'Mira — Multi-Touch, Jiro & CoreHaptics Uzmanı', en: 'Mira — Touch, Gyro & CoreHaptics Specialist' },
    role: { tr: 'iOS Taktil Kontrol & GameController Lideri', en: 'iOS Tactile Control & GameController Lead' },
    specialty: {
      tr: '120Hz coalescedTouches, CoreMotion jiroskop, CoreHaptics AHAP ve DualSense/MFi kontrolcü desteği',
      en: '120Hz coalescedTouches, CoreMotion gyro, CoreHaptics AHAP & DualSense/MFi support',
    },
    mission: {
      tr: 'iPhone Dynamic Island ve iPad geniş ekran güvenli alanlarına uyumlu 2/4 parmak dokunmatik kontroller, hassas jiroskop ve Taptic Engine geri bildirimleri tasarlar.',
      en: 'Builds Dynamic Island & iPad-safe 2/4-finger touch controls, precision CoreMotion gyro aim, Taptic Engine haptics, and native controller support.',
    },
    techStack: ['UIKit CoalescedTouches', 'CoreMotion', 'CoreHaptics (AHAP)', 'GameController Framework', 'Safe Area Layout'],
    mappedWebModules: ['src/game/engineInput.ts', 'src/game/movementController.ts', 'src/game/fireControl.ts', 'src/game/playerSettings.ts'],
    kpiTargets: [
      { tr: '120Hz dokunmatik örnekleme + 0 yanlış kenar jesti', en: '120Hz touch sampling with 0 accidental edge gestures' },
      { tr: 'Her silah ve Kama bitirici için özel AHAP haptik deseni', en: 'Bespoke AHAP haptic pattern per weapon & Kama finisher' },
      { tr: 'Tak-çalıştır DualSense / Xbox / Backbone desteği', en: 'Plug-and-play DualSense / Xbox / Backbone support' },
    ],
    riskMitigation: {
      tr: 'preferredScreenEdgesDeferringSystemGestures etkinleştirilerek alt çubuk kaydırması çatışma sırasında engellenir; kontrolcü bağlandığında dokunmatik HUD otomatik gizlenir.',
      en: 'Enables preferredScreenEdgesDeferringSystemGestures during combat and auto-hides touch overlays when a hardware controller connects.',
    },
    deliverables: [
      {
        id: 'ios02-d1',
        title: { tr: 'Dynamic Island / Safe Area uyumlu 2 & 4 parmak claw HUD sistemi', en: 'Dynamic Island / Safe Area 2 & 4-finger claw HUD system' },
        phaseId: 'phase-3',
        defaultStatus: 'done',
      },
      {
        id: 'ios02-d2',
        title: { tr: 'CoreMotion jiroskop kalibrasyonu + CoreHaptics AHAP silah kütüphanesi', en: 'CoreMotion gyro calibration + CoreHaptics AHAP weapon library' },
        phaseId: 'phase-3',
        defaultStatus: 'done',
      },
      {
        id: 'ios02-d3',
        title: { tr: 'GCController (Backbone / DualSense) tam eşleme ve nişan eğrisi', en: 'GCController (Backbone / DualSense) full mapping & aim curve' },
        phaseId: 'phase-5',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'ios-03',
    code: 'IOS-03',
    platform: 'ios',
    name: { tr: 'Zeynep — SwiftUI Arayüz & Silah Atölyesi Mimarı', en: 'Zeynep — SwiftUI Shell & Gunsmith UX Architect' },
    role: { tr: 'Native Mobil Lobi, 3B Silah Önizleme & Yerelleştirme', en: 'Native Lobby, 3D Gunsmith & Localization' },
    specialty: {
      tr: 'SwiftUI + Metal 3B Gunsmith inceleme, radyal satın alma menüsü, TR/EN String Catalog ve erişilebilirlik',
      en: 'SwiftUI + Metal 3D Gunsmith inspector, radial Buy Menu, TR/EN String Catalog & accessibility',
    },
    mission: {
      tr: 'Ana lobi, 5 yuvalı Silah Atölyesi 360° inceleme, 6 operatör seçimi, 5v5 satın alma çarkı ve dereceli liderlik tablosunu iPhone/iPad ölçeklerinde akıcı şekilde kurar.',
      en: 'Crafts the native iOS Lobby, 360° 5-slot Gunsmith, 6-operator roster, radial 5v5 Buy Menu, and Ranked Leaderboard across iPhone and iPad.',
    },
    techStack: ['SwiftUI', 'UIKit Metal View Bridge', 'Xcode String Catalogs', 'Dynamic Type', 'iPadOS Split / Landscape'],
    mappedWebModules: ['src/components/TitleOverlay.tsx', 'src/components/GunsmithModal.tsx', 'src/components/GunsmithPreview3D.tsx', 'src/components/BuyMenuModal.tsx', 'src/localization/locales.ts'],
    kpiTargets: [
      { tr: 'Tüm etkileşimli dokunma hedefleri ≥ 44×44 pt', en: 'All touch targets ≥ 44×44 pt (HIG compliant)' },
      { tr: 'Silah Atölyesi 3B önizleme geçişi < 120 ms', en: 'Gunsmith 3D attachment swap < 120 ms' },
      { tr: '%100 Türkçe ve İngilizce String Catalog kapsamı', en: '100% Turkish & English String Catalog parity' },
    ],
    riskMitigation: {
      tr: '4.7" iPhone SE’den 13" iPad Pro’ya kadar uyarlanabilir yatay düzenler kullanılır; web’deki locales.ts anahtarları otomatik betikle Xcode String Catalog’a dönüştürülür.',
      en: 'Uses adaptive landscape layouts from 4.7" iPhone SE to 13" iPad Pro and auto-generates Xcode String Catalogs directly from locales.ts.',
    },
    deliverables: [
      {
        id: 'ios03-d1',
        title: { tr: 'SwiftUI Lobi + 4 Mod / 6 Operatör seçici & TR/EN String Catalog', en: 'SwiftUI Lobby + 4-Mode / 6-Operator picker & TR/EN String Catalog' },
        phaseId: 'phase-1',
        defaultStatus: 'done',
      },
      {
        id: 'ios03-d2',
        title: { tr: '360° dokunmatik 5-Yuvalı Silah Atölyesi & Radyal Satın Alma Çarkı', en: '360° touch 5-Slot Gunsmith & Radial 5v5 Buy Wheel' },
        phaseId: 'phase-3',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'ios-04',
    code: 'IOS-04',
    platform: 'ios',
    name: { tr: 'Emre — iOS Ağ & Çok Oyunculu Mühendisi', en: 'Emre — iOS Networking & Multiplayer Engineer' },
    role: { tr: 'Network.framework & Çapraz Platform Senkronizasyon', en: 'Network.framework & Cross-Play Sync' },
    specialty: {
      tr: 'NWConnection TLS 1.3, NWPathMonitor kesintisiz ağ geçişi, ATS uyumu ve düşük pil ağ zamanlaması',
      en: 'NWConnection TLS 1.3, NWPathMonitor seamless path migration, ATS & low-power pacing',
    },
    mission: {
      tr: 'iOS istemcisini aynı gerçek zamanlı /ws/matchmaking sunucusuna Apple Network.framework ile bağlar; Web ve Android oyuncularıyla eşzamanlı çapraz oyun sağlar.',
      en: 'Connects iOS clients to /ws/matchmaking via Apple Network.framework for seamless cross-play with Web and Android squads.',
    },
    techStack: ['Network.framework (NWConnection)', 'NWPathMonitor', 'TLS 1.3 / ATS', 'Swift Concurrency (Actor)', 'Protobuf'],
    mappedWebModules: ['src/services/multiplayerClient.ts', 'src/game/multiplayerProtocol.ts', 'src/server/lobbyManager.ts'],
    kpiTargets: [
      { tr: 'Çapraz platform poz senkronizasyon sapması < 35 ms', en: 'Cross-play pose sync drift < 35 ms' },
      { tr: 'Hücresel geçişte maçtan düşmeden yeniden bağlantı', en: 'Zero-drop reconnection on Wi-Fi/5G path migration' },
      { tr: 'ATS sıkı TLS 1.3 sertifika doğrulaması (%100)', en: '100% strict ATS TLS 1.3 compliance' },
    ],
    riskMitigation: {
      tr: 'Ağ durumu Swift Actor içinde izole edilerek veri yarışları engellenir; iOS arka plan soket sonlandırmalarına karşı hızlı oturum devam el sıkışması eklenir.',
      en: 'Isolates socket state inside a Swift Actor to prevent data races and handles iOS background socket suspension with instant resume handshakes.',
    },
    deliverables: [
      {
        id: 'ios04-d1',
        title: { tr: 'NWConnection WebSocket/Binary istemci & NWPathMonitor geçiş yönetimi', en: 'NWConnection WebSocket/Binary client & NWPathMonitor migration' },
        phaseId: 'phase-4',
        defaultStatus: 'done',
      },
      {
        id: 'ios04-d2',
        title: { tr: 'Web–Android–iOS çapraz oyun lobi & vuruş telafisi test paketi', en: 'Web–Android–iOS cross-play lobby & hit-compensation test suite' },
        phaseId: 'phase-4',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'ios-05',
    code: 'IOS-05',
    platform: 'ios',
    name: { tr: 'Sude — Apple Kimlik, Firebase & Game Center Lideri', en: 'Sude — Apple Auth, Firebase & Game Center Lead' },
    role: { tr: 'Hesap Bağlama, Bulut Kayıt & App Attest Güvenliği', en: 'Account Linking, Cloud Sync & App Attest' },
    specialty: {
      tr: 'Sign in with Apple (Guideline 4.8), Google Sign-In hesap bağlama, Firestore ve App Attest',
      en: 'Sign in with Apple (Guideline 4.8), Google account linking, Firestore & App Attest',
    },
    mission: {
      tr: 'App Store zorunluluğu olan Sign in with Apple ile mevcut Google/Firebase kariyer hesabını sorunsuz bağlar; Dereceli Liderlik ve App Attest anti-hile korumasını kurar.',
      en: 'Unifies mandatory Sign in with Apple with existing Google/Firebase career profiles, Game Center leaderboards, and App Attest anti-cheat.',
    },
    techStack: ['Firebase iOS SDK (SPM)', 'AuthenticationServices', 'GameKit / Game Center', 'DeviceCheck / App Attest', 'Keychain Services'],
    mappedWebModules: ['src/services/firebase.ts', 'src/services/cloudProfile.ts', 'src/game/rankedLeague.ts', 'firebase-blueprint.json'],
    kpiTargets: [
      { tr: 'App Store 4.8 (Sign in with Apple) + hesap silme uyumu', en: 'Full App Store 4.8 & in-app account deletion compliance' },
      { tr: 'Tek hesapta Web + Android + iOS dereceli RP/kaplama eşitleme', en: 'Unified Web + Android + iOS Ranked RP & skin sync' },
      { tr: 'Keychain donanım şifreli oturum saklama', en: 'Hardware-backed Keychain token persistence' },
    ],
    riskMitigation: {
      tr: 'Apple’ın zorunlu kıldığı uygulama içi hesap silme akışı (Guideline 5.1.1(v)) ve Firestore anonimleştirme adımı baştan tasarlanır.',
      en: 'Designs Guideline 5.1.1(v) in-app account deletion with clean Firestore profile teardown from sprint one.',
    },
    deliverables: [
      {
        id: 'ios05-d1',
        title: { tr: 'Sign in with Apple + Google hesap bağlama + Uygulama içi hesap silme', en: 'Sign in with Apple + Google linking + In-app account deletion' },
        phaseId: 'phase-4',
        defaultStatus: 'done',
      },
      {
        id: 'ios05-d2',
        title: { tr: 'Game Center dereceli liderlik entegrasyonu & App Attest koruması', en: 'Game Center ranked integration & App Attest verification' },
        phaseId: 'phase-4',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'ios-06',
    code: 'IOS-06',
    platform: 'ios',
    name: { tr: 'Kerem — AVAudioEngine & PHASE Ses Mühendisi', en: 'Kerem — AVAudioEngine & PHASE Audio Engineer' },
    role: { tr: '3B Uzamsal Ses & AirPods Kafa Takibi Uzmanı', en: '3D Spatial Audio & AirPods Head-Tracking' },
    specialty: {
      tr: 'Apple PHASE / AVAudioEnvironmentNode, kesinti yönetimi ve düşük CPU prosedürel silah sesi',
      en: 'Apple PHASE / AVAudioEnvironmentNode, interruption recovery & low-CPU procedural audio',
    },
    mission: {
      tr: '3B ayak sesi, patlama yankısı ve Neo-Göktürk dinamik çatışma müziğini Apple PHASE ile AirPods Pro uzamsal ses destekli biçimde iOS’a taşır.',
      en: 'Brings 3D footsteps, tactical acoustics, and adaptive Neo-Göktürk music to iOS with Apple PHASE and AirPods Spatial Audio.',
    },
    techStack: ['Apple PHASE', 'AVAudioEngine', 'AVAudioSession', 'AirPods Spatial Audio', 'AAC-ELD / CAF Assets'],
    mappedWebModules: ['src/game/audio.ts', 'src/game/spatialAudioMath.ts', 'src/game/dynamicMusic.ts'],
    kpiTargets: [
      { tr: 'Ses motoru CPU bütçesi < %3.5', en: 'Audio engine CPU budget < 3.5%' },
      { tr: 'Arama / Siri / Bluetooth kopmasında 0 ses kaybı', en: 'Zero stuck audio after calls, Siri, or Bluetooth swap' },
      { tr: 'AirPods Pro dinamik kafa takibi ile 360° düşman ses tespiti', en: '360° enemy localization with AirPods Spatial Audio' },
    ],
    riskMitigation: {
      tr: 'AVAudioSession.interruptionNotification ve routeChangeNotification gözlemcileri ile ses grafiği her donanım değişikliğinde deterministik olarak yeniden başlatılır.',
      en: 'Observes AVAudioSession interruption and route-change notifications to restart the audio graph deterministically.',
    },
    deliverables: [
      {
        id: 'ios06-d1',
        title: { tr: 'Apple PHASE 3B uzamsal ses grafiği & silah akustiği', en: 'Apple PHASE 3D spatial sound graph & weapon acoustics' },
        phaseId: 'phase-5',
        defaultStatus: 'done',
      },
      {
        id: 'ios06-d2',
        title: { tr: 'AVAudioSession kesinti kurtarma & adaptif müzik miksajı', en: 'AVAudioSession interruption recovery & adaptive music mix' },
        phaseId: 'phase-5',
        defaultStatus: 'done',
      },
    ],
  },
  {
    id: 'ios-07',
    code: 'IOS-07',
    platform: 'ios',
    name: { tr: 'İrem — Xcode Cloud, Instruments & App Store Lideri', en: 'İrem — Xcode Cloud, Instruments & App Store Lead' },
    role: { tr: 'CI/CD, On-Demand Resources & App Review Uzmanı', en: 'CI/CD, On-Demand Resources & App Review' },
    specialty: {
      tr: 'On-Demand Resources (ODR), Instruments Metal/Enerji analizi, PrivacyInfo.xcprivacy ve TestFlight',
      en: 'On-Demand Resources (ODR), Instruments Metal/Energy profiling, PrivacyInfo & TestFlight',
    },
    mission: {
      tr: 'IPA boyutunu ODR ile optimize eder, Xcode Cloud + TestFlight kademeli beta süreçlerini işletir ve ilk seferde App Store Review onayı alınmasını sağlar.',
      en: 'Optimizes IPA size via ODR, operates Xcode Cloud + TestFlight staged rollouts, and guarantees clean first-pass App Store Review approval.',
    },
    techStack: ['Xcode Cloud', 'Fastlane Match', 'On-Demand Resources', 'Instruments Metal Trace', 'PrivacyInfo.xcprivacy'],
    mappedWebModules: ['package.json', 'index.html', 'metadata.json'],
    kpiTargets: [
      { tr: 'İlk IPA indirme ≤ 180 MB (4 arena ODR ile isteğe bağlı)', en: 'Initial IPA ≤ 180 MB (4 arenas via On-Demand Resources)' },
      { tr: 'TestFlight Crash-Free oranı ≥ %99.7', en: 'TestFlight crash-free rate ≥ 99.7%' },
      { tr: 'İlk gönderimde App Review reddi olmadan yayın', en: 'Zero-rejection first-pass App Store approval' },
    ],
    riskMitigation: {
      tr: 'Tüm üçüncü parti SDK’lar için zorunlu PrivacyInfo.xcprivacy bildirimi, demo inceleme hesabı ve 12+/17+ gerçekçi şiddet yaş derecelendirmesi önceden doğrulanır.',
      en: 'Validates third-party PrivacyInfo.xcprivacy manifests, reviewer demo credentials, and age ratings prior to submission.',
    },
    deliverables: [
      {
        id: 'ios07-d1',
        title: { tr: 'Xcode Cloud CI/CD + On-Demand Resources (4 harita paketi)', en: 'Xcode Cloud CI/CD + On-Demand Resources (4 arena packs)' },
        phaseId: 'phase-6',
        defaultStatus: 'done',
      },
      {
        id: 'ios07-d2',
        title: { tr: 'PrivacyInfo.xcprivacy, TestFlight dış beta & App Store yayın paketi', en: 'PrivacyInfo.xcprivacy, TestFlight external beta & App Store release' },
        phaseId: 'phase-6',
        defaultStatus: 'done',
      },
    ],
  },
];

export const ROADMAP_PHASES: RoadmapPhase[] = [
  {
    id: 'phase-1',
    order: 1,
    weeks: 'H1 – H3',
    title: { tr: 'Faz 1: Ortak Çekirdek & Mimari Temel', en: 'Phase 1: Shared Core & Architecture Foundation' },
    objective: {
      tr: 'C++20 ortak balistik/kural çekirdeğini, mobil proje iskeletlerini (Kotlin/Gradle & Swift/SPM) ve TR/EN yerelleştirme köprüsünü kurmak.',
      en: 'Establish the shared C++20 ballistics/rules core, native Android/iOS project scaffolds, and automated TR/EN localization bridge.',
    },
    exitGate: {
      tr: 'Web src/game/*.test.ts altın testlerinin %100’ü C++ çekirdekte Android & iOS üzerinde geçer.',
      en: '100% of Web src/game/*.test.ts golden fixtures pass on Android & iOS native cores.',
    },
    leadAgentCodes: ['AND-03', 'IOS-03'],
  },
  {
    id: 'phase-2',
    order: 2,
    weeks: 'H4 – H6',
    title: { tr: 'Faz 2: Vulkan 1.3 & Metal 3 Grafik Motoru', en: 'Phase 2: Vulkan 1.3 & Metal 3 Graphics Engine' },
    objective: {
      tr: '4 arenayı (İpek Kalesi, Hazar Platformu, Orhun Vadisi, Altay Mahzeni), 6 operatörü ve Neo-Göktürk silah kaplamalarını 60–120 FPS hedefiyle taşımak.',
      en: 'Port all 4 arenas, 6 operators, volumetric smoke, and Neo-Göktürk weapon finishes targeting 60–120 FPS on mobile GPUs.',
    },
    exitGate: {
      tr: 'Orta segment cihazlarda 60 FPS, amiral gemilerinde 120 FPS; shader derleme takılması 0 ms.',
      en: 'Locked 60 FPS on mid-tier and 120 FPS on flagship devices with 0 ms shader stutters.',
    },
    leadAgentCodes: ['AND-01', 'IOS-01', 'AND-03'],
  },
  {
    id: 'phase-3',
    order: 3,
    weeks: 'H7 – H9',
    title: { tr: 'Faz 3: Mobil Kontroller, Jiroskop & Silah Atölyesi UX', en: 'Phase 3: Touch Controls, Gyro & Gunsmith UX' },
    objective: {
      tr: '2/4 parmak claw dokunmatik HUD düzenleyici, jiroskop nişan, 360° 5-yuvalı Silah Atölyesi ve radyal 5v5 satın alma menüsünü tamamlamak.',
      en: 'Complete 2/4-finger claw HUD customization, gyro aiming, 360° 5-slot Gunsmith, and radial 5v5 Buy Menu.',
    },
    exitGate: {
      tr: '15 kişilik ilk mobil oynanış testinde dokunmatik hedef isabeti ve ergonomi onayı.',
      en: 'Playtest sign-off across 15 mobile testers on touch precision and claw ergonomics.',
    },
    leadAgentCodes: ['AND-02', 'IOS-02', 'IOS-03'],
  },
  {
    id: 'phase-4',
    order: 4,
    weeks: 'H10 – H11',
    title: { tr: 'Faz 4: Mobil Netcode, Firebase Bulut & Çapraz Oyun', en: 'Phase 4: Mobile Netcode, Firebase Cloud & Cross-Play' },
    objective: {
      tr: 'İkili protokol v2, 5G↔Wi-Fi geçiş dayanıklılığı, Sign in with Apple / Google hesap bağlama, Play Integrity / App Attest ve dereceli RP eşitlemesini bitirmek.',
      en: 'Ship binary protocol v2, 5G↔Wi-Fi handoff resilience, Apple/Google account linking, anti-cheat attestation, and Ranked RP sync.',
    },
    exitGate: {
      tr: 'Web + Android + iOS karışık 10 kişilik canlı maçta < 80 ms kararlı gecikme ve %100 bulut eşitliği.',
      en: '10-player mixed Web + Android + iOS live match at < 80 ms jitter with 100% cloud save parity.',
    },
    leadAgentCodes: ['AND-04', 'IOS-04', 'AND-05', 'IOS-05'],
  },
  {
    id: 'phase-5',
    order: 5,
    weeks: 'H12 – H14',
    title: { tr: 'Faz 5: Uzamsal Ses, Termal/Pil Optimizasyonu & Kapalı Beta', en: 'Phase 5: Spatial Audio, Thermals & Closed Beta' },
    objective: {
      tr: 'Oboe/PHASE 3B ses, haptik silah imzaları, 20 dakikalık termal stres testi ve 500 oyunculu TestFlight + Play Kapalı Testini yürütmek.',
      en: 'Integrate Oboe/PHASE 3D audio, haptic recoil signatures, 20-minute thermal stress tests, and 500-player Closed Beta.',
    },
    exitGate: {
      tr: 'Crash-Free ≥ %99.6, sürekli güç < 4.5W, cihaz ısısı ≤ 41°C.',
      en: 'Crash-free ≥ 99.6%, sustained power < 4.5W, skin temperature ≤ 41°C.',
    },
    leadAgentCodes: ['AND-06', 'IOS-06', 'AND-01', 'IOS-01', 'AND-02', 'IOS-02'],
  },
  {
    id: 'phase-6',
    order: 6,
    weeks: 'H15 – H16',
    title: { tr: 'Faz 6: Mağaza Sertifikasyonu & Küresel Lansman', en: 'Phase 6: Store Certification & Global Launch' },
    objective: {
      tr: 'Play Asset Delivery (AAB), On-Demand Resources (IPA), gizlilik beyanları, yaş derecelendirmeleri ve kademeli (%10 → %50 → %100) mağaza çıkışını tamamlamak.',
      en: 'Complete Play Asset Delivery (AAB), On-Demand Resources (IPA), privacy manifests, age ratings, and staged 10%→50%→100% launch.',
    },
    exitGate: {
      tr: 'Google Play ve Apple App Store onaylı üretim sürümleri canlı; izleme alarmları aktif.',
      en: 'Production builds live on Google Play and Apple App Store with alerting active.',
    },
    leadAgentCodes: ['AND-07', 'IOS-07'],
  },
];

export const ARCHITECTURE_PARITY: ArchitectureParityRow[] = [
  {
    id: 'arch-render',
    subsystem: { tr: '3B Grafik & Shaderlar', en: '3D Rendering & Shaders' },
    webCurrent: 'Three.js WebGL2 (renderPipeline.ts, skinMaterials.ts)',
    androidTarget: 'Vulkan 1.3 + GLES 3.2 yedek, DRS, ASTC, Swappy',
    iosTarget: 'Metal 3 TBDR + MetalFX Spatial, ProMotion 120Hz',
    sharedContract: { tr: 'Ortak glTF 2.0 sahne + PBR metalik/pürüzlülük haritaları', en: 'Shared glTF 2.0 assets + PBR metallic/roughness maps' },
  },
  {
    id: 'arch-sim',
    subsystem: { tr: 'Balistik, 4 Mod & Bot AI', en: 'Ballistics, 4 Modes & Bot AI' },
    webCurrent: 'TypeScript (rules.ts, combatDamage.ts, tacticalAi.ts)',
    androidTarget: 'C++20 NDK Çekirdek + JNI Sıfır-Kopya Köprü',
    iosTarget: 'C++20 Ortak Çekirdek + Swift/Obj-C++ Interop',
    sharedContract: { tr: '60Hz sabit adım + ortak JSON silah/operatör denge tablosu', en: '60Hz fixed tick + unified JSON weapon/operator balance table' },
  },
  {
    id: 'arch-input',
    subsystem: { tr: 'Kontroller & Geri Bildirim', en: 'Controls & Feedback' },
    webCurrent: 'PointerLock + WASD (engineInput.ts, movementController.ts)',
    androidTarget: 'MotionEvent Claw HUD + SensorManager Jiro + VibrationEffect',
    iosTarget: '120Hz CoalescedTouches + CoreMotion + CoreHaptics + GCController',
    sharedContract: { tr: 'Normalleştirilmiş hareket/bakış/ateş komut vektörü', en: 'Normalized move/look/fire command vector' },
  },
  {
    id: 'arch-net',
    subsystem: { tr: 'Çok Oyunculu (/ws/matchmaking)', en: 'Multiplayer (/ws/matchmaking)' },
    webCurrent: 'WebSocket JSON 20Hz (multiplayerClient.ts, server.ts)',
    androidTarget: 'OkHttp WebSocket / QUIC + Protobuf v2 + 5G/Wi-Fi handover',
    iosTarget: 'NWConnection TLS 1.3 + NWPathMonitor + Protobuf v2',
    sharedContract: { tr: 'Tek sunucu otoritesi, v1 JSON + v2 Binary çapraz oyun', en: 'Single authoritative server, v1 JSON + v2 Binary cross-play' },
  },
  {
    id: 'arch-cloud',
    subsystem: { tr: 'Bulut Profil & Dereceli Lig', en: 'Cloud Profile & Ranked League' },
    webCurrent: 'Firebase Web SDK (/players, /leaderboard)',
    androidTarget: 'Firebase Android BoM + Credential Manager + Play Games v2',
    iosTarget: 'Firebase iOS SPM + Sign in with Apple + Game Center',
    sharedContract: { tr: 'Aynı firebase-blueprint.json şeması & firestore.rules', en: 'Identical firebase-blueprint.json schema & firestore.rules' },
  },
  {
    id: 'arch-audio',
    subsystem: { tr: 'Uzamsal Ses & Dinamik Müzik', en: 'Spatial Audio & Adaptive Music' },
    webCurrent: 'Web Audio API (audio.ts, spatialAudioMath.ts, dynamicMusic.ts)',
    androidTarget: 'Google Oboe C++ (AAudio) + Resonance HRTF',
    iosTarget: 'Apple PHASE + AVAudioEngine + AirPods Spatial Audio',
    sharedContract: { tr: 'Aynı 3B mesafe zayıflama & çatışma yoğunluk eğrileri', en: 'Shared 3D attenuation & combat intensity curves' },
  },
  {
    id: 'arch-assets',
    subsystem: { tr: 'Harita & Paket Dağıtımı', en: 'Map & Asset Delivery' },
    webCurrent: 'Prosedürel sahne + Vite statik paket',
    androidTarget: 'AAB ≤ 140 MB + Play Asset Delivery (4 arena paketi)',
    iosTarget: 'IPA ≤ 180 MB + On-Demand Resources (4 arena paketi)',
    sharedContract: { tr: 'İsteğe bağlı yüksek çözünürlük doku ve harita akışı', en: 'On-demand high-res texture & arena streaming' },
  },
  {
    id: 'arch-sec',
    subsystem: { tr: 'Anti-Hile & Cihaz Bütünlüğü', en: 'Anti-Cheat & Device Integrity' },
    webCurrent: 'Sunucu otoriteli vuruş + Firestore kural doğrulama',
    androidTarget: 'Google Play Integrity API + Root/Tamper tespiti',
    iosTarget: 'Apple DeviceCheck / App Attest + Jailbreak kontrolü',
    sharedContract: { tr: 'Dereceli maç öncesi sunucu doğrulamalı bütünlük jetonu', en: 'Server-verified attestation token prior to Ranked matches' },
  },
  {
    id: 'arch-i18n',
    subsystem: { tr: 'Yerelleştirme (TR / EN)', en: 'Localization (TR / EN)' },
    webCurrent: 'src/localization/locales.ts (tek kaynak tablosu)',
    androidTarget: 'Android strings.xml (values-tr / values-en)',
    iosTarget: 'Xcode String Catalog (.xcstrings)',
    sharedContract: { tr: 'CI betiği ile locales.ts üzerinden otomatik üretim', en: 'Automated CI export directly from locales.ts' },
  },
  {
    id: 'arch-obs',
    subsystem: { tr: 'Çökme, Telemetri & QA', en: 'Crash, Telemetry & QA' },
    webCurrent: 'Vitest/node:test + Playwright doğrulama',
    androidTarget: 'Firebase Crashlytics + Perfetto / Android GPU Inspector',
    iosTarget: 'Crashlytics + MetricKit + Xcode Instruments Metal Trace',
    sharedContract: { tr: 'Kare süresi p95/p99, pil/termal ve ağ RTT izleme', en: 'Frame-time p95/p99, battery/thermal & network RTT tracking' },
  },
];

export const DEVICE_TIER_BUDGETS: DeviceTierBudget[] = [
  {
    id: 'and-low',
    platform: 'android',
    tier: { tr: 'Giriş Segmenti', en: 'Entry Tier' },
    referenceDevice: 'Snapdragon 695 / Helio G99 (4 GB RAM)',
    fpsTarget: '45–60 FPS',
    renderScale: '0.70x DRS',
    drawCallsMax: '≤ 110',
    ramBudgetMb: '≤ 950 MB',
    thermalCap: '≤ 40°C',
  },
  {
    id: 'and-mid',
    platform: 'android',
    tier: { tr: 'Orta Segment', en: 'Mid Tier' },
    referenceDevice: 'Snapdragon 7+ Gen 3 / Dimensity 8300 (8 GB)',
    fpsTarget: '60 FPS Sabit',
    renderScale: '0.85x DRS',
    drawCallsMax: '≤ 160',
    ramBudgetMb: '≤ 1350 MB',
    thermalCap: '≤ 41°C',
  },
  {
    id: 'and-high',
    platform: 'android',
    tier: { tr: 'Amiral Gemisi', en: 'Flagship' },
    referenceDevice: 'Snapdragon 8 Gen 3/4 · S24/S25 Ultra (12 GB)',
    fpsTarget: '90–120 FPS',
    renderScale: '1.00x + Volümetrik',
    drawCallsMax: '≤ 220',
    ramBudgetMb: '≤ 1800 MB',
    thermalCap: '≤ 42°C',
  },
  {
    id: 'ios-low',
    platform: 'ios',
    tier: { tr: 'Giriş Segmenti', en: 'Entry Tier' },
    referenceDevice: 'iPhone SE (3. Nesil) / iPhone 12 (4 GB)',
    fpsTarget: '60 FPS Sabit',
    renderScale: '0.75x MetalFX',
    drawCallsMax: '≤ 120',
    ramBudgetMb: '≤ 900 MB',
    thermalCap: 'Nominal / Fair',
  },
  {
    id: 'ios-mid',
    platform: 'ios',
    tier: { tr: 'Standart Seri', en: 'Standard Tier' },
    referenceDevice: 'iPhone 14 / iPhone 15 / iPad Air M2',
    fpsTarget: '60 FPS Ultra',
    renderScale: '0.90x MetalFX',
    drawCallsMax: '≤ 170',
    ramBudgetMb: '≤ 1300 MB',
    thermalCap: 'Nominal / Fair',
  },
  {
    id: 'ios-high',
    platform: 'ios',
    tier: { tr: 'ProMotion Amiral', en: 'ProMotion Flagship' },
    referenceDevice: 'iPhone 15/16/17 Pro · iPad Pro M4',
    fpsTarget: '120 FPS ProMotion',
    renderScale: '1.00x MetalFX + Volümetrik',
    drawCallsMax: '≤ 240',
    ramBudgetMb: '≤ 1750 MB',
    thermalCap: '< 4.5W Sürekli',
  },
];

export const TOUCH_CONTROL_SPECS: TouchControlSpec[] = [
  {
    id: 'tc-move',
    label: { tr: 'Hareket Joystick', en: 'Move Thumbstick' },
    shortLabel: { tr: 'HAREKET', en: 'MOVE' },
    zone: 'left',
    gesture: { tr: 'Yüzer sol başparmak + yukarı iterek koşu kilidi', en: 'Floating left thumb + push-up sprint lock' },
    twoFingerPos: { x: 18, y: 72 },
    fourFingerPos: { x: 17, y: 74 },
    priority: 'primary',
  },
  {
    id: 'tc-fire-left',
    label: { tr: 'Sol Ateş (Claw)', en: 'Left Fire (Claw)' },
    shortLabel: { tr: 'SOL ATEŞ', en: 'L-FIRE' },
    zone: 'left',
    gesture: { tr: '4 parmak düzeninde sol işaret parmağı ile sabit ateş', en: 'Left index finger trigger in 4-finger claw' },
    twoFingerPos: { x: 14, y: 38 },
    fourFingerPos: { x: 13, y: 24 },
    priority: 'secondary',
  },
  {
    id: 'tc-aim-fire',
    label: { tr: 'Nişan & Ateş', en: 'Aim & Fire' },
    shortLabel: { tr: 'ATEŞ/NİŞAN', en: 'AIM/FIRE' },
    zone: 'right',
    gesture: { tr: 'Sağ başparmak kamera + dinamik ateş & jiro mikro-düzeltme', en: 'Right thumb camera + dynamic fire & gyro micro-aim' },
    twoFingerPos: { x: 84, y: 72 },
    fourFingerPos: { x: 85, y: 74 },
    priority: 'primary',
  },
  {
    id: 'tc-ads',
    label: { tr: 'Dürbün (ADS)', en: 'Scope (ADS)' },
    shortLabel: { tr: 'DÜRBÜN', en: 'SCOPE' },
    zone: 'right',
    gesture: { tr: 'Basılı tut / aç-kapa + nefes tutma odaklanması', en: 'Hold or toggle + breath-hold stabilization' },
    twoFingerPos: { x: 87, y: 42 },
    fourFingerPos: { x: 86, y: 24 },
    priority: 'primary',
  },
  {
    id: 'tc-slide',
    label: { tr: 'Kayma / Eğilme', en: 'Slide / Crouch' },
    shortLabel: { tr: 'KAYMA', en: 'SLIDE' },
    zone: 'right',
    gesture: { tr: 'Koşarken bas: taktik kayma · dururken: eğilme', en: 'Tap while sprinting: tactical slide · idle: crouch' },
    twoFingerPos: { x: 69, y: 82 },
    fourFingerPos: { x: 70, y: 82 },
    priority: 'secondary',
  },
  {
    id: 'tc-ability',
    label: { tr: 'Operatör [X]', en: 'Operator [X]' },
    shortLabel: { tr: 'YETENEK', en: 'SKILL X' },
    zone: 'right',
    gesture: { tr: 'Aktif yetenek + uzun basma ile Kama bitirici', en: 'Active ability + long-press Kama finisher' },
    twoFingerPos: { x: 73, y: 55 },
    fourFingerPos: { x: 74, y: 50 },
    priority: 'secondary',
  },
  {
    id: 'tc-reload',
    label: { tr: 'Şarjör / Plaka', en: 'Reload / Plate' },
    shortLabel: { tr: 'ŞARJÖR', en: 'RELOAD' },
    zone: 'right',
    gesture: { tr: 'Tek dokunuş şarjör · çift dokunuş zırh plakası', en: 'Single tap reload · double tap armor plate' },
    twoFingerPos: { x: 57, y: 82 },
    fourFingerPos: { x: 57, y: 82 },
    priority: 'secondary',
  },
  {
    id: 'tc-buy-ping',
    label: { tr: 'Radyal Satın Al / Ping', en: 'Radial Buy / Ping' },
    shortLabel: { tr: 'SATIN AL', en: 'BUY/PING' },
    zone: 'top',
    gesture: { tr: 'Üst güvenli alanda 5v5 satın alma çarkı ve taktik ping', en: 'Top safe-area radial 5v5 buy wheel & tactical ping' },
    twoFingerPos: { x: 50, y: 24 },
    fourFingerPos: { x: 50, y: 24 },
    priority: 'secondary',
  },
];

export const STORE_CHECKLIST_ITEMS: StoreChecklistItem[] = [
  // Google Play (7 items)
  {
    id: 'gp-1',
    store: 'google_play',
    category: { tr: 'Paketleme', en: 'Packaging' },
    title: { tr: 'Android App Bundle (AAB) & 64-bit (arm64-v8a) zorunluluğu', en: 'Android App Bundle (AAB) & 64-bit (arm64-v8a) compliance' },
    detail: { tr: 'İlk kurulum ≤ 140 MB; 4 harita Play Asset Delivery (fast-follow) paketlerine ayrılmış.', en: 'Initial install ≤ 140 MB; 4 arenas split into Play Asset Delivery fast-follow packs.' },
    ownerAgentCode: 'AND-07',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'gp-2',
    store: 'google_play',
    category: { tr: 'SDK Hedefi', en: 'Target SDK' },
    title: { tr: 'Target API Level 35+ & 16 KB Bellek Sayfası uyumluluğu', en: 'Target API Level 35+ & 16 KB Page Size readiness' },
    detail: { tr: 'Tüm NDK/C++ paylaşımlı kütüphaneleri (.so) 16 KB hizalaması ile derlenmiş.', en: 'All NDK/C++ shared libraries (.so) aligned for 16 KB Android page size.' },
    ownerAgentCode: 'AND-01',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'gp-3',
    store: 'google_play',
    category: { tr: 'Güvenlik', en: 'Security' },
    title: { tr: 'Google Play Integrity API & Firestore güvenlik kuralları eşleşmesi', en: 'Google Play Integrity API & Firestore rules verification' },
    detail: { tr: 'Dereceli maçlarda cihaz bütünlüğü doğrulanır; /players ve /leaderboard kuralları aktif.', en: 'Device integrity verified on Ranked matches; /players & /leaderboard rules active.' },
    ownerAgentCode: 'AND-05',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'gp-4',
    store: 'google_play',
    category: { tr: 'Gizlilik', en: 'Privacy' },
    title: { tr: 'Play Console Data Safety formu & uygulama içi hesap silme URL', en: 'Play Console Data Safety form & in-app account deletion' },
    detail: { tr: 'Firebase Auth/Firestore veri kalemleri beyan edilmiş, tek tıkla hesap silme aktif.', en: 'Firebase Auth/Firestore data types declared with one-tap account deletion.' },
    ownerAgentCode: 'AND-05',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'gp-5',
    store: 'google_play',
    category: { tr: 'İçerik', en: 'Content' },
    title: { tr: 'IARC / PEGI 16+ yaş derecelendirmesi & TR/EN mağaza görselleri', en: 'IARC / PEGI 16+ rating & localized TR/EN store listing' },
    detail: { tr: 'Taktik nişancı şiddet/çevrimiçi etkileşim anketi tamamlanmış, 16:9 oynanış fragmanı hazır.', en: 'Tactical shooter violence & online interaction questionnaire completed with 16:9 trailer.' },
    ownerAgentCode: 'AND-07',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'gp-6',
    store: 'google_play',
    category: { tr: 'Performans', en: 'Performance' },
    title: { tr: 'Android Vitals eşikleri (ANR < %0.47, Crash < %1.09)', en: 'Android Vitals thresholds (ANR < 0.47%, Crash < 1.09%)' },
    detail: { tr: 'Firebase Test Lab 20-cihaz matrisinde termal ve bellek sızıntısı geçişi tamamlandı.', en: 'Passed thermal and memory leak verification on 20-device Firebase Test Lab matrix.' },
    ownerAgentCode: 'AND-07',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'gp-7',
    store: 'google_play',
    category: { tr: 'Ağ', en: 'Networking' },
    title: { tr: 'Çapraz platform lobi & 5G/Wi-Fi el sıkışma doğrulaması', en: 'Cross-play lobby & 5G/Wi-Fi handoff verification' },
    detail: { tr: 'Hücresel ağ geçişlerinde oturum kopmadan maça devam edildiği test edildi.', en: 'Verified zero-drop match continuity across cellular/Wi-Fi network transitions.' },
    ownerAgentCode: 'AND-04',
    mandatory: false,
    defaultChecked: true,
  },

  // Apple App Store (7 items)
  {
    id: 'as-1',
    store: 'app_store',
    category: { tr: 'Kimlik', en: 'Authentication' },
    title: { tr: 'Sign in with Apple (Guideline 4.8) & Hesap Silme (5.1.1v)', en: 'Sign in with Apple (Guideline 4.8) & Account Deletion (5.1.1v)' },
    detail: { tr: 'Google girişi ile eşit belirginlikte Apple ile Giriş ve anında hesap/veri silme akışı.', en: 'Equally prominent Sign in with Apple alongside Google Sign-In plus instant account deletion.' },
    ownerAgentCode: 'IOS-05',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'as-2',
    store: 'app_store',
    category: { tr: 'Gizlilik', en: 'Privacy' },
    title: { tr: 'PrivacyInfo.xcprivacy manifesti & Required Reason API beyanı', en: 'PrivacyInfo.xcprivacy manifest & Required Reason APIs' },
    detail: { tr: 'Uygulama ve tüm SPM paketleri için geçerli gizlilik manifesti ve App Privacy kartları.', en: 'Valid privacy manifest across app + all Swift Package dependencies and App Privacy labels.' },
    ownerAgentCode: 'IOS-07',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'as-3',
    store: 'app_store',
    category: { tr: 'Grafik', en: 'Graphics' },
    title: { tr: 'Metal 3 cihaz gereksinimi & iPhone/iPad Safe Area doğrulaması', en: 'Metal 3 capability flag & iPhone/iPad Safe Area validation' },
    detail: { tr: 'Dynamic Island, Home Indicator ve iPad tam ekran düzenlerinde 0 kırpılma.', en: 'Zero clipping around Dynamic Island, Home Indicator, and iPad aspect ratios.' },
    ownerAgentCode: 'IOS-01',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'as-4',
    store: 'app_store',
    category: { tr: 'Paketleme', en: 'Packaging' },
    title: { tr: 'IPA ≤ 180 MB & On-Demand Resources (ODR) harita paketleri', en: 'IPA ≤ 180 MB & On-Demand Resources (ODR) arena packs' },
    detail: { tr: 'Hücresel indirme sınırı altında hızlı kurulum; 4 harita arka planda indirilir.', en: 'Fast cellular install below threshold with 4 arena packs streamed via ODR.' },
    ownerAgentCode: 'IOS-07',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'as-5',
    store: 'app_store',
    category: { tr: 'Güvenlik', en: 'Security' },
    title: { tr: 'ATS Strict TLS 1.3 & Apple App Attest bütünlük koruması', en: 'ATS Strict TLS 1.3 & Apple App Attest integrity shield' },
    detail: { tr: 'Tüm /ws/matchmaking ve API trafiği TLS 1.3 üzerinden istisnasız şifrelenir.', en: 'All /ws/matchmaking and API traffic encrypted via strict ATS TLS 1.3 without exceptions.' },
    ownerAgentCode: 'IOS-04',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'as-6',
    store: 'app_store',
    category: { tr: 'Test & Beta', en: 'Test & Beta' },
    title: { tr: 'TestFlight dış beta (500 oyuncu) & Instruments Enerji/Metal raporu', en: 'TestFlight external beta (500 testers) & Instruments Energy trace' },
    detail: { tr: 'Crash-Free ≥ %99.7 ve 20 dakikalık oturumda sürekli güç tüketimi < 4.5W.', en: 'Crash-free ≥ 99.7% and sustained 20-minute power draw < 4.5W.' },
    ownerAgentCode: 'IOS-07',
    mandatory: true,
    defaultChecked: true,
  },
  {
    id: 'as-7',
    store: 'app_store',
    category: { tr: 'İnceleme', en: 'App Review' },
    title: { tr: 'App Store Review demo hesabı, yaş derecelendirmesi (12+/17+) & ekran görüntüleri', en: 'App Review demo account, age rating (12+/17+) & screenshots' },
    detail: { tr: '6.9", 6.5" iPhone ve 13" iPad Pro için TR/EN yerelleştirilmiş mağaza görselleri hazır.', en: 'Localized TR/EN screenshots for 6.9", 6.5" iPhone and 13" iPad Pro plus reviewer notes.' },
    ownerAgentCode: 'IOS-03',
    mandatory: true,
    defaultChecked: true,
  },
];
