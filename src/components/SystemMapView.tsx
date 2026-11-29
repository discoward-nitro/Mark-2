import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CircleSlash,
  Cpu,
  Layers,
  Search,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import {
  getSystemMapCategories,
  getSystemMapCounts,
  SYSTEM_MAP_MODULES,
  type ModuleStatus,
} from '../../shared/systemMap';

const STATUS_FILTERS: Array<{ id: 'all' | ModuleStatus; label: string }> = [
  { id: 'all', label: 'All (184)' },
  { id: 'Working', label: 'Working' },
  { id: 'Partial', label: 'Partial' },
  { id: 'Needs Android', label: 'Needs Android' },
  { id: 'Not possible free', label: 'Not possible free' },
];

function statusStyle(status: ModuleStatus): {
  badge: string;
  icon: React.ReactNode;
} {
  switch (status) {
    case 'Working':
      return {
        badge: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
        icon: <CheckCircle2 className="w-3.5 h-3.5 text-sky-300 shrink-0" />,
      };
    case 'Partial':
      return {
        badge: 'border-teal-400/40 bg-teal-500/15 text-teal-200',
        icon: <Sparkles className="w-3.5 h-3.5 text-teal-300 shrink-0" />,
      };
    case 'Needs Android':
      return {
        badge: 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200',
        icon: <Smartphone className="w-3.5 h-3.5 text-indigo-300 shrink-0" />,
      };
    case 'Not possible free':
      return {
        badge: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
        icon: <CircleSlash className="w-3.5 h-3.5 text-rose-300 shrink-0" />,
      };
  }
}

export const SystemMapView: React.FC = () => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ModuleStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const counts = useMemo(() => getSystemMapCounts(), []);
  const categories = useMemo(() => getSystemMapCategories(), []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SYSTEM_MAP_MODULES.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.note.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        String(m.id) === q
      );
    });
  }, [query, statusFilter, categoryFilter]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 pb-10">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 hud-accent-text" />
            <h1 className="text-xl font-bold text-white">184-Module System Map</h1>
          </div>
          <p className="text-sm text-slate-400">
            Honest, live audit of all {counts.total} SENTINEL architecture modules — zero faked
            features, clear free-tier and Android companion boundaries.
          </p>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="hud-glass rounded-2xl p-3.5 space-y-0.5">
            <div className="text-[11px] uppercase tracking-wider text-sky-300 font-semibold">
              Working
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-white">
              {counts.Working}
            </div>
            <div className="text-[11px] text-slate-400">Live right now (free/offline)</div>
          </div>

          <div className="hud-glass rounded-2xl p-3.5 space-y-0.5">
            <div className="text-[11px] uppercase tracking-wider text-teal-300 font-semibold">
              Partial
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-white">
              {counts.Partial}
            </div>
            <div className="text-[11px] text-slate-400">Works with free/browser limits</div>
          </div>

          <div className="hud-glass rounded-2xl p-3.5 space-y-0.5">
            <div className="text-[11px] uppercase tracking-wider text-indigo-300 font-semibold">
              Needs Android
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-white">
              {counts['Needs Android']}
            </div>
            <div className="text-[11px] text-slate-400">UI & bridge ready for APK</div>
          </div>

          <div className="hud-glass rounded-2xl p-3.5 space-y-0.5">
            <div className="text-[11px] uppercase tracking-wider text-rose-300 font-semibold">
              Not possible free
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-white">
              {counts['Not possible free']}
            </div>
            <div className="text-[11px] text-slate-400">Excluded paid/unsafe ops</div>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="hud-glass rounded-2xl p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search any of the 184 modules by name, category, or number..."
                className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/12 pl-10 pr-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[var(--hud-border-strong)]"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="min-h-[44px] rounded-xl bg-black/55 border border-white/12 px-3 text-sm text-slate-200 focus:outline-none focus:border-[var(--hud-border-strong)]"
            >
              <option value="all">All categories ({categories.length})</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {STATUS_FILTERS.map((sf) => {
              const active = statusFilter === sf.id;
              return (
                <button
                  key={sf.id}
                  type="button"
                  onClick={() => setStatusFilter(sf.id)}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-medium border transition-colors ${
                    active
                      ? 'hud-accent-btn border-transparent'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {sf.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Module List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400 px-1">
            <span className="flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 hud-accent-text" />
              Showing {filtered.length} of {counts.total} modules
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="hud-glass rounded-2xl p-8 text-center text-sm text-slate-400">
              No modules match your search filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filtered.map((mod) => {
                const st = statusStyle(mod.status);
                return (
                  <div
                    key={mod.id}
                    className="hud-glass rounded-2xl p-3.5 space-y-2 flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] text-slate-500 mr-1.5">
                            #{String(mod.id).padStart(3, '0')}
                          </span>
                          <span className="text-sm font-semibold text-white break-words">
                            {mod.name}
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 ${st.badge}`}
                        >
                          {st.icon}
                          {mod.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">{mod.note}</p>
                    </div>
                    <div className="text-[11px] text-slate-500 pt-1 border-t border-white/6">
                      {mod.category}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
