import React, { useState, useEffect } from 'react';
import { Play, Pause, RotateCcw, Target, Zap, X, Award } from 'lucide-react';

interface SprintWidgetProps {
  isOpen: boolean;
  onClose: () => void;
  currentWordCount: number;
}

export const SprintWidget: React.FC<SprintWidgetProps> = ({
  isOpen,
  onClose,
  currentWordCount,
}) => {
  const [sprintDurationMinutes, setSprintDurationMinutes] = useState(25);
  const [timeLeftSeconds, setTimeLeftSeconds] = useState(25 * 60);
  const [isRunning, setIsRunning] = useState(false);
  const [startWordCount, setStartWordCount] = useState(currentWordCount);
  const [targetWords, setTargetWords] = useState(300);

  // Update starting baseline when sprint starts
  const handleStart = () => {
    if (!isRunning) {
      setStartWordCount(currentWordCount);
    }
    setIsRunning(true);
  };

  const handlePause = () => {
    setIsRunning(false);
  };

  const handleReset = (mins = sprintDurationMinutes) => {
    setIsRunning(false);
    setSprintDurationMinutes(mins);
    setTimeLeftSeconds(mins * 60);
    setStartWordCount(currentWordCount);
  };

  // Timer countdown
  useEffect(() => {
    if (!isRunning) return;

    const interval = setInterval(() => {
      setTimeLeftSeconds((prev) => {
        if (prev <= 1) {
          setIsRunning(false);
          // Audio chime or alert
          try {
            const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
            const osc = ctx.createOscillator();
            osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5 chime
            osc.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.5);
          } catch (e) {}
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isRunning]);

  if (!isOpen) return null;

  const minutes = Math.floor(timeLeftSeconds / 60);
  const seconds = timeLeftSeconds % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const wordsWrittenInSprint = Math.max(0, currentWordCount - startWordCount);
  const progressPercent = Math.min(100, Math.round((wordsWrittenInSprint / targetWords) * 100));

  return (
    <div className="fixed top-[calc(var(--studio-banner-height,0px)+3.5rem)] right-4 z-40 w-80 bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant rounded-2xl studio-dialog-shadow p-4 text-light-on-surface dark:text-dark-on-surface animate-fadeIn">
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary">
            <Zap className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-light-on-surface dark:text-dark-on-surface font-mono uppercase tracking-wider">
              Writing Sprint &amp; Goals
            </h4>
            <span className="text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">Section 7 Ergonomics</span>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Timer Display */}
      <div className="py-4 text-center">
        <div className="text-4xl font-mono font-bold text-light-on-surface dark:text-dark-on-surface tracking-widest tabular-nums">
          {formattedTime}
        </div>
        <div className="flex items-center justify-center gap-1.5 mt-2">
          {[15, 25, 45].map((m) => (
            <button
              key={m}
              onClick={() => handleReset(m)}
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono transition-colors cursor-pointer ${
                sprintDurationMinutes === m
                  ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-bold'
                  : 'bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              {m}m
            </button>
          ))}
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center justify-center gap-3 pb-3">
        {isRunning ? (
          <button
            onClick={handlePause}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-light-primary-container dark:bg-dark-primary-container text-light-primary dark:text-dark-primary font-mono text-xs font-semibold transition-opacity hover:opacity-90 cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5" />
            <span>Pause</span>
          </button>
        ) : (
          <button
            onClick={handleStart}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary font-mono text-xs font-semibold shadow-sm transition-opacity cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Start Sprint</span>
          </button>
        )}
        <button
          onClick={() => handleReset(sprintDurationMinutes)}
          className="p-1.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant transition-colors cursor-pointer"
          title="Reset timer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Target Progress Bar */}
      <div className="pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant space-y-2">
        <div className="flex items-center justify-between text-[11px] font-mono">
          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-1">
            <Target className="w-3 h-3 text-light-primary dark:text-dark-primary" />
            <span>Sprint Output:</span>
          </span>
          <span className="text-light-on-surface dark:text-dark-on-surface font-semibold">
            {wordsWrittenInSprint} / {targetWords} words ({progressPercent}%)
          </span>
        </div>

        <div className="w-full bg-light-surface-container-low dark:bg-dark-surface-container h-1.5 rounded-full overflow-hidden">
          <div
            className="bg-light-primary dark:bg-dark-primary h-full transition-all duration-300 rounded-full"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {progressPercent >= 100 && (
          <div className="flex items-center gap-1 text-[10px] text-success font-mono">
            <Award className="w-3 h-3" />
            <span>Sprint Goal Achieved! Excellent writing session.</span>
          </div>
        )}
      </div>
    </div>
  );
};
