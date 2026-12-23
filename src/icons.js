'use strict';

// All paths use the same 24-unit view box, including the two waves of the wordmark.
const makeIcon = (() => {
  const paths = {
    archive: 'M3 4h18v5H3z M5 9v11h14V9 M10 13h4',
    brand: 'M3 5.4 12 2l9 3.4v11L12 22l-9-5.6z M3 11q4-4 9 0t9 0 M3 15q4-4 9 0t9 0',
    switch: 'm8 9 4-4 4 4M8 15l4 4 4-4',
    search: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM16 16l5 5',
    save: 'M5.5 21V5A2 2 0 0 1 7.5 3h9a2 2 0 0 1 2 2v16L12 16.4Z',
    pin: 'm5 19 5-5m1-7 6-4 4 4-4 6 1 4-2 2L5 8l2-2z',
    chat: 'M5 4h14q2 0 2 2v10q0 2-2 2H9l-6 3V6q0-2 2-2Zm3 5h8m-8 4h5',
    group: 'M12 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm-9 10q0-5 6-5t6 5M15 6q3 0 3 3t-3 3m2 2q4 1 4 5',
    signal: 'M3 10h4l12-6v15L7 14H3z M7 14l2 6h3l-2-5 M22 10v3',
    info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.4',
    help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9.4 9a2.7 2.7 0 1 1 4.5 2L12 12.6v.8m0 3v.2',
    filter: 'M4 7h3m4 0h9M4 17h9m4 0h3M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
    shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5z M8.7 12l2.4 2.4 4.5-5',
    menu: 'M3 6h18M3 12h18M3 18h18',
    download: 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 1 1 1h14q1 0 1-1v-4',
    upload: 'M12 15V3m-5 5 5-5 5 5M4 15v4q0 1 1 1h14q1 0 1-1v-4',
    calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18m-13 5h1m3 0h1m3 0h1',
    sort: 'M6 4v16l-3-3m3 3 3-3M11 6h10m-10 5h7m-7 5h4',
    chevron: 'm6 9 6 6 6-6',
    next: 'm9 6 6 6-6 6',
    close: 'M6 6l12 12M6 18 18 6',
    check: 'm4 12 5 5L20 6',
    copy: 'M10 9h9q2 0 2 2v8q0 2-2 2h-9q-2 0-2-2v-8q0-2 2-2ZM4 15q-1 0-1-2V5q0-2 2-2h8q2 0 2 2',
    reply: 'M20 18v-3q0-5-5-5H4m5-5-5 5 5 5',
    timeline: 'M8 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm0 14a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM6 7v10m6-12h8m-8 7h6m-6 7h8'
  };
  return name => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  };
})();
