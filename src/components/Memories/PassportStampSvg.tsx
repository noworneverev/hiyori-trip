import React, { useId } from 'react';
import {
  formatStampDateEnglish,
  PASSPORT_INK_PALETTE,
  PassportStampInk,
  PassportStampShape,
} from '../../utils/travelPassport';

interface PassportStampSvgProps {
  regionCode: string;
  countryLabel: string;
  destination: string;
  date: string;
  days: number;
  shape: PassportStampShape;
  ink: PassportStampInk;
  ghost?: boolean;
  className?: string;
}

/**
 * Handcrafted customs / railway rubber-stamp SVG artwork.
 * Subtle micro-ink edge grain on cotton paper, authentic vintage ink tones, zero clip-art.
 */
export const PassportStampSvg: React.FC<PassportStampSvgProps> = ({
  regionCode,
  countryLabel,
  destination,
  date,
  days,
  shape,
  ink,
  ghost = false,
  className = 'w-full h-auto',
}) => {
  const uid = useId().replace(/:/g, '');
  const inkFilterId = `ink-${uid}`;
  const color = ghost ? '#8C8476' : PASSPORT_INK_PALETTE[ink]?.hex || '#1E3A5F';
  const formattedDate = formatStampDateEnglish(date);
  const code = (regionCode || 'HIY').toUpperCase().slice(0, 4);
  const country = (countryLabel || 'HIYORI').toUpperCase().slice(0, 16);
  const city = (destination || '').slice(0, 11);
  const daysTag = `${days}D`;
  const strokeOpacity = ghost ? 0.4 : 0.86;
  const dashAttr = ghost ? '4 3' : undefined;

  // Subtle organic rubber-stamp ink texture (keeps text razor-legible while removing sterile vector edge)
  const renderInkFilterDef = () =>
    ghost ? null : (
      <defs>
        <filter id={inkFilterId} x="-6%" y="-6%" width="112%" height="112%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.68"
            numOctaves="2"
            seed="7"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="0.85"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    );

  const inkGroupProps = ghost
    ? { style: { color, opacity: strokeOpacity } }
    : { style: { color, opacity: strokeOpacity }, filter: `url(#${inkFilterId})` };

  if (shape === 'circle') {
    return (
      <svg
        viewBox="0 0 180 180"
        className={className}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {renderInkFilterDef()}
        <g {...inkGroupProps}>
          {/* Outer double ring (clean vintage Japanese railway / eki-stamp framing) */}
          <circle cx="90" cy="90" r="82" stroke="currentColor" strokeWidth="2.8" strokeDasharray={dashAttr} />
          <circle cx="90" cy="90" r="74" stroke="currentColor" strokeWidth="1" strokeDasharray={ghost ? '3 3' : '2.5 2'} />
          <circle cx="90" cy="90" r="67" stroke="currentColor" strokeWidth="1.1" />

          {/* Top & Bottom subtle register dots */}
          <circle cx="90" cy="31" r="1.8" fill="currentColor" />
          <circle cx="90" cy="149" r="1.8" fill="currentColor" />

          {/* Top country micro-label */}
          <text
            x="90"
            y="49"
            textAnchor="middle"
            fill="currentColor"
            fontSize="8.5"
            fontWeight="700"
            letterSpacing="2"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {country}
          </text>

          {/* Center horizontal bands */}
          <line x1="29" y1="60" x2="151" y2="60" stroke="currentColor" strokeWidth="1.1" />
          <line x1="29" y1="112" x2="151" y2="112" stroke="currentColor" strokeWidth="1.1" />

          {/* Port Code */}
          <text
            x="90"
            y="91"
            textAnchor="middle"
            fill="currentColor"
            fontSize="27"
            fontWeight="800"
            letterSpacing="3.5"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {code}
          </text>

          {/* Date inside center band */}
          <text
            x="90"
            y="105"
            textAnchor="middle"
            fill="currentColor"
            fontSize="8.5"
            fontWeight="700"
            letterSpacing="1.2"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {formattedDate}
          </text>

          {/* City & days cleanly framed above bottom dot */}
          <text
            x="90"
            y="128"
            textAnchor="middle"
            fill="currentColor"
            fontSize="10.5"
            fontWeight="700"
            letterSpacing="0.8"
          >
            {city}
          </text>
          <text
            x="90"
            y="141"
            textAnchor="middle"
            fill="currentColor"
            fontSize="8"
            fontWeight="700"
            letterSpacing="1.4"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            STAY · {daysTag}
          </text>
        </g>
      </svg>
    );
  }

  if (shape === 'oval') {
    return (
      <svg
        viewBox="0 0 210 144"
        className={className}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {renderInkFilterDef()}
        <g {...inkGroupProps}>
          <ellipse cx="105" cy="72" rx="98" ry="64" stroke="currentColor" strokeWidth="2.8" strokeDasharray={dashAttr} />
          <ellipse cx="105" cy="72" rx="90" ry="56" stroke="currentColor" strokeWidth="1.1" />
          <ellipse cx="105" cy="72" rx="84" ry="50" stroke="currentColor" strokeWidth="0.9" strokeDasharray="2 3" />

          {/* Header */}
          <text
            x="105"
            y="42"
            textAnchor="middle"
            fill="currentColor"
            fontSize="8.5"
            fontWeight="700"
            letterSpacing="2.4"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {country}
          </text>

          {/* Center Date & Port Banner */}
          <line x1="28" y1="52" x2="182" y2="52" stroke="currentColor" strokeWidth="1.2" />
          <line x1="28" y1="92" x2="182" y2="92" stroke="currentColor" strokeWidth="1.2" />

          <text
            x="105"
            y="77"
            textAnchor="middle"
            fill="currentColor"
            fontSize="23"
            fontWeight="800"
            letterSpacing="3.5"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {code}
          </text>

          {/* Left/Right arrival chevrons */}
          <path d="M40 72L47 67M40 72L47 77" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M170 72L163 67M170 72L163 77" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />

          {/* Date + City */}
          <text
            x="105"
            y="106"
            textAnchor="middle"
            fill="currentColor"
            fontSize="9"
            fontWeight="700"
            letterSpacing="1.3"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {formattedDate} · {daysTag}
          </text>
          <text
            x="105"
            y="120"
            textAnchor="middle"
            fill="currentColor"
            fontSize="10"
            fontWeight="700"
            letterSpacing="0.8"
          >
            {city}
          </text>
        </g>
      </svg>
    );
  }

  if (shape === 'octagon') {
    return (
      <svg
        viewBox="0 0 190 150"
        className={className}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {renderInkFilterDef()}
        <g {...inkGroupProps}>
          {/* Chamfered octagonal customs border */}
          <polygon
            points="32,8 158,8 182,32 182,118 158,142 32,142 8,118 8,32"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinejoin="miter"
            strokeDasharray={dashAttr}
          />
          <polygon
            points="35,15 155,15 175,35 175,115 155,135 35,135 15,115 15,35"
            stroke="currentColor"
            strokeWidth="1"
          />

          <text
            x="95"
            y="36"
            textAnchor="middle"
            fill="currentColor"
            fontSize="8.5"
            fontWeight="700"
            letterSpacing="2.4"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            ARRIVAL · {country}
          </text>

          <line x1="24" y1="46" x2="166" y2="46" stroke="currentColor" strokeWidth="1.1" />
          <line x1="24" y1="100" x2="166" y2="100" stroke="currentColor" strokeWidth="1.1" />

          <text
            x="95"
            y="78"
            textAnchor="middle"
            fill="currentColor"
            fontSize="26"
            fontWeight="800"
            letterSpacing="4"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {code}
          </text>

          <text
            x="95"
            y="94"
            textAnchor="middle"
            fill="currentColor"
            fontSize="9"
            fontWeight="700"
            letterSpacing="1.4"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {formattedDate}
          </text>

          <text
            x="95"
            y="119"
            textAnchor="middle"
            fill="currentColor"
            fontSize="11"
            fontWeight="700"
            letterSpacing="1"
          >
            {city} · {daysTag}
          </text>
        </g>
      </svg>
    );
  }

  // Default: Classic Schengen/Japanese Notched Rectangle Immigration Stamp
  return (
    <svg
      viewBox="0 0 212 138"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {renderInkFilterDef()}
      <g {...inkGroupProps}>
        <rect
          x="7"
          y="7"
          width="198"
          height="124"
          rx="10"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeDasharray={dashAttr}
        />
        <rect
          x="13.5"
          y="13.5"
          width="185"
          height="111"
          rx="6"
          stroke="currentColor"
          strokeWidth="1.1"
        />

        {/* Top header band */}
        <text
          x="24"
          y="33"
          fill="currentColor"
          fontSize="8.5"
          fontWeight="700"
          letterSpacing="2"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {country}
        </text>
        <text
          x="188"
          y="33"
          textAnchor="end"
          fill="currentColor"
          fontSize="8.5"
          fontWeight="700"
          letterSpacing="1.2"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {daysTag}
        </text>

        <line x1="20" y1="41" x2="192" y2="41" stroke="currentColor" strokeWidth="1.1" />

        {/* Middle Left: Port Code + Minimal Plane/Compass Mark */}
        <text
          x="24"
          y="75"
          fill="currentColor"
          fontSize="27"
          fontWeight="800"
          letterSpacing="3"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {code}
        </text>

        {/* Minimalist entry arrow glyph on right */}
        <g transform="translate(154, 52)">
          <rect x="0" y="0" width="32" height="24" rx="4" stroke="currentColor" strokeWidth="1.2" />
          <path
            d="M7 12H23M18 7L23 12L18 17"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        <line x1="20" y1="88" x2="192" y2="88" stroke="currentColor" strokeWidth="1.1" />

        {/* Bottom Date & City */}
        <text
          x="24"
          y="108"
          fill="currentColor"
          fontSize="9.5"
          fontWeight="700"
          letterSpacing="1.3"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {formattedDate}
        </text>
        <text
          x="188"
          y="109"
          textAnchor="end"
          fill="currentColor"
          fontSize="10.5"
          fontWeight="700"
          letterSpacing="0.5"
        >
          {city}
        </text>
      </g>
    </svg>
  );
};
