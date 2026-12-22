# Tonyukuk'un Fedaileri — Mobil Uygulama Mühendislik Planı (7 Android + 7 iOS Ajanı)

Bu belge, **Tonyukuk'un Fedaileri (Sentinels of Tonyukuk)** 3B taktik nişancı oyununun mevcut Web/Three.js, WebSocket (`/ws/matchmaking`) ve Firebase Firestore (`/players`, `/leaderboard`) mimarisinin yerel **Android** ve **iOS** mobil uygulamalarına uçtan uca taşınması için **14 uzman mühendislik ajanı** tarafından hazırlanan teknik yol haritasını özetler.

---

## 1. Android Mühendislik Timi (7 Ajan)

| Kod | Ajan & Rol | Teknoloji Yığını | Eşleşen Web Modülleri | Ana KPI Hedefi |
| :--- | :--- | :--- | :--- | :--- |
| **AND-01** | **Alp Er** — Vulkan 1.3 & Shader Mimarı | Vulkan 1.3, NDK C++20, GLES 3.2, Swappy, ASTC | `renderPipeline.ts`, `textures.ts`, `skinMaterials.ts`, `vfxParticles.ts` | Orta segment ≥ 60 FPS, ≤ 41°C, 0 ms shader takılması |
| **AND-02** | **Kıvanç** — Dokunmatik, Jiroskop & Haptik Uzmanı | MotionEvent, SensorManager Gyro, VibrationEffect, Jetpack Compose | `engineInput.ts`, `movementController.ts`, `fireControl.ts`, `playerSettings.ts` | < 16 ms dokunma gecikmesi, 2/4 parmak claw düzenleyici |
| **AND-03** | **Selçuk** — Çekirdek Oyun & Fizik Köprüsü | C++20 Shared Core, JNI Zero-Copy, Coroutines, FlatBuffers | `rules.ts`, `combatDamage.ts`, `tacticalAi.ts`, `operatorAbilities.ts` | Tick < 3.2 ms, maç içi 0 GC duraklaması |
| **AND-04** | **Barış** — Çok Oyunculu & Netcode Mimarı | OkHttp WebSocket, QUIC/Cronet, Protobuf v2, ConnectivityManager | `multiplayerClient.ts`, `multiplayerProtocol.ts`, `server.ts` | < 18 KB/sn bant genişliği, < 1.2 sn Wi-Fi↔5G geçişi |
| **AND-05** | **Defne** — Firebase Bulut & Güvenlik Lideri | Firebase Android BoM, Credential Manager, Play Games v2, Play Integrity | `firebase.ts`, `cloudProfile.ts`, `rankedLeague.ts`, `firestore.rules` | Web↔Android↔iOS kayıpsız RP/kaplama, %100 Play Integrity |
| **AND-06** | **Ozan** — Uzamsal Ses & Oboe Mühendisi | Google Oboe C++, AAudio Exclusive, Resonance HRTF, AudioFocus | `audio.ts`, `spatialAudioMath.ts`, `dynamicMusic.ts` | < 20 ms ses gecikmesi, 32 kanal < %4 CPU |
| **AND-07** | **Ece** — Play Console, Paketleme & QA Lideri | Gradle KTS, AAB + Play Asset Delivery, Baseline Profiles, Firebase Test Lab | `package.json`, `locales.ts`, `metadata.json` | İlk AAB ≤ 140 MB, açılış < 4.5 sn, Crash-Free ≥ %99.6 |

---

## 2. iOS Mühendislik Timi (7 Ajan)

| Kod | Ajan & Rol | Teknoloji Yığını | Eşleşen Web Modülleri | Ana KPI Hedefi |
| :--- | :--- | :--- | :--- | :--- |
| **IOS-01** | **Kaan** — Metal 3 & Apple Silicon Lideri | Metal 3 TBDR, MetalFX Spatial, MTLBinaryArchive, ProMotion 120Hz | `renderPipeline.ts`, `textures.ts`, `skinMaterials.ts`, `vfxParticles.ts` | iPhone Pro 120 FPS, iPhone SE 3 / 13 sabit 60 FPS, < 4.5W |
| **IOS-02** | **Mira** — Multi-Touch, CoreMotion & CoreHaptics Uzmanı | 120Hz CoalescedTouches, CoreMotion, CoreHaptics AHAP, GCController | `engineInput.ts`, `movementController.ts`, `fireControl.ts`, `playerSettings.ts` | Dynamic Island güvenli 4-claw HUD, AHAP silah haptiği |
| **IOS-03** | **Zeynep** — SwiftUI Arayüz & Silah Atölyesi Mimarı | SwiftUI, Metal View Bridge, String Catalogs, Dynamic Type | `TitleOverlay.tsx`, `GunsmithModal.tsx`, `GunsmithPreview3D.tsx`, `BuyMenuModal.tsx` | ≥ 44×44 pt hedefler, < 120 ms Gunsmith geçişi, %100 TR/EN |
| **IOS-04** | **Emre** — iOS Ağ & Çok Oyunculu Mühendisi | Network.framework (NWConnection), NWPathMonitor, TLS 1.3/ATS, Swift Actor | `multiplayerClient.ts`, `multiplayerProtocol.ts`, `lobbyManager.ts` | < 35 ms çapraz oyun sapması, kopmasız 5G/Wi-Fi geçişi |
| **IOS-05** | **Sude** — Apple Kimlik, Firebase & Game Center Lideri | Firebase iOS SPM, Sign in with Apple (4.8), GameKit, App Attest, Keychain | `firebase.ts`, `cloudProfile.ts`, `rankedLeague.ts`, `firebase-blueprint.json` | Guideline 4.8 & 5.1.1(v) tam uyumu, tek hesap çapraz kayıt |
| **IOS-06** | **Kerem** — AVAudioEngine & PHASE Ses Mühendisi | Apple PHASE, AVAudioEngine, AVAudioSession, AirPods Spatial Audio | `audio.ts`, `spatialAudioMath.ts`, `dynamicMusic.ts` | < %3.5 CPU, arama/Siri kesintisinde 0 ses kaybı |
| **IOS-07** | **İrem** — Xcode Cloud, Instruments & App Store Lideri | Xcode Cloud, Fastlane Match, On-Demand Resources, PrivacyInfo.xcprivacy | `package.json`, `index.html`, `metadata.json` | İlk IPA ≤ 180 MB (ODR), Crash-Free ≥ %99.7, ilk onay |

---

## 3. 16 Haftalık Uygulama Yol Haritası

1. **Faz 1 (H1–H3) — Ortak Çekirdek & Mimari Temel** (`AND-03`, `IOS-03`): C++20 ortak balistik/kural çekirdeği, mobil proje iskeletleri ve `locales.ts` → Android `strings.xml` / iOS `.xcstrings` otomatik köprüsü.
2. **Faz 2 (H4–H6) — Vulkan 1.3 & Metal 3 Grafik Motoru** (`AND-01`, `IOS-01`, `AND-03`): 4 arena, 6 operatör, volümetrik duman ve Neo-Göktürk silah kaplamalarının 60–120 FPS hedefiyle taşınması.
3. **Faz 3 (H7–H9) — Mobil Kontroller, Jiroskop & Silah Atölyesi UX** (`AND-02`, `IOS-02`, `IOS-03`): 2/4 parmak claw HUD düzenleyici, jiroskop nişan, 360° 5-yuvalı Silah Atölyesi ve radyal 5v5 satın alma çarkı.
4. **Faz 4 (H10–H11) — Mobil Netcode, Firebase Bulut & Çapraz Oyun** (`AND-04`, `IOS-04`, `AND-05`, `IOS-05`): Protobuf v2 ikili çerçeveleme, 5G↔Wi-Fi kurtarma, Sign in with Apple / Google hesap bağlama ve anti-hile doğrulaması.
5. **Faz 5 (H12–H14) — Uzamsal Ses, Termal/Pil Optimizasyonu & Kapalı Beta** (`AND-06`, `IOS-06`, `AND-01`, `IOS-01`, `AND-02`, `IOS-02`): Oboe/PHASE 3B ses, haptik geri tepme ve 500 oyunculu TestFlight + Google Play kapalı betası.
6. **Faz 6 (H15–H16) — Mağaza Sertifikasyonu & Küresel Lansman** (`AND-07`, `IOS-07`): AAB/Play Asset Delivery, IPA/ODR, Data Safety, `PrivacyInfo.xcprivacy`, PEGI/IARC derecelendirme ve %10 → %50 → %100 kademeli yayın.

---

## 4. Cihaz Performans & Termal Bütçeleri

- **Android Giriş (SD 695 / 4 GB):** 45–60 FPS · 0.70x DRS · ≤ 110 Draw Calls · ≤ 950 MB RAM · ≤ 40°C
- **Android Orta (SD 7+ Gen 3 / 8 GB):** 60 FPS Sabit · 0.85x DRS · ≤ 160 Draw Calls · ≤ 1350 MB RAM · ≤ 41°C
- **Android Amiral (SD 8 Gen 3/4 / 12 GB):** 90–120 FPS · 1.00x + Volümetrik · ≤ 220 Draw Calls · ≤ 1800 MB RAM · ≤ 42°C
- **iOS Giriş (iPhone SE 3 / iPhone 12):** 60 FPS Sabit · 0.75x MetalFX · ≤ 120 Draw Calls · ≤ 900 MB RAM · Nominal/Fair
- **iOS Standart (iPhone 14/15 / iPad Air M2):** 60 FPS Ultra · 0.90x MetalFX · ≤ 170 Draw Calls · ≤ 1300 MB RAM · Nominal/Fair
- **iOS Amiral (iPhone 15–17 Pro / iPad Pro M4):** 120 FPS ProMotion · 1.00x MetalFX · ≤ 240 Draw Calls · ≤ 1750 MB RAM · < 4.5W Sürekli

---

## 5. Mağaza Yayın Kapıları

- **Google Play Console:** AAB ≤ 140 MB + Play Asset Delivery, Target API 35+ & 16 KB page-size alignment, Play Integrity API, Data Safety + hesap silme URL, PEGI 16+ / IARC, Android Vitals (ANR < %0.47, Crash < %1.09).
- **Apple App Store Connect:** Sign in with Apple (Guideline 4.8) + Hesap Silme (5.1.1v), `PrivacyInfo.xcprivacy`, Metal 3 & Safe Area doğrulaması, IPA ≤ 180 MB + ODR, ATS Strict TLS 1.3 + App Attest, TestFlight 500-oyuncu beta raporu, 6.9"/6.5"/13" yerelleştirilmiş ekran görüntüleri.
