import {
  MOBILE_AGENTS,
  ROADMAP_PHASES,
  STORE_CHECKLIST_ITEMS,
  ARCHITECTURE_PARITY,
  DEVICE_TIER_BUDGETS,
  type DeliverableStatus,
  type MobileAgentSpec,
  type MobilePlatform,
  type PlatformFilter,
} from './mobilePlanData';

export const MOBILE_PLAN_STORAGE_KEY = 'sentinels_tonyukuk_mobile_plan_v1';

export interface CustomPlanTask {
  id: string;
  title: string;
  agentCode: string;
  phaseId: string;
  status: DeliverableStatus;
  createdAt: number;
}

export interface MobilePlanState {
  deliverableStatuses: Record<string, DeliverableStatus>;
  storeChecks: Record<string, boolean>;
  customTasks: CustomPlanTask[];
}

export interface ReadinessSummary {
  totalDeliverables: number;
  doneDeliverables: number;
  inProgressDeliverables: number;
  androidDeliverablesTotal: number;
  androidDeliverablesDone: number;
  iosDeliverablesTotal: number;
  iosDeliverablesDone: number;
  googlePlayTotal: number;
  googlePlayDone: number;
  appStoreTotal: number;
  appStoreDone: number;
  overallPercent: number;
  androidPercent: number;
  iosPercent: number;
  googlePlayPercent: number;
  appStorePercent: number;
}

export function createInitialMobilePlanState(): MobilePlanState {
  const deliverableStatuses: Record<string, DeliverableStatus> = {};
  for (const agent of MOBILE_AGENTS) {
    for (const del of agent.deliverables) {
      deliverableStatuses[del.id] = del.defaultStatus;
    }
  }
  const storeChecks: Record<string, boolean> = {};
  for (const item of STORE_CHECKLIST_ITEMS) {
    storeChecks[item.id] = Boolean(item.defaultChecked);
  }
  return {
    deliverableStatuses,
    storeChecks,
    customTasks: [],
  };
}

export function sanitizeMobilePlanState(raw: unknown): MobilePlanState {
  const base = createInitialMobilePlanState();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<MobilePlanState>;

  if (obj.deliverableStatuses && typeof obj.deliverableStatuses === 'object') {
    for (const key of Object.keys(base.deliverableStatuses)) {
      const val = obj.deliverableStatuses[key];
      if (val === 'planned' || val === 'in_progress' || val === 'done') {
        base.deliverableStatuses[key] = val;
      }
    }
  }

  if (obj.storeChecks && typeof obj.storeChecks === 'object') {
    for (const key of Object.keys(base.storeChecks)) {
      if (typeof obj.storeChecks[key] === 'boolean') {
        base.storeChecks[key] = obj.storeChecks[key];
      }
    }
  }

  if (Array.isArray(obj.customTasks)) {
    const validAgentCodes = new Set(MOBILE_AGENTS.map((a) => a.code));
    const validPhaseIds = new Set(ROADMAP_PHASES.map((p) => p.id));
    for (const task of obj.customTasks.slice(0, 60)) {
      if (!task || typeof task !== 'object') continue;
      const title = typeof task.title === 'string' ? task.title.trim().slice(0, 120) : '';
      const agentCode = typeof task.agentCode === 'string' ? task.agentCode : '';
      const phaseId = typeof task.phaseId === 'string' ? task.phaseId : '';
      const status: DeliverableStatus =
        task.status === 'planned' || task.status === 'in_progress' || task.status === 'done'
          ? task.status
          : 'planned';
      const id = typeof task.id === 'string' && task.id.length > 0 ? task.id : '';
      const createdAt =
        typeof task.createdAt === 'number' && Number.isFinite(task.createdAt)
          ? task.createdAt
          : Date.now();
      if (title.length >= 3 && validAgentCodes.has(agentCode) && validPhaseIds.has(phaseId) && id) {
        base.customTasks.push({ id, title, agentCode, phaseId, status, createdAt });
      }
    }
  }

  return base;
}

export function loadMobilePlanState(): MobilePlanState {
  try {
    if (typeof window === 'undefined') return createInitialMobilePlanState();
    const raw = window.localStorage.getItem(MOBILE_PLAN_STORAGE_KEY);
    if (!raw) return createInitialMobilePlanState();
    return sanitizeMobilePlanState(JSON.parse(raw));
  } catch {
    return createInitialMobilePlanState();
  }
}

export function saveMobilePlanState(state: MobilePlanState): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(MOBILE_PLAN_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function nextDeliverableStatus(current: DeliverableStatus): DeliverableStatus {
  if (current === 'planned') return 'in_progress';
  if (current === 'in_progress') return 'done';
  return 'planned';
}

export function filterAgents(
  agents: MobileAgentSpec[],
  platform: PlatformFilter,
  query: string
): MobileAgentSpec[] {
  const q = query.trim().toLowerCase();
  return agents.filter((agent) => {
    if (platform !== 'all' && agent.platform !== platform) return false;
    if (!q) return true;
    const haystack = [
      agent.code,
      agent.name.tr,
      agent.name.en,
      agent.role.tr,
      agent.role.en,
      agent.specialty.tr,
      agent.specialty.en,
      agent.mission.tr,
      agent.mission.en,
      ...agent.techStack,
      ...agent.mappedWebModules,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

export interface CustomTaskValidationResult {
  ok: boolean;
  errorCode?: 'TITLE_TOO_SHORT' | 'INVALID_AGENT' | 'INVALID_PHASE';
  task?: CustomPlanTask;
}

export function validateAndCreateCustomTask(input: {
  title: string;
  agentCode: string;
  phaseId: string;
  now?: number;
}): CustomTaskValidationResult {
  const trimmed = input.title.trim();
  if (trimmed.length < 3) {
    return { ok: false, errorCode: 'TITLE_TOO_SHORT' };
  }
  const agentExists = MOBILE_AGENTS.some((a) => a.code === input.agentCode);
  if (!agentExists) {
    return { ok: false, errorCode: 'INVALID_AGENT' };
  }
  const phaseExists = ROADMAP_PHASES.some((p) => p.id === input.phaseId);
  if (!phaseExists) {
    return { ok: false, errorCode: 'INVALID_PHASE' };
  }
  const ts = input.now ?? Date.now();
  return {
    ok: true,
    task: {
      id: `ct-${ts}-${Math.floor(Math.random() * 10000)}`,
      title: trimmed.slice(0, 120),
      agentCode: input.agentCode,
      phaseId: input.phaseId,
      status: 'planned',
      createdAt: ts,
    },
  };
}

export function getAgentPlatform(agentCode: string): MobilePlatform | null {
  const found = MOBILE_AGENTS.find((a) => a.code === agentCode);
  return found ? found.platform : null;
}

export function computeReadinessSummary(state: MobilePlanState): ReadinessSummary {
  let androidDeliverablesTotal = 0;
  let androidDeliverablesDone = 0;
  let iosDeliverablesTotal = 0;
  let iosDeliverablesDone = 0;
  let inProgressDeliverables = 0;

  for (const agent of MOBILE_AGENTS) {
    for (const del of agent.deliverables) {
      const st = state.deliverableStatuses[del.id] ?? del.defaultStatus;
      if (agent.platform === 'android') {
        androidDeliverablesTotal += 1;
        if (st === 'done') androidDeliverablesDone += 1;
      } else {
        iosDeliverablesTotal += 1;
        if (st === 'done') iosDeliverablesDone += 1;
      }
      if (st === 'in_progress') inProgressDeliverables += 1;
    }
  }

  for (const task of state.customTasks) {
    const plat = getAgentPlatform(task.agentCode);
    if (plat === 'android') {
      androidDeliverablesTotal += 1;
      if (task.status === 'done') androidDeliverablesDone += 1;
    } else if (plat === 'ios') {
      iosDeliverablesTotal += 1;
      if (task.status === 'done') iosDeliverablesDone += 1;
    }
    if (task.status === 'in_progress') inProgressDeliverables += 1;
  }

  let googlePlayTotal = 0;
  let googlePlayDone = 0;
  let appStoreTotal = 0;
  let appStoreDone = 0;

  for (const item of STORE_CHECKLIST_ITEMS) {
    const checked = Boolean(state.storeChecks[item.id]);
    if (item.store === 'google_play') {
      googlePlayTotal += 1;
      if (checked) googlePlayDone += 1;
    } else {
      appStoreTotal += 1;
      if (checked) appStoreDone += 1;
    }
  }

  const totalDeliverables = androidDeliverablesTotal + iosDeliverablesTotal;
  const doneDeliverables = androidDeliverablesDone + iosDeliverablesDone;
  const allItems = totalDeliverables + googlePlayTotal + appStoreTotal;
  const allDone = doneDeliverables + googlePlayDone + appStoreDone;

  const pct = (done: number, total: number) => (total === 0 ? 0 : Math.round((done / total) * 100));

  return {
    totalDeliverables,
    doneDeliverables,
    inProgressDeliverables,
    androidDeliverablesTotal,
    androidDeliverablesDone,
    iosDeliverablesTotal,
    iosDeliverablesDone,
    googlePlayTotal,
    googlePlayDone,
    appStoreTotal,
    appStoreDone,
    overallPercent: pct(allDone, allItems),
    androidPercent: pct(androidDeliverablesDone, androidDeliverablesTotal),
    iosPercent: pct(iosDeliverablesDone, iosDeliverablesTotal),
    googlePlayPercent: pct(googlePlayDone, googlePlayTotal),
    appStorePercent: pct(appStoreDone, appStoreTotal),
  };
}

export function exportMobilePlanMarkdown(state: MobilePlanState, lang: 'tr' | 'en'): string {
  const summary = computeReadinessSummary(state);
  const lines: string[] = [];

  lines.push(
    lang === 'tr'
      ? "# Tonyukuk'un Fedaileri — Mobil Uygulama Mühendislik Planı (7 Android + 7 iOS Ajanı)"
      : '# Sentinels of Tonyukuk — Mobile Application Engineering Blueprint (7 Android + 7 iOS Agents)'
  );
  lines.push('');
  lines.push(
    lang === 'tr'
      ? `Genel Hazırlık: **%${summary.overallPercent}** · Android: **%${summary.androidPercent}** · iOS: **%${summary.iosPercent}** · Google Play: **%${summary.googlePlayPercent}** · App Store: **%${summary.appStorePercent}**`
      : `Overall Readiness: **${summary.overallPercent}%** · Android: **${summary.androidPercent}%** · iOS: **${summary.iosPercent}%** · Google Play: **${summary.googlePlayPercent}%** · App Store: **${summary.appStorePercent}%**`
  );
  lines.push('');

  const addPlatformSection = (platform: MobilePlatform, heading: string) => {
    lines.push(`## ${heading}`);
    lines.push('');
    for (const agent of MOBILE_AGENTS.filter((a) => a.platform === platform)) {
      lines.push(`### ${agent.code} · ${agent.name[lang]} (${agent.role[lang]})`);
      lines.push(`- ${lang === 'tr' ? 'Görev' : 'Mission'}: ${agent.mission[lang]}`);
      lines.push(`- ${lang === 'tr' ? 'Teknoloji Yığını' : 'Tech Stack'}: ${agent.techStack.join(', ')}`);
      lines.push(`- ${lang === 'tr' ? 'Eşleşen Web Modülleri' : 'Mapped Web Modules'}: ${agent.mappedWebModules.join(', ')}`);
      lines.push(`- ${lang === 'tr' ? 'KPI Hedefleri' : 'KPI Targets'}: ${agent.kpiTargets.map((k) => k[lang]).join(' | ')}`);
      for (const del of agent.deliverables) {
        const st = state.deliverableStatuses[del.id] ?? del.defaultStatus;
        const mark = st === 'done' ? '[x]' : st === 'in_progress' ? '[-]' : '[ ]';
        lines.push(`  - ${mark} (${del.phaseId.toUpperCase()}) ${del.title[lang]}`);
      }
      lines.push('');
    }
  };

  addPlatformSection(
    'android',
    lang === 'tr' ? '1. Android Mühendislik Ekibi (7 Ajan)' : '1. Android Engineering Squad (7 Agents)'
  );
  addPlatformSection(
    'ios',
    lang === 'tr' ? '2. iOS Mühendislik Ekibi (7 Ajan)' : '2. iOS Engineering Squad (7 Agents)'
  );

  lines.push(lang === 'tr' ? '## 3. 16 Haftalık Faz & Sprint Yol Haritası' : '## 3. 16-Week Phase & Sprint Roadmap');
  lines.push('');
  for (const phase of ROADMAP_PHASES) {
    lines.push(`### ${phase.title[lang]} (${phase.weeks})`);
    lines.push(`- ${lang === 'tr' ? 'Hedef' : 'Objective'}: ${phase.objective[lang]}`);
    lines.push(`- ${lang === 'tr' ? 'Çıkış Kapısı' : 'Exit Gate'}: ${phase.exitGate[lang]}`);
    lines.push(`- ${lang === 'tr' ? 'Lider Ajanlar' : 'Lead Agents'}: ${phase.leadAgentCodes.join(', ')}`);
    const customInPhase = state.customTasks.filter((t) => t.phaseId === phase.id);
    for (const ct of customInPhase) {
      const mark = ct.status === 'done' ? '[x]' : ct.status === 'in_progress' ? '[-]' : '[ ]';
      lines.push(`  - ${mark} [${ct.agentCode}] ${ct.title}`);
    }
    lines.push('');
  }

  lines.push(lang === 'tr' ? '## 4. Sistem Eşitliği & Cihaz Performans Bütçeleri' : '## 4. Architecture Parity & Device Budgets');
  lines.push('');
  for (const row of ARCHITECTURE_PARITY) {
    lines.push(`- **${row.subsystem[lang]}**: Web (${row.webCurrent}) → Android (${row.androidTarget}) · iOS (${row.iosTarget})`);
  }
  lines.push('');
  for (const tier of DEVICE_TIER_BUDGETS) {
    lines.push(
      `- [${tier.platform.toUpperCase()}] **${tier.tier[lang]}** (${tier.referenceDevice}): ${tier.fpsTarget} · ${tier.renderScale} · Draw ${tier.drawCallsMax} · RAM ${tier.ramBudgetMb} · ${tier.thermalCap}`
    );
  }
  lines.push('');

  lines.push(lang === 'tr' ? '## 5. Mağaza Yayın Kontrol Listesi' : '## 5. Store Submission Checklist');
  lines.push('');
  for (const item of STORE_CHECKLIST_ITEMS) {
    const mark = state.storeChecks[item.id] ? '[x]' : '[ ]';
    const storeTag = item.store === 'google_play' ? 'Google Play' : 'App Store';
    lines.push(`- ${mark} [${storeTag} · ${item.ownerAgentCode}] ${item.title[lang]} — ${item.detail[lang]}`);
  }

  return lines.join('\n');
}
