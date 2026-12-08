import { useEffect, useRef, useState } from 'react';

/**
 * A photograph that never blocks the screen it sits on: the frame is drawn at once and
 * the image swaps in when it arrives. A large original therefore costs a short fade
 * rather than a holding pattern over the whole card.
 */
export function DeferredImage({
  src,
  alt,
  className = 'h-full w-full object-cover',
  eager = false,
}: {
  src: string;
  alt: string;
  className?: string;
  eager?: boolean;
}) {
  const [shown, setShown] = useState(false);
  const img = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setShown(false);
  }, [src]);

  // An image served from cache may finish before the load listener is attached.
  useEffect(() => {
    const element = img.current;
    if (element?.complete && element.naturalWidth > 0) setShown(true);
  }, [src]);

  return (
    <>
      <img
        ref={img}
        src={src}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setShown(true)}
        onError={() => setShown(false)}
        className={`${className} transition-opacity duration-300 ${shown ? 'opacity-100' : 'opacity-0'}`}
      />
      {!shown && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 animate-pulse bg-gray-200 motion-reduce:animate-none"
        />
      )}
    </>
  );
}
