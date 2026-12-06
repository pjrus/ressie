import { useState, useEffect } from 'react';

/**
 * Hook to detect if a media query matches the current viewport
 * @param {string} query - CSS media query (e.g., '(max-width: 640px)')
 * @returns {boolean} - Whether the media query currently matches
 */
export function useMediaQuery(query) {
  const [matches, setMatches] = useState(
    () => (typeof window !== 'undefined' ? window.matchMedia(query).matches : false)
  );

  useEffect(() => {
    const media = window.matchMedia(query);
    setMatches(media.matches);

    const listener = (e) => setMatches(e.matches);
    media.addEventListener('change', listener);

    return () => media.removeEventListener('change', listener);
  }, [query]);

  return matches;
}
