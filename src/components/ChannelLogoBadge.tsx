interface ChannelLogoBadgeProps {
  logoCode?: string;
  channelNumber: number;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

export function ChannelLogoBadge({
  logoCode = 'SX',
  channelNumber,
  name,
  size = 'md',
}: ChannelLogoBadgeProps) {
  const code = (logoCode || name.slice(0, 3) || 'SX').toUpperCase().slice(0, 4);

  const dims =
    size === 'sm'
      ? 'w-9 h-9 text-[10px]'
      : size === 'lg'
        ? 'w-14 h-14 text-sm'
        : 'w-11 h-11 text-xs';

  return (
    <div
      className={`${dims} shrink-0 rounded-xl bg-gradient-to-br from-[#1C202A] to-[#0B0D11] border border-white/15 flex flex-col items-center justify-center font-mono-tabular shadow-sm`}
      aria-hidden="true"
    >
      <span className="font-bold tracking-wider text-[#E5A93B] leading-none">{code}</span>
      <span className="text-[9px] text-[#9AA2B1] mt-0.5 leading-none">{channelNumber}</span>
    </div>
  );
}
