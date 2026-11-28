import { useEffect, useRef, type ReactNode } from 'react';
import cloud from './art/cloud-stack.webp';
import globe from './art/atlas-globe.webp';
import './CloudHero.css';

const motionQuery = '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';

export function CloudHero({ children }: { children: ReactNode }) {
  const hero = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const surface = hero.current;
    const illustration = art.current;
    if (!surface || !illustration || !window.matchMedia) return;
    const preference = window.matchMedia(motionQuery);
    let frame = 0;
    let x = 0;
    let y = 0;

    function reset() {
      window.cancelAnimationFrame(frame);
      frame = 0;
      illustration?.style.removeProperty('--cloud-x');
      illustration?.style.removeProperty('--cloud-y');
    }

    const move = (event: PointerEvent) => {
      if (!preference.matches || event.pointerType !== 'mouse') {
        reset();
        return;
      }
      x = event.clientX;
      y = event.clientY;
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const bounds = surface.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        const offset = (value: number) => Math.max(-1, Math.min(1, value * 2 - 1));
        illustration.style.setProperty('--cloud-x', `${offset((x - bounds.left) / bounds.width) * 9}px`);
        illustration.style.setProperty('--cloud-y', `${offset((y - bounds.top) / bounds.height) * 6}px`);
      });
    };

    function sync() {
      reset();
      surface?.removeEventListener('pointermove', move);
      if (preference.matches) surface?.addEventListener('pointermove', move, { passive: true });
    }

    sync();
    preference.addEventListener('change', sync);
    surface.addEventListener('pointerleave', reset);
    surface.addEventListener('pointercancel', reset);
    window.addEventListener('blur', reset);
    return () => {
      preference.removeEventListener('change', sync);
      surface.removeEventListener('pointermove', move);
      surface.removeEventListener('pointerleave', reset);
      surface.removeEventListener('pointercancel', reset);
      window.removeEventListener('blur', reset);
      reset();
    };
  }, []);

  return <div className="cloud-hero" ref={hero}>
    <div className="cloud-hero__copy">{children}</div>
    <div ref={art} className="cloud-hero__art" aria-hidden="true">
      <div className="cloud-hero__far"><img src={globe} alt="" width="760" height="760"/></div>
      <div className="orbital orbital-back"/><div className="orbital orbital-front"/>
      <img className="cloud-hero__near" src={cloud} alt="" width="920" height="670" fetchPriority="high"/>
    </div>
  </div>;
}
