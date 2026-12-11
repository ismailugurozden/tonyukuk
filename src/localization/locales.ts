export type LocaleCode = 'tr-TR' | 'en-US';

export type LocalizationKey =
  | 'GAME_TITLE'
  | 'GAME_SUBTITLE'
  | 'UI_CTA_DEPLOY'
  | 'UI_CTA_GUNSMITH'
  | 'UI_CTA_OPERATORS'
  | 'UI_CTA_RESUME'
  | 'UI_CTA_RESTART'
  | 'UI_CTA_TITLE'
  | 'UI_CTA_PLAY_AGAIN'
  | 'UI_CTA_BACK'
  | 'UI_CTA_EQUIP'
  | 'UI_CTA_BUY'
  | 'UI_CTA_OWNED'
  | 'UI_CTA_CLOSE'
  | 'UI_LANG_LABEL'
  | 'UI_CONTROL_HINTS'
  | 'UI_HUD_HP'
  | 'UI_HUD_ARMOR'
  | 'UI_HUD_AMMO'
  | 'UI_HUD_RELOAD'
  | 'UI_HUD_RELOADING'
  | 'UI_HUD_CREDITS'
  | 'UI_HUD_SCORE'
  | 'UI_HUD_ROUND'
  | 'UI_HUD_PHASE_BUY'
  | 'UI_HUD_PHASE_ACTIVE'
  | 'UI_HUD_PHASE_PLANTED'
  | 'UI_HUD_PHASE_END'
  | 'UI_HUD_ABILITY_READY'
  | 'UI_HUD_ABILITY_ACTIVE'
  | 'UI_HUD_ABILITY_COOLDOWN'
  | 'UI_HUD_SMOKE'
  | 'UI_HUD_FLASH'
  | 'UI_HUD_PLATE'
  | 'UI_HUD_BUY_PROMPT'
  | 'UI_HUD_PLANT_PROMPT'
  | 'UI_HUD_DEFUSE_PROMPT'
  | 'UI_HUD_SWITCH_PROMPT'
  | 'UI_HUD_ZIPLINE_PROMPT'
  | 'UI_HUD_EXTRACT_PROMPT'
  | 'UI_HUD_LOOT_PROMPT'
  | 'UI_HUD_CLICK_TO_AIM'
  | 'UI_HUD_EMP_PHASE'
  | 'UI_HUD_EMP_WARNING'
  | 'UI_HUD_DAM_OPEN'
  | 'UI_HUD_POWER_OUT'
  | 'UI_HUD_NVG_ACTIVE'
  | 'UI_HUD_HEADSHOT'
  | 'UI_HUD_ELIMINATED'
  | 'UI_HUD_STREAK_READY'
  | 'UI_HUD_CAMERA_FPP'
  | 'UI_HUD_CAMERA_TPP'
  | 'UI_HUD_SLIDE_READY'
  | 'UI_HUD_STEALTH_WALK'
  | 'UI_HUD_CROUCH'
  | 'UI_HUD_PLANTING'
  | 'UI_HUD_DEFUSING'
  | 'UI_HUD_PLATING'
  | 'UI_HUD_DEFEND_CORE'
  | 'UI_HUD_CLOAK_ACTIVE'
  | 'UI_HUD_BILGE_SENSE'
  | 'UI_HUD_MUTE'
  | 'UI_HUD_UNMUTE'
  | 'UI_HUD_PAUSE'
  | 'UI_MODAL_PAUSED_TITLE'
  | 'UI_MODAL_VICTORY_TITLE'
  | 'UI_MODAL_DEFEAT_TITLE'
  | 'UI_MODAL_BUY_TITLE'
  | 'UI_STAT_ELIMS'
  | 'UI_STAT_HEADSHOTS'
  | 'UI_STAT_ACCURACY'
  | 'UI_STAT_DAMAGE'
  | 'UI_STAT_ROUNDS'
  | 'UI_STAT_SURVIVED'
  | 'UI_GUNSMITH_TITLE'
  | 'UI_GUNSMITH_SLOT_MUZZLE'
  | 'UI_GUNSMITH_SLOT_OPTIC'
  | 'UI_GUNSMITH_SLOT_STOCK'
  | 'UI_GUNSMITH_SLOT_MAGAZINE'
  | 'UI_GUNSMITH_SLOT_UNDERBARREL'
  | 'UI_GUNSMITH_STAT_DMG'
  | 'UI_GUNSMITH_STAT_RPM'
  | 'UI_GUNSMITH_STAT_RECOIL'
  | 'UI_GUNSMITH_STAT_VELOCITY'
  | 'UI_GUNSMITH_STAT_ADS'
  | 'UI_GUNSMITH_STAT_STEALTH'
  | 'UI_MODE_SECTION'
  | 'UI_OPERATOR_SECTION'
  | 'UI_WEAPON_SECTION'
  | 'MODE_OTUKEN_NAME'
  | 'MODE_OTUKEN_DESC'
  | 'MODE_RAID_NAME'
  | 'MODE_RAID_DESC'
  | 'MODE_BR_NAME'
  | 'MODE_BR_DESC'
  | 'MODE_EXTRACTION_NAME'
  | 'MODE_EXTRACTION_DESC'
  | 'MAP_SILK_CITADEL_NAME'
  | 'MAP_CASPIAN_RIG_NAME'
  | 'MAP_ORKHON_VALLEY_NAME'
  | 'MAP_ALTAI_VAULT_NAME'
  | 'CALLOUT_SITE_A'
  | 'CALLOUT_MID'
  | 'CALLOUT_SITE_B'
  | 'CALLOUT_DAM'
  | 'CALLOUT_RADAR'
  | 'CALLOUT_EXTRACT'
  | 'OP_BORTE_NAME'
  | 'OP_BORTE_CALLSIGN'
  | 'OP_BORTE_ROLE'
  | 'OP_BORTE_ACTIVE'
  | 'OP_BORTE_PASSIVE'
  | 'OP_TUGRUL_NAME'
  | 'OP_TUGRUL_CALLSIGN'
  | 'OP_TUGRUL_ROLE'
  | 'OP_TUGRUL_ACTIVE'
  | 'OP_TUGRUL_PASSIVE'
  | 'OP_ALMILA_NAME'
  | 'OP_ALMILA_CALLSIGN'
  | 'OP_ALMILA_ROLE'
  | 'OP_ALMILA_ACTIVE'
  | 'OP_ALMILA_PASSIVE'
  | 'OP_KURSAD_NAME'
  | 'OP_KURSAD_CALLSIGN'
  | 'OP_KURSAD_ROLE'
  | 'OP_KURSAD_ACTIVE'
  | 'OP_KURSAD_PASSIVE'
  | 'OP_TOMRIS_NAME'
  | 'OP_TOMRIS_CALLSIGN'
  | 'OP_TOMRIS_ROLE'
  | 'OP_TOMRIS_ACTIVE'
  | 'OP_TOMRIS_PASSIVE'
  | 'OP_BILGE_NAME'
  | 'OP_BILGE_CALLSIGN'
  | 'OP_BILGE_ROLE'
  | 'OP_BILGE_ACTIVE'
  | 'OP_BILGE_PASSIVE'
  | 'WPN_MPT76X_NAME'
  | 'WPN_AK38_NAME'
  | 'WPN_KIRGIZ9_NAME'
  | 'WPN_BORA338_NAME'
  | 'WPN_TURAN12_NAME'
  | 'WPN_SARSILMAZ9X_NAME'
  | 'WPN_KAMA_NAME'
  | 'WPN_CLASS_AR'
  | 'WPN_CLASS_SMG'
  | 'WPN_CLASS_SR'
  | 'WPN_CLASS_SG'
  | 'WPN_CLASS_PISTOL'
  | 'WPN_CLASS_MELEE'
  | 'ATT_NONE'
  | 'ATT_MUZ_SUPPRESSOR'
  | 'ATT_MUZ_COMPENSATOR'
  | 'ATT_MUZ_FLASH_HIDER'
  | 'ATT_OPT_HOLO'
  | 'ATT_OPT_ACOG'
  | 'ATT_OPT_REFLEX'
  | 'ATT_STK_CARBON'
  | 'ATT_STK_HEAVY'
  | 'ATT_STK_FOLDING'
  | 'ATT_MAG_EXTENDED'
  | 'ATT_MAG_FAST'
  | 'ATT_MAG_AP'
  | 'ATT_UND_ANGLED'
  | 'ATT_UND_VERTICAL'
  | 'ATT_UND_LASER'
  | 'STREAK_UAV'
  | 'STREAK_JAMMER'
  | 'STREAK_MORTAR'
  | 'STREAK_SUPPLY'
  | 'BUY_DEFUSE_KIT'
  | 'BUY_ARMOR_LV2'
  | 'BUY_ARMOR_LV4'
  | 'BUY_SMOKE'
  | 'BUY_FLASH'
  | 'UI_GFX_TITLE'
  | 'UI_GFX_QUALITY'
  | 'UI_GFX_ULTRA'
  | 'UI_GFX_HIGH'
  | 'UI_GFX_BALANCED'
  | 'UI_GFX_SCALE'
  | 'UI_GFX_VOLUMETRICS'
  | 'UI_GFX_ON'
  | 'UI_GFX_OFF';

export const LOCALIZATION_TABLE: Record<LocaleCode, Record<LocalizationKey, string>> = {
  'tr-TR': {
    GAME_TITLE: "TONYUKUK'UN FEDAİLERİ",
    GAME_SUBTITLE: '2038 Avrasya Neo-Göktürk Taktik Operasyonları',
    UI_CTA_DEPLOY: 'GÖREVE BAŞLA',
    UI_CTA_GUNSMITH: 'Silah Atölyesi',
    UI_CTA_OPERATORS: 'Fedai Seç',
    UI_CTA_RESUME: 'Devam Et',
    UI_CTA_RESTART: 'Yeniden Başlat',
    UI_CTA_TITLE: 'Ana Menü',
    UI_CTA_PLAY_AGAIN: 'Tekrar Oyna',
    UI_CTA_BACK: 'Geri',
    UI_CTA_EQUIP: 'Kuşan',
    UI_CTA_BUY: 'Satın Al',
    UI_CTA_OWNED: 'Mevcut',
    UI_CTA_CLOSE: 'Kapat',
    UI_LANG_LABEL: 'TR',
    UI_CONTROL_HINTS: 'WASD Hareket · Shift Sessiz · C Kayma · Q/E Eğilme · Space Zıpla/Aş · Sol Tık Ateş · Sağ Tık Nişan · R Şarjör · X Yetenek · G Sis · B Market · P Duraklat',
    UI_HUD_HP: 'SAĞLIK',
    UI_HUD_ARMOR: 'ZIRH',
    UI_HUD_AMMO: 'MERMİ',
    UI_HUD_RELOAD: 'ŞARJÖR [R]',
    UI_HUD_RELOADING: 'DOLDURULUYOR...',
    UI_HUD_CREDITS: 'KREDİ',
    UI_HUD_SCORE: 'SKOR',
    UI_HUD_ROUND: 'TUR',
    UI_HUD_PHASE_BUY: 'SATIN ALMA FAZI',
    UI_HUD_PHASE_ACTIVE: 'OPERASYON AKTİF',
    UI_HUD_PHASE_PLANTED: 'VERİ ÇEKİRDEĞİ KURULDU',
    UI_HUD_PHASE_END: 'TUR SONU',
    UI_HUD_ABILITY_READY: 'HAZIR',
    UI_HUD_ABILITY_ACTIVE: 'AKTİF',
    UI_HUD_ABILITY_COOLDOWN: 'BEKLEME',
    UI_HUD_SMOKE: 'SİS [G]',
    UI_HUD_FLASH: 'FLAŞ [F]',
    UI_HUD_PLATE: 'PLAKA [4]',
    UI_HUD_BUY_PROMPT: 'MARKET [B]',
    UI_HUD_PLANT_PROMPT: '[E Basılı Tut] Veri Çekirdeğini Kur',
    UI_HUD_DEFUSE_PROMPT: '[E Basılı Tut] Veri Çekirdeğini İmha Et',
    UI_HUD_SWITCH_PROMPT: '[E] Şalter Odası (45 sn Kesinti)',
    UI_HUD_ZIPLINE_PROMPT: '[E] Zipline Hattını Kullan',
    UI_HUD_EXTRACT_PROMPT: '[E] Tahliye Sinyalini Başlat',
    UI_HUD_LOOT_PROMPT: '[E] İkmal Sandığını Aç',
    UI_HUD_CLICK_TO_AIM: 'Nişan kilitlemek için ekrana tıkla (veya Ok tuşları)',
    UI_HUD_EMP_PHASE: 'EMP FAZI',
    UI_HUD_EMP_WARNING: 'EMP BÖLGESİ DIŞINDASIN!',
    UI_HUD_DAM_OPEN: 'ORHUN BARAJI KAPAKLARI AÇILDI',
    UI_HUD_POWER_OUT: 'ELEKTRİK KESİLDİ',
    UI_HUD_NVG_ACTIVE: 'GECE GÖRÜŞÜ AKTİF',
    UI_HUD_HEADSHOT: 'KAFA İSABETİ',
    UI_HUD_ELIMINATED: 'ETKİSİZ HALE GETİRİLDİ',
    UI_HUD_STREAK_READY: 'SKOR SERİSİ HAZIR [T]',
    UI_HUD_CAMERA_FPP: 'FPP',
    UI_HUD_CAMERA_TPP: 'TPP [V]',
    UI_HUD_SLIDE_READY: 'KAYMA',
    UI_HUD_STEALTH_WALK: '0 dB SESSİZ',
    UI_HUD_CROUCH: 'ÇÖMELİK',
    UI_HUD_PLANTING: 'ÇEKİRDEK KURULUYOR...',
    UI_HUD_DEFUSING: 'ÇEKİRDEK İMHA EDİLİYOR...',
    UI_HUD_PLATING: 'ZIRH PLAKASI TAKILIYOR...',
    UI_HUD_DEFEND_CORE: 'VERİ ÇEKİRDEĞİNİ KORU',
    UI_HUD_CLOAK_ACTIVE: 'OPTİK PELERİN AKTİF',
    UI_HUD_BILGE_SENSE: '15m RADAR ALGILAMA',
    UI_HUD_MUTE: 'Sesi Kapat',
    UI_HUD_UNMUTE: 'Sesi Aç',
    UI_HUD_PAUSE: 'Duraklat',
    UI_MODAL_PAUSED_TITLE: 'OPERASYON DURAKLATILDI',
    UI_MODAL_VICTORY_TITLE: 'ZAFER — GÖREV TAMAMLANDI',
    UI_MODAL_DEFEAT_TITLE: 'OPERASYON BAŞARISIZ',
    UI_MODAL_BUY_TITLE: 'TAKTİK İKMAL MARKETİ',
    UI_STAT_ELIMS: 'Eleme',
    UI_STAT_HEADSHOTS: 'Kafa İsabeti',
    UI_STAT_ACCURACY: 'İsabet Oranı',
    UI_STAT_DAMAGE: 'Toplam Hasar',
    UI_STAT_ROUNDS: 'Tur Skoru',
    UI_STAT_SURVIVED: 'Süre',
    UI_GUNSMITH_TITLE: '5 YUVALI SİLAH ATÖLYESİ',
    UI_GUNSMITH_SLOT_MUZZLE: 'Namlu',
    UI_GUNSMITH_SLOT_OPTIC: 'Optik',
    UI_GUNSMITH_SLOT_STOCK: 'Dipçik',
    UI_GUNSMITH_SLOT_MAGAZINE: 'Şarjör',
    UI_GUNSMITH_SLOT_UNDERBARREL: 'Alt Gövde',
    UI_GUNSMITH_STAT_DMG: 'Hasar',
    UI_GUNSMITH_STAT_RPM: 'Atış Hızı',
    UI_GUNSMITH_STAT_RECOIL: 'Kontrol',
    UI_GUNSMITH_STAT_VELOCITY: 'Mermi Hızı',
    UI_GUNSMITH_STAT_ADS: 'Nişan Hızı',
    UI_GUNSMITH_STAT_STEALTH: 'Gizlilik',
    UI_MODE_SECTION: 'Operasyon Modu',
    UI_OPERATOR_SECTION: 'Uzman Fedai',
    UI_WEAPON_SECTION: 'Ana Silah',
    MODE_OTUKEN_NAME: 'Ötüken Muhafızı (5v5)',
    MODE_OTUKEN_DESC: 'MR12 kredi ekonomisi, Veri Çekirdeği kur/imha ve 3 koridorlu İpek Kalesi.',
    MODE_RAID_NAME: 'Akın (6v6 MP)',
    MODE_RAID_DESC: 'Hazar Platformu 3 katlı açık deniz çatışması, Zipline hatları ve 4 Skor Serisi.',
    MODE_BR_NAME: 'Bozkır Kuşatması (BR)',
    MODE_BR_DESC: 'Orhun Vadisi, 6 fazlı EMP çemberi, Tier 1–4 ganimet ve FPP/TPP geçişi.',
    MODE_EXTRACTION_NAME: 'Kervan Baskını (Tahliye)',
    MODE_EXTRACTION_DESC: 'Altay Sığınağı yeraltı tesisi, 45 sn elektrik kesintisi, kasa ganimeti ve tahliye.',
    MAP_SILK_CITADEL_NAME: 'İpek Kalesi',
    MAP_CASPIAN_RIG_NAME: 'Hazar Platformu',
    MAP_ORKHON_VALLEY_NAME: 'Orhun Vadisi',
    MAP_ALTAI_VAULT_NAME: 'Altay Sığınağı',
    CALLOUT_SITE_A: 'A · Kervansaray',
    CALLOUT_MID: 'Orta · Kemerli Geçit',
    CALLOUT_SITE_B: 'B · Sunucu Mahzeni',
    CALLOUT_DAM: 'Orhun Barajı',
    CALLOUT_RADAR: 'Altay Radarı',
    CALLOUT_EXTRACT: 'Tahliye Helipad',
    OP_BORTE_NAME: 'Börte',
    OP_BORTE_CALLSIGN: 'Kül-Göz',
    OP_BORTE_ROLE: 'Keşif',
    OP_BORTE_ACTIVE: '45m Kuzgun Termal İHA (6 sn duvar arkası tarama)',
    OP_BORTE_PASSIVE: 'Çömelikte 0 dB ayak sesi',
    OP_TUGRUL_NAME: 'Tuğrul',
    OP_TUGRUL_CALLSIGN: 'Demir-Kalkan',
    OP_TUGRUL_ROLE: 'Öncü',
    OP_TUGRUL_ACTIVE: '350 HP Balistik Kalkan + Ön Flaş',
    OP_TUGRUL_PASSIVE: 'Patlayıcı hasarı -%20',
    OP_ALMILA_NAME: 'Almila',
    OP_ALMILA_CALLSIGN: 'Şifa-Eli',
    OP_ALMILA_ROLE: 'Destek',
    OP_ALMILA_ACTIVE: '20m Nano-Stim Anlık İyileştirme',
    OP_ALMILA_PASSIVE: 'Zırh ve şarjör +%25 hızlı',
    OP_KURSAD_NAME: 'Kürşad',
    OP_KURSAD_CALLSIGN: 'Kıvılcım',
    OP_KURSAD_ROLE: 'Saldırı',
    OP_KURSAD_ACTIVE: '12m EMP Şok Hücresi (8 sn düşman/taret kilidi)',
    OP_KURSAD_PASSIVE: 'Eleme sonrası 3 sn +%18 hızlı şarjör',
    OP_TOMRIS_NAME: 'Tomris',
    OP_TOMRIS_CALLSIGN: 'Boz-Gölge',
    OP_TOMRIS_ROLE: 'Sızma',
    OP_TOMRIS_ACTIVE: '7 sn Optik Kırılma Pelerini (ateşte iptal)',
    OP_TOMRIS_PASSIVE: 'Bıçakla koşu +%15 hız',
    OP_BILGE_NAME: 'Bilge',
    OP_BILGE_CALLSIGN: 'Orhun-01',
    OP_BILGE_ROLE: 'Mühendis',
    OP_BILGE_ACTIVE: '200 HP Otonom Baskı Tareti',
    OP_BILGE_PASSIVE: '15m duvar arkası tuzak/hedef görüşü',
    WPN_MPT76X_NAME: 'MPT-76X',
    WPN_AK38_NAME: 'AK-38 Bozkır',
    WPN_KIRGIZ9_NAME: 'Kırgız-9',
    WPN_BORA338_NAME: 'Bora-338',
    WPN_TURAN12_NAME: 'Turan-12',
    WPN_SARSILMAZ9X_NAME: 'Sarsılmaz-9X',
    WPN_KAMA_NAME: 'Taktik Kama',
    WPN_CLASS_AR: 'Piyade Tüfeği',
    WPN_CLASS_SMG: 'Hafif Makineli',
    WPN_CLASS_SR: 'Keskin Nişancı',
    WPN_CLASS_SG: 'Pompalı Tüfek',
    WPN_CLASS_PISTOL: 'Tabanca',
    WPN_CLASS_MELEE: 'Yakın Dövüş',
    ATT_NONE: 'Standart',
    ATT_MUZ_SUPPRESSOR: 'Karbon Susturucu',
    ATT_MUZ_COMPENSATOR: 'Bozkır Kompansatör',
    ATT_MUZ_FLASH_HIDER: 'Alev Gizleyen',
    ATT_OPT_HOLO: 'Göktürk Holo 1.5x',
    ATT_OPT_ACOG: 'Altay ACOG 3.0x',
    ATT_OPT_REFLEX: 'Kuzgun Refleks 1.2x',
    ATT_STK_CARBON: 'Karbon İskelet Dipçik',
    ATT_STK_HEAVY: 'Ağır Denge Dipçiği',
    ATT_STK_FOLDING: 'Katlanır Hücum Dipçiği',
    ATT_MAG_EXTENDED: 'Uzatılmış Şarjör',
    ATT_MAG_FAST: 'Hızlı Çekim Şarjör',
    ATT_MAG_AP: 'Zırh Delici Çekirdek',
    ATT_UND_ANGLED: 'Açılı Ön Kabza',
    ATT_UND_VERTICAL: 'Dikey Denge Kabzası',
    ATT_UND_LASER: 'Turkuaz Taktik Lazer',
    STREAK_UAV: 'Mikro İHA (450)',
    STREAK_JAMMER: 'Sinyal Karıştırıcı (600)',
    STREAK_MORTAR: 'Havan Saldırısı (850)',
    STREAK_SUPPLY: 'İkmal Sandığı (1100)',
    BUY_DEFUSE_KIT: 'İmha Kiti (3.5 sn)',
    BUY_ARMOR_LV2: 'Sv 2 Seramik Zırh',
    BUY_ARMOR_LV4: 'Sv 4 Obsidyen Zırh',
    BUY_SMOKE: 'Hacimsel 3D Sis',
    BUY_FLASH: 'Taktik Flaş Bombası',
    UI_GFX_TITLE: 'GRAFİK VE ÖLÇEKLEME',
    UI_GFX_QUALITY: 'Kalite',
    UI_GFX_ULTRA: 'Ultra',
    UI_GFX_HIGH: 'Yüksek',
    UI_GFX_BALANCED: 'Dengeli',
    UI_GFX_SCALE: 'Ölçek',
    UI_GFX_VOLUMETRICS: 'Hacimsel Işık',
    UI_GFX_ON: 'Açık',
    UI_GFX_OFF: 'Kapalı',
  },
  'en-US': {
    GAME_TITLE: 'SENTINELS OF TONYUKUK',
    GAME_SUBTITLE: '2038 Eurasian Neo-Göktürk Tactical Operations',
    UI_CTA_DEPLOY: 'DEPLOY TO OPERATION',
    UI_CTA_GUNSMITH: 'Gunsmith',
    UI_CTA_OPERATORS: 'Operators',
    UI_CTA_RESUME: 'Resume',
    UI_CTA_RESTART: 'Restart',
    UI_CTA_TITLE: 'Main Menu',
    UI_CTA_PLAY_AGAIN: 'Play Again',
    UI_CTA_BACK: 'Back',
    UI_CTA_EQUIP: 'Equip',
    UI_CTA_BUY: 'Purchase',
    UI_CTA_OWNED: 'Owned',
    UI_CTA_CLOSE: 'Close',
    UI_LANG_LABEL: 'EN',
    UI_CONTROL_HINTS: 'WASD Move · Shift Silent · C Slide · Q/E Peek · Space Jump/Vault · LMB Fire · RMB Aim · R Reload · X Ability · G Smoke · B Buy · P Pause',
    UI_HUD_HP: 'HEALTH',
    UI_HUD_ARMOR: 'ARMOR',
    UI_HUD_AMMO: 'AMMO',
    UI_HUD_RELOAD: 'RELOAD [R]',
    UI_HUD_RELOADING: 'RELOADING...',
    UI_HUD_CREDITS: 'CREDITS',
    UI_HUD_SCORE: 'SCORE',
    UI_HUD_ROUND: 'ROUND',
    UI_HUD_PHASE_BUY: 'BUY PHASE',
    UI_HUD_PHASE_ACTIVE: 'OPERATION ACTIVE',
    UI_HUD_PHASE_PLANTED: 'DATA CORE ARMED',
    UI_HUD_PHASE_END: 'ROUND COMPLETE',
    UI_HUD_ABILITY_READY: 'READY',
    UI_HUD_ABILITY_ACTIVE: 'ACTIVE',
    UI_HUD_ABILITY_COOLDOWN: 'RECHARGING',
    UI_HUD_SMOKE: 'SMOKE [G]',
    UI_HUD_FLASH: 'FLASH [F]',
    UI_HUD_PLATE: 'PLATE [4]',
    UI_HUD_BUY_PROMPT: 'BUY MENU [B]',
    UI_HUD_PLANT_PROMPT: '[Hold E] Plant Data Core',
    UI_HUD_DEFUSE_PROMPT: '[Hold E] Defuse Data Core',
    UI_HUD_SWITCH_PROMPT: '[E] Breaker Room (45s Blackout)',
    UI_HUD_ZIPLINE_PROMPT: '[E] Ride Zipline',
    UI_HUD_EXTRACT_PROMPT: '[E] Call Extraction',
    UI_HUD_LOOT_PROMPT: '[E] Open Supply Crate',
    UI_HUD_CLICK_TO_AIM: 'Click viewport to lock aim (or use Arrow keys)',
    UI_HUD_EMP_PHASE: 'EMP RING',
    UI_HUD_EMP_WARNING: 'OUTSIDE EMP SAFE ZONE!',
    UI_HUD_DAM_OPEN: 'ORKHON DAM FLOODGATES OPENED',
    UI_HUD_POWER_OUT: 'FACILITY BLACKOUT',
    UI_HUD_NVG_ACTIVE: 'NIGHT VISION ACTIVE',
    UI_HUD_HEADSHOT: 'HEADSHOT',
    UI_HUD_ELIMINATED: 'ELIMINATED',
    UI_HUD_STREAK_READY: 'SCORESTREAK READY [T]',
    UI_HUD_CAMERA_FPP: 'FPP',
    UI_HUD_CAMERA_TPP: 'TPP [V]',
    UI_HUD_SLIDE_READY: 'SLIDE',
    UI_HUD_STEALTH_WALK: '0 dB SILENT',
    UI_HUD_CROUCH: 'CROUCH',
    UI_HUD_PLANTING: 'ARMING DATA CORE...',
    UI_HUD_DEFUSING: 'DEFUSING DATA CORE...',
    UI_HUD_PLATING: 'EQUIPPING ARMOR PLATE...',
    UI_HUD_DEFEND_CORE: 'DEFEND THE DATA CORE',
    UI_HUD_CLOAK_ACTIVE: 'OPTICAL CLOAK ACTIVE',
    UI_HUD_BILGE_SENSE: '15m WALL-SENSE ACTIVE',
    UI_HUD_MUTE: 'Mute Audio',
    UI_HUD_UNMUTE: 'Unmute Audio',
    UI_HUD_PAUSE: 'Pause',
    UI_MODAL_PAUSED_TITLE: 'OPERATION PAUSED',
    UI_MODAL_VICTORY_TITLE: 'VICTORY — MISSION ACCOMPLISHED',
    UI_MODAL_DEFEAT_TITLE: 'OPERATION FAILED',
    UI_MODAL_BUY_TITLE: 'TACTICAL ARMORY SHOP',
    UI_STAT_ELIMS: 'Eliminations',
    UI_STAT_HEADSHOTS: 'Headshots',
    UI_STAT_ACCURACY: 'Accuracy',
    UI_STAT_DAMAGE: 'Total Damage',
    UI_STAT_ROUNDS: 'Round Score',
    UI_STAT_SURVIVED: 'Time',
    UI_GUNSMITH_TITLE: '5-SLOT GUNSMITH WORKBENCH',
    UI_GUNSMITH_SLOT_MUZZLE: 'Muzzle',
    UI_GUNSMITH_SLOT_OPTIC: 'Optic',
    UI_GUNSMITH_SLOT_STOCK: 'Stock',
    UI_GUNSMITH_SLOT_MAGAZINE: 'Magazine',
    UI_GUNSMITH_SLOT_UNDERBARREL: 'Underbarrel',
    UI_GUNSMITH_STAT_DMG: 'Damage',
    UI_GUNSMITH_STAT_RPM: 'Fire Rate',
    UI_GUNSMITH_STAT_RECOIL: 'Control',
    UI_GUNSMITH_STAT_VELOCITY: 'Velocity',
    UI_GUNSMITH_STAT_ADS: 'ADS Speed',
    UI_GUNSMITH_STAT_STEALTH: 'Stealth',
    UI_MODE_SECTION: 'Game Mode',
    UI_OPERATOR_SECTION: 'Specialist Operator',
    UI_WEAPON_SECTION: 'Primary Weapon',
    MODE_OTUKEN_NAME: 'Otuken Guard (5v5)',
    MODE_OTUKEN_DESC: 'MR12 credit economy, Data Core plant/defuse on 3-lane Silk Citadel.',
    MODE_RAID_NAME: 'Raid (6v6 MP)',
    MODE_RAID_DESC: 'Caspian Rig 3-story offshore combat, interactive ziplines & 4 Scorestreaks.',
    MODE_BR_NAME: 'Steppe Siege (BR)',
    MODE_BR_DESC: 'Orkhon Valley, 6-phase EMP Ring, Tier 1–4 loot & FPP/TPP camera toggle.',
    MODE_EXTRACTION_NAME: 'Caravan Extraction',
    MODE_EXTRACTION_DESC: 'Altai Vault underground blackout switch, vault cache & extraction hold.',
    MAP_SILK_CITADEL_NAME: 'Silk Citadel',
    MAP_CASPIAN_RIG_NAME: 'Caspian Rig',
    MAP_ORKHON_VALLEY_NAME: 'Orkhon Valley',
    MAP_ALTAI_VAULT_NAME: 'Altai Vault',
    CALLOUT_SITE_A: 'A · Caravanserai',
    CALLOUT_MID: 'Mid · Arched Passage',
    CALLOUT_SITE_B: 'B · Server Vault',
    CALLOUT_DAM: 'Orkhon Dam',
    CALLOUT_RADAR: 'Altai Radar',
    CALLOUT_EXTRACT: 'Extraction Helipad',
    OP_BORTE_NAME: 'Borte',
    OP_BORTE_CALLSIGN: 'Ash-Eye',
    OP_BORTE_ROLE: 'Recon',
    OP_BORTE_ACTIVE: '45m Raven Thermal UAV (6s wallhack scan)',
    OP_BORTE_PASSIVE: '0 dB crouch footsteps',
    OP_TUGRUL_NAME: 'Tugrul',
    OP_TUGRUL_CALLSIGN: 'Iron-Aegis',
    OP_TUGRUL_ROLE: 'Vanguard',
    OP_TUGRUL_ACTIVE: '350 HP Ballistic Shield + Front Flash',
    OP_TUGRUL_PASSIVE: '-20% explosive damage taken',
    OP_ALMILA_NAME: 'Almila',
    OP_ALMILA_CALLSIGN: 'Valkyrie-Med',
    OP_ALMILA_ROLE: 'Support',
    OP_ALMILA_ACTIVE: '20m Nano-Stim Instant Recovery',
    OP_ALMILA_PASSIVE: '+25% faster armor plate & reload',
    OP_KURSAD_NAME: 'Kursad',
    OP_KURSAD_CALLSIGN: 'Spark',
    OP_KURSAD_ROLE: 'Assault',
    OP_KURSAD_ACTIVE: '12m EMP Shock Cell (8s turret/bot disable)',
    OP_KURSAD_PASSIVE: '+18% reload speed for 3s on elimination',
    OP_TOMRIS_NAME: 'Tomris',
    OP_TOMRIS_CALLSIGN: 'Steppe-Shade',
    OP_TOMRIS_ROLE: 'Infiltrator',
    OP_TOMRIS_ACTIVE: '7s Optical Refraction Cloak (breaks on fire)',
    OP_TOMRIS_PASSIVE: '+15% knife sprint velocity',
    OP_BILGE_NAME: 'Bilge',
    OP_BILGE_CALLSIGN: 'Orkhon-01',
    OP_BILGE_ROLE: 'Engineer',
    OP_BILGE_ACTIVE: '200 HP Autonomous Suppression Turret',
    OP_BILGE_PASSIVE: 'Detects traps & objectives 15m through walls',
    WPN_MPT76X_NAME: 'MPT-76X',
    WPN_AK38_NAME: 'AK-38 Steppe',
    WPN_KIRGIZ9_NAME: 'Kirgiz-9',
    WPN_BORA338_NAME: 'Bora-338',
    WPN_TURAN12_NAME: 'Turan-12',
    WPN_SARSILMAZ9X_NAME: 'Sarsilmaz-9X',
    WPN_KAMA_NAME: 'Tactical Kama',
    WPN_CLASS_AR: 'Assault Rifle',
    WPN_CLASS_SMG: 'Submachine Gun',
    WPN_CLASS_SR: 'Sniper Rifle',
    WPN_CLASS_SG: 'Shotgun',
    WPN_CLASS_PISTOL: 'Sidearm',
    WPN_CLASS_MELEE: 'Melee',
    ATT_NONE: 'Factory Default',
    ATT_MUZ_SUPPRESSOR: 'Carbon Suppressor',
    ATT_MUZ_COMPENSATOR: 'Steppe Compensator',
    ATT_MUZ_FLASH_HIDER: 'Flash Hider',
    ATT_OPT_HOLO: 'Gokturk Holo 1.5x',
    ATT_OPT_ACOG: 'Altai ACOG 3.0x',
    ATT_OPT_REFLEX: 'Raven Reflex 1.2x',
    ATT_STK_CARBON: 'Carbon Skeleton Stock',
    ATT_STK_HEAVY: 'Heavy Stabilizer Stock',
    ATT_STK_FOLDING: 'Folding Assault Stock',
    ATT_MAG_EXTENDED: 'Extended Magazine',
    ATT_MAG_FAST: 'Fast-Pull Mag',
    ATT_MAG_AP: 'Armor-Piercing Core',
    ATT_UND_ANGLED: 'Angled Foregrip',
    ATT_UND_VERTICAL: 'Vertical Stabilizer Grip',
    ATT_UND_LASER: 'Turquoise Tactical Laser',
    STREAK_UAV: 'Micro-UAV (450)',
    STREAK_JAMMER: 'Signal Jammer (600)',
    STREAK_MORTAR: 'Mortar Strike (850)',
    STREAK_SUPPLY: 'Supply Drop (1100)',
    BUY_DEFUSE_KIT: 'Defuse Kit (3.5s)',
    BUY_ARMOR_LV2: 'Lv 2 Ceramic Armor',
    BUY_ARMOR_LV4: 'Lv 4 Obsidian Armor',
    BUY_SMOKE: 'Volumetric 3D Smoke',
    BUY_FLASH: 'Tactical Flashbang',
    UI_GFX_TITLE: 'GRAPHICS & SCALING',
    UI_GFX_QUALITY: 'Quality',
    UI_GFX_ULTRA: 'Ultra',
    UI_GFX_HIGH: 'High',
    UI_GFX_BALANCED: 'Balanced',
    UI_GFX_SCALE: 'Render Scale',
    UI_GFX_VOLUMETRICS: 'Volumetric Rays',
    UI_GFX_ON: 'On',
    UI_GFX_OFF: 'Off',
  },
};

export function t(locale: LocaleCode, key: LocalizationKey): string {
  return LOCALIZATION_TABLE[locale]?.[key] ?? LOCALIZATION_TABLE['en-US'][key] ?? key;
}

export function exportLocalizationCSV(): string {
  const keys = Object.keys(LOCALIZATION_TABLE['en-US']) as LocalizationKey[];
  const rows = ['KEY,tr-TR,en-US'];
  for (const key of keys) {
    const tr = LOCALIZATION_TABLE['tr-TR'][key].replace(/"/g, '""');
    const en = LOCALIZATION_TABLE['en-US'][key].replace(/"/g, '""');
    rows.push(`${key},"${tr}","${en}"`);
  }
  return rows.join('\n');
}
