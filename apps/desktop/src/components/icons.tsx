/**
 * Íconos de la interfaz, dibujados como SVG de trazo sobre una grilla de 20px.
 * Nada de emoji: escalan mal, no se recolorean y cambian de forma según el
 * sistema operativo.
 */

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.4,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function Icon({ children, size = 17 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      {children}
    </svg>
  );
}

export const HomeIcon = () => (
  <Icon>
    <path
      d="M3 9.2c0-.8.4-1.5 1-2l4.5-3.7a2.4 2.4 0 0 1 3 0L16 7.2c.6.5 1 1.2 1 2v5.3a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 3 14.5V9.2z"
      {...stroke}
    />
    <path d="M7.5 17v-3a2.5 2.5 0 0 1 5 0v3" {...stroke} />
  </Icon>
);

export const HistoryIcon = () => (
  <Icon>
    <circle cx="10" cy="10" r="7" {...stroke} />
    <path d="M10 6v4.3l2.8 1.7" {...stroke} />
  </Icon>
);

export const BookIcon = () => (
  <Icon>
    <rect x="3.5" y="2.8" width="13" height="14.4" rx="2.6" {...stroke} />
    <path d="M3.5 13.2h13M7 6.4h6M7 9.3h3.5" {...stroke} />
  </Icon>
);

export const ChartIcon = () => (
  <Icon>
    <path d="M3.5 16.5h13" {...stroke} />
    <path d="M6 16.5v-4.2M10 16.5V6.5M14 16.5v-6.6" {...stroke} />
  </Icon>
);

export const GearIcon = () => (
  <Icon>
    <circle cx="10" cy="10" r="2.6" {...stroke} />
    <path
      d="M8.1 3.4Q8.5 2 10 2Q11.5 2 11.9 3.4Q12.2 4.7 13.4 4Q14.5 3.3 15.6 4.4Q16.7 5.5 16 6.6Q15.3 7.8 16.6 8.1Q18 8.5 18 10Q18 11.5 16.6 11.9Q15.3 12.2 16 13.4Q16.7 14.5 15.6 15.6Q14.5 16.7 13.4 16Q12.2 15.3 11.9 16.6Q11.5 18 10 18Q8.5 18 8.1 16.6Q7.8 15.3 6.6 16Q5.5 16.7 4.4 15.6Q3.3 14.5 4 13.4Q4.7 12.2 3.4 11.9Q2 11.5 2 10Q2 8.5 3.4 8.1Q4.7 7.8 4 6.6Q3.3 5.5 4.4 4.4Q5.5 3.3 6.6 4Q7.8 4.7 8.1 3.4z"
      {...stroke}
    />
  </Icon>
);

export const HelpIcon = () => (
  <Icon>
    <circle cx="10" cy="10" r="7" {...stroke} />
    <path d="M8.2 8a1.9 1.9 0 1 1 2.4 1.8c-.4.1-.6.5-.6.9v.4" {...stroke} />
    <circle cx="10" cy="13.7" r="0.8" fill="currentColor" />
  </Icon>
);

export const PanelIcon = () => (
  <Icon>
    <rect x="2.8" y="4" width="14.4" height="12" rx="2.2" {...stroke} />
    <path d="M8 4v12" {...stroke} />
  </Icon>
);

export const AccountIcon = () => (
  <Icon>
    <circle cx="10" cy="7.6" r="2.9" {...stroke} />
    <path d="M4.6 16.4c.7-2.6 2.8-4 5.4-4s4.7 1.4 5.4 4" {...stroke} />
  </Icon>
);

export const SearchIcon = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" className="icon">
    <circle cx="7" cy="7" r="4.6" fill="none" stroke="#7a7a7a" strokeWidth="1.3" />
    <path d="M10.4 10.4L14 14" stroke="#7a7a7a" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
);

/* Controles de ventana: trazos de 11px, alineados con los de Windows. */
export const MinimizeIcon = () => (
  <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
    <path d="M1 5.5h9" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
);

export const MaximizeIcon = () => (
  <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
    <rect x="1.3" y="1.3" width="8.4" height="8.4" rx="1.3" fill="none" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

export const CloseIcon = () => (
  <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
    <path
      d="M1.6 1.6l7.8 7.8m0-7.8l-7.8 7.8"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
  </svg>
);

export const CopyIcon = () => (
  <Icon size={15}>
    <rect x="7" y="7" width="9.5" height="9.5" rx="2" {...stroke} />
    <path d="M13 4.5A1.5 1.5 0 0 0 11.5 3h-7A1.5 1.5 0 0 0 3 4.5v7A1.5 1.5 0 0 0 4.5 13" {...stroke} />
  </Icon>
);

export const TrashIcon = () => (
  <Icon size={15}>
    <path d="M3.8 5.6h12.4M8 5.6V4.2a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.4" {...stroke} />
    <path d="M5.4 5.6l.7 10a1 1 0 0 0 1 .9h5.8a1 1 0 0 0 1-.9l.7-10" {...stroke} />
  </Icon>
);

export const CheckIcon = () => (
  <Icon size={15}>
    <path d="M4.5 10.4l3.4 3.3 7.6-7.4" {...stroke} />
  </Icon>
);

/** El logo: una onda de sonido. El ícono de la app sale de `src-tauri/icons/icon.svg`. */
export const LogoMark = () => (
  <svg className="brand__mark" viewBox="-260 -220 520 440" aria-hidden="true">
    <path d="M-231-32v64M-143-113v226M-54.5-44v88M44.5-190v380M143.5-96.5v193M231.5-32v64" />
  </svg>
);
