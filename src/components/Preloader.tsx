import { useState, useEffect, useRef } from "react";
import hero5 from "@/assets/hero-5.jpg";
import aboutExterior from "@/assets/about-exterior.jpg";
import logo from "@/assets/logo.png";

export default function Preloader() {
  const isQRRoute = typeof window !== "undefined" && window.location.pathname.startsWith("/qr");
  const [progress, setProgress] = useState(0);
  const [isHiding, setIsHiding] = useState(false);
  const [isHidden, setIsHidden] = useState(
    () => isQRRoute || (typeof window !== "undefined" && !!sessionStorage.getItem("ar_grand_site_loaded"))
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const targetProgressRef = useRef(0);
  const allReadyRef = useRef(false);
  const videoLoadedRef = useRef(false);

  useEffect(() => {
    // Bypass if not accessing root home '/' route (e.g. /events, /gallery, /qr)
    if (window.location.pathname !== "/" && window.location.pathname !== "") {
      setIsHidden(true);
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      document.body.classList.add("site-ready");
      window.dispatchEvent(new Event("preloaderFinished"));
      return;
    }

    // Prevent preloader from running repeatedly in the same session
    const alreadyLoaded = sessionStorage.getItem("ar_grand_site_loaded");
    if (alreadyLoaded) {
      setIsHidden(true);
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      document.body.classList.add("site-ready");
      window.dispatchEvent(new Event("preloaderFinished"));
      return;
    }

    sessionStorage.setItem("ar_grand_site_loaded", "true");

    // --- WebGL Real-time Transparency Renderer ---
    const canvas = canvasRef.current;
    const video = videoRef.current;
    let gl: WebGLRenderingContext | null = null;
    let glProgram: WebGLProgram | null = null;
    let glBuffer: WebGLBuffer | null = null;
    let glTexture: WebGLTexture | null = null;
    let useWebGL = false;

    if (canvas) {
      const isCompact = window.innerWidth < 768;
      canvas.width = isCompact ? 270 : 405;
      canvas.height = isCompact ? 480 : 720;

      try {
        gl = canvas.getContext("webgl", {
          premultipliedAlpha: true,
          alpha: true,
          antialias: false,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: false,
        });

        if (gl) {
          const vsSource = `
            attribute vec2 a_pos;
            varying vec2 v_uv;
            void main() {
              v_uv = a_pos * 0.5 + 0.5;
              v_uv.y = 1.0 - v_uv.y;
              gl_Position = vec4(a_pos, 0.0, 1.0);
            }
          `;

          const fsSource = `
            precision mediump float;
            uniform sampler2D u_tex;
            varying vec2 v_uv;
            void main() {
              vec4 col = texture2D(u_tex, v_uv);
              float lum = dot(col.rgb, vec3(0.299, 0.587, 0.114));
              float maxC = max(col.r, max(col.g, col.b));
              float minC = min(col.r, min(col.g, col.b));
              float sat = maxC - minC;
              
              // Smooth transparent key for white / studio light background
              float isWhite = smoothstep(0.86, 0.95, lum) * (1.0 - smoothstep(0.04, 0.10, sat));
              float alpha = clamp(1.0 - isWhite, 0.0, 1.0);
              
              // Premultiplied alpha output for clean transparent compositing
              gl_FragColor = vec4(col.rgb * alpha, alpha);
            }
          `;

          const compileShader = (type: number, src: string) => {
            if (!gl) return null;
            const s = gl.createShader(type);
            if (!s) return null;
            gl.shaderSource(s, src);
            gl.compileShader(s);
            return s;
          };

          const vs = compileShader(gl.VERTEX_SHADER, vsSource);
          const fs = compileShader(gl.FRAGMENT_SHADER, fsSource);

          if (vs && fs) {
            const prog = gl.createProgram();
            if (prog) {
              glProgram = prog;
              gl.attachShader(prog, vs);
              gl.attachShader(prog, fs);
              gl.linkProgram(prog);
              gl.useProgram(prog);

              const buf = gl.createBuffer();
              glBuffer = buf;
              gl.bindBuffer(gl.ARRAY_BUFFER, buf);
              gl.bufferData(
                gl.ARRAY_BUFFER,
                new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
                gl.STATIC_DRAW
              );

              const posLoc = gl.getAttribLocation(prog, "a_pos");
              gl.enableVertexAttribArray(posLoc);
              gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

              glTexture = gl.createTexture();
              gl.bindTexture(gl.TEXTURE_2D, glTexture);
              gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
              gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
              gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
              gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

              gl.viewport(0, 0, canvas.width, canvas.height);
              gl.clearColor(0, 0, 0, 0);
              useWebGL = true;
            }
          }
        }
      } catch {
        useWebGL = false;
      }
    }

    let lastVideoTime = -1;
    const renderTransparentFrame = () => {
      if (!video || video.readyState < 2) return;
      if (video.currentTime === lastVideoTime) return;
      lastVideoTime = video.currentTime;

      if (useWebGL && gl && glTexture) {
        gl.bindTexture(gl.TEXTURE_2D, glTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      } else if (canvas) {
        // Fallback 2D Canvas Luma-Key
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const l = frame.data.length;
          for (let i = 0; i < l; i += 4) {
            const r = frame.data[i];
            const g = frame.data[i + 1];
            const b = frame.data[i + 2];
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            if (r > 220 && g > 220 && b > 220 && maxC - minC < 25) {
              frame.data[i + 3] = 0;
            }
          }
          ctx.putImageData(frame, 0, 0);
        }
      }
    };

    // --- COMPREHENSIVE ASSET PRELOAD ENGINE ---
    // Preloads critical above-the-fold assets and primary welcome avatar into browser cache
    // without blocking on below-the-fold sections on slower mobile networks.
    const criticalSiteImages = [
      hero5,
      aboutExterior,
      logo,
    ];

    const priorityVideos = [
      "/avatar-welcome.mp4",
    ];

    const priorityAudios = [
      "/audio/home.mp3",
    ];

    let loadedCount = 0;
    // Total: fold images (3) + priority avatar videos (2) + priority avatar audios (2) + preloader video (1) + fonts + DOM = 10
    const totalItems = criticalSiteImages.length + priorityVideos.length + priorityAudios.length + 3;

    const checkItemLoaded = () => {
      loadedCount += 1;
      const calculatedPercent = Math.min(Math.round((loadedCount / totalItems) * 100), 100);
      targetProgressRef.current = Math.max(targetProgressRef.current, calculatedPercent);

      if (loadedCount >= totalItems) {
        allReadyRef.current = true;
        targetProgressRef.current = 100;
      }
    };

    // 1. Optimized Video Ready Handler (Preloader's own stream)
    if (video) {
      const handleVideoReady = () => {
        if (!videoLoadedRef.current) {
          videoLoadedRef.current = true;
          checkItemLoaded();
          video.play().catch(() => {});
        }
      };

      if (video.readyState >= 2) {
        handleVideoReady();
      } else {
        video.addEventListener("loadeddata", handleVideoReady, { once: true });
        video.addEventListener("canplay", handleVideoReady, { once: true });
        video.addEventListener("error", () => {
          videoLoadedRef.current = true;
          checkItemLoaded();
        }, { once: true });
      }
    } else {
      checkItemLoaded();
    }

    // 2. Preload and Decode Critical Fold Images
    criticalSiteImages.forEach((src) => {
      const img = new Image();
      img.src = src;
      const onDone = () => checkItemLoaded();

      if (img.complete) {
        onDone();
      } else {
        img.onload = () => {
          if ("decode" in img) {
            img.decode().then(onDone).catch(onDone);
          } else {
            onDone();
          }
        };
        img.onerror = onDone;
      }
    });

    // 3. Preload Priority Video Animations (welcome & about) into Browser HTTP / Blob Cache
    // The rest will stream asynchronously on demand so initial connection is instantaneous
    priorityVideos.forEach((src) => {
      fetch(src, { cache: "force-cache" })
        .then(() => checkItemLoaded())
        .catch(() => checkItemLoaded());
    });

    // 4. Preload Core Audio Speech Tracks into Browser Cache
    priorityAudios.forEach((src) => {
      fetch(src, { cache: "force-cache" })
        .then(() => checkItemLoaded())
        .catch(() => checkItemLoaded());
    });

    // 5. Web Fonts Readiness
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(checkItemLoaded).catch(checkItemLoaded);
    } else {
      setTimeout(checkItemLoaded, 150);
    }

    // 6. DOM / Document Readiness
    if (document.readyState === "complete") {
      checkItemLoaded();
    } else {
      window.addEventListener("load", checkItemLoaded, { once: true });
    }

    // Fast fallback safety timeout (prevents lock on slow 3G/4G mobile networks)
    const maxSafetyTimeout = setTimeout(() => {
      allReadyRef.current = true;
      targetProgressRef.current = 100;
    }, 2500);

    // --- PROGRESS INTERPOLATOR & VIDEO ANIMATION LOOP ---
    let currentDisplayProgress = 0;
    let lastReportedProgress = -1;
    let animFrameId: number;
    let videoVisibleStartTime: number | null = null;
    let hasRenderedFirstFrame = false;
    const minNaturalDuration = 1200; // Snappy luxury pacing (~1.2s)

    const renderLoop = (time: number) => {
      // Check if video is ready to render
      if (video && video.readyState >= 2) {
        renderTransparentFrame();
        if (!hasRenderedFirstFrame) {
          hasRenderedFirstFrame = true;
          videoVisibleStartTime = time;
        }
      }

      // If video has not appeared yet, keep progress strictly at 0%
      if (!hasRenderedFirstFrame || videoVisibleStartTime === null) {
        if (lastReportedProgress !== 0) {
          lastReportedProgress = 0;
          setProgress(0);
        }
        animFrameId = requestAnimationFrame(renderLoop);
        return;
      }

      // Elapsed time since first visible frame
      const elapsed = time - videoVisibleStartTime;
      const timePacing = Math.min((elapsed / minNaturalDuration) * 98, 98);

      // Progress is strictly capped below 100 until ALL assets are loaded into memory
      const target = allReadyRef.current && elapsed >= minNaturalDuration
        ? 100
        : Math.min(targetProgressRef.current, timePacing);

      if (currentDisplayProgress < target) {
        currentDisplayProgress += Math.max(0.6, (target - currentDisplayProgress) * 0.16);
        if (currentDisplayProgress > target) currentDisplayProgress = target;

        const displayPct = Math.min(100, Math.floor(currentDisplayProgress));
        if (displayPct !== lastReportedProgress) {
          lastReportedProgress = displayPct;
          setProgress(displayPct);
        }
      }

      // COMPLETION: All assets verified loaded AND progress at 100%
      if (allReadyRef.current && currentDisplayProgress >= 100) {
        if (lastReportedProgress !== 100) {
          lastReportedProgress = 100;
          setProgress(100);
        }

        if (videoRef.current && !videoRef.current.paused) {
          try {
            videoRef.current.pause();
          } catch {
            /* ignore pause error */
          }
        }

        setTimeout(() => {
          setIsHiding(true);
          window.scrollTo({ top: 0, left: 0, behavior: "instant" });
          document.body.classList.add("site-ready");
          setTimeout(() => {
            setIsHidden(true);
            window.scrollTo({ top: 0, left: 0, behavior: "instant" });
            window.dispatchEvent(new Event("preloaderFinished"));
          }, 500);
        }, 250);
      } else {
        animFrameId = requestAnimationFrame(renderLoop);
      }
    };

    animFrameId = requestAnimationFrame(renderLoop);

    return () => {
      clearTimeout(maxSafetyTimeout);
      if (animFrameId) cancelAnimationFrame(animFrameId);
      if (gl && glProgram) gl.deleteProgram(glProgram);
      if (gl && glBuffer) gl.deleteBuffer(glBuffer);
      if (gl && glTexture) gl.deleteTexture(glTexture);
    };
  }, []);

  if (isHidden) return null;

  return (
    <aside
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center overflow-hidden transition-all duration-[650ms] ease-out select-none ${
        isHiding ? "opacity-0 scale-[1.02] pointer-events-none" : "opacity-100 scale-100"
      }`}
      style={{
        background: "radial-gradient(circle at 50% 50%, rgba(255, 248, 235, 0.96) 0%, #ece4d4 70%, #f8f4ed 100%)",
      }}
      aria-label="Website Loading Screen"
    >
      {/* Hidden Source Video Stream */}
      <video
        ref={videoRef}
        src="/final.mp4"
        autoPlay
        muted
        playsInline
        // @ts-expect-error Non-standard mobile attribute
        webkit-playsinline="true"
        x5-playsinline="true"
        preload="auto"
        disablePictureInPicture
        disableRemotePlayback
        className="hidden"
        aria-hidden="true"
      />

      {/* Luxury Ambient Lighting Glow (Pure CSS radial gradient — zero blur filter GPU cost) */}
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[55vw] h-[55vw] max-w-[520px] max-h-[520px] rounded-full pointer-events-none"
        style={{
          background: "radial-gradient(circle, rgba(163, 124, 42, 0.24) 0%, rgba(163, 124, 42, 0.08) 45%, rgba(163, 124, 42, 0) 72%)",
        }}
        aria-hidden="true"
      />


      {/* Centered Transparent Character Stage */}
      <div className="relative z-10 flex items-center justify-center w-full h-full p-4 pointer-events-none">
        <section
          className="relative flex items-center justify-center w-[44vw] max-w-[280px] max-h-[50vh] md:w-[22vw] md:max-w-[320px] md:max-h-[52vh] aspect-[9/16]"
          aria-label="AR Grands Wedding Animation"
        >
          <canvas
            ref={canvasRef}
            width={405}
            height={720}
            className="w-full h-full object-contain block select-none md:drop-shadow-[0_8px_24px_rgba(163,124,42,0.14)]"
          >
            Your browser does not support HTML5 Canvas.
          </canvas>
        </section>
      </div>

      {/* Bold Corner Percentage (Right Bottom Corner, ~10% screen, Roboto Font) */}
      <div
        className="fixed right-[4vw] bottom-[3vh] z-[10000] font-black text-[#a37c2a] leading-none tracking-tight select-none pointer-events-none"
        style={{
          fontFamily: "'Roboto', sans-serif",
          fontSize: "clamp(3.5rem, 9.5vw, 11vh)",
          fontVariantNumeric: "tabular-nums",
          textShadow: "0 4px 18px rgba(163, 124, 42, 0.28)",
        }}
        aria-live="polite"
      >
        {progress}%
      </div>
    </aside>
  );
}
