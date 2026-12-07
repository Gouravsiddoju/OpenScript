export function isAdminPathname(pathname: string): boolean {
  const normalized = (pathname || '/').trim().replace(/\/+$/, '') || '/';
  return normalized === '/admin' || normalized.startsWith('/admin/');
}

export function isAdminLoginPathname(pathname: string): boolean {
  const normalized = (pathname || '/').trim().replace(/\/+$/, '') || '/';
  return normalized === '/admin/login';
}

export function isAdminForgotPathname(pathname: string): boolean {
  const normalized = (pathname || '/').trim().replace(/\/+$/, '') || '/';
  return normalized === '/admin/forgot-password';
}

export function formatAdminUptime(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  const remSecs = secs % 60;

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${remSecs}s`;
  return `${remSecs}s`;
}
