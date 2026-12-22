import React from 'react';
import type {
  DeliverableStatus,
  MobileAgentSpec,
  PlatformFilter,
} from '../../mobile/mobilePlanData';

interface AgentRosterPanelProps {
  lang: 'tr' | 'en';
  agents: MobileAgentSpec[];
  allCount: number;
  androidCount: number;
  iosCount: number;
  platformFilter: PlatformFilter;
  onChangePlatform: (filter: PlatformFilter) => void;
  searchQuery: string;
  onChangeSearch: (q: string) => void;
  selectedAgentId: string;
  onSelectAgent: (id: string) => void;
  deliverableStatuses: Record<string, DeliverableStatus>;
  onCycleDeliverable: (deliverableId: string) => void;
}

const STATUS_LABELS: Record<DeliverableStatus, { tr: string; en: string; colorClass: string }> = {
  planned: {
    tr: 'Planlandı',
    en: 'Planned',
    colorClass: 'text-[#94a3b8] border-white/15 bg-[#0e151f]',
  },
  in_progress: {
    tr: 'Devam Ediyor',
    en: 'In Progress',
    colorClass: 'text-[#fde68a] border-[#f59e0b]/60 bg-[#f59e0b]/15',
  },
  done: {
    tr: 'Tamamlandı',
    en: 'Complete',
    colorClass: 'text-[#2dd4bf] border-[#2dd4bf]/60 bg-[#2dd4bf]/15',
  },
};

export const AgentRosterPanel: React.FC<AgentRosterPanelProps> = ({
  lang,
  agents,
  allCount,
  androidCount,
  iosCount,
  platformFilter,
  onChangePlatform,
  searchQuery,
  onChangeSearch,
  selectedAgentId,
  onSelectAgent,
  deliverableStatuses,
  onCycleDeliverable,
}) => {
  const selectedAgent =
    agents.find((a) => a.id === selectedAgentId) ?? agents[0] ?? null;

  return (
    <div className="space-y-4">
      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="group"
          aria-label={lang === 'tr' ? 'Platform filtresi' : 'Platform filter'}
          className="inline-flex items-center gap-1 p-1 bg-[#090e15] border border-white/10 w-fit"
        >
          {(
            [
              { id: 'all', label: lang === 'tr' ? `Tümü (${allCount})` : `All (${allCount})` },
              { id: 'android', label: `Android (${androidCount})` },
              { id: 'ios', label: `iOS (${iosCount})` },
            ] as const
          ).map((tab) => {
            const active = platformFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangePlatform(tab.id)}
                className={`px-3 py-1.5 text-xs font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  active
                    ? tab.id === 'ios'
                      ? 'bg-[#1a1f28] text-[#f59e0b] border border-[#f59e0b]/60'
                      : 'bg-[#13252a] text-[#2dd4bf] border border-[#2dd4bf]/60'
                    : 'text-[#94a3b8] hover:text-white border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 sm:max-w-[320px]">
          <label htmlFor="mobile-agent-search" className="sr-only">
            {lang === 'tr' ? 'Ajan, teknoloji veya modül ara' : 'Search agent, tech, or module'}
          </label>
          <input
            id="mobile-agent-search"
            type="search"
            value={searchQuery}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder={
              lang === 'tr'
                ? 'Ajan, Vulkan, Metal, Jiroskop, Firebase ara...'
                : 'Search agent, Vulkan, Metal, Gyro, Firebase...'
            }
            className="w-full px-3 py-2 text-xs bg-[#090e15] border border-white/15 text-white placeholder-[#64748b] focus:outline-none focus:border-[#2dd4bf]"
          />
        </div>
      </div>

      {/* Empty Search State */}
      {agents.length === 0 ? (
        <div className="bg-[#090e15] border border-white/10 p-8 text-center space-y-3">
          <p className="text-sm text-[#cbd5e1]">
            {lang === 'tr'
              ? 'Aramanızla eşleşen mobil ajan bulunamadı.'
              : 'No mobile engineering agents match your filter.'}
          </p>
          <button
            type="button"
            onClick={() => {
              onChangePlatform('all');
              onChangeSearch('');
            }}
            className="px-4 py-2 text-xs font-mono bg-[#13252a] border border-[#2dd4bf]/60 text-[#2dd4bf] hover:bg-[#1a343b] cursor-pointer"
          >
            {lang === 'tr' ? 'Filtreyi Temizle' : 'Clear Filters'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left 5-col Agent List */}
          <div
            data-testid="mobile-agent-list"
            className="lg:col-span-5 space-y-1.5 max-h-[500px] overflow-y-auto pr-1"
          >
            {agents.map((agent) => {
              const active = selectedAgent?.id === agent.id;
              const isAndroid = agent.platform === 'android';
              const doneCount = agent.deliverables.filter(
                (d) => (deliverableStatuses[d.id] ?? d.defaultStatus) === 'done'
              ).length;

              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => onSelectAgent(agent.id)}
                  className={`w-full text-left px-3.5 py-3 border transition-colors cursor-pointer ${
                    active
                      ? isAndroid
                        ? 'bg-[#102127] border-[#2dd4bf] text-white'
                        : 'bg-[#1b1a14] border-[#f59e0b] text-white'
                      : 'bg-[#090e15] border-white/10 text-[#cbd5e1] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                    <span className={isAndroid ? 'text-[#2dd4bf] font-bold' : 'text-[#f59e0b] font-bold'}>
                      {agent.code} · {isAndroid ? 'ANDROID' : 'iOS'}
                    </span>
                    <span className="text-[#94a3b8]">
                      {doneCount}/{agent.deliverables.length}{' '}
                      {lang === 'tr' ? 'teslimat' : 'tasks'}
                    </span>
                  </div>
                  <div
                    className="text-sm font-bold text-white mt-1 leading-snug"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {agent.name[lang]}
                  </div>
                  <div className="text-xs text-[#94a3b8] mt-0.5 truncate">
                    {agent.role[lang]}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right 7-col Detailed Mission Brief */}
          {selectedAgent && (
            <div
              data-testid="mobile-agent-detail"
              className="lg:col-span-7 bg-[#090e15] border border-white/15 p-5 space-y-5"
            >
              {/* Agent Header */}
              <div className="border-b border-white/10 pb-4 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  <span
                    className={
                      selectedAgent.platform === 'android'
                        ? 'text-[#2dd4bf] font-bold'
                        : 'text-[#f59e0b] font-bold'
                    }
                  >
                    {selectedAgent.code}
                  </span>
                  <span className="text-[#64748b]" aria-hidden="true">·</span>
                  <span className="text-[#cbd5e1]">
                    {selectedAgent.platform === 'android'
                      ? lang === 'tr'
                        ? 'Android Mühendislik Timi'
                        : 'Android Engineering Squad'
                      : lang === 'tr'
                      ? 'iOS Mühendislik Timi'
                      : 'iOS Engineering Squad'}
                  </span>
                  <span className="text-[#64748b]" aria-hidden="true">·</span>
                  <span className="text-[#94a3b8]">{selectedAgent.role[lang]}</span>
                </div>
                <h3
                  className="text-lg font-bold text-white tracking-wide"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {selectedAgent.name[lang]}
                </h3>
                <p className="text-xs text-[#cbd5e1] leading-relaxed">
                  {selectedAgent.mission[lang]}
                </p>
              </div>

              {/* Tech Stack & Mapped Web Files (clean unboxed metadata lines) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#e2e8f0]">
                    {lang === 'tr' ? 'Teknoloji Yığını' : 'Core Tech Stack'}
                  </div>
                  <p className="font-mono text-[11px] text-[#94a3b8] leading-relaxed">
                    {selectedAgent.techStack.join(' · ')}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#e2e8f0]">
                    {lang === 'tr' ? 'Eşleşen Web Kod Tabanı' : 'Mapped Web Codebase'}
                  </div>
                  <p className="font-mono text-[11px] text-[#2dd4bf] leading-relaxed break-words">
                    {selectedAgent.mappedWebModules.join(' · ')}
                  </p>
                </div>
              </div>

              {/* KPI Targets & Risk Mitigation */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs border-t border-white/10 pt-4">
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#e2e8f0]">
                    {lang === 'tr' ? 'Ölçülebilir KPI Hedefleri' : 'Measurable KPI Targets'}
                  </div>
                  <ul className="space-y-1 text-[#cbd5e1] list-disc list-inside">
                    {selectedAgent.kpiTargets.map((kpi, i) => (
                      <li key={i} className="leading-relaxed">
                        {kpi[lang]}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#e2e8f0]">
                    {lang === 'tr' ? 'Risk Azaltma Stratejisi' : 'Risk Mitigation'}
                  </div>
                  <p className="text-[#94a3b8] leading-relaxed">
                    {selectedAgent.riskMitigation[lang]}
                  </p>
                </div>
              </div>

              {/* Interactive Agent Deliverables */}
              <div className="border-t border-white/10 pt-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    {lang === 'tr'
                      ? 'Sorumlu Teslimatlar (Durum değiştirmek için tıkla)'
                      : 'Owned Deliverables (Click to cycle status)'}
                  </span>
                  <span className="text-[11px] font-mono text-[#94a3b8]">
                    {lang === 'tr' ? 'Planlandı → Devam → Tamamlandı' : 'Planned → In Progress → Complete'}
                  </span>
                </div>
                <div className="divide-y divide-white/10 border border-white/10">
                  {selectedAgent.deliverables.map((del) => {
                    const status = deliverableStatuses[del.id] ?? del.defaultStatus;
                    const meta = STATUS_LABELS[status];
                    return (
                      <div
                        key={del.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[#0c121a]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs text-[#e2e8f0] leading-snug">
                            {del.title[lang]}
                          </div>
                          <div className="text-[11px] font-mono text-[#64748b] mt-0.5">
                            {del.phaseId.replace('phase-', lang === 'tr' ? 'Faz ' : 'Phase ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onCycleDeliverable(del.id)}
                          aria-label={`${del.title[lang]} — ${meta[lang]}`}
                          className={`px-3 py-1.5 text-[11px] font-mono border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${meta.colorClass}`}
                        >
                          {meta[lang]}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
