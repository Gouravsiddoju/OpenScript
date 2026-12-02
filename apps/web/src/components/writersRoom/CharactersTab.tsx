import React, { useState } from 'react';
import {
  CharacterProfile,
  CharacterRelationship,
  CharacterRoleType,
} from '@openscript/screenplay-schema';
import {
  Users,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  ArrowUp,
  ArrowDown,
  Mic,
  Link2,
} from 'lucide-react';
import { getCastMetricsFromHtml, syncCastFromHtml } from '../../utils/writersRoomSync';
import { AutoResizeTextarea } from '../AutoResizeTextarea';

interface CharactersTabProps {
  characters: CharacterProfile[];
  onChange: (next: CharacterProfile[]) => void;
  scriptHtml: string;
  canEdit: boolean;
  onJumpToScene?: (sceneIndex: number) => void;
  onIsolateCharacter?: (charName: string) => void;
}

const ROLE_LABELS: Record<CharacterRoleType, string> = {
  protagonist: 'Protagonist',
  antagonist: 'Antagonist',
  supporting: 'Supporting',
  minor: 'Minor',
};

const ROLE_BADGE_STYLES: Record<CharacterRoleType, string> = {
  protagonist: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  antagonist: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  supporting: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  minor: 'bg-gray-500/15 text-gray-300 border-gray-500/30',
};

export const CharactersTab: React.FC<CharactersTabProps> = ({
  characters,
  onChange,
  scriptHtml,
  canEdit,
  onJumpToScene,
  onIsolateCharacter,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(characters[0]?.id ?? null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | CharacterRoleType>('all');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [relTargetId, setRelTargetId] = useState('');
  const [relDynamic, setRelDynamic] = useState('');

  const castMetrics = getCastMetricsFromHtml(scriptHtml);

  const filtered = characters.filter((c) => {
    const matchesSearch = !search.trim() || c.name.toLowerCase().includes(search.trim().toLowerCase());
    const matchesRole = roleFilter === 'all' || c.roleType === roleFilter;
    return matchesSearch && matchesRole;
  });

  const activeChar = characters.find((c) => c.id === selectedId) || filtered[0] || null;
  const activeMetrics = activeChar ? castMetrics[activeChar.name.trim().toUpperCase()] : undefined;

  const handleCreateCharacter = () => {
    if (!canEdit) return;
    const newId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `char-${crypto.randomUUID()}`
        : `char-${Date.now()}`;
    const created: CharacterProfile = {
      id: newId,
      name: `CHARACTER ${characters.length + 1}`,
      roleType: characters.length === 0 ? 'protagonist' : 'supporting',
      age: '',
      occupation: '',
      want: '',
      need: '',
      flaw: '',
      backstory: '',
      voiceNotes: '',
      relationships: [],
      portraitColor: '#f59e0b',
    };
    onChange([...characters, created]);
    setSelectedId(created.id);
  };

  const handleSyncFromScript = () => {
    if (!canEdit) return;
    const { characters: merged, addedCount } = syncCastFromHtml(scriptHtml, characters);
    onChange(merged);
    if (addedCount > 0 && !selectedId) {
      setSelectedId(merged[0]?.id ?? null);
    }
    setSyncNotice(
      addedCount > 0
        ? `Imported ${addedCount} speaking ${addedCount === 1 ? 'character' : 'characters'} from screenplay.`
        : 'All speaking characters in the screenplay are already in your Character Bible.'
    );
  };

  const updateChar = (id: string, patch: Partial<CharacterProfile>) => {
    if (!canEdit) return;
    onChange(characters.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const moveChar = (index: number, delta: -1 | 1) => {
    if (!canEdit) return;
    const target = index + delta;
    if (target < 0 || target >= characters.length) return;
    const copy = [...characters];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    onChange(copy);
  };

  const deleteChar = (id: string) => {
    if (!canEdit) return;
    const next = characters
      .filter((c) => c.id !== id)
      .map((c) => ({
        ...c,
        relationships: c.relationships.filter((r) => r.targetCharacterId !== id),
      }));
    onChange(next);
    if (selectedId === id) {
      setSelectedId(next[0]?.id ?? null);
    }
  };

  const addRelationship = () => {
    if (!canEdit || !activeChar || !relTargetId) return;
    const nextRel: CharacterRelationship = {
      targetCharacterId: relTargetId,
      dynamic: relDynamic.trim() || 'Connected',
    };
    const existingWithout = activeChar.relationships.filter((r) => r.targetCharacterId !== relTargetId);
    updateChar(activeChar.id, { relationships: [...existingWithout, nextRel] });
    setRelTargetId('');
    setRelDynamic('');
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search characters..."
              className="pl-8 pr-3 py-1.5 rounded-lg bg-[#131519] border border-[#23262f] text-xs text-gray-200 placeholder-gray-500 focus:outline-none focus:border-amber-500/60 w-48"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-lg bg-[#131519] border border-[#23262f] text-xs text-gray-300 focus:outline-none focus:border-amber-500/60"
          >
            <option value="all">All Roles ({characters.length})</option>
            <option value="protagonist">Protagonist</option>
            <option value="antagonist">Antagonist</option>
            <option value="supporting">Supporting</option>
            <option value="minor">Minor</option>
          </select>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSyncFromScript}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131519] hover:bg-[#1a1d24] border border-[#2b2f3c] text-xs font-mono text-sky-300 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync Cast from Script
            </button>
            <button
              type="button"
              onClick={handleCreateCharacter}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Character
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

      {characters.length === 0 ? (
        <div className="p-10 rounded-xl bg-[#131519] border border-dashed border-[#262933] text-center space-y-3">
          <Users className="w-8 h-8 text-gray-600 mx-auto" />
          <p className="text-sm text-gray-400">
            No character profiles yet. Add one manually or import speaking cast directly from your screenplay.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Roster List */}
          <div className="lg:col-span-4 space-y-2">
            {filtered.map((c) => {
              const fullIdx = characters.findIndex((item) => item.id === c.id);
              const metrics = castMetrics[c.name.trim().toUpperCase()];
              const isSelected = activeChar?.id === c.id;
              return (
                <div
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  className={`p-3 rounded-xl border cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-[#181b22] border-amber-500/60'
                      : 'bg-[#131519] border-[#23262f] hover:border-[#323644]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-screenplay font-bold text-sm text-white uppercase truncate">
                        {c.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${ROLE_BADGE_STYLES[c.roleType]}`}>
                          {ROLE_LABELS[c.roleType]}
                        </span>
                        {metrics && (
                          <span className="text-[10px] font-mono text-gray-400">
                            {metrics.sceneIds.length} sc · {metrics.lineCount} lines
                          </span>
                        )}
                      </div>
                    </div>

                    {canEdit && (
                      <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => moveChar(fullIdx, -1)}
                          disabled={fullIdx === 0}
                          className="p-1 text-gray-500 hover:text-gray-200 disabled:opacity-30"
                          title="Move up"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveChar(fullIdx, 1)}
                          disabled={fullIdx === characters.length - 1}
                          className="p-1 text-gray-500 hover:text-gray-200 disabled:opacity-30"
                          title="Move down"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteChar(c.id)}
                          className="p-1 text-gray-500 hover:text-rose-400"
                          title="Delete character"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Detail Editor */}
          {activeChar && (
            <div className="lg:col-span-8 p-5 rounded-xl bg-[#131519] border border-[#23262f] space-y-5">
              {/* Top Metadata Rows */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-8">
                    <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">
                      Cue / Character Name
                    </label>
                    <input
                      type="text"
                      value={activeChar.name}
                      onChange={(e) => updateChar(activeChar.id, { name: e.target.value.toUpperCase() })}
                      readOnly={!canEdit}
                      className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-1.5 text-sm font-screenplay font-bold text-white uppercase focus:outline-none focus:border-amber-500/60"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">
                      Role Tier
                    </label>
                    <select
                      value={activeChar.roleType}
                      onChange={(e) => updateChar(activeChar.id, { roleType: e.target.value as CharacterRoleType })}
                      disabled={!canEdit}
                      className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-2.5 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-amber-500/60"
                    >
                      {Object.entries(ROLE_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">Age</label>
                    <input
                      type="text"
                      value={activeChar.age || ''}
                      onChange={(e) => updateChar(activeChar.id, { age: e.target.value })}
                      readOnly={!canEdit}
                      placeholder="30s"
                      className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-1.5 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                    />
                  </div>
                  <div className="sm:col-span-9">
                    <label className="block text-[10px] font-mono text-gray-400 uppercase mb-1">Role / Occupation</label>
                    <input
                      type="text"
                      value={activeChar.occupation || ''}
                      onChange={(e) => updateChar(activeChar.id, { occupation: e.target.value })}
                      readOnly={!canEdit}
                      placeholder="e.g. Detective, Software Engineer"
                      className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-1.5 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                    />
                  </div>
                </div>
              </div>

              {/* Script Cross Reference */}
              <div className="p-3 rounded-lg bg-[#0d0e12] border border-[#22252e] flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-mono text-gray-400">Script Appearances:</span>
                  {activeMetrics && activeMetrics.sceneIds.length > 0 ? (
                    activeMetrics.sceneIds.map((scId) => (
                      <button
                        key={scId}
                        type="button"
                        onClick={() => onJumpToScene?.(scId - 1)}
                        className="px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 font-mono text-[11px]"
                        title={`Jump to Scene #${scId}`}
                      >
                        #{scId}
                      </button>
                    ))
                  ) : (
                    <span className="text-gray-500 italic">Not speaking in current draft</span>
                  )}
                </div>

                {activeMetrics && onIsolateCharacter && (
                  <button
                    type="button"
                    onClick={() => onIsolateCharacter(activeChar.name)}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#181b22] hover:bg-[#222630] border border-[#2e3342] text-[11px] font-mono text-sky-300"
                  >
                    <Mic className="w-3 h-3" />
                    Isolate Voice in Script
                  </button>
                )}
              </div>

              {/* Arc Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-mono text-gray-400 uppercase mb-1">
                    Want (External Goal)
                  </label>
                  <AutoResizeTextarea
                    value={activeChar.want}
                    onChange={(e) => updateChar(activeChar.id, { want: e.target.value })}
                    readOnly={!canEdit}
                    rows={2}
                    placeholder="What tangible goal drives every scene action?"
                    className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-2 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-gray-400 uppercase mb-1">
                    Need (Internal Arc)
                  </label>
                  <AutoResizeTextarea
                    value={activeChar.need}
                    onChange={(e) => updateChar(activeChar.id, { need: e.target.value })}
                    readOnly={!canEdit}
                    rows={2}
                    placeholder="What emotional truth must they accept?"
                    className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-2 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-gray-400 uppercase mb-1">
                    Fatal Flaw / Ghost
                  </label>
                  <AutoResizeTextarea
                    value={activeChar.flaw}
                    onChange={(e) => updateChar(activeChar.id, { flaw: e.target.value })}
                    readOnly={!canEdit}
                    rows={2}
                    placeholder="What blind spot sabotages them?"
                    className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-2 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-gray-400 uppercase mb-1">
                    Voice & Dialogue Notes
                  </label>
                  <AutoResizeTextarea
                    value={activeChar.voiceNotes}
                    onChange={(e) => updateChar(activeChar.id, { voiceNotes: e.target.value })}
                    readOnly={!canEdit}
                    rows={2}
                    placeholder="Cadence, subtext habits, verbal tics, education..."
                    className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-2 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono text-gray-400 uppercase mb-1">
                  Backstory & Biography
                </label>
                <AutoResizeTextarea
                  value={activeChar.backstory}
                  onChange={(e) => updateChar(activeChar.id, { backstory: e.target.value })}
                  readOnly={!canEdit}
                  rows={3}
                  placeholder="Formative events before Page 1..."
                  className="w-full rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-2 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                />
              </div>

              {/* Relationships */}
              <div className="space-y-2 border-t border-[#23262f] pt-4">
                <div className="flex items-center gap-1.5 text-xs font-mono text-gray-300">
                  <Link2 className="w-3.5 h-3.5 text-amber-400" />
                  <span>Character Relationships</span>
                </div>

                {activeChar.relationships.length > 0 && (
                  <div className="space-y-1.5">
                    {activeChar.relationships.map((rel) => {
                      const target = characters.find((c) => c.id === rel.targetCharacterId);
                      return (
                        <div
                          key={rel.targetCharacterId}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#0d0e12] border border-[#22252e] text-xs"
                        >
                          <div>
                            <span className="font-screenplay font-bold text-amber-300 uppercase">
                              {target?.name || 'Unknown'}
                            </span>
                            <span className="text-gray-400"> — {rel.dynamic}</span>
                          </div>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() =>
                                updateChar(activeChar.id, {
                                  relationships: activeChar.relationships.filter(
                                    (r) => r.targetCharacterId !== rel.targetCharacterId
                                  ),
                                })
                              }
                              className="text-gray-500 hover:text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {canEdit && characters.length > 1 && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <select
                      value={relTargetId}
                      onChange={(e) => setRelTargetId(e.target.value)}
                      className="rounded-lg bg-[#0d0e12] border border-[#262933] px-2.5 py-1.5 text-xs text-gray-200 focus:outline-none focus:border-amber-500/60"
                    >
                      <option value="">Link to character...</option>
                      {characters
                        .filter((other) => other.id !== activeChar.id)
                        .map((other) => (
                          <option key={other.id} value={other.id}>
                            {other.name}
                          </option>
                        ))}
                    </select>
                    <input
                      type="text"
                      value={relDynamic}
                      onChange={(e) => setRelDynamic(e.target.value)}
                      placeholder="Dynamic (e.g., Estranged mentor)"
                      className="flex-1 rounded-lg bg-[#0d0e12] border border-[#262933] px-3 py-1.5 text-xs text-gray-200 placeholder-gray-600 focus:outline-none focus:border-amber-500/60"
                    />
                    <button
                      type="button"
                      onClick={addRelationship}
                      disabled={!relTargetId}
                      className="px-3 py-1.5 rounded-lg bg-[#1c1f27] hover:bg-[#252933] disabled:opacity-40 border border-[#2b2f3c] text-xs text-gray-200"
                    >
                      Link
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
