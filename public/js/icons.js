/** 雾隐镇 · 内联 SVG 图标库（无外部资源） */

const P = {
  'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
  'arrow-left': '<path d="M19 12H5M11 18l-6-6 6-6"/>',
  moon: '<path d="M20.4 14.2A8.6 8.6 0 0 1 9.8 3.6 8.6 8.6 0 1 0 20.4 14.2Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  flask: '<path d="M9 3h6M10 3v6l-5.2 8.7A2.1 2.1 0 0 0 6.6 21h10.8a2.1 2.1 0 0 0 1.8-3.3L14 9V3"/><path d="M7.2 15h9.6"/><circle cx="10.5" cy="18" r=".8" fill="currentColor" stroke="none"/>',
  crosshair: '<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  wolf: '<path d="M4.2 4.4 8.5 8l3.5-4.3L15.5 8l4.3-3.6v7.4c0 5.2-3.5 8.5-7.8 8.5s-7.8-3.3-7.8-8.5V4.4Z"/><path d="M7.2 12.2c1-.8 2.2-.8 3 0M13.8 12.2c1-.8 2.2-.8 3 0"/><path d="m10.3 15.5 1.7 1.4 1.7-1.4"/><path d="M4.5 8.5 2 6.8M19.5 8.5 22 6.8"/>',
  villager: '<circle cx="12" cy="8" r="3.2"/><path d="M5 21c0-4 2.7-7 7-7s7 3 7 7"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="8.5" cy="8.5" r=".8" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r=".8" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r=".8" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r=".8" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r=".8" fill="currentColor" stroke="none"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.5-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 5.2a3 3 0 0 1 0 5.6M17.5 14.7c2.2.5 3.5 2.3 3.5 5.3"/>',
  scroll: '<path d="M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  notebook: '<path d="M5 4a2 2 0 0 1 2-2h11a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a2 2 0 0 1-2-2V4Z"/><path d="M9 2v20M12 7h4M12 11h4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m4.5 12.5 5 5L19.5 6.5"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.9-4M4 5v3h3M4 13a8 8 0 0 0 14.9 4M20 19v-3h-3"/>',
  sparkle: '<path d="m12 3 1.6 5.4L19 10l-5.4 1.6L12 17l-1.6-5.4L5 10l5.4-1.6L12 3Z"/><path d="m19 16 .7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z"/>',
  flame: '<path d="M12 3c1 4-3 5-3 9a3 3 0 0 0 6 0c0-2-1-3-1-5 2 2 4 4 4 8a6 6 0 0 1-12 0c0-5 4-6 6-12Z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.1"/>',
  vote: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.3 2.3 4.7-5"/>',
  message: '<path d="M4 5h16v12H9l-5 4V5Z"/>',
  crown: '<path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 10H5L3 8Z"/><path d="M5 21h14"/>',
  skull: '<path d="M12 3a8 8 0 0 0-8 8c0 2.8 1.4 4.8 3.4 6v3.2c0 .8.7 1.8 1.8 1.8h5.6c1.1 0 1.8-1 1.8-1.8V17c2-1.2 3.4-3.2 3.4-6a8 8 0 0 0-8-8Z"/><circle cx="9" cy="11.5" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="11.5" r="1.3" fill="currentColor" stroke="none"/><path d="M10.5 18v2M13.5 18v2"/>',
  chevron: '<path d="m8 10 4 4 4-4"/>',
};

export function icon(name, className = '') {
  const body = P[name] || P.info;
  return `<svg class="ico ${className}" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function roleIcon(role) {
  return icon(role === 'werewolf' ? 'wolf' : role === 'seer' ? 'eye' : role === 'witch' ? 'flask' : role === 'hunter' ? 'crosshair' : role === 'villager' ? 'villager' : 'dice');
}
