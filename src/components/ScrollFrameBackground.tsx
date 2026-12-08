import { useEffect, useRef } from 'react';

const START_FRAME = 8;
const END_FRAME = 100;
const TOTAL_FRAMES = END_FRAME - START_FRAME + 1;

function getFramePath(index: number): string {
  const clamped = Math.min(Math.max(index, 0), TOTAL_FRAMES - 1);
  const frameNumber = String(START_FRAME + clamped).padStart(3, '0');
  return `/frames/${frameNumber}.png`;
}

/**
 * Full-viewport fixed canvas background that scrubs through frames 021–100
 * in sync with page scroll, using HiDPI scaling and lerp interpolation
 * for smooth 4K-clarity rendering.
 */
export function ScrollFrameBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const images: (HTMLImageElement | null)[] = new Array(TOTAL_FRAMES).fill(null);
    let currentFrameFloat = 0;
    let targetFrameFloat = 0;
    let lastDrawnIndex = -1;
    let rafId = 0;

    const resizeCanvas = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const width = window.innerWidth;
      const height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      lastDrawnIndex = -1;
    };

    const drawFrame = (index: number) => {
      const img = images[index];
      if (!img || !img.complete || img.naturalWidth === 0) return;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;

      // Cover fit math
      const scale = Math.max(vw / iw, vh / ih);
      const drawW = iw * scale;
      const drawH = ih * scale;
      const offsetX = (vw - drawW) / 2;
      const offsetY = (vh - drawH) / 2;

      ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
      lastDrawnIndex = index;
    };

    const updateTargetFromScroll = () => {
      const maxScroll = Math.max(
        document.documentElement.scrollHeight - window.innerHeight,
        1
      );
      const progress = Math.min(Math.max(window.scrollY / maxScroll, 0), 1);
      targetFrameFloat = progress * (TOTAL_FRAMES - 1);
    };

    // Load starting frame (021.png) immediately for instant first paint
    const firstImg = new Image();
    firstImg.decoding = 'async';
    firstImg.src = getFramePath(0);
    firstImg.onload = () => {
      images[0] = firstImg;
      if (lastDrawnIndex === -1) drawFrame(0);
    };

    // Preload remaining flying-book frames (022–100)
    for (let i = 1; i < TOTAL_FRAMES; i++) {
      const img = new Image();
      img.decoding = 'async';
      img.src = getFramePath(i);
      img.onload = () => {
        images[i] = img;
      };
    }

    resizeCanvas();
    updateTargetFromScroll();

    window.addEventListener('resize', resizeCanvas, { passive: true });
    window.addEventListener('scroll', updateTargetFromScroll, { passive: true });

    const tick = () => {
      updateTargetFromScroll();

      // Smooth lerp interpolation towards scroll target
      currentFrameFloat += (targetFrameFloat - currentFrameFloat) * 0.16;
      const frameIndex = Math.min(
        Math.max(Math.round(currentFrameFloat), 0),
        TOTAL_FRAMES - 1
      );

      if (frameIndex !== lastDrawnIndex) {
        if (images[frameIndex]) {
          drawFrame(frameIndex);
        } else {
          for (let offset = 1; offset < TOTAL_FRAMES; offset++) {
            const prev = frameIndex - offset;
            const next = frameIndex + offset;
            if (prev >= 0 && images[prev]) {
              drawFrame(prev);
              break;
            }
            if (next < TOTAL_FRAMES && images[next]) {
              drawFrame(next);
              break;
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('scroll', updateTargetFromScroll);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-0"
    />
  );
}
