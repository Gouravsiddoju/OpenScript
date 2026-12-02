import React, { useState } from 'react';
import {
  LocationEntry,
  LocationSettingType,
  WorldRule,
  WorldRuleCategory,
} from '@openscript/screenplay-schema';
import { MapPin, Globe, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { getLocationMetricsFromHtml, syncLocationsFromHtml } from '../../utils/writersRoomSync';
import { AutoResizeTextarea } from '../AutoResizeTextarea';

interface LocationsWorldTabProps {
  locations: LocationEntry[];
  worldRules: WorldRule[];
  onChangeLocations: (next: LocationEntry[]) => void;
  onChangeWorldRules: (next: WorldRule[]) => void;
  scriptHtml: string;
  canEdit: boolean;
  onJumpToScene?: (sceneIndex: number) => void;
}

const RULE_CATEGORY_LABELS: Record<WorldRuleCategory, string> = {
  era: 'Era & Period',
  technology: 'Technology',
  magic: 'Magic / Rules',
  society: 'Society & Politics',
  timeline: 'Timeline',
  general: 'Series Lore',
};

export const LocationsWorldTab: React.FC<LocationsWorldTabProps> = ({
  locations,
  worldRules,
  onChangeLocations,
  onChangeWorldRules,
  scriptHtml,
  canEdit,
  onJumpToScene,
}) => {
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const locationMetrics = getLocationMetricsFromHtml(scriptHtml);

  const makeId = (prefix: string) =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `${prefix}-${crypto.randomUUID()}`
      : `${prefix}-${Date.now()}`;

  const handleSyncLocations = () => {
    if (!canEdit) return;
    const { locations: merged, addedCount } = syncLocationsFromHtml(scriptHtml, locations);
    onChangeLocations(merged);
    setSyncNotice(
      addedCount > 0
        ? `Promoted ${addedCount} script ${addedCount === 1 ? 'location' : 'locations'} into your World Bible.`
        : 'All slugline locations are already tracked in your Location Bible.'
    );
  };

  const handleAddLocation = () => {
    if (!canEdit) return;
    onChangeLocations([
      ...locations,
      {
        id: makeId('loc'),
        name: `NEW LOCATION ${locations.length + 1}`,
        settingType: 'INT',
        visualLook: '',
        lightingAndAtmosphere: '',
        keyProps: '',
        recurringScenesCount: 0,
      },
    ]);
  };

  const updateLocation = (id: string, patch: Partial<LocationEntry>) => {
    if (!canEdit) return;
    onChangeLocations(locations.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const handleAddWorldRule = () => {
    if (!canEdit) return;
    onChangeWorldRules([
      ...worldRules,
      {
        id: makeId('rule'),
        category: 'general',
        title: '',
        description: '',
      },
    ]);
  };

  const updateRule = (id: string, patch: Partial<WorldRule>) => {
    if (!canEdit) return;
    onChangeWorldRules(worldRules.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  return (
    <div className="space-y-8">
      {/* Section A: Recurring Sets & Locations */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-white">Recurring Locations & Sets</h3>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSyncLocations}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131519] hover:bg-[#1a1d24] border border-[#2b2f3c] text-xs font-mono text-sky-300"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Sync Locations from Script
              </button>
              <button
                type="button"
                onClick={handleAddLocation}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Location
              </button>
            </div>
          )}
        </div>

        {syncNotice && (
          <div className="px-3.5 py-2 rounded-lg bg-sky-500/10 border border-sky-500/30 text-xs text-sky-300 flex items-center justify-between">
            <span>{syncNotice}</span>
            <button type="button" onClick={() => setSyncNotice(null)} className="text-sky-400 hover:text-white">
              Dismiss
            </button>
          </div>
        )}

        {locations.length === 0 ? (
          <div className="p-8 rounded-xl bg-[#131519] border border-dashed border-[#262933] text-center text-xs text-gray-400">
            No locations documented yet. Add recurring story locations or sync directly from your screenplay sluglines.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {locations.map((loc) => {
              const live = locationMetrics[loc.name.trim().toUpperCase()];
              return (
                <div
                  key={loc.id}
                  className="p-4 rounded-xl bg-[#131519] border border-[#23262f] space-y-3"
                >
                  <div className="flex items-center gap-2">
                    <select
                      value={loc.settingType}
                      onChange={(e) => updateLocation(loc.id, { settingType: e.target.value as LocationSettingType })}
                      disabled={!canEdit}
                      className="rounded-lg bg-[#0d0e12] border border-[#262933] px-2 py-1 text-[11px] font-mono text-amber-300 focus:outline-none"
                    >
                      <option value="INT">INT.</option>
                      <option value="EXT">EXT.</option>
                      <option value="INT/EXT">INT./EXT.</option>
                    </select>
                    <input
                      type="text"
                      value={loc.name}
                      onChange={(e) => updateLocation(loc.id, { name: e.target.value.toUpperCase() })}
                      readOnly={!canEdit}
                      className="flex-1 rounded-lg bg-[#0d0e12] border border-[#262933] px-2.5 py-1 text-xs font-screenplay font-bold text-white uppercase focus:outline-none focus:border-amber-500/60"
                    />
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onChangeLocations(locations.filter((l) => l.id !== loc.id))}
                        className="p-1 text-gray-500 hover:text-rose-400"
                        title="Delete location"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {live && live.sceneIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                      <span className="text-gray-500">{live.sceneIds.length} script scenes:</span>
                      {live.sceneIds.map((scId) => (
                        <button
                          key={scId}
                          type="button"
                          onClick={() => onJumpToScene?.(scId - 1)}
                          className="px-1.5 py-0.5 rounded bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300"
                        >
                          #{scId}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    <AutoResizeTextarea
                      value={loc.visualLook}
                      onChange={(e) => updateLocation(loc.id, { visualLook: e.target.value })}
                      readOnly={!canEdit}
                      rows={2}
                      placeholder="Visual architecture, layout & geographic details..."
                      className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-1.5 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={loc.lightingAndAtmosphere}
                        onChange={(e) => updateLocation(loc.id, { lightingAndAtmosphere: e.target.value })}
                        readOnly={!canEdit}
                        placeholder="Lighting & mood (e.g. sodium vapor rain)"
                        className="rounded-lg bg-[#0d0e12] border border-[#262933] px-2.5 py-1.5 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                      />
                      <input
                        type="text"
                        value={loc.keyProps}
                        onChange={(e) => updateLocation(loc.id, { keyProps: e.target.value })}
                        readOnly={!canEdit}
                        placeholder="Key props / motifs"
                        className="rounded-lg bg-[#0d0e12] border border-[#262933] px-2.5 py-1.5 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section B: World & Series Rules */}
      <section className="space-y-4 border-t border-[#23262f] pt-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">World-Building & Series Rules</h3>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={handleAddWorldRule}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131519] hover:bg-[#1a1d24] border border-[#2b2f3c] text-xs font-medium text-emerald-300"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Rule
            </button>
          )}
        </div>

        {worldRules.length === 0 ? (
          <div className="p-6 rounded-xl bg-[#131519] border border-dashed border-[#262933] text-center text-xs text-gray-400">
            Capture rules for historical era, technology limits, institutional hierarchy, or story timelines.
          </div>
        ) : (
          <div className="space-y-3">
            {worldRules.map((rule) => (
              <div
                key={rule.id}
                className="p-4 rounded-xl bg-[#131519] border border-[#23262f] space-y-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={rule.category}
                    onChange={(e) => updateRule(rule.id, { category: e.target.value as WorldRuleCategory })}
                    disabled={!canEdit}
                    className="rounded-lg bg-[#0d0e12] border border-[#262933] px-2.5 py-1 text-xs text-emerald-300 focus:outline-none"
                  >
                    {Object.entries(RULE_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={rule.title}
                    onChange={(e) => updateRule(rule.id, { title: e.target.value })}
                    readOnly={!canEdit}
                    placeholder="Rule / Lore heading..."
                    className="flex-1 rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-1 text-xs font-semibold text-white placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                  />
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => onChangeWorldRules(worldRules.filter((r) => r.id !== rule.id))}
                      className="p-1 text-gray-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <AutoResizeTextarea
                  value={rule.description}
                  onChange={(e) => updateRule(rule.id, { description: e.target.value })}
                  readOnly={!canEdit}
                  rows={2}
                  placeholder="Describe constraints, mechanics, or story continuity rules..."
                  className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-1.5 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
