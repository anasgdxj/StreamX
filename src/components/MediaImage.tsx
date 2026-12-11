import { useState } from 'react';
import { Film, Tv } from 'lucide-react';

interface MediaImageProps {
  src?: string;
  alt: string;
  className?: string;
  kind?: 'channel' | 'movie' | 'series';
  priority?: boolean;
}

export function MediaImage({
  src,
  alt,
  className = '',
  kind = 'movie',
  priority = false,
}: MediaImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#161922] via-[#101216] to-[#0A0B0E] text-[#9AA2B1] p-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        {kind === 'channel' ? (
          <Tv className="w-7 h-7 text-[#E5A93B]/80" aria-hidden="true" />
        ) : (
          <Film className="w-7 h-7 text-[#E5A93B]/80" aria-hidden="true" />
        )}
        <span className="text-xs font-medium text-[#F4F5F7]/85 line-clamp-2">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
