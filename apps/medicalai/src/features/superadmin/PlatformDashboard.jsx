import React, { useState } from 'react';

const TIERS = ['STARTER', 'PRO', 'ENTERPRISE'];
const TIER_LABEL = { STARTER: 'Starter', PRO: 'Pro', ENTERPRISE: 'Enterprise' };

function Panel({ title, children, className = '' }) {
  return (
    <section className={`bg-white rounded-2xl border border-[#DCE2EA] p-4 ${className}`}>
      <h2 className="text-[13px] font-semibold text-[#16233B] mb-3">{title}</h2>
      {children}
    </section>
  );
}

function Stat({ label, value, detail, tone = 'text-[#637188]' }) {
  return (
    <div className="bg-white rounded-2xl border border-[#DCE2EA] px-4 py-3">
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#637188]">{label}</div>
      <div className="mt-1 text-[1.875rem] leading-none font-semibold tabular-nums text-[#16233B]">{value}</div>
      {detail && <div className={`mt-2 text-[12px] ${tone}`}>{detail}</div>}
    </div>
  );
}

const STATUS_LABEL = {
  UPLOADED: 'Uploaded',
  PROCESSING: 'Processing',
  AWAITING_REVIEW: 'Awaiting review',
  VERIFIED: 'Verified',
  FAILED: 'Failed',
};
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function shortName(name) {
  if (!name) return 'Hospital';
  return name.length > 14 ? `${name.slice(0, 13)}…` : name;
}

function ArrivalLine({ labels, values, ariaLabel, labelEvery = 1, tilt = false }) {
  const max = Math.max(1, ...values, 0);
  const slot = Math.max(32, Math.min(56, Math.floor(640 / Math.max(labels.length - 1, 1))));
  const width = Math.max(360, 36 + (labels.length - 1) * slot);
  const base = 148;
  const points = values.map((value, index) => ({
    x: 18 + index * slot,
    y: base - (value / max) * 120,
    value,
    label: labels[index],
  }));
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
  const area = points.length
    ? `${line} L ${points[points.length - 1].x} ${base} L ${points[0].x} ${base} Z`
    : '';
  return (
    <svg viewBox={`0 0 ${width} ${tilt ? 214 : 188}`} className="w-full h-52" role="img" aria-label={ariaLabel}>
      <line x1="18" y1={base} x2={width - 12} y2={base} stroke="#EBEFF4" strokeWidth="1" />
      {area && <path d={area} fill="#266AFD" opacity="0.12" />}
      {line && <path d={line} fill="none" stroke="#1D3463" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
      {points.map((point, index) => (
        <g key={`${point.label}-${index}`}>
          <circle cx={point.x} cy={point.y} r={point.value ? 3.5 : 2} fill={point.value ? '#1D3463' : '#FFFFFF'} stroke="#1D3463" strokeWidth={point.value ? 0 : 1.5} />
          {point.value > 0 && (
            <text x={point.x} y={point.y - 8} textAnchor="middle" fontSize="10" fill="#16233B">{point.value}</text>
          )}
          {index % labelEvery === 0 && (
            <text
              x={point.x}
              y={tilt ? 176 : 168}
              textAnchor={tilt ? 'end' : 'middle'}
              fontSize="10"
              fill="#637188"
              transform={tilt ? `rotate(-40 ${point.x} 176)` : undefined}
            >
              {point.label}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

function GroupedColumns({ rows, series, ariaLabel }) {
  const max = Math.max(1, ...rows.flatMap((row) => series.map((item) => row[item.key] || 0)));
  const barSpan = series.length * 20 - 6;
  const group = Math.max(barSpan + 56, 156);
  const width = Math.max(360, rows.length * group + 24);
  return (
    <div>
      <svg viewBox={`0 0 ${width} 200`} className="w-full h-52" role="img" aria-label={ariaLabel}>
        {rows.map((row, index) => {
          const groupX = 12 + index * group;
          const origin = groupX + (group - barSpan) / 2;
          return (
            <g key={row.id || row.name}>
              {series.map((item, seriesIndex) => {
                const value = row[item.key] || 0;
                const height = (value / max) * 128;
                const x = origin + seriesIndex * 20;
                const y = 150 - height;
                return (
                  <g key={item.key}>
                    <rect x={x} y={y} width="14" height={value ? Math.max(height, 2) : 0} rx="3" fill={item.color} />
                    {value > 0 && (
                      <text x={x + 7} y={y - 4} textAnchor="middle" fontSize="10" fill="#16233B">{value}</text>
                    )}
                  </g>
                );
              })}
              <text x={groupX + group / 2} y="174" textAnchor="middle" fontSize="11" fill="#637188">
                {shortName(row.name)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center gap-4 text-[12px] text-[#637188]">
        {series.map((item) => (
          <span key={item.key} className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: item.color }} />
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function Bars({ rows, max, colors }) {
  return (
    <div className="space-y-3">
      {rows.map((row) => (
        <div key={row.label}>
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="truncate text-[#16233B]">{row.label}</span>
            <span className="tabular-nums text-[#637188] shrink-0">{row.value}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-[#EBEFF4] overflow-hidden">
            <div
              className="h-full rounded-full"
              style={{ width: row.value && max ? `${Math.max(8, (row.value / max) * 100)}%` : '0%', backgroundColor: colors[row.key] || '#1D3463' }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function PlatformDashboard({ hospitals, platformStats, modules }) {
  const [grain, setGrain] = useState('hour');
  const staff = platformStats?.users?.total ?? hospitals.reduce((sum, h) => sum + (h.staff_count || 0), 0);
  const doctors = platformStats?.users?.by_role?.doctor ?? 0;
  const patients = platformStats?.clinical?.total_patients ?? hospitals.reduce((sum, h) => sum + (h.patient_count || 0), 0);
  const scans = platformStats?.clinical?.total_scans ?? hospitals.reduce((sum, h) => sum + (h.scan_count || 0), 0);
  const verified = platformStats?.clinical?.verified_scans ?? 0;
  const hospitalTotal = platformStats?.hospitals?.total ?? hospitals.length;
  const active = platformStats?.hospitals?.active ?? hospitals.filter((h) => h.is_active).length;

  const tierCounts = TIERS.map((tier) => ({
    key: tier,
    label: TIER_LABEL[tier],
    value: platformStats?.hospitals?.tier_breakdown?.[tier] ?? hospitals.filter((h) => (h.subscription_tier || '').toUpperCase() === tier).length,
  }));
  const tierMax = Math.max(1, ...tierCounts.map((row) => row.value));

  const activity = platformStats?.activity;
  const aiReports = activity?.ai_reports || hospitals.map((h) => ({
    id: h.id,
    name: h.name,
    reports: 0,
    studies: h.scan_count || 0,
  }));
  const patientRows = activity?.patients || hospitals.map((h) => ({
    id: h.id,
    name: h.name,
    value: h.patient_count || 0,
  }));
  const patientMax = Math.max(1, ...patientRows.map((row) => row.value || 0));
  const visits = activity?.visits || [];
  const density = activity?.density;
  const densityView = grain === 'weekday'
    ? { labels: WEEKDAYS, values: density?.weekday || WEEKDAYS.map(() => 0), every: 1, caption: 'Patients admitted on each weekday, every hospital.' }
    : grain === 'month'
      ? {
          labels: (density?.month || []).map((row) => row.label),
          values: (density?.month || []).map((row) => row.value),
          every: 1,
          caption: 'Patients admitted in each of the last 12 months.',
          tilt: true,
        }
      : {
          labels: Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0')),
          values: density?.hour || Array.from({ length: 24 }, () => 0),
          every: 3,
          caption: 'Patients admitted in each hour, every hospital.',
        };
  const statusRows = (activity?.scan_status || Object.keys(STATUS_LABEL).map((key) => ({ key, value: 0 }))).map((row) => ({
    key: row.key,
    label: STATUS_LABEL[row.key] || row.label,
    value: row.value || 0,
  }));
  const modalityRows = activity?.modality || [];
  const modalityMax = Math.max(1, ...modalityRows.map((row) => row.value || 0));
  const performance = activity?.performance;

  const coverage = (modules || []).map((mod) => ({
    key: mod.id,
    label: mod.label,
    value: hospitals.filter((h) => (h.enabled_modules || []).includes(mod.id)).length,
  }));
  const coverageMax = Math.max(1, hospitals.length);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Stat label="Hospitals" value={hospitalTotal} detail={`${active} active`} tone="text-[#147145]" />
        <Stat label="Staff" value={staff} detail={`${doctors} doctors`} />
        <Stat label="Patients" value={patients} detail="Across every hospital" />
        <Stat label="Studies" value={scans} detail={`${verified} verified`} tone="text-[#154CC1]" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <Panel title="AI reports by hospital">
          {aiReports.length === 0 ? (
            <p className="text-[13px] text-[#637188]">No hospitals yet.</p>
          ) : (
            <GroupedColumns
              rows={aiReports}
              ariaLabel="AI reports and studies by hospital"
              series={[
                { key: 'reports', label: 'AI reports', color: '#1D3463' },
                { key: 'studies', label: 'Studies', color: '#0D9CDE' },
              ]}
            />
          )}
        </Panel>
        <Panel title="Patients by hospital">
          {patientRows.length === 0 ? (
            <p className="text-[13px] text-[#637188]">No hospitals yet.</p>
          ) : (
            <Bars
              max={patientMax}
              colors={Object.fromEntries(patientRows.map((row) => [row.id, '#266AFD']))}
              rows={patientRows.map((row) => ({ key: row.id, label: row.name, value: row.value || 0 }))}
            />
          )}
        </Panel>
      </div>

      <Panel title="When patients arrive">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <p className="text-[12px] text-[#637188]">{densityView.caption}</p>
          <div className="inline-flex rounded-full bg-[#EBEFF4] p-0.5">
            {[
              ['hour', 'Hour'],
              ['weekday', 'Day'],
              ['month', 'Month'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setGrain(id)}
                className={`h-7 px-3 text-[12px] font-medium rounded-full cursor-pointer ${
                  grain === id ? 'bg-[#1D3463] text-white' : 'text-[#637188]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <ArrivalLine
          labels={densityView.labels}
          values={densityView.values}
          labelEvery={densityView.every}
          tilt={densityView.tilt}
          ariaLabel={densityView.caption}
        />
      </Panel>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <Panel title="Study pipeline">
          <Bars
            max={Math.max(1, ...statusRows.map((row) => row.value))}
            colors={{
              UPLOADED: '#637188',
              PROCESSING: '#0D9CDE',
              AWAITING_REVIEW: '#EB8D0A',
              VERIFIED: '#147145',
              FAILED: '#AD1F1F',
            }}
            rows={statusRows}
          />
          <p className="mt-3 text-[12px] text-[#637188]">
            {performance?.mean_verify_hours == null
              ? 'No study has been verified yet.'
              : `Mean time to verify: ${performance.mean_verify_hours} hours.`}
            {` ${performance?.critical ?? 0} critical. ${performance?.chats ?? 0} AI chats.`}
          </p>
        </Panel>
        <Panel title="Visits by hospital">
          {visits.length === 0 ? (
            <p className="text-[13px] text-[#637188]">No visits yet.</p>
          ) : (
            <GroupedColumns
              rows={visits}
              ariaLabel="Completed and open visits by hospital"
              series={[
                { key: 'completed', label: 'Finished', color: '#147145' },
                { key: 'open', label: 'Open', color: '#EB8D0A' },
              ]}
            />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-3">
        <Panel title="Study types" className="xl:col-span-3">
          {modalityRows.length === 0 ? (
            <p className="text-[13px] text-[#637188]">No studies yet.</p>
          ) : (
            <Bars
              max={modalityMax}
              colors={Object.fromEntries(modalityRows.map((row) => [row.label, '#1D3463']))}
              rows={modalityRows.map((row) => ({ key: row.label, label: row.label, value: row.value || 0 }))}
            />
          )}
        </Panel>
        <Panel title="Hospitals by tier" className="xl:col-span-2">
          <Bars
            max={tierMax}
            colors={{ STARTER: '#637188', PRO: '#266AFD', ENTERPRISE: '#1D3463' }}
            rows={tierCounts}
          />
        </Panel>
      </div>

      <Panel title="Features turned on">
        <Bars
          max={coverageMax}
          colors={Object.fromEntries(coverage.map((row) => [row.key, '#1D3463']))}
          rows={coverage}
        />
        <p className="mt-3 text-[12px] text-[#637188]">Each bar is how many hospitals currently have that feature.</p>
      </Panel>
    </div>
  );
}
