// The 404 illustration (pages/NotFound.tsx), drawn after the earlier picture: a clock dial, a time portal, a rock ledge
// with the 404 sign and a robot holding a lantern. The illustration keeps its own colours; --dial and --fog come from
// .at-404 in index.css, and the .tg-* classes there animate the dial, the vortex, the head, the arm and the lantern.
const hours = 'XII I II III IV V VI VII VIII IX X XI'.split(' ');
const angles = Array.from({length: 60}, (_, i) => i);
const paints = {
  rim: ['#415382','#ecf7ff','#829adc','#fcffff','#829fed'],
  side: ['#dbe8ff','#6779ad','#344778','#18223e'],
  shell: ['#faffff','#d5e2fc','#839ac5','#394a70'],
  seam: ['#0b172e','#455982','#0a142a'],
  glass: ['#14213f','#3d5596','#899dfb','#f9f5ff'],
  floor: ['#64769e','#dde6ff','#a7b8e7','#495c86'],
  rock: ['#586b96','#304162','#142039'],
  brass: ['#4c3640','#fcc680','#815034','#44313a'],
  fire: ['#f79939','#ffffea','#ffe0a0','#ff9829']
};

function Materials() {
  return <defs>
    {Object.entries(paints).map(([name, stops]) =>
      <linearGradient key={name} id={'tg-'+name} x2={name==='glass' || name==='rock' ? '.15' : '1'} y2={name==='brass' ? '0' : '.8'}>
        {stops.map((s,i)=><stop key={s} offset={i/(stops.length-1)} stopColor={s}/>)}
      </linearGradient>)}
    {['#9abaff','#ffb337','#fffdec','var(--fog)'].map((c,i)=>
      <radialGradient key={c} id={'halo'+i}><stop stopColor={c}/><stop offset="1" stopColor={c} stopOpacity="0"/></radialGradient>)}
    <linearGradient id="tg-mist" x2="0" y2="1">
      <stop stopColor="var(--fog)" stopOpacity="0"/>
      <stop offset=".85" stopColor="var(--fog)"/>
    </linearGradient>
    <clipPath id="window404"><rect x="0" y="0" width="157" height="260" rx="33"/></clipPath>
    <path id="spark404" d="M0 -9 Q1 0 7 0 Q0 1 0 9 Q-1 0 -7 0 Q0 -1 0 -9" fill="white"/>
  </defs>;
}

function Dial() {
  return <g transform="translate(384 130) rotate(-16) scale(1 .52)" fill="var(--dial)">
    <g className="tg-clock">
      {[201,195,157,153].map(r=><circle key={r} r={r} stroke="currentColor" fill="none" strokeWidth={r===201?2:1}/>)}
      {angles.map(i=><path key={i} transform={`rotate(${i*6})`} stroke="currentColor" strokeWidth={i%5?1:3} d={i%5?'M0 -195v7':'M0 -195v13'}/>)}
      {hours.map((n,i)=><text key={n} textAnchor="middle" transform={`rotate(${30*i})`} y="-162" fontFamily="Georgia, serif" fontSize="23">{n}</text>)}
      <path d="M0 -148L5 0L-4 3Z M-112 64L2 -6L6 5Z"/>
    </g>
  </g>;
}

function Gate() {
  return <>
    <ellipse cx="399" cy="260" rx="256" ry="261" fill="url(#halo0)" opacity=".65"/>
    <g transform="matrix(1 -.28 -.085 1 344 143)">
      <rect x="7" y="-4" width="205" height="307" rx="51" fill="url(#tg-side)" stroke="#94abe4"/>
      <rect x="-18" y="-18" width="195" height="297" rx="47" fill="url(#tg-rim)" stroke="#e8f5ff" strokeWidth="2"/>
      <rect x="-11" y="-11" width="181" height="284" rx="41" fill="url(#tg-side)" stroke="#f4fbff"/>
      <g clipPath="url(#window404)">
        <rect width="157" height="260" fill="url(#tg-glass)"/>
        <g transform="translate(82 171) rotate(28) scale(.57 1)">
          <g className="tg-vortex">
            {angles.slice(0,18).map(i=><path key={i} transform={`rotate(${20*i}) scale(${.65+i%4*.13})`}
              d="M0 0 C-48 -25 0 -97 79 -54 S115 111 0 137" stroke={i%3?'#fff':'#c9c6ff'} strokeWidth={i%4+1} fill="none" opacity=".3"/>)}
            {angles.map(i=><circle key={i} transform={`rotate(${i*137})`} cy={i*2.5} r={i%3===0?1.9:.9} fill="white"/>)}
          </g>
          <circle r="83" fill="url(#halo2)"/><circle r="18" fill="white"/>
        </g>
      </g>
      <rect width="157" height="260" rx="33" fill="none" stroke="#f4ffff" strokeWidth="3"/>
      <use href="#spark404" x="6" y="11"/><use href="#spark404" x="152" y="14"/>
    </g>
  </>;
}

function Ledge() {
  return <>
    <path d="M42 395L93 382 140 385 166 370 160 350 304 345 441 333 490 310 573 337 549 389 614 407 557 487 444 466 364 508 224 480 154 501 78 459Z" fill="url(#tg-rock)"/>
    <path d="M42 395L108 411 143 491 80 460Z M160 350L241 373 219 454 167 391Z M333 387L422 372 385 500 328 506Z M450 399L614 407 552 486 473 467Z" fill="#101833" opacity=".53"/>
    <path d="M42 395L112 377 182 393 108 411Z M436 390L523 382 614 407 540 423Z M160 350L307 333 442 318 524 347 420 372 333 387 237 374Z" fill="url(#tg-floor)" stroke="#adc6ff"/>
    <path d="M310 334L347 350 313 358 329 386 M420 371L405 353 458 346 M165 355L229 363 239 374M109 411L118 387" fill="none" stroke="#445985" strokeWidth="2"/>
    <ellipse cx="385" cy="340" rx="131" ry="19" fill="url(#halo2)"/>
    {[0,1,2,3].map(i=><g key={i} transform={`translate(${421+23*i} ${331-13*i})`}>
      <path d="M0 0L74 -5 92 -1 88 9 3 14Z" fill="url(#tg-rock)"/><path d="M0 0L72 -9 92 -1 14 5Z" fill="url(#tg-floor)"/>
    </g>)}
    <g transform="translate(89 321) rotate(-14)">
      <path d="M-7 -10H7V76L-8 73Z" fill="url(#tg-side)"/>
      <path d="M-52 -1H37L54 20 36 43H-52Z" fill="url(#tg-seam)" stroke="url(#tg-rim)" strokeWidth="4" strokeLinejoin="round"/>
      <path d="M-33 7l-9 16h17m-5 -9v18 M13 7L4 23H21m-5 -9v18 M-13 8c-11 0 -11 23 0 23s11 -23 0 -23 M28 12l9 8 -9 8" fill="none" stroke="#e6eeff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"/>
    </g>
  </>;
}

function Lantern() {
  return <g className="tg-lamp">
    <circle className="tg-flame" cy="33" r="72" fill="url(#halo1)"/>
    <path d="M-8 17Q-10 -10 0 0Q10 -10 8 17" stroke="#644538" strokeWidth="3" fill="none"/>
    <path d="M-13 20H13L12 49H-12Z" fill="url(#tg-fire)" stroke="#624232" strokeWidth="3"/>
    <path d="M-16 21L-6 13V10H6V13L16 21V23H-16Z M-14 47H14L17 53H-17Z" fill="url(#tg-brass)" stroke="#543938"/>
    <path d="M-6 22V48M6 22V48" stroke="#93603b" strokeWidth="1.7"/>
    <ellipse cx="0" cy="36" rx="5" ry="10" fill="#fff"/>
    <circle className="tg-flame" cy="35" r="29" fill="url(#halo2)"/>
  </g>;
}

function Traveller() {
  return <g transform="translate(229 296)" strokeLinejoin="round">
    <ellipse cy="61" rx="79" ry="9" fill="#152139" opacity=".5"/>
    <ellipse cx="85" cy="67" rx="55" ry="10" fill="url(#halo1)"/>
    <path d="M-24 12Q-50 19 -44 45L-26 44" fill="url(#tg-side)" stroke="#273452"/>
    <rect x="-26" y="31" width="67" height="31" rx="15" fill="url(#tg-seam)"/>
    <rect x="25" y="29" width="30" height="32" rx="12" fill="url(#tg-shell)" stroke="#253757"/>
    <path d="M-29 42Q-42 -7 -15 -9H14Q33 -4 30 38Q26 56 1 54Q-25 55 -29 42Z" fill="url(#tg-shell)" stroke="#50668d"/>
    <path d="M-22 14L-13 -1L-3 15H-9L-13 8L-17 14Z" transform="translate(2 11)" fill="#28385a"/>
    <path d="M-29 39Q-17 45 14 42" fill="none" stroke="#34476a"/>
    <rect x="-19" y="-18" width="39" height="16" rx="8" fill="url(#tg-seam)"/>
    <g className="tg-head">
      <path d="M-15 -65Q-15 -89 3 -86" stroke="#536894" strokeWidth="3" fill="none"/>
      <circle cx="5" cy="-86" r="5" fill="#8bfaff" stroke="#436192" strokeWidth="2"/>
      <path d="M-44 -33Q-47 -78 -2 -79Q44 -82 49 -41Q54 -6 22 -6L-22 -8Q-44 -10 -44 -33Z" fill="url(#tg-shell)" stroke="#607699" strokeWidth="1.5"/>
      <path d="M-37 -58Q-16 -84 13 -73" fill="none" stroke="#fff" strokeWidth="3" opacity=".76"/>
      <path d="M15 -75Q28 -66 25 -42L16 -7" fill="none" stroke="#7185a7"/>
      <path d="M31 -62Q50 -60 50 -32Q48 -15 35 -17Q24 -21 24 -38Q24 -56 31 -62Z" fill="url(#tg-seam)" stroke="#ecf5ff" strokeWidth="2"/>
      <path d="M31 -51Q36 -56 43 -50" stroke="#87b3e7" strokeWidth="2" fill="none"/>
      <g className="tg-eyes" fill="#9fffff"><ellipse cx="35" cy="-37" rx="3" ry="7"/><ellipse cx="46" cy="-38" rx="2" ry="6"/></g>
      <ellipse cx="10" cy="-33" rx="13" ry="17" fill="url(#tg-side)" stroke="#506587"/>
      <ellipse cx="13" cy="-34" rx="10" ry="13" fill="url(#tg-shell)"/>
      <path d="M10 -34H16" stroke="#cbfaff" strokeWidth="3" strokeLinecap="round"/>
    </g>
    <g transform="translate(24 6)">
      <g className="tg-arm">
        <rect x="-10" y="-10" width="44" height="23" rx="11" transform="rotate(35)" fill="url(#tg-shell)" stroke="#4b5874"/>
        <g transform="translate(23 16)">
          <circle r="11" fill="url(#tg-seam)"/>
          <g className="tg-elbow">
            <rect x="-2" y="-8" width="35" height="17" rx="8" transform="rotate(-20)" fill="url(#tg-shell)" stroke="#586589"/>
            <g transform="translate(32 -11)">
              <Lantern/>
              <rect x="-8" y="-7" width="17" height="15" rx="6" fill="url(#tg-seam)"/>
              <path d="M-3 0v6M2 0v6" stroke="#a8b5ce" strokeWidth="2"/>
            </g>
          </g>
        </g>
      </g>
    </g>
  </g>;
}

export default function TimeGate() {
  return <svg className="tg" viewBox="0 0 650 530" aria-hidden="true" focusable="false">
    <Materials/>
    <ellipse cx="360" cy="305" rx="355" ry="242" fill="url(#halo0)" opacity=".31"/>
    <Dial/>
    <g stroke="currentColor" fill="none" opacity=".65">
      <ellipse cx="310" cy="231" rx="295" ry="48" transform="rotate(11 310 231)"/>
      <g transform="translate(79 134) skewY(18) rotate(9)">
        <rect width="89" height="58" rx="7" fill="var(--fog)" fillOpacity=".3"/>
        <path d="M11 13h65M11 24h29M11 31h43M11 38h21M54 46h23" strokeWidth="3"/>
      </g>
    </g>
    <Gate/>
    <Ledge/>
    <Traveller/>
    <path d="M0 412Q115 386 257 415T650 401V530H0Z" fill="url(#tg-mist)"/>
    {[0,1,2,3,4,5,6,7,8].map(i=><ellipse key={i} cx={i*85} cy={466+38*Math.sin(i*2)} rx="150" ry="88" opacity=".35" fill="url(#halo3)"/>)}
    <ellipse cx="414" cy="448" rx="278" ry="32" transform="rotate(-9 414 448)" fill="none" stroke="currentColor" opacity=".48"/>
    {angles.slice(0,32).map(i=><g key={i} transform={`translate(${40+i*173%545} ${84+i*73%346})`}>
      <g className="tg-dust" style={{animationDelay:`-${i*.63}s`}}>
        <circle r={i%4+1} fill="currentColor"/>{i%3===0 && <use href="#spark404"/>}
      </g>
    </g>)}
  </svg>;
}
