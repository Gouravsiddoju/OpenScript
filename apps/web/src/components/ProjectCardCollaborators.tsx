import React from 'react';
import type { ProjectCardCollaborator } from '../utils/projectStore';

export function collaboratorInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0]).toUpperCase();
}

export function ProjectCardCollaborators({ people }: { people: ProjectCardCollaborator[] }) {
  const unique = Array.from(new Map(people.map((person) => [person.id, person])).values());
  if (!unique.length) return null;
  const visible = unique.slice(0, 3);
  const extra = unique.length - visible.length;
  return (
    <div className="flex items-center pl-1.5 shrink-0" role="group" aria-label={`Project collaborators: ${unique.map((p) => p.displayName).join(', ')}`}>
      {visible.map((person) => (
        <span
          key={person.id}
          title={person.displayName}
          aria-hidden="true"
          className="-ml-1.5 w-8 h-8 rounded-full border-2 border-light-surface-container-lowest dark:border-dark-surface-container-low bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container grid place-items-center font-label text-[10px] font-semibold"
        >
          {collaboratorInitials(person.displayName)}
        </span>
      ))}
      {extra > 0 && (
        <span
          title={unique.slice(3).map((person) => person.displayName).join(', ')}
          aria-hidden="true"
          className="-ml-1.5 w-8 h-8 rounded-full border-2 border-light-surface-container-lowest dark:border-dark-surface-container-low bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant grid place-items-center font-label text-[10px] font-semibold"
        >
          +{extra}
        </span>
      )}
    </div>
  );
}
