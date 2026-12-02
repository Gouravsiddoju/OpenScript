import React, { useState } from 'react';
import {
  CollaboratorRole,
  WritersRoomData,
  canEditScreenplay,
} from '@openscript/screenplay-schema';
import {
  BookOpen,
  Sparkles,
  Users,
  MapPin,
  Layers,
  StickyNote,
  Download,
  Lock,
} from 'lucide-react';
import { PitchTab } from './PitchTab';
import { CharactersTab } from './CharactersTab';
import { LocationsWorldTab } from './LocationsWorldTab';
import { TreatmentTab } from './TreatmentTab';
import { ScratchpadTab } from './ScratchpadTab';
import { serializeWritersRoomMarkdown } from '../../utils/writersRoomSync';
import { SceneFolder } from '../SceneNavigator';

export type WritersRoomTabId =
  | 'pitch'
  | 'characters'
  | 'locations'
  | 'treatment'
  | 'scratchpad';

interface WritersRoomProps {
  projectTitle: string;
  data: WritersRoomData;
  onChange: (next: WritersRoomData) => void;
  scriptHtml: string;
  currentUserRole?: CollaboratorRole;
  isImported?: boolean;
  folders?: SceneFolder[];
  scriptWordCount?: number;
  scriptEstimatedPages?: number;
  onJumpToScene?: (sceneIndex: number) => void;
  onIsolateCharacter?: (charName: string) => void;
  activeTab?: WritersRoomTabId;
  onTabChange?: (tab: WritersRoomTabId) => void;
}

const TABS: Array<{ id: WritersRoomTabId; label: string; icon: React.ComponentType<any> }> = [
  { id: 'pitch', label: 'Pitch & Logline', icon: Sparkles },
  { id: 'characters', label: 'Characters', icon: Users },
  { id: 'locations', label: 'Locations & World', icon: MapPin },
  { id: 'treatment', label: 'Treatment & Structure', icon: Layers },
  { id: 'scratchpad', label: 'Scratchpad', icon: StickyNote },
];

export const WritersRoom: React.FC<WritersRoomProps> = ({
  projectTitle,
  data,
  onChange,
  scriptHtml,
  currentUserRole = 'owner',
  isImported = false,
  folders = [],
  scriptWordCount = 0,
  scriptEstimatedPages = 1,
  onJumpToScene,
  onIsolateCharacter,
  activeTab: controlledTab,
  onTabChange,
}) => {
  const [internalTab, setInternalTab] = useState<WritersRoomTabId>('pitch');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: WritersRoomTabId) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  const canEdit = canEditScreenplay(currentUserRole);

  const handleExportMarkdown = () => {
    const md = serializeWritersRoomMarkdown(projectTitle, data);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = (projectTitle || 'Screenplay').replace(/[^\w-]+/g, '_');
    link.href = url;
    link.download = `${safeName}_Story_Bible.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full max-w-6xl mx-auto p-6 space-y-6 font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#23262f] pb-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-amber-400" />
            Writer&apos;s Room &amp; Story Bible
          </h2>
          <p className="text-xs text-gray-400 font-mono mt-1">
            Develop your logline, characters, world lore, treatment outline, and scratchpad cuts alongside your screenplay.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!canEdit && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#16181f] border border-[#2b2f3c] text-[11px] font-mono text-gray-400">
              <Lock className="w-3 h-3 text-amber-400" />
              Read-only ({currentUserRole})
            </span>
          )}
          <button
            type="button"
            onClick={handleExportMarkdown}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#131519] hover:bg-[#1a1d24] border border-[#262933] text-xs font-mono text-amber-400 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export Story Bible (.md)
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {TABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition-all border ${
                isActive
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40 shadow-sm'
                  : 'bg-[#131519] text-gray-400 hover:text-white border-[#23262f]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
              {id === 'characters' && data.characters.length > 0 && (
                <span className="text-[10px] font-mono opacity-75">({data.characters.length})</span>
              )}
              {id === 'locations' && data.locations.length > 0 && (
                <span className="text-[10px] font-mono opacity-75">({data.locations.length})</span>
              )}
              {id === 'scratchpad' && data.scratchpad.length > 0 && (
                <span className="text-[10px] font-mono opacity-75">({data.scratchpad.length})</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Sub-View */}
      <div>
        {activeTab === 'pitch' && (
          <PitchTab
            pitch={data.pitch}
            onChange={(pitch) => onChange({ ...data, pitch })}
            canEdit={canEdit}
          />
        )}

        {activeTab === 'characters' && (
          <CharactersTab
            characters={data.characters}
            onChange={(characters) => onChange({ ...data, characters })}
            scriptHtml={scriptHtml}
            canEdit={canEdit}
            onJumpToScene={onJumpToScene}
            onIsolateCharacter={onIsolateCharacter}
          />
        )}

        {activeTab === 'locations' && (
          <LocationsWorldTab
            locations={data.locations}
            worldRules={data.worldRules}
            onChangeLocations={(locations) => onChange({ ...data, locations })}
            onChangeWorldRules={(worldRules) => onChange({ ...data, worldRules })}
            scriptHtml={scriptHtml}
            canEdit={canEdit}
            onJumpToScene={onJumpToScene}
          />
        )}

        {activeTab === 'treatment' && (
          <TreatmentTab
            treatment={data.treatment}
            onChange={(treatment) => onChange({ ...data, treatment })}
            canEdit={canEdit}
            isImported={isImported}
            folders={folders}
            scriptWordCount={scriptWordCount}
            scriptEstimatedPages={scriptEstimatedPages}
          />
        )}

        {activeTab === 'scratchpad' && (
          <ScratchpadTab
            notes={data.scratchpad}
            onChange={(scratchpad) => onChange({ ...data, scratchpad })}
            canEdit={canEdit}
          />
        )}
      </div>
    </div>
  );
};
