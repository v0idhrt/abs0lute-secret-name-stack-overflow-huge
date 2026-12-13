// @role заказчик

import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { type ReactNode, useRef } from 'react';
import s from './review.module.css';

gsap.registerPlugin(useGSAP);

export function DocumentReveal({ children }: { children: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        const sections = root.current?.querySelectorAll('section');
        if (sections?.length) {
          gsap.timeline().from(sections, {
            y: 10,
            opacity: 0.4,
            duration: 0.35,
            stagger: { amount: 0.45 },
            ease: 'power2.out',
            clearProps: 'transform,opacity',
          });
        }
      });
      return () => media.revert();
    },
    { scope: root },
  );
  return (
    <article ref={root} className={s.panel}>
      {children}
    </article>
  );
}
