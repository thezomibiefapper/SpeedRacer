"use client";

import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import { motion, useScroll, useSpring } from "motion/react";

/**
 * Razor-thin spring-damped scroll progress bar pinned to the top viewport edge.
 */
export function ScrollProgressLine() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 180, damping: 28, restDelta: 0.001 });

  return (
    <motion.div
      aria-hidden="true"
      style={{ scaleX }}
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2px] origin-left bg-gradient-to-r from-[#ff2e5b] via-[#ff6b2b] to-[#22d3ee]"
    />
  );
}

/**
 * Interactive button with cursor-tracked radial specular sheen and subtle magnetic pull.
 */
export function SpotlightButton({
  children,
  className = "",
  magnetic = true,
  onMouseMove,
  onMouseLeave,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { magnetic?: boolean }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  const handleMove = (event: MouseEvent<HTMLButtonElement>) => {
    onMouseMove?.(event);
    const el = ref.current;
    if (!el || props.disabled) return;
    const rect = el.getBoundingClientRect();
    const rx = event.clientX - rect.left;
    const ry = event.clientY - rect.top;
    el.style.setProperty("--mx", `${rx}px`);
    el.style.setProperty("--my", `${ry}px`);
    if (magnetic) {
      const nx = (rx / Math.max(1, rect.width) - 0.5) * 6;
      const ny = (ry / Math.max(1, rect.height) - 0.5) * 4;
      setOffset({ x: nx, y: ny });
    }
  };

  const handleLeave = (event: MouseEvent<HTMLButtonElement>) => {
    onMouseLeave?.(event);
    if (magnetic && (offset.x !== 0 || offset.y !== 0)) {
      setOffset({ x: 0, y: 0 });
    }
  };

  return (
    <button
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={
        magnetic && (offset.x !== 0 || offset.y !== 0)
          ? { transform: `translate3d(${offset.x.toFixed(1)}px, ${(offset.y - 2).toFixed(1)}px, 0)` }
          : undefined
      }
      className={className}
      {...props}
    >
      {children}
    </button>
  );
}

/**
 * Tactile 3D tilt & pointer spotlight card wrapper for garage vehicles and mode cards.
 */
export function TiltSurface({
  children,
  className = "",
  maxTilt = 4,
}: {
  children: ReactNode;
  className?: string;
  maxTilt?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, active: false });

  const handleMove = (event: MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    el.style.setProperty("--mx", `${x}px`);
    el.style.setProperty("--my", `${y}px`);
    const px = x / Math.max(1, rect.width) - 0.5;
    const py = y / Math.max(1, rect.height) - 0.5;
    setTilt({
      rx: -py * maxTilt * 2,
      ry: px * maxTilt * 2,
      active: true,
    });
  };

  const handleLeave = () => {
    setTilt({ rx: 0, ry: 0, active: false });
  };

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={`spotlight-card h-full transition-transform duration-300 ease-out will-change-transform ${className}`}
      style={{
        transform: tilt.active
          ? `perspective(1000px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`
          : "perspective(1000px) rotateX(0deg) rotateY(0deg)",
      }}
    >
      {children}
    </div>
  );
}

/**
 * Smooth scroll-triggered reveal for below-the-fold sections.
 */
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.48, delay, ease: [0.16, 1, 0.3, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Smooth cubic ease-out number roll animation for numeric counters.
 */
export function AnimatedNumber({
  value,
  suffix = "",
  format = false,
}: {
  value: number;
  suffix?: string;
  format?: boolean;
}) {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(0);

  useEffect(() => {
    const start = prevRef.current;
    const end = value;
    if (start === end) {
      setDisplay(end);
      return;
    }
    const duration = 680;
    const startTime = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(start + (end - start) * eased));
      if (t < 1) {
        frame = window.requestAnimationFrame(tick);
      } else {
        prevRef.current = end;
      }
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [value]);

  const text = format ? display.toLocaleString("en-US") : String(display);
  return (
    <>
      {text}
      {suffix}
    </>
  );
}
