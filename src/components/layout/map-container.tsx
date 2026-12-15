import { useState } from 'react'
import {
  Layers2,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
} from 'lucide-react'
import { EmptyState } from '@/components/states/empty-state'

export function MapContainer() {
  const [notice, setNotice] = useState('')
  const [expanded, setExpanded] = useState(false)

  return (
    <section
      aria-label="Map preview placeholder"
      role="region"
      className={`${expanded ? 'absolute inset-0 z-30' : 'relative min-w-0 flex-1'} overflow-hidden bg-[#edf3f1]`}
    >
      <div className="absolute inset-0" aria-hidden="true">
        <svg
          className="size-full"
          viewBox="0 0 1200 800"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
        >
          <rect width="1200" height="800" fill="#edf3f1" />
          <path
            d="M780 -80C694 68 833 153 744 256c-69 81 57 159-22 251s-9 179-80 367h184c66-157 15-224 105-314s-13-183 49-267 31-212 120-296H780Z"
            fill="#dcefeb"
          />
          <g fill="#e5ede8">
            <path d="M74 88h126v76H74zM228 72h114v90H228zM378 50h104v113H378zM521 67h139v91H521zM56 205h174v78H56zM261 197h100v106H261zM391 190h171v99H391zM592 190h102v102H592zM-17 328h126v110H-17zM137 326h164v75H137zM328 324h133v110H328zM493 320h184v100H493zM36 477h142v93H36zM213 454h138v111H213zM386 465h109v132H386zM528 455h145v90H528zM58 615h129v103H58zM221 604h170v102H221zM417 625h119v118H417zM555 588h112v132H555z" />
          </g>
          <g stroke="#fff" strokeLinecap="round" strokeLinejoin="round">
            <path
              strokeWidth="13"
              d="M-70 379 127 343 289 367l183-73 185 29 193-74 173 16 226-76"
            />
            <path
              strokeWidth="10"
              d="m88 840 73-209-10-147 100-133-22-179M320 870l15-153 90-116-39-166 88-130-23-205M536 847l-44-145 44-143-8-145 99-115-8-160M729 853l-21-145 104-149-41-145 98-137-11-180M937 842l-49-149 66-151-22-142 95-152-25-136M1117 809l-22-144 64-153-51-144 62-157"
            />
            <path
              stroke="#d7e1dc"
              strokeWidth="2"
              d="M-70 379 127 343l162 24 183-73 185 29 193-74 173 16 226-76"
            />
          </g>
          <path
            d="M153 624c83-114 120-93 198-179 54-60 79-151 170-155 71-3 91 67 154 50 53-14 58-92 137-115 71-21 101 29 156 8 39-15 57-54 91-93"
            stroke="#008577"
            strokeWidth="6"
            strokeLinecap="round"
            opacity=".76"
          />
          <circle
            cx="153"
            cy="624"
            r="13"
            fill="#fff"
            stroke="#008577"
            strokeWidth="5"
          />
          <circle
            cx="1059"
            cy="140"
            r="13"
            fill="#008577"
            stroke="#fff"
            strokeWidth="5"
          />
        </svg>
      </div>

      <div className="text-foreground absolute top-4 left-4 flex items-center gap-2 rounded-full border border-white/80 bg-white/90 px-3 py-1.5 text-xs font-medium shadow-sm backdrop-blur sm:top-5 sm:left-6">
        <MapPin size={14} className="text-primary" aria-hidden="true" />
        Map preview
      </div>
      <div className="absolute top-4 right-4 flex flex-col gap-2 sm:top-5 sm:right-6">
        <button
          type="button"
          onClick={() =>
            setNotice(
              'Map layers will be available when the live map is connected.',
            )
          }
          aria-label="Map layers"
          className="text-foreground focus-visible:outline-primary flex size-10 items-center justify-center rounded-xl border border-white/80 bg-white/90 shadow-sm backdrop-blur transition hover:bg-white focus-visible:outline-2"
        >
          <Layers2 size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() =>
            setNotice('Location is unavailable in the map preview.')
          }
          aria-label="Locate me"
          className="text-foreground focus-visible:outline-primary flex size-10 items-center justify-center rounded-xl border border-white/80 bg-white/90 shadow-sm backdrop-blur transition hover:bg-white focus-visible:outline-2"
        >
          <LocateFixed size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-label={expanded ? 'Exit expanded map' : 'Expand map'}
          aria-pressed={expanded}
          title={expanded ? 'Exit expanded map' : 'Expand map'}
          className="text-foreground focus-visible:outline-primary hidden size-10 items-center justify-center rounded-xl border border-white/80 bg-white/90 shadow-sm backdrop-blur transition hover:bg-white focus-visible:outline-2 md:flex"
        >
          {expanded ? (
            <Minimize2 size={16} aria-hidden="true" />
          ) : (
            <Maximize2 size={16} aria-hidden="true" />
          )}
        </button>
      </div>

      <p
        role="status"
        aria-live="polite"
        className="text-foreground absolute top-[156px] right-4 max-w-64 rounded-lg border border-white/80 bg-white/95 px-3 py-2 text-xs shadow-sm backdrop-blur sm:top-[164px] sm:right-6"
      >
        {notice}
      </p>

      <div className="absolute top-[36%] left-1/2 w-[min(340px,calc(100%-40px))] -translate-x-1/2 -translate-y-1/2 sm:top-1/2">
        <EmptyState
          title="Your map is ready"
          description="Add a starting point and destination to preview a route here."
        />
      </div>
      <div className="text-muted-foreground absolute bottom-[104px] left-4 hidden items-center gap-2 rounded-lg border border-white/80 bg-white/90 px-3 py-2 text-[11px] shadow-sm backdrop-blur md:flex">
        <span
          className="bg-risk-unknown size-2 rounded-full"
          aria-hidden="true"
        />{' '}
        Preview only · no live map data
      </div>
    </section>
  )
}
