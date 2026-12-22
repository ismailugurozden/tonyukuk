import React, { useState } from 'react';
import { TOUCH_CONTROL_SPECS } from '../../mobile/mobilePlanData';

interface TouchHudBlueprintPanelProps {
  lang: 'tr' | 'en';
}

export const TouchHudBlueprintPanel: React.FC<TouchHudBlueprintPanelProps> = ({ lang }) => {
  const [preset, setPreset] = useState<'two_finger' | 'four_finger'>('four_finger');
  const [gyroEnabled, setGyroEnabled] = useState(true);

  return (
    <div className="space-y-5">
      {/* Header + Interactive Preset Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3
            className="text-base font-bold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {lang === 'tr'
              ? 'Mobil Dokunmatik HUD & Jiroskop Ergonomi Şeması'
              : 'Mobile Touch HUD & Gyroscope Ergonomics Blueprint'}
          </h3>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            {lang === 'tr'
              ? 'AND-02 ve IOS-02 ajanlarının ortak yatay ekran güvenli alan (Dynamic Island / Gesture Exclusion) kontrol planı.'
              : 'Joint AND-02 & IOS-02 landscape safe-area layout (Dynamic Island & Android Gesture Exclusion compliant).'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-[#090e15] border border-white/10">
            <button
              type="button"
              onClick={() => setPreset('two_finger')}
              className={`px-3 py-1.5 text-xs font-mono cursor-pointer whitespace-nowrap ${
                preset === 'two_finger'
                  ? 'bg-[#13252a] text-[#2dd4bf] border border-[#2dd4bf]/60'
                  : 'text-[#94a3b8] hover:text-white border border-transparent'
              }`}
            >
              {lang === 'tr' ? '2 Parmak (Standart)' : '2-Thumb (Standard)'}
            </button>
            <button
              type="button"
              onClick={() => setPreset('four_finger')}
              className={`px-3 py-1.5 text-xs font-mono cursor-pointer whitespace-nowrap ${
                preset === 'four_finger'
                  ? 'bg-[#1a1f28] text-[#f59e0b] border border-[#f59e0b]/60'
                  : 'text-[#94a3b8] hover:text-white border border-transparent'
              }`}
            >
              {lang === 'tr' ? '4 Parmak Claw' : '4-Finger Claw'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setGyroEnabled((prev) => !prev)}
            className={`px-3 py-2 text-xs font-mono border cursor-pointer whitespace-nowrap ${
              gyroEnabled
                ? 'bg-[#13252a] border-[#2dd4bf]/70 text-[#2dd4bf]'
                : 'bg-[#090e15] border-white/15 text-[#94a3b8] hover:text-white'
            }`}
          >
            {lang === 'tr' ? 'Jiroskop' : 'Gyroscope'}:{' '}
            {gyroEnabled
              ? lang === 'tr'
                ? 'Açık'
                : 'On'
              : lang === 'tr'
              ? 'Kapalı'
              : 'Off'}
          </button>
        </div>
      </div>

      {/* Landscape Mobile Viewport Blueprint (Clean Tactical Inline SVG) */}
      <div className="bg-[#090e15] border border-white/15 p-4">
        <svg
          viewBox="0 0 840 380"
          className="w-full h-auto max-h-[340px] mx-auto block"
          role="img"
          aria-label={
            lang === 'tr'
              ? `Mobil yatay ekran ${preset === 'four_finger' ? '4 parmak claw' : '2 parmak'} kontrol yerleşimi`
              : `Mobile landscape ${preset === 'four_finger' ? '4-finger claw' : '2-thumb'} control layout`
          }
        >
          {/* Phone Outer Chassis */}
          <rect
            x="16"
            y="14"
            width="808"
            height="352"
            rx="28"
            fill="#0b1118"
            stroke="#334155"
            strokeWidth="2"
          />

          {/* Safe Area Inner Bounds */}
          <rect
            x="56"
            y="26"
            width="728"
            height="320"
            rx="10"
            fill="#0d1520"
            stroke="#1e293b"
            strokeDasharray="6 4"
            strokeWidth="1.2"
          />

          {/* Left Dynamic Island / Front Camera Safe Cutout */}
          <rect x="26" y="138" width="16" height="104" rx="8" fill="#1e293b" />
          <text x="34" y="264" textAnchor="middle" fill="#64748b" fontSize="9" fontFamily="monospace">
            SAFE
          </text>

          {/* Bottom Home Indicator Safe Margin */}
          <rect x="330" y="352" width="180" height="5" rx="2.5" fill="#334155" />

          {/* Center Crosshair + Gyro Scope Field */}
          <circle
            cx="420"
            cy="190"
            r={gyroEnabled ? 54 : 34}
            fill="none"
            stroke={gyroEnabled ? '#2dd4bf' : '#475569'}
            strokeWidth="1.2"
            strokeDasharray={gyroEnabled ? '5 4' : '2 3'}
            opacity="0.7"
          />
          <line x1="406" y1="190" x2="416" y2="190" stroke="#2dd4bf" strokeWidth="1.8" />
          <line x1="424" y1="190" x2="434" y2="190" stroke="#2dd4bf" strokeWidth="1.8" />
          <line x1="420" y1="176" x2="420" y2="186" stroke="#2dd4bf" strokeWidth="1.8" />
          <line x1="420" y1="194" x2="420" y2="204" stroke="#2dd4bf" strokeWidth="1.8" />
          <text
            x="420"
            y="262"
            textAnchor="middle"
            fill={gyroEnabled ? '#2dd4bf' : '#64748b'}
            fontSize="11"
            fontFamily="monospace"
          >
            {gyroEnabled
              ? lang === 'tr'
                ? 'JİROSKOP MİKRO-NİŞAN AKTİF (±12°)'
                : 'GYRO MICRO-AIM ACTIVE (±12°)'
              : lang === 'tr'
              ? 'YALNIZCA DOKUNMATİK NİŞAN'
              : 'TOUCH-ONLY AIMING'}
          </text>

          {/* Top Compact Radar & Score Strip */}
          <rect x="315" y="34" width="210" height="26" fill="#091018" stroke="#1e293b" strokeWidth="1" />
          <text x="420" y="51" textAnchor="middle" fill="#cbd5e1" fontSize="11" fontFamily="monospace">
            03 · 01:42 · 02  |  HP 100 / ZIRH 50
          </text>

          {/* Dynamic Touch Control Zones */}
          {TOUCH_CONTROL_SPECS.map((ctrl) => {
            const pos = preset === 'four_finger' ? ctrl.fourFingerPos : ctrl.twoFingerPos;
            const cx = 56 + (pos.x / 100) * 728;
            const cy = 26 + (pos.y / 100) * 320;
            const radius = ctrl.priority === 'primary' ? 40 : 30;
            const strokeColor =
              ctrl.zone === 'left'
                ? '#2dd4bf'
                : ctrl.zone === 'top'
                ? '#94a3b8'
                : '#f59e0b';

            return (
              <g key={ctrl.id}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="#0b131d"
                  fillOpacity="0.94"
                  stroke={strokeColor}
                  strokeWidth={ctrl.priority === 'primary' ? 2 : 1.5}
                />
                <text
                  x={cx}
                  y={cy + 3.5}
                  textAnchor="middle"
                  fill="#f8fafc"
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="monospace"
                >
                  {ctrl.shortLabel[lang]}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Control Specification Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {TOUCH_CONTROL_SPECS.map((ctrl) => (
          <div
            key={ctrl.id}
            className="bg-[#090e15] border border-white/10 px-3.5 py-2.5 flex items-start justify-between gap-3"
          >
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-white">{ctrl.label[lang]}</div>
              <p className="text-[11px] text-[#94a3b8] leading-relaxed">{ctrl.gesture[lang]}</p>
            </div>
            <span className="text-[11px] font-mono text-[#64748b] shrink-0">
              {ctrl.priority === 'primary'
                ? lang === 'tr'
                  ? 'Ana'
                  : 'Primary'
                : lang === 'tr'
                ? 'Taktik'
                : 'Tactical'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
