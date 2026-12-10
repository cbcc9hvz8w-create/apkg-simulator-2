export const maxSprintMinutes = 1440;

export function sprintRemaining(sprint, now) {
  if (!sprint) return undefined;
  return Math.max(0, sprint.endsAt === undefined ? sprint.pausedMs : sprint.endsAt - now);
}

export function startSprint(minutes, now) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > maxSprintMinutes) return undefined;
  return { endsAt: now + minutes * 60_000 };
}

export function toggleSprint(sprint, now) {
  const remaining = sprintRemaining(sprint, now);
  if (!remaining) return sprint;
  return sprint.endsAt === undefined ? { endsAt: now + remaining } : { pausedMs: remaining };
}

export function sprintBlocksStudy(sprint, now) {
  return Boolean(sprint && (sprint.endsAt === undefined || sprintRemaining(sprint, now) === 0));
}

export function formatRemaining(milliseconds) {
  const seconds = Math.ceil(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
