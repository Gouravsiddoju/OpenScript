import React from 'react';
import { X, Keyboard, Command } from 'lucide-react';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const shortcutSections = [
    {
      title: 'Element State Machine & Writing Flow',
      items: [
        {
          keys: ['Tab'],
          desc: 'Cycle forward through elements (Scene Heading → Action → Character → Parenthetical → Dialogue → Transition → Shot)',
        },
        {
          keys: ['Shift', 'Tab'],
          desc: 'Cycle backward through screenplay elements',
        },
        {
          keys: ['Enter'],
          desc: 'Smart advance: Scene → Action, Character → Dialogue, Paren → Dialogue, Dialogue → Action, Shot → Action, Empty Action → Character',
        },
        {
          keys: ['Ctrl / Alt', '1'],
          desc: 'Convert current block to Scene Heading',
        },
        {
          keys: ['Ctrl / Alt', '2'],
          desc: 'Convert current block to Action',
        },
        {
          keys: ['Ctrl / Alt', '3'],
          desc: 'Convert current block to Character Cue',
        },
        {
          keys: ['Ctrl / Alt', '4'],
          desc: 'Convert current block to Parenthetical',
        },
        {
          keys: ['Ctrl / Alt', '5'],
          desc: 'Convert current block to Dialogue',
        },
        {
          keys: ['Ctrl / Alt', '6'],
          desc: 'Convert current block to Transition (e.g. CUT TO:)',
        },
        {
          keys: ['Ctrl / Alt', '7'],
          desc: 'Convert current block to Shot (e.g. CLOSE UP, ANGLE ON, POV)',
        },
      ],
    },
    {
      title: 'Top Ribbon & Production Controls',
      items: [
        {
          keys: ['Alt', 'L'],
          desc: 'Toggle Script Lock (freezes scene numbering with A/B inserts)',
        },
        {
          keys: ['Alt', 'T'],
          desc: 'Toggle Revision Tracking (* asterisks on modified lines)',
        },
        {
          keys: ['Alt', 'N'],
          desc: 'Toggle Comments & Production Feedback drawer',
        },
        {
          keys: ['Ctrl / Alt', 'S'],
          desc: 'Save screenplay to local disk (Chromium File System Access / download)',
        },
        {
          keys: ['Alt', 'F'],
          desc: 'Toggle Distraction-Free Focus Mode',
        },
        {
          keys: ['Alt', 'W'],
          desc: 'Open Writing Sprint Stopwatch widget',
        },
        {
          keys: ['Ctrl / Alt', 'P'],
          desc: 'Print formatted screenplay / Export PDF',
        },
      ],
    },
    {
      title: 'Workspace View Navigation',
      items: [
        {
          keys: ['Alt', 'E'],
          desc: 'Switch to Screenplay Editor',
        },
        {
          keys: ['Alt', 'B'],
          desc: 'Switch to Beat Board (Index Cards)',
        },
        {
          keys: ['Alt', 'R'],
          desc: 'Switch to Production Reports (Eighths & Breakdowns)',
        },
        {
          keys: ['Alt', 'U'],
          desc: 'Switch to Fountain Plaintext View',
        },
        {
          keys: ['?'],
          desc: 'Open / Close this Keyboard Shortcuts Cheat Sheet',
        },
      ],
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 dark:bg-black/75 backdrop-blur-sm animate-fadeIn">
      <div 
        className="w-full max-w-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant rounded-2xl studio-dialog-shadow flex flex-col max-h-[85vh] overflow-hidden text-light-on-surface dark:text-dark-on-surface"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-light-primary-container dark:bg-dark-primary-container rounded-xl text-light-primary dark:text-dark-primary">
              <Keyboard className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-light-on-surface dark:text-dark-on-surface flex items-center gap-2">
                <span>OpenScript Keyboard Shortcuts</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary font-semibold">
                  Editor Ergonomics
                </span>
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Seamless keyboard navigation designed for professional speed and flow
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content list */}
        <div className="overflow-y-auto px-6 py-4 space-y-6">
          {shortcutSections.map((section) => (
            <div key={section.title} className="space-y-2">
              <h3 className="text-xs font-mono font-semibold text-light-primary dark:text-dark-primary uppercase tracking-wider">
                {section.title}
              </h3>
              <div className="grid grid-cols-1 gap-2">
                {section.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant"
                  >
                    <span className="text-xs text-light-on-surface dark:text-dark-on-surface pr-4">{item.desc}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k, kidx) => (
                        <React.Fragment key={kidx}>
                          <kbd className="px-2 py-1 text-[11px] font-mono font-semibold bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary border border-light-outline-variant dark:border-dark-outline-variant rounded-md shadow-sm">
                            {k}
                          </kbd>
                          {kidx < item.keys.length - 1 && (
                            <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">+</span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container flex items-center justify-between text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <div className="flex items-center gap-1.5">
            <Command className="w-3.5 h-3.5 opacity-60" />
            <span>Works on Mac (⌘), Windows (Ctrl), and Linux</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary font-semibold rounded-lg text-xs transition-opacity cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
