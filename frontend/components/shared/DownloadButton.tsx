"use client";

import { Download } from "lucide-react";
import toast from "react-hot-toast";

type Props = {
    /** the image source (data URL or http URL) */
    src: string
    /** file name for the download (without extension) */
    filename?: string
    /** extra classes for positioning (e.g. absolute -top-2 -right-2) */
    className?: string
    /** aria label */
    label?: string
};

/**
 * Small circular download button overlaid on any image. Works with data
 * URLs (chat images, avatars stored as data URLs) and http(s) URLs alike.
 * Uses an <a download> so the browser saves the file natively.
 */
const DownloadButton = ({ src, filename = "image", className = "", label = "Download image" }: Props) => {
    const handleDownload = (e: React.MouseEvent) => {
        e.stopPropagation(); // never trigger the underlying click (viewer, profile, etc.)
        try {
            const a = document.createElement("a");
            a.href = src;
            // data URLs: force a .jpg extension; http URLs keep their own name
            a.download = src.startsWith("data:") ? filename + ".jpg" : filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            toast.success("Image downloaded");
        } catch {
            toast.error("Could not download the image");
        }
    };

    return (
        <button
            type="button"
            onClick={handleDownload}
            aria-label={label}
            title={label}
            className={
                "btn btn-circle btn-xs bg-base-100/90 hover:bg-base-100 text-base-content shadow border border-base-300 " + className
            }
        >
            <Download className="size-3.5" />
        </button>
    );
};

export default DownloadButton;