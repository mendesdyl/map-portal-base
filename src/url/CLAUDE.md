# src/url: URL ⇄ state codec (pure)

Format (query string, built by hand so `:` `,` `=` stay readable):

```
?v=<lon>,<lat>,<zoom>        view (or bbox=w,s,e,n on input)
&d=YYYY-MM-DD[THH:mmZ]       app date, optional UTC time
&d2=YYYY-MM-DD               range end (optional; never before d=, never in the future)
&bm=<basemap id>             only when not the default
&l=<layer id>[:<k>=<v>]...   one per active layer, bottom → top
```

- **Extensible by design.** Any layer id in config is valid in `l=`, so new layers need no code.
  Per-layer fields live in `layerFields.ts` (`o` opacity %, `h` hidden, `p` palette, `r` min,max,
  `s` scale, `c` crop window `lo,hi` (clamped into the colour range on decode, dropped when empty or the whole range), `x` outside the range, `d` pinned date). `x` is two letters, below the minimum then above the maximum: `d` default (black), `e` extend, `t` transparent (`te` = transparent below, extend above). A portal adds one with
  `PortalApi.urlField` (its value lives in `inst.extra`), never by editing the codec. Unknown fields are kept in `inst.extra` and written back unchanged.
- Values equal to the layer's config defaults are omitted. Field values are percent-encoded except
  `,`; a raw `:` only ever separates fields.
- The query strings of an older portal (`layer*`, `lat`, `lon`, `z`, `date=YYYYMMDD`, `daysback`, `time`; keys matched by
  substring) are still read. Ids resolve through `legacyId`. Modern keys win.
- Decoding never throws: unknown ids and invalid values are dropped, and dates are clamped to today.
- History wiring (push vs replace, debounce, popstate) is in `src/services/urlSync.ts`.
