import React from 'react';
import {
  ARCHITECTURE_PARITY,
  DEVICE_TIER_BUDGETS,
} from '../../mobile/mobilePlanData';

interface ArchitecturePanelProps {
  lang: 'tr' | 'en';
}

export const ArchitecturePanel: React.FC<ArchitecturePanelProps> = ({ lang }) => {
  return (
    <div className="space-y-6">
      {/* 1. Cross-Platform System Parity Matrix */}
      <section className="space-y-2.5">
        <div>
          <h3
            className="text-base font-bold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {lang === 'tr'
              ? 'Web → Android → iOS Sistem Eşitlik Matrisi'
              : 'Web → Android → iOS System Parity Matrix'}
          </h3>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            {lang === 'tr'
              ? 'Mevcut Tonyukuk’un Fedaileri web motorunun 10 alt sisteminin yerel mobil karşılıkları ve ortak sözleşmeleri.'
              : 'Native mobile mapping and shared engineering contracts for all 10 subsystems of Sentinels of Tonyukuk.'}
          </p>
        </div>

        <div className="overflow-x-auto border border-white/12 bg-[#090e15]">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-white/12 text-[11px] font-mono text-[#94a3b8] bg-[#0c121a]">
                <th className="py-2.5 px-3 font-semibold">
                  {lang === 'tr' ? 'Alt Sistem' : 'Subsystem'}
                </th>
                <th className="py-2.5 px-3 font-semibold">
                  {lang === 'tr' ? 'Mevcut Web' : 'Current Web'}
                </th>
                <th className="py-2.5 px-3 font-semibold text-[#2dd4bf]">
                  Android (7 Ajan)
                </th>
                <th className="py-2.5 px-3 font-semibold text-[#f59e0b]">
                  iOS (7 Ajan)
                </th>
                <th className="py-2.5 px-3 font-semibold">
                  {lang === 'tr' ? 'Ortak Sözleşme' : 'Shared Contract'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8 text-xs">
              {ARCHITECTURE_PARITY.map((row) => (
                <tr key={row.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-3 font-semibold text-white whitespace-nowrap">
                    {row.subsystem[lang]}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-[#94a3b8]">
                    {row.webCurrent}
                  </td>
                  <td className="py-2.5 px-3 text-[#cbd5e1]">{row.androidTarget}</td>
                  <td className="py-2.5 px-3 text-[#cbd5e1]">{row.iosTarget}</td>
                  <td className="py-2.5 px-3 text-[#94a3b8]">{row.sharedContract[lang]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Hardware Performance & Thermal Budgets */}
      <section className="space-y-2.5">
        <div>
          <h3
            className="text-base font-bold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {lang === 'tr'
              ? 'Cihaz Segmenti Performans & Termal Bütçeleri'
              : 'Device Tier Performance & Thermal Budgets'}
          </h3>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            {lang === 'tr'
              ? 'Giriş, orta ve amiral gemisi Android & iOS cihazlar için zorunlu kare hızı, RAM, Draw Call ve sıcaklık sınırları.'
              : 'Mandatory FPS, render scale, draw call, memory, and thermal caps across Entry, Mid, and Flagship mobile tiers.'}
          </p>
        </div>

        <div className="overflow-x-auto border border-white/12 bg-[#090e15]">
          <table className="w-full text-left border-collapse min-w-[700px] tabular-nums">
            <thead>
              <tr className="border-b border-white/12 text-[11px] font-mono text-[#94a3b8] bg-[#0c121a]">
                <th className="py-2.5 px-3 font-semibold">Platform</th>
                <th className="py-2.5 px-3 font-semibold">
                  {lang === 'tr' ? 'Segment' : 'Tier'}
                </th>
                <th className="py-2.5 px-3 font-semibold">
                  {lang === 'tr' ? 'Referans Cihaz' : 'Reference Hardware'}
                </th>
                <th className="py-2.5 px-3 font-semibold text-right">FPS</th>
                <th className="py-2.5 px-3 font-semibold text-right">
                  {lang === 'tr' ? 'Ölçek' : 'Scale'}
                </th>
                <th className="py-2.5 px-3 font-semibold text-right">Draw Calls</th>
                <th className="py-2.5 px-3 font-semibold text-right">RAM</th>
                <th className="py-2.5 px-3 font-semibold text-right">
                  {lang === 'tr' ? 'Termal / Güç' : 'Thermal / Power'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8 text-xs font-mono">
              {DEVICE_TIER_BUDGETS.map((tier) => (
                <tr key={tier.id} className="hover:bg-white/[0.02]">
                  <td
                    className={`py-2.5 px-3 font-bold ${
                      tier.platform === 'android' ? 'text-[#2dd4bf]' : 'text-[#f59e0b]'
                    }`}
                  >
                    {tier.platform === 'android' ? 'ANDROID' : 'iOS'}
                  </td>
                  <td className="py-2.5 px-3 text-white font-sans font-medium">
                    {tier.tier[lang]}
                  </td>
                  <td className="py-2.5 px-3 text-[#cbd5e1] font-sans">
                    {tier.referenceDevice}
                  </td>
                  <td className="py-2.5 px-3 text-right text-white font-semibold">
                    {tier.fpsTarget}
                  </td>
                  <td className="py-2.5 px-3 text-right text-[#94a3b8]">
                    {tier.renderScale}
                  </td>
                  <td className="py-2.5 px-3 text-right text-[#cbd5e1]">
                    {tier.drawCallsMax}
                  </td>
                  <td className="py-2.5 px-3 text-right text-[#cbd5e1]">
                    {tier.ramBudgetMb}
                  </td>
                  <td className="py-2.5 px-3 text-right text-[#fde68a]">
                    {tier.thermalCap}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
