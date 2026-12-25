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
  protagonist: 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary',
  antagonist: 'bg-revision-pink/15 text-revision-pink',
  supporting: 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-secondary dark:text-dark-secondary',
  minor: 'bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant',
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
            <Search className="w-3.5 h-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search characters..."
              className="pl-8 pr-3 py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary w-48"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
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
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-primary dark:text-dark-primary transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync Cast from Script
            </button>
            <button
              type="button"
              onClick={handleCreateCharacter}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary text-xs font-semibold transition-opacity shadow-sm cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Character
            </button>
          </div>
        )}
      </div>

      {syncNotice && (
        <div className="px-3.5 py-2 rounded-lg bg-light-primary-container dark:bg-dark-primary-container border border-light-outline-variant dark:border-dark-outline-variant text-xs text-light-primary dark:text-dark-primary flex items-center justify-between">
          <span>{syncNotice}</span>
          <button type="button" onClick={() => setSyncNotice(null)} className="font-semibold hover:opacity-75 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {characters.length === 0 ? (
        <div className="p-10 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-dashed border-light-outline-variant dark:border-dark-outline-variant text-center space-y-3">
          <Users className="w-8 h-8 text-light-on-surface-variant/50 dark:text-dark-on-surface-variant/50 mx-auto" />
          <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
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
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high border-light-primary dark:border-dark-primary shadow-sm ring-1 ring-light-primary/20 dark:ring-dark-primary/20'
                      : 'bg-light-surface-container-lowest dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant hover:border-light-outline dark:hover:border-dark-outline'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-screenplay font-bold text-sm text-light-on-surface dark:text-dark-on-surface uppercase truncate">
                        {c.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${ROLE_BADGE_STYLES[c.roleType]}`}>
                          {ROLE_LABELS[c.roleType]}
                        </span>
                        {metrics && (
                          <span className="text-[10px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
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
                          className="p-1 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface disabled:opacity-30 cursor-pointer"
                          title="Move up"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveChar(fullIdx, 1)}
                          disabled={fullIdx === characters.length - 1}
                          className="p-1 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface disabled:opacity-30 cursor-pointer"
                          title="Move down"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteChar(c.id)}
                          className="p-1 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-red-500 cursor-pointer"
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
            <div className="lg:col-span-8 p-5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant studio-card-shadow space-y-5">
              {/* Top Metadata Rows */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-8">
                    <label className="block text-[10px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase mb-1">
                      Cue / Character Name
                    </label>
                    <input
                      type="text"
                      value={activeChar.name}
                      onChange={(e) => updateChar(activeChar.id, { name: e.target.value.toUpperCase() })}
                      readOnly={!canEdit}
                      className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-sm font-screenplay font-bold text-light-on-surface dark:text-dark-on-surface uppercase focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[10px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase mb-1">
                      Role Tier
                    </label>
                    <select
                      value={activeChar.roleType}
                      onChange={(e) => updateChar(activeChar.id, { roleType: e.target.value as CharacterRoleType })}
                      disabled={!canEdit}
                      className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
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
                    <label className="block text-[10px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase mb-1">Age</label>
                    <input
                      type="text"
                      value={activeChar.age || ''}
                      onChange={(e) => updateChar(activeChar.id, { age: e.target.value })}
                      readOnly={!canEdit}
                      placeholder="30s"
                      className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                    />
                  </div>
                  <div className="sm:col-span-9">
                    <label className="block text-[10px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase mb-1">Role / Occupation</label>
                    <input
                      type="text"
                      value={activeChar.occupation || ''}
                      onChange={(e) => updateChar(activeChar.id, { occupation: e.target.value })}
                      readOnly={!canEdit}
                      placeholder="e.g. Detective, Software Engineer"
                      className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                    />
                  </div>
                </div>
              </div>

              {/* Script Cross Reference */}
              <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">Script Appearances:</span>
                  {activeMetrics && activeMetrics.sceneIds.length > 0 ? (
                    activeMetrics.sceneIds.map((scId) => (
                      <button
                        key={scId}
                        type="button"
                        onClick={() => onJumpToScene?.(scId - 1)}
                        className="px-2 py-0.5 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary font-mono text-[11px] font-semibold hover:opacity-80 cursor-pointer"
                        title={`Jump to Scene #${scId}`}
                      >
                        #{scId}
                      </button>
                    ))
                  ) : (
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant italic">Not speaking in current draft</span>
                  )}
                </div>

                {activeMetrics && onIsolateCharacter && (
                  <button
                    type="button"
                    onClick={() => onIsolateCharacter(activeChar.name)}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[11px] font-mono text-light-secondary dark:text-dark-secondary hover:opacity-80 cursor-pointer"
                  >
                    <Mic className="w-3 h-3" />
                    Isolate Voice in Script
                  </button>
                )}
              </div>

              {/* Arc Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase mb-1">
                    Want (External Goal)
                  </label>
                  <AutoResizeTextarea
                    value={activeChar.want}
                    onChange={(e) => updateChar(activeChar.id, { want: e.target.value })}
                    readOnly={!canEdit}
                    rows={2}
                    placeholder="What tangible goal drives every scene action?"
                    className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase mb-1">
                    Need (Internal Arc)
                  </label>
                  <AutoResizeTextarea
                    value={activeChar.need}
                    onChange={(e) => updateChar(activeChar.id, { need: e.target.value })}
                    readOnly={!canEdit}
                    rows={2}
                    placeholder="What emotional truth must they accept?"
                    className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase mb-1">
                    Fatal Flaw / Ghost
                  </label>
                  <AutoResizeTextarea
                    value={activeChar.flaw}
                    onChange={(e) => updateChar(activeChar.id, { flaw: e.target.value })}
                    readOnly={!canEdit}
                    rows={2}
                    placeholder="What blind spot sabotages them?"
                    className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase mb-1">
                    Voice &amp; Dialogue Notes
                  </label>
                  <AutoResizeTextarea
                    value={activeChar.voiceNotes}
                    onChange={(e) => updateChar(activeChar.id, { voiceNotes: e.target.value })}
                    readOnly={!canEdit}
                    rows={2}
                    placeholder="Cadence, subtext habits, verbal tics, education..."
                    className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase mb-1">
                  Backstory &amp; Biography
                </label>
                <AutoResizeTextarea
                  value={activeChar.backstory}
                  onChange={(e) => updateChar(activeChar.id, { backstory: e.target.value })}
                  readOnly={!canEdit}
                  rows={3}
                  placeholder="Formative events before Page 1..."
                  className="w-full rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                />
              </div>

              {/* Relationships */}
              <div className="space-y-2 border-t border-light-outline-variant dark:border-dark-outline-variant pt-4">
                <div className="flex items-center gap-1.5 text-xs font-mono text-light-on-surface dark:text-dark-on-surface">
                  <Link2 className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                  <span>Character Relationships</span>
                </div>

                {activeChar.relationships.length > 0 && (
                  <div className="space-y-1.5">
                    {activeChar.relationships.map((rel) => {
                      const target = characters.find((c) => c.id === rel.targetCharacterId);
                      return (
                        <div
                          key={rel.targetCharacterId}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-xs"
                        >
                          <div>
                            <span className="font-screenplay font-bold text-light-primary dark:text-dark-primary uppercase">
                              {target?.name || 'Unknown'}
                            </span>
                            <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant"> — {rel.dynamic}</span>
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
                              className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-red-500 cursor-pointer"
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
                      className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-2.5 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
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
                      className="flex-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 text-xs text-light-on-surface dark:text-dark-on-surface placeholder-light-on-surface-variant/60 dark:placeholder-dark-on-surface-variant/60 focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
                    />
                    <button
                      type="button"
                      onClick={addRelationship}
                      disabled={!relTargetId}
                      className="px-3 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary hover:opacity-90 disabled:opacity-40 text-light-on-primary dark:text-dark-on-primary text-xs font-medium cursor-pointer"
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
