import React, { useEffect, useRef } from 'react';
import { StudioTheme } from '../hooks/useTheme';

interface FlowDot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseRadius: number;
  phase: number;
  speed: number;
  hueVariant: 'primary' | 'accent' | 'muted';
  energy: number;
}

interface TrailNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

interface LoginFlowBackdropProps {
  theme: StudioTheme;
  /** Optional container element whose `--flow-px` / `--flow-py` CSS vars receive normalized parallax offsets. */
  parallaxTargetRef?: React.RefObject<HTMLDivElement | null>;
}

const PALETTES = {
  light: {
    primary: '38, 59, 78',
    accent: '183, 121, 31',
    muted: '87, 95, 104',
    line: '38, 59, 78',
    aura: '43, 108, 176',
  },
  dark: {
    primary: '179, 201, 225',
    accent: '231, 191, 153',
    muted: '141, 145, 151',
    line: '179, 201, 225',
    aura: '179, 201, 225',
  },
} as const;

function createDots(width: number, height: number): FlowDot[] {
  const areaCount = Math.round((width * height) / 24000);
  const count = Math.max(32, Math.min(72, areaCount));
  const variants: FlowDot['hueVariant'][] = ['primary', 'primary', 'muted', 'accent'];

  return Array.from({ length: count }, (_, idx) => ({
    x: Math.random() * width,
    y: Math.random() * height,
    vx: (Math.random() - 0.5) * 0.35,
    vy: (Math.random() - 0.5) * 0.35,
    baseRadius: 1.6 + (idx % 4) * 0.75,
    phase: Math.random() * Math.PI * 2,
    speed: 0.35 + Math.random() * 0.45,
    hueVariant: variants[idx % variants.length],
    energy: 0,
  }));
}

/**
 * Interactive particle-flow canvas for the login screen.
 * Scattered dots drift continuously in an ambient flow field and sweep into
 * a responsive fluid wake when the cursor moves across the viewport.
 */
export const LoginFlowBackdrop: React.FC<LoginFlowBackdropProps> = ({
  theme,
  parallaxTargetRef,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const themeRef = useRef<StudioTheme>(theme);
  themeRef.current = theme;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let dots: FlowDot[] = createDots(width, height);
    const trail: TrailNode[] = [];

    const pointer = {
      active: false,
      x: width * 0.5,
      y: height * 0.5,
      smoothX: width * 0.5,
      smoothY: height * 0.5,
      vx: 0,
      vy: 0,
      lastX: width * 0.5,
      lastY: height * 0.5,
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dots = createDots(width, height);
    };

    resize();

    const handlePointerMove = (e: PointerEvent) => {
      const dx = e.clientX - pointer.lastX;
      const dy = e.clientY - pointer.lastY;
      pointer.lastX = e.clientX;
      pointer.lastY = e.clientY;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      if (!pointer.active) {
        pointer.smoothX = e.clientX;
        pointer.smoothY = e.clientY;
      }
      pointer.active = true;
      pointer.vx = pointer.vx * 0.55 + Math.max(-32, Math.min(32, dx)) * 0.45;
      pointer.vy = pointer.vy * 0.55 + Math.max(-32, Math.min(32, dy)) * 0.45;

      const speed = Math.hypot(dx, dy);
      if (speed > 2) {
        trail.push({
          x: e.clientX,
          y: e.clientY,
          vx: dx * 0.12,
          vy: dy * 0.12,
          life: 1,
        });
        if (trail.length > 26) {
          trail.shift();
        }
      }
    };

    const handlePointerLeave = () => {
      pointer.active = false;
    };

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave);

    let rafId = 0;
    let time = 0;

    const renderFrame = () => {
      time += 0.012;
      const palette = PALETTES[themeRef.current];

      ctx.clearRect(0, 0, width, height);

      // Smooth pointer coordinates and parallax CSS variables
      pointer.smoothX += (pointer.x - pointer.smoothX) * 0.16;
      pointer.smoothY += (pointer.y - pointer.smoothY) * 0.16;
      pointer.vx *= 0.91;
      pointer.vy *= 0.91;

      if (parallaxTargetRef?.current) {
        const nx = pointer.active ? (pointer.smoothX / Math.max(1, width) - 0.5) * 2 : Math.sin(time * 0.5) * 0.15;
        const ny = pointer.active ? (pointer.smoothY / Math.max(1, height) - 0.5) * 2 : Math.cos(time * 0.4) * 0.15;
        parallaxTargetRef.current.style.setProperty('--flow-px', `${(nx * 14).toFixed(2)}px`);
        parallaxTargetRef.current.style.setProperty('--flow-py', `${(ny * 10).toFixed(2)}px`);
      }

      const pointerSpeed = Math.hypot(pointer.vx, pointer.vy);
      const influenceRadius = 210 + Math.min(90, pointerSpeed * 2.5);

      // Draw soft flowing cursor wake ribbon
      if (!prefersReducedMotion && trail.length > 1) {
        for (let i = trail.length - 1; i >= 0; i--) {
          const node = trail[i];
          node.x += node.vx;
          node.y += node.vy;
          node.vx *= 0.92;
          node.vy *= 0.92;
          node.life -= 0.032;
          if (node.life <= 0) {
            trail.splice(i, 1);
          }
        }

        if (trail.length > 1) {
          for (let i = 1; i < trail.length; i++) {
            const prev = trail[i - 1];
            const curr = trail[i];
            const alpha = Math.max(0, curr.life * 0.22);
            ctx.beginPath();
            ctx.moveTo(prev.x, prev.y);
            ctx.lineTo(curr.x, curr.y);
            ctx.strokeStyle = `rgba(${palette.aura}, ${alpha})`;
            ctx.lineWidth = 1.5 + curr.life * 2.5;
            ctx.lineCap = 'round';
            ctx.stroke();
          }
        }
      }

      // Soft ambient aura around active cursor
      if (!prefersReducedMotion && pointer.active) {
        const auraRadius = 150 + Math.min(70, pointerSpeed * 2);
        const gradient = ctx.createRadialGradient(
          pointer.smoothX,
          pointer.smoothY,
          0,
          pointer.smoothX,
          pointer.smoothY,
          auraRadius
        );
        gradient.addColorStop(0, `rgba(${palette.aura}, ${themeRef.current === 'dark' ? 0.12 : 0.08})`);
        gradient.addColorStop(1, `rgba(${palette.aura}, 0)`);
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(pointer.smoothX, pointer.smoothY, auraRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Update dot positions inside ambient + pointer flow field
      for (let i = 0; i < dots.length; i++) {
        const dot = dots[i];
        if (!prefersReducedMotion) {
          const fieldAngle =
            Math.sin(dot.x * 0.0045 + time * 0.8 + dot.phase * 0.25) * Math.PI +
            Math.cos(dot.y * 0.0045 - time * 0.65) * 1.4;
          const flowVx = Math.cos(fieldAngle) * 0.42 * dot.speed;
          const flowVy = Math.sin(fieldAngle) * 0.42 * dot.speed;

          dot.vx += (flowVx - dot.vx) * 0.04;
          dot.vy += (flowVy - dot.vy) * 0.04;

          let targetEnergy = 0;
          if (pointer.active) {
            const dx = dot.x - pointer.smoothX;
            const dy = dot.y - pointer.smoothY;
            const dist = Math.hypot(dx, dy);
            if (dist < influenceRadius && dist > 0.001) {
              const falloff = Math.pow(1 - dist / influenceRadius, 1.4);
              targetEnergy = falloff;

              // Couple dot to cursor flow velocity + gentle tangential swirl + soft radial push
              const swirlX = -dy / dist;
              const swirlY = dx / dist;
              const radialPush = dist < 56 ? (1 - dist / 56) * 0.45 : 0;

              dot.vx +=
                pointer.vx * 0.095 * falloff +
                swirlX * (0.28 + pointerSpeed * 0.03) * falloff +
                (dx / dist) * radialPush;
              dot.vy +=
                pointer.vy * 0.095 * falloff +
                swirlY * (0.28 + pointerSpeed * 0.03) * falloff +
                (dy / dist) * radialPush;
            }
          }

          dot.energy += (targetEnergy - dot.energy) * 0.1;

          // Cap max speed and gently damp
          const speed = Math.hypot(dot.vx, dot.vy);
          if (speed > 4.5) {
            dot.vx = (dot.vx / speed) * 4.5;
            dot.vy = (dot.vy / speed) * 4.5;
          }

          dot.x += dot.vx;
          dot.y += dot.vy;

          // Seamless wrap-around at viewport edges
          const pad = 24;
          if (dot.x < -pad) dot.x = width + pad;
          else if (dot.x > width + pad) dot.x = -pad;
          if (dot.y < -pad) dot.y = height + pad;
          else if (dot.y > height + pad) dot.y = -pad;
        }
      }

      // Draw delicate flow filaments between nearby dots (brighter inside mouse flow)
      const linkDist = 145;
      for (let i = 0; i < dots.length; i++) {
        const a = dots[i];
        for (let j = i + 1; j < dots.length; j++) {
          const b = dots[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist < linkDist) {
            const proximity = 1 - dist / linkDist;
            const energyBoost = Math.max(a.energy, b.energy);
            const alpha = proximity * (0.07 + energyBoost * 0.28);
            if (alpha > 0.015) {
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.strokeStyle = `rgba(${palette.line}, ${alpha})`;
              ctx.lineWidth = 0.75 + energyBoost * 0.9;
              ctx.stroke();
            }
          }
        }
      }

      // Draw dots with subtle glow when energized by mouse flow
      for (let i = 0; i < dots.length; i++) {
        const dot = dots[i];
        const rgb = palette[dot.hueVariant];
        const pulse = prefersReducedMotion ? 0 : Math.sin(time * 1.6 + dot.phase) * 0.25;
        const radius = Math.max(1, dot.baseRadius + pulse + dot.energy * 2.1);
        const alpha = Math.min(0.88, 0.28 + dot.energy * 0.55);

        if (dot.energy > 0.15) {
          ctx.beginPath();
          ctx.arc(dot.x, dot.y, radius * 2.4, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${rgb}, ${dot.energy * 0.16})`;
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(dot.x, dot.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
        ctx.fill();
      }

      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, [parallaxTargetRef]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="login-flow-backdrop"
      aria-hidden="true"
      className="pointer-events-none select-none absolute inset-0 z-0"
    />
  );
};
