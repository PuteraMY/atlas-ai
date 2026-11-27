import { useEffect, useId, useRef, type ReactNode } from 'react';
import './CloudHero.css';

const motionQuery = '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';

export function CloudHero({ children }: { children: ReactNode }) {
  const hero = useRef<HTMLDivElement>(null);
  const art = useRef<SVGSVGElement>(null);
  const id = useId();
  const paint = (name: string) => `url(#${id}-${name})`;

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
    <svg ref={art} className="cloud-hero__art" viewBox="0 0 480 240" width="480" height="240" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${id}-halo`}>
          <stop stopColor="#366fec" stopOpacity=".32"/>
          <stop offset="1" stopColor="#366fec" stopOpacity="0"/>
        </radialGradient>
        <linearGradient id={`${id}-deck`} x2="0" y2="1">
          <stop stopColor="#2a4270"/>
          <stop offset="1" stopColor="#111b34"/>
        </linearGradient>
        <linearGradient id={`${id}-cloud`} x1="0" y1="1" x2="1" y2="0">
          <stop stopColor="#34759b" stopOpacity=".22"/>
          <stop offset="1" stopColor="#95eaff" stopOpacity=".38"/>
        </linearGradient>
        <linearGradient id={`${id}-rack`} x2="1" y2="1">
          <stop stopColor="#364965"/><stop offset="1" stopColor="#111928"/>
        </linearGradient>
        <g id={`${id}-cabinet`} strokeLinejoin="round">
          <path d="M0 0 37 16 62 5 25-11Z" fill="#344460" stroke="#7487a5"/>
          <path d="M37 16 62 5v73L37 90Z" fill="#101929" stroke="#485b7d"/>
          <path d="M0 0 37 16v74L0 74Z" fill={paint('rack')} stroke="#7188aa"/>
          <path d="M4 69V9l29 13v60Z" fill="#0a111e" stroke="#53647e"/>
          {Array.from({ length: 8 }, (_, i) => <g key={i} transform={`translate(0 ${i * 7})`}>
            <path d="m7 14 23 10v5L7 19Z" fill="#27344b"/>
            <path d="m10 17 11 5" stroke="#6a7a93" strokeWidth=".8"/>
            <circle cx="26" cy="24" r=".9" fill={i % 3 === 0 ? '#a5b4fc' : '#22d3ee'}/>
          </g>)}
          <path d="m43 24 13-6m-13 10 13-6m-13 10 13-6m-13 10 13-6m-13 10 13-6" stroke="#34435e"/>
        </g>
      </defs>
      <ellipse cx="252" cy="126" rx="221" ry="111" fill={paint('halo')}/>
      <g className="cloud-hero__far" fill="none" stroke="#728bc7">
        <path opacity=".22" d="M29 148 248 52 455 142 236 233ZM70 166 288 70M112 184 329 88M153 201 371 106M194 219 413 124M72 129 280 215M116 110 325 197M160 91 368 179M204 71 411 160"/>
        <path opacity=".55" strokeDasharray="2 5" d="M80 125V90h52m259 22V64h-50M165 61V40h44m132 150h64v-25"/>
        <path opacity=".55" d="M57 88h8m-4-4v8m358 2h8m-4-4v8M302 33h8m-4-4v8"/>
      </g>
      <g className="cloud-hero__mid" strokeLinejoin="round">
        <path d="m112 151 136-59 136 59v15l-136 60-136-60Z" fill="#10182e" stroke="#475e8e"/>
        <path d="m112 151 136-59 136 59-136 60Z" fill={paint('deck')} stroke="#6680b6"/>
        <path d="m129 151 119-51 118 51-118 52Z" fill="none" stroke="#405782"/>
        <path d="m147 181 28 12m144 2 27-12" stroke="#82e8ff" strokeOpacity=".65" strokeWidth="2" strokeLinecap="round"/>
        <path d="m157 152 22-10 23 10-23 10Zm137 1 22-10 23 10-23 10Zm-68 29 22-10 23 10-23 10Z" fill="#162841" stroke="#7293c4"/>
        <path d="m179 152 69-30 68 31m-68-31v60" fill="none" stroke="#83defa" strokeDasharray="3 4"/>
        <path d="M248 81v40" stroke="#a9ecff" strokeDasharray="3 4"/>
        <circle cx="248" cy="122" r="4" fill="#b3efff"/>
        <circle cx="179" cy="152" r="2.5" fill="#82e8ff"/>
        <circle cx="316" cy="153" r="2.5" fill="#b9a7ff"/>
        <circle cx="248" cy="182" r="2.5" fill="#82e8ff"/>
      </g>
      <g className="cloud-hero__globe" fill="none" stroke="#7a9edf" opacity=".26">
        <circle cx="272" cy="96" r="88"/><ellipse cx="272" cy="96" rx="42" ry="88"/>
        <ellipse cx="272" cy="96" rx="86" ry="31"/><path d="M184 96h176m-88-88v176"/>
      </g>
      <g className="cloud-hero__racks">
        <use href={`#${id}-cabinet`} x="283" y="85"/>
        <use href={`#${id}-cabinet`} x="250" y="100"/>
        <use href={`#${id}-cabinet`} x="146" y="104"/>
      </g>
      <g className="cloud-hero__near" strokeLinejoin="round">
        <path d="M205 92a16 16 0 0 1-1-32 25 25 0 0 1 48-14 19 19 0 0 1 28 15 16 16 0 0 1-1 31Z" fill="#101e39" stroke="#4d7aa3"/>
        <path d="M210 86a16 16 0 0 1-1-32 25 25 0 0 1 48-14 19 19 0 0 1 28 15 16 16 0 0 1-1 31Z" fill={paint('cloud')} stroke="#a0e6ff" strokeWidth="1.5"/>
        <path d="M221 69h13l6-9 8 15 7-11h18" fill="none" stroke="#b4eeff" strokeWidth="1.5" strokeLinecap="round"/>
      </g>
    </svg>
  </div>;
}
