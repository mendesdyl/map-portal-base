# src/url: URL ⇄ state codec (pure)

Format (query string, built by hand so `:` `,` `=` stay readable):

```
?v=<lon>,<lat>,<zoom>        view (or bbox=w,s,e,n on input)
&d=<window>                  what time the map shows, see below
&bm=<basemap id>             only when not the default
&l=<layer id>[:<k>=<v>]...   one per active layer, bottom → top
```

A window (`when.ts`), for the portal and for a pinned layer:

```
2026-12-12                   one day
2026-12-12,7d                7 days, the last one is 12 December (1 to 31)
2026-12-12T18:30Z            one slot
2026-12-12T18:30Z,1440m      1440 minutes up to 18:30 UTC (10 to 1440)
```

- The end comes first because it is what stays when the length changes, and because an older link with one date or one slot is
  already such a window. In a layer's fields `:` separates, so there the time is written `T1830Z`; both are read everywhere.
- A length out of range becomes the nearest one in range, and one in the wrong unit is left out. A window in the future ends today, or now.
- `d2=YYYY-MM-DD` of older links is still read: the days from `d=` to `d2=`, at most the last 31. It is never written, and left out when
  `d=` has a time. Such a window ends on `d2=`, so a layer that shows one day now shows the **last** day of an older link with a range; it used to
  show the first.
- An older pinned layer with slots that says a day only takes its time from `d=`. A new link writes such a day as `,1d`.

- **Extensible by design.** Any layer id in config is valid in `l=`, so new layers need no code.
  Per-layer fields live in `layerFields.ts` (`o` opacity %, `h` hidden, `p` palette, `r` min,max,
  `s` scale, `c` crop window `lo,hi` (clamped into the colour range on decode, dropped when empty or the whole range), `x` outside the range, `d` pinned window). `x` is two letters, below the minimum then above the maximum: `d` default (black), `e` extend, `t` transparent (`te` = transparent below, extend above). A portal adds one with
  `PortalApi.urlField` (its value lives in `inst.extra`; `encode` and `decode` get the window as well), never by editing the codec. Unknown fields are kept in `inst.extra` and written back unchanged.
- Values equal to the layer's config defaults are omitted. Field values are percent-encoded except
  `,`; a raw `:` only ever separates fields.
- The query strings of an older portal (`layer*`, `lat`, `lon`, `z`, `date=YYYYMMDD`, `daysback`, `time`; keys matched by
  substring) are still read. Ids resolve through `legacyId`. Modern keys win.
- Decoding never throws: unknown ids and invalid values are dropped, and windows are kept in range and out of the future. `roundTrip.test.ts` checks that any state survives the trip.
- History wiring (push vs replace, debounce, popstate) is in `src/services/urlSync.ts`.
