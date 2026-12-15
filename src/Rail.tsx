import { memo, useId, useMemo } from 'react'

// A banked strip of brass. Both rails and the individual ties are projections
// of the same curve so highlights follow the surface when it turns.
function point(t: number, edge: number, depth = 0) {
  const angle = (t - 0.235) * Math.PI * 2.65
  const y = 131 - 43 * Math.cos(angle) - 34 * t ** 4
  const bank = Math.sin((t - .03) * Math.PI * 2)
  const width = 26 + 12 * Math.cos(angle + .4)
  const skew = 6 + 21 * bank
  const x = 960*t + skew * edge
  return `${x.toFixed(2)},${(y + width * edge + depth).toFixed(2)}`
}
const steps = Array.from({length: 161}, (_,i) => i/160)
function line(edge: number, depth = 0) {
  return 'M' + steps.map(t => point(t, edge, depth)).join('L')
}
const path = line(0)
const boundaries = [-1,1]
const makeFins = (id: string) => steps.map((t,i) => {
  const end = t + .0035
  const body = [point(t,-1),point(end,-1),point(end,1),point(t,1)]
  const face = [point(t,1),point(end,1),point(end,1,12),point(t,1,12)]
  return <g key={i}>
    <path d={'M' + body.join('L') + 'Z'} fill={`url(#${id}brass)`} opacity={.65+.3*Math.cos(t*17)}/>
    <path d={'M' + face.join('L') + 'Z'} fill={`url(#${id}rim)`} opacity=".64"/>
    <path d={`M${body[0]}L${body[3]}`} stroke={`url(#${id}rim)`} strokeWidth="1" opacity=".77"/>
  </g>
})

export const Rail = memo(function Rail({ pulseKey, label, contributing, stops }: {
  pulseKey: string; label: string; contributing: boolean
  stops?: { dates: string[]; finish: string }
}) {
  // The guide and the underlying plan have separate SVG paint servers.
  const id = useId()
  const fins = useMemo(() => makeFins(id), [id])
  const position = (index: number) => .08 + .84 * index / Math.max(1, (stops?.dates.length ?? 1) - 1)
  return <svg className="sr-rail-art" viewBox="0 0 960 244" role="img" aria-label={label} preserveAspectRatio="none">
    <defs>
      <linearGradient id={id+'brass'} gradientUnits="userSpaceOnUse" x1="0" x2="960">
        <stop stopColor="#6d350c"/><stop offset=".18" stopColor="#e69736"/><stop offset=".33" stopColor="#854211"/>
        <stop offset=".55" stopColor="#57230b"/><stop offset=".71" stopColor="#ff690d"/>
        <stop offset=".84" stopColor="#ffb335"/><stop offset="1" stopColor="#a4490d"/>
      </linearGradient>
      <linearGradient id={id+'rim'} gradientUnits="userSpaceOnUse" x1="0" x2="960">
        <stop stopColor="#e74b09"/><stop offset=".23" stopColor="#ffe1a9"/><stop offset=".41" stopColor="#e38d2e"/>
        <stop offset=".53" stopColor="#ac4010"/><stop offset=".71" stopColor="#ff9d2c"/>
        <stop offset=".79" stopColor="#ffefc4"/><stop offset="1" stopColor="#ff6a07"/>
      </linearGradient>
      <linearGradient id={id+'spectrum'} gradientUnits="userSpaceOnUse" x1="0" x2="960">
        <stop stopColor="#f67e16"/><stop offset=".3" stopColor="#c98738"/>
        <stop offset=".49" stopColor="#4279ff"/><stop offset=".59" stopColor="#ad1b4c"/>
        <stop offset=".76" stopColor="#ff6000"/><stop offset="1" stopColor="#ff9800"/>
      </linearGradient>
      <filter id={id+'haze'} x="-40%" width="180%" y="-180%" height="460%"><feGaussianBlur stdDeviation="23"/></filter>
      <filter id={id+'warm'} x="-50%" width="200%" y="-200%" height="500%"><feGaussianBlur stdDeviation="5"/></filter>
      <radialGradient id={id+'pin'}><stop stopColor="#fff"/><stop offset=".25" stopColor="#ffea9c"/><stop offset=".45" stopColor="#ff990e"/><stop offset="1" stopColor="#ff6100" stopOpacity="0"/></radialGradient>
    </defs>
    <g fill="none">
      <path d={path} stroke={`url(#${id}spectrum)`} strokeWidth="58" opacity=".45" filter={`url(#${id}haze)`}/>
      <path d={line(1,12)} stroke={`url(#${id}brass)`} strokeWidth="1.2"/>
      <path d={path} stroke="#180b04" strokeWidth="20"/>
      {fins}
      {boundaries.map(edge => <g key={edge}>
        <path d={line(edge)} stroke="#ff6600" strokeWidth="8" opacity=".55" filter={`url(#${id}warm)`}/>
        <path d={line(edge)} stroke={`url(#${id}rim)`} strokeWidth="2.6"/>
        <path d={line(edge*.87)} stroke="#3c1907" strokeWidth="2.4"/>
        <path d={line(edge*.77)} stroke={`url(#${id}rim)`} strokeWidth="1.3"/>
      </g>)}
      <path d={path} stroke="#351204" strokeWidth="10"/>
      <path d={path} stroke={`url(#${id}rim)`} strokeWidth="2"/>
      {stops && <>
        <rect className="guide-track-shade" width="960" height="244" fill="#000" opacity=".76"
          style={{ transform: `translateX(${position(stops.dates.indexOf(stops.finish)) * 100}%)` }}/>
        {stops.dates.map((date, index) => (
          <g key={date} transform={`translate(${point(position(index), 0)})`}>
            <circle r="12" fill={date <= stops.finish ? '#ffe7b1' : '#33271d'} stroke="#160e08" strokeWidth="5"/>
            {date === stops.finish && <>
              <circle r="45" fill={`url(#${id}pin)`}/>
              <circle r="17" stroke="#fff3ce" strokeWidth="5" fill="#ff851f"/>
            </>}
          </g>
        ))}
      </>}
      {contributing && <g key={pulseKey}>
        <path d={path} className="sr-rail-pulse" pathLength="100" stroke="#ff8100" strokeWidth="15" filter={`url(#${id}warm)`}/>
        <path d={path} className="sr-rail-pulse" pathLength="100" stroke="#fff9da" strokeWidth="4"/>
        <g transform={`translate(${point(.756,0)})`} className="sr-destination">
          <circle r="37" fill={`url(#${id}pin)`} opacity=".7"/>
          <circle r="11" fill="#fff8e5" stroke="#ffb126" strokeWidth="3"/>
        </g>
      </g>}
    </g>
  </svg>
})
