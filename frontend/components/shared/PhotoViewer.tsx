"use client";

import { X } from "lucide-react";
import DownloadButton from "./DownloadButton";
import { useEffect, useRef, useState } from "react";

type Props = {
    src: string;
    alt?: string;
    onClose: () => void;
};

const MIN_SCALE = 1;
const MAX_SCALE = 5;

/**
 * Full-screen photo viewer with Telegram-style FREE zoom:
 * - mouse wheel zooms around the cursor
 * - two-finger pinch zooms around the pinch midpoint
 * - drag to pan while zoomed
 * - double-click / double-tap toggles 1x <-> 2.5x
 * - Esc / click-outside / X closes; the + button is a quick toggle
 */
const PhotoViewer = ({ src, alt, onClose }: Props) => {
    const [scale, setScale] = useState(1);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const containerRef = useRef<HTMLDivElement>(null);
    const imgRef = useRef<HTMLImageElement>(null);
    // active pointers for pinch detection
    const pointers = useRef<Map<number, { x: number; y: number }>>(new Map());
    const pinchStart = useRef<{ dist: number; scale: number } | null>(null);
    const dragRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    // clamp a scale into the allowed range
    const clamp = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

    // zoom around a screen point (cursor or pinch midpoint) so the point
    // under the finger/cursor stays put - the Telegram feel
    const zoomAt = (nextScale: number, cx: number, cy: number) => {
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) { setScale(clamp(nextScale)); return; }
        const clamped = clamp(nextScale);
        // point relative to the image center, in current screen px
        const px = cx - (rect.left + rect.width / 2);
        const py = cy - (rect.top + rect.height / 2);
        // keep that screen point fixed: offset scales with the ratio
        const ratio = clamped / scale;
        setOffset((o) => ({ x: (o.x - px) * ratio + px, y: (o.y - py) * ratio + py }));
        setScale(clamped);
    };

    const toggleZoom = () => {
        if (scale > 1) { setScale(1); setOffset({ x: 0, y: 0 }); }
        else setScale(2.5);
    };

    // ---- wheel zoom (desktop) ----
    const onWheel = (e: React.WheelEvent) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        zoomAt(scale * factor, e.clientX, e.clientY);
    };

    // ---- pinch zoom (touch) + drag pan ----
    const onPointerDown = (e: React.PointerEvent) => {
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            pinchStart.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale };
            dragRef.current = null;
        } else if (scale > 1) {
            dragRef.current = { startX: e.clientX, startY: e.clientY, baseX: offset.x, baseY: offset.y };
        }
    };
    const onPointerMove = (e: React.PointerEvent) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size === 2 && pinchStart.current) {
            const [a, b] = [...pointers.current.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            const midX = (a.x + b.x) / 2;
            const midY = (a.y + b.y) / 2;
            zoomAt(pinchStart.current.scale * (dist / pinchStart.current.dist), midX, midY);
        } else if (dragRef.current && scale > 1) {
            const d = dragRef.current;
            setOffset({ x: d.baseX + (e.clientX - d.startX), y: d.baseY + (e.clientY - d.startY) });
        }
    };
    const onPointerUp = (e: React.PointerEvent) => {
        pointers.current.delete(e.pointerId);
        if (pointers.current.size < 2) pinchStart.current = null;
        if (pointers.current.size === 0) dragRef.current = null;
    };

    const imgStyle = {
        transform: "translate(" + offset.x + "px, " + offset.y + "px) scale(" + scale + ")",
        transition: dragRef.current || pinchStart.current ? "none" : "transform 0.15s ease-out",
        transformOrigin: "center center",
    };

    return (
        <div
            ref={containerRef}
            className="fixed inset-0 z-[60] bg-black/90 overlay-fade flex items-center justify-center p-4 overflow-hidden touch-none"
            onClick={onClose}
            onWheel={onWheel}
        >
            <div className="absolute top-3 right-3 z-10 flex items-center gap-2">
                <DownloadButton
                    src={src}
                    filename="photo"
                    className="bg-white/10 hover:bg-white/20 text-white border-white/20"
                    label="Download photo"
                />
                <button
                    className="btn btn-circle btn-ghost text-white"
                    onClick={onClose}
                    aria-label="Close"
                >
                    <X className="size-6" />
                </button>
            </div>
            <button
                className="absolute bottom-4 right-4 btn btn-circle btn-ghost text-white z-10"
                onClick={(e) => { e.stopPropagation(); toggleZoom(); }}
                aria-label={scale > 1 ? "Zoom out" : "Zoom in"}
            >
                <span className="text-lg">{scale > 1 ? "−" : "+"}</span>
            </button>
            <img
                ref={imgRef}
                src={src}
                alt={alt || "photo"}
                className={
                    "max-h-full max-w-full object-contain select-none " +
                    (scale > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in")
                }
                style={imgStyle}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => { e.stopPropagation(); toggleZoom(); }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                draggable={false}
            />
        </div>
    );
};

export default PhotoViewer;