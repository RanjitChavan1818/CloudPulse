import { Braces, Globe2, Server, ShieldCheck } from 'lucide-react'

// Isometric network illustration. All modules are symbolic, with no sample measurements.
export function NetworkArt() {
  const diamond = 'M-150 -8 L-14 -79 Q0 -86 14 -79 L150 -8 Q166 0 150 8 L14 79 Q0 86 -14 79 L-150 8 Q-166 0 -150 -8Z'
  const nodes = [
    { x: 93, y: 210, Icon: Globe2, path: 'M93 210L93 254 236 326' },
    { x: 531, y: 153, Icon: Braces, path: 'M531 153L531 201 395 269' },
    { x: 566, y: 352, Icon: Server, path: 'M566 352L515 377 431 335' },
    { x: 145, y: 435, Icon: ShieldCheck, path: 'M145 435L204 405 204 379 277 342' },
  ]
  const cloud = 'M-86 26C-151 26 -154 -65 -99 -72C-99 -139 -18 -167 20 -116C51 -135 90 -108 91 -76C156 -71 154 26 93 26Z'
  return <svg className="network" viewBox="0 0 660 530" aria-hidden="true" fill="none">
    <defs>
      <linearGradient id="face" x2="0.85" y2="1">
        <stop stopColor="#fff"/><stop offset=".58" stopColor="#f5ffff"/><stop offset="1" stopColor="#b2e7e4"/>
      </linearGradient>
      <linearGradient id="rim"><stop stopColor="#91c9cf"/><stop offset=".48" stopColor="#e0fbfb"/><stop offset=".54" stopColor="#82c6c8"/><stop offset="1" stopColor="#418b99"/></linearGradient>
      <linearGradient id="rack"><stop stopColor="#135066"/><stop offset=".47" stopColor="#0c364d"/><stop offset=".54" stopColor="#052336"/><stop offset="1" stopColor="#15495a"/></linearGradient>
      <linearGradient id="cool"><stop stopColor="#10b9a6"/><stop offset=".45" stopColor="#5ffbe1"/><stop offset="1" stopColor="#018e91"/></linearGradient>
      <linearGradient id="pulse" x2="1" y2=".3"><stop stopColor="#03c8ac"/><stop offset="1" stopColor="#007878"/></linearGradient>
      <filter id="blur" x="-60%" y="-100%" width="220%" height="320%"><feGaussianBlur stdDeviation="13"/></filter>
      <filter id="bloom" x="-60%" y="-100%" width="220%" height="320%"><feGaussianBlur stdDeviation="4"/></filter>
      <pattern id="grid" width="76" height="38" patternUnits="userSpaceOnUse"><path d="M0 0L76 38M0 38L76 0" stroke="currentColor" opacity=".22"/><circle r="2" fill="currentColor"/></pattern>
      <radialGradient id="fade"><stop offset=".4" stopColor="white"/><stop offset="1"/></radialGradient>
      <mask id="edge"><ellipse cx="330" cy="310" rx="450" ry="280" fill="url(#fade)"/></mask>
      <g id="plate">
        <path d="M-158 0v18q0 5 8 9l136 71q14 7 28 0l136-71q8-4 8-9V0" fill="url(#rim)"/>
        <path d={diamond} fill="url(#face)" stroke="#fff" strokeWidth="2"/>
      </g>
    </defs>
    <path d="M-140 0H820V560H-140Z" fill="url(#grid)" mask="url(#edge)" color="var(--grid)"/>
    <g stroke="var(--wire)" strokeWidth="2" strokeLinejoin="round">
      {nodes.map(n => <g key={n.x}><path d={n.path} opacity=".35"/><path d={n.path} strokeDasharray="5 7"/></g>)}
      <path d="M325 415v26l72 36 52-26M210 269l-62-31M387 219l65-33V96" opacity=".55"/>
      {[[397,477],[449,451],[148,238],[452,96],[93,254],[531,201],[515,377],[204,405]].map(([x,y]) =>
        <circle key={x} cx={x} cy={y} r="4" fill="var(--surface)"/>)}
    </g>
    <g transform="translate(328 320)">
      <path d={diamond} transform="translate(4 55) scale(1.06)" filter="url(#blur)" fill="#015161" opacity=".28"/>
      <use href="#plate" y="22"/>
      {[12,-25,-62].map((y,i) => <g key={y} transform={'translate(0 ' + y + ')'}>
        <path d={diamond} transform="translate(0 17)" stroke="#1fffd7" filter="url(#bloom)" strokeWidth="9"/>
        <path d={diamond} transform="translate(0 16)" fill="#149698" stroke="url(#cool)" strokeWidth="5"/>
        <path d="M-153 -1v15q0 6 9 10l131 68q13 7 26 0l131-68q9-4 9-10V-1" fill="url(#rack)"/>
        <path d={diamond} transform="translate(0 -9) scale(.97)" fill="#214f62" stroke="#49778a"/>
        <path d="M-153 -10V4Q-153 9 -145 13L-14 81Q0 88 14 81L145 13Q153 9 153 4V-10" fill="url(#rack)"/>
        <g transform="matrix(1 .52 0 1 -130 5)">
          {[0,10,20].map(x => <circle key={x} cx={x} r="3" fill={i === 1 && x===20 ? '#fff' : '#49ffda'}/>)}
          <rect x="45" y="-3" width="51" height="5" rx="2.5" fill="#072738"/>
        </g>
        <g transform="matrix(1 -.52 0 1 37 54)">
          {Array.from({ length: 17 }, (_,x) => <path key={x} d={'M' + x*5 + ' -5v12'} stroke="#041a28" strokeWidth="2.5"/>)}
        </g>
      </g>)}
      <use href="#plate" y="-89"/>
      <path d={diamond} transform="translate(0 -89) scale(.86)" stroke="#84d8d2" strokeWidth="1.4"/>
      <ellipse cx="0" cy="-87" rx="97" ry="24" fill="#0a8086" filter="url(#blur)" opacity=".36"/>
      <g transform="translate(-8 -154) rotate(-6) scale(.95 1)">
        {Array.from({ length: 19 }, (_,i) => <path key={i} d={cloud} transform={'translate('+(19-i)+' '+(19-i)*.55+')'} fill="url(#rim)"/>)}
        <path d={cloud} stroke="white" strokeWidth="3" fill="url(#face)"/>
        <path d="M-86 -29H-53L-32 -67L-6 0L20 -94L42 -29H84" stroke="url(#pulse)" strokeWidth="12" strokeLinejoin="round" strokeLinecap="round"/>
      </g>
    </g>
    {nodes.map(({ x,y,Icon }) => <g key={x} transform={'translate('+x+' '+y+')'}>
      <path d={diamond} transform="translate(0 15) scale(.39)" fill="#034553" opacity=".26" filter="url(#blur)"/>
      <use href="#plate" transform="scale(.35)"/>
      <ellipse rx="26" ry="8" fill="#15817b" opacity=".29" filter="url(#bloom)"/>
      <g transform="translate(0 -52)">
        <rect x="-30" y="-29" width="70" height="70" rx="18" fill="url(#rim)"/>
        <rect x="-35" y="-35" width="70" height="70" rx="18" fill="url(#face)" stroke="white" strokeWidth="2"/>
        <Icon x="-19" y="-19" size={38} stroke="#087d78" strokeWidth={1.9}/>
      </g>
    </g>)}
  </svg>
}
