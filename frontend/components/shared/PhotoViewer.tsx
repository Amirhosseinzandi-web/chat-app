"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Props = {
    src: string;
    alt?: string;
    onClose: () => void;
};

/**
 * Full-screen photo viewer (shared by profile pictures and message images).
 * Telegram-style touches: Esc/click-outside closes, double-click or the
 * + button toggles 1x <-> 2.5x, and while zoomed you can drag to pan.
 */
const PhotoViewer = ({ src, alt, onClose }: Props) => {
    const [zoomed, setZoomed] = useState(false);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const dragRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    const toggleZoom = () => {
        setZoomed((z) => !z);
        setOffset({ x: 0, y: 0 });
    };

    const onPointerDown = (e: React.PointerEvent) => {
        if (!zoomed) return;
        dragRef.current = { startX: e.clientX, startY: e.clientY, baseX: offset.x, baseY: offset.y };
    };
    const onPointerMove = (e: React.PointerEvent) => {
        const d = dragRef.current;
        if (!d) return;
        setOffset({ x: d.baseX + (e.clientX - d.startX), y: d.baseY + (e.clientY - d.startY) });
    };
    const onPointerUp = () => { dragRef.current = null; };

    const imgStyle = zoomed
        ? { transform: "translate(" + offset.x + "px, " + offset.y + "px) scale(2.5)", transition: dragRef.current ? "none" : "transform 0.2s ease-out" }
        : undefined;

    return (
        <div
            className="fixed inset-0 z-[60] bg-black/90 overlay-fade flex items-center justify-center p-4"
            onClick={onClose}
        >
            <button
                className="absolute top-3 right-3 btn btn-circle btn-ghost text-white z-10"
                onClick={onClose}
                aria-label="Close"
            >
                <X className="size-6" />
            </button>
            <button
                className="absolute bottom-4 right-4 btn btn-circle btn-ghost text-white z-10"
                onClick={(e) => { e.stopPropagation(); toggleZoom(); }}
                aria-label={zoomed ? "Zoom out" : "Zoom in"}
            >
                <span className="text-lg">{zoomed ? "−" : "+"}</span>
            </button>
            <img
                src={src}
                alt={alt || "photo"}
                className={
                    "max-h-full max-w-full object-contain modal-pop select-none " +
                    (zoomed ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in")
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