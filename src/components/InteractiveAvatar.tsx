import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "react-router-dom";
import { Volume2, VolumeX, X } from "lucide-react";
import avatarIdlePoster from "@/assets/avatar-idle.png";

interface AvatarConfig {
    videoSrc: string;
    audioSrc?: string;
    text: string;
}

// Waiting dwell time reduced to 60 milliseconds for instant responsiveness
const DWELL_TIME_MS = 60;

const isExcludedRoute = (pathname: string) => {
    return (
        pathname === "/enquiry" ||
        pathname.startsWith("/enquiry") ||
        pathname === "/admin" ||
        pathname.startsWith("/admin") ||
        pathname === "/qr-scan" ||
        pathname === "/qr" ||
        pathname === "/terms"
    );
};

// High-Quality Lip-Synced Assets with EXACT Synchronized Dialogue Syllables
const routeAvatarConfigs: Record<string, AvatarConfig> = {
    "/": { videoSrc: "/avatar-welcome.mp4", audioSrc: "/audio/home.mp3", text: "Welcome to A.R. Grand! Explore our luxury halls." },
    "/gallery": { videoSrc: "/avatar-gallery.mp4", audioSrc: "/audio/gallery.mp3", text: "Browse our grand stage settings, lighting, and decor." },
    "/facilities": { videoSrc: "/avatar-features.mp4", audioSrc: "/audio/facilities.mp3", text: "Air-conditioned halls, premium dining, and private bridal suites await you." },
    "/events": { videoSrc: "/avatar-events.mp4", audioSrc: "/audio/events.mp3", text: "Check available dates for weddings, receptions, and parties." },
    "/contact": { videoSrc: "/avatar-cta.mp4", audioSrc: "/audio/contact.mp3", text: "Ready to celebrate? Book your dream date today." },
    "/admin": { videoSrc: "/avatar-admin.mp4", audioSrc: "/audio/admin.mp3", text: "Welcome manager, please sign in to access bookings." },
    "/locations/perambur": { videoSrc: "/avatar-location.mp4", audioSrc: "/audio/perambur.mp3", text: "Easily accessible venues across North Chennai with ample parking." },
    "/locations/vyasarpadi": { videoSrc: "/avatar-location.mp4", audioSrc: "/audio/vyasarpadi.mp3", text: "Easily accessible venues across North Chennai with ample parking." },
    "/locations/madhavaram": { videoSrc: "/avatar-location.mp4", audioSrc: "/audio/madhavaram.mp3", text: "Easily accessible venues across North Chennai with ample parking." }
};

// Tracks all sections & routes that have already played during this browser session.
// Cleared automatically on page reload so animations run strictly ONCE until the next reload.
const playedKeys = new Set<string>();

export default function InteractiveAvatar() {
    // Initial stage: hidden until mounted and route checked
    const [stage, setStage] = useState<"hidden" | "entering" | "waiting" | "speaking" | "idle" | "rejected">("hidden");
    const [tourPromptActive, setTourPromptActive] = useState(false);
    const [isMuted, setIsMuted] = useState(false);
    const [, setAudioBlocked] = useState(false);
    const [currentText, setCurrentText] = useState("Welcome to A.R. Grand! Explore our luxury halls.");
    const [isBubbleOpen, setIsBubbleOpen] = useState(false);
    const [isFormActive, setIsFormActive] = useState(false);
    const [hasTriggeredHomePoster, setHasTriggeredHomePoster] = useState(false);
    const hasTriggeredHomePosterRef = useRef(false);

    const location = useLocation();
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const isMutedRef = useRef(false);
    const activeConfigRef = useRef<AvatarConfig>(routeAvatarConfigs["/"]);

    // Concurrency Token: Ensures rapid switching NEVER triggers stale video/audio events
    const playRequestIdRef = useRef(0);

    // Audio & Scroll Queue Controls: Speech finishes before next clip; no rapid scroll conflicts
    const isSpeakingRef = useRef(false);
    const bubbleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Dwell condition controls
    const dwellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const dwellSatisfiedRef = useRef(false);
    const hasUserInteractedRef = useRef(false);

    // Clear WebGL canvas to fully transparent pixels
    const clearCanvas = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        try {
            const gl = (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
            if (gl) {
                gl.viewport(0, 0, canvas.width, canvas.height);
                gl.clearColor(0, 0, 0, 0);
                gl.clear(gl.COLOR_BUFFER_BIT);
            }
        } catch {
            /* ignore WebGL error */
        }
    }, []);

    const stopSpeech = useCallback(() => {
        playRequestIdRef.current += 1;
        isSpeakingRef.current = false;
        if (bubbleTimerRef.current) {
            clearTimeout(bubbleTimerRef.current);
            bubbleTimerRef.current = null;
        }
        if (audioRef.current) {
            try {
                audioRef.current.pause();
                audioRef.current.currentTime = 0;
            } catch {
                /* ignore audio pause error */
            }
        }
        if (typeof window !== "undefined" && window.speechSynthesis) {
            try {
                window.speechSynthesis.cancel();
            } catch {
                /* ignore speech cancel error */
            }
        }
    }, []);

    // Controlled video and calibrated voice playback with atomic synchronization
    const playConfig = useCallback((config: AvatarConfig) => {
        playRequestIdRef.current += 1;
        const currentReqId = playRequestIdRef.current;

        activeConfigRef.current = config;
        setCurrentText(config.text);
        isSpeakingRef.current = true;

        if (bubbleTimerRef.current) {
            clearTimeout(bubbleTimerRef.current);
            bubbleTimerRef.current = null;
        }
        setIsBubbleOpen(true);

        const video = videoRef.current;
        let audio = audioRef.current;
        if (!audio && config.audioSrc) {
            audio = new Audio(config.audioSrc);
            audio.preload = "auto";
            audioRef.current = audio;
        }

        // Configure audio element
        if (audio && config.audioSrc) {
            audio.loop = false;
            audio.muted = isMutedRef.current;
            if (!audio.src.endsWith(config.audioSrc)) {
                audio.src = config.audioSrc;
            }

            audio.onended = () => {
                if (playRequestIdRef.current !== currentReqId) return;
                isSpeakingRef.current = false;
                if (videoRef.current) {
                    videoRef.current.pause();
                }
                if (bubbleTimerRef.current) {
                    clearTimeout(bubbleTimerRef.current);
                }
                bubbleTimerRef.current = setTimeout(() => {
                    setIsBubbleOpen(false);
                    clearCanvas();
                    setStage("hidden");
                }, 800);
            };
        }

        // Atomic Synchronized Launch: Video and Audio start IMMEDIATELY and synchronously in the user callstack
        if (video) {
            video.loop = false;
            video.muted = true;
            video.defaultMuted = true;

            // AV Master Sync: Audio is the master clock. Gently nudge playbackRate to avoid hardware decoder seek freezes on old mobiles.
            video.playbackRate = 1;
            video.ontimeupdate = () => {
                const currentAudio = audioRef.current;
                if (currentAudio && !currentAudio.paused && !video.paused) {
                    const diff = video.currentTime - currentAudio.currentTime;
                    if (Math.abs(diff) > 1.2) {
                        try {
                            video.currentTime = currentAudio.currentTime;
                            video.playbackRate = 1;
                        } catch {
                            /* ignore sync seek error */
                        }
                    } else if (diff > 0.15) {
                        video.playbackRate = 0.94;
                    } else if (diff < -0.15) {
                        video.playbackRate = 1.06;
                    } else if (video.playbackRate !== 1) {
                        video.playbackRate = 1;
                    }
                }
            };

            video.onended = () => {
                if (playRequestIdRef.current !== currentReqId) return;
                video.pause();
                if (!isSpeakingRef.current) {
                    setIsBubbleOpen(false);
                    clearCanvas();
                    setStage("hidden");
                }
            };

            if (!video.src.endsWith(config.videoSrc)) {
                video.src = config.videoSrc;
            }

            try {
                video.currentTime = 0;
            } catch {
                /* ignore rewind error */
            }

            const vPromise = video.play();
            if (vPromise !== undefined) vPromise.catch(() => {});
        }

        if (!isMutedRef.current && audio && config.audioSrc) {
            audio.muted = false;
            const aPromise = audio.play();
            if (aPromise !== undefined) {
                aPromise.then(() => {
                    if (playRequestIdRef.current === currentReqId) setAudioBlocked(false);
                }).catch(() => {
                    if (playRequestIdRef.current === currentReqId) setAudioBlocked(true);
                });
            }
        } else {
            if (!config.audioSrc) {
                isSpeakingRef.current = false;
                if (bubbleTimerRef.current) clearTimeout(bubbleTimerRef.current);
                bubbleTimerRef.current = setTimeout(() => {
                    setIsBubbleOpen(false);
                    clearCanvas();
                    setStage("hidden");
                }, 2500);
            }
        }
    }, [clearCanvas]);

    // Form input avoidance: When an input, textarea, or form is active, fade out avatar to avoid blocking
    useEffect(() => {
        const onFocusIn = (e: FocusEvent) => {
            const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
            if (tag === "input" || tag === "textarea" || tag === "select") {
                setIsFormActive(true);
            }
        };
        const onFocusOut = () => {
            setIsFormActive(false);
        };
        window.addEventListener("focusin", onFocusIn);
        window.addEventListener("focusout", onFocusOut);
        return () => {
            window.removeEventListener("focusin", onFocusIn);
            window.removeEventListener("focusout", onFocusOut);
        };
    }, []);

    // HARDWARE ACCELERATED WEBGL CHROMA-KEY SHADER (Demand-driven frame loop + mobile tile-GPU optimized)
    useEffect(() => {
        const canvas = canvasRef.current;
        const video = videoRef.current;
        if (!canvas || !video) return;

        // Use compact backing resolution on mobile to cut fill-rate & texture upload bandwidth by ~4x
        const isCompact = typeof window !== "undefined" && window.innerWidth < 768;
        canvas.width = isCompact ? 240 : 360;
        canvas.height = isCompact ? 320 : 480;

        let gl: WebGLRenderingContext | null = null;
        let program: WebGLProgram | null = null;
        let quadBuffer: WebGLBuffer | null = null;
        let tex: WebGLTexture | null = null;
        let animationFrameId = 0;
        let videoFrameCallbackId = 0;
        let isLoopActive = false;
        let isCancelled = false;

        const vsSource = `
            attribute vec2 a_pos;
            attribute vec2 a_uv;
            varying vec2 v_uv;
            void main() {
                gl_Position = vec4(a_pos, 0.0, 1.0);
                v_uv = a_uv;
            }
        `;

        const fsSource = `
            precision mediump float;
            uniform sampler2D u_video;
            varying vec2 v_uv;

            void main() {
                vec4 col = texture2D(u_video, v_uv);

                // Pure green screen chroma keying & despill
                float maxRB = max(col.r, col.b);
                float greenExcess = col.g - maxRB;

                float isGreenMain = smoothstep(0.08, 0.18, greenExcess) * smoothstep(0.28, 0.44, col.g);
                float isGreenShadow = smoothstep(0.05, 0.14, greenExcess) * smoothstep(0.14, 0.30, col.g) * (1.0 - smoothstep(0.44, 0.58, col.g)) * 0.95;
                float isGreen = clamp(isGreenMain + isGreenShadow, 0.0, 1.0);

                // Corner watermark suppression
                if (v_uv.x > 0.84 && v_uv.y > 0.74) {
                    if (isGreen > 0.05 || greenExcess > 0.06) {
                        isGreen = 1.0;
                    }
                }

                // Preserve white shirt, collar and light clothes
                float alpha = clamp(1.0 - isGreen, 0.0, 1.0);

                vec3 finalRgb = col.rgb;
                if (greenExcess > 0.0) {
                    finalRgb.g = min(col.g, maxRB * 1.02);
                }

                gl_FragColor = vec4(finalRgb * alpha, alpha);
            }
        `;

        const initGL = () => {
            const ctxOpts: WebGLContextAttributes = {
                preserveDrawingBuffer: false,
                premultipliedAlpha: true,
                alpha: true,
                antialias: false,
                depth: false,
                stencil: false,
            };
            gl = (canvas.getContext("webgl", ctxOpts) ||
                  canvas.getContext("experimental-webgl", ctxOpts)) as WebGLRenderingContext | null;

            if (!gl) return false;

            const createShader = (type: number, src: string) => {
                if (!gl) return null;
                const s = gl.createShader(type);
                if (!s) return null;
                gl.shaderSource(s, src);
                gl.compileShader(s);
                return s;
            };

            const vs = createShader(gl.VERTEX_SHADER, vsSource);
            const fs = createShader(gl.FRAGMENT_SHADER, fsSource);
            if (!vs || !fs) return false;

            program = gl.createProgram();
            if (!program) return false;
            gl.attachShader(program, vs);
            gl.attachShader(program, fs);
            gl.linkProgram(program);
            gl.useProgram(program);

            quadBuffer = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
            // 3:4 portrait crop centered on character (u: 0.28 to 0.70)
            const uMin = 0.28;
            const uMax = 0.70;
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
                -1, -1, uMin, 1,
                 1, -1, uMax, 1,
                -1,  1, uMin, 0,
                -1,  1, uMin, 0,
                 1, -1, uMax, 1,
                 1,  1, uMax, 0
            ]), gl.STATIC_DRAW);

            const posLoc = gl.getAttribLocation(program, "a_pos");
            const uvLoc = gl.getAttribLocation(program, "a_uv");
            gl.enableVertexAttribArray(posLoc);
            gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
            gl.enableVertexAttribArray(uvLoc);
            gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 16, 8);

            tex = gl.createTexture();
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

            const uVideoLoc = gl.getUniformLocation(program, "u_video");
            gl.uniform1i(uVideoLoc, 0);
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clearColor(0, 0, 0, 0);

            return true;
        };

        initGL();

        const drawFrame = () => {
            if (!gl || !program || !tex || video.readyState < 2) return;
            try {
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
                gl.clear(gl.COLOR_BUFFER_BIT);
                gl.drawArrays(gl.TRIANGLES, 0, 6);
            } catch {
                /* ignore frame render error */
            }
        };

        const videoWithRVFC = video as HTMLVideoElement & {
            requestVideoFrameCallback?: (cb: () => void) => number;
            cancelVideoFrameCallback?: (id: number) => void;
        };

        const stopLoop = () => {
            isLoopActive = false;
            if (animationFrameId) {
                cancelAnimationFrame(animationFrameId);
                animationFrameId = 0;
            }
            if (videoFrameCallbackId && videoWithRVFC.cancelVideoFrameCallback) {
                videoWithRVFC.cancelVideoFrameCallback(videoFrameCallbackId);
                videoFrameCallbackId = 0;
            }
        };

        let lastFrameTime = -1;
        const scheduleNext = () => {
            if (isCancelled || !isLoopActive || video.paused || video.ended) {
                isLoopActive = false;
                return;
            }
            if (videoWithRVFC.requestVideoFrameCallback) {
                videoFrameCallbackId = videoWithRVFC.requestVideoFrameCallback(() => {
                    if (isCancelled || !isLoopActive) return;
                    drawFrame();
                    scheduleNext();
                });
            } else {
                animationFrameId = requestAnimationFrame(() => {
                    if (isCancelled || !isLoopActive) return;
                    const curTime = video.currentTime;
                    if (curTime !== lastFrameTime) {
                        lastFrameTime = curTime;
                        drawFrame();
                    }
                    scheduleNext();
                });
            }
        };

        const startLoop = () => {
            if (isCancelled || isLoopActive || video.paused || video.ended) return;
            isLoopActive = true;
            drawFrame();
            scheduleNext();
        };

        const handleContextLost = (e: Event) => {
            e.preventDefault();
            stopLoop();
        };

        const handleContextRestored = () => {
            initGL();
            if (!video.paused && !video.ended) {
                startLoop();
            }
        };

        video.addEventListener("play", startLoop);
        video.addEventListener("playing", startLoop);
        video.addEventListener("pause", stopLoop);
        video.addEventListener("ended", stopLoop);
        canvas.addEventListener("webglcontextlost", handleContextLost, false);
        canvas.addEventListener("webglcontextrestored", handleContextRestored, false);

        if (!video.paused && !video.ended) {
            startLoop();
        }

        return () => {
            isCancelled = true;
            stopLoop();
            video.removeEventListener("play", startLoop);
            video.removeEventListener("playing", startLoop);
            video.removeEventListener("pause", stopLoop);
            video.removeEventListener("ended", stopLoop);
            canvas.removeEventListener("webglcontextlost", handleContextLost);
            canvas.removeEventListener("webglcontextrestored", handleContextRestored);
            if (gl && program) gl.deleteProgram(program);
            if (gl && quadBuffer) gl.deleteBuffer(quadBuffer);
            if (gl && tex) gl.deleteTexture(tex);
        };
    }, []);

    // Tab Visibility Protection: Pauses on background tab and resumes cleanly without blank frames
    useEffect(() => {
        const handleVisibilityChange = () => {
            if (document.hidden) {
                if (audioRef.current && !audioRef.current.paused) {
                    audioRef.current.pause();
                }
                if (videoRef.current && !videoRef.current.paused) {
                    videoRef.current.pause();
                }
            } else {
                if (stage === "speaking") {
                    if (videoRef.current && videoRef.current.paused) {
                        videoRef.current.play().catch(() => {});
                    }
                    if (audioRef.current && audioRef.current.paused && !isMutedRef.current) {
                        audioRef.current.play().catch(() => {});
                    }
                }
            }
        };
        document.addEventListener("visibilitychange", handleVisibilityChange);
        return () => {
            document.removeEventListener("visibilitychange", handleVisibilityChange);
        };
    }, [stage]);

    // Handle user tour confirmation: Click "Yes"
    const handleStartTour = (e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        setTourPromptActive(false);
        hasUserInteractedRef.current = true;
        hasTriggeredHomePosterRef.current = true;
        setHasTriggeredHomePoster(true);
        const routeKey = "route:" + location.pathname;
        playedKeys.add(routeKey);

        const config = routeAvatarConfigs[location.pathname] || routeAvatarConfigs["/"];
        activeConfigRef.current = config;

        setStage("speaking");
        setIsBubbleOpen(true);
        playConfig(config);
    };

    // Handle user declining tour: Click "No"
    const handleDeclineTour = (e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        setTourPromptActive(false);
        hasTriggeredHomePosterRef.current = true;
        setHasTriggeredHomePoster(true);
        const routeKey = "route:" + location.pathname;
        playedKeys.add(routeKey);
        handleDismiss();
    };

    // Home screen touch trigger: Character poster appears ONLY when touch/interaction is triggered on the home screen
    useEffect(() => {
        if (location.pathname !== "/") return;
        if (playedKeys.has("route:/")) return;
        if (hasTriggeredHomePosterRef.current) return;

        let entranceTimer: ReturnType<typeof setTimeout> | null = null;

        const triggerHomePoster = () => {
            if (hasTriggeredHomePosterRef.current) return;
            if (playedKeys.has("route:/")) return;

            hasTriggeredHomePosterRef.current = true;
            setHasTriggeredHomePoster(true);

            // Smooth entrance: First slide the character poster up into idle view with smooth transition
            setStage("idle");
            setCurrentText("Want my help?");
            setTourPromptActive(true);
            setIsBubbleOpen(false);

            // Choreographed pop-in of speech bubble after the poster finishes sliding up smoothly
            entranceTimer = setTimeout(() => {
                setIsBubbleOpen(true);
            }, 320);

            cleanupListeners();
        };

        const onTouchOrInteract = (e: Event) => {
            // Avoid triggering while preloader is still actively displaying
            const isSiteReady = document.body.classList.contains("site-ready") || !!sessionStorage.getItem("ar_grand_site_loaded");
            if (!isSiteReady) return;

            // If user touched an input or form control, ignore
            const target = e.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
                return;
            }

            triggerHomePoster();
        };

        const cleanupListeners = () => {
            window.removeEventListener("touchstart", onTouchOrInteract);
            window.removeEventListener("pointerdown", onTouchOrInteract);
            window.removeEventListener("click", onTouchOrInteract);
            window.removeEventListener("scroll", onTouchOrInteract);
            window.removeEventListener("wheel", onTouchOrInteract);
        };

        const setupListeners = () => {
            window.addEventListener("touchstart", onTouchOrInteract, { passive: true });
            window.addEventListener("pointerdown", onTouchOrInteract, { passive: true });
            window.addEventListener("click", onTouchOrInteract, { passive: true });
            window.addEventListener("scroll", onTouchOrInteract, { passive: true });
            window.addEventListener("wheel", onTouchOrInteract, { passive: true });
        };

        const isSiteReady = document.body.classList.contains("site-ready") || !!sessionStorage.getItem("ar_grand_site_loaded");
        if (isSiteReady) {
            setupListeners();
        } else {
            const onPreloaderFinished = () => {
                setupListeners();
            };
            window.addEventListener("preloaderFinished", onPreloaderFinished, { once: true });
            return () => {
                window.removeEventListener("preloaderFinished", onPreloaderFinished);
                cleanupListeners();
                if (entranceTimer) clearTimeout(entranceTimer);
            };
        }

        return () => {
            cleanupListeners();
            if (entranceTimer) clearTimeout(entranceTimer);
        };
    }, [location.pathname]);

    // User touch interaction listener for subpages or general audio unlock
    useEffect(() => {
        const onFirstInteraction = () => {
            if (isExcludedRoute(location.pathname)) return;

            // If on home page, touch triggers the poster instead of direct speech
            if (location.pathname === "/") {
                return;
            }

            if (hasUserInteractedRef.current) return;
            hasUserInteractedRef.current = true;

            window.removeEventListener("pointerdown", onFirstInteraction, true);
            window.removeEventListener("touchstart", onFirstInteraction, true);
            window.removeEventListener("click", onFirstInteraction, true);
            window.removeEventListener("keydown", onFirstInteraction, true);

            const config = activeConfigRef.current;
            if (config?.audioSrc) {
                let audio = audioRef.current;
                if (!audio) {
                    audio = new Audio(config.audioSrc);
                    audio.preload = "auto";
                    audioRef.current = audio;
                }
                audio.muted = false;
                const playPromise = audio.play();
                if (playPromise !== undefined) {
                    playPromise.catch(() => {});
                }
            }

            if (videoRef.current) {
                videoRef.current.muted = true;
                videoRef.current.play().catch(() => {});
            }

            const routeKey = "route:" + location.pathname;
            if (!playedKeys.has(routeKey)) {
                playedKeys.add(routeKey);
                setStage("speaking");
                setIsBubbleOpen(true);
                playConfig(config);
            }
        };

        window.addEventListener("pointerdown", onFirstInteraction, true);
        window.addEventListener("touchstart", onFirstInteraction, true);
        window.addEventListener("click", onFirstInteraction, true);
        window.addEventListener("keydown", onFirstInteraction, true);

        return () => {
            window.removeEventListener("pointerdown", onFirstInteraction, true);
            window.removeEventListener("touchstart", onFirstInteraction, true);
            window.removeEventListener("click", onFirstInteraction, true);
            window.removeEventListener("keydown", onFirstInteraction, true);
        };
    }, [location.pathname, playConfig]);

    // Route Switching & Dwell Timing:
    useEffect(() => {
        if (dwellTimerRef.current) {
            clearTimeout(dwellTimerRef.current);
            dwellTimerRef.current = null;
        }

        dwellSatisfiedRef.current = false;
        stopSpeech();
        if (videoRef.current) {
            videoRef.current.pause();
        }

        if (isExcludedRoute(location.pathname)) {
            setStage("hidden");
            setIsBubbleOpen(false);
            setTourPromptActive(false);
            return;
        }

        const config = routeAvatarConfigs[location.pathname] || routeAvatarConfigs["/"];
        activeConfigRef.current = config;

        const routeKey = "route:" + location.pathname;
        const alreadyPlayed = playedKeys.has(routeKey);

        // Preload video source for this page so canvas is ready when needed
        const video = videoRef.current;
        if (video) {
            video.pause();
            if (!video.src.endsWith(config.videoSrc)) {
                video.src = config.videoSrc;
                video.load();
            }
        }

        dwellTimerRef.current = setTimeout(() => {
            dwellSatisfiedRef.current = true;

            if (location.pathname === "/") {
                // On Home screen: Do not show poster automatically on page load.
                // It remains hidden until user touch/interaction is triggered.
                setStage("hidden");
                setIsBubbleOpen(false);
                setTourPromptActive(false);
                return;
            }

            // On other pages:
            if (alreadyPlayed) {
                setStage("hidden");
                setIsBubbleOpen(false);
            } else if (hasUserInteractedRef.current) {
                playedKeys.add(routeKey);
                setStage("speaking");
                setIsBubbleOpen(true);
                playConfig(config);
            } else {
                setStage("idle");
                setIsBubbleOpen(false);
            }
        }, DWELL_TIME_MS);

        return () => {
            if (dwellTimerRef.current) {
                clearTimeout(dwellTimerRef.current);
                dwellTimerRef.current = null;
            }
        };
    }, [location.pathname, stopSpeech, playConfig]);

    const handleDismiss = () => {
        stopSpeech();
        if (videoRef.current) {
            videoRef.current.pause();
        }
        if (dwellTimerRef.current) {
            clearTimeout(dwellTimerRef.current);
            dwellTimerRef.current = null;
        }
        if (bubbleTimerRef.current) {
            clearTimeout(bubbleTimerRef.current);
            bubbleTimerRef.current = null;
        }
        dwellSatisfiedRef.current = false;
        setIsBubbleOpen(false);
        setTourPromptActive(false);
        clearCanvas();
        setStage("hidden");
    };

    const toggleMute = () => {
        if (!isMuted) {
            isMutedRef.current = true;
            stopSpeech();
            setIsMuted(true);
        } else {
            isMutedRef.current = false;
            setIsMuted(false);
            setStage("speaking");
            setIsBubbleOpen(true);
            playConfig(activeConfigRef.current);
        }
    };

    const handleAvatarClick = (e?: React.MouseEvent) => {
        if (e) {
            e.stopPropagation();
        }
        hasUserInteractedRef.current = true;
        hasTriggeredHomePosterRef.current = true;
        setHasTriggeredHomePoster(true);
        setTourPromptActive(false);
        if (audioRef.current) {
            audioRef.current.muted = false;
        }
        if (videoRef.current) {
            videoRef.current.muted = true;
            videoRef.current.defaultMuted = true;
        }
        if (bubbleTimerRef.current) {
            clearTimeout(bubbleTimerRef.current);
            bubbleTimerRef.current = null;
        }
        setIsBubbleOpen(true);
        setStage("speaking");
        playConfig(activeConfigRef.current);
    };

    const isExcluded = isExcludedRoute(location.pathname);
    const isVisible = (stage === "entering" || stage === "speaking" || stage === "idle") && !isFormActive;

    const isHome = location.pathname === "/";
    const isCenter = location.pathname === "/contact";
    const isEvents = location.pathname === "/events";

    // On Home page: avatar stays on the LEFT when idle/asking for help, and slides to the RIGHT when speaking.
    // On other pages: events is left, contact is center, and others are right.
    const isAvatarOnRight = (isHome && stage === "speaking") || (!isHome && !isEvents && !isCenter);

    // Notify WhatsApp floating button to coordinate position without overlapping
    useEffect(() => {
        if (!isExcluded) {
            const side = isAvatarOnRight ? "right" : "left";
            window.dispatchEvent(new CustomEvent("avatar-position", { detail: side }));
        }
    }, [isAvatarOnRight, isExcluded]);

    if (isExcluded) return null;

    // Hardware-accelerated 60fps GPU transforms for low-spec mobile smooth luxury sliding
    const translateY = isVisible ? "0px" : "calc(100% + 4rem)";
    const translateX = isCenter
        ? "-50%"
        : isAvatarOnRight
        ? "calc(100vw - 100% - var(--edge-offset, 1.5rem))"
        : "0px";

    return (
        <>
            {/* Quick Re-open Virtual Concierge Pill when dismissed or tour finished (only after initial touch trigger on home) */}
            {stage === "hidden" && !isFormActive && (hasTriggeredHomePoster || location.pathname !== "/") && (
                <button
                    onClick={handleAvatarClick}
                    className={`fixed bottom-3 z-30 flex items-center gap-2 px-3.5 py-2 rounded-full bg-card/95 md:backdrop-blur-md border border-[hsl(var(--gold)/0.5)] shadow-[var(--shadow-elegant)] text-foreground text-xs font-semibold hover:border-[hsl(var(--gold))] hover:scale-105 active:scale-95 transition-[transform,border-color] duration-200 cursor-pointer group ${
                        isAvatarOnRight ? "right-3 sm:right-6" : "left-3 sm:left-6"
                    }`}
                    title="Click to speak with Virtual Concierge"
                    aria-label="Open Virtual Concierge"
                >
                    <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[hsl(var(--gold))] opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[hsl(var(--gold))]"></span>
                    </span>
                    <span className="gold-text tracking-wider uppercase text-[10px]">Virtual Concierge</span>
                </button>
            )}

            <aside
                aria-label="Interactive Concierge"
                className={`fixed bottom-2 sm:bottom-4 z-30 flex flex-col items-center select-none [--edge-offset:1.5rem] sm:[--edge-offset:3rem] md:[--edge-offset:4rem] ${
                    isCenter ? "left-1/2" : "left-3 sm:left-6 md:left-8"
                } ${
                    isVisible ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
                }`}
                style={{
                    transform: `translate3d(${translateX}, ${translateY}, 0) scale(${isVisible ? 1 : 0.94})`,
                    transformOrigin: isAvatarOnRight ? "bottom right" : "bottom left",
                    transition: "transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease-out",
                    willChange: isVisible ? "transform, opacity" : "auto"
                }}
            >
                {/* Speech Bubble */}
                {isVisible && (
                    <div
                        className={`relative mb-2 pointer-events-auto ${
                            isBubbleOpen
                                ? "opacity-100 scale-100 translate-y-0"
                                : "opacity-0 scale-90 translate-y-3 pointer-events-none"
                        }`}
                        style={{
                            transformOrigin: "bottom center",
                            transition: "transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out"
                        }}
                    >
                        <div
                            onClick={tourPromptActive ? undefined : handleAvatarClick}
                            title={tourPromptActive ? undefined : "Click to interact"}
                            className="relative max-w-[170px] sm:max-w-[210px] bg-card md:bg-card/95 md:backdrop-blur-md px-3 py-2 rounded-xl border border-[hsl(var(--gold)/0.45)] shadow-[var(--shadow-elegant)] flex flex-col gap-2 cursor-default"
                        >
                            <div className="flex items-center justify-between gap-1.5">
                                <p className="text-[11px] sm:text-xs text-foreground font-semibold leading-snug flex-1 select-text">
                                    {tourPromptActive ? "Want my help?" : currentText}
                                </p>
                                <div className="flex items-center gap-0.5 shrink-0 pt-0.5 border-l border-border/40 pl-1">
                                    {!tourPromptActive && (
                                        <button
                                            onClick={(e) => { e.stopPropagation(); toggleMute(); }}
                                            className="text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-muted/60 transition-colors"
                                            title={isMuted ? "Unmute voice" : "Mute voice"}
                                            aria-label={isMuted ? "Unmute voice" : "Mute voice"}
                                        >
                                            {isMuted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                                        </button>
                                    )}
                                    <button
                                        onClick={(e) => { e.stopPropagation(); handleDismiss(); }}
                                        className="text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-muted/60 transition-colors"
                                        title="Dismiss"
                                        aria-label="Dismiss concierge"
                                    >
                                        <X size={11} />
                                    </button>
                                </div>
                            </div>

                            {/* Concierge Action Confirmation Buttons */}
                            {tourPromptActive && (
                                <div className="flex items-center gap-2 pt-1 border-t border-border/30">
                                    <button
                                        onClick={handleStartTour}
                                        className="flex-1 py-1.5 px-3 rounded-lg bg-[hsl(var(--gold))] text-black font-bold text-[11px] hover:brightness-110 active:scale-95 transition-[transform,filter] duration-150 text-center shadow-sm cursor-pointer"
                                    >
                                        Yes
                                    </button>
                                    <button
                                        onClick={handleDeclineTour}
                                        className="flex-1 py-1.5 px-3 rounded-lg bg-muted text-muted-foreground font-medium text-[11px] hover:text-foreground hover:bg-muted/80 active:scale-95 transition-[transform,background-color,color] duration-150 text-center cursor-pointer border border-border/40"
                                    >
                                        No
                                    </button>
                                </div>
                            )}

                            {/* Speech Bubble Tail pointing down towards the boy */}
                            <div
                                className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2.5 h-2.5 bg-card rotate-45 border-r border-b border-[hsl(var(--gold)/0.45)]"
                            />
                        </div>
                    </div>
                )}

                {/* Character Stage - Sleek 3:4 Vertical Profile Fully Visible Within Viewport */}
                <div
                    onClick={tourPromptActive ? handleStartTour : handleAvatarClick}
                    title={tourPromptActive ? "Click Yes to start tour" : "Click the boy to speak"}
                    className="relative w-28 sm:w-36 md:w-40 lg:w-44 aspect-[3/4] cursor-pointer pointer-events-auto overflow-visible select-none transition-transform duration-200 hover:scale-[1.02] active:scale-[0.98]"
                >
                    {/* Idle state static transparent visual for pristine instant appearance without video lag */}
                    <img
                        src={avatarIdlePoster}
                        alt="A.R. Grands Concierge"
                        decoding="async"
                        className={`absolute inset-0 w-full h-full object-contain pointer-events-none transition-opacity duration-200 md:drop-shadow-[0_10px_22px_rgba(0,0,0,0.35)] ${
                            stage === "speaking" ? "opacity-0" : "opacity-100"
                        }`}
                    />

                    {/* 100% Pure Transparent WebGL Canvas (Active during speaking video playback) */}
                    <canvas
                        ref={canvasRef}
                        width={360}
                        height={480}
                        className={`w-full h-full object-contain block bg-transparent border-0 outline-none shadow-none transition-opacity duration-200 ${
                            stage === "speaking" ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
                        }`}
                    />
                </div>
            </aside>

            {/* Dedicated Offscreen Media Decode Sandbox - Strictly 1x1 offscreen to feed WebGL texture */}
            <div
                aria-hidden="true"
                style={{
                    position: "fixed",
                    top: "-9999px",
                    left: "-9999px",
                    width: "1px",
                    height: "1px",
                    opacity: 0,
                    pointerEvents: "none",
                    overflow: "hidden",
                    zIndex: -9999
                }}
            >
                <video
                    ref={videoRef}
                    src="/avatar-welcome.mp4"
                    muted
                    playsInline
                    // @ts-expect-error Non-standard mobile attribute
                    webkit-playsinline="true"
                    x5-playsinline="true"
                    disablePictureInPicture
                    disableRemotePlayback
                    preload="auto"
                    crossOrigin="anonymous"
                    style={{ width: "1px", height: "1px", opacity: 0 }}
                />
                <audio
                    ref={audioRef}
                    src="/audio/home.mp3"
                    preload="auto"
                    playsInline
                    // @ts-expect-error Non-standard mobile attribute
                    webkit-playsinline="true"
                    style={{ width: "1px", height: "1px", opacity: 0 }}
                />
            </div>
        </>
    );
}
