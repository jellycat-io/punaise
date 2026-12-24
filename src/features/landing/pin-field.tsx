// The hero's background: pin holes on a canvas, lit by a violet light that follows the mouse, or
// the scroll where there is no hover, and stands still under reduced motion. Decoration only.
import { useEffect, useRef, type RefObject } from 'react';
import {
  type Box,
  ease,
  GAP,
  GLOW_ALPHA,
  lift,
  type Motion,
  motionFor,
  park,
  PIN,
  type Point,
  RADIUS,
  scrollLight,
  underCopy,
} from '@/domain/pin-field.ts';

type Rgb = [number, number, number];
type Paint = { head: Rgb; hole: Rgb; dark: boolean };

/**
 * A hex or rgb() theme token as numbers: the canvas parses it and reads it back as `#rrggbb` or
 * `rgba(r, g, b, a)`. A token it cannot parse leaves black.
 */
function parse(ctx: CanvasRenderingContext2D, token: string): Rgb {
  ctx.fillStyle = '#000000';
  ctx.fillStyle = token;
  const value = String(ctx.fillStyle);
  if (value.startsWith('#')) return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb;
  const [r = 0, g = 0, b = 0] = value.match(/[\d.]+/g)?.map(Number) ?? [];
  return [r, g, b];
}

/** The theme's own colours: the brand violet for the light and the heads, the text colour for holes. */
function paint(ctx: CanvasRenderingContext2D): Paint {
  const style = getComputedStyle(document.documentElement);
  return {
    head: parse(ctx, style.getPropertyValue('--primary').trim()),
    hole: parse(ctx, style.getPropertyValue('--foreground').trim()),
    dark: document.documentElement.classList.contains('dark'),
  };
}

const rgba = ([r, g, b]: Rgb, a = 1) => `rgba(${r}, ${g}, ${b}, ${a})`;

export function PinField({ copy }: { copy: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
    // A mouse plugged into a tablet changes the mode; so does a 2-in-1 leaving tablet mode.
    const hoverQuery = matchMedia('(hover: hover) and (pointer: fine)');
    // A move to a screen of another density redraws at its resolution.
    let densityQuery = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    const onDensity = () => {
      densityQuery.removeEventListener('change', onDensity);
      densityQuery = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
      densityQuery.addEventListener('change', onDensity);
      measure();
    };
    let motion: Motion = 'still';
    let colors = paint(ctx);
    let width = 0;
    let height = 0;
    let box: Box | null = null;
    let light: Point = { x: 0, y: 0 };
    let target: Point = { x: 0, y: 0 };
    let frame = 0;
    let onScreen = true;

    function draw() {
      ctx!.clearRect(0, 0, width, height);
      const glow = ctx!.createRadialGradient(light.x, light.y, 0, light.x, light.y, RADIUS * 1.8);
      glow.addColorStop(0, rgba(colors.head));
      glow.addColorStop(1, rgba(colors.head, 0));
      ctx!.globalAlpha = colors.dark ? GLOW_ALPHA.dark : GLOW_ALPHA.light;
      ctx!.fillStyle = glow;
      ctx!.fillRect(0, 0, width, height);
      const ox = (width % GAP) / 2;
      const oy = (height % GAP) / 2;
      // The unlit holes go in one path, filled once; lifted pins are drawn one by one after.
      const holes: [number, number][] = [];
      const lifted: [number, number, number][] = [];
      for (let y = oy; y <= height; y += GAP) {
        for (let x = ox; x <= width; x += GAP) {
          if (underCopy({ x, y }, box)) continue;
          const e = lift(Math.hypot(x - light.x, y - light.y));
          if (e < 0.02) {
            holes.push([x, y]);
          } else lifted.push([x, y, e]);
        }
      }
      ctx!.globalAlpha = 0.18;
      ctx!.fillStyle = rgba(colors.hole);
      ctx!.beginPath();
      for (const [x, y] of holes) {
        ctx!.moveTo(x + PIN.hole, y);
        ctx!.arc(x, y, PIN.hole, 0, Math.PI * 2);
      }
      ctx!.fill();
      for (const [x, y, e] of lifted) {
        // A lifted pin: its shadow falls away from the light, its head grows toward it.
        const rise = e * PIN.rise;
        const angle = Math.atan2(y - light.y, x - light.x);
        ctx!.globalAlpha = e * (colors.dark ? 0.55 : 0.25);
        ctx!.fillStyle = '#000000';
        ctx!.beginPath();
        ctx!.arc(
          x + Math.cos(angle) * rise,
          y + Math.sin(angle) * rise + rise / 2,
          PIN.hole + e * PIN.shadow,
          0,
          Math.PI * 2,
        );
        ctx!.fill();
        ctx!.globalAlpha = 0.35 + e * 0.65;
        ctx!.fillStyle = rgba(colors.head);
        ctx!.beginPath();
        ctx!.arc(x, y - rise * 0.4, PIN.hole + e * PIN.head, 0, Math.PI * 2);
        ctx!.fill();
        if (e > 0.4) {
          ctx!.globalAlpha = 0.7;
          ctx!.fillStyle = '#ffffff';
          ctx!.beginPath();
          ctx!.arc(x - e * 0.9, y - rise * 0.4 - e * 0.9, e * 0.9, 0, Math.PI * 2);
          ctx!.fill();
        }
      }
      ctx!.globalAlpha = 1;
    }

    // The loop runs only while the light still moves toward its target and the hero is in view.
    function tick() {
      frame = 0;
      const next = ease(light, target);
      if (!next) return;
      light = next;
      draw();
      frame = requestAnimationFrame(tick);
    }
    function aim(point: Point) {
      target = point;
      if (motion !== 'still' && onScreen && !document.hidden && !frame) frame = requestAnimationFrame(tick);
    }

    function measure() {
      const rect = canvas!.getBoundingClientRect();
      const dpr = Math.min(devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const text = copy.current?.getBoundingClientRect();
      box = text
        ? {
            left: text.left - rect.left,
            top: text.top - rect.top,
            right: text.right - rect.left,
            bottom: text.bottom - rect.top,
          }
        : null;
      target = motion === 'scroll' ? scrollLight(width, height, -rect.top) : park(width, height);
      light = target;
      draw();
    }

    // The mouse's last place in the window, so a scroll under a still mouse re-aims from it.
    let mouse: { x: number; y: number } | null = null;
    function aimAtMouse() {
      const rect = canvas!.getBoundingClientRect();
      const inside = !!mouse && mouse.y >= rect.top && mouse.y <= rect.bottom;
      aim(inside && mouse ? { x: mouse.x - rect.left, y: mouse.y - rect.top } : park(width, height));
    }
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      mouse = { x: event.clientX, y: event.clientY };
      aimAtMouse();
    };
    const onLeave = () => {
      mouse = null;
      aim(park(width, height));
    };
    const onScroll = () =>
      motion === 'pointer' ? aimAtMouse() : aim(scrollLight(width, height, -canvas.getBoundingClientRect().top));

    function listen() {
      removeEventListener('pointermove', onPointer);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      removeEventListener('scroll', onScroll);
      motion = motionFor({ reduced: reducedQuery.matches, hover: hoverQuery.matches });
      if (motion === 'pointer') {
        addEventListener('pointermove', onPointer, { passive: true });
        document.documentElement.addEventListener('pointerleave', onLeave);
      }
      if (motion !== 'still') addEventListener('scroll', onScroll, { passive: true });
      cancelAnimationFrame(frame);
      frame = 0;
      measure();
    }

    const resize = new ResizeObserver(measure);
    resize.observe(canvas);
    if (copy.current) resize.observe(copy.current);
    const theme = new MutationObserver(() => {
      colors = paint(ctx!);
      draw();
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const view = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? true;
      if (onScreen) aim(target);
    });
    view.observe(canvas);
    reducedQuery.addEventListener('change', listen);
    hoverQuery.addEventListener('change', listen);
    densityQuery.addEventListener('change', onDensity);
    listen();

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      theme.disconnect();
      view.disconnect();
      reducedQuery.removeEventListener('change', listen);
      hoverQuery.removeEventListener('change', listen);
      densityQuery.removeEventListener('change', onDensity);
      removeEventListener('pointermove', onPointer);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      removeEventListener('scroll', onScroll);
    };
  }, [copy]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 size-full forced-colors:hidden"
    />
  );
}
