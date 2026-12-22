import React, { useState } from 'react';
import {
  MOBILE_AGENTS,
  ROADMAP_PHASES,
  type DeliverableStatus,
} from '../../mobile/mobilePlanData';
import type { CustomPlanTask } from '../../mobile/mobilePlanLogic';

interface RoadmapPanelProps {
  lang: 'tr' | 'en';
  deliverableStatuses: Record<string, DeliverableStatus>;
  customTasks: CustomPlanTask[];
  onCycleDeliverable: (deliverableId: string) => void;
  onAddCustomTask: (input: {
    title: string;
    agentCode: string;
    phaseId: string;
  }) => { ok: boolean; errorCode?: string };
  onCycleCustomTask: (taskId: string) => void;
  onDeleteCustomTask: (taskId: string) => void;
}

const STATUS_TEXT: Record<DeliverableStatus, { tr: string; en: string; cls: string }> = {
  planned: {
    tr: 'Planlandı',
    en: 'Planned',
    cls: 'text-[#94a3b8] border-white/15 bg-[#0d141d]',
  },
  in_progress: {
    tr: 'Devam Ediyor',
    en: 'In Progress',
    cls: 'text-[#fde68a] border-[#f59e0b]/60 bg-[#f59e0b]/15',
  },
  done: {
    tr: 'Tamamlandı',
    en: 'Complete',
    cls: 'text-[#2dd4bf] border-[#2dd4bf]/60 bg-[#2dd4bf]/15',
  },
};

export const RoadmapPanel: React.FC<RoadmapPanelProps> = ({
  lang,
  deliverableStatuses,
  customTasks,
  onCycleDeliverable,
  onAddCustomTask,
  onCycleCustomTask,
  onDeleteCustomTask,
}) => {
  const [title, setTitle] = useState('');
  const [agentCode, setAgentCode] = useState('AND-01');
  const [phaseId, setPhaseId] = useState('phase-1');
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onAddCustomTask({ title, agentCode, phaseId });
    if (!res.ok) {
      setFormError(
        lang === 'tr'
          ? 'Görev başlığı en az 3 karakter olmalıdır.'
          : 'Task title must be at least 3 characters long.'
      );
      return;
    }
    setFormError(null);
    setTitle('');
  };

  return (
    <div className="space-y-5">
      {/* Custom Sprint Task Creator */}
      <form
        onSubmit={handleSubmit}
        className="bg-[#090e15] border border-white/15 p-4 space-y-3"
        noValidate
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            className="text-sm font-bold text-white tracking-wide"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {lang === 'tr'
              ? 'Sprint Görevi Ekle ve Ajana Ata'
              : 'Add Custom Sprint Task & Assign Agent'}
          </h3>
          <span className="text-[11px] font-mono text-[#94a3b8]">
            {lang === 'tr'
              ? 'Tarayıcıda otomatik kaydedilir'
              : 'Saved locally across sessions'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-5 space-y-1">
            <label htmlFor="custom-task-title" className="block text-[11px] text-[#94a3b8]">
              {lang === 'tr' ? 'Görev Başlığı' : 'Task Title'}
            </label>
            <input
              id="custom-task-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder={
                lang === 'tr'
                  ? 'Örn: iPhone 16 Pro 120Hz jiroskop testi'
                  : 'e.g. iPhone 16 Pro 120Hz gyro calibration'
              }
              className="w-full px-3 py-2 text-xs bg-[#0c121a] border border-white/15 text-white placeholder-[#64748b] focus:outline-none focus:border-[#2dd4bf]"
            />
          </div>

          <div className="md:col-span-3 space-y-1">
            <label htmlFor="custom-task-agent" className="block text-[11px] text-[#94a3b8]">
              {lang === 'tr' ? 'Sorumlu Ajan' : 'Assigned Agent'}
            </label>
            <select
              id="custom-task-agent"
              value={agentCode}
              onChange={(e) => setAgentCode(e.target.value)}
              className="w-full px-2.5 py-2 text-xs font-mono bg-[#0c121a] border border-white/15 text-white focus:outline-none focus:border-[#2dd4bf]"
            >
              {MOBILE_AGENTS.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.code} · {a.name[lang].split('—')[0].trim()}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2 space-y-1">
            <label htmlFor="custom-task-phase" className="block text-[11px] text-[#94a3b8]">
              {lang === 'tr' ? 'Faz' : 'Phase'}
            </label>
            <select
              id="custom-task-phase"
              value={phaseId}
              onChange={(e) => setPhaseId(e.target.value)}
              className="w-full px-2.5 py-2 text-xs font-mono bg-[#0c121a] border border-white/15 text-white focus:outline-none focus:border-[#2dd4bf]"
            >
              {ROADMAP_PHASES.map((p) => (
                <option key={p.id} value={p.id}>
                  {lang === 'tr' ? `Faz ${p.order}` : `Phase ${p.order}`} ({p.weeks})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full px-4 py-2 text-xs font-mono font-bold bg-[#2dd4bf] hover:bg-[#5eead4] text-[#071015] transition-colors cursor-pointer whitespace-nowrap"
            >
              {lang === 'tr' ? 'Görev Ekle' : 'Add Task'}
            </button>
          </div>
        </div>

        {formError && (
          <p role="alert" className="text-xs text-[#f87171] font-medium">
            {formError}
          </p>
        )}
      </form>

      {/* 6 Roadmap Phases */}
      <div className="space-y-4">
        {ROADMAP_PHASES.map((phase) => {
          const coreDeliverables = MOBILE_AGENTS.flatMap((agent) =>
            agent.deliverables
              .filter((d) => d.phaseId === phase.id)
              .map((d) => ({ ...d, agentCode: agent.code, platform: agent.platform }))
          );
          const phaseCustomTasks = customTasks.filter((ct) => ct.phaseId === phase.id);
          const totalInPhase = coreDeliverables.length + phaseCustomTasks.length;
          const doneInPhase =
            coreDeliverables.filter(
              (d) => (deliverableStatuses[d.id] ?? d.defaultStatus) === 'done'
            ).length + phaseCustomTasks.filter((ct) => ct.status === 'done').length;
          const pct = totalInPhase === 0 ? 0 : Math.round((doneInPhase / totalInPhase) * 100);

          return (
            <section
              key={phase.id}
              className="bg-[#090e15] border border-white/12 p-4 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-[11px] font-mono text-[#94a3b8] tabular-nums">
                    <span className="text-[#2dd4bf] font-bold">{phase.weeks}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {lang === 'tr' ? 'Liderler' : 'Leads'}: {phase.leadAgentCodes.join(', ')}
                    </span>
                  </div>
                  <h4
                    className="text-base font-bold text-white"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {phase.title[lang]}
                  </h4>
                </div>

                <div className="flex items-center gap-3 shrink-0 font-mono text-xs tabular-nums">
                  <span className="text-[#94a3b8]">
                    {doneInPhase}/{totalInPhase}
                  </span>
                  <div className="w-24 h-1.5 bg-[#1a2433]">
                    <div
                      className="h-full bg-[#2dd4bf] transition-all duration-200"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="text-white font-semibold w-9 text-right">{pct}%</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs border-y border-white/10 py-2.5">
                <p className="text-[#cbd5e1] leading-relaxed">
                  <span className="text-[#94a3b8] font-medium">
                    {lang === 'tr' ? 'Hedef: ' : 'Objective: '}
                  </span>
                  {phase.objective[lang]}
                </p>
                <p className="text-[#cbd5e1] leading-relaxed">
                  <span className="text-[#f59e0b] font-medium">
                    {lang === 'tr' ? 'Çıkış Kapısı: ' : 'Exit Gate: '}
                  </span>
                  {phase.exitGate[lang]}
                </p>
              </div>

              {/* Phase Deliverables + Custom Tasks */}
              <div className="divide-y divide-white/8">
                {coreDeliverables.map((item) => {
                  const st = deliverableStatuses[item.id] ?? item.defaultStatus;
                  const meta = STATUS_TEXT[st];
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 py-2 text-xs"
                    >
                      <div className="flex items-baseline gap-2.5 min-w-0">
                        <span
                          className={`font-mono text-[11px] font-bold shrink-0 ${
                            item.platform === 'android' ? 'text-[#2dd4bf]' : 'text-[#f59e0b]'
                          }`}
                        >
                          {item.agentCode}
                        </span>
                        <span className="text-[#e2e8f0] leading-snug">{item.title[lang]}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onCycleDeliverable(item.id)}
                        className={`px-2.5 py-1 text-[11px] font-mono border cursor-pointer whitespace-nowrap shrink-0 ${meta.cls}`}
                      >
                        {meta[lang]}
                      </button>
                    </div>
                  );
                })}

                {phaseCustomTasks.map((ct) => {
                  const meta = STATUS_TEXT[ct.status];
                  return (
                    <div
                      key={ct.id}
                      className="flex items-center justify-between gap-3 py-2 text-xs"
                    >
                      <div className="flex items-baseline gap-2.5 min-w-0">
                        <span className="font-mono text-[11px] font-bold text-[#a78bfa] shrink-0">
                          {ct.agentCode}
                        </span>
                        <span className="text-white leading-snug">{ct.title}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onCycleCustomTask(ct.id)}
                          className={`px-2.5 py-1 text-[11px] font-mono border cursor-pointer whitespace-nowrap ${meta.cls}`}
                        >
                          {meta[lang]}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCustomTask(ct.id)}
                          aria-label={`${lang === 'tr' ? 'Sil' : 'Delete'} ${ct.title}`}
                          className="px-2 py-1 text-[11px] font-mono border border-white/15 text-[#94a3b8] hover:text-[#f87171] hover:border-[#f87171]/50 cursor-pointer"
                        >
                          {lang === 'tr' ? 'Sil' : 'Del'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
