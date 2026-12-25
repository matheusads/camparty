/**
 * Marca visual CamParty — ícone compacto de câmera descartável festiva.
 * Cores alinhadas aos tokens (--accent-orange, --accent-amber, --night-900).
 */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Corpo arredondado da câmera */}
      <rect x="4" y="13" width="40" height="28" rx="9" fill="#FF5A1F" />
      {/* Faixa superior / botão do disparador */}
      <rect x="11" y="8" width="10" height="7" rx="3" fill="#F8D34A" />
      <rect x="31" y="9" width="7" height="5" rx="2.5" fill="#181C36" />
      {/* Faixa de filme dourada */}
      <rect x="4" y="29" width="40" height="5.5" fill="#F8D34A" />
      {/* Lente central */}
      <circle cx="29" cy="26" r="9.5" fill="#181C36" />
      <circle cx="29" cy="26" r="6.5" fill="#2A3260" />
      <circle cx="29" cy="26" r="3.4" fill="#0E1122" />
      <circle cx="31.5" cy="23.5" r="1.6" fill="#FFFFFF" fillOpacity="0.9" />
      {/* Visor / flash */}
      <rect x="9.5" y="18.5" width="7" height="5.5" rx="2" fill="#FFFFFF" fillOpacity="0.92" />
      {/* Brilho festivo */}
      <path
        d="M39.5 6.5L40.5 9.2L43.2 10.2L40.5 11.2L39.5 13.9L38.5 11.2L35.8 10.2L38.5 9.2L39.5 6.5Z"
        fill="#F8D34A"
      />
    </svg>
  );
}
