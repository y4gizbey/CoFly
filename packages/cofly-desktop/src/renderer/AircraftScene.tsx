import { memo } from 'react';

/** A320neo'nun önden görünüşü. Ölçüler gerçek uçaktan alınmıştır: 1 metre = 30 birim. */
const Half = (): JSX.Element => (
  <g>
    <path d="M40 176 L172 166 Q180 165.500 180 168 L180 170 L44 184 Z" fill="url(#tail)" />
    <path d="M48 236 C150 226 300 196 520 158 Q532 154 536 122 L539.500 122 Q539 160 524 164 C330 208 190 246 40 262 Z" fill="url(#wing)" />
    <path d="M48 236 C150 226 300 196 520 158 L521 160 C300 199 150 230 48 240 Z" fill="#eef3f6" opacity=".55" />
    <path d="M300 205 l5 12 l7 -1.500 l-3 -13 Z M392 187 l4 10 l6 -1.200 l-2.500 -11 Z" fill="#3c4b58" />
    <path d="M160 218 L186 214 L184 246 L164 248 Z" fill="#46545f" />
    <circle cx="173" cy="276" r="38" fill="url(#cowl)" />
    <circle cx="173" cy="276" r="37" fill="none" stroke="#f2f5f6" strokeWidth="2.600" opacity=".8" />
    <circle cx="173" cy="276" r="31.500" fill="#0a0f14" />
    <g stroke="#5b6874" strokeWidth="1.500">
      {Array.from({ length: 18 }, (_, i) => {
        const a = (i / 18) * Math.PI * 2;
        return <path key={i} fill="none" d={`M${173 + Math.cos(a) * 9} ${276 + Math.sin(a) * 9} Q${173 + Math.cos(a + 0.16) * 21} ${276 + Math.sin(a + 0.16) * 21} ${173 + Math.cos(a + 0.42) * 30.5} ${276 + Math.sin(a + 0.42) * 30.5}`} />;
      })}
    </g>
    <circle cx="173" cy="276" r="9" fill="#2b3640" />
    <path d="M173 270 q6 1 5 7" fill="none" stroke="#dfe6ea" strokeWidth="1.600" />
    <circle cx="70" cy="241" r="4.500" fill="#fff6df" />
    <circle cx="70" cy="241" r="26" fill="url(#lamp)" />
  </g>
);

export const AircraftScene = memo(function AircraftScene({ lit }: { lit: boolean }) {
  return (
    <div className="scene" aria-hidden="true" data-lit={lit}>
      <svg className="ridges" viewBox="0 0 1600 420" preserveAspectRatio="xMidYMax slice">
        <path fill="#2a3a49" d="M0 250 L90 214 L150 232 L262 158 L318 190 L392 128 L452 172 L520 150 L610 214 L700 188 L770 222 L880 160 L948 196 L1042 116 L1104 164 L1160 140 L1268 210 L1340 176 L1430 222 L1510 186 L1600 226 V420 H0 Z" />
        <path fill="#dfe7ec" opacity=".2" d="M262 158 L318 190 L290 186 L270 198 L246 180 Z M392 128 L452 172 L420 164 L398 180 L370 154 Z M1042 116 L1104 164 L1066 152 L1044 172 L1006 148 Z M880 160 L948 196 L904 188 L872 192 Z" />
        <path fill="#1b2833" d="M0 312 L120 270 L210 300 L340 236 L430 282 L560 250 L690 306 L830 262 L930 298 L1060 240 L1180 292 L1300 256 L1420 304 L1520 272 L1600 298 V420 H0 Z" />
        <path fill="#111b24" d="M0 372 L180 338 L330 364 L520 326 L720 368 L940 334 L1150 370 L1360 336 L1600 366 V420 H0 Z" />
      </svg>
      <svg className="aircraft" viewBox="-560 -10 1120 350">
        <defs>
          <linearGradient id="wing" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#b9c5ce" /><stop offset=".55" stopColor="#74828e" /><stop offset="1" stopColor="#38454f" /></linearGradient>
          <linearGradient id="tail" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#93a1ac" /><stop offset="1" stopColor="#4a5762" /></linearGradient>
          <linearGradient id="fin" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#5f6d78" /><stop offset=".5" stopColor="#c9d3da" /><stop offset="1" stopColor="#56636e" /></linearGradient>
          <radialGradient id="body" cx=".42" cy=".28" r=".8"><stop offset="0" stopColor="#f7f9fa" /><stop offset=".5" stopColor="#c3ccd3" /><stop offset=".82" stopColor="#77848f" /><stop offset="1" stopColor="#3b4751" /></radialGradient>
          <radialGradient id="nose" cx=".45" cy=".35" r=".7"><stop offset="0" stopColor="#ffffff" /><stop offset=".7" stopColor="#c8d0d6" stopOpacity=".7" /><stop offset="1" stopColor="#9aa6af" stopOpacity="0" /></radialGradient>
          <radialGradient id="cowl" cx=".4" cy=".2" r=".95"><stop offset="0" stopColor="#dbe2e7" /><stop offset=".6" stopColor="#7e8b96" /><stop offset="1" stopColor="#36424c" /></radialGradient>
          <radialGradient id="lamp"><stop offset="0" stopColor="#ffe3a8" stopOpacity=".9" /><stop offset=".35" stopColor="#f0b95a" stopOpacity=".28" /><stop offset="1" stopColor="#f0b95a" stopOpacity="0" /></radialGradient>
        </defs>
        <path d="M-6 150 L-3.500 6 Q0 0 3.500 6 L6 150 Z" fill="url(#fin)" />
        <Half />
        <g transform="scale(-1 1)"><Half /></g>
        <ellipse cx="0" cy="208" rx="59" ry="62" fill="url(#body)" />
        <path d="M-58 236 Q0 292 58 236 Q50 270 0 270.500 Q-50 270 -58 236 Z" fill="#2b3741" opacity=".5" />
        <g fill="#0d141b" stroke="#8b98a3" strokeWidth="1.200" strokeLinejoin="round">
          <path d="M-1.500 170 L-24 172 L-27 188 L-1.500 187 Z M1.500 170 L24 172 L27 188 L1.500 187 Z" />
          <path d="M-27 172.500 L-41 178 L-46 192 L-30 188.500 Z M27 172.500 L41 178 L46 192 L30 188.500 Z" />
          <path d="M-43.500 179.500 L-51 186 L-54.500 196 L-48.500 192.800 Z M43.500 179.500 L51 186 L54.500 196 L48.500 192.800 Z" />
        </g>
        <path d="M-22 174 L-10 173 L-20 186 L-25 186.500 Z M6 172 L14 172.600 L6 186 L3 186 Z" fill="#7f96a8" opacity=".35" />
        <ellipse cx="0" cy="224" rx="31" ry="29" fill="url(#nose)" />
        <path d="M-13 204 L-22 246 M0 200 V250 M13 204 L22 246" stroke="#8d99a3" strokeWidth=".9" opacity=".6" fill="none" />
      </svg>
    </div>
  );
});
