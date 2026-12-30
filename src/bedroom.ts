import { face } from './faces';
import { BANDS } from './sim/loudness';

/** The room the bass ends up in. The class names carry all the movement. */
export const bedroom = () => `<svg class="room" viewBox="0 0 348 208" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
<rect class="wall" width="348" height="168"/><rect class="floor" y="164" width="348" height="44"/>
<g class="view"><rect x="26" y="26" width="104" height="104" fill="#120a30"/>
<circle cx="44" cy="42" r="1.500" fill="#fff"/><circle cx="96" cy="38" r="1.200" fill="#fff"/><circle cx="70" cy="50" r="1" fill="#fff"/><path d="M112 40a9 9 0 1 0 9 11 7 7 0 0 1-9-11Z" fill="#ffe7ad"/>
<path d="M26 130V92h20v-10h18v48zM96 130V86h34v44z" fill="#33276b"/><path d="M34 98h5v6h-5zm0 14h5v6h-5zM52 90h5v6h-5zM104 94h6v7h-6zm14 0h6v7h-6zm0 16h6v7h-6z" fill="#ffd36b"/>
<g class="arcs" fill="none" stroke="#fb2a7b" stroke-width="3" stroke-linecap="round"><path d="M66 104q-8 9 0 18"/><path d="M59 98q-13 15 0 30"/><path d="M94 104q8 9 0 18"/><path d="M101 98q13 15 0 30"/></g>
<g class="far many"><path d="M50 96h28v16H50zM82 96h28v16H82zM50 114h28v16H50zM82 114h28v16H82z" fill="#ffb31f"/>${[[64, 104], [96, 104], [64, 122], [96, 122]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6" fill="#1b1140"/><circle cx="${x}" cy="${y}" r="2.500" fill="#fb2a7b"/>`).join('')}</g>
<g class="far one"><rect x="71" y="98" width="18" height="30" rx="2" fill="#ffb31f"/><circle cx="80" cy="105" r="3" fill="#1b1140"/><circle cx="80" cy="118" r="6" fill="#1b1140"/><circle cx="80" cy="118" r="2.500" fill="#fb2a7b"/></g></g>
<g class="sash"><rect x="28" y="28" width="100" height="100" fill="#8fb4ff" opacity=".22"/><path d="M36 60 64 32M36 80 84 32M84 122l38-38" stroke="#fff" stroke-width="3" opacity=".35"/><path d="M28 78h100M78 28v100" stroke="#e9deff" stroke-width="5"/></g>
<rect x="24" y="24" width="108" height="108" fill="none" stroke="#e9deff" stroke-width="7"/><path d="M16 134h124" stroke="#e9deff" stroke-width="8" stroke-linecap="round"/>
<path class="curtain left" d="M14 18h26c2 40-4 76-16 114H14Z" fill="#fb2a7b"/><path class="curtain right" d="M142 18h-26c-2 40 4 76 16 114h10Z" fill="#fb2a7b"/><path d="M8 18h140" stroke="#ffb31f" stroke-width="5" stroke-linecap="round"/>
<g class="fan"><path d="M196 0v16" stroke="#e9deff" stroke-width="4"/><g class="blades"><ellipse cx="172" cy="19" rx="22" ry="4" fill="#e9deff"/><ellipse cx="220" cy="19" rx="22" ry="4" fill="#cdc1f5"/></g><circle cx="196" cy="19" r="7" fill="#ffb31f"/></g>
<g class="frame"><rect x="276" y="34" width="46" height="38" rx="2" fill="#ffb31f"/><rect x="281" y="39" width="36" height="28" fill="#17418a"/><path d="M281 67l12-15 8 9 6-6 10 12Z" fill="#9adfc4"/><circle cx="308" cy="47" r="4" fill="#ffe7ad"/></g>
<g class="table"><path d="M152 138h42v5h-42zM157 143h5v35h-5zM184 143h5v35h-5z" fill="#a3623a"/>
<g class="lamp"><path class="beam" d="M150 116 128 172h70l-20-56Z" fill="#ffd36b"/><path d="M154 116h18l-4-16h-10z" fill="#ffbe3d"/><path d="M162 116h3v22h-3z" fill="#e9deff"/></g>
<g class="glass"><path d="M178 120h13l-2 18h-9z" fill="#bcd6ff" opacity=".75"/><path class="ripple" d="M179 125q3-2.500 5.500 0t5.500 0" stroke="#fff" stroke-width="2" fill="none"/></g></g>
<g class="bed"><rect x="318" y="102" width="12" height="82" rx="3" fill="#a3623a"/><rect x="204" y="134" width="9" height="50" rx="3" fill="#a3623a"/><rect x="208" y="150" width="114" height="22" rx="4" fill="#f6f0ff"/><rect x="270" y="126" width="50" height="28" rx="10" fill="#fff"/>
<g class="sleeper"><g class="heads">${BANDS.map((b) => `<g class="head ${b.key}"><svg x="264" y="84" width="60" height="60" viewBox="0 0 64 64">${face(b.key).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</svg></g>`).join('')}</g>
<path class="quilt" d="M206 168c-2-22 8-34 28-34 14 0 20-4 34-2 12 2 12 14 11 36Z" fill="#ff7d33"/><path class="quilt" d="M216 148h60M210 160h68" stroke="#ffbe3d" stroke-width="4" stroke-dasharray="8 7"/></g></g>
<g class="snore" fill="none" stroke="#e9deff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M262 78h10l-10 11h10"/><path d="M246 58h13l-13 14h13"/><path d="M228 34h16l-16 17h16"/></g>
<g class="jolt" stroke="#ffe7ad" stroke-width="4" stroke-linecap="round"><path d="m262 90-10-7M268 78l-5-11M326 90l9-7"/></g></svg>`;
