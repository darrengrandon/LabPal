'use client';
import { encodeQr, qrSvgPath } from '@/lib/qr';

type Props = {
  value: string;
  label: string;
  size?: number;
};

/** Zero-dependency inline SVG QR code rendered with theme tokens for high-contrast scanning. */
export function QrCode({ value, label, size = 132 }: Props) {
  const { viewBoxSize, path } = qrSvgPath(encodeQr(value), 4);
  return (
    <div className="qr-frame">
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
        width={size}
        height={size}
        shapeRendering="crispEdges"
      >
        <path d={path} fill="currentColor" />
      </svg>
    </div>
  );
}
