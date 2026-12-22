import React, { useEffect, useMemo, useState } from 'react';
import { t, type LocaleCode } from '../localization/locales';
import {
  MOBILE_AGENTS,
  type PlatformFilter,
} from '../mobile/mobilePlanData';
import {
  computeReadinessSummary,
  createInitialMobilePlanState,
  exportMobilePlanMarkdown,
  filterAgents,
  loadMobilePlanState,
  nextDeliverableStatus,
  saveMobilePlanState,
  validateAndCreateCustomTask,
  type MobilePlanState,
} from '../mobile/mobilePlanLogic';
import { AgentRosterPanel } from './mobile/AgentRosterPanel';
import { RoadmapPanel } from './mobile/RoadmapPanel';
import { ArchitecturePanel } from './mobile/ArchitecturePanel';
import { TouchHudBlueprintPanel } from './mobile/TouchHudBlueprintPanel';
import { LaunchChecklistPanel } from './mobile/LaunchChecklistPanel';

interface MobilePlanModalProps {
  locale: LocaleCode;
  onClose: () => void;
}

type PlanTabId = 'agents' | 'roadmap' | 'architecture' | 'hud' | 'launch';

export const MobilePlanModal: React.FC<MobilePlanModalProps> = ({
  locale,
  onClose,
}) => {
  const lang: 'tr' | 'en' = locale === 'tr-TR' ? 'tr' : 'en';
  const [activeTab, setActiveTab] = useState<PlanTabId>('agents');
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState<string>(MOBILE_AGENTS[0].id);
  const [planState, setPlanState] = useState<MobilePlanState>(() => loadMobilePlanState());

  useEffect(() => {
    saveMobilePlanState(planState);
  }, [planState]);

  const filteredAgents = useMemo(
    () => filterAgents(MOBILE_AGENTS, platformFilter, searchQuery),
    [platformFilter, searchQuery]
  );

  const summary = useMemo(() => computeReadinessSummary(planState), [planState]);

  const handleCycleDeliverable = (deliverableId: string) => {
    setPlanState((prev) => {
      const current = prev.deliverableStatuses[deliverableId] ?? 'planned';
      return {
        ...prev,
        deliverableStatuses: {
          ...prev.deliverableStatuses,
          [deliverableId]: nextDeliverableStatus(current),
        },
      };
    });
  };

  const handleToggleStoreCheck = (itemId: string) => {
    setPlanState((prev) => ({
      ...prev,
      storeChecks: {
        ...prev.storeChecks,
        [itemId]: !prev.storeChecks[itemId],
      },
    }));
  };

  const handleAddCustomTask = (input: {
    title: string;
    agentCode: string;
    phaseId: string;
  }) => {
    const res = validateAndCreateCustomTask(input);
    if (!res.ok || !res.task) {
      return { ok: false, errorCode: res.errorCode };
    }
    const created = res.task;
    setPlanState((prev) => ({
      ...prev,
      customTasks: [created, ...prev.customTasks],
    }));
    return { ok: true };
  };

  const handleCycleCustomTask = (taskId: string) => {
    setPlanState((prev) => ({
      ...prev,
      customTasks: prev.customTasks.map((ct) =>
        ct.id === taskId ? { ...ct, status: nextDeliverableStatus(ct.status) } : ct
      ),
    }));
  };

  const handleDeleteCustomTask = (taskId: string) => {
    setPlanState((prev) => ({
      ...prev,
      customTasks: prev.customTasks.filter((ct) => ct.id !== taskId),
    }));
  };

  const handleExportMarkdown = () => {
    const markdown = exportMobilePlanMarkdown(planState, lang);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download =
      lang === 'tr' ? 'tonyukuk-mobil-planlama.md' : 'sentinels-mobile-blueprint.md';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyMarkdown = async (): Promise<boolean> => {
    try {
      const markdown = exportMobilePlanMarkdown(planState, lang);
      await navigator.clipboard.writeText(markdown);
      return true;
    } catch {
      return false;
    }
  };

  const handleResetPlan = () => {
    setPlanState(createInitialMobilePlanState());
  };

  const tabs: Array<{ id: PlanTabId; label: string }> = [
    {
      id: 'agents',
      label: lang === 'tr' ? '14 Ajan Kadrosu' : '14 Agents',
    },
    {
      id: 'roadmap',
      label: lang === 'tr' ? 'Yol Haritası (16 Hafta)' : 'Roadmap (16 Weeks)',
    },
    {
      id: 'architecture',
      label: lang === 'tr' ? 'Mimari & Bütçe' : 'Architecture & Budgets',
    },
    {
      id: 'hud',
      label: lang === 'tr' ? 'Mobil HUD & Jiro' : 'Mobile HUD & Gyro',
    },
    {
      id: 'launch',
      label: lang === 'tr' ? 'Mağaza & Yayın' : 'Store Launch',
    },
  ];

  return (
    <div
      data-modal="true"
      data-testid="mobile-plan-modal"
      role="dialog"
      aria-modal="true"
      aria-label={
        lang === 'tr'
          ? 'Mobil Uygulama Planlama ve 14 Ajan Komuta Merkezi'
          : 'Mobile Application Planning & 14-Agent Command Center'
      }
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/84 p-3 sm:p-5"
    >
      <div className="tactical-cut w-full max-w-[1180px] max-h-[94vh] sm:max-h-[92vh] flex flex-col bg-[#0c1219] border border-[#2dd4bf]/45 overflow-hidden">
        {/* Top Header */}
        <div className="flex items-start sm:items-center justify-between gap-3 sm:gap-4 px-3.5 py-2.5 sm:px-5 sm:py-4 border-b border-white/10 shrink-0">
          <div className="min-w-0">
            <h2
              className="text-sm sm:text-xl font-bold tracking-wider text-white leading-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {lang === 'tr'
                ? 'MOBİL UYGULAMA MÜHENDİSLİK PLANI — 7 ANDROID + 7 iOS AJANI'
                : 'MOBILE APPLICATION ENGINEERING PLAN — 7 ANDROID + 7 iOS AGENTS'}
            </h2>
            <p className="hidden sm:block text-xs text-[#94a3b8] mt-1">
              {lang === 'tr'
                ? "Tonyukuk'un Fedaileri 3B Taktik Nişancı · Android (Vulkan) & iOS (Metal 3) Uçtan Uca Yayın Planı"
                : 'Sentinels of Tonyukuk 3D Tactical Shooter · End-to-End Android (Vulkan) & iOS (Metal 3) Delivery Blueprint'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="tactical-cut-sm px-3 sm:px-4 py-1.5 sm:py-2 bg-[#16202b] hover:bg-[#1e2c3b] border border-white/15 text-xs font-mono text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            {t(locale, 'UI_CTA_CLOSE')}
          </button>
        </div>

        {/* Quantitative Readiness Bar (tabular-nums, unboxed flat dividers) */}
        <div
          data-testid="mobile-readiness-strip"
          className="flex overflow-x-auto sm:grid sm:grid-cols-5 divide-x divide-white/10 border-b border-white/10 bg-[#090e15] text-xs font-mono tabular-nums shrink-0"
        >
          <div className="px-3 py-1.5 sm:px-4 sm:py-2 shrink-0 min-w-[105px] sm:min-w-0">
            <div className="text-[10px] sm:text-[11px] text-[#94a3b8] whitespace-nowrap">
              {lang === 'tr' ? 'Genel Hazırlık' : 'Overall Readiness'}
            </div>
            <div className="text-xs sm:text-sm font-bold text-white mt-0.5">{summary.overallPercent}%</div>
          </div>
          <div className="px-3 py-1.5 sm:px-4 sm:py-2 shrink-0 min-w-[125px] sm:min-w-0">
            <div className="text-[10px] sm:text-[11px] text-[#2dd4bf] whitespace-nowrap">Android (7 Ajan)</div>
            <div className="text-xs sm:text-sm font-bold text-white mt-0.5 whitespace-nowrap">
              {summary.androidDeliverablesDone}/{summary.androidDeliverablesTotal} · {summary.androidPercent}%
            </div>
          </div>
          <div className="px-3 py-1.5 sm:px-4 sm:py-2 shrink-0 min-w-[120px] sm:min-w-0">
            <div className="text-[10px] sm:text-[11px] text-[#f59e0b] whitespace-nowrap">iOS (7 Ajan)</div>
            <div className="text-xs sm:text-sm font-bold text-white mt-0.5 whitespace-nowrap">
              {summary.iosDeliverablesDone}/{summary.iosDeliverablesTotal} · {summary.iosPercent}%
            </div>
          </div>
          <div className="px-3 py-1.5 sm:px-4 sm:py-2 shrink-0 min-w-[115px] sm:min-w-0">
            <div className="text-[10px] sm:text-[11px] text-[#94a3b8] whitespace-nowrap">Google Play</div>
            <div className="text-xs sm:text-sm font-bold text-white mt-0.5 whitespace-nowrap">
              {summary.googlePlayDone}/{summary.googlePlayTotal} · {summary.googlePlayPercent}%
            </div>
          </div>
          <div className="px-3 py-1.5 sm:px-4 sm:py-2 shrink-0 min-w-[115px] sm:min-w-0">
            <div className="text-[10px] sm:text-[11px] text-[#94a3b8] whitespace-nowrap">App Store</div>
            <div className="text-xs sm:text-sm font-bold text-white mt-0.5 whitespace-nowrap">
              {summary.appStoreDone}/{summary.appStoreTotal} · {summary.appStorePercent}%
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label={lang === 'tr' ? 'Mobil planlama sekmeleri' : 'Mobile planning sections'}
          className="flex items-center gap-1 px-3 sm:px-5 pt-1.5 sm:pt-3 border-b border-white/10 overflow-x-auto shrink-0 bg-[#0b1017]"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 sm:px-3.5 py-2 sm:py-2.5 text-[11px] sm:text-xs font-mono font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#2dd4bf] text-white bg-[#0f1722]'
                    : 'border-transparent text-[#94a3b8] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Active Tab Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5">
          {activeTab === 'agents' && (
            <AgentRosterPanel
              lang={lang}
              agents={filteredAgents}
              allCount={MOBILE_AGENTS.length}
              androidCount={MOBILE_AGENTS.filter((a) => a.platform === 'android').length}
              iosCount={MOBILE_AGENTS.filter((a) => a.platform === 'ios').length}
              platformFilter={platformFilter}
              onChangePlatform={setPlatformFilter}
              searchQuery={searchQuery}
              onChangeSearch={setSearchQuery}
              selectedAgentId={selectedAgentId}
              onSelectAgent={setSelectedAgentId}
              deliverableStatuses={planState.deliverableStatuses}
              onCycleDeliverable={handleCycleDeliverable}
            />
          )}

          {activeTab === 'roadmap' && (
            <RoadmapPanel
              lang={lang}
              deliverableStatuses={planState.deliverableStatuses}
              customTasks={planState.customTasks}
              onCycleDeliverable={handleCycleDeliverable}
              onAddCustomTask={handleAddCustomTask}
              onCycleCustomTask={handleCycleCustomTask}
              onDeleteCustomTask={handleDeleteCustomTask}
            />
          )}

          {activeTab === 'architecture' && <ArchitecturePanel lang={lang} />}

          {activeTab === 'hud' && <TouchHudBlueprintPanel lang={lang} />}

          {activeTab === 'launch' && (
            <LaunchChecklistPanel
              lang={lang}
              storeChecks={planState.storeChecks}
              summary={summary}
              onToggleStoreCheck={handleToggleStoreCheck}
              onExportMarkdown={handleExportMarkdown}
              onCopyMarkdown={handleCopyMarkdown}
              onResetPlan={handleResetPlan}
            />
          )}
        </div>
      </div>
    </div>
  );
};
