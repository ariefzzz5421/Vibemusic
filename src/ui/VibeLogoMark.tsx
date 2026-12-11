type VibeLogoMarkProps = { size?: number; className?: string };

export default function VibeLogoMark({ size = 24, className = '' }: VibeLogoMarkProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="16" fill="#10130b" />
      <path d="M15 15 L32 49 L49 15" stroke="#b7e04a" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="49" r="3.4" fill="#f2f4ec" />
    </svg>
  );
}
