import { useLayoutEffect, useRef } from 'react';
import { clearSpot } from '@/features/clear-spot';
import MentorLauncher from './MentorLauncher';

/** The floating AI Mentor button. It moves aside for whatever is marked `data-keep-clear`, so that it never lies on its buttons. */
export default function LauncherSpot({ bottom }: { bottom: number }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let frame = 0;
    const place = () => {
      frame = 0;
      const el = box.current;
      if (!el) return;
      const taken = [...document.querySelectorAll('[data-keep-clear]')].map(x => x.getBoundingClientRect());
      const spot = clearSpot({ width: document.documentElement.clientWidth, height: window.innerHeight }, { width: el.offsetWidth, height: el.offsetHeight }, { right: 20, bottom }, taken);
      el.style.right = `${spot.right}px`;
      el.style.bottom = `${spot.bottom}px`;
    };
    const later = () => { frame ||= requestAnimationFrame(place); };
    place();
    // An attribute, not :has(): that made the browser restyle the page for each line of text a document adds.
    document.documentElement.dataset.mentorFloats = '';
    const changes = new MutationObserver(later);
    changes.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', later);
    document.addEventListener('scroll', later, true);
    document.addEventListener('transitionend', later, true);
    return () => {
      cancelAnimationFrame(frame);
      delete document.documentElement.dataset.mentorFloats;
      changes.disconnect();
      window.removeEventListener('resize', later);
      document.removeEventListener('scroll', later, true);
      document.removeEventListener('transitionend', later, true);
    };
  }, [bottom]);
  return <div ref={box} className="fixed z-[95]" style={{ right: 20, bottom }} data-mentor-spot><MentorLauncher /></div>;
}
