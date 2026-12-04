import React, { useEffect } from 'react';
import { Globe, Layers, Play, Users } from 'lucide-react';

interface TitleScreenProps {
  onStartQuickPlay: () => void;
  onOpenConverter: () => void;
  onOpenMultiplayer: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  onStartQuickPlay,
  onOpenConverter,
  onOpenMultiplayer,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onStartQuickPlay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStartQuickPlay]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#090F1B]">
      {/* Illustrated 16-bit HD-2D Village Square Backdrop */}
      <img
        src="/assets/aistudio/Gemini_Generated_Image_cdc1c3cdc1c3cdc1_c9f525dc.jpg"
        alt="TerraPixel 16-bit village square diorama"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover object-center"
      />

      {/* Measured contrast scrim preserving right-side world vista while ensuring 4.5:1+ contrast on left */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#090F1B]/95 via-[#090F1B]/70 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#090F1B]/90 via-transparent to-[#090F1B]/30" />

      {/* Calm Negative Space Left Lockup */}
      <div className="relative z-10 h-full max-w-2xl flex flex-col justify-between px-8 py-10 md:px-16 md:py-14">
        <div className="flex items-center gap-3 text-xs font-mono text-amber-400/90 tracking-wide">
          <span>16-BIT HD-2D CARTOGRAPHY ENGINE</span>
          <span aria-hidden="true">·</span>
          <span>1:2 TO 1:50 SCALE</span>
        </div>

        <div className="my-auto space-y-6">
          {/* Bespoke Inline SVG Title Lockup */}
          <div className="space-y-3">
            <svg
              viewBox="0 0 420 72"
              className="w-full max-w-[380px] h-auto"
              role="img"
              aria-label="TerraPixel"
            >
              <g transform="translate(2, 10)">
                <rect x="0" y="0" width="48" height="48" rx="6" fill="#1E293B" stroke="#F59E0B" strokeWidth="2.5" />
                <rect x="8" y="8" width="12" height="12" fill="#10B981" />
                <rect x="22" y="8" width="18" height="8" fill="#38BDF8" />
                <rect x="22" y="18" width="18" height="22" fill="#475569" />
                <rect x="8" y="22" width="12" height="18" fill="#F59E0B" />
                <rect x="12" y="26" width="4" height="4" fill="#FEF08A" />
                <rect x="28" y="24" width="6" height="6" fill="#FDE047" />
              </g>
              <text
                x="64"
                y="47"
                fill="#F8FAFC"
                fontFamily="Bricolage Grotesque, sans-serif"
                fontWeight="700"
                fontSize="40"
                letterSpacing="-0.5"
              >
                Terra<tspan fill="#F59E0B">Pixel</tspan>
              </text>
            </svg>

            <h1 className="text-xl md:text-2xl font-display font-semibold text-slate-100 leading-snug max-w-lg text-balance">
              Turn any real-world location into an explorable 16-bit open-world RPG, RTS, and crafting sandbox.
            </h1>
            <p className="text-sm md:text-base text-slate-300 leading-relaxed max-w-lg">
              Convert Google Maps screenshots, links, or live regions into pixel terrain, roads, buildings, and trees—then customize every tile up to 1:2 scale with dynamic weather and multiplayer rooms.
            </p>
          </div>

          {/* Primary & Secondary Game Shell Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onStartQuickPlay}
              className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current" />
              Start Game
            </button>

            <button
              type="button"
              onClick={onOpenConverter}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Globe className="w-4 h-4 text-amber-400" />
              Convert Real Map
            </button>

            <button
              type="button"
              onClick={onOpenMultiplayer}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 font-medium text-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Users className="w-4 h-4 text-sky-400" />
              Multiplayer &amp; Saves
            </button>
          </div>
        </div>

        {/* Single Flat Control Hint Line */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-amber-400" />
            WASD Move · Space Action · B Build · E Craft · Tab Sandbox Editor · Esc Pause
          </span>
        </div>
      </div>
    </div>
  );
};
