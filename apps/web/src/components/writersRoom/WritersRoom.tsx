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
import { exportStoryBiblePdf, exportStoryBibleTextFile } from '../../utils/exporter';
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

  return (
    <div className="w-full max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6 font-sans animate-fadeIn">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-light-outline-variant dark:border-dark-outline-variant pb-4">
        <div>
          <h2 className="text-headline-lg font-semibold text-light-on-surface dark:text-dark-on-surface flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-light-primary dark:text-dark-primary" />
            <span>Writer&apos;s Room &amp; Story Bible</span>
          </h2>
          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            Develop your logline, characters, world lore, treatment outline, and scratchpad cuts alongside your screenplay.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!canEdit && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-[11px] font-mono text-warning">
              <Lock className="w-3 h-3" />
              Read-only ({currentUserRole})
            </span>
          )}
          <button
            type="button"
            onClick={() => exportStoryBibleTextFile(projectTitle, data)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Text (.txt)</span>
          </button>
          <button
            type="button"
            onClick={() => exportStoryBiblePdf(projectTitle, data)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary text-xs font-semibold transition-opacity shadow-sm cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Stitch Underline Tabs */}
      <div className="flex items-center gap-1 sm:gap-2 border-b border-light-outline-variant dark:border-dark-outline-variant overflow-x-auto scrollbar-none">
        {TABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          const badgeCount =
            id === 'characters'
              ? data.characters.length
              : id === 'locations'
              ? data.locations.length
              : id === 'scratchpad'
              ? data.scratchpad.length
              : id === 'treatment'
              ? data.treatment.beats.length
              : 0;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`relative flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 -mb-[1px] ${
                isActive
                  ? 'border-light-primary dark:border-dark-primary text-light-primary dark:text-dark-primary font-semibold'
                  : 'border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
              {badgeCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono leading-none ${
                    isActive
                      ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary font-semibold'
                      : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  {badgeCount}
                </span>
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
