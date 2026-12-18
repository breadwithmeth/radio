/** Единый набор иконок: 16 px, линия 1.5, цвет текста */
const paths = {
  skip: 'M3 3.5v9l6.5-4.5L3 3.5ZM12.5 3.5v9',
  pause: 'M5 3.5v9M11 3.5v9',
  play: 'M4.5 3v10l8.5-5-8.5-5Z',
  announce: 'M2.5 6.5v3h2l4 3v-9l-4 3h-2ZM11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.8a6 6 0 0 1 0 8.4',
  sync: 'M13 8a5 5 0 0 1-8.9 3.1M3 8a5 5 0 0 1 8.9-3.1M12 2.5v2.6H9.4M4 13.5v-2.6h2.6',
  close: 'M4 4l8 8M12 4l-8 8',
  key: 'M10 2.5a3.5 3.5 0 1 1-2.6 5.8L2.5 13.2v-2.4h2v-2h2l.9-.9A3.5 3.5 0 0 1 10 2.5ZM10.5 5.5h.01',
  edit: 'M10.5 2.8l2.7 2.7-7.7 7.7H2.8v-2.7l7.7-7.7Z',
  pin: 'M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 9.8 8 14 8 14ZM8 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  group: 'M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM1.5 13.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4M11 7.5a2 2 0 1 0 0-4M12 9.6c1.5.4 2.5 1.7 2.5 3.9',
  up: 'M8 13V3M4 7l4-4 4 4',
  down: 'M8 3v10M4 9l4 4 4-4',
  plus: 'M8 3v10M3 8h10',
  globe: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM1.5 8h13M8 1.5c1.8 1.8 2.6 4 2.6 6.5S9.8 12.7 8 14.5C6.2 12.7 5.4 10.5 5.4 8S6.2 3.3 8 1.5Z',
  download: 'M8 2.5v8M4.5 7 8 10.5 11.5 7M2.5 13.5h11',
  upload: 'M8 10.5v-8M4.5 6 8 2.5 11.5 6M2.5 13.5h11',
  logout: 'M6 2.5H3.5v11H6M10 5l3 3-3 3M13 8H6',
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

/** Кнопка-иконка: подпись обязательна — она же подсказка и имя для скринридера */
export function IconButton(p: { icon: IconName; label: string; onClick?: () => void; disabled?: boolean; pressed?: boolean }) {
  return (
    <button className="icon-btn" title={p.label} aria-label={p.label} onClick={p.onClick} disabled={p.disabled} aria-pressed={p.pressed}>
      <Icon name={p.icon} />
    </button>
  );
}
