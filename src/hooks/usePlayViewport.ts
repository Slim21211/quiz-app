import { useLayoutEffect } from 'react';

export function usePlayViewport(enabled: boolean): void {
  useLayoutEffect(() => {
    if (!enabled) return;
    const viewport = window.visualViewport;
    const stylesheet = document.createElement('style');
    // Safari keeps the layout viewport tall when the software keyboard opens.
    document.head.append(stylesheet);
    function resize(): void {
      const height = viewport?.height ?? window.innerHeight;
      const top = viewport?.offsetTop ?? 0;
      stylesheet.textContent = `[data-play-viewport="true"] { height: ${height}px; top: ${top}px; }`;
    }
    resize();
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    window.addEventListener('resize', resize);
    return () => {
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', resize);
      window.removeEventListener('resize', resize);
      stylesheet.remove();
    };
  }, [enabled]);
}
